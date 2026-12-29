import { afterEach, expect, it, vi } from 'vitest';
import { RoomSocketClient } from '../src/api.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function setup() {
  vi.useFakeTimers();
  vi.stubGlobal('window', {
    location: { protocol: 'https:', host: 'play.example.com' }, setTimeout, clearTimeout,
  });
  const send = vi.fn();
  const events = new EventTarget();
  vi.stubGlobal('WebSocket', class {
    static OPEN = 1;
    readyState = 1;
    addEventListener = events.addEventListener.bind(events);
    send = send;
    close() {}
  });
  const onError = vi.fn();
  const client = new RoomSocketClient('room', undefined, {
    onError, onConnectionChange: vi.fn(), onState: vi.fn(), onMatchStatus: vi.fn(),
  });
  client.connect();
  const receive = (message: unknown) =>
    events.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
  return { client, send, receive, onError, events };
}

const preset = {
  presetName: 'T2', updates: { startmetal: '1000' }, config: { enabledCustomUnits: [] },
  bots: [{ aiKind: 'skirmish' as const, aiShortName: 'BARb', allyTeamId: 0 }],
};

it('sends one command and matches the response to the correct preset request', async () => {
  const { client, send, receive, onError } = setup();
  const first = client.applyPreset(preset);
  expect(send).toHaveBeenCalledOnce();
  const message = JSON.parse(send.mock.calls[0][0]);
  expect(message).toEqual({ ...preset, type: 'apply_preset', requestId: expect.any(String) });
  receive({ type: 'error', code: 'FORBIDDEN', message: 'Editing locked' });
  expect(onError).toHaveBeenCalledWith('FORBIDDEN', 'Editing locked');
  receive({ type: 'preset_applied', requestId: 'unrelated' });
  receive({ type: 'error', requestId: message.requestId, code: 'INVALID_ALLY_TEAM', message: 'Team missing' });
  await expect(first).rejects.toThrow('Team missing');

  const second = client.applyPreset(preset);
  const { requestId } = JSON.parse(send.mock.calls[1][0]);
  expect(requestId).not.toBe(message.requestId);
  receive({ type: 'preset_applied', requestId });
  await expect(second).resolves.toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
  client.close();
});

it('releases pending requests on timeout and on exit without retrying edits', async () => {
  const { client, send } = setup();
  const first = client.applyPreset(preset);
  vi.advanceTimersByTime(30000);
  await expect(first).rejects.toThrow('did not confirm');
  const second = client.applyPreset(preset);
  client.close();
  await expect(second).rejects.toThrow('closed');
  expect(send).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});

it('keeps existing configuration commands and their uncorrelated errors working after a preset timeout', async () => {
  const { client, send, receive, onError } = setup();
  const pending = client.applyPreset(preset);
  const { requestId } = JSON.parse(send.mock.calls[0][0]);
  vi.advanceTimersByTime(30000);
  await expect(pending).rejects.toThrow('did not confirm');
  const update = { type: 'update_custom_config' as const, enabledCustomUnits: ['zzz_test_unit'] };
  const settings = { type: 'set_mod_options' as const, updates: { startmetal: '900' } };
  expect(client.send(update)).toBe(true);
  expect(client.send(settings)).toBe(true);
  expect(send.mock.calls.slice(1).map(([data]) => JSON.parse(data))).toEqual([update, settings]);
  receive({ type: 'error', requestId, code: 'FORBIDDEN', message: 'Late rejection' });
  expect(onError).not.toHaveBeenCalled();
  receive({ type: 'error', code: 'INVALID_MUTATOR', message: 'Unknown unit' });
  expect(onError).toHaveBeenCalledWith('INVALID_MUTATOR', 'Unknown unit');
  client.close();
});

it('rejects a disconnected preset, reconnects without replaying it and ignores a late acknowledgement', async () => {
  const { client, events, send, receive } = setup();
  const pending = client.applyPreset(preset);
  const original = JSON.parse(send.mock.calls[0][0]);
  events.dispatchEvent(new Event('close'));
  await expect(pending).rejects.toThrow('Connection lost');
  vi.advanceTimersByTime(400);
  expect(send).toHaveBeenCalledOnce();
  const next = client.applyPreset(preset);
  receive({ type: 'preset_applied', requestId: original.requestId });
  await expect(client.applyPreset(preset)).rejects.toThrow('already being applied');
  const { requestId } = JSON.parse(send.mock.calls[1][0]);
  receive({ type: 'preset_applied', requestId });
  await expect(next).resolves.toBeUndefined();
  client.close();
  expect(vi.getTimerCount()).toBe(0);
});
