import { monitorLimits, type Incident, type MonitorEvent, type MonitorPolicy, type MonitorStatus } from '@within-reason/shared';
import { el } from '../../dom.js';
import { buildStatCard } from './summary.js';
import { formatTimestamp } from './format.js';
import { buildErrorAlert, confirmActionModal } from './confirmModal.js';
import './diagnostics.css';

const time = (at: number) => formatTimestamp(at);
const hint = (text: string) => el('span', { className: 'field-hint', text });
const link = (text: string, href: string) => el('a', { text, attrs: { href } });
const row = (...nodes: HTMLElement[]) => el('div', { className: 'ops-row' }, ...nodes);
const panel = (text: string, ...nodes: HTMLElement[]) =>
  el('section', { className: 'panel ra-stack' }, el('h3', { className: 'panel-title', text }), ...nodes);

function button(
  text: string,
  run: (btn: HTMLButtonElement) => void,
  ariaLabel?: string,
) {
  const b = el('button', {
    text,
    className: 'btn btn-secondary btn-sm',
    attrs: { type: 'button', ...(ariaLabel ? { 'aria-label': ariaLabel } : {}) },
  });
  b.addEventListener('click', () => run(b));
  return b;
}

function trend(samples: MonitorStatus['samples'], key: 'memory' | 'cpu' | 'rx' | 'tx' | 'disk') {
  const values = samples.map((s) => s[key] ?? 0);
  const traffic = key === 'rx' || key === 'tx';
  const max = Math.max(traffic ? 1 : 100, ...values);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 300 56');
  svg.setAttribute('preserveAspectRatio', 'none');
  const peak = Math.max(0, ...values);
  const latest = values.at(-1) ?? 0;
  const peakLabel = traffic ? (peak / 1024).toFixed(1) + ' KiB/s' : peak + '%';
  const latestLabel = traffic ? (latest / 1024).toFixed(1) + ' KiB/s' : latest + '%';
  svg.setAttribute('role', 'img');
  svg.setAttribute(
    'aria-label',
    `${key.toUpperCase()} trend across ${values.length} samples, peak ${peakLabel}, latest ${latestLabel}`,
  );
  const line = document.createElementNS(svg.namespaceURI, 'polyline');
  line.setAttribute(
    'points',
    values.map((v, i) => (300 * i) / Math.max(1, values.length - 1) + ',' + (54 - (52 * v) / max)).join(' '),
  );
  svg.append(line);
  return el(
    'div',
    { className: 'diag-trend' },
    row(el('strong', { text: key.toUpperCase() }), hint('Peak ' + peakLabel)),
    svg,
  );
}

export class Diagnostics {
  readonly root = el('div', { className: 'ra-stack diag' });
  private message = el('div', { className: 'field-hint', attrs: { role: 'status' } });
  private errorSlot = el('div', { className: 'ra-stack' });
  private body = el('div', { className: 'ra-stack' });
  private abort = new AbortController();
  private timer?: number;
  private dirty = false;
  private polling = false;
  private mutating = false;
  private currentSearch: string;

  constructor(private tab: string, private id?: string) {
    this.currentSearch = typeof window !== 'undefined' ? (window.location?.search ?? '') : '';
    this.root.append(
      row(this.message, button('Refresh', (btn) => void this.poll(btn))),
      this.errorSlot,
      this.body,
    );
    void this.poll();
    if (tab === 'diagnostics' && typeof window !== 'undefined' && typeof window.setInterval === 'function') {
      this.timer = window.setInterval(() => {
        if (!this.dirty) void this.poll();
      }, 30000);
    }
  }

  destroy() {
    this.abort.abort();
    if (this.timer !== undefined && typeof window !== 'undefined') {
      window.clearInterval?.(this.timer);
    }
  }

  private async request(path: string, body?: object) {
    const response = await fetch('/api/v1/monitor/' + path, {
      cache: 'no-store',
      signal: this.abort.signal,
      ...(body && {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
    if (!response.ok) {
      throw Error(
        response.status === 409
          ? 'State changed. Refresh and try again.'
          : [401, 403].includes(response.status)
            ? 'Sign in with an administrator account to use diagnostics.'
            : 'Independent monitor unavailable.',
      );
    }
    return response.json();
  }

  private currentPath(): string {
    const search =
      this.tab === 'logs'
        ? this.currentSearch
        : typeof window !== 'undefined'
          ? (window.location?.search ?? '')
          : '';
    return this.tab === 'diagnostics'
      ? 'status'
      : this.tab + (this.id ? '/' + this.id : '') + search;
  }

  private renderResult(result: any, action?: string) {
    this.errorSlot.replaceChildren();
    this.body.replaceChildren();
    if (this.tab === 'diagnostics') this.overview(result);
    else if (this.tab === 'logs') this.logs(result.events);
    else if (this.id) {
      this.body.append(
        link('← All incidents', '/admin/incidents'),
        this.incident(result.incident, result.writable),
        hint('All services · five minutes before onset through five minutes after recovery'),
      );
      this.events(result.events);
    } else {
      this.body.append(
        panel(
          'Recent incidents',
          ...result.incidents.map((i: Incident) => this.incident(i, result.writable)),
          hint(result.incidents.length ? 'Showing up to 100 incidents, open first.' : 'No incidents in this retention period.'),
        ),
      );
    }
    this.dirty = false;
    this.message.textContent =
      (action ? 'Saved · ' : 'Updated ') +
      time(Date.now()) +
      (result.offline ? ' · Read only during outage' : '');
  }

  private showError(error: unknown, retry: () => void) {
    if (this.abort.signal.aborted) return;
    this.message.textContent = '';
    this.errorSlot.replaceChildren(
      buildErrorAlert(error instanceof Error ? error.message : 'Monitor unavailable', retry),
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
    this.message.textContent = 'Checking…';
    try {
      const result = await this.request(this.currentPath());
      if (this.abort.signal.aborted) return;
      this.renderResult(result);
    } catch (error) {
      this.showError(error, () => void this.poll());
    } finally {
      this.polling = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = orig;
      }
    }
  }

  private async mutate(
    action: string,
    data: object,
    btn?: HTMLButtonElement,
    busyLabel = 'Saving…',
  ) {
    if (this.mutating || this.abort.signal.aborted) return;
    this.mutating = true;
    const orig = btn?.textContent ?? '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = busyLabel;
    }
    this.message.textContent = busyLabel;
    this.errorSlot.replaceChildren();
    try {
      await this.request(action, data);
      const result = await this.request(this.currentPath());
      if (this.abort.signal.aborted) return;
      this.renderResult(result, action);
    } catch (error) {
      this.showError(error, () => void this.poll());
    } finally {
      this.mutating = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = orig;
      }
    }
  }

  private overview(s: MonitorStatus) {
    const v = s.latest;
    if (!v) {
      this.body.append(hint('Waiting for first sample…'));
      return;
    }
    const current = Date.now() - v.at < 60000;
    const details = panel(
      'Health probes',
      row(hint('Sampled ' + time(v.at)), link(s.open + ' open incidents →', '/admin/incidents')),
    );
    if (!current || !v.collector) {
      details.append(
        buildErrorAlert(current ? 'Controller sample missing' : 'Stale sample · live state unknown'),
      );
    }
    details.append(
      row(
        ...(['lobby', 'frontend', 'collector'] as const).map((k) =>
          el('span', { text: k + ' · ' + (!current ? 'unknown' : v[k] ? 'ready' : 'unavailable') }),
        ),
      ),
    );
    for (const service of v.rows) {
      const slot = service.role.startsWith('slot') ? v.app?.slots[Number(service.role.slice(4)) - 1] : undefined;
      const state = !current
        ? 'unknown'
        : slot?.busy
          ? slot.online
            ? 'occupied'
            : 'offline during game'
          : slot?.fenced
            ? 'fenced'
            : slot && service.state === 'exited'
              ? 'scaled down'
              : service.state;
      details.append(
        el(
          'div',
          { className: 'diag-service' },
          link(service.role, '/admin/logs?service=' + service.role),
          el('strong', { text: state, className: ['healthy', 'running', 'occupied'].includes(state) ? 'diag-ok' : '' }),
          hint(service.build ?? '—'),
          hint('CPU ' + (service.cpu == null ? '—' : service.cpu + '%')),
          hint('RAM ' + (service.memory == null ? '—' : service.memory + '%')),
          hint((service.restarts ?? 0) + ' restarts'),
        ),
      );
    }
    const app = v.app;
    details.append(
      hint(
        app
          ? 'Settings revision ' +
              app.revision +
              ' · ' +
              app.waiting +
              ' waiting · ' +
              app.alerts +
              ' lobby alerts · Backup ' +
              (app.verified && app.backup ? 'verified ' + time(app.backup) : 'unverified')
          : 'Lobby readings unavailable',
      ),
    );
    this.body.append(
      el(
        'div',
        { className: 'admin-live-stats-grid' },
        buildStatCard('Host CPU', v.cpu === null ? '—' : v.cpu + '%'),
        buildStatCard('Memory', v.memory + '%'),
        buildStatCard('Data disk', v.disk + '%'),
        buildStatCard('Release', v.release ?? 'Unknown'),
      ),
      details,
    );
    if (s.samples.length) {
      this.body.append(
        panel(
          'Host and edge network',
          hint('Peak samples since ' + time(s.samples[0].at) + ' · RX and TX cover the shared edge interface'),
          el('div', { className: 'diag-grid' }, ...(['cpu', 'memory', 'disk', 'rx', 'tx'] as const).map((k) => trend(s.samples, k))),
        ),
      );
    }
    const form = el('form', { className: 'ra-stack' });
    const fields = el('div', { className: 'ops-grid' });
    const names = {
      cpu: 'CPU (%)',
      disk: 'Data disk (%)',
      memory: 'Memory (%)',
      days: 'Retention (days)',
      delay: 'Fault delay (seconds)',
    };
    const policy = { ...s.policy };
    for (const key of Object.keys(monitorLimits) as (keyof MonitorPolicy)[]) {
      const [min, max] = monitorLimits[key];
      const input = el('input', {
        className: 'input',
        attrs: { type: 'number', required: '', min: String(min), max: String(max) },
      });
      input.value = String(policy[key]);
      input.disabled = !s.writable;
      input.addEventListener('input', () => {
        this.dirty = true;
        policy[key] = input.valueAsNumber;
      });
      fields.append(el('label', {}, names[key], input));
    }
    form.append(fields);
    const submitBtn = s.writable
      ? el('button', { className: 'btn btn-primary btn-sm', text: 'Save monitoring policy', attrs: { type: 'submit' } })
      : null;
    if (submitBtn) form.append(row(submitBtn));
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (policy.days < s.policy.days) {
        const ok = await confirmActionModal({
          title: 'Shorten monitoring retention',
          message: 'Shortening retention removes older monitoring history. Continue?',
          confirmLabel: 'Shorten retention',
          danger: true,
          trigger: submitBtn,
        });
        if (!ok) return;
      }
      void this.mutate('settings', { revision: s.revision, policy }, submitBtn ?? undefined, 'Saving…');
    });
    this.body.append(panel('Incident thresholds', form));
  }

  private logs(events: MonitorEvent[]) {
    const form = el('form', { className: 'ops-grid', attrs: { method: 'get', action: '/admin/logs' } });
    const query = new URLSearchParams(this.currentSearch);
    const controls = new Map<string, HTMLInputElement | HTMLSelectElement>();
    for (const [key, name] of [['service', 'Service'], ['level', 'Level'], ['q', 'Message contains']]) {
      const input =
        key === 'level'
          ? el(
              'select',
              { className: 'input', attrs: { name: key } },
              ...['', 'error', 'warning', 'info', 'audit'].map((value) =>
                el('option', { text: value || 'All levels', attrs: { value } }),
              ),
            )
          : el('input', {
              className: 'input',
              attrs: { name: key, maxlength: '80', placeholder: key === 'service' ? 'All services' : 'Category or build' },
            });
      input.value = query.get(key) ?? '';
      controls.set(key, input);
      form.append(el('label', {}, name, input));
    }
    const filterBtn = el('button', { className: 'btn btn-primary btn-sm', text: 'Filter', attrs: { type: 'submit' } });
    const clearBtn = button('Clear', () => {
      this.currentSearch = '';
      if (typeof window !== 'undefined') {
        window.history?.pushState?.(null, '', '/admin/logs');
      }
      void this.poll();
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const params = new URLSearchParams();
      for (const [key, ctrl] of controls.entries()) {
        const val = ctrl.value.trim();
        if (val) params.set(key, val);
      }
      const nextSearch = params.toString() ? '?' + params.toString() : '';
      this.currentSearch = nextSearch;
      if (typeof window !== 'undefined') {
        window.history?.pushState?.(null, '', '/admin/logs' + nextSearch);
      }
      void this.poll(filterBtn);
    });
    form.append(row(filterBtn, clearBtn));
    this.body.append(panel('Filter events', form, hint('Recognised categories and counts only. Raw log lines are discarded.')));
    this.events(events);
  }

  private events(events: MonitorEvent[]) {
    const list = panel('Timeline');
    if (!events.length) list.append(hint('No events found.'));
    for (const event of events) {
      list.append(
        el(
          'div',
          { className: 'diag-event' },
          hint(time(event.at)),
          el('strong', { text: event.service }),
          el('span', { className: 'diag-' + event.level, text: event.level }),
          el('span', { text: event.message + (event.count > 1 ? ' × ' + event.count : '') }),
        ),
      );
    }
    if (events.length === 100) {
      const query = new URLSearchParams(this.currentSearch);
      query.set('before', String(events.at(-1)!.id));
      const basePath = typeof window !== 'undefined' && window.location?.pathname ? window.location.pathname : '/admin/logs';
      list.append(link('Older events →', basePath + '?' + query));
    }
    this.body.append(list);
  }

  private incident(i: Incident, writable: boolean) {
    const card = el(
      'div',
      { className: 'diag-incident' },
      row(
        link('#' + i.id + ' · ' + i.service + ' · ' + i.reason, '/admin/incidents/' + i.id),
        el('strong', {
          text: i.closed ? 'Recovered' : i.acknowledged ? 'Acknowledged' : 'Open',
          className: i.closed ? 'diag-ok' : 'diag-warning',
        }),
      ),
      hint(
        'Opened ' +
          time(i.opened) +
          (i.closed ? ' · Recovered ' + time(i.closed) : '') +
          (i.acknowledged ? ' · Acknowledged ' + time(i.acknowledged) : ''),
      ),
    );
    if (writable && !i.closed && !i.acknowledged) {
      card.append(
        row(
          button(
            'Acknowledge',
            (btn) => void this.mutate('incidents/' + i.id + '/ack', {}, btn, 'Acknowledging…'),
            `Acknowledge incident #${i.id}: ${i.service} ${i.reason}`,
          ),
        ),
      );
    }
    return card;
  }
}
