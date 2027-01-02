import type {
  ReplayPreviewData,
  ReplayTimelineEvent,
  RoomState,
} from '@within-reason/shared';

import { buildMinimapImageUrl, fetchReplayPreview } from '../api.js';
import { clearChildren, el } from '../dom.js';
import {
  computeMinimapViewport,
  DEFAULT_COMMAND_WINDOW_FRAMES,
  DEFAULT_EVENT_AFTER_FRAMES,
  DEFAULT_EVENT_BEFORE_FRAMES,
  DEFAULT_PING_AFTER_FRAMES,
  DEFAULT_PING_BEFORE_FRAMES,
  type EventFeedFilter,
  filterTimelineEvents,
  frameFromChartPosition,
  getResignedPlayerNumsAtFrame,
  normalizeWorldCoord,
  sliceCommandsInWindow,
  sliceEventsAroundFrame,
} from '../previewLogic.js';
import {
  buildTeamColorMap,
  formatFramesAsTime,
  isMatchStatusActive,
} from '../rosterLogic.js';

export interface ReplayPreviewProps {
  onScrubPreview?: (frame: number) => void;
  onCommitTimestamp: (targetFrame: number) => void;
}

const ALLY_COLORS = ['#38bdf8', '#f43f5e', '#34d399', '#a78bfa', '#f2a900'];
const WINDOW_OPTIONS: ReadonlyArray<{ label: string; frames: number }> = [
  { label: '45s', frames: DEFAULT_COMMAND_WINDOW_FRAMES },
  { label: '90s', frames: 2700 },
  { label: '15s', frames: 450 },
  { label: 'Off', frames: 0 },
];
const SCRUB_DEBOUNCE_MS = 120;
const JUMP_BEFORE_FRAMES = 450; // 15 seconds

function allyColor(allyTeamId: number | null): string {
  if (allyTeamId === null || allyTeamId < 0) {
    return '#94a3b8';
  }
  return ALLY_COLORS[allyTeamId % ALLY_COLORS.length];
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(148, 163, 184, ${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, Math.max(1, maxLen - 1))}…`;
}

interface EventRowRef {
  event: ReplayTimelineEvent;
  rowEl: HTMLElement;
  mainBtn: HTMLButtonElement;
  jumpBtn: HTMLButtonElement | null;
}

export class ReplayPreview {
  private readonly root: HTMLElement;
  private readonly props: ReplayPreviewProps;

  private mountedReplayKey: string | null = null;
  private previewData: ReplayPreviewData | null = null;
  private loadingReplayKey: string | null = null;
  private loadError = '';

  private roomState: RoomState | null = null;
  private canEdit = false;
  private locked = true;
  private displayFrame = 1;

  private minimapImage: HTMLImageElement | null = null;
  private minimapImageReady = false;
  private windowOptionIdx = 0;
  private activeFilter: EventFeedFilter = 'all';

  private isDraggingChart = false;
  private hoverChartFrame: number | null = null;
  private scrubDebounceTimer: number | null = null;
  private resizeObserver: ResizeObserver | null = null;

  private playerAllyMap = new Map<number, number | null>();
  private teamColorMap = new Map<number, string>();

  // DOM references
  private statusEl: HTMLElement | null = null;
  private chartCanvas: HTMLCanvasElement | null = null;
  private chartHintEl: HTMLElement | null = null;
  private minimapCanvas: HTMLCanvasElement | null = null;
  private windowToggleBtn: HTMLButtonElement | null = null;
  private orderCountEl: HTMLElement | null = null;
  private eventListEl: HTMLElement | null = null;
  private filterButtons = new Map<EventFeedFilter, HTMLButtonElement>();
  private eventRows: EventRowRef[] = [];

  constructor(root: HTMLElement, props: ReplayPreviewProps) {
    this.root = root;
    this.props = props;
  }

  render(state: RoomState, token: string, canEdit: boolean): void {
    if (!state.replay) {
      clearChildren(this.root);
      this.mountedReplayKey = null;
      return;
    }
    const replayKey = `${state.roomId}:${state.replay.gameId}:${state.replay.unixTime}:${state.replay.totalFrames}`;
    const replayChanged = this.mountedReplayKey !== replayKey;
    this.roomState = state;
    this.canEdit = canEdit;
    this.locked = !canEdit || isMatchStatusActive(state.matchStatus);

    this.teamColorMap = buildTeamColorMap(state.replay.teams);
    this.playerAllyMap.clear();
    for (const p of state.replay.players) {
      this.playerAllyMap.set(p.playerNum, p.allyTeamId);
    }

    if (replayChanged) {
      this.mountedReplayKey = replayKey;
      this.previewData = null;
      this.loadError = '';
      this.minimapImage = null;
      this.minimapImageReady = false;
      this.displayFrame = state.targetFrame;
      this.activeFilter = 'all';
      this.buildShell();
      void this.loadPreview(state.roomId, replayKey, token);
    } else if (!this.isDraggingChart) {
      this.displayFrame = state.targetFrame;
    }

    this.updateInteractiveControls();
    this.drawAll();
    this.updateEventRowHighlights(false);
  }

  /**
   * Instant (<1ms) local visual scrub triggered by TimelinePicker slider drag.
   */
  setPreviewFrame(frame: number): void {
    if (!Number.isFinite(frame)) return;
    this.displayFrame = frame;
    this.drawAll();
    this.updateEventRowHighlights(false);
  }

  destroy(): void {
    if (this.scrubDebounceTimer !== null) {
      window.clearTimeout(this.scrubDebounceTimer);
      this.scrubDebounceTimer = null;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
  }

  private async loadPreview(
    roomId: string,
    replayKey: string,
    token: string,
  ): Promise<void> {
    this.loadingReplayKey = replayKey;
    this.setStatus('Loading preview…', false);

    try {
      const data = await fetchReplayPreview(roomId, token);
      if (this.mountedReplayKey !== replayKey) {
        return;
      }
      this.previewData = data;
      this.loadError = '';
      this.loadingReplayKey = null;
      this.setStatus('', false);

      if (data.hasMinimapImage) {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => {
          if (this.mountedReplayKey !== replayKey) return;
          this.minimapImage = img;
          this.minimapImageReady = true;
          this.drawMinimap();
        };
        img.onerror = () => {
          if (this.mountedReplayKey !== replayKey) return;
          this.minimapImage = null;
          this.minimapImageReady = false;
          this.drawMinimap();
        };
        const baseUrl = buildMinimapImageUrl(roomId, token);
        const sep = baseUrl.includes('?') ? '&' : '?';
        img.src = `${baseUrl}${sep}v=${encodeURIComponent(replayKey)}`;
      }

      this.rebuildEventList();
      this.updateInteractiveControls();
      this.drawAll();
      this.updateEventRowHighlights(false);
    } catch (err) {
      if (this.mountedReplayKey !== replayKey) {
        return;
      }
      this.loadingReplayKey = null;
      this.loadError =
        err instanceof Error ? err.message : 'Failed to load replay preview';
      this.setStatus(this.loadError, true);
    }
  }

  private buildShell(): void {
    this.destroy();
    clearChildren(this.root);
    this.filterButtons.clear();
    this.eventRows = [];

    const panel = el('section', {
      className: 'panel preview-panel',
      attrs: { 'aria-labelledby': 'preview-heading' },
    });

    const header = el(
      'div',
      { className: 'preview-header' },
      el('h2', {
        className: 'panel-title',
        text: 'Tactical Preview',
        attrs: { id: 'preview-heading' },
      }),
      (this.chartHintEl = el('span', {
        className: 'preview-hint-pill',
        text: this.locked ? 'Host playhead' : 'Drag chart to scrub',
      })),
    );

    this.statusEl = el('div', {
      className: 'preview-status',
      attrs: { role: 'status' },
    });
    this.statusEl.hidden = true;

    // 1. Interactive Activity Chart
    const chartSection = el('div', { className: 'preview-chart-section' });
    const chartHeader = el(
      'div',
      { className: 'preview-subhead' },
      el('span', { className: 'preview-subhead-title', text: 'Battle Activity (Cmds / 15s)' }),
      el(
        'div',
        { className: 'preview-mini-legend' },
        this.makeLegendChip('#38bdf8', 'AllyTeam 0', 'dot'),
        this.makeLegendChip('#f43f5e', 'AllyTeam 1', 'dot'),
        this.makeLegendChip('#f43f5e', 'Resign', 'diamond'),
        this.makeLegendChip('#f2a900', 'Ping', 'dot'),
      ),
    );

    const chartCanvas = el('canvas', {
      className: 'activity-chart-canvas',
      attrs: {
        role: 'img',
        'aria-label': 'Replay activity chart by AllyTeam over time',
      },
    });
    this.chartCanvas = chartCanvas;
    this.bindChartEvents(chartCanvas);
    chartSection.append(chartHeader, chartCanvas);

    // 2. Minimap + Event Feed Split Grid
    const bodyGrid = el('div', { className: 'preview-body-grid' });

    // 2a. Tactical Minimap Card
    const mapCard = el('div', { className: 'preview-card preview-map-card' });
    const windowToggleBtn = el('button', {
      className: 'btn btn-ghost btn-xs preview-window-btn',
      text: `Orders window: ${WINDOW_OPTIONS[this.windowOptionIdx].label}`,
      attrs: { type: 'button' },
    });
    windowToggleBtn.addEventListener('click', () => {
      this.windowOptionIdx = (this.windowOptionIdx + 1) % WINDOW_OPTIONS.length;
      windowToggleBtn.textContent = `Orders window: ${WINDOW_OPTIONS[this.windowOptionIdx].label}`;
      this.drawMinimap();
    });
    this.windowToggleBtn = windowToggleBtn;

    this.orderCountEl = el('span', {
      className: 'preview-order-count',
      text: '',
    });

    const mapHeader = el(
      'div',
      { className: 'preview-subhead' },
      el('span', { className: 'preview-subhead-title', text: '2D Tactical Minimap' }),
      el('div', { className: 'preview-map-controls' }, this.orderCountEl, windowToggleBtn),
    );

    const minimapCanvas = el('canvas', {
      className: 'minimap-canvas',
      attrs: {
        role: 'img',
        'aria-label': '2D tactical minimap showing start positions, recent orders, and map pings',
      },
    });
    this.minimapCanvas = minimapCanvas;

    const mapLegend = el(
      'div',
      { className: 'preview-map-legend' },
      this.makeLegendChip('#38bdf8', 'AllyTeam 0', 'dot'),
      this.makeLegendChip('#f43f5e', 'AllyTeam 1', 'dot'),
      this.makeLegendChip('#e2e8f0', 'Build', 'square'),
      this.makeLegendChip('#e2e8f0', 'Combat', 'ring'),
      this.makeLegendChip('#f2a900', 'Ping', 'dot'),
    );

    mapCard.append(mapHeader, minimapCanvas, mapLegend);

    // 2b. Synchronized Event & Chat Feed Card
    const feedCard = el('div', { className: 'preview-card preview-feed-card' });
    const filterBar = el('div', {
      className: 'preview-filter-bar',
      attrs: { role: 'group', 'aria-label': 'Event feed filter' },
    });

    const filters: ReadonlyArray<{ id: EventFeedFilter; label: string }> = [
      { id: 'all', label: 'All' },
      { id: 'key', label: 'Key Events' },
      { id: 'chat', label: 'Chat' },
    ];
    for (const f of filters) {
      const btn = el('button', {
        className: `preview-filter-chip${f.id === this.activeFilter ? ' is-active' : ''}`,
        text: f.label,
        attrs: { type: 'button', 'aria-pressed': f.id === this.activeFilter ? 'true' : 'false' },
      });
      btn.addEventListener('click', () => {
        if (this.activeFilter === f.id) return;
        this.activeFilter = f.id;
        for (const [key, b] of this.filterButtons) {
          const active = key === f.id;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        }
        this.rebuildEventList();
        this.updateEventRowHighlights(false);
      });
      this.filterButtons.set(f.id, btn);
      filterBar.append(btn);
    }

    const feedHeader = el(
      'div',
      { className: 'preview-subhead' },
      el('span', { className: 'preview-subhead-title', text: 'Events & Chat' }),
      filterBar,
    );

    this.eventListEl = el('div', { className: 'preview-event-list' });
    feedCard.append(feedHeader, this.eventListEl);

    bodyGrid.append(mapCard, feedCard);
    panel.append(header, this.statusEl, chartSection, bodyGrid);
    this.root.append(panel);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.drawAll();
      });
      this.resizeObserver.observe(chartCanvas);
      this.resizeObserver.observe(minimapCanvas);
    }
  }

  private makeLegendChip(
    color: string,
    label: string,
    shape: 'dot' | 'square' | 'ring' | 'diamond',
  ): HTMLElement {
    const swatch = el('span', {
      className: `legend-swatch swatch-${shape}`,
      attrs: { 'aria-hidden': 'true' },
    });
    if (shape === 'ring') {
      swatch.style.borderColor = color;
    } else {
      swatch.style.backgroundColor = color;
    }
    return el('span', { className: 'legend-item' }, swatch, el('span', { text: label }));
  }

  private bindChartEvents(canvas: HTMLCanvasElement): void {
    const computeFrame = (clientX: number): number | null => {
      if (!this.previewData) return null;
      const rect = canvas.getBoundingClientRect();
      return frameFromChartPosition(
        clientX,
        rect.left,
        rect.width,
        this.previewData.totalFrames,
      );
    };

    const scheduleCommit = (frame: number, immediate: boolean): void => {
      if (this.scrubDebounceTimer !== null) {
        window.clearTimeout(this.scrubDebounceTimer);
        this.scrubDebounceTimer = null;
      }
      if (immediate) {
        this.props.onCommitTimestamp(frame);
        return;
      }
      this.scrubDebounceTimer = window.setTimeout(() => {
        this.scrubDebounceTimer = null;
        this.props.onCommitTimestamp(frame);
      }, SCRUB_DEBOUNCE_MS);
    };

    const applyScrub = (frame: number, immediate: boolean): void => {
      this.displayFrame = frame;
      this.props.onScrubPreview?.(frame);
      this.drawAll();
      this.updateEventRowHighlights(true);
      scheduleCommit(frame, immediate);
    };

    canvas.addEventListener('pointerdown', (e) => {
      if (this.locked || !this.previewData || e.button !== 0) return;
      const frame = computeFrame(e.clientX);
      if (frame === null) return;
      this.isDraggingChart = true;
      canvas.setPointerCapture?.(e.pointerId);
      applyScrub(frame, false);
    });

    canvas.addEventListener('pointermove', (e) => {
      const frame = computeFrame(e.clientX);
      this.hoverChartFrame = frame;
      if (this.isDraggingChart && !this.locked && frame !== null) {
        applyScrub(frame, false);
      } else {
        this.drawActivityChart();
      }
    });

    const finishDrag = (e: PointerEvent) => {
      if (!this.isDraggingChart) return;
      this.isDraggingChart = false;
      if (canvas.hasPointerCapture?.(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
      const frame = computeFrame(e.clientX) ?? this.displayFrame;
      if (!this.locked) {
        applyScrub(frame, true);
      }
    };

    canvas.addEventListener('pointerup', finishDrag);
    canvas.addEventListener('pointercancel', finishDrag);
    canvas.addEventListener('pointerleave', () => {
      if (this.hoverChartFrame !== null) {
        this.hoverChartFrame = null;
        this.drawActivityChart();
      }
    });
  }

  private setStatus(text: string, isError: boolean): void {
    if (!this.statusEl) return;
    this.statusEl.textContent = text;
    this.statusEl.hidden = text.length === 0;
    this.statusEl.classList.toggle('is-error', isError);
  }

  private updateInteractiveControls(): void {
    if (this.chartCanvas) {
      this.chartCanvas.classList.toggle('is-scrubbable', !this.locked);
    }
    if (this.chartHintEl) {
      if (!this.canEdit) {
        this.chartHintEl.textContent = 'Host / editor playhead';
      } else if (this.locked) {
        this.chartHintEl.textContent = 'Locked while live';
      } else {
        this.chartHintEl.textContent = 'Drag chart to scrub';
      }
    }
    for (const ref of this.eventRows) {
      ref.rowEl.classList.toggle('is-clickable', !this.locked);
      ref.mainBtn.disabled = this.locked;
      if (ref.jumpBtn) {
        ref.jumpBtn.hidden = this.locked;
        ref.jumpBtn.disabled = this.locked;
      }
    }
  }

  private rebuildEventList(): void {
    if (!this.eventListEl) return;
    clearChildren(this.eventListEl);
    this.eventRows = [];

    const data = this.previewData;
    if (!data) return;

    const allEvents = data.events;
    const keyCount = filterTimelineEvents(allEvents, 'key').length;
    const chatCount = filterTimelineEvents(allEvents, 'chat').length;

    const allBtn = this.filterButtons.get('all');
    if (allBtn) allBtn.textContent = `All (${allEvents.length})`;
    const keyBtn = this.filterButtons.get('key');
    if (keyBtn) keyBtn.textContent = `Key (${keyCount})`;
    const chatBtn = this.filterButtons.get('chat');
    if (chatBtn) chatBtn.textContent = `Chat (${chatCount})`;

    const visible = filterTimelineEvents(allEvents, this.activeFilter);
    if (visible.length === 0) {
      this.eventListEl.append(
        el('div', {
          className: 'preview-empty-feed',
          text:
            this.activeFilter === 'all'
              ? 'No events recorded.'
              : 'No matching events.',
        }),
      );
      return;
    }

    const maxFrame = Math.max(1, data.totalFrames - 1);
    const frag = document.createDocumentFragment();

    for (const ev of visible) {
      const row = el('div', {
        className: `preview-event-row event-type-${ev.type}${!this.locked ? ' is-clickable' : ''}`,
      });

      const timeEl = el('span', {
        className: 'event-time',
        text: formatFramesAsTime(ev.frame),
      });

      const badgeLabel =
        ev.type === 'resign'
          ? 'Resign'
          : ev.type === 'disconnect'
            ? 'Left'
            : ev.type === 'ping'
              ? 'Ping'
              : ev.scope === 'allies'
                ? 'Allies'
                : ev.scope === 'spectators'
                  ? 'Spec'
                  : 'Chat';

      const badge = el('span', {
        className: `event-badge badge-${ev.type}`,
        text: badgeLabel,
      });

      const authorEl = el('span', {
        className: 'event-author',
        text: ev.playerName,
      });
      if (ev.allyTeamId !== null) {
        authorEl.style.color = allyColor(ev.allyTeamId);
      }

      const textEl = el('span', {
        className: 'event-text',
        text: ev.text,
      });

      const body = el('span', { className: 'event-body' }, authorEl, textEl);

      const mainBtn = el(
        'button',
        {
          className: 'event-main-btn',
          attrs: {
            type: 'button',
            'aria-label': `Jump to ${formatFramesAsTime(ev.frame)} ${badgeLabel} ${ev.playerName}: ${ev.text}`,
            ...(this.locked ? { disabled: '' } : {}),
          },
        },
        timeEl,
        badge,
        body,
      );
      mainBtn.disabled = this.locked;
      mainBtn.addEventListener('click', () => {
        if (this.locked) return;
        const target = Math.min(maxFrame, Math.max(1, ev.frame));
        this.displayFrame = target;
        this.props.onScrubPreview?.(target);
        this.drawAll();
        this.updateEventRowHighlights(false);
        this.props.onCommitTimestamp(target);
      });

      const jumpBeforeBtn = el('button', {
        className: 'btn btn-ghost btn-xs event-jump-btn',
        text: 'Jump -15s',
        attrs: {
          type: 'button',
          title: `Jump 15 seconds before ${formatFramesAsTime(ev.frame)}`,
        },
      });
      jumpBeforeBtn.hidden = this.locked;
      jumpBeforeBtn.disabled = this.locked;

      jumpBeforeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.locked) return;
        const target = Math.min(maxFrame, Math.max(1, ev.frame - JUMP_BEFORE_FRAMES));
        this.displayFrame = target;
        this.props.onScrubPreview?.(target);
        this.drawAll();
        this.updateEventRowHighlights(false);
        this.props.onCommitTimestamp(target);
      });

      row.append(mainBtn, jumpBeforeBtn);
      frag.append(row);
      this.eventRows.push({ event: ev, rowEl: row, mainBtn, jumpBtn: jumpBeforeBtn });
    }

    this.eventListEl.append(frag);
  }

  private updateEventRowHighlights(scrollIntoView: boolean): void {
    if (this.eventRows.length === 0 || !this.previewData) return;

    const nearSet = new Set(
      sliceEventsAroundFrame(
        this.previewData.events,
        this.displayFrame,
        DEFAULT_EVENT_BEFORE_FRAMES,
        DEFAULT_EVENT_AFTER_FRAMES,
      ),
    );

    let closestRef: EventRowRef | null = null;
    let closestDist = Number.POSITIVE_INFINITY;

    for (const ref of this.eventRows) {
      const isNear = nearSet.has(ref.event);
      ref.rowEl.classList.toggle('is-near-playhead', isNear);
      ref.rowEl.classList.remove('is-active-event');
      if (isNear) {
        const dist = Math.abs(ref.event.frame - this.displayFrame);
        if (dist < closestDist) {
          closestDist = dist;
          closestRef = ref;
        }
      }
    }

    if (closestRef) {
      closestRef.rowEl.classList.add('is-active-event');
      if (scrollIntoView && this.eventListEl) {
        const container = this.eventListEl;
        const rowTop = closestRef.rowEl.offsetTop;
        const rowBottom = rowTop + closestRef.rowEl.offsetHeight;
        if (
          rowTop < container.scrollTop ||
          rowBottom > container.scrollTop + container.clientHeight
        ) {
          container.scrollTop = Math.max(
            0,
            rowTop - container.clientHeight / 2 + closestRef.rowEl.offsetHeight / 2,
          );
        }
      }
    }
  }

  private drawAll(): void {
    this.drawActivityChart();
    this.drawMinimap();
  }

  private setupCanvas(
    canvas: HTMLCanvasElement,
    fallbackW: number,
    fallbackH: number,
  ): { ctx: CanvasRenderingContext2D; width: number; height: number } | null {
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width || fallbackW));
    const height = Math.max(1, Math.round(rect.height || fallbackH));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, width, height };
  }

  private drawActivityChart(): void {
    if (!this.chartCanvas) return;
    const setup = this.setupCanvas(this.chartCanvas, 640, 116);
    if (!setup) return;
    const { ctx, width, height } = setup;

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, width, height);

    const data = this.previewData;
    if (!data) {
      ctx.fillStyle = '#94a6c2';
      ctx.font = '12px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        this.loadingReplayKey ? 'Extracting replay timeline…' : 'Preview unavailable',
        width / 2,
        height / 2,
      );
      return;
    }

    const padTop = 20;
    const padBottom = 22;
    const chartH = Math.max(24, height - padTop - padBottom);
    const totalFrames = Math.max(1, data.totalFrames);
    const buckets = data.activityBuckets;

    // Subtle horizontal gridlines
    ctx.strokeStyle = 'rgba(148, 175, 214, 0.1)';
    ctx.lineWidth = 1;
    for (const frac of [0.25, 0.5, 0.75, 1]) {
      const y = padTop + chartH * frac;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // Determine max bucket total for scaling
    let maxBucket = 1;
    const allyKeysSet = new Set<number>();
    for (const b of buckets) {
      if (b.total > maxBucket) maxBucket = b.total;
      for (const k of Object.keys(b.byAllyTeam)) {
        allyKeysSet.add(Number(k));
      }
    }
    const sortedAllyKeys = [...allyKeysSet].sort((a, b) => a - b);

    // Draw stacked bars per bucket
    const n = Math.max(1, buckets.length);
    const barSlotW = width / n;
    const barW = Math.max(1.5, barSlotW - (barSlotW > 4 ? 1 : 0));

    for (let i = 0; i < buckets.length; i++) {
      const b = buckets[i];
      if (b.total <= 0) continue;
      const x = i * barSlotW;
      let stackY = padTop + chartH;

      for (const allyId of sortedAllyKeys) {
        const count = b.byAllyTeam[allyId] ?? 0;
        if (count <= 0) continue;
        const segH = Math.max(1, (count / maxBucket) * (chartH - 4));
        stackY -= segH;
        ctx.fillStyle = hexToRgba(allyColor(allyId), 0.86);
        ctx.fillRect(x, stackY, barW, segH);
      }
    }

    // Draw top milestone rail markers (resignations, disconnects, pings)
    for (const ev of data.events) {
      if (ev.type === 'chat') continue;
      const mx = Math.min(width - 4, Math.max(4, (ev.frame / totalFrames) * width));
      if (ev.type === 'resign') {
        ctx.fillStyle = '#f43f5e';
        ctx.beginPath();
        ctx.moveTo(mx, 4);
        ctx.lineTo(mx + 4.5, 9);
        ctx.lineTo(mx, 14);
        ctx.lineTo(mx - 4.5, 9);
        ctx.closePath();
        ctx.fill();
      } else if (ev.type === 'ping') {
        ctx.fillStyle = '#f2a900';
        ctx.beginPath();
        ctx.arc(mx, 10, 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (ev.type === 'disconnect') {
        ctx.fillStyle = '#fb923c';
        ctx.fillRect(mx - 1.5, 6, 3, 7);
      }
    }

    // Bottom time axis labels
    ctx.fillStyle = '#94a6c2';
    ctx.font = '10px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'bottom';
    for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
      const f = Math.round(totalFrames * frac);
      const lx = frac * width;
      ctx.textAlign = frac === 0 ? 'left' : frac === 1 ? 'right' : 'center';
      const clampedX = frac === 0 ? 4 : frac === 1 ? width - 4 : lx;
      ctx.fillText(formatFramesAsTime(f), clampedX, height - 4);
    }

    // Hover hairline
    if (this.hoverChartFrame !== null && !this.isDraggingChart) {
      const hx = (this.hoverChartFrame / totalFrames) * width;
      ctx.strokeStyle = 'rgba(238, 242, 249, 0.35)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, padTop);
      ctx.lineTo(hx, padTop + chartH);
      ctx.stroke();
      ctx.setLineDash([]);

      const hoverText = formatFramesAsTime(this.hoverChartFrame);
      ctx.font = '10px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = ctx.measureText(hoverText).width + 10;
      const tx = Math.min(width - tw - 2, Math.max(2, hx - tw / 2));
      ctx.fillStyle = 'rgba(9, 13, 20, 0.94)';
      ctx.fillRect(tx, padTop + 2, tw, 16);
      ctx.strokeStyle = '#52688a';
      ctx.lineWidth = 1;
      ctx.strokeRect(tx + 0.5, padTop + 2.5, tw - 1, 15);
      ctx.fillStyle = '#eef2f9';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(hoverText, tx + tw / 2, padTop + 10);
    }

    // Crisp gold playhead at displayFrame
    const px = Math.min(width - 1, Math.max(1, (this.displayFrame / totalFrames) * width));
    ctx.fillStyle = 'rgba(242, 169, 0, 0.16)';
    ctx.fillRect(px - 3, padTop, 6, chartH);

    ctx.strokeStyle = '#f2a900';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, 2);
    ctx.lineTo(px, padTop + chartH);
    ctx.stroke();

    // Playhead handle diamond
    ctx.fillStyle = '#f2a900';
    ctx.beginPath();
    ctx.moveTo(px, 1);
    ctx.lineTo(px + 5, 7);
    ctx.lineTo(px, 13);
    ctx.lineTo(px - 5, 7);
    ctx.closePath();
    ctx.fill();
  }

  private drawMinimap(): void {
    if (!this.minimapCanvas) return;
    const setup = this.setupCanvas(this.minimapCanvas, 380, 320);
    if (!setup) return;
    const { ctx, width, height } = setup;

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, width, height);

    const data = this.previewData;
    if (!data) {
      ctx.fillStyle = '#94a6c2';
      ctx.font = '12px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        this.loadingReplayKey ? 'Loading tactical map…' : 'Minimap unavailable',
        width / 2,
        height / 2,
      );
      return;
    }

    const mapW = data.mapWidthElmos;
    const mapH = data.mapHeightElmos;
    const vp = computeMinimapViewport(mapW, mapH, width, height);

    // Background image or tactical coordinate grid
    if (this.minimapImageReady && this.minimapImage) {
      ctx.drawImage(this.minimapImage, vp.offsetX, vp.offsetY, vp.drawW, vp.drawH);
      ctx.fillStyle = 'rgba(7, 10, 15, 0.24)';
      ctx.fillRect(vp.offsetX, vp.offsetY, vp.drawW, vp.drawH);
    } else {
      ctx.fillStyle = '#0e131b';
      ctx.fillRect(vp.offsetX, vp.offsetY, vp.drawW, vp.drawH);

      // Subtle tactical grid (every 1024 elmos)
      ctx.strokeStyle = 'rgba(148, 175, 214, 0.12)';
      ctx.lineWidth = 1;
      const stepElmos = 1024;
      for (let gx = stepElmos; gx < mapW; gx += stepElmos) {
        const sx = vp.offsetX + (gx / mapW) * vp.drawW;
        ctx.beginPath();
        ctx.moveTo(sx, vp.offsetY);
        ctx.lineTo(sx, vp.offsetY + vp.drawH);
        ctx.stroke();
      }
      for (let gz = stepElmos; gz < mapH; gz += stepElmos) {
        const sy = vp.offsetY + (gz / mapH) * vp.drawH;
        ctx.beginPath();
        ctx.moveTo(vp.offsetX, sy);
        ctx.lineTo(vp.offsetX + vp.drawW, sy);
        ctx.stroke();
      }
    }

    // Map border
    ctx.strokeStyle = 'rgba(82, 104, 138, 0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(vp.offsetX + 0.5, vp.offsetY + 0.5, vp.drawW - 1, vp.drawH - 1);

    // Rolling order activity overlay
    const windowFrames = WINDOW_OPTIONS[this.windowOptionIdx].frames;
    const activeOrders =
      windowFrames > 0
        ? sliceCommandsInWindow(data.commandSamples, this.displayFrame, windowFrames)
        : [];

    if (this.orderCountEl) {
      this.orderCountEl.textContent =
        windowFrames > 0 ? `${activeOrders.length.toLocaleString()} orders` : 'Overlay off';
    }

    if (activeOrders.length > 0 && windowFrames > 0) {
      const windowStart = Math.max(0, this.displayFrame - windowFrames);
      for (const sample of activeOrders) {
        const [frame, playerNum, kindCode, wx, wz] = sample;
        const pt = normalizeWorldCoord(wx, wz, mapW, mapH, width, height);
        const ageRatio = Math.min(
          1,
          Math.max(0, (frame - windowStart) / windowFrames),
        );
        const allyId = this.playerAllyMap.get(playerNum) ?? null;
        const baseHex = allyColor(allyId);

        if (kindCode === 0) {
          // Move: soft dot
          ctx.fillStyle = hexToRgba(baseHex, 0.14 + 0.56 * ageRatio);
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 2.3, 0, Math.PI * 2);
          ctx.fill();
        } else if (kindCode === 2) {
          // Build: crisp square
          ctx.fillStyle = hexToRgba(baseHex, 0.22 + 0.72 * ageRatio);
          ctx.fillRect(pt.x - 2.5, pt.y - 2.5, 5, 5);
        } else {
          // Combat: bright ring/pulse
          const pulseR = 4.2 + (1 - ageRatio) * 2.5;
          ctx.strokeStyle = hexToRgba(baseHex, 0.3 + 0.7 * ageRatio);
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, pulseR, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = hexToRgba('#ffffff', 0.25 + 0.65 * ageRatio);
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Start positions + resigned state at displayFrame
    const resignedSet = getResignedPlayerNumsAtFrame(data.events, this.displayFrame);
    ctx.font = '600 10px Inter, system-ui, sans-serif';
    for (const sp of data.startPositions) {
      const pt = normalizeWorldCoord(sp.x, sp.z, mapW, mapH, width, height);
      const isResigned = resignedSet.has(sp.playerNum);
      const fillCol =
        this.teamColorMap.get(sp.teamId) ?? allyColor(sp.allyTeamId);
      const ringCol = allyColor(sp.allyTeamId);

      ctx.save();
      if (isResigned) {
        ctx.globalAlpha = 0.45;
      }

      // Outer dark halo + ally ring + team fill
      ctx.fillStyle = 'rgba(6, 10, 18, 0.85)';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 7.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = fillCol;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = ringCol;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 6.0, 0, Math.PI * 2);
      ctx.stroke();

      // Player label pill
      const label = truncateText(sp.playerName, 14);
      const labelW = ctx.measureText(label).width + 8;
      const labelH = 14;
      const lx = Math.min(width - labelW - 3, Math.max(3, pt.x - labelW / 2));
      const ly =
        pt.y + 9 + labelH < height - 2 ? pt.y + 9 : Math.max(3, pt.y - 9 - labelH);

      ctx.fillStyle = 'rgba(9, 13, 20, 0.88)';
      ctx.fillRect(lx, ly, labelW, labelH);
      ctx.fillStyle = isResigned ? '#94a3b8' : '#eef2f9';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, lx + labelW / 2, ly + labelH / 2 + 0.5);
      ctx.restore();

      if (isResigned) {
        // Crisp red X over resigned start position
        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pt.x - 5, pt.y - 5);
        ctx.lineTo(pt.x + 5, pt.y + 5);
        ctx.moveTo(pt.x + 5, pt.y - 5);
        ctx.lineTo(pt.x - 5, pt.y + 5);
        ctx.stroke();
      }
    }

    // Recent map ping callouts ([targetFrame - 30s .. targetFrame + 5s])
    const recentEvents = sliceEventsAroundFrame(
      data.events,
      this.displayFrame,
      DEFAULT_PING_BEFORE_FRAMES,
      DEFAULT_PING_AFTER_FRAMES,
    );
    ctx.font = '600 10px Inter, system-ui, sans-serif';
    for (const ev of recentEvents) {
      if (ev.type !== 'ping' || ev.x === undefined || ev.z === undefined) {
        continue;
      }
      const pt = normalizeWorldCoord(ev.x, ev.z, mapW, mapH, width, height);

      // Amber beacon rings
      ctx.strokeStyle = 'rgba(242, 169, 0, 0.88)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 8, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#f2a900';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3.2, 0, Math.PI * 2);
      ctx.fill();

      // Dark-pill callout
      const calloutText = truncateText(
        ev.text && ev.text !== 'Map ping' ? ev.text : `${ev.playerName} ping`,
        26,
      );
      const pillW = ctx.measureText(calloutText).width + 12;
      const pillH = 18;
      const px = Math.min(width - pillW - 4, Math.max(4, pt.x - pillW / 2));
      const py = Math.max(4, pt.y - pillH - 10);

      ctx.fillStyle = 'rgba(9, 13, 20, 0.94)';
      ctx.fillRect(px, py, pillW, pillH);
      ctx.strokeStyle = '#f2a900';
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 0.5, py + 0.5, pillW - 1, pillH - 1);

      ctx.fillStyle = '#fde68a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(calloutText, px + pillW / 2, py + pillH / 2 + 0.5);
    }
  }
}
