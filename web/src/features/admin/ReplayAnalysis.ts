import type { ReplayServiceStatus, ReplaySettings } from '@within-reason/shared';
import { adminReplayAnalysis, ApiError } from '../../api.js';
import { el } from '../../dom.js';
import { formatBytes } from './format.js';
import './replay-analysis.css';

const hint = (text: string) => el('p', { className: 'field-hint', text });
const title = (text: string) => el('h4', { className: 'admin-section-heading', text });
const section = (...parts: HTMLElement[]) => el('section', { className: 'panel ra-stack' }, ...parts);
const badge = (text: string, tone = '') => el('span', { className: 'ra-badge ' + tone, text });

function metric(name: string, value: string | number) {
  return el('div', { className: 'admin-stat-card' },
    el('span', { className: 'admin-stat-label', text: name }),
    el('strong', { className: 'admin-stat-value', text: value.toLocaleString() }));
}

function facts(...pairs: [string, string][]) {
  return el('dl', { className: 'ra-lines' }, ...pairs.flatMap(([name, text]) =>
    [el('dt', { text: name }), el('dd', { text })]));
}

function bars(rows: { label: string; count: number }[], maps = false) {
  const max = Math.max(1, ...rows.map(row => row.count));
  return el('div', { className: 'ra-bars' }, ...rows.map(({ label, count }) => {
    const fill = el('span', { className: 'ra-bar-fill' });
    fill.style.width = 100 * count / max + '%';
    return el('div', { className: 'ra-bar' },
      maps && count ? el('a', { text: label, attrs: {
        href: '/#strategies?map=' + encodeURIComponent(label), target: '_blank', rel: 'noopener',
      } }) : el('span', { text: label }),
      el('span', { className: 'ra-bar-track', attrs: { 'aria-hidden': 'true' } }, fill),
      el('strong', { text: count.toLocaleString() }));
  }));
}

const when = (ms: number | null) => ms == null ? '—' :
  new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

const reasons = {
  unconfigured: 'Worker access is not configured',
  disabled: 'Collection is off',
  live: 'Paused for live games',
  cooldown: 'Cooling down after live play',
  maintenance: 'Paused for maintenance',
  capacity: 'Waiting for server storage',
};

function overview(s: ReplayServiceStatus) {
  const online = s.lastSeen != null && s.now - s.lastSeen <= 60_000;
  const task = s.active?.kind === 'discover' ? 'Discovering public duels' :
    s.active ? 'Analysing ' + (s.active.map ?? 'a duel') :
    s.importedToday >= s.settings.dailyLimit ? 'Daily limit reached' : 'Ready';
  const state = s.blocked ? reasons[s.blocked] : online ? task : 'Waiting for worker';
  return section(
    el('div', { className: 'ra-heading' },
      el('div', { className: 'ra-heading-row' },
        el('h3', { className: 'panel-title', text: state }),
        badge(online ? 'Worker online' : 'Worker offline', online ? 'is-good' : 'is-wait')),
      el('time', { text: 'Updated ' + when(s.now) })),
    el('div', { className: 'admin-analytics-strip' },
      metric('Queued', s.queued), metric('Retrying', s.retrying),
      metric('Today · UTC', s.importedToday + ' / ' + s.settings.dailyLimit),
      metric('Imports · 24h', s.imported24h), metric('Failures · 24h', s.failed24h)),
    el('div', { className: 'ra-columns' },
      facts(['Worker last seen', when(s.lastSeen)], ['Task started', when(s.active?.started ?? null)]),
      facts(['Last scan', when(s.lastScan)], ['Next scan', when(s.nextScan)])));
}

function library({ library: data, storageBytes }: ReplayServiceStatus) {
  const maps = [...data.maps].sort((a, b) => b.games - a.games || a.map.localeCompare(b.map));
  return el('div', { className: 'ra-stack' },
    section(
      el('div', { className: 'ra-heading' }, title('Strategy library'),
        el('a', { text: 'Browse games ↗', attrs: { href: '/#strategies', target: '_blank', rel: 'noopener' } })),
      facts(['Games', data.games.toLocaleString()], ['Maps with games', String(maps.filter(m => m.games).length)],
        ['Library storage', formatBytes(data.bytes)],
        ['Worker storage', storageBytes == null ? 'Unknown' : formatBytes(storageBytes)]),
      title('OpenSkill distribution'),
      hint('Games grouped by the higher pregame BAR rating in each duel.'),
      data.ratings.length ? bars(data.ratings.map(r => ({ label: r.label, count: r.games }))) : hint('No ratings yet.')),
    section(title('Games by map'),
      maps.length ? bars(maps.map(m => ({ label: m.map, count: m.games })), true) : hint('No maps yet.')));
}

function activity(s: ReplayServiceStatus) {
  const quarantine = Object.entries(s.quarantine).map(([key, count]) => ({ label: key.replaceAll('_', ' '), count }));
  return el('div', { className: 'ra-stack' },
    section(title('Upcoming duels'),
      s.upcoming.length ? facts(...s.upcoming.map(({ map, rating, uncertainty }): [string, string] =>
        [map, rating.toFixed(1) + ' · σ ' + uncertainty.toFixed(1)])) : hint('No duels waiting.'),
      hint('Pregame BAR rating and OpenSkill uncertainty (σ) for the higher-rated seat.')),
    section(title('Recent activity'),
      ...s.recent.map(event => el('div', { className: 'ra-event' },
        el('div', { className: 'ra-heading' },
          el('strong', { text: event.map || (event.kind === 'discover' ? 'Public duel scan' : 'Replay playback') }),
          el('time', { text: when(event.time) })),
        hint(event.reason.replaceAll('_', ' ')))),
      ...(!s.recent.length ? [hint('No activity yet.')] : [])),
    section(title('Quarantine'),
      hint('Exclusions from the latest scan and processing failures in the last 24 hours.'),
      quarantine.length ? bars(quarantine) : hint('No exclusions reported.'),
      title('Map and build review'),
      s.reviews.length ? facts(...s.reviews.map(r =>
        [r.map + ' · ' + r.build, r.count.toLocaleString()] as [string, string])) : hint('No versions awaiting review.')));
}

function button(text: string, primary = false) {
  return el('button', { className: 'btn btn-sm ' + (primary ? 'btn-primary' : 'btn-secondary'),
    text, attrs: { type: primary ? 'submit' : 'button' } });
}

function numeric(min: number, max: number, step = '1') {
  return el('input', { className: 'input', attrs: { type: 'number', required: '', min: String(min), max: String(max), step } });
}

export class ReplayAnalysis {
  private readonly summary = el('div', {}, hint('Checking the replay worker…'));
  private readonly queue = el('div');
  private readonly cache = el('div');
  private readonly coverage = el('div');
  private readonly message = el('p', { className: 'field-hint', attrs: { role: 'status' } });
  private readonly refresh = button('Refresh');
  private readonly scan = button('Request scan');
  private readonly save = button('Save settings', true);
  private readonly enabled = el('input', { attrs: { type: 'checkbox' } });
  private readonly rating = numeric(0, 100, 'any');
  private readonly interval = numeric(30, 10080);
  private readonly limit = numeric(1, 100);
  private readonly form = el('form', { className: 'ra-settings' },
    el('label', {}, this.enabled, 'Enable collection'),
    el('label', {}, 'Min. BAR rating', this.rating),
    el('label', {}, 'Scan interval (min)', this.interval),
    el('label', {}, 'Daily import limit', this.limit),
    this.save);
  readonly root = el('div', { className: 'ra-dashboard' },
    this.summary,
    section(el('div', { className: 'ra-heading' }, title('Public replay collection'),
      el('div', { className: 'ra-actions' }, this.refresh, this.scan)),
      hint('High-rated ranked duels and less represented maps get priority. Live games take precedence over background work.'),
      this.form,
      hint('Saving interrupts the current task. A scan uses the saved settings. The daily limit resets at midnight UTC.'),
      this.message),
    this.cache,
    el('div', { className: 'ra-columns' }, this.queue, this.coverage));

  private readonly controller = new AbortController();
  private timer?: number;
  private dirty = false;
  private busy = false;
  private settings?: ReplaySettings;
  private libraryKey = '';

  constructor(private readonly expire: () => void) {
    this.form.hidden = true;
    this.scan.disabled = true;
    this.refresh.addEventListener('click', () => void this.load());
    this.scan.addEventListener('click', () => void this.load('scan'));
    this.save.disabled = true;
    this.form.addEventListener('input', () => {
      this.dirty = true;
      this.save.disabled = this.busy;
    });
    this.form.addEventListener('submit', event => {
      event.preventDefault();
      if (!this.settings) return;
      void this.load({
        enabled: this.enabled.checked,
        minRating: Number(this.rating.value),
        intervalMinutes: Number(this.interval.value),
        dailyLimit: Number(this.limit.value),
      });
    });
    void this.load();
  }

  destroy() {
    this.controller.abort();
    window.clearTimeout(this.timer);
  }

  private async load(change?: ReplaySettings | 'scan' | {preload:boolean}) {
    const { signal } = this.controller;
    if (signal.aborted || this.busy) return;
    window.clearTimeout(this.timer);
    this.busy = true;
    this.scan.disabled = this.refresh.disabled = this.save.disabled = true;
    const saving = typeof change === 'object' && 'minRating' in change;
    const inputs = [this.enabled, this.rating, this.interval, this.limit];
    const locked = this.enabled.disabled;
    if (saving) inputs.forEach(input => { input.disabled = true; });
    try {
      const s = await adminReplayAnalysis(signal, change);
      if (signal.aborted) return;
      this.summary.replaceChildren(overview(s));
      if (s.mapCache) {
        const c = s.mapCache;
        const toggle = button(c.enabled ? 'Stop preloading' : 'Preload all maps');
        toggle.addEventListener('click', () => void this.load({preload: !c.enabled}));
        this.cache.replaceChildren(section(
          el('div',{className:'ra-heading'},title('Shared map cache'),toggle),
          hint('Preload the live BAR catalogue for all game servers and replay analysis. Allow about 25 GiB. Stopping keeps downloaded maps.'),
          facts(['Status',c.phase],['Verified this scan',c.ready+' / '+c.total],
            ['Verified size',formatBytes(c.bytes)],['Failed',String(c.failed)])));
      }
      this.queue.replaceChildren(activity(s));
      const key = JSON.stringify([s.library, s.storageBytes]);
      if (this.libraryKey !== key) {
        this.coverage.replaceChildren(library(s));
        this.libraryKey = key;
      }
      this.settings = s.settings;
      this.enabled.disabled = s.blocked === 'unconfigured' && !s.settings.enabled;
      this.form.hidden = false;
      if (saving || !this.dirty) {
        this.enabled.checked = s.settings.enabled;
        this.rating.value = String(s.settings.minRating);
        this.interval.value = String(s.settings.intervalMinutes);
        this.limit.value = String(s.settings.dailyLimit);
        this.dirty = false;
      }
      this.message.className = 'field-hint';
      this.message.textContent = saving ? 'Settings saved.' :
        change === 'scan' ? 'Scan requested. Live games still take priority.' : '';
    } catch (err) {
      if (signal.aborted) return;
      if (err instanceof ApiError && err.status === 401) return this.expire();
      this.message.className = 'field-hint ra-error';
      this.message.textContent = change ? 'Could not confirm this change. Refresh to check the saved settings.' :
        'Could not refresh replay status. Check the last update time before acting.';
    } finally {
      if (!signal.aborted) {
        this.busy = false;
        this.refresh.disabled = false;
        this.save.disabled = !this.dirty;
        this.scan.disabled = !this.settings?.enabled;
        if (saving) {
          this.rating.disabled = this.limit.disabled = this.interval.disabled = false;
          if (this.dirty) this.enabled.disabled = locked;
        }
        this.timer = window.setTimeout(() => void this.load(), 30_000);
      }
    }
  }
}
