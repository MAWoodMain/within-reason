import {
  type CustomAllyTeamConfig,
  type CustomGameMode,
  type StartBoxPoint,
  type StartBoxRect,
} from '@within-reason/shared';
import { RoomError, type InternalRoom } from './roomModel.js';

export function clampUnit(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

function roundBoxCoord(value: number): number {
  return Math.round(clampUnit(value) * 10_000) / 10_000;
}

const MAX_START_POLY_VERTICES = 64;

function sanitizeStartPoly(raw: unknown): StartBoxPoint[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const points: StartBoxPoint[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      continue;
    }
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.x !== 'number' ||
      !Number.isFinite(obj.x) ||
      typeof obj.y !== 'number' ||
      !Number.isFinite(obj.y)
    ) {
      continue;
    }
    points.push({
      x: roundBoxCoord(obj.x),
      y: roundBoxCoord(obj.y),
    });
    if (points.length >= MAX_START_POLY_VERTICES) {
      break;
    }
  }
  return points.length >= 3 ? points : undefined;
}

export function normalizeStartBoxRect(raw: unknown): StartBoxRect {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new RoomError(
      'INVALID_START_BOX',
      'Start box must be an object with left, top, right, bottom',
      400,
    );
  }
  const obj = raw as Record<string, unknown>;
  const l = Number(obj.left);
  const t = Number(obj.top);
  const r = Number(obj.right);
  const b = Number(obj.bottom);
  if (
    !Number.isFinite(l) ||
    !Number.isFinite(t) ||
    !Number.isFinite(r) ||
    !Number.isFinite(b)
  ) {
    throw new RoomError(
      'INVALID_START_BOX',
      'Start box coordinates must be finite numbers',
      400,
    );
  }
  let left = roundBoxCoord(Math.min(l, r));
  let right = roundBoxCoord(Math.max(l, r));
  let top = roundBoxCoord(Math.min(t, b));
  let bottom = roundBoxCoord(Math.max(t, b));

  if (right <= left) {
    if (left <= 0.95) {
      right = roundBoxCoord(left + 0.05);
    } else {
      left = roundBoxCoord(right - 0.05);
    }
  }
  if (bottom <= top) {
    if (top <= 0.95) {
      bottom = roundBoxCoord(top + 0.05);
    } else {
      top = roundBoxCoord(bottom - 0.05);
    }
  }
  return { left, top, right, bottom };
}

export function generateDefaultStartBox(index: number, count: number): StartBoxRect {
  if (count <= 2) {
    return index === 0
      ? { left: 0, top: 0, right: 0.25, bottom: 1 }
      : { left: 0.75, top: 0, right: 1, bottom: 1 };
  }
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  const col = index % cols;
  const row = Math.floor(index / cols);
  const cellW = 1 / cols;
  const cellH = 1 / rows;
  const padX = cellW * 0.08;
  const padY = cellH * 0.08;
  return {
    left: roundBoxCoord(col * cellW + padX),
    top: roundBoxCoord(row * cellH + padY),
    right: roundBoxCoord((col + 1) * cellW - padX),
    bottom: roundBoxCoord((row + 1) * cellH - padY),
  };
}

export function generateDefaultAllyTeams(count: number): CustomAllyTeamConfig[] {
  const result: CustomAllyTeamConfig[] = [];
  for (let i = 0; i < count; i += 1) {
    result.push({
      allyTeamId: i,
      name: `Team ${i + 1}`,
      startBox: generateDefaultStartBox(i, count),
    });
  }
  return result;
}

export function normalizeAllyTeamsInput(
  raw: CustomAllyTeamConfig[] | undefined,
  gameMode: CustomGameMode = 'standard',
): CustomAllyTeamConfig[] {
  if (raw === undefined) raw = generateDefaultAllyTeams(2);
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 16) {
    throw new RoomError(
      'INVALID_ALLY_TEAM_COUNT',
      'allyTeams must contain between 2 and 16 teams',
      400,
    );
  }
  return raw.map((entry, idx) => {
    if (!entry || typeof entry !== 'object') {
      throw new RoomError(
        'INVALID_CUSTOM_CONFIG',
        `Invalid allyTeam entry at index ${idx}`,
        400,
      );
    }
    const name =
      typeof entry.name === 'string' && entry.name.trim().length > 0
        ? entry.name.trim().slice(0, 40)
        : `Team ${idx + 1}`;
    const startPoly = sanitizeStartPoly(entry.startPoly);
    let startBox: StartBoxRect;
    if (entry.startBox !== undefined) {
      startBox = normalizeStartBoxRect(entry.startBox);
    } else if (startPoly) {
      const xs = startPoly.map((pt) => pt.x);
      const ys = startPoly.map((pt) => pt.y);
      startBox = normalizeStartBoxRect({
        left: Math.min(...xs),
        top: Math.min(...ys),
        right: Math.max(...xs),
        bottom: Math.max(...ys),
      });
    } else {
      startBox = normalizeStartBoxRect(entry.startBox);
    }
    return {
      allyTeamId: idx,
      name: gameMode === 'scav' ? (idx === 0 ? 'Defenders' : 'Scavengers') : name,
      startBox,
      ...(startPoly ? { startPoly } : {}),
    };
  });
}

export function syncFfaAllyTeams(room: InternalRoom): void {
  if (
    room.mode !== 'custom' ||
    !room.customLobby ||
    !room.customLobby.isFfa
  ) {
    return;
  }
  const custom = room.customLobby;
  const activeSlots = room.slots.filter(
    (s) => s.mode === 'human' || s.mode === 'ai',
  );
  activeSlots.forEach((slot, idx) => {
    slot.allyTeamId = idx;
  });

  const prevCount = custom.allyTeams.length;
  const targetCount = Math.max(2, activeSlots.length);
  const countChanged = prevCount !== targetCount;

  const nextAllyTeams: CustomAllyTeamConfig[] = [];
  for (let i = 0; i < targetCount; i += 1) {
    const existingTeam = !countChanged ? custom.allyTeams[i] : undefined;
    const startBox = existingTeam?.startBox
      ? { ...existingTeam.startBox }
      : generateDefaultStartBox(i, targetCount);
    const startPoly = existingTeam?.startPoly
      ? sanitizeStartPoly(existingTeam.startPoly)
      : undefined;
    nextAllyTeams.push({
      allyTeamId: i,
      name: `Team ${i + 1}`,
      startBox,
      ...(startPoly ? { startPoly } : {}),
    });
  }
  custom.allyTeams = nextAllyTeams;
  if (countChanged) {
    delete custom.startBoxesSetEncoded;
  }
}
