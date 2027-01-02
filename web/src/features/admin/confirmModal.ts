import { el } from '../../dom.js';
import { openModal } from '../../modal.js';

export interface ConfirmActionOptions {
  title: string;
  message: string;
  details?: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  trigger?: HTMLElement | null;
}

let confirmSeq = 0;

/**
 * Accessible confirmation dialog backed by the native <dialog> modal shell.
 * Falls back to window.confirm only when no DOM is available.
 */
export function confirmActionModal(options: ConfirmActionOptions): Promise<boolean> {
  if (
    typeof document === 'undefined' ||
    typeof document.createElement !== 'function' ||
    !document.body
  ) {
    const promptText = [options.title, options.message, options.details]
      .filter(Boolean)
      .join('\n\n');
    const fn =
      typeof window !== 'undefined' && typeof window.confirm === 'function'
        ? window.confirm
        : typeof globalThis.confirm === 'function'
          ? globalThis.confirm
          : null;
    return Promise.resolve(fn ? fn(promptText) : false);
  }

  return new Promise<boolean>((resolve) => {
    const id = ++confirmSeq;
    const titleId = `admin-confirm-title-${id}`;
    const descId = `admin-confirm-desc-${id}`;

    let settled = false;
    let dispose: ((restoreFocus?: boolean) => void) | null = null;

    const finish = (accepted: boolean) => {
      if (settled) return;
      settled = true;
      dispose?.(true);
      resolve(accepted);
    };

    const cancelBtn = el('button', {
      className: 'btn btn-secondary btn-sm admin-confirm-cancel',
      text: options.cancelLabel ?? 'Cancel',
      attrs: { type: 'button' },
    });
    const confirmBtn = el('button', {
      className: `btn btn-sm ${options.danger ? 'btn-danger' : 'btn-primary'} admin-confirm-accept`,
      text: options.confirmLabel,
      attrs: { type: 'button' },
    });

    cancelBtn.addEventListener('click', () => finish(false));
    confirmBtn.addEventListener('click', () => finish(true));

    const panel = el(
      'div',
      { className: 'panel admin-confirm-panel' },
      el('h3', {
        className: 'panel-title',
        text: options.title,
        attrs: { id: titleId },
      }),
      el('p', {
        className: 'admin-confirm-message',
        text: options.message,
        attrs: { id: descId },
      }),
      options.details
        ? el('div', { className: 'admin-confirm-details', text: options.details })
        : null,
      el('div', { className: 'admin-confirm-actions' }, cancelBtn, confirmBtn),
    );

    const dialog = el(
      'dialog',
      {
        className: 'modal-shell admin-confirm-dialog',
        attrs: {
          role: 'alertdialog',
          'aria-modal': 'true',
          'aria-labelledby': titleId,
          'aria-describedby': descId,
        },
      },
      panel,
    );

    const canUseOpenModal =
      typeof dialog.showModal === 'function' ||
      typeof document.addEventListener === 'function';

    if (canUseOpenModal) {
      dispose = openModal(dialog, {
        onCancel: () => finish(false),
        trigger: options.trigger ?? null,
      });
    } else {
      dialog.setAttribute('open', '');
      document.body.append(dialog);
      dispose = () => {
        dialog.remove();
      };
    }

    (options.danger ? cancelBtn : confirmBtn).focus?.();
  });
}

/**
 * Helper to render a standardized accessible error alert banner with an optional Retry button.
 */
export function buildErrorAlert(
  message: string,
  onRetry?: () => void,
  extraClass = '',
): HTMLElement {
  const retryBtn = onRetry
    ? el('button', {
        className: 'btn btn-secondary btn-xs admin-retry-btn',
        text: 'Retry',
        attrs: { type: 'button' },
      })
    : null;
  if (retryBtn && onRetry) {
    retryBtn.addEventListener('click', onRetry);
  }
  return el(
    'div',
    {
      className: `alert-banner ${extraClass}`.trim(),
      attrs: { role: 'alert' },
    },
    el('span', { text: message }),
    retryBtn,
  );
}
