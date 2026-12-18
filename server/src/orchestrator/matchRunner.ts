import { type ChildProcess, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { MatchStatus, ResumeConfigJson } from '@bar-resume/shared';

import type { MatchController, MatchControllerContext } from '../index.js';
import {
  type AIWorkerTeamAssignment,
  DEFAULT_HOST_PORT,
} from '../rooms/roomManager.js';

export class MatchCancelledError extends Error {
  constructor(message = 'Match stopped during startup') {
    super(message);
    this.name = 'MatchCancelledError';
  }
}

export interface MatchStateEvent {
  status: MatchStatus;
  detail?: string;
  currentFrame?: number;
  targetFrame?: number;
  matchError?: string;
}

export interface MatchRunnerOptions {
  /** Directory containing BAR read-only assets (maps, packages, pool, rapid) and engine/recoil_<version>/ */
  barDataDir?: string;
  /** Path to patched spring-dedicated binary (defaults to repo engine-patch/build/spring-dedicated) */
  dedicatedBin?: string;
  /** Path to spring-headless binary (defaults to <barDataDir>/engine/recoil_<engineVersion>/spring-headless) */
  headlessBin?: string;
  /** Path to ai-worker/LuaUI/Widgets/bar_resume_ai_worker.lua */
  aiWorkerWidgetPath?: string;
  /** Base directory for per-match temporary isolation directories (defaults to os.tmpdir()) */
  tempBaseDir?: string;
  /** Timeout waiting for spring-dedicated to emit WAITING_FOR_CLIENTS (default 20000ms) */
  startupTimeoutMs?: number;
  /** Grace period between SIGTERM and SIGKILL on stop() (default 5000ms) */
  stopGraceMs?: number;
}

export interface MatchStartOptions {
  roomId?: string;
  engineVersion: string;
  targetFrame: number;
  demoBuffer: Buffer;
  resumeConfig: ResumeConfigJson;
  aiWorkerAssignments?: Map<number, AIWorkerTeamAssignment[]>;
}

interface TrackedChild {
  label: string;
  isDedicated: boolean;
  workerIndex?: number;
  proc: ChildProcess;
  pid: number;
}

const DEFAULT_STARTUP_TIMEOUT_MS = 20_000;
const DEFAULT_STOP_GRACE_MS = 5_000;
const SIGKILL_WAIT_MS = 2_000;
const MAX_RECENT_LOGS = 80;

const READONLY_BAR_DIRS = ['maps', 'packages', 'pool', 'rapid'] as const;
const ENGINE_ASSET_NAMES = [
  'AI',
  'base',
  'fonts',
  'luaui.lua',
  'cmdcolors.txt',
  'ctrlpanel.txt',
] as const;

const activeRunners = new Set<MatchRunner>();
let exitHookRegistered = false;

function ensureProcessExitHook(): void {
  if (exitHookRegistered) {
    return;
  }
  exitHookRegistered = true;
  process.once('exit', () => {
    for (const runner of activeRunners) {
      runner.forceKillSync();
    }
  });
}

function findRepoRoot(): string {
  const candidates = [
    path.resolve(import.meta.dirname, '../../..'),
    path.resolve(import.meta.dirname, '../../../..'),
    path.resolve(import.meta.dirname, '../..'),
    process.cwd(),
  ];
  for (const dir of candidates) {
    if (
      fs.existsSync(
        path.join(dir, 'ai-worker', 'LuaUI', 'Widgets', 'bar_resume_ai_worker.lua'),
      ) ||
      fs.existsSync(
        path.join(dir, 'engine-patch', 'build', 'spring-dedicated'),
      )
    ) {
      return dir;
    }
  }
  return path.resolve(import.meta.dirname, '../../..');
}

function resolveDefaultBarDataDir(): string {
  if (process.env.BAR_DATA_DIR) {
    return process.env.BAR_DATA_DIR;
  }
  const flatpakDir = path.join(
    os.homedir(),
    '.var',
    'app',
    'info.beyondallreason.bar',
    'data',
  );
  if (fs.existsSync(flatpakDir)) {
    return flatpakDir;
  }
  const nativeDir = path.join(os.homedir(), '.local', 'share', 'Beyond All Reason');
  if (fs.existsSync(nativeDir)) {
    return nativeDir;
  }
  return flatpakDir;
}

function formatEngineDirName(engineVersion: string): string {
  return engineVersion.startsWith('recoil_')
    ? engineVersion
    : `recoil_${engineVersion}`;
}

function assertSafeIniToken(value: string, fieldName: string): void {
  if (/[\r\n{};]/.test(value)) {
    throw new Error(`Unsafe characters in ${fieldName}`);
  }
}

function symlinkIfExists(src: string, dst: string): void {
  if (!fs.existsSync(src)) {
    return;
  }
  const stat = fs.statSync(src);
  if (fs.existsSync(dst)) {
    return;
  }
  fs.symlinkSync(src, dst, stat.isDirectory() ? 'dir' : 'file');
}

function linkIsolationAssets(
  writeDir: string,
  barDataDir: string,
  engineDir: string,
): void {
  fs.mkdirSync(writeDir, { recursive: true });
  for (const subdir of READONLY_BAR_DIRS) {
    symlinkIfExists(path.join(barDataDir, subdir), path.join(writeDir, subdir));
  }
  for (const asset of ENGINE_ASSET_NAMES) {
    symlinkIfExists(path.join(engineDir, asset), path.join(writeDir, asset));
  }
}

function attachLineReader(
  stream: NodeJS.ReadableStream | null,
  onLine: (line: string) => void,
): void {
  if (!stream) {
    return;
  }
  let buffer = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk: string) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.length > 0) {
        onLine(line);
      }
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      onLine(buffer);
      buffer = '';
    }
  });
}

function isStatusActive(status: MatchStatus): boolean {
  return (
    status === 'WAITING_FOR_CLIENTS' ||
    status === 'REPLAYING_DEMO' ||
    status === 'SYNC_BARRIER' ||
    status === 'LIVE'
  );
}

/**
 * Orchestrates one patched `spring-dedicated` server and its sharded
 * `spring-headless` AI worker pool inside an isolated temporary directory.
 */
export class MatchRunner extends EventEmitter {
  private readonly options: MatchRunnerOptions;
  private status: MatchStatus = 'IDLE';
  private workDir: string | null = null;
  private children: TrackedChild[] = [];
  private workerCount = 0;
  private targetFrame = 0;
  private stopping = false;
  private stopPromise: Promise<void> | null = null;
  private cleanupPromise: Promise<void> | null = null;
  private recentLogs: string[] = [];

  private startupResolve: (() => void) | null = null;
  private startupReject: ((err: Error) => void) | null = null;
  private startupSettled = false;

  constructor(options: MatchRunnerOptions = {}) {
    super();
    this.options = options;
  }

  getStatus(): MatchStatus {
    return this.status;
  }

  getWorkDir(): string | null {
    return this.workDir;
  }

  getWorkerCount(): number {
    return this.workerCount;
  }

  getChildPids(): number[] {
    return this.children.map((c) => c.pid);
  }

  getRecentLogs(): string[] {
    return [...this.recentLogs];
  }

  /**
   * Synchronous emergency cleanup for process `exit` handler.
   */
  forceKillSync(): void {
    for (const child of this.children) {
      if (child.proc.exitCode === null) {
        try {
          process.kill(child.pid, 'SIGKILL');
        } catch {
          // Process already exited
        }
      }
    }
    if (this.workDir) {
      try {
        fs.rmSync(this.workDir, { recursive: true, force: true });
      } catch {
        // Best-effort temp cleanup
      }
    }
  }

  async start(config: MatchStartOptions): Promise<void> {
    if (isStatusActive(this.status) || this.children.length > 0) {
      throw new Error(`MatchRunner cannot start from status '${this.status}'`);
    }

    this.stopping = false;
    this.stopPromise = null;
    this.cleanupPromise = null;
    this.recentLogs = [];
    this.children = [];
    this.workerCount = 0;
    this.targetFrame = config.targetFrame;
    this.startupSettled = false;

    const repoRoot = findRepoRoot();
    const barDataDir = path.resolve(
      this.options.barDataDir ?? resolveDefaultBarDataDir(),
    );
    const engineDir = path.join(
      barDataDir,
      'engine',
      formatEngineDirName(config.engineVersion),
    );
    const dedicatedBin = path.resolve(
      this.options.dedicatedBin ??
        process.env.BAR_DEDICATED_BIN ??
        path.join(repoRoot, 'engine-patch', 'build', 'spring-dedicated'),
    );
    const headlessBin = path.resolve(
      this.options.headlessBin ??
        process.env.BAR_HEADLESS_BIN ??
        path.join(engineDir, 'spring-headless'),
    );
    const widgetSrc = path.resolve(
      this.options.aiWorkerWidgetPath ??
        path.join(
          repoRoot,
          'ai-worker',
          'LuaUI',
          'Widgets',
          'bar_resume_ai_worker.lua',
        ),
    );

    if (!fs.existsSync(dedicatedBin)) {
      throw new Error(`Patched spring-dedicated binary not found: ${dedicatedBin}`);
    }
    if (!fs.existsSync(barDataDir)) {
      throw new Error(`BAR data directory not found: ${barDataDir}`);
    }

    const workers = config.resumeConfig.aiWorkers ?? [];
    if (workers.length > 0) {
      if (!fs.existsSync(headlessBin)) {
        throw new Error(`spring-headless binary not found: ${headlessBin}`);
      }
      if (!fs.existsSync(widgetSrc)) {
        throw new Error(`AI worker LuaUI widget not found: ${widgetSrc}`);
      }
    }

    const tempBaseDir = path.resolve(this.options.tempBaseDir ?? os.tmpdir());
    await fs.promises.mkdir(tempBaseDir, { recursive: true });
    this.workDir = await fs.promises.mkdtemp(
      path.join(tempBaseDir, 'bar-resume-match-'),
    );

    ensureProcessExitHook();
    activeRunners.add(this);

    try {
      const dedicatedDir = path.join(this.workDir, 'server');
      linkIsolationAssets(dedicatedDir, barDataDir, engineDir);

      fs.writeFileSync(
        path.join(dedicatedDir, 'springsettings.cfg'),
        [
          'LogFlush = 1',
          'ServerRecordDemos = 0',
          'InitialNetworkTimeout = 60',
          'NetworkTimeout = 60',
          'ReconnectTimeout = 60',
          '',
        ].join('\n'),
        'utf8',
      );

      const demoPath = path.join(this.workDir, 'match.sdfz');
      await fs.promises.writeFile(demoPath, config.demoBuffer);

      const resumeJsonPath = path.join(this.workDir, 'resume.json');
      await fs.promises.writeFile(
        resumeJsonPath,
        JSON.stringify(config.resumeConfig, null, 2),
        'utf8',
      );

      const hostPort = config.resumeConfig.hostPort ?? DEFAULT_HOST_PORT;
      const preparedWorkers = this.prepareWorkerDirectories(
        this.workDir,
        barDataDir,
        engineDir,
        widgetSrc,
        hostPort,
        config,
      );

      const startupTimeoutMs =
        this.options.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS;

      const dedicatedProc = spawn(
        dedicatedBin,
        [
          '--isolation-dir',
          dedicatedDir,
          '--nocolor',
          '--resume-demo',
          demoPath,
          '--resume-frame',
          String(config.targetFrame),
          '--resume-config',
          resumeJsonPath,
        ],
        {
          cwd: dedicatedDir,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );

      if (dedicatedProc.pid === undefined) {
        throw new Error('Failed to spawn spring-dedicated (no PID assigned)');
      }

      const dedicatedChild: TrackedChild = {
        label: 'spring-dedicated',
        isDedicated: true,
        proc: dedicatedProc,
        pid: dedicatedProc.pid,
      };
      this.children.push(dedicatedChild);

      await new Promise<void>((resolve, reject) => {
        this.startupResolve = resolve;
        this.startupReject = reject;

        const startupTimer = setTimeout(() => {
          this.failStartup(
            new Error(
              `Timed out after ${startupTimeoutMs}ms waiting for spring-dedicated WAITING_FOR_CLIENTS.\nRecent logs:\n${this.recentLogs.join('\n')}`,
            ),
          );
        }, startupTimeoutMs);

        const settleAndClear = () => {
          clearTimeout(startupTimer);
        };

        const origResolve = resolve;
        const origReject = reject;
        this.startupResolve = () => {
          settleAndClear();
          origResolve();
        };
        this.startupReject = (err: Error) => {
          settleAndClear();
          origReject(err);
        };

        const onOutputLine = (line: string) => {
          this.pushLog(line);
          this.handleDedicatedLine(line);
        };

        attachLineReader(dedicatedProc.stdout, onOutputLine);
        attachLineReader(dedicatedProc.stderr, onOutputLine);

        dedicatedProc.once('error', (err) => {
          if (!this.startupSettled) {
            this.failStartup(
              new Error(`Failed to start spring-dedicated: ${err.message}`),
            );
          } else if (!this.stopping) {
            void this.handleUnexpectedError(
              `spring-dedicated process error: ${err.message}`,
            );
          }
        });

        dedicatedProc.once('exit', (code, signal) => {
          if (!this.startupSettled) {
            this.failStartup(
              new Error(
                `spring-dedicated exited before WAITING_FOR_CLIENTS (code=${String(code)}, signal=${String(signal)}).\nRecent logs:\n${this.recentLogs.join('\n')}`,
              ),
            );
            return;
          }
          if (this.stopping || this.status === 'ERROR' || this.status === 'STOPPED') {
            return;
          }
          if (code === 0 && this.status === 'LIVE') {
            this.stopping = true;
            void this.finishWithCleanup('STOPPED', 'Match ended cleanly');
          } else {
            void this.handleUnexpectedError(
              `spring-dedicated exited unexpectedly (code=${String(code)}, signal=${String(signal)})`,
            );
          }
        });
      });

      if (this.stopping) {
        throw new MatchCancelledError('Match stopped during startup');
      }

      // Now that spring-dedicated is bound and in WAITING_FOR_CLIENTS, launch all AI workers
      for (const pw of preparedWorkers) {
        const workerProc = spawn(
          headlessBin,
          ['--isolation-dir', pw.writeDir, '--nocolor', pw.scriptPath],
          {
            cwd: pw.writeDir,
            stdio: ['ignore', 'pipe', 'pipe'],
          },
        );
        if (workerProc.pid === undefined) {
          throw new Error(`Failed to spawn AI worker ${pw.workerIndex}`);
        }
        const workerChild: TrackedChild = {
          label: `ai-worker-${pw.workerIndex}`,
          isDedicated: false,
          workerIndex: pw.workerIndex,
          proc: workerProc,
          pid: workerProc.pid,
        };
        this.children.push(workerChild);
        this.workerCount += 1;

        const workerLogs: string[] = [];
        const pushWorkerLog = (line: string) => {
          workerLogs.push(line);
          if (workerLogs.length > 40) {
            workerLogs.shift();
          }
        };
        attachLineReader(workerProc.stdout, pushWorkerLog);
        attachLineReader(workerProc.stderr, pushWorkerLog);

        workerProc.once('error', (err) => {
          if (!this.stopping && isStatusActive(this.status)) {
            void this.handleUnexpectedError(
              `AI worker ${pw.workerIndex} error: ${err.message}`,
            );
          }
        });

        workerProc.once('exit', (code, signal) => {
          if (!this.stopping && isStatusActive(this.status)) {
            const tail = workerLogs.length > 0 ? `\n${workerLogs.join('\n')}` : '';
            void this.handleUnexpectedError(
              `AI worker ${pw.workerIndex} exited unexpectedly (code=${String(code)}, signal=${String(signal)})${tail}`,
            );
          }
        });
      }
    } catch (err) {
      if (this.stopping) {
        if (this.stopPromise) {
          await this.stopPromise;
        } else {
          await this.finishWithCleanup('STOPPED', 'Match stopped during startup');
        }
      } else {
        await this.finishWithCleanup(
          'ERROR',
          err instanceof Error ? err.message : String(err),
        );
      }
      throw err;
    }
  }

  async stop(): Promise<void> {
    if (this.stopPromise) {
      return this.stopPromise;
    }
    this.stopPromise = this.performStop();
    try {
      await this.stopPromise;
    } finally {
      this.stopPromise = null;
    }
  }

  private async performStop(): Promise<void> {
    this.stopping = true;
    if (!this.startupSettled && this.startupReject) {
      this.failStartup(new MatchCancelledError('Match stopped during startup'));
    }

    if (this.cleanupPromise) {
      await this.cleanupPromise;
      return;
    }

    const nextStatus: MatchStatus =
      this.status === 'ERROR' ? 'ERROR' : 'STOPPED';
    await this.finishWithCleanup(
      nextStatus,
      nextStatus === 'STOPPED' ? 'Match stopped' : undefined,
    );
  }

  private prepareWorkerDirectories(
    workDir: string,
    barDataDir: string,
    engineDir: string,
    widgetSrc: string,
    hostPort: number,
    config: MatchStartOptions,
  ): Array<{ workerIndex: number; writeDir: string; scriptPath: string }> {
    const workers = config.resumeConfig.aiWorkers ?? [];
    const slotByTeam = new Map<
      number,
      { aiShortName?: string; aiVersion?: string }
    >();
    for (const slot of config.resumeConfig.slots) {
      if (slot.role === 'ai' && slot.teamId !== undefined && !slotByTeam.has(slot.teamId)) {
        slotByTeam.set(slot.teamId, {
          aiShortName: slot.aiShortName,
          aiVersion: slot.aiVersion,
        });
      }
    }

    const prepared: Array<{
      workerIndex: number;
      writeDir: string;
      scriptPath: string;
    }> = [];

    for (const worker of workers) {
      assertSafeIniToken(worker.name, 'worker.name');
      assertSafeIniToken(worker.password, 'worker.password');

      const writeDir = path.join(workDir, `worker-${worker.workerIndex}`);
      linkIsolationAssets(writeDir, barDataDir, engineDir);

      fs.writeFileSync(
        path.join(writeDir, 'springsettings.cfg'),
        [
          'LogFlush = 1',
          'LuaUI = 1',
          'ShowClock = 0',
          'RecordDemo = 0',
          'HangTimeout = 60',
          'InitialNetworkTimeout = 60',
          'NetworkTimeout = 60',
          'ReconnectTimeout = 60',
          '',
        ].join('\n'),
        'utf8',
      );

      const widgetsDir = path.join(writeDir, 'LuaUI', 'Widgets');
      fs.mkdirSync(widgetsDir, { recursive: true });
      const widgetDst = path.join(widgetsDir, 'bar_resume_ai_worker.lua');
      if (!fs.existsSync(widgetDst)) {
        fs.symlinkSync(widgetSrc, widgetDst, 'file');
      }

      const providedAssignments = config.aiWorkerAssignments?.get(
        worker.workerIndex,
      );
      const assignments = (
        providedAssignments ??
        worker.assignedTeams.map((teamId) => {
          const slotMeta = slotByTeam.get(teamId);
          return {
            teamId,
            aiShortName: slotMeta?.aiShortName ?? 'BARb',
            aiVersion: slotMeta?.aiVersion ?? '',
            name: `BARb_${teamId}`,
            options: {},
          };
        })
      ).map((a) => ({
        teamId: a.teamId,
        aiShortName: a.aiShortName,
        aiVersion: a.aiVersion ?? '',
        name: a.name,
        options: a.options ?? {},
      }));

      // CRITICAL Phase 1 contract: LuaUI/barwidgets.lua restricts VFS.RAW to LuaUI/
      const configDir = path.join(writeDir, 'LuaUI', 'Config');
      fs.mkdirSync(configDir, { recursive: true });
      fs.writeFileSync(
        path.join(configDir, 'bar_resume_worker.json'),
        JSON.stringify(
          {
            targetFrame: config.targetFrame,
            assignments,
          },
          null,
          2,
        ),
        'utf8',
      );

      const scriptPath = path.join(writeDir, 'script.txt');
      fs.writeFileSync(
        scriptPath,
        [
          '[GAME]',
          '{',
          '    HostIP=127.0.0.1;',
          `    HostPort=${hostPort};`,
          '    IsHost=0;',
          `    MyPlayerName=${worker.name};`,
          `    MyPasswd=${worker.password};`,
          '}',
          '',
        ].join('\n'),
        'utf8',
      );

      prepared.push({
        workerIndex: worker.workerIndex,
        writeDir,
        scriptPath,
      });
    }

    return prepared;
  }

  private pushLog(line: string): void {
    this.recentLogs.push(line);
    if (this.recentLogs.length > MAX_RECENT_LOGS) {
      this.recentLogs.shift();
    }
  }

  private resolveStartup(): void {
    if (this.startupSettled) {
      return;
    }
    this.startupSettled = true;
    this.startupResolve?.();
    this.startupResolve = null;
    this.startupReject = null;
  }

  private failStartup(err: Error): void {
    if (this.startupSettled) {
      return;
    }
    this.startupSettled = true;
    this.startupReject?.(err);
    this.startupResolve = null;
    this.startupReject = null;
  }

  private emitState(event: MatchStateEvent): void {
    this.status = event.status;
    this.emit('state', event);
  }

  private handleDedicatedLine(line: string): void {
    if (!line.includes('[BarResume]')) {
      return;
    }

    const waitingMatch = line.match(
      /\[BarResume\]\s+STATE=WAITING_FOR_CLIENTS(?:\s+expected=(\d+))?/,
    );
    if (waitingMatch) {
      const expected = waitingMatch[1];
      this.emitState({
        status: 'WAITING_FOR_CLIENTS',
        detail: expected
          ? `Waiting for ${expected} client(s) (expected=${expected})`
          : 'Waiting for clients',
        targetFrame: this.targetFrame,
      });
      this.resolveStartup();
      return;
    }

    const replayingMatch = line.match(
      /\[BarResume\]\s+STATE=REPLAYING_DEMO(?:\s+targetFrame=(\d+))?/,
    );
    if (replayingMatch) {
      const tf = replayingMatch[1] ? Number(replayingMatch[1]) : this.targetFrame;
      this.emitState({
        status: 'REPLAYING_DEMO',
        detail: `Replaying demo to frame ${tf}`,
        currentFrame: 0,
        targetFrame: tf,
      });
      return;
    }

    const syncBarrierMatch = line.match(
      /\[BarResume\]\s+STATE=SYNC_BARRIER\s+frame=(\d+)\s+synced=(\d+)\/(\d+)/,
    );
    if (syncBarrierMatch) {
      const frame = Number(syncBarrierMatch[1]);
      const synced = syncBarrierMatch[2];
      const total = syncBarrierMatch[3];
      this.emitState({
        status: 'SYNC_BARRIER',
        detail: `Sync barrier at frame ${frame} (${synced}/${total})`,
        currentFrame: frame,
        targetFrame: this.targetFrame,
      });
      return;
    }

    const liveMatch = line.match(/\[BarResume\]\s+STATE=LIVE(?:\s+frame=(\d+))?/);
    if (liveMatch) {
      const frame = liveMatch[1] ? Number(liveMatch[1]) : this.targetFrame;
      this.emitState({
        status: 'LIVE',
        detail: `Match live at frame ${frame}`,
        currentFrame: frame,
        targetFrame: this.targetFrame,
      });
      return;
    }

    const liveSyncMatch = line.match(
      /\[BarResume\]\s+LIVE_SYNC\s+frame=(\d+)\s+checksum=(0x[0-9a-fA-F]+)/,
    );
    if (liveSyncMatch && this.status === 'LIVE') {
      const frame = Number(liveSyncMatch[1]);
      this.emitState({
        status: 'LIVE',
        detail: `Match live at frame ${frame}`,
        currentFrame: frame,
        targetFrame: this.targetFrame,
      });
      return;
    }

    const desyncMatch = line.match(/\[BarResume\]\s+DESYNC(?:\s+frame=(\d+))?/);
    if (desyncMatch) {
      const frameStr = desyncMatch[1] ?? 'unknown';
      void this.handleUnexpectedError(`Desync detected at frame ${frameStr}`);
    }
  }

  private async handleUnexpectedError(message: string): Promise<void> {
    if (this.stopping || this.status === 'ERROR' || this.status === 'STOPPED') {
      return;
    }
    this.stopping = true;
    await this.finishWithCleanup('ERROR', message);
  }

  private async finishWithCleanup(
    finalStatus: MatchStatus,
    detailOrError?: string,
  ): Promise<void> {
    if (this.cleanupPromise) {
      await this.cleanupPromise;
      return;
    }
    this.cleanupPromise = this.terminateAndCleanup(finalStatus, detailOrError);
    await this.cleanupPromise;
  }

  private async terminateAndCleanup(
    finalStatus: MatchStatus,
    detailOrError?: string,
  ): Promise<void> {
    const graceMs = this.options.stopGraceMs ?? DEFAULT_STOP_GRACE_MS;
    const toTerminate = [...this.children];

    await Promise.all(
      toTerminate.map((child) => terminateChild(child.proc, graceMs)),
    );
    this.children = [];
    this.workerCount = 0;

    if (this.workDir) {
      const dirToRemove = this.workDir;
      this.workDir = null;
      await fs.promises.rm(dirToRemove, { recursive: true, force: true });
    }

    activeRunners.delete(this);

    if (finalStatus === 'ERROR') {
      this.emitState({
        status: 'ERROR',
        detail: detailOrError ?? 'Match failed',
        targetFrame: this.targetFrame,
        matchError: detailOrError ?? 'Match failed',
      });
    } else if (finalStatus === 'STOPPED' && this.status !== 'STOPPED') {
      this.emitState({
        status: 'STOPPED',
        detail: detailOrError ?? 'Match stopped',
        targetFrame: this.targetFrame,
      });
    }
  }
}

async function terminateChild(
  proc: ChildProcess,
  graceMs: number,
): Promise<void> {
  if (proc.pid === undefined || proc.exitCode !== null) {
    return;
  }
  const pid = proc.pid;

  await new Promise<void>((resolve) => {
    let settled = false;
    let killTimer: NodeJS.Timeout | null = null;
    let hardTimer: NodeJS.Timeout | null = null;

    const done = () => {
      if (settled) {
        return;
      }
      settled = true;
      if (killTimer) clearTimeout(killTimer);
      if (hardTimer) clearTimeout(hardTimer);
      resolve();
    };

    proc.once('exit', done);

    killTimer = setTimeout(() => {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        done();
        return;
      }
      hardTimer = setTimeout(done, SIGKILL_WAIT_MS);
    }, graceMs);

    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      done();
    }
  });
}

/**
 * Default MatchController implementation backed by MatchRunner.
 */
export function createMatchRunnerController(
  runnerOptions?: MatchRunnerOptions,
): MatchController {
  const runners = new Map<string, MatchRunner>();

  return {
    async startMatch(ctx: MatchControllerContext): Promise<void> {
      const existing = runners.get(ctx.roomId);
      if (existing) {
        await existing.stop();
        runners.delete(ctx.roomId);
      }

      const runner = new MatchRunner(runnerOptions);
      runners.set(ctx.roomId, runner);

      const onState = (ev: MatchStateEvent) => {
        ctx.emitStatus(
          ev.status,
          ev.detail,
          ev.currentFrame,
          ev.targetFrame,
          ev.matchError,
        );
      };
      runner.on('state', onState);

      try {
        await runner.start({
          roomId: ctx.roomId,
          engineVersion: ctx.roomState.replay.engineVersion,
          targetFrame: ctx.targetFrame,
          demoBuffer: ctx.demoBuffer,
          resumeConfig: ctx.resumeConfig,
          aiWorkerAssignments: ctx.aiWorkerAssignments,
        });
      } catch (err) {
        runner.off('state', onState);
        runners.delete(ctx.roomId);
        throw err;
      }
    },

    async stopMatch(roomId: string): Promise<void> {
      const runner = runners.get(roomId);
      if (!runner) {
        return;
      }
      runners.delete(roomId);
      await runner.stop();
    },
  };
}
