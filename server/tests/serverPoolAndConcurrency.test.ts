import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import type {
  MatchStatus,
  MatchTelemetry,
  RoomState,
} from '@within-reason/shared';

import type { MatchControllerContext } from '../src/index.js';
import {
  createMatchRunnerController,
  type CustomMatchControllerContextExtension,
  MatchCancelledError,
  MatchRunner,
} from '../src/orchestrator/matchRunner.js';
import {
  parseMultiLobbyConfig,
  ServerPool,
} from '../src/orchestrator/serverPool.js';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return code !== 'ESRCH';
  }
}

function makeRoomState(roomId: string, hostPort: number | null = null): RoomState {
  return {
    roomId,
    title: `Room ${roomId}`,
    mode: 'resume',
    createdAt: new Date().toISOString(),
    hasPasscode: false,
    activeHostPort: hostPort,
    replay: {
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-28000',
      mapName: 'Test Map v1',
      gameId: '00000000000000000000000000000000',
      unixTime: 1700000000,
      startPosType: 2,
      totalFrames: 1000,
      durationSeconds: 33,
      headerGameTimeSec: 33,
      wallclockTimeSec: 33,
      maxPlayerNumSeen: 1,
      players: [],
      teams: [],
      allyTeams: [],
    },
    targetFrame: 100,
    maxAIsPerWorker: 4,
    slots: [],
    members: [],
    matchStatus: 'IDLE',
  };
}

function createStubEnv(
  prefix: string,
  options: { seedDefaultAssets?: boolean } = {},
): {
  stubRoot: string;
  tempBaseDir: string;
  barDir: string;
  engineDir: string;
  assetCacheDir: string;
  widgetPath: string;
} {
  const stubRoot = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const tempBaseDir = path.join(stubRoot, 'matches');
  const barDir = path.join(stubRoot, 'bar');
  const engineDir = path.join(barDir, 'engine', 'recoil_2026.09.03');
  const assetCacheDir = path.join(stubRoot, 'asset-cache');
  const widgetPath = path.join(stubRoot, 'within_reason_ai_worker.lua');

  fs.mkdirSync(tempBaseDir, { recursive: true });
  fs.mkdirSync(engineDir, { recursive: true });
  fs.mkdirSync(assetCacheDir, { recursive: true });
  fs.writeFileSync(widgetPath, '-- stub widget\n', 'utf8');

  if (options.seedDefaultAssets) {
    fs.mkdirSync(path.join(barDir, 'maps'), { recursive: true });
    fs.mkdirSync(path.join(barDir, 'games'), { recursive: true });
    fs.writeFileSync(path.join(barDir, 'maps', 'Test Map v1.sd7'), 'stub-map');
    fs.writeFileSync(
      path.join(barDir, 'games', 'Beyond All Reason test-28000.sd7'),
      'stub-game',
    );
  }

  cleanups.push(() => {
    fs.rmSync(stubRoot, { recursive: true, force: true });
  });

  return {
    stubRoot,
    tempBaseDir,
    barDir,
    engineDir,
    assetCacheDir,
    widgetPath,
  };
}

function writeExecutableScript(filePath: string, lines: string[]): string {
  fs.writeFileSync(filePath, `${lines.join('\n')}\n`, { mode: 0o755 });
  return filePath;
}

describe('parseMultiLobbyConfig', () => {
  it('returns safe single-server defaults when env vars are absent', () => {
    const cfg = parseMultiLobbyConfig({});
    expect(cfg).toEqual({
      basePort: 8452,
      maxGameServers: 1,
      lobbyIdleTimeoutMinutes: 15,
      hostDisconnectGraceSeconds: 60,
    });
  });

  it('parses valid multi-server env vars and applies explicit overrides', () => {
    const cfg = parseMultiLobbyConfig({
      BAR_HOST_PORT: '8452',
      WITHIN_REASON_MAX_GAME_SERVERS: '5',
      WITHIN_REASON_LOBBY_IDLE_TIMEOUT_MINUTES: '20',
      WITHIN_REASON_HOST_DISCONNECT_GRACE_SECONDS: '90',
    });
    expect(cfg).toEqual({
      basePort: 8452,
      maxGameServers: 5,
      lobbyIdleTimeoutMinutes: 20,
      hostDisconnectGraceSeconds: 90,
    });

    const overridden = parseMultiLobbyConfig(
      {
        BAR_HOST_PORT: '8452',
        WITHIN_REASON_MAX_GAME_SERVERS: '2',
      },
      { maxGameServers: 4, hostDisconnectGraceSeconds: 45 },
    );
    expect(overridden).toEqual({
      basePort: 8452,
      maxGameServers: 4,
      lobbyIdleTimeoutMinutes: 15,
      hostDisconnectGraceSeconds: 45,
    });
  });

  it('throws descriptive errors for invalid, non-positive, non-integer, or out-of-range values', () => {
    expect(() =>
      parseMultiLobbyConfig({ WITHIN_REASON_MAX_GAME_SERVERS: '0' }),
    ).toThrow(/WITHIN_REASON_MAX_GAME_SERVERS|maxGameServers/i);
    expect(() =>
      parseMultiLobbyConfig({ WITHIN_REASON_MAX_GAME_SERVERS: '-1' }),
    ).toThrow(/WITHIN_REASON_MAX_GAME_SERVERS|maxGameServers/i);
    expect(() =>
      parseMultiLobbyConfig({ WITHIN_REASON_MAX_GAME_SERVERS: 'abc' }),
    ).toThrow(/WITHIN_REASON_MAX_GAME_SERVERS|maxGameServers/i);
    expect(() =>
      parseMultiLobbyConfig({ WITHIN_REASON_MAX_GAME_SERVERS: '2.5' }),
    ).toThrow(/WITHIN_REASON_MAX_GAME_SERVERS|maxGameServers/i);

    expect(() => parseMultiLobbyConfig({ BAR_HOST_PORT: '0' })).toThrow(
      /BAR_HOST_PORT|basePort/i,
    );
    expect(() => parseMultiLobbyConfig({ BAR_HOST_PORT: '-10' })).toThrow(
      /BAR_HOST_PORT|basePort/i,
    );
    expect(() => parseMultiLobbyConfig({ BAR_HOST_PORT: 'not-a-port' })).toThrow(
      /BAR_HOST_PORT|basePort/i,
    );
    expect(() =>
      parseMultiLobbyConfig({
        BAR_HOST_PORT: '65535',
        WITHIN_REASON_MAX_GAME_SERVERS: '2',
      }),
    ).toThrow(/65535/);

    expect(() =>
      parseMultiLobbyConfig({ WITHIN_REASON_LOBBY_IDLE_TIMEOUT_MINUTES: '0' }),
    ).toThrow(/WITHIN_REASON_LOBBY_IDLE_TIMEOUT_MINUTES|lobbyIdleTimeoutMinutes/i);
    expect(() =>
      parseMultiLobbyConfig({
        WITHIN_REASON_HOST_DISCONNECT_GRACE_SECONDS: '-5',
      }),
    ).toThrow(
      /WITHIN_REASON_HOST_DISCONNECT_GRACE_SECONDS|hostDisconnectGraceSeconds/i,
    );
    expect(() =>
      parseMultiLobbyConfig({}, { basePort: 65535, maxGameServers: 2 }),
    ).toThrow(/65535/);
  });
});

describe('ServerPool', () => {
  it('reserves lowest free ports up to maxGameServers and returns null when full', () => {
    const pool = new ServerPool(8452, 3);
    expect(pool.getCapacity()).toEqual({
      total: 3,
      inUse: 0,
      available: 3,
      basePort: 8452,
      maxPort: 8454,
    });

    const r1 = pool.reserve('room-1');
    const r2 = pool.reserve('room-2');
    const r3 = pool.reserve('room-3');
    const r4 = pool.reserve('room-4');

    expect(r1?.port).toBe(8452);
    expect(r2?.port).toBe(8453);
    expect(r3?.port).toBe(8454);
    expect(r4).toBeNull();
    expect(pool.getCapacity()).toEqual({
      total: 3,
      inUse: 3,
      available: 0,
      basePort: 8452,
      maxPort: 8454,
    });

    expect(pool.getReservation('room-2')?.port).toBe(8453);
    expect(pool.getReservation('room-4')).toBeNull();
    expect(pool.listReservations().map((r) => [r.roomId, r.port])).toEqual([
      ['room-1', 8452],
      ['room-2', 8453],
      ['room-3', 8454],
    ]);
  });

  it('guarantees exactly one winner on synchronous contention and rejects duplicate room reservation', () => {
    const pool = new ServerPool(8452, 1);

    const winners = ['room-a', 'room-b', 'room-c']
      .map((roomId) => pool.reserve(roomId))
      .filter((r): r is NonNullable<typeof r> => r !== null);

    expect(winners).toHaveLength(1);
    expect(winners[0].roomId).toBe('room-a');
    expect(winners[0].port).toBe(8452);

    expect(() => pool.reserve('room-a')).toThrow('ROOM_ALREADY_RESERVED');
  });

  it('reuses released ports and ignores double-release or stale attemptId without touching newer attempts', () => {
    const pool = new ServerPool(8452, 2);

    const attempt1 = pool.reserve('room-a')!;
    const roomB = pool.reserve('room-b')!;
    expect(attempt1.port).toBe(8452);
    expect(roomB.port).toBe(8453);

    // Release attempt #1
    expect(attempt1.release()).toBe(true);
    // Double release via handle and via pool.release returns false
    expect(attempt1.release()).toBe(false);
    expect(pool.release(attempt1.attemptId)).toBe(false);
    expect(pool.release('unknown-attempt-id')).toBe(false);

    // Port 8452 is reused by a new attempt (rematch on room-a)
    const attempt2 = pool.reserve('room-a')!;
    expect(attempt2.port).toBe(8452);
    expect(attempt2.attemptId).not.toBe(attempt1.attemptId);

    // Stale release from attempt #1 MUST return false and MUST NOT release attempt #2
    expect(attempt1.release()).toBe(false);
    expect(pool.release(attempt1.attemptId)).toBe(false);
    expect(pool.getReservation('room-a')?.attemptId).toBe(attempt2.attemptId);
    expect(pool.getCapacity().inUse).toBe(2);

    // Only attempt #2's release frees port 8452
    expect(pool.release(attempt2.attemptId)).toBe(true);
    expect(pool.getReservation('room-a')).toBeNull();
    expect(pool.getCapacity().inUse).toBe(1);
  });
});

describe('MatchRunner concurrency serialization & cache/paths isolation', () => {
  it('serializes concurrent pr-downloader runs for the same assetCacheDir and isolates per-process cache/paths', async () => {
    const env = createStubEnv('within-reason-prd-mutex-');
    const activeCountFile = path.join(env.stubRoot, 'prd-active.count');
    const maxActiveFile = path.join(env.stubRoot, 'prd-max.count');
    const invocationLog = path.join(env.stubRoot, 'prd-invocations.log');
    fs.writeFileSync(activeCountFile, '0', 'utf8');
    fs.writeFileSync(maxActiveFile, '0', 'utf8');

    // Seed an ArchiveCache file to confirm copy-seed + atomic persist remain intact
    fs.mkdirSync(path.join(env.assetCacheDir, 'cache'), { recursive: true });
    fs.writeFileSync(
      path.join(env.assetCacheDir, 'cache', 'ArchiveCache20.lua'),
      '-- seeded-archive-cache\n',
      'utf8',
    );

    // Stub pr-downloader using node so atomic read/modify/write is easy and reliable
    const stubPrDownloader = writeExecutableScript(
      path.join(env.stubRoot, 'stub-pr-downloader.mjs'),
      [
        '#!/usr/bin/env node',
        "import fs from 'node:fs';",
        "import path from 'node:path';",
        `const activeFile = ${JSON.stringify(activeCountFile)};`,
        `const maxFile = ${JSON.stringify(maxActiveFile)};`,
        `const logFile = ${JSON.stringify(invocationLog)};`,
        'const active = Number(fs.readFileSync(activeFile, "utf8").trim()) + 1;',
        'fs.writeFileSync(activeFile, String(active), "utf8");',
        'const prevMax = Number(fs.readFileSync(maxFile, "utf8").trim());',
        'if (active > prevMax) fs.writeFileSync(maxFile, String(active), "utf8");',
        'fs.appendFileSync(logFile, `start:${process.argv.slice(2).join(" ")}\\n`, "utf8");',
        'await new Promise((r) => setTimeout(r, 150));',
        '// Write downloaded map file if --download-map was requested',
        'const writeIdx = process.argv.indexOf("--filesystem-writepath");',
        'const mapIdx = process.argv.indexOf("--download-map");',
        'if (writeIdx !== -1 && mapIdx !== -1) {',
        '  const writePath = process.argv[writeIdx + 1];',
        '  const mapName = process.argv[mapIdx + 1];',
        '  fs.mkdirSync(path.join(writePath, "maps"), { recursive: true });',
        '  fs.writeFileSync(path.join(writePath, "maps", `${mapName}.sd7`), "stub-map");',
        '}',
        'const after = Number(fs.readFileSync(activeFile, "utf8").trim()) - 1;',
        'fs.writeFileSync(activeFile, String(after), "utf8");',
        'fs.appendFileSync(logFile, `end:${process.argv.slice(2).join(" ")}\\n`, "utf8");',
      ],
    );

    const stubDedicated = writeExecutableScript(
      path.join(env.stubRoot, 'stub-dedicated.sh'),
      [
        '#!/usr/bin/env sh',
        'trap "exit 0" TERM INT',
        'echo "[BarResume] STATE=WAITING_FOR_CLIENTS expected=2"',
        'while true; do sleep 0.05; done',
      ],
    );

    const stubHeadless = writeExecutableScript(
      path.join(env.stubRoot, 'stub-headless.sh'),
      [
        '#!/usr/bin/env sh',
        'trap "exit 0" TERM INT',
        'while true; do sleep 0.05; done',
      ],
    );

    const runner1 = new MatchRunner({
      barDataDir: env.barDir,
      assetCacheDir: env.assetCacheDir,
      prDownloaderBin: stubPrDownloader,
      dedicatedBin: stubDedicated,
      headlessBin: stubHeadless,
      aiWorkerWidgetPath: env.widgetPath,
      tempBaseDir: env.tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 300,
      workerSpawnStaggerMs: 0,
    });
    const runner2 = new MatchRunner({
      barDataDir: env.barDir,
      assetCacheDir: env.assetCacheDir,
      prDownloaderBin: stubPrDownloader,
      dedicatedBin: stubDedicated,
      headlessBin: stubHeadless,
      aiWorkerWidgetPath: env.widgetPath,
      tempBaseDir: env.tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 300,
      workerSpawnStaggerMs: 0,
    });
    cleanups.push(() => runner1.stop(), () => runner2.stop());

    // Start both matches simultaneously against the same assetCacheDir with different missing maps
    await Promise.all([
      runner1.start({
        roomId: 'concurrent-1',
        engineVersion: '2026.09.03',
        mapName: 'Map_Alpha_v1',
        targetFrame: 100,
        demoBuffer: Buffer.from('demo-1'),
        resumeConfig: {
          hostPort: 9501,
          slots: [
            { playerNum: 0, role: 'human', newName: 'Alice', password: 'pw0', teamId: 0 },
            { playerNum: 1, role: 'ai', teamId: 1, aiShortName: 'BARb' },
          ],
          aiWorkers: [
            { workerIndex: 0, playerNum: 10, name: 'AI_0', password: 'ai0', assignedTeams: [1] },
          ],
        },
      }),
      runner2.start({
        roomId: 'concurrent-2',
        engineVersion: '2026.09.03',
        mapName: 'Map_Beta_v1',
        targetFrame: 100,
        demoBuffer: Buffer.from('demo-2'),
        resumeConfig: {
          hostPort: 9502,
          slots: [
            { playerNum: 0, role: 'human', newName: 'Bob', password: 'pw0', teamId: 0 },
            { playerNum: 1, role: 'ai', teamId: 1, aiShortName: 'BARb' },
          ],
          aiWorkers: [
            { workerIndex: 0, playerNum: 10, name: 'AI_0', password: 'ai0', assignedTeams: [1] },
          ],
        },
      }),
    ]);

    // pr-downloader overlap MUST have stayed <= 1 (strictly sequential)
    const maxObserved = Number(fs.readFileSync(maxActiveFile, 'utf8').trim());
    expect(maxObserved).toBe(1);
    const logLines = fs.readFileSync(invocationLog, 'utf8').trim().split('\n');
    expect(logLines).toHaveLength(4);
    expect(logLines[0].startsWith('start:')).toBe(true);
    expect(logLines[1].startsWith('end:')).toBe(true);
    expect(logLines[2].startsWith('start:')).toBe(true);
    expect(logLines[3].startsWith('end:')).toBe(true);

    // Per-process cache/paths MUST be isolated real directories, NOT symlinks to shared cache
    for (const runner of [runner1, runner2]) {
      const workDir = runner.getWorkDir()!;
      for (const subdir of ['server', 'worker-0']) {
        const pathsDir = path.join(workDir, subdir, 'cache', 'paths');
        const stat = fs.lstatSync(pathsDir);
        expect(stat.isSymbolicLink()).toBe(false);
        expect(stat.isDirectory()).toBe(true);

        const archiveCache = path.join(workDir, subdir, 'cache', 'ArchiveCache20.lua');
        expect(fs.lstatSync(archiveCache).isFile()).toBe(true);
        expect(fs.lstatSync(archiveCache).isSymbolicLink()).toBe(false);
        expect(fs.readFileSync(archiveCache, 'utf8')).toBe('-- seeded-archive-cache\n');
      }
    }

    await Promise.all([runner1.stop(), runner2.stop()]);
  });
});

describe('createMatchRunnerController lifecycle, stale callbacks & occupied UDP port', () => {
  it('fires onCleanupComplete once ONLY after process exit, handles immediate rematch, ignores stale callbacks, and stopAllMatches cleans up all rooms', async () => {
    const env = createStubEnv('within-reason-ctrl-lifecycle-', {
      seedDefaultAssets: true,
    });
    const pidLog = path.join(env.stubRoot, 'pids.log');

    const stubDedicated = writeExecutableScript(
      path.join(env.stubRoot, 'stub-dedicated.sh'),
      [
        '#!/usr/bin/env sh',
        `echo "$$" >> "${pidLog}"`,
        'trap "sleep 0.08; exit 0" TERM INT',
        'echo "[BarResume] STATE=WAITING_FOR_CLIENTS expected=2"',
        'while true; do sleep 0.05; done',
      ],
    );

    const stubHeadless = writeExecutableScript(
      path.join(env.stubRoot, 'stub-headless.sh'),
      [
        '#!/usr/bin/env sh',
        `echo "$$" >> "${pidLog}"`,
        'trap "sleep 0.08; exit 0" TERM INT',
        'while true; do sleep 0.05; done',
      ],
    );

    const pool = new ServerPool(8452, 3);
    const controller = createMatchRunnerController({
      barDataDir: env.barDir,
      assetCacheDir: env.assetCacheDir,
      dedicatedBin: stubDedicated,
      headlessBin: stubHeadless,
      aiWorkerWidgetPath: env.widgetPath,
      tempBaseDir: env.tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 500,
      workerSpawnStaggerMs: 0,
    });
    cleanups.push(() => controller.stopAllMatches());

    const res1 = pool.reserve('room-1')!;
    const cleanupCalls1: Array<string | undefined> = [];
    const aliveAtCleanup: boolean[] = [];
    const statuses1: MatchStatus[] = [];
    let trackedPidsRun1: number[] = [];

    const ctx1: MatchControllerContext & CustomMatchControllerContextExtension = {
      roomId: 'room-1',
      mode: 'resume',
      hostPort: res1.port,
      attemptId: res1.attemptId,
      targetFrame: 100,
      demoBuffer: Buffer.from('demo-1'),
      resumeConfig: {
        hostPort: res1.port,
        slots: [
          { playerNum: 0, role: 'human', newName: 'Alice', password: 'pw0', teamId: 0 },
          { playerNum: 1, role: 'ai', teamId: 1, aiShortName: 'BARb' },
        ],
        aiWorkers: [
          { workerIndex: 0, playerNum: 10, name: 'AI_0', password: 'ai0', assignedTeams: [1] },
        ],
      },
      roomState: makeRoomState('room-1', res1.port),
      emitStatus: (status: MatchStatus) => {
        statuses1.push(status);
      },
      emitTelemetry: (_t: MatchTelemetry) => {},
      onCleanupComplete: (attemptId) => {
        cleanupCalls1.push(attemptId);
        for (const pid of trackedPidsRun1) {
          aliveAtCleanup.push(isPidAlive(pid));
        }
        pool.release(attemptId!);
      },
    };

    await controller.startMatch(ctx1);

    // WAITING_FOR_CLIENTS resolved — onCleanupComplete MUST NOT have fired yet!
    expect(statuses1).toContain('WAITING_FOR_CLIENTS');
    expect(cleanupCalls1).toEqual([]);
    expect(pool.getCapacity().inUse).toBe(1);

    const runtime1 = controller.getRuntimeInfo('room-1');
    expect(runtime1).not.toBeNull();
    expect(runtime1!.assignedPort).toBe(8452);
    expect(runtime1!.processCount).toBe(2); // dedicated + 1 worker
    expect(typeof runtime1!.startedAt).toBe('number');

    // Wait briefly for stub-headless.sh to flush its PID line
    const pidWaitDeadline = Date.now() + 2_000;
    while (Date.now() < pidWaitDeadline) {
      const lines = fs.existsSync(pidLog)
        ? fs.readFileSync(pidLog, 'utf8').trim().split('\n').filter(Boolean)
        : [];
      if (lines.length >= 2) {
        trackedPidsRun1 = lines.map(Number);
        break;
      }
      await new Promise((r) => setTimeout(r, 15));
    }
    expect(trackedPidsRun1.length).toBe(2);
    for (const pid of trackedPidsRun1) {
      expect(isPidAlive(pid)).toBe(true);
    }

    // Stop room-1 -> processes must exit BEFORE onCleanupComplete fires, and fire ONCE
    await controller.stopMatch('room-1');
    expect(cleanupCalls1).toEqual([res1.attemptId]);
    expect(aliveAtCleanup).toEqual([false, false]);
    expect(controller.getRuntimeInfo('room-1')).toBeNull();
    expect(pool.getCapacity().inUse).toBe(0);
    for (const pid of trackedPidsRun1) {
      expect(isPidAlive(pid)).toBe(false);
    }

    // Calling stopMatch again is a no-op and does not re-fire onCleanupComplete
    await controller.stopMatch('room-1');
    expect(cleanupCalls1).toEqual([res1.attemptId]);

    // Immediate rematch on room-1 while room-2 takes 8452 so room-1 gets 8453
    const resRoom2 = pool.reserve('room-2')!;
    const resRematch = pool.reserve('room-1')!;
    expect(resRoom2.port).toBe(8452);
    expect(resRematch.port).toBe(8453);

    const cleanupCallsRoom2: Array<string | undefined> = [];
    const cleanupCallsRematch: Array<string | undefined> = [];

    await Promise.all([
      controller.startMatch({
        roomId: 'room-2',
        mode: 'resume',
        hostPort: resRoom2.port,
        attemptId: resRoom2.attemptId,
        targetFrame: 100,
        demoBuffer: Buffer.from('demo-2'),
        resumeConfig: {
          hostPort: resRoom2.port,
          slots: [{ playerNum: 0, role: 'human', newName: 'Bob', password: 'pw0', teamId: 0 }],
        },
        roomState: makeRoomState('room-2', resRoom2.port),
        emitStatus: () => {},
        onCleanupComplete: (attemptId) => {
          cleanupCallsRoom2.push(attemptId);
          pool.release(attemptId!);
        },
      }),
      controller.startMatch({
        roomId: 'room-1',
        mode: 'resume',
        hostPort: resRematch.port,
        attemptId: resRematch.attemptId,
        targetFrame: 100,
        demoBuffer: Buffer.from('demo-rematch'),
        resumeConfig: {
          hostPort: resRematch.port,
          slots: [{ playerNum: 0, role: 'human', newName: 'Alice', password: 'pw0', teamId: 0 }],
        },
        roomState: makeRoomState('room-1', resRematch.port),
        emitStatus: () => {},
        onCleanupComplete: (attemptId) => {
          cleanupCallsRematch.push(attemptId);
          pool.release(attemptId!);
        },
      }),
    ]);

    expect(controller.getRuntimeInfo('room-2')?.assignedPort).toBe(8452);
    expect(controller.getRuntimeInfo('room-1')?.assignedPort).toBe(8453);
    expect(pool.getCapacity().inUse).toBe(2);

    // Stale release from attempt #1 does not affect rematch
    expect(pool.release(res1.attemptId)).toBe(false);
    expect(pool.getCapacity().inUse).toBe(2);

    // stopAllMatches stops all running rooms with zero remaining processes
    await controller.stopAllMatches();

    expect(cleanupCallsRoom2).toEqual([resRoom2.attemptId]);
    expect(cleanupCallsRematch).toEqual([resRematch.attemptId]);
    expect(controller.getRuntimeInfo('room-1')).toBeNull();
    expect(controller.getRuntimeInfo('room-2')).toBeNull();
    expect(pool.getCapacity().inUse).toBe(0);

    const allPids = fs
      .readFileSync(pidLog, 'utf8')
      .trim()
      .split('\n')
      .map(Number);
    for (const pid of allPids) {
      expect(isPidAlive(pid)).toBe(false);
    }
  });

  it('fires onCleanupComplete once when dedicated crashes unexpectedly after startup', async () => {
    const env = createStubEnv('within-reason-ctrl-crash-');
    const stubDedicated = writeExecutableScript(
      path.join(env.stubRoot, 'stub-dedicated-crash.sh'),
      [
        '#!/usr/bin/env sh',
        'echo "[BarResume] STATE=WAITING_FOR_CLIENTS expected=1"',
        'sleep 0.12',
        'exit 137',
      ],
    );

    const pool = new ServerPool(8452, 2);
    const controller = createMatchRunnerController({
      barDataDir: env.barDir,
      assetCacheDir: env.assetCacheDir,
      dedicatedBin: stubDedicated,
      tempBaseDir: env.tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 300,
    });
    cleanups.push(() => controller.stopAllMatches());

    const res = pool.reserve('crash-room')!;
    const cleanupCalls: Array<string | undefined> = [];
    const statuses: MatchStatus[] = [];

    let resolveCleanup!: () => void;
    const cleanupDone = new Promise<void>((resolve) => {
      resolveCleanup = resolve;
    });

    await controller.startMatch({
      roomId: 'crash-room',
      mode: 'resume',
      hostPort: res.port,
      attemptId: res.attemptId,
      targetFrame: 100,
      demoBuffer: Buffer.from('demo-crash'),
      resumeConfig: {
        hostPort: res.port,
        slots: [{ playerNum: 0, role: 'human', newName: 'Alice', password: 'pw0', teamId: 0 }],
      },
      roomState: makeRoomState('crash-room', res.port),
      emitStatus: (status) => {
        statuses.push(status);
      },
      onCleanupComplete: (attemptId) => {
        cleanupCalls.push(attemptId);
        pool.release(attemptId!);
        resolveCleanup();
      },
    });

    expect(cleanupCalls).toEqual([]);
    await cleanupDone;

    expect(statuses).toContain('ERROR');
    expect(cleanupCalls).toEqual([res.attemptId]);
    expect(controller.getRuntimeInfo('crash-room')).toBeNull();
    expect(pool.getCapacity().inUse).toBe(0);
  });

  it('surfaces a clear matchError naming the occupied UDP port and releases the reservation', async () => {
    const env = createStubEnv('within-reason-port-in-use-');
    const stubDedicated = writeExecutableScript(
      path.join(env.stubRoot, 'stub-dedicated-eaddrinuse.sh'),
      [
        '#!/usr/bin/env sh',
        'echo "[Error] [UDPListener] bind: Address already in use" >&2',
        'exit 1',
      ],
    );

    const pool = new ServerPool(8452, 2);
    const controller = createMatchRunnerController({
      barDataDir: env.barDir,
      assetCacheDir: env.assetCacheDir,
      dedicatedBin: stubDedicated,
      tempBaseDir: env.tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 300,
    });
    cleanups.push(() => controller.stopAllMatches());

    const res = pool.reserve('port-conflict-room')!;
    const cleanupCalls: Array<string | undefined> = [];
    const errorEvents: Array<{ status: MatchStatus; matchError?: string }> = [];

    await expect(
      controller.startMatch({
        roomId: 'port-conflict-room',
        mode: 'resume',
        hostPort: res.port,
        attemptId: res.attemptId,
        targetFrame: 100,
        demoBuffer: Buffer.from('demo-eaddrinuse'),
        resumeConfig: {
          hostPort: res.port,
          slots: [{ playerNum: 0, role: 'human', newName: 'Alice', password: 'pw0', teamId: 0 }],
        },
        roomState: makeRoomState('port-conflict-room', res.port),
        emitStatus: (status, _detail, _cur, _target, matchError) => {
          errorEvents.push({ status, matchError });
        },
        onCleanupComplete: (attemptId) => {
          cleanupCalls.push(attemptId);
          pool.release(attemptId!);
        },
      }),
    ).rejects.toThrow(/8452.*already in use/i);

    const errEvt = errorEvents.find((e) => e.status === 'ERROR');
    expect(errEvt).toBeDefined();
    expect(errEvt?.matchError).toMatch(/8452/);
    expect(errEvt?.matchError).toMatch(/already in use/i);
    expect(cleanupCalls).toEqual([res.attemptId]);
    expect(controller.getRuntimeInfo('port-conflict-room')).toBeNull();
    expect(pool.getCapacity().inUse).toBe(0);
  });

  it('ignores stale attempt #1 callbacks when startMatch is replaced by attempt #2', async () => {
    const env = createStubEnv('within-reason-stale-cb-');
    const stubDedicated = writeExecutableScript(
      path.join(env.stubRoot, 'stub-dedicated-slow-stop.sh'),
      [
        '#!/usr/bin/env sh',
        'trap "exit 0" TERM INT',
        'echo "[BarResume] STATE=WAITING_FOR_CLIENTS expected=1"',
        'while true; do sleep 0.05; done',
      ],
    );

    const pool = new ServerPool(8452, 2);
    const controller = createMatchRunnerController({
      barDataDir: env.barDir,
      assetCacheDir: env.assetCacheDir,
      dedicatedBin: stubDedicated,
      tempBaseDir: env.tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 300,
    });
    cleanups.push(() => controller.stopAllMatches());

    // Start attempt #1 on port 8452
    const res1 = pool.reserve('room-stale')!;
    const events1: MatchStatus[] = [];
    const cleanup1: Array<string | undefined> = [];

    await controller.startMatch({
      roomId: 'room-stale',
      mode: 'resume',
      hostPort: res1.port,
      attemptId: res1.attemptId,
      targetFrame: 100,
      demoBuffer: Buffer.from('demo-1'),
      resumeConfig: {
        hostPort: res1.port,
        slots: [{ playerNum: 0, role: 'human', newName: 'Alice', password: 'pw0', teamId: 0 }],
      },
      roomState: makeRoomState('room-stale', res1.port),
      emitStatus: (status) => {
        events1.push(status);
      },
      onCleanupComplete: (attemptId) => {
        cleanup1.push(attemptId);
        pool.release(attemptId!);
      },
    });

    // Replace directly via startMatch for attempt #2 (without manually calling stopMatch first)
    // Reserve another room first to force a different port if needed, or release after stop
    // Here we stop attempt #1 implicitly inside startMatch
    const resOther = pool.reserve('room-other')!;
    expect(resOther.port).toBe(8453);

    const events2: MatchStatus[] = [];
    const cleanup2: Array<string | undefined> = [];
    await controller.startMatch({
      roomId: 'room-stale',
      mode: 'resume',
      hostPort: 8452,
      attemptId: 'attempt-2-explicit',
      targetFrame: 100,
      demoBuffer: Buffer.from('demo-2'),
      resumeConfig: {
        hostPort: 8452,
        slots: [{ playerNum: 0, role: 'human', newName: 'Alice', password: 'pw0', teamId: 0 }],
      },
      roomState: makeRoomState('room-stale', 8452),
      emitStatus: (status) => {
        events2.push(status);
      },
      onCleanupComplete: (attemptId) => {
        cleanup2.push(attemptId);
      },
    });

    // Attempt #1 cleaned up once and did NOT clobber attempt #2
    expect(cleanup1).toEqual([res1.attemptId]);
    expect(cleanup2).toEqual([]);
    expect(events2).toContain('WAITING_FOR_CLIENTS');
    expect(controller.getRuntimeInfo('room-stale')?.assignedPort).toBe(8452);

    await controller.stopAllMatches();
    expect(cleanup1).toEqual([res1.attemptId]);
    expect(cleanup2).toEqual(['attempt-2-explicit']);
    expect(resOther.release()).toBe(true);
  });

  it('detects occupied UDP port errors written only to infolog.txt and releases reservation on pre-spawn errors', async () => {
    const env = createStubEnv('within-reason-infolog-port-');
    const stubDedicatedInfolog = writeExecutableScript(
      path.join(env.stubRoot, 'stub-dedicated-infolog-eaddrinuse.sh'),
      [
        '#!/usr/bin/env sh',
        'echo "[f=0000000] [UDPListener::TryBindSocket] bind failed: EADDRINUSE" > infolog.txt',
        'exit 1',
      ],
    );

    const pool = new ServerPool(8452, 2);
    const controller = createMatchRunnerController({
      barDataDir: env.barDir,
      assetCacheDir: env.assetCacheDir,
      dedicatedBin: stubDedicatedInfolog,
      tempBaseDir: env.tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 300,
    });
    cleanups.push(() => controller.stopAllMatches());

    const resInfolog = pool.reserve('infolog-port-room')!;
    const cleanupInfolog: Array<string | undefined> = [];
    await expect(
      controller.startMatch({
        roomId: 'infolog-port-room',
        mode: 'resume',
        hostPort: resInfolog.port,
        attemptId: resInfolog.attemptId,
        targetFrame: 100,
        demoBuffer: Buffer.from('demo-infolog'),
        resumeConfig: {
          hostPort: resInfolog.port,
          slots: [{ playerNum: 0, role: 'human', newName: 'Alice', password: 'pw0', teamId: 0 }],
        },
        roomState: makeRoomState('infolog-port-room', resInfolog.port),
        emitStatus: () => {},
        onCleanupComplete: (attemptId) => {
          cleanupInfolog.push(attemptId);
          pool.release(attemptId!);
        },
      }),
    ).rejects.toThrow(/8452.*already in use/i);

    expect(cleanupInfolog).toEqual([resInfolog.attemptId]);
    expect(pool.getCapacity().inUse).toBe(0);

    // Pre-spawn failure (missing dedicated binary) also fires onCleanupComplete once
    const missingBinController = createMatchRunnerController({
      barDataDir: env.barDir,
      assetCacheDir: env.assetCacheDir,
      dedicatedBin: path.join(env.stubRoot, 'does-not-exist-dedicated'),
      tempBaseDir: env.tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 300,
    });
    const resPreSpawn = pool.reserve('pre-spawn-fail-room')!;
    const cleanupPreSpawn: Array<string | undefined> = [];
    await expect(
      missingBinController.startMatch({
        roomId: 'pre-spawn-fail-room',
        mode: 'resume',
        hostPort: resPreSpawn.port,
        attemptId: resPreSpawn.attemptId,
        targetFrame: 100,
        demoBuffer: Buffer.from('demo-prespawn'),
        resumeConfig: {
          hostPort: resPreSpawn.port,
          slots: [{ playerNum: 0, role: 'human', newName: 'Alice', password: 'pw0', teamId: 0 }],
        },
        roomState: makeRoomState('pre-spawn-fail-room', resPreSpawn.port),
        emitStatus: () => {},
        onCleanupComplete: (attemptId) => {
          cleanupPreSpawn.push(attemptId);
          pool.release(attemptId!);
        },
      }),
    ).rejects.toThrow(/spring-dedicated binary not found/i);

    expect(cleanupPreSpawn).toEqual([resPreSpawn.attemptId]);
    expect(missingBinController.getRuntimeInfo('pre-spawn-fail-room')).toBeNull();
    expect(pool.getCapacity().inUse).toBe(0);
  });

  it('cancelling startMatch immediately before spawn fires onCleanupComplete once with zero orphaned processes or leaked workDirs', async () => {
    const env = createStubEnv('within-reason-cancel-prespawn-');
    const spawnedMarker = path.join(env.stubRoot, 'dedicated-was-spawned.log');
    const stubDedicated = writeExecutableScript(
      path.join(env.stubRoot, 'stub-dedicated-marker.sh'),
      [
        '#!/usr/bin/env sh',
        `echo "$$" >> "${spawnedMarker}"`,
        'echo "[BarResume] STATE=WAITING_FOR_CLIENTS expected=1"',
        'while true; do sleep 0.05; done',
      ],
    );

    const pool = new ServerPool(8452, 2);
    const controller = createMatchRunnerController({
      barDataDir: env.barDir,
      assetCacheDir: env.assetCacheDir,
      dedicatedBin: stubDedicated,
      tempBaseDir: env.tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 300,
    });
    cleanups.push(() => controller.stopAllMatches());

    const res = pool.reserve('cancel-early-room')!;
    const cleanupCalls: Array<string | undefined> = [];

    const startPromise = controller.startMatch({
      roomId: 'cancel-early-room',
      mode: 'resume',
      hostPort: res.port,
      attemptId: res.attemptId,
      targetFrame: 100,
      demoBuffer: Buffer.from('demo-cancel-early'),
      resumeConfig: {
        hostPort: res.port,
        slots: [{ playerNum: 0, role: 'human', newName: 'Alice', password: 'pw0', teamId: 0 }],
      },
      roomState: makeRoomState('cancel-early-room', res.port),
      emitStatus: () => {},
      onCleanupComplete: (attemptId) => {
        cleanupCalls.push(attemptId);
        pool.release(attemptId!);
      },
    });

    // Cancel immediately while start() is still awaiting fs.promises.mkdir/mkdtemp/writeFile
    const stopPromise = controller.stopMatch('cancel-early-room');

    await expect(startPromise).rejects.toBeInstanceOf(MatchCancelledError);
    await stopPromise;

    // Wait briefly to confirm no delayed spawn happens after stop settles
    await new Promise((r) => setTimeout(r, 100));

    expect(cleanupCalls).toEqual([res.attemptId]);
    expect(controller.getRuntimeInfo('cancel-early-room')).toBeNull();
    expect(pool.getCapacity().inUse).toBe(0);
    expect(fs.existsSync(spawnedMarker)).toBe(false);
    expect(fs.readdirSync(env.tempBaseDir)).toEqual([]);
  });

  it('detects occupied UDP port errors in infolog.txt even when buried >20 lines before EOF by teardown logs', async () => {
    const env = createStubEnv('within-reason-infolog-buried-port-');
    const stubDedicatedBuried = writeExecutableScript(
      path.join(env.stubRoot, 'stub-dedicated-buried-eaddrinuse.sh'),
      [
        '#!/usr/bin/env sh',
        '{',
        '  echo "[f=0000000] [UDPListener::TryBindSocket] bind: Address already in use"',
        '  i=1',
        '  while [ "$i" -le 35 ]; do',
        '    echo "[f=0000000] [VFS] ~CPoolArchive teardown line $i"',
        '    i=$((i + 1))',
        '  done',
        '} > infolog.txt',
        'exit 1',
      ],
    );

    const pool = new ServerPool(8452, 2);
    const controller = createMatchRunnerController({
      barDataDir: env.barDir,
      assetCacheDir: env.assetCacheDir,
      dedicatedBin: stubDedicatedBuried,
      tempBaseDir: env.tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 300,
    });
    cleanups.push(() => controller.stopAllMatches());

    const res = pool.reserve('buried-infolog-room')!;
    const cleanupCalls: Array<string | undefined> = [];
    const errorEvents: Array<{ status: MatchStatus; matchError?: string }> = [];

    await expect(
      controller.startMatch({
        roomId: 'buried-infolog-room',
        mode: 'resume',
        hostPort: res.port,
        attemptId: res.attemptId,
        targetFrame: 100,
        demoBuffer: Buffer.from('demo-buried-infolog'),
        resumeConfig: {
          hostPort: res.port,
          slots: [{ playerNum: 0, role: 'human', newName: 'Alice', password: 'pw0', teamId: 0 }],
        },
        roomState: makeRoomState('buried-infolog-room', res.port),
        emitStatus: (status, _detail, _cur, _target, matchError) => {
          errorEvents.push({ status, matchError });
        },
        onCleanupComplete: (attemptId) => {
          cleanupCalls.push(attemptId);
          pool.release(attemptId!);
        },
      }),
    ).rejects.toThrow(/8452.*already in use/i);

    const errEvt = errorEvents.find((e) => e.status === 'ERROR');
    expect(errEvt?.matchError).toMatch(/8452/);
    expect(errEvt?.matchError).toMatch(/already in use/i);
    expect(cleanupCalls).toEqual([res.attemptId]);
    expect(controller.getRuntimeInfo('buried-infolog-room')).toBeNull();
    expect(pool.getCapacity().inUse).toBe(0);
  });
});
