/**
 * Unit Tests for Agent CLI Fetch Helper (`scripts/fetch-match-report.mjs`)
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

import {
  parseDotEnv,
  loadEnvConfig,
  parseCliArgs,
  buildApiUrl,
  runCli,
} from './fetchMatchReportExportMock.js';

describe('fetch-match-report CLI helper', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fetch-cli-test-'));
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  describe('parseDotEnv', () => {
    it('parses KEY=VALUE pairs, quotes, and comments', () => {
      const content = `
        # Comment line
        WITHIN_REASON_URL=http://example.com:8453
        WITHIN_REASON_ADMIN_TOKEN="secret-token-123"
        FOO='bar#baz'
        # another comment
        EMPTY=
      `;
      const parsed = parseDotEnv(content);
      expect(parsed).toEqual({
        WITHIN_REASON_URL: 'http://example.com:8453',
        WITHIN_REASON_ADMIN_TOKEN: 'secret-token-123',
        FOO: 'bar#baz',
        EMPTY: '',
      });
    });
  });

  describe('loadEnvConfig', () => {
    it('loads from process.env with priority over .env.local', () => {
      const envLocalPath = path.join(tempDir, '.env.local');
      fs.writeFileSync(envLocalPath, 'WITHIN_REASON_ADMIN_TOKEN=local-token\nWITHIN_REASON_URL=http://local:8453');

      const env = {
        WITHIN_REASON_ADMIN_TOKEN: 'env-token',
      };

      const config = loadEnvConfig(env, tempDir);
      expect(config.token).toBe('env-token');
      expect(config.url).toBe('http://local:8453'); // falls back to .env.local for URL if not in env
    });

    it('falls back to .env.local when process.env is empty', () => {
      const envLocalPath = path.join(tempDir, '.env.local');
      fs.writeFileSync(envLocalPath, 'WITHIN_REASON_ADMIN_TOKEN=file-token\nWITHIN_REASON_URL=http://file:8453');

      const config = loadEnvConfig({}, tempDir);
      expect(config.token).toBe('file-token');
      expect(config.url).toBe('http://file:8453');
    });

    it('defaults URL to http://localhost:8453 and token to empty string', () => {
      const config = loadEnvConfig({}, tempDir);
      expect(config.url).toBe('http://localhost:8453');
      expect(config.token).toBe('');
    });
  });

  describe('parseCliArgs', () => {
    it('parses --list with options', () => {
      const { command, options } = parseCliArgs(['--list', '--mode', 'td', '--has-reports', '--limit', '25', '--json']);
      expect(command).toBe('list');
      expect(options.mode).toBe('td');
      expect(options.hasReports).toBe(true);
      expect(options.limit).toBe('25');
      expect(options.json).toBe(true);
    });

    it('parses --summary with days', () => {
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
      const { command, options } = parseCliArgs(['--download', 'match_999', '--replay-only', '--out', tempDir]);
      expect(command).toBe('download');
      expect(options.matchId).toBe('match_999');
      expect(options.replayOnly).toBe(true);
      expect(options.out).toBe(tempDir);
    });

    it('parses --storage', () => {
      const { command, options } = parseCliArgs(['--storage', '--json']);
      expect(command).toBe('storage');
      expect(options.json).toBe(true);
    });
  });

  describe('buildApiUrl', () => {
    it('builds URL with query parameters correctly', () => {
      const url = buildApiUrl('http://localhost:8453', '/api/admin/matches', {
        mode: 'td',
        limit: 10,
        empty: undefined,
        nullVal: null,
      });
      expect(url).toBe('http://localhost:8453/api/admin/matches?mode=td&limit=10');
    });
  });

  describe('runCli', () => {
    it('returns error code 1 when WITHIN_REASON_ADMIN_TOKEN is missing', async () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const code = await runCli(['--list'], {}, tempDir, vi.fn());
      expect(code).toBe(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('WITHIN_REASON_ADMIN_TOKEN is required'));
      consoleErrorSpy.mockRestore();
    });

    it('calls fetch with correct Bearer header for --list', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ total: 1, matches: [{ matchId: 'm1', mode: 'td', mapName: 'CorePrime' }] }),
      });

      const env = { WITHIN_REASON_ADMIN_TOKEN: 'test-token-secret' };
      const code = await runCli(['--list', '--mode', 'td'], env, tempDir, mockFetch);
      expect(code).toBe(0);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      const [calledUrl, calledOpts] = mockFetch.mock.calls[0];
      expect(calledUrl).toContain('/api/admin/matches?mode=td');
      expect(calledOpts.headers['Authorization']).toBe('Bearer test-token-secret');
    });

    it('calls fetch for --summary with days', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ windowDays: 14, totalMatches: 5 }),
      });

      const env = { WITHIN_REASON_ADMIN_TOKEN: 'token-abc' };
      const code = await runCli(['--summary', '--days', '14'], env, tempDir, mockFetch);
      expect(code).toBe(0);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch.mock.calls[0][0]).toContain('/api/admin/analytics/summary?days=14');
    });

    it('calls fetch for --storage', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ matchCount: 10, totalBytes: 1048576, maxGb: 10, usagePercent: 1 }),
      });

      const env = { WITHIN_REASON_ADMIN_TOKEN: 'token-abc' };
      const code = await runCli(['--storage', '--json'], env, tempDir, mockFetch);
      expect(code).toBe(0);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch.mock.calls[0][0]).toContain('/api/admin/storage');
    });

    it('downloads bundle zip successfully to disk', async () => {
      const zipContent = Buffer.from('PK\x03\x04fake-zip-content');
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        arrayBuffer: async () => zipContent.buffer.slice(zipContent.byteOffset, zipContent.byteOffset + zipContent.byteLength),
      });

      const env = { WITHIN_REASON_ADMIN_TOKEN: 'token-abc' };
      const code = await runCli(['--download', 'match_abc123', '--out', tempDir], env, tempDir, mockFetch);
      expect(code).toBe(0);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch.mock.calls[0][0]).toContain('/api/admin/matches/match_abc123/bundle.zip');

      const savedPath = path.join(tempDir, 'match_abc123-bundle.zip');
      expect(fs.existsSync(savedPath)).toBe(true);
      const savedBytes = fs.readFileSync(savedPath);
      expect(savedBytes).toEqual(zipContent);
    });

    it('downloads replay-only successfully when --replay-only is passed', async () => {
      const replayContent = Buffer.from('demo-sdfz-bytes');
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        arrayBuffer: async () => replayContent.buffer.slice(replayContent.byteOffset, replayContent.byteOffset + replayContent.byteLength),
      });

      const env = { WITHIN_REASON_ADMIN_TOKEN: 'token-abc' };
      const code = await runCli(['--download', 'match_xyz', '--replay-only', '--out', tempDir], env, tempDir, mockFetch);
      expect(code).toBe(0);
      expect(mockFetch.mock.calls[0][0]).toContain('/api/admin/matches/match_xyz/replay');

      const savedPath = path.join(tempDir, 'match_xyz.sdfz');
      expect(fs.existsSync(savedPath)).toBe(true);
      expect(fs.readFileSync(savedPath)).toEqual(replayContent);
    });

    it('handles HTTP error responses gracefully without leaking tokens', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        text: async () => 'Unauthorized access',
      });
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      const env = { WITHIN_REASON_ADMIN_TOKEN: 'secret-token-do-not-leak' };
      const code = await runCli(['--list'], env, tempDir, mockFetch);
      expect(code).toBe(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('HTTP 401 - Unauthorized access'));
      // Ensure secret token was not logged anywhere
      for (const call of consoleErrorSpy.mock.calls) {
        const loggedText = call.join(' ');
        expect(loggedText).not.toContain('secret-token-do-not-leak');
      }
      consoleErrorSpy.mockRestore();
    });
  });
});
