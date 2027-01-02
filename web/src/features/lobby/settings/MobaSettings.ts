import { type RoomState } from '@within-reason/shared';
import { isModOptionBoolTrue, MOBA_MATCH_SETTINGS_SCHEMA, type MobaMatchSettingSchema } from '../../../customLobbyLogic.js';
import { clearChildren, el } from '../../../dom.js';
import { captureFocus, restoreFocus } from '../focusGuard.js';
import { isMatchStatusActive } from '../../../rosterLogic.js';
import type { ModOptionsPanelProps, ScheduleOptionUpdate } from './actions.js';
import type { CustomUnitsPanel } from './CustomUnitsPanel.js';

export class MobaSettings {
  private confirmingReset = false;
  private resetConfirmTimer: ReturnType<typeof setTimeout> | null = null;
  private latestArgs: { state: RoomState; canEdit: boolean } | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly props: ModOptionsPanelProps,
    private readonly units: CustomUnitsPanel,
    private readonly scheduleOptionUpdate: ScheduleOptionUpdate,
  ) {}

  private clearResetConfirm(): void {
    this.confirmingReset = false;
    if (this.resetConfirmTimer !== null) {
      clearTimeout(this.resetConfirmTimer);
      this.resetConfirmTimer = null;
    }
  }

  destroy(): void {
    this.clearResetConfirm();
    this.latestArgs = null;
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

  render(state: RoomState, canEdit: boolean): void {
    const focusSnap = captureFocus(this.root);
    this.latestArgs = { state, canEdit };
    const custom = state.customLobby!;
    const locked = !canEdit || isMatchStatusActive(state.matchStatus);
    const modOptions = custom.modOptions;
    const modifiedCount = MOBA_MATCH_SETTINGS_SCHEMA.filter((s) =>
      this.isMobaSettingModified(s, modOptions),
    ).length;
    if (locked || modifiedCount === 0) {
      this.clearResetConfirm();
    }

    clearChildren(this.root);

    const panel = el('section', {
      className: 'panel modoptions-panel moba-settings-panel',
      attrs: { 'aria-labelledby': 'modoptions-heading' },
    });

    const headerActions = el('div', { className: 'moba-settings-header-actions' });
    if (!locked && modifiedCount > 0) {
      if (this.confirmingReset) {
        const confirmResetBtn = el('button', {
          className: 'btn btn-danger btn-xs moba-reset-confirm-btn',
          text: 'Confirm reset?',
          attrs: { type: 'button', 'data-focus-key': 'moba-reset-confirm' },
        });
        confirmResetBtn.addEventListener('click', () => {
          this.clearResetConfirm();
          const updates: Record<string, string | null> = {};
          for (const s of MOBA_MATCH_SETTINGS_SCHEMA) {
            updates[s.key] = null;
          }
          this.props.onSetModOptions({ updates });
        });
        const cancelResetBtn = el('button', {
          className: 'btn btn-ghost btn-xs moba-reset-cancel-btn',
          text: 'Cancel',
          attrs: { type: 'button', 'data-focus-key': 'moba-reset-cancel' },
        });
        cancelResetBtn.addEventListener('click', () => {
          this.clearResetConfirm();
          if (this.latestArgs) {
            this.render(this.latestArgs.state, this.latestArgs.canEdit);
          }
        });
        headerActions.append(
          el('span', { className: 'inline-confirm-group' }, confirmResetBtn, cancelResetBtn),
        );
      } else {
        const resetBtn = el('button', {
          className: 'btn btn-ghost btn-xs moba-reset-defaults-btn',
          text: 'Reset Defaults',
          attrs: { type: 'button', 'data-focus-key': 'moba-reset-defaults' },
        });
        resetBtn.addEventListener('click', () => {
          this.clearResetConfirm();
          this.confirmingReset = true;
          this.resetConfirmTimer = setTimeout(() => {
            this.clearResetConfirm();
            if (this.latestArgs) {
              this.render(this.latestArgs.state, this.latestArgs.canEdit);
            }
          }, 10_000);
          if (this.latestArgs) {
            this.render(this.latestArgs.state, this.latestArgs.canEdit);
          }
        });
        headerActions.append(resetBtn);
      }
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
        !canEdit
          ? el('span', {
              className: 'meta-chip view-only-badge',
              text: 'View only · Host controls rules',
            })
          : null,
      ),
      headerActions,
    );

    const grid = el('div', { className: 'moba-settings-grid' });
    for (const setting of MOBA_MATCH_SETTINGS_SCHEMA) {
      grid.append(this.buildMobaSettingControl(setting, modOptions, locked));
    }

    panel.append(header, grid);

    // Extra Custom Units bar (excludes kind === 'mode' packs)
    const allCustomUnits = this.units.getAllCustomUnits();
    if (
      allCustomUnits.length > 0 ||
      (custom.enabledCustomUnits?.length ?? 0) > 0
    ) {
      panel.append(
        this.units.renderCustomUnitsBar(custom, allCustomUnits, canEdit, locked, true),
      );
    }

    this.root.append(panel);
    restoreFocus(this.root, focusSnap);

    this.units.renderCustomUnitsModal();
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
}
