import { describe, expect, it, vi } from 'vitest';
import type {
  AdminAnalyticsSummary,
  AdminMatchDetailResponse,
  MatchArchiveMeta,
  MatchArchiveStorageStats,
} from '@within-reason/shared';
import {
  AdminPortal,
  buildResumeFrameCommand,
  computeReportTimelinePercent,
  formatBytes,
  formatLiveRoomMode,
  formatMatchOutcome,
  isAdminRoute as isAdminRouteFromPortal,
} from '../src/components/AdminPortal.js';
import { isAdminRoute } from '../src/main.js';
import {
  type FakeNode,
  findNodes,
  collectText,
  createFakeDom,
  flushMicrotasks,
} from './fixtures/admin.js';

describe('AdminPortal helpers and component', () => {
  it('validates route matching and pure formatting/timeline helpers', () => {
    expect(isAdminRoute('/admin', '')).toBe(true);
    expect(isAdminRoute('/admin/matches', '')).toBe(true);
    expect(isAdminRoute('/', '#admin')).toBe(true);
    expect(isAdminRoute('/room/abc', '')).toBe(false);
    expect(isAdminRouteFromPortal('/admin', '')).toBe(true);

    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(3.4 * 1024 ** 3)).toBe('3.4 GiB');
    expect(formatBytes(10 * 1024 ** 3)).toBe('10.0 GiB');

    expect(
      formatMatchOutcome({
        gameMode: 'td',
        outcome: { status: 'completed', waveReached: 19, result: 'defeat' },
      }),
    ).toBe('Wave 19 DEFEAT');
    expect(formatLiveRoomMode({ mode: 'custom', gameMode: 'armsrace' })).toBe('Arms Race');
    expect(formatLiveRoomMode({ mode: 'custom', gameMode: 'glasswake' })).toBe('Glasswake');
    expect(formatMatchOutcome({
      gameMode: 'glasswake',
      outcome: { status: 'completed', waveReached: 10, result: 'victory' },
    })).toBe('Wave 10 VICTORY');
    expect(
      formatMatchOutcome({
        gameMode: 'moba',
        outcome: { status: 'completed', result: 'victory' },
      }),
    ).toBe('Victory');

    expect(
      computeReportTimelinePercent({ approxGameSec: 300 }, 600),
    ).toBeCloseTo(50);
    expect(
      computeReportTimelinePercent({ gameFrame: 9000 }, 600),
    ).toBeCloseTo(50);

    expect(
      buildResumeFrameCommand(
        { matchId: 'match-42' },
        { reportSeq: 1, gameFrame: 12345 },
      ),
    ).toBe('matchId: match-42 | frame: 12345 (resume targetFrame=12345)');
  });

  it('renders 503 unconfigured state cleanly', async () => {
    const { root } = createFakeDom();
    globalThis.fetch = vi.fn<typeof fetch>(async () => {
      return new Response(
        JSON.stringify({
          error: 'ADMIN_NOT_CONFIGURED',
          configured: false,
          authenticated: false,
        }),
        { status: 503 },
      );
    });

    const portal = new AdminPortal(root);
    await portal.init();
    const text = collectText(root as unknown as FakeNode);
    expect(text).toContain('WITHIN_REASON_ADMIN_TOKEN');
  });

  it('supports login, storage warning, match filtering, pinning, two-click delete, and detail inspector', async () => {
    const { root, clipboardMock } = createFakeDom();
    let authed = false;
    const sampleMeta: MatchArchiveMeta = {
      matchId: 'match-td-99',
      roomId: 'room-9',
      startedAt: '2026-12-20T10:00:00.000Z',
      endedAt: '2026-12-20T10:15:00.000Z',
      durationSec: 900,
      roomMode: 'custom',
      gameMode: 'td',
      mapName: 'Full Metal Plate 1.7',
      engineVersion: '2025.04',
      gameType: 'BAR',
      players: [{ name: 'Alice', isSpectator: false }],
      modOptions: {},
      outcome: { status: 'completed', waveReached: 19, result: 'defeat' },
      pinned: false,
      adminNotes: 'Initial note',
      tags: ['td', 'wave19'],
      reportCount: 1,
      clientErrorCount: 2,
      interviewCount: 1,
      avgFunRating: 4,
      totalBytes: 2048,
      hasReplay: true,
      hasInfolog: true,
      hasScript: true,
      hasTelemetry: true,
    };

    const sampleStorage: MatchArchiveStorageStats = {
      archiveDir: '/tmp/archive',
      usedBytes: 8.5 * 1024 ** 3,
      maxBytes: 10 * 1024 ** 3,
      usageRatio: 0.85,
      matchCount: 42,
      pinnedCount: 4,
      pinnedBytes: 8.2 * 1024 ** 3,
      pinnedWarning: true,
    };

    const sampleAnalytics: AdminAnalyticsSummary = {
      mode: 'all',
      days: 14,
      matchCount: 42,
      completedCount: 40,
      avgDurationSec: 800,
      reportCategoryCounts: { balance: 5 },
      matchesWithErrors: 3,
      interviewCount: 12,
      avgFunRating: 4.3,
      difficultyCounts: { too_easy: 1, just_right: 8, too_hard: 3 },
      td: {
        avgWaveReached: 18.5,
        victoryRate: 0.25,
        topLeakedCreeps: [{ defName: 'armflea', count: 14 }],
        towerStats: [],
      },
    };

    const sampleDetail: AdminMatchDetailResponse = {
      meta: sampleMeta,
      reports: [
        {
          reportId: 'rep-1',
          reportSeq: 1,
          source: 'ui',
          category: 'bug',
          note: 'Error on wave 19',
          postGameNote: 'Happened right as boss spawned',
          playerNum: 0,
          playerName: 'Alice',
          receivedAt: '2026-12-20T10:10:00.000Z',
          approxGameSec: 450,
          gameFrame: 13500,
          context: {
            gameFrame: 13500,
            clock: '07:30',
            camera: { px: 100, pz: 200 },
            cursorWorld: { x: 512, z: 768 },
            selectedUnits: [{ defName: 'zzz_td_twr_llt', hp: 500, maxHp: 500 }],
            modeState: { wave: 19 },
            recentErrors: ['[LuaUI::Error] nil index in td_hud.lua:42'],
          },
        },
      ],
      telemetry: {
        gameMode: 'td',
        updatedAt: '2026-12-20T10:15:00.000Z',
        waves: [
          {
            wave: 19,
            domains: ['armored'],
            count: 20,
            totalHp: 12000,
            livesBefore: 10,
            livesAfter: 4,
            leakedByDef: { armbull: 6 },
            durationSec: 45,
            metalTotal: 420,
          },
        ],
        variant: 'versus',
        towers: {
          zzz_td_twr_doom: {
            built: 1,
            sold: 0,
            maxRank: 2,
            totalKills: 12,
            totalDamage: 6000,
            totalMetalInvested: 200,
          },
          zzz_td_twr_llt: {
            built: 8,
            sold: 1,
            maxRank: 3,
            totalKills: 45,
            totalDamage: 18000,
            towerWaves: 4.5,
            metalWaves: 800,
            totalMetalInvested: 1000,
          },
        },
      },
      interviews: [
        {
          matchId: 'match-td-99',
          playerName: 'Alice',
          submittedAt: '2026-12-20T10:16:00.000Z',
          funRating: 4,
          difficulty: 'too_hard',
          weakPicks: ['zzz_td_twr_llt'],
          unfairWave: 19,
          freeText: 'Wave 19 armored spike was rough',
        },
      ],
      files: {
        replayBytes: 1000,
        infologBytes: 500,
        scriptBytes: 300,
        telemetryBytes: 248,
        reportsBytes: 120,
        interviewsBytes: 90,
      },
    };

    const fetchSpy = vi.fn<typeof fetch>(async (url, init) => {
      const u = String(url);
      if (u === '/api/admin/auth/status') {
        return new Response(
          JSON.stringify({ configured: true, authenticated: authed }),
          { status: 200 },
        );
      }
      if (u === '/api/admin/auth/login') {
        const body = JSON.parse(String(init?.body));
        if (body.token === 'wrong') {
          return new Response(
            JSON.stringify({ error: 'UNAUTHORIZED', message: 'Invalid admin token' }),
            { status: 401 },
          );
        }
        authed = true;
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (u === '/api/admin/version') {
        return Response.json({ deployed: 'a'.repeat(40), master: 'b'.repeat(40), checkedAt: Date.now() });
      }
      if (u === '/api/admin/storage') {
        return new Response(JSON.stringify(sampleStorage), { status: 200 });
      }
      if (u.startsWith('/api/admin/matches?')) {
        return new Response(
          JSON.stringify({
            matches: [sampleMeta],
            total: 1,
            limit: 50,
            offset: 0,
          }),
          { status: 200 },
        );
      }
      if (u.startsWith('/api/admin/analytics/summary')) {
        return new Response(JSON.stringify(sampleAnalytics), { status: 200 });
      }
      if (u === '/api/admin/matches/match-td-99' && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify(sampleDetail), { status: 200 });
      }
      if (u === '/api/admin/matches/match-td-99' && init?.method === 'PATCH') {
        const patch = JSON.parse(String(init.body));
        Object.assign(sampleMeta, patch);
        return new Response(JSON.stringify(sampleMeta), { status: 200 });
      }
      if (u === '/api/admin/matches/match-td-99' && init?.method === 'DELETE') {
        return new Response(JSON.stringify({ ok: true, deleted: true }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    globalThis.fetch = fetchSpy;

    const portal = new AdminPortal(root);
    await portal.init();
    const rootNode = root as unknown as FakeNode;

    // 1. Login form shown, handles invalid token, then valid login
    const tokenInput = rootNode.querySelector('.admin-token-input');
    const loginForm = rootNode.querySelector('.admin-login-form');
    expect(tokenInput).not.toBeNull();
    if (tokenInput) tokenInput.value = 'wrong';
    loginForm?.dispatch('submit');
    await flushMicrotasks();
    expect(collectText(rootNode)).toContain('Invalid admin token');

    const tokenInput2 = rootNode.querySelector('.admin-token-input');
    const loginForm2 = rootNode.querySelector('.admin-login-form');
    if (tokenInput2) tokenInput2.value = 'good-token';
    loginForm2?.dispatch('submit');
    await flushMicrotasks();

    // 2. Storage bar + pinnedWarning + analytics + row rendered
    const dashboardText = collectText(rootNode);
    expect(dashboardText).toContain('8.5 GiB / 10.0 GiB used (42 matches, 4 pinned)');
    const progressBar = rootNode.querySelector('.admin-storage-track');
    expect(progressBar?.attrs['aria-label']).toBe('Archive storage budget');
    expect(progressBar?.attrs['aria-valuetext']).toContain('8.5 GiB / 10.0 GiB');
    expect(dashboardText).toContain('Pinned matches exceed 80% of the archive budget');
    expect(dashboardText).toContain('TD Avg Wave');
    expect(rootNode.querySelector('.admin-tab-campaigns')?.textContent).toBe('Campaign balance');
    expect(dashboardText).toContain('Scavenger Siege');
    expect(formatLiveRoomMode({ mode: 'custom', gameMode: 'scav' })).toBe('Scavenger Siege');
    expect(dashboardText).toContain('Differs from master');
    expect(dashboardText).toContain('Deployed aaaaaaaaaa');
    expect(dashboardText).toContain('master bbbbbbbbbb');
    expect(dashboardText).toContain('Wave 19 DEFEAT');
    expect(dashboardText).toContain('2 err');

    // 3. Pin toggle calls PATCH
    const pinBtn = rootNode.querySelector('.admin-pin-btn');
    pinBtn?.click();
    await flushMicrotasks();
    expect(sampleMeta.pinned).toBe(true);

    // 4. Filter by mode triggers query
    const modeSelect = rootNode.querySelector('.admin-filter-mode');
    if (modeSelect) {
      modeSelect.value = 'td';
      modeSelect.dispatch('change');
    }
    await flushMicrotasks();
    expect(
      fetchSpy.mock.calls.some(([u]) => String(u).includes('/api/admin/matches?mode=td')),
    ).toBe(true);

    // 5. Clicking match row opens Detail Inspector with timeline, console errors, copy command, telemetry, interviews
    const row = rootNode.querySelector('.admin-match-row');
    row?.click();
    await flushMicrotasks();

    const detailText = collectText(rootNode);
    expect(detailText).toContain('[LuaUI::Error] nil index in td_hud.lua:42');
    expect(detailText).toContain('Light Laser');
    expect(detailText).toContain('all lanes combined');
    expect(detailText).toContain('Damage share');
    expect(detailText).toContain('75.0%');
    expect(detailText).toContain('4000');
    expect(detailText).toContain('22.50');
    expect(detailText).toContain('25.0%');
    expect(detailText).toContain('Wave 19 armored spike was rough');

    const copyBtn = rootNode.querySelector('.admin-copy-resume-btn');
    copyBtn?.click();
    await flushMicrotasks();
    expect(clipboardMock).toHaveBeenCalledWith(
      'matchId: match-td-99 | frame: 13500 (resume targetFrame=13500)',
    );
    expect(collectText(rootNode)).toContain('Copied!');

    // 6. Save Admin Notes & Tags
    const notesArea = rootNode.querySelector('.admin-notes-textarea');
    const tagsInput = rootNode.querySelector('.admin-tags-input');
    if (notesArea) notesArea.value = 'Confirmed armor scaling bug';
    if (tagsInput) tagsInput.value = 'td, verified, wave19';
    rootNode.querySelector('.admin-save-notes-btn')?.click();
    await flushMicrotasks();
    expect(sampleMeta.adminNotes).toBe('Confirmed armor scaling bug');
    expect(sampleMeta.tags).toEqual(['td', 'verified', 'wave19']);
    expect(collectText(rootNode)).toContain('Saved!');

    // 7. Two-click delete confirm with Cancel and pinned warning
    const delBtn1 = rootNode.querySelector('.admin-delete-btn');
    expect(delBtn1?.textContent).toBe('Delete');
    delBtn1?.click();
    const delBtn2 = rootNode.querySelector('.admin-delete-btn');
    expect(delBtn2?.textContent).toBe('Confirm Delete?');
    expect(rootNode.querySelector('.admin-delete-cancel-btn')).not.toBeNull();
    expect(rootNode.querySelector('.admin-pinned-delete-warning')?.textContent).toBe('Pinned match!');
    // Cancel disarms confirmation
    rootNode.querySelector('.admin-delete-cancel-btn')?.click();
    expect(rootNode.querySelector('.admin-delete-btn')?.textContent).toBe('Delete');
    // Re-arm and confirm
    rootNode.querySelector('.admin-delete-btn')?.click();
    rootNode.querySelector('.admin-delete-btn')?.click();
    await flushMicrotasks();
    expect(
      fetchSpy.mock.calls.some(
        ([u, init]) =>
          String(u) === '/api/admin/matches/match-td-99' &&
          init?.method === 'DELETE',
      ),
    ).toBe(true);
  });

  it('renders MOBA, Standard and Hell Raptors telemetry in the detail inspector', async () => {
    const { root } = createFakeDom();
    const mobaMeta: MatchArchiveMeta = {
      matchId: 'match-moba-1',
      roomId: 'room-2',
      startedAt: '2026-12-20T11:00:00.000Z',
      durationSec: 1200,
      roomMode: 'custom',
      gameMode: 'moba',
      mapName: 'Summoners Rift',
      engineVersion: '2025.04',
      gameType: 'BAR',
      players: [],
      modOptions: {},
      outcome: { status: 'completed', result: 'victory' },
      pinned: false,
      reportCount: 0,
      clientErrorCount: 0,
      interviewCount: 0,
      totalBytes: 1024,
      hasReplay: false,
      hasInfolog: false,
      hasScript: false,
      hasTelemetry: true,
    };

    const stdMeta: MatchArchiveMeta = {
      ...mobaMeta,
      matchId: 'match-std-1',
      gameMode: 'standard',
      mapName: 'Red Comet',
    };
    const siegeMeta: MatchArchiveMeta = {
      ...stdMeta,
      matchId: 'match-siege-1',
      gameMode: 'siege',
    };

    let currentDetail: AdminMatchDetailResponse = {
      meta: mobaMeta,
      reports: [],
      telemetry: {
        gameMode: 'moba',
        updatedAt: '2026-12-20T11:20:00.000Z',
        blueKills: 14,
        redKills: 9,
        turretFallTimes: [{ side: 'red', lane: 'mid', tier: 1, timeSec: 420 }],
        champions: [
          {
            defName: 'zzz_moba_champ_vanguard',
            team: 0,
            lane: 'mid',
            level: 11,
            kills: 6,
            deaths: 2,
            assists: 4,
            gold: 5200,
          },
        ],
      },
      interviews: [],
      files: {
        replayBytes: null,
        infologBytes: null,
        scriptBytes: null,
        telemetryBytes: 512,
        reportsBytes: null,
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
            usedBytes: 1024,
            maxBytes: 1024 ** 3,
            usageRatio: 0.001,
            matchCount: 2,
            pinnedCount: 0,
            pinnedBytes: 0,
            pinnedWarning: false,
          }),
          { status: 200 },
        );
      }
      if (u.startsWith('/api/admin/matches?')) {
        return new Response(
          JSON.stringify({
            matches: [mobaMeta, stdMeta, siegeMeta],
            total: 3,
            limit: 50,
            offset: 0,
          }),
          { status: 200 },
        );
      }
      if (u.startsWith('/api/admin/analytics/summary')) {
        return new Response(
          JSON.stringify({
            mode: 'all',
            days: 14,
            matchCount: 2,
            completedCount: 2,
            avgDurationSec: 1200,
            reportCategoryCounts: {},
            matchesWithErrors: 0,
            interviewCount: 0,
            avgFunRating: null,
            difficultyCounts: { too_easy: 0, just_right: 0, too_hard: 0 },
          }),
          { status: 200 },
        );
      }
      if (u === '/api/admin/matches/match-moba-1') {
        return new Response(JSON.stringify(currentDetail), { status: 200 });
      }
      if (u === '/api/admin/matches/match-siege-1') {
        return Response.json({
          ...currentDetail,
          meta: siegeMeta,
          telemetry: {
            gameMode: 'siege', updatedAt: '2026-12-20T11:20:00.000Z',
            extra: { siege: { anger: 100, waves: 6, queensKilled: 3, bonus: 0 } },
          },
        });
      }
      if (u === '/api/admin/matches/match-std-1') {
        return new Response(
          JSON.stringify({
            meta: stdMeta,
            reports: [],
            telemetry: {
              gameMode: 'standard',
              updatedAt: '2026-12-20T11:20:00.000Z',
              teamCount: 2,
              customUnitsEnabled: ['zzz_siege_walker'],
              customUnitsBuiltCount: 7,
            },
            interviews: [],
            files: {
              replayBytes: null,
              infologBytes: null,
              scriptBytes: null,
              telemetryBytes: 256,
              reportsBytes: null,
              interviewsBytes: null,
            },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const portal = new AdminPortal(root);
    await portal.init();
    const rootNode = root as unknown as FakeNode;
    const rows = rootNode.querySelectorAll('.admin-match-row');
    expect(rows).toHaveLength(3);
    expect(formatLiveRoomMode({ mode: 'custom', gameMode: 'siege' })).toBe('Hell Raptors');
    expect(collectText(rows[2])).toContain('Hell Raptors');
    expect(collectText(rootNode.querySelector('.admin-filter-mode')!)).toContain('Hell Raptors');

    rows[0]?.click();
    await flushMicrotasks();
    const mobaText = collectText(rootNode);
    expect(mobaText).toContain('Blue Kills: 14');
    expect(mobaText).toContain('zzz_moba_champ_vanguard');
    expect(mobaText).toContain('6/2/4');

    const rows2 = rootNode.querySelectorAll('.admin-match-row');
    rows2[1]?.click();
    await flushMicrotasks();
    const stdText = collectText(rootNode);
    expect(stdText).toContain('Team Count: 2');
    expect(stdText).toContain('zzz_siege_walker');
    expect(stdText).toContain('Custom Units Built: 7');

    rootNode.querySelectorAll('.admin-match-row')[2].click();
    await flushMicrotasks();
    const siegeText = collectText(rootNode);
    expect(siegeText).toContain('Raptor anger: 100%');
    expect(siegeText).toContain('Bonus waves: 6');
    expect(siegeText).toContain('Queens killed: 3');
    expect(siegeText).toContain('Income bonus: 0%');
    expect(siegeText).not.toContain('Custom Units Built');
  });
});

it('opens player history from a versioned TD squad and follows the archive link', async () => {
  const { root } = createFakeDom();
  const view = root as unknown as FakeNode;
  const player = {
    displayName: 'Cool Player',
    playerKey: 'cool_player',
    matchesPlayed: 1,
    modeBreakdown: { td: 1 },
  };
  const match = {
    matchId: 'game',
    startedAt: new Date().toISOString(),
    hasArchive: true,
    teammates: [],
    opponents: [],
    players: ['Cool Player'],
    tdStandardRules: true,
  };
  const calls: string[] = [];
  globalThis.fetch = vi.fn<typeof fetch>(async (url) => {
    const path = String(url);
    calls.push(path);
    if (path.endsWith('/auth/status'))
      return Response.json({ configured: true, authenticated: true });
    if (path.includes('/leaderboards/td'))
      return Response.json({ packVersions: ['td-v2', 'td-v1'], runs: [match] });
    if (path.includes('/metrics/overview'))
      return Response.json({ modes: [], totalPlayers: 1 });
    if (path.includes('/metrics/players/'))
      return Response.json({
        player,
        matches: [match],
        modes: [],
        events: [],
        maps: [],
        teammates: [],
        opponents: [],
      });
    if (path.includes('/metrics/players?'))
      return Response.json({ players: [player], total: 1 });
    if (path.includes('/matches?'))
      return Response.json({ matches: [], total: 0 });
    if (path.endsWith('/storage'))
      return Response.json({ usedBytes: 0, maxBytes: 100 });
    if (path.includes('/analytics/'))
      return Response.json({
        avgFunRating: null,
        reportCategoryCounts: {},
        difficultyCounts: {},
      });
    return Response.json({ message: 'Expired' }, { status: 404 });
  });
  const portal = new AdminPortal(root);
  try {
    await portal.init();
    view.querySelector('.admin-tab-players')?.click();
    await flushMicrotasks();
    expect(collectText(view)).toContain('Cool Player');
    view.querySelector('.admin-tab-td')?.click();
    await flushMicrotasks();
    expect(
      calls.some(
        (u) =>
          u.includes('packVersion=td-v2') &&
          u.includes('standardRulesOnly=true'),
      ),
    ).toBe(true);
    view.querySelector('.metric-player')?.click();
    await flushMicrotasks();
    expect(collectText(view)).toContain('Recent matches');
    findNodes(view, (n) => n.textContent === 'Open match')[0].click();
    await flushMicrotasks();
    expect(calls).toContain('/api/admin/matches/game');
  } finally {
    portal.destroy();
  }
});

it('opens direct admin pages and follows browser history without pushing duplicate entries', async () => {
  const { root } = createFakeDom();
  const loc = { pathname: '/admin/releases', hash: '', search: '' };
  const pushState = vi.fn((_data: unknown, _title: string, path: string) => { loc.pathname = path; });
  Object.assign(window, { location: loc, history: { pushState, replaceState: vi.fn() } });
  globalThis.fetch = vi.fn<typeof fetch>(async url => url === '/api/admin/auth/status'
    ? Response.json({ configured: true, authenticated: true, accountsEnabled: true }) : Response.json({}, { status: 503 }));
  const portal = new AdminPortal(root);
  const view = root as unknown as FakeNode;
  try {
    await portal.init();
    expect(view.querySelector('.admin-tab-releases')?.attrs['aria-current']).toBe('page');
    view.querySelector('.admin-tab-accounts')!.click();
    expect(loc.pathname).toBe('/admin/accounts');
    loc.pathname = '/admin/releases';
    await portal.followLocation();
    expect(view.querySelector('.admin-tab-releases')?.attrs['aria-current']).toBe('page');
    loc.pathname = '/admin/accounts';
    await portal.followLocation();
    expect(view.querySelector('.admin-tab-accounts')?.attrs['aria-current']).toBe('page');
    expect(pushState).toHaveBeenCalledTimes(1);
  } finally { portal.destroy(); }
});

it('expands default desktop sections, filters pages in the rail, and routes in-panel admin links via SPA', async () => {
  const { root } = createFakeDom();
  const loc = { pathname: '/admin/matches', hash: '', search: '' };
  const pushState = vi.fn((_data: unknown, _title: string, path: string) => {
    const parsed = new URL(path, 'http://localhost');
    loc.pathname = parsed.pathname;
    loc.search = parsed.search;
  });
  Object.assign(window, {
    innerWidth: 1280,
    location: loc,
    history: { pushState, replaceState: vi.fn() },
  });
  globalThis.fetch = vi.fn<typeof fetch>(async (url) => {
    const u = String(url);
    if (u === '/api/admin/auth/status') {
      return Response.json({ configured: true, authenticated: true, accountsEnabled: true });
    }
    if (u === '/api/admin/storage') {
      return Response.json({ usedBytes: 0, maxBytes: 1024, usageRatio: 0, matchCount: 0, pinnedCount: 0, pinnedBytes: 0, pinnedWarning: false });
    }
    if (u.startsWith('/api/admin/matches?')) {
      return Response.json({ matches: [], total: 0, limit: 50, offset: 0 });
    }
    if (u.startsWith('/api/admin/analytics/summary')) {
      return Response.json({ mode: 'all', days: 14, matchCount: 0, completedCount: 0, avgDurationSec: 0, reportCategoryCounts: {}, matchesWithErrors: 0, interviewCount: 0, avgFunRating: null, difficultyCounts: { too_easy: 0, just_right: 0, too_hard: 0 } });
    }
    if (u === '/api/v1/monitor/status') {
      return Response.json({ open: 2, samples: [], policy: { cpu: 80, disk: 80, memory: 80, days: 7, delay: 60 }, revision: 1, writable: true });
    }
    if (u === '/api/v1/monitor/automation') {
      return Response.json({ revision: 1, stopped: false, offline: false, principal: 'admin', rules: {}, history: [], proposals: [{ id: 1, state: 'pending', action: 'backup', actor: 'agent', owner: 'other', revision: 1, expires: Date.now() + 60000 }] });
    }
    return Response.json({}, { status: 503 });
  });

  const portal = new AdminPortal(root);
  const view = root as unknown as FakeNode;
  try {
    await portal.init();
    await flushMicrotasks();

    // Clarified navigation labels
    expect(view.querySelector('.admin-tab-recovery')?.textContent).toBe('Database backups');
    expect(view.querySelector('.admin-tab-backups')?.textContent).toBe('Settings snapshots');
    expect(view.querySelector('.admin-tab-monitoring')?.textContent).toBe('Lobby metrics & alerts');
    expect(view.querySelector('.admin-tab-diagnostics')?.textContent).toBe('Health probes');

    // Empty archive distinguishes zero archived matches from filtered zero results
    expect(collectText(view)).toContain('No matches archived yet. Completed matches appear here automatically.');

    // Status strip shows open incidents and pending approvals
    const stripText = collectText(view.querySelector('.admin-status-strip')!);
    expect(stripText).toContain('2 open incidents');
    expect(stripText).toContain('1 pending approval');

    // Default desktop sections open
    const details = view.querySelectorAll('details');
    const openSummaries = details
      .filter((d) => (d as unknown as { open?: boolean }).open)
      .map((d) => d.querySelector('summary')?.textContent);
    expect(openSummaries).toContain('Activity');
    expect(openSummaries).toContain('Operations');
    expect(openSummaries).toContain('Infrastructure');

    // Quick-filter search jumps directly on Enter
    const railSearch = view.querySelector('.admin-rail-search')!;
    railSearch.value = 'Settings snapshots';
    railSearch.dispatch('input');
    expect(view.querySelector('.admin-tab-backups')?.hidden).toBe(false);
    expect(view.querySelector('.admin-tab-players')?.hidden).toBe(true);
    railSearch.dispatch('keydown', { key: 'Enter', preventDefault() {} });
    expect(loc.pathname).toBe('/admin/backups');
    expect(view.querySelector('.admin-tab-backups')?.attrs['aria-current']).toBe('page');
  } finally {
    portal.destroy();
  }
});
