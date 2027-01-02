import { describe, expect, it, vi } from 'vitest';
import {
  filterPlayerReports,
  formatDurationShort,
  getModeFeedbackChips,
  isInterviewWindowOpen,
  PostGameInterview,
} from '../src/components/PostGameInterview.js';
import {
  type FakeNode,
  collectText,
  createFakeDom,
  makeRoomState,
  makeSummary,
  flushMicrotasks,
} from './fixtures/admin.js';

describe('PostGameInterview helpers and component', () => {
  it('adds the Glasswake debrief when telemetry arrives, preserving feedback drafts', () => {
    const { root } = createFakeDom();
    globalThis.fetch = vi.fn(async () => Response.json({ interview: null, myReports: [] }));
    const component = new PostGameInterview(root);
    const node = root as unknown as FakeNode;
    const summary = makeSummary({
      gameMode: 'glasswake', matchId: 'gw', maxWave: 6,
      outcomeSummary: 'Glasswake · Defeat · Wave 6/6',
    });
    component.render(makeRoomState(summary), 'Alice', 'tok');
    const wave = node.querySelector('.interview-wave-input')!;
    wave.value = '4';
    wave.dispatch('input');
    summary.glasswake = { swarmKills: 145, commanders: 0, supplies: 2, repairs: 3, crownHealthPercent: 8 };
    component.render(makeRoomState(summary), 'Alice', 'tok');
    const stats = collectText(node.querySelector('.interview-glasswake')!);
    expect(stats).toContain('145');
    expect(stats).toContain('8%');
    expect(collectText(node)).toContain('Relief votes');
    expect(node.querySelector('.interview-wave-input')?.value).toBe('4');
    component.destroy();
  });

  it('filters player reports case-insensitively and checks interview window', () => {
    const reports = makeSummary().reports;
    expect(filterPlayerReports(reports, '  alice ')).toHaveLength(1);
    expect(filterPlayerReports(reports, 'alice')[0]?.reportId).toBe('r-alice-1');
    expect(filterPlayerReports(reports, '')).toHaveLength(0);

    const openSummary = makeSummary({
      interviewExpiresAt: new Date(10_000).toISOString(),
    });
    expect(isInterviewWindowOpen(openSummary, 9_999)).toBe(true);
    expect(isInterviewWindowOpen(openSummary, 10_001)).toBe(false);
    expect(isInterviewWindowOpen(null, 0)).toBe(false);
    expect(formatDurationShort(754)).toBe('12:34');
    expect(formatDurationShort(3661)).toBe('1:01:01');
  });

  it('builds mode-specific feedback chips, including TD built towers and fallback', () => {
    const tdBuilt = getModeFeedbackChips({
      gameMode: 'td',
      builtTowers: ['zzz_td_twr_llt', 'custom_td_x'],
    });
    expect(tdBuilt.weakStrongFromBuilt).toBe(true);
    expect(tdBuilt.weakStrongChoices).toEqual([
      { id: 'zzz_td_twr_llt', label: 'Light Laser' },
      { id: 'custom_td_x', label: 'custom_td_x' },
    ]);

    const tdFallback = getModeFeedbackChips({
      gameMode: 'td',
      builtTowers: [],
    });
    expect(tdFallback.weakStrongFromBuilt).toBe(false);
    expect(tdFallback.weakStrongChoices.length).toBeGreaterThan(0);

    const moba = getModeFeedbackChips({ gameMode: 'moba' });
    expect(moba.tags).toEqual(['Lane/Champion balance', 'Bot AI', 'Pacing']);

    const siege = getModeFeedbackChips({ gameMode: 'siege' });
    expect(siege.tags).toEqual(['Raptor waves', 'Queen difficulty', 'Economy', 'Team support']);

    const armsRace = getModeFeedbackChips({ gameMode: 'armsrace' });
    expect(armsRace.tags).toContain('Permanent bonuses');
    expect(armsRace.tags).toContain('Era pacing');

    const scav = getModeFeedbackChips({ gameMode: 'scav' });
    expect(scav.tags).toContain('Boss difficulty');
    expect(scav.weakStrongChoices).toEqual([]);

    const standard = getModeFeedbackChips({ gameMode: 'standard' });
    expect(standard.tags).toEqual([
      'Custom unit balance',
      'Map/Startboxes',
      'Performance',
    ]);
  });

  it('dismisses per matchId, reappears for new matchId, hides when expired, and preserves draft across room_state updates', async () => {
    const { root } = createFakeDom();
    const fetchSpy = vi.fn<typeof fetch>(async (url) => {
      if (String(url).endsWith('/interview/mine')) {
        return new Response(
          JSON.stringify({
            interview: null,
            myReports: [],
            expiresAt: null,
            expired: false,
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          ok: true,
          interview: {
            matchId: 'match-td-2',
            playerName: 'Alice',
            submittedAt: '2026-12-20T12:00:00Z',
          },
          updatedReportCount: 1,
        }),
        { status: 200 },
      );
    });
    globalThis.fetch = fetchSpy;

    const component = new PostGameInterview(root);

    // 1. Expired match stays hidden
    const expiredSummary = makeSummary({
      matchId: 'match-expired',
      interviewExpiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    component.render(makeRoomState(expiredSummary), 'Alice', 'tok');
    expect((root as unknown as FakeNode).hidden).toBe(true);
    expect((root as unknown as FakeNode).children).toHaveLength(0);

    // 2. Active match renders and filters only Alice's mid-game pings
    const summary1 = makeSummary({ matchId: 'match-td-1' });
    component.render(makeRoomState(summary1), 'Alice', 'tok');
    expect((root as unknown as FakeNode).hidden).toBe(false);
    const rootNode = root as unknown as FakeNode;
    const reportInputs = rootNode.querySelectorAll('.interview-report-annotation-input');
    expect(reportInputs).toHaveLength(1);
    expect(reportInputs[0]?.getAttribute('data-report-id')).toBe('r-alice-1');

    // Dismiss hides for match-td-1 even across subsequent room_state updates
    const dismissBtn = rootNode.querySelector('.interview-dismiss-btn');
    expect(dismissBtn).not.toBeNull();
    dismissBtn?.click();
    expect(rootNode.hidden).toBe(true);
    component.render(makeRoomState(summary1), 'Alice', 'tok');
    expect(rootNode.hidden).toBe(true);

    // 3. New matchId reappears automatically
    const summary2 = makeSummary({ matchId: 'match-td-2' });
    component.render(makeRoomState(summary2), 'Alice', 'tok');
    expect(rootNode.hidden).toBe(false);

    // Fill out form and verify room_state update preserves draft
    const star4 = rootNode.querySelector('[data-fun-rating="4"]');
    star4?.click();
    const justRight = rootNode.querySelector('[data-difficulty="just_right"]');
    justRight?.click();
    const freeText = rootNode.querySelector('.interview-free-text');
    expect(freeText).not.toBeNull();
    if (freeText) {
      freeText.value = 'Draft note in progress';
      freeText.dispatch('input');
    }

    // Simulate unrelated room_state broadcast for same matchId
    const stateWithAnotherMember = makeRoomState(summary2);
    stateWithAnotherMember.members.push({
      memberId: 'm2',
      displayName: 'Bob',
      isHost: false,
      isEditor: false,
      ready: true,
      connected: true,
      claimedPlayerNum: 1,
    });
    component.render(stateWithAnotherMember, 'Alice', 'tok');
    expect(rootNode.querySelector('.interview-free-text')?.value).toBe(
      'Draft note in progress',
    );
    expect(
      rootNode.querySelector('[data-fun-rating="4"]')?.getAttribute('aria-pressed'),
    ).toBe('true');

    // Submit feedback
    const submitBtn = rootNode.querySelector('.interview-submit-btn');
    submitBtn?.click();
    await flushMicrotasks();

    const postCall = fetchSpy.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith('/interview') && init?.method === 'POST',
    );
    expect(postCall).toBeDefined();
    const sentBody = JSON.parse(String(postCall?.[1]?.body));
    expect(sentBody).toMatchObject({
      funRating: 4,
      difficulty: 'just_right',
      freeText: 'Draft note in progress',
    });
    expect(collectText(rootNode)).toContain(
      'Feedback saved! You can edit for up to 15 min.',
    );
  });

  it('submits TD weak/strong/unfairWave picks, report annotations, handles Collapse/Expand and 410 expiration', async () => {
    const { root } = createFakeDom();
    let expireNextPost = false;
    const fetchSpy = vi.fn<typeof fetch>(async (url, init) => {
      if (String(url).endsWith('/interview/mine')) {
        return new Response(
          JSON.stringify({
            interview: null,
            myReports: [],
            expiresAt: null,
            expired: false,
          }),
          { status: 200 },
        );
      }
      if (expireNextPost) {
        return new Response(
          JSON.stringify({
            error: 'INTERVIEW_WINDOW_EXPIRED',
            message: 'Post-game interview window (15 minutes) has closed',
          }),
          { status: 410 },
        );
      }
      return new Response(
        JSON.stringify({
          ok: true,
          interview: {
            matchId: 'match-td-3',
            playerName: 'Alice',
            submittedAt: '2026-12-20T12:00:00Z',
          },
          updatedReportCount: 1,
        }),
        { status: 200 },
      );
    });
    globalThis.fetch = fetchSpy;

    const component = new PostGameInterview(root);
    const summary = makeSummary({ matchId: 'match-td-3' });
    component.render(makeRoomState(summary), 'Alice', 'tok');
    const rootNode = root as unknown as FakeNode;

    // Collapse & Expand (starts collapsed as a compact banner)
    const collapseBtn = rootNode.querySelector('.interview-collapse-btn');
    const bodyEl = rootNode.querySelector('.interview-body');
    expect(bodyEl?.hidden).toBe(true);
    expect(collapseBtn?.textContent).toBe('Expand');
    collapseBtn?.click();
    expect(bodyEl?.hidden).toBe(false);
    expect(collapseBtn?.textContent).toBe('Collapse');
    collapseBtn?.click();
    expect(bodyEl?.hidden).toBe(true);
    expect(collapseBtn?.textContent).toBe('Expand');
    collapseBtn?.click();
    expect(bodyEl?.hidden).toBe(false);
    expect(collapseBtn?.textContent).toBe('Collapse');

    // Select TD weak/strong chips + unfair wave + report annotation
    rootNode.querySelector('[data-weak-pick="zzz_td_twr_llt"]')?.click();
    rootNode.querySelector('[data-strong-pick="zzz_td_twr_hlt"]')?.click();
    const waveInput = rootNode.querySelector('.interview-wave-input');
    if (waveInput) {
      waveInput.value = '19';
      waveInput.dispatch('input');
    }
    const annInput = rootNode.querySelector('[data-report-id="r-alice-1"]');
    if (annInput) {
      annInput.value = 'Leaked right on turn 3';
      annInput.dispatch('input');
    }

    rootNode.querySelector('.interview-submit-btn')?.click();
    await flushMicrotasks();

    const postCall = fetchSpy.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith('/interview') && init?.method === 'POST',
    );
    expect(JSON.parse(String(postCall?.[1]?.body))).toMatchObject({
      weakPicks: ['zzz_td_twr_llt'],
      strongPicks: ['zzz_td_twr_hlt'],
      unfairWave: 19,
      reportAnnotations: { 'r-alice-1': 'Leaked right on turn 3' },
    });
    expect(rootNode.querySelector('.interview-submit-btn')?.textContent).toBe(
      'Update Feedback',
    );

    // 410 expiration handling on subsequent update
    expireNextPost = true;
    rootNode.querySelector('.interview-submit-btn')?.click();
    await flushMicrotasks();
    expect(collectText(rootNode)).toContain('15-minute feedback window has closed');
  });
});

describe('PostGameInterview server expiration guard', () => {
  it('stays hidden across subsequent room_state broadcasts when server reports expired=true', async () => {
    const { root } = createFakeDom();
    globalThis.fetch = vi.fn<typeof fetch>(async () => {
      return new Response(
        JSON.stringify({
          interview: null,
          myReports: [],
          expiresAt: new Date(Date.now() - 1000).toISOString(),
          expired: true,
        }),
        { status: 200 },
      );
    });

    const component = new PostGameInterview(root);
    // Simulate client clock skew where client thinks window is still open
    const skewedSummary = makeSummary({ matchId: 'match-server-expired' });
    component.render(makeRoomState(skewedSummary), 'Alice', 'tok');
    await flushMicrotasks();

    const rootNode = root as unknown as FakeNode;
    expect(rootNode.hidden).toBe(true);
    expect(rootNode.children).toHaveLength(0);

    // Subsequent room_state broadcast for the same matchId must NOT unhide it
    component.render(makeRoomState(skewedSummary), 'Alice', 'tok');
    expect(rootNode.hidden).toBe(true);
    expect(rootNode.children).toHaveLength(0);
  });
});
