import './modal.css';

interface ModalOptions {
  onCancel: () => void;
  blocking?: () => boolean;
  trigger?: HTMLElement | null;
  fallbackFocus?: () => HTMLElement | null;
  /** Dialog fits the panel itself, so only clicks outside its bounds dismiss. */
  panelOnly?: boolean;
}

/**
 * The native top layer keeps focus inside the dialog and routes cancellation
 * to the topmost dialog. Call the returned disposer on every close path.
 */
export function openModal(dialog: HTMLDialogElement, options: ModalOptions) {
  const trigger = options.trigger ?? (document.activeElement as HTMLElement | null);
  let disposed = false;

  function cancel(event: Event) {
    event.preventDefault();
    if (!disposed && !options.blocking?.()) options.onCancel();
  }
  function click(event: MouseEvent) {
    if (event.target !== dialog) return;
    if (options.panelOnly) {
      const r = dialog.getBoundingClientRect();
      if (event.clientX >= r.left && event.clientX <= r.right &&
          event.clientY >= r.top && event.clientY <= r.bottom) return;
    }
    cancel(event);
  }
  function escape(event: KeyboardEvent) {
    if (event.key === 'Escape') cancel(event);
  }

  if (!options.panelOnly) dialog.classList.add('modal-shell');
  dialog.addEventListener('cancel', cancel);
  dialog.addEventListener('click', click);
  document.body.append(dialog);
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
    document.addEventListener('keydown', escape);
  }

  return (restoreFocus = true) => {
    if (disposed) return;
    disposed = true;
    dialog.removeEventListener?.('cancel', cancel);
    dialog.removeEventListener?.('click', click);
    document.removeEventListener('keydown', escape);
    dialog.close?.();
    dialog.remove();
    if (restoreFocus) {
      // A lobby refresh may have replaced the trigger while the dialog was open.
      const target = trigger && trigger.isConnected !== false ? trigger : options.fallbackFocus?.();
      if (target && target.isConnected !== false && target !== document.activeElement) {
        target.focus({ preventScroll: true });
      }
    }
  };
}
