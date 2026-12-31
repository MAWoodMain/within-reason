import type { Request, Response } from 'express';
import { isCustomGameMode } from '@within-reason/shared';
import type { Career } from '../bar/public.js';
import type { BarPool, HistoryMatch, HistoryPlayer, MatchHistory, MatchSummary, MatchTelemetrySnapshot } from '@within-reason/shared';
import type { Accounts } from '../security/accounts.js';
import type { MatchArchiveService } from '../archive/matchArchiveService.js';
import type { UserMetricsService } from './userMetricsService.js';

// A reconnect can occupy another slot. Prefer a playing slot over a spectator slot.
// Never infer ownership from a display name, including on archive imports.
const mine = `WITH mine AS (
  SELECT match_id, coalesce(min(id) FILTER (WHERE is_spectator=0), min(id)) slot FROM match_participants
  WHERE ((browser_session_hash IN (SELECT value FROM json_each(?)) AND actually_joined=1)
    OR id IN (SELECT participant FROM history_links WHERE owner=?))
    AND is_ai=0 AND actually_joined IS NOT 0
  GROUP BY match_id
)`;
const columns = `m.match_id id, started_at started, duration_sec seconds, mode, game_mode game,
  map_name map, outcome_status status, p.result, human_player_count humans, ai_player_count bots,
  CASE WHEN game_mode='glasswake' THEN json_extract(mod_options_json,'$.gw_difficulty')
    WHEN game_mode='rtd' THEN json_extract(mod_options_json,'$.rtd_difficulty')
    WHEN game_mode='siege' THEN preset_name
    WHEN game_mode='scav' THEN json_extract(mod_options_json,'$.scav_difficulty')
    ELSE td_difficulty END difficulty, td_wave_reached wave, td_lives_remaining lives,
  moba_blue_kills blue, moba_red_kills red`;
const from = `FROM mine JOIN matches m USING(match_id) JOIN match_participants p ON p.id=mine.slot
  WHERE ended_at IS NOT NULL AND outcome_status!='in_progress'`;

export function historyPage(metrics: UserMetricsService, hashes: string[], mode: string, page: number,
  owner: string | null = null, source = 'all', career?: Career): MatchHistory {
  const pageSize = 20;
  const { matches: imported, ...bar } = career ?? { matches: [], name: '', ratings: {} };
  const args = [JSON.stringify(hashes), owner, source, mode, mode,
    JSON.stringify(source === 'wr' || (mode && mode !== 'standard') ? [] : imported)];
  // Project public rows into this query only. They cannot grant access to local
  // match details, archives, campaign progress or participant ownership.
  const history = mine + `, combined AS (
    SELECT ${columns}, 'wr' source, NULL pool, is_spectator watched ${from}
      AND ?!='bar' AND (?='' OR m.mode=?)
    UNION ALL
    SELECT value->>'id', value->>'started', value->>'seconds', 'standard', 'standard',
      value->>'map', 'finished', value->>'result', value->>'humans', value->>'bots',
      NULL,NULL,NULL,NULL,NULL,'bar',value->>'pool',0 FROM json_each(?)
  )`;
  const totals = metrics.db.prepare(`${history} SELECT count(*) total, total(1-watched) played,
    total(result='win') wins, total(result='loss') losses, total(seconds*(1-watched)) seconds,
    (SELECT map FROM combined WHERE watched=0 GROUP BY map ORDER BY count(*) DESC,map LIMIT 1) favourite
    FROM combined`).get(...args) as unknown as Omit<MatchHistory,'matches'|'pageSize'>;
  const order = 'ORDER BY started DESC, source, id DESC';
  const matches = metrics.db.prepare(`${history} SELECT * FROM combined ${order} LIMIT ? OFFSET ?`)
    .all(...args, pageSize, page * pageSize) as unknown as HistoryMatch[];
  const recent = metrics.db.prepare(`${history} SELECT result FROM combined WHERE watched=0
    AND result IN ('win','loss') ${order} LIMIT 20`).all(...args);
  const trend = [recent.slice(0,10), recent.slice(10)].map(batch => ({
    games: batch.length, wins: batch.filter(m => m.result === 'win').length,
  }));
  return { ...totals, matches, pageSize, trend, bar: career ? bar : undefined };
}

// Limit the influence of unverified BAR data to the equivalent of a few games.
// Ten decided local games replace the provisional seed completely.
export function strength(accounts: Accounts, metrics: UserMetricsService | undefined,
  roomId: string, member: string, pool: BarPool): number {
  const user = accounts.owner(roomId, member);
  if (!user) return 0;
  const results = metrics?.db.prepare(`${mine} SELECT p.result ${from}
    AND m.mode='standard' AND is_spectator=0 AND ai_player_count=0
    AND result IN ('win','loss') ORDER BY started_at DESC LIMIT 30`)
    .all(JSON.stringify(accounts.browserHashes(user.id)), metrics.historyOwner(user.id)) ?? [];
  const margin = results.reduce((n,r) => n + (r.result === 'win' ? 1 : -1), 0);
  const rating = user.barUsername && results.length < 10
    ? accounts.careers.cached(user.id)?.ratings[pool] : undefined;
  const seed = rating && Date.now() - Date.parse(rating.date) < 90 * 86400_000
    ? Math.max(-2, Math.min(2, (rating.value - 17) / 5)) : 0;
  return (margin + seed * Math.max(0, 1 - results.length / 10)) / (results.length + 6);
}

function number(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function damageRate(damage: number, exposure?: number) {
  return exposure != null && Number.isFinite(exposure) && exposure > 0
    ? number(damage / exposure) : null;
}

// Telemetry originates on clients. Project individual gameplay fields only.
export function charts(t: MatchTelemetrySnapshot | null): Pick<MatchSummary,'waves'|'towers'|'lanes'|'units'|'customUnits'|'glasswake'|'armsRaceEra'> {
  const units = t?.extra?.units;
  const era = t?.gameMode === 'armsrace' ? t.armsRaceEra : undefined;
  const g = t?.gameMode === 'glasswake' ? t.glasswake : undefined;
  const glasswake = g && [g.commanders, g.swarmKills, g.supplies, g.repairs]
    .every(n => Number.isSafeInteger(n) && n >= 0)
    ? {
        commanders: g.commanders, swarmKills: g.swarmKills,
        supplies: g.supplies, repairs: g.repairs,
        crownHealthPercent: number(g.crownHealthPercent) ?? undefined,
      }
    : undefined;
  return {
    glasswake,
    armsRaceEra: era != null && Number.isInteger(era) && era >= 1 && era <= 6 ? era : undefined,
    customUnits: number(t?.customUnitsBuiltCount),
    units: Array.isArray(units) ? units.flatMap(row =>
      [row?.team, row?.finished, row?.lost, row?.kills].every(Number.isSafeInteger)
        ? [{ team: row.team, finished: row.finished, lost: row.lost, kills: row.kills }] : []) : [],
    waves: Array.isArray(t?.waves) ? t.waves.filter(w => Number.isSafeInteger(w?.wave))
      .map(w => ({ wave: w.wave, lives: number(w.livesAfter), enemies: number(w.count) })) : [],
    lanes: Array.isArray(t?.laneResults) ? t.laneResults.filter(l =>
      [l?.lane, l?.kills, l?.leaks, l?.placement].every(Number.isSafeInteger))
      .map(l => ({ lane: l.lane, kills: l.kills, leaks: l.leaks, place: l.placement })) : [],
    towers: Object.entries(t?.towers ?? {}).filter(([, v]) =>
      [v?.built, v?.totalKills, v?.totalDamage].every(Number.isFinite))
      .map(([type, v]) => ({
        type, built: v.built, kills: v.totalKills, damage: Math.round(v.totalDamage),
        damagePerTowerWave: damageRate(v.totalDamage, v.towerWaves),
        damagePerMetalWave: damageRate(v.totalDamage, v.metalWaves),
      }))
      .sort((a,b) => b.damage - a.damage),
  };
}

export function historyHandler(accounts: Accounts, metrics: UserMetricsService | undefined, archive: MatchArchiveService) {
  return async (req: Request, res: Response) => {
    res.set('Cache-Control', 'private, no-store');
    const user = accounts.current(req);
    if (!user) return res.sendStatus(401);
    if (!metrics) return res.sendStatus(503);
    const id = String(req.params.id ?? "");
    const hashes = accounts.browserHashes(user.id);
    const owner = metrics.historyOwner(user.id);
    if (!id) {
      const page = Number(req.query.page ?? 0);
      const mode = String(req.query.mode ?? '');
      if (!Number.isSafeInteger(page) || page < 0 || page > 1e8 ||
          (mode !== '' && mode !== 'resume' && !isCustomGameMode(mode))) return res.sendStatus(400);
      const source = String(req.query.source ?? 'all');
      if (!['all', 'bar', 'wr'].includes(source)) return res.sendStatus(400);
      const career = !user.barUsername ? undefined : source === 'wr'
        ? accounts.careers.cached(user.id) ?? {name: user.barUsername, ratings: {}, matches: []}
        : await accounts.careers.load(user.id, user.barUsername);
      const current = accounts.current(req);
      if (current?.id !== user.id || current.barUsername !== user.barUsername) return res.sendStatus(401);
      return res.json(historyPage(metrics, hashes, mode, page, owner, source, career));
    }
    const sessions = JSON.stringify(hashes);
    const match = metrics.db.prepare(`${mine} SELECT ${columns} ${from} AND m.match_id=?`)
      .get(sessions, owner, id) as unknown as HistoryMatch | undefined;
    if (!match) return res.sendStatus(404);
    const telemetry = await archive.historyTelemetry(id);
    if (accounts.current(req)?.id !== user.id) return res.sendStatus(401);
    const players = metrics.db.prepare(`SELECT display_name name, is_ai ai, is_spectator spectator,
      (coalesce(browser_session_hash IN (SELECT value FROM json_each(?)),0)
       OR id IN (SELECT participant FROM history_links WHERE owner=?)) mine,
      team_id team, ally_team_id side, faction, result, defeated_at defeated, left_at AS "left",
      lane, moba_champion champion, moba_level level, moba_kills kills, moba_deaths deaths,
      moba_assists assists, moba_gold gold FROM match_participants
      WHERE match_id=? AND (actually_joined IS NOT 0 OR is_ai=1)
      ORDER BY is_spectator,ally_team_id,team_id,slot_index`).all(sessions, owner, id) as unknown as HistoryPlayer[];
    if (!players.some(p => p.mine)) return res.sendStatus(404);
    return res.json({ ...match, players, ...charts(telemetry) } satisfies MatchSummary);
  };
}
