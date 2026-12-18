import type {
  BarModOptionsCatalog,
  BarMutatorCatalogEntry,
  BarMutatorUnitOption,
  BarMutatorUnitSummary,
  CustomLobbyConfig,
  LobbyPreset,
  LobbyPresetBot,
  ModOptionSchema,
  ModOptionSection,
  RoomState,
  StartBoxRect,
  StartPosType,
} from '@bar-resume/shared';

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
  customUnitModOptionKey,
  encodeTweakBase64,
  filterModOptions,
  getEffectiveModOptionValues,
  getNextAvailableTweakKey,
  getTweakSlots,
  isCustomUnitModOptionKey,
  isModOptionBoolTrue,
  isModOptionModified,
  normalizeModOptionDefault,
  sortModOptionSections,
} from '../customLobbyLogic.js';
import { clearChildren, el } from '../dom.js';
import { isMatchStatusActive } from '../rosterLogic.js';

export interface ModOptionsConfigUpdatePayload {
  mapName?: string;
  startPosType?: StartPosType;
  startBoxes?: StartBoxRect[];
  mutatorIds?: string[];
  enabledCustomUnits?: string[];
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

export class ModOptionsPanel {
  private readonly root: HTMLElement;
  private readonly props: ModOptionsPanelProps;

  private catalog: BarModOptionsCatalog | null = null;
  private catalogLoading = false;
  private catalogError = '';

  private presets: LobbyPreset[] = [];
  private mutatorCatalog: BarMutatorCatalogEntry[] = [];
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

  private latestState: RoomState | null = null;
  private latestIsHost = false;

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
      this.render(this.latestState, this.latestIsHost);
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
      this.render(this.latestState, this.latestIsHost);
    }
  }

  setMutatorCatalog(mutators: BarMutatorCatalogEntry[]): void {
    this.mutatorCatalog = mutators;
    if (this.latestState) {
      this.render(this.latestState, this.latestIsHost);
    }
  }

  destroy(): void {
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

  render(state: RoomState, isHost: boolean): void {
    this.latestState = state;
    this.latestIsHost = isHost;

    if (state.mode !== 'custom' || !state.customLobby) {
      clearChildren(this.root);
      return;
    }

    const custom = state.customLobby;
    const locked = !isHost || isMatchStatusActive(state.matchStatus);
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
          className: `meta-chip ${modifiedCount > 0 ? 'chip-preset' : ''}`,
          text: `${modifiedCount} Modified`,
        }),
        custom.presetName
          ? el('span', {
              className: 'meta-chip',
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

    // 0. Custom Unit Packs (Mutators)
    const activeMutators = custom.mutators ?? [];
    if (
      this.mutatorCatalog.length > 0 ||
      activeMutators.length > 0 ||
      (custom.enabledCustomUnits?.length ?? 0) > 0
    ) {
      body.append(this.renderMutatorsSection(custom, isHost, locked));
    }

    // 1. Presets Toolbar
    body.append(this.buildPresetsToolbar(custom, state, isHost, locked));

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

    if (prevScrollTop > 0 && typeof this.root.querySelector === 'function') {
      const viewport = this.root.querySelector<HTMLElement>(
        '.modopt-scroll-viewport',
      );
      if (viewport) {
        viewport.scrollTop = prevScrollTop;
      }
    }
  }

  private buildPresetsToolbar(
    custom: CustomLobbyConfig,
    state: RoomState,
    isHost: boolean,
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
      this.render(state, isHost);
    });

    const selectedPreset =
      this.presets.find((p) => p.id === this.selectedPresetId) ??
      this.presets[0] ??
      null;

    row.append(select);

    if (isHost) {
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
        this.props.onSetModOptions({
          updates: selectedPreset.modOptions,
          replaceAll: true,
          presetName: selectedPreset.name,
        });
        if (
          selectedPreset.mapName ||
          selectedPreset.startPosType !== undefined ||
          selectedPreset.startBoxes ||
          selectedPreset.enabledCustomUnits !== undefined
        ) {
          this.props.onUpdateCustomConfig?.({
            ...(selectedPreset.mapName
              ? { mapName: selectedPreset.mapName }
              : {}),
            ...(selectedPreset.startPosType !== undefined
              ? { startPosType: selectedPreset.startPosType }
              : {}),
            ...(selectedPreset.startBoxes
              ? { startBoxes: selectedPreset.startBoxes }
              : {}),
            ...(selectedPreset.enabledCustomUnits !== undefined
              ? { enabledCustomUnits: selectedPreset.enabledCustomUnits }
              : {}),
          });
        }
        if (selectedPreset.bots && selectedPreset.bots.length > 0) {
          this.props.onApplyPresetBots?.(selectedPreset.bots);
        }
        this.presetStatus = `Applied preset "${selectedPreset.name}".`;
        this.presetError = '';
        this.render(state, isHost);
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
        this.render(state, isHost);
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
        this.render(state, isHost);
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
          this.render(state, isHost);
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
        this.render(state, isHost);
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
          this.render(state, isHost);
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

    if (isHost && this.saveDrawerOpen) {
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
        this.render(state, isHost);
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
            }));

          const saved = await savePreset({
            name,
            description: descInput.value.trim() || undefined,
            mapName: custom.mapName,
            startPosType: custom.startPosType,
            modOptions: custom.modOptions,
            startBoxes: custom.allyTeams.map((t) => t.startBox),
            bots: bots.length > 0 ? bots : undefined,
            enabledCustomUnits: custom.enabledCustomUnits ?? [],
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
          this.render(state, isHost);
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

  private getEnabledCustomUnitSet(custom: CustomLobbyConfig): Set<string> {
    if (custom.enabledCustomUnits !== undefined) {
      return new Set(custom.enabledCustomUnits);
    }
    const activePackIds = new Set((custom.mutators ?? []).map((m) => m.id));
    const enabled = new Set<string>();
    for (const pack of this.mutatorCatalog) {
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

  private renderMutatorsSection(
    custom: CustomLobbyConfig,
    isHost: boolean,
    locked: boolean,
  ): HTMLElement {
    const activeMutators = custom.mutators ?? [];
    const activePackIds = new Set(activeMutators.map((m) => m.id));
    const enabledUnitSet = this.getEnabledCustomUnitSet(custom);

    const packs: BarMutatorCatalogEntry[] = [...this.mutatorCatalog];
    const knownIds = new Set(packs.map((p) => p.id));
    for (const active of activeMutators) {
      // Composed custom-unit archives represent units already listed in the pack catalog.
      if (active.id.startsWith('custom-units-')) {
        continue;
      }
      if (!knownIds.has(active.id)) {
        packs.push({
          id: active.id,
          name: active.name,
          version: '',
          description: '',
          units: [],
        });
      }
    }

    const section = el('div', {
      className: 'mutator-packs-section',
      attrs: { 'aria-labelledby': 'mutator-packs-heading' },
    });

    section.append(
      el(
        'div',
        { className: 'mutator-packs-header' },
        el('h3', {
          className: 'mutator-packs-title',
          text: 'Custom Unit Packs (Mutators)',
          attrs: { id: 'mutator-packs-heading' },
        }),
        enabledUnitSet.size > 0
          ? el('span', {
              className: 'modopt-badge',
              text: `${enabledUnitSet.size} Enabled`,
            })
          : null,
      ),
    );

    const grid = el('div', { className: 'mutator-packs-grid' });

    for (const pack of packs) {
      const packUnitIds = pack.units.map((u) => u.id);
      const packEnabledCount = packUnitIds.filter((id) =>
        enabledUnitSet.has(id),
      ).length;
      const allEnabled =
        pack.units.length > 0 && packEnabledCount === pack.units.length;
      const hasAnyEnabled =
        pack.units.length > 0
          ? packEnabledCount > 0
          : activePackIds.has(pack.id);

      const card = el('div', {
        className: `mutator-pack-card ${hasAnyEnabled ? 'is-active' : ''}`,
      });

      const versionText = pack.version
        ? pack.version.startsWith('v')
          ? pack.version
          : `v${pack.version}`
        : '';

      const titleRow = el(
        'div',
        { className: 'mutator-pack-title-row' },
        el('strong', { className: 'mutator-pack-name', text: pack.name }),
        versionText
          ? el('span', { className: 'mutator-pack-version', text: versionText })
          : null,
        pack.units.length > 0
          ? el('span', {
              className: 'mutator-pack-count',
              text: `${packEnabledCount} / ${pack.units.length} enabled`,
            })
          : null,
      );

      const packBtnLabel =
        pack.units.length > 0
          ? allEnabled
            ? 'Disable All'
            : 'Enable All'
          : 'Disable';

      const toggleBtn = el('button', {
        className: `mutator-toggle-btn ${allEnabled ? 'is-active' : ''}`,
        text: packBtnLabel,
        attrs: {
          type: 'button',
          'aria-pressed': String(allEnabled),
          'aria-label': `${packBtnLabel} in ${pack.name}`,
          ...(locked
            ? {
                disabled: '',
                title: !isHost
                  ? 'Only the host can enable or disable custom units'
                  : 'Custom units are locked while a match is active',
              }
            : {}),
        },
      });
      toggleBtn.addEventListener('click', () => {
        if (locked) return;
        if (pack.units.length === 0) {
          const nextPackIds = (custom.mutators ?? [])
            .map((m) => m.id)
            .filter((id) => id !== pack.id);
          this.props.onUpdateCustomConfig?.({ mutatorIds: nextPackIds });
          return;
        }
        const nextSet = new Set(enabledUnitSet);
        if (allEnabled) {
          for (const id of packUnitIds) nextSet.delete(id);
        } else {
          for (const id of packUnitIds) nextSet.add(id);
        }
        this.props.onUpdateCustomConfig?.({
          enabledCustomUnits: Array.from(nextSet),
        });
      });

      card.append(
        el('div', { className: 'mutator-pack-top' }, titleRow, toggleBtn),
      );

      if (pack.description) {
        card.append(
          el('p', { className: 'mutator-pack-desc', text: pack.description }),
        );
      }

      if (pack.units.length > 0) {
        const unitsList = el('div', { className: 'mutator-unit-list' });
        for (const unit of pack.units) {
          const isBuilding = unit.kind === 'building';
          const isUnitEnabled = enabledUnitSet.has(unit.id);
          const unitOptions = unit.options ?? [];
          const modifiedOptCount = this.countModifiedUnitOptions(
            unit.id,
            unitOptions,
            custom.modOptions,
          );
          const isExpanded = this.expandedUnitOptions.has(unit.id);

          const item = el('div', {
            className: `mutator-unit-item ${isUnitEnabled ? 'is-enabled' : 'is-disabled'}`,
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
            const nextSet = new Set(enabledUnitSet);
            if (checkbox.checked) {
              nextSet.add(unit.id);
            } else {
              nextSet.delete(unit.id);
            }
            this.props.onUpdateCustomConfig?.({
              enabledCustomUnits: Array.from(nextSet),
            });
          });

          const infoLabel = el(
            'label',
            {
              className: 'mutator-unit-info',
              attrs: {
                for: checkboxId,
                ...(unit.description ? { title: unit.description } : {}),
              },
            },
            el('span', {
              className: `mutator-kind-tag ${isBuilding ? 'is-building' : 'is-unit'}`,
              text: isBuilding ? 'BUILDING' : 'UNIT',
            }),
            el('span', { className: 'mutator-unit-name', text: unit.name }),
            unit.description
              ? el('span', {
                  className: 'mutator-unit-desc',
                  text: unit.description,
                })
              : null,
          );

          const row = el(
            'div',
            { className: 'mutator-unit-row' },
            checkbox,
            infoLabel,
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
              if (this.latestState) {
                this.render(this.latestState, this.latestIsHost);
              }
            });
            row.append(optsBtn);
          }

          item.append(row);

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
            item.append(drawer);
          }

          unitsList.append(item);
        }
        card.append(unitsList);
      }

      grid.append(card);
    }

    section.append(grid);
    return section;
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
        this.render(this.latestState, this.latestIsHost);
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
      if (this.latestState) this.render(this.latestState, this.latestIsHost);
    });

    const hiddenPill = el('button', {
      className: `preview-filter-chip ${this.showHidden ? 'is-active' : ''}`,
      text: 'Show Hidden',
      attrs: { type: 'button', 'aria-pressed': String(this.showHidden) },
    });
    hiddenPill.addEventListener('click', () => {
      this.showHidden = !this.showHidden;
      if (this.latestState) this.render(this.latestState, this.latestIsHost);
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
        if (this.latestState) this.render(this.latestState, this.latestIsHost);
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
      if (this.latestState) this.render(this.latestState, this.latestIsHost);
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
        if (this.latestState) this.render(this.latestState, this.latestIsHost);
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
        if (this.latestState) this.render(this.latestState, this.latestIsHost);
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
            this.render(this.latestState, this.latestIsHost);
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
