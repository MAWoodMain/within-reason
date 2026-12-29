import type { BarStartboxSet, CustomAllyTeamConfig, CustomLobbyConfig, StartBoxPoint } from '@within-reason/shared';
import { ALLY_BOX_COLORS, normalizePolyPoints, normalizeStartBoxFromDrag, polygonCentroid } from '../../../customLobbyLogic.js';
import { computeMinimapViewport } from '../../../previewLogic.js';
import type { StartBoxDrag } from './startBoxEditor.js';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(56, 189, 248, ${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

interface StartBoxView {
  custom: CustomLobbyConfig;
  siege: boolean;
  selectedIndex: number;
  drag: StartBoxDrag | null;
  officialSet?: BarStartboxSet;
  dims: { w: number; h: number };
  imageFailed: boolean;
  backdrop: (width: number, height: number) => CanvasImageSource | null;
}

export function drawStartBoxes(canvas: HTMLCanvasElement, options: StartBoxView): void {
  const { custom, dims, officialSet, selectedIndex, drag } = options;
  const parent = canvas.parentElement;
  const cssWidth = Math.max(240, parent?.clientWidth ?? canvas.clientWidth ?? 360);
  const cssHeight = 310;
  const dpr = Math.min(2, window.devicePixelRatio || 1);

  if (
    canvas.width !== Math.round(cssWidth * dpr) ||
    canvas.height !== Math.round(cssHeight * dpr)
  ) {
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, cssWidth, cssHeight);
  ctx.fillStyle = '#090d14';
  ctx.fillRect(0, 0, cssWidth, cssHeight);

  const vp = computeMinimapViewport(dims.w, dims.h, cssWidth, cssHeight);

  const backdrop = options.backdrop(vp.drawW * dpr, vp.drawH * dpr);
  if (backdrop) {
    ctx.drawImage(
      backdrop,
      vp.offsetX,
      vp.offsetY,
      vp.drawW,
      vp.drawH,
    );
    ctx.fillStyle = 'rgba(7, 10, 15, 0.2)';
    ctx.fillRect(vp.offsetX, vp.offsetY, vp.drawW, vp.drawH);
  } else {
    ctx.fillStyle = '#0e131b';
    ctx.fillRect(vp.offsetX, vp.offsetY, vp.drawW, vp.drawH);
    ctx.strokeStyle = 'rgba(148, 175, 214, 0.12)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 8; i += 1) {
      const gx = vp.offsetX + (vp.drawW * i) / 8;
      const gy = vp.offsetY + (vp.drawH * i) / 8;
      ctx.beginPath();
      ctx.moveTo(gx, vp.offsetY);
      ctx.lineTo(gx, vp.offsetY + vp.drawH);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(vp.offsetX, gy);
      ctx.lineTo(vp.offsetX + vp.drawW, gy);
      ctx.stroke();
    }
    if (options.imageFailed) {
      ctx.fillStyle = '#9fb0cc';
      ctx.font = '12px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        `Map preview unavailable (${custom.mapName})`,
        vp.offsetX + vp.drawW / 2,
        vp.offsetY + vp.drawH / 2,
      );
    }
  }

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(vp.offsetX, vp.offsetY, vp.drawW, vp.drawH);

  const path = (points: StartBoxPoint[]) => {
    ctx.beginPath();
    points.forEach((pt, index) => {
      const px = vp.offsetX + pt.x * vp.drawW;
      const py = vp.offsetY + pt.y * vp.drawH;
      if (index === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
  };

  const isFfa = Boolean(custom.isFfa);
  const ffaBadge = isFfa ? 'FFA' : undefined;

  // The Raptor opponent is added at launch and has no player slots.
  const previewTeams: CustomAllyTeamConfig[] = options.siege
    ? [...custom.allyTeams, {
        allyTeamId: 1, name: 'Raptors',
        startBox: { left: 0.75, top: 0, right: 1, bottom: 1 },
      }]
    : custom.allyTeams;
  previewTeams.forEach((team, idx) => {
    const color = ALLY_BOX_COLORS[idx % ALLY_BOX_COLORS.length];
    const boxLabel = isFfa ? `P${idx + 1}` : team.name || `Team ${idx + 1}`;
    const active = idx === selectedIndex ? drag : null;
    const isDraggingThis = active?.kind === 'rect';
    const officialBox = officialSet?.startboxes[idx];
    const polygon = team.startPoly && team.startPoly.length >= 3
      ? team.startPoly
      : officialBox?.poly;

    if (active?.kind === 'lasso') {
      const pts = active.points;
      const firstPx = vp.offsetX + pts[0].x * vp.drawW;
      const firstPy = vp.offsetY + pts[0].y * vp.drawH;

      if (pts.length >= 2) {
        path(pts);
        if (pts.length >= 3) {
          ctx.closePath();
          ctx.fillStyle = hexToRgba(color, 0.28);
          ctx.fill();
        }

        // Solid stroke along drawn path
        path(pts);
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // Dashed closing segment back to start point
        const last = pts[pts.length - 1];
        const lastPx = vp.offsetX + last.x * vp.drawW;
        const lastPy = vp.offsetY + last.y * vp.drawH;
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(lastPx, lastPy);
        ctx.lineTo(firstPx, firstPy);
        ctx.strokeStyle = hexToRgba(color, 0.85);
        ctx.lineWidth = 1.75;
        ctx.stroke();
        ctx.restore();
      }

      // Crisp start-point dot
      ctx.beginPath();
      ctx.arc(firstPx, firstPy, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = '#090d14';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      if (pts.length >= 3) {
        const c = polygonCentroid(pts);
        drawBoxLabel(
          ctx,
          boxLabel,
          vp.offsetX + c.x * vp.drawW,
          vp.offsetY + c.y * vp.drawH,
          color,
          ffaBadge,
        );
      }
    } else if (!isDraggingThis && polygon && polygon.length >= 3) {
      const poly = normalizePolyPoints(polygon);
      path(poly);
      ctx.closePath();
      ctx.fillStyle = hexToRgba(color, 0.24);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = idx === selectedIndex ? 2.5 : 1.75;
      ctx.stroke();

      const c = polygonCentroid(poly);
      drawBoxLabel(
        ctx,
        boxLabel,
        vp.offsetX + c.x * vp.drawW,
        vp.offsetY + c.y * vp.drawH,
        color,
        ffaBadge,
      );
    } else {
      const box = isDraggingThis
        ? normalizeStartBoxFromDrag(
            active.start.x,
            active.start.y,
            active.end.x,
            active.end.y,
            0.05,
          )
        : team.startBox;

      const rx = vp.offsetX + box.left * vp.drawW;
      const ry = vp.offsetY + box.top * vp.drawH;
      const rw = Math.max(4, (box.right - box.left) * vp.drawW);
      const rh = Math.max(4, (box.bottom - box.top) * vp.drawH);

      ctx.fillStyle = hexToRgba(color, isDraggingThis ? 0.34 : 0.24);
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = color;
      ctx.lineWidth = idx === selectedIndex ? 2.5 : 1.75;
      ctx.strokeRect(rx, ry, rw, rh);

      drawBoxLabel(
        ctx,
        boxLabel,
        rx + rw / 2,
        ry + rh / 2,
        color,
        ffaBadge,
      );
    }
  });

  ctx.restore();
}

function drawBoxLabel(
  ctx: CanvasRenderingContext2D,
  label: string,
  cx: number,
  cy: number,
  color: string,
  badge?: string,
): void {
  ctx.font = '700 12px Rajdhani, Inter, system-ui, sans-serif';
  const textW = ctx.measureText(label).width;
  const padX = 7;
  let badgeW = 0;
  const badgePadX = 4;
  const badgeGap = 5;
  if (badge) {
    ctx.font = '700 10px Rajdhani, Inter, system-ui, sans-serif';
    badgeW = ctx.measureText(badge).width + badgePadX * 2;
  }

  const boxW =
    textW + padX * 2 + (badge ? badgeGap + badgeW : 0);
  const boxH = 20;
  const left = cx - boxW / 2;
  const top = cy - boxH / 2;

  ctx.fillStyle = 'rgba(7, 10, 15, 0.86)';
  ctx.fillRect(left, top, boxW, boxH);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.strokeRect(left, top, boxW, boxH);

  ctx.font = '700 12px Rajdhani, Inter, system-ui, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, left + padX, cy + 0.5);

  if (badge) {
    const bx = left + padX + textW + badgeGap;
    const by = top + 3;
    const bh = boxH - 6;
    ctx.fillStyle = 'rgba(242, 169, 0, 0.24)';
    ctx.fillRect(bx, by, badgeW, bh);
    ctx.strokeStyle = 'rgba(242, 169, 0, 0.8)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, badgeW, bh);
    ctx.font = '700 10px Rajdhani, Inter, system-ui, sans-serif';
    ctx.fillStyle = '#fde68a';
    ctx.textAlign = 'center';
    ctx.fillText(badge, bx + badgeW / 2, cy + 0.5);
  }
}
