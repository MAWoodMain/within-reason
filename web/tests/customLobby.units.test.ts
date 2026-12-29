import { createFakeDom, findNodes, collectAllText } from './fakeDom.js';
import { describe, expect, it, vi } from 'vitest';
import { type BarMutatorUnitSummary, type RoomState } from '@within-reason/shared';
import { ModOptionsPanel } from '../src/components/ModOptionsPanel.js';
import {
  deriveCustomUnitGroups,
  filterCustomUnitsForMode,
  toggleCustomUnitGroup,
} from '../src/customLobbyLogic.js';

import './fixtures/customLobby.js';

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
      onApplyPreset: async request => { updates.push(request.config ?? {}); },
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
      onSetModOptions: vi.fn(),
      onApplyPreset: async request => {
        modOptCalls.push(request.updates);
        configCalls.push(request.config ?? {});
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
