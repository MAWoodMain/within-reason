import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import { createServerApp } from '../src/index.js';
import { MatchArchiveService } from '../src/archive/matchArchiveService.js';
import { UserMetricsService } from '../src/metrics/userMetricsService.js';

it('expires pinned diagnostics and metric copies at startup and hourly without deleting gameplay', async () => {
  const root = resolve('.test-sandbox');
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(join(root, 'expiry-'));
  const archiveDir = join(dir, 'archive');
  const metricsDbPath = join(dir, 'metrics.sqlite');
  const archive = new MatchArchiveService({ archiveDir });
  const epoch = Date.parse('2026-02-01T00:00:00Z');
  let now = epoch + 90 * 86_400_000;
  const demoPath = join(dir, 'test.sdfz');
  const infologPath = join(dir, 'test.log');
  writeFileSync(demoPath, 'recording');
  writeFileSync(infologPath, 'example server error');
  for (const matchId of ['pinned', 'recent', 'interrupted']) {
    const startedAt = new Date(epoch + (matchId === 'recent' ? 1 : 0)).toISOString();
    const receivedAt = new Date(epoch + 60_000).toISOString();
    await archive.startMatchSession({
      matchId, roomId: 'room', startedAt, roomMode: 'custom', gameMode: 'td',
      engineVersion: 'test', gameType: 'test', mapName: 'Map',
      players: [{ name: 'Player', isSpectator: false }], rawScript: 'test script',
    });
    await archive.appendReport(matchId, {
      reportId: 'r1', reportSeq: 1, source: 'ui', category: 'bug', receivedAt,
      note: 'example report', playerNum: 0, playerName: 'Player', context: { recentErrors: ['oops'] },
    });
    if (matchId === 'interrupted') continue;
    await archive.saveTelemetry(matchId, { gameMode: 'td', updatedAt: receivedAt, waveReached: 12 });
    await archive.finalizeMatch(matchId, {
      endedAt: receivedAt, outcome: { status: 'completed', detail: 'example error', waveReached: 12 },
      demoPath, infologPath, serverDesync: { firstFrame: 123 },
    });
    await archive.upsertInterview(matchId, {
      matchId, playerName: 'Player', submittedAt: receivedAt, freeText: 'example interview',
      funRating: 5, reportAnnotations: { r1: 'postgame comment' },
    });
  }
  await archive.patchMatch('pinned', { pinned: true });
  const matchPath = join(archiveDir, 'pinned');
  writeFileSync(join(matchPath, '.reports.jsonl.tmp.123.abcdef123456'), 'partial write');
  writeFileSync(join(matchPath, 'review.pending'), 'manual review');
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const app = createServerApp({ archiveDir, metricsDbPath, hostSecret: 'test', now: () => now });
  try {
    const service = app.matchArchiveService;
    const expired = await service.getMatchDetail('pinned');
    expect(expired).toMatchObject({
      meta: { pinned: true, reportCount: 0, clientErrorCount: 0, interviewCount: 0, avgFunRating: null,
        hasReplay: true, hasInfolog: false, hasScript: false, outcome: { status: 'completed', waveReached: 12 } },
      reports: [], interviews: [], telemetry: { waveReached: 12 },
    });
    expect(expired?.meta.serverDesync).toBeUndefined();
    expect(expired?.meta.outcome.detail).toBeUndefined();
    expect(readFileSync(join(matchPath, 'match.sdfz'), 'utf8')).toBe('recording');
    expect(existsSync(join(matchPath, 'review.pending'))).toBe(true);
    for (const file of ['dedicated-infolog.txt', 'reports.jsonl', 'script-sanitized.txt',
      'interviews.jsonl', '.reports.jsonl.tmp.123.abcdef123456']) {
      expect(existsSync(join(matchPath, file))).toBe(false);
    }
    expect((await service.getMatchDetail('interrupted'))?.reports).toHaveLength(0);
    expect((await service.getMatchDetail('recent'))?.reports).toHaveLength(1);
    const metrics = new UserMetricsService(metricsDbPath, archiveDir);
    try {
      // Feedback can outlive its archive or be the only record for a player.
      metrics.interview({ matchId: 'gone', playerName: 'OnlyFeedback',
        submittedAt: new Date(epoch + 1).toISOString(), funRating: 3 }, null);
      const events = () => metrics.db.prepare('SELECT match_id FROM player_events').all();
      expect(events()).toHaveLength(3);
      now += 3_600_000;
      vi.advanceTimersByTime(3_600_000);
      expect((await service.getMatchDetail('recent'))?.interviews).toHaveLength(0);
      expect(events()).toEqual([]);
      expect(metrics.db.prepare('SELECT display_name FROM players').all()).toEqual([{ display_name: 'Player' }]);
      expect(metrics.db.prepare('SELECT td_wave_reached FROM matches').all()).toEqual([
        { td_wave_reached: 12 }, { td_wave_reached: 12 },
      ]);
      expect(metrics.db.prepare('SELECT * FROM match_participants').all()).toHaveLength(2);
      expect((await new MatchArchiveService({ archiveDir }).getMatchDetail('pinned'))?.meta).toEqual(expired?.meta);
    } finally { metrics.close(); }
  } finally {
    await app.close();
    vi.useRealTimers();
    rmSync(dir, { recursive: true, force: true });
  }
});

it('retries an obstructed file without recursively deleting it or blocking other matches', async () => {
  const root = resolve('.test-sandbox');
  mkdirSync(root, { recursive: true });
  const archiveDir = mkdtempSync(join(root, 'expiry-retry-'));
  try {
    const service = new MatchArchiveService({ archiveDir });
    for (const matchId of ['blocked', 'normal']) {
      await service.startMatchSession({
        matchId, roomId: 'room', startedAt: new Date(0).toISOString(), roomMode: 'custom',
        gameMode: 'td', mapName: 'Map', engineVersion: 'test', gameType: 'test',
        players: [], rawScript: 'example diagnostic',
      });
    }
    const obstacle = join(archiveDir, 'blocked', 'reports.jsonl');
    mkdirSync(obstacle);
    await expect(service.expireDiagnostics(0)).rejects.toThrow('Incomplete diagnostic expiry');
    expect(existsSync(obstacle)).toBe(true);
    expect((await service.getMatchDetail('normal'))?.meta.hasScript).toBe(false);
    rmSync(obstacle, { recursive: true });
    await service.expireDiagnostics(0);
    expect((await service.getMatchDetail('blocked'))?.meta.hasScript).toBe(false);
  } finally {
    rmSync(archiveDir, { recursive: true, force: true });
  }
});
