import { type FakeNode, createFakeDom, findNodes, collectAllText } from './fakeDom.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  TIER_START_CUSTOM_T3_UNITS,
  TIER_START_RECOMMENDED_T4_UNITS,
  TIER_START_REQUIRED_T4_UNITS,
  type BarMapCatalogEntry,
  type BarMutatorCatalogEntry,
  type BarMutatorUnitSummary,
  type LobbyPresetBot,
  type ModOptionSchema,
  type ModOptionSection,
  type RoomState,
  type TierStartBranch,
  type TierStartConfig,
} from '@within-reason/shared';

import {
  createCustomRoom,
  deletePreset,
  fetchLaunchPayload,
  fetchMapCatalog,
  fetchModOptionsCatalog,
  fetchMutatorCatalog,
  fetchPresets,
  getCatalogMinimapUrl,
  importChobbyPresets,
  savePreset,
} from '../src/api.js';
import { CreateRoomView } from '../src/components/CreateRoom.js';
import {
  buildLauncherHelpModalBody,
  LAUNCHER_STATE_STORAGE_KEY,
  loadLauncherState,
  saveLauncherState,
} from '../src/components/LauncherDownloadBox.js';
import {
  LaunchPanel,
  ACTIVE_LAUNCH_STORAGE_KEY,
} from '../src/components/LaunchPanel.js';
import {
  MapAndBoxesPanel,
  type MapConfigUpdatePayload,
} from '../src/components/MapAndBoxesPanel.js';
import {
  CUSTOM_UNIT_CATEGORIES,
  ModOptionsPanel,
  resolveCustomUnitCategory,
} from '../src/components/ModOptionsPanel.js';
import { ReplayPreview } from '../src/components/ReplayPreview.js';
import { RosterBoard } from '../src/components/RosterBoard.js';
import { TimelinePicker } from '../src/components/TimelinePicker.js';
import {
  buildSyntheticStartBoxes,
  clampPointToMap,
  clampStartBoxRect,
  computeLockedModOptionKeys,
  countModifiedModOptions,
  CUSTOM_UNIT_OPT_PREFIX,
  customUnitModOptionKey,
  decodeTweakBase64,
  deriveCustomUnitGroups,
  filterCustomUnitsForMode,
  encodeTweakBase64,
  filterMapCatalog,
  filterModOptions,
  filterUnitMutatorPacks,
  findBestStartboxSetIndex,
  formatRelativePlayedTime,
  formatTierStartPreview,
  getEffectiveModOptionValues,
  getNextAvailableTweakKey,
  getTierStartReadiness,
  getTweakSlots,
  isCustomUnitModOptionKey,
  isMobaRoom,
  isSeaBranchAllowed,
  mergeUnitsForTierEnable,
  MOBA_LANES,
  MOBA_MAP_NAME,
  MOBA_MATCH_SETTINGS_SCHEMA,
  MOBA_MAX_PLAYERS_PER_SIDE,
  nextTeamColor,
  normalizePolyPoints,
  normalizeStartBoxFromDrag,
  polygonBoundingRect,
  simplifyStartPolygon,
  sortMapCatalog,
  sortModOptionSections,
  TIER_START_BRANCHES,
  toggleCustomUnitGroup,
} from '../src/customLobbyLogic.js';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
const originalWindow = globalThis.window;

afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
  globalThis.window = originalWindow;
  vi.restoreAllMocks();
});

function mockJsonFetch(status: number, body: unknown) {
  const spy = vi.fn<typeof fetch>(async () => {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  globalThis.fetch = spy;
  return spy;
}

describe('customLobbyLogic tweakdefs base64 encode/decode', () => {
  it('round-trips Lua source including UTF-8 and handles standard + base64url strings', () => {
    const lua = '{\n  -- Buff commanders ×2\n  armcom = { health = 6000 },\n}';
    const encoded = encodeTweakBase64(lua);
    expect(encoded).not.toContain('+');
    expect(encoded).not.toContain('/');
    expect(encoded).not.toContain('=');
    expect(decodeTweakBase64(encoded)).toBe(lua);

    // Standard padded base64 decoding
    const stdB64 = Buffer.from(lua, 'utf8').toString('base64');
    expect(decodeTweakBase64(stdB64)).toBe(lua);

    // Empty / invalid gracefully return empty string
    expect(decodeTweakBase64('')).toBe('');
    expect(decodeTweakBase64('   ')).toBe('');
    expect(decodeTweakBase64('%%%not_base64%%%')).toBe('');
  });

  it('extracts active tweakdefs/tweakunits slots and finds next available slot key', () => {
    const modOptions: Record<string, string> = {
      tweakdefs: encodeTweakBase64('return { a = 1 }'),
      tweakdefs2: encodeTweakBase64('return { b = 2 }'),
      tweakunits: encodeTweakBase64('return { c = 3 }'),
    };

    const defs = getTweakSlots(modOptions, 'tweakdefs');
    expect(defs.map((s) => s.key)).toEqual(['tweakdefs', 'tweakdefs2']);
    expect(defs[0].decoded).toBe('return { a = 1 }');
    expect(defs[1].decoded).toBe('return { b = 2 }');

    expect(getNextAvailableTweakKey(modOptions, 'tweakdefs')).toBe('tweakdefs1');
    expect(getNextAvailableTweakKey(modOptions, 'tweakunits')).toBe('tweakunits1');

    const full: Record<string, string> = { tweakdefs: 'x' };
    for (let i = 1; i <= 29; i += 1) {
      full[`tweakdefs${i}`] = 'x';
    }
    expect(getNextAvailableTweakKey(full, 'tweakdefs')).toBeNull();
  });
});

describe('customLobbyLogic ModOption lock/unlock rules & filtering', () => {
  const sampleOptions: ModOptionSchema[] = [
    {
      key: 'ranked_mode',
      name: 'Ranked Mode',
      desc: 'Locks experimental units',
      section: 'gameplay',
      type: 'bool',
      def: false,
      lock: ['exp_units'],
    },
    {
      key: 'exp_units',
      name: 'Experimental Units',
      desc: 'Enable T3/T4',
      section: 'units',
      type: 'bool',
      def: true,
    },
    {
      key: 'scav_mode',
      name: 'Scavengers Mode',
      desc: 'Enable Scavengers wave mode',
      section: 'ai',
      type: 'list',
      def: 'disabled',
      items: [
        { key: 'disabled', name: 'Disabled', desc: 'Off' },
        {
          key: 'enabled',
          name: 'Enabled',
          desc: 'Waves enabled',
          unlock: ['scav_difficulty'],
        },
      ],
    },
    {
      key: 'scav_difficulty',
      name: 'Scavenger Difficulty',
      desc: 'Wave scaling',
      section: 'ai',
      type: 'number',
      def: 1.0,
      min: 0.5,
      max: 3.0,
      step: 0.1,
    },
    {
      key: 'hidden_dev_flag',
      name: 'Dev Flag',
      desc: 'Internal',
      section: '_DEV',
      type: 'bool',
      def: false,
      hidden: true,
    },
  ];

  it('computes conditional locks and unlocks from bool and list options', () => {
    // Default: ranked_mode=0 (exp_units unlocked), scav_mode=disabled (scav_difficulty locked)
    const defVals = getEffectiveModOptionValues(sampleOptions, {});
    const lockedDefault = computeLockedModOptionKeys(sampleOptions, defVals);
    expect(lockedDefault.has('exp_units')).toBe(false);
    expect(lockedDefault.has('scav_difficulty')).toBe(true);

    // Enable ranked_mode and scav_mode=enabled
    const customVals = getEffectiveModOptionValues(sampleOptions, {
      ranked_mode: '1',
      scav_mode: 'enabled',
    });
    const lockedCustom = computeLockedModOptionKeys(sampleOptions, customVals);
    expect(lockedCustom.has('exp_units')).toBe(true);
    expect(lockedCustom.has('scav_difficulty')).toBe(false);
  });

  it('counts modified options and filters by query, modifiedOnly, and hidden', () => {
    const overrides = {
      ranked_mode: '1',
      exp_units: '1', // matches def=true so not modified
    };
    expect(countModifiedModOptions(sampleOptions, overrides)).toBe(1);

    expect(
      filterModOptions(sampleOptions, '', false, overrides, false).map((o) => o.key),
    ).toEqual(['ranked_mode', 'exp_units', 'scav_mode', 'scav_difficulty']);

    expect(
      filterModOptions(sampleOptions, '', false, overrides, true).map((o) => o.key),
    ).toHaveLength(5);

    expect(
      filterModOptions(sampleOptions, '', true, overrides, false).map((o) => o.key),
    ).toEqual(['ranked_mode']);

    expect(
      filterModOptions(sampleOptions, 'scav', false, overrides, false).map((o) => o.key),
    ).toEqual(['scav_mode', 'scav_difficulty']);
  });
});

describe('customLobbyLogic map filtering & startbox clamping', () => {
  const maps: BarMapCatalogEntry[] = [
    {
      springName: 'Supreme Isthmus v2.1',
      displayName: 'Supreme Isthmus',
      fileName: 'supreme_isthmus_v2.1.sd7',
      author: 'Beherith',
      description: 'Classic 8v8',
      certified: true,
      width: 24,
      height: 16,
      playerCountMin: 2,
      playerCountMax: 16,
      mapLists: ['team', '8v8'],
      previewUrl: null,
      startboxesSets: [
        {
          maxPlayersPerStartbox: 8,
          startboxes: [
            { poly: [], rect: { left: 0, top: 0, right: 0.3, bottom: 1 } },
            { poly: [], rect: { left: 0.7, top: 0, right: 1, bottom: 1 } },
          ],
        },
        {
          maxPlayersPerStartbox: 4,
          startboxes: [
            { poly: [], rect: { left: 0, top: 0, right: 0.3, bottom: 0.5 } },
            { poly: [], rect: { left: 0.7, top: 0, right: 1, bottom: 0.5 } },
            { poly: [], rect: { left: 0, top: 0.5, right: 0.3, bottom: 1 } },
            { poly: [], rect: { left: 0.7, top: 0.5, right: 1, bottom: 1 } },
          ],
        },
      ],
    },
    {
      springName: 'Comet Catcher Redux v3.1',
      displayName: 'Comet Catcher Redux',
      fileName: 'comet_catcher_v3.1.sd7',
      author: 'IceXuick',
      description: '1v1 duel',
      certified: true,
      width: 14,
      height: 14,
      playerCountMin: 2,
      playerCountMax: 2,
      mapLists: ['1v1'],
      previewUrl: null,
      startboxesSets: [],
    },
    {
      springName: 'Chaos Ring v1.0',
      displayName: 'Chaos Ring',
      fileName: 'chaos_ring_v1.0.sd7',
      author: 'Community',
      description: 'FFA arena',
      certified: false,
      width: 16,
      height: 16,
      playerCountMin: 3,
      playerCountMax: 8,
      mapLists: ['ffa'],
      previewUrl: null,
      startboxesSets: [],
    },
  ];

  it('filters map catalog by category and multi-term query', () => {
    expect(filterMapCatalog(maps, '', 'all')).toHaveLength(3);
    expect(filterMapCatalog(maps, '', 'certified')).toHaveLength(2);
    expect(filterMapCatalog(maps, '', '1v1').map((m) => m.springName)).toEqual([
      'Comet Catcher Redux v3.1',
    ]);
    expect(filterMapCatalog(maps, '', 'team').map((m) => m.springName)).toEqual([
      'Supreme Isthmus v2.1',
      'Chaos Ring v1.0',
    ]);
    expect(filterMapCatalog(maps, '', 'ffa').map((m) => m.springName)).toEqual([
      'Supreme Isthmus v2.1',
      'Chaos Ring v1.0',
    ]);
    expect(filterMapCatalog(maps, 'beherith isthmus', 'all')).toHaveLength(1);
  });

  it('clamps startbox rects to [0, 1] and enforces minimum 0.05 size', () => {
    expect(
      clampStartBoxRect({ left: -0.2, top: 0.99, right: 0.01, bottom: 1.4 }),
    ).toEqual({
      left: 0,
      top: 0.95,
      right: 0.05,
      bottom: 1,
    });

    expect(normalizeStartBoxFromDrag(0.8, 0.7, 0.2, 0.1)).toEqual({
      left: 0.2,
      top: 0.1,
      right: 0.8,
      bottom: 0.7,
    });

    // Zero-size click expands to minimum 0.05
    const pointBox = normalizeStartBoxFromDrag(0.5, 0.5, 0.5, 0.5);
    expect(pointBox.right - pointBox.left).toBeCloseTo(0.05, 5);
    expect(pointBox.bottom - pointBox.top).toBeCloseTo(0.05, 5);
  });

  it('builds synthetic start boxes and picks best official startbox set', () => {
    expect(buildSyntheticStartBoxes('n_vs_s', 2)).toEqual([
      { left: 0.02, top: 0.02, right: 0.98, bottom: 0.32 },
      { left: 0.02, top: 0.68, right: 0.98, bottom: 0.98 },
    ]);
    expect(buildSyntheticStartBoxes('4_corners', 4)).toHaveLength(4);

    expect(findBestStartboxSetIndex(maps[0], 2)).toBe(0);
    expect(findBestStartboxSetIndex(maps[0], 4)).toBe(1);
    expect(findBestStartboxSetIndex(maps[1], 2)).toBeNull();

    const cycled = nextTeamColor([0.22, 0.74, 0.97], 0);
    expect(cycled).toHaveLength(3);
    expect(cycled).not.toEqual([0.22, 0.74, 0.97]);
  });
});

describe('custom lobby API client endpoints', () => {
  it('calls createCustomRoom, catalog, and presets endpoints with expected payloads', async () => {
    const createSpy = mockJsonFetch(201, {
      roomId: 'custom-1',
      hostToken: 'ht',
      memberId: 'm1',
      state: {},
    });
    await createCustomRoom({
      hostSecret: 'sec',
      passcode: 'bar123',
      hostName: 'HostOne',
      title: 'Thursday Night BAR',
      mapName: 'Supreme Isthmus v2.1',
      startPosType: 2,
    });
    expect(createSpy).toHaveBeenCalledWith('/api/rooms', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Host-Secret': 'sec',
      },
      body: JSON.stringify({
        mode: 'custom',
        passcode: 'bar123',
        hostName: 'HostOne',
        title: 'Thursday Night BAR',
        mapName: 'Supreme Isthmus v2.1',
        startPosType: 2,
      }),
    });

    const mapsSpy = mockJsonFetch(200, { maps: [], fetchedAt: 1, source: 'local' });
    await fetchMapCatalog();
    expect(mapsSpy).toHaveBeenCalledWith('/api/catalog/maps', {
      credentials: 'same-origin',
    });

    expect(getCatalogMinimapUrl('Supreme Isthmus v2.1', 'tok+1')).toBe(
      '/api/catalog/minimap?map=Supreme%20Isthmus%20v2.1&token=tok%2B1',
    );

    const modOptsSpy = mockJsonFetch(200, {
      gameType: 'Beyond All Reason',
      engineVersion: '2026',
      source: 'fallback',
      sections: [],
      options: [],
      luaAIs: [],
      skirmishAIs: [],
    });
    await fetchModOptionsCatalog('BAR test');
    expect(modOptsSpy).toHaveBeenCalledWith(
      '/api/catalog/modoptions?gameType=BAR%20test',
      { credentials: 'same-origin' },
    );

    const presetsSpy = mockJsonFetch(200, { presets: [] });
    expect(await fetchPresets()).toEqual([]);
    expect(presetsSpy).toHaveBeenCalledWith('/api/presets', {
      credentials: 'same-origin',
    });

    const saveSpy = mockJsonFetch(200, { preset: { id: 'p1', name: 'Test' } });
    await savePreset({ name: 'Test', modOptions: { startmetal: '1000' } });
    expect(saveSpy).toHaveBeenCalledWith('/api/presets', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test', modOptions: { startmetal: '1000' } }),
    });

    const delSpy = mockJsonFetch(200, { ok: true });
    await deletePreset('p1');
    expect(delSpy).toHaveBeenCalledWith('/api/presets/p1', {
      method: 'DELETE',
      credentials: 'same-origin',
    });

    const importSpy = mockJsonFetch(200, { imported: [], count: 0 });
    await importChobbyPresets({ Preset1: { startmetal: 500 } });
    expect(importSpy).toHaveBeenCalledWith('/api/presets/import-chobby', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawJson: { Preset1: { startmetal: 500 } } }),
    });

    const mutatorsPayload = {
      units: [
        {
          id: 'zzz_test_bot',
          name: 'Test Bot',
          kind: 'unit',
          description: 'Fast experimental bot',
          modes: ['standard'],
        },
      ],
      mutators: [],
    };
    const mutatorsSpy = mockJsonFetch(200, mutatorsPayload);
    expect(await fetchMutatorCatalog()).toEqual(mutatorsPayload);
    expect(mutatorsSpy).toHaveBeenCalledWith('/api/catalog/mutators', {
      credentials: 'same-origin',
    });
  });
});

describe('ModOptionsPanel Custom Units Bar & Functional Modal', () => {
  const sampleCatalog: BarMutatorCatalogEntry[] = [
    {
      id: 'within-reason-test-pack',
      name: 'Within Reason Test Pack',
      version: 'custom-v1',
      description: 'Adds experimental test units and structures.',
      units: [
        {
          id: 'test_bot_1',
          name: 'Goliath Scout',
          kind: 'unit',
          description: 'High-speed recon bot',
          options: [
            {
              key: 'commander_buildable',
              type: 'bool',
              label: 'Commander can build directly',
              default: false,
            },
            {
              key: 'factory_tier',
              type: 'list',
              label: 'Factory tier',
              default: 't1',
              items: [
                { key: 't1', name: 'T1 Factories' },
                { key: 't2', name: 'T2 Factories' },
              ],
            },
            {
              key: 'cost_mult',
              type: 'number',
              label: 'Cost multiplier',
              min: 0.25,
              max: 3.0,
              step: 0.05,
              default: 1.0,
            },
          ],
        },
        {
          id: 'test_bldg_1',
          name: 'Fusion Relay',
          kind: 'building',
          description: 'Compact energy booster',
        },
        {
          id: 'test_def_1',
          name: 'Arc Spire',
          kind: 'building',
          category: 'defense',
          description: 'Tesla defense tower',
        },
        {
          id: 'test_air_1',
          name: 'Stormhawk',
          kind: 'unit',
          description: 'Heavy strike gunship',
        },
      ],
    },
  ];

  function makeCustomRoomState(
    mutatorIds: string[] = [],
    enabledCustomUnits?: string[],
    modOptions: Record<string, string> = {},
  ): RoomState {
    return {
      roomId: 'custom-1',
      title: 'Test Room',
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
        title: 'Test Room',
        engineVersion: '2026',
        gameType: 'Beyond All Reason',
        mapName: 'Supreme Isthmus v2.1',
        startPosType: 2,
        allyTeams: [],
        startBoxPresetIndex: null,
        modOptions,
        mapOptions: {},
        ...(enabledCustomUnits !== undefined ? { enabledCustomUnits } : {}),
        mutators: mutatorIds.map((id) => ({
          id,
          name: 'Within Reason Test Pack',
          fileName: `${id}.sdz`,
          sha256: 'abc',
          downloadUrl: `/api/mutators/${id}.sdz`,
          gameType: 'Beyond All Reason',
        })),
      },
    };
  }

  it('resolves explicit and keyword-inferred functional custom unit categories', () => {
    expect(CUSTOM_UNIT_CATEGORIES.map((c) => c.id)).toEqual([
      'economy',
      'defense',
      'ground',
      'air',
      'naval',
      'experimental',
      'utility',
    ]);

    expect(
      resolveCustomUnitCategory({
        id: 'u1',
        name: 'Any Name',
        kind: 'unit',
        category: 'naval',
        description: 'Even with tank in description',
      }),
    ).toBe('naval');

    expect(
      resolveCustomUnitCategory({
        id: 'u2',
        name: 'Fusion Relay',
        kind: 'building',
        description: 'Compact energy booster',
      }),
    ).toBe('economy');

    expect(
      resolveCustomUnitCategory({
        id: 'u3',
        name: 'Bastion Turret',
        kind: 'building',
        description: 'Heavy laser perimeter defense',
      }),
    ).toBe('defense');

    expect(
      resolveCustomUnitCategory({
        id: 'u4',
        name: 'Goliath Scout',
        kind: 'unit',
        description: 'High-speed recon bot',
      }),
    ).toBe('ground');

    expect(
      resolveCustomUnitCategory({
        id: 'u5',
        name: 'Stormhawk',
        kind: 'unit',
        description: 'Heavy strike gunship',
      }),
    ).toBe('air');

    expect(
      resolveCustomUnitCategory({
        id: 'u6',
        name: 'Support Rig',
        kind: 'unit',
        description: 'Logistics beacon',
      }),
    ).toBe('utility');
  });

  it('toggles extra factions independently of each other and shared units', () => {
    const { root, body } = createFakeDom();
    const update = vi.fn();
    const panel = new ModOptionsPanel(root, {
      onSetModOptions: () => {}, onUpdateCustomConfig: update,
    });
    panel.setCustomUnitsCatalog([
      { id: 'zzz_column_marshal', name: 'Dust Column faction', kind: 'unit', description: 'Faction' },
      { id: 'zzz_votive_commander', name: 'The Order of the Last Toll faction', kind: 'unit', description: 'Faction' },
      { id: 'zzz_pelagic_commander', name: 'The Pelagic Assembly faction', kind: 'unit', description: 'Faction' },
      { id: 'zzz_union_foreman', name: 'Union faction', kind: 'unit', description: 'Faction' },
      { id: 'zzz_dust_rebel', name: 'Rebel', kind: 'unit', description: 'Infantry' },
    ]);
    const state = makeCustomRoomState([], []);
    const button = (name: string) =>
      findNodes(root, n => n.tagName === 'BUTTON' && collectAllText(n) === name)[0];
    const both = ['zzz_column_marshal', 'zzz_votive_commander'];
    panel.render(state, true);
    button('Dust Column').click();
    expect(update).toHaveBeenLastCalledWith({ enabledCustomUnits: ['zzz_column_marshal'] });
    panel.render(makeCustomRoomState([], ['zzz_column_marshal']), true);
    button('The Order of the Last Toll').click();
    expect(update).toHaveBeenLastCalledWith({ enabledCustomUnits: both });
    panel.render(makeCustomRoomState([], both), true);
    expect(button('Dust Column').getAttribute('aria-pressed')).toBe('true');
    expect(button('The Order of the Last Toll').getAttribute('aria-pressed')).toBe('true');
    button('Dust Column').click();
    expect(update).toHaveBeenLastCalledWith({ enabledCustomUnits: ['zzz_votive_commander'] });
    panel.render(makeCustomRoomState([], ['zzz_votive_commander']), true);
    button('The Order of the Last Toll').click();
    expect(update).toHaveBeenLastCalledWith({ enabledCustomUnits: [] });

    const union = 'The Union of Independent Appliances';
    const withPelagic = [...both, 'zzz_pelagic_commander'];
    const all = [...withPelagic, 'zzz_union_foreman'];
    panel.render(makeCustomRoomState([], both), true);
    button('The Pelagic Assembly').click();
    expect(update).toHaveBeenLastCalledWith({ enabledCustomUnits: withPelagic });
    panel.render(makeCustomRoomState([], [...withPelagic, 'zzz_dust_rebel']), true);
    button(union).click();
    expect(update).toHaveBeenLastCalledWith({ enabledCustomUnits: [...withPelagic, 'zzz_dust_rebel', 'zzz_union_foreman'] });
    panel.render(makeCustomRoomState([], [...all, 'zzz_dust_rebel']), true);
    expect(button(union).getAttribute('aria-pressed')).toBe('true');
    expect(button('The Pelagic Assembly').getAttribute('aria-pressed')).toBe('true');
    findNodes(root, n => n.className.includes('cu-manage-btn'))[0].click();
    expect(collectAllText(body)).not.toContain('The Order of the Last Toll faction');
    expect(collectAllText(body)).not.toContain('The Pelagic Assembly faction');
    expect(collectAllText(body)).not.toContain('Union faction');
    findNodes(body, n => n.className.includes('cu-clear-all-btn'))[0].click();
    expect(update).toHaveBeenLastCalledWith({ enabledCustomUnits: all });
    findNodes(body, n => n.className.includes('cu-modal-done-btn'))[0].click();

    state.customLobby!.tierStart = { tier: 't2', ecoScale: 1 };
    panel.render(state, true);
    button(union).click();
    button('The Pelagic Assembly').click();
    button('The Order of the Last Toll').click();
    button('Dust Column').click();
    expect(update).toHaveBeenLastCalledWith({ enabledCustomUnits: [...all].reverse() });
    button(union).click();
    expect(update).toHaveBeenLastCalledWith({ enabledCustomUnits: [...withPelagic].reverse() });
  });

  function makeFactionRoster(enabled: string[]) {
    const { root } = createFakeDom();
    const state = makeCustomRoomState([], enabled, { experimentallegionfaction: '1' });
    const choose = vi.fn();
    const board = new RosterBoard(root, {
      onClaimSlot: () => {}, onJoinSpectator: () => {}, onUnclaimSlot: () => {},
      onSetSlotMode: () => {}, onSetAllUnclaimedMode: () => {}, onUpdateSlotSettings: choose,
    });
    state.customLobby!.allyTeams = [{ allyTeamId: 0, name: 'Blue', startBox: { left: 0, top: 0, right: 1, bottom: 1 } }];
    state.slots = [{
      playerNum: 0, originalName: 'Guest', teamId: 0, allyTeamId: 0, originalStatus: 'active',
      lastCommandFrame: null, mode: 'human', claimedByMemberId: 'guest', claimedByName: 'Guest',
      faction: 'Cortex',
    }, {
      playerNum: 1, originalName: 'Bot', teamId: 1, allyTeamId: 0, originalStatus: 'active',
      lastCommandFrame: null, mode: 'ai', claimedByMemberId: null, claimedByName: null,
      aiShortName: 'BARb', faction: 'Armada',
    }];
    const pickers = () => findNodes(root, n => n.className.includes('faction-select'));
    return { root, state, board, pickers, choose };
  }

  it.each([
    { enabled: [] },
    { enabled: ['zzz_column_marshal'] },
    { enabled: ['zzz_votive_commander'] },
    { enabled: ['zzz_pelagic_commander'] },
    { enabled: ['zzz_union_foreman'] },
    { enabled: ['zzz_votive_commander', 'zzz_column_marshal'] },
    { enabled: ['zzz_votive_commander', 'zzz_column_marshal', 'zzz_pelagic_commander'] },
    { enabled: ['zzz_union_foreman', 'zzz_votive_commander', 'zzz_column_marshal'] },
    { enabled: ['zzz_union_foreman', 'zzz_votive_commander', 'zzz_column_marshal', 'zzz_pelagic_commander'] },
  ])('leaves standard faction selection to the game with $enabled', ({ enabled }) => {
    const { root, state, board, pickers } = makeFactionRoster(enabled);
    for (const isFfa of [false, true]) {
      state.customLobby!.isFfa = isFfa;
      board.render(state, 'guest', false);
      expect(collectAllText(root)).toContain('Guest');
      expect(pickers()).toHaveLength(0);
      board.render(state, 'host', true);
      expect(pickers()).toHaveLength(0);
      board.render(state, 'visitor', false);
      expect(collectAllText(root)).not.toContain('Cortex');
    }
  });

  it('keeps the Glasswake faction picker for human players only', () => {
    const { root, state, board, pickers, choose } = makeFactionRoster([]);
    state.customLobby!.gameMode = 'glasswake';
    board.render(state, 'host', true);
    expect(pickers()).toHaveLength(1);
    board.render(state, 'guest', false);
    const picker = pickers()[0];
    expect(picker.children.map(n => n.attrs.value)).toEqual(['Armada', 'Cortex', 'Random']);
    expect(picker.children.find(n => n.selected)?.value).toBe('Cortex');
    picker.value = 'Random';
    picker.dispatch('change');
    expect(choose).toHaveBeenLastCalledWith({ playerNum: 0, faction: 'Random' });
    board.render(state, 'visitor', false);
    expect(pickers()).toHaveLength(0);
    expect(collectAllText(root)).toContain('Cortex');
    board.render({ ...state, matchStatus: 'LIVE' }, 'guest', true);
    expect(pickers()).toHaveLength(0);
  });

  it('renders compact Custom Units bar without pack metadata and opens functional modal on click', () => {
    const { root, body, dispatchDocumentKey } = createFakeDom();
    const updates: Array<{ mutatorIds?: string[]; enabledCustomUnits?: string[] }> = [];
    const panel = new ModOptionsPanel(root, {
      onSetModOptions: () => {},
      onUpdateCustomConfig: (patch) => {
        updates.push(patch);
      },
    });

    panel.setMutatorCatalog(sampleCatalog);
    panel.render(makeCustomRoomState([], []), true);

    // Compact Custom Units Bar rendered without pack names, versions, or "Mutators"
    const bar = findNodes(root, (n) =>
      n.className.includes('custom-units-bar'),
    );
    expect(bar).toHaveLength(1);
    const barText = collectAllText(bar[0]);
    expect(barText).toContain('Custom Units');
    expect(barText).toContain('None');
    expect(barText).toContain('Manage Custom Units');
    expect(collectAllText(root)).not.toContain('Within Reason Test Pack');
    expect(collectAllText(root)).not.toContain('vcustom-v1');
    expect(collectAllText(root)).not.toContain('Mutators');

    // Open modal
    const manageBtn = findNodes(root, (n) =>
      n.className.includes('cu-manage-btn'),
    )[0];
    manageBtn.click();

    const overlays = findNodes(body, (n) =>
      n.className.includes('custom-units-modal-overlay'),
    );
    expect(overlays).toHaveLength(1);
    const modalText = collectAllText(overlays[0]);
    expect(modalText).not.toContain('Within Reason Test Pack');
    expect(modalText).not.toContain('vcustom-v1');
    expect(modalText).not.toContain('Mutators');

    // Organized into functional category headings in canonical order
    const headings = findNodes(overlays[0], (n) =>
      n.className.includes('cu-category-heading'),
    );
    expect(headings.map((h) => collectAllText(h))).toEqual([
      'Economy & Energy 1',
      'Defense & Fortifications 1',
      'Ground Combat 1',
      'Air & Gunships 1',
    ]);

    // Enable All emits all flattened units
    const enableAllBtn = findNodes(overlays[0], (n) =>
      n.className.includes('cu-enable-all-btn'),
    )[0];
    expect(enableAllBtn.getAttribute('disabled')).toBeNull();
    enableAllBtn.click();
    expect(updates[0]).toEqual({
      enabledCustomUnits: [
        'test_bot_1',
        'test_bldg_1',
        'test_def_1',
        'test_air_1',
      ],
    });

    // Simulate live WS re-render while modal is open and preserve body scrollTop
    const modalBody = findNodes(overlays[0], (n) =>
      n.className.includes('custom-units-modal-body'),
    )[0];
    modalBody.scrollTop = 140;

    panel.render(makeCustomRoomState([], ['test_bot_1']), true);
    const refreshedBody = findNodes(body, (n) =>
      n.className.includes('custom-units-modal-body'),
    )[0];
    expect(refreshedBody.scrollTop).toBe(140);

    // Compact bar now shows "1 active" and unit tag
    const activeBarText = collectAllText(
      findNodes(root, (n) => n.className.includes('custom-units-bar'))[0],
    );
    expect(activeBarText).toContain('1 active');
    expect(activeBarText).toContain('Goliath Scout');

    // Toggle an individual unit checkbox inside the modal
    const unitCheckboxes = findNodes(body, (n) =>
      n.className.includes('mutator-unit-checkbox'),
    );
    expect(unitCheckboxes).toHaveLength(4);
    const fusionCheckbox = unitCheckboxes.find(
      (cb) => cb.attrs.id === 'mutator-unit-toggle-test_bldg_1',
    )!;
    expect(fusionCheckbox.checked).toBe(false);
    fusionCheckbox.checked = true;
    fusionCheckbox.dispatch('change');
    expect(updates[1]).toEqual({
      enabledCustomUnits: ['test_bot_1', 'test_bldg_1'],
    });

    // Clear All emits empty list
    const clearAllBtn = findNodes(body, (n) =>
      n.className.includes('cu-clear-all-btn'),
    )[0];
    clearAllBtn.click();
    expect(updates[2]).toEqual({ enabledCustomUnits: [] });

    // Non-host sees "View Custom Units" and disabled toggles in modal
    panel.render(makeCustomRoomState([], ['test_bot_1']), false);
    const nonHostManageBtn = findNodes(root, (n) =>
      n.className.includes('cu-manage-btn'),
    )[0];
    expect(nonHostManageBtn.textContent).toBe('View Custom Units');
    const nonHostEnableAll = findNodes(body, (n) =>
      n.className.includes('cu-enable-all-btn'),
    )[0];
    expect(nonHostEnableAll.getAttribute('disabled')).toBe('');

    // Escape key closes modal cleanly
    dispatchDocumentKey('Escape');
    expect(
      findNodes(body, (n) => n.className.includes('custom-units-modal-overlay')),
    ).toHaveLength(0);
    panel.destroy();
  });

  it('expands per-unit options drawer inside modal, emits barcu_* updates, and excludes barcu_* from generic Modified count', () => {
    const { root, body } = createFakeDom();
    const modOptCalls: Array<{ updates: Record<string, string | null> }> = [];
    const panel = new ModOptionsPanel(root, {
      onSetModOptions: (params) => {
        modOptCalls.push({ updates: params.updates });
      },
    });

    panel.setMutatorCatalog(sampleCatalog);
    panel.render(
      makeCustomRoomState([], ['test_bot_1'], {
        barcu_test_bot_1_cost_mult: '1.5',
      }),
      true,
    );

    // Generic ModOptions "Modified" count must ignore barcu_* keys
    const modBadge = findNodes(
      root,
      (n) =>
        n.className.includes('meta-chip') &&
        n.textContent.includes('Modified'),
    );
    expect(modBadge[0].textContent).toBe('0 Modified');

    // Open Custom Units modal
    findNodes(root, (n) => n.className.includes('cu-manage-btn'))[0].click();

    // Unit Options button shows amber badge "1"
    const optsBtn = findNodes(body, (n) =>
      n.className.includes('mutator-unit-options-btn'),
    );
    expect(optsBtn).toHaveLength(1);
    const countBadge = findNodes(optsBtn[0], (n) =>
      n.className.includes('mutator-unit-mod-badge'),
    );
    expect(countBadge[0].textContent).toBe('1');

    // Click Options button to open drawer
    optsBtn[0].click();
    const drawer = findNodes(body, (n) =>
      n.className.includes('mutator-unit-options-drawer'),
    );
    expect(drawer).toHaveLength(1);

    // Toggle bool option -> emits barcu_test_bot_1_commander_buildable: '1'
    const boolCheckbox = findNodes(
      drawer[0],
      (n) => n.attrs.id === 'mutator-opt-test_bot_1-commander_buildable',
    )[0];
    boolCheckbox.checked = true;
    boolCheckbox.dispatch('change');
    expect(modOptCalls[0]).toEqual({
      updates: { barcu_test_bot_1_commander_buildable: '1' },
    });

    // Change list option -> emits barcu_test_bot_1_factory_tier: 't2'
    const listSelect = findNodes(
      drawer[0],
      (n) => n.attrs.id === 'mutator-opt-test_bot_1-factory_tier',
    )[0];
    listSelect.value = 't2';
    listSelect.dispatch('change');
    expect(modOptCalls[1]).toEqual({
      updates: { barcu_test_bot_1_factory_tier: 't2' },
    });

    panel.destroy();
  });

  it('orders Main first and Cheats last, defaults to Main, and wraps options in modopt-scroll-viewport', () => {
    const { root } = createFakeDom();
    const panel = new ModOptionsPanel(root, {
      onSetModOptions: () => {},
    });

    panel.setCatalog({
      gameType: 'Beyond All Reason',
      engineVersion: '2026',
      source: 'sdp',
      sections: [
        { key: 'options_cheats', name: 'Cheats', desc: '', weight: 1 },
        { key: 'options_extra', name: 'Extras', desc: '', weight: 2 },
        { key: 'options_main', name: 'Main', desc: '', weight: 10 },
      ],
      options: [
        {
          key: 'cheat_opt',
          name: 'Cheat Option',
          desc: '',
          section: 'options_cheats',
          type: 'bool',
          def: false,
        },
        {
          key: 'main_opt',
          name: 'Main Option',
          desc: '',
          section: 'options_main',
          type: 'bool',
          def: true,
        },
      ],
      luaAIs: [],
      skirmishAIs: [],
    });

    panel.render(makeCustomRoomState([]), true);

    const tabs = findNodes(
      root,
      (n) =>
        n.className.includes('modoptions-tab') &&
        !n.className.includes('modoptions-tabs') &&
        !n.className.includes('modoptions-tab-tweaks'),
    );
    expect(tabs.map((t) => t.textContent)).toEqual(['Main', 'Extras', 'Cheats']);
    expect(tabs[0].className).toContain('is-active');
    expect(tabs[2].className).not.toContain('is-active');

    const viewport = findNodes(root, (n) =>
      n.className.includes('modopt-scroll-viewport'),
    );
    expect(viewport).toHaveLength(1);
    const renderedOptionLabels = findNodes(viewport[0], (n) =>
      n.className.includes('modopt-name'),
    );
    expect(renderedOptionLabels.map((l) => l.textContent)).toEqual([
      'Main Option',
    ]);
  });
});

describe('customLobbyLogic map sorting, relative played time, and section ordering', () => {
  it('formats relative played times cleanly', () => {
    const now = Date.parse('2026-12-18T12:00:00.000Z');
    expect(formatRelativePlayedTime(null, now)).toBe('');
    expect(formatRelativePlayedTime(undefined, now)).toBe('');
    expect(formatRelativePlayedTime('not-a-date', now)).toBe('');
    expect(formatRelativePlayedTime('2026-12-18T11:59:30.000Z', now)).toBe(
      'just now',
    );
    expect(formatRelativePlayedTime('2026-12-18T11:55:00.000Z', now)).toBe(
      '5m ago',
    );
    expect(formatRelativePlayedTime('2026-12-18T09:00:00.000Z', now)).toBe(
      '3h ago',
    );
    expect(formatRelativePlayedTime('2026-12-16T12:00:00.000Z', now)).toBe(
      '2d ago',
    );
    expect(formatRelativePlayedTime('2026-09-01T12:00:00.000Z', now)).toBe(
      'Sep 1, 2026',
    );
  });

  it('sorts maps by popular, recent, name, and size', () => {
    const baseEntry = {
      fileName: 'map.sd7',
      author: 'Author',
      description: '',
      playerCountMin: 2,
      playerCountMax: 16,
      mapLists: [],
      previewUrl: null,
      startboxesSets: [],
    };
    const entries: BarMapCatalogEntry[] = [
      {
        ...baseEntry,
        springName: 'Alpha Uncertified',
        displayName: 'Alpha',
        certified: false,
        width: 20,
        height: 20,
        playCount: 0,
        lastPlayedAt: null,
      },
      {
        ...baseEntry,
        springName: 'Zeta Certified',
        displayName: 'Zeta',
        certified: true,
        width: 12,
        height: 12,
        playCount: 0,
        lastPlayedAt: null,
      },
      {
        ...baseEntry,
        springName: 'Beta Popular',
        displayName: 'Beta',
        certified: false,
        width: 16,
        height: 16,
        playCount: 5,
        lastPlayedAt: '2026-12-18T10:00:00.000Z',
      },
      {
        ...baseEntry,
        springName: 'Gamma Recent',
        displayName: 'Gamma',
        certified: true,
        width: 24,
        height: 16,
        playCount: 2,
        lastPlayedAt: '2026-12-18T11:30:00.000Z',
      },
    ];

    expect(
      sortMapCatalog(entries, 'popular').map((m) => m.displayName),
    ).toEqual(['Beta', 'Gamma', 'Zeta', 'Alpha']);

    expect(
      sortMapCatalog(entries, 'recent').map((m) => m.displayName),
    ).toEqual(['Gamma', 'Beta', 'Alpha', 'Zeta']);

    expect(sortMapCatalog(entries, 'name').map((m) => m.displayName)).toEqual([
      'Alpha',
      'Beta',
      'Gamma',
      'Zeta',
    ]);

    expect(sortMapCatalog(entries, 'size').map((m) => m.displayName)).toEqual([
      'Alpha',
      'Gamma',
      'Beta',
      'Zeta',
    ]);
  });

  it('orders ModOption sections with Main first, Cheats near end, and hidden _DEV/MapMetadata last', () => {
    const sections: ModOptionSection[] = [
      { key: 'MapMetadata', name: 'MapMetadata', desc: '', weight: 0 },
      { key: 'options_cheats', name: 'Cheats', desc: '', weight: 1 },
      { key: 'options', name: 'Other', desc: '', weight: 2 },
      { key: 'scav_defense_options', name: 'Scavengers', desc: '', weight: 3 },
      { key: 'raptor_defense_options', name: 'Raptors', desc: '', weight: 4 },
      { key: 'options_experimental', name: 'Experimental', desc: '', weight: 5 },
      { key: 'options_extra', name: 'Extras', desc: '', weight: 6 },
      { key: 'modes', name: 'GameModes', desc: '', weight: 7 },
      { key: '_DEV', name: 'Dev', desc: '', weight: 8, hidden: true },
      { key: 'options_main', name: 'Main', desc: '', weight: 99 },
    ];

    expect(sortModOptionSections(sections).map((s) => s.key)).toEqual([
      'options_main',
      'modes',
      'options_extra',
      'options_experimental',
      'raptor_defense_options',
      'scav_defense_options',
      'options',
      'options_cheats',
      '_DEV',
      'MapMetadata',
    ]);
  });
});

describe('customLobbyLogic polygon lasso & custom unit option helpers', () => {
  it('clamps points to [0, 1] rounded to 4 decimals and computes polygon bounding rects', () => {
    expect(clampPointToMap(-0.25, 1.333333)).toEqual({ x: 0, y: 1 });
    expect(clampPointToMap(0.123456, 0.987654)).toEqual({
      x: 0.1235,
      y: 0.9877,
    });
    expect(clampPointToMap(Number.NaN, Number.POSITIVE_INFINITY)).toEqual({
      x: 0,
      y: 0,
    });

    expect(
      polygonBoundingRect([
        { x: 0.1, y: 0.2 },
        { x: 0.6, y: 0.25 },
        { x: 0.4, y: 0.8 },
      ]),
    ).toEqual({
      left: 0.1,
      top: 0.2,
      right: 0.6,
      bottom: 0.8,
    });

    // Tiny polygon still enforces minSize
    const tiny = polygonBoundingRect(
      [
        { x: 0.5, y: 0.5 },
        { x: 0.51, y: 0.5 },
        { x: 0.505, y: 0.51 },
      ],
      0.05,
    );
    expect(tiny.right - tiny.left).toBeCloseTo(0.05, 4);
    expect(tiny.bottom - tiny.top).toBeCloseTo(0.05, 4);
  });

  it('simplifies free-drawn polygons with edge conformance and <= 32 vertex cap', () => {
    // Shape conforming to top-left corner and left edge with intermediate collinear edge points
    const edgeHugging = [
      { x: -0.05, y: 0.25 },
      { x: -0.02, y: 0.12 },
      { x: -0.03, y: -0.04 },
      { x: 0.15, y: -0.02 },
      { x: 0.3, y: 0.0 },
      { x: 0.28, y: 0.22 },
      { x: 0.14, y: 0.24 },
    ];
    const simplified = simplifyStartPolygon(edgeHugging, 0.012, 32);
    expect(simplified.length).toBeGreaterThanOrEqual(4);
    expect(simplified.length).toBeLessThanOrEqual(32);
    // All points strictly within [0, 1]
    for (const pt of simplified) {
      expect(pt.x).toBeGreaterThanOrEqual(0);
      expect(pt.x).toBeLessThanOrEqual(1);
      expect(pt.y).toBeGreaterThanOrEqual(0);
      expect(pt.y).toBeLessThanOrEqual(1);
    }
    // Map corner (0, 0) preserved crisply
    expect(simplified).toContainEqual({ x: 0, y: 0 });
    // Edge points (0, 0.25) and (0.3, 0) preserved, while collinear (0, 0.12) & (0.15, 0) dropped
    expect(simplified).toContainEqual({ x: 0, y: 0.25 });
    expect(simplified).toContainEqual({ x: 0.3, y: 0 });
    expect(simplified).not.toContainEqual({ x: 0, y: 0.12 });

    // Dense circle with 120 vertices gets capped <= 32 while keeping >= 3 vertices
    const denseCircle = Array.from({ length: 120 }, (_, i) => {
      const a = (i / 120) * Math.PI * 2;
      return {
        x: 0.5 + 0.3 * Math.cos(a),
        y: 0.5 + 0.3 * Math.sin(a),
      };
    });
    const capped = simplifyStartPolygon(denseCircle, 0.002, 32);
    expect(capped.length).toBeGreaterThanOrEqual(3);
    expect(capped.length).toBeLessThanOrEqual(32);
  });

  it('normalizes both 0..200 official BAR polygons and 0..1 custom polygons', () => {
    expect(
      normalizePolyPoints([
        { x: 0, y: 0 },
        { x: 60, y: 0 },
        { x: 60, y: 200 },
        { x: 0, y: 200 },
      ]),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 0.3, y: 0 },
      { x: 0.3, y: 1 },
      { x: 0, y: 1 },
    ]);

    expect(
      normalizePolyPoints([
        { x: 0.1, y: 0.2 },
        { x: 0.5, y: 0.2 },
        { x: 0.5, y: 0.8 },
      ]),
    ).toEqual([
      { x: 0.1, y: 0.2 },
      { x: 0.5, y: 0.2 },
      { x: 0.5, y: 0.8 },
    ]);
  });

  it('builds and detects barcu_* custom unit mod option keys and excludes them from generic counts', () => {
    expect(CUSTOM_UNIT_OPT_PREFIX).toBe('barcu_');
    const key = customUnitModOptionKey('zzz_prism_tank', 'cost_mult');
    expect(key).toBe('barcu_zzz_prism_tank_cost_mult');
    expect(isCustomUnitModOptionKey(key)).toBe(true);
    expect(isCustomUnitModOptionKey('startmetal')).toBe(false);

    const opts: ModOptionSchema[] = [
      {
        key: 'startmetal',
        name: 'Start Metal',
        desc: '',
        section: 'options_main',
        type: 'number',
        def: 1000,
      },
      {
        key: 'barcu_zzz_prism_tank_cost_mult',
        name: 'Cost Mult',
        desc: '',
        section: 'options_main',
        type: 'number',
        def: 1,
      },
    ];
    expect(
      countModifiedModOptions(opts, {
        startmetal: '2000',
        barcu_zzz_prism_tank_cost_mult: '1.5',
      }),
    ).toBe(1);
    expect(
      filterModOptions(opts, '', false, {}, true).map((o) => o.key),
    ).toEqual(['startmetal']);
  });
});

describe('LauncherDownloadBox state persistence & contextual notice', () => {
  function attachFakeStorage(initial: Record<string, string> = {}): Map<string, string> {
    const store = new Map<string, string>(Object.entries(initial));
    const fakeStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => {
        store.clear();
      },
      key: (idx: number) => Array.from(store.keys())[idx] ?? null,
      get length() {
        return store.size;
      },
    } as Storage;
    globalThis.window = {
      ...(globalThis.window ?? {}),
      localStorage: fakeStorage,
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    } as unknown as Window & typeof globalThis;
    return store;
  }

  it('defaults to unknown when localStorage is unavailable or invalid and round-trips downloaded/verified/outdated states', () => {
    // Missing localStorage -> safe fallback
    globalThis.window = {} as unknown as Window & typeof globalThis;
    expect(loadLauncherState()).toEqual({ status: 'unknown' });
    expect(() => saveLauncherState({ status: 'downloaded' })).not.toThrow();

    // Empty / malformed JSON -> unknown
    const store = attachFakeStorage({
      [LAUNCHER_STATE_STORAGE_KEY]: '{not-valid-json',
    });
    expect(loadLauncherState()).toEqual({ status: 'unknown' });

    store.set(LAUNCHER_STATE_STORAGE_KEY, JSON.stringify({ status: 'bogus' }));
    expect(loadLauncherState()).toEqual({ status: 'unknown' });

    // Downloaded state
    saveLauncherState({ status: 'downloaded', outdated: false });
    expect(loadLauncherState()).toEqual({ status: 'downloaded', outdated: false });

    // Verified + outdated state
    saveLauncherState({
      status: 'verified',
      version: '0.1.0',
      outdated: true,
    });
    expect(loadLauncherState()).toEqual({
      status: 'verified',
      version: '0.1.0',
      outdated: true,
    });

    // Verified up-to-date state
    saveLauncherState({
      status: 'verified',
      version: '0.2.0',
      outdated: false,
    });
    expect(loadLauncherState()).toEqual({
      status: 'verified',
      version: '0.2.0',
      outdated: false,
    });
  });

  it('renders contextual warning and info notices at the top of buildLauncherHelpModalBody', () => {
    createFakeDom();

    const plainBody = buildLauncherHelpModalBody({ downloadsUnlocked: true });
    const legacyBody = buildLauncherHelpModalBody({ downloadsUnlocked: true, showLightweightLauncher: true });
    expect(findNodes(plainBody, n => n.className.includes('launcher-download-links'))).toHaveLength(0);
    expect(findNodes(legacyBody, n => n.className.includes('launcher-download-links'))).toHaveLength(1);
    expect(findNodes(plainBody, (n) => n.className.includes('launcher-help-notice'))).toHaveLength(0);

    const warnBody = buildLauncherHelpModalBody({
      downloadsUnlocked: true,
      notice: {
        tone: 'warning',
        text: "Didn't see BAR open? Install the launcher once below.",
      },
    });
    const warnNotices = findNodes(warnBody, (n) =>
      n.className.includes('launcher-help-notice'),
    );
    expect(warnNotices).toHaveLength(1);
    expect(warnNotices[0].className).toContain('tone-warning');
    expect(warnNotices[0].getAttribute('role')).toBe('alert');
    expect(warnNotices[0].textContent).toBe(
      "Didn't see BAR open? Install the launcher once below.",
    );
    expect((warnBody as unknown as FakeNode).children[0]).toBe(warnNotices[0]);

    const infoBody = buildLauncherHelpModalBody({
      downloadsUnlocked: false,
      notice: {
        tone: 'info',
        text: 'A newer launcher build is available.',
      },
    });
    const infoNotices = findNodes(infoBody, (n) =>
      n.className.includes('launcher-help-notice'),
    );
    expect(infoNotices).toHaveLength(1);
    expect(infoNotices[0].className).toContain('tone-info');
    expect(infoNotices[0].getAttribute('role')).toBe('status');
    expect((infoBody as unknown as FakeNode).children[0]).toBe(infoNotices[0]);
  });

  it('sends X-Within-Reason-Client: web-preview on fetchLaunchPayload and invokes LaunchPanel onLaunchClicked without preventing default', async () => {
    const fetchSpy = mockJsonFetch(200, {
      engineVersion: '2026',
      gameType: 'Beyond All Reason',
      mapName: 'Supreme Isthmus v2.1',
      hostIp: '127.0.0.1',
      hostPort: 8452,
      myPlayerName: 'Player1',
      myPasswd: 'secret',
    });
    await fetchLaunchPayload('room-1', 'tok-1');
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/rooms/room-1/launch?token=tok-1',
      {
        credentials: 'same-origin',
        headers: {
          'X-Within-Reason-Client': 'web-preview',
        },
      },
    );

    const { root } = createFakeDom();
    (globalThis.window as unknown as { location: { origin: string } }).location = {
      origin: 'http://localhost:3000',
    };
    const onLaunchClicked = vi.fn();
    const panel = new LaunchPanel(root, {
      onSetReady: () => {},
      onStartMatch: () => {},
      onForceStart: () => {},
      onStopMatch: () => {},
      onLaunchClicked,
    });

    const baseState: RoomState = {
      roomId: 'room-1',
      title: 'Launch Test Room',
      mode: 'custom',
      createdAt: '2026-01-01T00:00:00.000Z',
      hasPasscode: true,
      replay: null,
      targetFrame: 0,
      maxAIsPerWorker: 24,
      slots: [
        {
          playerNum: 0,
          originalName: 'Player1',
          teamId: 0,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'human',
          claimedByMemberId: 'm1',
          claimedByName: 'Player1',
        },
      ],
      members: [
        {
          memberId: 'm1',
          displayName: 'Player1',
          isHost: true,
          isEditor: false,
          ready: true,
          connected: true,
          claimedPlayerNum: 0,
        },
      ],
      matchStatus: 'LIVE',
    };

    // Collapsed dock click fires onLaunchClicked without preventDefault
    panel.render(baseState, 'm1', 'tok-1', true);
    const collapsedLink = findNodes(root, (n) =>
      n.className.includes('launch-cta'),
    )[0];
    let prevented = false;
    collapsedLink.dispatch('click', {
      preventDefault: () => {
        prevented = true;
      },
    });
    expect(onLaunchClicked).toHaveBeenCalledTimes(1);
    expect(prevented).toBe(false);

    // Expand panel and test expanded link
    const collapseBtn = findNodes(root, (n) =>
      n.className.includes('launch-collapse-btn'),
    )[0];
    collapseBtn.click();
    const expandedLink = findNodes(root, (n) =>
      n.className.includes('launch-cta'),
    )[0];
    expandedLink.dispatch('click', {
      preventDefault: () => {
        prevented = true;
      },
    });
    expect(onLaunchClicked).toHaveBeenCalledTimes(2);
    expect(prevented).toBe(false);

    // Disabled (IDLE) launch link does NOT call onLaunchClicked and prevents default
    panel.render({ ...baseState, matchStatus: 'IDLE' }, 'm1', 'tok-1', true);
    const disabledLink = findNodes(root, (n) =>
      n.className.includes('launch-cta'),
    )[0];
    disabledLink.dispatch('click', {
      preventDefault: () => {
        prevented = true;
      },
    });
    expect(onLaunchClicked).toHaveBeenCalledTimes(2);
    expect(prevented).toBe(true);
  });
});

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

describe('CreateRoomView Standard Lobby form', () => {
  it('labels tab as Standard, omits map selection controls, skips catalog fetch, and allows blank optional passcode', async () => {
    const { root } = createFakeDom();
    const fetchSpy = mockJsonFetch(201, {
      roomId: 'room-custom-1',
      hostToken: 'tok-host',
      memberId: 'mem-1',
      state: {
        roomId: 'room-custom-1',
        title: 'Thursday Night BAR',
        mode: 'custom',
        createdAt: '2026-01-01T00:00:00.000Z',
        hasPasscode: false,
        replay: null,
        targetFrame: 0,
        maxAIsPerWorker: 24,
        slots: [],
        members: [],
        matchStatus: 'IDLE',
        customLobby: {
          title: 'Thursday Night BAR',
          engineVersion: '2026',
          gameType: 'Beyond All Reason',
          mapName: 'Supreme Isthmus v2.1',
          startPosType: 2,
          allyTeams: [],
          startBoxPresetIndex: null,
          modOptions: {},
          mapOptions: {},
          mutators: [],
        },
      },
    });

    const entered: Array<{ roomId: string; mapName?: string }> = [];
    new CreateRoomView(root, {
      initialInviteRoomId: null,
      initialHostAuthenticated: true,
      playerName: 'Alex',
      onEnterRoom: (session, state) => {
        entered.push({
          roomId: session.roomId,
          mapName: state.customLobby?.mapName,
        });
      },
    });

    // No map catalog request on mount and no map selection controls rendered
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(
      findNodes(root, (n) => n.attrs.id === 'custom-map-name'),
    ).toHaveLength(0);
    expect(findNodes(root, (n) => n.tagName === 'SELECT')).toHaveLength(0);
    const text = collectAllText(root);
    expect(text).toContain('Standard');
    expect(text).not.toContain('Custom Game');
    expect(text).not.toContain('Starting Map');
    expect(text).not.toContain('Supreme Isthmus');

    // Fill title while leaving passcode blank (optional)
    const titleInput = findNodes(
      root,
      (n) => n.attrs.id === 'host-room-title',
    )[0];
    const passcodeInput = findNodes(
      root,
      (n) => n.attrs.id === 'host-passcode-input',
    )[0];
    expect(findNodes(root, (n) => n.attrs.name === 'hostName')).toHaveLength(0);
    const form = findNodes(root, (n) => n.tagName === 'FORM')[0];

    titleInput.value = 'Thursday Night BAR';
    titleInput.dispatch('input');
    passcodeInput.value = '';
    passcodeInput.dispatch('input');

    form.dispatch('submit');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('/api/rooms');
    const body = JSON.parse(String(init?.body));
    expect(body).toEqual({
      mode: 'custom',
      passcode: '',
      hostName: 'Alex',
      title: 'Thursday Night BAR',
    });
    expect(body).not.toHaveProperty('mapName');
    expect(entered).toEqual([
      { roomId: 'room-custom-1', mapName: 'Supreme Isthmus v2.1' },
    ]);
  });
});

describe('Custom Units Mode Scoping, Author & Tag Search', () => {
  const sampleUnits: BarMutatorUnitSummary[] = [
    {
      id: 'zzz_std_tank',
      name: 'Standard Tank',
      kind: 'unit',
      category: 'ground',
      description: 'Default standard tank',
      author: 'Alice',
      tags: ['railgun', 'heavy'],
    },
    {
      id: 'zzz_both_pylon',
      name: 'Dual Mode Pylon',
      kind: 'building',
      category: 'economy',
      description: 'Works in standard and MOBA',
      author: 'Bob',
      modes: ['standard', 'moba'],
      tags: ['energy', 'pylon'],
    },
    {
      id: 'zzz_moba_turret',
      name: 'MOBA Void Turret',
      kind: 'building',
      category: 'defense',
      description: 'Only for MOBA games',
      author: 'Charlie',
      modes: ['moba'],
      tags: ['void', 'lane'],
    },
    {
      id: 'zzz_internal_drone',
      name: 'Internal Drone',
      kind: 'unit',
      category: 'air',
      description: 'Spawned by script only',
      modes: ['internal'],
    },
  ];

  it('filters custom units accurately for standard and moba modes', () => {
    expect(filterCustomUnitsForMode(sampleUnits, 'standard').map((u) => u.id)).toEqual([
      'zzz_std_tank',
      'zzz_both_pylon',
    ]);
    expect(filterCustomUnitsForMode(sampleUnits, 'moba').map((u) => u.id)).toEqual([
      'zzz_both_pylon',
      'zzz_moba_turret',
    ]);
  });

  it('filters Custom Units Modal by room gameMode, renders author, searches author/tags, and filters incompatible units on preset apply', () => {
    const dom = createFakeDom();
    const root = dom.root;
    const updates: Array<{ enabledCustomUnits?: string[] }> = [];
    const panel = new ModOptionsPanel(root, {
      onSetModOptions: () => {},
      onUpdateCustomConfig: (patch) => {
        updates.push({ enabledCustomUnits: patch.enabledCustomUnits });
      },
    });
    panel.setCustomUnitsCatalog(sampleUnits);
    panel.setPresets([
      {
        id: 'preset-mixed',
        name: 'Mixed Preset',
        updatedAt: '2026-12-19T00:00:00Z',
        modOptions: {},
        enabledCustomUnits: ['zzz_std_tank', 'zzz_both_pylon', 'zzz_moba_turret'],
      },
    ]);

    const makeState = (gameMode: 'standard' | 'moba'): RoomState => ({
      roomId: 'room-mode-ui',
      title: 'Mode Test',
      mode: 'custom',
      createdAt: '2026-12-19T00:00:00Z',
      hasPasscode: true,
      replay: null,
      targetFrame: 0,
      maxAIsPerWorker: 24,
      slots: [],
      members: [],
      matchStatus: 'IDLE',
      customLobby: {
        title: 'Mode Test',
        engineVersion: '2026',
        gameType: 'Beyond All Reason',
        gameMode,
        mapName: gameMode === 'moba' ? 'Rifted_V2' : 'Supreme Isthmus v2.1',
        startPosType: 2,
        allyTeams: [],
        startBoxPresetIndex: null,
        modOptions: {},
        mapOptions: {},
      },
    });

    // 1. Standard room: hides MOBA-only and internal units, shows author, searches tags/author
    panel.render(makeState('standard'), true);
    const manageBtn = findNodes(root, (n) => n.className.includes('cu-manage-btn'))[0];
    expect(manageBtn).toBeTruthy();
    manageBtn.dispatch('click');

    const overlay = dom.body.children[0];
    const stdText = collectAllText(overlay);
    expect(stdText).toContain('Standard Tank');
    expect(stdText).toContain('Dual Mode Pylon');
    expect(stdText).not.toContain('MOBA Void Turret');
    expect(stdText).not.toContain('Internal Drone');
    expect(stdText).toContain('by Alice');
    expect(stdText).toContain('by Bob');

    // Search by tag ("railgun") matches Standard Tank only
    const searchInput = findNodes(overlay, (n) => n.className.includes('cu-modal-search'))[0];
    searchInput.value = 'railgun';
    searchInput.dispatch('input');
    expect(collectAllText(overlay)).toContain('Standard Tank');
    expect(collectAllText(overlay)).not.toContain('Dual Mode Pylon');

    // Search by author ("bob") matches Dual Mode Pylon only
    searchInput.value = 'bob';
    searchInput.dispatch('input');
    expect(collectAllText(overlay)).toContain('Dual Mode Pylon');
    expect(collectAllText(overlay)).not.toContain('Standard Tank');

    // Clear search
    searchInput.value = '';
    searchInput.dispatch('input');

    // Apply mixed preset in standard room -> drops zzz_moba_turret before sending!
    const applyBtn = findNodes(
      root,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Apply Preset',
    )[0];
    expect(applyBtn).toBeTruthy();
    applyBtn.dispatch('click');
    expect(updates.at(-1)?.enabledCustomUnits).toEqual([
      'zzz_std_tank',
      'zzz_both_pylon',
    ]);

    // 2. MOBA room: hides standard-only & internal units, shows dual-mode & MOBA-only units
    panel.render(makeState('moba'), true);
    const mobaText = collectAllText(dom.body.children[0]);
    expect(mobaText).toContain('Dual Mode Pylon');
    expect(mobaText).toContain('MOBA Void Turret');
    expect(mobaText).not.toContain('Standard Tank');
    expect(mobaText).not.toContain('Internal Drone');

    panel.destroy();
  });

  it('filters incompatible preset units and barcu_* modOptions even when loaded catalog has zero units for the active mode', () => {
    const dom = createFakeDom();
    const modOptCalls: Array<Record<string, string | null>> = [];
    const configCalls: Array<{ enabledCustomUnits?: string[] }> = [];
    const panel = new ModOptionsPanel(dom.root, {
      onSetModOptions: (params) => {
        modOptCalls.push(params.updates);
      },
      onUpdateCustomConfig: (patch) => {
        configCalls.push({ enabledCustomUnits: patch.enabledCustomUnits });
      },
    });

    // Loaded catalog contains ONLY moba-only units -> 0 units allowed in standard mode!
    panel.setCustomUnitsCatalog([
      {
        id: 'zzz_moba_only_unit',
        name: 'MOBA Only',
        kind: 'unit',
        category: 'ground',
        description: 'MOBA only',
        modes: ['moba'],
      },
    ]);
    panel.setPresets([
      {
        id: 'preset-moba-unit',
        name: 'MOBA Unit Preset',
        updatedAt: '2026-12-19T00:00:00Z',
        modOptions: {
          startmetal: '1500',
          barcu_zzz_moba_only_unit_cost_mult: '2.0',
        },
        enabledCustomUnits: ['zzz_moba_only_unit'],
      },
    ]);

    panel.render(
      {
        roomId: 'room-zero-allowed',
        title: 'Standard Room',
        mode: 'custom',
        createdAt: '2026-12-19T00:00:00Z',
        hasPasscode: true,
        replay: null,
        targetFrame: 0,
        maxAIsPerWorker: 24,
        slots: [],
        members: [],
        matchStatus: 'IDLE',
        customLobby: {
          title: 'Standard Room',
          engineVersion: '2026',
          gameType: 'Beyond All Reason',
          gameMode: 'standard',
          mapName: 'Supreme Isthmus v2.1',
          startPosType: 2,
          allyTeams: [],
          startBoxPresetIndex: null,
          modOptions: {},
          mapOptions: {},
        },
      },
      true,
    );

    const applyBtn = findNodes(
      dom.root,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Apply Preset',
    )[0];
    expect(applyBtn).toBeTruthy();
    applyBtn.dispatch('click');

    // Must filter down to [] rather than failing open to ['zzz_moba_only_unit']
    expect(configCalls.at(-1)?.enabledCustomUnits).toEqual([]);
    // Must strip barcu_zzz_moba_only_unit_* while keeping startmetal
    expect(modOptCalls.at(-1)).toEqual({ startmetal: '1500' });
    panel.destroy();
  });
});
describe('Tier Start helpers, ModOptionsPanel Tier Start bar, presets, and RosterBoard start type', () => {
  it('validates sea branch allowance, T3/T4 readiness, unit merging, and preview text', () => {
    expect(TIER_START_BRANCHES.map((b) => b.key)).toEqual([
      'auto',
      'bots',
      'vehicles',
      'air',
      'sea',
    ]);

    expect(isSeaBranchAllowed('t2')).toBe(true);
    expect(isSeaBranchAllowed('t3')).toBe(false);
    expect(isSeaBranchAllowed('t4')).toBe(false);
    expect(isSeaBranchAllowed(null)).toBe(false);
    expect(isSeaBranchAllowed(undefined)).toBe(false);

    // Readiness: all 4 required T4 units satisfies hasAllT4Required even without T3 mex
    const reqOnly = getTierStartReadiness(TIER_START_REQUIRED_T4_UNITS);
    expect(reqOnly.hasAllT4Required).toBe(true);
    expect(reqOnly.missingT4Units).toEqual([]);
    expect(reqOnly.hasAnyCustomT3).toBe(false);
    expect(reqOnly.hasAllCustomT3).toBe(false);

    // Missing one required T4 unit
    const missingOne = getTierStartReadiness(TIER_START_REQUIRED_T4_UNITS.slice(0, 3));
    expect(missingOne.hasAllT4Required).toBe(false);
    expect(missingOne.missingT4Units).toEqual([TIER_START_REQUIRED_T4_UNITS[3]]);

    // Custom T3 partial vs full
    const partialT3 = getTierStartReadiness([TIER_START_CUSTOM_T3_UNITS[0]]);
    expect(partialT3.hasAnyCustomT3).toBe(true);
    expect(partialT3.hasAllCustomT3).toBe(false);

    const fullT3 = getTierStartReadiness(TIER_START_CUSTOM_T3_UNITS);
    expect(fullT3.hasAnyCustomT3).toBe(true);
    expect(fullT3.hasAllCustomT3).toBe(true);

    // mergeUnitsForTierEnable preserves existing units without duplicates
    const mergedT3 = mergeUnitsForTierEnable(
      ['zzz_custom_tank', TIER_START_CUSTOM_T3_UNITS[0], 'zzz_custom_tank'],
      't3',
    );
    expect(mergedT3).toEqual([
      'zzz_custom_tank',
      ...TIER_START_CUSTOM_T3_UNITS,
    ]);

    const mergedT4 = mergeUnitsForTierEnable(
      ['zzz_custom_tank', TIER_START_REQUIRED_T4_UNITS[0]],
      't4',
    );
    expect(mergedT4).toEqual([
      'zzz_custom_tank',
      ...TIER_START_REQUIRED_T4_UNITS,
      ...TIER_START_RECOMMENDED_T4_UNITS.filter(
        (id) => !TIER_START_REQUIRED_T4_UNITS.includes(id),
      ),
    ]);

    // Preview strings
    const t2Preview = formatTierStartPreview('t2', 1.0, []);
    const t3StockPreview = formatTierStartPreview('t3', 1.0, []);
    const t3CustomPreview = formatTierStartPreview('t3', 1.0, TIER_START_CUSTOM_T3_UNITS);
    const t4Preview = formatTierStartPreview('t4', 1.0, TIER_START_RECOMMENDED_T4_UNITS);
    const t4BoomPreview = formatTierStartPreview('t4', 2.0, TIER_START_RECOMMENDED_T4_UNITS);

    expect(t2Preview).toContain('T2');
    expect(t3StockPreview).not.toEqual(t3CustomPreview);
    expect(t3StockPreview.toLowerCase()).toContain('stock');
    expect(t3CustomPreview.toLowerCase()).toContain('custom');
    expect(t4Preview).toContain('Singularity');
    expect(t4BoomPreview).not.toEqual(t4Preview);
    expect(t4BoomPreview).toContain('50000M');
  });

  it('renders Tier Start bar in standard custom lobby, handles one-click T4/T3 enable, slider, quick_start notice, and presets', async () => {
    const { root } = createFakeDom();
    const configUpdates: Array<{
      tierStart?: TierStartConfig | null;
      enabledCustomUnits?: string[];
    }> = [];
    const modOptUpdates: Array<{
      updates: Record<string, string | null>;
      replaceAll?: boolean;
      presetName?: string | null;
    }> = [];
    const appliedBots: LobbyPresetBot[][] = [];

    const panel = new ModOptionsPanel(root, {
      onSetModOptions: (params) => {
        modOptUpdates.push(params);
      },
      onUpdateCustomConfig: (patch) => {
        configUpdates.push({
          ...(patch.tierStart !== undefined ? { tierStart: patch.tierStart } : {}),
          ...(patch.enabledCustomUnits !== undefined
            ? { enabledCustomUnits: patch.enabledCustomUnits }
            : {}),
        });
      },
      onApplyPresetBots: (bots) => {
        appliedBots.push(bots);
      },
    });

    const makeStandardState = (overrides: {
      tierStart?: TierStartConfig;
      enabledCustomUnits?: string[];
      modOptions?: Record<string, string>;
      matchStatus?: RoomState['matchStatus'];
    } = {}): RoomState => ({
      roomId: 'room-tier-ui',
      title: 'Tier Start Test',
      mode: 'custom',
      createdAt: '2026-12-19T00:00:00Z',
      hasPasscode: true,
      replay: null,
      targetFrame: 0,
      maxAIsPerWorker: 24,
      slots: [
        {
          playerNum: 0,
          originalName: 'Host',
          teamId: 0,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'human',
          claimedByMemberId: 'm1',
          claimedByName: 'Host',
          startBranch: 'bots',
        },
        {
          playerNum: 1,
          originalName: 'BARb',
          teamId: 1,
          allyTeamId: 1,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'ai',
          claimedByMemberId: null,
          claimedByName: null,
          aiShortName: 'BARb',
          aiKind: 'skirmish',
          startBranch: 'air',
        },
      ],
      members: [],
      matchStatus: overrides.matchStatus ?? 'IDLE',
      customLobby: {
        title: 'Tier Start Test',
        engineVersion: '2026',
        gameType: 'Beyond All Reason',
        gameMode: 'standard',
        mapName: 'Supreme Isthmus v2.1',
        startPosType: 2,
        allyTeams: [],
        startBoxPresetIndex: null,
        modOptions: overrides.modOptions ?? {},
        mapOptions: {},
        ...(overrides.enabledCustomUnits !== undefined
          ? { enabledCustomUnits: overrides.enabledCustomUnits }
          : {}),
        ...(overrides.tierStart !== undefined
          ? { tierStart: overrides.tierStart }
          : {}),
      },
    });

    // Resume room hides Tier Start bar
    panel.render({ ...makeStandardState(), mode: 'resume' }, true);
    expect(findNodes(root, (n) => n.className.includes('tier-start-bar'))).toHaveLength(0);

    // MOBA room hides Tier Start bar
    const mobaState = makeStandardState();
    mobaState.customLobby!.gameMode = 'moba';
    panel.render(mobaState, true);
    expect(findNodes(root, (n) => n.className.includes('tier-start-bar'))).toHaveLength(0);

    // Standard lobby with Tier Start Off and no T4 units
    panel.render(makeStandardState({ enabledCustomUnits: ['zzz_custom_other'] }), true);
    const tierBar = findNodes(root, (n) => n.className.includes('tier-start-bar'));
    expect(tierBar).toHaveLength(1);

    // Clicking T4 while locked emits ONE call with BOTH enabledCustomUnits and tierStart
    const t4Btn = findNodes(
      tierBar[0],
      (n) => n.tagName === 'BUTTON' && n.className.includes('tier-start-btn-t4'),
    )[0];
    expect(t4Btn).toBeTruthy();
    expect(collectAllText(t4Btn)).toContain('🔒');
    t4Btn.click();
    expect(configUpdates.at(-1)).toEqual({
      enabledCustomUnits: [
        'zzz_custom_other',
        ...TIER_START_RECOMMENDED_T4_UNITS,
      ],
      tierStart: { tier: 't4', ecoScale: 1.0 },
    });

    // Adjacent "Enable T4 Eco" button also works when T4 units are missing
    const enableT4Btn = findNodes(
      tierBar[0],
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Enable T4 Eco',
    )[0];
    expect(enableT4Btn).toBeTruthy();
    enableT4Btn.click();
    expect(configUpdates.at(-1)).toEqual({
      enabledCustomUnits: [
        'zzz_custom_other',
        ...TIER_START_RECOMMENDED_T4_UNITS,
      ],
      tierStart: { tier: 't4', ecoScale: 1.0 },
    });

    // T3 active without custom T3 units shows hint + "Enable Custom T3 Eco" button
    panel.render(
      makeStandardState({
        tierStart: { tier: 't3', ecoScale: 1.0 },
        enabledCustomUnits: [],
        modOptions: { quick_start: 't1_metal' },
      }),
      true,
    );
    expect(collectAllText(root)).toContain(
      'BAR Quick Start is paused while Tier Start is active',
    );
    const enableT3Btn = findNodes(
      root,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Enable Custom T3 Eco',
    )[0];
    expect(enableT3Btn).toBeTruthy();
    enableT3Btn.click();
    expect(configUpdates.at(-1)).toEqual({
      enabledCustomUnits: [...TIER_START_CUSTOM_T3_UNITS],
    });

    // Slider input updates live label + preview immediately; change emits config update
    const slider = findNodes(root, (n) => n.className.includes('tier-start-eco-slider'))[0];
    const scaleLabel = findNodes(root, (n) => n.className.includes('tier-start-eco-label'))[0];
    const previewEl = findNodes(root, (n) => n.className.includes('tier-start-preview'))[0];
    expect(scaleLabel.textContent).toBe('1.0× Standard');

    const countBeforeSliderInput = configUpdates.length;
    slider.value = '0.5';
    slider.dispatch('input');
    expect(scaleLabel.textContent).toBe('0.5× Lean');
    expect(configUpdates.length).toBe(countBeforeSliderInput);

    slider.value = '2';
    slider.dispatch('input');
    expect(scaleLabel.textContent).toBe('2.0× Boom');
    expect(previewEl.textContent).toContain('16000M');
    expect(configUpdates.length).toBe(countBeforeSliderInput);

    slider.dispatch('change');
    expect(configUpdates.at(-1)).toEqual({
      tierStart: { tier: 't3', ecoScale: 2 },
    });

    // Non-host sees active state & preview, with controls disabled
    panel.render(
      makeStandardState({ tierStart: { tier: 't3', ecoScale: 1.5 } }),
      false,
    );
    const nonHostBtns = findNodes(root, (n) => n.className.includes('tier-start-btn'));
    expect(nonHostBtns.every((b) => b.getAttribute('disabled') === '')).toBe(true);
    const nonHostSlider = findNodes(root, (n) => n.className.includes('tier-start-eco-slider'))[0];
    expect(nonHostSlider.getAttribute('disabled')).toBe('');

    // Preset apply with tierStart: null clears Tier Start; undefined preserves Tier Start
    panel.setPresets([
      {
        id: 'p-clear',
        name: 'Clear Tier',
        updatedAt: '2026-12-19T00:00:00Z',
        modOptions: {},
        tierStart: null,
      },
      {
        id: 'p-legacy',
        name: 'Legacy Preset',
        updatedAt: '2026-12-19T00:00:00Z',
        modOptions: { startmetal: '1500' },
        bots: [
          {
            allyTeamId: 1,
            aiShortName: 'BARb',
            aiKind: 'skirmish',
            startBranch: 'vehicles',
          },
        ],
      },
    ]);
    panel.render(
      makeStandardState({ tierStart: { tier: 't2', ecoScale: 1.0 } }),
      true,
    );
    const applyBtn = findNodes(
      root,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Apply Preset',
    )[0];
    applyBtn.click();
    expect(configUpdates.at(-1)).toEqual({ tierStart: null });

    const presetSelect = findNodes(root, (n) => n.className.includes('preset-select'))[0];
    presetSelect.value = 'p-legacy';
    presetSelect.dispatch('change');
    const applyLegacyBtn = findNodes(
      root,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Apply Preset',
    )[0];
    applyLegacyBtn.click();
    expect(modOptUpdates.at(-1)?.updates).toEqual({ startmetal: '1500' });
    expect(appliedBots.at(-1)?.[0]?.startBranch).toBe('vehicles');
    // tierStart should NOT have been overwritten by p-legacy (no extra update_custom_config)
    expect(configUpdates.at(-1)).toEqual({ tierStart: null });

    // Preset save writes tierStart: null when Tier Start Off, and bots[].startBranch
    const saveSpy = mockJsonFetch(200, {
      preset: {
        id: 'p-saved',
        name: 'Saved',
        updatedAt: '2026-12-19T00:00:00Z',
        modOptions: {},
        tierStart: null,
      },
    });
    panel.render(makeStandardState({ tierStart: undefined }), true);
    findNodes(
      root,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Save Preset',
    )[0].click();
    const saveForm = findNodes(root, (n) => n.className.includes('preset-save-form'))[0];
    const nameInput = findNodes(saveForm, (n) => n.tagName === 'INPUT')[0];
    nameInput.value = 'Saved Setup';
    nameInput.dispatch('input');
    saveForm.dispatch('submit');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const savedBody = JSON.parse(String(saveSpy.mock.calls[0][1]?.body));
    expect(savedBody.tierStart).toBeNull();
    expect(savedBody.bots?.[0]?.startBranch).toBe('air');

    panel.destroy();
  });

  it('renders per-slot Starting Type selector in RosterBoard only when Tier Start is active and enforces permissions + Sea guard', () => {
    const { root } = createFakeDom();
    const slotUpdates: Array<{ playerNum?: number; startBranch?: TierStartBranch | null }> = [];
    const board = new RosterBoard(root, {
      onClaimSlot: () => {},
      onJoinSpectator: () => {},
      onUnclaimSlot: () => {},
      onSetSlotMode: () => {},
      onSetAllUnclaimedMode: () => {},
      onUpdateSlotSettings: (params) => {
        slotUpdates.push({ playerNum: params.playerNum, startBranch: params.startBranch });
      },
    });

    const baseState = (
      tierStart?: TierStartConfig,
      matchStatus: RoomState['matchStatus'] = 'IDLE',
    ): RoomState => ({
      roomId: 'room-roster-tier',
      title: 'Standard Lobby',
      mode: 'custom',
      createdAt: '2026-12-19T00:00:00Z',
      hasPasscode: true,
      replay: null,
      targetFrame: 0,
      maxAIsPerWorker: 24,
      matchStatus,
      slots: [
        {
          playerNum: 0,
          originalName: 'Host',
          teamId: 0,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'human',
          claimedByMemberId: 'm1',
          claimedByName: 'Host',
          startBranch: 'bots',
        },
        {
          playerNum: 1,
          originalName: 'Guest',
          teamId: 1,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'human',
          claimedByMemberId: 'm2',
          claimedByName: 'Guest',
          startBranch: 'auto',
        },
        {
          playerNum: 2,
          originalName: 'BARb',
          teamId: 2,
          allyTeamId: 1,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'ai',
          claimedByMemberId: null,
          claimedByName: null,
          aiShortName: 'BARb',
          startBranch: 'vehicles',
        },
      ],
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
          displayName: 'Guest',
          isHost: false,
          isEditor: false,
          ready: false,
          connected: true,
          claimedPlayerNum: 1,
        },
      ],
      customLobby: {
        title: 'Standard Lobby',
        engineVersion: '2026',
        gameType: 'Beyond All Reason',
        gameMode: 'standard',
        mapName: 'Supreme Isthmus v2.1',
        startPosType: 2,
        allyTeams: [
          { allyTeamId: 0, name: 'Team 1', startBox: { left: 0, top: 0, right: 0.3, bottom: 1 } },
          { allyTeamId: 1, name: 'Team 2', startBox: { left: 0.7, top: 0, right: 1, bottom: 1 } },
        ],
        startBoxPresetIndex: null,
        modOptions: {},
        mapOptions: {},
        ...(tierStart ? { tierStart } : {}),
      },
    });

    // Tier Start Off -> no branch selectors or badges
    board.render(baseState(undefined), 'm1', true);
    expect(findNodes(root, (n) => n.className.includes('tier-start-branch-select'))).toHaveLength(0);
    expect(findNodes(root, (n) => n.className.includes('tier-start-branch-badge'))).toHaveLength(0);

    // T2 active -> Host sees editable select on all 3 rows, Sea option enabled
    board.render(baseState({ tier: 't2', ecoScale: 1.0 }), 'm1', true);
    const t2Selects = findNodes(root, (n) => n.className.includes('tier-start-branch-select'));
    expect(t2Selects).toHaveLength(3);
    const t2SeaOpt = findNodes(t2Selects[0], (n) => n.tagName === 'OPTION' && n.attrs.value === 'sea')[0];
    expect(t2SeaOpt.getAttribute('disabled')).toBeNull();

    // T3 active -> Sea option disabled with tooltip
    board.render(baseState({ tier: 't3', ecoScale: 1.0 }), 'm1', true);
    const t3Selects = findNodes(root, (n) => n.className.includes('tier-start-branch-select'));
    expect(t3Selects).toHaveLength(3);
    const t3SeaOpt = findNodes(t3Selects[0], (n) => n.tagName === 'OPTION' && n.attrs.value === 'sea')[0];
    expect(t3SeaOpt.getAttribute('disabled')).toBe('');
    expect(t3SeaOpt.getAttribute('title')).toBe(
      'Sea start is T2-only until T3/T4 water buildings are added',
    );

    // Host updates bot slot 2 to 'air'
    t3Selects[2].value = 'air';
    t3Selects[2].dispatch('change');
    expect(slotUpdates[0]).toEqual({ playerNum: 2, startBranch: 'air' });

    // Non-host m2 -> editable select ONLY on own slot (1), read-only badges on others
    board.render(baseState({ tier: 't3', ecoScale: 1.0 }), 'm2', false);
    const m2Selects = findNodes(root, (n) => n.className.includes('tier-start-branch-select'));
    const m2Badges = findNodes(root, (n) => n.className.includes('tier-start-branch-badge'));
    expect(m2Selects).toHaveLength(1);
    expect(m2Badges).toHaveLength(2);
    m2Selects[0].value = 'vehicles';
    m2Selects[0].dispatch('change');
    expect(slotUpdates[1]).toEqual({ playerNum: 1, startBranch: 'vehicles' });

    // Match active -> read-only badges only (no editable selects)
    board.render(baseState({ tier: 't3', ecoScale: 1.0 }, 'LIVE'), 'm1', true);
    expect(findNodes(root, (n) => n.className.includes('tier-start-branch-select'))).toHaveLength(0);
    expect(findNodes(root, (n) => n.className.includes('tier-start-branch-badge'))).toHaveLength(3);
  });
});

describe('MapAndBoxesPanel startbox drag commit', () => {
  it('preserves untouched teams official polygon and rect when dragging a rectangular box on an official layout', () => {
    const originalImage = globalThis.Image;
    const originalResizeObserver = globalThis.ResizeObserver;
    try {
      const { root } = createFakeDom();
      (
        globalThis.window as unknown as {
          requestAnimationFrame: (cb: () => void) => number;
        }
      ).requestAnimationFrame = () => 0;
      globalThis.Image = class FakeImage {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        src = '';
        naturalWidth = 0;
        naturalHeight = 0;
      } as unknown as typeof Image;
      globalThis.ResizeObserver = class FakeResizeObserver {
        observe() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;

      const updates: MapConfigUpdatePayload[] = [];
      const panel = new MapAndBoxesPanel(root, {
        onUpdateCustomConfig: (patch) => updates.push(patch),
      });

      const catalogEntry: BarMapCatalogEntry = {
        springName: 'Supreme Isthmus v2.1',
        displayName: 'Supreme Isthmus',
        fileName: 'supreme_isthmus_v2.1.sd7',
        author: 'BAR',
        description: 'Classic 8v8',
        certified: true,
        width: 20,
        height: 20,
        playerCountMin: 2,
        playerCountMax: 16,
        mapLists: ['8v8'],
        previewUrl: null,
        teiserverStartboxesEncoded: 'OFFICIAL_SET_ENC',
        startboxesSets: [
          {
            maxPlayersPerStartbox: 8,
            startboxes: [
              {
                // Team 1 official SW polygon (0..200 scale)
                poly: [
                  { x: 0, y: 120 },
                  { x: 80, y: 120 },
                  { x: 60, y: 200 },
                  { x: 0, y: 200 },
                ],
                rect: { left: 0, top: 0.6, right: 0.4, bottom: 1 },
              },
              {
                // Team 2 official NE polygon (0..200 scale)
                poly: [
                  { x: 120, y: 0 },
                  { x: 200, y: 0 },
                  { x: 200, y: 80 },
                  { x: 140, y: 80 },
                ],
                rect: { left: 0.6, top: 0, right: 1, bottom: 0.4 },
              },
              {
                // Team 3 official 2-point rect (no polygon)
                poly: [
                  { x: 0, y: 0 },
                  { x: 50, y: 50 },
                ],
                rect: { left: 0, top: 0, right: 0.25, bottom: 0.25 },
              },
            ],
          },
        ],
      };

      const state: RoomState = {
        roomId: 'room-drag-official',
        title: 'Isthmus Test',
        mode: 'custom',
        createdAt: '2026-12-19T00:00:00Z',
        hasPasscode: true,
        replay: null,
        targetFrame: 0,
        maxAIsPerWorker: 24,
        matchStatus: 'IDLE',
        slots: [],
        members: [],
        customLobby: {
          title: 'Isthmus Test',
          engineVersion: '2026',
          gameType: 'Beyond All Reason',
          gameMode: 'standard',
          mapName: 'Supreme Isthmus v2.1',
          startPosType: 2,
          // Intentionally stale E vs W / default rects on Teams 2 and 3 to ensure officialSet is preserved
          allyTeams: [
            {
              allyTeamId: 0,
              name: 'Team 1',
              startBox: { left: 0, top: 0, right: 0.25, bottom: 1 },
            },
            {
              allyTeamId: 1,
              name: 'Team 2',
              startBox: { left: 0.75, top: 0, right: 1, bottom: 1 },
            },
            {
              allyTeamId: 2,
              name: 'Team 3',
              startBox: { left: 0.4, top: 0.4, right: 0.6, bottom: 0.6 },
            },
          ],
          startBoxPresetIndex: 0,
          startBoxesSetEncoded: 'OFFICIAL_SET_ENC',
          modOptions: {},
          mapOptions: {},
        },
      };

      panel.setMapCatalog([catalogEntry]);
      panel.render(state, 'tok', true);

      const canvas = findNodes(root, (n) => n.tagName === 'CANVAS')[0] as FakeNode & {
        getBoundingClientRect?: () => { left: number; top: number; width: number; height: number };
        setPointerCapture?: (id: number) => void;
        getContext?: () => null;
      };
      expect(canvas).toBeTruthy();

      // Square map (20x20) inside 200x200 canvas -> offsetX=0, offsetY=0, drawW=200, drawH=200
      canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 200 });
      canvas.setPointerCapture = () => {};
      canvas.getContext = () => null;

      // Normal drag (no Shift) for Team 1 (selectedEditTeamIdx=0): (20, 40) -> (80, 120) => left=0.1, top=0.2, right=0.4, bottom=0.6
      canvas.dispatch('pointerdown', { button: 0, clientX: 20, clientY: 40, pointerId: 1, shiftKey: false });
      canvas.dispatch('pointermove', { clientX: 80, clientY: 120, pointerId: 1, shiftKey: false });
      canvas.dispatch('pointerup', { clientX: 80, clientY: 120, pointerId: 1, shiftKey: false });

      expect(updates).toHaveLength(1);
      expect(updates[0].startBoxPresetIndex).toBeNull();
      expect(updates[0].startBoxesSetEncoded).toBeNull();
      expect(updates[0].allyTeams).toEqual([
        {
          allyTeamId: 0,
          name: 'Team 1',
          startBox: { left: 0.1, top: 0.2, right: 0.4, bottom: 0.6 },
        },
        {
          allyTeamId: 1,
          name: 'Team 2',
          startBox: { left: 0.6, top: 0, right: 1, bottom: 0.4 },
          startPoly: [
            { x: 0.6, y: 0 },
            { x: 1, y: 0 },
            { x: 1, y: 0.4 },
            { x: 0.7, y: 0.4 },
          ],
        },
        {
          allyTeamId: 2,
          name: 'Team 3',
          startBox: { left: 0, top: 0, right: 0.25, bottom: 0.25 },
        },
      ]);

      panel.destroy();
    } finally {
      globalThis.Image = originalImage;
      globalThis.ResizeObserver = originalResizeObserver;
    }
  });
});

describe('Custom unit groups — deriveCustomUnitGroups, toggleCustomUnitGroup, and ModOptionsPanel UI', () => {
  const groupedUnits: BarMutatorUnitSummary[] = [
    {
      id: 'zzz_eco_t2_nano_turret',
      name: 'T2 Heavy Nano Turret',
      kind: 'building',
      category: 'utility',
      group: 'T3 Eco',
      description: 'T2 heavy nano',
    },
    {
      id: 'zzz_eco_t3_constructor',
      name: 'Apex Construction Mech',
      kind: 'unit',
      category: 'utility',
      group: 'T3 Eco',
      description: 'T3 gantry constructor',
    },
    {
      id: 'zzz_eco_t3_fusion_reactor',
      name: 'T3 Fusion Reactor',
      kind: 'building',
      category: 'economy',
      group: 'T3 Eco',
      description: 'T3 power',
    },
    {
      id: 'zzz_eco_t4_singularity_reactor',
      name: 'T4 Singularity Reactor',
      kind: 'building',
      category: 'economy',
      group: 'T4 Eco',
      description: 'T4 power',
    },
    {
      id: 'zzz_eco_t4_nano_array',
      name: 'T4 Nano Array',
      kind: 'building',
      category: 'utility',
      group: 'T4 Eco',
      description: 'T4 nano',
    },
    {
      id: 'zzz_dust_tank',
      name: 'Dust Tank',
      kind: 'unit',
      category: 'ground',
      group: 'Dust Column',
      description: 'Dust unit A',
    },
    {
      id: 'zzz_dust_artillery',
      name: 'Dust Artillery',
      kind: 'unit',
      category: 'ground',
      group: 'Dust Column',
      description: 'Dust unit B',
    },
    {
      id: 'zzz_test_arc_spire',
      name: 'Arc Spire',
      kind: 'building',
      category: 'economy',
      group: 'Within Reason Classics',
      description: 'Classic A',
    },
    {
      id: 'zzz_test_prism_tank',
      name: 'Prism Tank',
      kind: 'unit',
      category: 'ground',
      group: 'Within Reason Classics',
      description: 'Classic B',
    },
    {
      id: 'zzz_alpha_a',
      name: 'Alpha A',
      kind: 'unit',
      category: 'ground',
      group: 'Alpha Pack',
      description: 'Contributor pack A',
    },
    {
      id: 'zzz_alpha_b',
      name: 'Alpha B',
      kind: 'unit',
      category: 'ground',
      group: 'Alpha Pack',
      description: 'Contributor pack B',
    },
    {
      id: 'zzz_solo_grouped',
      name: 'Solo Grouped',
      kind: 'unit',
      category: 'ground',
      group: 'Single Unit Group',
      description: 'Filtered out by minUnits=2',
    },
  ];

  it('derives ordered group summaries, enforces minUnits, and toggles groups non-destructively', () => {
    const groups = deriveCustomUnitGroups(
      groupedUnits,
      new Set(['zzz_eco_t2_nano_turret', 'zzz_eco_t4_singularity_reactor', 'zzz_eco_t4_nano_array']),
    );
    expect(groups.map((g) => g.name)).toEqual([
      'T3 Eco',
      'T4 Eco',
      'Dust Column',
      'Alpha Pack',
      'Within Reason Classics',
    ]);

    const t3 = groups[0];
    expect(t3.state).toBe('partial');
    expect(t3.enabledCount).toBe(1);
    expect(t3.totalCount).toBe(3);

    const t4 = groups[1];
    expect(t4.state).toBe('on');
    expect(t4.enabledCount).toBe(2);

    const dust = groups[2];
    expect(dust.state).toBe('off');
    expect(dust.enabledCount).toBe(0);

    // Partial -> toggle completes group while preserving T4 Eco
    const afterPartialToggle = toggleCustomUnitGroup(
      ['zzz_eco_t2_nano_turret', 'zzz_eco_t4_singularity_reactor', 'zzz_eco_t4_nano_array'],
      t3.unitIds,
    );
    expect(afterPartialToggle).toEqual([
      'zzz_eco_t2_nano_turret',
      'zzz_eco_t4_singularity_reactor',
      'zzz_eco_t4_nano_array',
      'zzz_eco_t3_constructor',
      'zzz_eco_t3_fusion_reactor',
    ]);

    // On -> toggle disables ONLY that group, keeping T4 Eco intact
    const afterOnToggle = toggleCustomUnitGroup(afterPartialToggle, t3.unitIds);
    expect(afterOnToggle).toEqual([
      'zzz_eco_t4_singularity_reactor',
      'zzz_eco_t4_nano_array',
    ]);

    // Off -> toggle enables all group units alongside existing ones
    const afterOffToggle = toggleCustomUnitGroup(afterOnToggle, dust.unitIds);
    expect(afterOffToggle).toEqual([
      'zzz_eco_t4_singularity_reactor',
      'zzz_eco_t4_nano_array',
      'zzz_dust_tank',
      'zzz_dust_artillery',
    ]);
  });

  it('supports inline bar group toggle, partial tweaking in modal, and group filtering', () => {
    const dom = createFakeDom();
    let enabledUnits: string[] = [];
    const configUpdates: string[][] = [];

    const makeRoom = (): RoomState => ({
      roomId: 'room-groups-ui',
      title: 'Group Toggle Test',
      mode: 'custom',
      createdAt: '2026-12-19T00:00:00Z',
      hasPasscode: true,
      replay: null,
      targetFrame: 0,
      maxAIsPerWorker: 24,
      slots: [],
      members: [],
      matchStatus: 'IDLE',
      customLobby: {
        title: 'Group Toggle Test',
        engineVersion: '2026',
        gameType: 'Beyond All Reason',
        gameMode: 'standard',
        mapName: 'Supreme Isthmus v2.1',
        startPosType: 2,
        allyTeams: [],
        startBoxPresetIndex: null,
        modOptions: {},
        mapOptions: {},
        enabledCustomUnits: [...enabledUnits],
      },
    });

    const panel = new ModOptionsPanel(dom.root, {
      onSetModOptions: () => {},
      onUpdateCustomConfig: (patch) => {
        if (patch.enabledCustomUnits !== undefined) {
          enabledUnits = [...patch.enabledCustomUnits];
          configUpdates.push([...enabledUnits]);
          panel.render(makeRoom(), true);
        }
      },
    });
    panel.setCustomUnitsCatalog(groupedUnits);
    panel.render(makeRoom(), true);

    // 1. Inline bar renders quick group buttons
    const barT3Btn = findNodes(
      dom.root,
      (n) =>
        n.className.includes('cu-bar-group-btn') &&
        n.getAttribute('data-unit-group') === 'T3 Eco',
    )[0];
    expect(barT3Btn).toBeTruthy();
    expect(barT3Btn.getAttribute('aria-pressed')).toBe('false');
    expect(collectAllText(barT3Btn)).toContain('0/3');

    // Click inline T3 Eco button -> enables all 3 T3 Eco units
    barT3Btn.click();
    expect(configUpdates.at(-1)).toEqual([
      'zzz_eco_t2_nano_turret',
      'zzz_eco_t3_constructor',
      'zzz_eco_t3_fusion_reactor',
    ]);
    const barT3AfterOn = findNodes(
      dom.root,
      (n) =>
        n.className.includes('cu-bar-group-btn') &&
        n.getAttribute('data-unit-group') === 'T3 Eco',
    )[0];
    expect(barT3AfterOn.getAttribute('aria-pressed')).toBe('true');
    expect(collectAllText(barT3AfterOn)).toContain('3/3');

    // 2. Open modal -> toggle Dust Column on, then manually disable one T3 Eco building
    findNodes(dom.root, (n) => n.className.includes('cu-manage-btn'))[0].click();
    const getOverlay = () => dom.body.children[0];

    const modalDustToggle = findNodes(
      getOverlay(),
      (n) =>
        n.className.includes('cu-group-toggle') &&
        n.getAttribute('data-unit-group') === 'Dust Column',
    )[0];
    expect(modalDustToggle.getAttribute('aria-pressed')).toBe('false');
    modalDustToggle.click();
    expect(enabledUnits).toEqual([
      'zzz_eco_t2_nano_turret',
      'zzz_eco_t3_constructor',
      'zzz_eco_t3_fusion_reactor',
      'zzz_dust_tank',
      'zzz_dust_artillery',
    ]);

    // Filter modal to T3 Eco -> shows only T3 Eco units (hides Dust Tank & T4 Singularity)
    const t3FilterBtn = findNodes(
      getOverlay(),
      (n) =>
        n.className.includes('cu-group-filter-btn') &&
        n.getAttribute('data-filter-group') === 'T3 Eco',
    )[0];
    expect(t3FilterBtn.getAttribute('aria-pressed')).toBe('false');
    t3FilterBtn.click();

    const filteredBodyText = collectAllText(
      findNodes(getOverlay(), (n) => n.className.includes('custom-units-modal-body'))[0],
    );
    expect(filteredBodyText).toContain('T2 Heavy Nano Turret');
    expect(filteredBodyText).toContain('Apex Construction Mech');
    expect(filteredBodyText).toContain('T3 Fusion Reactor');
    expect(filteredBodyText).not.toContain('Dust Tank');
    expect(filteredBodyText).not.toContain('T4 Singularity Reactor');

    // Uncheck T3 Fusion Reactor individually -> T3 Eco becomes aria-pressed="mixed" (2/3)
    const fusionCheckbox = findNodes(
      getOverlay(),
      (n) => n.attrs.id === 'mutator-unit-toggle-zzz_eco_t3_fusion_reactor',
    )[0];
    expect(fusionCheckbox).toBeTruthy();
    fusionCheckbox.checked = false;
    fusionCheckbox.dispatch('change');

    expect(enabledUnits).toEqual([
      'zzz_eco_t2_nano_turret',
      'zzz_eco_t3_constructor',
      'zzz_dust_tank',
      'zzz_dust_artillery',
    ]);
    const modalT3Mixed = findNodes(
      getOverlay(),
      (n) =>
        n.className.includes('cu-group-toggle') &&
        n.getAttribute('data-unit-group') === 'T3 Eco',
    )[0];
    expect(modalT3Mixed.getAttribute('aria-pressed')).toBe('mixed');
    expect(collectAllText(modalT3Mixed)).toContain('2/3');

    // Clicking mixed T3 Eco completes it back to 3/3 (true), clicking again turns ONLY T3 Eco off
    modalT3Mixed.click();
    expect(enabledUnits).toEqual([
      'zzz_eco_t2_nano_turret',
      'zzz_eco_t3_constructor',
      'zzz_dust_tank',
      'zzz_dust_artillery',
      'zzz_eco_t3_fusion_reactor',
    ]);
    const modalT3Full = findNodes(
      getOverlay(),
      (n) =>
        n.className.includes('cu-group-toggle') &&
        n.getAttribute('data-unit-group') === 'T3 Eco',
    )[0];
    expect(modalT3Full.getAttribute('aria-pressed')).toBe('true');

    modalT3Full.click();
    expect(enabledUnits).toEqual(['zzz_dust_tank', 'zzz_dust_artillery']);

    // Clear filter -> Dust Tank reappears in modal body
    const t3FilterBtnActive = findNodes(
      getOverlay(),
      (n) =>
        n.className.includes('cu-group-filter-btn') &&
        n.getAttribute('data-filter-group') === 'T3 Eco',
    )[0];
    expect(t3FilterBtnActive.getAttribute('aria-pressed')).toBe('true');
    t3FilterBtnActive.click();
    expect(
      collectAllText(
        findNodes(getOverlay(), (n) => n.className.includes('custom-units-modal-body'))[0],
      ),
    ).toContain('Dust Tank');

    // Non-host sees disabled inline group toggle buttons
    panel.render(makeRoom(), false);
    const nonHostBarBtns = findNodes(dom.root, (n) =>
      n.className.includes('cu-bar-group-btn'),
    );
    expect(nonHostBarBtns.length).toBeGreaterThan(0);
    expect(nonHostBarBtns.every((b) => b.getAttribute('disabled') === '')).toBe(true);

    panel.destroy();
  });
});

describe('Role Permissions (Host vs Editor vs Player), Capacity Polling & Second-Launch Warning', () => {
  function createStorageMock(): Storage {
    const map = new Map<string, string>();
    return {
      get length() {
        return map.size;
      },
      clear() {
        map.clear();
      },
      getItem(key: string) {
        return map.has(key) ? map.get(key)! : null;
      },
      key(index: number) {
        return [...map.keys()][index] ?? null;
      },
      removeItem(key: string) {
        map.delete(key);
      },
      setItem(key: string, value: string) {
        map.set(key, String(value));
      },
    };
  }

  function makeRoleTestState(overrides: Partial<RoomState> = {}): RoomState {
    return {
      roomId: 'room-roles-1',
      title: 'Role Matrix Room',
      mode: 'custom',
      createdAt: '2026-12-20T00:00:00.000Z',
      hasPasscode: false,
      replay: null,
      targetFrame: 0,
      maxAIsPerWorker: 24,
      matchStatus: 'IDLE',
      slots: [
        {
          playerNum: 0,
          originalName: 'HostPlayer',
          teamId: 0,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'human',
          claimedByMemberId: 'm-host',
          claimedByName: 'HostPlayer',
        },
        {
          playerNum: 1,
          originalName: 'EditorPlayer',
          teamId: 1,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'human',
          claimedByMemberId: 'm-editor',
          claimedByName: 'EditorPlayer',
        },
        {
          playerNum: 2,
          originalName: 'RegularPlayer',
          teamId: 2,
          allyTeamId: 1,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'human',
          claimedByMemberId: 'm-player',
          claimedByName: 'RegularPlayer',
        },
        {
          playerNum: 3,
          originalName: 'BARb (hard)',
          teamId: 3,
          allyTeamId: 1,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'ai',
          aiShortName: 'BARb',
          aiKind: 'skirmish',
          aiOptions: { profile: 'hard' },
          claimedByMemberId: null,
          claimedByName: null,
        },
        {
          playerNum: 4,
          originalName: 'SpecEditor',
          teamId: 0,
          allyTeamId: null,
          originalStatus: 'spectator',
          lastCommandFrame: null,
          mode: 'spectator',
          claimedByMemberId: 'm-spec',
          claimedByName: 'SpecEditor',
        },
      ],
      members: [
        {
          memberId: 'm-host',
          displayName: 'HostPlayer',
          isHost: true,
          isEditor: false,
          ready: true,
          connected: true,
          claimedPlayerNum: 0,
        },
        {
          memberId: 'm-editor',
          displayName: 'EditorPlayer',
          isHost: false,
          isEditor: true,
          ready: true,
          connected: true,
          claimedPlayerNum: 1,
        },
        {
          memberId: 'm-player',
          displayName: 'RegularPlayer',
          isHost: false,
          isEditor: false,
          ready: true,
          connected: true,
          claimedPlayerNum: 2,
        },
        {
          memberId: 'm-spec',
          displayName: 'SpecEditor',
          isHost: false,
          isEditor: true,
          ready: true,
          connected: true,
          claimedPlayerNum: 4,
        },
        {
          memberId: 'm-unseated',
          displayName: 'UnseatedGuest',
          isHost: false,
          isEditor: false,
          ready: false,
          connected: true,
          claimedPlayerNum: null,
        },
        {
          memberId: 'm-unseated-ed',
          displayName: 'UnseatedEditor',
          isHost: false,
          isEditor: true,
          ready: false,
          connected: true,
          claimedPlayerNum: null,
        },
      ],
      customLobby: {
        title: 'Role Matrix Room',
        engineVersion: '2026',
        gameType: 'Beyond All Reason',
        gameMode: 'standard',
        mapName: 'Supreme Isthmus v2.1',
        startPosType: 2,
        isFfa: false,
        allyTeams: [
          {
            allyTeamId: 0,
            name: 'Team 1',
            startBox: { left: 0, top: 0, right: 0.3, bottom: 1 },
          },
          {
            allyTeamId: 1,
            name: 'Team 2',
            startBox: { left: 0.7, top: 0, right: 1, bottom: 1 },
          },
        ],
        startBoxPresetIndex: null,
        modOptions: {},
        mapOptions: {},
      },
      ...overrides,
    };
  }

  it('keeps planner previews local, ignores stale terrain and closes on mode changes', async () => {
    const { root, body } = createFakeDom();
    window.requestAnimationFrame = () => 0;
    vi.stubGlobal('Image', class {});
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const requests: Array<(response: Response) => void> = [];
    globalThis.fetch = () => new Promise(resolve => requests.push(resolve));
    const onSetModOptions = vi.fn();
    const panel = new MapAndBoxesPanel(root, { onUpdateCustomConfig() {}, onSetModOptions });
    try {
      const state = makeRoleTestState();
      const config = state.customLobby!;
      config.modOptions = { map_waterlevel: '45' };
      panel.render(state, 'token', false);
      expect(collectAllText(root)).toContain('Water +45');
      root.querySelector<HTMLButtonElement>('.map-wl-btn')!.click();
      expect(collectAllText(body)).toContain('Read-only');
      config.mapName = 'Second';
      panel.render(state, 'token', true);
      const terrain = (minHeight: number, maxHeight: number) => Response.json({
        minHeight, maxHeight, hasHeightmap: true, defaultLava: null,
      });
      requests[1](terrain(100, 800));
      await vi.waitFor(() => expect(collectAllText(body)).toContain('100 to 800'));
      requests[0](terrain(-148, 655));
      await new Promise(resolve => setTimeout(resolve, 5));
      expect(collectAllText(body)).toContain('100 to 800');
      const level = findNodes(body, n => n.attrs['aria-label'] === 'Water level')[0];
      level.value = '99';
      level.dispatch('input');
      expect(onSetModOptions).not.toHaveBeenCalled();
      findNodes(body, n => n.textContent === 'Apply to Lobby')[0].click();
      expect(onSetModOptions).toHaveBeenCalledWith({ updates: { map_waterlevel: '99' } });
      findNodes(root, n => n.textContent === 'Hide water overlay')[0].click();
      expect(collectAllText(root)).toContain('Show water overlay');
      root.querySelector<HTMLButtonElement>('.map-wl-btn')!.click();
      config.gameMode = 'td';
      panel.render(state, 'token', true);
      expect(collectAllText(body)).not.toContain('Planner');
      expect(root.querySelector('.map-wl-btn')).toBeNull();
      config.gameMode = 'moba';
      panel.render(state, 'token', true);
      expect(root.querySelector('.map-wl-btn')).toBeNull();
    } finally {
      panel.destroy();
      vi.unstubAllGlobals();
    }
  });

  it('allows Editor to manage roster/bots/teams/bonuses while forbidding Kick and Grant/Revoke edit access, and shows EDITOR badges + host Grant/Revoke across seated, spectator, and unseated members', () => {
    const { root } = createFakeDom();
    const granted: string[] = [];
    const revoked: string[] = [];
    const kicked: string[] = [];
    const moved: Array<{ allyTeamId: number; playerNum?: number }> = [];
    const removed: number[] = [];

    const board = new RosterBoard(root, {
      onClaimSlot: () => {},
      onJoinSpectator: () => {},
      onUnclaimSlot: () => {},
      onSetSlotMode: () => {},
      onSetAllUnclaimedMode: () => {},
      onSetFfa: () => {},
      onSetAllyTeamCount: () => {},
      onBalanceTeams: () => {},
      onMoveToTeam: (allyTeamId, playerNum) => {
        moved.push({ allyTeamId, playerNum });
      },
      onAddAiSlot: () => {},
      onRemoveSlot: (playerNum) => {
        removed.push(playerNum);
      },
      onUpdateSlotSettings: () => {},
      onKickMember: (id) => {
        kicked.push(id);
      },
      onGrantEditAccess: (id) => {
        granted.push(id);
      },
      onRevokeEditAccess: (id) => {
        revoked.push(id);
      },
    });

    const state = makeRoleTestState();

    // 1. Render as Host: sees EDITOR badges and Grant/Revoke buttons on seated, spectator, AND unseated members
    board.render(state, 'm-host', true, false);
    const editorTags = findNodes(
      root,
      (n) => n.className.includes('role-tag') && n.textContent === 'EDITOR',
    );
    // EditorPlayer (seated) + SpecEditor (spectator) + UnseatedEditor (unseated) = 3 EDITOR badges
    expect(editorTags).toHaveLength(3);

    const grantBtns = findNodes(
      root,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Grant edit access',
    );
    const revokeBtns = findNodes(
      root,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Revoke edit access',
    );
    // RegularPlayer (seated) + UnseatedGuest (unseated) = 2 Grant buttons
    expect(grantBtns).toHaveLength(2);
    // EditorPlayer (seated) + SpecEditor (spectator) + UnseatedEditor (unseated) = 3 Revoke buttons
    expect(revokeBtns).toHaveLength(3);

    // Click Grant on RegularPlayer & UnseatedGuest, Revoke on EditorPlayer, SpecEditor, UnseatedEditor
    grantBtns.forEach((b) => b.click());
    revokeBtns.forEach((b) => b.click());
    expect(granted).toEqual(['m-player', 'm-unseated']);
    expect(revoked).toEqual(['m-editor', 'm-spec', 'm-unseated-ed']);

    // Unseated section displays both unseated members
    const unseatedBlock = findNodes(root, (n) =>
      n.className.includes('unseated-members-block'),
    )[0];
    expect(unseatedBlock).toBeTruthy();
    expect(collectAllText(unseatedBlock)).toContain('UnseatedGuest');
    expect(collectAllText(unseatedBlock)).toContain('UnseatedEditor');

    // 2. Render as Editor (isHost=false, isEditor=true)
    board.render(state, 'm-editor', false, true);
    const editorText = collectAllText(root);
    expect(editorText).toContain('Balance Teams');
    expect(editorText).toContain('+ Add Bot');
    expect(editorText).toContain('× Remove');
    expect(
      findNodes(root, (n) => n.className.includes('team-count-select')),
    ).toHaveLength(1);
    expect(
      findNodes(root, (n) => n.className.includes('bot-diff-pill')).length,
    ).toBeGreaterThan(0);
    expect(
      findNodes(root, (n) => n.className.includes('bonus-add-btn')).length,
    ).toBeGreaterThan(0);

    // Editor can move other players and remove bots
    const moveRightRegular = findNodes(
      root,
      (n) =>
        n.tagName === 'BUTTON' &&
        n.attrs['aria-label'] === 'Move RegularPlayer to previous team',
    )[0];
    expect(moveRightRegular).toBeTruthy();
    moveRightRegular.click();
    expect(moved).toEqual([{ allyTeamId: 0, playerNum: 2 }]);

    const removeBotBtn = findNodes(
      root,
      (n) => n.className.includes('slot-remove-btn'),
    )[0];
    expect(removeBotBtn).toBeTruthy();
    removeBotBtn.click();
    expect(removed).toEqual([3]);

    // Editor CANNOT see Kick or Grant/Revoke edit access anywhere
    expect(
      findNodes(root, (n) => n.className.includes('slot-kick-btn')),
    ).toHaveLength(0);
    expect(
      findNodes(
        root,
        (n) =>
          n.tagName === 'BUTTON' &&
          (n.textContent === 'Grant edit access' ||
            n.textContent === 'Revoke edit access'),
      ),
    ).toHaveLength(0);

    // 3. Active match locks Editor controls too
    board.render(
      makeRoleTestState({ matchStatus: 'LIVE' }),
      'm-editor',
      false,
      true,
    );
    expect(
      findNodes(root, (n) => n.className.includes('slot-move-arrow')),
    ).toHaveLength(0);
    expect(
      findNodes(root, (n) => n.className.includes('slot-remove-btn')),
    ).toHaveLength(0);
    const addBotLocked = findNodes(root, (n) =>
      n.className.includes('add-bot-trigger'),
    );
    expect(addBotLocked.every((b) => 'disabled' in b.attrs)).toBe(true);
    expect(kicked).toEqual([]);
  });

  it('gives Editor full setup control in MapAndBoxesPanel (with Standard Match fallback), ModOptionsPanel, TimelinePicker, and ReplayPreview while respecting active-match locks', () => {
    const originalImage = globalThis.Image;
    const originalResizeObserver = globalThis.ResizeObserver;
    try {
      globalThis.Image = class {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        src = '';
      } as unknown as typeof Image;
      globalThis.ResizeObserver = class {
        observe() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;

      const dom = createFakeDom();
      (globalThis.window as unknown as { requestAnimationFrame?: (cb: FrameRequestCallback) => number }).requestAnimationFrame = () => 0;

      // 1. MapAndBoxesPanel: Standard Match fallback & Editor canEdit=true
      const mapPanel = new MapAndBoxesPanel(dom.root, {
        onUpdateCustomConfig: () => {},
      });
      const blankMapState = makeRoleTestState();
      blankMapState.customLobby!.mapName = '';
      mapPanel.render(blankMapState, 'tok', true);
      expect(collectAllText(dom.root)).toContain('Standard Match');
      expect(collectAllText(dom.root)).not.toContain('Custom Match');
      expect(collectAllText(dom.root)).toContain('Browse Maps');
      const startPosEnabled = findNodes(dom.root, (n) =>
        n.className.includes('startpos-select'),
      )[0];
      expect('disabled' in startPosEnabled.attrs).toBe(false);

      // Active match locks MapAndBoxesPanel even when canEdit=true
      mapPanel.render(
        { ...blankMapState, matchStatus: 'LIVE' },
        'tok',
        true,
      );
      const startPosLocked = findNodes(dom.root, (n) =>
        n.className.includes('startpos-select'),
      )[0];
      expect('disabled' in startPosLocked.attrs).toBe(true);
      mapPanel.destroy();

      // 2. ModOptionsPanel: Editor (canEdit=true) gets Manage Custom Units, Tier Start, Apply Preset
      const modRoot = createFakeDom().root;
      const modPanel = new ModOptionsPanel(modRoot, {
        onSetModOptions: () => {},
        onUpdateCustomConfig: () => {},
      });
      modPanel.setPresets([
        {
          id: 'p1',
          name: 'Classic',
          updatedAt: '2026-12-20T00:00:00Z',
          modOptions: { startmetal: '1500' },
        },
      ]);
      modPanel.render(makeRoleTestState(), true);
      expect(collectAllText(modRoot)).toContain('Apply Preset');
      const tierT2Btn = findNodes(modRoot, (n) =>
        n.className.includes('tier-start-btn-t2'),
      )[0];
      expect('disabled' in tierT2Btn.attrs).toBe(false);
      modPanel.destroy();

      // 3. TimelinePicker & ReplayPreview: Editor (canEdit=true) can scrub/change replay; Player (false) is locked
      const resumeState: RoomState = {
        ...makeRoleTestState({ mode: 'resume', customLobby: undefined }),
        targetFrame: 3600,
        replay: {
          gameId: 'g1',
          unixTime: 1700000000,
          mapName: 'Red Comet',
          gameType: 'Beyond All Reason',
          engineVersion: '2026',
          startPosType: 2,
          totalFrames: 18000,
          durationSeconds: 600,
          headerGameTimeSec: 600,
          wallclockTimeSec: 600,
          maxPlayerNumSeen: 4,
          players: [],
          teams: [],
          allyTeams: [],
        },
      };

      const tlDom = createFakeDom();
      const committed: number[] = [];
      const timeline = new TimelinePicker(tlDom.root, {
        onCommitTimestamp: (f) => committed.push(f),
      });
      timeline.render(resumeState, true, 'tok');
      const slider = findNodes(tlDom.root, (n) =>
        n.className.includes('timeline-slider'),
      )[0] as FakeNode & { disabled?: boolean };
      const changeBtn = findNodes(tlDom.root, (n) =>
        n.className.includes('change-replay-btn'),
      )[0] as FakeNode & { hidden?: boolean; disabled?: boolean };
      expect(slider.disabled).toBe(false);
      expect(changeBtn.hidden).toBe(false);

      // Regular player (canEdit=false) is locked
      timeline.render(resumeState, false, 'tok');
      expect(slider.disabled).toBe(true);
      expect(changeBtn.hidden).toBe(true);

      const previewDom = createFakeDom();
      mockJsonFetch(200, {
        totalFrames: 18000,
        mapWidth: 8192,
        mapHeight: 8192,
        hasMinimapImage: false,
        activityBuckets: [],
        events: [],
        commands: [],
        startPositions: [],
      });
      const preview = new ReplayPreview(previewDom.root, {
        onCommitTimestamp: () => {},
      });
      preview.render(resumeState, 'tok', true);
      const hintEl = findNodes(previewDom.root, (n) =>
        n.className.includes('preview-hint-pill'),
      )[0];
      expect(hintEl.textContent).toBe('Drag chart to scrub');
      preview.render(resumeState, 'tok', false);
      expect(hintEl.textContent).not.toBe('Drag chart to scrub');
      preview.destroy();
    } finally {
      globalThis.Image = originalImage;
      globalThis.ResizeObserver = originalResizeObserver;
    }
  });

  it('keeps Start/ForceStart/Stop/Kick/Grant/Revoke/CloseLobby strictly host-only in LaunchPanel and shows EDITOR badges on members', () => {
    const { root } = createFakeDom();
    const storage = createStorageMock();
    storage.setItem('within_reason_sidebar_collapsed', 'false');
    (globalThis.window as unknown as { localStorage: Storage; location: { origin: string } }).localStorage = storage;
    (globalThis.window as unknown as { location: { origin: string } }).location = {
      origin: 'http://localhost:3000',
    };

    const granted: string[] = [];
    const revoked: string[] = [];
    const closed = vi.fn();

    const panel = new LaunchPanel(root, {
      onSetReady: () => {},
      onStartMatch: () => {},
      onForceStart: () => {},
      onStopMatch: () => {},
      onKickMember: () => {},
      onGrantEditAccess: (id) => granted.push(id),
      onRevokeEditAccess: (id) => revoked.push(id),
      onCloseLobby: closed,
    });

    const state = makeRoleTestState();

    // 1. Editor (isHost=false) sees Ready button and EDITOR badges, but NO Start Match, Kick, Grant/Revoke, or Close lobby
    panel.render(state, 'm-editor', 'tok-ed', false);
    const editorButtons = findNodes(root, (n) => n.tagName === 'BUTTON').map(
      (b) => b.textContent,
    );
    expect(editorButtons).toContain('Ready ✓');
    expect(editorButtons).not.toContain('Start Match');
    expect(editorButtons).not.toContain('Force Start');
    expect(editorButtons).not.toContain('Stop Match');
    expect(editorButtons).not.toContain('Kick');
    expect(editorButtons).not.toContain('Grant edit access');
    expect(editorButtons).not.toContain('Revoke edit access');
    expect(editorButtons).not.toContain('Close lobby');
    expect(
      findNodes(
        root,
        (n) => n.className.includes('role-tag') && n.textContent === 'EDITOR',
      ),
    ).toHaveLength(3);

    // 2. Host sees Start Match, Close lobby, Kick, and Grant/Revoke on all non-host members (seated, spectator, unseated)
    panel.render(state, 'm-host', 'tok-host', true);
    const hostButtons = findNodes(root, (n) => n.tagName === 'BUTTON');
    expect(hostButtons.some((b) => b.textContent === 'Start Match')).toBe(true);
    const closeBtn = hostButtons.find((b) => b.textContent === 'Close lobby')!;
    expect(closeBtn).toBeTruthy();
    closeBtn.click();
    expect(closed).toHaveBeenCalledTimes(1);

    const grantBtns = hostButtons.filter(
      (b) => b.textContent === 'Grant edit access',
    );
    const revokeBtns = hostButtons.filter(
      (b) => b.textContent === 'Revoke edit access',
    );
    expect(grantBtns).toHaveLength(2);
    expect(revokeBtns).toHaveLength(3);
    grantBtns.forEach((b) => b.click());
    revokeBtns.forEach((b) => b.click());
    expect(granted).toEqual(['m-player', 'm-unseated']);
    expect(revoked).toEqual(['m-editor', 'm-spec', 'm-unseated-ed']);

    panel.destroy();
  });

  it('polls fetchCapacity every 10s while idle and on visibilitychange, disabling Start Match when available === 0 while keeping Ready usable', async () => {
    vi.useFakeTimers();
    try {
      const { root } = createFakeDom();
      const storage = createStorageMock();
      storage.setItem('within_reason_sidebar_collapsed', 'false');
      (globalThis.window as unknown as { localStorage: Storage; location: { origin: string } }).localStorage = storage;
      (globalThis.window as unknown as { location: { origin: string } }).location = {
        origin: 'http://localhost:3000',
      };

      const visListeners: Array<() => void> = [];
      let visibilityState: DocumentVisibilityState = 'visible';
      const baseDoc = globalThis.document as unknown as Record<string, unknown>;
      Object.defineProperty(baseDoc, 'visibilityState', {
        get: () => visibilityState,
        configurable: true,
      });
      const origAdd = baseDoc.addEventListener as (
        t: string,
        cb: (e?: unknown) => void,
      ) => void;
      const origRem = baseDoc.removeEventListener as (
        t: string,
        cb: (e?: unknown) => void,
      ) => void;
      baseDoc.addEventListener = (t: string, cb: () => void) => {
        if (t === 'visibilitychange') visListeners.push(cb);
        origAdd(t, cb);
      };
      baseDoc.removeEventListener = (t: string, cb: () => void) => {
        if (t === 'visibilitychange') {
          const idx = visListeners.indexOf(cb);
          if (idx >= 0) visListeners.splice(idx, 1);
        }
        origRem(t, cb);
      };

      let capacityResponse = {
        total: 2,
        inUse: 2,
        available: 0,
        basePort: 8452,
        maxPort: 8453,
      };
      const fetchCapacitySpy = vi.fn(async () => ({ ...capacityResponse }));
      const onSetReady = vi.fn();

      const panel = new LaunchPanel(root, {
        onSetReady,
        onStartMatch: () => {},
        onForceStart: () => {},
        onStopMatch: () => {},
        fetchCapacity: fetchCapacitySpy,
      });

      const idleState = makeRoleTestState({
        members: [
          {
            memberId: 'm-host',
            displayName: 'HostPlayer',
            isHost: true,
            isEditor: false,
            ready: true,
            connected: true,
            claimedPlayerNum: 0,
          },
        ],
        slots: [makeRoleTestState().slots[0]],
      });

      panel.render(idleState, 'm-host', 'tok-host', true);
      await vi.advanceTimersByTimeAsync(0);

      expect(fetchCapacitySpy).toHaveBeenCalledTimes(1);
      const startBtnExhausted = findNodes(
        root,
        (n) => n.tagName === 'BUTTON' && n.textContent === 'Start Match',
      )[0];
      expect('disabled' in startBtnExhausted.attrs).toBe(true);
      expect(startBtnExhausted.attrs.title).toBe(
        'Waiting for available game server',
      );
      expect(collectAllText(root)).toContain(
        'Waiting for available game server',
      );

      // Ready button stays usable while capacity === 0
      const readyBtn = findNodes(
        root,
        (n) => n.tagName === 'BUTTON' && n.textContent === 'Ready ✓',
      )[0];
      expect('disabled' in readyBtn.attrs).toBe(false);
      readyBtn.click();
      expect(onSetReady).toHaveBeenCalledWith(false);

      // Next 10s poll frees up a slot -> Start Match automatically re-enables
      capacityResponse = { ...capacityResponse, inUse: 1, available: 1 };
      await vi.advanceTimersByTimeAsync(10_000);
      expect(fetchCapacitySpy).toHaveBeenCalledTimes(2);
      const startBtnAvailable = findNodes(
        root,
        (n) => n.tagName === 'BUTTON' && n.textContent === 'Start Match',
      )[0];
      expect('disabled' in startBtnAvailable.attrs).toBe(false);

      // Exhaust again via 10s poll, then restore via visibilitychange
      capacityResponse = { ...capacityResponse, inUse: 2, available: 0 };
      await vi.advanceTimersByTimeAsync(10_000);
      expect(fetchCapacitySpy).toHaveBeenCalledTimes(3);
      expect(
        'disabled' in
          findNodes(
            root,
            (n) => n.tagName === 'BUTTON' && n.textContent === 'Start Match',
          )[0].attrs,
      ).toBe(true);

      capacityResponse = { ...capacityResponse, inUse: 1, available: 1 };
      visibilityState = 'visible';
      for (const cb of [...visListeners]) cb();
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchCapacitySpy).toHaveBeenCalledTimes(4);
      expect(
        'disabled' in
          findNodes(
            root,
            (n) => n.tagName === 'BUTTON' && n.textContent === 'Start Match',
          )[0].attrs,
      ).toBe(false);

      // Destroy cleans up interval & visibilitychange listener
      panel.destroy();
      expect(visListeners).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(fetchCapacitySpy).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('warns before triggering a second within-reason://join launch when an active launch exists, keeps Launch anyway attached synchronously during click, and clears when match stops', async () => {
    const { root } = createFakeDom();
    const storage = createStorageMock();
    storage.setItem('within_reason_sidebar_collapsed', 'false');
    (globalThis.window as unknown as { localStorage: Storage; location: { origin: string } }).localStorage = storage;
    (globalThis.window as unknown as { location: { origin: string } }).location = {
      origin: 'http://localhost:3000',
    };

    const onLaunchClicked = vi.fn();
    const panel = new LaunchPanel(root, {
      onSetReady: () => {},
      onStartMatch: () => {},
      onForceStart: () => {},
      onStopMatch: () => {},
      onLaunchClicked,
    });

    const liveStateA = makeRoleTestState({
      roomId: 'room-A',
      matchStatus: 'LIVE',
    });

    // 1. First launch in Room A succeeds immediately and stores active launch record
    panel.render(liveStateA, 'm-host', 'tok-A', true);
    const launchA = findNodes(root, (n) =>
      n.className.includes('launch-cta'),
    )[0];
    let prevented = false;
    launchA.dispatch('click', {
      preventDefault: () => {
        prevented = true;
      },
    });
    expect(prevented).toBe(false);
    expect(onLaunchClicked).toHaveBeenCalledTimes(1);
    const storedRaw = storage.getItem(ACTIVE_LAUNCH_STORAGE_KEY);
    expect(storedRaw).toBeTruthy();
    expect(JSON.parse(storedRaw!).roomId).toBe('room-A');

    // 2. Switching to Room B and clicking Launch BAR intercepts with inline warning
    const liveStateB = makeRoleTestState({
      roomId: 'room-B',
      matchStatus: 'LIVE',
    });
    panel.render(liveStateB, 'm-host', 'tok-B', true);
    const launchB = findNodes(root, (n) =>
      n.className.includes('launch-cta'),
    )[0];
    let preventedB = false;
    launchB.dispatch('click', {
      preventDefault: () => {
        preventedB = true;
      },
    });
    expect(preventedB).toBe(true);
    expect(onLaunchClicked).toHaveBeenCalledTimes(1);

    const confirmBox = findNodes(root, (n) =>
      n.className.includes('second-launch-confirm-box'),
    )[0];
    expect(confirmBox).toBeTruthy();
    expect(collectAllText(confirmBox)).toContain('room-A');

    // Cancel dismisses warning without launching
    const cancelBtn = findNodes(
      confirmBox,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Cancel',
    )[0];
    cancelBtn.click();
    expect(
      findNodes(root, (n) => n.className.includes('second-launch-confirm-box')),
    ).toHaveLength(0);
    expect(onLaunchClicked).toHaveBeenCalledTimes(1);

    // Clicking Launch BAR again shows warning; clicking Launch anyway proceeds
    findNodes(root, (n) => n.className.includes('launch-cta'))[0].dispatch(
      'click',
      { preventDefault: () => {} },
    );
    const launchAnywayLink = findNodes(
      root,
      (n) => n.className.includes('second-launch-confirm-btn'),
    )[0];
    expect(launchAnywayLink).toBeTruthy();
    expect(launchAnywayLink.attrs.href).toContain('within-reason://join');
    expect(launchAnywayLink.attrs.href).toContain('room=room-B');
    launchAnywayLink.dispatch('click', { preventDefault: () => {} });
    expect(onLaunchClicked).toHaveBeenCalledTimes(2);
    expect(JSON.parse(storage.getItem(ACTIVE_LAUNCH_STORAGE_KEY)!).roomId).toBe(
      'room-B',
    );
    // Anchor must remain connected synchronously during click so Firefox activates the href
    expect(launchAnywayLink.parentNode).not.toBeNull();
    expect(
      findNodes(root, (n) => n.className.includes('second-launch-confirm-box')),
    ).toHaveLength(1);
    // Macrotask defers re-render and dismisses the confirmation box cleanly
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(
      findNodes(root, (n) => n.className.includes('second-launch-confirm-box')),
    ).toHaveLength(0);

    // Stopping match in Room B clears its active launch record
    panel.render({ ...liveStateB, matchStatus: 'STOPPED' }, 'm-host', 'tok-B', true);
    expect(storage.getItem(ACTIVE_LAUNCH_STORAGE_KEY)).toBeNull();

    panel.destroy();
  });

  it('requires inline confirmation in LaunchPanel before calling onCloseLobby during an active match', () => {
    const { root } = createFakeDom();
    const storage = createStorageMock();
    storage.setItem('within_reason_sidebar_collapsed', 'false');
    (globalThis.window as unknown as { localStorage: Storage; location: { origin: string } }).localStorage = storage;
    (globalThis.window as unknown as { location: { origin: string } }).location = {
      origin: 'http://localhost:3000',
    };

    const onCloseLobby = vi.fn();
    const panel = new LaunchPanel(root, {
      onSetReady: () => {},
      onStartMatch: () => {},
      onForceStart: () => {},
      onStopMatch: () => {},
      onCloseLobby,
    });

    const liveState = makeRoleTestState({ matchStatus: 'LIVE' });
    panel.render(liveState, 'm-host', 'tok-host', true);

    // First click during LIVE match shows inline confirmation box instead of closing immediately
    const closeBtn = findNodes(root, (n) =>
      n.className.includes('launch-close-lobby-btn'),
    )[0];
    expect(closeBtn).toBeTruthy();
    closeBtn.click();
    expect(onCloseLobby).not.toHaveBeenCalled();

    const confirmBox = findNodes(root, (n) =>
      n.className.includes('close-lobby-confirm-box'),
    )[0];
    expect(confirmBox).toBeTruthy();
    expect(confirmBox.attrs.role).toBe('alertdialog');
    expect(
      'disabled' in
        findNodes(root, (n) => n.className.includes('launch-close-lobby-btn'))[0]
          .attrs,
    ).toBe(true);

    // Cancel dismisses inline confirmation without calling onCloseLobby
    const cancelBtn = findNodes(
      confirmBox,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Cancel',
    )[0];
    cancelBtn.click();
    expect(onCloseLobby).not.toHaveBeenCalled();
    expect(
      findNodes(root, (n) => n.className.includes('close-lobby-confirm-box')),
    ).toHaveLength(0);

    // Clicking Close lobby -> Yes, Close Lobby invokes onCloseLobby
    findNodes(root, (n) => n.className.includes('launch-close-lobby-btn'))[0].click();
    const yesBtn = findNodes(root, (n) =>
      n.className.includes('launch-close-lobby-confirm-btn'),
    )[0];
    expect(yesBtn).toBeTruthy();
    expect(yesBtn.textContent).toBe('Yes, Close Lobby');
    yesBtn.click();
    expect(onCloseLobby).toHaveBeenCalledTimes(1);

    // While IDLE, Close lobby invokes onCloseLobby immediately without confirmation box
    panel.render(makeRoleTestState({ matchStatus: 'IDLE' }), 'm-host', 'tok-host', true);
    findNodes(root, (n) => n.className.includes('launch-close-lobby-btn'))[0].click();
    expect(onCloseLobby).toHaveBeenCalledTimes(2);
    expect(
      findNodes(root, (n) => n.className.includes('close-lobby-confirm-box')),
    ).toHaveLength(0);

    panel.destroy();
  });

  it('supports Resume-mode RosterBoard Editor permissions and host Grant/Revoke on seated, spectator, and unseated members', () => {
    const { root } = createFakeDom();
    const granted: string[] = [];
    const revoked: string[] = [];
    const unclaimed: number[] = [];
    const bulkModes: Array<'ai' | 'unclaimed'> = [];

    const board = new RosterBoard(root, {
      onClaimSlot: () => {},
      onJoinSpectator: () => {},
      onUnclaimSlot: (playerNum) => unclaimed.push(playerNum),
      onSetSlotMode: () => {},
      onSetAllUnclaimedMode: (mode) => bulkModes.push(mode),
      onKickMember: () => {},
      onGrantEditAccess: (id) => granted.push(id),
      onRevokeEditAccess: (id) => revoked.push(id),
    });

    const resumeState: RoomState = {
      ...makeRoleTestState({ mode: 'resume', customLobby: undefined }),
      targetFrame: 3600,
      replay: {
        gameId: 'g-resume',
        unixTime: 1700000000,
        mapName: 'Red Comet',
        gameType: 'Beyond All Reason',
        engineVersion: '2026',
        startPosType: 2,
        totalFrames: 18000,
        durationSeconds: 600,
        headerGameTimeSec: 600,
        wallclockTimeSec: 600,
        maxPlayerNumSeen: 4,
        players: [],
        teams: [],
        allyTeams: [],
      },
      slots: [
        {
          playerNum: 0,
          originalName: 'OrigHost',
          teamId: 0,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: 3500,
          mode: 'human',
          claimedByMemberId: 'm-host',
          claimedByName: 'HostPlayer',
        },
        {
          playerNum: 1,
          originalName: 'OrigEd',
          teamId: 1,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: 3500,
          mode: 'human',
          claimedByMemberId: 'm-editor',
          claimedByName: 'EditorPlayer',
        },
        {
          playerNum: 2,
          originalName: 'OrigOpen',
          teamId: 2,
          allyTeamId: 1,
          originalStatus: 'active',
          lastCommandFrame: 3500,
          mode: 'unclaimed',
          claimedByMemberId: null,
          claimedByName: null,
        },
        {
          playerNum: 3,
          originalName: 'OrigSpec',
          teamId: 0,
          allyTeamId: null,
          originalStatus: 'spectator',
          lastCommandFrame: null,
          mode: 'spectator',
          claimedByMemberId: 'm-spec',
          claimedByName: 'SpecEditor',
        },
      ],
      members: [
        {
          memberId: 'm-host',
          displayName: 'HostPlayer',
          isHost: true,
          isEditor: false,
          ready: true,
          connected: true,
          claimedPlayerNum: 0,
        },
        {
          memberId: 'm-editor',
          displayName: 'EditorPlayer',
          isHost: false,
          isEditor: true,
          ready: true,
          connected: true,
          claimedPlayerNum: 1,
        },
        {
          memberId: 'm-spec',
          displayName: 'SpecEditor',
          isHost: false,
          isEditor: true,
          ready: true,
          connected: true,
          claimedPlayerNum: 3,
        },
        {
          memberId: 'm-unseated',
          displayName: 'UnseatedGuest',
          isHost: false,
          isEditor: false,
          ready: false,
          connected: true,
          claimedPlayerNum: null,
        },
      ],
    };

    // Host sees EDITOR badges and Grant/Revoke across seated, spectator, and unseated
    board.render(resumeState, 'm-host', true, false);
    expect(
      findNodes(
        root,
        (n) => n.className.includes('role-tag') && n.textContent === 'EDITOR',
      ),
    ).toHaveLength(2);
    const grantBtns = findNodes(
      root,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Grant edit access',
    );
    const revokeBtns = findNodes(
      root,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Revoke edit access',
    );
    expect(grantBtns).toHaveLength(1);
    expect(revokeBtns).toHaveLength(2);
    grantBtns.forEach((b) => b.click());
    revokeBtns.forEach((b) => b.click());
    expect(granted).toEqual(['m-unseated']);
    expect(revoked).toEqual(['m-editor', 'm-spec']);

    // Editor gets bulk AI toolbar + Unclaim Player on others, but NO Kick or Grant/Revoke
    board.render(resumeState, 'm-editor', false, true);
    const fillAiBtn = findNodes(
      root,
      (n) =>
        n.tagName === 'BUTTON' &&
        n.textContent === 'Fill unclaimed with BARb AI',
    )[0];
    expect(fillAiBtn).toBeTruthy();
    fillAiBtn.click();
    expect(bulkModes).toEqual(['ai']);

    const unclaimHostBtn = findNodes(
      root,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Unclaim Player',
    )[0];
    expect(unclaimHostBtn).toBeTruthy();
    unclaimHostBtn.click();
    expect(unclaimed).toEqual([0]);

    expect(
      findNodes(root, (n) => n.className.includes('slot-kick-btn')),
    ).toHaveLength(0);
    expect(
      findNodes(
        root,
        (n) =>
          n.tagName === 'BUTTON' &&
          (n.textContent === 'Grant edit access' ||
            n.textContent === 'Revoke edit access'),
      ),
    ).toHaveLength(0);
  });

  it('detects active launches across tabs via BroadcastChannel and stops capacity polling during active match', async () => {
    vi.useFakeTimers();
    const originalBC = globalThis.BroadcastChannel;
    const channels = new Set<{
      name: string;
      listeners: Array<(e: { data: unknown }) => void>;
      closed: boolean;
    }>();

    class MockBroadcastChannel {
      name: string;
      listeners: Array<(e: { data: unknown }) => void> = [];
      closed = false;
      constructor(name: string) {
        this.name = name;
        channels.add(this);
      }
      addEventListener(type: string, cb: (e: { data: unknown }) => void) {
        if (type === 'message') this.listeners.push(cb);
      }
      postMessage(data: unknown) {
        for (const ch of channels) {
          if (ch !== this && ch.name === this.name && !ch.closed) {
            for (const cb of ch.listeners) cb({ data });
          }
        }
      }
      close() {
        this.closed = true;
        channels.delete(this);
      }
    }

    try {
      globalThis.BroadcastChannel =
        MockBroadcastChannel as unknown as typeof BroadcastChannel;
      const dom1 = createFakeDom();
      (globalThis.window as unknown as { location: { origin: string } }).location = {
        origin: 'http://localhost:3000',
      };
      const root2 = globalThis.document.createElement('div');

      const fetchCapacitySpy = vi.fn(async () => ({
        total: 2,
        inUse: 0,
        available: 2,
        basePort: 8452,
        maxPort: 8453,
      }));
      const launch1 = vi.fn();
      const launch2 = vi.fn();

      const panel1 = new LaunchPanel(dom1.root, {
        onSetReady: () => {},
        onStartMatch: () => {},
        onForceStart: () => {},
        onStopMatch: () => {},
        onLaunchClicked: launch1,
        fetchCapacity: fetchCapacitySpy,
      });
      const panel2 = new LaunchPanel(root2, {
        onSetReady: () => {},
        onStartMatch: () => {},
        onForceStart: () => {},
        onStopMatch: () => {},
        onLaunchClicked: launch2,
      });

      // Idle polls capacity; switching to LIVE pauses capacity polling
      panel1.render(makeRoleTestState({ roomId: 'tab-1', matchStatus: 'IDLE' }), 'm-host', 'tok-1', true);
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchCapacitySpy).toHaveBeenCalledTimes(1);

      panel1.render(makeRoleTestState({ roomId: 'tab-1', matchStatus: 'LIVE' }), 'm-host', 'tok-1', true);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(fetchCapacitySpy).toHaveBeenCalledTimes(1);

      // Tab 1 launches BAR -> broadcasts to Tab 2
      const link1 = findNodes(dom1.root, (n) => n.className.includes('launch-cta'))[0];
      link1.dispatch('click', { preventDefault: () => {} });
      expect(launch1).toHaveBeenCalledTimes(1);

      // Tab 2 clicking Launch BAR warns because Tab 1 broadcast an active launch
      panel2.render(makeRoleTestState({ roomId: 'tab-2', matchStatus: 'LIVE' }), 'm-host', 'tok-2', true);
      const link2 = findNodes(root2, (n) => n.className.includes('launch-cta'))[0];
      let prevented2 = false;
      link2.dispatch('click', {
        preventDefault: () => {
          prevented2 = true;
        },
      });
      expect(prevented2).toBe(true);
      expect(launch2).toHaveBeenCalledTimes(0);
      expect(
        findNodes(root2, (n) => n.className.includes('second-launch-confirm-box')),
      ).toHaveLength(1);

      panel1.destroy();
      panel2.destroy();
      expect(channels.size).toBe(0);
    } finally {
      globalThis.BroadcastChannel = originalBC;
      vi.useRealTimers();
    }
  });
});
