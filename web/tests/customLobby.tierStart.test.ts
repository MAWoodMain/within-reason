import { createFakeDom, findNodes, collectAllText } from './fakeDom.js';
import { describe, expect, it, vi } from 'vitest';
import {
  TIER_START_CUSTOM_T3_UNITS,
  TIER_START_RECOMMENDED_T4_UNITS,
  TIER_START_REQUIRED_T4_UNITS,
  type RoomState,
  type TierStartBranch,
  type TierStartConfig,
} from '@within-reason/shared';
import { ModOptionsPanel, type PresetRequest } from '../src/components/ModOptionsPanel.js';
import { RosterBoard } from '../src/components/RosterBoard.js';
import {
  formatTierStartPreview,
  getTierStartReadiness,
  isSeaBranchAllowed,
  mergeUnitsForTierEnable,
  TIER_START_BRANCHES,
} from '../src/customLobbyLogic.js';
import { mockJsonFetch } from './fixtures/customLobby.js';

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
    const requests: PresetRequest[] = [];
    const panel = new ModOptionsPanel(root, {
      onSetModOptions: vi.fn(),
      onApplyPreset: async request => { requests.push(request); },
      onUpdateCustomConfig: (patch) => {
        configUpdates.push({
          ...(patch.tierStart !== undefined ? { tierStart: patch.tierStart } : {}),
          ...(patch.enabledCustomUnits !== undefined
            ? { enabledCustomUnits: patch.enabledCustomUnits }
            : {}),
        });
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
        allyTeams: [0, 1].map(allyTeamId => ({
          allyTeamId, startBox: { left: 0, top: 0, right: 1, bottom: 1 },
        })),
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
    const priorChanges = configUpdates.length;
    applyBtn.click();
    await Promise.resolve();
    expect(requests[0]).toEqual({ updates: {}, presetName: 'Clear Tier', config: { tierStart: null } });

    const presetSelect = findNodes(root, (n) => n.className.includes('preset-select'))[0];
    presetSelect.value = 'p-legacy';
    presetSelect.dispatch('change');
    const applyLegacyBtn = findNodes(
      root,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Apply Preset',
    )[0];
    applyLegacyBtn.click();
    await Promise.resolve();
    expect(requests[1].updates).toEqual({ startmetal: '1500' });
    expect(requests[1].bots?.[0]?.startBranch).toBe('vehicles');
    expect(requests[1].config).toBeUndefined();
    expect(configUpdates).toHaveLength(priorChanges);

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
