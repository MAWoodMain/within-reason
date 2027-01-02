import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RoomState } from '@within-reason/shared';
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

function lobby(defenders = 1): RoomState {
  const state: RoomState = {
    roomId: 'gw', title: 'Glasswake', mode: 'custom',
    createdAt: '2026-12-28T00:00:00.000Z', hasPasscode: false, replay: null,
    targetFrame: 0, maxAIsPerWorker: 24, matchStatus: 'IDLE',
    slots: [], members: [],
    customLobby: {
      title: 'Glasswake', engineVersion: '2026', gameType: 'Beyond All Reason',
      gameMode: 'glasswake', mapName: 'Comet Catcher Remake 1.8', startPosType: 2,
      allyTeams: [{
        allyTeamId: 0, name: 'Defenders',
        startBox: { left: 0.2, top: 0.2, right: 0.8, bottom: 0.8 },
      }],
      startBoxPresetIndex: null, mapOptions: {},
      modOptions: { gw_enabled: '1', gw_difficulty: 'calm', gw_waves: '6' },
    },
  };
  for (let i = 0; i <= defenders; i++) {
    const watching = i === defenders;
    const name = watching ? 'Watcher' : 'Defender' + i;
    state.members.push({
      memberId: name, displayName: name, isHost: i === 0, isEditor: false,
      ready: false, connected: true, claimedPlayerNum: i,
    });
    state.slots.push({
      playerNum: i, originalName: name, teamId: i, allyTeamId: watching ? null : 0,
      originalStatus: watching ? 'spectator' : 'active', lastCommandFrame: null,
      mode: watching ? 'spectator' : 'human', claimedByMemberId: name, claimedByName: name,
    });
  }
  return state;
}

describe('Glasswake co-op lobby', () => {
  it('fills missing settings without replacing a saved choice', () => {
    const { root } = createFakeDom();
    const state = lobby();
    state.customLobby!.modOptions = { gw_waves: '6' };
    const panel = new ModOptionsPanel(root, {
      onSetModOptions: vi.fn(), onUpdateCustomConfig: vi.fn(),
    });
    panel.render(state, false, false);
    expect(findNodes(root, n => n.tagName === 'SELECT').map(n => n.value))
      .toEqual(['surge', '6']);
  });

  it('submits only the selected survival options and enters the new room', async () => {
    const { root } = createFakeDom();
    const state = lobby();
    const fetchRoom = vi.fn<typeof fetch>(async () =>
      Response.json({ roomId: state.roomId, hostToken: 'tok', memberId: 'Defender0', state }),
    );
    vi.stubGlobal('fetch', fetchRoom);
    const enter = vi.fn();
    new CreateRoomView(root, {
      initialInviteRoomId: null, initialHostAuthenticated: true, playerName: 'Defender0',
      onEnterRoom: enter,
    });
    findNodes(root, n => n.attrs['data-host-mode-tab'] === 'glasswake')[0].click();
    expect(collectAllText(root)).toContain('Create Glasswake Lobby');
    for (const [name, values, initial, choice] of [
      ['gw_difficulty', ['calm', 'surge', 'tempest'], 'surge', 'calm'],
      ['gw_waves', ['6', '10', '14'], '10', '6'],
    ] as const) {
      const radios = findNodes(root, n => n.attrs.name === name && n.attrs.type === 'radio');
      expect(radios.map(n => n.value)).toEqual(values);
      expect(radios.filter(n => n.checked).map(n => n.value)).toEqual([initial]);
      const selected = radios.find(n => n.value === choice)!;
      selected.checked = true;
      selected.dispatch('change');
    }
    findNodes(root, n => n.tagName === 'FORM')[0].dispatch('submit');
    await vi.waitFor(() => expect(enter).toHaveBeenCalledOnce());
    expect(enter.mock.calls[0][1]).toEqual(state);
    expect(JSON.parse(String(fetchRoom.mock.calls[0][1]?.body))).toEqual({
      mode: 'custom', gameMode: 'glasswake', hostName: 'Defender0', title: 'Glasswake',
      passcode: '', modOptions: { gw_difficulty: 'calm', gw_waves: '6' },
    });
  });

  it('shows the roster of threats to everyone and locks settings for viewers and live games', () => {
    const { root } = createFakeDom();
    const updates: Array<Record<string, string | null>> = [];
    const panel = new ModOptionsPanel(root, {
      onSetModOptions: change => updates.push(change.updates),
      onUpdateCustomConfig: vi.fn(),
    });
    const state = lobby();
    const settings = () => findNodes(root, n => n.tagName === 'SELECT');
    panel.render(state, false, false);
    expect(collectAllText(root)).toContain('Read only');
    expect(settings().map(n => n.attrs.id)).toEqual(['gw_difficulty', 'gw_waves']);
    expect(settings().map(n => n.value)).toEqual(['calm', '6']);
    for (const select of settings()) expect(select.attrs.disabled).toBeDefined();
    expect(collectAllText(root)).not.toMatch(/Tier Start|Custom Units|TweakDefs/i);
    const guide = root.querySelector('.gw-threats');
    expect(findNodes(guide, n => n.tagName === 'STRONG').map(n => n.textContent).sort())
      .toEqual(['Bell', 'Bulwark', 'Crown', 'Kite', 'Skip']);

    panel.render(state, true, false);
    for (const select of settings()) {
      expect(select.attrs.disabled).toBeUndefined();
      select.value = select.attrs.id === 'gw_difficulty' ? 'tempest' : '14';
      select.dispatch('change');
    }
    expect(updates).toEqual([{ gw_difficulty: 'tempest' }, { gw_waves: '14' }]);

    panel.render({ ...state, matchStatus: 'LIVE' }, true, true);
    for (const select of settings()) expect(select.attrs.disabled).toBeDefined();
    panel.destroy();
  });

  it('allows solo starts, ignores spectator readiness and requires a defender', () => {
    const solo = lobby();
    expect(getMatchStartReadiness(solo, 'Defender0', true).canStart).toBe(false);
    solo.members[0].ready = true;
    expect(getMatchStartReadiness(solo, 'Defender0', true).canStart).toBe(true);
    const empty = getMatchStartReadiness(lobby(0), 'Watcher', true);
    expect(empty.canStart).toBe(false);
    expect(empty.startDisabledReason).not.toMatch(/assign AI/i);
  });

  it('lets spectators switch sides until eight defenders join or the game starts', () => {
    const { root } = createFakeDom();
    const move = vi.fn();
    const spectate = vi.fn();
    const board = new RosterBoard(root, {
      onJoinSpectator: spectate, onMoveToTeam: move, onClaimSlot: vi.fn(),
      onUnclaimSlot: vi.fn(), onSetSlotMode: vi.fn(), onSetAllUnclaimedMode: vi.fn(),
    });
    const state = lobby(7);
    const button = (label: string) =>
      findNodes(root, n => n.tagName === 'BUTTON' && n.textContent === label)[0];
    board.render(state, 'Defender0', true);
    expect(findNodes(root, n => n.classList.contains('ally-column'))).toHaveLength(1);
    expect(collectAllText(root)).toContain('Spectators (1)');
    expect(collectAllText(root)).not.toMatch(/Add Bot|FFA|Balance Teams|Shared Metal/);
    expect(root.querySelector('.team-count-select')).toBeNull();
    button('Join Spectators').click();
    expect(spectate).toHaveBeenCalledOnce();

    board.render(state, 'Watcher', false);
    button('Join Defenders').click();
    expect(move).toHaveBeenCalledWith(0);
    board.render(lobby(8), 'Watcher', false);
    expect(button('Full').attrs.disabled).toBeDefined();
    board.render({ ...state, matchStatus: 'LIVE' }, 'Watcher', false);
    expect(button('Join Defenders').attrs.disabled).toBeDefined();
  });

  it('changes the map without importing standard team or start box settings', () => {
    const { root, body } = createFakeDom();
    vi.stubGlobal('Image', class {});
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    window.requestAnimationFrame = vi.fn();
    document.getElementById = () => null;
    const change = vi.fn();
    const panel = new MapAndBoxesPanel(root, { onUpdateCustomConfig: change });
    panel.setMapCatalog([{
      springName: 'Field v2', displayName: 'Field', fileName: 'field.sd7',
      author: '', description: '', certified: true, width: 12, height: 12,
      playerCountMin: 1, playerCountMax: 8, mapLists: [], previewUrl: null,
      startboxesSets: [], teiserverStartboxesEncoded: 'map-settings',
    }]);
    const browse = () => findNodes(root, n => n.textContent === 'Browse Maps')[0];
    panel.render(lobby(), 'tok', true);
    expect(root.querySelector('.startpos-select')).toBeNull();
    expect(root.querySelector('.map-wl-btn')).toBeNull();
    expect(root.querySelector('.startbox-canvas')?.classList.contains('is-editable')).toBe(false);
    browse().click();
    body.querySelector('.map-card')!.click();
    expect(change).toHaveBeenCalledWith({ mapName: 'Field v2', mapFileName: 'field.sd7' });
    panel.render(lobby(), 'tok', false);
    expect(browse()).toBeUndefined();
    panel.render({ ...lobby(), matchStatus: 'LIVE' }, 'tok', true);
    expect(browse().attrs.disabled).toBeDefined();
    panel.destroy();
  });
});
