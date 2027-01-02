import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  SCAV_DEFAULT_MOD_OPTIONS,
  SCAV_OPTIONS,
  SCAV_PRESETS,
  SCAV_STRIKES,
  type BarMapCatalogEntry,
  type RoomState,
} from '@within-reason/shared';

import { CreateRoomView } from '../src/components/CreateRoom.js';
import { LaunchPanel } from '../src/components/LaunchPanel.js';
import { MapAndBoxesPanel } from '../src/components/MapAndBoxesPanel.js';
import { ModOptionsPanel } from '../src/components/ModOptionsPanel.js';
import { RosterBoard } from '../src/components/RosterBoard.js';
import { parseScavRules } from '../src/components/ScavConfigurator.js';
import { scavStartLayout } from '../src/customLobbyLogic.js';
import { getMatchStartReadiness } from '../src/rosterLogic.js';
import { collectAllText, createFakeDom, findNodes } from './fakeDom.js';

const west = { left: 0, top: 0, right: 0.2, bottom: 1 };
const east = { left: 0.8, top: 0, right: 1, bottom: 1 };
const map: BarMapCatalogEntry = {
  springName: 'Delta v2', displayName: 'Delta', fileName: 'delta_v2.sd7',
  author: 'BAR', description: '', certified: true, width: 20, height: 20,
  playerCountMin: 2, playerCountMax: 16, mapLists: [], previewUrl: null,
  startboxesSets: [
    { startboxes: [west, east, { left: 0.4, top: 0, right: 0.6, bottom: 1 }].map(rect => ({ poly: [], rect })) },
    { startboxes: [
      { rect: west, poly: [{ x: 0, y: 0 }, { x: 40, y: 100 }, { x: 0, y: 200 }] },
      { rect: east, poly: [] },
    ] },
  ],
};

function makeScavState(options: Record<string, string> = {}): RoomState {
  return {
    roomId: 'scav-1', title: 'Last Stand', mode: 'custom', createdAt: '2026-12-20T00:00:00Z',
    hasPasscode: false, replay: null, targetFrame: 0, maxAIsPerWorker: 24, matchStatus: 'IDLE',
    members: [
      { memberId: 'host', displayName: 'Ada', isHost: true, isEditor: false, claimedPlayerNum: 0, ready: true, connected: true },
      { memberId: 'guest', displayName: 'Max', isHost: false, isEditor: false, claimedPlayerNum: null, ready: false, connected: true },
    ],
    slots: [
      {
        playerNum: 0, originalName: 'Ada', teamId: 0, allyTeamId: 0, originalStatus: 'active',
        lastCommandFrame: null, mode: 'human', claimedByMemberId: 'host', claimedByName: 'Ada',
      },
      {
        playerNum: 1, originalName: 'ScavengersAI_1', teamId: 1, allyTeamId: 1, originalStatus: 'active',
        lastCommandFrame: null, mode: 'ai', aiShortName: 'ScavengersAI', aiKind: 'lua',
        claimedByMemberId: null, claimedByName: null,
      },
    ],
    customLobby: {
      gameMode: 'scav', title: 'Last Stand', engineVersion: '2026', gameType: 'Beyond All Reason',
      mapName: map.springName, startPosType: 2, startBoxPresetIndex: 1,
      allyTeams: [
        { allyTeamId: 0, name: 'Defenders', startBox: west },
        { allyTeamId: 1, name: 'Scavengers', startBox: east },
      ],
      mapOptions: {}, modOptions: { ...SCAV_DEFAULT_MOD_OPTIONS, ...options },
    },
  };
}

const originalDocument = globalThis.document;
const originalWindow = globalThis.window;

afterEach(() => {
  vi.unstubAllGlobals();
  globalThis.document = originalDocument;
  globalThis.window = originalWindow;
});

describe('Scavenger Siege lobby', () => {
  it('waits for a map, retries an empty catalog and creates the selected preset with two start boxes', async () => {
    const { root } = createFakeDom();
    const onEnterRoom = vi.fn();
    const glitters = { ...map, springName: 'All That Glitters v10', fileName: 'glitters.sd7' };
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ maps: [] }))
      .mockResolvedValueOnce(Response.json({ maps: [map, glitters] }))
      .mockResolvedValueOnce(Response.json({ roomId: 'scav-1', memberId: 'host', state: makeScavState() }));
    vi.stubGlobal('fetch', request);
    new CreateRoomView(root, {
      initialInviteRoomId: null, initialHostAuthenticated: true, playerName: 'Ada', onEnterRoom,
    });
    findNodes(root, n => n.attrs['data-host-mode-tab'] === 'scav')[0].click();
    const select = findNodes(root, n => n.attrs.id === 'scav-map')[0];
    const form = findNodes(root, n => n.tagName === 'FORM')[0];
    await vi.waitFor(() => expect(collectAllText(select)).toContain('Maps unavailable'));
    form.dispatch('submit');
    expect(request).toHaveBeenCalledTimes(1);
    findNodes(root, n => n.textContent === 'Retry')[0].click();
    await vi.waitFor(() => expect(select.value).toBe(glitters.springName));
    select.value = map.springName;
    select.dispatch('change');
    findNodes(root, n => n.attrs['data-scav-preset'] === 'onslaught')[0].click();
    form.dispatch('submit');
    await vi.waitFor(() => expect(onEnterRoom).toHaveBeenCalledOnce());
    const [url, init] = request.mock.calls[2];
    expect(url).toBe('/api/rooms');
    expect(init?.method).toBe('POST');
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({
      mode: 'custom', gameMode: 'scav', title: 'Scavenger Siege', hostName: 'Ada',
      mapName: map.springName, mapFileName: map.fileName, startPosType: 2, startBoxPresetIndex: 1,
      allyTeams: [
        {
          allyTeamId: 0, name: 'Defenders', startBox: west,
          startPoly: [{ x: 0, y: 0 }, { x: 0.2, y: 0.5 }, { x: 0, y: 1 }],
        },
        { allyTeamId: 1, name: 'Scavengers', startBox: east },
      ],
      modOptions: SCAV_PRESETS.find(p => p.id === 'onslaught')!.modOptions,
    });
    expect(body).not.toHaveProperty('bots');
  });

  it('shows the forecast and sends a preset or individual edits without clearing unrelated settings', () => {
    const { root } = createFakeDom();
    const onSetModOptions = vi.fn();
    const panel = new ModOptionsPanel(root, { onSetModOptions });
    panel.render(makeScavState(), true, false);
    const summary = () => collectAllText(root.querySelector('.scav-summary'));
    expect(summary()).toContain('Grace period 3 min');
    expect(summary()).toContain('Boss ETA ~58 min');
    expect(root.querySelector('.tier-start-bar')).toBeTruthy();
    expect(root.querySelector('.modoptions-tabs')?.getAttribute('aria-label')).toBe('Siege settings');
    expect(root.querySelector('.presets-toolbar-wrap')).toBeNull();
    for (const preset of SCAV_PRESETS) {
      const button = findNodes(root, n => n.attrs['data-scav-preset'] === preset.id)[0];
      expect(button.attrs.type).toBe('button');
      button.click();
      expect(onSetModOptions).toHaveBeenLastCalledWith({ updates: preset.modOptions, presetName: null });
    }

    panel.render(makeScavState({ scav_endless: '1', scav_boss_count: '4', siege_wave_air: '0' }), true, false);
    expect(summary()).toContain('Custom');
    expect(summary()).toContain('Bosses per round 4');
    expect(summary()).toContain('Special strikes 3 / 4');
    const control = (key: string) => findNodes(root, n => n.attrs.id === `scav-${key}`)[0];
    const health = control('siege_hp');
    onSetModOptions.mockClear();
    health.value = '1.25';
    health.dispatch('input');
    expect(health.attrs['aria-valuetext']).toBe('1.25×');
    expect(onSetModOptions).not.toHaveBeenCalled();
    health.dispatch('change');
    const difficulty = control('scav_difficulty');
    difficulty.value = 'veryhard';
    difficulty.dispatch('change');
    const air = control('siege_wave_air');
    expect(air.attrs['aria-label']).toBeUndefined();
    expect(air.checked).toBe(false);
    air.checked = true;
    air.dispatch('change');
    root.querySelector<HTMLButtonElement>('.scav-strikes-none')!.click();
    root.querySelector<HTMLButtonElement>('.scav-strikes-all')!.click();
    expect(onSetModOptions.mock.calls.map(([patch]) => patch.updates)).toEqual([
      { siege_hp: '1.25' }, { scav_difficulty: 'veryhard' }, { siege_wave_air: '1' },
      Object.fromEntries(SCAV_STRIKES.map(s => [s.key, '0'])),
      Object.fromEntries(SCAV_STRIKES.map(s => [s.key, '1'])),
    ]);
    panel.destroy();
  });

  it.each([
    { canEdit: false, matchStatus: 'IDLE' },
    { canEdit: true, matchStatus: 'LIVE' },
  ] as const)('keeps settings visible and read-only for $matchStatus with canEdit=$canEdit', ({ canEdit, matchStatus }) => {
    const { root } = createFakeDom();
    const onSetModOptions = vi.fn();
    const panel = new ModOptionsPanel(root, { onSetModOptions });
    panel.render({ ...makeScavState(), matchStatus }, canEdit, canEdit);
    expect(collectAllText(root.querySelector('.scav-summary'))).toContain('Siege');
    expect(collectAllText(root)).not.toContain('Load JSON');
    const economy = findNodes(root, n => n.attrs['aria-controls'] === 'scav-section-economy')[0];
    economy.click();
    expect(economy.attrs['aria-pressed']).toBe('true');
    for (const { key } of SCAV_OPTIONS) {
      const control = findNodes(root, n => n.attrs.id === `scav-${key}`)[0];
      expect(control.attrs.disabled, key).toBe('');
      control.dispatch('change');
    }
    const buttons = findNodes(root, n => n.attrs['data-scav-preset'] !== undefined ||
      n.classList.contains('scav-strikes-all') || n.classList.contains('scav-strikes-none'));
    expect(buttons).toHaveLength(SCAV_PRESETS.length + 2);
    for (const button of buttons) {
      expect(button.attrs.disabled).toBe('');
      button.click();
    }
    expect(onSetModOptions).not.toHaveBeenCalled();
    panel.destroy();
  });

  it('exports only siege rules and rejects other modes, unsupported options and invalid values on import', () => {
    const { root } = createFakeDom();
    const panel = new ModOptionsPanel(root, { onSetModOptions: vi.fn() });
    const modOptions = { ...SCAV_DEFAULT_MOD_OPTIONS, siege_hp: '1.25' };
    panel.render(makeScavState({ ...modOptions, map_waterlevel: '20' }), true);
    const rules = { name: 'Extra armor', modOptions };
    const name = findNodes(root, n => n.attrs.id === 'scav-rules-name')[0];
    name.value = rules.name;
    name.dispatch('input');
    const save = findNodes(root, n => n.textContent === 'Save JSON')[0];
    const href = (save as unknown as HTMLAnchorElement).href;
    expect(parseScavRules(decodeURIComponent(href.split(',')[1]))).toEqual(rules);
    for (const invalid of [{}, { ...modOptions, td_lives: '100' }, { ...modOptions, siege_hp: '99' }]) {
      expect(() => parseScavRules(JSON.stringify({ ...rules, modOptions: invalid }))).toThrow();
    }
    panel.destroy();
  });

  it('offers standard and Siege units while excluding other modes from the custom unit picker', () => {
    const { root, body } = createFakeDom();
    const onUpdateCustomConfig = vi.fn();
    const panel = new ModOptionsPanel(root, { onSetModOptions: vi.fn(), onUpdateCustomConfig });
    panel.setCustomUnitsCatalog([
      {
        id: 'zzz_tank', name: 'Standard tank', kind: 'unit', description: '',
        options: [{ key: 'armor', type: 'bool', label: 'Extra armor', default: false }],
      },
      { id: 'zzz_tower', name: 'Siege tower', kind: 'building', description: '', modes: ['scav'] },
      { id: 'zzz_td_wall', name: 'TD wall', kind: 'building', description: '', modes: ['td'] },
    ]);
    const state = makeScavState();
    state.customLobby!.enabledCustomUnits = ['zzz_tank'];
    panel.render(state, true);
    root.querySelector<HTMLButtonElement>('.cu-manage-btn')!.click();
    const choices = collectAllText(body);
    expect(choices).toContain('Standard tank');
    expect(choices).toContain('Siege tower');
    expect(choices).not.toContain('TD wall');
    expect(body.querySelector('.mutator-unit-options-btn')).toBeNull();
    const tower = findNodes(body, n => n.attrs.id === 'mutator-unit-toggle-zzz_tower')[0];
    tower.checked = true;
    tower.dispatch('change');
    expect(onUpdateCustomConfig).toHaveBeenCalledWith({ enabledCustomUnits: ['zzz_tank', 'zzz_tower'] });
    panel.destroy();
  });

  it('requires a ready defender even though the automatic opponent is already seated', () => {
    const state = makeScavState();
    const readiness = () => getMatchStartReadiness(state, 'host', true);
    expect(readiness().canStart).toBe(true);
    state.members[0].ready = false;
    expect(readiness().canStart).toBe(false);
    state.members[0].claimedPlayerNum = null;
    state.slots.shift();
    expect(readiness()).toMatchObject({ aiSlotCount: 1, hasParticipants: false, canStart: false });
    expect(readiness().startDisabledReason).toContain('defender');
  });

  it('counts only defenders in match control and hides AI worker estimates', () => {
    const { root } = createFakeDom();
    Object.assign(window, { location: { origin: 'https://play.example.com' } });
    const panel = new LaunchPanel(root, {
      onSetReady: vi.fn(), onStartMatch: vi.fn(), onForceStart: vi.fn(), onStopMatch: vi.fn(),
    });
    panel.render(makeScavState(), 'host', '', true);
    findNodes(root, n => n.attrs['aria-label'] === 'Expand Match Control panel')[0].click();
    expect(collectAllText(root.querySelector('.member-list'))).toContain('Defender');
    expect(root.querySelector('.ready-counter')?.textContent).toBe('1/1 seated ready');
    expect(collectAllText(root)).not.toContain('Lua AI');
    panel.destroy();
  });

  it('keeps the AI out of editable seats and lets an unseated guest join the defenders', () => {
    const { root } = createFakeDom();
    const onMoveToTeam = vi.fn();
    const board = new RosterBoard(root, {
      onClaimSlot: vi.fn(), onJoinSpectator: vi.fn(), onUnclaimSlot: vi.fn(),
      onSetSlotMode: vi.fn(), onSetAllUnclaimedMode: vi.fn(), onMoveToTeam,
      onSetAllyTeamCount: vi.fn(), onSetFfa: vi.fn(), onBalanceTeams: vi.fn(),
      onAddAiSlot: vi.fn(), onRemoveSlot: vi.fn(), onUpdateSlotSettings: vi.fn(),
    });
    const state = makeScavState();
    board.render(state, 'host', true);
    expect(collectAllText(root)).toContain('Scavengers');
    const grid = collectAllText(root.querySelector('.ally-grid'));
    expect(grid).toContain('Defenders');
    expect(grid).toContain('Ada');
    expect(grid).not.toContain('Scavengers');
    expect(root.querySelector('.format-segmented-control')).toBeNull();
    expect(root.querySelector('.add-bot-trigger')).toBeNull();
    expect(findNodes(root, n => n.attrs.draggable === 'true')).toHaveLength(0);
    const joinButtons = () => findNodes(root, n => n.tagName === 'BUTTON' && collectAllText(n).includes('Join Defenders'));
    expect(joinButtons()).toHaveLength(0);

    board.render(state, 'guest', false);
    expect(joinButtons()).toHaveLength(1);
    joinButtons()[0].click();
    expect(onMoveToTeam).toHaveBeenCalledWith(0);
  });

  it('falls back to opposing boxes when the map has no compatible layout', () => {
    const layout = scavStartLayout({ ...map, startboxesSets: [map.startboxesSets[0]] });
    expect(layout.startBoxPresetIndex).toBeNull();
    expect(layout.startBoxesSetEncoded).toBeNull();
    expect(layout.allyTeams.map(team => team.name)).toEqual(['Defenders', 'Scavengers']);
    const [a, b] = layout.allyTeams;
    expect(a.startBox.right).toBeLessThan(b.startBox.left);
  });

  it('keeps the map selectable, restricts layouts to two sides and preserves the original preset index', () => {
    const { root } = createFakeDom();
    window.requestAnimationFrame = () => 0;
    vi.stubGlobal('Image', class {});
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
    const onUpdateCustomConfig = vi.fn();
    const panel = new MapAndBoxesPanel(root, { onUpdateCustomConfig });
    panel.setMapCatalog([map]);
    const state = makeScavState();
    panel.render(state, '', true);
    const briefing = () => collectAllText(root.querySelector('.scav-briefing'));
    expect(briefing()).toContain('Scavenger Siege');
    expect(briefing()).toContain('1 boss ~58 min');
    expect(root.querySelector('.startpos-select')).toBeNull();
    expect(root.querySelector('.map-wl-btn')).toBeNull();
    expect(collectAllText(root)).not.toMatch(/4 Corners|3-Team/);
    const browse = () => findNodes(root, n => n.textContent === 'Browse Maps')[0];
    expect(browse().attrs.disabled).toBeUndefined();
    findNodes(root, n => n.textContent === '2-Team')[0].click();
    expect(onUpdateCustomConfig).toHaveBeenCalledWith(expect.objectContaining({
      startBoxPresetIndex: 1,
      allyTeams: [expect.objectContaining({ startBox: west }), expect.objectContaining({ startBox: east })],
    }));

    panel.render(makeScavState({ scav_endless: '1', scav_scavstart: 'avoid' }), '', false);
    expect(briefing()).toContain('harder invasion');
    expect(collectAllText(root)).toContain('anywhere away from your units');
    expect(browse()).toBeUndefined();
    expect(root.querySelector('.startbox-preset-strip')).toBeNull();
    panel.render({ ...state, matchStatus: 'LIVE' }, '', true);
    expect(browse().attrs.disabled).toBe('');
    panel.destroy();
  });
});
