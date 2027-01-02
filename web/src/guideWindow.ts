import { isDesktopClient } from './desktop.js';
import { el } from './dom.js';

// Keep the guide independent of the room's URL, socket and workspace renders.
export class GuideWindow {
  private popup: Window | null = null;
  private panel?: HTMLDialogElement;
  private dispose?: () => void;
  private previousFocus: HTMLElement | null = null;
  private keyHandler?: (event: KeyboardEvent) => void;

  private extractGuideHash(event: MouseEvent): { hash: string; id: string } {
    const rawTarget = (event.currentTarget ?? event.target) as {
      getAttribute?: (name: string) => string | null;
      closest?: (selector: string) => { getAttribute?: (name: string) => string | null; hash?: string } | null;
      hash?: string;
    } | null;
    const anchor = rawTarget?.closest?.('a') ?? rawTarget;
    const rawHref = anchor?.getAttribute?.('href') ?? anchor?.hash ?? '';
    const match = rawHref.match(/#guide(?:\/[^\s?#]+)?/);
    const hash = match ? match[0] : '#guide';
    const rawId = hash.startsWith('#guide/') ? hash.slice('#guide/'.length) : '';
    let id = '';
    if (rawId) {
      try {
        id = decodeURIComponent(rawId);
      } catch {
        id = rawId;
      }
    }
    return { hash, id };
  }

  private detachEscape() {
    if (this.keyHandler) {
      document.removeEventListener('keydown', this.keyHandler);
      this.keyHandler = undefined;
    }
  }

  private restoreFocus() {
    const prev = this.previousFocus;
    this.previousFocus = null;
    if (prev && (prev.isConnected === undefined || prev.isConnected)) {
      prev.focus?.();
    }
  }

  private showPanel(panel: HTMLDialogElement) {
    this.previousFocus = (document.activeElement as HTMLElement | null) ?? null;
    if (typeof panel.showModal === 'function') {
      if (!panel.open) panel.showModal();
      return;
    }
    panel.tabIndex = -1;
    if (typeof panel.show === 'function') {
      if (!panel.open) panel.show();
    } else {
      panel.setAttribute('open', '');
    }
    panel.focus?.();
    this.detachEscape();
    this.keyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault?.();
        this.closePanel();
      }
    };
    document.addEventListener('keydown', this.keyHandler);
  }

  private closePanel() {
    const panel = this.panel;
    if (!panel) return;
    this.detachEscape();
    if (typeof panel.close === 'function') {
      if (panel.open) panel.close();
    } else {
      panel.removeAttribute('open');
      (panel as { open: boolean }).open = false;
    }
    this.restoreFocus();
  }

  open = (event: MouseEvent) => {
    if (!isDesktopClient() && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) return;
    event.preventDefault();
    const { hash, id } = this.extractGuideHash(event);
    if (this.popup && !this.popup.closed) {
      if (id) {
        try {
          if (this.popup.location) this.popup.location.hash = hash;
        } catch {
          // Ignore cross-origin or restricted popup location updates.
        }
      }
      this.popup.focus();
      return;
    }
    if (this.panel) {
      if (id) {
        this.destroyPanel();
      } else {
        this.showPanel(this.panel);
        return;
      }
    }
    if (!isDesktopClient()) {
      this.popup = window.open(
        `/?popout=guide${hash}`,
        '_blank',
        'popup,width=1320,height=900,resizable=yes,scrollbars=yes',
      );
      if (this.popup) {
        this.popup.opener = null;
        return;
      }
    }

    // Recent Desktop builds intercept the link before this handler. Keep the
    // panel for older builds and browsers that block pop-ups.
    const panel = el('dialog', { className: 'guide-panel', attrs: { 'aria-label': 'Field guide' } });
    this.panel = panel;
    panel.addEventListener('close', () => {
      this.detachEscape();
      this.restoreFocus();
    });
    const host = el('section', { className: 'atlas', text: 'Loading field guide…' });
    const close = el('button', {
      className: 'btn btn-secondary',
      text: 'Close',
      attrs: { type: 'button' },
    });
    close.onclick = () => this.destroyPanel();
    panel.append(host, close);
    document.body.append(panel);
    this.showPanel(panel);
    void import('./atlas/guide.js')
      .then(({ openGuide }) => {
        if (this.panel !== panel) return;
        this.dispose = openGuide(host, id, {
          minimize: () => this.closePanel(),
          close: () => this.destroyPanel(),
        });
        close.remove();
      })
      .catch(() => {
        host.textContent = 'Field guide unavailable. Close and try again.';
      });
  };

  destroyPanel() {
    this.detachEscape();
    this.dispose?.();
    this.dispose = undefined;
    if (this.panel) {
      if (typeof this.panel.close === 'function' && this.panel.open) {
        this.panel.close();
      }
      this.panel.remove();
      this.panel = undefined;
    }
    this.restoreFocus();
  }
}
