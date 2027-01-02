import {
  type AdminMatchDetailResponse,
  type MatchArchiveMeta,
  type MatchBugReport,
} from '@within-reason/shared';
import {
  fetchAdminMatchDetail,
  getAdminMatchBundleUrl,
  getAdminMatchLogUrl,
  getAdminMatchReplayUrl,
  getAdminMatchScriptUrl,
  patchAdminMatch,
} from '../../api.js';
import { el } from '../../dom.js';
import { formatDurationShort } from '../../components/PostGameInterview.js';
import { formatDateCompact, formatModeBadge, formatMatchOutcome } from './format.js';
import { buildTelemetrySection, buildInterviewsSection } from './feedback.js';
import { buildErrorAlert } from './confirmModal.js';

export function computeReportTimelinePercent(
  report: Pick<MatchBugReport, 'approxGameSec' | 'gameFrame'>,
  durationSec: number,
): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  let sec = 0;
  if (
    typeof report.approxGameSec === 'number' &&
    Number.isFinite(report.approxGameSec)
  ) {
    sec = report.approxGameSec;
  } else if (
    typeof report.gameFrame === 'number' &&
    Number.isFinite(report.gameFrame)
  ) {
    sec = report.gameFrame / 30;
  }
  return Math.min(100, Math.max(0, (sec / durationSec) * 100));
}

export function buildResumeFrameCommand(
  meta: Pick<MatchArchiveMeta, 'matchId'>,
  report: Pick<MatchBugReport, 'gameFrame' | 'approxGameSec' | 'reportSeq'>,
): string {
  const frame =
    typeof report.gameFrame === 'number' && Number.isFinite(report.gameFrame)
      ? Math.max(0, Math.round(report.gameFrame))
      : typeof report.approxGameSec === 'number' &&
          Number.isFinite(report.approxGameSec)
        ? Math.max(0, Math.round(report.approxGameSec * 30))
        : 0;
  return `matchId: ${meta.matchId} | frame: ${frame} (resume targetFrame=${frame})`;
}

function formatContextValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'number') {
    return Number.isInteger(value) ? String(value) : value.toFixed(2);
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value.map(formatContextValue).join(', ') || '—';
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (!entries.length) return '—';
    return entries.map(([k, v]) => `${k}=${formatContextValue(v)}`).join(', ');
  }
  return String(value);
}

function buildContextKeyValueList(obj: Record<string, unknown>): HTMLElement {
  const list = el('dl', { className: 'admin-kv-list admin-mono' });
  for (const [key, val] of Object.entries(obj)) {
    if (val === undefined) continue;
    list.append(
      el('div', { className: 'admin-kv-item' },
        el('dt', { text: key }),
        el('dd', { text: formatContextValue(val) }),
      ),
    );
  }
  return list;
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back below
  }
  try {
    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.setAttribute('aria-hidden', 'true');
    field.className = 'visually-hidden';
    document.body.append(field);
    field.select();
    try {
      return document.execCommand('copy');
    } finally {
      field.remove();
    }
  } catch {
    return false;
  }
}

export class MatchDetail {
  constructor(
    private readonly render: () => void,
    private readonly onNotesSaved: (meta: MatchArchiveMeta) => void,
    private readonly onClose?: () => void,
  ) {}

  private selectedMatchId: string | null = null;
  private selectedDetail: AdminMatchDetailResponse | null = null;
  private detailLoading = false;
  private detailError = '';
  private selectedReportId: string | null = null;
  private copyStatusTimer: number | null = null;

  private detailRequestSeq = 0;

  private draftMatchId: string | null = null;
  private draftNotes = '';
  private draftTags = '';
  private draftNotesDirty = false;
  private draftNotesStatus = '';
  private draftRevision = 0;

  private session = 0;

  get matchId(): string | null {
    return this.selectedMatchId;
  }

  reset(): void {
    this.session++;
    this.detailRequestSeq++;
    this.selectedMatchId = null;
    this.selectedDetail = null;
    this.detailLoading = false;
    this.detailError = '';
    this.selectedReportId = null;
    this.draftMatchId = null;
    this.draftNotes = '';
    this.draftTags = '';
    this.draftNotesDirty = false;
    this.draftNotesStatus = '';
    this.draftRevision++;
    if (this.copyStatusTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.copyStatusTimer);
      this.copyStatusTimer = null;
    }
  }

  updateMeta(meta: MatchArchiveMeta): void {
    if (this.selectedDetail?.meta.matchId === meta.matchId) {
      this.selectedDetail = { ...this.selectedDetail, meta };
    }
  }

  async selectMatch(matchId: string): Promise<void> {
    const seq = ++this.detailRequestSeq;
    const isNewMatch = this.draftMatchId !== matchId;
    if (isNewMatch) {
      this.draftMatchId = matchId;
      this.draftNotes = '';
      this.draftTags = '';
      this.draftNotesDirty = false;
      this.draftNotesStatus = '';
      this.draftRevision += 1;
    }
    this.selectedMatchId = matchId;
    this.detailLoading = true;
    this.detailError = '';
    this.selectedDetail = null;
    this.selectedReportId = null;
    this.render();

    try {
      const detail = await fetchAdminMatchDetail(matchId);
      if (
        seq !== this.detailRequestSeq ||
        this.selectedMatchId !== matchId
      ) {
        return;
      }
      this.selectedDetail = detail;
      this.selectedReportId = detail.reports[0]?.reportId ?? null;
      if (this.draftMatchId !== matchId || !this.draftNotesDirty) {
        this.draftMatchId = matchId;
        this.draftNotes = detail.meta.adminNotes ?? '';
        this.draftTags = (detail.meta.tags ?? []).join(', ');
        this.draftNotesDirty = false;
      }
      this.detailLoading = false;
      this.render();
    } catch (err) {
      if (
        seq !== this.detailRequestSeq ||
        this.selectedMatchId !== matchId
      ) {
        return;
      }
      this.detailLoading = false;
      this.detailError =
        err instanceof Error ? err.message : 'Failed to load match details.';
      this.render();
    }
  }

  private buildCloseButton(): HTMLButtonElement | null {
    if (!this.onClose) return null;
    const closeBtn = el('button', {
      className: 'btn btn-ghost btn-xs admin-detail-close-btn',
      text: 'Close',
      attrs: { type: 'button', 'aria-label': 'Close match detail' },
    });
    closeBtn.addEventListener('click', () => this.onClose?.());
    return closeBtn;
  }

  buildMatchDetailSection(): HTMLElement {
    const section = el('section', {
      className: 'panel admin-detail-panel',
      attrs: { 'aria-label': 'Match Detail Inspector' },
    });

    if (this.detailLoading) {
      section.append(
        el(
          'div',
          { className: 'admin-detail-header' },
          el('h3', {
            className: 'panel-title admin-detail-heading',
            text: `Loading match ${this.selectedMatchId}…`,
            attrs: { tabindex: '-1' },
          }),
          this.buildCloseButton(),
        ),
      );
      return section;
    }

    if (this.detailError || !this.selectedDetail) {
      section.append(
        el(
          'div',
          { className: 'admin-detail-header' },
          el('h3', {
            className: 'panel-title admin-detail-heading',
            text: `Match ${this.selectedMatchId ?? ''}`,
            attrs: { tabindex: '-1' },
          }),
          this.buildCloseButton(),
        ),
        buildErrorAlert(
          this.detailError || 'Match detail unavailable.',
          this.selectedMatchId
            ? () => void this.selectMatch(this.selectedMatchId!)
            : undefined,
        ),
      );
      return section;
    }

    const detail = this.selectedDetail;
    const { meta } = detail;

    const downloadLinks = el(
      'div',
      { className: 'admin-detail-downloads' },
      meta.hasReplay
        ? el('a', {
            className: 'btn btn-secondary btn-xs',
            text: 'Download .sdfz',
            attrs: {
              href: getAdminMatchReplayUrl(meta.matchId),
              download: `${meta.matchId}.sdfz`,
            },
          })
        : null,
      el('a', {
        className: 'btn btn-secondary btn-xs',
        text: 'Download .zip Bundle',
        attrs: {
          href: getAdminMatchBundleUrl(meta.matchId),
          download: `${meta.matchId}-bundle.zip`,
        },
      }),
      meta.hasInfolog
        ? el('a', {
            className: 'btn btn-ghost btn-xs',
            text: 'infolog.txt',
            attrs: {
              href: getAdminMatchLogUrl(meta.matchId),
              target: '_blank',
              rel: 'noopener',
            },
          })
        : null,
      meta.hasScript
        ? el('a', {
            className: 'btn btn-ghost btn-xs',
            text: 'script.txt',
            attrs: {
              href: getAdminMatchScriptUrl(meta.matchId),
              target: '_blank',
              rel: 'noopener',
            },
          })
        : null,
      this.buildCloseButton(),
    );

    const detailHeader = el(
      'div',
      { className: 'admin-detail-header' },
      el(
        'div',
        undefined,
        el('h3', {
          className: 'panel-title admin-detail-heading',
          text: `${meta.mapName} · ${formatMatchOutcome(meta)}`,
          attrs: { tabindex: '-1' },
        }),
        el('div', {
          className: 'field-hint admin-mono',
          text: `${meta.matchId} · ${formatModeBadge(meta.gameMode)} · ${formatDurationShort(meta.durationSec)} · ${formatDateCompact(meta.startedAt)}`,
        }),
      ),
      downloadLinks,
    );
    section.append(detailHeader);

    // Timeline Strip + Selected Report Inspector
    section.append(this.buildReportTimelineAndInspector(detail));

    // Balance Telemetry Tables
    section.append(buildTelemetrySection(detail.telemetry));

    // Player Interview Cards
    section.append(buildInterviewsSection(detail.interviews));

    // Admin Notes & Tags Editor
    section.append(this.buildAdminNotesEditor(meta));

    return section;
  }

  private buildReportTimelineAndInspector(
    detail: AdminMatchDetailResponse,
  ): HTMLElement {
    const wrap = el('div', { className: 'admin-detail-block' });
    wrap.append(
      el('h4', {
        className: 'admin-sub-heading',
        text: `Report Timeline (${detail.reports.length})`,
      }),
    );

    if (detail.reports.length === 0) {
      wrap.append(
        el('p', {
          className: 'field-hint',
          text: 'No mid-game bug reports recorded for this match.',
        }),
      );
      return wrap;
    }

    const activeIdx = Math.max(
      0,
      detail.reports.findIndex((r) => r.reportId === this.selectedReportId),
    );
    const activeReport = detail.reports[activeIdx] ?? detail.reports[0];

    const track = el('div', { className: 'admin-timeline-track' });
    for (const report of detail.reports) {
      const pct = computeReportTimelinePercent(report, detail.meta.durationSec);
      const isActive = report.reportId === activeReport?.reportId;
      const pill = el('button', {
        className: `admin-timeline-pill cat-${report.category}${isActive ? ' is-active' : ''}`,
        text: `#${report.reportSeq} ${report.category}`,
        attrs: {
          type: 'button',
          'aria-pressed': isActive ? 'true' : 'false',
          title: `#${report.reportSeq} (${report.playerName}): ${report.note}`,
          'data-report-id': report.reportId,
        },
      });
      pill.style.left = `${pct.toFixed(2)}%`;
      pill.addEventListener('click', () => {
        this.selectedReportId = report.reportId;
        this.render();
      });
      track.append(pill);
    }

    const timelineLabels = el(
      'div',
      { className: 'admin-timeline-labels admin-mono' },
      el('span', { text: '0:00' }),
      el('span', { text: formatDurationShort(detail.meta.durationSec) }),
    );

    const prevReportBtn = el('button', {
      className: 'btn btn-secondary btn-xs admin-report-prev-btn',
      text: '← Previous report',
      attrs: { type: 'button' },
    });
    prevReportBtn.disabled = activeIdx <= 0;
    prevReportBtn.addEventListener('click', () => {
      const prev = detail.reports[activeIdx - 1];
      if (prev) {
        this.selectedReportId = prev.reportId;
        this.render();
      }
    });

    const nextReportBtn = el('button', {
      className: 'btn btn-secondary btn-xs admin-report-next-btn',
      text: 'Next report →',
      attrs: { type: 'button' },
    });
    nextReportBtn.disabled = activeIdx >= detail.reports.length - 1;
    nextReportBtn.addEventListener('click', () => {
      const next = detail.reports[activeIdx + 1];
      if (next) {
        this.selectedReportId = next.reportId;
        this.render();
      }
    });

    const stepper = el(
      'div',
      { className: 'admin-report-stepper' },
      prevReportBtn,
      el('span', {
        className: 'field-hint admin-mono',
        text: `Report ${activeIdx + 1} of ${detail.reports.length}`,
      }),
      nextReportBtn,
    );

    wrap.append(track, timelineLabels, stepper);

    if (activeReport) {
      wrap.append(this.buildSelectedReportPanel(detail.meta, activeReport));
    }

    return wrap;
  }

  private buildSelectedReportPanel(
    meta: MatchArchiveMeta,
    report: MatchBugReport,
  ): HTMLElement {
    const ctx = report.context;
    const cmd = buildResumeFrameCommand(meta, report);

    const copyBtn = el('button', {
      className: 'btn btn-secondary btn-xs admin-copy-resume-btn',
      text: 'Copy Resume Frame Command',
      attrs: { type: 'button' },
    });
    const copyStatus = el('span', {
      className: 'admin-copy-status',
      attrs: { role: 'status' },
    });
    copyBtn.addEventListener('click', () => {
      const session = this.session;
      void copyToClipboard(cmd).then((ok) => {
        if (session !== this.session || report.reportId !== this.selectedReportId) return;
        copyStatus.textContent = ok ? 'Copied!' : 'Copy failed';
        if (this.copyStatusTimer !== null && typeof window !== 'undefined') {
          window.clearTimeout(this.copyStatusTimer);
        }
        if (typeof window !== 'undefined') {
          this.copyStatusTimer = window.setTimeout(() => {
            copyStatus.textContent = '';
          }, 2000);
        }
      });
    });

    const clockText =
      ctx?.clock ??
      (report.approxGameSec !== undefined
        ? formatDurationShort(report.approxGameSec)
        : report.gameFrame !== undefined
          ? formatDurationShort(report.gameFrame / 30)
          : '—');

    const panel = el(
      'div',
      { className: 'admin-report-inspector' },
      el(
        'div',
        { className: 'admin-report-inspector-top' },
        el(
          'div',
          { className: 'admin-report-badges' },
          el('span', {
            className: 'admin-mono admin-report-seq',
            text: `#${report.reportSeq}`,
          }),
          el('span', {
            className: `interview-cat-badge cat-${report.category}`,
            text: report.category,
          }),
          el('span', {
            className: 'admin-pill',
            text: report.source,
          }),
          el('span', {
            className: 'admin-report-player',
            text: report.playerName,
          }),
          el('span', {
            className: 'admin-mono admin-report-clock',
            text: `Clock ${clockText} · Frame ${report.gameFrame ?? '—'}`,
          }),
        ),
        el(
          'div',
          { className: 'admin-copy-wrap' },
          copyBtn,
          copyStatus,
        ),
      ),
      el(
        'div',
        { className: 'admin-report-note-block' },
        el('strong', { text: 'Note: ' }),
        el('span', { text: report.note || '(empty)' }),
      ),
    );

    if (report.postGameNote) {
      panel.append(
        el(
          'div',
          { className: 'admin-report-postnote-block' },
          el('strong', { text: 'Post-game annotation: ' }),
          el('span', { text: report.postGameNote }),
        ),
      );
    }

    const metaGrid = el('div', { className: 'admin-report-context-grid' });
    if (ctx?.camera) {
      metaGrid.append(
        el(
          'div',
          { className: 'admin-context-kv' },
          el('span', { className: 'field-label', text: 'Camera Pose' }),
          buildContextKeyValueList(ctx.camera as unknown as Record<string, unknown>),
        ),
      );
    }
    if (ctx?.cursorWorld) {
      metaGrid.append(
        el(
          'div',
          { className: 'admin-context-kv' },
          el('span', { className: 'field-label', text: 'Cursor World' }),
          el('code', {
            className: 'admin-mono',
            text: `x=${ctx.cursorWorld.x}, z=${ctx.cursorWorld.z}`,
          }),
        ),
      );
    }
    if (ctx?.selectedUnits && ctx.selectedUnits.length > 0) {
      const unitsSummary = ctx.selectedUnits
        .map(
          (u) =>
            `${u.defName}${u.hp !== undefined ? ` (${u.hp}/${u.maxHp ?? '?'})` : ''}${u.tdRank !== undefined ? ` R${u.tdRank}` : ''}`,
        )
        .join(', ');
      metaGrid.append(
        el(
          'div',
          { className: 'admin-context-kv' },
          el('span', { className: 'field-label', text: 'Selected Units' }),
          el('code', { className: 'admin-mono', text: unitsSummary }),
        ),
      );
    }
    if (ctx?.modeState && Object.keys(ctx.modeState).length > 0) {
      metaGrid.append(
        el(
          'div',
          { className: 'admin-context-kv' },
          el('span', { className: 'field-label', text: 'Mode State' }),
          buildContextKeyValueList(ctx.modeState as Record<string, unknown>),
        ),
      );
    }
    if (metaGrid.children.length > 0) {
      panel.append(metaGrid);
    }

    if (ctx?.recentErrors && ctx.recentErrors.length > 0) {
      panel.append(
        el(
          'div',
          { className: 'admin-console-errors' },
          el('div', {
            className: 'field-label admin-errors-title',
            text: `Client Console Errors (${ctx.recentErrors.length})`,
          }),
          el('pre', {
            className: 'admin-errors-pre admin-mono',
            text: ctx.recentErrors.join('\n'),
          }),
        ),
      );
    }

    return panel;
  }

  private buildAdminNotesEditor(meta: MatchArchiveMeta): HTMLElement {
    if (this.draftMatchId !== meta.matchId) {
      this.draftMatchId = meta.matchId;
      this.draftNotes = meta.adminNotes ?? '';
      this.draftTags = (meta.tags ?? []).join(', ');
      this.draftNotesDirty = false;
      this.draftNotesStatus = '';
      this.draftRevision += 1;
    }

    const notesId = 'admin-match-notes';
    const tagsId = 'admin-match-tags';

    const notesTextarea = el('textarea', {
      className: 'input admin-notes-textarea',
      attrs: {
        id: notesId,
        rows: '3',
        placeholder: 'Admin triage notes…',
      },
    });
    notesTextarea.value = this.draftNotesDirty
      ? this.draftNotes
      : (meta.adminNotes ?? '');

    const tagsInput = el('input', {
      className: 'input admin-tags-input',
      attrs: {
        id: tagsId,
        type: 'text',
        placeholder: 'Comma-separated tags (e.g. balance, regression, td)',
      },
    });
    tagsInput.value = this.draftNotesDirty
      ? this.draftTags
      : (meta.tags ?? []).join(', ');

    const saveBtn = el('button', {
      className: 'btn btn-primary btn-sm admin-save-notes-btn',
      text: 'Save Notes',
      attrs: { type: 'button' },
    });
    const statusEl = el('span', {
      className: 'admin-save-status',
      text: this.draftNotesStatus,
      attrs: { role: 'status' },
    });

    notesTextarea.addEventListener('input', () => {
      this.draftMatchId = meta.matchId;
      this.draftNotes = notesTextarea.value;
      this.draftNotesDirty = true;
      this.draftNotesStatus = '';
      this.draftRevision += 1;
      statusEl.textContent = '';
    });

    tagsInput.addEventListener('input', () => {
      this.draftMatchId = meta.matchId;
      this.draftTags = tagsInput.value;
      this.draftNotesDirty = true;
      this.draftNotesStatus = '';
      this.draftRevision += 1;
      statusEl.textContent = '';
    });

    saveBtn.addEventListener('click', () => {
      const saveMatchId = meta.matchId;
      const session = this.session;
      const saveRevision = this.draftRevision;
      const tags = tagsInput.value
        .split(',')
        .map((t) => t.trim())
        .filter((t) => t.length > 0);
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving…';
      this.draftNotesStatus = 'Saving…';
      statusEl.textContent = 'Saving…';
      void patchAdminMatch(saveMatchId, {
        adminNotes: notesTextarea.value,
        tags,
      })
        .then((updated) => {
          if (session !== this.session) return;
          this.updateMeta(updated);
          this.onNotesSaved(updated);
          if (
            this.draftMatchId === saveMatchId &&
            this.draftRevision === saveRevision
          ) {
            this.draftNotes = updated.adminNotes ?? '';
            this.draftTags = (updated.tags ?? []).join(', ');
            this.draftNotesDirty = false;
            this.draftNotesStatus = 'Saved!';
            statusEl.textContent = 'Saved!';
          }
        })
        .catch((err) => {
          if (session !== this.session) return;
          if (
            this.draftMatchId === saveMatchId &&
            this.draftRevision === saveRevision
          ) {
            const msg = err instanceof Error ? err.message : 'Save failed';
            this.draftNotesStatus = msg;
            statusEl.textContent = msg;
          }
        })
        .finally(() => {
          saveBtn.disabled = false;
          saveBtn.textContent = 'Save Notes';
        });
    });

    return el(
      'div',
      { className: 'admin-detail-block admin-notes-editor' },
      el('h4', { className: 'admin-sub-heading', text: 'Admin Notes & Tags' }),
      el(
        'div',
        { className: 'field' },
        el('label', {
          className: 'field-label',
          text: 'Notes',
          attrs: { for: notesId },
        }),
        notesTextarea,
      ),
      el(
        'div',
        { className: 'field' },
        el('label', {
          className: 'field-label',
          text: 'Tags (comma-separated)',
          attrs: { for: tagsId },
        }),
        tagsInput,
      ),
      el('div', { className: 'admin-notes-actions' }, saveBtn, statusEl),
    );
  }
}
