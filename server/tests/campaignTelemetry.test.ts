import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { MatchArchiveService } from '../src/archive/matchArchiveService.js';
import { parseCampaignProgress } from '../src/orchestrator/campaignProgress.js';
import { MatchReportingSession, parseLuaTelemetryMessage } from '../src/orchestrator/matchReportingSession.js';

const units = [
  { team: 0, finished: 10, lost: 3, kills: 6 },
  { team: 1, finished: 12, lost: 6, kills: 3 },
];

function wire(campaign?: unknown, gameFrame = 3000, rows = units) {
  return 'WR_TELEMETRY:' + JSON.stringify({
    gameMode: 'lasttoll', gameFrame, winner: 0, outcome: 'victory', durationSec: 9999,
    customUnitsBuiltCount: 12, extra: { units: rows, campaign },
  });
}

it('keeps just reached-stage times, completed count and known failure reasons', () => {
  for (const campaign of [
    { stageSeconds: [], completedStages: 0, failure: 'resigned' },
    { stageSeconds: [0], completedStages: 0 },
    { stageSeconds: [29, 0], completedStages: 1 },
    { stageSeconds: [29, 61, 10], completedStages: 2, failure: 'commanders' },
    { stageSeconds: [29, 61, 10], completedStages: 3 },
  ]) {
    const data = wire({ ...campaign, playerName: 'ignored', winner: 0 });
    const result = parseLuaTelemetryMessage(data, 'lasttoll');
    expect(result?.extra).toEqual({ units, campaign });
    expect(result?.durationSec).toBe(100);
    expect(result?.winner).toBeUndefined();
    expect(result?.outcome).toBeUndefined();
    expect(parseLuaTelemetryMessage(data, 'standard')).toBeNull();
  }
});

it('validates the active and final stages against a four-stage mission definition', () => {
  const active = { stageSeconds: [22, 10, 36, 5], completedStages: 3 };
  const final = { ...active, completedStages: 4 };
  expect(parseCampaignProgress(active, 3000, 4)).toEqual(active);
  expect(parseCampaignProgress(final, 3000, 4)).toEqual(final);
  expect(parseCampaignProgress(final, 3000, 3)).toBeUndefined();
  expect(parseCampaignProgress({ ...active, stageSeconds: [22, 10, 36] }, 3000, 4)).toBeUndefined();
  expect(parseCampaignProgress({ ...final, failure: 'commanders' }, 3000, 4)).toBeUndefined();
});

it('drops malformed or impossible stage data independently of the unit summary', () => {
  for (const campaign of [
    undefined, null, [], 'invalid',
    { stageSeconds: [5] },
    { stageSeconds: { first: 5 }, completedStages: 0 },
    { stageSeconds: [], completedStages: -1 },
    { stageSeconds: [5], completedStages: 0.5 },
    { stageSeconds: [5, 6], completedStages: '1' },
    { stageSeconds: [5, 6, 7, 8], completedStages: 4 },
    { stageSeconds: [5, 6], completedStages: 2 },
    { stageSeconds: [5, 6, 7], completedStages: 0 },
    { stageSeconds: [5, -1], completedStages: 1 },
    { stageSeconds: [5, 1.2], completedStages: 1 },
    { stageSeconds: [5, '6'], completedStages: 1 },
    { stageSeconds: [5, null], completedStages: 1 },
    { stageSeconds: [56, 41, 4], completedStages: 3 },
    { stageSeconds: [3], completedStages: 0, failure: 'free text' },
    { stageSeconds: [5, 6, 7], completedStages: 3, failure: 'resigned' },
  ]) {
    const result = parseLuaTelemetryMessage(wire(campaign), 'lasttoll');
    expect(result?.extra).toEqual({ units });
    expect(result?.customUnitsBuiltCount).toBe(12);
  }
});

it('preserves stage data through early and final archive writes, with the engine deciding victory', async () => {
  const archiveDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-campaign-'));
  try {
    const archiveService = new MatchArchiveService({ archiveDir });
    const session = new MatchReportingSession({
      archiveService,
      metadata: {
        roomId: 'campaign', roomMode: 'custom', gameMode: 'lasttoll',
        mapName: 'Muster Yard 1.0', engineVersion: 'test', gameType: 'test',
        modOptions: { lt_mission: '1' }, players: [],
      },
    });
    const id = await session.start();
    session.markLive();
    const progress = { stageSeconds: [30, 10], completedStages: 1 };
    const final = { stageSeconds: [30, 40, 10], completedStages: 3 };
    expect(session.handleLuaMsg(0, wire(progress, 2400)).accepted).toBe(true);
    expect(session.handleLuaMsg(0, wire(final))).toEqual({ kind: 'telemetry', accepted: true });
    expect(session.handleLuaMsg(0, wire(progress, 2400)).accepted).toBe(false);
    expect(session.handleLuaMsg(0, wire(undefined)).accepted).toBe(false);
    expect(await session.publishGameOverSummary()).toBeNull();

    session.recordGameOver([1]);
    expect((await session.publishGameOverSummary())?.outcomeSummary).toContain('Defeat');
    expect((await archiveService.getMatchDetail(id!))?.telemetry?.extra).toEqual({ units, campaign: final });

    const updated = [{ ...units[0], finished: 11 }, units[1]];
    expect(session.handleLuaMsg(0, wire({ completedStages: 4 }, 3020, updated)).accepted).toBe(true);
    expect(session.handleLuaMsg(0, wire(undefined, 3030, updated)).accepted).toBe(true);
    await session.finalize({ finalStatus: 'STOPPED' });
    const detail = await archiveService.getMatchDetail(id!);
    expect(detail?.meta.outcome).toMatchObject({ result: 'defeat', winningAllyTeams: [1], winner: 1 });
    expect(detail?.telemetry?.extra).toEqual({ units: updated, campaign: final });
    expect(session.handleLuaMsg(0, wire(progress, 3400)).accepted).toBe(false);
  } finally {
    fs.rmSync(archiveDir, { recursive: true, force: true });
  }
});
