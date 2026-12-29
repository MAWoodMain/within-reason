import { afterEach, describe, expect, it, vi } from 'vitest';
import { RTD_MAP_NAME, type RoomState } from '@within-reason/shared';
import { CreateRoomView } from '../src/components/CreateRoom.js';
import { MapAndBoxesPanel } from '../src/components/MapAndBoxesPanel.js';
import { ModOptionsPanel } from '../src/components/ModOptionsPanel.js';
import { RosterBoard } from '../src/components/RosterBoard.js';
import { getMatchStartReadiness } from '../src/rosterLogic.js';
import { collectAllText, createFakeDom, findNodes } from './fakeDom.js';

const originalDocument = globalThis.document;
const originalWindow = globalThis.window;

afterEach(() => {
  vi.unstubAllGlobals();
  globalThis.document = originalDocument;
  globalThis.window = originalWindow;
});

function lobby(players = 1, style = 'coop'): RoomState {
  const state: RoomState = {
    roomId: 'rtd', title: 'Reverse Tower Defense', mode: 'custom',
    createdAt: '2026-12-28T00:00:00.000Z', hasPasscode: false, replay: null,
    targetFrame: 0, maxAIsPerWorker: 24, matchStatus: 'IDLE',
    slots: [], members: [],
    customLobby: {
      title: 'Reverse Tower Defense', engineVersion: '2026', gameType: 'Beyond All Reason',
      gameMode: 'rtd', mapName: RTD_MAP_NAME, startPosType: 0,
      allyTeams: [{ allyTeamId: 0, name: 'Attackers', startBox: { left: 0.2, top: 0.2, right: 0.8, bottom: 0.8 } }],
      startBoxPresetIndex: null, mapOptions: {},
      modOptions: { rtd_style: style, rtd_difficulty: 'hard', rtd_length: 'endless' },
    },
  };
  for (let i = 0; i <= players; i++) {
    const watching = i === players;
    const name = watching ? 'Watcher' : 'Player' + i;
    state.members.push({
      memberId: name, displayName: name, isHost: i === 0, isEditor: false,
      ready: !watching, connected: true, claimedPlayerNum: i,
    });
    state.slots.push({
      playerNum: i, originalName: name, teamId: i, allyTeamId: watching ? null : 0,
      originalStatus: watching ? 'spectator' : 'active', lastCommandFrame: null,
      mode: watching ? 'spectator' : 'human', claimedByMemberId: name, claimedByName: name,
    });
  }
  return state;
}

const radios = (root: HTMLElement) => findNodes(root, n => n.attrs.type === 'radio');

describe('Reverse Tower Defense', () => {
  it('creates the selected assault and previews the rules', async () => {
    const { root } = createFakeDom();
    const state = lobby(1, 'versus');
    const request = vi.fn<typeof fetch>(async () =>
      Response.json({ roomId: state.roomId, hostToken: 'tok', memberId: 'Player0', state }),
    );
    vi.stubGlobal('fetch', request);
    const enter = vi.fn();
    new CreateRoomView(root, {
      initialInviteRoomId: null, initialHostAuthenticated: true, playerName: 'Player0',
      onEnterRoom: enter,
    });
    findNodes(root, n => n.attrs['data-host-mode-tab'] === 'rtd')[0].click();
    expect(collectAllText(root)).toContain('three lives');
    expect(radios(root).map(n => n.value)).toEqual(['coop', 'versus', 'easy', 'normal', 'hard', '6', '10', 'endless']);
    expect(radios(root).filter(n => n.checked).map(n => n.value)).toEqual(['coop', 'normal', '6']);
    for (const value of ['versus', 'hard', 'endless']) {
      const selected = radios(root).find(n => n.value === value)!;
      selected.checked = true;
      selected.dispatch('change');
    }
    expect(collectAllText(root)).toContain('Defend once per cycle');
    expect(collectAllText(root)).toContain('10 cycles');
    expect(collectAllText(root)).toContain('every fort holds for three straight cycles');
    findNodes(root, n => n.tagName === 'FORM')[0].dispatch('submit');
    await vi.waitFor(() => expect(enter).toHaveBeenCalledOnce());
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({
      mode: 'custom', gameMode: 'rtd', hostName: 'Player0',
      passcode: '', modOptions: state.customLobby!.modOptions,
    });
  });

  it('locks the map and reserves settings changes for lobby editors between games', () => {
    const { root } = createFakeDom();
    const state = lobby(2, 'versus');
    const briefing = new MapAndBoxesPanel(root, { onUpdateCustomConfig: vi.fn() });
    briefing.render(state, 'tok', true);
    expect(collectAllText(root)).toContain(RTD_MAP_NAME);
    expect(collectAllText(root)).not.toContain('Browse Maps');
    expect(root.querySelector('.startbox-canvas')).toBeNull();
    briefing.destroy();

    const update = vi.fn();
    const panel = new ModOptionsPanel(root, { onSetModOptions: update, onUpdateCustomConfig: vi.fn() });
    panel.render(state, false, false);
    expect(radios(root).filter(n => n.checked).map(n => n.value)).toEqual(['versus', 'hard', 'endless']);
    expect(radios(root).every(n => 'disabled' in n.attrs)).toBe(true);
    expect(collectAllText(root)).not.toMatch(/Tier Start|Custom Units|TweakDefs/);
    panel.render(state, true, false);
    for (const value of ['coop', 'easy', '10']) {
      const selected = radios(root).find(n => n.value === value)!;
      selected.checked = true;
      selected.dispatch('change');
    }
    expect(update.mock.calls.map(([change]) => change.updates)).toEqual([
      { rtd_style: 'coop' }, { rtd_difficulty: 'easy' }, { rtd_length: '10' },
    ]);
    panel.render({ ...state, matchStatus: 'LIVE' }, true, true);
    expect(radios(root).every(n => 'disabled' in n.attrs)).toBe(true);
    panel.destroy();
  });

  it('requires connected players, counts spectators separately and enforces the versus minimum', () => {
    const readiness = (state: RoomState) => getMatchStartReadiness(state, 'Player0', true);
    expect(readiness(lobby()).canStart).toBe(true);
    expect(readiness(lobby(0)).canStart).toBe(false);
    expect(readiness(lobby(1, 'versus')).startDisabledReason).toContain('2–4');
    expect(readiness(lobby(4, 'versus')).canStart).toBe(true);
    expect(readiness(lobby(5)).canStart).toBe(false);
    const pair = lobby(2, 'versus');
    pair.members[1].connected = false;
    expect(readiness(pair).canStart).toBe(false);
  });

  it('provides four seats without bot, faction or team editing', () => {
    const { root } = createFakeDom();
    const move = vi.fn();
    const board = new RosterBoard(root, {
      onJoinSpectator: vi.fn(), onMoveToTeam: move, onClaimSlot: vi.fn(),
      onUnclaimSlot: vi.fn(), onSetSlotMode: vi.fn(), onSetAllUnclaimedMode: vi.fn(),
    });
    const button = (label: string) =>
      findNodes(root, n => n.tagName === 'BUTTON' && n.textContent === label)[0];
    board.render(lobby(3), 'Player0', true);
    expect(collectAllText(root)).toContain('3 / 4');
    expect(collectAllText(root)).not.toMatch(/Add Bot|FFA|Balance Teams|Shared Metal|Defenders/);
    expect(root.querySelector('.bonus-add-btn')).toBeNull();
    expect(root.querySelector('.team-count-select')).toBeNull();
    board.render(lobby(3), 'Watcher', false);
    button('Join Assault').click();
    expect(move).toHaveBeenCalledWith(0);
    board.render(lobby(4), 'Watcher', false);
    expect(button('Full').attrs.disabled).toBeDefined();
  });
});
