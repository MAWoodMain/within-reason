import { launcherFeature, missingLauncherFeatures } from '@within-reason/shared';
import { fetchAuthStatus } from './api.js';
import { isDesktopClient } from './desktop.js';
import { el } from './dom.js';
import './client-compatibility.css';

interface DesktopSettingsBridge {
  withinReasonDesktopOpenSettings?: (section?: string) => void;
  withinReasonDesktop?: {
    openSettings?: (section?: string) => void;
    openUpdates?: () => void;
  };
}

function getDesktopSettingsOpener(): (() => void) | null {
  const win = globalThis.window as (Window & DesktopSettingsBridge) | undefined;
  if (!win) return null;
  if (typeof win.withinReasonDesktop?.openUpdates === 'function') {
    return () => win.withinReasonDesktop?.openUpdates?.();
  }
  if (typeof win.withinReasonDesktopOpenSettings === 'function') {
    return () => win.withinReasonDesktopOpenSettings?.('updates');
  }
  if (typeof win.withinReasonDesktop?.openSettings === 'function') {
    return () => win.withinReasonDesktop?.openSettings?.('updates');
  }
  return null;
}

// A browser can only identify its registered helper when the user launches.
export function launcherUpdateMessage(showLauncher: boolean, minimum: string, blockedMap?: string): string {
  const feature = launcherFeature(minimum);
  const reason = blockedMap ? `${blockedMap} could not launch. ` : '';
  return reason + (showLauncher
    ? `Select Update Launcher in the top bar for ${feature} (launcher ${minimum} or newer). If you use Desktop, check Settings → Updates & Desktop.`
    : `Update Within Reason Desktop for ${feature} (bundled launcher ${minimum} or newer). Check Settings → Updates & Desktop. Restart Desktop after updating, then rejoin.`);
}

/** A dismissible message outside the toast area, so connection errors stay visible. */
export class ClientCompatibility {
  readonly element = el('aside', {
    className: 'client-compatibility',
    attrs: { role: 'status', 'aria-live': 'polite' },
  });
  private revision = 0;
  private dismissed = '';

  constructor() {
    this.element.hidden = true;
  }

  async refresh(): Promise<void> {
    if (!isDesktopClient()) return;
    const revision = ++this.revision;
    const status = await fetchAuthStatus().catch(() => null);
    if (status && revision === this.revision) this.update(status.missingDesktopFeatures);
  }

  updateBrowser(version: unknown, showLauncher: boolean): void {
    if (isDesktopClient()) return;
    const missing = missingLauncherFeatures(version);
    const guidance = showLauncher
      ? 'Select Update Launcher in the top bar. If you use Desktop, check Settings → Updates & Desktop.'
      : 'Check Settings → Updates & Desktop in the app. If you already updated, launch again to recheck.';
    this.render(missing, 'The last launcher used in this browser lacks support for these features', guidance);
  }

  update(missing?: string[]): void {
    const opener = isDesktopClient() ? getDesktopSettingsOpener() : null;
    const guidance = opener
      ? 'Open Settings → Updates & Desktop. If no update is available yet, you can keep playing other modes.'
      : 'Open Settings → Updates & Desktop (Ctrl+,). If no update is available yet, you can keep playing other modes.';
    this.render(missing, 'Some features need a Desktop update', guidance, opener);
  }

  private render(
    missing: string[] | undefined,
    title: string,
    guidance: string,
    openDesktopSettings: (() => void) | null = null,
  ): void {
    this.revision++;
    const messages = Array.isArray(missing)
      ? missing.filter(message => typeof message === 'string' && message.trim())
      : [];
    const key = messages.join('\n');
    if (!key) this.dismissed = '';
    this.element.hidden = !key || key === this.dismissed;
    if (this.element.hidden) {
      this.element.replaceChildren();
      return;
    }
    const actions = el('div', { className: 'client-compatibility-actions' });
    if (openDesktopSettings) {
      const openBtn = el('button', {
        className: 'btn btn-primary btn-sm',
        attrs: { type: 'button' },
        text: 'Open Desktop updates',
      });
      openBtn.addEventListener('click', () => {
        openDesktopSettings();
      });
      actions.append(openBtn);
    }
    const dismiss = el('button', {
      className: 'btn btn-secondary btn-sm',
      attrs: { type: 'button', 'aria-label': 'Dismiss update notice' },
      text: 'Dismiss',
    });
    dismiss.addEventListener('click', () => {
      this.dismissed = key;
      this.element.hidden = true;
    });
    actions.append(dismiss);
    this.element.replaceChildren(
      el('div', {},
        el('strong', { text: title }),
        el('p', { text: messages.join(isDesktopClient() ? ' ' : ', ') }),
        el('p', { text: guidance }),
      ),
      actions,
    );
  }
}
