import type { BarStartboxSet, CustomAllyTeamConfig, StartBoxPoint } from '@within-reason/shared';
import {
  clampPointToMap,
  clampStartBoxRect,
  normalizePolyPoints,
  normalizeStartBoxFromDrag,
  polygonBoundingRect,
  simplifyStartPolygon,
} from '../../../customLobbyLogic.js';
import { computeMinimapViewport } from '../../../previewLogic.js';

export type StartBoxDrag =
  | { kind: 'rect'; start: StartBoxPoint; end: StartBoxPoint }
  | { kind: 'lasso'; points: StartBoxPoint[] };

interface EditorCallbacks {
  dimensions(): { w: number; h: number };
  onShift(): void;
  getMode?: () => 'rect' | 'lasso';
  preview(drag: StartBoxDrag | null): void;
  commit(drag: StartBoxDrag): void;
}

function onEdge(point: StartBoxPoint) {
  return point.x === 0 || point.x === 1 || point.y === 0 || point.y === 1;
}

/** Each canvas owns one pointer gesture. Replacing the canvas abandons its draft. */
export function attachStartBoxEditor(canvas: HTMLCanvasElement, callbacks: EditorCallbacks) {
  let drag: StartBoxDrag | null = null;

  function position(event: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const { w, h } = callbacks.dimensions();
    const viewport = computeMinimapViewport(w, h, rect.width, rect.height);
    if (viewport.drawW <= 0 || viewport.drawH <= 0) return null;
    return clampPointToMap(
      (event.clientX - rect.left - viewport.offsetX) / viewport.drawW,
      (event.clientY - rect.top - viewport.offsetY) / viewport.drawH,
    );
  }

  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    const point = position(event);
    if (!point) return;
    canvas.setPointerCapture(event.pointerId);
    if (event.shiftKey || callbacks.getMode?.() === 'lasso') {
      if (event.shiftKey) callbacks.onShift();
      drag = { kind: 'lasso', points: [point] };
    } else {
      drag = { kind: 'rect', start: point, end: point };
    }
    callbacks.preview(drag);
  });

  canvas.addEventListener('pointermove', event => {
    if (!drag) return;
    const point = position(event);
    if (!point) return;
    if (drag.kind === 'lasso') {
      const last = drag.points[drag.points.length - 1];
      const distance = Math.hypot(point.x - last.x, point.y - last.y);
      const corner = (point.x === 0 || point.x === 1) && (point.y === 0 || point.y === 1);
      const edgeTransition = onEdge(point) !== onEdge(last) || corner;
      if (distance < 0.01 && !(edgeTransition && distance > 0.001)) return;
      drag.points.push(point);
    } else {
      drag.end = point;
    }
    callbacks.preview(drag);
  });

  canvas.addEventListener('pointerup', () => {
    if (drag) callbacks.commit(drag);
    drag = null;
  });
  canvas.addEventListener('pointercancel', () => {
    drag = null;
    callbacks.preview(null);
  });
}

/** Commit a manual edit while preserving geometry from the selected official preset. */
export function editStartBoxes(
  teams: CustomAllyTeamConfig[],
  selectedIndex: number,
  preset: BarStartboxSet | undefined,
  drag: StartBoxDrag,
): CustomAllyTeamConfig[] | null {
  const selected = teams[selectedIndex];
  if (!selected) return null;
  let edited: CustomAllyTeamConfig;
  if (drag.kind === 'lasso') {
    const points = simplifyStartPolygon(drag.points, 0.012, 32);
    if (points.length < 3) return null;
    const xs = points.map(point => point.x);
    const ys = points.map(point => point.y);
    // Check the drawn size before the bounding rectangle applies its minimum.
    if (Math.max(...xs) - Math.min(...xs) < 0.03 || Math.max(...ys) - Math.min(...ys) < 0.03) return null;
    edited = { ...selected, startBox: polygonBoundingRect(points), startPoly: points };
  } else {
    const { start, end } = drag;
    const { startPoly: _drop, ...rest } = selected;
    edited = { ...rest, startBox: normalizeStartBoxFromDrag(start.x, start.y, end.x, end.y) };
  }

  return teams.map((team, index) => {
    if (index === selectedIndex) return edited;
    const official = preset?.startboxes[index];
    if (!official || (team.startPoly && team.startPoly.length >= 3)) return team;
    // Rectangular edits restore the official rectangle, lasso edits retain the current one.
    const preserved = drag.kind === 'rect' ? { ...team, startBox: clampStartBoxRect(official.rect) } : team;
    return official.poly?.length >= 3
      ? { ...preserved, startPoly: normalizePolyPoints(official.poly) }
      : preserved;
  });
}
