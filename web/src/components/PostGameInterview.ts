import {
  type BarMutatorUnitSummary,
  type CustomGameMode,
  type LastCompletedMatchReportRef,
  type LastCompletedMatchSummary,
  type MatchInterviewDifficulty,
  type RoomState,
  TD_BUILTIN_TOWERS,
} from '@within-reason/shared';

import {
  ApiError,
  fetchMyMatchInterview,
  submitMatchInterview,
  type SubmitMatchInterviewPayload,
} from '../api.js';
import { clearChildren, el } from '../dom.js';

const DISMISSED_STORAGE_KEY = 'within-reason:dismissed-interview-matches';
const MAX_DISMISSED_HISTORY = 20;

const TD_TOWER_NAME_BY_ID = new Map<string, string>([
  ...TD_BUILTIN_TOWERS.map((tower): [string, string] => [tower.id, tower.name]),
  ['zzz_skyfair_springneedle', 'Spring Needle'],
  ['zzz_skyfair_spoolspinner', 'Spool Spinner'],
  ['zzz_skyfair_confettimortar', 'Confetti Mortar'],
  ['zzz_skyfair_rivetpress', 'Rivet Press'],
  ['zzz_skyfair_kitereel', 'Kite Reel'],
  ['zzz_skyfair_skylance', 'Sky Lance'],
  ['zzz_skyfair_lanternhouse', 'Lantern House'],
]);

function resolveTdTowerDisplayName(
  id: string,
  customUnitNames?: ReadonlyMap<string, string>,
): string {
  const fromCatalog = customUnitNames?.get(id);
  if (fromCatalog) return fromCatalog;
  const known = TD_TOWER_NAME_BY_ID.get(id);
  if (known) return known;
  if (id.startsWith('zzz_')) {
    const cleaned = id
      .replace(/^zzz_/, '')
      .replace(/^td_twr_/, '')
      .replace(/^td_/, '')
      .replace(/_/g, ' ')
      .trim();
    if (cleaned.length > 0) {
      return cleaned.replace(/\b\w/g, (ch) => ch.toUpperCase());
    }
  }
  return id;
}

const FALLBACK_TD_TOWER_CHOICES = TD_BUILTIN_TOWERS.slice(0, 8).map((tower) => ({
  id: tower.id,
  label: tower.name,
}));

export interface ModeFeedbackChips {
  weakStrongChoices: Array<{ id: string; label: string }>;
  weakStrongFromBuilt: boolean;
  tags: string[];
}

export function filterPlayerReports(
  reports: readonly LastCompletedMatchReportRef[],
  playerName: string,
): LastCompletedMatchReportRef[] {
  const target = playerName.trim().toLowerCase();
  if (!target) return [];
  return reports.filter(
    (report) => report.playerName.trim().toLowerCase() === target,
  );
}

export function getModeFeedbackChips(
  summary: Pick<LastCompletedMatchSummary, 'gameMode' | 'builtTowers'>,
  customUnitNames?: ReadonlyMap<string, string>,
): ModeFeedbackChips {
  const mode: CustomGameMode = summary.gameMode;
  if (mode === 'td') {
    const built = (summary.builtTowers ?? [])
      .map((id) => id.trim())
      .filter((id) => id.length > 0);
    if (built.length > 0) {
      const seen = new Set<string>();
      const choices: Array<{ id: string; label: string }> = [];
      for (const id of built) {
        if (seen.has(id)) continue;
        seen.add(id);
        choices.push({
          id,
          label: resolveTdTowerDisplayName(id, customUnitNames),
        });
      }
      return {
        weakStrongChoices: choices,
        weakStrongFromBuilt: true,
        tags: [],
      };
    }
    return {
      weakStrongChoices: [...FALLBACK_TD_TOWER_CHOICES],
      weakStrongFromBuilt: false,
      tags: [],
    };
  }

  if (mode === 'armsrace') {
    return {
      weakStrongChoices: [],
      weakStrongFromBuilt: false,
      tags: ['Era pacing', 'Technology unlocks', 'Permanent bonuses', 'Bot AI', 'Performance'],
    };
  }

  if (mode === 'rtd') {
    return {
      weakStrongChoices: [],
      weakStrongFromBuilt: false,
      tags: ['Wave planning', 'Fort difficulty', 'Unit balance', 'Upgrades', 'Versus scoring'],
    };
  }

  if (mode === 'lasttoll') {
    return {
      weakStrongChoices: [],
      weakStrongFromBuilt: false,
      tags: ['Mission objectives', 'Story and dialogue', 'Cutscenes', 'Enemy tactics', 'Co-op balance'],
    };
  }

  if (mode === 'glasswake') {
    return {
      weakStrongChoices: [],
      weakStrongFromBuilt: false,
      tags: ['Wave pacing', 'Swarm balance', 'Relief votes', 'Crown fight'],
    };
  }

  if (mode === 'moba') {
    return {
      weakStrongChoices: [],
      weakStrongFromBuilt: false,
      tags: ['Lane/Champion balance', 'Bot AI', 'Pacing'],
    };
  }

  if (mode === 'siege') {
    return {
      weakStrongChoices: [],
      weakStrongFromBuilt: false,
      tags: ['Raptor waves', 'Queen difficulty', 'Economy', 'Team support'],
    };
  }

  if (mode === 'scav') {
    return {
      weakStrongChoices: [],
      weakStrongFromBuilt: false,
      tags: ['Wave pacing', 'Special strikes', 'Boss difficulty', 'Performance'],
    };
  }

  return {
    weakStrongChoices: [],
    weakStrongFromBuilt: false,
    tags: ['Custom unit balance', 'Map/Startboxes', 'Performance'],
  };
}

export function isInterviewWindowOpen(
  summary: Pick<LastCompletedMatchSummary, 'interviewExpiresAt'> | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!summary || !summary.interviewExpiresAt) return false;
  const expiresMs = Date.parse(summary.interviewExpiresAt);
  if (!Number.isFinite(expiresMs)) return false;
  return nowMs <= expiresMs;
}

export function formatDurationShort(durationSec: number): string {
  if (!Number.isFinite(durationSec) || durationSec < 0) return '0:00';
  const total = Math.floor(durationSec);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatReportClock(report: LastCompletedMatchReportRef): string {
  if (typeof report.approxGameSec === 'number' && Number.isFinite(report.approxGameSec)) {
    return formatDurationShort(report.approxGameSec);
  }
  if (typeof report.gameFrame === 'number' && Number.isFinite(report.gameFrame)) {
    return formatDurationShort(report.gameFrame / 30);
  }
  return '—';
}

function readDismissedFromSessionStorage(): Set<string> {
  const out = new Set<string>();
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return out;
    const raw = window.sessionStorage.getItem(DISMISSED_STORAGE_KEY);
    if (!raw) return out;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (typeof item === 'string' && item.length > 0) {
          out.add(item);
        }
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return out;
}

function writeDismissedToSessionStorage(ids: Set<string>): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    const arr = Array.from(ids).slice(-MAX_DISMISSED_HISTORY);
    window.sessionStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(arr));
  } catch {
    // Ignore storage access errors
  }
}

interface InterviewDraft {
  funRating: number | null;
  difficulty: MatchInterviewDifficulty | null;
  weakPicks: Set<string>;
  strongPicks: Set<string>;
  unfairWave: string;
  tags: Set<string>;
  reportAnnotations: Map<string, string>;
  freeText: string;
  collapsed: boolean;
  submittedOnce: boolean;
  submitting: boolean;
  statusMessage: string;
  errorMessage: string;
}

function createEmptyDraft(): InterviewDraft {
  return {
    funRating: null,
    difficulty: null,
    weakPicks: new Set(),
    strongPicks: new Set(),
    unfairWave: '',
    tags: new Set(),
    reportAnnotations: new Map(),
    freeText: '',
    collapsed: true,
    submittedOnce: false,
    submitting: false,
    statusMessage: '',
    errorMessage: '',
  };
}

export class PostGameInterview {
  private readonly root: HTMLElement;
  private readonly dismissedMatchIds = readDismissedFromSessionStorage();
  private readonly expiredMatchIds = new Set<string>();

  private activeMatchId: string | null = null;
  private currentSummary: LastCompletedMatchSummary | null = null;
  private currentPlayerName = '';
  private currentMemberToken: string | undefined;
  private draft: InterviewDraft = createEmptyDraft();
  private dirtyFields = new Set<string>();
  private fetchedMatchIds = new Set<string>();
  private renderedReportIdsKey = '';
  private renderedBuiltTowersKey = '';
  private customUnitNames = new Map<string, string>();
  private confirmingDismiss = false;
  private dismissConfirmTimer: ReturnType<typeof setTimeout> | null = null;
  private headerActionsEl: HTMLElement | null = null;
  private destroyed = false;

  // Live DOM refs for non-destructive updates
  private bodyEl: HTMLElement | null = null;
  private collapseBtn: HTMLButtonElement | null = null;
  private summaryMetaEl: HTMLElement | null = null;
  private glasswakeStats: HTMLElement | null = null;
  private funButtons: Array<{ rating: number; btn: HTMLButtonElement }> = [];
  private difficultyButtons: Array<{
    value: MatchInterviewDifficulty;
    btn: HTMLButtonElement;
  }> = [];
  private weakChipButtons = new Map<string, HTMLButtonElement>();
  private strongChipButtons = new Map<string, HTMLButtonElement>();
  private tagChipButtons = new Map<string, HTMLButtonElement>();
  private unfairWaveInput: HTMLInputElement | null = null;
  private reportListEl: HTMLElement | null = null;
  private reportInputs = new Map<string, HTMLInputElement>();
  private freeTextEl: HTMLTextAreaElement | null = null;
  private submitBtn: HTMLButtonElement | null = null;
  private statusEl: HTMLElement | null = null;
  private errorEl: HTMLElement | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    this.root.hidden = true;
  }

  setCustomUnitsCatalog(units: readonly BarMutatorUnitSummary[]): void {
    this.customUnitNames.clear();
    for (const u of units) {
      if (u.id && u.name) {
        this.customUnitNames.set(u.id, u.name);
      }
    }
    if (this.currentSummary && this.dirtyFields.size === 0) {
      this.buildCard();
    }
  }

  private clearDismissConfirm(): void {
    this.confirmingDismiss = false;
    if (this.dismissConfirmTimer !== null) {
      clearTimeout(this.dismissConfirmTimer);
      this.dismissConfirmTimer = null;
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.clearDismissConfirm();
    clearChildren(this.root);
    this.root.hidden = true;
  }

  private hasUnsavedDraft(): boolean {
    return this.dirtyFields.size > 0 && !this.draft.submittedOnce;
  }

  private isDismissed(matchId: string): boolean {
    return this.dismissedMatchIds.has(matchId);
  }

  private dismissCurrentMatch(): void {
    if (!this.activeMatchId) return;
    this.clearDismissConfirm();
    this.dismissedMatchIds.add(this.activeMatchId);
    writeDismissedToSessionStorage(this.dismissedMatchIds);
    this.activeMatchId = null;
    this.currentSummary = null;
    clearChildren(this.root);
    this.root.hidden = true;
  }

  private renderHeaderActions(): void {
    const container = this.headerActionsEl;
    if (!container) return;
    clearChildren(container);

    this.collapseBtn = el('button', {
      className: 'btn btn-ghost btn-xs interview-collapse-btn',
      text: this.draft.collapsed ? 'Expand' : 'Collapse',
      attrs: {
        type: 'button',
        'aria-expanded': this.draft.collapsed ? 'false' : 'true',
      },
    });
    this.collapseBtn.addEventListener('click', () => {
      this.draft.collapsed = !this.draft.collapsed;
      if (this.bodyEl) {
        this.bodyEl.hidden = this.draft.collapsed;
      }
      if (this.collapseBtn) {
        this.collapseBtn.textContent = this.draft.collapsed
          ? 'Expand'
          : 'Collapse';
        this.collapseBtn.setAttribute(
          'aria-expanded',
          this.draft.collapsed ? 'false' : 'true',
        );
      }
    });

    container.append(this.collapseBtn);

    if (this.confirmingDismiss) {
      const confirmDiscardBtn = el('button', {
        className: 'btn btn-danger btn-xs interview-dismiss-confirm-btn',
        text: 'Discard feedback?',
        attrs: { type: 'button' },
      });
      confirmDiscardBtn.addEventListener('click', () => {
        this.dismissCurrentMatch();
      });
      const cancelDiscardBtn = el('button', {
        className: 'btn btn-ghost btn-xs interview-dismiss-cancel-btn',
        text: 'Cancel',
        attrs: { type: 'button' },
      });
      cancelDiscardBtn.addEventListener('click', () => {
        this.clearDismissConfirm();
        this.renderHeaderActions();
      });
      container.append(confirmDiscardBtn, cancelDiscardBtn);
      return;
    }

    const dismissBtn = el('button', {
      className: 'btn btn-ghost btn-xs interview-dismiss-btn',
      text: '×',
      attrs: {
        type: 'button',
        'aria-label': 'Dismiss quick match feedback',
        title: 'Dismiss',
      },
    });
    dismissBtn.addEventListener('click', () => {
      if (this.hasUnsavedDraft()) {
        this.clearDismissConfirm();
        this.confirmingDismiss = true;
        this.dismissConfirmTimer = setTimeout(() => {
          this.clearDismissConfirm();
          if (!this.destroyed) this.renderHeaderActions();
        }, 10_000);
        this.renderHeaderActions();
        return;
      }
      this.dismissCurrentMatch();
    });
    container.append(dismissBtn);
  }

  render(
    roomState: RoomState,
    currentPlayerName: string,
    memberToken?: string,
  ): void {
    if (this.destroyed) return;
    const summary = roomState.lastCompletedMatch ?? null;
    if (
      !summary ||
      !isInterviewWindowOpen(summary) ||
      this.expiredMatchIds.has(summary.matchId) ||
      this.isDismissed(summary.matchId)
    ) {
      this.activeMatchId = null;
      this.currentSummary = null;
      clearChildren(this.root);
      this.root.hidden = true;
      return;
    }

    this.root.hidden = false;
    this.currentSummary = summary;
    this.currentPlayerName = currentPlayerName;
    this.currentMemberToken = memberToken;

    if (this.activeMatchId !== summary.matchId) {
      this.activeMatchId = summary.matchId;
      this.renderedBuiltTowersKey = (summary.builtTowers ?? []).join(',');
      this.draft = createEmptyDraft();
      this.dirtyFields.clear();
      for (const report of filterPlayerReports(
        summary.reports,
        currentPlayerName,
      )) {
        if (report.postGameNote) {
          this.draft.reportAnnotations.set(report.reportId, report.postGameNote);
        }
      }
      this.buildCard();
      if (!this.fetchedMatchIds.has(summary.matchId)) {
        this.fetchedMatchIds.add(summary.matchId);
        void this.loadExistingInterview(
          summary.roomId,
          summary.matchId,
          memberToken,
        );
      }
      return;
    }

    // Same matchId: if builtTowers arrived on a follow-up update before the user edits the form,
    // rebuild the card so tower chips show the actual built towers instead of fallback chips.
    const nextBuiltTowersKey = (summary.builtTowers ?? []).join(',');
    if (
      nextBuiltTowersKey !== this.renderedBuiltTowersKey &&
      this.dirtyFields.size === 0
    ) {
      this.renderedBuiltTowersKey = nextBuiltTowersKey;
      this.buildCard();
      return;
    }

    // Same matchId: preserve all user-edited form fields; only refresh metadata and any new reports.
    if (this.summaryMetaEl) {
      this.summaryMetaEl.textContent = this.formatSummarySubtitle(summary);
    }
    this.updateGlasswakeStats(summary);
    const myReports = filterPlayerReports(summary.reports, currentPlayerName);
    const nextReportKey = myReports.map((r) => r.reportId).join(',');
    if (nextReportKey !== this.renderedReportIdsKey) {
      for (const r of myReports) {
        if (
          r.postGameNote &&
          !this.dirtyFields.has(`report:${r.reportId}`) &&
          !this.draft.reportAnnotations.has(r.reportId)
        ) {
          this.draft.reportAnnotations.set(r.reportId, r.postGameNote);
        }
      }
      this.renderReportsSection(myReports);
    } else {
      for (const r of myReports) {
        const input = this.reportInputs.get(r.reportId);
        if (
          input &&
          r.postGameNote !== undefined &&
          !this.dirtyFields.has(`report:${r.reportId}`)
        ) {
          this.draft.reportAnnotations.set(r.reportId, r.postGameNote);
          input.value = r.postGameNote;
        }
      }
    }
  }

  private formatSummarySubtitle(summary: LastCompletedMatchSummary): string {
    return `${summary.mapName} · ${summary.outcomeSummary} · ${formatDurationShort(summary.durationSec)}`;
  }

  private updateGlasswakeStats(summary: LastCompletedMatchSummary): void {
    const row = this.glasswakeStats;
    const stats = summary.glasswake;
    if (!row || !stats) return;
    const values = [
      ['Swarm kills', stats.swarmKills],
      ['Commanders left', stats.commanders],
      ['Supply drops', stats.supplies],
      ['Repairs', stats.repairs],
    ];
    if (stats.crownHealthPercent !== undefined) {
      values.push(['Crown health', `${stats.crownHealthPercent}%`]);
    }
    row.replaceChildren(...values.map(([label, value]) =>
      el('div', {}, el('dt', { text: String(label) }), el('dd', { text: String(value) })),
    ));
  }

  private async loadExistingInterview(
    roomId: string,
    matchId: string,
    memberToken?: string,
  ): Promise<void> {
    try {
      const res = await fetchMyMatchInterview(roomId, matchId, memberToken);
      if (this.destroyed || this.activeMatchId !== matchId) return;
      if (res.expired) {
        this.expiredMatchIds.add(matchId);
        this.activeMatchId = null;
        this.currentSummary = null;
        clearChildren(this.root);
        this.root.hidden = true;
        return;
      }
      if (!res.interview) return;

      const iv = res.interview;
      this.draft.submittedOnce = true;

      if (!this.dirtyFields.has('funRating') && iv.funRating !== undefined) {
        this.draft.funRating = iv.funRating;
      }
      if (!this.dirtyFields.has('difficulty') && iv.difficulty !== undefined) {
        this.draft.difficulty = iv.difficulty;
      }
      if (!this.dirtyFields.has('weakPicks') && Array.isArray(iv.weakPicks)) {
        this.draft.weakPicks = new Set(iv.weakPicks);
      }
      if (!this.dirtyFields.has('strongPicks') && Array.isArray(iv.strongPicks)) {
        this.draft.strongPicks = new Set(iv.strongPicks);
      }
      if (!this.dirtyFields.has('unfairWave')) {
        this.draft.unfairWave =
          typeof iv.unfairWave === 'number' ? String(iv.unfairWave) : '';
      }
      if (!this.dirtyFields.has('tags') && Array.isArray(iv.tags)) {
        this.draft.tags = new Set(iv.tags);
      }
      if (!this.dirtyFields.has('freeText') && typeof iv.freeText === 'string') {
        this.draft.freeText = iv.freeText;
      }
      if (iv.reportAnnotations) {
        for (const [reportId, note] of Object.entries(iv.reportAnnotations)) {
          if (!this.dirtyFields.has(`report:${reportId}`)) {
            this.draft.reportAnnotations.set(reportId, note);
          }
        }
      }
      this.syncControlsFromDraft();
    } catch {
      // Non-blocking optional fetch; ignore transient errors
    }
  }

  private buildCard(): void {
    const summary = this.currentSummary;
    if (!summary) return;

    clearChildren(this.root);
    this.funButtons = [];
    this.difficultyButtons = [];
    this.weakChipButtons.clear();
    this.strongChipButtons.clear();
    this.tagChipButtons.clear();
    this.reportInputs.clear();
    this.unfairWaveInput = null;
    this.reportListEl = null;

    this.summaryMetaEl = el('div', {
      className: 'interview-summary-meta',
      text: this.formatSummarySubtitle(summary),
    });
    this.glasswakeStats = summary.gameMode === 'glasswake'
      ? el('dl', { className: 'interview-glasswake' })
      : null;
    this.updateGlasswakeStats(summary);

    this.clearDismissConfirm();
    this.headerActionsEl = el('div', { className: 'interview-header-actions' });
    this.renderHeaderActions();

    const header = el(
      'div',
      { className: 'interview-header' },
      el(
        'div',
        { className: 'interview-header-title-group' },
        el('h2', {
          className: 'panel-title interview-title',
          text: 'Quick Match Feedback (Optional)',
        }),
        this.summaryMetaEl,
        this.glasswakeStats,
      ),
      this.headerActionsEl,
    );

    this.bodyEl = el('div', { className: 'interview-body' });
    this.bodyEl.hidden = this.draft.collapsed;

    // Step 1: 5-second quick rating + pacing + mode chips
    const step1 = el('div', { className: 'interview-step' });

    const funRow = el('div', { className: 'interview-control-row' });
    funRow.append(
      el('span', { className: 'field-label interview-label', text: 'Fun Rating' }),
    );
    const funGroup = el('div', {
      className: 'interview-pill-group',
      attrs: { role: 'group', 'aria-label': 'Fun rating 1 to 5' },
    });
    for (let rating = 1; rating <= 5; rating += 1) {
      const btn = el('button', {
        className: 'interview-chip-btn interview-star-btn',
        text: `${'★'.repeat(rating)} ${rating}`,
        attrs: {
          type: 'button',
          'aria-pressed': 'false',
          'data-fun-rating': String(rating),
        },
      });
      btn.addEventListener('click', () => {
        this.dirtyFields.add('funRating');
        this.draft.funRating = this.draft.funRating === rating ? null : rating;
        this.syncControlsFromDraft();
      });
      this.funButtons.push({ rating, btn });
      funGroup.append(btn);
    }
    funRow.append(funGroup);

    const diffRow = el('div', { className: 'interview-control-row' });
    diffRow.append(
      el('span', {
        className: 'field-label interview-label',
        text: 'Pacing / Difficulty',
      }),
    );
    const diffGroup = el('div', {
      className: 'interview-pill-group',
      attrs: { role: 'group', 'aria-label': 'Pacing and difficulty' },
    });
    const difficulties: Array<{ value: MatchInterviewDifficulty; label: string }> = [
      { value: 'too_easy', label: 'Too Easy' },
      { value: 'just_right', label: 'Just Right' },
      { value: 'too_hard', label: 'Too Hard' },
    ];
    for (const item of difficulties) {
      const btn = el('button', {
        className: 'interview-chip-btn',
        text: item.label,
        attrs: {
          type: 'button',
          'aria-pressed': 'false',
          'data-difficulty': item.value,
        },
      });
      btn.addEventListener('click', () => {
        this.dirtyFields.add('difficulty');
        this.draft.difficulty =
          this.draft.difficulty === item.value ? null : item.value;
        this.syncControlsFromDraft();
      });
      this.difficultyButtons.push({ value: item.value, btn });
      diffGroup.append(btn);
    }
    diffRow.append(diffGroup);
    step1.append(funRow, diffRow);

    const modeChips = getModeFeedbackChips(summary, this.customUnitNames);
    if (summary.gameMode === 'td') {
      if (!modeChips.weakStrongFromBuilt) {
        step1.append(
          el('div', {
            className: 'field-hint interview-td-hint',
            text: 'No per-tower telemetry recorded; showing common TD towers:',
          }),
        );
      }

      const weakRow = el('div', { className: 'interview-control-row' });
      weakRow.append(
        el('span', {
          className: 'field-label interview-label',
          text: 'Felt too weak',
          attrs: { id: 'interview-weak-label' },
        }),
      );
      const weakGroup = el('div', {
        className: 'interview-pill-group',
        attrs: { role: 'group', 'aria-labelledby': 'interview-weak-label' },
      });
      for (const choice of modeChips.weakStrongChoices) {
        const btn = el('button', {
          className: 'interview-chip-btn',
          text: choice.label,
          attrs: {
            type: 'button',
            'aria-pressed': 'false',
            'data-weak-pick': choice.id,
          },
        });
        btn.addEventListener('click', () => {
          this.dirtyFields.add('weakPicks');
          if (this.draft.weakPicks.has(choice.id)) {
            this.draft.weakPicks.delete(choice.id);
          } else {
            this.draft.weakPicks.add(choice.id);
          }
          this.syncControlsFromDraft();
        });
        this.weakChipButtons.set(choice.id, btn);
        weakGroup.append(btn);
      }
      weakRow.append(weakGroup);

      const strongRow = el('div', { className: 'interview-control-row' });
      strongRow.append(
        el('span', {
          className: 'field-label interview-label',
          text: 'Felt too strong',
          attrs: { id: 'interview-strong-label' },
        }),
      );
      const strongGroup = el('div', {
        className: 'interview-pill-group',
        attrs: { role: 'group', 'aria-labelledby': 'interview-strong-label' },
      });
      for (const choice of modeChips.weakStrongChoices) {
        const btn = el('button', {
          className: 'interview-chip-btn',
          text: choice.label,
          attrs: {
            type: 'button',
            'aria-pressed': 'false',
            'data-strong-pick': choice.id,
          },
        });
        btn.addEventListener('click', () => {
          this.dirtyFields.add('strongPicks');
          if (this.draft.strongPicks.has(choice.id)) {
            this.draft.strongPicks.delete(choice.id);
          } else {
            this.draft.strongPicks.add(choice.id);
          }
          this.syncControlsFromDraft();
        });
        this.strongChipButtons.set(choice.id, btn);
        strongGroup.append(btn);
      }
      strongRow.append(strongGroup);

      step1.append(weakRow, strongRow);
    }

    if (summary.gameMode === 'td' || (summary.gameMode === 'glasswake' && summary.maxWave)) {
      const waveMax = summary.maxWave ?? 100;
      const waveInput = el('input', {
        className: 'input input-compact input-mono interview-wave-input',
        attrs: {
          id: 'interview-unfair-wave',
          type: 'number',
          min: '1',
          max: String(waveMax),
          placeholder: `1–${waveMax}`,
          'aria-label': 'Unfair wave number',
        },
      });
      waveInput.addEventListener('input', () => {
        this.dirtyFields.add('unfairWave');
        this.draft.unfairWave = waveInput.value;
      });
      this.unfairWaveInput = waveInput;

      const waveRow = el(
        'div',
        { className: 'interview-control-row' },
        el('label', {
          className: 'field-label interview-label',
          text: 'Unfair wave #',
          attrs: { for: 'interview-unfair-wave' },
        }),
        waveInput,
      );

      step1.append(waveRow);
    }
    if (modeChips.tags.length > 0) {
      const tagsRow = el('div', { className: 'interview-control-row' });
      tagsRow.append(
        el('span', {
          className: 'field-label interview-label',
          text: 'Focus Areas',
          attrs: { id: 'interview-tags-label' },
        }),
      );
      const tagsGroup = el('div', {
        className: 'interview-pill-group',
        attrs: { role: 'group', 'aria-labelledby': 'interview-tags-label' },
      });
      for (const tag of modeChips.tags) {
        const btn = el('button', {
          className: 'interview-chip-btn',
          text: tag,
          attrs: {
            type: 'button',
            'aria-pressed': 'false',
            'data-mode-tag': tag,
          },
        });
        btn.addEventListener('click', () => {
          this.dirtyFields.add('tags');
          if (this.draft.tags.has(tag)) {
            this.draft.tags.delete(tag);
          } else {
            this.draft.tags.add(tag);
          }
          this.syncControlsFromDraft();
        });
        this.tagChipButtons.set(tag, btn);
        tagsGroup.append(btn);
      }
      tagsRow.append(tagsGroup);
      step1.append(tagsRow);
    }

    // Step 2: Inline mid-game ping annotation (filtered to current player)
    this.reportListEl = el('div', { className: 'interview-reports-section' });
    this.renderReportsSection(
      filterPlayerReports(summary.reports, this.currentPlayerName),
    );

    // Step 3: Free-text notes + Submit
    this.freeTextEl = el('textarea', {
      className: 'input interview-free-text',
      attrs: {
        rows: '2',
        placeholder: 'Anything else from your perspective?',
        'aria-label': 'Additional match feedback',
      },
    });
    this.freeTextEl.addEventListener('input', () => {
      this.dirtyFields.add('freeText');
      this.draft.freeText = this.freeTextEl?.value ?? '';
    });

    this.submitBtn = el('button', {
      className: 'btn btn-primary btn-sm interview-submit-btn',
      text: this.draft.submittedOnce ? 'Update Feedback' : 'Submit Feedback',
      attrs: { type: 'button' },
    });
    this.submitBtn.addEventListener('click', () => {
      void this.handleSubmit();
    });

    this.statusEl = el('span', {
      className: 'interview-status-text',
      attrs: { role: 'status' },
    });
    this.errorEl = el('div', {
      className: 'field-error interview-error-text',
      attrs: { role: 'alert' },
    });

    const step3 = el(
      'div',
      { className: 'interview-step interview-step-notes' },
      this.freeTextEl,
      el(
        'div',
        { className: 'interview-submit-row' },
        this.submitBtn,
        this.statusEl,
      ),
      this.errorEl,
    );

    this.bodyEl.append(step1, this.reportListEl, step3);

    const card = el(
      'section',
      {
        className: 'panel post-game-interview-card',
        attrs: {
          'aria-label': 'Quick Match Feedback',
          'data-match-id': summary.matchId,
        },
      },
      header,
      this.bodyEl,
    );

    this.root.append(card);
    this.syncControlsFromDraft();
  }

  private renderReportsSection(myReports: LastCompletedMatchReportRef[]): void {
    if (!this.reportListEl) return;
    clearChildren(this.reportListEl);
    this.reportInputs.clear();
    this.renderedReportIdsKey = myReports.map((r) => r.reportId).join(',');

    if (myReports.length === 0) {
      this.reportListEl.hidden = true;
      return;
    }

    this.reportListEl.hidden = false;
    this.reportListEl.append(
      el('div', {
        className: 'field-label interview-reports-heading',
        text: `Your Mid-Game Pings (${myReports.length})`,
      }),
    );

    for (const report of myReports) {
      const initialNote =
        this.draft.reportAnnotations.get(report.reportId) ??
        report.postGameNote ??
        '';
      const noteInput = el('input', {
        className: 'input interview-report-annotation-input',
        attrs: {
          type: 'text',
          placeholder: 'Add context for this ping (optional)…',
          'aria-label': `Follow-up note for report #${report.reportSeq}`,
          'data-report-id': report.reportId,
        },
      });
      noteInput.value = initialNote;
      noteInput.addEventListener('input', () => {
        this.dirtyFields.add(`report:${report.reportId}`);
        this.draft.reportAnnotations.set(report.reportId, noteInput.value);
      });
      this.reportInputs.set(report.reportId, noteInput);

      const item = el(
        'div',
        { className: 'interview-report-item' },
        el(
          'div',
          { className: 'interview-report-meta' },
          el('span', {
            className: 'interview-report-clock',
            text: formatReportClock(report),
          }),
          el('span', {
            className: `interview-cat-badge cat-${report.category}`,
            text: report.category,
          }),
          el('span', {
            className: 'interview-report-orig-note',
            text: report.note.trim().length > 0 ? report.note : '(no note)',
          }),
        ),
        noteInput,
      );
      this.reportListEl.append(item);
    }
  }

  private syncControlsFromDraft(): void {
    for (const { rating, btn } of this.funButtons) {
      const active = this.draft.funRating === rating;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    for (const { value, btn } of this.difficultyButtons) {
      const active = this.draft.difficulty === value;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    for (const [id, btn] of this.weakChipButtons.entries()) {
      const active = this.draft.weakPicks.has(id);
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    for (const [id, btn] of this.strongChipButtons.entries()) {
      const active = this.draft.strongPicks.has(id);
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    for (const [tag, btn] of this.tagChipButtons.entries()) {
      const active = this.draft.tags.has(tag);
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    if (this.unfairWaveInput) {
      this.unfairWaveInput.value = this.draft.unfairWave;
    }

    for (const [reportId, input] of this.reportInputs.entries()) {
      const val = this.draft.reportAnnotations.get(reportId);
      if (val !== undefined && input.value !== val) {
        input.value = val;
      }
    }

    if (this.freeTextEl && this.freeTextEl.value !== this.draft.freeText) {
      this.freeTextEl.value = this.draft.freeText;
    }

    if (this.submitBtn) {
      this.submitBtn.disabled = this.draft.submitting;
      this.submitBtn.textContent = this.draft.submitting
        ? 'Saving…'
        : this.draft.submittedOnce
          ? 'Update Feedback'
          : 'Submit Feedback';
    }

    if (this.statusEl) {
      this.statusEl.textContent = this.draft.statusMessage;
    }
    if (this.errorEl) {
      this.errorEl.textContent = this.draft.errorMessage;
      this.errorEl.hidden = this.draft.errorMessage.length === 0;
    }
  }

  private async handleSubmit(): Promise<void> {
    const summary = this.currentSummary;
    if (!summary || this.draft.submitting) return;

    this.draft.errorMessage = '';
    this.draft.statusMessage = '';

    const payload: SubmitMatchInterviewPayload = {};
    if (this.draft.funRating !== null) {
      payload.funRating = this.draft.funRating;
    }
    if (this.draft.difficulty !== null) {
      payload.difficulty = this.draft.difficulty;
    }
    if (this.draft.weakPicks.size > 0) {
      payload.weakPicks = Array.from(this.draft.weakPicks);
    }
    if (this.draft.strongPicks.size > 0) {
      payload.strongPicks = Array.from(this.draft.strongPicks);
    }
    if (summary.gameMode === 'td' || summary.gameMode === 'glasswake') {
      const rawWave = this.draft.unfairWave.trim();
      if (rawWave.length > 0) {
        const parsedWave = Number(rawWave);
        if (!Number.isInteger(parsedWave) || parsedWave < 1 || parsedWave > 999) {
          this.draft.errorMessage =
            'Unfair wave # must be a whole number between 1 and 999.';
          this.syncControlsFromDraft();
          return;
        }
        payload.unfairWave = parsedWave;
      } else if (this.draft.submittedOnce) {
        payload.unfairWave = null;
      }
    }
    if (this.draft.tags.size > 0) {
      payload.tags = Array.from(this.draft.tags);
    }
    if (this.draft.reportAnnotations.size > 0) {
      const annotations: Record<string, string> = {};
      for (const [reportId, note] of this.draft.reportAnnotations.entries()) {
        const trimmed = note.trim();
        if (trimmed.length > 0 || this.dirtyFields.has(`report:${reportId}`)) {
          annotations[reportId] = trimmed;
        }
      }
      if (Object.keys(annotations).length > 0) {
        payload.reportAnnotations = annotations;
      }
    }
    const freeTextTrimmed = this.draft.freeText.trim();
    if (freeTextTrimmed.length > 0) {
      payload.freeText = freeTextTrimmed;
    }

    this.draft.submitting = true;
    this.syncControlsFromDraft();

    try {
      await submitMatchInterview(
        summary.roomId,
        summary.matchId,
        payload,
        this.currentMemberToken,
      );
      if (this.destroyed || this.activeMatchId !== summary.matchId) return;
      this.draft.submitting = false;
      this.draft.submittedOnce = true;
      this.draft.statusMessage =
        'Feedback saved! You can edit for up to 15 min.';
      this.syncControlsFromDraft();
    } catch (err) {
      if (this.destroyed || this.activeMatchId !== summary.matchId) return;
      this.draft.submitting = false;
      if (err instanceof ApiError && err.status === 410) {
        this.draft.errorMessage =
          'The 15-minute feedback window has closed for this match.';
      } else {
        this.draft.errorMessage =
          err instanceof Error ? err.message : 'Failed to submit feedback.';
      }
      this.syncControlsFromDraft();
    }
  }
}
