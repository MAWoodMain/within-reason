import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  BarMapCatalogEntry,
  BarMutatorCatalogEntry,
  ModOptionSchema,
  ModOptionSection,
  RoomState,
} from '@bar-resume/shared';

import {
  createCustomRoom,
  deletePreset,
  fetchMapCatalog,
  fetchModOptionsCatalog,
  fetchMutatorCatalog,
  fetchPresets,
  getCatalogMinimapUrl,
  importChobbyPresets,
  savePreset,
} from '../src/api.js';
import { ModOptionsPanel } from '../src/components/ModOptionsPanel.js';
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
  formatRelativePlayedTime,
  getEffectiveModOptionValues,
  getNextAvailableTweakKey,
  getTweakSlots,
  nextTeamColor,
  normalizeStartBoxFromDrag,
  sortMapCatalog,
  sortModOptionSections,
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

    const mutatorsPayload = {
      mutators: [
        {
          id: 'bar-resume-test-pack',
          name: 'BAR Resume Test Pack',
          version: '1.0.0',
          description: 'Custom test units & buildings',
          units: [
            {
              id: 'test_bot',
              name: 'Test Bot',
              kind: 'unit',
              description: 'Fast experimental bot',
            },
          ],
        },
      ],
    };
    const mutatorsSpy = mockJsonFetch(200, mutatorsPayload);
    expect(await fetchMutatorCatalog()).toEqual(mutatorsPayload);
    expect(mutatorsSpy).toHaveBeenCalledWith('/api/catalog/mutators', {
      credentials: 'same-origin',
    });
  });
});

interface FakeNode {
  tagName: string;
  className: string;
  textContent: string;
  value: string;
  selected: boolean;
  open: boolean;
  attrs: Record<string, string>;
  children: FakeNode[];
  listeners: Record<string, Array<(event?: unknown) => void>>;
  setAttribute(k: string, v: string): void;
  getAttribute(k: string): string | null;
  append(...nodes: Array<FakeNode | string>): void;
  appendChild(node: FakeNode): FakeNode;
  replaceChildren(...nodes: FakeNode[]): void;
  addEventListener(type: string, cb: (event?: unknown) => void): void;
  click(): void;
}

function createFakeDom(): { root: HTMLElement } {
  function makeNode(tagName: string): FakeNode {
    const node: FakeNode = {
      tagName: tagName.toUpperCase(),
      className: '',
      textContent: '',
      value: '',
      selected: false,
      open: false,
      attrs: {},
      children: [],
      listeners: {},
      setAttribute(k: string, v: string) {
        this.attrs[k] = v;
        if (k === 'open') this.open = true;
      },
      getAttribute(k: string) {
        return k in this.attrs ? this.attrs[k] : null;
      },
      append(...nodes: Array<FakeNode | string>) {
        for (const n of nodes) {
          if (typeof n === 'string') {
            this.children.push(makeTextNode(n));
          } else {
            this.children.push(n);
          }
        }
      },
      appendChild(child: FakeNode) {
        this.children.push(child);
        return child;
      },
      replaceChildren(...nodes: FakeNode[]) {
        this.children = [...nodes];
      },
      addEventListener(type: string, cb: (event?: unknown) => void) {
        if (!this.listeners[type]) this.listeners[type] = [];
        this.listeners[type].push(cb);
      },
      click() {
        if ('disabled' in this.attrs) return;
        for (const cb of this.listeners.click ?? []) {
          cb({ preventDefault() {} });
        }
      },
    };
    return node;
  }

  function makeTextNode(text: string): FakeNode {
    return {
      ...makeNode('#TEXT'),
      textContent: text,
    };
  }

  globalThis.document = {
    createElement: (tag: string) => makeNode(tag) as unknown as HTMLElement,
    createTextNode: (text: string) => makeTextNode(text) as unknown as Text,
  } as unknown as Document;

  globalThis.window = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  } as unknown as Window & typeof globalThis;

  return { root: makeNode('div') as unknown as HTMLElement };
}

function findNodes(
  node: unknown,
  predicate: (n: FakeNode) => boolean,
): FakeNode[] {
  const fake = node as FakeNode;
  const out: FakeNode[] = [];
  if (predicate(fake)) out.push(fake);
  for (const child of fake.children ?? []) {
    out.push(...findNodes(child, predicate));
  }
  return out;
}

describe('ModOptionsPanel Custom Unit Packs (Mutators)', () => {
  const sampleCatalog: BarMutatorCatalogEntry[] = [
    {
      id: 'bar-resume-test-pack',
      name: 'BAR Resume Test Pack',
      version: '1.0.0',
      description: 'Adds experimental test units and structures.',
      units: [
        {
          id: 'test_bot_1',
          name: 'Goliath Scout',
          kind: 'unit',
          description: 'High-speed recon bot',
        },
        {
          id: 'test_bldg_1',
          name: 'Fusion Relay',
          kind: 'building',
          description: 'Compact energy booster',
        },
      ],
    },
  ];

  function makeCustomRoomState(mutatorIds: string[] = []): RoomState {
    return {
      roomId: 'custom-1',
      mode: 'custom',
      createdAt: '2026-01-01T00:00:00.000Z',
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
        modOptions: {},
        mapOptions: {},
        mutators: mutatorIds.map((id) => ({
          id,
          name: 'BAR Resume Test Pack',
          fileName: `${id}.sdz`,
          sha256: 'abc',
          downloadUrl: `/api/mutators/${id}.sdz`,
          gameType: 'Beyond All Reason',
        })),
      },
    };
  }

  it('toggles a mutator pack and emits mutatorIds via onUpdateCustomConfig', () => {
    const { root } = createFakeDom();
    const updates: Array<{ mutatorIds?: string[] }> = [];
    const panel = new ModOptionsPanel(root, {
      onSetModOptions: () => {},
      onUpdateCustomConfig: (patch) => {
        updates.push(patch);
      },
    });

    panel.setMutatorCatalog(sampleCatalog);
    panel.render(makeCustomRoomState([]), true);

    const toggleButtons = findNodes(root, (n) =>
      n.className.includes('mutator-toggle-btn'),
    );
    expect(toggleButtons).toHaveLength(1);
    expect(toggleButtons[0].textContent).toBe('Enable');
    expect(toggleButtons[0].getAttribute('disabled')).toBeNull();

    // Enabling pack emits mutatorIds: ['bar-resume-test-pack']
    toggleButtons[0].click();
    expect(updates).toEqual([{ mutatorIds: ['bar-resume-test-pack'] }]);

    // Re-render with pack active, then click again to disable
    panel.render(makeCustomRoomState(['bar-resume-test-pack']), true);
    const activeButtons = findNodes(root, (n) =>
      n.className.includes('mutator-toggle-btn'),
    );
    expect(activeButtons[0].textContent).toBe('Enabled');
    activeButtons[0].click();
    expect(updates).toEqual([
      { mutatorIds: ['bar-resume-test-pack'] },
      { mutatorIds: [] },
    ]);

    // Non-host renders the toggle button disabled
    panel.render(makeCustomRoomState([]), false);
    const nonHostButtons = findNodes(root, (n) =>
      n.className.includes('mutator-toggle-btn'),
    );
    expect(nonHostButtons[0].getAttribute('disabled')).toBe('');
    nonHostButtons[0].click();
    expect(updates).toHaveLength(2);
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
