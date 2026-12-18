import { afterEach, describe, expect, it, vi } from 'vitest';

import type { BarMapCatalogEntry, ModOptionSchema } from '@bar-resume/shared';

import {
  createCustomRoom,
  deletePreset,
  fetchMapCatalog,
  fetchModOptionsCatalog,
  fetchPresets,
  getCatalogMinimapUrl,
  importChobbyPresets,
  savePreset,
} from '../src/api.js';
import {
  buildSyntheticStartBoxes,
  clampStartBoxRect,
  computeLockedModOptionKeys,
  countModifiedModOptions,
  decodeTweakBase64,
  encodeTweakBase64,
  filterMapCatalog,
  filterModOptions,
  findBestStartboxSetIndex,
  getEffectiveModOptionValues,
  getNextAvailableTweakKey,
  getTweakSlots,
  nextTeamColor,
  normalizeStartBoxFromDrag,
} from '../src/customLobbyLogic.js';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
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
      title: 'Friday BAR Night',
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
        title: 'Friday BAR Night',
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
  });
});
