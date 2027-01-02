import { afterEach, describe, expect, it, vi } from 'vitest';
import { LAST_TOLL_MAPS, LAST_TOLL_MISSIONS, LAST_TOLL_TITLES, type RoomState } from '@within-reason/shared';
import { CreateRoomView } from '../src/components/CreateRoom.js';
import { lastTollBriefing } from '../src/components/LastTollPanel.js';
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

function campaign(players = 1): RoomState {
  const state: RoomState = {
    roomId: 'lt', title: 'Campaign', mode: 'custom',
    createdAt: '2026-12-28T00:00:00.000Z', hasPasscode: false, replay: null,
    targetFrame: 0, maxAIsPerWorker: 24, matchStatus: 'IDLE',
    slots: [], members: [],
    customLobby: {
      title: 'Campaign', engineVersion: '2026', gameType: 'Beyond All Reason',
      gameMode: 'lasttoll', mapName: LAST_TOLL_MAPS[0].name, startPosType: 3,
      allyTeams: [{ allyTeamId: 0, name: 'Order', startBox: { left: 0, right: 1, top: 0, bottom: 1 } }],
      startBoxPresetIndex: null, mapOptions: {}, modOptions: { lt_mission: '1' },
    },
  };
  for (let i = 0; i <= players; i++) {
    const watching = i === players;
    const name = watching ? 'Watcher' : 'Cantor' + i;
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

describe('Last Toll campaign', () => {
  it('opens at muster, switches the briefing and preserves the chosen chapter across tabs', async () => {
    const { root } = createFakeDom();
    const enter = vi.fn();
    const fetchRoom = vi.fn<typeof fetch>(async () =>
      Response.json({ roomId: 'lt', hostToken: 'tok', memberId: 'Cantor0', state: campaign() }));
    vi.stubGlobal('fetch', fetchRoom);
    new CreateRoomView(root, {
      initialInviteRoomId: null, initialHostAuthenticated: true, playerName: 'Cantor0', onEnterRoom: enter,
    });
    const tab = (id: string) => findNodes(root, n => n.attrs['data-host-mode-tab'] === id)[0].click();
    const select = () => findNodes(root, n => n.attrs.id === 'lt_mission')[0];
    tab('lasttoll');
    expect(root.querySelector('.lobby-cover-art')?.getAttribute('src')).toBe('/last-toll.webp');
    expect(findNodes(root, n => n.textContent === 'The Forty-First Answer')).toHaveLength(1);
    expect(select().value).toBe('1');
    expect(findNodes(root, n => n.tagName === 'OPTGROUP')).toHaveLength(3);
    expect(findNodes(root, n => n.tagName === 'OPTION').map(n => n.value)).toEqual(LAST_TOLL_MISSIONS);
    expect(collectAllText(root)).toContain('Muster Yard');
    select().value = '4';
    select().dispatch('change');
    expect(collectAllText(root)).toContain('Needle Strait');
    expect(collectAllText(root)).not.toContain('Muster Yard');
    tab('custom');
    tab('lasttoll');
    expect(select().value).toBe('4');
    findNodes(root, n => n.tagName === 'FORM')[0].dispatch('submit');
    await vi.waitFor(() => expect(enter).toHaveBeenCalledOnce());
    expect(JSON.parse(String(fetchRoom.mock.calls[0][1]?.body))).toEqual({
      mode: 'custom', gameMode: 'lasttoll', hostName: 'Cantor0', title: 'The Forty-First Answer',
      passcode: '', modOptions: { lt_mission: '4' },
    });
  });

  it('starts at the latest unlocked chapter and guards replay choices across progress updates', () => {
    const { root } = createFakeDom();
    const view = new CreateRoomView(root, {
      initialInviteRoomId: null, initialHostAuthenticated: true, playerName: 'Cantor0',
      campaignProgress: { other: 9 }, onEnterRoom: vi.fn(),
    });
    findNodes(root, n => n.attrs['data-host-mode-tab'] === 'lasttoll')[0].click();
    const select = () => findNodes(root, n => n.attrs.id === 'lt_mission')[0];
    const available = () => findNodes(root, n => n.tagName === 'OPTION' && n.attrs.disabled === undefined);
    expect(select().value).toBe('1');
    expect(available()).toHaveLength(1);
    expect(collectAllText(root)).toContain('Win mission 1 to unlock mission 2');
    view.updateCampaignProgress({ lasttoll: 3 });
    expect(select().value).toBe('4');
    expect(available()).toHaveLength(4);
    expect(collectAllText(root)).toContain('3 of 9 complete');
    expect(collectAllText(root)).toContain('Needle Strait');
    select().value = '2';
    select().dispatch('change');
    select().value = '9';
    select().dispatch('change');
    expect(select().value).toBe('2');
    view.updateCampaignProgress({ lasttoll: 9 });
    expect(select().value).toBe('2');
    expect(available()).toHaveLength(9);
    expect(collectAllText(root)).toContain('Campaign complete');
    view.updateCampaignProgress({ lasttoll: 0 });
    expect(select().value).toBe('1');
    expect(available()).toHaveLength(1);
    view.updateCampaignProgress({ lasttoll: -1 });
    expect(available()).toHaveLength(0);
    expect(collectAllText(root)).toContain('progress unavailable');
  });

  it('pairs every chapter with its own map and gives no standard map controls', () => {
    const { root } = createFakeDom();
    const panel = new MapAndBoxesPanel(root, { onUpdateCustomConfig: vi.fn() });
    const state = campaign();
    for (const [i, id] of LAST_TOLL_MISSIONS.entries()) {
      state.customLobby!.modOptions.lt_mission = id;
      state.customLobby!.mapName = LAST_TOLL_MAPS[i].name;
      panel.render(state, 'tok', true);
      expect(collectAllText(root)).toContain(LAST_TOLL_TITLES[i]);
      expect(collectAllText(root)).toContain(LAST_TOLL_MAPS[i].name.replace(' 1.0', ''));
      expect(collectAllText(root)).not.toContain('Browse Maps');
      expect(root.querySelector('.startbox-canvas')).toBeNull();
      expect(findNodes(root, n => n.tagName === 'IMG')[0].attrs.src).toContain('lt_0' + id + '.webp');
    }
    expect(collectAllText(lastTollBriefing('invalid'))).toContain('Muster Yard');
    panel.destroy();
  });

  it('allows the host to switch chapters only outside a match', () => {
    const { root } = createFakeDom();
    const update = vi.fn();
    const panel = new ModOptionsPanel(root, { onSetModOptions: update, onUpdateCustomConfig: vi.fn() });
    const state = campaign();
    const select = () => findNodes(root, n => n.attrs.id === 'lt_mission')[0];
    panel.render(state, false);
    expect(select().attrs.disabled).toBeDefined();
    expect(collectAllText(root)).not.toMatch(/Tier Start|Custom Units|Extra factions|TweakDefs/);
    panel.render(state, true);
    expect(select().attrs.disabled).toBeUndefined();
    select().value = '8';
    select().dispatch('change');
    expect(update).toHaveBeenCalledWith({ updates: { lt_mission: '8' } });
    const advance = () => findNodes(root, n => n.textContent === 'Next mission →')[0];
    expect(advance()).toBeUndefined();
    state.lastCompletedMatch = {
      gameMode: 'lasttoll', roomId: state.roomId, matchId: 'first', durationSec: 3600, reports: [],
      mapName: LAST_TOLL_MAPS[0].name, endedAt: state.createdAt, interviewExpiresAt: state.createdAt,
      outcomeSummary: 'Victory',
    };
    panel.render(state, true);
    advance().click();
    expect(update).toHaveBeenLastCalledWith({ updates: { lt_mission: '2' } });
    panel.render({ ...state, matchStatus: 'LIVE' }, true);
    expect(advance()).toBeUndefined();
    expect(select().attrs.disabled).toBeDefined();
    panel.destroy();
  });

  it('checks both the editor and party progress before advancing after a match', () => {
    const { root } = createFakeDom();
    const update = vi.fn();
    const panel = new ModOptionsPanel(root, { onSetModOptions: update, onUpdateCustomConfig: vi.fn() });
    const state = campaign(2);
    state.lastCompletedMatch = {
      gameMode: 'lasttoll', roomId: state.roomId, matchId: 'first', durationSec: 60, reports: [],
      mapName: LAST_TOLL_MAPS[0].name, endedAt: state.createdAt, interviewExpiresAt: state.createdAt,
      outcomeSummary: 'Defeat',
    };
    const next = () => findNodes(root, n => n.textContent === 'Next mission →')[0];
    const render = (personal: number, party: number) => {
      state.campaignCompleted = personal;
      state.customLobby!.campaignUnlocked = party;
      panel.render(state, true);
      return findNodes(root, n => n.attrs.id === 'lt_mission')[0];
    };
    render(0, 1);
    expect(next()).toBeUndefined();
    state.lastCompletedMatch.outcomeSummary = 'Victory';
    const select = render(3, 1);
    expect(collectAllText(root)).toContain('This group can play through mission 1');
    expect(collectAllText(select)).toContain(`04 · ${LAST_TOLL_TITLES[3]} (Locked for this group)`);
    expect(next()).toBeUndefined();
    select.value = '2';
    select.dispatch('change');
    expect(update).not.toHaveBeenCalled();
    render(0, 2);
    expect(next()).toBeUndefined();
    render(1, 2);
    next().click();
    expect(update).toHaveBeenCalledWith({ updates: { lt_mission: '2' } });
    state.customLobby!.modOptions.lt_mission = '3';
    expect(getMatchStartReadiness(state, 'Cantor0', true).canStart).toBe(false);
    panel.destroy();
  });

  it('requires one or two ready players and keeps the spectator seat separate', () => {
    const { root } = createFakeDom();
    const move = vi.fn();
    const board = new RosterBoard(root, {
      onJoinSpectator: vi.fn(), onMoveToTeam: move, onClaimSlot: vi.fn(),
      onUnclaimSlot: vi.fn(), onSetSlotMode: vi.fn(), onSetAllUnclaimedMode: vi.fn(),
    });
    const start = (state: RoomState) => getMatchStartReadiness(state, 'Cantor0', true).canStart;
    expect([0, 1, 2, 3].map(n => start(campaign(n)))).toEqual([false, true, true, false]);
    const duo = campaign(2);
    duo.members[1].connected = false;
    expect(start(duo)).toBe(false);
    board.render(campaign(), 'Cantor0', true);
    expect(collectAllText(root)).toContain('The Order of the Last Toll');
    expect(collectAllText(root)).not.toMatch(/Add Bot|FFA|Balance Teams|Shared Metal/);
    expect(root.querySelector('.faction-select')).toBeNull();
    board.render(campaign(), 'Watcher', false);
    findNodes(root, n => n.textContent === 'Join the Order')[0].click();
    expect(move).toHaveBeenCalledWith(0);
    const locked = campaign();
    locked.campaignCompleted = 0;
    locked.customLobby!.modOptions.lt_mission = '2';
    board.render(locked, 'Watcher', false);
    expect(collectAllText(root)).toContain('Spectating does not advance your campaign');
    const button = findNodes(root, n => n.textContent === 'Mission locked')[0];
    expect(button.attrs.disabled).toBeDefined();
    button.click();
    expect(move).toHaveBeenCalledTimes(1);
    board.render(campaign(2), 'Watcher', false);
    expect(findNodes(root, n => n.textContent === 'Full')[0].attrs.disabled).toBeDefined();
  });
});
