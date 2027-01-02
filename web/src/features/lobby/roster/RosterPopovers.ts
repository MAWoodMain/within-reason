import { ARMS_RACE_MAX_PLAYERS, type BarAiCatalogEntry, type CustomGameMode, type RoomState } from '@within-reason/shared';
import { MOBA_MAX_PLAYERS_PER_SIDE } from '../../../customLobbyLogic.js';
import { el } from '../../../dom.js';
import { clampPopoverToViewport, restoreFocus } from '../focusGuard.js';
import { type RoomSlot } from '../../../rosterLogic.js';
import { type RosterBoardProps, type RosterView } from './rosterView.js';
import {
  BARB_BOT_OPTIONS,
  COOP_BOT_OPTIONS,
  SIMPLE_LUA_BOT_OPTIONS,
  MOBA_BOT_OPTIONS,
  type BotOptionSpec,
  getExtraBotOptions,
} from './botOptions.js';

const BONUS_PRESETS: ReadonlyArray<number> = [0, 10, 25, 50, 75, 100];
const ADD_BOT_QUANTITIES: ReadonlyArray<1 | 2 | 4> = [1, 2, 4];

export class RosterPopovers {
  constructor(
    private readonly props: RosterBoardProps,
    private readonly reRender: () => void,
  ) {}

  private luaAIs: BarAiCatalogEntry[] = [];
  private skirmishAIs: BarAiCatalogEntry[] = [];
  private openAddBotKey: string | null = null;
  private addBotQty: 1 | 2 | 4 = 1;
  private addBotFeedback: { key: string; text: string } | null = null;
  private openBonusSlot: number | null = null;
  private pendingFocusPopover = false;
  private pendingRestoreTriggerKey: string | null = null;

  private confirmingKickMemberId: string | null = null;
  private kickConfirmTimer: ReturnType<typeof setTimeout> | null = null;

  private docListenersAttached = false;

  private readonly onDocClick = (e: MouseEvent): void => {
    const target = e.target as Element | null;
    if (
      target &&
      (target.closest('.add-bot-popover-wrap') ||
        target.closest('.bonus-popover-wrap'))
    ) {
      return;
    }
    this.closeAllPopovers(false);
  };

  private readonly onDocKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      this.closeAllPopovers(true);
    }
  };

  setAiCatalog(
    luaAIs: BarAiCatalogEntry[],
    skirmishAIs: BarAiCatalogEntry[],
  ): void {
    this.luaAIs = luaAIs;
    this.skirmishAIs = skirmishAIs;
    this.reRender();
  }

  private clearKickConfirm(): void {
    this.confirmingKickMemberId = null;
    if (this.kickConfirmTimer !== null) {
      clearTimeout(this.kickConfirmTimer);
      this.kickConfirmTimer = null;
    }
  }

  resetPopoversOnly(): void {
    this.openAddBotKey = null;
    this.addBotFeedback = null;
    this.openBonusSlot = null;
    this.pendingFocusPopover = false;
    this.pendingRestoreTriggerKey = null;
    this.syncDocListeners();
  }

  reset(): void {
    this.resetPopoversOnly();
    this.clearKickConfirm();
  }

  reconcileKick(state: RoomState): void {
    if (
      this.confirmingKickMemberId !== null &&
      !state.members.some((m) => m.memberId === this.confirmingKickMemberId)
    ) {
      this.clearKickConfirm();
    }
  }

  reconcile(view: RosterView): void {
    this.reconcileKick(view.state);
    if (view.activeMatch || !view.isHost) {
      this.clearKickConfirm();
    }
    if (view.locked) {
      this.resetPopoversOnly();
    } else if (
      this.openBonusSlot !== null &&
      !view.state.slots.some((slot) => slot.playerNum === this.openBonusSlot)
    ) {
      this.openBonusSlot = null;
      this.syncDocListeners();
    }
  }

  afterRender(root: HTMLElement): boolean {
    const popover = root.querySelector?.<HTMLElement>(
      '.add-bot-popover, .bonus-popover',
    );
    if (popover) {
      clampPopoverToViewport(popover);
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => clampPopoverToViewport(popover));
      }
      if (this.pendingFocusPopover) {
        this.pendingFocusPopover = false;
        const firstFocusable = popover.querySelector?.<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled])',
        );
        firstFocusable?.focus?.({ preventScroll: true });
        return true;
      }
    }
    if (this.pendingRestoreTriggerKey) {
      const key = this.pendingRestoreTriggerKey;
      this.pendingRestoreTriggerKey = null;
      return restoreFocus(root, { focusKey: key });
    }
    return false;
  }

  renderKickControl(memberId: string, displayName: string): HTMLElement {
    if (this.confirmingKickMemberId === memberId) {
      const confirmBtn = el('button', {
        className: 'btn btn-danger btn-xs slot-kick-confirm-btn',
        text: 'Confirm kick?',
        attrs: {
          type: 'button',
          'aria-label': `Confirm kick ${displayName}`,
          'data-focus-key': `roster-kick-confirm-${memberId}`,
        },
      });
      confirmBtn.addEventListener('click', () => {
        this.clearKickConfirm();
        this.props.onKickMember?.(memberId);
      });
      const cancelBtn = el('button', {
        className: 'btn btn-ghost btn-xs slot-kick-cancel-btn',
        text: 'Cancel',
        attrs: {
          type: 'button',
          'aria-label': `Cancel kick ${displayName}`,
          'data-focus-key': `roster-kick-cancel-${memberId}`,
        },
      });
      cancelBtn.addEventListener('click', () => {
        this.clearKickConfirm();
        this.pendingRestoreTriggerKey = `roster-kick-${memberId}`;
        this.reRender();
      });
      return el('span', { className: 'inline-confirm-group' }, confirmBtn, cancelBtn);
    }

    const kickBtn = el('button', {
      className: 'btn btn-ghost btn-xs slot-kick-btn',
      text: 'Kick',
      attrs: {
        type: 'button',
        'aria-label': `Kick ${displayName}`,
        'data-focus-key': `roster-kick-${memberId}`,
      },
    });
    kickBtn.addEventListener('click', () => {
      this.clearKickConfirm();
      this.confirmingKickMemberId = memberId;
      this.kickConfirmTimer = setTimeout(() => {
        this.clearKickConfirm();
        this.reRender();
      }, 10_000);
      this.reRender();
    });
    return kickBtn;
  }

  isBonusOpen(playerNum: number): boolean {
    return this.openBonusSlot === playerNum;
  }

  private syncDocListeners(): void {
    const needs = this.openAddBotKey !== null || this.openBonusSlot !== null;
    if (needs && !this.docListenersAttached) {
      document.addEventListener('click', this.onDocClick);
      document.addEventListener('keydown', this.onDocKeyDown);
      this.docListenersAttached = true;
    } else if (!needs && this.docListenersAttached) {
      document.removeEventListener('click', this.onDocClick);
      document.removeEventListener('keydown', this.onDocKeyDown);
      this.docListenersAttached = false;
    }
  }

  private closeAllPopovers(restoreTriggerFocus = false): void {
    if (this.openAddBotKey === null && this.openBonusSlot === null) {
      return;
    }
    const triggerKey =
      restoreTriggerFocus
        ? this.openAddBotKey !== null
          ? `add-bot-${this.openAddBotKey}`
          : this.openBonusSlot !== null
            ? `bonus-trigger-${this.openBonusSlot}`
            : null
        : null;
    this.resetPopoversOnly();
    this.pendingRestoreTriggerKey = triggerKey;
    this.reRender();
  }

  renderAddBotControl(
    key: string,
    allyTeamId: number,
    targetLabel: string,
    activeMatch: boolean,
    maxRemainingSlots?: number,
    mode: CustomGameMode = 'standard',
  ): HTMLElement {
    const isMoba = mode === 'moba';
    const isFull = maxRemainingSlots !== undefined && maxRemainingSlots <= 0;
    const isDisabled = activeMatch || isFull;
    const isOpen = this.openAddBotKey === key && !isDisabled;
    const wrap = el('div', { className: 'add-bot-popover-wrap' });

    const triggerBtn = el('button', {
      className: 'btn btn-secondary btn-xs add-bot-trigger',
      text: '+ Add Bot',
      attrs: {
        type: 'button',
        'aria-expanded': String(isOpen),
        'aria-haspopup': 'dialog',
        'aria-label': `Add bot to ${targetLabel}`,
        'data-focus-key': `add-bot-${key}`,
        ...(isDisabled
          ? {
              disabled: '',
              ...(isFull
                ? {
                    title: isMoba
                      ? `Maximum ${MOBA_MAX_PLAYERS_PER_SIDE} players/bots per side`
                      : `Maximum ${ARMS_RACE_MAX_PLAYERS} players, including bots`,
                  }
                : {}),
            }
          : {}),
      },
    });
    triggerBtn.addEventListener('click', () => {
      if (isDisabled) return;
      this.openBonusSlot = null;
      if (this.openAddBotKey === key) {
        this.openAddBotKey = null;
        this.addBotFeedback = null;
        this.pendingFocusPopover = false;
        this.pendingRestoreTriggerKey = `add-bot-${key}`;
      } else {
        this.openAddBotKey = key;
        this.addBotFeedback = null;
        this.pendingFocusPopover = true;
        this.pendingRestoreTriggerKey = null;
      }
      this.syncDocListeners();
      this.reRender();
    });

    wrap.append(triggerBtn);

    if (isOpen) {
      const popover = el('div', {
        className: 'add-bot-popover',
        attrs: {
          role: 'dialog',
          'aria-label': `Add Bot to ${targetLabel}`,
        },
      });

      // Top bar: Qty toggle + Done button
      const qtyToggle = el('div', {
        className: 'add-bot-qty-toggle',
        attrs: { role: 'group', 'aria-label': 'Bot quantity' },
      });
      const qtyButtons: HTMLButtonElement[] = [];

      for (const q of ADD_BOT_QUANTITIES) {
        const qBtn = el('button', {
          className: `add-bot-qty-btn ${this.addBotQty === q ? 'is-selected' : ''}`,
          text: `×${q}`,
          attrs: {
            type: 'button',
            'aria-pressed': String(this.addBotQty === q),
          },
        });
        qBtn.addEventListener('click', () => {
          this.addBotQty = q;
          for (const b of qtyButtons) {
            const selected = b === qBtn;
            b.classList.toggle('is-selected', selected);
            b.setAttribute('aria-pressed', String(selected));
          }
        });
        qtyButtons.push(qBtn);
        qtyToggle.append(qBtn);
      }

      const doneBtn = el('button', {
        className: 'btn btn-ghost btn-xs add-bot-done-btn',
        text: 'Done',
        attrs: { type: 'button' },
      });
      doneBtn.addEventListener('click', () => {
        this.openAddBotKey = null;
        this.addBotFeedback = null;
        this.pendingFocusPopover = false;
        this.pendingRestoreTriggerKey = `add-bot-${key}`;
        this.syncDocListeners();
        this.reRender();
      });

      popover.append(
        el(
          'div',
          { className: 'add-bot-popover-top' },
          el(
            'div',
            { className: 'add-bot-qty-wrap' },
            el('span', { className: 'add-bot-qty-label', text: 'Qty' }),
            qtyToggle,
          ),
          doneBtn,
        ),
      );

      const feedbackEl = el('div', {
        className: 'add-bot-feedback',
        text:
          this.addBotFeedback && this.addBotFeedback.key === key
            ? this.addBotFeedback.text
            : '',
        attrs: { 'aria-live': 'polite' },
      });
      popover.append(feedbackEl);

      const addSection = (
        title: string,
        options: ReadonlyArray<BotOptionSpec>,
      ): void => {
        if (options.length === 0) return;
        const grid = el('div', { className: 'add-bot-grid' });
        for (const opt of options) {
          const btn = el('button', {
            className: 'add-bot-option-btn',
            text: opt.label,
            attrs: {
              type: 'button',
              title:
                opt.aiShortName === 'BARb'
                  ? `Add BARb (${opt.label})`
                  : `Add ${opt.label}`,
            },
          });
          btn.addEventListener('click', () => {
            const count =
              maxRemainingSlots !== undefined
                ? Math.min(this.addBotQty, maxRemainingSlots)
                : this.addBotQty;
            if (count <= 0) return;
            const summaryLabel =
              opt.aiShortName === 'BARb' ? `BARb (${opt.label})` : opt.label;
            const feedbackText = `Added ${count}× ${summaryLabel}`;
            this.addBotFeedback = { key, text: feedbackText };
            feedbackEl.textContent = feedbackText;
            for (let i = 0; i < count; i += 1) {
              this.props.onAddAiSlot?.({
                allyTeamId,
                aiShortName: opt.aiShortName,
                aiKind: opt.aiKind,
                ...(opt.aiOptions ? { aiOptions: opt.aiOptions } : {}),
              });
            }
          });
          grid.append(btn);
        }
        popover.append(
          el(
            'div',
            { className: 'add-bot-section' },
            el('div', { className: 'add-bot-section-title', text: title }),
            grid,
          ),
        );
      };

      if (isMoba) {
        addSection('MOBA Champion Bot', MOBA_BOT_OPTIONS);
      }
      addSection('BARb AI (Skirmish)', BARB_BOT_OPTIONS);
      if (mode !== 'armsrace') {
        addSection('Co-op / PvE AI', COOP_BOT_OPTIONS);
        addSection('Simple LuaAIs', SIMPLE_LUA_BOT_OPTIONS);
        addSection('Other Catalog AIs', getExtraBotOptions(this.luaAIs, this.skirmishAIs, isMoba));
      }

      wrap.append(popover);
    }

    return wrap;
  }

  renderBonusControl(
    slot: RoomSlot,
    displayName: string,
    canEditRole: boolean,
    editLocked: boolean,
  ): HTMLElement | null {
    const handicap = Math.max(0, Math.min(100, slot.handicap ?? 0));
    const canEdit = canEditRole && !editLocked;

    if (handicap === 0 && !canEdit) {
      return null;
    }

    const wrap = el('div', { className: 'bonus-popover-wrap' });
    const isOpen = canEdit && this.openBonusSlot === slot.playerNum;

    if (!canEdit) {
      wrap.append(
        el('span', {
          className: 'bonus-pill',
          text: `+${handicap}%`,
          attrs: { title: `Resource Bonus: +${handicap}%` },
        }),
      );
      return wrap;
    }

    const triggerBtn =
      handicap > 0
        ? el('button', {
            className: 'bonus-pill',
            text: `+${handicap}%`,
            attrs: {
              type: 'button',
              'aria-expanded': String(isOpen),
              'aria-haspopup': 'dialog',
              'aria-label': `Adjust resource bonus for ${displayName} (currently +${handicap}%)`,
              title: 'Adjust Resource Bonus %',
              'data-focus-key': `bonus-trigger-${slot.playerNum}`,
            },
          })
        : el('button', {
            className: 'bonus-add-btn',
            text: '+ Bonus',
            attrs: {
              type: 'button',
              'aria-expanded': String(isOpen),
              'aria-haspopup': 'dialog',
              'aria-label': `Add resource bonus for ${displayName}`,
              title: 'Set Resource Bonus %',
              'data-focus-key': `bonus-trigger-${slot.playerNum}`,
            },
          });

    triggerBtn.addEventListener('click', () => {
      this.openAddBotKey = null;
      this.addBotFeedback = null;
      if (isOpen) {
        this.openBonusSlot = null;
        this.pendingFocusPopover = false;
        this.pendingRestoreTriggerKey = `bonus-trigger-${slot.playerNum}`;
      } else {
        this.openBonusSlot = slot.playerNum;
        this.pendingFocusPopover = true;
        this.pendingRestoreTriggerKey = null;
      }
      this.syncDocListeners();
      this.reRender();
    });

    wrap.append(triggerBtn);

    if (isOpen) {
      const popover = el('div', {
        className: 'bonus-popover',
        attrs: {
          role: 'dialog',
          'aria-label': `Resource Bonus for ${displayName}`,
        },
      });

      const readout = el('span', {
        className: 'bonus-readout',
        text: handicap > 0 ? `+${handicap}%` : '0%',
      });

      popover.append(
        el(
          'div',
          { className: 'bonus-popover-header' },
          el('span', {
            className: 'bonus-popover-title',
            text: 'Resource Bonus',
          }),
          readout,
        ),
      );

      const presetsRow = el('div', { className: 'bonus-presets' });
      const chipButtons: Array<{ val: number; btn: HTMLButtonElement }> = [];

      for (const preset of BONUS_PRESETS) {
        const chip = el('button', {
          className: `bonus-preset-chip ${handicap === preset ? 'is-active' : ''}`,
          text: preset === 0 ? '0%' : `+${preset}%`,
          attrs: {
            type: 'button',
            'aria-pressed': String(handicap === preset),
          },
        });
        chip.addEventListener('click', () => {
          this.props.onUpdateSlotSettings?.({
            playerNum: slot.playerNum,
            handicap: preset,
          });
        });
        chipButtons.push({ val: preset, btn: chip });
        presetsRow.append(chip);
      }

      popover.append(presetsRow);

      const minusBtn = el('button', {
        className: 'bonus-step-btn',
        text: '-5',
        attrs: {
          type: 'button',
          'aria-label': `Decrease bonus by 5% for ${displayName}`,
          ...(handicap <= 0 ? { disabled: '' } : {}),
        },
      });
      minusBtn.addEventListener('click', () => {
        const nextVal = Math.max(0, handicap - 5);
        this.props.onUpdateSlotSettings?.({
          playerNum: slot.playerNum,
          handicap: nextVal,
        });
      });

      const slider = el('input', {
        className: 'bonus-slider',
        attrs: {
          type: 'range',
          min: '0',
          max: '100',
          step: '5',
          value: String(handicap),
          'aria-label': `Resource bonus slider for ${displayName}`,
        },
      }) as HTMLInputElement;
      slider.value = String(handicap);

      slider.addEventListener('input', () => {
        const val = Number(slider.value);
        readout.textContent = val > 0 ? `+${val}%` : '0%';
        for (const item of chipButtons) {
          const active = item.val === val;
          item.btn.classList.toggle('is-active', active);
          item.btn.setAttribute('aria-pressed', String(active));
        }
      });

      slider.addEventListener('change', () => {
        const val = Number(slider.value);
        if (Number.isFinite(val)) {
          this.props.onUpdateSlotSettings?.({
            playerNum: slot.playerNum,
            handicap: Math.max(0, Math.min(100, val)),
          });
        }
      });

      const plusBtn = el('button', {
        className: 'bonus-step-btn',
        text: '+5',
        attrs: {
          type: 'button',
          'aria-label': `Increase bonus by 5% for ${displayName}`,
          ...(handicap >= 100 ? { disabled: '' } : {}),
        },
      });
      plusBtn.addEventListener('click', () => {
        const nextVal = Math.min(100, handicap + 5);
        this.props.onUpdateSlotSettings?.({
          playerNum: slot.playerNum,
          handicap: nextVal,
        });
      });

      popover.append(
        el('div', { className: 'bonus-slider-row' }, minusBtn, slider, plusBtn),
      );

      wrap.append(popover);
    }

    return wrap;
  }

}
