import express, { type NextFunction, type Request, type Response } from 'express';

import type { BrowserRoomMembershipSummary, PublicRoomsListResponse } from '@within-reason/shared';

import { UserMetricsService } from '../metrics/userMetricsService.js';
import { historyHandler } from '../metrics/history.js';
import { Accounts, AccountError } from '../security/accounts.js';
import { ADMIN_SESSION_COOKIE } from '../archive/adminRoutes.js';
import { MatchArchiveService } from '../archive/matchArchiveService.js';
import { ServerPool } from '../orchestrator/serverPool.js';
import { RoomManager } from '../rooms/roomManager.js';
import { AuthRateLimiter } from '../security/authRateLimiter.js';
import { BrowserSessionStore } from '../security/browserSessionStore.js';
import { BROWSER_SESSION_COOKIE, SessionCookieSigner } from '../security/sessionCookie.js';

import type { ServerAppOptions } from '../index.js';
import { clientCompatibility } from '../clientCompatibility.js';

export function registerAccountRoutes({
  app,
  serverPool,
  clearLegacyRoomCookieIfPresent,
  accounts,
  sessionSigner,
  roomManager,
  getValidBrowserMemberships,
  campaignProgress,
  metrics,
  matchArchiveService,
  getClientIp,
  closeInvalidSessions,
  browserSessionStore,
  showLightweightLauncher,
  authRateLimiter,
  sendRateLimited,
  isValidHostSecret,
  options,
  failAuth,
}: {
  app: express.Express;
  serverPool: ServerPool;
  clearLegacyRoomCookieIfPresent: (req: Request, res: Response) => void;
  accounts: Accounts | undefined;
  sessionSigner: SessionCookieSigner;
  roomManager: RoomManager;
  getValidBrowserMemberships: (req: Request) => Record<string, BrowserRoomMembershipSummary>;
  campaignProgress: (accountId: string) => { [k: string]: number } | undefined;
  metrics: UserMetricsService | undefined;
  matchArchiveService: MatchArchiveService;
  getClientIp: (req: Request) => string;
  closeInvalidSessions: () => void;
  browserSessionStore: BrowserSessionStore;
  showLightweightLauncher: boolean;
  authRateLimiter: AuthRateLimiter;
  sendRateLimited: (res: Response, retryAfterSeconds: number, closeConnection?: boolean) => void;
  isValidHostSecret: (expected: string, provided: unknown) => boolean;
  options: ServerAppOptions;
  failAuth: (
    req: Request,
    res: Response,
    statusCode: number,
    errorCode: string,
    message: string,
    closeConnection?: boolean,
  ) => Promise<void>;
}) {
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/capacity', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(serverPool.getCapacity());
  });

  app.get('/api/rooms', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    clearLegacyRoomCookieIfPresent(req, res);
    if (!accounts) sessionSigner.renewHostCookieIfValid(req, res);
    const capacity = serverPool.getCapacity();
    const user = accounts?.current(req);
    const rooms =
      accounts && !user
        ? []
        : roomManager.listRooms().map((summary) => ({
            ...summary,
            status:
              summary.status === 'waiting' && capacity.available === 0
                ? ('waiting_for_server' as const)
                : summary.status,
          }));
    const memberships = getValidBrowserMemberships(req);
    const payload: PublicRoomsListResponse = {
      ...(accounts
        ? {
            access: user
              ? {
                  id: user.id,
                  can_host: user.can_host,
                  admin: user.admin,
                  campaignProgress: campaignProgress(user.id),
                }
              : null,
          }
        : {}),
      capacity,
      rooms,
      memberships,
    };
    res.json(payload);
  });

  if (accounts) {
    app.get(
      ['/api/history', '/api/history/:id'],
      historyHandler(accounts, metrics, matchArchiveService),
    );
    app.use('/api/account', (req, res, next) => {
      res.set('Cache-Control', 'no-store');
      if (!req.is('application/json')) {
        res.status(403).json({ message: 'Use this site to sign in.' });
        return;
      }
      next();
    });
    app.get('/api/privacy', (req, res) => {
      res.set('Cache-Control', 'no-store').json(accounts.privacy.status(accounts.current(req)?.id));
    });
    app.get('/api/privacy/:version', (req, res) => {
      res.json(accounts.privacy.document(Number(req.params.version)));
    });
    app.post('/api/account/bar-profile', async (req, res) => {
      const user = accounts.current(req);
      if (!user) return res.sendStatus(401);
      if (req.body?.accountId !== user.id) return res.sendStatus(409);
      if (!user.barUsername) return res.json(null);
      const { matches, ...profile } = await accounts.careers.load(user.id, user.barUsername);
      const current = accounts.current(req);
      if (current?.id !== user.id || current.barUsername !== user.barUsername) return res.sendStatus(409);
      return res.json({ ...profile, count: matches.length });
    });
    app.post('/api/account/bar-username', (req, res) => {
      res.json(accounts.setBarUsername(req));
    });
    app.post('/api/account/privacy', (req, res) => {
      const user = accounts.current(req);
      if (!user) throw new AccountError(401, 'Please sign in again.');
      if (req.body?.accountId !== user.id)
        throw new AccountError(409, 'Account changed. Reload first.');
      accounts.privacy.acknowledge(user.id, req.body);
      res.json({ ok: true });
    });
    app.post('/api/account/code', async (req, res) => {
      res.json({ challenge: await accounts.requestCode(req.body?.email, getClientIp(req)) });
    });
    function resetBrowserAccess(req: Request, res: Response) {
      sessionSigner.clearHostCookie(req, res);
      res.clearCookie(ADMIN_SESSION_COOKIE, { path: '/api/admin' });
      res.clearCookie(BROWSER_SESSION_COOKIE);
      closeInvalidSessions();
    }
    app.post('/api/account/verify', (req, res) => {
      const result = accounts.verify(req, res);
      if ('account' in result) {
        resetBrowserAccess(req, res);
        result.account.campaignProgress = campaignProgress(result.account.id);
      }
      res.json(result);
    });
    app.post('/api/account/register', (req, res) => {
      const result = accounts.register(req, res);
      result.account.campaignProgress = campaignProgress(result.account.id);
      resetBrowserAccess(req, res);
      res.json(result);
    });
    app.post('/api/account/delete/code', async (req, res) => {
      res.json({ challenge: await accounts.requestDeletion(req, getClientIp(req)) });
    });
    app.delete('/api/account', (req, res) => {
      const matches = accounts.deleteAccount(
        req,
        res,
        (hashes, id) => {
          if (!metrics) throw new Error('Statistics unavailable');
          return metrics.removeAccountSessions(hashes, id);
        },
        (room, member) => browserSessionStore.revokeMember(room, member),
      );
      if (matches.length) void matchArchiveService.queueAccountMasks(matches);
      resetBrowserAccess(req, res);
      res.json({ ok: true });
    });
    app.post('/api/account/logout', (req, res) => {
      accounts.logout(req, res, req.body?.everywhere === true);
      resetBrowserAccess(req, res);
      res.json({ ok: true });
    });
  }

  app.get('/api/auth/status', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    clearLegacyRoomCookieIfPresent(req, res);
    const user = accounts?.current(req);
    const isHost = accounts ? !!user?.can_host : sessionSigner.renewHostCookieIfValid(req, res);
    const roomMemberships = getValidBrowserMemberships(req);
    const hasMemberships = Object.keys(roomMemberships).length > 0;

    res.json({
      ...(accounts
        ? {
            accountsEnabled: true,
            account: user && { ...user, campaignProgress: campaignProgress(user.id) },
            privacy: accounts.privacy.status(user?.id),
          }
        : {}),
      authenticated: !!user || isHost || hasMemberships,
      role: isHost ? 'host' : 'none',
      showLightweightLauncher,
      ...clientCompatibility(req.get('user-agent')),
      downloadsUnlocked: !!user || isHost || hasMemberships,
      roomMemberships,
    });
  });

  app.post('/api/auth/leave-room', (req: Request, res: Response) => {
    sessionSigner.clearLegacyRoomCookie(req, res);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  app.post('/api/auth/host', async (req: Request, res: Response, next: NextFunction) => {
    if (accounts) {
      res.status(403).json({ message: 'Ask an administrator for hosting permission.' });
      return;
    }
    try {
      const ip = getClientIp(req);
      const rateCheck = authRateLimiter.check(ip);
      if (!rateCheck.allowed) {
        sendRateLimited(res, rateCheck.retryAfterSeconds);
        return;
      }

      const provided =
        req.header('x-host-secret') ??
        (typeof req.body?.hostSecret === 'string' ? req.body.hostSecret : undefined);

      if (!isValidHostSecret(options.hostSecret, provided)) {
        await failAuth(req, res, 401, 'UNAUTHORIZED', 'Invalid host secret');
        return;
      }

      authRateLimiter.recordHostSuccess(ip);
      sessionSigner.setHostCookie(req, res);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        authenticated: true,
        role: 'host',
        downloadsUnlocked: true,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    sessionSigner.clearHostCookie(req, res);
    clearLegacyRoomCookieIfPresent(req, res);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  });
}
