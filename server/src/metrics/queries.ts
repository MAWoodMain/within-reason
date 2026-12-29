import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  CAMPAIGNS,
  isCustomGameMode,
  normalizePlayerKey,
  type MetricsPlayersResponse,
  type MetricsPlayerDetail,
  type MetricsOverviewResponse,
  type TdLeaderboardResponse,
  type MetricCount,
} from '@within-reason/shared';
import type { UserMetricsService } from './userMetricsService.js';
import { campaignMetrics } from './campaignMetrics.js';

export type Query = Record<string, string | undefined>;
const daysAgo = (n: number) =>
  new Date(Date.now() - n * 86400000).toISOString();
const fields = `match_id matchId,started_at startedAt,mode_pack_version modePackVersion,mutator_sha256 mutatorSha256,map_name mapName,
outcome_status outcomeStatus,outcome_result outcomeResult,duration_sec durationSec`;
const order = {
  matches: 'matchesPlayed',
  lastSeen: 'lastSeenAt',
  playtime: 'totalDurationSec',
  wins: 'wins',
};

export function validQuery(q: Query) {
  if (Object.values(q).some((v) => typeof v !== 'string' || v.length > 200))
    return false;
  if (q.sort !== undefined && !Object.hasOwn(order, q.sort)) return false;
  if (q.mode !== undefined && q.mode !== 'resume' && !isCustomGameMode(q.mode))
    return false;
  if (
    q.standardRulesOnly !== undefined &&
    !['true', 'false'].includes(q.standardRulesOnly)
  )
    return false;
  for (const [key, max] of Object.entries({
    limit: 200,
    offset: 1000000,
    days: 36500,
    minHumans: 255,
    maxHumans: 255,
  })) {
    const v = q[key];
    if (
      v !== undefined &&
      (!/^\d+$/.test(v) ||
        Number(v) > max ||
        Number(v) < (key === 'offset' ? 0 : 1))
    )
      return false;
  }
  return Number(q.minHumans ?? 1) <= Number(q.maxHumans ?? 255);
}

export class MetricsQueries {
  constructor(private service: UserMetricsService) {}
  private rows<T>(sql: string, ...args: (string | number)[]): T[] {
    return this.service.db.prepare(sql).all(...args) as T[];
  }
  private archived(id: string) {
    return existsSync(join(this.service.archiveDir, id, 'meta.json'));
  }
  overview(q: Query): MetricsOverviewResponse {
    const since = daysAgo(Number(q.days ?? 30));
    const [counts] = this.rows<
      Pick<
        MetricsOverviewResponse,
        'totalPlayers' | 'active7' | 'active30' | 'totalHours'
      >
    >(
      `SELECT count(*) totalPlayers,count(*) FILTER(WHERE last_seen_at>=?) active7,count(*) FILTER(WHERE last_seen_at>=?) active30,
 (SELECT round(total(duration_sec)/3600,2) FROM participation WHERE is_spectator=0 AND started_at>=?) totalHours FROM players`,
      daysAgo(7),
      daysAgo(30),
      since,
    );
    return {
      ...counts,
      campaigns: campaignMetrics(this.service.db, since, q),
      modes: this.rows(
        'SELECT mode,count(*) matches FROM counted_matches WHERE started_at>=? GROUP BY mode',
        since,
      ),
      maps: this.rows(
        'SELECT map_name name,count(*) count FROM counted_matches WHERE started_at>=? GROUP BY map_name ORDER BY count DESC LIMIT 10',
        since,
      ),
      versions: this.rows(
        'SELECT DISTINCT mode,mode_pack_version version FROM matches WHERE mode_pack_version IS NOT NULL',
      ),
    };
  }
  players(q: Query, key = ''): MetricsPlayersResponse {
    const mode = q.mode ?? '';
    const since = q.days ? daysAgo(Number(q.days)) : '';
    const sort = order[(q.sort ?? 'matches') as keyof typeof order];
    const base = `WITH played AS (SELECT * FROM participation WHERE started_at>=? AND (?='' OR mode=?)),
 activity AS (SELECT player_key,count(*) FILTER(WHERE event_type='lobby_created') lobbies,
 count(*) FILTER(WHERE event_type='bug_report') reports,count(*) FILTER(WHERE event_type='interview_submitted') interviews
 FROM player_events WHERE created_at>=? AND (?='' OR game_mode=?) GROUP BY player_key),
 selected AS (SELECT p.*,a.lobbies,a.reports,a.interviews FROM players p LEFT JOIN activity a USING(player_key)
 WHERE instr(p.player_key,?)>0 AND (?='' OR p.player_key=?) AND
 (? OR a.player_key IS NOT NULL OR EXISTS(SELECT 1 FROM played WHERE player_key=p.player_key)))`;
    const args = [
      since,
      mode,
      mode,
      since,
      mode,
      mode,
      normalizePlayerKey(q.search ?? ''),
      key,
      key,
      Number(!!key || (!mode && !since)),
    ];
    const [{ total }] = this.rows<{ total: number }>(
      base + ' SELECT count(*) total FROM selected',
      ...args,
    );
    const favorite = (col: string) =>
      `(SELECT ${col} FROM played WHERE player_key=s.player_key AND is_spectator=0 GROUP BY ${col} ORDER BY count(*) DESC,${col} LIMIT 1)`;
    const players = this.rows<
      MetricsPlayersResponse['players'][number] & { counts: string }
    >(
      base +
        `
 SELECT s.player_key playerKey,s.display_name displayName,s.first_seen_at firstSeenAt,s.last_seen_at lastSeenAt,s.last_match_at lastMatchAt,
 count(*) FILTER(WHERE is_spectator=0) matchesPlayed,count(*) FILTER(WHERE is_spectator=1) matchesSpectated,
 count(*) FILTER(WHERE result='win') wins,count(*) FILTER(WHERE result='loss') losses,count(*) FILTER(WHERE result='draw') draws,
 total(duration_sec) FILTER(WHERE is_spectator=0) totalDurationSec, coalesce(lobbies,0) lobbiesHosted,coalesce(reports,0) reportsSubmitted,coalesce(interviews,0) interviewsSubmitted,
 ${favorite('mode')} favoriteMode,${favorite('map_name')} favoriteMap,
 (SELECT json_group_object(mode,n) FROM (SELECT mode,count(*) n FROM played WHERE player_key=s.player_key AND is_spectator=0 GROUP BY mode)) counts
 FROM selected s LEFT JOIN played p USING(player_key) GROUP BY s.player_key ORDER BY ${sort} DESC,playerKey LIMIT ? OFFSET ?`,
      ...args,
      Number(q.limit ?? 50),
      Number(q.offset ?? 0),
    );
    return {
      total,
      players: players.map(({ counts, ...p }) => ({
        ...p,
        modeBreakdown: JSON.parse(counts),
      })),
    };
  }
  detail(q: Query, name: string): MetricsPlayerDetail | null {
    const key = normalizePlayerKey(name);
    if (!key) return null;
    const [player] = this.players({ mode: q.mode }, key).players;
    if (!player) return null;
    const args = [key, q.mode ?? '', q.mode ?? ''];
    const mine = `WITH mine AS (SELECT * FROM participation WHERE player_key=? AND (?='' OR mode=?)) `;
    const top = (column: string) =>
      this.rows<MetricCount>(
        mine +
          `SELECT ${column} name,count(*) count FROM mine WHERE is_spectator=0 AND ${column} IS NOT NULL GROUP BY ${column} ORDER BY count DESC,name LIMIT 10`,
        ...args,
      );
    const related = (op: string) =>
      `p.match_id=m.match_id AND p.id!=m.id AND m.is_spectator=0 AND p.is_spectator=0 AND p.actually_joined IS NOT 0 AND p.ally_team_id ${op} m.ally_team_id`;
    const frequent = (op: string) =>
      this.rows<MetricCount>(
        mine +
          `SELECT u.display_name name,count(*) count FROM mine m JOIN match_participants p ON ${related(op)} JOIN players u ON p.player_key=u.player_key GROUP BY p.player_key ORDER BY count DESC,name LIMIT 10`,
        ...args,
      );
    const team = (op: string) =>
      `(SELECT json_group_array(p.display_name) FROM match_participants p WHERE ${related(op)})`;
    const history = this.rows<
      Omit<
        MetricsPlayerDetail['matches'][number],
        'teammates' | 'opponents'
      > & { friends: string; enemies: string; campaign_id: string | null; mission: string | null }
    >(
      mine +
        `SELECT ${fields},mode,result,backfilled,campaign_id,mission,
 trim(concat_ws(' · ',preset_name,tier_start_tier,td_layout,td_difficulty,td_wave_preset,td_creep_pack,moba_commander_mode,
 CASE WHEN game_mode='glasswake' THEN json_extract(mod_options_json,'$.gw_difficulty') END,
 CASE WHEN game_mode='scav' THEN json_extract(mod_options_json,'$.scav_difficulty') END,
 CASE WHEN game_mode='rtd' THEN concat_ws(' · ',json_extract(mod_options_json,'$.rtd_style'),
   json_extract(mod_options_json,'$.rtd_difficulty'),json_extract(mod_options_json,'$.rtd_length')) END,
 CASE WHEN td_wave_reached IS NOT NULL THEN 'Wave '||td_wave_reached END)) settings,
 ${team('=')} friends,${team('!=')} enemies FROM mine m LEFT JOIN campaign_runs USING(match_id) ORDER BY started_at DESC,match_id LIMIT ? OFFSET ?`,
      ...args,
      Number(q.limit ?? 50),
      Number(q.offset ?? 0),
    );
    const events = this.rows<{
      createdAt: string;
      eventType: string;
      matchId: string;
      data: string;
    }>(
      "SELECT created_at createdAt,event_type eventType,match_id matchId,metadata_json data FROM player_events WHERE player_key=? AND (?='' OR game_mode=?) ORDER BY created_at DESC LIMIT 30",
      ...args,
    );
    return {
      player,
      total: player.matchesPlayed + player.matchesSpectated,
      modes: this.rows(
        mine +
          `SELECT mode,count(*) played,count(*) FILTER(WHERE result='win') wins,count(*) FILTER(WHERE result='loss') losses,
 count(*) FILTER(WHERE ai_player_count>0) vsAi,count(*) FILTER(WHERE ai_player_count=0 AND ally_team_count>1) pvp,
 max(td_wave_reached) bestWave,round(avg(moba_kills),1) kills,round(avg(moba_deaths),1) deaths,round(avg(moba_assists),1) assists
 FROM mine WHERE is_spectator=0 GROUP BY mode`,
        ...args,
      ),
      maps: top('map_name'),
      lanes: top('lane'),
      difficulties: top('td_difficulty'),
      champions: top('moba_champion'),
      teammates: frequent('='),
      opponents: frequent('!='),
      matches: history.map(({ friends, enemies, campaign_id, mission, ...m }) => {
        const campaign = CAMPAIGNS.find(c => c.id === campaign_id);
        const index = campaign && mission ? campaign.missions.indexOf(mission) : -1;
        return {
          ...m,
          settings: index < 0 ? m.settings : [m.settings, `Mission ${index + 1}`].filter(Boolean).join(' · '),
          backfilled: !!m.backfilled,
          teammates: JSON.parse(friends),
          opponents: JSON.parse(enemies),
          hasArchive: this.archived(m.matchId),
        };
      }),
      events: events.map(({ data, ...e }) => ({
        ...e,
        metadata: JSON.parse(data),
      })),
    };
  }
  leaderboard(q: Query): TdLeaderboardResponse {
    const filters = [
      `game_mode='td' AND outcome_status IN ('completed','stopped') AND td_wave_reached>0 AND human_player_count>0`,
    ];
    const args: string[] = [];
    if (q.standardRulesOnly !== 'false') filters.push('td_standard_rules=1');
    for (const [key, condition] of Object.entries({
      packVersion: 'mode_pack_version=',
      difficulty: 'td_difficulty=',
      layout: 'td_layout=',
      wavePreset: 'td_wave_preset=',
      creepPack: 'td_creep_pack=',
      minHumans: 'human_player_count>=',
      maxHumans: 'human_player_count<=',
    })) {
      const value = q[key];
      if (value) {
        filters.push(condition + '?');
        args.push(value);
      }
    }
    const versions = (column: string) =>
      this.rows<{ value: string }>(
        `SELECT ${column} value FROM matches WHERE game_mode='td' AND ${column} IS NOT NULL GROUP BY ${column} ORDER BY max(started_at) DESC`,
      ).map((r) => r.value);
    const runs = this.rows<
      TdLeaderboardResponse['runs'][number] & { squad: string; mods: string }
    >(
      `SELECT ${fields},td_layout tdLayout,td_difficulty tdDifficulty,td_wave_preset tdWavePreset,td_creep_pack tdCreepPack,td_standard_rules tdStandardRules,td_rule_modifiers_json mods,td_wave_reached waveReached,td_lives_remaining livesRemaining,
 (SELECT json_group_array(display_name) FROM match_participants p WHERE p.match_id=m.match_id AND is_ai=0 AND is_spectator=0 AND actually_joined IS NOT 0) squad
 FROM matches m WHERE ${filters.join(' AND ')}
 ORDER BY CASE WHEN td_wave_preset!='endless' AND outcome_result='victory' THEN 1 ELSE 0 END DESC,
 td_wave_reached DESC,td_lives_remaining DESC,CASE WHEN outcome_result='victory' THEN duration_sec ELSE -duration_sec END,started_at,match_id LIMIT ? OFFSET ?`,
      ...args,
      Number(q.limit ?? 50),
      Number(q.offset ?? 0),
    );
    return {
      packVersions: versions('mode_pack_version'),
      mutatorSha256: versions('mutator_sha256'),
      runs: runs.map(({ squad, mods, ...r }) => ({
        ...r,
        tdStandardRules: !!r.tdStandardRules,
        players: JSON.parse(squad),
        tdRuleModifiers: JSON.parse(mods),
        hasArchive: this.archived(r.matchId),
      })),
    };
  }
}
