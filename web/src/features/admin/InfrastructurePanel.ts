import type { InfrastructureChange, InfrastructureStatus, RuntimeSettings } from '@within-reason/shared';
import { adminInfrastructure, ApiError } from '../../api.js';
import { el } from '../../dom.js';
import { formatBytes } from './format.js';
import { buildStatCard } from './summary.js';
import './replay-analysis.css';

const hint = (text: string) => el('p', { className: 'field-hint', text });
const title = (text: string) => el('h3', { className: 'panel-title', text });
const button = (text: string) => el('button', { className: 'btn btn-secondary btn-sm', text, attrs: { type: 'button' } });
const fields = [
  ['maxGameServers', 'Concurrent games'],
  ['lobbyIdleTimeoutMinutes', 'Idle lobby (min)'],
  ['hostDisconnectGraceSeconds', 'Host reconnect (sec)'],
] as const;

function historyItem(item: InfrastructureStatus['history'][number]) {
  const changes = fields.filter(([key]) => item.before[key] !== item.after[key])
    .map(([key, name]) => name + ' ' + item.before[key] + ' → ' + item.after[key]);
  return el('div', { className: 'ra-event' },
    el('strong', { text: (item.reset ? 'Restored host defaults · ' : '') + (changes.join(' · ') || 'Updated overrides') }),
    hint(new Date(item.at).toLocaleString() + ' · ' + item.actor + ' · Revision ' + item.revision));
}

export class InfrastructurePanel {
  private readonly stats = el('div', { className: 'admin-live-stats-grid' });
  private readonly workers = el('div', { className: 'admin-live-stats-grid' });
  private readonly state = hint('Checking capacity…');
  private readonly host = hint('');
  private readonly history = el('div', { className: 'ra-stack' });
  private readonly message = el('p', { className: 'field-hint', attrs: { role: 'status' } });
  private readonly refresh = button('Reload settings');
  private readonly reset = button('Use host defaults');
  private readonly save = el('button', { className: 'btn btn-primary', text: 'Apply changes', attrs: { type: 'submit' } });
  private readonly inputs = fields.map(() => el('input', { className: 'input',
    attrs: { type: 'number', required: '', min: '1', step: '1' } }));
  private readonly form = el('form', { className: 'ra-stack' },
    el('div', { className: 'admin-live-stats-grid' },
      ...fields.map(([, name], i) => el('label', {}, name, this.inputs[i]))),
    this.host,
    hint('Capacity applies immediately to new starts. Running games keep their ports. Existing countdowns keep their deadlines.'),
    el('div', { className: 'ra-actions' }, this.save, this.reset));
  readonly root = el('div', { className: 'ra-dashboard' },
    el('section', { className: 'panel ra-stack' },
      el('div', { className: 'ra-heading' }, title('Game servers'), this.refresh),
      this.stats, this.state, this.workers, this.form, this.message),
    el('section', { className: 'panel ra-stack' }, title('Recent settings changes'), this.history));

  private readonly controller = new AbortController();
  private timer?: ReturnType<typeof setTimeout>;
  private current?: InfrastructureStatus;
  private dirty = false;
  private resetting = false;
  private sequence = 0;

  constructor(private readonly expire: () => void) {
    this.form.hidden = true;
    this.save.disabled = true;
    this.refresh.addEventListener('click', () => void this.load(undefined, true));
    this.reset.addEventListener('click', () => {
      if (!this.current) return;
      this.fill(this.current.defaults);
      this.dirty = this.resetting = true;
      this.save.disabled = false;
      this.message.textContent = 'Apply changes to remove overrides and follow host defaults.';
    });
    this.form.addEventListener('input', () => {
      this.dirty = true;
      this.resetting = false;
      this.save.disabled = false;
      this.message.textContent = 'Unsaved changes';
    });
    this.form.addEventListener('submit', event => {
      event.preventDefault();
      if (!this.current || this.save.disabled) return;
      const values = { ...this.current.settings };
      fields.forEach(([key], i) => { values[key] = Number(this.inputs[i]!.value); });
      void this.load({ revision: this.current.revision, settings: this.resetting ? null : values });
    });
    void this.load();
  }

  destroy() {
    this.controller.abort();
    clearTimeout(this.timer);
  }

  private fill(settings: RuntimeSettings) {
    fields.forEach(([key], i) => { this.inputs[i]!.value = String(settings[key]); });
  }

  private async load(change?: InfrastructureChange, reload = false) {
    const seq = ++this.sequence;
    clearTimeout(this.timer);
    const controls = [...this.inputs, this.reset, this.refresh, this.save];
    if (change || reload) controls.forEach(control => { control.disabled = true; });
    const active = () => !this.controller.signal.aborted && seq === this.sequence;
    try {
      const data = await adminInfrastructure(this.controller.signal, change);
      if (!active()) return;
      const { capacity: c, system: s, settings, defaults, overrides } = data;
      this.stats.replaceChildren(
        buildStatCard('Reserved slots', String(c.inUse) + ' / ' + settings.maxGameServers),
        buildStatCard('Available', String(c.available)),
        buildStatCard('Host load · 1 min', s.loadAvg1m.toFixed(2) + ' · ' + s.cpuCount + ' cores'),
        buildStatCard('Host memory free', formatBytes(s.freeMemBytes) + ' / ' + formatBytes(s.totalMemBytes)),
        buildStatCard('Lobby memory', formatBytes(s.processRssBytes)));
      this.state.textContent = (c.inUse > settings.maxGameServers ? 'Draining · New games wait until usage falls below the limit. ' : '') +
        'UDP ' + c.basePort + '–' + c.maxPort + ' · Host ceiling ' + defaults.maxGameServers + ' · Refreshes every 10 seconds';
      const workers = data.workers;
      this.workers.replaceChildren(...(workers
        ? workers.map(worker => buildStatCard(
          'UDP ' + worker.port + ' · ' + worker.build.slice(0, 10),
          (!worker.online ? 'Offline or draining · ' : !worker.compatible ? 'Different build · ' : '') + worker.phase,
          worker.online && worker.compatible ? '' : 'is-danger'))
        : [hint('Local execution · Restarting this lobby stops active games.')]));
      if (workers) {
        const ready = workers.filter(worker => worker.online && worker.compatible).length;
        this.state.textContent += ' · ' + ready + ' compatible workers online';
      }
      this.history.replaceChildren(...(data.history.length ? data.history.map(historyItem) : [hint('No settings changes yet.')]));
      if (!this.dirty || change || reload) {
        this.current = data;
        this.fill(settings);
        this.dirty = this.resetting = false;
        this.form.hidden = false;
        this.inputs[0]!.max = String(defaults.maxGameServers);
        this.inputs[1]!.max = String(Math.max(1440, defaults.lobbyIdleTimeoutMinutes));
        this.inputs[2]!.max = String(Math.max(3600, defaults.hostDisconnectGraceSeconds));
        this.host.textContent = 'Host defaults · ' + defaults.maxGameServers + ' games · ' +
          defaults.lobbyIdleTimeoutMinutes + ' min idle · ' + defaults.hostDisconnectGraceSeconds + ' sec reconnect' +
          ((overrides.maxGameServers ?? 0) > defaults.maxGameServers ? ' · Saved limit capped by host' : '');
        this.message.textContent = change ? 'Changes saved.' : '';
      } else if (data.revision !== this.current?.revision) {
        this.message.textContent = 'Settings changed elsewhere. Reload settings to discard your edits and see the latest values.';
      }
    } catch (error) {
      if (!active()) return;
      if (error instanceof ApiError && error.status === 401) return this.expire();
      this.message.textContent = error instanceof ApiError ? error.message : 'Unable to refresh infrastructure. Retry shortly.';
    } finally {
      if (active()) {
        controls.forEach(control => { control.disabled = false; });
        this.save.disabled = !this.dirty;
        this.timer = setTimeout(() => void this.load(), 10_000);
      }
    }
  }
}
