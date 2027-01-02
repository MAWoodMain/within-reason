import { backupLimits, tiers, type BackupStatus, type BackupCommand } from '@within-reason/shared';
import { el } from '../../dom.js';
import { buildStatCard } from './summary.js';
import { formatBytes, formatTimestamp } from './format.js';
import { buildErrorAlert, confirmActionModal } from './confirmModal.js';
import './replay-analysis.css';

const time = (at?: number) => formatTimestamp(at, 'None yet');
const hint = (text: string) => el('p', { className: 'field-hint', text });
const row = (...items: HTMLElement[]) => el('div', { className: 'ops-row' }, ...items);
const panel = (label: string, ...items: HTMLElement[]) =>
  el('section', { className: 'panel ra-stack' }, el('h3', { className: 'panel-title', text: label }), ...items);

function button(
  text: string,
  click: (btn: HTMLButtonElement) => void,
  disabled = false,
  tone: 'secondary' | 'primary' | 'danger' = 'secondary',
) {
  const b = el('button', { text, className: `btn btn-${tone} btn-sm`, attrs: { type: 'button' } });
  b.disabled = disabled;
  b.addEventListener('click', () => click(b));
  return b;
}

export class BackupPanel {
  private body = el('div', { className: 'ra-stack' });
  private message = el('span', { className: 'field-hint', attrs: { role: 'status' } });
  private errorSlot = el('div', { className: 'ra-stack' });
  private abort = new AbortController();
  private timer?: number;
  private selected?: number;
  private polling = false;
  private mutating = false;
  private dirty = false;
  readonly root = el(
    'div',
    { className: 'ra-stack' },
    row(
      button('Refresh', (btn) => void this.poll(btn)),
      el('a', { text: 'Settings snapshots', attrs: { href: '/admin/backups' } }),
      this.message,
    ),
    this.errorSlot,
    this.body,
  );

  constructor() {
    void this.poll();
  }

  destroy() {
    this.abort.abort();
    if (this.timer !== undefined) window.clearTimeout(this.timer);
  }

  private scheduleNext(state?: BackupStatus) {
    if (this.timer !== undefined) window.clearTimeout(this.timer);
    if (!this.abort.signal.aborted) {
      this.timer = window.setTimeout(() => {
        if (!this.dirty) void this.poll();
      }, state?.running || state?.pending ? 3000 : 30000);
    }
  }

  private async fetchState(): Promise<BackupStatus> {
    const response = await fetch('/api/v1/monitor/backups', {
      signal: this.abort.signal,
      cache: 'no-store',
    });
    if (!response.ok) throw Error('Backup service unavailable. Check the monitor and recovery worker.');
    return (await response.json()) as BackupStatus;
  }

  private applyState(state: BackupStatus) {
    this.errorSlot.replaceChildren();
    this.message.textContent =
      state.alert ||
      (state.running ? 'Running · ' + state.running : state.pending ? 'Queued' : 'Updated ' + time(state.heartbeat));
    this.render(state);
    this.dirty = false;
    this.scheduleNext(state);
  }

  private handleError(error: unknown, retry: () => void) {
    if (this.abort.signal.aborted) return;
    this.message.textContent = '';
    this.errorSlot.replaceChildren(
      buildErrorAlert(error instanceof Error ? error.message : 'Backup service unavailable', retry),
    );
  }

  private async poll(btn?: HTMLButtonElement) {
    if (this.polling || this.mutating || this.abort.signal.aborted) return;
    this.polling = true;
    if (this.timer !== undefined) window.clearTimeout(this.timer);
    const orig = btn?.textContent ?? '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Refreshing…';
    }
    try {
      const state = await this.fetchState();
      if (this.abort.signal.aborted) return;
      this.applyState(state);
    } catch (error) {
      this.handleError(error, () => void this.poll());
    } finally {
      this.polling = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = orig;
      }
    }
  }

  private async mutate(body: object, btn: HTMLButtonElement, busyLabel = 'Working…') {
    if (this.mutating || this.abort.signal.aborted) return;
    this.mutating = true;
    if (this.timer !== undefined) window.clearTimeout(this.timer);
    const orig = btn.textContent ?? '';
    btn.disabled = true;
    btn.textContent = busyLabel;
    this.errorSlot.replaceChildren();
    try {
      const response = await fetch('/api/v1/monitor/backups', {
        signal: this.abort.signal,
        cache: 'no-store',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        throw Error(
          response.status === 409
            ? 'Another job or policy change took precedence. Refresh before retrying.'
            : response.status === 400
              ? 'Check the selected point and retention limits.'
              : 'Backup request rejected. Check permissions.',
        );
      }
      const state = await this.fetchState();
      if (this.abort.signal.aborted) return;
      this.applyState(state);
    } catch (error) {
      this.handleError(error, () => void this.poll());
    } finally {
      this.mutating = false;
      btn.disabled = false;
      btn.textContent = orig;
    }
  }

  private render(s: BackupStatus) {
    const blocked = !s.writable || !!s.running || !!s.pending;
    const run = (command: BackupCommand, btn: HTMLButtonElement, busyLabel?: string) =>
      void this.mutate({ ...command, revision: s.revision }, btn, busyLabel);
    const summary = panel(
      'Database backups',
      el(
        'div',
        { className: 'admin-live-stats-grid admin-live-stats-grid--six' },
        buildStatCard('Latest backup', time(s.points[0]?.id)),
        buildStatCard('Recovery points', String(s.points.length)),
        buildStatCard('Compressed data', formatBytes(s.usedBytes)),
        buildStatCard('Array space free', formatBytes(s.freeBytes)),
        buildStatCard('Last restore drill', time(s.testAt)),
        buildStatCard('Last verified point', time(s.verified)),
      ),
      row(
        button('Back up now', (btn) => run({ action: 'create' }, btn, 'Starting…'), blocked),
        hint('Every 15 minutes · automatic restore drill daily'),
      ),
      hint('Includes nine databases and deployment configuration. Maps, recordings and other bulk files are excluded.'),
      el('details', {}, el('summary', { text: 'Covered files' }), ...s.coverage.map((file) => hint(file))),
    );
    if (s.last) {
      summary.append(
        hint([time(s.last.at), s.last.action, s.last.success ? 'Succeeded' : 'Failed', s.last.actor].join(' · ')),
      );
    }
    if (s.staged) {
      summary.append(
        hint('Private recovery copy ' + s.staged + ' ready until ' + time(s.stagedUntil) + '. Live data is unchanged.'),
      );
    }
    const select = el('select', { className: 'input', attrs: { 'aria-label': 'Recovery point' } });
    for (const p of s.points) {
      select.append(
        el('option', {
          text: time(p.id) + ' · ' + formatBytes(p.bytes) + ' · ' + p.build.slice(0, 8) + (p.manual ? ' · Manual' : ''),
          attrs: { value: String(p.id) },
        }),
      );
    }
    if (s.points.some((p) => p.id === this.selected)) select.value = String(this.selected);
    select.addEventListener('change', () => {
      this.selected = Number(select.value);
    });
    const disabled = blocked || !s.points.length;
    const recovery = panel(
      'Restore a point in time',
      select,
      hint('Verify checks hashes and databases. Test restore rebuilds the entire snapshot and removes the test copy. Restore keeps a private copy on the array for 24 hours. Only an offline operator can switch live data.'),
      row(
        button('Verify', (btn) => run({ action: 'verify', id: Number(select.value) }, btn, 'Verifying…'), disabled),
        button('Test restore', (btn) => run({ action: 'test', id: Number(select.value) }, btn, 'Testing…'), disabled),
        button(
          'Restore isolated copy',
          async (btn) => {
            const id = Number(select.value);
            const ok = await confirmActionModal({
              title: 'Restore isolated copy',
              message: `Restore ${time(id)} to private staging for 24 hours? Live services will keep their current data.`,
              confirmLabel: 'Restore copy',
              trigger: btn,
            });
            if (ok) run({ action: 'restore', id }, btn, 'Restoring…');
          },
          disabled || !!s.staged,
        ),
      ),
    );
    const policy = { ...s.policy };
    const labels = {
      quarters: '15-minute intervals',
      hours: 'Hours',
      days: 'Days',
      weeks: 'Weeks',
      months: 'Months',
    };
    const fields = tiers.map((k) => {
      const input = el('input', {
        className: 'input',
        attrs: { type: 'number', value: String(policy[k]), min: '1', max: String(backupLimits[k]), required: '' },
      });
      input.disabled = blocked;
      input.addEventListener('input', () => {
        this.dirty = true;
        policy[k] = input.valueAsNumber;
      });
      return el('label', {}, labels[k], input);
    });
    const retention = panel(
      'Retention',
      hint('Keep the latest point in each UTC interval. A single snapshot can satisfy several intervals. Manual copies stay at least 24 hours.'),
      el('div', { className: 'admin-live-stats-grid' }, ...fields),
      button(
        'Save retention',
        async (btn) => {
          if (!fields.every((f) => f.querySelector('input')!.reportValidity())) return;
          if (tiers.some((k) => policy[k] < s.policy[k])) {
            const ok = await confirmActionModal({
              title: 'Shorten backup retention',
              message: 'Shorter retention can remove older recovery points after the next successful backup. Continue?',
              confirmLabel: 'Shorten retention',
              danger: true,
              trigger: btn,
            });
            if (!ok) return;
          }
          run({ action: 'policy', policy }, btn, 'Saving…');
        },
        blocked,
        'primary',
      ),
    );
    this.body.replaceChildren(summary, recovery, retention);
  }
}
