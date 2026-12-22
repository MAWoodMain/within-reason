import { spawn, type ChildProcess } from 'node:child_process';
import dgram from 'node:dgram';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';

import type {
  MatchStatus,
  MatchTelemetry,
  ServerWsMessage,
} from '@within-reason/shared';

import { parseSdfzBuffer } from '../src/analyzer/sdfzParser.js';
import { createServerApp } from '../src/index.js';
import {
  MatchRunner,
  type MatchStateEvent,
  resolveEngineDir,
  sanitizeTelemetryLogLine,
} from '../src/orchestrator/matchRunner.js';
import { RoomManager } from '../src/rooms/roomManager.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const BAR_DATA_DIR = path.join(os.homedir(), '.var/app/info.beyondallreason.bar/data');
const SOURCE_FIXTURE = path.join(
  BAR_DATA_DIR,
  'demos',
  '2026-12-17_21-32-57-555_Kings Assault v1.3_2026.09.03.sdfz',
);
const SANDBOX_FIXTURE = path.join(
  REPO_ROOT,
  '.test-sandbox',
  'fixtures',
  'kings_assault_2026.09.03.sdfz',
);
const PATCHED_DEDICATED = path.join(
  REPO_ROOT,
  'engine-patch',
  'build',
  'spring-dedicated',
);
const HAS_LOCAL_RESUME_ENV =
  (fs.existsSync(SANDBOX_FIXTURE) || fs.existsSync(SOURCE_FIXTURE)) &&
  fs.existsSync(BAR_DATA_DIR) &&
  fs.existsSync(PATCHED_DEDICATED);

function buildSyntheticResumeSdfz(totalFrames = 2400): Buffer {
  const scriptText = [
    '[GAME]',
    '{',
    '  Mapname=Kings Assault v1.3;',
    '  Gametype=Beyond All Reason test-32279-1d0dc3b;',
    '  StartPosType=2;',
    '  NumPlayers=2;',
    '  NumTeams=2;',
    '  NumAllyTeams=2;',
    '  [PLAYER0] { Name=OrigPlayer0; Spectator=0; Team=0; }',
    '  [PLAYER1] { Name=OrigPlayer1; Spectator=0; Team=1; }',
    '  [TEAM0] { TeamLeader=0; AllyTeam=0; }',
    '  [TEAM1] { TeamLeader=1; AllyTeam=1; }',
    '  [ALLYTEAM0] { NumAllies=0; }',
    '  [ALLYTEAM1] { NumAllies=0; }',
    '}',
  ].join('\n');
  const scriptBuf = Buffer.from(scriptText, 'utf8');

  const keyframe0 = Buffer.alloc(5);
  keyframe0[0] = 1;
  keyframe0.writeInt32LE(0, 1);

  const keyframeEnd = Buffer.alloc(5);
  keyframeEnd[0] = 1;
  keyframeEnd.writeInt32LE(totalFrames, 1);

  const packets = [
    { modGameTime: 10, payload: keyframe0 },
    { modGameTime: 10 + totalFrames / 30, payload: keyframeEnd },
  ];
  const streamChunks: Buffer[] = [];
  for (const pkt of packets) {
    const ch = Buffer.alloc(8);
    ch.writeFloatLE(pkt.modGameTime, 0);
    ch.writeUInt32LE(pkt.payload.length, 4);
    streamChunks.push(ch, pkt.payload);
  }
  const streamBuf = Buffer.concat(streamChunks);

  const headerSize = 352;
  const header = Buffer.alloc(headerSize, 0);
  header.write('spring demofile\0', 0, 16, 'ascii');
  header.writeInt32LE(5, 16);
  header.writeInt32LE(headerSize, 20);
  header.write('2026.09.03', 24, 255, 'utf8');
  for (let i = 0; i < 16; i++) {
    header[280 + i] = i + 1;
  }
  header.writeBigUInt64LE(1797543177n, 296);
  header.writeInt32LE(scriptBuf.length, 304);
  header.writeInt32LE(streamBuf.length, 308);
  header.writeInt32LE(Math.round(totalFrames / 30), 312);
  header.writeInt32LE(Math.round(totalFrames / 30) + 2, 316);
  header.writeInt32LE(2, 320);

  return zlib.gzipSync(Buffer.concat([header, scriptBuf, streamBuf]));
}

function loadSandboxFixture(): Buffer {
  if (!fs.existsSync(SANDBOX_FIXTURE)) {
    fs.mkdirSync(path.dirname(SANDBOX_FIXTURE), { recursive: true });
    fs.copyFileSync(SOURCE_FIXTURE, SANDBOX_FIXTURE);
  }
  return fs.readFileSync(SANDBOX_FIXTURE);
}

async function pickFreeUdpPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const sock = dgram.createSocket('udp4');
    sock.once('error', reject);
    sock.bind(0, '127.0.0.1', () => {
      const addr = sock.address();
      const port = typeof addr === 'string' ? 0 : addr.port;
      sock.close(() => resolve(port));
    });
  });
}

function snapshotBarMtimes(): Record<string, number> {
  const targets = [
    BAR_DATA_DIR,
    path.join(BAR_DATA_DIR, 'demos'),
    path.join(BAR_DATA_DIR, 'maps'),
    path.join(BAR_DATA_DIR, 'packages'),
    path.join(BAR_DATA_DIR, 'pool'),
    path.join(BAR_DATA_DIR, 'rapid'),
    path.join(BAR_DATA_DIR, 'engine', 'recoil_2026.09.03'),
    path.join(BAR_DATA_DIR, 'springsettings.cfg'),
    path.join(BAR_DATA_DIR, 'infolog.txt'),
    SOURCE_FIXTURE,
  ];
  const snap: Record<string, number> = {};
  for (const p of targets) {
    if (fs.existsSync(p)) {
      snap[p] = fs.statSync(p).mtimeMs;
    }
  }
  return snap;
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ESRCH') {
      return false;
    }
    return true;
  }
}

function createIsolatedHumanClientDir(
  dir: string,
  engineVersion: string,
  hostPort: number,
  playerName: string,
  password: string,
): { scriptPath: string; headlessBin: string } {
  fs.mkdirSync(dir, { recursive: true });
  const engineDir = path.join(BAR_DATA_DIR, 'engine', `recoil_${engineVersion}`);

  for (const sub of ['maps', 'packages', 'pool', 'rapid']) {
    const src = path.join(BAR_DATA_DIR, sub);
    if (fs.existsSync(src)) {
      fs.symlinkSync(src, path.join(dir, sub), 'dir');
    }
  }

  for (const asset of [
    'AI',
    'base',
    'fonts',
    'luaui.lua',
    'cmdcolors.txt',
    'ctrlpanel.txt',
  ]) {
    const src = path.join(engineDir, asset);
    if (fs.existsSync(src)) {
      const stat = fs.statSync(src);
      fs.symlinkSync(
        src,
        path.join(dir, asset),
        stat.isDirectory() ? 'dir' : 'file',
      );
    }
  }

  fs.writeFileSync(
    path.join(dir, 'springsettings.cfg'),
    [
      'LogFlush = 1',
      'LuaUI = 1',
      'ShowClock = 0',
      'RecordDemo = 0',
      'HangTimeout = 60',
      'InitialNetworkTimeout = 60',
      'NetworkTimeout = 60',
      'ReconnectTimeout = 60',
      'UseNetMessageSmoothingBuffer = 0',
      'LinkIncomingMaxPacketRate = 4096',
      'LinkIncomingPeakBandwidth = 2097152',
      'LinkIncomingSustainedBandwidth = 2097152',
      'LinkOutgoingBandwidth = 524288',
      'MaximumTransmissionUnit = 0',
      '',
    ].join('\n'),
    'utf8',
  );

  const scriptPath = path.join(dir, 'connect.txt');
  fs.writeFileSync(
    scriptPath,
    [
      '[GAME]',
      '{',
      '    HostIP=127.0.0.1;',
      `    HostPort=${hostPort};`,
      '    IsHost=0;',
      `    MyPlayerName=${playerName};`,
      `    MyPasswd=${password};`,
      '}',
      '',
    ].join('\n'),
    'utf8',
  );

  return {
    scriptPath,
    headlessBin: path.join(engineDir, 'spring-headless'),
  };
}

async function killProcessCleanly(proc: ChildProcess | null): Promise<void> {
  if (!proc || proc.pid === undefined || proc.exitCode !== null) {
    return;
  }
  const pid = proc.pid;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // already dead
      }
      resolve();
    }, 3000);

    proc.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });

    try {
      proc.kill('SIGTERM');
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

describe('MatchRunner & server orchestrator wiring', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  it.skipIf(!HAS_LOCAL_RESUME_ENV)(
    'orchestrates patched spring-dedicated + sharded 2-worker AI pool (4+1 AIs) through LIVE and cleans up all PIDs & temp dirs on stop()',
    async () => {
      const barMtimesBefore = snapshotBarMtimes();
      const demoBuffer = loadSandboxFixture();
      const parsed = await parseSdfzBuffer(demoBuffer);
      const targetFrame = 1800;
      const hostPort = await pickFreeUdpPort();

      const roomManager = new RoomManager();
      const { roomId, hostToken } = roomManager.createRoom({
        parsedReplay: parsed,
        demoBuffer,
        passcode: 'runner-test',
        targetFrame,
        hostName: 'TestHumanAlice',
        hostPort,
        maxAIsPerWorker: 4,
      });

      const hostAuth = roomManager.authenticateMember(roomId, hostToken)!;
      // Human claims playerNum 0 (allyTeam 1, team 0)
      roomManager.claimSlot(roomId, hostAuth.memberId, 0);
      // Set 5 AI slots on the SAME allyTeam 1 (playerNums 1..5 -> teams 1..5)
      // At maxAIsPerWorker=4, RoomManager shards these into 2 workers (4 + 1 AIs).
      for (const p of [1, 2, 3, 4, 5]) {
        roomManager.setSlotMode(roomId, hostAuth.memberId, p, 'ai', 'BARb', 'stable');
      }

      const resumeConfig = roomManager.buildResumeConfig(roomId);
      const aiWorkerAssignments = roomManager.getAIWorkerAssignments(
        roomId,
        resumeConfig,
      );

      expect(resumeConfig.aiWorkers).toHaveLength(2);
      expect(resumeConfig.aiWorkers![0].assignedTeams).toEqual([1, 2, 3, 4]);
      expect(resumeConfig.aiWorkers![1].assignedTeams).toEqual([5]);

      const humanSlot = resumeConfig.slots.find((s) => s.playerNum === 0)!;
      expect(humanSlot.role).toBe('human');
      expect(humanSlot.password).toBeTruthy();

      const tempBaseDir = fs.mkdtempSync(
        path.join(os.tmpdir(), 'within-reason-match-test-'),
      );
      cleanups.push(async () => {
        fs.rmSync(tempBaseDir, { recursive: true, force: true });
      });

      const runner = new MatchRunner({
        barDataDir: BAR_DATA_DIR,
        tempBaseDir,
        startupTimeoutMs: 25_000,
      });
      cleanups.push(() => runner.stop());

      const events: MatchStateEvent[] = [];
      const statuses: MatchStatus[] = [];
      runner.on('state', (ev: MatchStateEvent) => {
        events.push(ev);
        if (statuses[statuses.length - 1] !== ev.status) {
          statuses.push(ev.status);
        }
      });

      let humanProc: ChildProcess | null = null;
      cleanups.push(() => killProcessCleanly(humanProc));

      await runner.start({
        roomId,
        engineVersion: parsed.summary.engineVersion,
        targetFrame,
        demoBuffer,
        resumeConfig,
        aiWorkerAssignments,
      });

      expect(runner.getWorkerCount()).toBe(2);
      const workDir = runner.getWorkDir();
      expect(workDir).toBeTruthy();
      expect(fs.existsSync(workDir!)).toBe(true);
      expect(fs.existsSync(path.join(workDir!, 'resume.json'))).toBe(true);

      // Verify CRITICAL Phase 1 contract: LuaUI/Config/within_reason_worker.json & widget exist for both workers
      for (const workerIdx of [0, 1]) {
        const wDir = path.join(workDir!, `worker-${workerIdx}`);
        const wCfgPath = path.join(wDir, 'LuaUI', 'Config', 'within_reason_worker.json');
        const wLuaPath = path.join(wDir, 'LuaUI', 'Widgets', 'within_reason_ai_worker.lua');
        expect(fs.existsSync(wCfgPath)).toBe(true);
        expect(fs.existsSync(wLuaPath)).toBe(true);

        const parsedWorkerCfg = JSON.parse(fs.readFileSync(wCfgPath, 'utf8')) as {
          targetFrame: number;
          assignments: Array<{ teamId: number; aiShortName: string }>;
        };
        expect(parsedWorkerCfg.targetFrame).toBe(targetFrame);
        expect(parsedWorkerCfg.assignments.length).toBe(
          workerIdx === 0 ? 4 : 1,
        );
      }

      const childPids = runner.getChildPids();
      // 1 spring-dedicated + 2 spring-headless AI workers
      expect(childPids).toHaveLength(3);
      for (const pid of childPids) {
        expect(isPidAlive(pid)).toBe(true);
      }

      // Launch test headless human client in its own isolated temp directory
      const humanDir = path.join(tempBaseDir, 'human-client');
      const { scriptPath, headlessBin } = createIsolatedHumanClientDir(
        humanDir,
        parsed.summary.engineVersion,
        hostPort,
        humanSlot.newName!,
        humanSlot.password!,
      );
      humanProc = spawn(
        headlessBin,
        ['--isolation-dir', humanDir, '--nocolor', scriptPath],
        { cwd: humanDir, stdio: ['ignore', 'ignore', 'ignore'] },
      );

      // Wait for LIVE (or fail fast on ERROR)
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(
            new Error(
              `Timed out waiting for MatchRunner LIVE. Observed statuses: ${JSON.stringify(statuses)} events: ${JSON.stringify(events)}`,
            ),
          );
        }, 140_000);

        const check = (ev: MatchStateEvent) => {
          if (ev.status === 'LIVE') {
            clearTimeout(timeout);
            runner.off('state', check);
            resolve();
          } else if (ev.status === 'ERROR') {
            clearTimeout(timeout);
            runner.off('state', check);
            reject(
              new Error(`MatchRunner entered ERROR: ${ev.matchError ?? ev.detail}`),
            );
          }
        };

        if (statuses.includes('LIVE')) {
          clearTimeout(timeout);
          resolve();
          return;
        }
        runner.on('state', check);
      });

      expect(statuses).toEqual([
        'WAITING_FOR_CLIENTS',
        'REPLAYING_DEMO',
        'SYNC_BARRIER',
        'LIVE',
      ]);

      // Let live mode run briefly to ensure AIs attach with zero desyncs
      await new Promise((r) => setTimeout(r, 3000));
      expect(events.some((e) => e.status === 'ERROR')).toBe(false);
      const dedicatedLogs = runner.getRecentLogs().join('\n');
      expect(dedicatedLogs).not.toContain('[BarResume] DESYNC');
      expect(dedicatedLogs).toContain('[BarResume] AI_ATTACHED');

      await killProcessCleanly(humanProc);
      humanProc = null;

      await runner.stop();
      expect(runner.getStatus()).toBe('STOPPED');
      expect(statuses).toContain('STOPPED');

      // Assert zero surviving child processes
      for (const pid of childPids) {
        expect(isPidAlive(pid)).toBe(false);
      }

      // Assert temporary per-match directory was removed
      expect(fs.existsSync(workDir!)).toBe(false);

      // Assert host BAR data dir mtimes remain completely untouched
      expect(snapshotBarMtimes()).toEqual(barMtimesBefore);
    },
    180_000,
  );

  it.skipIf(!HAS_LOCAL_RESUME_ENV)(
    'wires MatchRunner as default matchController in server/src/index.ts and broadcasts match_status over WebSocket',
    async () => {
      const demoBuffer = loadSandboxFixture();
      const hostPort = await pickFreeUdpPort();
      const tempBaseDir = fs.mkdtempSync(
        path.join(os.tmpdir(), 'within-reason-server-runner-'),
      );
      cleanups.push(async () => {
        fs.rmSync(tempBaseDir, { recursive: true, force: true });
      });

      const app = createServerApp({
        hostSecret: 'server-runner-secret',
        hostPort,
        matchRunnerOptions: {
          barDataDir: BAR_DATA_DIR,
          tempBaseDir,
          startupTimeoutMs: 20_000,
        },
      });
      cleanups.push(() => app.close());

      await new Promise<void>((resolve) => {
        app.server.listen(0, '127.0.0.1', () => resolve());
      });
      const addr = app.server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${addr.port}`;
      const wsBaseUrl = `ws://127.0.0.1:${addr.port}`;

      const form = new FormData();
      form.append(
        'replay',
        new Blob([new Uint8Array(demoBuffer)], { type: 'application/gzip' }),
        'match.sdfz',
      );
      form.append('passcode', 'pass');
      form.append('targetFrame', '1800');

      const createRes = await fetch(`${baseUrl}/api/rooms`, {
        method: 'POST',
        headers: { 'x-host-secret': 'server-runner-secret' },
        body: form,
      });
      expect(createRes.status).toBe(201);
      const { roomId, hostToken } = (await createRes.json()) as {
        roomId: string;
        hostToken: string;
      };

      const ws = new WebSocket(`${wsBaseUrl}/ws?room=${roomId}&token=${hostToken}`);
      cleanups.push(async () => ws.close());

      const messages: ServerWsMessage[] = [];
      await new Promise<void>((resolve, reject) => {
        ws.on('message', (data) => {
          messages.push(JSON.parse(data.toString('utf8')) as ServerWsMessage);
        });
        ws.once('open', () => resolve());
        ws.once('error', reject);
      });

      const waitForMsg = (pred: (m: ServerWsMessage) => boolean, timeoutMs = 20_000) =>
        new Promise<ServerWsMessage>((resolve, reject) => {
          const existing = messages.find(pred);
          if (existing) {
            resolve(existing);
            return;
          }
          const timer = setTimeout(
            () => reject(new Error('Timed out waiting for WS message')),
            timeoutMs,
          );
          const onMsg = (data: WebSocket.RawData) => {
            const parsed = JSON.parse(data.toString('utf8')) as ServerWsMessage;
            if (pred(parsed)) {
              clearTimeout(timer);
              ws.off('message', onMsg);
              resolve(parsed);
            }
          };
          ws.on('message', onMsg);
        });

      await waitForMsg((m) => m.type === 'room_state');
      ws.send(JSON.stringify({ type: 'claim_slot', playerNum: 0 }));
      await waitForMsg(
        (m) =>
          m.type === 'room_state' &&
          m.state.slots.some((s) => s.playerNum === 0 && s.claimedByMemberId !== null),
      );

      ws.send(JSON.stringify({ type: 'start_match' }));
      const waitingMsg = await waitForMsg(
        (m) =>
          m.type === 'match_status' &&
          m.status === 'WAITING_FOR_CLIENTS' &&
          typeof m.detail === 'string' &&
          m.detail.includes('expected='),
      );
      expect(waitingMsg.type).toBe('match_status');

      ws.send(JSON.stringify({ type: 'stop_match' }));
      const stoppedMsg = await waitForMsg(
        (m) => m.type === 'match_status' && m.status === 'STOPPED',
      );
      expect(stoppedMsg.type).toBe('match_status');

      // Temp per-match dir inside tempBaseDir should be cleaned up
      expect(fs.readdirSync(tempBaseDir)).toEqual([]);
    },
    45_000,
  );

  it('does not overwrite STOPPED with ERROR when stop_match cancels startup before WAITING_FOR_CLIENTS', async () => {
    const demoBuffer = buildSyntheticResumeSdfz(2400);
    const stubRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'within-reason-stub-cancel-'));
    const tempBaseDir = path.join(stubRoot, 'matches');
    const barDir = path.join(stubRoot, 'bar');
    fs.mkdirSync(tempBaseDir, { recursive: true });
    fs.mkdirSync(path.join(barDir, 'engine', 'recoil_2026.09.03'), { recursive: true });

    // Stub spring-dedicated that sleeps without emitting WAITING_FOR_CLIENTS until SIGTERM
    const stubDedicated = path.join(stubRoot, 'stub-dedicated.sh');
    fs.writeFileSync(
      stubDedicated,
      [
        '#!/usr/bin/env sh',
        'trap "exit 0" TERM INT',
        'while true; do sleep 0.1; done',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    cleanups.push(async () => {
      fs.rmSync(stubRoot, { recursive: true, force: true });
    });

    const app = createServerApp({
      hostSecret: 'cancel-secret',
      hostPort: await pickFreeUdpPort(),
      matchRunnerOptions: {
        barDataDir: barDir,
        dedicatedBin: stubDedicated,
        tempBaseDir,
        startupTimeoutMs: 10_000,
        stopGraceMs: 500,
      },
    });
    cleanups.push(() => app.close());

    await new Promise<void>((resolve) => {
      app.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = app.server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const wsBaseUrl = `ws://127.0.0.1:${addr.port}`;

    const form = new FormData();
    form.append(
      'replay',
      new Blob([new Uint8Array(demoBuffer)], { type: 'application/gzip' }),
      'match.sdfz',
    );
    form.append('passcode', 'pass');
    form.append('targetFrame', '1800');

    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'x-host-secret': 'cancel-secret' },
      body: form,
    });
    expect(createRes.status).toBe(201);
    const { roomId, hostToken } = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
    };

    const ws = new WebSocket(`${wsBaseUrl}/ws?room=${roomId}&token=${hostToken}`);
    cleanups.push(async () => ws.close());

    const messages: ServerWsMessage[] = [];
    await new Promise<void>((resolve, reject) => {
      ws.on('message', (data) => {
        messages.push(JSON.parse(data.toString('utf8')) as ServerWsMessage);
      });
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    const waitForMsg = (pred: (m: ServerWsMessage) => boolean, timeoutMs = 5_000) =>
      new Promise<ServerWsMessage>((resolve, reject) => {
        const existing = messages.find(pred);
        if (existing) {
          resolve(existing);
          return;
        }
        const timer = setTimeout(
          () => reject(new Error(`Timed out waiting for WS message. Saw: ${JSON.stringify(messages)}`)),
          timeoutMs,
        );
        const onMsg = (data: WebSocket.RawData) => {
          const parsed = JSON.parse(data.toString('utf8')) as ServerWsMessage;
          if (pred(parsed)) {
            clearTimeout(timer);
            ws.off('message', onMsg);
            resolve(parsed);
          }
        };
        ws.on('message', onMsg);
      });

    await waitForMsg((m) => m.type === 'room_state');
    ws.send(JSON.stringify({ type: 'claim_slot', playerNum: 0 }));
    await waitForMsg(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.some((s) => s.playerNum === 0 && s.claimedByMemberId !== null),
    );

    // Start match (stub never emits WAITING_FOR_CLIENTS), then immediately stop_match while starting
    ws.send(JSON.stringify({ type: 'start_match' }));
    await waitForMsg(
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    // Give startMatch a tick to spawn the stub process and await WAITING_FOR_CLIENTS
    await new Promise((r) => setTimeout(r, 100));

    ws.send(JSON.stringify({ type: 'stop_match' }));
    await waitForMsg(
      (m) => m.type === 'match_status' && m.status === 'STOPPED',
    );
    // Allow microtasks from rejected startMatch() to flush
    await new Promise((r) => setTimeout(r, 100));

    expect(app.roomManager.getRoomState(roomId).matchStatus).toBe('STOPPED');
    expect(
      messages.some((m) => m.type === 'match_status' && m.status === 'ERROR'),
    ).toBe(false);
    expect(
      messages.some((m) => m.type === 'error' && m.code === 'MATCH_START_FAILED'),
    ).toBe(false);
    expect(fs.readdirSync(tempBaseDir)).toEqual([]);
  });

  it('transitions cleanly to STOPPED (never ERROR) when spring-dedicated exits with code 0 during LIVE while AI workers are running', async () => {
    const stubRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'within-reason-stub-live-exit-'));
    const tempBaseDir = path.join(stubRoot, 'matches');
    const barDir = path.join(stubRoot, 'bar');
    const widgetPath = path.join(stubRoot, 'within_reason_ai_worker.lua');
    fs.mkdirSync(tempBaseDir, { recursive: true });
    fs.mkdirSync(path.join(barDir, 'engine', 'recoil_2026.09.03'), { recursive: true });
    fs.writeFileSync(widgetPath, '-- stub widget\n', 'utf8');

    // Stub spring-dedicated emits WAITING_FOR_CLIENTS -> REPLAYING_DEMO -> SYNC_BARRIER -> LIVE, then exits 0
    const stubDedicated = path.join(stubRoot, 'stub-dedicated-live.sh');
    fs.writeFileSync(
      stubDedicated,
      [
        '#!/usr/bin/env sh',
        'echo "[BarResume] STATE=WAITING_FOR_CLIENTS expected=3"',
        'sleep 0.15',
        'echo "[BarResume] STATE=REPLAYING_DEMO targetFrame=100"',
        'sleep 0.05',
        'echo "[BarResume] STATE=SYNC_BARRIER frame=100 synced=3/3"',
        'sleep 0.05',
        'echo "[BarResume] STATE=LIVE frame=100"',
        'sleep 0.25',
        'exit 0',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    // Stub spring-headless AI worker stays alive until SIGTERM (and exits non-zero if killed, testing the race!)
    const stubHeadless = path.join(stubRoot, 'stub-headless.sh');
    fs.writeFileSync(
      stubHeadless,
      [
        '#!/usr/bin/env sh',
        'trap "exit 1" TERM INT',
        'while true; do sleep 0.1; done',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    cleanups.push(async () => {
      fs.rmSync(stubRoot, { recursive: true, force: true });
    });

    const runner = new MatchRunner({
      barDataDir: barDir,
      assetCacheDir: path.join(stubRoot, 'cache'),
      dedicatedBin: stubDedicated,
      headlessBin: stubHeadless,
      aiWorkerWidgetPath: widgetPath,
      tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 500,
      workerSpawnStaggerMs: 0,
    });
    cleanups.push(() => runner.stop());

    const events: MatchStateEvent[] = [];
    runner.on('state', (ev: MatchStateEvent) => {
      events.push(ev);
    });

    await runner.start({
      roomId: 'stub-room',
      engineVersion: '2026.09.03',
      targetFrame: 100,
      demoBuffer: Buffer.from('stub-demo'),
      resumeConfig: {
        hostPort: 9452,
        slots: [
          { playerNum: 0, role: 'human', newName: 'Alice', password: 'pw0', teamId: 0 },
          { playerNum: 1, role: 'ai', teamId: 1, aiShortName: 'BARb' },
          { playerNum: 2, role: 'ai', teamId: 2, aiShortName: 'BARb' },
        ],
        aiWorkers: [
          { workerIndex: 0, playerNum: 10, name: 'AI_0', password: 'ai0', assignedTeams: [1] },
          { workerIndex: 1, playerNum: 11, name: 'AI_1', password: 'ai1', assignedTeams: [2] },
        ],
      },
    });

    const pids = runner.getChildPids();
    expect(pids).toHaveLength(3);

    // Wait for clean exit -> STOPPED
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`Timed out waiting for STOPPED. Events: ${JSON.stringify(events)}`)),
        5_000,
      );
      const check = (ev: MatchStateEvent) => {
        if (ev.status === 'STOPPED') {
          clearTimeout(timer);
          runner.off('state', check);
          resolve();
        } else if (ev.status === 'ERROR') {
          clearTimeout(timer);
          runner.off('state', check);
          reject(new Error(`Unexpected ERROR: ${ev.matchError ?? ev.detail}`));
        }
      };
      if (runner.getStatus() === 'STOPPED') {
        clearTimeout(timer);
        resolve();
        return;
      }
      runner.on('state', check);
    });

    // Also ensure calling stop() concurrently / afterwards settles cleanly without ERROR
    await runner.stop();

    expect(runner.getStatus()).toBe('STOPPED');
    expect(events.some((e) => e.status === 'ERROR')).toBe(false);
    expect(events.map((e) => e.status)).toEqual([
      'WAITING_FOR_CLIENTS',
      'REPLAYING_DEMO',
      'SYNC_BARRIER',
      'LIVE',
      'STOPPED',
    ]);
    for (const pid of pids) {
      expect(isPidAlive(pid)).toBe(false);
    }
    expect(fs.readdirSync(tempBaseDir)).toEqual([]);
  });

  it('transitions cleanly to STOPPED (never ERROR) when AI worker exits with code 0 during LIVE just before spring-dedicated exits 0', async () => {
    const stubRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'within-reason-stub-ai-first-exit-'));
    const tempBaseDir = path.join(stubRoot, 'matches');
    const barDir = path.join(stubRoot, 'bar');
    const widgetPath = path.join(stubRoot, 'within_reason_ai_worker.lua');
    fs.mkdirSync(tempBaseDir, { recursive: true });
    fs.mkdirSync(path.join(barDir, 'engine', 'recoil_2026.09.03'), { recursive: true });
    fs.writeFileSync(widgetPath, '-- stub widget\n', 'utf8');

    // Dedicated reaches LIVE at 0.25s and exits cleanly at 0.70s (after worker already exited 0 at 0.40s)
    const stubDedicated = path.join(stubRoot, 'stub-dedicated-delayed-exit.sh');
    fs.writeFileSync(
      stubDedicated,
      [
        '#!/usr/bin/env sh',
        'echo "[BarResume] STATE=WAITING_FOR_CLIENTS expected=2"',
        'sleep 0.15',
        'echo "[BarResume] STATE=REPLAYING_DEMO targetFrame=100"',
        'sleep 0.05',
        'echo "[BarResume] STATE=SYNC_BARRIER frame=100 synced=2/2"',
        'sleep 0.05',
        'echo "[BarResume] STATE=LIVE frame=100"',
        'sleep 0.45',
        'exit 0',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    // Worker exits cleanly with code=0 at 0.35s (during LIVE, BEFORE dedicated exits 0)
    const stubHeadless = path.join(stubRoot, 'stub-headless-clean-exit.sh');
    fs.writeFileSync(
      stubHeadless,
      [
        '#!/usr/bin/env sh',
        'sleep 0.35',
        'echo "[VFS] [SpringVFS::DeleteArchives]"',
        'exit 0',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    cleanups.push(async () => {
      fs.rmSync(stubRoot, { recursive: true, force: true });
    });

    const runner = new MatchRunner({
      barDataDir: barDir,
      assetCacheDir: path.join(stubRoot, 'cache'),
      dedicatedBin: stubDedicated,
      headlessBin: stubHeadless,
      aiWorkerWidgetPath: widgetPath,
      tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 500,
      workerSpawnStaggerMs: 0,
    });
    cleanups.push(() => runner.stop());

    const events: MatchStateEvent[] = [];
    runner.on('state', (ev: MatchStateEvent) => {
      events.push(ev);
    });

    await runner.start({
      roomId: 'stub-room-ai-first',
      engineVersion: '2026.09.03',
      targetFrame: 100,
      demoBuffer: Buffer.from('stub-demo'),
      resumeConfig: {
        hostPort: 9453,
        slots: [
          { playerNum: 0, role: 'human', newName: 'Alice', password: 'pw0', teamId: 0 },
          { playerNum: 1, role: 'ai', teamId: 1, aiShortName: 'BARb' },
        ],
        aiWorkers: [
          { workerIndex: 0, playerNum: 10, name: 'AI_0', password: 'ai0', assignedTeams: [1] },
        ],
      },
    });

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`Timed out waiting for STOPPED. Events: ${JSON.stringify(events)}`)),
        5_000,
      );
      const check = (ev: MatchStateEvent) => {
        if (ev.status === 'STOPPED') {
          clearTimeout(timer);
          runner.off('state', check);
          resolve();
        } else if (ev.status === 'ERROR') {
          clearTimeout(timer);
          runner.off('state', check);
          reject(new Error(`Unexpected ERROR: ${ev.matchError ?? ev.detail}`));
        }
      };
      if (runner.getStatus() === 'STOPPED') {
        clearTimeout(timer);
        resolve();
        return;
      }
      runner.on('state', check);
    });

    await runner.stop();
    expect(runner.getStatus()).toBe('STOPPED');
    expect(events.some((e) => e.status === 'ERROR')).toBe(false);
    expect(events.map((e) => e.status)).toEqual([
      'WAITING_FOR_CLIENTS',
      'REPLAYING_DEMO',
      'SYNC_BARRIER',
      'LIVE',
      'STOPPED',
    ]);
  });

  it('auto-downloads missing map into assetCacheDir via pr-downloader with BAR PRD_* env and merges maps/packages symlinks into worker dirs', async () => {
    const stubRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'within-reason-asset-cache-'));
    const tempBaseDir = path.join(stubRoot, 'matches');
    const barDir = path.join(stubRoot, 'bar');
    const engineDir = path.join(barDir, 'engine', 'recoil_2026.09.03');
    const assetCacheDir = path.join(stubRoot, 'cache', 'data');
    const widgetPath = path.join(stubRoot, 'within_reason_ai_worker.lua');
    const prLogPath = path.join(stubRoot, 'pr-downloader.log');

    fs.mkdirSync(tempBaseDir, { recursive: true });
    fs.mkdirSync(path.join(barDir, 'maps'), { recursive: true });
    fs.mkdirSync(path.join(barDir, 'packages'), { recursive: true });
    fs.mkdirSync(path.join(barDir, 'pool', '00'), { recursive: true });
    fs.mkdirSync(path.join(barDir, 'rapid', 'repos-cdn.beyondallreason.dev', 'byar'), {
      recursive: true,
    });
    fs.mkdirSync(engineDir, { recursive: true });
    fs.mkdirSync(path.join(assetCacheDir, 'maps'), { recursive: true });
    fs.mkdirSync(path.join(assetCacheDir, 'packages'), { recursive: true });
    fs.writeFileSync(widgetPath, '-- stub widget\n', 'utf8');

    // Existing map + duplicate + cached package in barDir / assetCacheDir
    const existingMapBar = path.join(barDir, 'maps', 'existing_map_v1.sd7');
    const existingMapCacheDup = path.join(assetCacheDir, 'maps', 'existing_map_v1.sd7');
    const cachedOtherMap = path.join(assetCacheDir, 'maps', 'cached_other_v1.sd7');
    fs.writeFileSync(existingMapBar, 'bar-map', 'utf8');
    fs.writeFileSync(existingMapCacheDup, 'dup-map', 'utf8');
    fs.writeFileSync(cachedOtherMap, 'other-map', 'utf8');
    fs.writeFileSync(path.join(barDir, 'packages', 'bar_pkg.sdp'), 'bar-pkg', 'utf8');
    fs.writeFileSync(path.join(assetCacheDir, 'packages', 'cache_pkg.sdp'), 'cache-pkg', 'utf8');
    fs.writeFileSync(path.join(barDir, 'pool', '00', 'chunk.gz'), 'chunk', 'utf8');

    // Auto-detected pr-downloader at <barDataDir>/engine/recoil_<version>/pr-downloader
    const autoPrDownloader = path.join(engineDir, 'pr-downloader');
    fs.writeFileSync(
      autoPrDownloader,
      [
        '#!/usr/bin/env sh',
        'set -eu',
        `printf 'ARGS=%s\\n' "$*" >> "${prLogPath}"`,
        `printf 'PRD_HTTP_SEARCH_URL=%s\\n' "\${PRD_HTTP_SEARCH_URL:-}" >> "${prLogPath}"`,
        `printf 'PRD_RAPID_USE_STREAMER=%s\\n' "\${PRD_RAPID_USE_STREAMER:-}" >> "${prLogPath}"`,
        `printf 'PRD_RAPID_REPO_MASTER=%s\\n' "\${PRD_RAPID_REPO_MASTER:-}" >> "${prLogPath}"`,
        'writepath=""',
        'prev=""',
        'for arg in "$@"; do',
        '  if [ "$prev" = "--filesystem-writepath" ]; then writepath="$arg"; fi',
        '  prev="$arg"',
        'done',
        'mkdir -p "$writepath/maps"',
        'printf "downloaded-map" > "$writepath/maps/aurelia_v4.1.sd7"',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const stubDedicated = path.join(stubRoot, 'stub-dedicated.sh');
    fs.writeFileSync(
      stubDedicated,
      [
        '#!/usr/bin/env sh',
        'trap "exit 0" TERM INT',
        'echo "[BarResume] STATE=WAITING_FOR_CLIENTS expected=2"',
        'while true; do sleep 0.1; done',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const stubHeadless = path.join(stubRoot, 'stub-headless.sh');
    fs.writeFileSync(
      stubHeadless,
      [
        '#!/usr/bin/env sh',
        'trap "exit 0" TERM INT',
        'while true; do sleep 0.1; done',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    cleanups.push(async () => {
      fs.rmSync(stubRoot, { recursive: true, force: true });
    });

    const runner = new MatchRunner({
      barDataDir: barDir,
      assetCacheDir,
      dedicatedBin: stubDedicated,
      headlessBin: stubHeadless,
      aiWorkerWidgetPath: widgetPath,
      tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 500,
    });
    cleanups.push(() => runner.stop());

    const downloadEvents: MatchStateEvent[] = [];
    runner.on('state', (ev: MatchStateEvent) => {
      downloadEvents.push(ev);
    });

    await runner.start({
      roomId: 'cache-test-room',
      engineVersion: '2026.09.03',
      mapName: 'Aurelia v4.1',
      targetFrame: 100,
      demoBuffer: Buffer.from('stub-demo'),
      resumeConfig: {
        hostPort: 9453,
        slots: [
          { playerNum: 0, role: 'human', newName: 'Alice', password: 'pw0', teamId: 0 },
          { playerNum: 1, role: 'ai', teamId: 1, aiShortName: 'BARb' },
        ],
        aiWorkers: [
          { workerIndex: 0, playerNum: 10, name: 'AI_0', password: 'ai0', assignedTeams: [1] },
        ],
      },
    });

    expect(
      downloadEvents.some(
        (ev) =>
          ev.status === 'WAITING_FOR_CLIENTS' &&
          ev.detail === 'Downloading missing map Aurelia v4.1...',
      ),
    ).toBe(true);

    const prLog = fs.readFileSync(prLogPath, 'utf8');
    expect(prLog).toContain(`--filesystem-writepath ${assetCacheDir}`);
    expect(prLog).toContain('--download-map Aurelia v4.1');
    expect(prLog).toContain('PRD_HTTP_SEARCH_URL=https://files-cdn.beyondallreason.dev/find');
    expect(prLog).toContain('PRD_RAPID_USE_STREAMER=false');
    expect(prLog).toContain('PRD_RAPID_REPO_MASTER=https://repos-cdn.beyondallreason.dev/repos.gz');

    // barDir/maps remained untouched (no aurelia_v4.1.sd7 there)
    expect(fs.readdirSync(path.join(barDir, 'maps'))).toEqual(['existing_map_v1.sd7']);

    // Worker directory has a real merged maps/ directory with symlinks from both barDir and assetCacheDir
    const workDir = runner.getWorkDir()!;
    const workerMapsDir = path.join(workDir, 'worker-0', 'maps');
    expect(fs.lstatSync(workerMapsDir).isDirectory()).toBe(true);
    expect(fs.lstatSync(workerMapsDir).isSymbolicLink()).toBe(false);
    expect(fs.readlinkSync(path.join(workerMapsDir, 'existing_map_v1.sd7'))).toBe(existingMapBar);
    expect(fs.readlinkSync(path.join(workerMapsDir, 'cached_other_v1.sd7'))).toBe(cachedOtherMap);
    expect(fs.readlinkSync(path.join(workerMapsDir, 'aurelia_v4.1.sd7'))).toBe(
      path.join(assetCacheDir, 'maps', 'aurelia_v4.1.sd7'),
    );

    // Packages merged from both barDir and assetCacheDir
    const workerPkgsDir = path.join(workDir, 'worker-0', 'packages');
    expect(fs.lstatSync(workerPkgsDir).isDirectory()).toBe(true);
    expect(fs.lstatSync(workerPkgsDir).isSymbolicLink()).toBe(false);
    expect(fs.readlinkSync(path.join(workerPkgsDir, 'bar_pkg.sdp'))).toBe(
      path.join(barDir, 'packages', 'bar_pkg.sdp'),
    );
    expect(fs.readlinkSync(path.join(workerPkgsDir, 'cache_pkg.sdp'))).toBe(
      path.join(assetCacheDir, 'packages', 'cache_pkg.sdp'),
    );

    // Verify high-bandwidth catch-up settings in server/springsettings.cfg and worker-0/springsettings.cfg
    const serverCfg = fs.readFileSync(path.join(workDir, 'server', 'springsettings.cfg'), 'utf8');
    for (const line of [
      'LinkOutgoingBandwidth = 2097152',
      'LinkIncomingMaxPacketRate = 4096',
      'LinkIncomingPeakBandwidth = 2097152',
      'LinkIncomingSustainedBandwidth = 2097152',
      'MaximumTransmissionUnit = 0',
      'ServerSleepTime = 1',
    ]) {
      expect(serverCfg).toContain(line);
    }

    const workerCfg = fs.readFileSync(path.join(workDir, 'worker-0', 'springsettings.cfg'), 'utf8');
    for (const line of [
      'LuaUI = 1',
      'LogFlush = 1',
      'RecordDemo = 0',
      'UseNetMessageSmoothingBuffer = 0',
      'LinkIncomingMaxPacketRate = 4096',
      'LinkIncomingPeakBandwidth = 2097152',
      'LinkIncomingSustainedBandwidth = 2097152',
      'LinkOutgoingBandwidth = 524288',
      'MaximumTransmissionUnit = 0',
      'VSync = 0',
      'MaxParticles = 0',
      'MaxNanoParticles = 0',
      'Shadows = 0',
      'GrassDetail = 0',
      'GroundDecals = 0',
      'Water = 0',
    ]) {
      expect(workerCfg).toContain(line);
    }

    await runner.stop();

    // Second start with the same map in assetCacheDir must NOT invoke pr-downloader again
    fs.rmSync(prLogPath);
    await runner.start({
      roomId: 'cache-test-room-2',
      engineVersion: '2026.09.03',
      mapName: 'Aurelia v4.1',
      targetFrame: 100,
      demoBuffer: Buffer.from('stub-demo'),
      resumeConfig: {
        hostPort: 9453,
        slots: [
          { playerNum: 0, role: 'human', newName: 'Alice', password: 'pw0', teamId: 0 },
          { playerNum: 1, role: 'ai', teamId: 1, aiShortName: 'BARb' },
        ],
        aiWorkers: [
          { workerIndex: 0, playerNum: 10, name: 'AI_0', password: 'ai0', assignedTeams: [1] },
        ],
      },
    });
    expect(fs.existsSync(prLogPath)).toBe(false);
    await runner.stop();
  });

  it('preserves original matchError when stop() is called after an unexpected ERROR and shares cleanup promise', async () => {
    const stubRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'within-reason-stub-err-'));
    const tempBaseDir = path.join(stubRoot, 'matches');
    const barDir = path.join(stubRoot, 'bar');
    fs.mkdirSync(tempBaseDir, { recursive: true });
    fs.mkdirSync(path.join(barDir, 'engine', 'recoil_2026.09.03'), { recursive: true });

    const stubDedicated = path.join(stubRoot, 'stub-dedicated-desync.sh');
    fs.writeFileSync(
      stubDedicated,
      [
        '#!/usr/bin/env sh',
        'echo "[BarResume] STATE=WAITING_FOR_CLIENTS expected=1"',
        'sleep 0.1',
        'echo "[BarResume] STATE=LIVE frame=100"',
        'sleep 0.05',
        'echo "[BarResume] DESYNC frame=105"',
        'sleep 0.5',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    cleanups.push(async () => {
      fs.rmSync(stubRoot, { recursive: true, force: true });
    });

    const runner = new MatchRunner({
      barDataDir: barDir,
      dedicatedBin: stubDedicated,
      tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 300,
    });
    cleanups.push(() => runner.stop());

    const errorEvents: MatchStateEvent[] = [];
    runner.on('state', (ev: MatchStateEvent) => {
      if (ev.status === 'ERROR') {
        errorEvents.push(ev);
      }
    });

    await runner.start({
      roomId: 'err-preserve-room',
      engineVersion: '2026.09.03',
      targetFrame: 100,
      demoBuffer: Buffer.from('stub-demo'),
      resumeConfig: {
        hostPort: 9454,
        slots: [{ playerNum: 0, role: 'human', newName: 'Alice', password: 'pw0', teamId: 0 }],
      },
    });

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for ERROR')), 5_000);
      if (runner.getStatus() === 'ERROR') {
        clearTimeout(timer);
        resolve();
        return;
      }
      runner.on('state', (ev: MatchStateEvent) => {
        if (ev.status === 'ERROR') {
          clearTimeout(timer);
          resolve();
        }
      });
    });

    // Calling stop() after ERROR must NOT emit a second generic 'Match failed' event
    await runner.stop();
    expect(runner.getStatus()).toBe('ERROR');
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0].matchError).toBe('Desync detected at frame 105');
    expect(fs.readdirSync(tempBaseDir)).toEqual([]);
  });

  it('parses telemetry events (CLIENT_CONNECTED, CLIENT_DISCONNECTED, SYNC_BARRIER, AI_ATTACHED, AI_ALIVE, Downloading missing), suppresses LIVE_SYNC spam, sanitizes secrets, caps ring buffer at 30, and resets on STOPPED/start', async () => {
    // Sanitization unit checks
    expect(sanitizeTelemetryLogLine('[GameServer] added spectator with password "sample-pass"'))
      .toBe('[GameServer] added spectator with password [REDACTED]');
    expect(sanitizeTelemetryLogLine('[CDemoRecorder] SetupText="encoded-script"'))
      .toBe('[CDemoRecorder] SetupText=[REDACTED]');
    expect(
      sanitizeTelemetryLogLine(
        '\x1b[32m[BarResume] CLIENT_CONNECTED player=0 name=Alice password=supersecret token=tok123\x1b[0m',
      ),
    ).toBe(
      '[BarResume] CLIENT_CONNECTED player=0 name=Alice password=[REDACTED] token=[REDACTED]',
    );
    expect(
      sanitizeTelemetryLogLine(
        'GET /api/rooms/abc/launch?token=secret-jwt&foo=1 Authorization: Bearer my-secret-token',
      ),
    ).toBe(
      'GET /api/rooms/abc/launch?token=[REDACTED]&foo=1 Authorization: Bearer [REDACTED]',
    );

    const stubRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'within-reason-stub-telemetry-'));
    const tempBaseDir = path.join(stubRoot, 'matches');
    const barDir = path.join(stubRoot, 'bar');
    fs.mkdirSync(tempBaseDir, { recursive: true });
    fs.mkdirSync(path.join(barDir, 'engine', 'recoil_2026.09.03'), { recursive: true });

    // Emit >30 telemetry lines including CLIENT_CONNECTED, CLIENT_DISCONNECTED, SYNC_BARRIER, AI_ATTACHED, AI_ALIVE, and high-frequency LIVE_SYNC
    const stubLines: string[] = [
      '#!/usr/bin/env sh',
      'trap "exit 0" TERM INT',
      'echo "[BarResume] STATE=WAITING_FOR_CLIENTS expected=2"',
      'sleep 0.05',
      'echo "[BarResume] CLIENT_CONNECTED player=0 name=Alice MyPasswd=topsecret123"',
      'echo "[BarResume] CLIENT_CONNECTED player=1 name=Bob"',
      'echo "[BarResume] CLIENT_DISCONNECTED player=1"',
      'echo "Downloading missing map Kings Assault v1.3..."',
      'echo "[BarResume] STATE=REPLAYING_DEMO targetFrame=9000"',
      'echo "[BarResume] STATE=SYNC_BARRIER frame=9000 synced=1/2"',
      'echo "[BarResume] STATE=SYNC_BARRIER frame=9000 synced=2/2"',
    ];
    for (let i = 0; i < 30; i++) {
      stubLines.push(`echo "[BarResume] AI_ATTACHED player=10 ai=${i} team=${i} name=BARb_${i}"`);
    }
    stubLines.push('echo "[BarResume] AI_ALIVE player=10 ai=0 team=0"');
    stubLines.push('echo "[BarResume] STATE=LIVE frame=9000"');
    stubLines.push('echo "[BarResume] LIVE_SYNC frame=9001 checksum=0x12345678"');
    stubLines.push('echo "[BarResume] LIVE_SYNC frame=9002 checksum=0xabcdef01"');
    stubLines.push('while true; do sleep 0.05; done');

    const stubDedicated = path.join(stubRoot, 'stub-dedicated-telemetry.sh');
    fs.writeFileSync(stubDedicated, stubLines.join('\n') + '\n', { mode: 0o755 });

    cleanups.push(async () => {
      fs.rmSync(stubRoot, { recursive: true, force: true });
    });

    const runner = new MatchRunner({
      barDataDir: barDir,
      dedicatedBin: stubDedicated,
      tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 300,
    });
    cleanups.push(() => runner.stop());

    const telemetryEvents: MatchTelemetry[] = [];
    runner.on('telemetry', (t: MatchTelemetry) => {
      telemetryEvents.push(t);
    });

    await runner.start({
      roomId: 'telemetry-room',
      engineVersion: '2026.09.03',
      targetFrame: 9000,
      demoBuffer: Buffer.from('stub-demo'),
      resumeConfig: {
        hostPort: 9455,
        slots: [
          { playerNum: 0, role: 'human', newName: 'Alice', password: 'pw0', teamId: 0 },
          { playerNum: 1, role: 'human', newName: 'Bob', password: 'pw1', teamId: 1 },
        ],
      },
    });

    // Wait until LIVE_SYNC frame=9002 has been processed
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Timed out waiting for LIVE_SYNC')),
        5_000,
      );
      const check = (ev: MatchStateEvent) => {
        if (ev.status === 'LIVE' && ev.currentFrame === 9002) {
          clearTimeout(timer);
          runner.off('state', check);
          resolve();
        }
      };
      runner.on('state', check);
    });

    const snap = runner.getTelemetry();
    expect(snap.connectedPlayerNums).toEqual([0]); // player 1 disconnected
    expect(snap.syncProgress).toBeNull(); // cleared upon reaching LIVE
    expect(snap.recentLogs.length).toBe(30); // ring buffer capped at 30
    expect(snap.recentLogs.some((l) => l.includes('LIVE_SYNC'))).toBe(false);
    expect(snap.recentLogs.some((l) => l.includes('AI_ALIVE'))).toBe(true);
    expect(snap.recentLogs.some((l) => l.includes('STATE=LIVE'))).toBe(true);

    // Check intermediate telemetry snapshots captured syncProgress and redacted password
    const syncBarrierSnap = telemetryEvents.find(
      (t) => t.syncProgress?.frame === 9000 && t.syncProgress?.synced === 1,
    );
    expect(syncBarrierSnap?.syncProgress).toEqual({
      frame: 9000,
      synced: 1,
      total: 2,
    });
    const connectSnap = telemetryEvents.find((t) =>
      t.recentLogs.some((l) => l.includes('CLIENT_CONNECTED player=0')),
    );
    expect(
      connectSnap?.recentLogs.some((l) => l.includes('topsecret123')),
    ).toBe(false);
    expect(
      connectSnap?.recentLogs.some((l) => l.includes('MyPasswd=[REDACTED]')),
    ).toBe(true);

    // stop() resets telemetry cleanly
    await runner.stop();
    expect(runner.getTelemetry()).toEqual({
      connectedPlayerNums: [],
      playerStates: {},
      syncProgress: null,
      recentLogs: [],
    });
  });

  it('broadcasts live telemetry (connectedPlayerNums, syncProgress, recentLogs) over WebSocket via createServerApp', async () => {
    const stubRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'within-reason-ws-telemetry-'));
    const tempBaseDir = path.join(stubRoot, 'matches');
    const barDir = path.join(stubRoot, 'bar');
    fs.mkdirSync(tempBaseDir, { recursive: true });
    fs.mkdirSync(path.join(barDir, 'engine', 'recoil_2026.09.03'), { recursive: true });

    const stubDedicated = path.join(stubRoot, 'stub-dedicated-ws-telemetry.sh');
    fs.writeFileSync(
      stubDedicated,
      [
        '#!/usr/bin/env sh',
        'trap "exit 0" TERM INT',
        'echo "[BarResume] STATE=WAITING_FOR_CLIENTS expected=1"',
        'sleep 0.08',
        'echo "[BarResume] CLIENT_CONNECTED player=0 name=HostPlayer"',
        'sleep 0.05',
        'echo "[BarResume] STATE=SYNC_BARRIER frame=150 synced=1/2"',
        'while true; do sleep 0.05; done',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const demoBuffer = buildSyntheticResumeSdfz(600);
    const serverApp = createServerApp({
      hostSecret: 'ws-telemetry-secret',
      hostPort: await pickFreeUdpPort(),
      barDataDir: barDir,
      matchRunnerOptions: {
        barDataDir: barDir,
        dedicatedBin: stubDedicated,
        tempBaseDir,
        startupTimeoutMs: 5_000,
        stopGraceMs: 300,
      },
    });
    cleanups.push(async () => {
      await serverApp.close();
      fs.rmSync(stubRoot, { recursive: true, force: true });
    });

    await new Promise<void>((resolve) => {
      serverApp.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = serverApp.server.address() as AddressInfo;

    const form = new FormData();
    form.append('replay', new Blob([new Uint8Array(demoBuffer)]), 'match.sdfz');
    form.append('passcode', 'telepass');
    form.append('targetFrame', '150');
    const createRes = await fetch(`http://127.0.0.1:${addr.port}/api/rooms`, {
      method: 'POST',
      headers: { 'x-host-secret': 'ws-telemetry-secret' },
      body: form,
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
    };

    const ws = new WebSocket(
      `ws://127.0.0.1:${addr.port}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    const messages: ServerWsMessage[] = [];
    ws.on('message', (d) => {
      messages.push(JSON.parse(d.toString('utf8')) as ServerWsMessage);
    });
    cleanups.push(async () => {
      ws.close();
    });

    const waitFor = (pred: (m: ServerWsMessage) => boolean) =>
      new Promise<ServerWsMessage>((resolve, reject) => {
        const hit = messages.find(pred);
        if (hit) {
          resolve(hit);
          return;
        }
        const t = setTimeout(
          () => reject(new Error('Timed out waiting for WS telemetry message')),
          5_000,
        );
        const onMsg = (d: WebSocket.RawData) => {
          const parsed = JSON.parse(d.toString('utf8')) as ServerWsMessage;
          if (pred(parsed)) {
            clearTimeout(t);
            ws.off('message', onMsg);
            resolve(parsed);
          }
        };
        ws.on('message', onMsg);
      });

    await waitFor((m) => m.type === 'room_state');
    ws.send(JSON.stringify({ type: 'claim_slot', playerNum: 0 }));
    await waitFor(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.some((s) => s.playerNum === 0 && s.mode === 'human'),
    );
    ws.send(JSON.stringify({ type: 'start_match' }));

    const syncMsg = await waitFor(
      (m) =>
        m.type === 'room_state' &&
        m.state.matchStatus === 'SYNC_BARRIER' &&
        m.state.matchTelemetry?.syncProgress?.synced === 1,
    );
    if (syncMsg.type !== 'room_state') throw new Error('unexpected');
    expect(syncMsg.state.matchTelemetry?.connectedPlayerNums).toEqual([0]);
    expect(syncMsg.state.matchTelemetry?.syncProgress).toEqual({
      frame: 150,
      synced: 1,
      total: 2,
    });
    expect(
      syncMsg.state.matchTelemetry?.recentLogs.some((l) =>
        l.includes('CLIENT_CONNECTED player=0'),
      ),
    ).toBe(true);

    ws.send(JSON.stringify({ type: 'stop_match' }));
    const stoppedMsg = await waitFor(
      (m) =>
        m.type === 'room_state' &&
        m.state.matchStatus === 'STOPPED' &&
        m.state.matchTelemetry?.connectedPlayerNums.length === 0,
    );
    if (stoppedMsg.type !== 'room_state') throw new Error('unexpected');
    expect(stoppedMsg.state.matchTelemetry).toEqual({
      connectedPlayerNums: [],
      playerStates: {},
      syncProgress: null,
      recentLogs: [],
    });
  });

  it('resolves engineDir in precedence order and supports clean-container operation with fresh barDataDir === assetCacheDir', async () => {
    const prevEngineDir = process.env.BAR_ENGINE_DIR;
    const prevEnginesRoot = process.env.BAR_ENGINES_ROOT;
    try {
      process.env.BAR_ENGINE_DIR = '/env/engine-dir';
      process.env.BAR_ENGINES_ROOT = '/env/engines-root';

      expect(resolveEngineDir('/bar/data', '2026.09.03', '/opt/override')).toBe(
        path.resolve('/opt/override'),
      );
      expect(resolveEngineDir('/bar/data', '2026.09.03')).toBe(
        path.resolve('/env/engine-dir'),
      );

      delete process.env.BAR_ENGINE_DIR;
      expect(resolveEngineDir('/bar/data', '2026.09.03')).toBe(
        path.join(path.resolve('/env/engines-root'), 'recoil_2026.09.03'),
      );
      expect(resolveEngineDir('/bar/data', 'recoil_2026.09.03')).toBe(
        path.join(path.resolve('/env/engines-root'), 'recoil_2026.09.03'),
      );

      delete process.env.BAR_ENGINES_ROOT;
      expect(resolveEngineDir('/bar/data', '2026.09.03')).toBe(
        path.join('/bar/data', 'engine', 'recoil_2026.09.03'),
      );
    } finally {
      if (prevEngineDir === undefined) {
        delete process.env.BAR_ENGINE_DIR;
      } else {
        process.env.BAR_ENGINE_DIR = prevEngineDir;
      }
      if (prevEnginesRoot === undefined) {
        delete process.env.BAR_ENGINES_ROOT;
      } else {
        process.env.BAR_ENGINES_ROOT = prevEnginesRoot;
      }
    }

    const stubRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'within-reason-clean-container-'));
    const tempBaseDir = path.join(stubRoot, 'matches');
    const freshDataCache = path.join(stubRoot, 'fresh-data-cache');
    const engineDir = path.join(stubRoot, 'opt-engine');
    const widgetPath = path.join(stubRoot, 'within_reason_ai_worker.lua');
    const prLogPath = path.join(stubRoot, 'pr-downloader.log');

    fs.mkdirSync(tempBaseDir, { recursive: true });
    fs.mkdirSync(path.join(engineDir, 'AI', 'Skirmish', 'BARb', 'stable'), {
      recursive: true,
    });
    fs.mkdirSync(path.join(engineDir, 'base'), { recursive: true });
    fs.writeFileSync(
      path.join(engineDir, 'AI', 'Skirmish', 'BARb', 'stable', 'AIInfo.lua'),
      '-- barb\n',
      'utf8',
    );
    fs.writeFileSync(path.join(engineDir, 'base', 'springcontent.sdz'), 'base', 'utf8');
    fs.writeFileSync(widgetPath, '-- stub widget\n', 'utf8');

    const stubPrDownloader = path.join(engineDir, 'pr-downloader');
    fs.writeFileSync(
      stubPrDownloader,
      [
        '#!/usr/bin/env sh',
        'set -eu',
        `printf 'ARGS=%s\\n' "$*" >> "${prLogPath}"`,
        `printf 'PRD_HTTP_SEARCH_URL=%s\\n' "\${PRD_HTTP_SEARCH_URL:-}" >> "${prLogPath}"`,
        `printf 'PRD_RAPID_USE_STREAMER=%s\\n' "\${PRD_RAPID_USE_STREAMER:-}" >> "${prLogPath}"`,
        `printf 'PRD_RAPID_REPO_MASTER=%s\\n' "\${PRD_RAPID_REPO_MASTER:-}" >> "${prLogPath}"`,
        'writepath=""',
        'prev=""',
        'for arg in "$@"; do',
        '  if [ "$prev" = "--filesystem-writepath" ]; then writepath="$arg"; fi',
        '  prev="$arg"',
        'done',
        'mkdir -p "$writepath/maps" "$writepath/packages" "$writepath/pool/00" "$writepath/rapid/repos-cdn.beyondallreason.dev/byar"',
        'printf "downloaded-map" > "$writepath/maps/aurelia_v4.1.sd7"',
        'printf "downloaded-pkg" > "$writepath/packages/gamepkg.sdp"',
        'printf "downloaded-chunk" > "$writepath/pool/00/chunk.gz"',
        'printf "downloaded-rapid" > "$writepath/rapid/repos-cdn.beyondallreason.dev/byar/versions.gz"',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const stubDedicated = path.join(stubRoot, 'stub-dedicated.sh');
    fs.writeFileSync(
      stubDedicated,
      [
        '#!/usr/bin/env sh',
        'trap "exit 0" TERM INT',
        'echo "[BarResume] STATE=WAITING_FOR_CLIENTS expected=2"',
        'while true; do sleep 0.1; done',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const stubHeadless = path.join(engineDir, 'spring-headless');
    fs.writeFileSync(
      stubHeadless,
      [
        '#!/usr/bin/env sh',
        'trap "exit 0" TERM INT',
        'while true; do sleep 0.1; done',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    cleanups.push(async () => {
      fs.rmSync(stubRoot, { recursive: true, force: true });
    });

    // When barDataDir !== assetCacheDir and barDataDir does not exist, start() still rejects
    const missingBarRunner = new MatchRunner({
      barDataDir: path.join(stubRoot, 'missing-bar-dir'),
      assetCacheDir: path.join(stubRoot, 'other-cache-dir'),
      engineDir,
      dedicatedBin: stubDedicated,
      aiWorkerWidgetPath: widgetPath,
      tempBaseDir,
    });
    await expect(
      missingBarRunner.start({
        roomId: 'missing-bar-room',
        engineVersion: '2026.09.03',
        targetFrame: 100,
        demoBuffer: Buffer.from('stub-demo'),
        resumeConfig: {
          hostPort: 9456,
          slots: [{ playerNum: 0, role: 'human', newName: 'Alice', password: 'pw0', teamId: 0 }],
        },
      }),
    ).rejects.toThrow('BAR data directory not found');

    expect(fs.existsSync(freshDataCache)).toBe(false);

    const runner = new MatchRunner({
      barDataDir: freshDataCache,
      assetCacheDir: freshDataCache,
      engineDir,
      dedicatedBin: stubDedicated,
      aiWorkerWidgetPath: widgetPath,
      tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 500,
    });
    cleanups.push(() => runner.stop());

    const statuses: MatchStatus[] = [];
    runner.on('state', (ev: MatchStateEvent) => {
      statuses.push(ev.status);
    });

    await runner.start({
      roomId: 'clean-container-room',
      engineVersion: '2026.09.03',
      mapName: 'Aurelia v4.1',
      gameType: 'Beyond All Reason test-12345',
      targetFrame: 100,
      demoBuffer: Buffer.from('stub-demo'),
      resumeConfig: {
        hostPort: 9457,
        slots: [
          { playerNum: 0, role: 'human', newName: 'Alice', password: 'pw0', teamId: 0 },
          { playerNum: 1, role: 'ai', teamId: 1, aiShortName: 'BARb' },
        ],
        aiWorkers: [
          { workerIndex: 0, playerNum: 10, name: 'AI_0', password: 'ai0', assignedTeams: [1] },
        ],
      },
    });

    expect(runner.getStatus()).toBe('WAITING_FOR_CLIENTS');
    expect(statuses).toContain('WAITING_FOR_CLIENTS');
    expect(runner.getWorkerCount()).toBe(1);

    // freshDataCache was auto-created and does NOT contain an engine/ directory
    expect(fs.existsSync(freshDataCache)).toBe(true);
    expect(fs.existsSync(path.join(freshDataCache, 'engine'))).toBe(false);

    // pr-downloader was invoked with --filesystem-writepath, --download-game, --download-map, and BAR PRD_* env vars
    const prLog = fs.readFileSync(prLogPath, 'utf8');
    expect(prLog).toContain(`--filesystem-writepath ${freshDataCache}`);
    expect(prLog).toContain('--download-game Beyond All Reason test-12345');
    expect(prLog).toContain('--download-map Aurelia v4.1');
    expect(prLog).toContain('PRD_HTTP_SEARCH_URL=https://files-cdn.beyondallreason.dev/find');
    expect(prLog).toContain('PRD_RAPID_USE_STREAMER=false');
    expect(prLog).toContain('PRD_RAPID_REPO_MASTER=https://repos-cdn.beyondallreason.dev/repos.gz');

    // Worker isolation directory links downloaded assets + separate engineDir assets (AI, base)
    const workerDir = path.join(runner.getWorkDir()!, 'worker-0');
    expect(fs.readlinkSync(path.join(workerDir, 'maps', 'aurelia_v4.1.sd7'))).toBe(
      path.join(freshDataCache, 'maps', 'aurelia_v4.1.sd7'),
    );
    expect(fs.readlinkSync(path.join(workerDir, 'packages'))).toBe(
      path.join(freshDataCache, 'packages'),
    );
    expect(fs.readlinkSync(path.join(workerDir, 'pool'))).toBe(
      path.join(freshDataCache, 'pool'),
    );
    expect(fs.readlinkSync(path.join(workerDir, 'rapid'))).toBe(
      path.join(freshDataCache, 'rapid'),
    );
    expect(fs.readlinkSync(path.join(workerDir, 'AI'))).toBe(
      path.join(engineDir, 'AI'),
    );
    expect(fs.readlinkSync(path.join(workerDir, 'base'))).toBe(
      path.join(engineDir, 'base'),
    );

    await runner.stop();
    expect(runner.getStatus()).toBe('STOPPED');
  });

  it('sets 300s timeouts, isolates cache/paths, pre-seeds and persists ArchiveCache*.lua, and staggers multi-worker spawns', async () => {
    const stubRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'within-reason-worker-cache-'));
    const tempBaseDir = path.join(stubRoot, 'matches');
    const barDir = path.join(stubRoot, 'bar');
    const engineDir = path.join(barDir, 'engine', 'recoil_2026.09.03');
    const assetCacheDir = path.join(stubRoot, 'asset-cache');
    const widgetPath = path.join(stubRoot, 'within_reason_ai_worker.lua');
    const workerSeedLog = path.join(stubRoot, 'worker-seed.log');

    fs.mkdirSync(tempBaseDir, { recursive: true });
    fs.mkdirSync(engineDir, { recursive: true });
    fs.mkdirSync(path.join(barDir, 'cache'), { recursive: true });
    fs.mkdirSync(path.join(assetCacheDir, 'cache'), { recursive: true });
    fs.writeFileSync(widgetPath, '-- stub widget\n', 'utf8');

    // Seed ArchiveCache20.lua in assetCacheDir/cache/ (should take precedence over barDir/cache/)
    fs.writeFileSync(
      path.join(barDir, 'cache', 'ArchiveCache20.lua'),
      '-- fallback-from-bar-data\n',
      'utf8',
    );
    fs.writeFileSync(
      path.join(assetCacheDir, 'cache', 'ArchiveCache20.lua'),
      '-- pre-seeded-from-asset-cache\n',
      'utf8',
    );

    const stubDedicated = path.join(stubRoot, 'stub-dedicated.sh');
    fs.writeFileSync(
      stubDedicated,
      [
        '#!/usr/bin/env sh',
        'trap "exit 0" TERM INT',
        'echo "[BarResume] STATE=WAITING_FOR_CLIENTS expected=3"',
        'sleep 0.25',
        'echo "[BarResume] STATE=REPLAYING_DEMO targetFrame=100"',
        'sleep 0.05',
        'echo "[BarResume] STATE=LIVE frame=100"',
        'while true; do sleep 0.05; done',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const stubHeadless = path.join(stubRoot, 'stub-headless.sh');
    fs.writeFileSync(
      stubHeadless,
      [
        '#!/usr/bin/env sh',
        'trap "exit 0" TERM INT',
        'wname="$(basename "$(pwd)")"',
        `printf '%s:%s\\n' "$wname" "$(cat cache/ArchiveCache20.lua)" >> "${workerSeedLog}"`,
        'if [ "$wname" = "worker-0" ]; then',
        '  printf "%s\\n" "-- newly-generated-archive-cache" > cache/ArchiveCache20.lua',
        'fi',
        'while true; do sleep 0.05; done',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    cleanups.push(async () => {
      fs.rmSync(stubRoot, { recursive: true, force: true });
    });

    const runner = new MatchRunner({
      barDataDir: barDir,
      assetCacheDir,
      dedicatedBin: stubDedicated,
      headlessBin: stubHeadless,
      aiWorkerWidgetPath: widgetPath,
      tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 300,
      workerSpawnStaggerMs: 60,
    });
    cleanups.push(() => runner.stop());

    const livePromise = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for LIVE')), 5_000);
      const check = (ev: MatchStateEvent) => {
        if (ev.status === 'LIVE') {
          clearTimeout(timer);
          runner.off('state', check);
          resolve();
        } else if (ev.status === 'ERROR') {
          clearTimeout(timer);
          runner.off('state', check);
          reject(new Error(ev.matchError ?? ev.detail));
        }
      };
      runner.on('state', check);
    });

    const startMs = Date.now();
    await runner.start({
      roomId: 'worker-cache-room',
      engineVersion: '2026.09.03',
      targetFrame: 100,
      demoBuffer: Buffer.from('stub-demo'),
      resumeConfig: {
        hostPort: 9458,
        slots: [
          { playerNum: 0, role: 'human', newName: 'Alice', password: 'pw0', teamId: 0 },
          { playerNum: 1, role: 'ai', teamId: 1, aiShortName: 'BARb' },
          { playerNum: 2, role: 'ai', teamId: 2, aiShortName: 'BARb' },
        ],
        aiWorkers: [
          { workerIndex: 0, playerNum: 10, name: 'AI_0', password: 'ai0', assignedTeams: [1] },
          { workerIndex: 1, playerNum: 11, name: 'AI_1', password: 'ai1', assignedTeams: [2] },
        ],
      },
    });
    const elapsedMs = Date.now() - startMs;
    expect(elapsedMs).toBeGreaterThanOrEqual(50);

    const workDir = runner.getWorkDir()!;

    // 1. Server & worker springsettings.cfg timeouts bumped to 300
    const serverCfg = fs.readFileSync(path.join(workDir, 'server', 'springsettings.cfg'), 'utf8');
    expect(serverCfg).toContain('InitialNetworkTimeout = 300');
    expect(serverCfg).toContain('NetworkTimeout = 300');
    expect(serverCfg).toContain('ReconnectTimeout = 300');

    for (const idx of [0, 1]) {
      const wDir = path.join(workDir, `worker-${idx}`);
      const workerCfg = fs.readFileSync(path.join(wDir, 'springsettings.cfg'), 'utf8');
      expect(workerCfg).toContain('HangTimeout = 300');
      expect(workerCfg).toContain('InitialNetworkTimeout = 300');
      expect(workerCfg).toContain('NetworkTimeout = 300');
      expect(workerCfg).toContain('ReconnectTimeout = 300');

      // 2. cache/paths is an isolated per-process directory (never symlinked to shared cache)
      const pathsDir = path.join(wDir, 'cache', 'paths');
      expect(fs.lstatSync(pathsDir).isSymbolicLink()).toBe(false);
      expect(fs.lstatSync(pathsDir).isDirectory()).toBe(true);

      // Pre-seeded ArchiveCache20.lua is a regular copied file (not a symlink)
      const archiveCacheFile = path.join(wDir, 'cache', 'ArchiveCache20.lua');
      expect(fs.lstatSync(archiveCacheFile).isFile()).toBe(true);
      expect(fs.lstatSync(archiveCacheFile).isSymbolicLink()).toBe(false);
    }

    await livePromise;

    // Both workers observed the pre-seeded content on launch
    const seedLines = fs.readFileSync(workerSeedLog, 'utf8').trim().split('\n');
    expect(seedLines).toEqual([
      'worker-0:-- pre-seeded-from-asset-cache',
      'worker-1:-- pre-seeded-from-asset-cache',
    ]);

    // 3. Newly generated ArchiveCache20.lua in worker-0/cache/ persisted back to assetCacheDir/cache/
    const persisted = fs.readFileSync(
      path.join(assetCacheDir, 'cache', 'ArchiveCache20.lua'),
      'utf8',
    );
    expect(persisted).toBe('-- newly-generated-archive-cache\n');
    expect(
      fs
        .readdirSync(path.join(assetCacheDir, 'cache'))
        .filter((f) => f.includes('.tmp-')),
    ).toEqual([]);

    await runner.stop();

    // 4. Fallback to barDataDir/cache/ when assetCacheDir/cache/ has no ArchiveCache*.lua
    fs.rmSync(path.join(assetCacheDir, 'cache', 'ArchiveCache20.lua'));
    fs.rmSync(workerSeedLog);

    const runnerFallback = new MatchRunner({
      barDataDir: barDir,
      assetCacheDir,
      dedicatedBin: stubDedicated,
      headlessBin: stubHeadless,
      aiWorkerWidgetPath: widgetPath,
      tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 300,
      workerSpawnStaggerMs: 0,
    });
    cleanups.push(() => runnerFallback.stop());

    await runnerFallback.start({
      roomId: 'worker-cache-fallback-room',
      engineVersion: '2026.09.03',
      targetFrame: 100,
      demoBuffer: Buffer.from('stub-demo'),
      resumeConfig: {
        hostPort: 9459,
        slots: [
          { playerNum: 0, role: 'human', newName: 'Alice', password: 'pw0', teamId: 0 },
          { playerNum: 1, role: 'ai', teamId: 1, aiShortName: 'BARb' },
        ],
        aiWorkers: [
          { workerIndex: 0, playerNum: 10, name: 'AI_0', password: 'ai0', assignedTeams: [1] },
        ],
      },
    });
    await new Promise((r) => setTimeout(r, 150));
    expect(fs.readFileSync(workerSeedLog, 'utf8').trim()).toBe(
      'worker-0:-- fallback-from-bar-data',
    );
    await runnerFallback.stop();
    expect(
      fs.readFileSync(path.join(assetCacheDir, 'cache', 'ArchiveCache20.lua'), 'utf8'),
    ).toBe('-- newly-generated-archive-cache\n');
  });
});
