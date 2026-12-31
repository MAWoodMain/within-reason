import { createHmac } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  campaignForMode,
  normalizePlayerKey,
  evaluateTdStandardRules,
  TD_DEFAULT_MOD_OPTIONS,
  type MatchArchiveMeta,
  type MatchArchivePlayer,
  type MatchArchiveOutcome,
  type MatchTelemetrySnapshot,
  type MatchInterviewSubmission,
  type MatchBugReport,
  type CustomLobbyConfig,
} from '@within-reason/shared';
import type { MatchArchiveStartMetadata } from '../orchestrator/matchReportingSession.js';
import { MODE_PACK_IDS } from '../mutators/modePacks.js';
import { openDatabase } from './schema.js';
import { saveCampaignSnapshot } from './campaignMetrics.js';

export type Slot = MatchArchivePlayer & {
  playerNum?: number;
  handicap?: number;
  lane?: string;
  startBranch?: string;
  aiVersion?: string;
  aiOptions?: Record<string, string>;
  browserSessionHash?: string;
  lobbyName?: string;
};
export interface Settings extends Partial<
  Pick<
    CustomLobbyConfig,
    | 'isFfa'
    | 'mapOptions'
    | 'presetName'
    | 'startPosType'
    | 'enabledCustomUnits'
    | 'tierStart'
  >
> {
  baseGameType?: string;
  modePackId?: string;
  modePackVersion?: string;
  players: Slot[];
}
type Start = MatchArchiveStartMetadata & { matchId: string; startedAt: string };
type Value = string | number | null | undefined;

function clean(options: Record<string, string> = {}) {
  return Object.fromEntries(
    Object.entries(options).filter(
      ([k, v]) =>
        typeof v === 'string' &&
        !/tweakdefs9|pass(word|wd)?|secret|token|session|cookie|address|(?:^|_)(?:host|client)?ip$/i.test(
          k,
        ),
    ),
  );
}
function lines<T>(file: string): T[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((line) => {
      try {
        const value = JSON.parse(line);
        return value && typeof value === 'object' ? [value] : [];
      } catch {
        return [];
      }
    });
}

export class UserMetricsService {
  readonly db;
  private salt: string;
  constructor(
    file: string,
    readonly archiveDir: string,
  ) {
    this.db = openDatabase(file);
    this.salt = String(
      this.db
        .prepare("SELECT value FROM db_meta WHERE key='session_hash_salt'")
        .get()!.value,
    );
  }
  close() {
    if (this.db.isOpen) this.db.close();
  }
  hash(session?: string | null) {
    return session
      ? createHmac('sha256', this.salt).update(session).digest('hex')
      : undefined;
  }

  historyOwner(accountId: string) {
    return this.hash('history-account:' + accountId)!;
  }

  // A reviewed link applies to one participant only, never a whole name or browser.
  removeAccountSessions(hashes: string[], accountId?: string): string[] {
    const owner = accountId ? this.historyOwner(accountId) : null;
    if (!hashes.length && !owner) return [];
    const sessions = JSON.stringify(hashes);
    const filter = 'browser_session_hash IN (SELECT value FROM json_each(?))';
    const participants = `${filter} OR id IN (SELECT participant FROM history_links WHERE owner=?)`;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const rows = this.db.prepare(`
        SELECT player_key, match_id FROM match_participants WHERE ${participants}
        UNION SELECT player_key, match_id FROM player_events WHERE ${filter}
      `).all(sessions, owner, sessions);
      this.db.prepare(`DELETE FROM player_events WHERE ${filter}`).run(sessions);
      this.db.prepare(`UPDATE match_participants SET player_key=NULL,
        display_name='Deleted player', browser_session_hash=NULL WHERE ${participants}`).run(sessions, owner);
      this.db.prepare('DELETE FROM history_links WHERE owner=?').run(owner);
      this.removeOrphanPlayers(rows.map(row => row.player_key));
      this.db.exec('COMMIT');
      return [...new Set(rows.filter(row => row.match_id).map(row => String(row.match_id)))];
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private removeOrphanPlayers(keys: unknown[]) {
    if (!keys.length) return;
    this.db.prepare(`DELETE FROM players WHERE player_key IN (SELECT value FROM json_each(?))
        AND NOT EXISTS (SELECT 1 FROM player_events WHERE player_key=players.player_key)
        AND NOT EXISTS (SELECT 1 FROM match_participants WHERE player_key=players.player_key)
        AND NOT EXISTS (SELECT 1 FROM player_aliases WHERE canonical_player_key=players.player_key)
      `).run(JSON.stringify(keys));
  }

  // Also covers backfilled events and matches whose files were already evicted.
  expireFeedback(cutoff: number) {
    const iso = new Date(cutoff).toISOString();
    this.write('expire feedback', () => {
      const expired = this.db.prepare(`DELETE FROM player_events
        WHERE event_type IN ('bug_report', 'interview_submitted')
        AND (created_at <= ? OR match_id IN (SELECT match_id FROM matches WHERE started_at <= ?))
        RETURNING player_key`).all(iso, iso);
      this.removeOrphanPlayers(expired.map(row => row.player_key));
      this.db.prepare('UPDATE matches SET outcome_detail=NULL WHERE started_at <= ? AND outcome_detail IS NOT NULL').run(iso);
    });
  }

  // Keep each lifecycle update atomic, including imports. Avoid logging bound values.
  private write(action: string, fn: () => void) {
    try {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        fn();
        this.db.exec('COMMIT');
      } catch (e) {
        this.db.exec('ROLLBACK');
        throw e;
      }
    } catch (e) {
      console.warn(
        '[Metrics] Failed to ' + action,
        (e as NodeJS.ErrnoException).code,
      );
    }
  }
  private insert(table: string, row: Record<string, Value>, suffix = '') {
    const keys = Object.keys(row);
    this.db
      .prepare(
        `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?')}) ${suffix}`,
      )
      .run(...Object.values(row).map((v) => v ?? null));
  }
  private player(name: string, at: string) {
    const key = normalizePlayerKey(name);
    if (!key) return null;
    this.db
      .prepare(
        `INSERT INTO players(player_key,display_name,first_seen_at,last_seen_at) VALUES(?,?,?,?)
 ON CONFLICT(player_key) DO UPDATE SET first_seen_at=min(first_seen_at,excluded.first_seen_at),
 last_seen_at=max(last_seen_at,excluded.last_seen_at),display_name=CASE
 WHEN instr(display_name,' ') AND NOT instr(excluded.display_name,' ') THEN display_name
 WHEN excluded.last_seen_at>=last_seen_at OR instr(excluded.display_name,' ') THEN excluded.display_name ELSE display_name END`,
      )
      .run(key, name, at, at);
    return key;
  }
  private event(
    type: string,
    name: string,
    at: string,
    metadata: object,
    matchId?: string,
    source?: string,
    hash?: string,
    room?: string,
    mode?: string,
  ) {
    const key = this.player(name, at);
    if (!key) return;
    const match = matchId
      ? this.db
          .prepare('SELECT room_id,mode FROM matches WHERE match_id=?')
          .get(matchId)
      : null;
    const participant = matchId
      ? this.db
          .prepare(
            'SELECT browser_session_hash FROM match_participants WHERE match_id=? AND player_key=?',
          )
          .get(matchId, key)
      : null;
    this.insert(
      'player_events',
      {
        event_type: type,
        player_key: key,
        display_name: name,
        created_at: at,
        metadata_json: JSON.stringify(metadata),
        match_id: matchId,
        source_id: source,
        room_id: room ?? (match?.room_id as string),
        game_mode: mode ?? (match?.mode as string),
        browser_session_hash:
          hash ?? (participant?.browser_session_hash as string),
      },
      'ON CONFLICT(event_type,match_id,source_id) DO UPDATE SET metadata_json=excluded.metadata_json,created_at=excluded.created_at',
    );
  }
  lobby(
    name: string,
    room: string,
    mode: string,
    map: string,
    session: string,
  ) {
    this.write('record lobby', () =>
      this.event(
        'lobby_created',
        name,
        new Date().toISOString(),
        { roomMode: mode === 'resume' ? 'resume' : 'custom', mapName: map },
        undefined,
        undefined,
        this.hash(session),
        room,
        mode,
      ),
    );
  }
  private addReport(id: string, r: MatchBugReport) {
    if (r.playerName && r.reportId && r.receivedAt)
      this.event(
        'bug_report',
        r.playerName,
        r.receivedAt,
        { category: r.category },
        id,
        r.reportId,
      );
  }
  report(id: string, r: MatchBugReport) {
    this.write('record report', () => this.addReport(id, r));
  }
  private addInterview(
    id: string,
    r: MatchInterviewSubmission,
    session?: string | null,
  ) {
    if (r.playerName && r.submittedAt)
      this.event(
        'interview_submitted',
        r.playerName,
        r.updatedAt ?? r.submittedAt,
        { funRating: r.funRating, difficulty: r.difficulty },
        id,
        normalizePlayerKey(r.playerName),
        this.hash(session),
      );
  }
  interview(r: MatchInterviewSubmission, session: string | null) {
    this.write('record interview', () =>
      this.addInterview(r.matchId, r, session),
    );
  }
  private slot(id: string, p: Slot, i: number, at: string, legacy: boolean) {
    const key = p.isAi ? null : this.player(p.lobbyName || p.name, at);
    this.insert('match_participants', {
      match_id: id,
      slot_index: i,
      player_num: p.isAi ? null : (p.playerNum ?? (legacy ? null : i)),
      player_key: key,
      display_name: p.name,
      is_ai: Number(!!p.isAi),
      is_spectator: Number(p.isSpectator),
      team_id: p.teamId,
      ally_team_id: p.allyTeamId,
      faction: p.faction,
      handicap: p.handicap ?? 0,
      lane: p.lane,
      start_branch: p.startBranch,
      ai_short_name: p.aiShortName,
      ai_version: p.aiVersion,
      ai_options_json: p.isAi ? JSON.stringify(clean(p.aiOptions)) : null,
      browser_session_hash: legacy ? null : p.browserSessionHash,
      actually_joined: legacy || p.isAi ? null : 0,
    });
  }
  private addMatch(m: Start, legacy: boolean) {
    const s: Settings = m.settings ?? m;
    const opts = clean(m.modOptions);
    // In competitive Reverse TD a human controls the fortress each turn.
    // The engine's placeholder AI must not turn these matches into PvE.
    const roster = m.gameMode === 'rtd' && opts.rtd_style === 'versus'
      ? s.players.filter(p => !p.isAi || p.aiShortName !== 'NullAI')
      : s.players;
    const players = roster.filter((p) => !p.isSpectator);
    const humans = players.filter((p) => !p.isAi);
    const units = s.enabledCustomUnits ?? [];
    const td = m.gameMode === 'td';
    // Only accept the recovered version below when its prefix is the recorded mode.
    const packVersion = m.gameType?.match(/\b(([a-z][a-z0-9_-]*)-v[\w.-]+)$/);
    const defaults = { ...TD_DEFAULT_MOD_OPTIONS, ...opts };
    const modifiers = td
      ? evaluateTdStandardRules(
          opts,
          units,
          humans.some((p) => !!p.handicap),
        )
      : null;
    this.insert('matches', {
      match_id: m.matchId,
      room_id: m.roomId,
      started_at: m.startedAt,
      backfilled: Number(legacy),
      room_mode: m.roomMode,
      game_mode: m.gameMode,
      map_name: m.mapName,
      engine_version: m.engineVersion,
      game_type: s.baseGameType ?? m.gameType,
      mode_pack_id: s.modePackId ?? MODE_PACK_IDS[m.gameMode],
      mode_pack_version:
        s.modePackVersion ??
        (m.gameMode === 'standard'
          ? null
          : packVersion?.[2] === m.gameMode ? packVersion[1] : 'legacy-unknown'),
      git_sha: m.gitSha,
      mutator_archive_id: m.mutatorArchiveId,
      mutator_sha256: m.mutatorSha256,
      preset_name: m.gameMode === 'siege' ? opts.siege_preset : s.presetName,
      is_ffa: Number(!!s.isFfa),
      start_pos_type: s.startPosType,
      tier_start_tier: s.tierStart?.tier,
      tier_start_eco_scale: s.tierStart?.ecoScale,
      enabled_custom_units_json: units.length ? JSON.stringify(units) : null,
      mod_options_json: JSON.stringify(opts),
      map_options_json: JSON.stringify(clean(s.mapOptions)),
      human_player_count: humans.length,
      rostered_human_count: humans.length,
      ai_player_count: players.length - humans.length,
      spectator_count: roster.length - players.length,
      ally_team_count: new Set(
        players.map((p) => p.allyTeamId).filter((v) => v != null),
      ).size,
      td_layout: td ? defaults.td_layout : null,
      td_difficulty: td ? defaults.td_difficulty : null,
      td_wave_preset: td ? defaults.td_wave_preset : null,
      td_creep_pack: td ? defaults.td_creep_pack : null,
      td_standard_rules: modifiers ? Number(!modifiers.length) : null,
      td_rule_modifiers_json: modifiers ? JSON.stringify(modifiers) : null,
      moba_commander_mode: opts.moba_commander_mode,
    });
    const campaign = campaignForMode(m.gameMode);
    if (m.roomMode === 'custom' && campaign && campaign.missions.includes(opts[campaign.missionOption])) {
      this.insert('campaign_runs', {
        match_id: m.matchId,
        campaign_id: campaign.id,
        mission: opts[campaign.missionOption],
      });
    }
    const teamOptions = (value?: string) =>
      new Map(
        value?.split(',').map((pair) => {
          const [team, option] = pair.split(':');
          return [Number(team), option];
        }),
      );
    const lanes = teamOptions(opts.moba_team_lanes ?? opts.td_team_lanes);
    const branches = teamOptions(opts.zzz_tier_start_team_branches);
    roster.forEach((p, i) =>
      this.slot(
        m.matchId,
        {
          ...p,
          lane: p.lane ?? lanes.get(p.teamId ?? -1),
          startBranch: p.startBranch ?? branches.get(p.teamId ?? -1),
        },
        i,
        m.startedAt,
        legacy,
      ),
    );
  }
  start(m: Start) {
    this.write('start match', () => this.addMatch(m, false));
  }
  live(id: string) {
    this.write('mark live', () =>
      this.db
        .prepare('UPDATE matches SET started_live=1 WHERE match_id=?')
        .run(id),
    );
  }
  join(id: string, n: number, name: string, at: string, hash?: string) {
    if (name.startsWith('BAR_AI_Worker_')) return;
    this.write('record join', () => {
      const row = this.db
        .prepare(
          'SELECT id FROM match_participants WHERE match_id=? AND player_num=?',
        )
        .get(id, n);
      if (!row) {
        const i = Number(
          this.db
            .prepare(
              'SELECT count(*) n FROM match_participants WHERE match_id=?',
            )
            .get(id)!.n,
        );
        this.slot(
          id,
          { name, playerNum: n, isSpectator: true, browserSessionHash: hash },
          i,
          at,
          false,
        );
        this.db
          .prepare(
            'UPDATE matches SET spectator_count=spectator_count+1 WHERE match_id=?',
          )
          .run(id);
      }
      this.db
        .prepare(
          'UPDATE match_participants SET actually_joined=1,joined_at=coalesce(joined_at,?) WHERE match_id=? AND player_num=?',
        )
        .run(at, id, n);
    });
  }
  leave(id: string, n: number, at: string, reason?: number) {
    this.write('record departure', () =>
      reason === undefined
        ? this.db
            .prepare(
              'UPDATE match_participants SET defeated_at=coalesce(defeated_at,?) WHERE match_id=? AND player_num=?',
            )
            .run(at, id, n)
        : this.db
            .prepare(
              'UPDATE match_participants SET left_at=?,left_reason=? WHERE match_id=? AND player_num=?',
            )
            .run(at, ['lost', 'left', 'kicked'][reason] ?? 'other', id, n),
    );
  }
  private complete(
    id: string,
    at: string,
    duration: number,
    o: MatchArchiveOutcome,
    t?: MatchTelemetrySnapshot | null,
  ) {
    const campaign = this.db.prepare('SELECT 1 FROM campaign_runs WHERE match_id=?').get(id);
    const won = o.winningAllyTeams ?? [];
    // Only the engine decides a campaign result. Client snapshots and
    // historical telemetry can contribute timings, never a victory.
    const winner = o.winner ?? (campaign ? undefined : t?.winner);
    const result = campaign
      ? won.length === 1 ? (won[0] === 0 ? 'victory' : 'defeat') : o.result ?? 'unknown'
      : o.result ?? t?.outcome ?? 'unknown';
    const live = Number(duration > 0 || o.status === 'completed');
    this.db
      .prepare(
        `UPDATE matches SET ended_at=coalesce(ended_at,?),duration_sec=max(duration_sec,?),started_live=max(started_live,?),
 outcome_status=?,outcome_result=?,winner=?,winning_ally_teams_json=?,outcome_detail=?,
 td_wave_reached=coalesce(?,td_wave_reached),td_lives_remaining=coalesce(?,td_lives_remaining),moba_blue_kills=?,moba_red_kills=?,
 human_player_count=(SELECT count(*) FROM match_participants WHERE match_id=? AND is_ai=0 AND is_spectator=0 AND actually_joined IS NOT 0)
 WHERE match_id=? AND (outcome_status!='completed' OR ?='completed')`,
      )
      .run(
        at,
        duration,
        live,
        o.status,
        result,
        winner ?? null,
        JSON.stringify(won),
        o.detail === 'Match ended cleanly' ? o.detail : null,
        o.waveReached ?? t?.waveReached ?? null,
        o.livesRemaining ?? t?.livesRemaining ?? null,
        t?.blueKills ?? null,
        t?.redKills ?? null,
        id,
        id,
        o.status,
      );
    const match = this.db
      .prepare('SELECT * FROM matches WHERE match_id=?')
      .get(id);
    if (!match || match.outcome_status !== o.status) return;
    if (campaign) saveCampaignSnapshot(this.db, id, String(match.mode), t);
    const side = String(winner).toLowerCase();
    const teams = won.length
      ? won
      : match.game_mode === 'moba' && ['blue', 'red'].includes(side)
        ? [Number(side === 'red')]
        : /^\d+$/.test(side)
          ? [Number(side)]
          : [];
    for (const p of this.db
      .prepare('SELECT * FROM match_participants WHERE match_id=?')
      .all(id)) {
      const champion = t?.champions?.find((c) => c.team === p.team_id);
      let outcome = 'unknown';
      if (p.is_spectator) outcome = 'spectator';
      else if (p.actually_joined === 0) outcome = 'no_show';
      else if (o.status !== 'completed') {
        if (match.started_live && p.actually_joined && p.left_at)
          outcome = 'abandoned';
      } else if (result === 'draw') outcome = 'draw';
      else if (match.game_mode === 'td' && match.td_layout !== 'versus') {
        if (p.ally_team_id === 0)
          outcome =
            result === 'defeat'
              ? 'loss'
              : result === 'victory' || teams.includes(0)
                ? 'win'
                : 'unknown';
      } else if (teams.length && p.ally_team_id != null)
        outcome = teams.includes(Number(p.ally_team_id)) ? 'win' : 'loss';
      else if ((match.game_mode === 'scav' || campaignForMode(String(match.game_mode))) && p.ally_team_id === 0)
        outcome = result === 'victory' ? 'win' : result === 'defeat' ? 'loss' : 'unknown';
      this.db
        .prepare(
          `UPDATE match_participants SET result=?,moba_champion=?,lane=coalesce(lane,?),moba_level=?,moba_kills=?,moba_deaths=?,moba_assists=?,moba_gold=? WHERE id=?`,
        )
        .run(
          outcome,
          champion?.defName ?? null,
          champion?.lane ?? null,
          champion?.level ?? null,
          champion?.kills ?? null,
          champion?.deaths ?? null,
          champion?.assists ?? null,
          champion?.gold ?? null,
          p.id,
        );
    }
    this.db
      .prepare(
        `UPDATE players SET last_match_at=max(coalesce(last_match_at,''),?),last_seen_at=max(last_seen_at,?) WHERE player_key IN (SELECT player_key FROM participation WHERE match_id=?)`,
      )
      .run(match.ended_at, match.ended_at, id);
  }
  finish(
    id: string,
    at: string,
    duration: number,
    outcome: MatchArchiveOutcome,
    telemetry?: MatchTelemetrySnapshot | null,
  ) {
    this.write('finish match', () =>
      this.complete(id, at, duration, outcome, telemetry),
    );
  }
  backfillFromArchive(skip = new Set<string>()) {
    if (!existsSync(this.archiveDir)) return;
    const lookup = this.db.prepare(`SELECT mode,game_mode,room_mode,room_id,started_at,outcome_status,needs_snapshot
      FROM matches LEFT JOIN campaign_runs USING(match_id) WHERE match_id=?`);
    for (const entry of readdirSync(this.archiveDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || skip.has(entry.name)) continue;
      const existing = lookup.get(entry.name);
      const unfinished = existing?.outcome_status === 'in_progress';
      if (existing && !unfinished && !existing.needs_snapshot) continue;
      const dir = join(this.archiveDir, entry.name);
      this.write('import archive', () => {
        const m: MatchArchiveMeta = JSON.parse(
          readFileSync(join(dir, 'meta.json'), 'utf8'),
        );
        if (
          m.identitiesMasked || m.matchId !== entry.name ||
          !['completed', 'stopped', 'error'].includes(m.outcome?.status) ||
          !Number.isFinite(m.durationSec) || m.durationSec < 0 ||
          !Array.isArray(m.players)
        )
          return;
        if (existing && (existing.game_mode !== m.gameMode || existing.room_mode !== m.roomMode ||
          existing.room_id !== m.roomId || existing.started_at !== m.startedAt)) return;
        let t: MatchTelemetrySnapshot | undefined;
        try {
          t = JSON.parse(readFileSync(join(dir, 'telemetry.json'), 'utf8'));
        } catch {
          /* Optional snapshot */
        }
        // On migration, recover only aggregate counters for the old row.
        // Do not change its original joins, identities, events or outcome.
        if (existing && !unfinished) {
          saveCampaignSnapshot(this.db, m.matchId, String(existing.mode), t);
          return;
        }
        // A failed metrics finish can leave a valid roster with no result.
        // Complete it in place, retaining its joins, history links and events.
        if (!existing) this.addMatch(m, true);
        this.complete(
          m.matchId,
          m.endedAt ?? m.startedAt,
          m.durationSec,
          m.outcome,
          t,
        );
        if (existing) return;
        for (const r of lines<MatchBugReport>(join(dir, 'reports.jsonl')))
          this.addReport(m.matchId, r);
        for (const r of lines<MatchInterviewSubmission>(
          join(dir, 'interviews.jsonl'),
        ))
          this.addInterview(m.matchId, r);
      });
    }
  }
}
