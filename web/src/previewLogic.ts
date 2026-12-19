import type {
  ReplayCommandSample,
  ReplayTimelineEvent,
} from '@within-reason/shared';

export const DEFAULT_COMMAND_WINDOW_FRAMES = 1350; // 45s at 30 fps
export const DEFAULT_EVENT_BEFORE_FRAMES = 1800; // 60s before T
export const DEFAULT_EVENT_AFTER_FRAMES = 450; // 15s after T
export const DEFAULT_PING_BEFORE_FRAMES = 900; // 30s before T
export const DEFAULT_PING_AFTER_FRAMES = 150; // 5s after T

export type EventFeedFilter = 'all' | 'key' | 'chat';

export interface MinimapViewport {
  offsetX: number;
  offsetY: number;
  drawW: number;
  drawH: number;
  scale: number;
}

export interface NormalizedCanvasPoint {
  x: number;
  y: number;
}

/**
 * Lower bound binary search: smallest index `i` where `getKey(arr[i]) >= target`.
 */
function lowerBound<T>(
  arr: ReadonlyArray<T>,
  target: number,
  getKey: (item: T) => number,
): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (getKey(arr[mid]) < target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/**
 * Upper bound binary search: smallest index `i` where `getKey(arr[i]) > target`.
 */
function upperBound<T>(
  arr: ReadonlyArray<T>,
  target: number,
  getKey: (item: T) => number,
): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (getKey(arr[mid]) <= target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/**
 * Returns positional command samples within `[targetFrame - windowFrames .. targetFrame]`
 * in O(log N + K) time via binary search on time-sorted `samples`.
 */
export function sliceCommandsInWindow(
  samples: ReadonlyArray<ReplayCommandSample>,
  targetFrame: number,
  windowFrames = DEFAULT_COMMAND_WINDOW_FRAMES,
): ReplayCommandSample[] {
  if (
    samples.length === 0 ||
    !Number.isFinite(targetFrame) ||
    !Number.isFinite(windowFrames) ||
    windowFrames <= 0
  ) {
    return [];
  }
  const endFrame = Math.max(0, targetFrame);
  const startFrame = Math.max(0, endFrame - windowFrames);
  const startIdx = lowerBound(samples, startFrame, (s) => s[0]);
  const endIdx = upperBound(samples, endFrame, (s) => s[0]);
  if (startIdx >= endIdx) {
    return [];
  }
  return samples.slice(startIdx, endIdx);
}

/**
 * Returns timeline events within `[targetFrame - beforeFrames .. targetFrame + afterFrames]`
 * in O(log N + K) time via binary search on time-sorted `events`.
 */
export function sliceEventsAroundFrame(
  events: ReadonlyArray<ReplayTimelineEvent>,
  targetFrame: number,
  beforeFrames = DEFAULT_EVENT_BEFORE_FRAMES,
  afterFrames = DEFAULT_EVENT_AFTER_FRAMES,
): ReplayTimelineEvent[] {
  if (
    events.length === 0 ||
    !Number.isFinite(targetFrame) ||
    !Number.isFinite(beforeFrames) ||
    !Number.isFinite(afterFrames)
  ) {
    return [];
  }
  const minFrame = Math.max(0, targetFrame - Math.max(0, beforeFrames));
  const maxFrame = Math.max(minFrame, targetFrame + Math.max(0, afterFrames));
  const startIdx = lowerBound(events, minFrame, (e) => e.frame);
  const endIdx = upperBound(events, maxFrame, (e) => e.frame);
  if (startIdx >= endIdx) {
    return [];
  }
  return events.slice(startIdx, endIdx);
}

/**
 * Computes the aspect-preserving minimap draw rectangle inside `(canvasW, canvasH)`.
 */
export function computeMinimapViewport(
  mapW: number,
  mapH: number,
  canvasW: number,
  canvasH: number,
): MinimapViewport {
  const safeMapW = Number.isFinite(mapW) && mapW > 0 ? mapW : 4096;
  const safeMapH = Number.isFinite(mapH) && mapH > 0 ? mapH : 4096;
  const safeCanvasW = Number.isFinite(canvasW) && canvasW > 0 ? canvasW : 1;
  const safeCanvasH = Number.isFinite(canvasH) && canvasH > 0 ? canvasH : 1;

  const scale = Math.min(safeCanvasW / safeMapW, safeCanvasH / safeMapH);
  const drawW = safeMapW * scale;
  const drawH = safeMapH * scale;
  const offsetX = (safeCanvasW - drawW) / 2;
  const offsetY = (safeCanvasH - drawH) / 2;

  return { offsetX, offsetY, drawW, drawH, scale };
}

/**
 * Maps BAR world coordinates `(x, z)` in elmos to aspect-preserving canvas pixel
 * coordinates `(x, y)` inside `(canvasW, canvasH)`.
 */
export function normalizeWorldCoord(
  x: number,
  z: number,
  mapW: number,
  mapH: number,
  canvasW: number,
  canvasH: number,
): NormalizedCanvasPoint {
  const safeMapW = Number.isFinite(mapW) && mapW > 0 ? mapW : 4096;
  const safeMapH = Number.isFinite(mapH) && mapH > 0 ? mapH : 4096;
  const viewport = computeMinimapViewport(safeMapW, safeMapH, canvasW, canvasH);

  const clampedX = Math.min(Math.max(Number.isFinite(x) ? x : 0, 0), safeMapW);
  const clampedZ = Math.min(Math.max(Number.isFinite(z) ? z : 0, 0), safeMapH);

  return {
    x: viewport.offsetX + (clampedX / safeMapW) * viewport.drawW,
    y: viewport.offsetY + (clampedZ / safeMapH) * viewport.drawH,
  };
}

export function filterTimelineEvents(
  events: ReadonlyArray<ReplayTimelineEvent>,
  filter: EventFeedFilter,
): ReplayTimelineEvent[] {
  if (filter === 'all') {
    return [...events];
  }
  if (filter === 'chat') {
    return events.filter((e) => e.type === 'chat');
  }
  return events.filter(
    (e) => e.type === 'resign' || e.type === 'disconnect' || e.type === 'ping',
  );
}

export function getResignedPlayerNumsAtFrame(
  events: ReadonlyArray<ReplayTimelineEvent>,
  targetFrame: number,
): Set<number> {
  const resigned = new Set<number>();
  for (const ev of events) {
    if (ev.frame >= targetFrame) break;
    if (ev.type === 'resign') {
      resigned.add(ev.playerNum);
    }
  }
  return resigned;
}

export function frameFromChartPosition(
  clientX: number,
  rectLeft: number,
  rectWidth: number,
  totalFrames: number,
): number {
  const maxFrame = Math.max(1, Math.floor(totalFrames) - 1);
  if (!Number.isFinite(rectWidth) || rectWidth <= 0) {
    return 1;
  }
  const ratio = Math.min(Math.max((clientX - rectLeft) / rectWidth, 0), 1);
  return Math.min(maxFrame, Math.max(1, Math.round(ratio * maxFrame)));
}
