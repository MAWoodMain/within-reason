// Vitest 2 strips the mandatory node: prefix on SQLite imports.
const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { CAMPAIGNS } from '@within-reason/shared';

const migration = `
CREATE TABLE db_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
INSERT INTO db_meta VALUES('session_hash_salt',hex(randomblob(32)));
CREATE TABLE players(
 player_key TEXT PRIMARY KEY, display_name TEXT NOT NULL, account_id TEXT,
 first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, last_match_at TEXT
);
CREATE TABLE player_aliases(
 alias_key TEXT PRIMARY KEY,canonical_player_key TEXT NOT NULL REFERENCES players(player_key),
 account_id TEXT,linked_at TEXT NOT NULL,reason TEXT
);
CREATE TABLE matches(
 match_id TEXT PRIMARY KEY,room_id TEXT NOT NULL,started_at TEXT NOT NULL,ended_at TEXT,
 duration_sec REAL NOT NULL DEFAULT 0,backfilled INTEGER NOT NULL,
 room_mode TEXT NOT NULL,game_mode TEXT NOT NULL,map_name TEXT NOT NULL,
 engine_version TEXT,game_type TEXT,mode_pack_id TEXT,mode_pack_version TEXT,
 mutator_archive_id TEXT,mutator_sha256 TEXT,git_sha TEXT,preset_name TEXT,is_ffa INTEGER,
 start_pos_type INTEGER,tier_start_tier TEXT,tier_start_eco_scale REAL,
 enabled_custom_units_json TEXT,mod_options_json TEXT,map_options_json TEXT,
 human_player_count INTEGER,rostered_human_count INTEGER,ai_player_count INTEGER,spectator_count INTEGER,ally_team_count INTEGER,
 started_live INTEGER NOT NULL DEFAULT 0,outcome_status TEXT NOT NULL DEFAULT 'in_progress',
 outcome_result TEXT,winner TEXT,winning_ally_teams_json TEXT DEFAULT '[]',outcome_detail TEXT,
 td_layout TEXT,td_difficulty TEXT,td_wave_preset TEXT,td_creep_pack TEXT,td_standard_rules INTEGER,
 td_rule_modifiers_json TEXT,td_wave_reached INTEGER,td_lives_remaining INTEGER,
 moba_commander_mode TEXT,moba_blue_kills INTEGER,moba_red_kills INTEGER,
 mode TEXT GENERATED ALWAYS AS (CASE WHEN room_mode='resume' THEN 'resume' ELSE game_mode END)
);
CREATE INDEX matches_mode ON matches(mode,started_at DESC);
CREATE INDEX matches_time ON matches(started_at DESC);
CREATE INDEX matches_td ON matches(game_mode,mode_pack_version,td_standard_rules,td_difficulty,td_layout,td_wave_preset,td_wave_reached DESC);
CREATE TABLE match_participants(
 id INTEGER PRIMARY KEY,match_id TEXT NOT NULL REFERENCES matches(match_id) ON DELETE CASCADE,
 slot_index INTEGER NOT NULL,player_num INTEGER,player_key TEXT REFERENCES players(player_key),
 display_name TEXT NOT NULL,is_ai INTEGER NOT NULL,ai_short_name TEXT,ai_version TEXT,ai_options_json TEXT,
 is_spectator INTEGER NOT NULL,team_id INTEGER,ally_team_id INTEGER,faction TEXT,handicap INTEGER,lane TEXT,start_branch TEXT,
 actually_joined INTEGER,joined_at TEXT,left_at TEXT,left_reason TEXT,defeated_at TEXT,
 result TEXT NOT NULL DEFAULT 'unknown',browser_session_hash TEXT,
 moba_champion TEXT,moba_level INTEGER,moba_kills INTEGER,moba_deaths INTEGER,moba_assists INTEGER,moba_gold REAL,
 UNIQUE(match_id,slot_index)
);
CREATE INDEX participants_player ON match_participants(player_key,match_id);
CREATE TABLE player_events(
 id INTEGER PRIMARY KEY,player_key TEXT NOT NULL REFERENCES players(player_key),display_name TEXT NOT NULL,
 event_type TEXT NOT NULL,room_id TEXT,match_id TEXT,game_mode TEXT,browser_session_hash TEXT,
 metadata_json TEXT NOT NULL,created_at TEXT NOT NULL,source_id TEXT,
 UNIQUE(event_type,match_id,source_id)
);
CREATE INDEX events_player ON player_events(player_key,created_at DESC);
CREATE VIEW counted_matches AS SELECT * FROM matches WHERE outcome_status='completed'
 OR (outcome_status='stopped' AND started_live=1 AND duration_sec>0);
CREATE VIEW participation AS SELECT m.*,p.* FROM counted_matches m JOIN match_participants p USING(match_id)
 WHERE is_ai=0 AND actually_joined IS NOT 0;
INSERT INTO schema_migrations VALUES(1,'player metrics',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
`;

export function openDatabase(file: string) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  try {
    db.exec(`PRAGMA secure_delete=ON; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=NORMAL;
 CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY,name TEXT,applied_at TEXT);
 BEGIN IMMEDIATE;`);
    if (!db.prepare('SELECT 1 FROM schema_migrations WHERE version=1').get())
      db.exec(migration);
    if (!db.prepare('SELECT 1 FROM schema_migrations WHERE version=2').get()) {
      db.exec(`CREATE TABLE campaign_runs(
        match_id TEXT PRIMARY KEY REFERENCES matches(match_id) ON DELETE CASCADE,
        campaign_id TEXT NOT NULL, mission TEXT NOT NULL, needs_snapshot INTEGER NOT NULL DEFAULT 0,
        stage_seconds TEXT, completed_stages INTEGER, failure TEXT, builds INTEGER, losses INTEGER
      );
      INSERT INTO schema_migrations VALUES(2,'campaign metrics',strftime('%Y-%m-%dT%H:%M:%fZ','now'));`);
      // Older results still count even if the replay and telemetry were evicted.
      const importRuns = db.prepare(`INSERT INTO campaign_runs(match_id,campaign_id,mission,needs_snapshot)
        SELECT match_id,?,json_extract(mod_options_json,?),1 FROM matches
        WHERE mode=? AND json_valid(mod_options_json)
          AND json_extract(mod_options_json,?) IN (SELECT value FROM json_each(?))`);
      for (const campaign of CAMPAIGNS) {
        const key = '$.' + campaign.missionOption;
        importRuns.run(campaign.id, key, campaign.mode, key, JSON.stringify(campaign.missions));
      }
    }
    db.exec(`CREATE TABLE IF NOT EXISTS history_links (
      participant INTEGER PRIMARY KEY REFERENCES match_participants(id) ON DELETE CASCADE,
      owner TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS history_owner ON history_links(owner);`);
    db.exec('COMMIT');
    db.exec('CREATE INDEX IF NOT EXISTS participants_browser ON match_participants(browser_session_hash,match_id) WHERE browser_session_hash IS NOT NULL');
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
