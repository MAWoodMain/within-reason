import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  MatchBugReport,
  MatchInterviewSubmission,
  MatchTelemetrySnapshot,
} from '@within-reason/shared';
import {
  DEFAULT_ARCHIVE_MAX_BYTES,
  MatchArchiveService,
  readTailCapped,
  resolveArchiveConfig,
  sanitizeMatchId,
  sanitizeScriptText,
} from '../src/archive/matchArchiveService.js';

const tempDirs: string[] = [];

async function makeTempDir(prefix = 'wr-archive-test-'): Promise<string> {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
});

/**
 * Minimal ZIP central directory reader to verify `buildMatchBundleZip` output
 * end-to-end (PK headers, filenames, CRC/deflate payload).
 */
function parseZipEntries(zipBuf: Buffer): Map<string, Buffer> {
  expect(zipBuf.readUInt32LE(0)).toBe(0x04034b50);

  // Locate End of Central Directory signature
  let eocdOffset = -1;
  for (let i = zipBuf.length - 22; i >= 0; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  expect(eocdOffset).toBeGreaterThan(0);

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = zipBuf.readUInt32LE(eocdOffset + 16);

  const files = new Map<string, Buffer>();
  let ptr = centralDirOffset;
  for (let i = 0; i < totalEntries; i++) {
    expect(zipBuf.readUInt32LE(ptr)).toBe(0x02014b50);
    const method = zipBuf.readUInt16LE(ptr + 10);
    const compressedSize = zipBuf.readUInt32LE(ptr + 20);
    const nameLen = zipBuf.readUInt16LE(ptr + 28);
    const extraLen = zipBuf.readUInt16LE(ptr + 30);
    const commentLen = zipBuf.readUInt16LE(ptr + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(ptr + 42);
    const name = zipBuf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');

    expect(zipBuf.readUInt32LE(localHeaderOffset)).toBe(0x04034b50);
    const localNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawPayload = zipBuf.subarray(dataStart, dataStart + compressedSize);
    const content =
      method === 8
        ? zlib.inflateRawSync(rawPayload)
        : method === 0
          ? Buffer.from(rawPayload)
          : (() => {
              throw new Error(`Unexpected ZIP compression method: ${method}`);
            })();
    files.set(name, content);
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

function makeReport(overrides: Partial<MatchBugReport> = {}): MatchBugReport {
  return {
    reportId: 'rep-1',
    reportSeq: 1,
    source: 'ui',
    category: 'bug',
    note: 'Creep stuck near bend',
    playerNum: 0,
    playerName: 'Alice',
    receivedAt: '2026-12-20T10:05:00.000Z',
    approxGameSec: 125,
    gameFrame: 3750,
    ...overrides,
  };
}

describe('sanitizeMatchId', () => {
  it('accepts valid match IDs and rejects traversal or invalid characters', () => {
    expect(sanitizeMatchId('20261220-100000-td-a1b2c3')).toBe(
      '20261220-100000-td-a1b2c3',
    );
    expect(sanitizeMatchId('match_01.test')).toBe('match_01.test');

    expect(sanitizeMatchId('')).toBeNull();
    expect(sanitizeMatchId('a')).toBeNull();
    expect(sanitizeMatchId('.')).toBeNull();
    expect(sanitizeMatchId('..')).toBeNull();
    expect(sanitizeMatchId('../etc/passwd')).toBeNull();
    expect(sanitizeMatchId('foo..bar')).toBeNull();
    expect(sanitizeMatchId('a/b')).toBeNull();
    expect(sanitizeMatchId('a\\b')).toBeNull();
    expect(sanitizeMatchId('match\0id')).toBeNull();
    expect(sanitizeMatchId('-starts-with-dash')).toBeNull();
    expect(sanitizeMatchId('a'.repeat(129))).toBeNull();
  });
});

describe('sanitizeScriptText & resolveArchiveConfig', () => {
  it('redacts password and secret fields case-insensitively while preserving script structure', () => {
    const raw = [
      '[GAME]',
      '{',
      '  Mapname=Red Comet Remake 1.8;',
      '  HostIP=;',
      '  HostPassword=superSecretHost;',
      '  MyPasswd=worker-pass-123;',
      '  spectatorpassword = watchOnlyPass ;',
      '  [PLAYER0]',
      '  {',
      '    Name=Alice;',
      '    password=aliceSecret==;',
      '    Spectator=0;',
      '  }',
      '  [PLAYER1] { Name=Bob; Passwd=bobSecret; Secret=tok99; }',
      '  [MODOPTIONS]',
      '  {',
      '    tweakdefs=YWJjZGVm==;',
      '  }',
      '}',
    ].join('\n');

    const sanitized = sanitizeScriptText(raw);
    expect(sanitized).not.toContain('superSecretHost');
    expect(sanitized).not.toContain('worker-pass-123');
    expect(sanitized).not.toContain('watchOnlyPass');
    expect(sanitized).not.toContain('aliceSecret');
    expect(sanitized).not.toContain('bobSecret');
    expect(sanitized).not.toContain('tok99');

    expect(sanitized).toContain('  HostPassword=[REDACTED];');
    expect(sanitized).toContain('  MyPasswd=[REDACTED];');
    expect(sanitized).toContain('  spectatorpassword = [REDACTED];');
    expect(sanitized).toContain('    password=[REDACTED];');
    expect(sanitized).toContain(
      '  [PLAYER1] { Name=Bob; Passwd=[REDACTED]; Secret=[REDACTED]; }',
    );
    expect(sanitized).toContain('    tweakdefs=YWJjZGVm==;');
    expect(sanitized).toContain('  Mapname=Red Comet Remake 1.8;');
  });

  it('redacts consecutive semicolon-separated secrets with zero intervening whitespace', () => {
    const compact =
      '[GAME]{Password=alphaPass;HostPassword=betaPass;MyPasswd=gammaPass;SpectatorPassword=deltaPass;Secret=epsSecret;}';
    const sanitized = sanitizeScriptText(compact);
    expect(sanitized).not.toContain('alphaPass');
    expect(sanitized).not.toContain('betaPass');
    expect(sanitized).not.toContain('gammaPass');
    expect(sanitized).not.toContain('deltaPass');
    expect(sanitized).not.toContain('epsSecret');
    expect(sanitized).toBe(
      '[GAME]{Password=[REDACTED];HostPassword=[REDACTED];MyPasswd=[REDACTED];SpectatorPassword=[REDACTED];Secret=[REDACTED];}',
    );
  });

  it('resolves archive config from options and environment', () => {
    expect(DEFAULT_ARCHIVE_MAX_BYTES).toBe(10 * 1024 * 1024 * 1024);

    const fromGb = resolveArchiveConfig({
      dataDir: '/tmp/wr-data',
      env: { WITHIN_REASON_ARCHIVE_MAX_GB: '2.5' },
    });
    expect(fromGb.archiveDir).toBe(path.join('/tmp/wr-data', 'match-archive'));
    expect(fromGb.maxBytes).toBe(Math.floor(2.5 * 1024 * 1024 * 1024));

    const fromBytes = resolveArchiveConfig({
      dataDir: '/tmp/wr-data',
      env: {
        WITHIN_REASON_ARCHIVE_DIR: '/custom/archive',
        WITHIN_REASON_ARCHIVE_MAX_BYTES: '123456',
        WITHIN_REASON_ARCHIVE_MAX_GB: '5',
      },
    });
    expect(fromBytes.archiveDir).toBe('/custom/archive');
    expect(fromBytes.maxBytes).toBe(123456);

    const fromOptions = resolveArchiveConfig({
      dataDir: '/tmp/wr-data',
      archiveDir: '/opt/archive',
      maxBytes: 9999,
      env: {
        WITHIN_REASON_ARCHIVE_DIR: '/custom/archive',
        WITHIN_REASON_ARCHIVE_MAX_BYTES: '123456',
      },
    });
    expect(fromOptions.archiveDir).toBe('/opt/archive');
    expect(fromOptions.maxBytes).toBe(9999);
  });
});

describe('readTailCapped', () => {
  it('returns full buffer when under limit and prefixes truncation notice when exceeding limit', async () => {
    const dir = await makeTempDir();
    const smallPath = path.join(dir, 'small.log');
    await fs.promises.writeFile(smallPath, 'hello log\n', 'utf8');
    const smallBuf = await readTailCapped(smallPath, 1024);
    expect(smallBuf.toString('utf8')).toBe('hello log\n');

    const bigPath = path.join(dir, 'big.log');
    const head = 'HEAD_MARKER\n' + 'x'.repeat(200) + '\n';
    const tail = 'TAIL_LINE_1\nTAIL_LINE_2\n';
    await fs.promises.writeFile(bigPath, head + tail, 'utf8');

    const cappedBuf = await readTailCapped(bigPath, 128);
    expect(cappedBuf.length).toBeLessThanOrEqual(128);
    const cappedText = cappedBuf.toString('utf8');
    expect(cappedText.startsWith('[... truncated to last 2 MiB ...]\n')).toBe(
      true,
    );
    expect(cappedText).toContain('TAIL_LINE_2\n');
    expect(cappedText).not.toContain('HEAD_MARKER');
  });
});

describe('MatchArchiveService lifecycle & files', () => {
  it('handles startMatchSession, appendReport, saveTelemetry, and finalizeMatch with redaction and 2 MiB infolog cap', async () => {
    const root = await makeTempDir();
    const archiveDir = path.join(root, 'archive');
    const service = new MatchArchiveService({ archiveDir });

    const matchId = service.generateMatchId('td', new Date('2026-12-20T10:00:00Z'));
    expect(sanitizeMatchId(matchId)).toBe(matchId);
    expect(matchId).toContain('20261220-100000-td-');

    const meta = await service.startMatchSession({
      matchId,
      roomId: 'room-1',
      startedAt: '2026-12-20T10:00:00.000Z',
      roomMode: 'custom',
      gameMode: 'td',
      mapName: 'SpeedMetal',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      gitSha: 'abc1234',
      players: [
        {
          name: 'Alice',
          teamId: 0,
          allyTeamId: 0,
          isSpectator: false,
          faction: 'Armada',
          // Simulate accidental extra sensitive properties passed at runtime
          ...({ password: 'secret', ip: '1.2.3.4', token: 'tok' } as object),
        },
      ],
      modOptions: { td_difficulty: 'hard' },
      rawScript: '[GAME] { Password=my-secret; Mapname=SpeedMetal; }',
    });

    expect(meta.outcome.status).toBe('in_progress');
    expect(meta.hasScript).toBe(true);
    expect(meta.pinned).toBe(false);
    expect(JSON.stringify(meta.players)).not.toContain('secret');
    expect(JSON.stringify(meta.players)).not.toContain('1.2.3.4');

    const scriptPath = await service.getMatchFilePath(matchId, 'script');
    expect(scriptPath).not.toBeNull();
    const savedScript = await fs.promises.readFile(scriptPath!, 'utf8');
    expect(savedScript).toContain('Password=[REDACTED];');
    expect(savedScript).not.toContain('my-secret');

    // Immediate appendReport persistence
    await service.appendReport(
      matchId,
      makeReport({
        reportId: 'r1',
        reportSeq: 1,
        context: {
          gameFrame: 1200,
          recentErrors: ['[Error] LuaUI stack overflow', '[Error] nil value'],
        },
      }),
    );
    await service.appendReport(
      matchId,
      makeReport({
        reportId: 'r2',
        reportSeq: 2,
        category: 'balance',
        playerName: 'Bob',
        playerNum: 1,
      }),
    );

    const reportsJsonl = await fs.promises.readFile(
      path.join(archiveDir, matchId, 'reports.jsonl'),
      'utf8',
    );
    expect(reportsJsonl.trim().split('\n')).toHaveLength(2);

    // Telemetry snapshot
    const telemetry: MatchTelemetrySnapshot = {
      gameMode: 'td',
      updatedAt: '2026-12-20T10:15:00.000Z',
      waveReached: 19,
      livesRemaining: 4,
      waves: [
        { wave: 19, livesBefore: 10, livesAfter: 4, leakedByDef: { zzz_td_creeper: 6 } },
      ],
    };
    await service.saveTelemetry(matchId, telemetry);

    // Source demo & oversized infolog (> 2 MiB)
    const demoSrc = path.join(root, 'demo.sdfz');
    await fs.promises.writeFile(demoSrc, Buffer.from('DEMO_BYTES_XYZ'));
    const infologSrc = path.join(root, 'infolog.txt');
    const twoMiB = 2 * 1024 * 1024;
    const largeLog = Buffer.concat([
      Buffer.from('START_OF_LOG\n'),
      Buffer.alloc(5500, 'a'),
      Buffer.from('truncated-secret\n' + 'a'.repeat(twoMiB - 400) + '\n[GameServer] added spectator with password "sample-pass" to team 0\n[CDemoRecorder] SetupText="sample-encoded"'),
      Buffer.from('\nEND_OF_INFOLOG\n'),
    ]);
    await fs.promises.writeFile(infologSrc, largeLog);

    const finalized = await service.finalizeMatch(matchId, {
      endedAt: '2026-12-20T10:20:00.000Z',
      durationSec: 1200,
      outcome: { status: 'completed', result: 'defeat' },
      demoPath: demoSrc,
      infologPath: infologSrc,
    });

    expect(finalized.hasReplay).toBe(true);
    expect(finalized.hasInfolog).toBe(true);
    expect(finalized.hasTelemetry).toBe(true);
    expect(finalized.reportCount).toBe(2);
    expect(finalized.clientErrorCount).toBe(2);
    expect(finalized.outcome.status).toBe('completed');
    expect(finalized.outcome.result).toBe('defeat');
    expect(finalized.outcome.waveReached).toBe(19);
    expect(finalized.outcome.livesRemaining).toBe(4);
    expect(finalized.totalBytes).toBeGreaterThan(twoMiB);

    const logPath = await service.getMatchFilePath(matchId, 'log');
    expect(logPath).not.toBeNull();
    const savedLog = await fs.promises.readFile(logPath!);
    expect(savedLog.length).toBeLessThanOrEqual(twoMiB);
    expect(savedLog.toString('utf8')).toContain('[... truncated to last 2 MiB ...]');
    expect(savedLog.toString('utf8')).toContain('END_OF_INFOLOG');
    expect(savedLog.toString('utf8')).not.toMatch(/truncated-secret|sample-pass|sample-encoded/);

    const replayPath = await service.getMatchFilePath(matchId, 'replay');
    expect(replayPath).not.toBeNull();
    expect(await fs.promises.readFile(replayPath!, 'utf8')).toBe('DEMO_BYTES_XYZ');

    // Path traversal rejection on getMatchFilePath
    expect(await service.getMatchFilePath('../evil', 'replay')).toBeNull();
  });

  it('flags server desyncs before log truncation independently of player reports', async () => {
    const root = await makeTempDir();
    const service = new MatchArchiveService({ archiveDir: path.join(root, 'archive') });
    const infologPath = path.join(root, 'infolog.txt');
    for (const [i, log] of [
      '[GameServer] Chat: [GameServer] Desync detected.',
      '[GameServer] Desync detected. Requesting all clients to collect game state information.',
      '[t=00:09:13.649328] [GameServer] Desync detected.\n' +
        '[t=00:09:13.649334] [GameServer] Error: Sync error for Alice in frame 15618 (got a, correct is b)\n' +
        '[GameServer] Sync error for Bob in frame 16019\n' + 'x'.repeat(2100000),
    ].entries()) {
      const matchId = service.generateMatchId('moba');
      await service.startMatchSession({
        matchId, roomId: 'room', startedAt: new Date().toISOString(),
        roomMode: 'custom', gameMode: 'moba', mapName: 'Rift',
        engineVersion: '2026.09.03', gameType: 'MOBA', players: [],
      });
      await fs.promises.writeFile(infologPath, log);
      const meta = await service.finalizeMatch(matchId, {
        infologPath, outcome: { status: 'completed' },
      });
      expect(meta.clientErrorCount).toBe(0);
      expect(meta.serverDesync).toEqual([undefined, {}, { firstFrame: 15618 }][i]);
    }
    expect((await service.listMatches({ hasErrors: true })).total).toBe(2);
    expect((await service.listMatches({ hasErrors: false })).total).toBe(1);
    expect((await service.getAnalyticsSummary({ mode: 'moba', days: 7 })).matchesWithErrors).toBe(2);
  });

  it('serializes concurrent appendReport calls cleanly via write queue', async () => {
    const root = await makeTempDir();
    const service = new MatchArchiveService({
      archiveDir: path.join(root, 'archive'),
    });
    const matchId = '20261220-110000-standard-111111';
    await service.startMatchSession({
      matchId,
      roomId: 'room-conc',
      startedAt: '2026-12-20T11:00:00.000Z',
      roomMode: 'custom',
      gameMode: 'standard',
      mapName: 'Comet Catcher',
      engineVersion: '2026.09.03',
      gameType: 'BAR',
      players: [{ name: 'Alice', isSpectator: false }],
    });

    await Promise.all(
      Array.from({ length: 15 }, (_, idx) =>
        service.appendReport(
          matchId,
          makeReport({
            reportId: `r-${idx}`,
            reportSeq: idx + 1,
            context: idx % 3 === 0 ? { recentErrors: ['err'] } : undefined,
          }),
        ),
      ),
    );

    const detail = await service.getMatchDetail(matchId);
    expect(detail).not.toBeNull();
    expect(detail!.reports).toHaveLength(15);
    expect(detail!.meta.reportCount).toBe(15);
    expect(detail!.meta.clientErrorCount).toBe(5);
  });

  it('does not swallow newly appended reports after a crash-truncated reports.jsonl line without trailing newline', async () => {
    const root = await makeTempDir();
    const archiveDir = path.join(root, 'archive');
    const service = new MatchArchiveService({ archiveDir });
    const matchId = '20261220-111000-standard-222222';
    await service.startMatchSession({
      matchId,
      roomId: 'room-trunc',
      startedAt: '2026-12-20T11:10:00.000Z',
      roomMode: 'custom',
      gameMode: 'standard',
      mapName: 'Comet Catcher',
      engineVersion: '2026.09.03',
      gameType: 'BAR',
      players: [{ name: 'Alice', isSpectator: false }],
    });

    const reportsPath = path.join(archiveDir, matchId, 'reports.jsonl');
    const firstValid = JSON.stringify(makeReport({ reportId: 'r-ok-1', reportSeq: 1 }));
    // Simulate a crash mid-write leaving a truncated JSON line with NO trailing newline
    await fs.promises.writeFile(
      reportsPath,
      `${firstValid}\n{"reportId":"r-crashed",`,
      'utf8',
    );

    await service.appendReport(
      matchId,
      makeReport({ reportId: 'r-after-crash', reportSeq: 2, note: 'Recovered cleanly' }),
    );

    const detail = await service.getMatchDetail(matchId);
    expect(detail).not.toBeNull();
    expect(detail!.reports.map((r) => r.reportId)).toEqual([
      'r-ok-1',
      'r-after-crash',
    ]);
  });

  it('avoids Object.prototype collisions for matchIds like toString or constructor', async () => {
    const root = await makeTempDir();
    const service = new MatchArchiveService({
      archiveDir: path.join(root, 'archive'),
    });

    expect(await service.getMatchDetail('toString')).toBeNull();
    expect(await service.deleteMatch('toString')).toBe(false);
    expect(await service.patchMatch('constructor', { pinned: true })).toBeNull();
    expect(await service.buildMatchBundleZip('hasOwnProperty')).toBeNull();
  });
});

const archiveSession = {
  roomId: 'room', roomMode: 'custom', gameMode: 'td',
  mapName: 'Arena', engineVersion: 'test', gameType: 'TD',
} as const;

it('recovers pins, missed additions and deletions from match folders with a valid stale index', async () => {
  const archiveDir = await makeTempDir();
  const service = new MatchArchiveService({ archiveDir });
  const indexFile = path.join(archiveDir, 'index.json');
  const start = (matchId: string) => service.startMatchSession({ ...archiveSession, players: [], matchId });
  await start('pinned');
  await start('deleted');
  const stale = await fs.promises.readFile(indexFile);
  await service.patchMatch('pinned', { pinned: true });
  await service.deleteMatch('deleted');
  await start('added');
  await fs.promises.writeFile(indexFile, stale);
  const reopened = new MatchArchiveService({ archiveDir });
  const { matches } = await reopened.listMatches();
  expect(matches.map(m => m.matchId).sort()).toEqual(['added', 'pinned']);
  expect(matches.find(m => m.matchId === 'pinned')?.pinned).toBe(true);
});

it('persists telemetry per match without rewriting the entire archive index', async () => {
  const archiveDir = await makeTempDir();
  const service = new MatchArchiveService({ archiveDir });
  await service.startMatchSession({ ...archiveSession, players: [], matchId: 'waves' });
  const indexFile = path.join(archiveDir, 'index.json');
  const before = await fs.promises.readFile(indexFile);
  for (const waveReached of [2, 3]) {
    await service.saveTelemetry('waves', { gameMode: 'td', updatedAt: new Date().toISOString(), waveReached });
  }
  expect(await fs.promises.readFile(indexFile)).toEqual(before);
  const reopened = new MatchArchiveService({ archiveDir });
  const detail = await reopened.getMatchDetail('waves');
  expect(detail?.meta.outcome.waveReached).toBe(3);
  expect(detail?.meta.totalBytes).toEqual((await service.getStorageStats()).usedBytes);
});

it('keeps concurrent sessions and their telemetry through queued rebuilds and restart', async () => {
  const archiveDir = await makeTempDir();
  const service = new MatchArchiveService({ archiveDir, maxBytes: 1 });
  const start = (matchId: string) => service.startMatchSession({ ...archiveSession, matchId, players: [] });
  const save = (matchId: string, waveReached: number) => service.saveTelemetry(matchId, {
    gameMode: 'td', updatedAt: new Date().toISOString(), waveReached,
  });
  await Promise.all([start('first'), start('second'), start('finished')]);
  await Promise.all([
    save('first', 1), service.rebuildIndex(), save('second', 4),
    save('first', 3), service.rebuildIndex(),
    service.finalizeMatch('finished', { outcome: { status: 'completed' } }),
  ]);
  expect((await service.listMatches()).matches.map(m => m.matchId).sort()).toEqual(['first', 'second']);
  const reopened = new MatchArchiveService({ archiveDir });
  expect((await reopened.historyTelemetry('first'))?.waveReached).toBe(3);
  expect((await reopened.getMatchDetail('second'))?.telemetry?.waveReached).toBe(4);
  expect((await reopened.listMatches()).matches.map(m => m.outcome.waveReached).sort()).toEqual([3, 4]);
});

it('resumes interrupted masks after restart and keeps partial replay copies blocked', async () => {
  const archiveDir = await makeTempDir();
  const service = new MatchArchiveService({ archiveDir });
  for (const matchId of ['interrupted', 'partial']) {
    await service.startMatchSession({ ...archiveSession, matchId,
      players: [{ name: 'Example', isSpectator: false }], rawScript: 'Example' });
    await service.saveTelemetry(matchId, {
      gameMode: 'td', updatedAt: new Date().toISOString(), waveReached: 4, extra: { user: 'Example' },
    });
  }
  const copy = path.join(archiveDir, 'partial', '.match.sdfz.tmp.123.abcdef123456');
  await fs.promises.writeFile(copy, 'unfinished');
  await service.queueAccountMasks(['interrupted', 'partial']);
  expect(service.maskStatus('interrupted')).toBe('pending');
  expect(await service.historyTelemetry('interrupted')).toBeNull();
  const reopened = new MatchArchiveService({ archiveDir });
  expect(reopened.recoverAccountMasks([])).toEqual(new Set(['partial', 'interrupted']));
  await reopened.waitForArchiveWrites();
  await reopened.rebuildIndex();
  expect(reopened.maskStatus('interrupted')).toBeUndefined();
  const detail = await reopened.getMatchDetail('interrupted');
  expect(detail?.meta.identitiesMasked).toBe(true);
  expect(detail?.telemetry?.waveReached).toBe(4);
  expect(JSON.stringify(detail)).not.toContain('Example');
  expect(reopened.maskStatus('partial')).toBe('blocked');
  expect(await reopened.historyTelemetry('partial')).toBeNull();
  expect(await reopened.getMatchDetail('partial')).toBeNull();
  expect(await fs.promises.readFile(copy, 'utf8')).toBe('unfinished');
});

it('leaves incomplete archive directories untouched when a new session reuses the ID', async () => {
  const archiveDir = await makeTempDir();
  const dir = path.join(archiveDir, 'unfinished');
  await fs.promises.mkdir(dir);
  await fs.promises.writeFile(path.join(dir, 'meta.json'), '{');
  const service = new MatchArchiveService({ archiveDir });
  await expect(service.startMatchSession({ ...archiveSession, matchId: 'unfinished', players: [] }))
    .rejects.toMatchObject({ code: 'EEXIST' });
  expect(await fs.promises.readFile(path.join(dir, 'meta.json'), 'utf8')).toBe('{');
});

it('protects live sessions including the early game-over interval, then evicts after teardown', async () => {
  const archiveDir = await makeTempDir();
  const service = new MatchArchiveService({ archiveDir, maxBytes: 1 });
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const outcome = { status: 'completed' } as const;
  try {
    for (const matchId of ['pinned', 'active']) {
      await service.startMatchSession({ ...archiveSession, players: [], matchId });
    }
    await service.patchMatch('pinned', { pinned: true });
    await service.finalizeMatch('pinned', { outcome });
    expect((await service.listMatches()).total).toBe(2);
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('Over budget'));
    await service.finalizeMatch('active', { outcome, keepRecording: true });
    expect((await service.listMatches()).total).toBe(2);
    await service.finalizeMatch('active', { outcome });
    expect((await service.listMatches()).matches.map(m => m.matchId)).toEqual(['pinned']);
  } finally {
    warning.mockRestore();
  }
});

it('allows eviction of interrupted sessions after restart', async () => {
  const archiveDir = await makeTempDir();
  const service = new MatchArchiveService({ archiveDir });
  await service.startMatchSession({ ...archiveSession, players: [], matchId: 'interrupted' });
  await service.patchMatch('interrupted', { pinned: true });
  const reopened = new MatchArchiveService({ archiveDir, maxBytes: 1 });
  await reopened.patchMatch('interrupted', { pinned: false });
  expect((await reopened.listMatches()).total).toBe(0);
});

describe('10 GiB FIFO retention eviction & pin protection', () => {
  it('evicts oldest unpinned matches down to <= 95% budget while preserving pinned matches and reporting pinnedWarning', async () => {
    const root = await makeTempDir();
    const archiveDir = path.join(root, 'archive');
    // Small budget to exercise exact FIFO + 95% hysteresis.
    // Each match folder (meta.json + 400B demo) is ~1030 bytes:
    // 2 matches (~2060B) <= 2500B (no eviction); 3 matches (~3090B) > 2500B -> evicts oldest unpinned down to ~2060B <= 2375B (95%).
    const maxBytes = 2500;
    const service = new MatchArchiveService({ archiveDir, maxBytes });

    const createSizedMatch = async (
      matchId: string,
      startedAt: string,
      payloadBytes: number,
      pinned = false,
    ) => {
      await service.startMatchSession({
        matchId,
        roomId: 'r1',
        startedAt,
        roomMode: 'custom',
        gameMode: 'standard',
        mapName: 'TestMap',
        engineVersion: '2026.09.03',
        gameType: 'BAR',
        players: [{ name: 'Alice', isSpectator: false }],
      });
      if (pinned) {
        await service.patchMatch(matchId, { pinned: true });
      }
      const demo = path.join(root, `${matchId}.sdfz`);
      await fs.promises.writeFile(demo, Buffer.alloc(payloadBytes, 'Z'));
      await service.finalizeMatch(matchId, {
        outcome: { status: 'completed' },
        demoPath: demo,
      });
    };

    // Match 1 (oldest, pinned) ~700+ bytes
    await createSizedMatch('m1-pinned', '2026-12-20T01:00:00.000Z', 400, true);
    // Match 2 (oldest unpinned)
    await createSizedMatch('m2-unpinned', '2026-12-20T02:00:00.000Z', 400, false);
    // Match 3 (newer unpinned) -> pushes total > 2200, triggering eviction of m2-unpinned!
    await createSizedMatch('m3-unpinned', '2026-12-20T03:00:00.000Z', 400, false);

    let list = await service.listMatches();
    const ids = list.matches.map((m) => m.matchId);
    expect(ids).toContain('m1-pinned');
    expect(ids).not.toContain('m2-unpinned');
    expect(ids).toContain('m3-unpinned');

    const statsAfterEvict = await service.getStorageStats();
    expect(statsAfterEvict.usedBytes).toBeLessThanOrEqual(
      Math.floor(maxBytes * 0.95),
    );
    expect(statsAfterEvict.pinnedCount).toBe(1);

    // Pin m3 and push pinnedBytes > 80% of maxBytes -> pinnedWarning = true
    await service.patchMatch('m3-unpinned', { pinned: true });
    // Add another pinned match so pinnedBytes > 0.8 * 2200 (1760)
    await createSizedMatch('m4-pinned', '2026-12-20T04:00:00.000Z', 400, true);
    const warnStats = await service.getStorageStats();
    expect(warnStats.pinnedBytes).toBeGreaterThan(maxBytes * 0.8);
    expect(warnStats.pinnedWarning).toBe(true);

    // Unpinning m1-pinned when over budget triggers eviction of m1-pinned
    await service.patchMatch('m1-pinned', { pinned: false });
    list = await service.listMatches();
    expect(list.matches.map((m) => m.matchId)).not.toContain('m1-pinned');
  });

  it('spares older in_progress matches when finished unpinned matches can be evicted first', async () => {
    const root = await makeTempDir();
    const archiveDir = path.join(root, 'archive');
    // Each match: ~630B meta + 400B script/demo ≈ ~1030B.
    // Budget 2500B allows 2 matches (~2060B <= 2375B), 3 matches (~3090B) triggers 1 eviction.
    const maxBytes = 2500;
    const service = new MatchArchiveService({ archiveDir, maxBytes });

    // Older active match (in_progress)
    await service.startMatchSession({
      matchId: 'm-active-older',
      roomId: 'r-active',
      startedAt: '2026-12-20T01:00:00.000Z',
      roomMode: 'custom',
      gameMode: 'standard',
      mapName: 'ActiveMap',
      engineVersion: '2026.09.03',
      gameType: 'BAR',
      players: [{ name: 'Alice', isSpectator: false }],
      rawScript: `[GAME] { Mapname=${'X'.repeat(400)}; }`,
    });

    // Newer finished match (unpinned) — must be evicted before m-active-older!
    await service.startMatchSession({
      matchId: 'm-finished-newer',
      roomId: 'r-done-1',
      startedAt: '2026-12-20T02:00:00.000Z',
      roomMode: 'custom',
      gameMode: 'standard',
      mapName: 'DoneMap1',
      engineVersion: '2026.09.03',
      gameType: 'BAR',
      players: [{ name: 'Alice', isSpectator: false }],
    });
    const demo1 = path.join(root, 'done1.sdfz');
    await fs.promises.writeFile(demo1, Buffer.alloc(400, 'D'));
    await service.finalizeMatch('m-finished-newer', {
      outcome: { status: 'completed' },
      demoPath: demo1,
    });

    // Third match finalizes and pushes total > 2500B
    await service.startMatchSession({
      matchId: 'm-finished-newest',
      roomId: 'r-done-2',
      startedAt: '2026-12-20T03:00:00.000Z',
      roomMode: 'custom',
      gameMode: 'standard',
      mapName: 'DoneMap2',
      engineVersion: '2026.09.03',
      gameType: 'BAR',
      players: [{ name: 'Alice', isSpectator: false }],
    });
    const demo2 = path.join(root, 'done2.sdfz');
    await fs.promises.writeFile(demo2, Buffer.alloc(400, 'E'));
    await service.finalizeMatch('m-finished-newest', {
      outcome: { status: 'completed' },
      demoPath: demo2,
    });

    const list = await service.listMatches();
    const ids = list.matches.map((m) => m.matchId);
    expect(ids).toContain('m-active-older');
    expect(ids).not.toContain('m-finished-newer');
    expect(ids).toContain('m-finished-newest');
  });
});

describe('upsertInterview, reportAnnotations, listMatches, zip, rebuildIndex, analytics, patch & delete', () => {
  it('upserts player interviews and applies reportAnnotations only to that player reports', async () => {
    const root = await makeTempDir();
    const service = new MatchArchiveService({
      archiveDir: path.join(root, 'archive'),
    });
    const matchId = '20261220-120000-td-abcdef';
    await service.startMatchSession({
      matchId,
      roomId: 'r1',
      startedAt: '2026-12-20T12:00:00.000Z',
      roomMode: 'custom',
      gameMode: 'td',
      mapName: 'TD Canyon',
      engineVersion: '2026.09.03',
      gameType: 'BAR',
      players: [
        { name: 'Alice', isSpectator: false },
        { name: 'Bob', isSpectator: false },
      ],
    });

    await service.appendReport(
      matchId,
      makeReport({ reportId: 'rep-alice', reportSeq: 1, playerName: 'Alice' }),
    );
    await service.appendReport(
      matchId,
      makeReport({ reportId: 'rep-bob', reportSeq: 2, playerName: 'Bob', playerNum: 1 }),
    );

    const initial: MatchInterviewSubmission = {
      matchId,
      playerName: 'Alice',
      submittedAt: '2026-12-20T12:30:00.000Z',
      funRating: 4,
      difficulty: 'just_right',
    };
    await service.upsertInterview(matchId, initial);

    // Edit within 15-min window (case-insensitive playerName match) + cross-player annotation attempt
    const editResult = await service.upsertInterview(matchId, {
      matchId,
      playerName: 'alice',
      submittedAt: '2026-12-20T12:35:00.000Z',
      updatedAt: '2026-12-20T12:35:00.000Z',
      funRating: 5,
      difficulty: 'too_hard',
      reportAnnotations: {
        'rep-alice': 'Confirmed tower range bug on wave 12',
        'rep-bob': 'Should NOT overwrite Bob report',
      },
      freeText: 'Great match overall!',
    });

    expect(editResult.updatedReports).toHaveLength(1);
    expect(editResult.updatedReports[0].reportId).toBe('rep-alice');
    expect(editResult.updatedReports[0].postGameNote).toBe(
      'Confirmed tower range bug on wave 12',
    );

    const fetched = await service.getPlayerInterview(matchId, 'ALICE');
    expect(fetched).not.toBeNull();
    expect(fetched!.submittedAt).toBe('2026-12-20T12:30:00.000Z');
    expect(fetched!.updatedAt).toBe('2026-12-20T12:35:00.000Z');
    expect(fetched!.funRating).toBe(5);

    const detail = await service.getMatchDetail(matchId);
    expect(detail!.interviews).toHaveLength(1);
    expect(detail!.meta.interviewCount).toBe(1);
    expect(detail!.meta.avgFunRating).toBe(5);
    expect(
      detail!.reports.find((r) => r.reportId === 'rep-alice')?.postGameNote,
    ).toBe('Confirmed tower range bug on wave 12');
    expect(
      detail!.reports.find((r) => r.reportId === 'rep-bob')?.postGameNote,
    ).toBeUndefined();
  });

  it('filters listMatches, builds valid zip bundle, rebuilds corrupt/missing index, and deletes matches', async () => {
    const root = await makeTempDir();
    const archiveDir = path.join(root, 'archive');
    const service = new MatchArchiveService({ archiveDir });

    await service.startMatchSession({
      matchId: 'm-td-old',
      roomId: 'r1',
      startedAt: '2026-12-01T10:00:00.000Z',
      roomMode: 'custom',
      gameMode: 'td',
      mapName: 'TD Spiral Arena',
      engineVersion: '2026.09.03',
      gameType: 'BAR',
      players: [{ name: 'Alice', isSpectator: false }],
      rawScript: '[GAME] { Password=secret; }',
    });
    await service.appendReport(
      'm-td-old',
      makeReport({
        reportId: 'r1',
        context: { recentErrors: ['[Error] test'] },
      }),
    );
    await service.saveTelemetry('m-td-old', {
      gameMode: 'td',
      updatedAt: '2026-12-01T10:20:00.000Z',
      waveReached: 22,
    });
    const demoPath = path.join(root, 'demo.sdfz');
    await fs.promises.writeFile(demoPath, Buffer.from('REPLAY_DATA'));
    const infologPath = path.join(root, 'infolog.txt');
    await fs.promises.writeFile(infologPath, 'dedicated log line\n');
    await service.finalizeMatch('m-td-old', {
      outcome: { status: 'completed', result: 'victory' },
      demoPath,
      infologPath,
    });
    await service.patchMatch('m-td-old', {
      pinned: true,
      tags: ['  balance ', 'balance', 'wave-22'],
      adminNotes: 'Check boss wave',
    });

    await service.startMatchSession({
      matchId: 'm-moba-new',
      roomId: 'r2',
      startedAt: '2026-12-19T10:00:00.000Z',
      roomMode: 'custom',
      gameMode: 'moba',
      mapName: 'Summoners Rift',
      engineVersion: '2026.09.03',
      gameType: 'BAR',
      players: [{ name: 'Bob', isSpectator: false }],
    });

    // Filtering
    expect((await service.listMatches({ mode: 'td' })).total).toBe(1);
    expect((await service.listMatches({ hasReports: true })).total).toBe(1);
    expect((await service.listMatches({ hasErrors: true })).total).toBe(1);
    expect((await service.listMatches({ pinned: true })).total).toBe(1);
    expect((await service.listMatches({ map: 'spiral' })).total).toBe(1);
    expect(
      (await service.listMatches({ since: '2026-12-10T00:00:00.000Z' })).total,
    ).toBe(1);

    // Pagination & newest-first order
    const all = await service.listMatches({ limit: 1, offset: 0 });
    expect(all.total).toBe(2);
    expect(all.matches[0].matchId).toBe('m-moba-new');
    const page2 = await service.listMatches({ limit: 1, offset: 1 });
    expect(page2.matches[0].matchId).toBe('m-td-old');
    expect(page2.matches[0].tags).toEqual(['balance', 'wave-22']);

    // Zip bundle verification
    const zipBuf = await service.buildMatchBundleZip('m-td-old');
    expect(zipBuf).not.toBeNull();
    const zipEntries = parseZipEntries(zipBuf!);
    expect([...zipEntries.keys()].sort()).toEqual([
      'dedicated-infolog.txt',
      'match.sdfz',
      'meta.json',
      'reports.jsonl',
      'script-sanitized.txt',
      'telemetry.json',
    ]);
    expect(zipEntries.get('match.sdfz')!.toString('utf8')).toBe('REPLAY_DATA');
    expect(zipEntries.get('script-sanitized.txt')!.toString('utf8')).toContain(
      'Password=[REDACTED];',
    );

    // Corrupt index.json -> new service instance auto-rebuilds
    await fs.promises.writeFile(path.join(archiveDir, 'index.json'), '{not-json');
    await fs.promises.mkdir(path.join(archiveDir, 'stray-folder'), {
      recursive: true,
    });
    const service2 = new MatchArchiveService({ archiveDir });
    const rebuilt = await service2.listMatches();
    expect(rebuilt.total).toBe(2);

    // Delete index.json -> rebuildIndex recovers
    await fs.promises.unlink(path.join(archiveDir, 'index.json'));
    await service2.rebuildIndex();
    expect((await service2.listMatches()).total).toBe(2);

    // Delete match
    expect(await service2.deleteMatch('m-moba-new')).toBe(true);
    expect(await service2.deleteMatch('m-moba-new')).toBe(false);
    expect((await service2.listMatches()).total).toBe(1);
  });

  it('computes getAnalyticsSummary across TD waves, leaked creeps, tower efficiency, reports, and interviews', async () => {
    const root = await makeTempDir();
    const service = new MatchArchiveService({
      archiveDir: path.join(root, 'archive'),
    });

    const now = Date.now();
    const recent1 = new Date(now - 2 * 86400_000).toISOString();
    const recent2 = new Date(now - 1 * 86400_000).toISOString();
    const oldMatch = new Date(now - 30 * 86400_000).toISOString();

    await service.startMatchSession({
      matchId: 'td-1',
      roomId: 'r1',
      startedAt: recent1,
      roomMode: 'custom',
      gameMode: 'td',
      mapName: 'TD Map',
      engineVersion: '2026.09.03',
      gameType: 'BAR',
      players: [{ name: 'Alice', isSpectator: false }],
    });
    await service.appendReport(
      'td-1',
      makeReport({
        reportId: 'r1',
        category: 'balance',
        context: { recentErrors: ['[Error] sync'] },
      }),
    );
    await service.saveTelemetry('td-1', {
      gameMode: 'td',
      updatedAt: recent1,
      waveReached: 20,
      waves: [
        { wave: 18, leakedByDef: { zzz_creep_fast: 5, zzz_creep_tank: 2 } },
        { wave: 20, leakedByDef: { zzz_creep_fast: 3 } },
      ],
      towers: {
        zzz_tower_laser: {
          built: 4,
          sold: 1,
          maxRank: 3,
          totalKills: 50,
          totalDamage: 10000,
          totalMetalInvested: 1000,
          towerWaves: 12.5,
          metalWaves: 2500,
        },
        zzz_tower_flak: {
          built: 2,
          sold: 0,
          maxRank: 2,
          totalKills: 15,
          totalDamage: 3000,
          totalMetalInvested: 600,
        },
      },
    });
    await service.upsertInterview('td-1', {
      matchId: 'td-1',
      playerName: 'Alice',
      submittedAt: recent1,
      funRating: 4,
      difficulty: 'just_right',
    });
    await service.finalizeMatch('td-1', {
      durationSec: 600,
      outcome: { status: 'completed', result: 'victory' },
    });

    await service.startMatchSession({
      matchId: 'td-2',
      roomId: 'r2',
      startedAt: recent2,
      roomMode: 'custom',
      gameMode: 'td',
      mapName: 'TD Map',
      engineVersion: '2026.09.03',
      gameType: 'BAR',
      players: [{ name: 'Bob', isSpectator: false }],
    });
    await service.appendReport(
      'td-2',
      makeReport({ reportId: 'r2', category: 'bug', playerName: 'Bob' }),
    );
    await service.saveTelemetry('td-2', {
      gameMode: 'td',
      updatedAt: recent2,
      waveReached: 10,
      waves: [{ wave: 10, leakedByDef: { zzz_creep_tank: 7 } }],
      towers: {
        zzz_tower_laser: {
          built: 2,
          sold: 0,
          maxRank: 2,
          totalKills: 20,
          totalDamage: 5000,
          totalMetalInvested: 500,
        },
      },
    });
    await service.upsertInterview('td-2', {
      matchId: 'td-2',
      playerName: 'Bob',
      submittedAt: recent2,
      funRating: 2,
      difficulty: 'too_hard',
    });
    await service.finalizeMatch('td-2', {
      durationSec: 300,
      outcome: { status: 'completed', result: 'defeat' },
    });

    // Outside 14-day window — must be excluded
    await service.startMatchSession({
      matchId: 'td-old',
      roomId: 'r3',
      startedAt: oldMatch,
      roomMode: 'custom',
      gameMode: 'td',
      mapName: 'TD Map',
      engineVersion: '2026.09.03',
      gameType: 'BAR',
      players: [{ name: 'Carol', isSpectator: false }],
    });

    const summary = await service.getAnalyticsSummary({ mode: 'td', days: 14 });
    expect(summary.mode).toBe('td');
    expect(summary.days).toBe(14);
    expect(summary.matchCount).toBe(2);
    expect(summary.completedCount).toBe(2);
    expect(summary.avgDurationSec).toBe(450);
    expect(summary.matchesWithErrors).toBe(1);
    expect(summary.reportCategoryCounts).toEqual({ balance: 1, bug: 1 });
    expect(summary.interviewCount).toBe(2);
    expect(summary.avgFunRating).toBe(3);
    expect(summary.difficultyCounts).toEqual({
      too_easy: 0,
      just_right: 1,
      too_hard: 1,
    });
    expect(summary.td).toBeDefined();
    expect(summary.td!.avgWaveReached).toBe(15);
    expect(summary.td!.victoryRate).toBe(0.5);
    expect(summary.td!.topLeakedCreeps).toEqual([
      { defName: 'zzz_creep_tank', count: 9 },
      { defName: 'zzz_creep_fast', count: 8 },
    ]);
    expect(summary.td!.towerStats[0]).toEqual({
      towerId: 'zzz_tower_laser',
      matchesBuilt: 2,
      totalBuilt: 6,
      totalKills: 70,
      totalDamage: 15000,
      totalMetalInvested: 1500,
      damagePerMetal: 10,
      damagePerTowerWave: 800,
      damagePerMetalWave: 4,
    });
    expect(summary.td!.towerStats[1]).toEqual({
      towerId: 'zzz_tower_flak',
      matchesBuilt: 1,
      totalBuilt: 2,
      totalKills: 15,
      totalDamage: 3000,
      totalMetalInvested: 600,
      damagePerMetal: 5,
    });
  });
});
