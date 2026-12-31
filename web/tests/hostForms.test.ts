import { describe, expect, it, vi } from 'vitest';
import { GLASSWAKE_DEFAULT_MOD_OPTIONS } from '@within-reason/shared';
import { CreateRoomView } from '../src/components/CreateRoom.js';
import { createFakeDom, findNodes, flushMicrotasks, makeRoomState } from './fixtures/roomBrowser.js';

function hostDialog() {
  const { root, rootNode } = createFakeDom();
  const create = vi.fn<typeof fetch>(async () => Response.json({
    roomId: 'room-1', memberId: 'mem-1', hostToken: 'tok', state: makeRoomState(),
  }));
  globalThis.fetch = create;
  const onEnterRoom = vi.fn();
  new CreateRoomView(root, {
    initialInviteRoomId: null, initialHostAuthenticated: true, playerName: 'Alice', onEnterRoom,
  });
  return {
    tab: (mode: string) => rootNode.querySelector(`[data-host-mode-tab="${mode}"]`)!.click(),
    choose(name: string, value: string) {
      const radio = findNodes(root, node => node.attrs.name === name && node.attrs.value === value)[0];
      radio.checked = true;
      radio.dispatch('change');
    },
    async submit() {
      const form = findNodes(root, node => node.tagName === 'FORM')[0];
      form.dispatch('submit');
      form.dispatch('submit');
      await flushMicrotasks();
      expect(create).toHaveBeenCalledTimes(1);
      expect(onEnterRoom).toHaveBeenCalledTimes(1);
      return JSON.parse(String(create.mock.calls[0][1]?.body));
    },
  };
}

describe('hosting forms', () => {
  it('preserves per-mode choices across tab changes and resets them for a new dialog', async () => {
    const first = hostDialog();
    first.tab('glasswake');
    first.choose('gw_waves', '14');
    first.tab('moba');
    first.choose('mobaQuickSetup', '3v3');
    first.tab('glasswake');
    const request = await first.submit();
    expect(request.modOptions).toEqual({ ...GLASSWAKE_DEFAULT_MOD_OPTIONS, gw_waves: '14' });
    expect(request).not.toHaveProperty('bots');

    const next = hostDialog();
    next.tab('glasswake');
    expect((await next.submit()).modOptions).toEqual(GLASSWAKE_DEFAULT_MOD_OPTIONS);
  });

  it('sends the chosen MOBA lanes and commander rules after visiting TD', async () => {
    const dialog = hostDialog();
    dialog.tab('moba');
    dialog.choose('mobaQuickSetup', '3v3');
    dialog.choose('mobaCommanderMode', 'standard');
    dialog.tab('td');
    dialog.tab('moba');
    const request = await dialog.submit();
    expect(request.gameMode).toBe('moba');
    expect(request.modOptions).toEqual({ moba_commander_mode: 'standard' });
    expect(request.bots).toMatchObject([
      { allyTeamId: 0, lane: 'top' }, { allyTeamId: 0, lane: 'bot' },
      { allyTeamId: 1, lane: 'top' }, { allyTeamId: 1, lane: 'mid' }, { allyTeamId: 1, lane: 'bot' },
    ]);
  });
});
