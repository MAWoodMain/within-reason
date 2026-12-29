import type { Request, Response } from 'express';
import { isCustomGameMode } from '@within-reason/shared';
import type { HistoryMatch, HistoryPlayer, MatchHistory, MatchSummary, MatchTelemetrySnapshot } from '@within-reason/shared';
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

export function historyPage(metrics: UserMetricsService, hashes: string[], mode: string, page: number, owner: string | null = null): MatchHistory {
  const pageSize = 20;
  const args = [JSON.stringify(hashes), owner, mode, mode];
  const filter = from + " AND (?='' OR m.mode=?)";
  const totals = metrics.db.prepare(`${mine} SELECT count(*) total, total(1-is_spectator) played,
    total(result='win') wins, total(result='loss') losses,
    total(duration_sec*(1-is_spectator)) seconds ${filter}`).get(...args) as unknown as Omit<MatchHistory,'matches'|'pageSize'>;
  const matches = metrics.db.prepare(`${mine} SELECT ${columns} ${filter}
    ORDER BY started_at DESC, m.match_id DESC LIMIT ? OFFSET ?`)
    .all(...args, pageSize, page * pageSize) as unknown as HistoryMatch[];
  return { ...totals, matches, pageSize };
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
      return res.json(historyPage(metrics, hashes, mode, page, owner));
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
