import {
  CUSTOM_FACTIONS,
  supportsExtraFactions,
  detectTdDomainCoverageWarnings,
  normalizeSiegeOptions,
  SKYFAIR_OPTIONS,
  SKYFAIR_TOWERS,
  SKYFAIR_UNITS,
  TD_BUILTIN_TOWERS,
  TD_DEFAULT_MOD_OPTIONS,
  tdPrepSecondsDefault,
  TD_DIFFICULTIES,
  TD_DOMAINS,
  TD_PREP_MODES,
  TD_TOWER_CATEGORIES,
  TD_VERSUS_LOCKED_OPTIONS,
  TD_VERSUS_MIN_PLAYERS,
  TD_VERSUS_MAX_PLAYERS,
  TD_WAVE_PRESETS,
  TIER_START_ECO_SCALE_DEFAULT,
  TIER_START_ECO_SCALE_MAX,
  TIER_START_ECO_SCALE_MIN,
  TIER_START_ECO_SCALE_STEP,
  type BarModOptionsCatalog,
  type BarMutatorCatalogEntry,
  type BarMutatorUnitOption,
  type BarMutatorUnitSummary,
  type CustomGameMode,
  type CustomLobbyConfig,
  type CustomUnitCategory,
  type LobbyPreset,
  type LobbyPresetBot,
  type ModOptionSchema,
  type ModOptionSection,
  type RoomState,
  type StartBoxRect,
  type StartPosType,
  type TdDomainId,
  type TdTowerCategory,
  type TierStartConfig,
  type TierStartTier,
} from '@within-reason/shared';

import '../custom-ux.css';
import {
  ApiError,
  deletePreset,
  importChobbyPresets,
  savePreset,
} from '../api.js';
import {
  computeLockedModOptionKeys,
  countModifiedModOptions,
  countModifiedTdOptions,
  type CustomUnitGroupSummary,
  customUnitModOptionKey,
  deriveCustomUnitGroups,
  encodeTweakBase64,
  filterCustomUnitsForMode,
  filterModOptions,
  filterUnitMutatorPacks,
  formatTierStartEcoScaleLabel,
  formatTierStartPreview,
  getEffectiveModOptionValues,
  getNextAvailableTweakKey,
  getTdCreepPackOptions,
  getTdDifficultyInfo,
  getTdEnabledDomainIds,
  getTdEnabledTowerIds,
  getTierStartReadiness,
  getTweakSlots,
  isCustomUnitModOptionKey,
  isGlasswakeRoom,
  isRtdRoom,
  isModOptionBoolTrue,
  isModOptionModified,
  isMobaRoom,
  isSiegeRoom,
  isTdRoom,
  mergeUnitsForTierEnable,
  MOBA_MATCH_SETTINGS_SCHEMA,
  type MobaMatchSettingSchema,
  normalizeModOptionDefault,
  sortModOptionSections,
  toggleCustomUnitGroup,
} from '../customLobbyLogic.js';
import { clearChildren, el } from '../dom.js';
import { isMatchStatusActive } from '../rosterLogic.js';
import { renderSiegeOptions } from './SiegeOptions.js';
import { rtdSettings } from './ReverseTdPanel.js';
import { lastTollSettings } from './LastTollPanel.js';
import { glasswakeSettings } from './GlasswakePanel.js';
import { ScavConfigurator } from './ScavConfigurator.js';

const factionCommanders = new Set<string>(CUSTOM_FACTIONS.map(f => f.commander));

export interface ModOptionsConfigUpdatePayload {
  mapName?: string;
  startPosType?: StartPosType;
  startBoxes?: StartBoxRect[];
  mutatorIds?: string[];
  enabledCustomUnits?: string[];
  tierStart?: TierStartConfig | null;
}

export interface ModOptionsPanelProps {
  onSetModOptions: (params: {
    updates: Record<string, string | null>;
    replaceAll?: boolean;
    presetName?: string | null;
  }) => void;
  onUpdateCustomConfig?: (patch: ModOptionsConfigUpdatePayload) => void;
  onApplyPresetBots?: (bots: LobbyPresetBot[]) => void;
  onPresetsChanged?: (presets: LobbyPreset[]) => void;
}

const TWEAKS_TAB_KEY = '__tweaks__';
const HIDDEN_SECTION_KEYS = new Set(['_dev', 'mapmetadata']);

export interface CustomUnitCategoryMeta {
  id: CustomUnitCategory;
  label: string;
}

export const CUSTOM_UNIT_CATEGORIES: readonly CustomUnitCategoryMeta[] = [
  { id: 'economy', label: 'Economy & Energy' },
  { id: 'defense', label: 'Defense & Fortifications' },
  { id: 'ground', label: 'Ground Combat' },
  { id: 'air', label: 'Air & Gunships' },
  { id: 'naval', label: 'Naval & Amphibious' },
  { id: 'experimental', label: 'Experimentals & Superweapons' },
  { id: 'utility', label: 'Support & Utility' },
] as const;

const VALID_CUSTOM_UNIT_CATEGORIES = new Set<CustomUnitCategory>(
  CUSTOM_UNIT_CATEGORIES.map((c) => c.id),
);

const CUSTOM_UNIT_CATEGORY_LABELS = new Map<CustomUnitCategory, string>(
  CUSTOM_UNIT_CATEGORIES.map((c) => [c.id, c.label]),
);

export function resolveCustomUnitCategory(
  unit: BarMutatorUnitSummary,
): CustomUnitCategory {
  if (unit.category && VALID_CUSTOM_UNIT_CATEGORIES.has(unit.category)) {
    return unit.category;
  }
  const text = `${unit.name} ${unit.description}`.toLowerCase();
  if (
    /\b(energy|metal|pylon|solar|wind|fusion|geothermal|converter|extractor|mex|reactor|economy)\b/.test(
      text,
    )
  ) {
    return 'economy';
  }
  if (
    /\b(turret|bastion|radar|wall|bunker|fortification|defense|defence|shield|flak|anti-air|spire|jammer)\b/.test(
      text,
    )
  ) {
    return 'defense';
  }
  if (
    /\b(air|aircraft|gunship|fighter|bomber|vtol|interceptor|seaplane|drone)\b/.test(
      text,
    )
  ) {
    return 'air';
  }
  if (
    /\b(naval|ship|sub|submarine|boat|destroyer|cruiser|battleship|carrier|frigate|corvette|amphibious)\b/.test(
      text,
    )
  ) {
    return 'naval';
  }
  if (
    /\b(experimental|superweapon|t4|colossus|juggernaut|behemoth)\b/.test(text)
  ) {
    return 'experimental';
  }
  if (
    /\b(tank|bot|mech|vehicle|walker|rover|crawler|kbot|assault|raider|skirmisher|scout|infantry|artillery)\b/.test(
      text,
    )
  ) {
    return 'ground';
  }
  return 'utility';
}

export class ModOptionsPanel {
  private readonly root: HTMLElement;
  private readonly props: ModOptionsPanelProps;

  private catalog: BarModOptionsCatalog | null = null;
  private catalogLoading = false;
  private catalogError = '';

  private presets: LobbyPreset[] = [];
  private mutatorCatalog: BarMutatorCatalogEntry[] = [];
  private customUnitsCatalog: BarMutatorUnitSummary[] | null = null;
  private selectedPresetId = '';
  private presetsBusy = false;
  private presetStatus = '';
  private presetError = '';
  private saveDrawerOpen = false;
  private saveName = '';
  private saveDesc = '';

  private panelOpen = true;
  private activeSectionKey = '';
  private searchQuery = '';
  private modifiedOnly = false;
  private showHidden = false;

  private draftTweakKeys: Array<{ key: string; lua: string }> = [];
  private debounceTimers = new Map<string, number>();
  private expandedUnitOptions = new Set<string>();

  private customUnitsModalEl: HTMLElement | null = null;
  private customUnitsModalOpen = false;
  private customUnitsModalKeyHandler: ((e: KeyboardEvent) => void) | null = null;
  private customUnitsSearch = '';
  private customUnitsCategoryFilter: 'all' | 'enabled' | CustomUnitCategory = 'all';
  private customUnitsGroupFilter: string | null = null;

  // The server echoes full unit lists in socket order after composing the archive.
  private pendingUnits: Set<string>[] = [];
  private pendingUnitsTimer?: number;
  private latestState: RoomState | null = null;
  private latestCanEdit = false;
  private latestIsHost = false;
  private siegePanelKey = '';
  private readonly scavConfigurator = new ScavConfigurator();

  constructor(root: HTMLElement, props: ModOptionsPanelProps) {
    this.root = root;
    this.props = props;
  }

  setCatalog(
    catalog: BarModOptionsCatalog | null,
    options?: { loading?: boolean; error?: string },
  ): void {
    this.catalog = catalog;
    this.catalogLoading = Boolean(options?.loading);
    this.catalogError = options?.error ?? '';
    if (catalog) {
      const visible = this.getVisibleSections(catalog.sections);
      const hasValidActive =
        this.activeSectionKey === TWEAKS_TAB_KEY ||
        visible.some((s) => s.key === this.activeSectionKey);
      if (!this.activeSectionKey || !hasValidActive) {
        this.activeSectionKey = visible[0]?.key ?? TWEAKS_TAB_KEY;
      }
    }
    if (this.latestState) {
      this.render(this.latestState, this.latestCanEdit);
    }
  }

  setPresets(presets: LobbyPreset[]): void {
    this.presets = presets;
    if (
      this.selectedPresetId &&
      !presets.some((p) => p.id === this.selectedPresetId)
    ) {
      this.selectedPresetId = presets[0]?.id ?? '';
    } else if (!this.selectedPresetId && presets.length > 0) {
      this.selectedPresetId = presets[0].id;
    }
    if (this.latestState) {
      this.render(this.latestState, this.latestCanEdit);
    }
  }

  setMutatorCatalog(mutators: BarMutatorCatalogEntry[]): void {
    this.mutatorCatalog = mutators;
    if (this.latestState) {
      this.render(this.latestState, this.latestCanEdit);
    }
  }

  setCustomUnitsCatalog(units: BarMutatorUnitSummary[]): void {
    this.customUnitsCatalog = units;
    if (this.latestState) {
      this.render(this.latestState, this.latestCanEdit);
    }
  }

  destroy(): void {
    this.resetPendingUnits();
    for (const timer of this.debounceTimers.values()) {
      window.clearTimeout(timer);
    }
    this.debounceTimers.clear();
    this.closeCustomUnitsModal();
  }

  private getVisibleSections(sections: ModOptionSection[]): ModOptionSection[] {
    const sorted = sortModOptionSections(sections);
    return sorted.filter((sec) => {
      if (this.showHidden) return true;
      if (sec.hidden) return false;
      if (HIDDEN_SECTION_KEYS.has(sec.key.toLowerCase())) return false;
      return true;
    });
  }

  private scheduleOptionUpdate(key: string, value: string | null, delayMs: number): void {
    const prev = this.debounceTimers.get(key);
    if (prev !== undefined) {
      window.clearTimeout(prev);
    }
    if (delayMs <= 0) {
      this.debounceTimers.delete(key);
      this.props.onSetModOptions({ updates: { [key]: value } });
      return;
    }
    const timer = window.setTimeout(() => {
      this.debounceTimers.delete(key);
      this.props.onSetModOptions({ updates: { [key]: value } });
    }, delayMs);
    this.debounceTimers.set(key, timer);
  }

  render(state: RoomState, canEdit: boolean, isHost = this.latestIsHost): void {
    this.reconcilePendingUnits(state, canEdit);
    this.latestState = state;
    this.latestCanEdit = canEdit;
    this.latestIsHost = isHost;

    const focusedId = document.activeElement?.id;
    const restoreFactionFocus = () => {
      if (focusedId?.startsWith('extra-faction-')) {
        document.getElementById(focusedId)?.focus({ preventScroll: true });
      }
    };
    if (isSiegeRoom(state)) {
      this.renderSiegePanel(state, canEdit);
      restoreFactionFocus();
      return;
    }
    this.siegePanelKey = '';

    if (state.mode !== 'custom' || !state.customLobby) {
      this.closeCustomUnitsModal();
      clearChildren(this.root);
      return;
    }

    if (isMobaRoom(state)) {
      this.renderMobaPanel(state, canEdit);
      return;
    }

    if (isTdRoom(state)) {
      this.renderTdPanel(state, canEdit);
      return;
    }

    if (isRtdRoom(state)) {
      this.closeCustomUnitsModal();
      const locked = !canEdit || isMatchStatusActive(state.matchStatus);
      this.root.replaceChildren(el('section', {
        className: 'panel modoptions-panel rtd-lobby',
        attrs: { 'aria-labelledby': 'modoptions-heading' },
      },
        el('h2', { className: 'panel-title', text: 'Assault settings', attrs: { id: 'modoptions-heading' } }),
        rtdSettings(state.customLobby.modOptions, locked,
          (key, value) => this.scheduleOptionUpdate(key, value, 0)),
      ));
      if (focusedId?.startsWith('rtd_')) {
        document.getElementById(focusedId)?.focus({ preventScroll: true });
      }
      return;
    }

    if (state.customLobby.gameMode === 'lasttoll') {
      this.closeCustomUnitsModal();
      const locked = !canEdit || isMatchStatusActive(state.matchStatus);
      this.root.replaceChildren(lastTollSettings(
        state.customLobby.modOptions.lt_mission,
        locked,
        id => this.scheduleOptionUpdate('lt_mission', id, 0),
        state.lastCompletedMatch?.mapName,
        state.campaignCompleted,
        state.customLobby.campaignUnlocked,
      ));
      if (focusedId === 'lt_mission') document.getElementById(focusedId)?.focus({ preventScroll: true });
      return;
    }

    if (isGlasswakeRoom(state)) {
      this.closeCustomUnitsModal();
      const locked = !canEdit || isMatchStatusActive(state.matchStatus);
      const panel = glasswakeSettings(
        state.customLobby.modOptions,
        locked,
        (key, value) => this.scheduleOptionUpdate(key, value, 0),
      );
      this.appendExtraFactions(panel, state.customLobby, locked);
      this.root.replaceChildren(panel);
      restoreFactionFocus();
      return;
    }

    const custom = state.customLobby;
    const locked = !canEdit || isMatchStatusActive(state.matchStatus);
    if (custom.gameMode === 'scav') {
      const panel = this.scavConfigurator.render(custom.modOptions, locked, (updates) => {
        this.props.onSetModOptions({ updates, presetName: null });
      });
      const available = this.getAllCustomUnits();
      this.appendExtraFactions(panel, custom, locked, available);
      const units = available.filter(u => !factionCommanders.has(u.id));
      if (units.length || custom.enabledCustomUnits?.length) {
        panel.append(this.renderCustomUnitsBar(custom, units, canEdit, locked));
      }
      panel.append(this.renderTierStartBar(custom, locked, canEdit));
      this.root.replaceChildren(panel);
      restoreFactionFocus();
      // The server echoes settings after each change, including keyboard slider steps.
      if (focusedId?.startsWith('scav-')) {
        document.getElementById(focusedId)?.focus({ preventScroll: true });
      }
      if (this.customUnitsModalOpen && this.customUnitsModalEl) {
        this.renderCustomUnitsModal();
      }
      return;
    }

    const options = this.catalog?.options ?? [];
    const modifiedCount = countModifiedModOptions(options, custom.modOptions);
    const prevScrollTop =
      typeof this.root.querySelector === 'function'
        ? (this.root.querySelector<HTMLElement>('.modopt-scroll-viewport')
            ?.scrollTop ?? 0)
        : 0;

    clearChildren(this.root);

    const panel = el('section', {
      className: 'panel modoptions-panel',
      attrs: { 'aria-labelledby': 'modoptions-heading' },
    });

    const details = el('details', {
      className: 'modoptions-details',
      attrs: this.panelOpen ? { open: '' } : undefined,
    });
    details.addEventListener('toggle', () => {
      this.panelOpen = details.open;
    });

    const summary = el('summary', { className: 'modoptions-summary' },
      el('div', { className: 'modoptions-summary-left' },
        el('h2', {
          className: 'panel-title',
          text: 'Game Rules & ModOptions',
          attrs: { id: 'modoptions-heading' },
        }),
        el('span', {
          className: `meta-chip modopt-summary-count ${modifiedCount > 0 ? 'chip-preset is-modified' : 'is-subtle'}`,
          text: `${modifiedCount} Modified`,
        }),
        custom.presetName
          ? el('span', {
              className: 'meta-chip modopt-summary-preset',
              text: `Preset: ${custom.presetName}`,
            })
          : null,
      ),
      el('span', {
        className: 'field-hint',
        text: this.panelOpen ? 'Collapse' : 'Expand',
      }),
    );

    const body = el('div', { className: 'modoptions-body' });

    // 0. Custom Units Bar
    const allCustomUnits = this.getAllCustomUnits();
    this.appendExtraFactions(body, custom, locked, allCustomUnits);
    if (
      allCustomUnits.length > 0 ||
      (custom.enabledCustomUnits?.length ?? 0) > 0 ||
      (custom.mutators?.length ?? 0) > 0
    ) {
      body.append(
        this.renderCustomUnitsBar(
          custom, allCustomUnits.filter(u => !factionCommanders.has(u.id)), canEdit, locked,
        ),
      );
    }

    // 0b. Tier Start Bar (standard custom lobbies only)
    body.append(this.renderTierStartBar(custom, locked, canEdit));

    // 1. Presets Toolbar
    body.append(this.buildPresetsToolbar(custom, state, canEdit, locked));

    // 2. Search / Filter / Reset Controls
    body.append(this.buildFilterBar(modifiedCount, locked));

    // 3. Section Tabs + Active Content
    if (this.catalogLoading && !this.catalog) {
      body.append(
        el('p', {
          className: 'empty-note',
          text: 'Loading BAR ModOptions catalog…',
        }),
      );
    } else if (this.catalogError && !this.catalog) {
      body.append(
        el('p', {
          className: 'field-error',
          text: `Failed to load ModOptions catalog: ${this.catalogError}`,
        }),
      );
    } else {
      body.append(this.buildCatalogTabsAndGrid(custom, locked));
    }

    details.append(summary, body);
    panel.append(details);
    this.root.append(panel);
    restoreFactionFocus();

    if (prevScrollTop > 0 && typeof this.root.querySelector === 'function') {
      const viewport = this.root.querySelector<HTMLElement>(
        '.modopt-scroll-viewport',
      );
      if (viewport) {
        viewport.scrollTop = prevScrollTop;
      }
    }

    if (this.customUnitsModalOpen && this.customUnitsModalEl) {
      this.renderCustomUnitsModal();
    }
  }

  private isMobaSettingModified(
    setting: MobaMatchSettingSchema,
    modOptions: Record<string, string>,
  ): boolean {
    const raw = modOptions[setting.key];
    if (raw === undefined) return false;
    if (setting.type === 'number') {
      const a = Number(raw);
      const b = Number(setting.default);
      if (Number.isFinite(a) && Number.isFinite(b)) {
        return Math.abs(a - b) > 1e-6;
      }
    }
    if (setting.type === 'bool') {
      return isModOptionBoolTrue(raw) !== isModOptionBoolTrue(setting.default);
    }
    return raw !== setting.default;
  }

  private renderMobaPanel(state: RoomState, canEdit: boolean): void {
    const custom = state.customLobby!;
    const locked = !canEdit || isMatchStatusActive(state.matchStatus);
    const modOptions = custom.modOptions;
    const modifiedCount = MOBA_MATCH_SETTINGS_SCHEMA.filter((s) =>
      this.isMobaSettingModified(s, modOptions),
    ).length;

    clearChildren(this.root);

    const panel = el('section', {
      className: 'panel modoptions-panel moba-settings-panel',
      attrs: { 'aria-labelledby': 'modoptions-heading' },
    });

    const headerActions = el('div', { className: 'moba-settings-header-actions' });
    if (!locked && modifiedCount > 0) {
      const resetBtn = el('button', {
        className: 'btn btn-ghost btn-xs',
        text: 'Reset Defaults',
        attrs: { type: 'button' },
      });
      resetBtn.addEventListener('click', () => {
        const updates: Record<string, string | null> = {};
        for (const s of MOBA_MATCH_SETTINGS_SCHEMA) {
          updates[s.key] = null;
        }
        this.props.onSetModOptions({ updates });
      });
      headerActions.append(resetBtn);
    }

    const header = el(
      'div',
      { className: 'moba-settings-header' },
      el(
        'div',
        { className: 'modoptions-summary-left' },
        el('h2', {
          className: 'panel-title',
          text: 'MOBA Match Settings',
          attrs: { id: 'modoptions-heading' },
        }),
        el('span', {
          className: `meta-chip modopt-summary-count ${modifiedCount > 0 ? 'chip-preset is-modified' : 'is-subtle'}`,
          text: modifiedCount > 0 ? `${modifiedCount} Modified` : 'Classic Defaults',
        }),
      ),
      headerActions,
    );

    const grid = el('div', { className: 'moba-settings-grid' });
    for (const setting of MOBA_MATCH_SETTINGS_SCHEMA) {
      grid.append(this.buildMobaSettingControl(setting, modOptions, locked));
    }

    panel.append(header, grid);

    // Extra Custom Units bar (excludes kind === 'mode' packs)
    const allCustomUnits = this.getAllCustomUnits();
    if (
      allCustomUnits.length > 0 ||
      (custom.enabledCustomUnits?.length ?? 0) > 0
    ) {
      panel.append(
        this.renderCustomUnitsBar(custom, allCustomUnits, canEdit, locked, true),
      );
    }

    this.root.append(panel);

    if (this.customUnitsModalOpen && this.customUnitsModalEl) {
      this.renderCustomUnitsModal();
    }
  }

  private appendExtraFactions(
    body: HTMLElement, custom: CustomLobbyConfig, locked: boolean,
    allCustomUnits = this.getAllCustomUnits(),
  ): void {
    const factions = CUSTOM_FACTIONS.filter(f => allCustomUnits.some(u => u.id === f.commander));
    if (factions.length) {
      const confirmed = this.getEnabledCustomUnitSet(custom);
      const active = this.desiredUnits(custom);
      const choices = el('div', {
        className: 'cu-bar-groups extra-factions-choices',
        attrs: {
          role: 'group',
          'aria-labelledby': 'extra-factions-heading',
        },
      });
      const saving = this.pendingUnits.some(ids =>
        factions.some(f => ids.has(f.commander) !== confirmed.has(f.commander)),
      );
      const status = el('span', {
        className: 'field-hint',
        attrs: { role: 'status' },
        text: saving ? 'Saving…' : '',
      });
      for (const faction of factions) {
        const selected = active.has(faction.commander);
        const disabled = locked || !this.props.onUpdateCustomConfig;
        const button = el('button', {
          className: 'cu-bar-group-btn extra-faction-btn',
          text: faction.name,
          attrs: {
            type: 'button',
            id: `extra-faction-${faction.commander}`,
            'aria-label': faction.name,
            'aria-pressed': String(selected),
            'data-state': selected ? 'On' : 'Off',
            ...(disabled ? { disabled: '' } : {}),
          },
        });
        button.addEventListener('click', () => {
          if (disabled) return;
          const next = toggleCustomUnitGroup(this.desiredUnits(custom), [faction.commander]);
          const enabled = next.includes(faction.commander);
          button.setAttribute('aria-pressed', String(enabled));
          button.setAttribute('data-state', enabled ? 'On' : 'Off');
          status.textContent = 'Saving…';
          this.updateConfig({ enabledCustomUnits: next });
        });
        choices.append(button);
      }
      body.append(el('div', { className: 'custom-units-bar' },
        el('div', { className: 'cu-bar-left' },
          el('span', { className: 'cu-bar-title', text: 'Extra factions', attrs: { id: 'extra-factions-heading' } }),
          choices,
          status,
          el('span', { className: 'field-hint', text: 'Choose your faction in game before pressing Ready.' }),
        ),
      ));
    }
  }

  private renderSiegePanel(state: RoomState, canEdit: boolean): void {
    const locked = !canEdit || isMatchStatusActive(state.matchStatus);
    const options = normalizeSiegeOptions(state.customLobby!.modOptions);
    // Preserve focus and expanded sections across room updates and local edits.
    const custom = state.customLobby!;
    const available = this.getAllCustomUnits();
    const keyFor = (values: typeof options) => JSON.stringify([
      locked, values, available.map(u => u.id), custom.enabledCustomUnits, [...this.desiredUnits(custom)],
      this.pendingUnits.length,
    ]);
    const key = keyFor(options);
    if (this.siegePanelKey === key) return;
    this.siegePanelKey = key;
    this.closeCustomUnitsModal();

    let previous = options;
    const controls = renderSiegeOptions(options, locked ? null : (values) => {
      this.siegePanelKey = keyFor(values);
      // Avoid overwriting concurrent edits to unrelated fields. A new preset replaces all rules.
      const updates = values.siege_preset === previous.siege_preset
        ? Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== previous[key]))
        : values;
      previous = values;
      if (Object.keys(updates).length) this.props.onSetModOptions({ updates });
    });
    const panel = el('section', {
      className: 'panel modoptions-panel siege-settings-panel',
      attrs: { 'aria-labelledby': 'modoptions-heading' },
    },
      el('h2', {
        className: 'panel-title',
        text: 'Hell Raptors',
        attrs: { id: 'modoptions-heading' },
      }),
      controls,
    );
    this.appendExtraFactions(panel, custom, locked, available);
    this.root.replaceChildren(panel);
  }

  private renderTdPanel(state: RoomState, canEdit: boolean): void {
    const custom = state.customLobby!;
    const locked = !canEdit || isMatchStatusActive(state.matchStatus);
    const modOptions = custom.modOptions;
    const versus = modOptions.td_variant === 'versus';
    const prepDefault = tdPrepSecondsDefault(modOptions.td_variant);
    if (versus) this.closeCustomUnitsModal();
    const allCustomUnits = versus ? [] : this.getAllCustomUnits('td');
    const enabledCustomSet = this.getEnabledCustomUnitSet(custom);
    const modifiedCount = countModifiedTdOptions(modOptions);

    clearChildren(this.root);

    const panel = el('section', {
      className: 'panel modoptions-panel td-settings-panel',
      attrs: { 'aria-labelledby': 'modoptions-heading' },
    });

    const headerActions = el('div', { className: 'td-settings-header-actions' });
    if (!locked && SKYFAIR_UNITS.every(id => allCustomUnits.some(unit => unit.id === id))) {
      const play = el('button', {
        className: 'btn btn-primary btn-xs',
        text: 'Play Skyfair',
        attrs: { type: 'button', title: `${SKYFAIR_TOWERS.length} defenses, twelve floats and Quick 15 on Whaletail Pier` },
      });
      play.addEventListener('click', () => {
        this.props.onSetModOptions({ updates: { ...SKYFAIR_OPTIONS } });
      });
      headerActions.append(play);
    }
    if (!locked && modifiedCount > 0) {
      const resetBtn = el('button', {
        className: 'btn btn-ghost btn-xs td-reset-defaults-btn',
        text: 'Reset Defaults',
        attrs: { type: 'button' },
      });
      resetBtn.addEventListener('click', () => {
        this.props.onSetModOptions({
          updates: {
            td_layout: TD_DEFAULT_MOD_OPTIONS.td_layout,
            td_wave_preset: TD_DEFAULT_MOD_OPTIONS.td_wave_preset,
            td_difficulty: TD_DEFAULT_MOD_OPTIONS.td_difficulty,
            td_start_metal: TD_DEFAULT_MOD_OPTIONS.td_start_metal,
            td_lives: TD_DEFAULT_MOD_OPTIONS.td_lives,
            td_prep_seconds: prepDefault,
            td_prep_mode: TD_DEFAULT_MOD_OPTIONS.td_prep_mode,
            td_creep_pack: TD_DEFAULT_MOD_OPTIONS.td_creep_pack,
            td_domains: TD_DEFAULT_MOD_OPTIONS.td_domains,
            td_enabled_towers: TD_DEFAULT_MOD_OPTIONS.td_enabled_towers,
            td_tower_evolutions: TD_DEFAULT_MOD_OPTIONS.td_tower_evolutions,
            ...(versus ? TD_VERSUS_LOCKED_OPTIONS : {}),
            ...(versus && this.latestIsHost ? { td_sabotage: '0' } : {}),
          },
        });
      });
      headerActions.append(resetBtn);
    }

    const header = el(
      'div',
      { className: 'td-settings-header' },
      el(
        'div',
        { className: 'modoptions-summary-left' },
        el('h2', {
          className: 'panel-title',
          text: 'Tower Defense Settings',
          attrs: { id: 'modoptions-heading' },
        }),
        el('span', {
          className: `meta-chip modopt-summary-count ${modifiedCount > 0 ? 'chip-preset is-modified' : 'is-subtle'}`,
          text: modifiedCount > 0 ? `${modifiedCount} Modified` : 'Standard Defaults',
        }),
      ),
      headerActions,
    );

    // 1. Core Match Settings Grid
    const settingsGrid = el('div', { className: 'td-settings-grid' });
    settingsGrid.append(this.buildTdSelectCard(
      'td_variant',
      'Variant',
      versus
        ? `${TD_VERSUS_MIN_PLAYERS}–${TD_VERSUS_MAX_PLAYERS} players defend separate lanes with their own metal and lives. The last player standing wins.`
        : 'Defend together with shared lives and metal.',
      versus ? 'versus' : 'coop',
      'coop',
      [{ key: 'coop', label: 'Co-op' }, { key: 'versus', label: 'Versus' }],
      locked || (!this.latestIsHost && modOptions.td_sabotage === '1'),
      (value) => this.scheduleOptionUpdate('td_variant', value, 0),
    ));
    if (versus) {
      const sabotageLocked = locked || !this.latestIsHost;
      const sabotage = el('input', {
        attrs: { type: 'checkbox', id: 'td-opt-td_sabotage', ...(sabotageLocked ? { disabled: '' } : {}) },
      });
      sabotage.checked = modOptions.td_sabotage === '1';
      sabotage.addEventListener('change', () => {
        if (!sabotageLocked) this.scheduleOptionUpdate('td_sabotage', sabotage.checked ? '1' : '0', 0);
      });
      settingsGrid.append(el('article', { className: 'modopt-card td-setting-card' },
        el('label', { className: 'modopt-name', attrs: { for: 'td-opt-td_sabotage' } }, sabotage, ' Allow sabotage'),
        el('p', { className: 'field-hint', text: 'Spend metal during prep to send extra creeps into an opponent’s lane.' }),
      ));
    }

    const wavePresetVal =
      modOptions.td_wave_preset ?? TD_DEFAULT_MOD_OPTIONS.td_wave_preset;
    settingsGrid.append(
      this.buildTdSelectCard(
        'td_wave_preset',
        'Wave Preset',
        'Choose 15-wave sprint, 30-wave campaign, or endless survival.',
        wavePresetVal,
        TD_DEFAULT_MOD_OPTIONS.td_wave_preset,
        TD_WAVE_PRESETS.map((w) => ({
          key: w.id,
          label: w.waves > 0 ? `${w.name} (${w.waves} Waves)` : `${w.name} (∞)`,
        })),
        locked || versus,
        (nextVal) => {
          this.scheduleOptionUpdate('td_wave_preset', nextVal, 0);
        },
      ),
    );

    const diffVal =
      modOptions.td_difficulty ?? TD_DEFAULT_MOD_OPTIONS.td_difficulty;
    settingsGrid.append(
      this.buildTdSelectCard(
        'td_difficulty',
        'Difficulty',
        'Scales creep HP, kill bounty, starting metal, and lives.',
        diffVal,
        TD_DEFAULT_MOD_OPTIONS.td_difficulty,
        TD_DIFFICULTIES.map((d) => ({
          key: d.id,
          label: `${d.name} (${Math.round(d.hpMult * 100)}% HP · ${d.lives} Lives)`,
        })),
        locked,
        (nextVal) => {
          const info = getTdDifficultyInfo(nextVal);
          this.props.onSetModOptions({
            updates: {
              td_difficulty: info.id,
              td_start_metal: String(info.startMetal),
              td_lives: String(info.lives),
            },
          });
        },
      ),
    );

    settingsGrid.append(this.buildTdSelectCard(
      'td_tower_evolutions',
      'Tower Evolutions',
      'Spend metal at max rank to unlock a special upgrade for each tower.',
      modOptions.td_tower_evolutions ?? TD_DEFAULT_MOD_OPTIONS.td_tower_evolutions,
      TD_DEFAULT_MOD_OPTIONS.td_tower_evolutions,
      [{ key: '1', label: 'On' }, { key: '0', label: 'Off' }],
      locked,
      (value) => this.scheduleOptionUpdate('td_tower_evolutions', value, 0),
    ));

    const startMetalVal =
      modOptions.td_start_metal ?? TD_DEFAULT_MOD_OPTIONS.td_start_metal;
    settingsGrid.append(
      this.buildTdNumberCard(
        'td_start_metal',
        'Starting Metal',
        versus ? 'Starting metal for each player.' : 'Shared starting metal pool granted to defenders.',
        startMetalVal,
        TD_DEFAULT_MOD_OPTIONS.td_start_metal,
        200,
        5000,
        25,
        locked,
      ),
    );

    const livesVal = modOptions.td_lives ?? TD_DEFAULT_MOD_OPTIONS.td_lives;
    settingsGrid.append(
      this.buildTdNumberCard(
        'td_lives',
        versus ? 'Lives per Player' : 'Shared Lives',
        versus ? 'Players are eliminated when their lane runs out of lives.' : 'Total lives lost to creep leaks before defeat.',
        livesVal,
        TD_DEFAULT_MOD_OPTIONS.td_lives,
        1,
        100,
        1,
        locked,
      ),
    );

    const prepSecVal =
      modOptions.td_prep_seconds ?? prepDefault;
    settingsGrid.append(
      this.buildTdNumberCard(
        'td_prep_seconds',
        'Prep Timer (Seconds)',
        versus ? 'Seconds between waves. The opening setup lasts 20 seconds.' : 'Countdown between waves in Timed prep mode.',
        prepSecVal,
        prepDefault,
        5,
        60,
        versus ? 1 : 5,
        locked,
      ),
    );

    const prepModeVal =
      modOptions.td_prep_mode ?? TD_DEFAULT_MOD_OPTIONS.td_prep_mode;
    settingsGrid.append(
      this.buildTdSelectCard(
        'td_prep_mode',
        'Prep Timer Mode',
        'Timed countdown, Manual wave trigger, or Auto-send.',
        prepModeVal,
        TD_DEFAULT_MOD_OPTIONS.td_prep_mode,
        TD_PREP_MODES.map((p) => ({
          key: p.id,
          label: p.name,
        })),
        locked || versus,
        (nextVal) => {
          this.scheduleOptionUpdate('td_prep_mode', nextVal, 0);
        },
      ),
    );

    const creepPackVal =
      modOptions.td_creep_pack ?? TD_DEFAULT_MOD_OPTIONS.td_creep_pack;
    const creepPackOptions = getTdCreepPackOptions(allCustomUnits, creepPackVal);
    settingsGrid.append(
      this.buildTdSelectCard(
        'td_creep_pack',
        'Creep Pack',
        'Choose built-in BAR creeps or an installed custom TD creep pack.',
        creepPackVal,
        TD_DEFAULT_MOD_OPTIONS.td_creep_pack,
        creepPackOptions.map((o) => ({ key: o.id, label: o.label })),
        locked || versus,
        (nextVal) => {
          this.scheduleOptionUpdate('td_creep_pack', nextVal, 0);
        },
      ),
    );

    // 2. Special Wave Domains
    const enabledDomains = getTdEnabledDomainIds(modOptions);
    const enabledDomainSet = new Set<TdDomainId>(enabledDomains);
    const domainsSection = el('div', { className: 'td-domains-section' });
    domainsSection.append(
      el(
        'div',
        { className: 'td-subsection-header' },
        el('h3', { className: 'block-title', text: 'Special Wave Domains' }),
        el('span', {
          className: 'field-hint',
          text: `${enabledDomains.length} / ${TD_DOMAINS.length} active`,
        }),
      ),
    );

    const domainPills = el('div', {
      className: 'td-domain-pills',
      attrs: { role: 'group', 'aria-label': 'Special Wave Domains' },
    });

    for (const dom of TD_DOMAINS) {
      const isRequired = Boolean(dom.required);
      const isEnabled = isRequired || enabledDomainSet.has(dom.id);
      const btn = el(
        'button',
        {
          className: `td-domain-pill ${isEnabled ? 'is-active' : ''} ${isRequired ? 'is-required' : ''}`.trim(),
          attrs: {
            type: 'button',
            'data-td-domain': dom.id,
            'aria-pressed': String(isEnabled),
            title: isRequired
              ? `${dom.description} (Always active)`
              : dom.description,
            ...(locked || isRequired ? { disabled: '' } : {}),
          },
        },
        el('span', { className: 'td-domain-name', text: dom.name }),
        isRequired
          ? el('span', { className: 'td-domain-req-tag', text: 'Base' })
          : null,
      );
      btn.addEventListener('click', () => {
        if (locked || isRequired) return;
        const nextSet = new Set<TdDomainId>(enabledDomainSet);
        nextSet.add('standard');
        if (nextSet.has(dom.id)) {
          nextSet.delete(dom.id);
        } else {
          nextSet.add(dom.id);
        }
        const ordered = TD_DOMAINS.map((d) => d.id).filter((id) =>
          nextSet.has(id),
        );
        this.props.onSetModOptions({
          updates: { td_domains: ordered.join(',') },
        });
      });
      domainPills.append(btn);
    }
    domainsSection.append(domainPills);

    // 3. Domain Coverage Warning Banner
    const enabledTowerIds = getTdEnabledTowerIds(modOptions);
    const enabledTowerSet = new Set<string>(enabledTowerIds);
    const coverageWarnings = detectTdDomainCoverageWarnings(
      enabledTowerIds,
      enabledDomains,
      allCustomUnits,
    );

    let warningBanner: HTMLElement | null = null;
    if (coverageWarnings.length > 0) {
      const list = el('ul', { className: 'td-coverage-warning-list' });
      for (const warn of coverageWarnings) {
        list.append(el('li', { text: warn }));
      }
      warningBanner = el(
        'div',
        {
          className: 'alert-banner is-warning td-coverage-warning',
          attrs: { role: 'alert' },
        },
        el('strong', {
          className: 'td-coverage-warning-title',
          text: 'Coverage Warning',
        }),
        list,
      );
    }

    // 4. Lobby-Configurable Tower Roster
    interface TdRosterTowerEntry {
      id: string;
      name: string;
      category: TdTowerCategory;
      cost: number;
      footprint: readonly [number, number];
      counters: readonly TdDomainId[];
      description: string;
      isCustom: boolean;
    }

    const rosterTowers: TdRosterTowerEntry[] = [
      ...TD_BUILTIN_TOWERS.map((t) => ({
        id: t.id,
        name: t.name,
        category: t.category,
        cost: t.cost,
        footprint: t.footprint,
        counters: t.counters,
        description: t.description,
        isCustom: false,
      })),
      ...allCustomUnits
        .filter(
          (u): u is BarMutatorUnitSummary & { td: { role: 'tower'; category: TdTowerCategory; cost: number; footprint?: [number, number]; counters?: TdDomainId[] } } =>
            u.td?.role === 'tower' && enabledCustomSet.has(u.id),
        )
        .map((u) => ({
          id: u.id,
          name: u.name,
          category: u.td.category,
          cost: u.td.cost,
          footprint: u.td.footprint ?? ([2, 2] as const),
          counters: u.td.counters ?? [],
          description: u.description,
          isCustom: true,
        })),
    ];

    const allRosterTowerIds = rosterTowers.map((t) => t.id);
    const activeRosterCount = allRosterTowerIds.filter((id) =>
      enabledTowerSet.has(id),
    ).length;

    const emitEnabledTowers = (nextSet: Set<string>) => {
      const ordered = allRosterTowerIds.filter((id) => nextSet.has(id));
      for (const extraId of nextSet) {
        if (!ordered.includes(extraId)) {
          ordered.push(extraId);
        }
      }
      this.props.onSetModOptions({
        updates: { td_enabled_towers: ordered.join(',') },
      });
    };

    const rosterSection = el('div', { className: 'td-tower-roster-section' });
    const selectAllBtn = el('button', {
      className: 'btn btn-secondary btn-xs td-towers-select-all-btn',
      text: 'Select All',
      attrs: {
        type: 'button',
        ...(locked || activeRosterCount === rosterTowers.length
          ? { disabled: '' }
          : {}),
      },
    });
    selectAllBtn.addEventListener('click', () => {
      if (locked) return;
      emitEnabledTowers(new Set(allRosterTowerIds));
    });

    rosterSection.append(
      el(
        'div',
        { className: 'td-tower-roster-header' },
        el(
          'div',
          { className: 'td-tower-roster-title-wrap' },
          el('h3', { className: 'block-title', text: 'Tower Roster' }),
          el('span', {
            className: 'meta-chip is-subtle',
            text: `${activeRosterCount} / ${rosterTowers.length} enabled`,
          }),
        ),
        selectAllBtn,
      ),
      el('p', { className: 'field-hint', text: 'Higher ranks boost damage up to 4× or extend detection range, even with evolutions off.' }),
    );

    const categoriesWrap = el('div', { className: 'td-tower-categories' });

    for (const cat of TD_TOWER_CATEGORIES) {
      const catTowers = rosterTowers.filter((t) => t.category === cat.id);
      if (catTowers.length === 0) continue;

      const catEnabledCount = catTowers.filter((t) =>
        enabledTowerSet.has(t.id),
      ).length;
      const allCatEnabled = catEnabledCount === catTowers.length;

      const catToggleBtn = el('button', {
        className: 'btn btn-ghost btn-xs td-category-toggle-btn',
        text: allCatEnabled ? 'Disable Category' : 'Enable Category',
        attrs: {
          type: 'button',
          'data-td-category-toggle': cat.id,
          'aria-pressed': String(allCatEnabled),
          ...(locked ? { disabled: '' } : {}),
        },
      });
      catToggleBtn.addEventListener('click', () => {
        if (locked) return;
        const nextSet = new Set(enabledTowerSet);
        if (allCatEnabled) {
          for (const t of catTowers) nextSet.delete(t.id);
        } else {
          for (const t of catTowers) nextSet.add(t.id);
        }
        emitEnabledTowers(nextSet);
      });

      const catGroup = el(
        'div',
        {
          className: 'td-tower-category-group',
          attrs: { 'data-td-category': cat.id },
        },
        el(
          'div',
          { className: 'td-tower-category-header' },
          el(
            'div',
            { className: 'td-tower-category-meta' },
            el('strong', { className: 'td-tower-category-name', text: cat.name }),
            el('span', {
              className: 'td-tower-category-count',
              text: `${catEnabledCount}/${catTowers.length}`,
            }),
            el('span', {
              className: 'field-hint',
              text: cat.description,
            }),
          ),
          catToggleBtn,
        ),
      );

      const towerGrid = el('div', { className: 'td-tower-grid' });
      for (const tower of catTowers) {
        const isTowerEnabled = enabledTowerSet.has(tower.id);
        const checkboxId = `td-tower-${tower.id}`;
        const checkbox = el('input', {
          className: 'td-tower-checkbox',
          attrs: {
            id: checkboxId,
            type: 'checkbox',
            'data-td-tower-id': tower.id,
            'aria-label': `Enable ${tower.name}`,
            ...(isTowerEnabled ? { checked: '' } : {}),
            ...(locked ? { disabled: '' } : {}),
          },
        });
        checkbox.checked = isTowerEnabled;
        checkbox.addEventListener('change', () => {
          if (locked) return;
          const nextSet = new Set(enabledTowerSet);
          if (checkbox.checked) {
            nextSet.add(tower.id);
          } else {
            nextSet.delete(tower.id);
          }
          emitEnabledTowers(nextSet);
        });

        const countersWrap = el('div', { className: 'td-tower-counters' });
        for (const c of tower.counters) {
          countersWrap.append(
            el('span', {
              className: `td-counter-chip is-${c}`,
              text: c.replace('_', ' '),
            }),
          );
        }

        const towerCard = el(
          'label',
          {
            className: `td-tower-card ${isTowerEnabled ? 'is-enabled' : 'is-disabled'}`.trim(),
            attrs: { for: checkboxId, title: tower.description },
          },
          el(
            'div',
            { className: 'td-tower-card-top' },
            checkbox,
            el('span', { className: 'td-tower-name', text: tower.name }),
            tower.isCustom
              ? el('span', { className: 'role-tag', text: 'Custom' })
              : null,
            el('span', {
              className: 'td-tower-cost',
              text: `${tower.cost}M`,
            }),
          ),
          el(
            'div',
            { className: 'td-tower-card-meta' },
            el('span', {
              className: 'td-tower-footprint',
              text: `${tower.footprint[0]}×${tower.footprint[1]}`,
            }),
            countersWrap,
          ),
        );

        towerGrid.append(towerCard);
      }

      catGroup.append(towerGrid);
      categoriesWrap.append(catGroup);
    }
    rosterSection.append(categoriesWrap);

    panel.append(header, settingsGrid, domainsSection);
    if (warningBanner) {
      panel.append(warningBanner);
    }
    panel.append(rosterSection);

    // 5. Custom TD Packs (scoped strictly to modes: ['td'])
    if (!versus) {
      panel.append(this.renderCustomUnitsBar(
        custom,
        allCustomUnits,
        canEdit,
        locked,
        false,
        'Custom TD Packs',
      ));
    }

    this.root.append(panel);

    if (this.customUnitsModalOpen && this.customUnitsModalEl) {
      this.renderCustomUnitsModal();
    }
  }

  private buildTdSelectCard(
    key: string,
    label: string,
    desc: string,
    value: string,
    defaultValue: string,
    items: ReadonlyArray<{ key: string; label: string }>,
    disabled: boolean,
    onChange: (nextVal: string) => void,
  ): HTMLElement {
    const modified = value !== defaultValue;
    const card = el('article', {
      className: `modopt-card td-setting-card ${modified ? 'is-modified' : ''}`.trim(),
    });
    card.append(
      el(
        'div',
        { className: 'modopt-title-row' },
        el('label', {
          className: 'modopt-name',
          text: label,
          attrs: { for: `td-opt-${key}` },
        }),
        modified
          ? el('span', { className: 'modopt-badge', text: 'Modified' })
          : null,
      ),
    );

    const select = el('select', {
      className: 'input input-sm td-setting-select',
      attrs: {
        id: `td-opt-${key}`,
        ...(disabled ? { disabled: '' } : {}),
      },
    });
    for (const item of items) {
      const optEl = el('option', {
        text: item.label,
        attrs: { value: item.key },
      });
      if (item.key === value) optEl.selected = true;
      select.append(optEl);
    }
    select.value = value;
    select.addEventListener('change', () => {
      if (disabled) return;
      onChange(select.value);
    });
    card.append(select, el('p', { className: 'modopt-desc', text: desc }));
    return card;
  }

  private buildTdNumberCard(
    key: string,
    label: string,
    desc: string,
    rawValue: string,
    defaultValue: string,
    min: number,
    max: number,
    step: number,
    disabled: boolean,
  ): HTMLElement {
    const defNum = Number(defaultValue);
    const parsed = Number(rawValue);
    const numVal = Number.isFinite(parsed) ? parsed : defNum;
    const modified = Math.abs(numVal - defNum) > 1e-6;

    const card = el('article', {
      className: `modopt-card td-setting-card ${modified ? 'is-modified' : ''}`.trim(),
    });
    card.append(
      el(
        'div',
        { className: 'modopt-title-row' },
        el('label', {
          className: 'modopt-name',
          text: label,
          attrs: { for: `td-opt-${key}` },
        }),
        modified
          ? el('span', { className: 'modopt-badge', text: 'Modified' })
          : null,
      ),
    );

    const controlRow = el('div', { className: 'modopt-number-row' });
    const range = el('input', {
      className: 'modopt-range',
      attrs: {
        type: 'range',
        min: String(min),
        max: String(max),
        step: String(step),
        value: String(numVal),
        'aria-label': `${label} slider`,
        ...(disabled ? { disabled: '' } : {}),
      },
    });
    range.value = String(numVal);

    const numInput = el('input', {
      className: 'input input-sm modopt-number-input',
      attrs: {
        id: `td-opt-${key}`,
        type: 'number',
        min: String(min),
        max: String(max),
        step: String(step),
        value: String(numVal),
        ...(disabled ? { disabled: '' } : {}),
      },
    });
    numInput.value = String(numVal);

    const emitNum = (rawStr: string, delayMs: number) => {
      const n = Number(rawStr);
      if (!Number.isFinite(n)) return;
      const clamped = Math.max(min, Math.min(max, Math.round(n)));
      this.scheduleOptionUpdate(key, String(clamped), delayMs);
    };

    range.addEventListener('input', () => {
      if (disabled) return;
      numInput.value = range.value;
      emitNum(range.value, 180);
    });
    numInput.addEventListener('input', () => {
      if (disabled) return;
      range.value = numInput.value;
      emitNum(numInput.value, 250);
    });

    controlRow.append(range, numInput);
    card.append(controlRow, el('p', { className: 'modopt-desc', text: desc }));
    return card;
  }

  private buildMobaSettingControl(
    setting: MobaMatchSettingSchema,
    modOptions: Record<string, string>,
    disabled: boolean,
  ): HTMLElement {
    const raw = modOptions[setting.key];
    const value = raw !== undefined ? raw : setting.default;
    const modified = this.isMobaSettingModified(setting, modOptions);

    const card = el('article', {
      className: `modopt-card moba-setting-card ${modified ? 'is-modified' : ''}`.trim(),
    });

    const titleRow = el(
      'div',
      { className: 'modopt-title-row' },
      el('label', {
        className: 'modopt-name',
        text: setting.label,
        attrs: { for: `moba-opt-${setting.key}` },
      }),
      modified
        ? el('span', { className: 'modopt-badge', text: 'Modified' })
        : null,
    );

    if (modified && !disabled) {
      const resetBtn = el('button', {
        className: 'btn btn-ghost btn-xs modopt-reset-btn',
        text: 'Reset',
        attrs: {
          type: 'button',
          title: `Reset ${setting.label} to default (${setting.default})`,
        },
      });
      resetBtn.addEventListener('click', () => {
        this.scheduleOptionUpdate(setting.key, null, 0);
      });
      titleRow.append(resetBtn);
    }

    card.append(titleRow);

    if (setting.type === 'bool') {
      const checked = isModOptionBoolTrue(value);
      const defBool = isModOptionBoolTrue(setting.default);
      const toggleWrap = el('label', { className: 'modopt-bool-wrap' });
      const checkbox = el('input', {
        className: 'modopt-checkbox',
        attrs: {
          id: `moba-opt-${setting.key}`,
          type: 'checkbox',
          ...(checked ? { checked: '' } : {}),
          ...(disabled ? { disabled: '' } : {}),
        },
      });
      checkbox.checked = checked;
      const statusEl = el('span', {
        className: 'modopt-bool-label',
        text: checked ? 'Enabled' : 'Disabled',
      });
      checkbox.addEventListener('change', () => {
        if (disabled) return;
        const nextBool = checkbox.checked;
        statusEl.textContent = nextBool ? 'Enabled' : 'Disabled';
        this.scheduleOptionUpdate(
          setting.key,
          nextBool === defBool ? null : nextBool ? '1' : '0',
          0,
        );
      });
      toggleWrap.append(checkbox, statusEl);
      card.append(toggleWrap);
    } else if (setting.type === 'list') {
      const select = el('select', {
        className: 'input input-sm moba-setting-select',
        attrs: {
          id: `moba-opt-${setting.key}`,
          ...(disabled ? { disabled: '' } : {}),
        },
      });
      for (const item of setting.items ?? []) {
        const optEl = el('option', {
          text: item.label,
          attrs: { value: item.key },
        });
        if (item.key === value) optEl.selected = true;
        select.append(optEl);
      }
      select.value = value;
      select.addEventListener('change', () => {
        if (disabled) return;
        const nextVal = select.value;
        this.scheduleOptionUpdate(
          setting.key,
          nextVal === setting.default ? null : nextVal,
          0,
        );
      });
      card.append(select);
    } else {
      const min = setting.min ?? 0;
      const max = setting.max ?? 100;
      const step = setting.step ?? 1;
      const defNum = Number(setting.default);
      const parsed = Number(value);
      const numVal = Number.isFinite(parsed) ? parsed : defNum;

      const controlRow = el('div', { className: 'modopt-number-row' });
      const range = el('input', {
        className: 'modopt-range',
        attrs: {
          type: 'range',
          min: String(min),
          max: String(max),
          step: String(step),
          value: String(numVal),
          'aria-label': `${setting.label} slider`,
          ...(disabled ? { disabled: '' } : {}),
        },
      });
      range.value = String(numVal);

      const numInput = el('input', {
        className: 'input input-sm modopt-number-input',
        attrs: {
          id: `moba-opt-${setting.key}`,
          type: 'number',
          min: String(min),
          max: String(max),
          step: String(step),
          value: String(numVal),
          ...(disabled ? { disabled: '' } : {}),
        },
      });
      numInput.value = String(numVal);

      const emitNum = (rawStr: string, delayMs: number) => {
        const n = Number(rawStr);
        if (!Number.isFinite(n)) return;
        const isDef = Math.abs(n - defNum) <= 1e-6;
        this.scheduleOptionUpdate(setting.key, isDef ? null : rawStr, delayMs);
      };

      range.addEventListener('input', () => {
        if (disabled) return;
        numInput.value = range.value;
        emitNum(range.value, 180);
      });
      numInput.addEventListener('input', () => {
        if (disabled) return;
        range.value = numInput.value;
        emitNum(numInput.value, 250);
      });

      controlRow.append(range, numInput);
      card.append(controlRow);
    }

    if (setting.desc) {
      card.append(el('p', { className: 'modopt-desc', text: setting.desc }));
    }

    return card;
  }

  private buildPresetsToolbar(
    custom: CustomLobbyConfig,
    state: RoomState,
    canEdit: boolean,
    locked: boolean,
  ): HTMLElement {
    const wrap = el('div', { className: 'presets-toolbar-wrap' });
    wrap.append(
      el('div', { className: 'presets-toolbar-header' },
        el('span', { className: 'block-title', text: 'Server Presets' }),
        el('span', {
          className: 'preset-server-hint',
          text: 'Saved on server',
          attrs: {
            title:
              'Presets are stored on the server and persist across room restarts',
          },
        }),
      ),
    );
    const row = el('div', { className: 'presets-toolbar' });

    const select = el('select', {
      className: 'input input-sm preset-select',
      attrs: {
        'aria-label': 'Lobby Preset',
        ...(this.presetsBusy ? { disabled: '' } : {}),
      },
    });

    if (this.presets.length === 0) {
      select.append(
        el('option', {
          text: 'No saved presets yet',
          attrs: { value: '' },
        }),
      );
    } else {
      for (const preset of this.presets) {
        const opt = el('option', {
          text: `${preset.name}${preset.builtIn ? ' (Built-in)' : ''}`,
          attrs: { value: preset.id },
        });
        if (preset.id === this.selectedPresetId) {
          opt.selected = true;
        }
        select.append(opt);
      }
    }
    select.addEventListener('change', () => {
      this.selectedPresetId = select.value;
      this.render(state, canEdit);
    });

    const selectedPreset =
      this.presets.find((p) => p.id === this.selectedPresetId) ??
      this.presets[0] ??
      null;

    row.append(select);

    if (canEdit) {
      const applyBtn = el('button', {
        className: 'btn btn-primary btn-sm',
        text: 'Apply Preset',
        attrs: {
          type: 'button',
          ...(locked || !selectedPreset || this.presetsBusy
            ? { disabled: '' }
            : {}),
        },
      });
      applyBtn.addEventListener('click', () => {
        if (!selectedPreset || locked) return;
        const catalogLoaded =
          this.customUnitsCatalog !== null || this.mutatorCatalog.length > 0;
        const allowedIds = new Set(
          this.getAllCustomUnits(custom.gameMode ?? 'standard').map(
            (u) => u.id,
          ),
        );
        let filteredPresetUnits = selectedPreset.enabledCustomUnits;
        const droppedUnitIds: string[] = [];
        if (selectedPreset.enabledCustomUnits !== undefined && catalogLoaded) {
          filteredPresetUnits = [];
          for (const id of selectedPreset.enabledCustomUnits) {
            if (allowedIds.has(id)) {
              filteredPresetUnits.push(id);
            } else {
              droppedUnitIds.push(id);
            }
          }
        }
        const filteredModOptions: Record<string, string> = {};
        for (const [k, v] of Object.entries(selectedPreset.modOptions)) {
          const isDroppedUnitOpt = droppedUnitIds.some((uid) =>
            k.startsWith(`barcu_${uid}_`),
          );
          if (!isDroppedUnitOpt) {
            filteredModOptions[k] = v;
          }
        }

        this.props.onSetModOptions({
          updates: filteredModOptions,
          replaceAll: true,
          presetName: selectedPreset.name,
        });
        if (
          selectedPreset.mapName ||
          selectedPreset.startPosType !== undefined ||
          selectedPreset.startBoxes ||
          filteredPresetUnits !== undefined ||
          selectedPreset.tierStart !== undefined
        ) {
          this.updateConfig({
            ...(selectedPreset.mapName
              ? { mapName: selectedPreset.mapName }
              : {}),
            ...(selectedPreset.startPosType !== undefined
              ? { startPosType: selectedPreset.startPosType }
              : {}),
            ...(selectedPreset.startBoxes
              ? { startBoxes: selectedPreset.startBoxes }
              : {}),
            ...(filteredPresetUnits !== undefined
              ? { enabledCustomUnits: filteredPresetUnits }
              : {}),
            ...(selectedPreset.tierStart !== undefined
              ? { tierStart: selectedPreset.tierStart }
              : {}),
          });
        }
        if (selectedPreset.bots && selectedPreset.bots.length > 0) {
          this.props.onApplyPresetBots?.(selectedPreset.bots);
        }
        this.presetStatus =
          droppedUnitIds.length > 0
            ? `Applied preset "${selectedPreset.name}" (skipped ${droppedUnitIds.length} mode-incompatible custom unit${droppedUnitIds.length === 1 ? '' : 's'}).`
            : `Applied preset "${selectedPreset.name}".`;
        this.presetError = '';
        this.render(state, canEdit);
      });

      const saveToggleBtn = el('button', {
        className: 'btn btn-secondary btn-sm',
        text: this.saveDrawerOpen ? 'Cancel Save' : 'Save Preset',
        attrs: {
          type: 'button',
          ...(this.presetsBusy ? { disabled: '' } : {}),
        },
      });
      saveToggleBtn.addEventListener('click', () => {
        this.saveDrawerOpen = !this.saveDrawerOpen;
        this.presetError = '';
        this.render(state, canEdit);
      });

      const canDelete = Boolean(selectedPreset && !selectedPreset.builtIn);
      const deleteBtn = el('button', {
        className: 'btn btn-ghost btn-sm',
        text: 'Delete',
        attrs: {
          type: 'button',
          ...(!canDelete || this.presetsBusy ? { disabled: '' } : {}),
          title: canDelete
            ? `Delete preset ${selectedPreset?.name}`
            : 'Built-in presets cannot be deleted',
        },
      });
      deleteBtn.addEventListener('click', async () => {
        if (!selectedPreset || selectedPreset.builtIn || this.presetsBusy) return;
        this.presetsBusy = true;
        this.presetError = '';
        this.render(state, canEdit);
        try {
          await deletePreset(selectedPreset.id);
          const next = this.presets.filter((p) => p.id !== selectedPreset.id);
          this.presets = next;
          this.selectedPresetId = next[0]?.id ?? '';
          this.props.onPresetsChanged?.(next);
          this.presetStatus = `Deleted preset "${selectedPreset.name}".`;
        } catch (err) {
          this.presetError =
            err instanceof ApiError || err instanceof Error
              ? err.message
              : 'Failed to delete preset';
        } finally {
          this.presetsBusy = false;
          this.render(state, canEdit);
        }
      });

      const importInput = el('input', {
        className: 'visually-hidden',
        attrs: {
          id: 'chobby-preset-import-input',
          type: 'file',
          accept: '.json,application/json',
        },
      });
      importInput.addEventListener('change', async () => {
        const file = importInput.files?.[0];
        if (!file || this.presetsBusy) return;
        this.presetsBusy = true;
        this.presetError = '';
        this.presetStatus = '';
        this.render(state, canEdit);
        try {
          const text = await file.text();
          const parsed = JSON.parse(text) as Record<string, unknown>;
          const res = await importChobbyPresets(parsed);
          const merged = [...this.presets];
          for (const imp of res.imported) {
            const idx = merged.findIndex((p) => p.id === imp.id);
            if (idx >= 0) merged[idx] = imp;
            else merged.push(imp);
          }
          this.presets = merged;
          if (res.imported[0]) {
            this.selectedPresetId = res.imported[0].id;
          }
          this.props.onPresetsChanged?.(merged);
          this.presetStatus = `Imported ${res.count} Chobby preset${res.count === 1 ? '' : 's'}.`;
        } catch (err) {
          this.presetError =
            err instanceof ApiError || err instanceof Error
              ? err.message
              : 'Failed to import Chobby presets JSON';
        } finally {
          this.presetsBusy = false;
          this.render(state, canEdit);
        }
      });

      const importBtn = el('label', {
        className: 'btn btn-ghost btn-sm',
        text: 'Import Chobby JSON',
        attrs: { for: 'chobby-preset-import-input' },
      });

      row.append(applyBtn, saveToggleBtn, deleteBtn, importInput, importBtn);
    }

    wrap.append(row);

    if (selectedPreset?.description) {
      wrap.append(
        el('p', { className: 'field-hint', text: selectedPreset.description }),
      );
    }

    if (canEdit && this.saveDrawerOpen) {
      const saveForm = el('form', { className: 'preset-save-form' });
      const nameInput = el('input', {
        className: 'input input-sm',
        attrs: {
          type: 'text',
          placeholder: 'Preset name (e.g. T2 Eco Chaos)',
          maxlength: '48',
          required: '',
        },
      });
      nameInput.value = this.saveName;
      nameInput.addEventListener('input', () => {
        this.saveName = nameInput.value;
      });

      const descInput = el('input', {
        className: 'input input-sm',
        attrs: {
          type: 'text',
          placeholder: 'Description (optional)',
          maxlength: '120',
        },
      });
      descInput.value = this.saveDesc;
      descInput.addEventListener('input', () => {
        this.saveDesc = descInput.value;
      });

      const confirmSaveBtn = el('button', {
        className: 'btn btn-primary btn-sm',
        text: this.presetsBusy ? 'Saving…' : 'Save Current Setup',
        attrs: {
          type: 'submit',
          ...(this.presetsBusy ? { disabled: '' } : {}),
        },
      });

      saveForm.append(nameInput, descInput, confirmSaveBtn);
      saveForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = nameInput.value.trim();
        if (!name || this.presetsBusy) return;
        this.presetsBusy = true;
        this.presetError = '';
        this.render(state, canEdit);
        try {
          const bots: LobbyPresetBot[] = state.slots
            .filter((s) => s.mode === 'ai' && s.allyTeamId !== null)
            .map((s) => ({
              allyTeamId: s.allyTeamId!,
              aiShortName: s.aiShortName ?? 'BARb',
              ...(s.aiVersion ? { aiVersion: s.aiVersion } : {}),
              aiKind: s.aiKind ?? 'skirmish',
              ...(s.aiOptions ? { aiOptions: s.aiOptions } : {}),
              ...(s.faction ? { faction: s.faction } : {}),
              ...(s.handicap ? { handicap: s.handicap } : {}),
              ...(s.startBranch ? { startBranch: s.startBranch } : {}),
            }));

          const saved = await savePreset({
            name,
            description: descInput.value.trim() || undefined,
            mapName: custom.mapName,
            startPosType: custom.startPosType,
            modOptions: custom.modOptions,
            startBoxes: custom.allyTeams.map((t) => t.startBox),
            bots: bots.length > 0 ? bots : undefined,
            enabledCustomUnits: [...this.desiredUnits(custom)],
            tierStart: custom.tierStart ?? null,
          });
          const next = [...this.presets.filter((p) => p.id !== saved.id), saved];
          this.presets = next;
          this.selectedPresetId = saved.id;
          this.saveDrawerOpen = false;
          this.saveName = '';
          this.saveDesc = '';
          this.props.onPresetsChanged?.(next);
          this.presetStatus = `Saved preset "${saved.name}".`;
        } catch (err) {
          this.presetError =
            err instanceof ApiError || err instanceof Error
              ? err.message
              : 'Failed to save preset';
        } finally {
          this.presetsBusy = false;
          this.render(state, canEdit);
        }
      });
      wrap.append(saveForm);
    }

    if (this.presetStatus) {
      wrap.append(
        el('p', { className: 'field-hint preset-status-ok', text: this.presetStatus }),
      );
    }
    if (this.presetError) {
      wrap.append(
        el('p', {
          className: 'field-error',
          text: this.presetError,
          attrs: { role: 'alert' },
        }),
      );
    }

    return wrap;
  }

  private reconcilePendingUnits(state: RoomState, canEdit: boolean): void {
    if (!this.pendingUnits.length) return;
    const previous = this.latestState;
    const custom = state.customLobby;
    if (
      previous?.roomId !== state.roomId || !previous.customLobby ||
      !custom || state.mode !== 'custom' || !supportsExtraFactions(custom.gameMode) ||
      !canEdit || isMatchStatusActive(state.matchStatus)
    ) {
      this.resetPendingUnits();
      return;
    }

    const current = this.getEnabledCustomUnitSet(custom);
    const matches = (ids: Set<string>) =>
      ids.size === current.size && [...ids].every(id => current.has(id));
    // Catalog refreshes and unrelated room broadcasts can repeat the last
    // confirmed list, including during a rapid on/off round trip.
    if (matches(this.getEnabledCustomUnitSet(previous.customLobby))) return;
    const confirmed = this.pendingUnits.findIndex(matches);
    if (confirmed < 0 || confirmed === this.pendingUnits.length - 1) {
      // Accept another editor's changes as well as the final confirmation.
      this.resetPendingUnits();
    } else {
      this.pendingUnits.splice(0, confirmed + 1);
    }
  }

  private resetPendingUnits(): void {
    this.pendingUnits = [];
    if (this.pendingUnitsTimer !== undefined) {
      window.clearTimeout(this.pendingUnitsTimer);
      this.pendingUnitsTimer = undefined;
    }
  }

  rollbackPendingUnits(): void {
    if (!this.pendingUnits.length || !this.latestState) return;
    this.resetPendingUnits();
    this.render(this.latestState, this.latestCanEdit);
  }

  private updateConfig(patch: ModOptionsConfigUpdatePayload): void {
    if (!this.props.onUpdateCustomConfig) return;
    const custom = this.latestState?.customLobby;
    if (patch.enabledCustomUnits && custom && supportsExtraFactions(custom.gameMode)) {
      this.pendingUnits.push(new Set(patch.enabledCustomUnits));
      window.clearTimeout(this.pendingUnitsTimer);
      this.pendingUnitsTimer = window.setTimeout(() => this.rollbackPendingUnits(), 15000);
    }
    this.props.onUpdateCustomConfig(patch);
  }

  private desiredUnits(custom: CustomLobbyConfig): Set<string> {
    const pending = this.pendingUnits.at(-1);
    return pending ? new Set(pending) : this.getEnabledCustomUnitSet(custom);
  }

  private getEnabledCustomUnitSet(custom: CustomLobbyConfig): Set<string> {
    if (custom.enabledCustomUnits !== undefined) {
      return new Set(custom.enabledCustomUnits);
    }
    const activePackIds = new Set((custom.mutators ?? []).map((m) => m.id));
    const enabled = new Set<string>();
    for (const pack of filterUnitMutatorPacks(this.mutatorCatalog)) {
      if (activePackIds.has(pack.id)) {
        for (const unit of pack.units) {
          enabled.add(unit.id);
        }
      }
    }
    return enabled;
  }

  private countModifiedUnitOptions(
    unitId: string,
    options: BarMutatorUnitOption[],
    modOptions: Record<string, string>,
  ): number {
    let count = 0;
    for (const opt of options) {
      const modKey = customUnitModOptionKey(unitId, opt.key);
      const raw = modOptions[modKey];
      if (raw === undefined) continue;
      if (opt.type === 'bool') {
        if (isModOptionBoolTrue(raw) !== opt.default) count += 1;
      } else if (opt.type === 'list') {
        if (raw !== opt.default) count += 1;
      } else if (opt.type === 'number') {
        const num = Number(raw);
        if (Number.isFinite(num) && Math.abs(num - opt.default) > 1e-6) {
          count += 1;
        }
      }
    }
    return count;
  }

  private formatUnitNumberValue(opt: Extract<BarMutatorUnitOption, { type: 'number' }>, value: number): string {
    const isMult =
      opt.key.endsWith('_mult') ||
      opt.effect?.kind === 'unitdef_scale' ||
      opt.effect?.kind === 'weapon_damage_scale' ||
      opt.label.toLowerCase().includes('multiplier');
    if (isMult) {
      return `${value.toFixed(2)}×`;
    }
    const stepStr = String(opt.step);
    const dotIdx = stepStr.indexOf('.');
    const decimals = dotIdx >= 0 ? Math.min(4, stepStr.length - dotIdx - 1) : 0;
    return decimals > 0 ? value.toFixed(decimals) : String(value);
  }

  private renderUnitOptionControl(
    unit: BarMutatorUnitSummary,
    opt: BarMutatorUnitOption,
    modOptions: Record<string, string>,
    disabled: boolean,
  ): HTMLElement {
    const modKey = customUnitModOptionKey(unit.id, opt.key);
    const rawVal = modOptions[modKey];

    let isModified = false;
    if (rawVal !== undefined) {
      if (opt.type === 'bool') {
        isModified = isModOptionBoolTrue(rawVal) !== opt.default;
      } else if (opt.type === 'list') {
        isModified = rawVal !== opt.default;
      } else {
        const num = Number(rawVal);
        isModified = Number.isFinite(num) && Math.abs(num - opt.default) > 1e-6;
      }
    }

    const row = el('div', {
      className: `mutator-opt-row ${isModified ? 'is-modified' : ''}`,
      attrs: opt.desc ? { title: opt.desc } : undefined,
    });

    const controlId = `mutator-opt-${unit.id}-${opt.key}`;
    row.append(
      el('label', {
        className: 'mutator-opt-label',
        text: opt.label,
        attrs: { for: controlId },
      }),
    );

    const controlWrap = el('div', { className: 'mutator-opt-control' });

    if (opt.type === 'bool') {
      const checked =
        rawVal !== undefined ? isModOptionBoolTrue(rawVal) : opt.default;
      const defStr = opt.default ? '1' : '0';
      const boolWrap = el('label', { className: 'mutator-opt-bool-wrap' });
      const checkbox = el('input', {
        className: 'mutator-unit-checkbox',
        attrs: {
          id: controlId,
          type: 'checkbox',
          ...(checked ? { checked: '' } : {}),
          ...(disabled ? { disabled: '' } : {}),
        },
      });
      checkbox.checked = checked;
      const statusSpan = el('span', {
        className: 'mutator-opt-bool-status',
        text: checked ? 'Enabled' : 'Disabled',
      });
      checkbox.addEventListener('change', () => {
        if (disabled) return;
        const nextVal = checkbox.checked ? '1' : '0';
        statusSpan.textContent = checkbox.checked ? 'Enabled' : 'Disabled';
        this.scheduleOptionUpdate(
          modKey,
          nextVal === defStr ? null : nextVal,
          0,
        );
      });
      boolWrap.append(checkbox, statusSpan);
      controlWrap.append(boolWrap);
    } else if (opt.type === 'list') {
      const currentVal = rawVal !== undefined ? rawVal : opt.default;
      const select = el('select', {
        className: 'input input-sm mutator-opt-select',
        attrs: {
          id: controlId,
          ...(disabled ? { disabled: '' } : {}),
        },
      });
      for (const item of opt.items) {
        const optionEl = el('option', {
          text: item.name,
          attrs: {
            value: item.key,
            ...(item.desc ? { title: item.desc } : {}),
          },
        });
        if (item.key === currentVal) {
          optionEl.selected = true;
        }
        select.append(optionEl);
      }
      select.value = currentVal;
      select.addEventListener('change', () => {
        if (disabled) return;
        const nextVal = select.value;
        this.scheduleOptionUpdate(
          modKey,
          nextVal === opt.default ? null : nextVal,
          0,
        );
      });
      controlWrap.append(select);
    } else {
      const parsed = rawVal !== undefined ? Number(rawVal) : opt.default;
      const currentNum = Number.isFinite(parsed) ? parsed : opt.default;
      const range = el('input', {
        className: 'mutator-opt-range',
        attrs: {
          id: controlId,
          type: 'range',
          min: String(opt.min),
          max: String(opt.max),
          step: String(opt.step),
          value: String(currentNum),
          'aria-label': opt.label,
          ...(disabled ? { disabled: '' } : {}),
        },
      });
      range.value = String(currentNum);
      const valueSpan = el('span', {
        className: 'mutator-opt-value',
        text: this.formatUnitNumberValue(opt, currentNum),
      });
      range.addEventListener('input', () => {
        if (disabled) return;
        const num = Number(range.value);
        if (!Number.isFinite(num)) return;
        valueSpan.textContent = this.formatUnitNumberValue(opt, num);
        const isDef = Math.abs(num - opt.default) <= 1e-6;
        this.scheduleOptionUpdate(modKey, isDef ? null : String(num), 180);
      });
      controlWrap.append(range, valueSpan);

      if (isModified && !disabled) {
        const resetBtn = el('button', {
          className: 'mutator-opt-reset-btn',
          text: '↺',
          attrs: {
            type: 'button',
            title: `Reset ${opt.label} to default`,
            'aria-label': `Reset ${opt.label}`,
          },
        });
        resetBtn.addEventListener('click', () => {
          this.scheduleOptionUpdate(modKey, null, 0);
        });
        controlWrap.append(resetBtn);
      }
    }

    row.append(controlWrap);
    return row;
  }

  private getAllCustomUnits(gameMode?: CustomGameMode): BarMutatorUnitSummary[] {
    const activeMode: CustomGameMode =
      gameMode ?? this.latestState?.customLobby?.gameMode ?? 'standard';
    const seen = new Set<string>();
    const combined: BarMutatorUnitSummary[] = [];

    const sourceList =
      this.customUnitsCatalog !== null
        ? this.customUnitsCatalog
        : filterUnitMutatorPacks(this.mutatorCatalog).flatMap(
            (pack) => pack.units ?? [],
          );

    for (const unit of sourceList) {
      if (seen.has(unit.id)) continue;
      seen.add(unit.id);
      combined.push(unit);
    }
    return filterCustomUnitsForMode(combined, activeMode);
  }

  private emitCustomUnitsUpdate(nextIds: string[]): void {
    if (isTdRoom(this.latestState) && this.latestState?.customLobby) {
      const prevSet = this.getEnabledCustomUnitSet(
        this.latestState.customLobby,
      );
      const nextSet = new Set(nextIds);
      const options = this.latestState.customLobby.modOptions;
      if (options.td_creep_pack === 'skyfair' && this.getAllCustomUnits('td').some(
        u => u.td?.role === 'creep' && u.td.packTag === 'skyfair' && !nextSet.has(u.id),
      )) {
        this.props.onSetModOptions({ updates: { td_creep_pack: 'builtin' } });
      }
      const tdTowers = this.getAllCustomUnits('td').filter(
        (u) => u.td?.role === 'tower',
      );
      const addedTowerIds = tdTowers
        .filter((u) => !prevSet.has(u.id) && nextSet.has(u.id))
        .map((u) => u.id);
      const removedTowerIds = new Set(
        tdTowers
          .filter((u) => prevSet.has(u.id) && !nextSet.has(u.id))
          .map((u) => u.id),
      );
      if (addedTowerIds.length > 0 || removedTowerIds.size > 0) {
        const currentEnabled = getTdEnabledTowerIds(
          this.latestState.customLobby.modOptions,
        ).filter((id) => !removedTowerIds.has(id));
        for (const id of addedTowerIds) {
          if (!currentEnabled.includes(id)) {
            currentEnabled.push(id);
          }
        }
        this.props.onSetModOptions({
          updates: { td_enabled_towers: currentEnabled.join(',') },
        });
      }
    }
    // Bulk actions in Manage Custom Units must leave the faction toggles alone.
    const custom = this.latestState?.customLobby;
    const commanders = custom ? [...this.desiredUnits(custom)].filter(id => factionCommanders.has(id)) : [];
    this.updateConfig({
      enabledCustomUnits: [...commanders, ...nextIds.filter(id => !factionCommanders.has(id))],
    });
  }

  private renderCustomUnitsBar(
    custom: CustomLobbyConfig,
    allUnits: BarMutatorUnitSummary[],
    canEdit: boolean,
    locked = false,
    isMoba = false,
    titleOverride?: string,
  ): HTMLElement {
    const enabledSet = this.desiredUnits(custom);
    for (const commander of factionCommanders) enabledSet.delete(commander);
    const byId = new Map(allUnits.map((u) => [u.id, u]));
    const enabledUnits: BarMutatorUnitSummary[] = [];
    for (const id of enabledSet) {
      const found = byId.get(id);
      if (found) {
        enabledUnits.push(found);
      } else {
        enabledUnits.push({
          id,
          name: id,
          kind: 'unit',
          description: '',
        });
      }
    }

    const groups = deriveCustomUnitGroups(allUnits, enabledSet);
    const lockTitle = !canEdit
      ? 'Only the host or an editor can enable or disable custom units'
      : 'Custom units are locked while a match is active';

    const bar = el('div', {
      className: `custom-units-bar ${enabledUnits.length > 0 ? 'has-active' : ''}`,
      attrs: { 'aria-labelledby': 'custom-units-bar-heading' },
    });

    const left = el('div', { className: 'cu-bar-left' },
      el('span', {
        className: 'cu-bar-title',
        text: titleOverride ?? (isMoba ? 'Extra Custom Units' : 'Custom Units'),
        attrs: { id: 'custom-units-bar-heading' },
      }),
      el('span', {
        className: `cu-status-badge ${enabledUnits.length > 0 ? 'is-active' : ''}`,
        text: enabledUnits.length > 0 ? `${enabledUnits.length} active` : 'None',
      }),
    );

    if (groups.length > 0) {
      const quickGroups = el('div', {
        className: 'cu-bar-groups',
        attrs: {
          role: 'group',
          'aria-label': 'Custom unit groups',
        },
      });
      for (const group of groups) {
        const pressed =
          group.state === 'on'
            ? 'true'
            : group.state === 'partial'
              ? 'mixed'
              : 'false';
        const toggleTitle = locked
          ? lockTitle
          : group.state === 'on'
            ? `Disable all ${group.totalCount} ${group.name} units`
            : group.state === 'partial'
              ? `Enable remaining ${group.totalCount - group.enabledCount} ${group.name} units (${group.enabledCount}/${group.totalCount} active)`
              : `Enable all ${group.totalCount} ${group.name} units`;
        const pill = el(
          'button',
          {
            className: 'cu-bar-group-btn',
            attrs: {
              type: 'button',
              'aria-pressed': pressed,
              'data-unit-group': group.name,
              title: toggleTitle,
              ...(locked ? { disabled: '' } : {}),
            },
          },
          el('span', { className: 'cu-group-btn-label', text: group.name }),
          el('span', {
            className: 'cu-group-btn-count',
            text: `${group.enabledCount}/${group.totalCount}`,
          }),
        );
        pill.addEventListener('click', () => {
          if (locked) return;
          const nextIds = toggleCustomUnitGroup(this.desiredUnits(custom), group.unitIds);
          this.emitCustomUnitsUpdate(nextIds);
        });
        quickGroups.append(pill);
      }
      left.append(quickGroups);
    } else if (enabledUnits.length > 0) {
      const activeList = el('div', { className: 'cu-active-list' });
      for (const unit of enabledUnits.slice(0, 4)) {
        const modifiedCount = this.countModifiedUnitOptions(
          unit.id,
          unit.options ?? [],
          custom.modOptions,
        );
        const tag = el(
          'span',
          {
            className: `cu-active-tag ${modifiedCount > 0 ? 'has-modified' : ''}`,
            text: unit.name,
            attrs: {
              title:
                modifiedCount > 0
                  ? `${unit.name} (${modifiedCount} modified option${modifiedCount === 1 ? '' : 's'})`
                  : unit.name,
            },
          },
          modifiedCount > 0
            ? el('span', {
                className: 'cu-active-tag-mod',
                text: String(modifiedCount),
              })
            : null,
        );
        activeList.append(tag);
      }
      if (enabledUnits.length > 4) {
        activeList.append(
          el('span', {
            className: 'cu-active-more',
            text: `+${enabledUnits.length - 4} more`,
          }),
        );
      }
      left.append(activeList);
    }

    const manageBtn = el('button', {
      className: 'btn btn-secondary btn-sm cu-manage-btn',
      text: canEdit ? 'Manage Custom Units' : 'View Custom Units',
      attrs: { type: 'button' },
    });
    manageBtn.addEventListener('click', () => {
      this.openCustomUnitsModal();
    });

    bar.append(left, manageBtn);
    return bar;
  }

  private renderTierStartBar(
    custom: CustomLobbyConfig,
    locked: boolean,
    canEdit: boolean,
  ): HTMLElement {
    const activeTierStart = custom.tierStart;
    const activeTier = activeTierStart?.tier ?? null;
    const currentScale =
      activeTierStart?.ecoScale ?? TIER_START_ECO_SCALE_DEFAULT;
    const enabledUnits = Array.from(this.desiredUnits(custom));
    const readiness = getTierStartReadiness(enabledUnits);

    const bar = el('div', {
      className: `tier-start-bar ${activeTier ? 'has-active' : ''}`.trim(),
      attrs: { 'aria-labelledby': 'tier-start-bar-heading' },
    });

    const lockTitle = !canEdit
      ? 'Only the host or an editor can configure Tier Start'
      : 'Tier Start is locked while a match is active';

    const headerLeft = el(
      'div',
      { className: 'tier-start-header-left' },
      el('span', {
        className: 'tier-start-title',
        text: 'Tier Start',
        attrs: { id: 'tier-start-bar-heading' },
      }),
      el('span', {
        className: `tier-start-status-badge ${activeTier ? 'is-active' : ''}`.trim(),
        text: activeTier ? activeTier.toUpperCase() : 'Off',
      }),
    );

    const segGroup = el('div', {
      className: 'tier-start-segmented',
      attrs: { role: 'group', 'aria-label': 'Starting Tier' },
    });

    const tierChoices: Array<{
      key: TierStartTier | null;
      label: string;
    }> = [
      { key: null, label: 'Off' },
      { key: 't2', label: 'T2' },
      { key: 't3', label: 'T3' },
      { key: 't4', label: 'T4' },
    ];

    for (const choice of tierChoices) {
      const isSelected = activeTier === choice.key;
      const isT4Locked = choice.key === 't4' && !readiness.hasAllT4Required;
      const btn = el('button', {
        className: `tier-start-btn tier-start-btn-${choice.key ?? 'off'} ${isSelected ? 'is-selected' : ''} ${isT4Locked ? 'is-t4-locked' : ''}`.trim(),
        attrs: {
          type: 'button',
          'aria-pressed': String(isSelected),
          ...(locked ? { disabled: '', title: lockTitle } : {}),
          ...(isT4Locked && !locked
            ? {
                title:
                  'Requires T4 Eco custom units — click to enable T4 Eco and activate T4 Start',
              }
            : {}),
        },
      });
      btn.append(el('span', { text: choice.label }));
      if (isT4Locked) {
        btn.append(
          el('span', {
            className: 'tier-start-lock-badge',
            text: '🔒',
            attrs: { 'aria-hidden': 'true' },
          }),
        );
      }

      btn.addEventListener('click', () => {
        if (locked) return;
        if (choice.key === null) {
          if (activeTier !== null) {
            this.updateConfig({ tierStart: null });
          }
          return;
        }
        if (choice.key === 't4' && !readiness.hasAllT4Required) {
          this.updateConfig({
            enabledCustomUnits: mergeUnitsForTierEnable([...this.desiredUnits(custom)], 't4'),
            tierStart: { tier: 't4', ecoScale: currentScale },
          });
          return;
        }
        if (activeTier === choice.key) return;
        this.updateConfig({
          tierStart: { tier: choice.key, ecoScale: currentScale },
        });
      });

      segGroup.append(btn);
    }

    const controlsRight = el(
      'div',
      { className: 'tier-start-controls-right' },
      segGroup,
    );

    if (!readiness.hasAllT4Required && canEdit) {
      const enableT4Btn = el('button', {
        className: 'btn btn-secondary btn-xs tier-start-enable-t4-btn',
        text: 'Enable T4 Eco',
        attrs: {
          type: 'button',
          ...(locked
            ? { disabled: '', title: lockTitle }
            : {
                title:
                  'Enable required T4 Eco custom units and switch to T4 Start',
              }),
        },
      });
      enableT4Btn.addEventListener('click', () => {
        if (locked) return;
        this.updateConfig({
          enabledCustomUnits: mergeUnitsForTierEnable([...this.desiredUnits(custom)], 't4'),
          tierStart: { tier: 't4', ecoScale: currentScale },
        });
      });
      controlsRight.append(enableT4Btn);
    }

    const topRow = el(
      'div',
      { className: 'tier-start-top-row' },
      headerLeft,
      controlsRight,
    );
    bar.append(topRow);

    if (activeTierStart) {
      const quickStartVal = custom.modOptions.quick_start?.trim().toLowerCase();
      if (quickStartVal && quickStartVal !== 'disabled') {
        bar.append(
          el('div', {
            className: 'tier-start-notice-badge',
            text: 'BAR Quick Start is paused while Tier Start is active',
            attrs: { role: 'status' },
          }),
        );
      }

      const scaleRow = el('div', { className: 'tier-start-scale-row' });
      const scaleLabel = el('span', {
        className: 'tier-start-eco-label',
        text: formatTierStartEcoScaleLabel(currentScale),
      });
      const slider = el('input', {
        className: 'modopt-range tier-start-eco-slider',
        attrs: {
          id: 'tier-start-eco-scale',
          type: 'range',
          min: String(TIER_START_ECO_SCALE_MIN),
          max: String(TIER_START_ECO_SCALE_MAX),
          step: String(TIER_START_ECO_SCALE_STEP),
          value: String(currentScale),
          'aria-label': 'Tier Start Economy Scale',
          ...(locked ? { disabled: '', title: lockTitle } : {}),
        },
      });
      slider.value = String(currentScale);

      const previewEl = el('p', {
        className: 'tier-start-preview',
        text: formatTierStartPreview(
          activeTierStart.tier,
          currentScale,
          enabledUnits,
        ),
      });

      slider.addEventListener('input', () => {
        if (locked) return;
        const val = Number(slider.value);
        if (!Number.isFinite(val)) return;
        scaleLabel.textContent = formatTierStartEcoScaleLabel(val);
        previewEl.textContent = formatTierStartPreview(
          activeTierStart.tier,
          val,
          enabledUnits,
        );
      });

      slider.addEventListener('change', () => {
        if (locked) return;
        const val = Number(slider.value);
        if (!Number.isFinite(val)) return;
        const clamped = Math.max(
          TIER_START_ECO_SCALE_MIN,
          Math.min(TIER_START_ECO_SCALE_MAX, val),
        );
        this.updateConfig({
          tierStart: { tier: activeTierStart.tier, ecoScale: clamped },
        });
      });

      scaleRow.append(
        el('label', {
          className: 'tier-start-scale-title',
          text: 'Economy Scale',
          attrs: { for: 'tier-start-eco-scale' },
        }),
        slider,
        scaleLabel,
      );

      bar.append(scaleRow, previewEl);
      if (enabledUnits.some(id => factionCommanders.has(id))) {
        bar.append(el('p', {
          className: 'field-hint',
          text: 'The preview shows stock factions. Extra factions start with their own factories and builders. Reactor and storage counts vary by faction.',
        }));
      }

      if (activeTierStart.tier === 't3' && !readiness.hasAllCustomT3) {
        const t3HintRow = el('div', { className: 'tier-start-t3-hint-row' });
        t3HintRow.append(
          el('span', {
            className: 'tier-start-t3-hint',
            text: readiness.hasAnyCustomT3
              ? 'Each faction supplies its own economy buildings for any missing T3 roles.'
              : 'Using each faction’s economy buildings. Enable Custom T3 Eco for T3 Mex, Fusion & Nano Spire.',
          }),
        );
        if (canEdit) {
          const enableT3Btn = el('button', {
            className: 'btn btn-secondary btn-xs tier-start-enable-t3-btn',
            text: 'Enable Custom T3 Eco',
            attrs: {
              type: 'button',
              ...(locked ? { disabled: '', title: lockTitle } : {}),
            },
          });
          enableT3Btn.addEventListener('click', () => {
            if (locked) return;
            this.updateConfig({
              enabledCustomUnits: mergeUnitsForTierEnable([...this.desiredUnits(custom)], 't3'),
            });
          });
          t3HintRow.append(enableT3Btn);
        }
        bar.append(t3HintRow);
      }
    }

    return bar;
  }

  private openCustomUnitsModal(): void {
    if (this.customUnitsModalOpen || !this.latestState?.customLobby) return;
    this.customUnitsModalOpen = true;

    const overlay = el('div', {
      className: 'custom-units-modal-overlay',
      attrs: {
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': 'custom-units-modal-title',
      },
    });
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        this.closeCustomUnitsModal();
      }
    });

    this.customUnitsModalKeyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault?.();
        this.closeCustomUnitsModal();
      }
    };
    document.addEventListener?.('keydown', this.customUnitsModalKeyHandler);

    this.customUnitsModalEl = overlay;
    document.body?.append(overlay);
    this.renderCustomUnitsModal();
    const searchEl =
      overlay.querySelector?.<HTMLInputElement>('.cu-modal-search');
    searchEl?.focus?.();
  }

  private closeCustomUnitsModal(): void {
    this.customUnitsModalOpen = false;
    if (this.customUnitsModalKeyHandler) {
      document.removeEventListener?.(
        'keydown',
        this.customUnitsModalKeyHandler,
      );
      this.customUnitsModalKeyHandler = null;
    }
    if (this.customUnitsModalEl) {
      this.customUnitsModalEl.remove?.();
      this.customUnitsModalEl = null;
    }
  }

  private renderCustomUnitsModal(): void {
    const overlay = this.customUnitsModalEl;
    if (!this.customUnitsModalOpen || !overlay || !this.latestState?.customLobby) {
      return;
    }

    const custom = this.latestState.customLobby;
    const canEdit = this.latestCanEdit;
    const locked = !canEdit || isMatchStatusActive(this.latestState.matchStatus);
    const allUnits = this.getAllCustomUnits().filter(u => !factionCommanders.has(u.id));
    const enabledSet = this.desiredUnits(custom);
    for (const commander of factionCommanders) enabledSet.delete(commander);

    const prevBody = overlay.querySelector?.<HTMLElement>(
      '.custom-units-modal-body',
    );
    const prevScrollTop = prevBody?.scrollTop ?? 0;

    const prevSearch = overlay.querySelector?.<HTMLInputElement>(
      '.cu-modal-search',
    );
    const hadSearchFocus = Boolean(
      prevSearch &&
        typeof document !== 'undefined' &&
        document.activeElement === prevSearch,
    );
    const prevCursor = hadSearchFocus ? (prevSearch?.selectionStart ?? null) : null;

    const categoryCounts = new Map<CustomUnitCategory, number>();
    let enabledInCatalogCount = 0;
    for (const unit of allUnits) {
      if (enabledSet.has(unit.id)) {
        enabledInCatalogCount += 1;
      }
      const cat = resolveCustomUnitCategory(unit);
      categoryCounts.set(cat, (categoryCounts.get(cat) ?? 0) + 1);
    }

    const groups = deriveCustomUnitGroups(allUnits, enabledSet);
    if (
      this.customUnitsGroupFilter !== null &&
      !groups.some((g) => g.name === this.customUnitsGroupFilter)
    ) {
      this.customUnitsGroupFilter = null;
    }

    if (
      this.customUnitsCategoryFilter !== 'all' &&
      this.customUnitsCategoryFilter !== 'enabled' &&
      (categoryCounts.get(this.customUnitsCategoryFilter) ?? 0) === 0
    ) {
      this.customUnitsCategoryFilter = 'all';
    }

    const modal = el('div', { className: 'panel custom-units-modal' });

    // Header
    const lockTitle = !canEdit
      ? 'Only the host or an editor can enable or disable custom units'
      : 'Custom units are locked while a match is active';

    const enableAllBtn = el('button', {
      className: 'btn btn-secondary btn-sm cu-enable-all-btn',
      text: 'Enable All',
      attrs: {
        type: 'button',
        ...(locked ||
        allUnits.length === 0 ||
        enabledInCatalogCount === allUnits.length
          ? { disabled: '', ...(locked ? { title: lockTitle } : {}) }
          : {}),
      },
    });
    enableAllBtn.addEventListener('click', () => {
      if (locked || allUnits.length === 0) return;
      this.emitCustomUnitsUpdate(allUnits.map((u) => u.id));
    });

    const clearAllBtn = el('button', {
      className: 'btn btn-ghost btn-sm cu-clear-all-btn',
      text: 'Clear All',
      attrs: {
        type: 'button',
        ...(locked || enabledSet.size === 0
          ? { disabled: '', ...(locked ? { title: lockTitle } : {}) }
          : {}),
      },
    });
    clearAllBtn.addEventListener('click', () => {
      if (locked) return;
      this.emitCustomUnitsUpdate([]);
    });

    const closeXBtn = el('button', {
      className: 'btn btn-ghost btn-sm cu-modal-close-btn',
      text: '×',
      attrs: {
        type: 'button',
        'aria-label': 'Close Custom Units',
      },
    });
    closeXBtn.addEventListener('click', () => this.closeCustomUnitsModal());

    const header = el(
      'div',
      { className: 'custom-units-modal-header' },
      el(
        'div',
        { className: 'cu-modal-title-group' },
        el('h3', {
          className: 'panel-title cu-modal-title',
          text: 'Custom Units',
          attrs: { id: 'custom-units-modal-title' },
        }),
        el('span', {
          className: `cu-enabled-pill ${enabledInCatalogCount > 0 ? 'is-active' : ''}`,
          text: `${enabledInCatalogCount} / ${allUnits.length} enabled`,
        }),
      ),
      el(
        'div',
        { className: 'cu-modal-header-actions' },
        enableAllBtn,
        clearAllBtn,
        closeXBtn,
      ),
    );

    // Filter Bar
    const modalBody = el('div', { className: 'custom-units-modal-body' });

    const searchInput = el('input', {
      className: 'input input-sm cu-modal-search',
      attrs: {
        type: 'search',
        placeholder: 'Search units & buildings…',
        'aria-label': 'Search custom units and buildings',
      },
    });
    searchInput.value = this.customUnitsSearch;
    searchInput.addEventListener('input', () => {
      this.customUnitsSearch = searchInput.value;
      this.renderCustomUnitsModalBody(
        modalBody,
        custom,
        allUnits,
        enabledSet,
        locked,
      );
    });

    const tabs = el('div', {
      className: 'cu-filter-tabs',
      attrs: { role: 'tablist', 'aria-label': 'Custom unit categories' },
    });

    const addFilterTab = (
      id: 'all' | 'enabled' | CustomUnitCategory,
      label: string,
    ) => {
      const isSelected = this.customUnitsCategoryFilter === id;
      const tab = el('button', {
        className: `preview-filter-chip cu-filter-tab ${isSelected ? 'is-active' : ''}`,
        text: label,
        attrs: {
          type: 'button',
          role: 'tab',
          'aria-selected': String(isSelected),
        },
      });
      tab.addEventListener('click', () => {
        this.customUnitsCategoryFilter = id;
        this.renderCustomUnitsModal();
      });
      tabs.append(tab);
    };

    addFilterTab('all', 'All');
    addFilterTab('enabled', `Enabled (${enabledInCatalogCount})`);
    for (const cat of CUSTOM_UNIT_CATEGORIES) {
      if ((categoryCounts.get(cat.id) ?? 0) > 0) {
        addFilterTab(cat.id, cat.label);
      }
    }

    let groupsStrip: HTMLElement | null = null;
    if (groups.length > 0) {
      groupsStrip = this.renderModalGroupsStrip(
        groups,
        custom,
        locked,
        lockTitle,
      );
    }

    const filtersBar = el(
      'div',
      { className: 'custom-units-modal-filters' },
      groupsStrip,
      searchInput,
      tabs,
    );

    this.renderCustomUnitsModalBody(
      modalBody,
      custom,
      allUnits,
      enabledSet,
      locked,
    );

    // Footer
    const doneBtn = el('button', {
      className: 'btn btn-primary btn-sm cu-modal-done-btn',
      text: 'Done',
      attrs: { type: 'button' },
    });
    doneBtn.addEventListener('click', () => this.closeCustomUnitsModal());

    const footer = el(
      'div',
      { className: 'custom-units-modal-footer' },
      el('p', {
        className: 'cu-modal-footer-note',
        text: 'Toggle a group on, then tweak individual units below — selections & tuning save inside Server Presets.',
      }),
      doneBtn,
    );

    modal.append(header, filtersBar, modalBody, footer);
    clearChildren(overlay);
    overlay.append(modal);

    if (prevScrollTop > 0) {
      modalBody.scrollTop = prevScrollTop;
    }

    if (hadSearchFocus) {
      searchInput.focus?.();
      if (prevCursor !== null) {
        searchInput.setSelectionRange?.(prevCursor, prevCursor);
      }
    }
  }

  private renderModalGroupsStrip(
    groups: readonly CustomUnitGroupSummary[],
    custom: CustomLobbyConfig,
    locked: boolean,
    lockTitle: string,
  ): HTMLElement {
    const strip = el('div', {
      className: 'cu-groups-strip',
      attrs: {
        role: 'group',
        'aria-label': 'Toggle custom unit groups',
      },
    });

    strip.append(
      el('span', {
        className: 'cu-groups-strip-label',
        text: 'Groups',
      }),
    );

    const pills = el('div', { className: 'cu-groups-pills' });
    for (const group of groups) {
      const pressed =
        group.state === 'on'
          ? 'true'
          : group.state === 'partial'
            ? 'mixed'
            : 'false';
      const isFiltered = this.customUnitsGroupFilter === group.name;

      const toggleTitle = locked
        ? lockTitle
        : group.state === 'on'
          ? `Disable all ${group.totalCount} units in ${group.name}`
          : group.state === 'partial'
            ? `Enable remaining ${group.totalCount - group.enabledCount} units in ${group.name} (${group.enabledCount}/${group.totalCount} active)`
            : `Enable all ${group.totalCount} units in ${group.name}`;

      const toggleBtn = el(
        'button',
        {
          className: 'cu-group-toggle',
          attrs: {
            type: 'button',
            'aria-pressed': pressed,
            'data-unit-group': group.name,
            title: toggleTitle,
            ...(locked ? { disabled: '' } : {}),
          },
        },
        el('span', { className: 'cu-group-btn-label', text: group.name }),
        el('span', {
          className: 'cu-group-btn-count',
          text: `${group.enabledCount}/${group.totalCount}`,
        }),
      );
      toggleBtn.addEventListener('click', () => {
        if (locked) return;
        const nextIds = toggleCustomUnitGroup(this.desiredUnits(custom), group.unitIds);
        this.emitCustomUnitsUpdate(nextIds);
      });

      const filterBtn = el('button', {
        className: 'cu-group-filter-btn',
        text: isFiltered ? 'Showing' : 'Filter',
        attrs: {
          type: 'button',
          'aria-pressed': String(isFiltered),
          'aria-label': isFiltered
            ? `Clear ${group.name} filter`
            : `Filter list to ${group.name}`,
          title: isFiltered
            ? `Show all groups`
            : `Filter unit list to ${group.name} to tweak individual units`,
          'data-filter-group': group.name,
        },
      });
      filterBtn.addEventListener('click', () => {
        this.customUnitsGroupFilter = isFiltered ? null : group.name;
        this.renderCustomUnitsModal();
      });

      pills.append(
        el(
          'div',
          {
            className: `cu-group-pill ${isFiltered ? 'is-filtered' : ''}`.trim(),
          },
          toggleBtn,
          filterBtn,
        ),
      );
    }

    strip.append(pills);
    return strip;
  }

  private renderCustomUnitsModalBody(
    modalBody: HTMLElement,
    custom: CustomLobbyConfig,
    allUnits: BarMutatorUnitSummary[],
    enabledSet: Set<string>,
    locked: boolean,
  ): void {
    clearChildren(modalBody);

    const terms = this.customUnitsSearch
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    const grouped = new Map<CustomUnitCategory, BarMutatorUnitSummary[]>();
    for (const cat of CUSTOM_UNIT_CATEGORIES) {
      grouped.set(cat.id, []);
    }

    let matchCount = 0;
    for (const unit of allUnits) {
      const cat = resolveCustomUnitCategory(unit);
      if (
        this.customUnitsGroupFilter !== null &&
        (unit.group?.trim() ?? '') !== this.customUnitsGroupFilter
      ) {
        continue;
      }
      if (
        this.customUnitsCategoryFilter === 'enabled' &&
        !enabledSet.has(unit.id)
      ) {
        continue;
      }
      if (
        this.customUnitsCategoryFilter !== 'all' &&
        this.customUnitsCategoryFilter !== 'enabled' &&
        cat !== this.customUnitsCategoryFilter
      ) {
        continue;
      }
      if (terms.length > 0) {
        const catLabel = CUSTOM_UNIT_CATEGORY_LABELS.get(cat) ?? cat;
        const searchable =
          `${unit.name} ${unit.description} ${unit.kind} ${cat} ${catLabel} ${unit.author ?? ''} ${unit.group ?? ''} ${(unit.tags ?? []).join(' ')}`.toLowerCase();
        if (!terms.every((t) => searchable.includes(t))) {
          continue;
        }
      }
      grouped.get(cat)?.push(unit);
      matchCount += 1;
    }

    if (matchCount === 0) {
      modalBody.append(
        el('p', {
          className: 'empty-note',
          text:
            this.customUnitsCategoryFilter === 'enabled' &&
            terms.length === 0
              ? 'No custom units are currently enabled.'
              : 'No custom units match the current filter.',
        }),
      );
      return;
    }

    for (const cat of CUSTOM_UNIT_CATEGORIES) {
      const catUnits = grouped.get(cat.id) ?? [];
      if (catUnits.length === 0) continue;

      const section = el('section', { className: 'cu-category-section' });
      section.append(
        el(
          'h4',
          { className: 'cu-category-heading' },
          el('span', { text: cat.label }),
          el('span', {
            className: 'cu-category-count',
            text: String(catUnits.length),
          }),
        ),
      );

      const grid = el('div', { className: 'cu-unit-grid' });
      for (const unit of catUnits) {
        grid.append(
          this.renderModalUnitCard(unit, custom, enabledSet, locked),
        );
      }
      section.append(grid);
      modalBody.append(section);
    }
  }

  private renderModalUnitCard(
    unit: BarMutatorUnitSummary,
    custom: CustomLobbyConfig,
    enabledSet: Set<string>,
    locked: boolean,
  ): HTMLElement {
    const isBuilding = unit.kind === 'building';
    const isUnitEnabled = enabledSet.has(unit.id);
    // Siege supports custom rosters but only accepts settings in its rules catalog.
    const unitOptions = custom.gameMode === 'scav' ? [] : unit.options ?? [];
    const modifiedOptCount = this.countModifiedUnitOptions(
      unit.id,
      unitOptions,
      custom.modOptions,
    );
    const isExpanded = this.expandedUnitOptions.has(unit.id);

    const card = el('div', {
      className: `cu-unit-card ${isUnitEnabled ? 'is-enabled' : 'is-disabled'}`,
    });

    const checkboxId = `mutator-unit-toggle-${unit.id}`;
    const checkbox = el('input', {
      className: 'mutator-unit-checkbox',
      attrs: {
        id: checkboxId,
        type: 'checkbox',
        'aria-label': `Enable ${unit.name}`,
        ...(isUnitEnabled ? { checked: '' } : {}),
        ...(locked ? { disabled: '' } : {}),
      },
    });
    checkbox.checked = isUnitEnabled;
    checkbox.addEventListener('change', () => {
      if (locked) return;
      const nextSet = this.desiredUnits(custom);
      if (checkbox.checked) {
        nextSet.add(unit.id);
      } else {
        nextSet.delete(unit.id);
      }
      this.emitCustomUnitsUpdate(Array.from(nextSet));
    });

    const label = el(
      'label',
      {
        className: 'cu-unit-title-label',
        attrs: { for: checkboxId },
      },
      el('span', {
        className: `mutator-kind-tag ${isBuilding ? 'is-building' : 'is-unit'}`,
        text: isBuilding ? 'Building' : 'Unit',
      }),
      el('span', { className: 'mutator-unit-name', text: unit.name }),
    );

    const topRow = el(
      'div',
      { className: 'cu-unit-card-top' },
      checkbox,
      label,
    );

    if (unitOptions.length > 0) {
      const optsBtn = el(
        'button',
        {
          className: `mutator-unit-options-btn ${isExpanded ? 'is-open' : ''}`,
          attrs: {
            type: 'button',
            'aria-expanded': String(isExpanded),
            'aria-label': `Options for ${unit.name}`,
          },
        },
        el('span', {
          text: `Options ${isExpanded ? '▴' : '▾'}`,
        }),
        modifiedOptCount > 0
          ? el('span', {
              className: 'mutator-unit-mod-badge',
              text: String(modifiedOptCount),
            })
          : null,
      );
      optsBtn.addEventListener('click', () => {
        if (this.expandedUnitOptions.has(unit.id)) {
          this.expandedUnitOptions.delete(unit.id);
        } else {
          this.expandedUnitOptions.add(unit.id);
        }
        this.renderCustomUnitsModal();
      });
      topRow.append(optsBtn);
    }

    card.append(topRow);

    if (unit.description || unit.author) {
      const descWrap = el('p', {
        className: 'cu-unit-desc',
        text: unit.description || '',
      });
      if (unit.author) {
        descWrap.append(
          el('span', {
            className: 'cu-unit-author',
            text: unit.description ? ` · by ${unit.author}` : `by ${unit.author}`,
          }),
        );
      }
      card.append(descWrap);
    }

    if (isExpanded && unitOptions.length > 0) {
      const optDisabled = locked || !isUnitEnabled;
      const drawer = el('div', {
        className: `mutator-unit-options-drawer ${!isUnitEnabled ? 'is-disabled' : ''}`,
      });
      if (!isUnitEnabled) {
        drawer.append(
          el('p', {
            className: 'mutator-unit-disabled-hint',
            text: 'Enable unit to customize',
          }),
        );
      }
      for (const opt of unitOptions) {
        drawer.append(
          this.renderUnitOptionControl(
            unit,
            opt,
            custom.modOptions,
            optDisabled,
          ),
        );
      }
      card.append(drawer);
    }

    return card;
  }

  private buildFilterBar(modifiedCount: number, locked: boolean): HTMLElement {
    const bar = el('div', { className: 'modoptions-filter-bar' });

    const searchInput = el('input', {
      className: 'input input-sm modoptions-search',
      attrs: {
        type: 'search',
        placeholder: 'Search all ModOptions (name, key, description)…',
        'aria-label': 'Search ModOptions',
      },
    });
    searchInput.value = this.searchQuery;
    searchInput.addEventListener('input', () => {
      this.searchQuery = searchInput.value;
      const cursor = searchInput.selectionStart;
      if (this.latestState) {
        this.render(this.latestState, this.latestCanEdit);
        const restored = this.root.querySelector<HTMLInputElement>(
          '.modoptions-search',
        );
        if (restored) {
          restored.focus();
          if (cursor !== null) {
            restored.setSelectionRange(cursor, cursor);
          }
        }
      }
    });

    const modifiedPill = el('button', {
      className: `preview-filter-chip ${this.modifiedOnly ? 'is-active' : ''}`,
      text: `Modified Only (${modifiedCount})`,
      attrs: { type: 'button', 'aria-pressed': String(this.modifiedOnly) },
    });
    modifiedPill.addEventListener('click', () => {
      this.modifiedOnly = !this.modifiedOnly;
      if (this.latestState) this.render(this.latestState, this.latestCanEdit);
    });

    const hiddenPill = el('button', {
      className: `preview-filter-chip ${this.showHidden ? 'is-active' : ''}`,
      text: 'Show Hidden',
      attrs: { type: 'button', 'aria-pressed': String(this.showHidden) },
    });
    hiddenPill.addEventListener('click', () => {
      this.showHidden = !this.showHidden;
      if (this.latestState) this.render(this.latestState, this.latestCanEdit);
    });

    bar.append(searchInput, modifiedPill, hiddenPill);

    if (!locked) {
      const resetAllBtn = el('button', {
        className: 'btn btn-ghost btn-xs',
        text: 'Reset All',
        attrs: {
          type: 'button',
          ...(modifiedCount === 0 ? { disabled: '' } : {}),
        },
      });
      resetAllBtn.addEventListener('click', () => {
        this.props.onSetModOptions({
          updates: {},
          replaceAll: true,
          presetName: null,
        });
      });
      bar.append(resetAllBtn);
    }

    return bar;
  }

  private buildCatalogTabsAndGrid(
    custom: CustomLobbyConfig,
    locked: boolean,
  ): HTMLElement {
    const container = el('div', { className: 'modoptions-browser' });
    const sections = this.catalog
      ? this.getVisibleSections(this.catalog.sections)
      : [];

    const hasSearchOrModifiedFilter =
      this.searchQuery.trim().length > 0 || this.modifiedOnly;

    const resolvedActiveKey =
      this.activeSectionKey === TWEAKS_TAB_KEY ||
      sections.some((s) => s.key === this.activeSectionKey)
        ? this.activeSectionKey
        : sections[0]?.key ?? TWEAKS_TAB_KEY;

    // Section tabs
    const tabsRow = el('div', {
      className: 'modoptions-tabs',
      attrs: { role: 'tablist', 'aria-label': 'ModOption sections' },
    });

    for (const sec of sections) {
      const isSelected =
        !hasSearchOrModifiedFilter && resolvedActiveKey === sec.key;
      const tab = el('button', {
        className: `modoptions-tab ${isSelected ? 'is-active' : ''}`,
        text: sec.name || sec.key,
        attrs: {
          type: 'button',
          role: 'tab',
          'aria-selected': String(isSelected),
          title: sec.desc || sec.name,
        },
      });
      tab.addEventListener('click', () => {
        this.activeSectionKey = sec.key;
        this.searchQuery = '';
        this.modifiedOnly = false;
        if (this.latestState) this.render(this.latestState, this.latestCanEdit);
      });
      tabsRow.append(tab);
    }

    const tweakCount =
      getTweakSlots(custom.modOptions, 'tweakdefs').length +
      getTweakSlots(custom.modOptions, 'tweakunits').length;
    const isTweaksTab =
      !hasSearchOrModifiedFilter && resolvedActiveKey === TWEAKS_TAB_KEY;
    const tweaksTab = el('button', {
      className: `modoptions-tab modoptions-tab-tweaks ${isTweaksTab ? 'is-active' : ''}`,
      text: tweakCount > 0 ? `Tweaks (Lua) (${tweakCount})` : 'Tweaks (Lua)',
      attrs: {
        type: 'button',
        role: 'tab',
        'aria-selected': String(isTweaksTab),
      },
    });
    tweaksTab.addEventListener('click', () => {
      this.activeSectionKey = TWEAKS_TAB_KEY;
      this.searchQuery = '';
      this.modifiedOnly = false;
      if (this.latestState) this.render(this.latestState, this.latestCanEdit);
    });
    tabsRow.append(tweaksTab);
    container.append(tabsRow);

    const scrollViewport = el('div', { className: 'modopt-scroll-viewport' });

    if (isTweaksTab) {
      scrollViewport.append(this.buildTweaksLuaTab(custom, locked));
      container.append(scrollViewport);
      return container;
    }

    const allOptions = (this.catalog?.options ?? []).filter(
      (o) => !isCustomUnitModOptionKey(o.key),
    );
    const effectiveValues = getEffectiveModOptionValues(
      allOptions,
      custom.modOptions,
    );
    const lockedKeys = computeLockedModOptionKeys(allOptions, effectiveValues);

    const visibleSectionKeys = new Set(sections.map((s) => s.key));
    let filtered = filterModOptions(
      allOptions,
      this.searchQuery,
      this.modifiedOnly,
      custom.modOptions,
      this.showHidden,
    );

    if (!hasSearchOrModifiedFilter) {
      const targetSec = resolvedActiveKey || sections[0]?.key || '';
      filtered = filtered.filter((o) => o.section === targetSec);
    } else {
      filtered = filtered.filter(
        (o) => this.showHidden || visibleSectionKeys.has(o.section),
      );
    }

    if (filtered.length === 0) {
      scrollViewport.append(
        el('p', {
          className: 'empty-note',
          text: this.modifiedOnly
            ? 'No ModOptions have been modified from defaults.'
            : 'No matching ModOptions in this view.',
        }),
      );
      container.append(scrollViewport);
      return container;
    }

    const grid = el('div', { className: 'modoptions-grid' });
    for (const opt of filtered) {
      grid.append(
        this.buildOptionControl(
          opt,
          effectiveValues[opt.key] ?? normalizeModOptionDefault(opt),
          isModOptionModified(opt, custom.modOptions),
          lockedKeys.has(opt.key),
          locked,
        ),
      );
    }
    scrollViewport.append(grid);
    container.append(scrollViewport);
    return container;
  }

  private buildOptionControl(
    opt: ModOptionSchema,
    value: string,
    modified: boolean,
    lockedByRule: boolean,
    hostLocked: boolean,
  ): HTMLElement {
    if (opt.type === 'separator') {
      return el('div', { className: 'modopt-separator' },
        opt.name ? el('span', { text: opt.name }) : null,
      );
    }
    if (opt.type === 'subheader') {
      return el('div', { className: 'modopt-subheader' },
        el('strong', { text: opt.name }),
        opt.desc ? el('span', { className: 'field-hint', text: opt.desc }) : null,
      );
    }
    if (opt.type === 'link') {
      return el('div', { className: 'modopt-card modopt-link-card' },
        el('strong', { className: 'modopt-name', text: opt.name }),
        opt.desc ? el('p', { className: 'modopt-desc', text: opt.desc }) : null,
      );
    }

    const disabled = hostLocked || lockedByRule;
    const defVal = normalizeModOptionDefault(opt);
    const card = el('div', {
      className: `modopt-card ${modified ? 'is-modified' : ''} ${lockedByRule ? 'is-locked-option' : ''}`,
    });

    const titleRow = el('div', { className: 'modopt-title-row' },
      el('label', {
        className: 'modopt-name',
        text: opt.name,
        attrs: { for: `modopt-${opt.key}` },
      }),
      modified
        ? el('span', { className: 'modopt-badge', text: 'Modified' })
        : null,
      lockedByRule
        ? el('span', { className: 'modopt-badge is-locked', text: 'Locked' })
        : null,
    );

    if (modified && !hostLocked && !lockedByRule) {
      const resetBtn = el('button', {
        className: 'btn btn-ghost btn-xs modopt-reset-btn',
        text: 'Reset',
        attrs: { type: 'button', title: `Reset ${opt.name} to default (${defVal})` },
      });
      resetBtn.addEventListener('click', () => {
        this.props.onSetModOptions({ updates: { [opt.key]: null } });
      });
      titleRow.append(resetBtn);
    }

    card.append(titleRow);

    if (opt.type === 'bool') {
      const checked = isModOptionBoolTrue(value);
      const toggleWrap = el('label', { className: 'modopt-bool-wrap' });
      const checkbox = el('input', {
        className: 'modopt-checkbox',
        attrs: {
          id: `modopt-${opt.key}`,
          type: 'checkbox',
          ...(checked ? { checked: '' } : {}),
          ...(disabled ? { disabled: '' } : {}),
        },
      });
      checkbox.addEventListener('change', () => {
        const nextVal = checkbox.checked ? '1' : '0';
        this.props.onSetModOptions({
          updates: { [opt.key]: nextVal === defVal ? null : nextVal },
        });
      });
      toggleWrap.append(
        checkbox,
        el('span', {
          className: 'modopt-bool-label',
          text: checked ? 'Enabled' : 'Disabled',
        }),
      );
      card.append(toggleWrap);
    } else if (opt.type === 'list') {
      const select = el('select', {
        className: 'input input-sm',
        attrs: {
          id: `modopt-${opt.key}`,
          ...(disabled ? { disabled: '' } : {}),
        },
      });
      for (const item of opt.items ?? []) {
        const o = el('option', {
          text: item.name,
          attrs: { value: item.key },
        });
        if (item.key === value) {
          o.selected = true;
        }
        select.append(o);
      }
      select.addEventListener('change', () => {
        const nextVal = select.value;
        this.props.onSetModOptions({
          updates: { [opt.key]: nextVal === defVal ? null : nextVal },
        });
      });
      card.append(select);
      const activeItem = opt.items?.find((i) => i.key === value);
      if (activeItem?.desc) {
        card.append(
          el('span', { className: 'modopt-choice-desc', text: activeItem.desc }),
        );
      }
    } else if (opt.type === 'number') {
      const min = opt.min ?? 0;
      const max = opt.max ?? 100;
      const step = opt.step ?? 1;
      const numVal = Number.isFinite(Number(value)) ? Number(value) : min;

      const controlRow = el('div', { className: 'modopt-number-row' });
      const range = el('input', {
        className: 'modopt-range',
        attrs: {
          type: 'range',
          min: String(min),
          max: String(max),
          step: String(step),
          value: String(numVal),
          'aria-label': `${opt.name} slider`,
          ...(disabled ? { disabled: '' } : {}),
        },
      });
      const numInput = el('input', {
        className: 'input input-sm modopt-number-input',
        attrs: {
          id: `modopt-${opt.key}`,
          type: 'number',
          min: String(min),
          max: String(max),
          step: String(step),
          value: String(numVal),
          ...(disabled ? { disabled: '' } : {}),
        },
      });

      range.addEventListener('input', () => {
        numInput.value = range.value;
        this.scheduleOptionUpdate(
          opt.key,
          range.value === defVal ? null : range.value,
          180,
        );
      });
      numInput.addEventListener('input', () => {
        range.value = numInput.value;
        this.scheduleOptionUpdate(
          opt.key,
          numInput.value === defVal ? null : numInput.value,
          250,
        );
      });

      controlRow.append(range, numInput);
      card.append(controlRow);
    } else {
      const textInput = el('input', {
        className: 'input input-sm',
        attrs: {
          id: `modopt-${opt.key}`,
          type: 'text',
          ...(opt.hint ? { placeholder: opt.hint } : {}),
          ...(opt.maxlen ? { maxlength: String(opt.maxlen) } : {}),
          ...(disabled ? { disabled: '' } : {}),
        },
      });
      textInput.value = value;
      textInput.addEventListener('input', () => {
        this.scheduleOptionUpdate(
          opt.key,
          textInput.value === defVal ? null : textInput.value,
          260,
        );
      });
      card.append(textInput);
    }

    if (opt.desc) {
      card.append(el('p', { className: 'modopt-desc', text: opt.desc }));
    }
    return card;
  }

  private buildTweaksLuaTab(
    custom: CustomLobbyConfig,
    locked: boolean,
  ): HTMLElement {
    const wrap = el('div', { className: 'tweaks-lua-wrap' });

    const existingDefs = getTweakSlots(custom.modOptions, 'tweakdefs');
    const existingUnits = getTweakSlots(custom.modOptions, 'tweakunits');

    const toolbar = el('div', { className: 'tweaks-toolbar' },
      el('p', {
        className: 'field-hint',
        text: 'Write human-readable BAR Lua tweaks below — automatically base64-encoded into tweakdefs/tweakunits ModOptions.',
      }),
    );

    if (!locked) {
      const addDefBtn = el('button', {
        className: 'btn btn-secondary btn-sm',
        text: '+ Add TweakDef Slot',
        attrs: { type: 'button' },
      });
      addDefBtn.addEventListener('click', () => {
        const merged = { ...custom.modOptions };
        for (const d of this.draftTweakKeys) merged[d.key] = 'draft';
        const nextKey = getNextAvailableTweakKey(merged, 'tweakdefs');
        if (!nextKey) return;
        this.draftTweakKeys.push({
          key: nextKey,
          lua: '{\n  -- Example unitDef tweak\n}',
        });
        if (this.latestState) this.render(this.latestState, this.latestCanEdit);
      });

      const addUnitBtn = el('button', {
        className: 'btn btn-secondary btn-sm',
        text: '+ Add TweakUnit Slot',
        attrs: { type: 'button' },
      });
      addUnitBtn.addEventListener('click', () => {
        const merged = { ...custom.modOptions };
        for (const d of this.draftTweakKeys) merged[d.key] = 'draft';
        const nextKey = getNextAvailableTweakKey(merged, 'tweakunits');
        if (!nextKey) return;
        this.draftTweakKeys.push({
          key: nextKey,
          lua: '{\n  -- Example unit tweak\n}',
        });
        if (this.latestState) this.render(this.latestState, this.latestCanEdit);
      });

      toolbar.append(
        el('div', { className: 'tweaks-add-actions' }, addDefBtn, addUnitBtn),
      );
    }

    wrap.append(toolbar);

    const activeKeys = new Set([
      ...existingDefs.map((s) => s.key),
      ...existingUnits.map((s) => s.key),
    ]);
    this.draftTweakKeys = this.draftTweakKeys.filter(
      (d) => !activeKeys.has(d.key),
    );

    const slots: Array<{ key: string; lua: string; isDraft: boolean }> = [
      ...existingDefs.map((s) => ({
        key: s.key,
        lua: s.decoded,
        isDraft: false,
      })),
      ...existingUnits.map((s) => ({
        key: s.key,
        lua: s.decoded,
        isDraft: false,
      })),
      ...this.draftTweakKeys.map((d) => ({
        key: d.key,
        lua: d.lua,
        isDraft: true,
      })),
    ];

    if (slots.length === 0) {
      wrap.append(
        el('p', {
          className: 'empty-note',
          text: 'No tweakdefs or tweakunits configured.',
        }),
      );
      return wrap;
    }

    for (const slot of slots) {
      const card = el('div', { className: 'tweak-slot-card' });
      const textarea = el('textarea', {
        className: 'input input-mono tweak-lua-editor',
        attrs: {
          rows: '7',
          spellcheck: 'false',
          'aria-label': `Lua code for ${slot.key}`,
          ...(locked ? { readonly: '' } : {}),
        },
      });
      textarea.value = slot.lua;

      const header = el('div', { className: 'tweak-slot-header' },
        el('strong', { className: 'tweak-slot-key', text: slot.key }),
        slot.isDraft
          ? el('span', { className: 'modopt-badge', text: 'Unsaved Draft' })
          : el('span', { className: 'meta-chip', text: 'Active (Base64)' }),
      );

      if (!locked) {
        const applyBtn = el('button', {
          className: 'btn btn-primary btn-xs',
          text: 'Apply Lua',
          attrs: { type: 'button' },
        });
        applyBtn.addEventListener('click', () => {
          const code = textarea.value;
          if (!code.trim()) {
            this.draftTweakKeys = this.draftTweakKeys.filter(
              (d) => d.key !== slot.key,
            );
            this.props.onSetModOptions({ updates: { [slot.key]: null } });
            return;
          }
          const encoded = encodeTweakBase64(code);
          this.draftTweakKeys = this.draftTweakKeys.filter(
            (d) => d.key !== slot.key,
          );
          this.props.onSetModOptions({ updates: { [slot.key]: encoded } });
        });

        const removeBtn = el('button', {
          className: 'btn btn-ghost btn-xs',
          text: 'Remove',
          attrs: { type: 'button' },
        });
        removeBtn.addEventListener('click', () => {
          this.draftTweakKeys = this.draftTweakKeys.filter(
            (d) => d.key !== slot.key,
          );
          if (!slot.isDraft) {
            this.props.onSetModOptions({ updates: { [slot.key]: null } });
          } else if (this.latestState) {
            this.render(this.latestState, this.latestCanEdit);
          }
        });

        header.append(
          el('div', { className: 'tweak-slot-actions' }, applyBtn, removeBtn),
        );
      }

      card.append(header, textarea);
      wrap.append(card);
    }

    return wrap;
  }
}
