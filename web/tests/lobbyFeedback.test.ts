import { afterEach, expect, it, vi } from 'vitest';
import { RoomSocketClient } from '../src/api.js';
import { makeRoomState } from './fixtures/roomBrowser.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function setup() {
  vi.useFakeTimers();
  vi.stubGlobal('window', { location: { protocol: 'https:', host: 'play.example.com' }, setTimeout, clearTimeout });
  const send = vi.fn();
  const close = vi.fn();
  const events = new EventTarget();
  vi.stubGlobal('WebSocket', class {
    static OPEN = 1;
    readyState = 1;
    addEventListener = events.addEventListener.bind(events);
    send = send;
    close = close;
  });
  const onError = vi.fn(), onState = vi.fn(), onPending = vi.fn();
  const client = new RoomSocketClient('room', undefined, {
    onError, onState, onPending, onConnectionChange: vi.fn(), onMatchStatus: vi.fn(),
  });
  client.connect();
  const receive = (message: unknown) =>
    events.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
  receive({ type: 'room_state', state: makeRoomState({ campaignCompleted: 1 }), revision: 1 });
  return { client, send, receive, onError, onState, onPending, close, events };
}

it('correlates errors and confirmations even when a patch or unrelated command arrives first', () => {
  const { client, send, receive, onError, onState, onPending } = setup();
  const ready = { type: 'set_ready' as const, ready: true };
  expect(client.send(ready)).toBe(true);
  expect(client.send(ready)).toBe(false);
  client.send({ type: 'start_match' });
  expect(send).toHaveBeenCalledTimes(2);
  receive({ type: 'room_patch', revision: 2, changes: { title: 'Updated' }, removed: ['campaignCompleted'] });
  expect(onState.mock.lastCall?.[0].title).toBe('Updated');
  expect(onState.mock.lastCall?.[0]).not.toHaveProperty('campaignCompleted');
  expect(onState.mock.calls[0][0].campaignCompleted).toBe(1);
  expect(onPending.mock.lastCall?.[0]).toHaveLength(2);
  receive({ type: 'action_applied', id: 2 });
  expect(onPending).toHaveBeenLastCalledWith([ready]);
  receive({ type: 'error', actionId: 1, code: 'STORAGE_BUSY', message: 'Busy' });
  expect(onPending).toHaveBeenLastCalledWith([]);
  expect(onError).toHaveBeenCalledWith('STORAGE_BUSY', 'Busy');
  expect(client.send(ready)).toBe(true);
  receive({ type: 'action_applied', id: 1 });
  expect(onPending).toHaveBeenLastCalledWith([ready]);
  client.close();
});

it('does not replay commands on timeout or disconnect and resyncs a missing patch', () => {
  const { client, send, receive, onError, onPending, close, events } = setup();
  client.send({ type: 'start_match' });
  vi.advanceTimersByTime(45000);
  expect(onPending).toHaveBeenLastCalledWith([]);
  expect(onError).toHaveBeenCalledWith('ACTION_TIMEOUT', expect.any(String));
  expect(close).toHaveBeenCalledOnce();
  events.dispatchEvent(new Event('close'));
  vi.advanceTimersByTime(5000);
  expect(send).toHaveBeenCalledOnce();
  receive({ type: 'room_patch', revision: 3, changes: {}, removed: [] });
  expect(close).toHaveBeenCalledTimes(2);
  client.close();
});

it('preserves successive edits back to the original value', () => {
  const { client, send } = setup();
  for (const targetFrame of [100, 200, 100, 100]) client.send({ type: 'set_timestamp', targetFrame });
  expect(send).toHaveBeenCalledTimes(3);
  client.close();
});

it('clears in-flight edits on disconnect and waits for a fresh baseline on reconnect', () => {
  const { client, send, events, onError, onPending, receive } = setup();
  client.send({ type: 'add_ai_slot', allyTeamId: 1, aiShortName: 'BARb' });
  events.dispatchEvent(new Event('close'));
  expect(onPending).toHaveBeenLastCalledWith([]);
  expect(onError).toHaveBeenCalledWith('WS_DISCONNECTED', expect.any(String));
  vi.advanceTimersByTime(1000);
  expect(send).toHaveBeenCalledOnce();
  receive({ type: 'room_state', state: makeRoomState() });
  client.send({ type: 'set_ready', ready: false });
  expect(JSON.parse(send.mock.lastCall![0])).toEqual({ type: 'set_ready', ready: false });
  client.close();
});
