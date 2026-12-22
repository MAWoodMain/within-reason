/**
 * Unit Tests for Agent CLI Fetch Helper (`scripts/fetch-admin-report.mjs`)
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type {
  AdminAnalyticsSummary,
  AdminMatchDetailResponse,
  AdminMatchesListResponse,
  MatchArchiveStorageStats,
} from '@within-reason/shared';

import {
  parseDotEnv,
  loadEnvConfig,
  parseCliArgs,
  buildApiUrl,
  validateMatchId,
  redactToken,
  runCli,
// @ts-expect-error Pure ESM JS CLI script has no declaration file
} from '../../scripts/fetch-admin-report.mjs';

describe('fetch-admin-report CLI helper', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fetch-cli-test-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  describe('parseDotEnv', () => {
    it('parses KEY=VALUE pairs, comments, blank lines, quotes with #, inline comments, = in values, and single-char quote edge case', () => {
      const content = `
        # Full-line comment

        WITHIN_REASON_URL=http://example.com:8453
        WITHIN_REASON_ADMIN_TOKEN="secret-token-123"
        HASH_IN_DOUBLE="abc #def"
        HASH_IN_SINGLE='bar#baz'
        TRAILING_COMMENT="bar" # inline note
        SINGLE_TRAILING='baz' # another note
        EQUALS_IN_VAL=a=b=c
        UNQUOTED_COMMENT=hello # trailing comment
        SINGLE_CHAR_QUOTE="
        QUOTED_SINGLE_QUOTE='"'
        EMPTY=
      `;
      const parsed = parseDotEnv(content);
      expect(parsed).toEqual({
        WITHIN_REASON_URL: 'http://example.com:8453',
        WITHIN_REASON_ADMIN_TOKEN: 'secret-token-123',
        HASH_IN_DOUBLE: 'abc #def',
        HASH_IN_SINGLE: 'bar#baz',
        TRAILING_COMMENT: 'bar',
        SINGLE_TRAILING: 'baz',
        EQUALS_IN_VAL: 'a=b=c',
        UNQUOTED_COMMENT: 'hello',
        SINGLE_CHAR_QUOTE: '"',
        QUOTED_SINGLE_QUOTE: '"',
        EMPTY: '',
      });
    });
  });

  describe('loadEnvConfig', () => {
    it('loads from process.env with priority over .env.local', () => {
      const envLocalPath = path.join(tempDir, '.env.local');
      fs.writeFileSync(
        envLocalPath,
        'WITHIN_REASON_ADMIN_TOKEN=local-token\nWITHIN_REASON_URL=http://local:8453/',
      );

      const env = {
        WITHIN_REASON_ADMIN_TOKEN: 'env-token',
      };

      const config = loadEnvConfig(env, tempDir);
      expect(config.token).toBe('env-token');
      expect(config.url).toBe('http://local:8453');
    });

    it('falls back to .env.local when process.env is empty', () => {
      const envLocalPath = path.join(tempDir, '.env.local');
      fs.writeFileSync(
        envLocalPath,
        'WITHIN_REASON_ADMIN_TOKEN="file-token"\nWITHIN_REASON_URL=http://file:8453///',
      );

      const config = loadEnvConfig({}, tempDir);
      expect(config.token).toBe('file-token');
      expect(config.url).toBe('http://file:8453');
    });

    it('defaults URL to http://localhost:8453 and token to empty string when missing', () => {
      const config = loadEnvConfig({}, tempDir);
      expect(config.url).toBe('http://localhost:8453');
      expect(config.token).toBe('');
    });
  });

  describe('parseCliArgs', () => {
    it('parses --list with options', () => {
      const { command, options } = parseCliArgs([
        '--list',
        '--mode',
        'td',
        '--has-reports',
        '--has-errors',
        '--pinned',
        '--map',
        'Red Comet',
        '--since',
        '2026-12-01T00:00:00Z',
        '--limit',
        '25',
        '--json',
      ]);
      expect(command).toBe('list');
      expect(options.mode).toBe('td');
      expect(options.hasReports).toBe(true);
      expect(options.hasErrors).toBe(true);
      expect(options.pinned).toBe(true);
      expect(options.map).toBe('Red Comet');
      expect(options.since).toBe('2026-12-01T00:00:00Z');
      expect(options.limit).toBe('25');
      expect(options.json).toBe(true);
    });

    it('parses --summary with days and mode', () => {
      const { command, options } = parseCliArgs(['--summary', '--days', '14', '--mode', 'moba']);
      expect(command).toBe('summary');
      expect(options.days).toBe('14');
      expect(options.mode).toBe('moba');
    });

    it('parses --inspect with matchId', () => {
      const { command, options } = parseCliArgs(['--inspect', 'match_12345', '--json']);
      expect(command).toBe('inspect');
      expect(options.matchId).toBe('match_12345');
      expect(options.json).toBe(true);
    });

    it('parses --download with --replay-only and --out', () => {
      const { command, options } = parseCliArgs([
        '--download',
        'match_999',
        '--replay-only',
        '--out',
        tempDir,
      ]);
      expect(command).toBe('download');
      expect(options.matchId).toBe('match_999');
      expect(options.replayOnly).toBe(true);
      expect(options.out).toBe(tempDir);
    });

    it('parses --storage and --help', () => {
      expect(parseCliArgs(['--storage', '--json']).command).toBe('storage');
      expect(parseCliArgs(['--help']).command).toBe('help');
      expect(parseCliArgs(['-h']).options.help).toBe(true);
    });

    it('rejects unknown flags and missing values for value-taking flags', () => {
      expect(() => parseCliArgs(['--bogus'])).toThrow(/Unknown flag: --bogus/);
      expect(() => parseCliArgs(['--list', '--unknown-opt'])).toThrow(/Unknown flag/);
      expect(() => parseCliArgs(['--list', 'extra-pos'])).toThrow(/Unexpected argument/);
      for (const flag of ['--mode', '--map', '--since', '--limit', '--days', '--out', '--inspect', '--download']) {
        expect(() => parseCliArgs([flag])).toThrow(new RegExp(`Missing value for ${flag}`));
        expect(() => parseCliArgs([flag, '--json'])).toThrow(new RegExp(`Missing value for ${flag}`));
      }
    });
  });

  describe('validateMatchId & redactToken', () => {
    it('validates safe matchIds and rejects traversal or invalid characters', () => {
      expect(validateMatchId('match_2026-12-20.01')).toBe(true);
      expect(validateMatchId('../../../tmp/pwn')).toBe(false);
      expect(validateMatchId('a/b')).toBe(false);
      expect(validateMatchId('a\\b')).toBe(false);
      expect(validateMatchId('a..b')).toBe(false);
      expect(validateMatchId('bad\0id')).toBe(false);
      expect(validateMatchId('.hidden')).toBe(false);
      expect(validateMatchId('x')).toBe(false);
    });

    it('redacts every occurrence of token', () => {
      expect(redactToken('err tok123 and tok123!', 'tok123')).toBe(
        'err [REDACTED] and [REDACTED]!',
      );
    });
  });

  describe('buildApiUrl', () => {
    it('builds URL with query parameters correctly', () => {
      const url = buildApiUrl('http://localhost:8453', '/api/admin/matches', {
        mode: 'td',
        hasReports: '1',
        limit: 10,
        empty: undefined,
        nullVal: null,
      });
      expect(url).toBe('http://localhost:8453/api/admin/matches?mode=td&hasReports=1&limit=10');
    });
  });

  describe('runCli', () => {
    it('returns error code 1 when WITHIN_REASON_ADMIN_TOKEN is missing', async () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const mockFetch = vi.fn();
      const code = await runCli(['--list'], {}, tempDir, mockFetch);
      expect(code).toBe(1);
      expect(mockFetch).not.toHaveBeenCalled();
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('WITHIN_REASON_ADMIN_TOKEN is required'),
      );
    });

    it('returns error code 1 on unknown flags or missing flag values without calling fetch', async () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const mockFetch = vi.fn();
      const env = { WITHIN_REASON_ADMIN_TOKEN: 'secret-abc' };

      expect(await runCli(['--bogus'], env, tempDir, mockFetch)).toBe(1);
      expect(await runCli(['--inspect'], env, tempDir, mockFetch)).toBe(1);
      expect(await runCli(['--list', '--mode'], env, tempDir, mockFetch)).toBe(1);
      expect(mockFetch).not.toHaveBeenCalled();
      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('Unknown flag: --bogus'));
    });

    it('prints help with --days default 14 and exits 0', async () => {
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const code = await runCli(['--help'], {}, tempDir, vi.fn());
      expect(code).toBe(0);
      const helpOutput = logSpy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(helpOutput).toContain('default 14');
    });

    it('calls fetch with Bearer header, zero Cookie header, and exact =1 query params for --list', async () => {
      const listPayload: AdminMatchesListResponse = {
        total: 1,
        limit: 25,
        offset: 0,
        matches: [
          {
            matchId: 'match_td_001',
            roomId: 'room-1',
            startedAt: '2026-12-20T12:00:00.000Z',
            durationSec: 642,
            roomMode: 'custom',
            gameMode: 'td',
            mapName: 'Red Comet Remake 1.8',
            engineVersion: '2026.09.03',
            gameType: 'Beyond All Reason',
            players: [{ name: 'Alice', isSpectator: false }],
            modOptions: {},
            outcome: { status: 'completed', result: 'victory', waveReached: 30, livesRemaining: 12 },
            pinned: true,
            reportCount: 2,
            clientErrorCount: 1,
            interviewCount: 1,
            totalBytes: 204800,
            hasReplay: true,
            hasInfolog: true,
            hasScript: true,
            hasTelemetry: true,
          },
        ],
      };

      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => listPayload,
      });
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      const env = { WITHIN_REASON_ADMIN_TOKEN: 'test-token-secret' };
      const code = await runCli(
        ['--list', '--mode', 'td', '--has-reports', '--has-errors', '--limit', '25'],
        env,
        tempDir,
        mockFetch,
      );
      expect(code).toBe(0);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      const [calledUrl, calledOpts] = mockFetch.mock.calls[0];
      const parsedUrl = new URL(calledUrl);
      expect(parsedUrl.pathname).toBe('/api/admin/matches');
      expect(parsedUrl.searchParams.get('mode')).toBe('td');
      expect(parsedUrl.searchParams.get('hasReports')).toBe('1');
      expect(parsedUrl.searchParams.get('hasErrors')).toBe('1');
      expect(parsedUrl.searchParams.get('limit')).toBe('25');
      expect(calledOpts.headers.Authorization).toBe('Bearer test-token-secret');
      expect(calledOpts.headers.Cookie).toBeUndefined();
      expect(calledOpts.headers.cookie).toBeUndefined();

      const output = logSpy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(output).toContain('match_td_001');
      expect(output).toContain('Red Comet Remake 1.8');
      expect(output).toContain('642s');
      expect(output).toContain('reports=2');
      expect(output).toContain('errors=1');
      expect(output).toContain('interviews=1');
      expect(output).toContain('[PIN]');
    });

    it('calls fetch for --summary with mode & days and formats AdminAnalyticsSummary fields', async () => {
      const summaryPayload: AdminAnalyticsSummary = {
        mode: 'td',
        days: 14,
        matchCount: 5,
        completedCount: 4,
        avgDurationSec: 510,
        reportCategoryCounts: { balance: 3, ui: 1 },
        matchesWithErrors: 1,
        interviewCount: 3,
        avgFunRating: 4.33,
        difficultyCounts: { too_easy: 0, just_right: 2, too_hard: 1 },
        td: {
          avgWaveReached: 24.5,
          victoryRate: 0.6,
          topLeakedCreeps: [{ defName: 'armflea', count: 18 }],
          towerStats: [
            {
              towerId: 'armllt',
              matchesBuilt: 5,
              totalBuilt: 40,
              totalKills: 320,
              totalDamage: 54000,
              totalMetalInvested: 3400,
              damagePerMetal: 15.88,
              damagePerTowerWave: 900,
              damagePerMetalWave: 2.25,
            },
          ],
        },
      };

      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => summaryPayload,
      });
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      const env = { WITHIN_REASON_ADMIN_TOKEN: 'token-abc' };
      const code = await runCli(['--summary', '--mode', 'td', '--days', '14'], env, tempDir, mockFetch);
      expect(code).toBe(0);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      const parsedUrl = new URL(mockFetch.mock.calls[0][0]);
      expect(parsedUrl.pathname).toBe('/api/admin/analytics/summary');
      expect(parsedUrl.searchParams.get('mode')).toBe('td');
      expect(parsedUrl.searchParams.get('days')).toBe('14');

      const output = logSpy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(output).toContain('mode=td, last 14 days');
      expect(output).toContain('Matches: 5 (4 completed)');
      expect(output).toContain('4.33');
      expect(output).toContain('just_right=2');
      expect(output).toContain('Avg Wave Reached: 24.5');
      expect(output).toContain('Victory Rate: 60.0%');
      expect(output).toContain('armflea: 18');
      expect(output).toContain('armllt');
      expect(output).toContain('damage share=100.0%');
      expect(output).toContain('dmg/tower/wave=900, dmg/metal/wave=2.25');
    });

    it('calls fetch for --storage and formats MatchArchiveStorageStats fields', async () => {
      const storagePayload: MatchArchiveStorageStats = {
        archiveDir: '/data/match-archive',
        usedBytes: 512 * 1024 * 1024,
        maxBytes: 10 * 1024 * 1024 * 1024,
        usageRatio: 0.05,
        matchCount: 10,
        pinnedCount: 2,
        pinnedBytes: 128 * 1024 * 1024,
        pinnedWarning: false,
      };

      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => storagePayload,
      });
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      const env = { WITHIN_REASON_ADMIN_TOKEN: 'token-abc' };
      const code = await runCli(['--storage'], env, tempDir, mockFetch);
      expect(code).toBe(0);
      expect(mockFetch.mock.calls[0][0]).toContain('/api/admin/storage');

      const output = logSpy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(output).toContain('/data/match-archive');
      expect(output).toContain('10 (2 pinned)');
      expect(output).toContain('512.00 MiB / 10.00 GiB (5.0%)');
    });

    it('formats --inspect output from AdminMatchDetailResponse and supports --json', async () => {
      const detailPayload: AdminMatchDetailResponse = {
        meta: {
          matchId: 'match_inspect_1',
          roomId: 'room-42',
          startedAt: '2026-12-20T10:00:00.000Z',
          endedAt: '2026-12-20T10:15:00.000Z',
          durationSec: 900,
          roomMode: 'custom',
          gameMode: 'td',
          mapName: 'SpeedMetal',
          engineVersion: '2026.09.03',
          gameType: 'Beyond All Reason',
          players: [{ name: 'Alice', isSpectator: false }],
          modOptions: {},
          outcome: { status: 'completed', result: 'defeat', waveReached: 18, livesRemaining: 0 },
          pinned: false,
          reportCount: 1,
          clientErrorCount: 2,
          interviewCount: 1,
          totalBytes: 4096,
          hasReplay: true,
          hasInfolog: true,
          hasScript: true,
          hasTelemetry: true,
        },
        reports: [
          {
            reportId: 'rep-1',
            reportSeq: 1,
            source: 'ui',
            category: 'balance',
            note: 'Wave 18 air leak too fast',
            postGameNote: 'Needs AA buff',
            playerNum: 0,
            playerName: 'Alice',
            receivedAt: '2026-12-20T10:12:00.000Z',
            approxGameSec: 720,
            gameFrame: 21600,
            context: {
              recentErrors: ['Lua error 1', 'Lua error 2'],
            },
          },
        ],
        telemetry: {
          gameMode: 'td',
          updatedAt: '2026-12-20T10:15:00.000Z',
          durationSec: 900,
          waveReached: 18,
          livesRemaining: 0,
          waves: [{ wave: 18, count: 30 }],
          towers: {
            armrl: {
              built: 6,
              sold: 0,
              maxRank: 2,
              totalKills: 45,
              totalDamage: 12000,
              totalMetalInvested: 600,
            },
          },
        },
        interviews: [
          {
            matchId: 'match_inspect_1',
            playerName: 'Alice',
            submittedAt: '2026-12-20T10:16:00.000Z',
            funRating: 4,
            difficulty: 'too_hard',
            weakPicks: ['armrl'],
            strongPicks: ['armllt'],
            unfairWave: 18,
            freeText: 'Great pacing until wave 18',
          },
        ],
        files: {
          replayBytes: 2048,
          infologBytes: 1024,
          scriptBytes: 512,
          telemetryBytes: 256,
          reportsBytes: 128,
          interviewsBytes: 128,
        },
      };

      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => detailPayload,
      });
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const env = { WITHIN_REASON_ADMIN_TOKEN: 'token-abc' };

      const code = await runCli(['--inspect', 'match_inspect_1'], env, tempDir, mockFetch);
      expect(code).toBe(0);
      expect(mockFetch.mock.calls[0][0]).toBe(
        'http://localhost:8453/api/admin/matches/match_inspect_1',
      );
      const output = logSpy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(output).toContain('match_inspect_1');
      expect(output).toContain('Client Errors: 2');
      expect(output).toContain('#1 [balance/ui] Alice @ frame 21600 (720s) [2 recentErrors]: Wave 18 air leak too fast');
      expect(output).toContain('Post-game note: Needs AA buff');
      expect(output).toContain('Wave Reached: 18 | Lives Remaining: 0');
      expect(output).toContain('Alice: fun=4 | difficulty=too_hard | unfairWave=18');
      expect(output).toContain('Great pacing until wave 18');

      logSpy.mockClear();
      const jsonCode = await runCli(['--inspect', 'match_inspect_1', '--json'], env, tempDir, mockFetch);
      expect(jsonCode).toBe(0);
      expect(JSON.parse(logSpy.mock.calls[0][0])).toEqual(detailPayload);
    });

    it('rejects traversal matchId on --inspect and --download BEFORE calling fetch or writing', async () => {
      const mockFetch = vi.fn();
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const env = { WITHIN_REASON_ADMIN_TOKEN: 'token-abc' };

      expect(await runCli(['--inspect', '../../../tmp/pwn'], env, tempDir, mockFetch)).toBe(1);
      expect(await runCli(['--download', '../../../tmp/pwn', '--out', tempDir], env, tempDir, mockFetch)).toBe(1);
      expect(mockFetch).not.toHaveBeenCalled();
      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('Invalid matchId'));
    });

    it('downloads bundle zip and replay-only without Accept: application/json header', async () => {
      const zipContent = Buffer.from('PK\x03\x04fake-zip-content');
      const replayContent = Buffer.from('demo-sdfz-bytes');
      const mockFetch = vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          arrayBuffer: async () =>
            zipContent.buffer.slice(zipContent.byteOffset, zipContent.byteOffset + zipContent.byteLength),
        })
        .mockResolvedValueOnce({
          ok: true,
          arrayBuffer: async () =>
            replayContent.buffer.slice(
              replayContent.byteOffset,
              replayContent.byteOffset + replayContent.byteLength,
            ),
        });
      vi.spyOn(console, 'log').mockImplementation(() => {});

      const env = { WITHIN_REASON_ADMIN_TOKEN: 'token-abc' };

      const code1 = await runCli(['--download', 'match_abc123', '--out', tempDir], env, tempDir, mockFetch);
      expect(code1).toBe(0);
      expect(mockFetch.mock.calls[0][0]).toBe(
        'http://localhost:8453/api/admin/matches/match_abc123/bundle.zip',
      );
      expect(mockFetch.mock.calls[0][1].headers.Authorization).toBe('Bearer token-abc');
      expect(mockFetch.mock.calls[0][1].headers.Accept).toBeUndefined();
      expect(fs.readFileSync(path.join(tempDir, 'match_abc123-bundle.zip'))).toEqual(zipContent);

      const code2 = await runCli(
        ['--download', 'match_xyz', '--replay-only', '--out', tempDir],
        env,
        tempDir,
        mockFetch,
      );
      expect(code2).toBe(0);
      expect(mockFetch.mock.calls[1][0]).toBe(
        'http://localhost:8453/api/admin/matches/match_xyz/replay',
      );
      expect(fs.readFileSync(path.join(tempDir, 'match_xyz.sdfz'))).toEqual(replayContent);
    });

    it('handles HTTP 401/503/404 errors, redacts token if echoed in body, and truncates oversized bodies', async () => {
      const secret = 'secret-token-do-not-leak';
      const longEcho = `Bad token ${secret} and again ${secret} ` + 'x'.repeat(700);
      const mockFetch = vi
        .fn()
        .mockResolvedValueOnce({ ok: false, status: 401, text: async () => longEcho })
        .mockResolvedValueOnce({ ok: false, status: 503, text: async () => 'Admin API not configured' })
        .mockResolvedValueOnce({ ok: false, status: 404, text: async () => 'Match archive not found' });

      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const env = { WITHIN_REASON_ADMIN_TOKEN: secret };

      expect(await runCli(['--list'], env, tempDir, mockFetch)).toBe(1);
      expect(await runCli(['--storage'], env, tempDir, mockFetch)).toBe(1);
      expect(await runCli(['--inspect', 'missing_match'], env, tempDir, mockFetch)).toBe(1);

      const allErrors = consoleErrorSpy.mock.calls.map((c) => c.join(' '));
      expect(allErrors[0]).toContain('HTTP 401 - Bad token [REDACTED] and again [REDACTED]');
      expect(allErrors[0]).toContain('[truncated');
      expect(allErrors[1]).toContain('HTTP 503 - Admin API not configured');
      expect(allErrors[2]).toContain('HTTP 404 - Match archive not found');

      for (const msg of allErrors) {
        expect(msg).not.toContain(secret);
      }
    });
  });
});

it('encodes player names and uses standard TD rules unless explicitly overridden', async () => {
  const fetcher = vi.fn(async (_url: string) => Response.json({ runs: [] }));
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    for (const args of [
      ['--player', 'Cool Player'],
      ['--td-leaderboard'],
      ['--td-leaderboard', '--pack-version', 'td-v1', '--include-modified'],
    ]) {
      expect(
        await runCli(
          [...args, '--json'],
          { WITHIN_REASON_ADMIN_TOKEN: 'test' },
          process.cwd(),
          fetcher,
        ),
      ).toBe(0);
    }
    const urls = fetcher.mock.calls.map(([url]) => new URL(url));
    expect(urls[0].pathname).toBe('/api/admin/metrics/players/Cool%20Player');
    expect(urls[1].searchParams.get('standardRulesOnly')).toBe('true');
    expect(urls[2].searchParams.get('standardRulesOnly')).toBe('false');
    expect(urls[2].searchParams.get('packVersion')).toBe('td-v1');
    expect(
      parseCliArgs([
        '--players',
        '--mode',
        'standard',
        '--sort',
        'playtime',
        '--days',
        '30',
      ]).options.sort,
    ).toBe('playtime');
    expect(() => parseCliArgs(['--players', '--list'])).toThrow();
  } finally {
    log.mockRestore();
  }
});
