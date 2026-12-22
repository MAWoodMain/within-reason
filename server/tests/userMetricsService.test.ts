import { it, expect } from 'vitest';
import { UserMetricsService } from '../src/metrics/userMetricsService.js';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  normalizePlayerKey,
  evaluateTdStandardRules,
  TD_DEFAULT_MOD_OPTIONS,
} from '@within-reason/shared';

const at = new Date().toISOString();
const start = {
  matchId: 'game',
  startedAt: at,
  roomId: 'room',
  roomMode: 'custom',
  gameMode: 'td',
  engineVersion: 'e',
  gameType: 'g',
  mapName: 'Field',
  players: [
    { name: 'Cool_Player', allyTeamId: 0, isSpectator: false },
    { name: 'Absent', isSpectator: false, allyTeamId: 0 },
  ],
  modOptions: { tweakdefs9: 'blob', password: 'secret' },
} as const;
function match() {
  return { ...start, players: [...start.players] };
}
it('normalizes script identities and compares TD sets independently of order', () => {
  expect(normalizePlayerKey('  Cool {}  Player; ')).toBe('cool_player');
  expect(
    evaluateTdStandardRules(
      {
        ...TD_DEFAULT_MOD_OPTIONS,
        td_domains: TD_DEFAULT_MOD_OPTIONS.td_domains
          .split(',')
          .reverse()
          .join(','),
      },
      [],
      false,
    ),
  ).toEqual([]);
  expect(
    evaluateTdStandardRules({ td_lives: '99' }, ['custom'], true),
  ).toHaveLength(3);
});
it('keeps first joins, no-shows, live spectators and early results through teardown', () => {
  const s = new UserMetricsService(':memory:', '');
  s.lobby('Cool Player', 'room', 'td', 'Field', 'session');
  s.start(match());
  s.join('game', 0, 'Cool_Player', at);
  s.join('game', 0, 'Cool_Player', 'later');
  s.join('game', 5, 'Observer', at);
  s.leave('game', 0, at, 2);
  s.leave('game', 0, at);
  for (const end of [at, 'later'])
    s.finish('game', end, 80, {
      status: 'completed',
      result: 'victory',
      waveReached: 30,
    });
  expect(s.db.prepare('SELECT * FROM matches').get()).toMatchObject({
    human_player_count: 1,
    ended_at: at,
    spectator_count: 1,
    mod_options_json: '{}',
  });
  expect(
    s.db.prepare('SELECT * FROM match_participants ORDER BY slot_index').all(),
  ).toMatchObject([
    { joined_at: at, left_reason: 'kicked', defeated_at: at, result: 'win' },
    { result: 'no_show' },
    { result: 'spectator' },
  ]);
  expect(
    s.db.prepare("SELECT * FROM players WHERE player_key='cool_player'").get(),
  ).toMatchObject({ display_name: 'Cool Player', last_match_at: at });
  s.close();
});
it('imports once, skips damaged metadata and persists independently of archives', () => {
  const dir = mkdtempSync('.metrics-');
  try {
    const db = join(dir, 'metrics.sqlite');
    const s = new UserMetricsService(db, dir);
    mkdirSync(join(dir, 'broken'));
    mkdirSync(join(dir, 'game'));
    writeFileSync(
      join(dir, 'game/meta.json'),
      JSON.stringify({
        ...match(),
        durationSec: 90,
        outcome: { status: 'completed' },
      }),
    );
    writeFileSync(
      join(dir, 'game/reports.jsonl'),
      'bad\n' +
        JSON.stringify({
          reportId: 'r',
          playerName: 'Cool Player',
          receivedAt: at,
          category: 'bug',
        }),
    );
    const hash = s.hash('session');
    s.backfillFromArchive();
    s.backfillFromArchive();
    expect(s.db.prepare('SELECT * FROM player_events').all()).toHaveLength(1);
    s.close();
    rmSync(join(dir, 'game'), { recursive: true });
    const reopened = new UserMetricsService(db, dir);
    expect(reopened.hash('session')).toBe(hash);
    expect(
      reopened.db
        .prepare('SELECT actually_joined,backfilled FROM participation')
        .all(),
    ).toEqual(Array(2).fill({ actually_joined: null, backfilled: 1 }));
    reopened.close();
  } finally {
    rmSync(dir, { recursive: true });
  }
});
