import { describe, expect, it, vi } from 'vitest';
import {
  adminLogin,
  adminLogout,
  deleteAdminMatch,
  fetchAdminAnalytics,
  fetchAdminAuthStatus,
  fetchAdminMatches,
  fetchMyMatchInterview,
  getAdminMatchBundleUrl,
  getAdminMatchLogUrl,
  getAdminMatchReplayUrl,
  getAdminMatchScriptUrl,
  patchAdminMatch,
  submitMatchInterview,
} from '../src/api.js';
import './fixtures/admin.js';

describe('admin and interview API client helpers', () => {
  it('handles 503 ADMIN_NOT_CONFIGURED cleanly in fetchAdminAuthStatus', async () => {
    globalThis.fetch = vi.fn<typeof fetch>(async () => {
      return new Response(
        JSON.stringify({
          error: 'ADMIN_NOT_CONFIGURED',
          message: 'Admin API not configured',
          configured: false,
          authenticated: false,
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const status = await fetchAdminAuthStatus();
    expect(status).toEqual({ configured: false, authenticated: false });
  });

  it('serializes query params in fetchAdminMatches and handles admin auth/mutations/analytics/urls', async () => {
    const spy = vi.fn<typeof fetch>(async (url) => {
      const u = String(url);
      if (u.startsWith('/api/admin/matches?')) {
        return new Response(
          JSON.stringify({ matches: [], total: 0, limit: 25, offset: 50 }),
          { status: 200 },
        );
      }
      if (u === '/api/admin/auth/login') {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (u === '/api/admin/auth/logout') {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (u.startsWith('/api/admin/analytics/summary')) {
        return new Response(
          JSON.stringify({
            mode: 'td',
            days: 7,
            matchCount: 5,
            completedCount: 5,
            avgDurationSec: 600,
            reportCategoryCounts: {},
            matchesWithErrors: 1,
            interviewCount: 3,
            avgFunRating: 4.5,
            difficultyCounts: { too_easy: 0, just_right: 2, too_hard: 1 },
          }),
          { status: 200 },
        );
      }
      if (u === '/api/admin/matches/m%2F1' || u === '/api/admin/matches/m1') {
        return new Response(
          JSON.stringify({ ok: true, deleted: true, matchId: 'm1', pinned: true }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    globalThis.fetch = spy;

    await fetchAdminMatches({
      mode: 'td',
      hasReports: true,
      hasErrors: false,
      pinned: true,
      map: 'Full Metal',
      since: '2026-12-01T00:00:00Z',
      limit: 25,
      offset: 50,
    });
    expect(spy).toHaveBeenCalledWith(
      '/api/admin/matches?mode=td&hasReports=true&hasErrors=false&pinned=true&map=Full+Metal&since=2026-12-01T00%3A00%3A00Z&limit=25&offset=50',
      { credentials: 'same-origin' },
    );

    await adminLogin('secret-tok');
    expect(spy).toHaveBeenCalledWith('/api/admin/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'secret-tok' }),
    });

    await adminLogout();
    expect(spy).toHaveBeenCalledWith('/api/admin/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
    });

    await patchAdminMatch('m1', { pinned: true, adminNotes: 'note', tags: ['td'] });
    expect(spy).toHaveBeenCalledWith('/api/admin/matches/m1', {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pinned: true, adminNotes: 'note', tags: ['td'] }),
    });

    await deleteAdminMatch('m1');
    expect(spy).toHaveBeenCalledWith('/api/admin/matches/m1', {
      method: 'DELETE',
      credentials: 'same-origin',
    });

    const analytics = await fetchAdminAnalytics({ mode: 'td', days: 7 });
    expect(analytics.mode).toBe('td');
    expect(spy).toHaveBeenCalledWith('/api/admin/analytics/summary?mode=td&days=7', {
      credentials: 'same-origin',
    });

    expect(getAdminMatchReplayUrl('m 1')).toBe('/api/admin/matches/m%201/replay');
    expect(getAdminMatchBundleUrl('m 1')).toBe('/api/admin/matches/m%201/bundle.zip');
    expect(getAdminMatchLogUrl('m 1')).toBe('/api/admin/matches/m%201/log');
    expect(getAdminMatchScriptUrl('m 1')).toBe('/api/admin/matches/m%201/script');
  });

  it('sends Bearer memberToken and payload on interview endpoints', async () => {
    const spy = vi.fn<typeof fetch>(async () => {
      return new Response(
        JSON.stringify({
          ok: true,
          interview: { matchId: 'm1', playerName: 'Alice', submittedAt: '2026-12-20T00:00:00Z' },
          updatedReportCount: 1,
          myReports: [],
          expiresAt: null,
          expired: false,
        }),
        { status: 200 },
      );
    });
    globalThis.fetch = spy;

    await fetchMyMatchInterview('room-1', 'm1', 'member-tok');
    expect(spy).toHaveBeenCalledWith(
      '/api/rooms/room-1/matches/m1/interview/mine',
      {
        credentials: 'same-origin',
        headers: { Authorization: 'Bearer member-tok' },
      },
    );

    await submitMatchInterview(
      'room-1',
      'm1',
      { funRating: 5, difficulty: 'just_right', freeText: 'Great game!' },
      'member-tok',
    );
    expect(spy).toHaveBeenCalledWith(
      '/api/rooms/room-1/matches/m1/interview',
      {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer member-tok',
        },
        body: JSON.stringify({
          funRating: 5,
          difficulty: 'just_right',
          freeText: 'Great game!',
        }),
      },
    );
  });
});
