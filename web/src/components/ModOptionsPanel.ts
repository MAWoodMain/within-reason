import {
  normalizeSiegeOptions,
  TIER_START_ECO_SCALE_DEFAULT,
  TIER_START_ECO_SCALE_MAX,
  TIER_START_ECO_SCALE_MIN,
  TIER_START_ECO_SCALE_STEP,
  type BarModOptionsCatalog,
  type BarMutatorCatalogEntry,
  type BarMutatorUnitSummary,
  type CustomLobbyConfig,
  type LobbyPreset,
  type ModOptionSchema,
  type ModOptionSection,
  type RoomState,
  type TierStartTier,
} from '@within-reason/shared';
import {
  computeLockedModOptionKeys,
  countModifiedModOptions,
  encodeTweakBase64,
  filterModOptions,
  formatTierStartEcoScaleLabel,
  formatTierStartPreview,
  getEffectiveModOptionValues,
  getNextAvailableTweakKey,
  getTierStartReadiness,
  getTweakSlots,
  isCustomUnitModOptionKey,
  isArmsRaceRoom,
  isGlasswakeRoom,
  isRtdRoom,
  isModOptionBoolTrue,
  isModOptionModified,
  isMobaRoom,
  isSiegeRoom,
  isTdRoom,
  mergeUnitsForTierEnable,
  normalizeModOptionDefault,
  sortModOptionSections,
} from '../customLobbyLogic.js';
import { clearChildren, el } from '../dom.js';
import { captureFocus, restoreFocus } from '../features/lobby/focusGuard.js';
import { wireTablistKeyboard } from '../features/lobby/tablist.js';
import { isMatchStatusActive } from '../rosterLogic.js';
import { renderSiegeOptions } from './SiegeOptions.js';
import { rtdSettings } from './ReverseTdPanel.js';
import { lastTollSettings } from './LastTollPanel.js';
import { armsRaceBriefing } from './ArmsRacePanel.js';
import { glasswakeSettings } from './GlasswakePanel.js';
import { ScavConfigurator } from './ScavConfigurator.js';
import './mod-options.css';
import type { ModOptionsPanelProps } from '../features/lobby/settings/actions.js';
import { CustomUnitsPanel, factionCommanders } from '../features/lobby/settings/CustomUnitsPanel.js';
import { MobaSettings } from '../features/lobby/settings/MobaSettings.js';
import { TdSettings } from '../features/lobby/settings/TdSettings.js';
import { PresetsToolbar } from '../features/lobby/settings/PresetsToolbar.js';

export { CUSTOM_UNIT_CATEGORIES, resolveCustomUnitCategory, type CustomUnitCategoryMeta } from '../features/lobby/settings/CustomUnitsPanel.js';

export type {
  ModOptionsConfigUpdatePayload, ModOptionsPanelProps, PresetRequest,
} from '../features/lobby/settings/actions.js';

const TWEAKS_TAB_KEY = '__tweaks__';
const HIDDEN_SECTION_KEYS = new Set(['_dev', 'mapmetadata']);

export class ModOptionsPanel {
  private readonly root: HTMLElement;
  private readonly props: ModOptionsPanelProps;

  private catalog: BarModOptionsCatalog | null = null;
  private catalogLoading = false;
  private catalogError = '';

  private readonly presets: PresetsToolbar;
  private readonly units: CustomUnitsPanel;
  private readonly td: TdSettings;
  private readonly moba: MobaSettings;

  private panelOpen = true;
  private panelOpenExplicit = false;
  private activeSectionKey = '';
  private searchQuery = '';
  private modifiedOnly = false;
  private showHidden = false;

  private draftTweakKeys: Array<{ key: string; lua: string }> = [];
  private unsavedTweakDrafts = new Map<string, string>();
  private confirmingResetAll = false;
  private resetAllTimer: ReturnType<typeof setTimeout> | null = null;
  private catalogViewportEl: HTMLElement | null = null;
  private catalogTabsEl: HTMLElement | null = null;
  private debounceTimers = new Map<string, number>();
  private latestState: RoomState | null = null;
  private latestCanEdit = false;
  private latestIsHost = false;
  private siegePanelKey = '';
  private readonly scavConfigurator = new ScavConfigurator();

  constructor(root: HTMLElement, props: ModOptionsPanelProps) {
    this.root = root;
    this.props = props;
    const refresh = () => {
      if (this.latestState) this.render(this.latestState, this.latestCanEdit);
    };
    const schedule = this.scheduleOptionUpdate.bind(this);
    this.units = new CustomUnitsPanel(root, props, schedule, refresh);
    const apply = props.onApplyPreset;
    this.presets = new PresetsToolbar(this.units, apply && (request => {
      // A slider edited just before Apply must not overwrite the replacement settings.
      this.cancelScheduledOptions();
      return apply(request);
    }), refresh);
    this.td = new TdSettings(root, props, this.units, schedule);
    this.moba = new MobaSettings(root, props, this.units, schedule);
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
    this.presets.setPresets(presets);
  }

  setMutatorCatalog(mutators: BarMutatorCatalogEntry[]): void {
    this.units.setMutatorCatalog(mutators);
  }

  setCustomUnitsCatalog(units: BarMutatorUnitSummary[]): void {
    this.units.setCustomUnitsCatalog(units);
  }

  rollbackPendingUnits(): void {
    this.units.rollbackPendingUnits();
  }

  cancelPendingEdits(): void {
    this.cancelScheduledOptions();
    this.rollbackPendingUnits();
  }

  destroy(): void {
    this.latestState = null;
    this.clearResetAllConfirm();
    this.units.destroy();
    this.presets.destroy();
    this.td.destroy();
    this.moba.destroy();
    this.cancelScheduledOptions();
  }

  private clearResetAllConfirm(): void {
    this.confirmingResetAll = false;
    if (this.resetAllTimer !== null) {
      clearTimeout(this.resetAllTimer);
      this.resetAllTimer = null;
    }
  }

  private cancelScheduledOptions(): void {
    for (const timer of this.debounceTimers.values()) {
      window.clearTimeout(timer);
    }
    this.debounceTimers.clear();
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
    if (!canEdit || isMatchStatusActive(state.matchStatus) ||
        this.latestState?.customLobby?.gameType !== state.customLobby?.gameType) {
      this.cancelScheduledOptions();
    }
    this.units.update(state, canEdit);
    this.latestState = state;
    this.latestCanEdit = canEdit;
    this.latestIsHost = isHost;

    const focusSnap = captureFocus(this.root);
    const focusedId = document.activeElement?.id;
    const restoreFocusedControl = () => {
      if (restoreFocus(this.root, focusSnap)) return;
      if (
        focusedId &&
        (focusedId.startsWith('extra-faction-') ||
          focusedId === 'gw_difficulty' ||
          focusedId === 'gw_waves' ||
          focusedId.startsWith('rtd_') ||
          focusedId === 'lt_mission' ||
          focusedId.startsWith('scav-'))
      ) {
        document.getElementById(focusedId)?.focus({ preventScroll: true });
      }
    };
    if (isSiegeRoom(state)) {
      this.renderSiegePanel(state, canEdit);
      restoreFocusedControl();
      return;
    }
    this.siegePanelKey = '';

    if (state.mode !== 'custom' || !state.customLobby) {
      this.units.closeCustomUnitsModal();
      clearChildren(this.root);
      return;
    }

    if (isMobaRoom(state)) {
      this.moba.render(state, canEdit);
      return;
    }

    if (isTdRoom(state)) {
      this.td.render(state, canEdit, isHost);
      return;
    }

    if (isRtdRoom(state)) {
      this.units.closeCustomUnitsModal();
      const locked = !canEdit || isMatchStatusActive(state.matchStatus);
      this.root.replaceChildren(el('section', {
        className: 'panel modoptions-panel rtd-lobby',
        attrs: { 'aria-labelledby': 'modoptions-heading' },
      },
        el('div', { className: 'modoptions-summary-left' },
          el('h2', { className: 'panel-title', text: 'Assault settings', attrs: { id: 'modoptions-heading' } }),
          !canEdit
            ? el('span', { className: 'meta-chip view-only-badge', text: 'View only · Host controls rules' })
            : null,
        ),
        rtdSettings(state.customLobby.modOptions, locked,
          (key, value) => this.scheduleOptionUpdate(key, value, 0)),
      ));
      restoreFocusedControl();
      return;
    }

    if (state.customLobby.gameMode === 'lasttoll') {
      this.units.closeCustomUnitsModal();
      const locked = !canEdit || isMatchStatusActive(state.matchStatus);
      this.root.replaceChildren(lastTollSettings(
        state.customLobby.modOptions.lt_mission,
        locked,
        id => this.scheduleOptionUpdate('lt_mission', id, 0),
        state.lastCompletedMatch?.mapName,
        state.campaignCompleted,
        state.customLobby.campaignUnlocked,
      ));
      restoreFocusedControl();
      return;
    }

    if (isArmsRaceRoom(state)) {
      this.units.closeCustomUnitsModal();
      this.root.replaceChildren(armsRaceBriefing());
      return;
    }

    if (isGlasswakeRoom(state)) {
      this.units.closeCustomUnitsModal();
      const locked = !canEdit || isMatchStatusActive(state.matchStatus);
      const panel = glasswakeSettings(
        state.customLobby.modOptions,
        locked,
        (key, value) => this.scheduleOptionUpdate(key, value, 0),
      );
      if (!canEdit) {
        panel.append(
          el('span', {
            className: 'meta-chip view-only-badge',
            text: 'View only · Host controls rules',
          }),
        );
      }
      this.units.appendExtraFactions(panel, state.customLobby, locked);
      this.root.replaceChildren(panel);
      restoreFocusedControl();
      return;
    }

    const custom = state.customLobby;
    const locked = !canEdit || isMatchStatusActive(state.matchStatus);
    if (locked) {
      this.clearResetAllConfirm();
    }
    if (custom.gameMode === 'scav') {
      const panel = this.scavConfigurator.render(custom.modOptions, locked, (updates) => {
        this.props.onSetModOptions({ updates, presetName: null });
      });
      if (!canEdit) {
        panel.append(
          el('span', {
            className: 'meta-chip view-only-badge',
            text: 'View only · Host controls rules',
          }),
        );
      }
      const available = this.units.getAllCustomUnits();
      this.units.appendExtraFactions(panel, custom, locked, available);
      const units = available.filter(u => !factionCommanders.has(u.id));
      if (units.length || custom.enabledCustomUnits?.length) {
        panel.append(this.units.renderCustomUnitsBar(custom, units, canEdit, locked));
      }
      panel.append(this.renderTierStartBar(custom, locked, canEdit));
      this.root.replaceChildren(panel);
      restoreFocusedControl();
      this.units.renderCustomUnitsModal();
      return;
    }

    const options = this.catalog?.options ?? [];
    const modifiedCount = countModifiedModOptions(options, custom.modOptions);
    if (modifiedCount === 0) {
      this.clearResetAllConfirm();
    }
    const effectiveOpen = this.panelOpenExplicit
      ? this.panelOpen
      : canEdit || modifiedCount > 0;
    const prevScrollTop =
      typeof this.root.querySelector === 'function'
        ? (this.root.querySelector<HTMLElement>('.modopt-scroll-viewport')
            ?.scrollTop ?? 0)
        : 0;

    clearChildren(this.root);
    this.catalogViewportEl = null;
    this.catalogTabsEl = null;

    const panel = el('section', {
      className: 'panel modoptions-panel',
      attrs: { 'aria-labelledby': 'modoptions-heading' },
    });

    const toggleLabel = el('span', {
      className: 'field-hint modoptions-toggle-label',
      text: effectiveOpen ? 'Collapse' : 'Expand',
    });

    const details = el('details', {
      className: 'modoptions-details',
      attrs: effectiveOpen ? { open: '' } : undefined,
    });
    details.open = effectiveOpen;
    details.addEventListener('toggle', () => {
      this.panelOpen = details.open;
      this.panelOpenExplicit = true;
      toggleLabel.textContent = details.open ? 'Collapse' : 'Expand';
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
        !canEdit
          ? el('span', {
              className: 'meta-chip view-only-badge',
              text: 'View only · Host controls rules',
            })
          : null,
        custom.presetName
          ? el('span', {
              className: 'meta-chip modopt-summary-preset',
              text: `Preset: ${custom.presetName}`,
            })
          : null,
      ),
      toggleLabel,
    );

    const body = el('div', { className: 'modoptions-body' });

    // 0. Custom Units Bar
    const allCustomUnits = this.units.getAllCustomUnits();
    this.units.appendExtraFactions(body, custom, locked, allCustomUnits);
    if (
      allCustomUnits.length > 0 ||
      (custom.enabledCustomUnits?.length ?? 0) > 0 ||
      (custom.mutators?.length ?? 0) > 0
    ) {
      body.append(
        this.units.renderCustomUnitsBar(
          custom, allCustomUnits.filter(u => !factionCommanders.has(u.id)), canEdit, locked,
        ),
      );
    }

    // 0b. Tier Start Bar (standard custom lobbies only)
    body.append(this.renderTierStartBar(custom, locked, canEdit));

    // 1. Presets Toolbar
    body.append(this.presets.render(custom, state, canEdit, locked));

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
    restoreFocusedControl();

    if (prevScrollTop > 0 && typeof this.root.querySelector === 'function') {
      const viewport = this.root.querySelector<HTMLElement>(
        '.modopt-scroll-viewport',
      );
      if (viewport) {
        viewport.scrollTop = prevScrollTop;
      }
    }

    this.units.renderCustomUnitsModal();
  }

  private renderSiegePanel(state: RoomState, canEdit: boolean): void {
    const locked = !canEdit || isMatchStatusActive(state.matchStatus);
    const options = normalizeSiegeOptions(state.customLobby!.modOptions);
    // Preserve focus and expanded sections across room updates and local edits.
    const custom = state.customLobby!;
    const available = this.units.getAllCustomUnits();
    const keyFor = (values: typeof options) => JSON.stringify([
      locked, values, available.map(u => u.id), custom.enabledCustomUnits, [...this.units.desiredUnits(custom)],
      this.units.pendingCount,
    ]);
    const key = keyFor(options);
    if (this.siegePanelKey === key) return;
    this.siegePanelKey = key;
    this.units.closeCustomUnitsModal();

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
    this.units.appendExtraFactions(panel, custom, locked, available);
    this.root.replaceChildren(panel);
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
    const enabledUnits = Array.from(this.units.desiredUnits(custom));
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
            this.units.updateConfig({ tierStart: null });
          }
          return;
        }
        if (choice.key === 't4' && !readiness.hasAllT4Required) {
          this.units.updateConfig({
            enabledCustomUnits: mergeUnitsForTierEnable([...this.units.desiredUnits(custom)], 't4'),
            tierStart: { tier: 't4', ecoScale: currentScale },
          });
          return;
        }
        if (activeTier === choice.key) return;
        this.units.updateConfig({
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
        this.units.updateConfig({
          enabledCustomUnits: mergeUnitsForTierEnable([...this.units.desiredUnits(custom)], 't4'),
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
        this.units.updateConfig({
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
            this.units.updateConfig({
              enabledCustomUnits: mergeUnitsForTierEnable([...this.units.desiredUnits(custom)], 't3'),
            });
          });
          t3HintRow.append(enableT3Btn);
        }
        bar.append(t3HintRow);
      }
    }

    return bar;
  }

  private buildFilterBar(modifiedCount: number, locked: boolean): HTMLElement {
    const bar = el('div', { className: 'modoptions-filter-bar' });

    const searchInput = el('input', {
      className: 'input input-sm modoptions-search',
      attrs: {
        id: 'modoptions-search-input',
        type: 'search',
        placeholder: 'Search all ModOptions (name, key, description)…',
        'aria-label': 'Search ModOptions',
      },
    });
    searchInput.value = this.searchQuery;
    searchInput.addEventListener('input', () => {
      this.searchQuery = searchInput.value;
      if (this.catalogViewportEl && this.latestState?.customLobby) {
        const currentLocked =
          !this.latestCanEdit ||
          isMatchStatusActive(this.latestState.matchStatus);
        this.renderCatalogViewportContent(
          this.catalogViewportEl,
          this.latestState.customLobby,
          currentLocked,
        );
        this.syncTabActiveState();
        return;
      }
      if (this.latestState) {
        this.render(this.latestState, this.latestCanEdit);
      }
    });

    const modifiedPill = el('button', {
      className: `preview-filter-chip ${this.modifiedOnly ? 'is-active' : ''}`,
      text: `Modified Only (${modifiedCount})`,
      attrs: {
        type: 'button',
        'aria-pressed': String(this.modifiedOnly),
        'data-focus-key': 'modopt-filter-modified',
      },
    });
    modifiedPill.addEventListener('click', () => {
      this.modifiedOnly = !this.modifiedOnly;
      if (this.latestState) this.render(this.latestState, this.latestCanEdit);
    });

    const hiddenPill = el('button', {
      className: `preview-filter-chip ${this.showHidden ? 'is-active' : ''}`,
      text: 'Show Hidden',
      attrs: {
        type: 'button',
        'aria-pressed': String(this.showHidden),
        'data-focus-key': 'modopt-filter-hidden',
      },
    });
    hiddenPill.addEventListener('click', () => {
      this.showHidden = !this.showHidden;
      if (this.latestState) this.render(this.latestState, this.latestCanEdit);
    });

    bar.append(searchInput, modifiedPill, hiddenPill);

    if (!locked) {
      if (this.confirmingResetAll && modifiedCount > 0) {
        const confirmResetBtn = el('button', {
          className: 'btn btn-danger btn-xs modopt-reset-all-confirm-btn',
          text: 'Confirm reset?',
          attrs: {
            type: 'button',
            'data-focus-key': 'modopt-reset-all-confirm',
          },
        });
        confirmResetBtn.addEventListener('click', () => {
          this.clearResetAllConfirm();
          this.props.onSetModOptions({
            updates: {},
            replaceAll: true,
            presetName: null,
          });
        });
        const cancelResetBtn = el('button', {
          className: 'btn btn-ghost btn-xs modopt-reset-all-cancel-btn',
          text: 'Cancel',
          attrs: {
            type: 'button',
            'data-focus-key': 'modopt-reset-all-cancel',
          },
        });
        cancelResetBtn.addEventListener('click', () => {
          this.clearResetAllConfirm();
          if (this.latestState) this.render(this.latestState, this.latestCanEdit);
        });
        bar.append(
          el('span', { className: 'inline-confirm-group' }, confirmResetBtn, cancelResetBtn),
        );
      } else {
        const resetAllBtn = el('button', {
          className: 'btn btn-ghost btn-xs modopt-reset-all-btn',
          text: 'Reset All',
          attrs: {
            type: 'button',
            'data-focus-key': 'modopt-reset-all',
            ...(modifiedCount === 0 ? { disabled: '' } : {}),
          },
        });
        resetAllBtn.addEventListener('click', () => {
          if (modifiedCount === 0) return;
          this.clearResetAllConfirm();
          this.confirmingResetAll = true;
          this.resetAllTimer = setTimeout(() => {
            this.clearResetAllConfirm();
            if (this.latestState) this.render(this.latestState, this.latestCanEdit);
          }, 10_000);
          if (this.latestState) this.render(this.latestState, this.latestCanEdit);
        });
        bar.append(resetAllBtn);
      }
    }

    return bar;
  }

  private syncTabActiveState(): void {
    const tabsRow = this.catalogTabsEl;
    if (!tabsRow) return;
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

    const children = tabsRow.children ?? [];
    for (let i = 0; i < children.length; i += 1) {
      const tab = children[i] as HTMLElement;
      const tabKey = tab.getAttribute?.('data-section-key');
      const isSelected = !hasSearchOrModifiedFilter && tabKey === resolvedActiveKey;
      tab.classList?.toggle('is-active', isSelected);
      tab.setAttribute?.('aria-selected', String(isSelected));
    }
  }

  private renderCatalogViewportContent(
    scrollViewport: HTMLElement,
    custom: CustomLobbyConfig,
    locked: boolean,
  ): void {
    clearChildren(scrollViewport);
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
    const isTweaksTab =
      !hasSearchOrModifiedFilter && resolvedActiveKey === TWEAKS_TAB_KEY;

    if (isTweaksTab) {
      scrollViewport.append(this.buildTweaksLuaTab(custom, locked));
      return;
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
      return;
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
    this.catalogTabsEl = tabsRow;

    const activateTabKey = (key: string) => {
      this.activeSectionKey = key;
      this.searchQuery = '';
      this.modifiedOnly = false;
      if (this.latestState) {
        this.render(this.latestState, this.latestCanEdit);
      }
    };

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
          'data-section-key': sec.key,
          'data-focus-key': `modopt-tab-${sec.key}`,
          title: sec.desc || sec.name,
        },
      });
      tab.addEventListener('click', () => {
        activateTabKey(sec.key);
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
        'data-section-key': TWEAKS_TAB_KEY,
        'data-focus-key': 'modopt-tab-tweaks',
      },
    });
    tweaksTab.addEventListener('click', () => {
      activateTabKey(TWEAKS_TAB_KEY);
    });
    tabsRow.append(tweaksTab);

    wireTablistKeyboard(tabsRow, {
      onActivate: (tab) => {
        const key = tab.getAttribute?.('data-section-key');
        if (key) activateTabKey(key);
      },
    });
    container.append(tabsRow);

    const scrollViewport = el('div', {
      className: 'modopt-scroll-viewport',
      attrs: { role: 'tabpanel' },
    });
    this.catalogViewportEl = scrollViewport;
    this.renderCatalogViewportContent(scrollViewport, custom, locked);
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
      const initialCode = this.unsavedTweakDrafts.get(slot.key) ?? slot.lua;
      const hasUnsavedChanges =
        !slot.isDraft &&
        this.unsavedTweakDrafts.has(slot.key) &&
        initialCode !== slot.lua;

      const textarea = el('textarea', {
        className: 'input input-mono tweak-lua-editor',
        attrs: {
          rows: '7',
          spellcheck: 'false',
          'aria-label': `Lua code for ${slot.key}`,
          'data-focus-key': `tweak-editor-${slot.key}`,
          ...(locked ? { readonly: '' } : {}),
        },
      });
      textarea.value = initialCode;

      const unsavedBadge = el('span', {
        className: 'modopt-badge tweak-unsaved-badge',
        text: 'Unsaved changes',
      });
      unsavedBadge.hidden = !hasUnsavedChanges;

      if (!locked) {
        textarea.addEventListener('input', () => {
          const val = textarea.value;
          if (slot.isDraft) {
            const draft = this.draftTweakKeys.find((d) => d.key === slot.key);
            if (draft) draft.lua = val;
            this.unsavedTweakDrafts.set(slot.key, val);
            return;
          }
          if (val !== slot.lua) {
            this.unsavedTweakDrafts.set(slot.key, val);
            unsavedBadge.hidden = false;
          } else {
            this.unsavedTweakDrafts.delete(slot.key);
            unsavedBadge.hidden = true;
          }
        });
      }

      const header = el('div', { className: 'tweak-slot-header' },
        el('strong', { className: 'tweak-slot-key', text: slot.key }),
        slot.isDraft
          ? el('span', { className: 'modopt-badge', text: 'Unsaved Draft' })
          : el('span', { className: 'meta-chip', text: 'Active (Base64)' }),
        unsavedBadge,
      );

      if (!locked) {
        const applyBtn = el('button', {
          className: 'btn btn-primary btn-xs',
          text: 'Apply Lua',
          attrs: { type: 'button', 'data-focus-key': `tweak-apply-${slot.key}` },
        });
        applyBtn.addEventListener('click', () => {
          const code = textarea.value;
          this.unsavedTweakDrafts.delete(slot.key);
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
          attrs: { type: 'button', 'data-focus-key': `tweak-remove-${slot.key}` },
        });
        removeBtn.addEventListener('click', () => {
          this.unsavedTweakDrafts.delete(slot.key);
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
