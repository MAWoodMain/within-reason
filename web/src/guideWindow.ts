import { isDesktopClient } from './desktop.js';
import { el } from './dom.js';

// Keep the guide independent of the room's URL, socket and workspace renders.
export class GuideWindow {
  private popup: Window | null = null;
  private panel?: HTMLDialogElement;
  private dispose?: () => void;

  open = (event: MouseEvent) => {
    if (!isDesktopClient() && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) return;
    event.preventDefault();
    if (this.popup && !this.popup.closed) {
      this.popup.focus();
      return;
    }
    if (this.panel) {
      if (!this.panel.open) this.panel.show();
      this.panel.focus();
      return;
    }
    if (!isDesktopClient()) {
      this.popup = window.open(
        '/?popout=guide#guide',
        '_blank',
        'popup,width=1320,height=900,resizable=yes,scrollbars=yes',
      );
      if (this.popup) {
        this.popup.opener = null;
        return;
      }
    }

    // Desktop denies new windows. Browsers can also block them. Keep the
    // same guide instance when minimized so comparisons survive the switch.
    const panel = el('dialog', { className: 'guide-panel', attrs: { 'aria-label': 'Field guide' } });
    this.panel = panel;
    const host = el('section', { className: 'atlas', text: 'Loading field guide…' });
    const close = el('button', {
      className: 'btn btn-secondary',
      text: 'Close',
      attrs: { type: 'button' },
    });
    close.onclick = () => this.destroyPanel();
    panel.append(host, close);
    document.body.append(panel);
    panel.show();
    void import('./atlas/guide.js')
      .then(({ openGuide }) => {
        if (this.panel !== panel) return;
        this.dispose = openGuide(host, '', {
          minimize: () => panel.close(),
          close: () => this.destroyPanel(),
        });
        close.remove();
      })
      .catch(() => {
        host.textContent = 'Field guide unavailable. Close and try again.';
      });
  };

  destroyPanel() {
    this.dispose?.();
    this.dispose = undefined;
    this.panel?.close();
    this.panel?.remove();
    this.panel = undefined;
  }
}
