import {
  type AdminMatchesQuery,
  type AdminMatchesListResponse,
  type CustomGameMode,
  type MatchArchiveMeta,
  CUSTOM_GAME_MODES,
  isCustomGameMode,
} from '@within-reason/shared';
import { fetchAdminMatches, getAdminMatchBundleUrl, getAdminMatchReplayUrl } from '../../api.js';
import { el } from '../../dom.js';
import { shortModeName } from '../../gameModes.js';
import { formatDurationShort } from '../../components/PostGameInterview.js';
import { formatDateCompact, formatModeBadge, formatMatchOutcome } from './format.js';

export class ArchiveList {
  constructor(
    private readonly refreshDashboard: () => Promise<void>,
    private readonly selectMatch: (matchId: string) => Promise<void>,
    private readonly togglePin: (meta: MatchArchiveMeta) => Promise<void>,
    private readonly handleDeleteMatch: (matchId: string) => Promise<void>,
  ) {}

  private matches: MatchArchiveMeta[] = [];
  private matchesTotal = 0;
  listLoading = false;
  listError = '';

  filterMode: '' | CustomGameMode = '';
  private filterHasReports = false;
  private filterHasErrors = false;
  private filterPinned = false;
  private filterMap = '';
  private offset = 0;
  private readonly limit = 50;

  pendingDeleteMatchId: string | null = null;

  reset(): void {
    this.matches = [];
    this.matchesTotal = 0;
    this.listLoading = false;
    this.listError = '';
    this.pendingDeleteMatchId = null;
    this.filterMode = '';
    this.filterMap = '';
    this.filterHasReports = false;
    this.filterHasErrors = false;
    this.filterPinned = false;
    this.offset = 0;
  }

  updateMeta(updated: MatchArchiveMeta): void {
    this.matches = this.matches.map((match) =>
      match.matchId === updated.matchId ? updated : match,
    );
  }

  // Keep pagination changes local to this request until the portal accepts
  // the entire dashboard response. Filters may change while the page loads.
  async fetchPage(): Promise<AdminMatchesListResponse> {
    const query = this.buildQuery();
    const page = await fetchAdminMatches(query);
    if (page.matches.length || !query.offset || page.total === 0) return page;

    // Deleting the last match on a page can also remove the page itself.
    const lastPage = Math.floor((page.total - 1) / this.limit) * this.limit;
    const offset = Math.min(lastPage, Math.max(0, query.offset - this.limit));
    return fetchAdminMatches({ ...query, offset });
  }

  showPage(page: AdminMatchesListResponse): void {
    this.matches = page.matches;
    this.matchesTotal = page.total;
    this.offset = page.total ? page.offset : 0;
    this.listLoading = false;
  }

  restore(query: URLSearchParams) {
    const mode = query.get('mode') ?? '';
    this.filterMode = isCustomGameMode(mode) ? mode : '';
    this.filterHasReports = query.has('reports');
    this.filterHasErrors = query.has('errors');
    this.filterPinned = query.has('pinned');
    this.filterMap = query.get('map') ?? '';
    this.offset = Math.max(0, Math.min(1000000, parseInt(query.get('offset') ?? '', 10) || 0));
  }

  search() {
    const query = new URLSearchParams();
    if (this.filterMode) query.set('mode', this.filterMode);
    if (this.filterHasReports) query.set('reports', '1');
    if (this.filterHasErrors) query.set('errors', '1');
    if (this.filterPinned) query.set('pinned', '1');
    if (this.filterMap) query.set('map', this.filterMap);
    if (this.offset) query.set('offset', String(this.offset));
    return query.toString();
  }

  private buildQuery(): AdminMatchesQuery {
    return {
      ...(this.filterMode ? { mode: this.filterMode } : {}),
      ...(this.filterHasReports ? { hasReports: true } : {}),
      ...(this.filterHasErrors ? { hasErrors: true } : {}),
      ...(this.filterPinned ? { pinned: true } : {}),
      ...(this.filterMap.trim() ? { map: this.filterMap.trim() } : {}),
      limit: this.limit,
      offset: this.offset,
    };
  }

  buildMatchesSection(selectedMatchId: string | null): HTMLElement {
    const modeSelect = el(
      'select',
      {
        className: 'input admin-filter-mode',
        attrs: { 'aria-label': 'Filter by mode' },
      },
      el('option', { text: 'All Modes', attrs: { value: '' } }),
      ...CUSTOM_GAME_MODES.map((value) =>
        el('option', { text: shortModeName(value), attrs: { value } }),
      ),
    );
    modeSelect.value = this.filterMode;
    modeSelect.addEventListener('change', () => {
      this.filterMode = isCustomGameMode(modeSelect.value) ? modeSelect.value : '';
      this.offset = 0;
      void this.refreshDashboard();
    });

    const makeFilterCheck = (
      label: string,
      checked: boolean,
      className: string,
      onChange: (next: boolean) => void,
    ): HTMLElement => {
      const input = el('input', {
        className,
        attrs: { type: 'checkbox' },
      });
      input.checked = checked;
      input.addEventListener('change', () => {
        onChange(input.checked);
        this.offset = 0;
        void this.refreshDashboard();
      });
      return el('label', { className: 'admin-filter-toggle' }, input, label);
    };

    const hasReportsToggle = makeFilterCheck(
      'Has Reports',
      this.filterHasReports,
      'admin-filter-reports',
      (next) => {
        this.filterHasReports = next;
      },
    );
    const hasErrorsToggle = makeFilterCheck(
      'Has Errors',
      this.filterHasErrors,
      'admin-filter-errors',
      (next) => {
        this.filterHasErrors = next;
      },
    );
    const pinnedToggle = makeFilterCheck(
      'Pinned',
      this.filterPinned,
      'admin-filter-pinned',
      (next) => {
        this.filterPinned = next;
      },
    );

    const mapInput = el('input', {
      className: 'input admin-filter-map',
      attrs: {
        type: 'text',
        placeholder: 'Filter map…',
        'aria-label': 'Filter by map name',
      },
    });
    mapInput.value = this.filterMap;
    mapInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        this.filterMap = mapInput.value;
        this.offset = 0;
        void this.refreshDashboard();
      }
    });
    mapInput.addEventListener('input', () => {
      this.filterMap = mapInput.value;
    });

    const refreshBtn = el('button', {
      className: 'btn btn-secondary btn-sm admin-refresh-btn',
      text: this.listLoading ? 'Loading…' : 'Refresh',
      attrs: { type: 'button' },
    });
    refreshBtn.disabled = this.listLoading;
    refreshBtn.addEventListener('click', () => {
      this.filterMap = mapInput.value;
      void this.refreshDashboard();
    });

    const toolbar = el(
      'div',
      { className: 'admin-filter-bar' },
      modeSelect,
      hasReportsToggle,
      hasErrorsToggle,
      pinnedToggle,
      mapInput,
      refreshBtn,
    );

    const panel = el(
      'section',
      { className: 'panel admin-matches-panel' },
      el(
        'div',
        { className: 'admin-matches-header' },
        el('h3', {
          className: 'admin-section-heading',
          text: `Archived Matches (${this.matchesTotal})`,
        }),
      ),
      toolbar,
    );

    if (this.listError) {
      panel.append(
        el('div', {
          className: 'alert-banner admin-list-error',
          text: this.listError,
          attrs: { role: 'alert' },
        }),
      );
    }

    if (this.matches.length === 0) {
      panel.append(
        el('p', {
          className: 'field-hint admin-empty-matches',
          text: this.listLoading
            ? 'Loading archived matches…'
            : 'No matches match the current filters.',
        }),
      );
      if (this.matchesTotal > this.limit || this.offset > 0) {
        panel.append(this.buildPaginationBar());
      }
      return panel;
    }

    const tbody = el('tbody');
    for (const meta of this.matches) {
      const isSelected = selectedMatchId === meta.matchId;
      const tr = el('tr', {
        className: `admin-match-row${isSelected ? ' is-selected' : ''}`,
        attrs: { 'data-match-id': meta.matchId },
      });
      tr.addEventListener('click', () => {
        void this.selectMatch(meta.matchId);
      });

      const modeCell = el(
        'td',
        undefined,
        el('span', {
          className: `admin-mode-badge mode-${meta.gameMode}`,
          text: formatModeBadge(meta.gameMode),
        }),
      );

      const mapCell = el(
        'td',
        undefined,
        el('div', { className: 'admin-cell-main', text: meta.mapName }),
        meta.tags && meta.tags.length > 0
          ? el('div', {
              className: 'admin-cell-sub',
              text: meta.tags.join(', '),
            })
          : null,
      );

      const dateCell = el(
        'td',
        undefined,
        el('div', {
          className: 'admin-cell-main admin-mono',
          text: formatDateCompact(meta.startedAt),
        }),
        el('div', {
          className: 'admin-cell-sub admin-mono',
          text: formatDurationShort(meta.durationSec),
        }),
      );

      const outcomeCell = el(
        'td',
        undefined,
        el('span', {
          className: `admin-outcome-text result-${meta.outcome.result ?? 'unknown'}`,
          text: formatMatchOutcome(meta),
        }),
      );

      const reportsCell = el(
        'td',
        undefined,
        el('span', {
          className: `admin-pill${meta.reportCount > 0 ? ' has-items' : ''}`,
          text: `${meta.reportCount}`,
        }),
        meta.serverDesync
          ? el('span', {
              className: 'admin-error-badge',
              text: meta.serverDesync.firstFrame === undefined
                ? 'Desync'
                : `Desync at frame ${meta.serverDesync.firstFrame}`,
            })
          : null,
        meta.clientErrorCount > 0
          ? el('span', {
              className: 'admin-error-badge',
              text: `${meta.clientErrorCount} err`,
            })
          : null,
      );

      const ratingCell = el(
        'td',
        undefined,
        el('span', {
          className: 'admin-mono',
          text:
            meta.avgFunRating !== null && meta.avgFunRating !== undefined
              ? `★ ${meta.avgFunRating.toFixed(1)} (${meta.interviewCount})`
              : `— (${meta.interviewCount})`,
        }),
      );

      const pinBtn = el('button', {
        className: `btn btn-xs ${meta.pinned ? 'btn-primary' : 'btn-ghost'} admin-pin-btn`,
        text: meta.pinned ? 'Pinned' : 'Pin',
        attrs: {
          type: 'button',
          'aria-pressed': meta.pinned ? 'true' : 'false',
        },
      });
      pinBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void this.togglePin(meta);
      });

      const zipLink = el('a', {
        className: 'btn btn-secondary btn-xs admin-dl-zip',
        text: '.zip',
        attrs: {
          href: getAdminMatchBundleUrl(meta.matchId),
          download: `${meta.matchId}-bundle.zip`,
        },
      });
      zipLink.addEventListener('click', (e) => e.stopPropagation());

      let replayLink: HTMLAnchorElement | null = null;
      if (meta.hasReplay) {
        replayLink = el('a', {
          className: 'btn btn-secondary btn-xs admin-dl-replay',
          text: '.sdfz',
          attrs: {
            href: getAdminMatchReplayUrl(meta.matchId),
            download: `${meta.matchId}.sdfz`,
          },
        });
        replayLink.addEventListener('click', (e) => e.stopPropagation());
      }

      const isConfirmDelete = this.pendingDeleteMatchId === meta.matchId;
      const deleteBtn = el('button', {
        className: `btn btn-xs ${isConfirmDelete ? 'btn-danger' : 'btn-ghost'} admin-delete-btn`,
        text: isConfirmDelete ? 'Confirm Delete?' : 'Delete',
        attrs: { type: 'button' },
      });
      deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void this.handleDeleteMatch(meta.matchId);
      });

      const actionsCell = el(
        'td',
        { className: 'admin-actions-cell' },
        pinBtn,
        replayLink,
        zipLink,
        deleteBtn,
      );

      tr.append(
        modeCell,
        mapCell,
        dateCell,
        outcomeCell,
        reportsCell,
        ratingCell,
        actionsCell,
      );
      tbody.append(tr);
    }

    const table = el(
      'table',
      { className: 'admin-matches-table' },
      el(
        'thead',
        undefined,
        el(
          'tr',
          undefined,
          el('th', { text: 'Mode' }),
          el('th', { text: 'Map' }),
          el('th', { text: 'Date / Dur' }),
          el('th', { text: 'Outcome' }),
          el('th', { text: 'Reports / Errors' }),
          el('th', { text: 'Feedback' }),
          el('th', { text: 'Actions' }),
        ),
      ),
      tbody,
    );

    panel.append(el('div', { className: 'admin-table-wrap' }, table));

    if (this.matchesTotal > this.limit || this.offset > 0) {
      panel.append(this.buildPaginationBar());
    }

    return panel;
  }

  private buildPaginationBar(): HTMLElement {
    const prevBtn = el('button', {
      className: 'btn btn-ghost btn-xs admin-prev-page-btn',
      text: '← Prev',
      attrs: { type: 'button' },
    });
    prevBtn.disabled = this.offset === 0;
    prevBtn.addEventListener('click', () => {
      this.offset = Math.max(0, this.offset - this.limit);
      void this.refreshDashboard();
    });

    const nextBtn = el('button', {
      className: 'btn btn-ghost btn-xs admin-next-page-btn',
      text: 'Next →',
      attrs: { type: 'button' },
    });
    nextBtn.disabled = this.offset + this.limit >= this.matchesTotal;
    nextBtn.addEventListener('click', () => {
      this.offset += this.limit;
      void this.refreshDashboard();
    });

    const labelText =
      this.matches.length > 0
        ? `Showing ${this.offset + 1}–${Math.min(this.offset + this.matches.length, this.matchesTotal)} of ${this.matchesTotal}`
        : `Page empty (offset ${this.offset}) · ${this.matchesTotal} total`;

    return el(
      'div',
      { className: 'admin-pagination' },
      prevBtn,
      el('span', {
        className: 'field-hint admin-mono',
        text: labelText,
      }),
      nextBtn,
    );
  }

}
