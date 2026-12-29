import { describe, expect, it, vi } from 'vitest';
import type { AdminMatchDetailResponse, MatchArchiveMeta } from '@within-reason/shared';
import { AdminPortal } from '../src/components/AdminPortal.js';
import { buildLobbyUrlFromAdmin } from '../src/main.js';
import {
  type FakeNode,
  collectText,
  createFakeDom,
  flushMicrotasks,
} from './fixtures/admin.js';

describe('Archive refresh, pagination and drafts', () => {
  it('discards stale refreshDashboard responses so slow earlier filters never overwrite newer results', async () => {
    const { root } = createFakeDom();
    let resolveSlowAll!: (res: Response) => void;
    let matchesCallCount = 0;

    const makeMeta = (matchId: string, mapName: string): MatchArchiveMeta => ({
      matchId,
      roomId: 'r1',
      startedAt: '2026-12-20T10:00:00.000Z',
      durationSec: 600,
      roomMode: 'custom',
      gameMode: 'td',
      mapName,
      engineVersion: '2025.04',
      gameType: 'BAR',
      players: [],
      modOptions: {},
      outcome: { status: 'completed', result: 'victory' },
      pinned: false,
      reportCount: 0,
      clientErrorCount: 0,
      interviewCount: 0,
      totalBytes: 100,
      hasReplay: false,
      hasInfolog: false,
      hasScript: false,
      hasTelemetry: false,
    });

    globalThis.fetch = vi.fn<typeof fetch>((url) => {
      const u = String(url);
      if (u === '/api/admin/auth/status') {
        return Promise.resolve(
          new Response(
            JSON.stringify({ configured: true, authenticated: true }),
            { status: 200 },
          ),
        );
      }
      if (u === '/api/admin/storage') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              archiveDir: '/tmp/a',
              usedBytes: 100,
              maxBytes: 1024,
              usageRatio: 0.1,
              matchCount: 1,
              pinnedCount: 0,
              pinnedBytes: 0,
              pinnedWarning: false,
            }),
            { status: 200 },
          ),
        );
      }
      if (u.startsWith('/api/admin/analytics/summary')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              mode: 'all',
              days: 14,
              matchCount: 1,
              completedCount: 1,
              avgDurationSec: 600,
              reportCategoryCounts: {},
              matchesWithErrors: 0,
              interviewCount: 0,
              avgFunRating: null,
              difficultyCounts: { too_easy: 0, just_right: 0, too_hard: 0 },
            }),
            { status: 200 },
          ),
        );
      }
      if (u.startsWith('/api/admin/matches?')) {
        matchesCallCount += 1;
        if (matchesCallCount === 1) {
          return new Promise<Response>((resolve) => {
            resolveSlowAll = resolve;
          });
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              matches: [makeMeta('fast-match', 'Newer Filter Map')],
              total: 1,
              limit: 50,
              offset: 0,
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    });

    const portal = new AdminPortal(root);
    const initPromise = portal.init();
    await flushMicrotasks();

    // Trigger a newer filter while initial refreshDashboard() is still in flight
    const modeSelect = (root as unknown as FakeNode).querySelector(
      '.admin-filter-mode',
    );
    expect(modeSelect).not.toBeNull();
    if (modeSelect) {
      modeSelect.value = 'td';
      modeSelect.dispatch('change');
    }
    await flushMicrotasks();

    expect(collectText(root as unknown as FakeNode)).toContain(
      'Newer Filter Map',
    );

    // Resolve the slow earlier response after the newer filter already rendered
    resolveSlowAll(
      new Response(
        JSON.stringify({
          matches: [makeMeta('stale-match', 'Stale Earlier Map')],
          total: 1,
          limit: 50,
          offset: 0,
        }),
        { status: 200 },
      ),
    );
    await initPromise;
    await flushMicrotasks();

    const finalText = collectText(root as unknown as FakeNode);
    expect(finalText).toContain('Newer Filter Map');
    expect(finalText).not.toContain('Stale Earlier Map');
  });

  it('preserves unsaved admin notes and tags across selecting another timeline report pill', async () => {
    const { root } = createFakeDom();
    const meta: MatchArchiveMeta = {
      matchId: 'match-notes-1',
      roomId: 'room-1',
      startedAt: '2026-12-20T10:00:00.000Z',
      durationSec: 600,
      roomMode: 'custom',
      gameMode: 'td',
      mapName: 'Full Metal Plate 1.7',
      engineVersion: '2025.04',
      gameType: 'BAR',
      players: [],
      modOptions: {},
      outcome: { status: 'completed', result: 'victory' },
      pinned: false,
      adminNotes: 'Saved server note',
      tags: ['saved-tag'],
      reportCount: 2,
      clientErrorCount: 0,
      interviewCount: 0,
      totalBytes: 512,
      hasReplay: false,
      hasInfolog: false,
      hasScript: false,
      hasTelemetry: false,
    };

    const detail: AdminMatchDetailResponse = {
      meta,
      reports: [
        {
          reportId: 'rep-1',
          reportSeq: 1,
          source: 'ui',
          category: 'bug',
          note: 'First report',
          playerNum: 0,
          playerName: 'Alice',
          receivedAt: '2026-12-20T10:02:00.000Z',
          approxGameSec: 120,
          gameFrame: 3600,
        },
        {
          reportId: 'rep-2',
          reportSeq: 2,
          source: 'chat',
          category: 'balance',
          note: 'Second report',
          playerNum: 1,
          playerName: 'Bob',
          receivedAt: '2026-12-20T10:05:00.000Z',
          approxGameSec: 300,
          gameFrame: 9000,
        },
      ],
      telemetry: null,
      interviews: [],
      files: {
        replayBytes: null,
        infologBytes: null,
        scriptBytes: null,
        telemetryBytes: null,
        reportsBytes: 128,
        interviewsBytes: null,
      },
    };

    globalThis.fetch = vi.fn<typeof fetch>(async (url) => {
      const u = String(url);
      if (u === '/api/admin/auth/status') {
        return new Response(
          JSON.stringify({ configured: true, authenticated: true }),
          { status: 200 },
        );
      }
      if (u === '/api/admin/storage') {
        return new Response(
          JSON.stringify({
            archiveDir: '/tmp/a',
            usedBytes: 512,
            maxBytes: 1024,
            usageRatio: 0.5,
            matchCount: 1,
            pinnedCount: 0,
            pinnedBytes: 0,
            pinnedWarning: false,
          }),
          { status: 200 },
        );
      }
      if (u.startsWith('/api/admin/matches?')) {
        return new Response(
          JSON.stringify({ matches: [meta], total: 1, limit: 50, offset: 0 }),
          { status: 200 },
        );
      }
      if (u.startsWith('/api/admin/analytics/summary')) {
        return new Response(
          JSON.stringify({
            mode: 'all',
            days: 14,
            matchCount: 1,
            completedCount: 1,
            avgDurationSec: 600,
            reportCategoryCounts: { bug: 1, balance: 1 },
            matchesWithErrors: 0,
            interviewCount: 0,
            avgFunRating: null,
            difficultyCounts: { too_easy: 0, just_right: 0, too_hard: 0 },
          }),
          { status: 200 },
        );
      }
      if (u === '/api/admin/matches/match-notes-1') {
        return new Response(JSON.stringify(detail), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const portal = new AdminPortal(root);
    await portal.init();
    const rootNode = root as unknown as FakeNode;
    rootNode.querySelector('.admin-match-row')?.click();
    await flushMicrotasks();

    const notesArea = rootNode.querySelector('.admin-notes-textarea');
    const tagsInput = rootNode.querySelector('.admin-tags-input');
    expect(notesArea).not.toBeNull();
    expect(tagsInput).not.toBeNull();
    if (notesArea) {
      notesArea.value = 'Unsaved admin triage notes';
      notesArea.dispatch('input');
    }
    if (tagsInput) {
      tagsInput.value = 'unsaved-tag, priority';
      tagsInput.dispatch('input');
    }

    // Click second timeline report pill -> triggers full re-render
    const secondPill = rootNode.querySelector('[data-report-id="rep-2"]');
    expect(secondPill).not.toBeNull();
    secondPill?.click();

    expect(collectText(rootNode)).toContain('Second report');
    expect(rootNode.querySelector('.admin-notes-textarea')?.value).toBe(
      'Unsaved admin triage notes',
    );
    expect(rootNode.querySelector('.admin-tags-input')?.value).toBe(
      'unsaved-tag, priority',
    );
  });

  it('recovers cleanly from an empty paginated page and strips both /admin and #admin on back navigation', async () => {
    expect(buildLobbyUrlFromAdmin('/admin', '#admin')).toBe('/');
    expect(buildLobbyUrlFromAdmin('/admin/matches', '#admin')).toBe('/');
    expect(buildLobbyUrlFromAdmin('/room/abc', '#admin')).toBe('/room/abc');
    expect(buildLobbyUrlFromAdmin('/admin', '')).toBe('/');

    const { root } = createFakeDom();
    const page1Meta: MatchArchiveMeta = {
      matchId: 'match-p1',
      roomId: 'room-1',
      startedAt: '2026-12-20T10:00:00.000Z',
      durationSec: 300,
      roomMode: 'custom',
      gameMode: 'standard',
      mapName: 'Page 1 Recovered Map',
      engineVersion: '2025.04',
      gameType: 'BAR',
      players: [],
      modOptions: {},
      outcome: { status: 'completed', result: 'victory' },
      pinned: false,
      reportCount: 0,
      clientErrorCount: 0,
      interviewCount: 0,
      totalBytes: 100,
      hasReplay: false,
      hasInfolog: false,
      hasScript: false,
      hasTelemetry: false,
    };

    const matchQueries: string[] = [];
    globalThis.fetch = vi.fn<typeof fetch>(async (url) => {
      const u = String(url);
      if (u === '/api/admin/auth/status') {
        return new Response(
          JSON.stringify({ configured: true, authenticated: true }),
          { status: 200 },
        );
      }
      if (u === '/api/admin/storage') {
        return new Response(
          JSON.stringify({
            archiveDir: '/tmp/a',
            usedBytes: 100,
            maxBytes: 1024,
            usageRatio: 0.1,
            matchCount: 50,
            pinnedCount: 0,
            pinnedBytes: 0,
            pinnedWarning: false,
          }),
          { status: 200 },
        );
      }
      if (u.startsWith('/api/admin/analytics/summary')) {
        return new Response(
          JSON.stringify({
            mode: 'all',
            days: 14,
            matchCount: 50,
            completedCount: 50,
            avgDurationSec: 300,
            reportCategoryCounts: {},
            matchesWithErrors: 0,
            interviewCount: 0,
            avgFunRating: null,
            difficultyCounts: { too_easy: 0, just_right: 0, too_hard: 0 },
          }),
          { status: 200 },
        );
      }
      if (u.startsWith('/api/admin/matches?')) {
        matchQueries.push(u);
        if (u.includes('offset=50')) {
          return new Response(
            JSON.stringify({ matches: [], total: 50, limit: 50, offset: 50 }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            matches: [page1Meta],
            total: matchQueries.length === 1 ? 51 : 50,
            limit: 50,
            offset: 0,
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const portal = new AdminPortal(root);
    await portal.init();
    await flushMicrotasks();
    // The last item on page two disappears before the page loads.
    root.querySelector<HTMLButtonElement>('.admin-next-page-btn')!.click();
    await flushMicrotasks();

    expect(matchQueries.map(q => new URLSearchParams(q.split('?')[1]).get('offset')))
      .toEqual(['0', '50', '0']);
    expect(collectText(root as unknown as FakeNode)).toContain(
      'Page 1 Recovered Map',
    );
  });

  it('does not clobber active draft notes/tags when an earlier Save Notes PATCH resolves after editing or switching matches', async () => {
    const { root } = createFakeDom();
    const metaA: MatchArchiveMeta = {
      matchId: 'match-a',
      roomId: 'r1',
      startedAt: '2026-12-20T10:00:00.000Z',
      durationSec: 300,
      roomMode: 'custom',
      gameMode: 'td',
      mapName: 'Map A',
      engineVersion: '2025.04',
      gameType: 'BAR',
      players: [],
      modOptions: {},
      outcome: { status: 'completed', result: 'victory' },
      pinned: false,
      adminNotes: 'Initial A',
      tags: ['a'],
      reportCount: 0,
      clientErrorCount: 0,
      interviewCount: 0,
      totalBytes: 100,
      hasReplay: false,
      hasInfolog: false,
      hasScript: false,
      hasTelemetry: false,
    };
    const metaB: MatchArchiveMeta = {
      ...metaA,
      matchId: 'match-b',
      mapName: 'Map B',
      adminNotes: 'Initial B',
      tags: ['b'],
    };

    const patchResolvers: Array<(res: Response) => void> = [];
    globalThis.fetch = vi.fn<typeof fetch>((url, init) => {
      const u = String(url);
      if (u === '/api/admin/auth/status') {
        return Promise.resolve(
          new Response(
            JSON.stringify({ configured: true, authenticated: true }),
            { status: 200 },
          ),
        );
      }
      if (u === '/api/admin/storage') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              archiveDir: '/tmp/a',
              usedBytes: 200,
              maxBytes: 1024,
              usageRatio: 0.2,
              matchCount: 2,
              pinnedCount: 0,
              pinnedBytes: 0,
              pinnedWarning: false,
            }),
            { status: 200 },
          ),
        );
      }
      if (u.startsWith('/api/admin/analytics/summary')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              mode: 'all',
              days: 14,
              matchCount: 2,
              completedCount: 2,
              avgDurationSec: 300,
              reportCategoryCounts: {},
              matchesWithErrors: 0,
              interviewCount: 0,
              avgFunRating: null,
              difficultyCounts: { too_easy: 0, just_right: 0, too_hard: 0 },
            }),
            { status: 200 },
          ),
        );
      }
      if (u.startsWith('/api/admin/matches?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              matches: [metaA, metaB],
              total: 2,
              limit: 50,
              offset: 0,
            }),
            { status: 200 },
          ),
        );
      }
      if (u === '/api/admin/matches/match-a' && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              meta: metaA,
              reports: [],
              telemetry: null,
              interviews: [],
              files: {
                replayBytes: null,
                infologBytes: null,
                scriptBytes: null,
                telemetryBytes: null,
                reportsBytes: null,
                interviewsBytes: null,
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (u === '/api/admin/matches/match-b' && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              meta: metaB,
              reports: [],
              telemetry: null,
              interviews: [],
              files: {
                replayBytes: null,
                infologBytes: null,
                scriptBytes: null,
                telemetryBytes: null,
                reportsBytes: null,
                interviewsBytes: null,
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (u === '/api/admin/matches/match-a' && init?.method === 'PATCH') {
        return new Promise<Response>((resolve) => {
          patchResolvers.push(resolve);
        });
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    });

    const portal = new AdminPortal(root);
    await portal.init();
    const rootNode = root as unknown as FakeNode;

    // 1. Open Match A, type and click Save Notes while PATCH stays in flight
    rootNode.querySelectorAll('.admin-match-row')[0]?.click();
    await flushMicrotasks();

    const notesA = rootNode.querySelector('.admin-notes-textarea');
    if (notesA) {
      notesA.value = 'First saved A';
      notesA.dispatch('input');
    }
    rootNode.querySelector('.admin-save-notes-btn')?.click();

    // Case B: Keep typing newer edits in Match A while PATCH #1 is still in flight
    if (notesA) {
      notesA.value = 'Newer unsaved edit in A';
      notesA.dispatch('input');
    }
    expect(rootNode.querySelector('.admin-save-status')?.textContent).toBe('');

    patchResolvers[0]?.(
      new Response(
        JSON.stringify({ ...metaA, adminNotes: 'First saved A', tags: ['a'] }),
        { status: 200 },
      ),
    );
    await flushMicrotasks();

    // Newer unsaved edit in A must NOT be overwritten by resolving PATCH #1
    expect(rootNode.querySelector('.admin-notes-textarea')?.value).toBe(
      'Newer unsaved edit in A',
    );
    expect(rootNode.querySelector('.admin-save-status')?.textContent).toBe('');

    // 2. Click Save Notes again on Match A, then immediately switch to Match B before PATCH #2 resolves
    rootNode.querySelector('.admin-save-notes-btn')?.click();
    rootNode.querySelectorAll('.admin-match-row')[1]?.click();
    await flushMicrotasks();

    expect(rootNode.querySelector('.admin-notes-textarea')?.value).toBe(
      'Initial B',
    );

    patchResolvers[1]?.(
      new Response(
        JSON.stringify({
          ...metaA,
          adminNotes: 'Newer unsaved edit in A',
          tags: ['a'],
        }),
        { status: 200 },
      ),
    );
    await flushMicrotasks();

    // Match B's draft and status must remain completely intact
    expect(rootNode.querySelector('.admin-notes-textarea')?.value).toBe(
      'Initial B',
    );
    expect(rootNode.querySelector('.admin-tags-input')?.value).toBe('b');
    expect(rootNode.querySelector('.admin-save-status')?.textContent).toBe('');
  });
});
