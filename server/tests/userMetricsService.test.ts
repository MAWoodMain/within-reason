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

import { MetricsQueries } from '../src/metrics/queries.js';
import { createServerApp } from '../src/index.js';

it('filters scores and player aggregates by participation, mode and rule set', () => {
  const s = new UserMetricsService(':memory:', '');
  const q = new MetricsQueries(s);
  for (const id of ['complete', 'custom', 'abort', 'error', 'stopped']) {
    s.start({
      ...match(),
      matchId: id,
      settings: { players: match().players, modePackVersion: 'td-v1' },
      modOptions: id === 'custom' ? { td_lives: '99' } : {},
    });
    s.join(id, 0, 'Cool_Player', at);
    s.finish(id, at, id === 'abort' ? 0 : 120, {
      status:
        id === 'error'
          ? 'error'
          : ['abort', 'stopped'].includes(id)
            ? 'stopped'
            : 'completed',
      result: 'victory',
      waveReached: id === 'abort' ? 0 : id === 'custom' ? 55 : 30,
    });
  }
  expect(
    q
      .leaderboard({ minHumans: '1', maxHumans: '1' })
      .runs.map((r) => r.players),
  ).toEqual([['Cool_Player'], ['Cool_Player']]);
  expect(q.leaderboard({ standardRulesOnly: 'false' }).runs[0]).toMatchObject({
    waveReached: 55,
    tdStandardRules: false,
  });
  expect(q.overview({}).modes).toEqual([{ mode: 'td', matches: 3 }]);
  expect(
    q.players({ search: 'Cool P', sort: 'wins' }).players[0],
  ).toMatchObject({ matchesPlayed: 3, wins: 2, modeBreakdown: { td: 3 } });
  expect(q.detail({}, 'Cool Player')?.matches).toHaveLength(3);
  expect(q.detail({}, 'Absent')?.total).toBe(0);
  s.close();
});
it('enforces admin auth, validates filters and handles encoded names', async () => {
  const dir = mkdtempSync('.metrics-');
  const file = join(dir, 'metrics.sqlite');
  const s = new UserMetricsService(file, dir);
  s.lobby('Cool Player', 'room', 'td', 'map', 'session');
  s.close();
  const app = createServerApp({
    hostSecret: 'test',
    adminToken: 'metrics-test',
    archiveDir: join(dir, 'matches'),
    metricsDbPath: file,
  });
  try {
    await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r));
    const addr = app.server.address();
    if (!addr || typeof addr === 'string') throw Error();
    const url = 'http://127.0.0.1:' + addr.port + '/api/admin/metrics/';
    const get = (path: string) =>
      fetch(url + path, { headers: { Authorization: 'Bearer metrics-test' } });
    expect((await fetch(url + 'players')).status).toBe(401);
    for (const query of [
      'sort=bad',
      'limit=201',
      'offset=-1',
      'standardRulesOnly=yes',
    ])
      expect((await get('players?' + query)).status).toBe(400);
    expect((await get('players/missing')).status).toBe(404);
    expect(await (await get('players/Cool%20Player')).json()).toMatchObject({
      player: { lobbiesHosted: 1 },
    });
  } finally {
    await app.close();
    rmSync(dir, { recursive: true });
  }
});

it('keeps MOBA team, AI, session and interview facts without exposing private fields', () => {
  const s = new UserMetricsService(':memory:', '');
  const hash = s.hash('private-id');
  const players = [
    {
      name: 'Cool_Player',
      teamId: 4,
      allyTeamId: 1,
      isSpectator: false,
      browserSessionHash: hash,
    },
    {
      name: 'AI',
      isAi: true,
      isSpectator: false,
      allyTeamId: 0,
      aiOptions: { difficulty: 'hard', apiToken: 'secret' },
    },
  ];
  s.start({
    ...match(),
    gameMode: 'moba',
    settings: { players, modePackVersion: 'moba-v1' },
    modOptions: { moba_team_lanes: '4:mid' },
  });
  s.join('game', 0, 'Cool_Player', at);
  s.finish(
    'game',
    at,
    10,
    { status: 'completed', winner: 'red' },
    {
      gameMode: 'moba',
      updatedAt: at,
      blueKills: 2,
      redKills: 7,
      champions: [
        {
          defName: 'hero',
          team: 4,
          kills: 7,
          deaths: 2,
          assists: 3,
          gold: 100,
        },
      ],
    },
  );
  for (const funRating of [2, 4])
    s.interview(
      {
        playerName: 'Cool Player',
        submittedAt: at,
        matchId: 'game',
        funRating,
        freeText: 'private',
      },
      'private-id',
    );
  const detail = new MetricsQueries(s).detail({}, 'cool_player');
  expect(detail?.modes[0]).toMatchObject({
    wins: 1,
    vsAi: 1,
    kills: 7,
    deaths: 2,
    assists: 3,
  });
  expect(detail?.lanes[0].name).toBe('mid');
  expect(detail?.events).toMatchObject([{ metadata: { funRating: 4 } }]);
  expect(JSON.stringify(detail)).not.toContain(hash);
  expect(
    s.db
      .prepare(
        'SELECT browser_session_hash,ai_options_json FROM match_participants ORDER BY slot_index',
      )
      .all(),
  ).toEqual([
    { browser_session_hash: hash, ai_options_json: null },
    { browser_session_hash: null, ai_options_json: '{"difficulty":"hard"}' },
  ]);
  s.close();
  expect(() => s.start(match())).not.toThrow();
});
