import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';

export class MatchCancelledError extends Error {
  constructor(message = 'Match stopped during startup') {
    super(message);
    this.name = 'MatchCancelledError';
  }
}

type ProcessRole = 'dedicated' | 'worker' | 'downloader';

interface LaunchOptions {
  role: ProcessRole;
  label: string;
  binary: string;
  args: string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  onLine: (line: string) => void;
}

function running(child: ChildProcess): boolean {
  return child.exitCode === null && child.signalCode === null;
}

/** One process group per match. Readiness and exit policy belong to each caller. */
export class MatchProcesses {
  private readonly children = new Map<ChildProcess, ProcessRole>();

  get pids(): number[] {
    return [...this.children.keys()].map(child => child.pid!);
  }

  get activeCount(): number {
    return [...this.children.keys()].filter(running).length;
  }

  get workerCount(): number {
    return [...this.children.values()].filter(role => role === 'worker').length;
  }

  get hasLiveDedicated(): boolean {
    return [...this.children].some(([child, role]) => role === 'dedicated' && running(child));
  }

  async launch(options: LaunchOptions): Promise<ChildProcess> {
    const { binary, args, cwd, env, role, onLine } = options;
    try {
      const child = spawn(binary, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
      // Node reports e.g. EACCES asynchronously, with no PID. once() observes
      // 'error' from the outset, before we inspect the PID or return to the caller.
      const started = once(child, 'spawn');
      if (child.pid !== undefined) {
        this.children.set(child, role);
        child.once('close', () => this.children.delete(child));
      }
      await started;
      attachLineReader(child.stdout, onLine);
      attachLineReader(child.stderr, onLine);
      return child;
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      throw new Error(`Failed to spawn ${options.label}: ${detail}`, { cause });
    }
  }

  forceKillSync(): void {
    for (const child of this.children.keys()) {
      if (running(child)) {
        try {
          child.kill('SIGKILL');
        } catch {
          // Process already exited
        }
      }
    }
  }

  async terminate(graceMs: number, role?: ProcessRole): Promise<void> {
    const targets = [...this.children].filter(([, kind]) => !role || kind === role);
    await Promise.all(targets.map(async ([child]) => {
      await terminateChild(child, graceMs);
      this.children.delete(child);
    }));
  }
}

const SIGKILL_WAIT_MS = 2_000;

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

async function terminateChild(
  proc: ChildProcess,
  graceMs: number,
): Promise<void> {
  if (
    proc.pid === undefined ||
    proc.exitCode !== null ||
    proc.signalCode !== null
  ) {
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
