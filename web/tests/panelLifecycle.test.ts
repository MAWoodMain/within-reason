import { describe, expect, it, vi } from 'vitest';
import { RosterBoard } from '../src/components/RosterBoard.js';
import { LiveLobbies } from '../src/features/admin/LiveLobbies.js';
import { MatchDetail } from '../src/features/admin/MatchDetail.js';
import { getExtraBotOptions } from '../src/features/lobby/roster/botOptions.js';
import { createFakeDom, makeRoomState } from './fixtures/admin.js';

describe('roster controls', () => {
  it('releases global popover handlers on host permission changes and lobby exit', () => {
    const { root } = createFakeDom();
    const add = vi.fn();
    const remove = vi.fn();
    Object.assign(document, { addEventListener: add, removeEventListener: remove });
    const board = new RosterBoard(root, {
      onClaimSlot: vi.fn(),
      onJoinSpectator: vi.fn(),
      onUnclaimSlot: vi.fn(),
      onSetSlotMode: vi.fn(),
      onSetAllUnclaimedMode: vi.fn(),
    });
    const room = makeRoomState();
    room.customLobby = {
      gameMode: 'standard', gameType: 'BAR', title: 'Lobby', mapName: 'Map',
      engineVersion: '1', startPosType: 0, startBoxPresetIndex: null,
      modOptions: {}, mapOptions: {},
      allyTeams: [0, 1].map(allyTeamId => ({
        allyTeamId, startBox: { left: 0, top: 0, right: 1, bottom: 1 },
      })),
    };

    board.render(room, 'm1', true);
    root.querySelector<HTMLButtonElement>('.add-bot-trigger')!.click();
    expect(add.mock.calls.map(([event]) => event)).toEqual(['click', 'keydown']);
    board.render(room, 'm1', false);
    expect(remove.mock.calls).toEqual(add.mock.calls);
    board.render(room, 'm1', true);
    root.querySelector<HTMLButtonElement>('.add-bot-trigger')!.click();
    expect(add).toHaveBeenCalledTimes(4);
    board.destroy();
    expect(remove.mock.calls).toEqual(add.mock.calls);
    board.setAiCatalog([], []);
    expect(root.children).toHaveLength(0);
  });

  it('keeps custom AI profiles while avoiding duplicate built-ins', () => {
    const extra = getExtraBotOptions(
      [{ shortName: 'NullAI', name: 'NullAI', kind: 'lua', desc: '' }],
      [{
        shortName: 'BARb', name: 'BARb', kind: 'skirmish', desc: '',
        profiles: [
          { key: 'hard', name: 'Hard' },
          { key: 'expert', name: 'Expert' },
          { key: 'expert', name: 'Duplicate' },
        ],
      }],
      true,
    );
    expect(extra).toEqual([{
      id: 'BARb:expert', label: 'BARb (Expert)', aiShortName: 'BARb',
      aiKind: 'skirmish', aiOptions: { profile: 'expert' },
    }]);
  });
});

describe('admin panel teardown', () => {
  it('discards a pending live room response after the session has been reset', async () => {
    createFakeDom();
    let respond!: (response: Response) => void;
    globalThis.fetch = vi.fn<typeof fetch>(() => new Promise(resolve => { respond = resolve; }));
    const render = vi.fn();
    const expired = vi.fn();
    const live = new LiveLobbies(render, () => true, expired);
    const pending = live.refreshLiveRooms({ deferRender: true });
    live.reset();
    respond(new Response('{}', { status: 401 }));
    expect(await pending).toBe(false);
    expect(live.hasContent).toBe(false);
    expect(expired).not.toHaveBeenCalled();
    expect(render).not.toHaveBeenCalled();
  });

  it('prevents an older detail request reopening an inspector after reset', async () => {
    createFakeDom();
    let respond!: (response: Response) => void;
    globalThis.fetch = vi.fn<typeof fetch>(() => new Promise(resolve => { respond = resolve; }));
    const render = vi.fn();
    const panel = new MatchDetail(render, vi.fn());
    const pending = panel.selectMatch('earlier-match');
    panel.reset();
    render.mockClear();
    respond(Response.json({ meta: { matchId: 'earlier-match' }, reports: [] }));
    await pending;
    expect(panel.matchId).toBeNull();
    expect(render).not.toHaveBeenCalled();
  });
});
