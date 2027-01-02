import { el } from '../../dom.js';
import { buildStatCard } from './summary.js';
import { formatTimestamp } from './format.js';
import { buildErrorAlert, confirmActionModal } from './confirmModal.js';

type Sample = { t: number; load: number; memory: number; rss: number; games: number };
type Status = {
  revision: number;
  capacityRevision: number;
  policy: Record<string, boolean | number>;
  latest?: Sample;
  samples: Sample[];
  alerts: { name: string; since: number; ack: number }[];
  backups: { file: string; verified: boolean; maximum: number }[];
};

const hint = (text: string) => el('p', { className: 'field-hint', text });
const panel = (text: string) => el('section', { className: 'panel ra-stack' }, el('h3', { className: 'panel-title', text }));
const row = (...nodes: HTMLElement[]) => el('div', { className: 'ops-row' }, ...nodes);

function button(
  text: string,
  action: (btn: HTMLButtonElement) => void,
  ariaLabel?: string,
) {
  const b = el('button', {
    text,
    className: 'btn btn-secondary btn-sm',
    attrs: { type: 'button', ...(ariaLabel ? { 'aria-label': ariaLabel } : {}) },
  });
  b.addEventListener('click', () => action(b));
  return b;
}

function chart(samples: Sample[], key: 'memory' | 'load') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 600 90');
  svg.setAttribute('preserveAspectRatio', 'none');
  const peak = Math.max(...samples.map((s) => s[key]));
  const latest = samples.at(-1)![key];
  const metricLabel = key === 'memory' ? 'Memory used' : 'Load per CPU';
  svg.setAttribute('role', 'img');
  svg.setAttribute(
    'aria-label',
    `${metricLabel} history across ${samples.length} samples, peak ${peak}%, latest ${latest}%`,
  );
  const line = document.createElementNS(svg.namespaceURI, 'polyline');
  const max = Math.max(100, ...samples.map((s) => s[key]));
  const duration = samples.at(-1)!.t - samples[0].t || 1;
  line.setAttribute(
    'points',
    samples.map((s) => ((s.t - samples[0].t) * 600) / duration + ',' + (88 - (s[key] * 86) / max)).join(' '),
  );
  svg.append(line);
  return el(
    'div',
    { className: 'ops-chart ' + key },
    row(el('strong', { text: metricLabel }), hint('Peak ' + peak + '%')),
    svg,
    row(
      hint(new Date(samples[0].t).toLocaleDateString()),
      hint(new Date(samples.at(-1)!.t).toLocaleDateString()),
    ),
  );
}

export class ResiliencePanel {
  private message = el('p', { attrs: { role: 'status' }, className: 'field-hint' });
  private errorSlot = el('div', { className: 'ra-stack' });
  private content = el('div', { className: 'ra-stack' });
  readonly root = el('div', { className: 'ra-stack' }, this.message, this.errorSlot, this.content);
  private abort = new AbortController();
  private dirty = false;
  private polling = false;
  private mutating = false;
  private timer?: number;

  constructor(private expire: () => void, private tab: string) {
    void this.poll();
    if (typeof window !== 'undefined' && typeof window.setInterval === 'function') {
      this.timer = window.setInterval(() => {
        if (!this.dirty) void this.poll();
      }, 60000);
    }
  }

  destroy() {
    if (this.timer !== undefined && typeof window !== 'undefined') {
      window.clearInterval?.(this.timer);
    }
    this.abort.abort();
  }

  private async request(body?: object): Promise<Status | null> {
    const response = await fetch('/api/admin/resilience', {
      signal: this.abort.signal,
      cache: 'no-store',
      ...(body && {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
    if (response.status === 401) {
      this.expire();
      return null;
    }
    if (!response.ok) throw Error(String(response.status));
    return (await response.json()) as Status;
  }

  private handleError(error: unknown) {
    if (this.abort.signal.aborted) return;
    this.message.textContent = '';
    const msg = String(error).includes('409')
      ? 'Settings changed elsewhere. Reload before saving.'
      : 'Operation unavailable. Check worker deployment and storage.';
    this.errorSlot.replaceChildren(buildErrorAlert(msg, () => void this.poll()));
  }

  private async poll() {
    if (this.polling || this.mutating || this.abort.signal.aborted) return;
    this.polling = true;
    this.message.textContent = 'Refreshing…';
    try {
      const data = await this.request();
      if (!data || this.abort.signal.aborted) return;
      this.errorSlot.replaceChildren();
      this.render(data);
      this.message.textContent = 'Updated ' + formatTimestamp(Date.now());
      this.dirty = false;
    } catch (error) {
      this.handleError(error);
    } finally {
      this.polling = false;
    }
  }

  private async mutate(body: object, btn?: HTMLButtonElement, busyLabel = 'Saving…') {
    if (this.mutating || this.abort.signal.aborted) return;
    this.mutating = true;
    this.content.inert = true;
    const orig = btn?.textContent ?? '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = busyLabel;
    }
    this.message.textContent = 'Applying changes…';
    this.errorSlot.replaceChildren();
    try {
      const data = await this.request(body);
      if (!data || this.abort.signal.aborted) return;
      this.render(data);
      this.message.textContent = 'Changes applied · ' + formatTimestamp(Date.now());
      this.dirty = false;
    } catch (error) {
      this.handleError(error);
    } finally {
      this.mutating = false;
      this.content.inert = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = orig;
      }
    }
  }

  private render(s: Status) {
    const send = (action: string, extra = {}, btn?: HTMLButtonElement, busyLabel?: string) =>
      void this.mutate({ action, revision: s.revision, capacityRevision: s.capacityRevision, ...extra }, btn, busyLabel);
    const policy = { ...s.policy };
    const monitoring = this.tab === 'monitoring';
    this.content.replaceChildren();
    if (monitoring) {
      const latest = s.latest ?? s.samples.at(-1);
      if (latest) {
        this.content.append(
          el(
            'div',
            { className: 'admin-live-stats-grid' },
            buildStatCard('Load per CPU', latest.load + '%'),
            buildStatCard('Host memory', latest.memory + '%'),
            buildStatCard('Lobby memory', latest.rss + ' MiB'),
            buildStatCard('Game slots in use', String(latest.games)),
          ),
        );
        const history = panel('Resource history');
        history.append(
          hint('Peak readings over the last ' + policy.days + ' days · Collected every minute'),
          s.samples.length > 1
            ? el('div', { className: 'ops-grid' }, chart(s.samples, 'load'), chart(s.samples, 'memory'))
            : hint('Collecting readings for the first chart interval…'),
        );
        this.content.append(history);
      }
      const alerts = panel('Active alerts');
      if (!s.alerts.length) alerts.append(hint('No active alerts'));
      for (const { name, since, ack } of s.alerts) {
        alerts.append(
          row(
            el('strong', { text: name }),
            hint(formatTimestamp(since)),
            ack
              ? hint('Acknowledged')
              : button(
                  'Acknowledge',
                  (btn) => send('ack', { name, since }, btn, 'Acknowledging…'),
                  `Acknowledge alert ${name}`,
                ),
          ),
        );
      }
      this.content.append(alerts);
    } else {
      const list = panel('Settings snapshots');
      list.append(
        row(
          hint('Server limits, timers, scaling and recovery settings only. Games and player data stay untouched.'),
          button('Back up now', (btn) => send('backup', {}, btn, 'Creating…')),
        ),
      );
      if (!s.backups.length) list.append(hint('No snapshots yet'));
      for (const { file, verified, maximum } of s.backups) {
        const when = formatTimestamp(parseInt(file));
        const restore = button(
          'Restore',
          async (btn) => {
            const ok = await confirmActionModal({
              title: 'Restore settings snapshot',
              message: `Replace current settings and recovery policy with the snapshot from ${when}?`,
              confirmLabel: 'Restore snapshot',
              danger: true,
              trigger: btn,
            });
            if (ok) send('restore', { file }, btn, 'Restoring…');
          },
          `Restore settings snapshot from ${when}`,
        );
        restore.disabled = !verified;
        list.append(
          row(
            el('strong', { text: when }),
            hint(verified ? 'Verified · ' + maximum + ' game slots' : 'Verification failed'),
            restore,
          ),
        );
      }
      this.content.append(list);
    }
    const form = el(
      'form',
      { className: 'panel ra-stack' },
      el('h3', { className: 'panel-title', text: monitoring ? 'Alert thresholds & retention' : 'Recovery policy' }),
    );
    const inputs = el('div', { className: 'ops-grid' });
    const field = (key: string, text: string, min = 1, max = 100) => {
      const toggle = typeof policy[key] === 'boolean';
      const input = el('input', {
        className: toggle ? '' : 'input',
        attrs: toggle ? { type: 'checkbox' } : { type: 'number', min: String(min), max: String(max), required: '' },
      });
      if (toggle) input.checked = !!policy[key];
      else input.value = String(policy[key]);
      input.addEventListener('input', () => {
        this.dirty = true;
        policy[key] = toggle ? input.checked : input.valueAsNumber;
      });
      inputs.append(el('label', {}, text, input));
    };
    if (monitoring) {
      field('memory', 'Host memory (%)');
      field('load', 'Load per CPU (%)', 1, 500);
      field('days', 'History (days)', 1, 30);
    } else {
      field('hours', 'Backup interval (hours, 0 to pause)', 0, 168);
      field('keep', 'Backups to keep', 1, 30);
      field('persistRooms', 'Recover waiting rooms');
      field('blueGreen', 'Prewarm lobby before updates');
      field('autoRecover', 'Restart unhealthy gateway, frontend and replay services');
    }
    const submitBtn = el('button', { className: 'btn btn-primary btn-sm', text: 'Save settings', attrs: { type: 'submit' } });
    form.append(inputs, el('div', {}, submitBtn));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (s.policy.persistRooms && !policy.persistRooms) {
        const ok = await confirmActionModal({
          title: 'Disable room recovery',
          message: 'Clear saved waiting rooms and block updates until rooms empty?',
          confirmLabel: 'Clear saved rooms',
          danger: true,
          trigger: submitBtn,
        });
        if (!ok) return;
      }
      send('save', { policy }, submitBtn, 'Saving…');
    });
    this.content.append(form);
  }
}
