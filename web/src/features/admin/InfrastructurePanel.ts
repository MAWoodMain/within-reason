import { usablePorts } from '@within-reason/shared';
import { PortPool } from './PortPool.js';
import type { InfrastructureChange, InfrastructureStatus, ReleaseAction, ReleaseStatus, RuntimeSettings } from '@within-reason/shared';
import { adminInfrastructure, ApiError, requestRelease } from '../../api.js';
import { el } from '../../dom.js';
import { formatBytes, formatTimestamp } from './format.js';
import { buildStatCard } from './summary.js';
import { buildErrorAlert, confirmActionModal } from './confirmModal.js';
import './replay-analysis.css';

const hint = (text: string) => el('p', { className: 'field-hint', text });
const title = (text: string) => el('h3', { className: 'panel-title', text });
const button = (text: string, tone: 'secondary' | 'danger' = 'secondary') =>
  el('button', { className: `btn btn-${tone} btn-sm`, text, attrs: { type: 'button' } });

const fields = [
  ['maxGameServers', 'Concurrent games'],
  ['lobbyIdleTimeoutMinutes', 'Idle lobby (min)'],
  ['hostDisconnectGraceSeconds', 'Host reconnect (sec)'],
] as const;

const scalingFields = [
  ['minimum', 'Minimum workers'], ['spare', 'Spare workers'], ['idleMinutes', 'Idle shutdown (min)'],
] as const;

function portCeiling(data: InfrastructureStatus) {
  const { settings, defaults, capacity } = data;
  return settings.forwardedPorts ? usablePorts(settings.forwardedPorts, settings.scaling ? capacity : undefined).length
    : defaults.maxGameServers;
}

function historyItem(item: InfrastructureStatus['history'][number]) {
  const changes = fields.filter(([key]) => item.before[key] !== item.after[key])
    .map(([key, name]) => name + ' ' + item.before[key] + ' → ' + item.after[key]);
  if (JSON.stringify(item.before.forwardedPorts) !== JSON.stringify(item.after.forwardedPorts)) {
    changes.push('UDP ports · ' + (item.after.forwardedPorts?.map(p => p.publicPort + ' → ' + p.containerPort).join(', ') ?? 'Host defaults'));
  }
  const before = item.before.scaling;
  const after = item.after.scaling;
  if (after) {
    if (before?.automatic !== after.automatic) changes.push('Automatic scaling ' + (after.automatic ? 'on' : 'off'));
    for (const [key, name] of scalingFields) {
      if (before?.[key] !== after[key]) changes.push(name + ' ' + (before?.[key] ?? '—') + ' → ' + after[key]);
    }
  }
  return el('div', { className: 'ra-event' },
    el('strong', { text: (item.reset ? 'Restored host defaults · ' : '') + (changes.join(' · ') || 'Updated overrides') }),
    hint(formatTimestamp(item.at) + ' · ' + item.actor + ' · Revision ' + item.revision));
}

export class InfrastructurePanel {
  private readonly stats = el('div', { className: 'admin-live-stats-grid' });
  private readonly workers = el('div', { className: 'admin-live-stats-grid' });
  private readonly state = hint('Checking capacity…');
  private readonly host = hint('');
  private readonly history = el('div', { className: 'ra-stack' });
  private readonly message = el('p', { className: 'field-hint', attrs: { role: 'status' } });
  private readonly errorSlot = el('div', { className: 'ra-stack' });
  private readonly refresh = button('Reload settings');
  private readonly reset = button('Use host defaults');
  private readonly save = el('button', { className: 'btn btn-primary btn-sm', text: 'Apply changes', attrs: { type: 'submit' } });
  private readonly inputs = fields.map(() => el('input', { className: 'input',
    attrs: { type: 'number', required: '', min: '1', step: '1' } }));
  private readonly automatic = el('input', { attrs: { type: 'checkbox' } });
  private readonly limits = scalingFields.map(([key]) => el('input', { className: 'input',
    attrs: { type: 'number', min: key === 'spare' ? '0' : '1', step: '1' } }));
  private readonly scaling = el('div', { className: 'ra-stack' },
    el('label', {}, this.automatic, ' Automatic worker scaling'),
    el('div', { className: 'admin-live-stats-grid' },
      ...scalingFields.map(([, name], i) => el('label', {}, name, this.limits[i]))),
    hint('Concurrent games sets the maximum worker count. Turning scaling off keeps that many workers running. ' +
      'Only idle workers shut down. A release temporarily wakes every slot.'));
  private readonly form = el('form', { className: 'ra-stack' },
    el('div', { className: 'admin-live-stats-grid' },
      ...fields.map(([, name], i) => el('label', {}, name, this.inputs[i]))),
    this.scaling, this.host,
    hint('Capacity applies immediately to new starts. Running games keep their ports. Existing countdowns keep their deadlines.'),
    el('div', { className: 'ra-actions' }, this.save, this.reset));
  private readonly releases = el('section', { className: 'panel ra-stack' });
  private readonly feedbackSlot = el('div', { className: 'ra-stack' });
  readonly root = el('div', { className: 'ra-dashboard' },
    el('section', { className: 'panel ra-stack' },
      el('div', { className: 'ra-heading' }, title('Game servers'),
        el('div', { className: 'ra-actions' },
          el('a', { attrs: { href: '/admin/infrastructure/ports' }, text: 'Port management' }),
          el('a', { attrs: { href: '/admin/infrastructure/backups' }, text: 'Database backups' }),
          el('a', { attrs: { href: '/admin/infrastructure/map-cache' }, text: 'Map cache' }),
          this.refresh)),
      this.stats, this.state, this.workers, this.form, this.message, this.errorSlot),
    this.releases,
    el('section', { className: 'panel ra-stack' }, title('Recent settings changes'), this.history));

  private readonly controller = new AbortController();
  private timer?: ReturnType<typeof setTimeout>;
  private current?: InfrastructureStatus;
  private dirty = false;
  private resetting = false;
  private sequence = 0;

  private readonly ports?: PortPool;
  constructor(private readonly expire: () => void, private readonly page?: 'releases' | 'infrastructure' | 'ports') {
    if (page === 'ports') {
      this.ports = new PortPool(this.controller.signal, () => {
        this.dirty = true;
        this.message.textContent = 'Unsaved changes';
        this.previewPorts();
      });
      this.form.replaceChildren(this.ports.root, this.host, el('div', { className: 'ra-actions' },
        this.save, this.refresh, el('a', { text: 'Game servers', attrs: { href: '/admin/infrastructure' } })));
      this.root.replaceChildren(el('section', { className: 'panel ra-stack' }, this.form, this.message, this.errorSlot));
    }
    if (page === 'releases') this.root.replaceChildren(this.releases, this.message, this.errorSlot);
    this.releases.hidden = this.form.hidden = true;
    this.save.disabled = true;
    this.refresh.addEventListener('click', () => void this.load(undefined, true));
    this.reset.addEventListener('click', () => {
      if (!this.current) return;
      const { defaults, settings } = this.current;
      this.fill(settings.forwardedPorts ? { ...defaults, forwardedPorts: settings.forwardedPorts,
        maxGameServers: Math.min(defaults.maxGameServers, portCeiling(this.current)) } : defaults);
      this.dirty = this.resetting = true;
      this.save.disabled = false;
      this.message.textContent = settings.forwardedPorts ? 'Apply changes to restore server defaults and keep forwarded ports.' :
        'Apply changes to remove overrides and follow host defaults.';
    });
    this.form.addEventListener('input', () => {
      if (this.ports) return;
      this.dirty = true;
      this.resetting = false;
      this.save.disabled = false;
      this.message.textContent = 'Unsaved changes';
    });
    this.form.addEventListener('submit', event => {
      event.preventDefault();
      if (!this.current || this.save.disabled) return;
      if (this.ports) {
        const settings = this.previewPorts();
        if (settings) void this.load({ revision: this.current.revision, settings });
        return;
      }
      const values = { ...this.current.settings };
      fields.forEach(([key], i) => { values[key] = Number(this.inputs[i]!.value); });
      if (values.scaling) {
        values.scaling = { ...values.scaling, automatic: this.automatic.checked };
        for (const [i, [key]] of scalingFields.entries()) {
          values.scaling[key] = Number(this.limits[i]!.value);
        }
        if (values.scaling.minimum > values.maxGameServers || values.scaling.spare > values.maxGameServers) {
          this.errorSlot.replaceChildren(
            buildErrorAlert('Minimum and spare workers cannot exceed concurrent games.'),
          );
          return;
        }
      }
      this.errorSlot.replaceChildren();
      void this.load({ revision: this.current.revision, settings: this.resetting && !values.forwardedPorts ? null : values });
    });
    void this.load();
  }

  destroy() {
    this.controller.abort();
    clearTimeout(this.timer);
  }

  private renderReleases(status?: ReleaseStatus) {
    this.releases.hidden = this.page === 'infrastructure' || (!status && this.page !== 'releases');
    if (!status) {
      this.releases.replaceChildren(title('Deployments'), hint('Waiting for the release controller to report.'));
      return;
    }
    const r = status;
    const offline = Date.now() - r.heartbeat > 120000;
    const control = (
      name: string,
      action: ReleaseAction,
      disabled = false,
      danger = false,
    ) => {
      const item = button(name, danger ? 'danger' : 'secondary');
      item.disabled = disabled || offline || !!r.pending;
      item.addEventListener('click', async () => {
        if (['rollback', 'deploy', 'enable'].includes(action)) {
          const ok = await confirmActionModal({
            title: name,
            message: 'Updates to the lobby may require a reconnect. Running games keep their workers.',
            confirmLabel:
              action === 'rollback'
                ? 'Roll back'
                : action === 'deploy'
                  ? 'Deploy release'
                  : 'Enable updates',
            danger: action === 'rollback',
            trigger: item,
          });
          if (!ok) return;
        }
        item.disabled = true;
        item.textContent = 'Working…';
        this.feedbackSlot.replaceChildren();
        try {
          await requestRelease(this.controller.signal, r.revision, action);
          await this.load();
        } catch {
          this.feedbackSlot.replaceChildren(
            buildErrorAlert(
              'Request failed. Reload and check the release status.',
              () => void this.load(undefined, true),
            ),
          );
        } finally {
          item.disabled = disabled || offline || !!r.pending;
          item.textContent = name;
        }
      });
      return item;
    };
    const short = (sha?: string) => sha?.slice(0, 10) || '—';
    const health = r.services?.filter(service => service.state === 'healthy').length;
    const serviceNames: Record<string, string> = {
      gateway: 'Gateway', frontend: 'Website', replay: 'Replays', lobby: 'Lobby',
    };
    this.releases.replaceChildren(title('Rolling updates'),
      hint('Automatic updates ' + (r.automatic ? 'on' : 'off') + ' · ' +
        (r.checked ? 'Last check ' + formatTimestamp(r.checked) : 'Awaiting first check')),
      el('div', { className: 'admin-live-stats-grid' },
        buildStatCard(r.services ? 'Release' : 'Lobby', short(r.current)), buildStatCard('Candidate', short(r.candidate)),
        buildStatCard('Previous', short(r.previous))),
      ...(r.services ? [
        title('Service health'),
        hint(offline ? 'Controller offline · Last report ' + formatTimestamp(r.heartbeat) :
          health + ' of ' + r.services.length + ' healthy · Checked ' + formatTimestamp(r.heartbeat)),
        el('div', { className: 'admin-live-stats-grid' }, ...r.services.map(service =>
          buildStatCard((serviceNames[service.role] ?? service.role) + (service.sha ? ' · ' + short(service.sha) : ''),
            offline ? 'Unknown' : service.state, !offline && service.state === 'healthy' ? '' : 'is-danger'))),
        hint('Services keep their own builds. A website or replay update can leave the lobby on an earlier revision.'),
      ] : []),
      hint(offline ? 'Controller offline' : r.pending ? 'Requested · ' + r.pending : r.message),
      hint('Checks master every 10 minutes. Pausing prevents future automatic deployments. Rollback also pauses updates.'),
      el('div', { className: 'ra-actions' },
        control(r.automatic ? 'Pause automatic updates' : 'Enable automatic updates', r.automatic ? 'pause' : 'enable'),
        control('Check now', 'check', !!r.target),
        control('Deploy ' + short(r.candidate), 'deploy', !r.candidate || !!r.target),
        control('Roll back to ' + short(r.previous), 'rollback', !r.previous || r.target === r.previous, true)),
      this.feedbackSlot, ...r.history.slice(0, 5).map(hint));
  }

  private previewPorts() {
    if (!this.ports || !this.current) return;
    const { settings, capacity } = this.current;
    const forwardedPorts = this.ports.pairs;
    const maxGameServers = Math.max(1, Math.min(settings.maxGameServers, this.ports.maximum));
    const next = { ...settings, forwardedPorts, maxGameServers };
    const changes: string[] = [];
    if (maxGameServers < settings.maxGameServers) changes.push('concurrent games to ' + maxGameServers);
    if (settings.scaling) {
      next.scaling = { ...settings.scaling, minimum: Math.max(1, settings.scaling.minimum) };
      for (const key of ['minimum', 'spare'] as const) {
        if (next.scaling[key] > maxGameServers) {
          next.scaling[key] = maxGameServers;
          changes.push(key + ' workers to ' + maxGameServers);
        }
      }
    }
    this.host.textContent = (settings.scaling ? 'Provisioned container ports ' + capacity.basePort + '–' + capacity.maxPort + '. ' : '') +
      (this.ports.error ?? (changes.length ? 'Saving will reduce ' + changes.join(', ') + '.' : 'Concurrent games set to ' + maxGameServers + '.'));
    this.save.disabled = !this.dirty || !!this.ports.error;
    return this.ports.error ? undefined : next;
  }

  private fill(settings: RuntimeSettings) {
    this.scaling.hidden = !settings.scaling;
    if (settings.scaling) {
      this.automatic.checked = settings.scaling.automatic;
      for (const [i, [key]] of scalingFields.entries()) {
        this.limits[i]!.required = true;
        this.limits[i]!.value = String(settings.scaling[key]);
        this.limits[i]!.max = String(key === 'idleMinutes' ? 1440 : portCeiling(this.current!));
      }
    }
    fields.forEach(([key], i) => { this.inputs[i]!.value = String(settings[key]); });
  }

  private async load(change?: InfrastructureChange, reload = false) {
    const seq = ++this.sequence;
    clearTimeout(this.timer);
    const controls: Array<HTMLInputElement | HTMLButtonElement | HTMLFieldSetElement> = [...this.inputs, ...this.limits, this.automatic, this.reset, this.refresh, this.save];
    if (this.ports) controls.push(this.ports.root);
    if (change || reload) controls.forEach(control => { control.disabled = true; });
    if (change) this.save.textContent = 'Saving…';
    else if (reload) this.refresh.textContent = 'Reloading…';
    const active = () => !this.controller.signal.aborted && seq === this.sequence;
    try {
      const data = await adminInfrastructure(this.controller.signal, change);
      if (!active()) return;
      this.errorSlot.replaceChildren();
      const { capacity: c, system: s, settings, defaults, overrides } = data;
      if (this.ports) {
        if (!this.dirty || change || reload) {
          this.current = data;
          this.dirty = false;
          this.ports.fill(data, settings.forwardedPorts);
          this.form.hidden = false;
          this.message.textContent = change ? 'Changes saved.' : '';
        } else {
          this.ports.lock(data.reservedPorts ?? []);
          if (data.revision !== this.current?.revision) this.message.textContent = 'Settings changed elsewhere. Reload before saving.';
        }
        return;
      }
      const ceiling = portCeiling(data);
      this.stats.replaceChildren(
        buildStatCard('Reserved slots', String(c.inUse) + ' / ' + settings.maxGameServers),
        buildStatCard('Available', String(c.available)),
        buildStatCard('Host load · 1 min', s.loadAvg1m.toFixed(2) + ' · ' + s.cpuCount + ' cores'),
        buildStatCard('Host memory free', formatBytes(s.freeMemBytes) + ' / ' + formatBytes(s.totalMemBytes)),
        buildStatCard('Lobby memory', formatBytes(s.processRssBytes)));
      if (data.performance) {
        const { apiMs, eventLoopDelayMs, gameWrites } = data.performance;
        for (const [label, timing] of [['API', apiMs], ['Event loop delay', eventLoopDelayMs]] as const) {
          this.stats.append(buildStatCard(label + ' · p95 / max (' + timing.samples + ' samples)',
            timing.samples ? timing.p95 + ' / ' + timing.max + ' ms' : 'Collecting…'));
        }
        if (gameWrites) this.stats.append(
          buildStatCard('Game saves · pending / failed since startup', gameWrites.pending + ' / ' + gameWrites.failures),
          buildStatCard('Database busy · retries / timeouts since startup', gameWrites.busyRetries + ' / ' + gameWrites.busyErrors));
      }
      this.state.textContent = (c.inUse > settings.maxGameServers ? 'Draining · New games wait until usage falls below the limit. ' : '') +
        (settings.forwardedPorts ? 'Forwarded UDP ports · ' + settings.forwardedPorts.length : 'UDP ' + c.basePort + '–' + c.maxPort + ' · Host ceiling ' + ceiling) + ' · Refreshes every 10 seconds';
      this.renderReleases(data.releases);
      const workers = data.workers;
      const pool = data.releases?.pool;
      if (pool && workers && !data.releases?.target) {
        this.state.textContent += ' · Target ' + pool.target + ' · ' + pool.message;
        this.workers.replaceChildren(...pool.slots.map(slot => {
          const port = c.basePort + slot.slot - 1;
          const worker = workers.find(w => w.port === port);
          const stopped = slot.state === 'exited' && !worker?.online;
          const state = worker?.online ? worker.phase : stopped ? 'Stopped' : 'Awaiting heartbeat';
          const card = buildStatCard('UDP ' + port + ' · ' + (worker?.build || slot.build || '—').slice(0, 10),
            state, stopped || worker?.compatible && worker.online ? '' : 'is-danger');
          if (slot.state === 'running') {
            const minutes = Math.max(0, Math.floor((Date.now() - slot.started) / 60000));
            card.append(hint('CPU ' + (slot.cpu ?? '—') + ' · RAM ' + (slot.memory ?? '—') +
              ' · Up ' + Math.floor(minutes / 60) + 'h ' + minutes % 60 + 'm'));
          }
          return card;
        }));
      } else this.workers.replaceChildren(...(workers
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
        this.inputs[0]!.max = String(ceiling);
        this.inputs[1]!.max = String(Math.max(1440, defaults.lobbyIdleTimeoutMinutes));
        this.inputs[2]!.max = String(Math.max(3600, defaults.hostDisconnectGraceSeconds));
        this.host.textContent = ceiling === 0 ? 'No forwarded worker ports. Add a mapping in Port management.' : 'Maximum ' + ceiling + ' concurrent games · Host defaults · ' + defaults.maxGameServers + ' games · ' +
          defaults.lobbyIdleTimeoutMinutes + ' min idle · ' + defaults.hostDisconnectGraceSeconds + ' sec reconnect' +
          ((overrides.maxGameServers ?? 0) > ceiling ? ' · Saved limit capped by host' : '');
        this.message.textContent = change ? 'Changes saved.' : '';
      } else if (data.revision !== this.current?.revision) {
        this.message.textContent = 'Settings changed elsewhere. Reload settings to discard your edits and see the latest values.';
      }
    } catch (error) {
      if (!active()) return;
      if (error instanceof ApiError && error.status === 401) return this.expire();
      this.message.textContent = '';
      this.errorSlot.replaceChildren(
        buildErrorAlert(
          error instanceof ApiError ? error.message : 'Unable to refresh infrastructure. Retry shortly.',
          () => void this.load(undefined, true),
        ),
      );
    } finally {
      if (active()) {
        controls.forEach(control => { control.disabled = false; });
        this.save.textContent = 'Apply changes';
        this.refresh.textContent = 'Reload settings';
        this.save.disabled = !this.dirty;
        this.previewPorts();
        this.timer = setTimeout(() => void this.load(), 10_000);
      }
    }
  }
}
