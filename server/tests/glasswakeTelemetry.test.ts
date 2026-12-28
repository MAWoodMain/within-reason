import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { MatchArchiveService } from '../src/archive/matchArchiveService.js';
import { MatchReportingSession, parseLuaTelemetryMessage } from '../src/orchestrator/matchReportingSession.js';

const payload = {
  gameFrame: 21500,
  gameMode: 'glasswake',
  glasswake: { commanders: 0, crownHealthPercent: 8, repairs: 3, supplies: 2, swarmKills: 45 },
  waveReached: 6,
  waves: [5, 10, 15, 20, 25, 30].map((count, i) => ({ count, wave: i + 1 })),
};

function wire(overrides: Record<string, unknown>) {
  return 'WR_TELEMETRY:' + JSON.stringify({ ...payload, ...overrides });
}

it('keeps only plausible Glasswake progress for the configured mode', () => {
  expect(parseLuaTelemetryMessage(wire({}), 'td')).toBeNull();
  expect(parseLuaTelemetryMessage(wire({ gameMode: 'td' }), 'glasswake')).toBeNull();
  expect(parseLuaTelemetryMessage(wire({ waves: [] }), 'glasswake')).toBeNull();
  expect(parseLuaTelemetryMessage(wire({
    glasswake: { ...payload.glasswake, repairs: 3000 },
  }), 'glasswake')).toBeNull();
});

it('publishes progress in the lobby and archive, with the engine deciding the result', async () => {
  const archiveDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-glasswake-'));
  try {
    const archiveService = new MatchArchiveService({ archiveDir });
    const session = new MatchReportingSession({
      archiveService,
      metadata: {
        roomMode: 'custom', roomId: 'co-op', gameMode: 'glasswake', modOptions: { gw_waves: '6' },
        mapName: 'Test', engineVersion: 'test', gameType: 'Test', players: [],
      },
    });
    const matchId = await session.start();
    session.markLive();
    const message = wire({ outcome: 'victory', winner: 0, extra: { note: 'ignore' } });
    expect(session.handleLuaMsg(0, message)).toEqual({ kind: 'telemetry', accepted: true });
    expect(await session.publishGameOverSummary()).toBeNull();
    session.recordGameOver([1]);
    expect(await session.publishGameOverSummary()).toMatchObject({
      outcomeSummary: 'Glasswake · Defeat · Wave 6/6',
      glasswake: payload.glasswake,
      maxWave: 6,
    });
    const detail = await archiveService.getMatchDetail(matchId!);
    expect(detail?.telemetry).toMatchObject(payload);
    expect(detail?.telemetry?.extra).toBeUndefined();
    expect(detail?.meta.outcome).toMatchObject({ result: 'defeat', winningAllyTeams: [1] });
  } finally {
    fs.rmSync(archiveDir, { force: true, recursive: true });
  }
});
