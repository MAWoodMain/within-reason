import type { MapCacheCommand, MapCacheReport } from '@within-reason/shared';
import { adminMapCache, ApiError } from '../../api.js';
import { el } from '../../dom.js';
import { formatBytes, formatTimestamp } from './format.js';
import { buildErrorAlert, confirmActionModal } from './confirmModal.js';
import './replay-analysis.css';
import './map-cache.css';

const MIN_PRELOAD_FREE_BYTES = 26 * 1024 ** 3;
const hint = (text: string) => el('p', { className: 'field-hint', text });
const heading = (text: string) => el('h3', { className: 'admin-section-heading', text });

function button(
  text: string,
  run: (btn: HTMLButtonElement) => void,
  disabled = false,
  tone: 'secondary' | 'primary' | 'danger' = 'secondary',
) {
  const b = el('button', {
    className: `btn btn-${tone} btn-sm`,
    attrs: { type: 'button' },
    text,
  });
  b.disabled = disabled;
  b.addEventListener('click', () => run(b));
  return b;
}

const row = (...children: HTMLElement[]) => el('div', { className: 'ra-actions' }, ...children);
const card = (label: string, value: string) =>
  el(
    'div',
    { className: 'admin-stat-card' },
    el('span', { className: 'admin-stat-label', text: label }),
    el('strong', { className: 'admin-stat-value', text: value }),
  );

export class MapCachePanel {
  private controller = new AbortController();
  private timer?: number;
  private polling = false;
  private mutating = false;
  private data?: MapCacheReport;
  private status = el('div', { className: 'ra-stack' });
  private notice = el('div', { className: 'ra-stack' });
  private query = el('input', {
    className: 'input input-sm',
    attrs: {
      type: 'search',
      placeholder: 'Search maps or filenames',
      'aria-label': 'Search maps',
    },
  });
  private failures = el('input', { attrs: { type: 'checkbox' } });
  private table = el('div', { className: 'map-cache-list' });
  private cleanup = el('div', { className: 'ra-stack' });
  private confirm = el('div', { className: 'ra-stack' });
  readonly root = el(
    'div',
    { className: 'ra-dashboard' },
    el('section', { className: 'panel ra-stack' }, this.status, this.notice),
    el(
      'section',
      { className: 'panel ra-stack' },
      el(
        'div',
        { className: 'ra-heading' },
        heading('Map archives'),
        row(this.query, el('label', { className: 'admin-filter-toggle' }, this.failures, ' Failed only')),
      ),
      this.table,
    ),
    el(
      'section',
      { className: 'panel ra-stack' },
      heading('Cache cleanup'),
      hint('Preview verified archives that have left the catalogue. Clearing all verified maps requires preloading to be off. Local additions and campaign files stay in place.'),
      this.cleanup,
      this.confirm,
    ),
  );

  constructor(private expire: () => void) {
    this.notice.append(el('p', { attrs: { role: 'status' }, className: 'field-hint', text: 'Checking storage…' }));
    this.query.addEventListener('input', () => this.renderMaps());
    this.failures.addEventListener('change', () => this.renderMaps());
    void this.poll();
  }

  destroy() {
    this.controller.abort();
    if (this.timer !== undefined) window.clearTimeout(this.timer);
  }

  private scheduleNext() {
    if (this.timer !== undefined) window.clearTimeout(this.timer);
    if (!this.controller.signal.aborted) {
      this.timer = window.setTimeout(
        () => void this.poll(),
        this.data?.running ? 3000 : 30000,
      );
    }
  }

  private renderMaps() {
    const s = this.data;
    if (!s) return;
    const q = (this.query.value || '').trim().toLowerCase();
    const matches = s.maps.filter(
      (m) =>
        (!this.failures.checked || m.error) &&
        (m.name + ' ' + m.file).toLowerCase().includes(q),
    );
    this.table.replaceChildren(
      ...matches.map((m) => {
        const action = (label: string, op: 'verify' | 'download') => {
          const b = button(
            label,
            (btn) => void this.runCommand({ action: op, file: m.file }, btn, op === 'verify' ? 'Verifying…' : 'Downloading…'),
            s.running,
          );
          b.setAttribute('aria-label', label + ' ' + m.name);
          return b;
        };
        return el(
          'div',
          { className: 'map-cache-item' },
          el('div', {}, el('strong', { text: m.name }), hint(m.file + ' · ' + formatBytes(m.bytes))),
          el('span', {
            className: 'ra-badge ' + (m.error ? 'is-bad' : m.state === 'verified' ? 'is-good' : ''),
            text: m.error || m.state,
          }),
          row(action('Verify', 'verify'), action(m.bytes ? 'Re-download' : 'Download', 'download')),
        );
      }),
    );
    if (!matches.length) {
      this.table.append(
        hint(s.maps.length ? 'No matching maps.' : 'Refresh the catalogue to see individual maps.'),
      );
    }
  }

  private applyReport(s: MapCacheReport, command?: MapCacheCommand) {
    this.data = s;
    const toggle = button(
      s.enabled ? 'Stop preloading' : 'Preload all maps',
      async (btn) => {
        if (!s.enabled && s.freeBytes < MIN_PRELOAD_FREE_BYTES) {
          const ok = await confirmActionModal({
            title: 'Low free disk space',
            message: `Only ${formatBytes(s.freeBytes)} is currently free. At least 26.0 GiB of free space is recommended to preload all maps. Start preloading anyway?`,
            confirmLabel: 'Preload anyway',
            danger: true,
            trigger: btn,
          });
          if (!ok) return;
        }
        void this.runCommand(
          { action: s.enabled ? 'disable' : 'enable' },
          btn,
          s.enabled ? 'Stopping…' : 'Starting…',
        );
      },
    );
    const refresh = button(
      'Refresh catalogue',
      (btn) => void this.runCommand({ action: 'refresh' }, btn, 'Refreshing…'),
      s.running,
    );
    const progress = el('progress', {
      attrs: {
        max: String(s.total || 1),
        value: String(s.ready + s.failed),
        'aria-label': 'Catalogue checked',
      },
    });
    this.status.replaceChildren(
      el('div', { className: 'ra-heading' }, heading('Shared map cache'), row(refresh, toggle)),
      hint(
        'Automatic preload is ' +
          (s.enabled
            ? 'on. New maps download daily while idle. Stopping keeps existing files.'
            : 'off. Refresh checks existing files. Allow 26 GiB free to preload all maps.'),
      ),
      el(
        'div',
        { className: 'admin-live-stats-grid' },
        card('Verified', s.ready + ' / ' + s.total),
        card('Failed', String(s.failed)),
        card('Map storage', formatBytes(s.diskBytes)),
        card('Free space', formatBytes(s.freeBytes)),
      ),
      el(
        'div',
        { className: 'ra-heading' },
        el('strong', { text: s.phase + (s.active ? ' · ' + s.active : '') }),
        s.active && s.received
          ? hint(formatBytes(s.received) + (s.expected ? ' / ' + formatBytes(s.expected) : ''))
          : hint(s.refreshed ? 'Catalogue fetched ' + formatTimestamp(s.refreshed) : ''),
      ),
      progress,
    );
    this.renderMaps();
    const preview = (action: 'unused' | 'clear', btn: HTMLButtonElement) =>
      void this.runCommand({ action }, btn, 'Checking…');
    this.cleanup.replaceChildren(
      row(
        button('Preview unused versions', (btn) => preview('unused', btn), s.running),
        button('Preview full cleanup', (btn) => preview('clear', btn), s.enabled || s.running),
      ),
    );
    if (s.preview && (command?.action === 'clear' || command?.action === 'unused')) {
      const { files, token, bytes } = s.preview;
      this.confirm.replaceChildren(
        heading(files.length + ' archives · ' + formatBytes(bytes)),
        el('div', { className: 'map-cache-preview' }, ...files.map(hint)),
        row(
          button('Cancel', () => this.confirm.replaceChildren()),
          button(
            'Delete listed archives',
            (btn) => void this.runCommand({ action: command.action, confirm: token }, btn, 'Deleting…'),
            !files.length,
            'danger',
          ),
        ),
      );
    }
    if (s.removed !== undefined) {
      this.notice.replaceChildren(
        el('p', { attrs: { role: 'status' }, className: 'field-hint', text: 'Removed ' + s.removed + ' archives.' }),
      );
    } else {
      this.notice.replaceChildren();
    }
  }

  private handleError(e: unknown, retry: () => void) {
    if (this.controller.signal.aborted) return;
    if (e instanceof ApiError && e.status === 401) return this.expire();
    const msg = e instanceof ApiError ? e.message : 'Could not load map cache. Retrying shortly.';
    this.notice.replaceChildren(buildErrorAlert(msg, retry));
    this.confirm.replaceChildren();
  }

  private async poll() {
    if (this.polling || this.mutating || this.controller.signal.aborted) return;
    this.polling = true;
    if (this.timer !== undefined) window.clearTimeout(this.timer);
    try {
      const s = await adminMapCache(this.controller.signal);
      if (this.controller.signal.aborted) return;
      this.applyReport(s);
    } catch (e) {
      this.handleError(e, () => void this.poll());
    } finally {
      this.polling = false;
      this.scheduleNext();
    }
  }

  private async runCommand(
    command: MapCacheCommand,
    btn?: HTMLButtonElement,
    busyLabel = 'Working…',
  ) {
    if (this.mutating || this.controller.signal.aborted) return;
    this.mutating = true;
    if (this.timer !== undefined) window.clearTimeout(this.timer);
    const originalText = btn?.textContent ?? '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = busyLabel;
    }
    this.confirm.replaceChildren();
    try {
      const s = await adminMapCache(this.controller.signal, command);
      if (this.controller.signal.aborted) return;
      this.applyReport(s, command);
    } catch (e) {
      this.handleError(e, () => void this.poll());
    } finally {
      this.mutating = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = originalText;
      }
      this.scheduleNext();
    }
  }
}
