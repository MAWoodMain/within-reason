import { UserMetricsService } from '../src/metrics/userMetricsService.js';
import { charts, historyPage } from '../src/metrics/history.js';
import { MetricsQueries } from '../src/metrics/queries.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { LastCompletedMatchSummary, MatchTelemetrySnapshot } from '@within-reason/shared';
import { MatchArchiveService } from '../src/archive/matchArchiveService.js';
import { createServerApp } from '../src/index.js';
import {
  formatMatchClock,
  MatchReportingSession,
  parseChatReportCommand,
  parseLuaReportMessage,
  parseLuaTelemetryMessage,
  PlayerReportRateLimiter,
  resolveMatchDemoPath,
} from '../src/orchestrator/matchReportingSession.js';
import { MatchRunner } from '../src/orchestrator/matchRunner.js';
import { RoomManager } from '../src/rooms/roomManager.js';

const tempDirsToRemove: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirsToRemove.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirsToRemove.length > 0) {
    const dir = tempDirsToRemove.pop()!;
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

describe('matchReportingSession parsers & rate limiter', () => {
  it('parses universal chat commands (!bug, !balance, !ui, !lag)', () => {
    expect(parseChatReportCommand('!bug pathing stuck on ramp')).toEqual({
      category: 'bug',
      note: 'pathing stuck on ramp',
    });
    expect(parseChatReportCommand('  !BALANCE   pulsar feels too weak  ')).toEqual({
      category: 'balance',
      note: 'pulsar feels too weak',
    });
    expect(parseChatReportCommand('!Ui')).toEqual({
      category: 'ui',
      note: '',
    });
    expect(parseChatReportCommand('!LaG\n  spike on wave 12  ')).toEqual({
      category: 'lag',
      note: 'spike on wave 12',
    });
    expect(parseChatReportCommand('!bug   \nline1\nline2  ')).toEqual({
      category: 'bug',
      note: 'line1\nline2',
    });

    // Non-commands ignored
    expect(parseChatReportCommand('gl hf!')).toBeNull();
    expect(parseChatReportCommand('!help me')).toBeNull();
    expect(parseChatReportCommand('hey !bug in chat')).toBeNull();
    expect(parseChatReportCommand('!bugfix')).toBeNull();
    expect(parseChatReportCommand('')).toBeNull();
  });

  it('formats match clock as MM:SS and H:MM:SS when >= 1 hour', () => {
    expect(formatMatchClock(0)).toBe('00:00');
    expect(formatMatchClock(65)).toBe('01:05');
    expect(formatMatchClock(763)).toBe('12:43');
    expect(formatMatchClock(3599)).toBe('59:59');
    expect(formatMatchClock(3600)).toBe('1:00:00');
    expect(formatMatchClock(3665)).toBe('1:01:05');
    expect(formatMatchClock(-5)).toBe('00:00');
  });

  it('parses WR_REPORT: with full context, normalizes category, and enforces caps', () => {
    const valid = parseLuaReportMessage(
      'WR_REPORT:' +
        JSON.stringify({
          category: 'PATHING',
          note: '  creeps stall near corner  ',
          gameFrame: 5400,
          context: {
            gameFrame: 5400,
            clock: '03:00',
            camera: { name: 'ta', px: 100, py: 250, pz: 300, dist: 900 },
            cursorWorld: { x: 120, z: 340 },
            selectedUnits: [
              { unitID: 1, defName: 'arm_tower', hp: 500, maxHp: 500, tdRank: 2, tdKills: 15 },
              { unitID: 2, defName: 'arm_tower', hp: 400, maxHp: 500 },
              { unitID: 3, defName: 'arm_tower' },
              { unitID: 4, defName: 'arm_tower' },
              { unitID: 5, defName: 'arm_tower' },
              { unitID: 6, defName: 'extra_should_be_dropped' },
            ],
            modeState: { td_wave: 8, td_lives: 19 },
            recentErrors: [
              'Error: A',
              'Error: B',
              'Error: A', // duplicate
              'Error: C',
              'Error: D',
              'Error: E',
              'Error: F',
              'Error: G',
              'Error: H',
              'Error: I (should be truncated)',
            ],
          },
        }),
    );

    expect(valid).not.toBeNull();
    expect(valid!.category).toBe('pathing');
    expect(valid!.note).toBe('creeps stall near corner');
    expect(valid!.gameFrame).toBe(5400);
    expect(valid!.context?.selectedUnits).toHaveLength(5);
    expect(valid!.context?.selectedUnits?.[4].unitID).toBe(5);
    expect(valid!.context?.recentErrors).toEqual([
      'Error: A',
      'Error: B',
      'Error: C',
      'Error: D',
      'Error: E',
      'Error: F',
      'Error: G',
      'Error: H',
    ]);

    // Unknown category falls back to 'bug'
    const fallbackCat = parseLuaReportMessage(
      'WR_REPORT:' + JSON.stringify({ category: 'unknown_cat', note: 'hi' }),
    );
    expect(fallbackCat?.category).toBe('bug');

    // Rejects payloads > 4 KB (4096 bytes)
    const oversized = 'WR_REPORT:' + JSON.stringify({ category: 'bug', note: 'x'.repeat(4100) });
    expect(Buffer.byteLength(oversized, 'utf8')).toBeGreaterThan(4096);
    expect(parseLuaReportMessage(oversized)).toBeNull();

    // Rejects malformed / truncated JSON without throwing
    expect(parseLuaReportMessage('WR_REPORT:{"category":"bug","note":"trunc')).toBeNull();
    expect(parseLuaReportMessage('WR_REPORT:not-json')).toBeNull();
    expect(parseLuaReportMessage('WR_REPORT:[1,2,3]')).toBeNull();
    expect(parseLuaReportMessage('OTHER_PREFIX:{}')).toBeNull();
  });

  it('filters benign BAR startup console lines while keeping real errors', () => {
    const parsed = parseLuaReportMessage(
      'WR_REPORT:' +
        JSON.stringify({
          category: 'bug',
          note: 'unit bug',
          gameFrame: 900,
          context: {
            gameFrame: 900,
            recentErrors: [
              'Failed to load: unit_catalogue.lua  (no GetInfo() call)',
              'Failed to load: blueprints.lua  (no GetInfo() call)',
              'Failed to load: tf_weather.lua  (no GetInfo() call)',
              'Error: [SetConfigInt] key "AdvSky" is deprecated',
              '[weapondefs.lua] Error: removed ceg_test_projectile_unit_ceg_test_projectile weaponDef, missing model',
              'Grass: Failed to load image for grass: bitmaps/grass.png',
              'Error in Update(): [string "foo.lua"]:42: attempt to index nil value',
              'Sync error at frame 900',
              'Removed widget: Broken Widget',
              'Removed gadget: zzz_broken_gadget',
              'Failed to load: broken_widget.lua (syntax error near end)',
            ],
          },
        }),
    );

    expect(parsed).not.toBeNull();
    expect(parsed!.context?.recentErrors).toEqual([
      'Error in Update(): [string "foo.lua"]:42: attempt to index nil value',
      'Sync error at frame 900',
      'Removed widget: Broken Widget',
      'Removed gadget: zzz_broken_gadget',
      'Failed to load: broken_widget.lua (syntax error near end)',
    ]);

    // When all reported lines are benign startup noise, recentErrors is omitted
    const benignOnly = parseLuaReportMessage(
      'WR_REPORT:' +
        JSON.stringify({
          category: 'note',
          note: 'balance feedback',
          gameFrame: 900,
          context: {
            gameFrame: 900,
            recentErrors: [
              'Failed to load: unit_catalogue.lua  (no GetInfo() call)',
              'Error: [SetConfigInt] key "AdvSky" is deprecated',
            ],
          },
        }),
    );
    expect(benignOnly).not.toBeNull();
    expect(benignOnly!.context?.recentErrors).toBeUndefined();
  });

  it('parses WR_TELEMETRY: for TD, MOBA, and Standard and rejects malformed payloads', () => {
    const td = parseLuaTelemetryMessage(
      'WR_TELEMETRY:' +
        JSON.stringify({
          gameFrame: 3600,
          waveReached: 12,
          livesRemaining: 17,
          waves: [{ wave: 12, totalHp: 4500, count: 25, leakedByDef: { armflea: 2 } }],
          towers: {
            zzz_td_pulsar: {
              built: 4,
              sold: 0,
              maxRank: 3,
              totalKills: 40,
              totalDamage: 12000,
              totalMetalInvested: 1600,
              towerWaves: 12.5,
              metalWaves: 4200,
            },
          },
          abilities: { empCasts: 2, junoCasts: 1 },
        }),
      'td',
    );
    expect(td).not.toBeNull();
    expect(td!.gameMode).toBe('td');
    expect(td!.waveReached).toBe(12);
    expect(td!.livesRemaining).toBe(17);
    expect(td!.towers?.zzz_td_pulsar).toMatchObject({
      built: 4, towerWaves: 12.5, metalWaves: 4200,
    });
    expect(td!.abilities).toEqual({ empCasts: 2, junoCasts: 1 });

    const moba = parseLuaTelemetryMessage(
      'WR_TELEMETRY:' +
        JSON.stringify({
          gameMode: 'moba',
          durationSec: 920,
          winner: 0,
          blueKills: 14,
          redKills: 9,
          turretFallTimes: [{ side: 'red', lane: 'mid', tier: 1, timeSec: 410 }],
          champions: [{ defName: 'champ_vanguard', team: 0, lane: 'mid', level: 11, kills: 5 }],
        }),
      'moba',
    );
    expect(moba).not.toBeNull();
    expect(moba!.gameMode).toBe('moba');
    expect(moba!.blueKills).toBe(14);
    expect(moba!.champions).toHaveLength(1);

    const std = parseLuaTelemetryMessage(
      'WR_TELEMETRY:' +
        JSON.stringify({
          durationSec: 500,
          teamCount: 2,
          customUnitsEnabled: ['zzz_alice_walker'],
          customUnitsBuiltCount: 3,
        }),
      'standard',
    );
    expect(std).not.toBeNull();
    expect(std!.gameMode).toBe('standard');
    expect(std!.teamCount).toBe(2);
    expect(std!.customUnitsEnabled).toEqual(['zzz_alice_walker']);
    expect(std!.customUnitsBuiltCount).toBe(3);

    expect(parseLuaTelemetryMessage('WR_TELEMETRY:{truncated', 'td')).toBeNull();
    expect(parseLuaTelemetryMessage('WR_TELEMETRY:null', 'td')).toBeNull();
    expect(parseLuaTelemetryMessage('NOT_TELEMETRY:{}', 'td')).toBeNull();
  });

  it('enforces per-player 10/min sliding-window rate limit', () => {
    let fakeNow = 1_000_000;
    const limiter = new PlayerReportRateLimiter({
      maxReports: 10,
      windowMs: 60_000,
      nowMs: () => fakeNow,
    });

    for (let i = 0; i < 10; i++) {
      expect(limiter.tryAcquire(0)).toBe(true);
      fakeNow += 1000;
    }
    // 11th within 60s for player 0 blocked
    expect(limiter.tryAcquire(0)).toBe(false);
    // Player 1 is independent
    expect(limiter.tryAcquire(1)).toBe(true);

    // Advance past first timestamp (1_000_000 + 60_000)
    fakeNow = 1_060_001;
    expect(limiter.tryAcquire(0)).toBe(true);
    // Next one is blocked because remaining 9 + 1 = 10 in window
    expect(limiter.tryAcquire(0)).toBe(false);
  });
});

describe('MatchReportingSession integration with MatchArchiveService', () => {
  it('records Arms Race eras and unit totals while letting the engine decide PvP results', async () => {
    const archiveDir = makeTempDir('wr-archive-arms-race-');
    const archiveService = new MatchArchiveService({ archiveDir });
    const metrics = new UserMetricsService(':memory:', archiveDir);
    const players = ['Alice', 'Bob'].map((name, teamId) => ({
      name, teamId, allyTeamId: teamId, isSpectator: false,
    }));
    try {
      const session = new MatchReportingSession({
        archiveService, metrics,
        metadata: {
          roomId: 'race', roomMode: 'custom', gameMode: 'armsrace',
          mapName: 'Field', engineVersion: 'test', gameType: 'Arms Race armsrace-v1', players,
          settings: { players: players.map(p => ({ ...p, browserSessionHash: p.name })) },
        },
      });
      const id = await session.start();
      players.forEach((p, i) => session.joined(i, p.name));
      session.markLive();
      const units = players.map(({ teamId: team }) => ({ team, finished: 4, kills: 2, lost: 1 }));
      const wire = (gameMode: string, rows = units) => 'WR_TELEMETRY:' + JSON.stringify({
        gameMode, winner: 0, outcome: 'draw', gameFrame: 45000, armsRaceEra: 6, extra: { units: rows },
      });
      expect(session.handleLuaMsg(0, wire('standard')).accepted).toBe(false);
      expect(session.handleLuaMsg(0, wire('armsrace', [units[0], units[0]])).accepted).toBe(false);
      expect(session.handleLuaMsg(0, wire('armsrace')).accepted).toBe(true);
      expect(await session.publishGameOverSummary()).toBeNull();
      session.recordGameOver([1]);
      const summary = await session.finalize({ finalStatus: 'STOPPED' });
      expect(summary?.outcomeSummary).toContain('Arms Race · Team 2 wins · Era 6');
      const detail = await archiveService.getMatchDetail(id!);
      expect(detail?.meta.outcome.winner).toBe(1);
      expect(charts(detail!.telemetry)).toMatchObject({ armsRaceEra: 6, units });
      expect(historyPage(metrics, ['Alice'], 'armsrace', 0)).toMatchObject({ losses: 1 });
      expect(historyPage(metrics, ['Bob'], 'armsrace', 0)).toMatchObject({ wins: 1 });
      expect(historyPage(metrics, ['Alice'], 'standard', 0).total).toBe(0);
      expect(new MetricsQueries(metrics).detail({ mode: 'armsrace' }, 'Alice')?.matches)
        .toMatchObject([{ modePackVersion: 'armsrace-v1', result: 'loss' }]);
    } finally {
      metrics.close();
    }
  });

  it.each([
    { humans: 1, teams: [0], label: 'Victory', result: 'win' },
    { humans: 2, teams: [1], label: 'Defeat', result: 'loss' },
    { humans: 2, teams: [], label: 'Draw', result: 'draw' },
  ])('uses engine results for a $humans-player Last Toll $label', async ({ humans, teams, label, result }) => {
    const archiveDir = makeTempDir('wr-archive-campaign-');
    const archiveService = new MatchArchiveService({ archiveDir });
    const metrics = new UserMetricsService(':memory:', archiveDir);
    const players = [
      ...['Alice', 'Bob'].slice(0, humans).map((name, teamId) => ({ name, teamId, allyTeamId: 0, isSpectator: false })),
      { name: 'The Assessor', teamId: humans, allyTeamId: 1, isAi: true, isSpectator: false },
    ];
    try {
      const session = new MatchReportingSession({
        archiveService, metrics,
        metadata: {
          roomId: 'lasttoll', roomMode: 'custom', gameMode: 'lasttoll',
          mapName: 'Mercy Basin 1.0', engineVersion: 'test', gameType: 'The Forty-First Answer lasttoll-v1',
          modOptions: { lt_enabled: '1', lt_mission: '9' }, players,
          settings: { players: players.map(p => ({ ...p, browserSessionHash: p.name })) },
        },
      });
      const id = await session.start();
      for (let i = 0; i < humans; i++) session.joined(i, players[i].name);
      session.markLive();
      const units = players.map(({ teamId: team }) => ({ team, finished: 4, kills: 2, lost: 1 }));
      const wire = (gameMode: string, rows = units) => 'WR_TELEMETRY:' + JSON.stringify({
        gameMode, winner: 1, outcome: 'victory', gameFrame: 3300, waveReached: 20, extra: { units: rows },
      });
      expect(session.handleLuaMsg(0, wire('standard')).accepted).toBe(false);
      expect(session.handleLuaMsg(0, wire('lasttoll', [units[0], units[0]])).accepted).toBe(false);
      expect(session.handleLuaMsg(0, wire('lasttoll'))).toEqual({ kind: 'telemetry', accepted: true });
      expect(await session.publishGameOverSummary()).toBeNull();
      session.recordGameOver(teams);
      const summary = await session.finalize({ finalStatus: 'STOPPED' });
      expect(summary?.outcomeSummary).toContain('Mission 9 · Someone to take nights · ' + label);
      const detail = await archiveService.getMatchDetail(id!);
      expect(detail?.meta.outcome.result).toBe(label.toLowerCase());
      expect(detail?.meta.outcome.winner).toBe(teams[0]);
      expect(detail?.telemetry).toMatchObject({ gameMode: 'lasttoll', extra: { units } });
      expect(detail?.telemetry?.waveReached).toBeUndefined();
      for (const { name } of players.slice(0, humans)) {
        expect(historyPage(metrics, [name], 'lasttoll', 0)).toMatchObject({
          played: 1, matches: [{ mode: 'lasttoll', game: 'lasttoll', result, humans, bots: 1 }],
        });
        expect(historyPage(metrics, [name], 'standard', 0).total).toBe(0);
      }
      expect(new MetricsQueries(metrics).detail({ mode: 'lasttoll' }, 'Alice')?.matches).toMatchObject([
        { settings: 'Mission 9', modePackVersion: 'lasttoll-v1', result },
      ]);
    } finally {
      metrics.close();
    }
  });

  it.each([
    [0, 'Victory', 'win'],
    [1, 'Defeat', 'loss'],
  ] as const)('records Scavenger Siege alliance %i wins from the defenders’ perspective', async (winner, label, result) => {
    const archiveDir = makeTempDir('wr-archive-siege-');
    const archiveService = new MatchArchiveService({ archiveDir });
    const metrics = new UserMetricsService(':memory:', archiveDir);
    const players = [
      { name: 'Alice', teamId: 0, allyTeamId: 0, isSpectator: false },
      { name: 'Scavengers', teamId: 1, allyTeamId: 1, isAi: true, isSpectator: false },
    ];
    try {
      const session = new MatchReportingSession({
        archiveService, metrics,
        metadata: {
          roomId: 'siege', roomMode: 'custom', gameMode: 'scav',
          mapName: 'Field', engineVersion: 'test', gameType: 'Scavenger Siege scav-v1',
          modOptions: { scav_difficulty: 'hard' }, players,
          settings: { players: [{ ...players[0], browserSessionHash: 'session' }, players[1]] },
        },
      });
      const id = await session.start();
      session.joined(0, 'Alice');
      session.markLive();
      session.handleLuaMsg(0, 'WR_TELEMETRY:{"gameMode":"scav","teamCount":2,"extra":{"strikes":4,"supplies":1,"repairs":2}}');
      session.recordGameOver([winner]);
      const summary = await session.finalize({ finalStatus: 'STOPPED' });
      expect(summary?.outcomeSummary).toContain('Scavenger Siege · ' + label);
      expect(summary?.outcomeSummary).toContain('4 strikes · 1 supply drop · 2 repairs');
      expect(await archiveService.getMatchDetail(id!)).toMatchObject({
        meta: { gameMode: 'scav', outcome: { result: label.toLowerCase() } },
        telemetry: { gameMode: 'scav', teamCount: 2 },
      });
      expect(historyPage(metrics, ['session'], 'scav', 0)).toMatchObject({
        played: 1, matches: [{ mode: 'scav', result, difficulty: 'hard', humans: 1, bots: 1 }],
      });
      const queries = new MetricsQueries(metrics);
      expect(queries.detail({ mode: 'scav' }, 'Alice')?.matches).toMatchObject([
        { settings: 'hard', modePackVersion: 'scav-v1', opponents: ['Scavengers'], result },
      ]);
      expect(queries.players({ mode: 'standard' }).total).toBe(0);
    } finally {
      metrics.close();
    }
  });

  it('persists reports immediately, deduplicates telemetry, archives demo/infolog, and emits summary only on gameover or >= 60s', async () => {
    const archiveDir = makeTempDir('wr-archive-');
    const archiveService = new MatchArchiveService({ archiveDir });
    let fakeNow = Date.parse('2026-12-20T12:00:00.000Z');

    const session = new MatchReportingSession({
      archiveService,
      nowMs: () => fakeNow,
      metadata: {
        roomId: 'room-1',
        roomMode: 'custom',
        gameMode: 'td',
        mapName: 'Red Comet Remake 1.8',
        engineVersion: '2026.09.03',
        gameType: 'Beyond All Reason test',
        players: [{ name: 'Alice', teamId: 0, allyTeamId: 0, isSpectator: false }],
        modOptions: { td_difficulty: 'normal' },
      },
    });

    const matchId = await session.start('[GAME] { HostPassword=secret; }');
    expect(matchId).toBeTruthy();

    session.markLive('20261220_live.sdfz');
    fakeNow += 65_000;

    // Chat report
    const chatRes = session.handlePlayerChat(0, '!balance wave 5 too tanky');
    expect(chatRes.accepted).toBe(true);
    expect(chatRes.confirmation).toBe(
      'Logged #1 [balance] at 01:05 — replay & context saved',
    );

    // Lua UI report
    const luaRes = session.handleLuaMsg(
      0,
      'WR_REPORT:' +
        JSON.stringify({
          category: 'ui',
          note: '',
          gameFrame: 3000,
          context: { gameFrame: 3000, recentErrors: ['Error: test line'] },
        }),
    );
    expect(luaRes.kind).toBe('report');
    expect(luaRes.accepted).toBe(true);
    expect(luaRes.confirmation).toBe(
      'Logged #2 [ui] at 01:40 — replay & context saved',
    );

    // Duplicate telemetry from 2 clients -> only 1 saveTelemetry write
    const originalSaveTelemetry = archiveService.saveTelemetry.bind(archiveService);
    let saveTelemetryCalls = 0;
    archiveService.saveTelemetry = async (id: string, snap: MatchTelemetrySnapshot) => {
      saveTelemetryCalls += 1;
      return originalSaveTelemetry(id, snap);
    };

    const telemetryPayload =
      'WR_TELEMETRY:' +
      JSON.stringify({
        gameFrame: 3000,
        waveReached: 5,
        livesRemaining: 18,
        towers: {
          zzz_td_pulsar: {
            built: 2,
            sold: 0,
            maxRank: 2,
            totalKills: 15,
            totalDamage: 3000,
            totalMetalInvested: 800,
          },
        },
      });
    session.handleLuaMsg(0, telemetryPayload);
    session.handleLuaMsg(1, telemetryPayload);
    await session.flushPendingWrites();
    expect(saveTelemetryCalls).toBe(1);

    // Verify reports.jsonl and telemetry.json were already written mid-game before finalize()
    const midGameDetail = await archiveService.getMatchDetail(matchId!);
    expect(midGameDetail?.reports).toHaveLength(2);
    expect(midGameDetail?.telemetry?.waveReached).toBe(5);

    // Create dummy dedicatedDir with demos/ and infolog.txt
    const dedicatedDir = makeTempDir('wr-ded-');
    fs.mkdirSync(path.join(dedicatedDir, 'demos'), { recursive: true });
    const demoFile = path.join(dedicatedDir, 'demos', '20261220_live.sdfz');
    const infologFile = path.join(dedicatedDir, 'infolog.txt');
    fs.writeFileSync(demoFile, 'SDFZ-BYTES');
    fs.writeFileSync(infologFile, 'Log line 1\nLog line 2\n');

    session.recordGameOver([0]);

    const resolvedDemo = await resolveMatchDemoPath(dedicatedDir, session.getDemoName());
    expect(resolvedDemo).toBe(demoFile);

    const summary = await session.finalize({
      finalStatus: 'STOPPED',
      detailOrError: 'Match ended cleanly',
      demoPath: resolvedDemo,
      infologPath: infologFile,
    });

    expect(summary).not.toBeNull();
    expect(summary!.matchId).toBe(matchId);
    expect(summary!.gameMode).toBe('td');
    expect(summary!.durationSec).toBe(65);
    expect(summary!.maxWave).toBe(5);
    expect(summary!.builtTowers).toEqual(['zzz_td_pulsar']);
    expect(summary!.reports).toHaveLength(2);
    expect(Date.parse(summary!.interviewExpiresAt) - Date.parse(summary!.endedAt)).toBe(
      15 * 60 * 1000,
    );

    // Second finalize is idempotent
    const second = await session.finalize({
      finalStatus: 'STOPPED',
      demoPath: resolvedDemo,
      infologPath: infologFile,
    });
    expect(second).toBeNull();

    // Verify archived files on disk
    const detail = await archiveService.getMatchDetail(matchId!);
    expect(detail?.reports).toHaveLength(2);
    expect(detail?.telemetry?.waveReached).toBe(5);
    expect(detail?.meta.hasReplay).toBe(true);
    expect(detail?.meta.hasInfolog).toBe(true);
    expect(detail?.meta.hasScript).toBe(true);
    const scriptPath = await archiveService.getMatchFilePath(matchId!, 'script');
    expect(scriptPath).toBeTruthy();
    const scriptTxt = fs.readFileSync(scriptPath!, 'utf8');
    expect(scriptTxt).toContain('HostPassword=[REDACTED]');
    expect(scriptTxt).not.toContain('secret');
  });

  it('picks newest .sdfz fallback when demoName is missing and suppresses summary for < 60s non-gameover abort', async () => {
    const archiveDir = makeTempDir('wr-archive-short-');
    const archiveService = new MatchArchiveService({ archiveDir });
    let fakeNow = Date.parse('2026-12-20T12:00:00.000Z');

    const session = new MatchReportingSession({
      archiveService,
      nowMs: () => fakeNow,
      metadata: {
        roomId: 'room-short',
        roomMode: 'custom',
        gameMode: 'standard',
        mapName: 'Comet Catcher Redux',
        engineVersion: '2026.09.03',
        gameType: 'BAR',
        players: [],
      },
    });

    const matchId = await session.start();
    session.markLive();
    fakeNow += 25_000; // 25s < 60s, no gameover

    const dedicatedDir = makeTempDir('wr-ded-fallback-');
    const demosDir = path.join(dedicatedDir, 'demos');
    fs.mkdirSync(demosDir, { recursive: true });
    const older = path.join(demosDir, 'older.sdfz');
    const newer = path.join(demosDir, 'newer.sdfz');
    fs.writeFileSync(older, 'OLD');
    fs.writeFileSync(newer, 'NEW');
    fs.utimesSync(older, new Date(1000), new Date(1000));
    fs.utimesSync(newer, new Date(5000), new Date(5000));

    const resolvedDemo = await resolveMatchDemoPath(dedicatedDir, null);
    expect(resolvedDemo).toBe(newer);

    // Also resolves spring-dedicated's native `demos-server/` relative path
    const dedServerDir = makeTempDir('wr-ded-server-');
    const demosServerDir = path.join(dedServerDir, 'demos-server');
    fs.mkdirSync(demosServerDir, { recursive: true });
    const serverDemoFile = path.join(demosServerDir, '2026-12-20_live.sdfz');
    fs.writeFileSync(serverDemoFile, 'SERVER-SDFZ');
    expect(
      await resolveMatchDemoPath(dedServerDir, 'demos-server/2026-12-20_live.sdfz'),
    ).toBe(serverDemoFile);
    expect(await resolveMatchDemoPath(dedServerDir, null)).toBe(serverDemoFile);

    // Rejects non-demo paths / non-.sdfz files even if passed as demoName
    fs.writeFileSync(path.join(dedServerDir, 'script.txt'), 'secret');
    fs.writeFileSync(path.join(demosServerDir, 'notes.txt'), 'not a demo');
    expect(await resolveMatchDemoPath(dedServerDir, 'script.txt')).toBe(serverDemoFile);
    expect(await resolveMatchDemoPath(dedServerDir, 'demos-server/notes.txt')).toBe(
      serverDemoFile,
    );

    const summary = await session.finalize({
      finalStatus: 'STOPPED',
      detailOrError: 'Stopped early',
      demoPath: resolvedDemo,
      infologPath: null,
    });
    expect(summary).toBeNull();

    const detail = await archiveService.getMatchDetail(matchId!);
    expect(detail?.meta.hasReplay).toBe(true);
    expect(detail?.meta.outcome.status).toBe('stopped');
  });

  it('rejects out-of-order lower gameFrame telemetry and deduplicates snapshots with different nested key order', async () => {
    const archiveDir = makeTempDir('wr-archive-telemetry-order-');
    const archiveService = new MatchArchiveService({ archiveDir });
    const originalSaveTelemetry = archiveService.saveTelemetry.bind(archiveService);
    let saveTelemetryCalls = 0;
    archiveService.saveTelemetry = async (id: string, snap: MatchTelemetrySnapshot) => {
      saveTelemetryCalls += 1;
      return originalSaveTelemetry(id, snap);
    };

    const session = new MatchReportingSession({
      archiveService,
      metadata: {
        roomId: 'room-order',
        roomMode: 'custom',
        gameMode: 'td',
        mapName: 'Red Comet Remake 1.8',
        engineVersion: '2026.09.03',
        gameType: 'BAR',
        players: [],
      },
    });

    const matchId = await session.start();
    expect(matchId).toBeTruthy();

    // 1. Client 0 sends frame 9000 with nested objects in order A -> B
    const snap9000Client0 =
      'WR_TELEMETRY:' +
      JSON.stringify({
        gameFrame: 9000,
        waveReached: 9,
        livesRemaining: 14,
        waves: [
          {
            wave: 9,
            leakedByDef: { armflea: 2, armfav: 1 },
          },
        ],
        towers: {
          zzz_td_pulsar: {
            built: 3,
            sold: 0,
            maxRank: 2,
            totalKills: 20,
            totalDamage: 5000,
            totalMetalInvested: 1200,
          },
          zzz_td_llt: {
            built: 5,
            sold: 1,
            maxRank: 1,
            totalKills: 30,
            totalDamage: 2000,
            totalMetalInvested: 500,
          },
        },
        extra: { alpha: 1, beta: { x: 10, y: 20 } },
      });

    // 2. Client 1 sends equivalent frame 9000 telemetry with reversed nested key order
    const snap9000Client1 =
      'WR_TELEMETRY:' +
      JSON.stringify({
        extra: { beta: { y: 20, x: 10 }, alpha: 1 },
        towers: {
          zzz_td_llt: {
            totalMetalInvested: 500,
            totalDamage: 2000,
            totalKills: 30,
            maxRank: 1,
            sold: 1,
            built: 5,
          },
          zzz_td_pulsar: {
            totalMetalInvested: 1200,
            totalDamage: 5000,
            totalKills: 20,
            maxRank: 2,
            sold: 0,
            built: 3,
          },
        },
        waves: [
          {
            leakedByDef: { armfav: 1, armflea: 2 },
            wave: 9,
          },
        ],
        livesRemaining: 14,
        waveReached: 9,
        gameFrame: 9000,
      });

    // 3. Lagging Client 1 sends stale frame 6000
    const snap6000Stale =
      'WR_TELEMETRY:' +
      JSON.stringify({
        gameFrame: 6000,
        waveReached: 6,
        livesRemaining: 19,
      });

    expect(session.handleLuaMsg(0, snap9000Client0)).toEqual({
      kind: 'telemetry',
      accepted: true,
    });
    expect(session.handleLuaMsg(1, snap9000Client1)).toEqual({
      kind: 'telemetry',
      accepted: false,
    });
    expect(session.handleLuaMsg(1, snap6000Stale)).toEqual({
      kind: 'telemetry',
      accepted: false,
    });

    await session.flushPendingWrites();
    expect(saveTelemetryCalls).toBe(1);

    const detail = await archiveService.getMatchDetail(matchId!);
    expect(detail?.telemetry?.gameFrame).toBe(9000);
    expect(detail?.telemetry?.waveReached).toBe(9);
    expect(detail?.telemetry?.livesRemaining).toBe(14);

    await session.finalize({ finalStatus: 'STOPPED' });
  });

  it.each([
    { style: 'coop', teams: [0], result: 'victory', label: 'Co-op · Victory' },
    { style: 'coop', teams: [1], result: 'defeat', label: 'Co-op · Defeat' },
    { style: 'versus', teams: [1], result: 'victory', label: 'Versus · Team 2 wins' },
    { style: 'versus', teams: [], result: 'draw', label: 'Versus · Draw' },
  ])('uses engine winners for Reverse TD $style $result', async ({ style, teams, result, label }) => {
    const archiveService = new MatchArchiveService({ archiveDir: makeTempDir('wr-rtd-') });
    const session = new MatchReportingSession({
      archiveService,
      metadata: {
        roomId: 'rtd', roomMode: 'custom', gameMode: 'rtd', modOptions: { rtd_style: style },
        mapName: 'Full Metal Plate 1.7', engineVersion: 'test', gameType: 'Reverse Tower Defense rtd-v1',
        players: [],
      },
    });
    const id = await session.start();
    session.markLive();
    for (const gameMode of ['rtd', 'standard']) {
      const wire = 'WR_TELEMETRY:' + JSON.stringify({ gameMode, winner: 0, outcome: 'victory' });
      expect(session.handleLuaMsg(0, wire)).toEqual({ kind: 'telemetry', accepted: false });
    }
    session.recordGameOver(teams);
    const summary = await session.finalize({ finalStatus: 'STOPPED' });
    const detail = await archiveService.getMatchDetail(id!);
    expect(detail?.meta.outcome.result).toBe(result);
    expect(detail?.meta.outcome.winner).toBe(teams[0]);
    expect(summary?.outcomeSummary).toContain(`Reverse TD ${label}`);
  });

  it.each(['victory', 'draw'])('archives individual TD Versus results on %s', async (outcome) => {
    const archiveService = new MatchArchiveService({ archiveDir: makeTempDir('wr-versus-') });
    const session = new MatchReportingSession({
      archiveService,
      metadata: {
        roomId: 'versus', roomMode: 'custom', gameMode: 'td',
        mapName: 'Full Metal Plate 1.7', engineVersion: 'test', gameType: 'BAR',
        players: [
          { name: 'Alice', teamId: 0, allyTeamId: 0, isSpectator: false },
          ...Array.from({ length: 14 }, (_, i) => ({
            name: `Player ${i+2}`, teamId: i+1, allyTeamId: 0, isSpectator: false,
          })),
          { name: 'Bob', teamId: 15, allyTeamId: 0, isSpectator: false },
        ],
      },
    });
    const id = await session.start();
    session.markLive();
    const draw = outcome === 'draw';
    session.handleLuaMsg(0, 'WR_TELEMETRY:' + JSON.stringify({
      gameMode: 'td', variant: 'versus', sabotage: true, outcome,
      waveReached: 9, livesRemaining: draw ? 0 : 2,
      winnerLane: draw ? 0 : 16, winner: draw ? null : 'Bob',
      laneResults: [
        { lane: 1, team: 0, playerName: 'Alice', placement: draw ? 1 : 2, eliminatedFrame: 700, sabotageSpent: 60 },
        ...Array.from({ length: 14 }, (_, i) => ({ lane: i+2, team: i+1, placement: i+3 })),
        { lane: 16, team: 15, playerName: 'Bob', placement: 1, lives: draw ? 0 : 2 },
        { lane: 17, team: 16 }, { lane: 1, team: 0 },
      ],
    }));
    session.recordGameOver(draw ? [] : [0]);
    const summary = await session.finalize({ finalStatus: 'STOPPED' });
    const detail = await archiveService.getMatchDetail(id!);
    expect(detail?.meta.outcome.result).toBe(outcome);
    expect(detail?.telemetry?.laneResults).toHaveLength(16);
    expect(detail?.telemetry?.winnerLane).toBe(draw ? 0 : 16);
    expect(detail?.telemetry?.laneResults?.[15]).toMatchObject({ lane: 16, playerName: 'Bob' });
    expect(detail?.telemetry?.laneResults?.[0]).toMatchObject({ eliminatedFrame: 700, sabotageSpent: 60 });
    expect(summary?.outcomeSummary).toContain(draw ? 'Draw' : 'Bob wins');
    const analytics = await archiveService.getAnalyticsSummary({ mode: 'td' });
    expect(analytics.matchCount).toBe(1);
    expect(analytics.td?.avgWaveReached).toBeNull();
  });

  it.each([
    { teams: [0], winner: 0, result: 'victory', label: 'Victory' },
    { teams: [1], winner: 1, result: 'defeat', label: 'Defeat' },
    { teams: [0], winner: undefined, result: 'victory', label: 'Victory' },
    { teams: [1], winner: 0, result: 'defeat', label: 'Defeat' },
    { teams: [], winner: 0, result: 'victory', label: 'Victory' },
    { teams: [], winner: null, result: 'draw', label: 'Draw' },
  ])('reports Hell Raptors from the allied side for $teams and winner $winner', async ({ teams, winner, result, label }) => {
    const archiveDir = makeTempDir('wr-archive-siege-');
    const archiveService = new MatchArchiveService({ archiveDir });
    const metrics = new UserMetricsService(':memory:', archiveDir);
    const session = new MatchReportingSession({
      archiveService,
      metrics,
      metadata: {
        roomId: 'siege', roomMode: 'custom', gameMode: 'siege',
        mapName: 'Field', engineVersion: '2026.09.03', gameType: 'Hell Raptors siege-v1',
        players: [{ name: 'Alice', teamId: 0, allyTeamId: 0, isSpectator: false }],
      },
    });
    const id = await session.start();
    session.markLive();
    const extra = { siege: { waves: 7, anger: 100, queensKilled: 2, bonus: 25 } };
    if (winner !== undefined) {
      session.handleLuaMsg(0, 'WR_TELEMETRY:' + JSON.stringify({ gameMode: 'siege', winner, extra }));
    }
    session.recordGameOver(teams);
    const summary = await session.finalize({ finalStatus: 'STOPPED' });
    const detail = await archiveService.getMatchDetail(id!);
    const row = metrics.db.prepare('SELECT CAST(winner AS INTEGER) AS winner, outcome_result AS result FROM matches').get();
    metrics.close();
    const expected = { result, winner: teams[0] ?? winner };
    expect(detail?.meta.outcome).toMatchObject(expected);
    expect(row).toMatchObject(expected);
    if (winner !== undefined) {
      expect(detail?.telemetry).toMatchObject({ gameMode: 'siege', winner, extra });
    }
    expect(summary?.outcomeSummary).toMatch(new RegExp('^' + label));
  });

  it('does not misclassify standard match as draw when SERVER_GAMEOVER has empty winningAllyTeams but telemetry.winner is set', async () => {
    const runStandardCase = async (opts: {
      gameMode?: 'standard' | 'moba';
      telemetryWinner?: number | string | null;
      sendTelemetry?: boolean;
      winningAllyTeams?: number[];
    }) => {
      const archiveDir = makeTempDir('wr-archive-outcome-');
      const archiveService = new MatchArchiveService({ archiveDir });
      let fakeNow = Date.parse('2026-12-20T19:00:00.000Z');

      const session = new MatchReportingSession({
        archiveService,
        nowMs: () => fakeNow,
        metadata: {
          roomId: 'room-outcome',
          roomMode: 'custom',
          gameMode: opts.gameMode ?? 'standard',
          mapName: 'Supreme Isthmus v2.1',
          engineVersion: '2026.09.03',
          gameType: 'Beyond All Reason test',
          players: [
            { name: 'Alice', teamId: 0, allyTeamId: 0, isSpectator: false },
            { name: 'Bob', teamId: 1, allyTeamId: 1, isSpectator: false },
          ],
        },
      });

      const matchId = await session.start();
      session.markLive();
      fakeNow += 300_000; // 05:00

      if (opts.sendTelemetry !== false) {
        session.handleLuaMsg(
          0,
          'WR_TELEMETRY:' +
            JSON.stringify({
              gameMode: opts.gameMode ?? 'standard',
              gameFrame: 9000,
              durationSec: 300,
              ...(opts.telemetryWinner !== undefined
                ? { winner: opts.telemetryWinner }
                : {}),
              teamCount: 2,
            }),
        );
      }

      session.recordGameOver(opts.winningAllyTeams ?? []);
      const summary = await session.finalize({
        finalStatus: 'STOPPED',
        detailOrError: 'Match ended cleanly',
      });
      const detail = await archiveService.getMatchDetail(matchId!);
      return { summary, detail };
    };

    // AllyTeam 1 won (telemetry.winner = 1, SERVER_GAMEOVER winningAllyTeams = [])
    const win1 = await runStandardCase({ telemetryWinner: 1, winningAllyTeams: [] });
    expect(win1.detail?.meta.outcome.status).toBe('completed');
    expect(win1.detail?.meta.outcome.winner).toBe(1);
    expect(win1.detail?.meta.outcome.winningAllyTeams).toEqual([1]);
    expect(win1.detail?.meta.outcome.result).toBe('unknown');
    expect(win1.summary?.outcomeSummary).toBe('Team 2 Victory (05:00)');

    // AllyTeam 0 won (telemetry.winner = 0, SERVER_GAMEOVER winningAllyTeams = [])
    const win0 = await runStandardCase({ telemetryWinner: 0, winningAllyTeams: [] });
    expect(win0.detail?.meta.outcome.status).toBe('completed');
    expect(win0.detail?.meta.outcome.winner).toBe(0);
    expect(win0.detail?.meta.outcome.winningAllyTeams).toEqual([0]);
    expect(win0.detail?.meta.outcome.result).toBe('unknown');
    expect(win0.summary?.outcomeSummary).toBe('Team 1 Victory (05:00)');

    // String winner (e.g. "blue" in MOBA with empty SERVER_GAMEOVER winningAllyTeams)
    const winBlue = await runStandardCase({
      gameMode: 'moba',
      telemetryWinner: 'blue',
      winningAllyTeams: [],
    });
    expect(winBlue.detail?.meta.outcome.status).toBe('completed');
    expect(winBlue.detail?.meta.outcome.winner).toBe('blue');
    expect(winBlue.detail?.meta.outcome.winningAllyTeams).toBeUndefined();
    expect(winBlue.detail?.meta.outcome.result).toBe('unknown');
    expect(winBlue.summary?.outcomeSummary).toBe('Blue Victory (05:00)');

    // True draw: winner = null and winningAllyTeams = []
    const drawNull = await runStandardCase({ telemetryWinner: null, winningAllyTeams: [] });
    expect(drawNull.detail?.meta.outcome.status).toBe('completed');
    expect(drawNull.detail?.meta.outcome.winner).toBeNull();
    expect(drawNull.detail?.meta.outcome.winningAllyTeams).toBeUndefined();
    expect(drawNull.detail?.meta.outcome.result).toBe('draw');
    expect(drawNull.summary?.outcomeSummary).toBe('Draw (05:00)');

    // True draw: no telemetry / winner = undefined and winningAllyTeams = []
    const drawNoTelemetry = await runStandardCase({
      sendTelemetry: false,
      winningAllyTeams: [],
    });
    expect(drawNoTelemetry.detail?.meta.outcome.status).toBe('completed');
    expect(drawNoTelemetry.detail?.meta.outcome.winner).toBeUndefined();
    expect(drawNoTelemetry.detail?.meta.outcome.winningAllyTeams).toBeUndefined();
    expect(drawNoTelemetry.detail?.meta.outcome.result).toBe('draw');
    expect(drawNoTelemetry.summary?.outcomeSummary).toBe('Draw (05:00)');
  });

  it('keeps clientErrorCount at 0 when client report only contains benign BAR startup noise', async () => {
    const archiveDir = makeTempDir('wr-archive-benign-err-');
    const archiveService = new MatchArchiveService({ archiveDir });
    const session = new MatchReportingSession({
      archiveService,
      metadata: {
        roomId: 'room-benign',
        roomMode: 'custom',
        gameMode: 'standard',
        mapName: 'Red Comet Remake 1.8',
        engineVersion: '2026.09.03',
        gameType: 'BAR',
        players: [{ name: 'Alice', teamId: 0, allyTeamId: 0, isSpectator: false }],
      },
    });
    const matchId = await session.start();
    session.markLive();

    session.handleLuaMsg(
      0,
      'WR_REPORT:' +
        JSON.stringify({
          category: 'balance',
          note: 'checking custom unit balance',
          gameFrame: 1200,
          context: {
            gameFrame: 1200,
            recentErrors: [
              'Failed to load: unit_catalogue.lua  (no GetInfo() call)',
              'Failed to load: blueprints.lua  (no GetInfo() call)',
              'Error: [SetConfigInt] key "AdvSky" is deprecated',
            ],
          },
        }),
    );
    await session.flushPendingWrites();

    const detail = await archiveService.getMatchDetail(matchId!);
    expect(detail?.reports).toHaveLength(1);
    expect(detail?.reports[0].context?.recentErrors).toBeUndefined();
    expect(detail?.meta.clientErrorCount).toBe(0);

    await session.finalize({ finalStatus: 'STOPPED' });
  });
});

describe('MatchRunner live autohost reporting, telemetry & demo archiving', () => {
  it('enables ServerRecordDemos=1, captures live chat/GAME_LUAMSG, and archives demo/infolog before deleting workDir', async () => {
    const root = makeTempDir('wr-runner-archive-');
    const barDir = path.join(root, 'bar');
    const cacheDir = path.join(root, 'cache');
    const tempBaseDir = path.join(root, 'matches');
    const archiveDir = path.join(root, 'archive');
    const engineDir = path.join(barDir, 'engine', 'recoil_2026.09.03');

    fs.mkdirSync(path.join(barDir, 'maps'), { recursive: true });
    fs.mkdirSync(path.join(barDir, 'games'), { recursive: true });
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.mkdirSync(tempBaseDir, { recursive: true });
    fs.mkdirSync(engineDir, { recursive: true });
    fs.writeFileSync(path.join(barDir, 'maps', 'Red_Comet_Remake_1.8.sd7'), 'map');
    fs.writeFileSync(path.join(barDir, 'games', 'Beyond_All_Reason_test.sdz'), 'game');
    const stubPrDownloader = path.join(root, 'stub-pr-downloader.sh');
    fs.writeFileSync(stubPrDownloader, '#!/usr/bin/env sh\nexit 0\n', { mode: 0o755 });

    const springSettingsObservedPath = path.join(root, 'observed-settings.txt');
    const demosDirExistedPath = path.join(root, 'demos-existed.txt');
    const udpEchoPath = path.join(root, 'udp-echo.log');
    const stubDedicated = path.join(root, 'stub-dedicated.mjs');

    fs.writeFileSync(
      stubDedicated,
      [
        '#!/usr/bin/env node',
        "import dgram from 'node:dgram';",
        "import fs from 'node:fs';",
        "import path from 'node:path';",
        '',
        'const args = process.argv.slice(2);',
        "const isoIdx = args.indexOf('--isolation-dir');",
        'const isoDir = args[isoIdx + 1];',
        "const cfg = fs.readFileSync(path.join(isoDir, 'springsettings.cfg'), 'utf8');",
        `fs.writeFileSync(${JSON.stringify(springSettingsObservedPath)}, cfg);`,
        `fs.writeFileSync(${JSON.stringify(demosDirExistedPath)}, String(fs.existsSync(path.join(isoDir, 'demos'))));`,
        'const portMatch = cfg.match(/AutohostPort\\s*=\\s*(\\d+)/);',
        'const autohostPort = Number(portMatch[1]);',
        '',
        'const demoName = "20261220_stub_match.sdfz";',
        'fs.writeFileSync(path.join(isoDir, "demos", demoName), "STUB-SDFZ-DATA");',
        'fs.writeFileSync(path.join(isoDir, "infolog.txt"), "Dedicated started\\nGame finished\\n");',
        '',
        'function makePlayerJoined(playerNum, name) {',
        '  const nameBuf = Buffer.from(name + "\\0", "utf8");',
        '  const buf = Buffer.alloc(2 + nameBuf.length);',
        '  buf.writeUInt8(10, 0);',
        '  buf.writeUInt8(playerNum, 1);',
        '  nameBuf.copy(buf, 2);',
        '  return buf;',
        '}',
        'function makeStartPlaying(name) {',
        '  const nameBuf = Buffer.from(name + "\\0", "utf8");',
        '  const buf = Buffer.alloc(21 + nameBuf.length);',
        '  buf.writeUInt8(2, 0);',
        '  buf.writeUInt32LE(buf.length, 1);',
        '  nameBuf.copy(buf, 21);',
        '  return buf;',
        '}',
        'function makeChat(playerNum, text) {',
        '  const textBuf = Buffer.from(text + "\\0", "utf8");',
        '  const buf = Buffer.alloc(3 + textBuf.length);',
        '  buf.writeUInt8(13, 0);',
        '  buf.writeUInt8(playerNum, 1);',
        '  buf.writeUInt8(255, 2);',
        '  textBuf.copy(buf, 3);',
        '  return buf;',
        '}',
        'function makeLuaMsg(playerNum, data) {',
        '  const dataBuf = Buffer.from(data, "utf8");',
        '  const buf = Buffer.alloc(8 + dataBuf.length);',
        '  buf.writeUInt8(20, 0);',
        '  buf.writeUInt8(50, 1);',
        '  buf.writeUInt16LE(7 + dataBuf.length, 2);',
        '  buf.writeUInt8(playerNum, 4);',
        '  buf.writeUInt16LE(100, 5);',
        '  buf.writeUInt8(0, 7);',
        '  dataBuf.copy(buf, 8);',
        '  return buf;',
        '}',
        '',
        "const sock = dgram.createSocket('udp4');",
        "sock.on('message', (msg) => {",
        `  fs.appendFileSync(${JSON.stringify(udpEchoPath)}, msg.toString('utf8') + '\\n');`,
        '});',
        'sock.bind(0, "127.0.0.1", () => {',
        '  sock.send(Buffer.from([0]), autohostPort, "127.0.0.1");',
        '  setTimeout(() => sock.send(makePlayerJoined(0, "Alice"), autohostPort, "127.0.0.1"), 20);',
        '  setTimeout(() => sock.send(makeStartPlaying(demoName), autohostPort, "127.0.0.1"), 40);',
        '  console.log("[GameServer] Desync detected.");',
        '  console.log("[GameServer] Sync error for Alice in frame 15618");',
        '  console.log("[GameServer] Sync error for Alice in frame 16019");',
        '  setTimeout(() => sock.send(makeChat(0, "!bug pathing issue"), autohostPort, "127.0.0.1"), 60);',
        '  setTimeout(() => sock.send(makeLuaMsg(0, \'WR_REPORT:{"category":"balance","note":"boss too fast","gameFrame":1800}\'), autohostPort, "127.0.0.1"), 80);',
        '  setTimeout(() => sock.send(makeLuaMsg(0, \'WR_TELEMETRY:{"gameFrame":1800,"waveReached":7,"livesRemaining":15}\'), autohostPort, "127.0.0.1"), 100);',
        '  setTimeout(() => sock.send(Buffer.from([3, 0, 4, 0]), autohostPort, "127.0.0.1"), 140);',
        '  setTimeout(() => {',
        '    sock.send(Buffer.from([1]), autohostPort, "127.0.0.1", () => {',
        '      setTimeout(() => process.exit(0), 30);',
        '    });',
        '  }, 190);',
        '});',
      ].join('\n'),
      { mode: 0o755 },
    );

    const archiveService = new MatchArchiveService({ archiveDir });
    const metrics = new UserMetricsService(':memory:', archiveDir);
    const runner = new MatchRunner({
      metrics,
      barDataDir: barDir,
      assetCacheDir: cacheDir,
      engineDir,
      prDownloaderBin: stubPrDownloader,
      dedicatedBin: stubDedicated,
      tempBaseDir,
      startupTimeoutMs: 5000,
      stopGraceMs: 1000,
      matchArchiveService: archiveService,
    });

    const archivedSummaries: LastCompletedMatchSummary[] = [];
    const stoppedPromise = new Promise<void>((resolve) => {
      runner.on('state', (ev) => {
        if (ev.status === 'STOPPED' || ev.status === 'ERROR') {
          resolve();
        }
      });
    });

    await runner.start({
      roomId: 'room-e2e',
      mode: 'custom',
      engineVersion: '2026.09.03',
      mapName: 'Red Comet Remake 1.8',
      gameType: 'Beyond All Reason test',
      customScriptInput: {
        mapName: 'Red Comet Remake 1.8',
        gameType: 'Beyond All Reason test',
        startPosType: 2,
        players: [
          {
            playerNum: 0,
            name: 'Alice',
            password: 'super-secret-password',
            spectator: false,
            teamId: 0,
          },
        ],
        teams: [
          {
            teamId: 0,
            allyTeamId: 0,
            teamLeader: 0,
            rgbColor: [0.1, 0.5, 0.9],
            side: 'Armada',
            handicap: 0,
          },
        ],
        allyTeams: [
          { allyTeamId: 0, startBox: { left: 0, top: 0, right: 0.4, bottom: 1 } },
          { allyTeamId: 1, startBox: { left: 0.6, top: 0, right: 1, bottom: 1 } },
        ],
        ais: [],
        modOptions: { td_difficulty: 'hard' },
      },
      customHumanPlayerNums: [0],
      archiveMetadata: {
        roomId: 'room-e2e',
        roomMode: 'custom',
        gameMode: 'td',
        mapName: 'Red Comet Remake 1.8',
        engineVersion: '2026.09.03',
        gameType: 'Beyond All Reason test',
        gitSha: 'deadbeef',
        players: [
          { name: 'Alice', teamId: 0, allyTeamId: 0, isSpectator: false, isAi: false },
        ],
        modOptions: { td_difficulty: 'hard' },
      },
      onMatchArchived: (summary) => {
        archivedSummaries.push(summary);
      },
    });

    await stoppedPromise;

    // Verify ServerRecordDemos = 1 and demos/ existed
    const settings = fs.readFileSync(springSettingsObservedPath, 'utf8');
    expect(settings).toContain('ServerRecordDemos = 1');
    expect(fs.readFileSync(demosDirExistedPath, 'utf8')).toBe('true');

    // Verify UDP confirmation messages were sent back
    const udpEcho = fs.readFileSync(udpEchoPath, 'utf8');
    expect(udpEcho).toContain('Logged #1 [bug] at ');
    expect(udpEcho).toContain('Logged #2 [balance] at 01:00');
    expect(udpEcho).toContain('— replay & context saved');

    // Verify workDir was cleaned up
    expect(runner.getWorkDir()).toBeNull();

    // Verify archive + summary (may emit early on SERVER_GAMEOVER and refresh on SERVER_QUIT)
    expect(archivedSummaries.length).toBeGreaterThanOrEqual(1);
    const uniqueMatchIds = new Set(archivedSummaries.map((s) => s.matchId));
    expect(uniqueMatchIds.size).toBe(1);
    const summary = archivedSummaries[archivedSummaries.length - 1];
    expect(summary.roomId).toBe('room-e2e');
    expect(summary.gameMode).toBe('td');
    expect(summary.maxWave).toBe(7);
    expect(metrics.db.prepare('SELECT * FROM participation').all()).toMatchObject([
      { match_id: summary.matchId, actually_joined: 1, td_wave_reached: 7, result: 'win' },
    ]);
    expect(metrics.db.prepare('SELECT * FROM player_events').all()).toHaveLength(2);
    metrics.close();
    expect(summary.reports).toHaveLength(2);

    const detail = await archiveService.getMatchDetail(summary.matchId);
    expect(detail).not.toBeNull();
    expect(detail!.meta.hasReplay).toBe(true);
    expect(detail!.meta.hasInfolog).toBe(true);
    expect(detail!.meta.serverDesync).toEqual({ firstFrame: 15618 });
    expect(detail!.meta.hasScript).toBe(true);
    expect(detail!.meta.hasTelemetry).toBe(true);
    expect(detail!.meta.outcome.status).toBe('completed');
    expect(detail!.meta.outcome.winningAllyTeams).toEqual([0]);
    expect(detail!.reports.map((r) => r.category)).toEqual(['bug', 'balance']);

    const replayPath = await archiveService.getMatchFilePath(summary.matchId, 'replay');
    const replayBytes = fs.readFileSync(replayPath!, 'utf8');
    expect(replayBytes).toBe('STUB-SDFZ-DATA');

    const logPath = await archiveService.getMatchFilePath(summary.matchId, 'log');
    const infologText = fs.readFileSync(logPath!, 'utf8');
    expect(infologText).toContain('Dedicated started');

    const scriptPath = await archiveService.getMatchFilePath(summary.matchId, 'script');
    const sanitizedScript = fs.readFileSync(scriptPath!, 'utf8');
    expect(sanitizedScript).not.toContain('super-secret-password');
    expect(sanitizedScript).toContain('Password=[REDACTED]');
  });
});

describe('RoomManager & ServerApp archive wiring', () => {
  it('publishes lastCompletedMatch on RoomState and annotates report notes', () => {
    const rm = new RoomManager();
    const { roomId } = rm.createCustomRoom({
      passcode: 'test-pass',
      hostName: 'HostPlayer',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test',
      mapName: 'Red Comet Remake 1.8',
    });

    expect(rm.getRoomState(roomId).lastCompletedMatch).toBeUndefined();

    const summary: LastCompletedMatchSummary = {
      matchId: '20261220-120000-td-abc123',
      roomId,
      gameMode: 'td',
      mapName: 'Red Comet Remake 1.8',
      durationSec: 420,
      endedAt: '2026-12-20T12:07:00.000Z',
      interviewExpiresAt: '2026-12-20T12:22:00.000Z',
      outcomeSummary: 'Wave 14 — Defeat',
      builtTowers: ['zzz_td_pulsar'],
      maxWave: 14,
      reports: [
        {
          reportId: 'r-1',
          reportSeq: 1,
          category: 'balance',
          note: '',
          playerName: 'HostPlayer',
          approxGameSec: 300,
        },
      ],
    };

    const updated = rm.setLastCompletedMatch(roomId, summary);
    expect(updated).not.toBeNull();
    expect(updated!.lastCompletedMatch).toEqual(summary);

    const annotated = rm.updateCompletedMatchReportNote(
      roomId,
      summary.matchId,
      'r-1',
      'Wave 14 armored needs nerf',
    );
    expect(annotated).not.toBeNull();
    expect(annotated!.lastCompletedMatch?.reports[0].postGameNote).toBe(
      'Wave 14 armored needs nerf',
    );

    // Re-publishing the same matchId (e.g. final server shutdown after early GAME_OVER)
    // preserves already-submitted postGameNote annotations.
    const refreshed = rm.setLastCompletedMatch(roomId, {
      ...summary,
      endedAt: '2026-12-20T12:12:00.000Z',
      interviewExpiresAt: '2026-12-20T12:27:00.000Z',
    });
    expect(refreshed?.lastCompletedMatch?.reports[0].postGameNote).toBe(
      'Wave 14 armored needs nerf',
    );
    expect(refreshed?.lastCompletedMatch?.interviewExpiresAt).toBe(
      '2026-12-20T12:27:00.000Z',
    );

    // Mismatched matchId or roomId returns null
    expect(
      rm.updateCompletedMatchReportNote(roomId, 'other-match', 'r-1', 'x'),
    ).toBeNull();
    expect(
      rm.setLastCompletedMatch(roomId, { ...summary, roomId: 'other-room' }),
    ).toBeNull();
  });

  it('publishes post-game feedback immediately on GAME_OVER / terminal telemetry while AFK players remain in-game', async () => {
    const archiveDir = makeTempDir('wr-early-gameover-');
    const archiveService = new MatchArchiveService({ archiveDir });
    let fakeNow = Date.parse('2026-12-20T18:00:00.000Z');

    const session = new MatchReportingSession({
      archiveService,
      metadata: {
        roomId: 'room-afk',
        roomMode: 'custom',
        gameMode: 'td',
        mapName: 'Full Metal Plate 1.7',
        engineVersion: '2026.09.03',
        gameType: 'Tower Defense td-v1',
        players: [
          { name: 'Alex', isSpectator: false, teamId: 0, allyTeamId: 0, isAi: false },
          { name: 'AfkFriend', isSpectator: false, teamId: 0, allyTeamId: 0, isAi: false },
        ],
      },
      nowMs: () => fakeNow,
    });

    await session.start('[GAME]{Mapname=Full Metal Plate 1.7;}');
    session.markLive('demo.sdfz');

    // Simulate 10 minutes of play, then mid-game report + terminal TD defeat telemetry
    fakeNow += 600_000;
    const chatRes = session.handlePlayerChat(0, '!balance wave 24 feels rough');
    expect(chatRes.accepted).toBe(true);

    const telRes = session.handleLuaMsg(
      0,
      'WR_TELEMETRY:' +
        JSON.stringify({
          gameMode: 'td',
          gameFrame: 18000,
          durationSec: 600,
          outcome: 'defeat',
          waveReached: 24,
          livesRemaining: 0,
          towers: {
            zzz_td_twr_anni: {
              built: 3,
              sold: 0,
              maxRank: 4,
              totalKills: 30,
              totalDamage: 500000,
              totalMetalInvested: 4650,
            },
          },
        }),
    );
    expect(telRes.kind).toBe('telemetry');
    expect(telRes.accepted).toBe(true);
    expect(telRes.isTerminalOutcome).toBe(true);

    // Publish immediately (while AFK player is still connected and server hasn't exited)
    const earlySummary = await session.publishGameOverSummary();
    expect(earlySummary).not.toBeNull();
    expect(earlySummary!.outcomeSummary).toBe('Wave 24 — Defeat');
    expect(earlySummary!.durationSec).toBe(600);
    expect(earlySummary!.builtTowers).toEqual(['zzz_td_twr_anni']);
    expect(earlySummary!.maxWave).toBe(24);
    expect(earlySummary!.reports).toHaveLength(1);

    // Archive metadata already has endedAt so interview API accepts submissions right away
    const midDetail = await archiveService.getMatchDetail(earlySummary!.matchId);
    expect(midDetail?.meta.endedAt).toBe('2026-12-20T18:10:00.000Z');
    expect(midDetail?.meta.outcome.status).toBe('completed');

    // Player submits feedback while AFK player is still sitting in BAR
    await archiveService.upsertInterview(earlySummary!.matchId, {
      matchId: earlySummary!.matchId,
      playerName: 'Alex',
      submittedAt: new Date(fakeNow + 15_000).toISOString(),
      funRating: 5,
      difficulty: 'just_right',
      freeText: 'Submitted while AfkFriend was still on end screen',
    });

    // 5 minutes later, AfkFriend finally leaves and spring-dedicated exits
    fakeNow += 300_000;
    session.recordGameOver([1]);
    const finalSummary = await session.finalize({
      finalStatus: 'STOPPED',
      detailOrError: 'Match ended cleanly',
    });
    expect(finalSummary).not.toBeNull();
    expect(finalSummary!.matchId).toBe(earlySummary!.matchId);
    // Duration stays at actual game-over (600s), not inflated to 900s by AFK idle time
    expect(finalSummary!.durationSec).toBe(600);
    // Interview window refreshes cleanly for late leavers
    expect(Date.parse(finalSummary!.interviewExpiresAt)).toBeGreaterThan(
      Date.parse(earlySummary!.interviewExpiresAt),
    );

    // Early interview submission is preserved after finalization
    const finalDetail = await archiveService.getMatchDetail(earlySummary!.matchId);
    expect(finalDetail?.meta.interviewCount).toBe(1);
    expect(finalDetail?.meta.avgFunRating).toBe(5);
    expect(finalDetail?.interviews).toHaveLength(1);
    expect(finalDetail?.interviews[0].freeText).toBe(
      'Submitted while AfkFriend was still on end screen',
    );
  });

  it('triggers onMatchArchived early from MatchRunner when SERVER_GAMEOVER fires before SERVER_QUIT', async () => {
    const archiveDir = makeTempDir('wr-runner-early-');
    const archiveService = new MatchArchiveService({ archiveDir });
    const published: LastCompletedMatchSummary[] = [];

    const runner = new MatchRunner({
      barDataDir: makeTempDir('wr-bar-'),
      engineDir: makeTempDir('wr-eng-'),
    });
    const session = new MatchReportingSession({
      archiveService,
      metadata: {
        roomId: 'room-runner-afk',
        roomMode: 'custom',
        gameMode: 'td',
        mapName: 'Full Metal Plate 1.7',
        engineVersion: '2026.09.03',
        gameType: 'Tower Defense td-v1',
        players: [{ name: 'Alex', isSpectator: false, teamId: 0, allyTeamId: 0, isAi: false }],
      },
    });
    await session.start('[GAME]{Mapname=Full Metal Plate 1.7;}');
    session.markLive();

    // Inject active session + callback + connected human (simulating AFK player still in-game)
    const anyRunner = runner as unknown as {
      reportingSession: MatchReportingSession | null;
      onMatchArchived: ((summary: LastCompletedMatchSummary) => void) | null;
      customHumanPlayerNums: Set<number>;
      playerStates: Map<number, string>;
      handleAutohostEvent: (ev: unknown) => void;
    };
    anyRunner.reportingSession = session;
    anyRunner.onMatchArchived = (summary) => {
      published.push(summary);
    };
    anyRunner.customHumanPlayerNums.add(0);
    anyRunner.playerStates.set(0, 'connected');

    anyRunner.handleAutohostEvent({
      type: 'SERVER_GAMEOVER',
      playerNum: 255,
      winningAllyTeams: [1],
    });

    // Wait briefly for async publishGameOverSummary()
    for (let i = 0; i < 40 && published.length === 0; i++) {
      await new Promise((r) => setTimeout(r, 15));
    }

    expect(published).toHaveLength(1);
    expect(published[0].roomId).toBe('room-runner-afk');
    expect(published[0].matchId).toBe(session.getMatchId());
  });

  it('exposes matchArchiveService on createServerApp with custom archiveDir and /cache parent resolution', async () => {
    const archiveDir = makeTempDir('wr-server-archive-');
    const cacheDir = makeTempDir('wr-server-cache-');
    const app = createServerApp({
      hostSecret: 'secret-token',
      assetCacheDir: cacheDir,
      archiveDir,
      archiveMaxBytes: 50 * 1024 * 1024,
    });
    try {
      expect(app.matchArchiveService).toBeInstanceOf(MatchArchiveService);
      expect(app.matchArchiveService.archiveDir).toBe(path.resolve(archiveDir));
      expect(app.matchArchiveService.maxBytes).toBe(50 * 1024 * 1024);
    } finally {
      await app.close();
    }

    const dockerLikeRoot = makeTempDir('wr-docker-data-');
    const dockerLikeCache = path.join(dockerLikeRoot, 'cache');
    fs.mkdirSync(dockerLikeCache, { recursive: true });
    const prevArchiveEnv = process.env.WITHIN_REASON_ARCHIVE_DIR;
    delete process.env.WITHIN_REASON_ARCHIVE_DIR;
    const app2 = createServerApp({
      hostSecret: 'secret-token-2',
      assetCacheDir: dockerLikeCache,
    });
    try {
      expect(app2.matchArchiveService.archiveDir).toBe(
        path.join(dockerLikeRoot, 'match-archive'),
      );
    } finally {
      if (prevArchiveEnv !== undefined) {
        process.env.WITHIN_REASON_ARCHIVE_DIR = prevArchiveEnv;
      }
      await app2.close();
    }
  });
});
