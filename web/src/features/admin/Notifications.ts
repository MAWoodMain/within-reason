import type { Notice, NoticeView } from '@within-reason/shared';
import { el } from '../../dom.js';
import { buildStatCard } from './summary.js';
import { formatTimestamp } from './format.js';
import { buildErrorAlert } from './confirmModal.js';
import './notifications.css';

export const notificationPages = ['notifications', 'subscriptions', 'reports'];
const hint = (text: string) => el('span', { className: 'field-hint', text });
const row = (...nodes: HTMLElement[]) => el('div', { className: 'ops-row' }, ...nodes);
const panel = (title: string, ...nodes: HTMLElement[]) =>
  el('section', { className: 'panel ra-stack' }, el('h3', { className: 'panel-title', text: title }), ...nodes);
const link = (text: string, path: string) => el('a', { text, attrs: { href: '/admin/' + path } });

function button(
  text: string,
  fn: (btn: HTMLButtonElement) => void,
  disabled = false,
  tone: 'secondary' | 'primary' = 'secondary',
) {
  const node = el('button', {
    text,
    className: `btn btn-${tone} btn-sm`,
    attrs: { type: 'button' },
  });
  node.disabled = disabled;
  node.addEventListener('click', () => fn(node));
  return node;
}

function choice(values: string[], value: string) {
  const select = el('select', { className: 'input' });
  for (const v of values) select.append(el('option', { text: v, attrs: { value: v } }));
  select.value = value;
  return select;
}

const noticeKindMeta: Record<string, { label: string; tone: string }> = {
  escalated: { label: 'Critical · Escalated', tone: 'is-bad' },
  failure: { label: 'Error · Failure', tone: 'is-bad' },
  opened: { label: 'Warning · Incident opened', tone: 'is-wait' },
  approval: { label: 'Action · Approval', tone: 'is-wait' },
  recovered: { label: 'Recovered', tone: 'is-good' },
  release: { label: 'Release', tone: '' },
  report: { label: 'Report', tone: '' },
  feedback: { label: 'Feedback', tone: '' },
};

function card(n: Notice) {
  const finding = n.kind === 'feedback' ? /^feedback\/(\d+)$/.exec(n.sourceKey)?.[1] : undefined;
  const path = finding
    ? 'feedback/' + finding
    : n.incident
      ? 'incidents/' + n.incident
      : n.kind === 'approval'
        ? 'approvals'
        : n.kind === 'release'
          ? 'releases'
          : n.kind === 'failure'
            ? 'automation/history'
            : null;
  const meta = noticeKindMeta[n.kind] ?? { label: n.kind, tone: '' };
  return el(
    'article',
    { className: 'notice-entry notice-' + n.kind },
    row(
      el(
        'div',
        { className: 'notice-title-group' },
        el('span', { className: `ra-badge ${meta.tone}`.trim(), text: meta.label }),
        el('strong', { text: n.title }),
      ),
      hint(formatTimestamp(n.at)),
    ),
    el('div', { className: 'notice-text', text: n.body.split('\n/admin/')[0] }),
    row(
      hint('#' + n.id + (n.build ? ' · ' + n.build : '')),
      ...(n.delivery ? [hint('Email · ' + n.delivery + ' · ' + n.attempts + ' attempts')] : []),
      ...(path ? [link('Review →', path)] : []),
    ),
  );
}

export class NotificationPanel {
  readonly root = el('div', { className: 'ra-stack diag notices' });
  private body = el('div', { className: 'ra-stack' });
  private status = el('span', { className: 'field-hint', attrs: { role: 'status' } });
  private errorSlot = el('div', { className: 'ra-stack' });
  private abort = new AbortController();
  private polling = false;
  private mutating = false;
  private period = 'daily';
  private timer?: number;

  constructor(private tab: string) {
    this.root.append(
      row(button('Refresh', (btn) => void this.poll(btn)), this.status),
      this.errorSlot,
      this.body,
    );
    void this.poll();
    if (tab === 'notifications' && typeof window !== 'undefined' && typeof window.setInterval === 'function') {
      this.timer = window.setInterval(() => void this.poll(), 30000);
    }
  }

  destroy() {
    this.abort.abort();
    if (this.timer !== undefined && typeof window !== 'undefined') {
      window.clearInterval?.(this.timer);
    }
  }

  private async request(path: string, body?: object) {
    const res = await fetch('/api/v1/monitor/' + path, {
      cache: 'no-store',
      signal: this.abort.signal,
      ...(body && {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
    if (!res.ok) {
      throw Error(
        res.status === 409
          ? 'State changed. Refresh and review your subscription.'
          : res.status === 429
            ? 'Wait one minute before sending another test.'
            : res.status === 403
              ? 'Check your account permissions.'
              : 'Notifications unavailable. Check the monitor connection.',
      );
    }
    return res.json();
  }

  private async fetchAndRender(saved = false) {
    const v: NoticeView = await this.request('notifications');
    if (this.abort.signal.aborted) return;
    const p = v.policy;
    const save = (fields: object, btn: HTMLButtonElement, busyLabel = 'Saving…') =>
      void this.mutate({ revision: v.revision, ...fields }, btn, busyLabel);

    this.errorSlot.replaceChildren();
    this.body.replaceChildren(
      el(
        'div',
        { className: 'admin-live-stats-grid' },
        buildStatCard('Mail worker', v.mailer ? 'Ready' : 'Unavailable', v.mailer ? '' : 'is-danger'),
        buildStatCard('My emails', v.subscription),
        buildStatCard('My queue', String(v.queued)),
        buildStatCard('Failed emails', String(v.failed), v.failed ? 'is-danger' : ''),
      ),
    );
    if (this.tab === 'notifications') {
      this.body.append(
        panel(
          'Operations inbox',
          row(
            link('Alert settings', 'notifications/settings'),
            link('Health reports', 'reports'),
            link('Open incidents', 'incidents'),
          ),
          hint(
            v.items.length
              ? 'Latest 100 notices · Delivery status is personal · Refreshes every 30 seconds'
              : 'No notices yet.',
          ),
          ...v.items.map(card),
        ),
      );
    } else if (this.tab === 'subscriptions') {
      const mode = choice(['off', 'alerts', 'reports', 'all'], v.subscription);
      const minutes = el('input', {
        className: 'input',
        attrs: { type: 'number', min: '1', max: '1440', step: '1', value: String(p.escalateMinutes) },
      });
      const fields = [
        ['incidents', 'New incidents and escalation'],
        ['recovery', 'Recovery'],
        ['approvals', 'Approval requests'],
        ['failures', 'Failed repairs and rollbacks'],
        ['releases', 'Successful deployments'],
      ] as const;
      const toggles = fields.map(([key, label]) => {
        const box = el('input', { attrs: { type: 'checkbox' } });
        box.checked = p[key];
        return { key, box, node: el('label', {}, box, ' ' + label) };
      });
      this.body.append(
        panel(
          'My email subscription',
          hint('Delivery uses the verified address on your administrator account. Alerts and reports are both included with “all”.'),
          row(
            el('label', {}, 'Email me ', mode),
            button('Save subscription', (btn) => save({ action: 'subscribe', mode: mode.value }, btn), !v.writable, 'primary'),
            button(
              'Send test email',
              (btn) => save({ action: 'test' }, btn, 'Sending…'),
              !v.writable || !v.mailer || v.subscription === 'off',
            ),
          ),
          hint(v.subscribers + ' subscribed accounts · Changes apply to your account across devices.'),
        ),
        panel(
          'Shared notification rules',
          hint('These settings affect every subscriber and the shared inbox.'),
          ...toggles.map((t) => t.node),
          el('label', {}, 'Escalate once after this many minutes without acknowledgement ', minutes),
          row(
            button(
              'Save alert rules',
              (btn) => {
                const escalateMinutes = Number(minutes.value);
                if (!Number.isInteger(escalateMinutes) || escalateMinutes < 1 || escalateMinutes > 1440) {
                  this.errorSlot.replaceChildren(
                    buildErrorAlert('Escalation delay must be a whole number between 1 and 1440 minutes.'),
                  );
                  minutes.focus?.();
                  return;
                }
                save(
                  {
                    action: 'policy',
                    policy: {
                      ...p,
                      escalateMinutes,
                      ...Object.fromEntries(toggles.map((t) => [t.key, t.box.checked])),
                    },
                  },
                  btn,
                );
              },
              !v.writable,
              'primary',
            ),
            link('Report schedule', 'reports'),
          ),
        ),
      );
    } else {
      const schedule = choice(['off', 'daily', 'weekly'], p.schedule);
      const hour = choice(
        Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0') + ':00'),
        String(p.hour).padStart(2, '0') + ':00',
      );
      const preview = await this.request('reports?period=' + this.period);
      if (this.abort.signal.aborted) return;
      this.body.append(
        panel(
          'Shared report schedule',
          hint('UK local time, including summer time. Weekly reports run on Monday.'),
          row(
            el('label', {}, 'Frequency ', schedule),
            el('label', {}, 'Time ', hour),
            button(
              'Save schedule',
              (btn) => save({ action: 'policy', policy: { ...p, schedule: schedule.value, hour: parseInt(hour.value, 10) } }, btn),
              !v.writable,
              'primary',
            ),
          ),
          link('Manage my subscription', 'notifications/settings'),
        ),
        panel(
          'Preview · ' + this.period,
          row(
            ...['daily', 'weekly'].map((period) =>
              button(
                period === 'daily' ? 'Last 24 hours' : 'Last seven days',
                () => {
                  this.period = period;
                  void this.poll();
                },
                period === this.period,
              ),
            ),
          ),
          el('div', { className: 'notice-text', text: preview.summary }),
          hint('Previews do not send email. Scheduled reports appear in the inbox.'),
        ),
        panel('Recent reports', ...v.items.filter((n) => n.kind === 'report').map(card), link('All notifications', 'notifications')),
      );
    }
    this.status.textContent =
      (saved ? 'Saved · ' : 'Updated ') + formatTimestamp(Date.now()) + (v.writable ? '' : ' · Read only');
  }

  private showError(e: unknown) {
    if (this.abort.signal.aborted) return;
    this.status.textContent = '';
    this.errorSlot.replaceChildren(
      buildErrorAlert(e instanceof Error ? e.message : 'Unable to load notifications.', () => void this.poll()),
    );
  }

  private async poll(btn?: HTMLButtonElement) {
    if (this.polling || this.mutating || this.abort.signal.aborted) return;
    this.polling = true;
    const orig = btn?.textContent ?? '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Refreshing…';
    }
    this.status.textContent = 'Checking…';
    try {
      await this.fetchAndRender(false);
    } catch (e) {
      this.showError(e);
    } finally {
      this.polling = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = orig;
      }
    }
  }

  private async mutate(body: object, btn: HTMLButtonElement, busyLabel = 'Saving…') {
    if (this.mutating || this.abort.signal.aborted) return;
    this.mutating = true;
    const orig = btn.textContent ?? '';
    btn.disabled = true;
    btn.textContent = busyLabel;
    this.status.textContent = busyLabel;
    this.errorSlot.replaceChildren();
    try {
      await this.request('notifications', body);
      await this.fetchAndRender(true);
    } catch (e) {
      this.showError(e);
    } finally {
      this.mutating = false;
      btn.disabled = false;
      btn.textContent = orig;
    }
  }
}
