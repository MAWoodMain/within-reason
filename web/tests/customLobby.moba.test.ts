import { createFakeDom, findNodes, collectAllText } from './fakeDom.js';
import { describe, expect, it } from 'vitest';
import { type BarMutatorCatalogEntry, type RoomState } from '@within-reason/shared';
import { createCustomRoom } from '../src/api.js';
import { ModOptionsPanel } from '../src/components/ModOptionsPanel.js';
import { RosterBoard } from '../src/components/RosterBoard.js';
import {
  filterUnitMutatorPacks,
  isMobaRoom,
  MOBA_LANES,
  MOBA_MAP_NAME,
  MOBA_MATCH_SETTINGS_SCHEMA,
  MOBA_MAX_PLAYERS_PER_SIDE,
} from '../src/customLobbyLogic.js';
import { mockJsonFetch } from './fixtures/customLobby.js';

describe('MOBA mode constants, helpers, API, and lobby components', () => {
  function makeMobaState(
    overrides: Partial<RoomState> = {},
    modOptions: Record<string, string> = {},
  ): RoomState {
    return {
      roomId: 'moba-1',
      title: "Summoner's Rift MOBA",
      mode: 'custom',
      createdAt: '2026-01-01T00:00:00.000Z',
      hasPasscode: true,
      replay: null,
      targetFrame: 0,
      maxAIsPerWorker: 24,
      slots: [],
      members: [],
      matchStatus: 'IDLE',
      customLobby: {
        title: "Summoner's Rift MOBA",
        engineVersion: '2026',
        gameType: 'Beyond All Reason',
        gameMode: 'moba',
        mapName: MOBA_MAP_NAME,
        startPosType: 0,
        allyTeams: [
          {
            allyTeamId: 0,
            name: 'Blue Side (SW)',
            startBox: { left: 0, top: 0.7, right: 0.3, bottom: 1 },
          },
          {
            allyTeamId: 1,
            name: 'Red Side (NE)',
            startBox: { left: 0.7, top: 0, right: 1, bottom: 0.3 },
          },
        ],
        startBoxPresetIndex: null,
        modOptions,
        mapOptions: {},
      },
      ...overrides,
    };
  }

  it('exports MOBA constants, lanes, and 8 match setting descriptors', () => {
    expect(MOBA_MAP_NAME).toBe('Rifted_V2');
    expect(MOBA_MAX_PLAYERS_PER_SIDE).toBe(5);
    expect(MOBA_LANES).toEqual([
      { key: 'top', label: 'Top', short: 'Top' },
      { key: 'jungle', label: 'Jungle', short: 'Jgl' },
      { key: 'mid', label: 'Mid', short: 'Mid' },
      { key: 'bot', label: 'Bot', short: 'Bot' },
      { key: 'support', label: 'Support', short: 'Sup' },
    ]);

    expect(MOBA_MATCH_SETTINGS_SCHEMA).toHaveLength(8);
    expect(MOBA_MATCH_SETTINGS_SCHEMA.map((s) => s.key)).toEqual([
      'startmetal',
      'moba_passive_metal',
      'moba_wave_interval',
      'moba_respawn_scale',
      'moba_tower_scale',
      'moba_buff_duration',
      'moba_commander_mode',
      'moba_turret_plating',
    ]);
    expect(MOBA_MATCH_SETTINGS_SCHEMA.map((s) => s.default)).toEqual([
      '1000',
      '4',
      '30',
      '1.0',
      '1.0',
      '120',
      'standard',
      '1',
    ]);
  });

  it('detects MOBA rooms accurately via isMobaRoom', () => {
    expect(isMobaRoom(null)).toBe(false);
    expect(isMobaRoom(undefined)).toBe(false);
    expect(isMobaRoom(makeMobaState({ mode: 'resume' }))).toBe(false);

    const standardCustom = makeMobaState();
    standardCustom.customLobby = {
      ...standardCustom.customLobby!,
      gameMode: 'standard',
    };
    expect(isMobaRoom(standardCustom)).toBe(false);

    const unspecifiedCustom = makeMobaState();
    delete unspecifiedCustom.customLobby!.gameMode;
    expect(isMobaRoom(unspecifiedCustom)).toBe(false);

    expect(isMobaRoom(makeMobaState())).toBe(true);
  });

  it('excludes mode packs in filterUnitMutatorPacks', () => {
    const catalog: BarMutatorCatalogEntry[] = [
      {
        id: 'custom-units-a',
        name: 'Units A',
        version: '1.0.0',
        description: 'Unit pack',
        kind: 'units',
        units: [],
      },
      {
        id: 'legacy-units',
        name: 'Legacy Units',
        version: '1.0.0',
        description: 'Unspecified kind defaults to units',
        units: [],
      },
      {
        id: 'moba-rift-mode',
        name: 'MOBA Rift Mode',
        version: '1.0.0',
        description: 'Game mode pack',
        kind: 'mode',
        units: [],
      },
    ];
    expect(filterUnitMutatorPacks(catalog).map((p) => p.id)).toEqual([
      'custom-units-a',
      'legacy-units',
    ]);
  });

  it('sends gameMode and bots in createCustomRoom payload', async () => {
    const spy = mockJsonFetch(201, {
      roomId: 'moba-1',
      hostToken: 'ht',
      memberId: 'm1',
      state: makeMobaState(),
    });
    await createCustomRoom({
      passcode: 'rift123',
      hostName: 'MidLaner',
      title: "Summoner's Rift MOBA",
      mapName: MOBA_MAP_NAME,
      gameMode: 'moba',
      modOptions: { moba_commander_mode: 'hero_only' },
      bots: [
        {
          allyTeamId: 1,
          aiShortName: 'BARb',
          aiKind: 'skirmish',
          aiOptions: { profile: 'medium' },
          lane: 'mid',
        },
      ],
    });
    expect(spy).toHaveBeenCalledWith('/api/rooms', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'custom',
        passcode: 'rift123',
        hostName: 'MidLaner',
        title: "Summoner's Rift MOBA",
        mapName: 'Rifted_V2',
        gameMode: 'moba',
        modOptions: { moba_commander_mode: 'hero_only' },
        bots: [
          {
            allyTeamId: 1,
            aiShortName: 'BARb',
            aiKind: 'skirmish',
            aiOptions: { profile: 'medium' },
            lane: 'mid',
          },
        ],
      }),
    });
  });

  it('renders 8 MOBA settings and filters out mode packs from Extra Custom Units in ModOptionsPanel', () => {
    const { root, body } = createFakeDom();
    const updates: Array<Record<string, string | null>> = [];
    const panel = new ModOptionsPanel(root, {
      onSetModOptions: (params) => {
        updates.push(params.updates);
      },
    });

    panel.setMutatorCatalog([
      {
        id: 'moba-mode-pack',
        name: 'MOBA Mode Pack',
        version: '1.0.0',
        description: 'Internal mode pack',
        kind: 'mode',
        units: [
          {
            id: 'moba_nexus',
            name: 'Nexus',
            kind: 'building',
            description: 'Mode structure',
          },
        ],
      },
      {
        id: 'extra-units',
        name: 'Extra Units',
        version: '1.0.0',
        description: 'Custom units',
        kind: 'units',
        units: [
          {
            id: 'arc_spire',
            name: 'Arc Spire',
            kind: 'building',
            category: 'defense',
            description: 'Tesla tower',
            modes: ['standard', 'moba'],
          },
        ],
      },
    ]);

    panel.render(makeMobaState({}, { moba_turret_plating: '1' }), true);

    const text = collectAllText(root);
    expect(text).toContain('MOBA Match Settings');
    expect(text).toContain('Extra Custom Units');
    expect(findNodes(root, (n) => n.className.includes('moba-setting-card'))).toHaveLength(8);

    // Toggle turret plating off -> emits '0'
    const platingCheckbox = findNodes(
      root,
      (n) => n.attrs.id === 'moba-opt-moba_turret_plating',
    )[0];
    platingCheckbox.checked = false;
    platingCheckbox.dispatch('change');
    expect(updates[0]).toEqual({ moba_turret_plating: '0' });

    // Open Extra Custom Units modal -> Nexus (kind: 'mode') excluded, Arc Spire included
    findNodes(root, (n) => n.className.includes('cu-manage-btn'))[0].click();
    const modalText = collectAllText(body);
    expect(modalText).toContain('Arc Spire');
    expect(modalText).not.toContain('Nexus');
    panel.destroy();
  });

  it('enforces 2-side N / 5 capacity, disables + Add Bot at 5, and emits lane updates in RosterBoard', () => {
    const { root } = createFakeDom();
    const slotUpdates: Array<{ playerNum?: number; lane?: string | null }> = [];
    const board = new RosterBoard(root, {
      onClaimSlot: () => {},
      onJoinSpectator: () => {},
      onUnclaimSlot: () => {},
      onSetSlotMode: () => {},
      onSetAllUnclaimedMode: () => {},
      onUpdateSlotSettings: (params) => {
        slotUpdates.push({ playerNum: params.playerNum, lane: params.lane });
      },
    });

    const blueSlots = [
      {
        playerNum: 0,
        originalName: 'Host',
        teamId: 0,
        allyTeamId: 0,
        originalStatus: 'active' as const,
        lastCommandFrame: null,
        mode: 'human' as const,
        claimedByMemberId: 'm1',
        claimedByName: 'Host',
        lane: 'mid' as const,
      },
      {
        playerNum: 1,
        originalName: 'Ally2',
        teamId: 1,
        allyTeamId: 0,
        originalStatus: 'active' as const,
        lastCommandFrame: null,
        mode: 'human' as const,
        claimedByMemberId: 'm2',
        claimedByName: 'Ally2',
        lane: 'top' as const,
      },
      {
        playerNum: 2,
        originalName: 'Bot3',
        teamId: 2,
        allyTeamId: 0,
        originalStatus: 'active' as const,
        lastCommandFrame: null,
        mode: 'ai' as const,
        claimedByMemberId: null,
        claimedByName: null,
        aiShortName: 'BARb',
      },
      {
        playerNum: 3,
        originalName: 'Bot4',
        teamId: 3,
        allyTeamId: 0,
        originalStatus: 'active' as const,
        lastCommandFrame: null,
        mode: 'ai' as const,
        claimedByMemberId: null,
        claimedByName: null,
        aiShortName: 'BARb',
      },
      {
        playerNum: 4,
        originalName: 'Bot5',
        teamId: 4,
        allyTeamId: 0,
        originalStatus: 'active' as const,
        lastCommandFrame: null,
        mode: 'ai' as const,
        claimedByMemberId: null,
        claimedByName: null,
        aiShortName: 'BARb',
      },
    ];
    const redSlots = [
      {
        playerNum: 5,
        originalName: 'RedBot',
        teamId: 5,
        allyTeamId: 1,
        originalStatus: 'active' as const,
        lastCommandFrame: null,
        mode: 'ai' as const,
        claimedByMemberId: null,
        claimedByName: null,
        aiShortName: 'BARb',
        lane: 'jungle' as const,
      },
    ];

    const state = makeMobaState({
      slots: [...blueSlots, ...redSlots],
      members: [
        {
          memberId: 'm1',
          displayName: 'Host',
          isHost: true,
          isEditor: false,
          ready: false,
          connected: true,
          claimedPlayerNum: 0,
        },
        {
          memberId: 'm2',
          displayName: 'Ally2',
          isHost: false,
          isEditor: false,
          ready: false,
          connected: true,
          claimedPlayerNum: 1,
        },
      ],
    });

    // As Host: sees 5 / 5 & disabled + Add Bot on Blue, 1 / 5 & enabled + Add Bot on Red, no FFA
    board.render(state, 'm1', true);
    const text = collectAllText(root);
    expect(text).toContain('Blue Side (SW)');
    expect(text).toContain('Red Side (NE)');
    expect(text).toContain('5 / 5');
    expect(text).toContain('1 / 5');
    expect(text).not.toContain('Free-For-All');

    const addBotBtns = findNodes(root, (n) =>
      n.className.includes('add-bot-trigger'),
    );
    expect(addBotBtns).toHaveLength(2);
    expect(addBotBtns[0].getAttribute('disabled')).toBe('');
    expect(addBotBtns[1].getAttribute('disabled')).toBeNull();

    // Host updates slot 0 lane to 'support'
    const hostLaneSelects = findNodes(root, (n) =>
      n.className.includes('moba-lane-select'),
    );
    expect(hostLaneSelects).toHaveLength(6);
    hostLaneSelects[0].value = 'support';
    hostLaneSelects[0].dispatch('change');
    expect(slotUpdates[0]).toEqual({ playerNum: 0, lane: 'support' });

    // As non-host m2: editable select ONLY on own slot (1), read-only badges on others
    board.render(state, 'm2', false);
    const m2Selects = findNodes(root, (n) =>
      n.className.includes('moba-lane-select'),
    );
    const m2Badges = findNodes(root, (n) =>
      n.className.includes('moba-lane-badge'),
    );
    expect(m2Selects).toHaveLength(1);
    expect(m2Badges).toHaveLength(5);
    m2Selects[0].value = '';
    m2Selects[0].dispatch('change');
    expect(slotUpdates[1]).toEqual({ playerNum: 1, lane: null });
  });
});
