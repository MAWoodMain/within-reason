import {
  SKYFAIR_TOWERS,
  SKYFAIR_UNITS,
  TD_DEFAULT_MOD_OPTIONS as defaults,
} from './tdCatalog.js';

export function normalizePlayerKey(name: string) {
  return name
    .replace(/[\r\n\0{};=[\]]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .toLowerCase();
}

export function evaluateTdStandardRules(
  options: Record<string, string>,
  units: string[],
  handicap: boolean,
) {
  const modifiers: string[] = [];
  if (['manual','adaptive'].includes(options.td_director)) modifiers.push('td_director=' + options.td_director);
  const sky = options.td_creep_pack === 'skyfair';
  const sorted = (v: string) =>
    [...new Set(v.split(',').map((s) => s.trim()))].sort().join(',');
  for (const key of [
    'td_start_metal',
    'td_lives',
    'td_prep_seconds',
    'td_prep_mode',
    'td_domains',
    'td_enabled_towers',
    'td_variant',
    'td_sabotage',
    'td_tower_evolutions',
  ]) {
    const expected =
      sky && key === 'td_enabled_towers'
        ? SKYFAIR_TOWERS.join(',')
        : defaults[key];
    const value = options[key];
    if (value === undefined) continue;
    const list = key === 'td_domains' || key === 'td_enabled_towers';
    if (list ? sorted(value) !== sorted(expected) : value !== expected)
      modifiers.push(key + '=' + value);
  }
  for (const unit of units)
    if (!sky || !SKYFAIR_UNITS.includes(unit)) modifiers.push('unit=' + unit);
  if (handicap) modifiers.push('handicap');
  return modifiers;
}

/** One row per mission and joined crew size. Unit totals exclude enemies.
 * Rates and match times use decided games only. Missing samples stay missing. */
export interface CampaignMetrics {
  campaignId: string;
  mode: string;
  mission: string;
  players: number;
  plays: number;
  victories: number;
  defeats: number;
  unfinished: number;
  winRate: number | null;
  medianDurationSec: number | null;
  commandersLost: number;
  resigned: number;
  stageSamples: number;
  stages: {
    stage: number;
    reached: number;
    completed: number;
    medianSeconds: number | null;
  }[];
  unitSamples: number;
  builds: number;
  losses: number;
}

export interface MetricsOverviewResponse {
  totalPlayers: number;
  active7: number;
  active30: number;
  totalHours: number;
  modes: { mode: string; matches: number }[];
  maps: MetricCount[];
  versions: { mode: string; version: string }[];
  campaigns: CampaignMetrics[];
}
export interface MetricCount {
  name: string;
  count: number;
}
export interface MetricsPlayerSummary {
  playerKey: string;
  displayName: string;
  matchesPlayed: number;
  matchesSpectated: number;
  wins: number;
  losses: number;
  draws: number;
  totalDurationSec: number;
  favoriteMode: string | null;
  favoriteMap: string | null;
  modeBreakdown: Record<string, number>;
  lobbiesHosted: number;
  reportsSubmitted: number;
  interviewsSubmitted: number;
  firstSeenAt: string;
  lastSeenAt: string;
  lastMatchAt: string | null;
}
export interface MetricsPlayersResponse {
  players: MetricsPlayerSummary[];
  total: number;
}
export interface MetricMatch {
  matchId: string;
  startedAt: string;
  modePackVersion: string | null;
  mutatorSha256: string | null;
  mapName: string;
  outcomeStatus: string;
  outcomeResult: string | null;
  durationSec: number;
  hasArchive: boolean;
}
export interface MetricsPlayerDetail {
  player: MetricsPlayerSummary;
  maps: MetricCount[];
  teammates: MetricCount[];
  opponents: MetricCount[];
  lanes: MetricCount[];
  champions: MetricCount[];
  difficulties: MetricCount[];
  modes: {
    mode: string;
    played: number;
    wins: number;
    losses: number;
    vsAi: number;
    pvp: number;
    bestWave: number | null;
    kills: number | null;
    deaths: number | null;
    assists: number | null;
  }[];
  events: {
    eventType: string;
    createdAt: string;
    matchId: string | null;
    metadata: Record<string, unknown>;
  }[];
  matches: (MetricMatch & {
    mode: string;
    result: string;
    teammates: string[];
    opponents: string[];
    settings: string;
    backfilled: boolean;
  })[];
  total: number;
}
export interface TdLeaderboardResponse {
  packVersions: string[];
  mutatorSha256: string[];
  runs: (MetricMatch & {
    tdLayout: string;
    tdDifficulty: string;
    tdWavePreset: string;
    tdCreepPack: string;
    tdStandardRules: boolean;
    tdRuleModifiers: string[];
    waveReached: number;
    livesRemaining: number | null;
    players: string[];
  })[];
}
