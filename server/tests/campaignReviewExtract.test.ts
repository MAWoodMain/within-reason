import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';

// The offline extractor is bundled from scripts, outside the server project.
const modulePath = '../../scripts/campaign-review/extract.ts';
const { extract } = await import(/* @vite-ignore */ modulePath);

const marker = 'NEVER_FORWARD_THIS';
const today = new Date().toISOString();
const meta = {
  gameMode: 'lasttoll', modOptions: { lt_mission: '2', operator: marker },
  startedAt: today, endedAt: today, durationSec: 210, matchId: marker, adminNotes: marker,
  outcome: { status: 'completed', result: 'victory', detail: marker },
  players: [
    { name: marker, isSpectator: false, teamId: 0, allyTeamId: 0 },
    { name: 'Second', isSpectator: false, teamId: 1, allyTeamId: 0 },
    { name: 'Observer', isSpectator: true, teamId: 0, allyTeamId: 0 },
    { name: 'Agent', isSpectator: false, isAi: true, teamId: 2, allyTeamId: 1 },
  ],
};
const telemetry = {
  gameMode: 'lasttoll', gameFrame: 6000, outcome: 'defeat', winner: 1,
  extra: {
    campaign: { completedStages: 3, stageSeconds: [82, 13, 37], info: marker },
    units: [
      { team: 1, finished: 8, lost: 1 }, { team: 2, finished: 100, lost: 80 },
      { team: 0, finished: 12, lost: 2, secret: marker },
    ],
  },
};

// A synthetic demo with one chat message and a build order. No real recordings.
function recording(map = 'The Switchback 1.0') {
  const script = Buffer.from('[GAME]{Mapname=' + map + ';Gametype=Test;[PLAYER0]{Name=' + marker +
    ';Team=0;}[TEAM0]{TeamLeader=0;AllyTeam=0;}[ALLYTEAM0]{NumAllies=0;}}');
  const header = Buffer.alloc(352);
  header.write('spring demofile');
  header.writeInt32LE(5, 16);
  header.writeInt32LE(352, 20);
  header.writeInt32LE(script.length, 304);
  const cmd = Buffer.alloc(29);
  cmd[0] = 11;
  cmd.writeInt32LE(-1, 4);
  cmd.writeUInt32LE(3, 13);
  cmd.writeFloatLE(135, 17);
  cmd.writeFloatLE(255, 25);
  const chat = Buffer.from([7, marker.length + 5, 0, 254, ...Buffer.from(marker), 0]);
  const stream = Buffer.concat([Buffer.from([2]), chat, cmd].flatMap(packet => {
    const chunk = Buffer.alloc(8);
    chunk.writeUInt32LE(packet.length, 4);
    return [chunk, packet];
  }));
  header.writeInt32LE(stream.length, 308);
  return gzipSync(Buffer.concat([header, script, stream])).toString('base64');
}

it('rebuilds one mission from gameplay fields only and separates the latest operator-readable feedback', async () => {
  const { review, privateNotes } = await extract({
    meta, telemetry, replay: recording(),
    reports: [{reportId: marker, note: 'Stuck', postGameNote: 'Wrong factory', category: 'balance',
      approxGameSec: 49.2, context: {recentErrors: [marker]}, playerName: marker}],
    interviews: [
      {playerName: marker, freeText: 'Superseded', funRating: 2},
      {playerName: marker.toLowerCase(), freeText: 'Add defenders', funRating: 4, difficulty: 'too_easy',
        tags: ['Enemy tactics', marker, 'Enemy tactics'], reportAnnotations: {[marker]: 'Wrong factory'}},
    ],
  });
  expect(review).toEqual({
    mission: 2, crewSize: 2, durationSeconds: 210, result: 'victory',
    stageSeconds: [82, 13, 37], completedStages: 3, failure: null, crewBuilt: 20, crewLost: 3,
    reports: [{category: 'balance', second: 49}],
    interviews: [{funRating: 4, difficulty: 'too_easy', tags: ['Enemy tactics']}],
    replay: {durationSeconds: 0, gridElmos: 64, starts: [], orders: [[0, 1, 2, 2, 4]], activity: [1], departures: []},
  });
  expect(privateNotes).toEqual(['Report 1 at 49s — Stuck', 'Report 1 at 49s follow-up — Wrong factory',
    'Interview 1 — Add defenders']);
  expect(JSON.stringify({review,privateNotes})).not.toContain(marker);
});

it('rejects noncampaign, unknown mission and ongoing archives', async () => {
  for (const patch of [{gameMode: 'td'}, {modOptions: {lt_mission: '10'}}, {endedAt: undefined},
    {outcome: {status: 'in_progress'}}]) {
    await expect(extract({meta: {...meta, ...patch}})).rejects.toThrow('finished Last Toll');
  }
});

it('omits the wrong map or an unreadable replay without losing independent measurements', async () => {
  for (const replay of [recording('Muster Yard 1.0'), undefined, 'YWJj', '!!']) {
    const { review } = await extract({meta, telemetry, replay});
    expect(review.replay).toBeNull();
    expect(review.crewLost).toBe(3);
  }
});

it('discards expired, masked and misattributed feedback', async () => {
  for (const patch of [{identitiesMasked: true}, {startedAt: '2000-01-01'}, {matchId: 'another match'}]) {
    const item = {matchId: marker, note: marker, freeText: marker};
    const {review, privateNotes} = await extract({meta: {...meta, ...patch}, reports: [item], interviews: [item]});
    expect([review.reports, review.interviews, privateNotes]).toEqual([[], [], []]);
  }
});

it('keeps partial stage timing but never substitutes a client result or incomplete team totals', async () => {
  const partial = {completedStages: 1, stageSeconds: [10, 5], failure: 'resigned'};
  const {review} = await extract({
    meta: {...meta, outcome: {status: 'stopped', result: 'victory'}},
    telemetry: {...telemetry, extra: {campaign: partial, units: telemetry.extra.units.slice(0,2)}},
    reports: [{gameFrame: 149}], interviews: [{reportAnnotations: {unused: marker}}],
  });
  expect(review).toMatchObject({...partial, result: 'unknown', crewLost: null, crewBuilt: null,
    reports: [{category: 'other', second: 4}]});
});

it('limits output and rejects arbitrary strings in numeric, category, rating and tag slots', async () => {
  const bogus = {category: marker, difficulty: marker, tags: [marker], funRating: 6, approxGameSec: marker};
  const {review} = await extract({
    meta: {...meta, durationSec: marker, outcome: {status: 'completed', result: marker}},
    telemetry: {...telemetry, extra: {campaign: {stageSeconds: [marker], completedStages: 0}}},
    reports: Array(120).fill(bogus), interviews: Array(40).fill(bogus),
  });
  expect(review.reports).toHaveLength(100);
  expect(review.interviews).toHaveLength(32);
  expect(review.interviews[0]).toEqual({difficulty: null, funRating: null, tags: []});
  expect(review).toMatchObject({stageSeconds: null, durationSeconds: null, result: 'unknown'});
  expect(JSON.stringify(review)).not.toContain(marker);
});
