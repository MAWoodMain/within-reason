import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import type { RoomState } from '@within-reason/shared';
import { createMatchRunnerController } from '../src/orchestrator/matchRunner.js';
import { ServerPool } from '../src/orchestrator/serverPool.js';

// Real spawn failures arrive as an asynchronous error, even when no PID exists.
// Stubs use neither a real engine nor a network socket.
it.skipIf(process.platform === 'win32').each([
  ['dedicated', 'spring-dedicated'],
  ['worker', 'AI worker 0'],
  ['downloader', 'pr-downloader'],
])('releases the match reservation once when the %s cannot execute', async (role, label) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-spawn-'));
  const tempBaseDir = path.join(root, 'matches');
  const blocked = path.join(root, 'non-executable');
  const dedicated = path.join(root, 'dedicated');
  fs.writeFileSync(blocked, '#!/bin/sh\nexit 1\n', { mode: 0o600 });
  fs.writeFileSync(dedicated, [
    '#!/bin/sh',
    'echo "[BarResume] STATE=WAITING_FOR_CLIENTS expected=1"',
    'exec sleep 15',
    '',
  ].join('\n'), { mode: 0o755 });

  const controller = createMatchRunnerController({
    tempBaseDir,
    barDataDir: root,
    engineDir: root,
    assetCacheDir: path.join(root, 'cache'),
    dedicatedBin: role === 'dedicated' ? blocked : dedicated,
    headlessBin: blocked,
    aiWorkerWidgetPath: blocked,
    prDownloaderBin: blocked,
    stopGraceMs: 100,
    startupTimeoutMs: 1500,
  });
  const pool = new ServerPool(8452, 1);
  const roomId = 'spawn-test';
  const { attemptId, port } = pool.reserve(roomId)!;
  const cleanups: string[] = [];
  const errors: (string | undefined)[] = [];
  try {
    await expect(controller.startMatch({
      roomId, attemptId, hostPort: port, mode: 'resume',
      roomState: {
        replay: {
          mapName: role === 'downloader' ? 'Missing map' : '',
          gameType: '',
          engineVersion: 'stub',
        },
      } as RoomState,
      targetFrame: 100,
      demoBuffer: Buffer.from('demo'),
      resumeConfig: {
        slots: [],
        aiWorkers: [{
          workerIndex: 0, playerNum: 1, name: 'Worker', password: 'stub', assignedTeams: [],
        }],
      },
      emitStatus(status, _detail, _current, _target, error) {
        if (status === 'ERROR') errors.push(error);
      },
      onCleanupComplete(id) {
        if (id) {
          cleanups.push(id);
          pool.release(id);
        }
      },
    })).rejects.toThrow(`Failed to spawn ${label}`);
    await controller.stopMatch(roomId);
    expect(errors).toEqual([expect.stringContaining('EACCES')]);
    expect(cleanups).toEqual([attemptId]);
    expect(pool.getCapacity().inUse).toBe(0);
    expect(controller.getRuntimeInfo(roomId)).toBeNull();
    expect(fs.readdirSync(tempBaseDir)).toEqual([]);
  } finally {
    await controller.stopAllMatches();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
