import { it, expect, vi } from 'vitest';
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
  expect(evaluateTdStandardRules({ td_tower_evolutions: '0' }, [], false))
    .toEqual(['td_tower_evolutions=0']);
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
it('repairs a rolled-back finish once without replacing joins, links or excluded matches', () => {
  const dir = mkdtempSync('.metrics-');
  const db = join(dir, 'metrics.sqlite');
  let service = new UserMetricsService(db, dir);
  try {
    const terminal = { status: 'completed', result: 'victory' } as const;
    for (const matchId of ['game', 'pending', 'masked', 'mismatch', 'live', 'invalid']) {
      const metadata = { ...match(), matchId };
      service.start(metadata);
      service.join(matchId, 0, 'Cool_Player', at);
      mkdirSync(join(dir, matchId));
      writeFileSync(join(dir, matchId, 'meta.json'), JSON.stringify({
        ...metadata, endedAt: at, durationSec: 80,
        identitiesMasked: matchId === 'masked',
        roomId: matchId === 'mismatch' ? 'other' : metadata.roomId,
        outcome: matchId === 'live' ? { status: 'in_progress' } :
          matchId === 'invalid' ? { status: 'invalid' } : terminal,
      }));
    }
    service.db.exec(`INSERT INTO history_links SELECT id, 'owner' FROM match_participants
      WHERE match_id='game' AND actually_joined=1;
      CREATE TEMP TRIGGER rollback_finish BEFORE UPDATE OF outcome_status ON matches
      BEGIN SELECT RAISE(ABORT,'test'); END;`);
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      service.finish('game', at, 80, terminal);
      expect(warning).toHaveBeenCalled();
    } finally {
      warning.mockRestore();
    }
    expect(service.db.prepare('SELECT * FROM counted_matches').all()).toHaveLength(0);
    service.close();
    service = new UserMetricsService(db, dir);
    service.backfillFromArchive(new Set(['pending']));
    service.backfillFromArchive(new Set(['pending']));
    expect(service.db.prepare('SELECT match_id,backfilled,human_player_count FROM counted_matches').all())
      .toEqual([{ match_id: 'game', backfilled: 0, human_player_count: 1 }]);
    expect(service.db.prepare(`SELECT joined_at,result,owner FROM match_participants
      LEFT JOIN history_links ON participant=id WHERE match_id='game' ORDER BY slot_index`).all())
      .toEqual([{ joined_at: at, result: 'win', owner: 'owner' },
        { joined_at: null, result: 'no_show', owner: null }]);
  } finally {
    service.close();
    rmSync(dir, { recursive: true, force: true });
  }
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

import { MetricsQueries, validQuery } from '../src/metrics/queries.js';
import { historyPage } from '../src/metrics/history.js';

it('classifies Reverse TD runs by style, ignoring the placeholder fortress in competitive matches', () => {
  const service = new UserMetricsService(':memory:', '');
  try {
    for (const style of ['coop', 'versus']) {
      const players = [
        { ...start.players[0], browserSessionHash: 'attacker' },
        { ...start.players[1], allyTeamId: style === 'coop' ? 0 : 1 },
        { name: 'Fortress', isAi: true, aiShortName: 'NullAI', isSpectator: false, allyTeamId: style === 'coop' ? 1 : 2 },
      ];
      service.start({ ...match(), matchId: style, gameMode: 'rtd', gameType: 'Reverse Tower Defense rtd-v1',
        modOptions: { rtd_style: style, rtd_difficulty: 'hard', rtd_length: '6' }, players, settings: { players } });
      players.slice(0, 2).forEach((player, index) => service.join(style, index, player.name, at));
      service.finish(style, at, 600, { status: 'completed', winningAllyTeams: [style === 'coop' ? 0 : 1] });
    }
    expect(historyPage(service, ['attacker'], 'rtd', 0)).toMatchObject({
      played: 2, wins: 1, losses: 1,
      matches: [
        { difficulty: 'hard', result: 'loss', bots: 0 },
        { difficulty: 'hard', result: 'win', bots: 1 },
      ],
    });
    expect(new MetricsQueries(service).detail({ mode: 'rtd' }, 'Cool Player')).toMatchObject({
      modes: [{ mode: 'rtd', wins: 1, losses: 1, pvp: 1, vsAi: 1 }],
      matches: [
        { settings: 'coop · hard · 6', modePackVersion: 'rtd-v1' },
        { settings: 'versus · hard · 6', modePackVersion: 'rtd-v1' },
      ],
    });
  } finally {
    service.close();
  }
});

it('records Glasswake defenders, difficulty and waves separately from TD', async () => {
  const { charts } = await import('../src/metrics/history.js');
  const service = new UserMetricsService(':memory:', '');
  try {
    const players = [
      { ...start.players[0], browserSessionHash: 'defender' },
      { name: 'Swarm', isAi: true, allyTeamId: 1, isSpectator: false },
    ];
    for (const winner of [0, 1]) {
      const matchId = 'run-' + winner;
      service.start({ ...match(), matchId, gameMode: 'glasswake', gameType: 'Glasswake glasswake-v1',
        modOptions: { gw_difficulty: 'tempest', gw_waves: '6' }, players, settings: { players } });
      service.join(matchId, 0, players[0].name, at);
      service.finish(matchId, at, 600, { status: 'completed', winningAllyTeams: [winner], waveReached: 6 });
    }
    expect(historyPage(service, ['defender'], 'glasswake', 0)).toMatchObject({
      played: 2, wins: 1, losses: 1,
      matches: [{ difficulty: 'tempest', wave: 6, lives: null }, { difficulty: 'tempest', wave: 6 }],
    });
    const metrics = new MetricsQueries(service);
    expect(validQuery({ mode: 'glasswake' })).toBe(true);
    expect(metrics.detail({ mode: 'glasswake' }, 'Cool Player')).toMatchObject({
      modes: [{ mode: 'glasswake', bestWave: 6, wins: 1, losses: 1 }],
      matches: [
        { settings: 'tempest · Wave 6', modePackVersion: 'glasswake-v1' },
        { settings: 'tempest · Wave 6', modePackVersion: 'glasswake-v1' },
      ],
    });
    expect(metrics.leaderboard({ standardRulesOnly: 'false' }).runs).toEqual([]);
    const stats = { swarmKills: 75, commanders: 1, supplies: 2, repairs: 3, crownHealthPercent: 0 };
    const glasswake = { ...stats, extra: 'hidden' };
    expect(charts({ gameMode: 'glasswake', updatedAt: at, glasswake }).glasswake).toEqual(stats);
    expect(charts({ gameMode: 'glasswake', updatedAt: at, glasswake: { ...stats, supplies: -1 } }).glasswake).toBeUndefined();
  } finally {
    service.close();
  }
});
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

it('filters Hell Raptors participants and records the pack, preset and allied result', () => {
  const s = new UserMetricsService(':memory:', '');
  const q = new MetricsQueries(s);
  const hash = s.hash('test-session')!;
  s.start({
    ...match(),
    gameMode: 'siege',
    gameType: 'Hell Raptors siege-v1',
    settings: {
      players: [
        { ...start.players[0], browserSessionHash: hash },
        { name: 'Raptors', allyTeamId: 1, isAi: true, isSpectator: false },
      ],
    },
    modOptions: { siege_preset: 'hard' },
  });
  s.join('game', 0, 'Cool_Player', at);
  s.finish('game', at, 300, { status: 'completed', winningAllyTeams: [1] });
  expect(validQuery({ mode: 'siege' })).toBe(true);
  expect(s.db.prepare('SELECT * FROM matches').get()).toMatchObject({
    mode_pack_id: 'raptor-siege', mode_pack_version: 'siege-v1', preset_name: 'hard',
  });
  expect(q.detail({ mode: 'siege' }, 'Cool Player')?.modes).toMatchObject([
    { mode: 'siege', losses: 1, vsAi: 1 },
  ]);
  expect(historyPage(s, [hash], 'siege', 0).matches).toMatchObject([
    { mode: 'siege', difficulty: 'hard', result: 'loss', bots: 1 },
  ]);
  expect(q.leaderboard({}).runs).toHaveLength(0);
  s.close();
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

it('paginates account history without counting reconnects twice', async () => {
  const { historyPage } = await import('../src/metrics/history.js');
  const service = new UserMetricsService(':memory:', '');
  const hash = 'session';
  const players = [{ ...start.players[0], browserSessionHash: hash }];
  for (let i = 10; i <= 30; i++) {
    const id = 'match' + i;
    service.start({ ...match(), matchId: id, players, settings: { players } });
    service.join(id, 0, players[0].name, at);
    service.join(id, 1, 'Observer', at, hash);
    service.finish(id, at, 60, { status: 'completed', result: 'victory' });
  }
  const first = historyPage(service, [hash], '', 0);
  expect(first).toMatchObject({ total: 21, played: 21, wins: 21, seconds: 1260 });
  expect(first.matches).toHaveLength(20);
  expect(historyPage(service, [hash], 'td', 1).matches.map(m => m.id)).toEqual(['match10']);
  service.close();
});

it('projects only gameplay numbers from telemetry and drops malformed counters', async () => {
  const { charts } = await import('../src/metrics/history.js');
  const { parseLuaTelemetryMessage } = await import('../src/orchestrator/matchReportingSession.js');
  const telemetry = parseLuaTelemetryMessage('WR_TELEMETRY:' + JSON.stringify({
    gameMode: 'standard',
    extra: { private: 'hidden', units: [
      { team: 1, lost: 3, kills: 4, finished: 10, private: 'hidden' },
      { team: 2, kills: 'hidden' },
    ] },
  }), 'standard');
  expect(charts(telemetry).units).toEqual([{ team: 1, lost: 3, kills: 4, finished: 10 }]);
  expect(charts({ gameMode: 'td', updatedAt: at, waves: [{ wave: 1, count: 4, livesAfter: 0 }],
    towers: { laser: { built: 2, sold: 1, maxRank: 1, totalKills: 4, totalDamage: 810, totalMetalInvested: 200 } },
  })).toMatchObject({ waves: [{ wave: 1, enemies: 4, lives: 0 }], towers: [{ type: 'laser', damage: 810, kills: 4, built: 2 }] });
});

it('weights tower efficiency by active wave fractions and invested metal', async () => {
  const { charts } = await import('../src/metrics/history.js');
  const tower = { built: 2, sold: 1, maxRank: 2, totalKills: 4, totalDamage: 810, totalMetalInvested: 200 };
  const { towers } = charts({ gameMode: 'td', updatedAt: at, towers: {
    laser: { ...tower, towerWaves: 1.5, metalWaves: 180 },
    old: tower,
    idle: { ...tower, towerWaves: 0, metalWaves: 0 },
    missed: { ...tower, totalDamage: 0, towerWaves: 1, metalWaves: 100 },
  } });
  expect(towers).toMatchObject([
    { type: 'laser', damagePerTowerWave: 540, damagePerMetalWave: 4.5 },
    { type: 'old', damagePerTowerWave: null, damagePerMetalWave: null },
    { type: 'idle', damagePerTowerWave: null, damagePerMetalWave: null },
    { type: 'missed', damagePerTowerWave: 0, damagePerMetalWave: 0 },
  ]);
});
