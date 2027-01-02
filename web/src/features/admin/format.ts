import {
  type CustomGameMode,
  type MatchArchiveMeta,
  type MatchInterviewDifficulty,
  TD_BUILTIN_TOWERS,
} from '@within-reason/shared';
import { shortModeName } from '../../gameModes.js';

const TD_TOWER_NAME_BY_ID = new Map<string, string>(
  TD_BUILTIN_TOWERS.map((t) => [t.id, t.name]),
);

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  if (bytes < 1024 ** 4) return `${(bytes / 1024 ** 3).toFixed(1)} GiB`;
  return `${(bytes / 1024 ** 4).toFixed(1)} TiB`;
}

export function formatTimestamp(
  value: string | number | Date | null | undefined,
  empty = '—',
): string {
  if (value === null || value === undefined || value === '') return empty;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) {
    return typeof value === 'string' ? value : empty;
  }
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}

export function formatMatchOutcome(
  meta: Pick<MatchArchiveMeta, 'gameMode' | 'outcome'>,
): string {
  const { outcome, gameMode } = meta;
  if ((gameMode === 'td' || gameMode === 'glasswake') && outcome.waveReached !== undefined) {
    if (outcome.result === 'victory') {
      return `Wave ${outcome.waveReached} VICTORY`;
    }
    if (outcome.result === 'defeat') {
      return `Wave ${outcome.waveReached} DEFEAT`;
    }
    return `Wave ${outcome.waveReached}`;
  }

  if (outcome.result && outcome.result !== 'unknown') {
    const label =
      outcome.result.charAt(0).toUpperCase() + outcome.result.slice(1);
    return label;
  }

  if (outcome.winningAllyTeams && outcome.winningAllyTeams.length > 0) {
    return `Team ${outcome.winningAllyTeams.map((t) => t + 1).join(', ')} Win`;
  }

  switch (outcome.status) {
    case 'completed':
      return 'Completed';
    case 'stopped':
      return 'Stopped';
    case 'error':
      return 'Error';
    case 'in_progress':
      return 'In Progress';
    default:
      return 'Unknown';
  }
}

export function formatModeBadge(mode: CustomGameMode): string {
  return mode === 'standard' ? 'STD' : shortModeName(mode);
}

export function formatDateCompact(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day} ${hh}:${mm}`;
}

export function formatDifficultyLabel(diff?: MatchInterviewDifficulty): string {
  if (diff === 'too_easy') return 'Too Easy';
  if (diff === 'just_right') return 'Just Right';
  if (diff === 'too_hard') return 'Too Hard';
  return '—';
}

export function formatTowerName(towerId: string): string {
  return TD_TOWER_NAME_BY_ID.get(towerId) ?? towerId;
}
