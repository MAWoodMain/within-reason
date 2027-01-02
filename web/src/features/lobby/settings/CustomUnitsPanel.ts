import '../../../components/custom-units.css';
import {
  CUSTOM_FACTIONS,
  supportsExtraFactions,
  type BarMutatorCatalogEntry,
  type BarMutatorUnitOption,
  type BarMutatorUnitSummary,
  type CustomGameMode,
  type CustomLobbyConfig,
  type CustomUnitCategory,
  type RoomState,
} from '@within-reason/shared';
import {
  type CustomUnitGroupSummary,
  customUnitModOptionKey,
  deriveCustomUnitGroups,
  filterCustomUnitsForMode,
  filterUnitMutatorPacks,
  getTdEnabledTowerIds,
  isModOptionBoolTrue,
  isTdRoom,
  toggleCustomUnitGroup,
} from '../../../customLobbyLogic.js';
import { clearChildren, el } from '../../../dom.js';
import { captureFocus, restoreFocus } from '../focusGuard.js';
import { wireTablistKeyboard } from '../tablist.js';
import { isMatchStatusActive } from '../../../rosterLogic.js';
import type { ModOptionsPanelProps, ModOptionsConfigUpdatePayload, ScheduleOptionUpdate } from './actions.js';
import { openModal } from '../../../modal.js';

export const factionCommanders = new Set<string>(CUSTOM_FACTIONS.map(f => f.commander));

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

export class CustomUnitsPanel {
  private mutatorCatalog: BarMutatorCatalogEntry[] = [];
  private customUnitsCatalog: BarMutatorUnitSummary[] | null = null;
  private expandedUnitOptions = new Set<string>();

  private customUnitsModalEl: HTMLElement | null = null;
  private customUnitsModalOpen = false;
  private disposeModal?: (restoreFocus?: boolean) => void;
  private customUnitsSearch = '';
  private customUnitsCategoryFilter: 'all' | 'enabled' | CustomUnitCategory = 'all';
  private customUnitsGroupFilter: string | null = null;
  private confirmingClearAll = false;
  private clearAllTimer: ReturnType<typeof setTimeout> | null = null;

  // The server echoes full unit lists in socket order after composing the archive.
  private pendingUnits: Set<string>[] = [];
  private pendingUnitsTimer?: number;
  private latestState: RoomState | null = null;
  private latestCanEdit = false;

  constructor(
    private readonly root: HTMLElement,
    private readonly props: ModOptionsPanelProps,
    private readonly scheduleOptionUpdate: ScheduleOptionUpdate,
    private readonly refresh: () => void,
  ) {}

  get catalogLoaded(): boolean {
    return this.customUnitsCatalog !== null || this.mutatorCatalog.length > 0;
  }

  get pendingCount(): number {
    return this.pendingUnits.length;
  }

  update(state: RoomState, canEdit: boolean): void {
    this.reconcilePendingUnits(state, canEdit);
    this.latestState = state;
    this.latestCanEdit = canEdit;
  }

  private clearClearAllConfirm(): void {
    this.confirmingClearAll = false;
    if (this.clearAllTimer !== null) {
      clearTimeout(this.clearAllTimer);
      this.clearAllTimer = null;
    }
  }

  destroy(): void {
    this.clearClearAllConfirm();
    this.resetPendingUnits();
    this.closeCustomUnitsModal(false);
    this.latestState = null;
  }

  setMutatorCatalog(mutators: BarMutatorCatalogEntry[]): void {
    this.mutatorCatalog = mutators;
    if (this.latestState) {
      this.refresh();
    }
  }

  setCustomUnitsCatalog(units: BarMutatorUnitSummary[]): void {
    this.customUnitsCatalog = units;
    if (this.latestState) {
      this.refresh();
    }
  }

  appendExtraFactions(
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
    this.refresh();
  }

  updateConfig(patch: ModOptionsConfigUpdatePayload): void {
    if (!this.props.onUpdateCustomConfig) return;
    const custom = this.latestState?.customLobby;
    if (patch.enabledCustomUnits && custom && supportsExtraFactions(custom.gameMode)) {
      this.pendingUnits.push(new Set(patch.enabledCustomUnits));
      window.clearTimeout(this.pendingUnitsTimer);
      this.pendingUnitsTimer = window.setTimeout(() => this.rollbackPendingUnits(), 15000);
    }
    this.props.onUpdateCustomConfig(patch);
  }

  desiredUnits(custom: CustomLobbyConfig): Set<string> {
    const pending = this.pendingUnits.at(-1);
    return pending ? new Set(pending) : this.getEnabledCustomUnitSet(custom);
  }

  getEnabledCustomUnitSet(custom: CustomLobbyConfig): Set<string> {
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

  getAllCustomUnits(gameMode?: CustomGameMode): BarMutatorUnitSummary[] {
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

  renderCustomUnitsBar(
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

  private openCustomUnitsModal(): void {
    if (this.customUnitsModalOpen || !this.latestState?.customLobby) return;
    this.customUnitsModalOpen = true;

    const overlay = el('dialog', {
      className: 'custom-units-modal-overlay',
      attrs: {
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': 'custom-units-modal-title',
      },
    });
    this.customUnitsModalEl = overlay;
    this.renderCustomUnitsModal();
    this.disposeModal = openModal(overlay, {
      onCancel: () => this.closeCustomUnitsModal(),
      fallbackFocus: () => this.root.querySelector?.<HTMLElement>('.cu-manage-btn') ?? null,
    });
    overlay.querySelector?.<HTMLInputElement>('.cu-modal-search')?.focus?.();
  }

  closeCustomUnitsModal(restoreFocus = true): void {
    this.clearClearAllConfirm();
    this.customUnitsModalOpen = false;
    this.disposeModal?.(restoreFocus);
    this.disposeModal = undefined;
    this.customUnitsModalEl = null;
  }

  renderCustomUnitsModal(): void {
    const overlay = this.customUnitsModalEl;
    if (!this.customUnitsModalOpen || !overlay || !this.latestState?.customLobby) {
      return;
    }

    const focusSnap = captureFocus(overlay);
    const custom = this.latestState.customLobby;
    const canEdit = this.latestCanEdit;
    const locked = !canEdit || isMatchStatusActive(this.latestState.matchStatus);
    const allUnits = this.getAllCustomUnits().filter(u => !factionCommanders.has(u.id));
    const enabledSet = this.desiredUnits(custom);
    for (const commander of factionCommanders) enabledSet.delete(commander);
    if (locked || enabledSet.size === 0) {
      this.clearClearAllConfirm();
    }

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

    let clearAllControl: HTMLElement;
    if (!locked && enabledSet.size > 0 && this.confirmingClearAll) {
      const confirmClearBtn = el('button', {
        className: 'btn btn-danger btn-sm cu-clear-all-confirm-btn',
        text: 'Confirm clear?',
        attrs: { type: 'button', 'data-focus-key': 'cu-clear-all-confirm' },
      });
      confirmClearBtn.addEventListener('click', () => {
        this.clearClearAllConfirm();
        this.emitCustomUnitsUpdate([]);
      });
      const cancelClearBtn = el('button', {
        className: 'btn btn-ghost btn-sm cu-clear-all-cancel-btn',
        text: 'Cancel',
        attrs: { type: 'button', 'data-focus-key': 'cu-clear-all-cancel' },
      });
      cancelClearBtn.addEventListener('click', () => {
        this.clearClearAllConfirm();
        this.renderCustomUnitsModal();
      });
      clearAllControl = el(
        'span',
        { className: 'inline-confirm-group' },
        confirmClearBtn,
        cancelClearBtn,
      );
    } else {
      const clearAllBtn = el('button', {
        className: 'btn btn-ghost btn-sm cu-clear-all-btn',
        text: 'Clear All',
        attrs: {
          type: 'button',
          'data-focus-key': 'cu-clear-all',
          ...(locked || enabledSet.size === 0
            ? { disabled: '', ...(locked ? { title: lockTitle } : {}) }
            : {}),
        },
      });
      clearAllBtn.addEventListener('click', () => {
        if (locked || enabledSet.size === 0) return;
        this.clearClearAllConfirm();
        this.confirmingClearAll = true;
        this.clearAllTimer = setTimeout(() => {
          this.clearClearAllConfirm();
          this.renderCustomUnitsModal();
        }, 10_000);
        this.renderCustomUnitsModal();
      });
      clearAllControl = clearAllBtn;
    }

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
        clearAllControl,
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
          'data-cu-tab': id,
          'data-focus-key': `cu-tab-${id}`,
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
    wireTablistKeyboard(tabs, {
      onActivate: (tab) => {
        const id = tab.getAttribute?.('data-cu-tab') as
          | 'all'
          | 'enabled'
          | CustomUnitCategory
          | null;
        if (id) {
          this.customUnitsCategoryFilter = id;
          this.renderCustomUnitsModal();
        }
      },
    });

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
    } else {
      restoreFocus(overlay, focusSnap);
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
}
