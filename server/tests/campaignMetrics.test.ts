import { afterEach, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MatchTelemetrySnapshot } from '@within-reason/shared';
import { UserMetricsService } from '../src/metrics/userMetricsService.js';
import { MetricsQueries } from '../src/metrics/queries.js';

const now = new Date().toISOString();
const old = new Date(Date.now() - 45 * 86400000).toISOString();
const victory = { status: 'completed', result: 'victory' } as const;
const defeat = { status: 'completed', result: 'defeat' } as const;
const rows = [
  { team: 0, finished: 12, lost: 2, kills: 4 },
  { team: 1, finished: 5, lost: 1, kills: 2 },
  { team: 2, finished: 100, lost: 40, kills: 3 },
];
const clear = { stageSeconds: [10, 20, 30], completedStages: 3 };
function snapshot(campaign: unknown = clear, units: unknown = rows): MatchTelemetrySnapshot {
  return { gameMode: 'lasttoll', updatedAt: now, gameFrame: 3600, extra: { campaign, units } };
}

function metadata(matchId: string, mission = '1', startedAt = now) {
  return {
    roomMode: 'custom' as const, gameMode: 'lasttoll' as const, matchId, roomId: 'private-room',
    startedAt, engineVersion: 'test', gameType: 'The Order lasttoll-v1',
    mapName: 'Muster Yard', modOptions: { lt_mission: mission },
    players: [
      { name: 'Private player', isSpectator: false, teamId: 0, allyTeamId: 0 },
      { name: 'Partner', isSpectator: false, teamId: 1, allyTeamId: 0 },
      { name: 'Enemy AI', isAi: true, isSpectator: false, teamId: 2, allyTeamId: 1 },
      { name: 'Observer', isSpectator: true },
    ],
  };
}

let service: UserMetricsService;
afterEach(() => service?.close());
function open(file = ':memory:', dir = '') {
  service = new UserMetricsService(file, dir);
  return new MetricsQueries(service);
}
function start(id: string, players = 1, mission = '1', at = now) {
  service.start(metadata(id, mission, at));
  for (let i = 0; i < players; i++) service.join(id, i, 'Participant', at);
  service.join(id, 3, 'Observer', at);
}

it('counts each crew once, includes live stops and separates crew sizes without exposing identifiers', () => {
  const q = open();
  start('private-match');
  service.finish('private-match', now, 120, victory, snapshot());
  service.finish('private-match', now, 120, victory); // Repeated teardown preserves samples.
  start('loss');
  service.finish('loss', now, 90, defeat, snapshot({ stageSeconds: [20, 5], completedStages: 1, failure: 'commanders' }));
  start('short');
  service.finish('short', now, 5, { status: 'stopped' });
  start('together', 2);
  service.finish('together', now, 180, victory, snapshot());
  start('next', 2, '2');
  service.finish('next', now, 100, defeat, snapshot({ stageSeconds: [], completedStages: 0, failure: 'resigned' }));

  const matches = q.detail({}, 'Private player')?.matches;
  expect(matches?.find(row => row.matchId === 'next')?.settings).toContain('Mission 2');
  expect(matches?.find(row => row.matchId === 'private-match')?.settings).toContain('Mission 1');
  const stats = q.overview({}).campaigns;
  expect(stats).toHaveLength(3);
  expect(stats[0]).toEqual({
    campaignId: 'lasttoll', mode: 'lasttoll', mission: '1', players: 1,
    plays: 3, victories: 1, defeats: 1, unfinished: 1, winRate: 0.5, medianDurationSec: 105,
    commandersLost: 1, resigned: 0, builds: 24, losses: 4, unitSamples: 2, stageSamples: 2,
    stages: [
      { stage: 1, reached: 2, completed: 2, medianSeconds: 15 },
      { stage: 2, reached: 2, completed: 1, medianSeconds: 20 },
      { stage: 3, reached: 1, completed: 1, medianSeconds: 30 },
    ],
  });
  expect(stats[1]).toMatchObject({ players: 2, plays: 1, builds: 17, losses: 3, unitSamples: 1, winRate: 1 });
  expect(stats[2]).toMatchObject({ mission: '2', resigned: 1, stageSamples: 1, winRate: 0 });
  expect(stats[2].stages[0]).toEqual({ stage: 1, reached: 0, completed: 0, medianSeconds: null });
  expect(JSON.stringify(stats)).not.toMatch(/private|partner|observer|matchId|playerKey/i);
});

it('applies date, campaign, mode, crew, version and mission filters and excludes nonplays', () => {
  const q = open();
  start('ongoing');
  start('no-show', 0);
  service.finish('no-show', now, 30, defeat);
  start('aborted');
  service.finish('aborted', now, 0, { status: 'stopped' });
  start('broken');
  service.finish('broken', now, 2, { status: 'error' });
  start('invalid', 1, 'unknown');
  service.finish('invalid', now, 5, victory);
  service.start({ ...metadata('resume'), roomMode: 'resume' });
  service.join('resume', 0, 'Participant', now);
  service.finish('resume', now, 5, victory);
  start('earlier', 1, '3', old);
  service.finish('earlier', old, 60, defeat);
  start('new', 2, '4');
  service.finish('new', now, 120, victory);
  expect(q.overview({}).campaigns).toMatchObject([{ mission: '4', stageSamples: 0 }]);
  expect(q.overview({ days: '90' }).campaigns).toHaveLength(2);
  expect(q.overview({ days: '90', maxHumans: '1', packVersion: 'lasttoll-v1' }).campaigns)
    .toMatchObject([{ mission: '3' }]);
  for (const f of [{ mode: 'td' }, { packVersion: 'v2' }, { mission: '3' }, { minHumans: '3' }, { campaignId: 'other' }])
    expect(q.overview(f).campaigns).toEqual([]);
});

it('ignores claimed winners, conflicting or invalid timings and incomplete unit snapshots', () => {
  const q = open();
  start('unknown');
  service.finish('unknown', now, 90, { status: 'completed' },
    { ...snapshot(clear, [rows[0], rows[0]]), outcome: 'victory', winner: 0 });
  expect(q.overview({}).campaigns[0]).toMatchObject({
    unfinished: 1, winRate: null, medianDurationSec: null, stageSamples: 0, unitSamples: 0,
  });
  start('fake');
  service.finish('fake', now, 90, { ...victory, winningAllyTeams: [1] },
    snapshot({ stageSeconds: [1000000], completedStages: 0 }, [rows[2]]));
  expect(q.overview({}).campaigns[0]).toMatchObject({
    plays: 2, victories: 0, defeats: 1, stageSamples: 0, unitSamples: 0, losses: 0,
  });
});

it('migrates existing results and backfills unmasked snapshots once, even across archive eviction', () => {
  mkdirSync('.test-sandbox', { recursive: true });
  const dir = mkdtempSync('.test-sandbox/campaign-metrics-');
  const db = join(dir, 'metrics.sqlite');
  try {
    open(db, dir);
    start('saved');
    service.finish('saved', now, 100, victory);
    service.db.exec('DROP TABLE campaign_runs; DELETE FROM schema_migrations WHERE version=2;');
    service.close();
    for (const id of ['saved', 'new', 'masked']) {
      mkdirSync(join(dir, id));
      writeFileSync(join(dir, id, 'meta.json'), JSON.stringify({
        ...metadata(id), durationSec: 100, outcome: victory, identitiesMasked: id === 'masked',
      }));
      writeFileSync(join(dir, id, 'telemetry.json'), JSON.stringify(snapshot()));
    }
    const q = open(db, dir);
    expect(q.overview({}).campaigns).toMatchObject([{ plays: 1, unitSamples: 0 }]);
    service.backfillFromArchive();
    service.backfillFromArchive();
    service.close();
    for (const id of ['saved', 'new', 'masked']) rmSync(join(dir, id), { recursive: true });
    expect(open(db, dir).overview({}).campaigns).toMatchObject([
      { players: 1, plays: 1, stageSamples: 1, builds: 12 },
      { players: 2, plays: 1, stageSamples: 1, builds: 17 },
    ]);
  } finally {
    service.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
