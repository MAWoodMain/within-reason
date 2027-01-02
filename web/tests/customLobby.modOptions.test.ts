import { createFakeDom, findNodes, collectAllText } from './fakeDom.js';
import { describe, expect, it } from 'vitest';
import {
  type BarMutatorCatalogEntry,
  type ModOptionSchema,
  type ModOptionSection,
} from '@within-reason/shared';
import {
  CUSTOM_UNIT_CATEGORIES,
  ModOptionsPanel,
  resolveCustomUnitCategory,
} from '../src/components/ModOptionsPanel.js';
import {
  computeLockedModOptionKeys,
  countModifiedModOptions,
  CUSTOM_UNIT_OPT_PREFIX,
  customUnitModOptionKey,
  decodeTweakBase64,
  encodeTweakBase64,
  filterModOptions,
  getEffectiveModOptionValues,
  getNextAvailableTweakKey,
  getTweakSlots,
  isCustomUnitModOptionKey,
  sortModOptionSections,
} from '../src/customLobbyLogic.js';
import { makeCustomRoomState } from './fixtures/customLobby.js';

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

describe('Custom units and mod options', () => {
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

    // Clear All requires two-step confirmation before emitting empty list
    const clearAllBtn = findNodes(body, (n) =>
      n.className.includes('cu-clear-all-btn'),
    )[0];
    clearAllBtn.click();
    expect(updates[2]).toBeUndefined();
    const confirmClearBtn = findNodes(body, (n) =>
      n.className.includes('cu-clear-all-confirm-btn'),
    )[0];
    expect(confirmClearBtn).toBeTruthy();
    confirmClearBtn.click();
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
