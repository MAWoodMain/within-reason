import { launcherFeature } from '@within-reason/shared';
import { fetchAuthStatus } from './api.js';
import { isDesktopClient } from './desktop.js';
import { el } from './dom.js';
import './client-compatibility.css';

// A browser can only identify its registered helper when the user launches.
export function launcherUpdateMessage(showLauncher: boolean, minimum: string, blockedMap?: string): string {
  const feature = launcherFeature(minimum);
  const reason = blockedMap ? `${blockedMap} could not launch. ` : '';
  return reason + (showLauncher
    ? `Select Update Launcher in the top bar for ${feature} (launcher ${minimum} or newer). If you use Desktop, check Settings → Desktop → Updates.`
    : `Update Within Reason Desktop for ${feature} (bundled launcher ${minimum} or newer). Check Settings → Desktop → Updates. Restart Desktop after updating, then rejoin.`);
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

  update(missing?: string[]): void {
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
    const dismiss = el('button', {
      className: 'btn btn-secondary btn-sm',
      attrs: { type: 'button', 'aria-label': 'Dismiss Desktop update notice' },
      text: 'Dismiss',
    });
    dismiss.addEventListener('click', () => {
      this.dismissed = key;
      this.element.hidden = true;
    });
    this.element.replaceChildren(
      el('div', {},
        el('strong', { text: 'Some features need a Desktop update' }),
        el('p', { text: messages.join(' ') }),
        el('p', { text: 'Open Settings → Desktop → Updates. If no update is available yet, you can keep playing other modes.' }),
      ),
      dismiss,
    );
  }
}
