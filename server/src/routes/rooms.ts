import express, { type NextFunction, type Request, type Response } from 'express';
import WebSocket from 'ws';

import { campaignForMode } from '@within-reason/shared';
import type { RoomState, ServerWsMessage } from '@within-reason/shared';

import { UserMetricsService } from '../metrics/userMetricsService.js';
import { Accounts } from '../security/accounts.js';
import { RoomError, RoomManager } from '../rooms/roomManager.js';
import { AuthRateLimiter } from '../security/authRateLimiter.js';
import { BrowserSessionStore } from '../security/browserSessionStore.js';
import { SessionCookieSigner } from '../security/sessionCookie.js';

import type { MatchController } from '../index.js';
import { type ConnectedClient } from '../websocket/send.js';

export function registerRoomRoutes({
  app,
  resolveRoomMemberAuth,
  sendUnauthorized,
  stateForMember,
  roomManager,
  accounts,
  browserSessionStore,
  clients,
  broadcastToRoom,
  closeRoomAndCleanup,
  getClientIp,
  authRateLimiter,
  sendRateLimited,
  closingRooms,
  failAuth,
  matchController,
  clearLegacyRoomCookieIfPresent,
  sessionSigner,
  metrics,
}: {
  app: express.Express;
  resolveRoomMemberAuth: (
    req: Request,
    roomId: string,
  ) => {
    token: string;
    memberId: string;
    isHost: boolean;
    isEditor: boolean;
    displayName: string;
    expiresAt: number;
    sessionId: string | null;
  } | null;
  sendUnauthorized: (
    res: Response,
    message: string,
    statusCode?: number,
    errorCode?: string,
  ) => void;
  stateForMember: (state: RoomState, memberId: string) => RoomState;
  roomManager: RoomManager;
  accounts: Accounts | undefined;
  browserSessionStore: BrowserSessionStore;
  clients: Set<ConnectedClient>;
  broadcastToRoom: (roomId: string, msg: ServerWsMessage, excludeWs?: WebSocket) => void;
  closeRoomAndCleanup: (roomId: string, reason: string) => Promise<boolean>;
  getClientIp: (req: Request) => string;
  authRateLimiter: AuthRateLimiter;
  sendRateLimited: (res: Response, retryAfterSeconds: number, closeConnection?: boolean) => void;
  closingRooms: Set<string>;
  failAuth: (
    req: Request,
    res: Response,
    statusCode: number,
    errorCode: string,
    message: string,
    closeConnection?: boolean,
  ) => Promise<void>;
  matchController: MatchController;
  clearLegacyRoomCookieIfPresent: (req: Request, res: Response) => void;
  sessionSigner: SessionCookieSigner;
  metrics: UserMetricsService | undefined;
}) {
  app.get(
    '/api/rooms/:id',
    async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
      try {
        const roomId = req.params.id;
        const member = resolveRoomMemberAuth(req, roomId);
        if (!member) {
          sendUnauthorized(res, 'Valid join token required');
          return;
        }
        res.set('Cache-Control', 'no-store').json({
          state: stateForMember(roomManager.getRoomState(roomId), member.memberId),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    '/api/rooms/:id/leave',
    async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
      try {
        const roomId = req.params.id;
        const memberAuth = resolveRoomMemberAuth(req, roomId);
        if (!memberAuth) {
          sendUnauthorized(res, 'Valid room session or token required');
          return;
        }
        const left = roomManager.leaveRoom(roomId, memberAuth.memberId);
        accounts?.unbind(roomId, memberAuth.memberId);
        browserSessionStore.revokeMember(roomId, memberAuth.memberId);
        for (const c of [...clients]) {
          if (c.roomId === roomId && c.memberId === memberAuth.memberId) {
            c.ws.close(1000, 'Left room');
          }
        }
        broadcastToRoom(roomId, {
          type: 'room_state',
          state: left.state,
        });
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          ok: true,
          state: left.state,
          hostChanged: left.hostChanged,
          newHostMemberId: left.newHostMemberId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  app.delete(
    '/api/rooms/:id',
    async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
      try {
        const roomId = req.params.id;
        const memberAuth = resolveRoomMemberAuth(req, roomId);
        if (!memberAuth) {
          sendUnauthorized(res, 'Valid room host session required');
          return;
        }
        const role = roomManager.getMemberRole(roomId, memberAuth.memberId);
        if (!role || !role.isHost) {
          res.status(403).json({
            error: 'FORBIDDEN',
            message: 'Only the room host can close the lobby',
          });
          return;
        }
        await closeRoomAndCleanup(roomId, 'Lobby closed by host');
        res.setHeader('Cache-Control', 'no-store');
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    '/api/rooms/:id/join',
    async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
      try {
        const user = accounts?.current(req);
        if (accounts && !user) {
          sendUnauthorized(res, 'Sign in to join a lobby.');
          return;
        }
        const ip = getClientIp(req);
        const rateCheck = authRateLimiter.check(ip);
        if (!rateCheck.allowed) {
          sendRateLimited(res, rateCheck.retryAfterSeconds);
          return;
        }

        if (closingRooms.has(req.params.id)) {
          throw new RoomError('ROOM_CLOSING', 'Lobby is currently closing', 409);
        }

        let result;
        try {
          const campaign =
            accounts && roomManager.hasRoom(req.params.id)
              ? campaignForMode(roomManager.getRoomState(req.params.id).customLobby?.gameMode)
              : undefined;
          result = roomManager.joinRoom(
            req.params.id,
            req.body?.passcode,
            user?.name ?? req.body?.displayName,
            {
              asSpectator: req.body?.asSpectator === true,
              campaignCompleted:
                campaign && user ? accounts?.campaignCompleted(user.id, campaign) : undefined,
            },
          );
        } catch (err) {
          if (
            err instanceof RoomError &&
            (err.code === 'INVALID_PASSCODE' || err.code === 'ROOM_NOT_FOUND')
          ) {
            await failAuth(req, res, err.statusCode, err.code, err.message);
            return;
          }
          throw err;
        }

        accounts?.bind(req, req.params.id, result.memberId);
        if (accounts && campaignForMode(result.state.customLobby?.gameMode)) {
          result.state = roomManager.getRoomState(req.params.id);
        }
        if (result.liveSpectatorAuth && matchController.addLiveSpectator) {
          await matchController.addLiveSpectator(
            req.params.id,
            result.liveSpectatorAuth.name,
            result.liveSpectatorAuth.password,
            result.liveSpectatorAuth.playerNum,
            metrics?.hash(sessionSigner.getBrowserSessionId(req)),
          );
        }

        authRateLimiter.recordMemberSuccess(ip);
        clearLegacyRoomCookieIfPresent(req, res);
        const sessionId = sessionSigner.ensureBrowserSessionId(req, res, browserSessionStore);
        accounts?.trackBrowser(req, metrics?.hash(sessionId));
        const memberAuth = roomManager.authenticateMember(req.params.id, result.joinToken);
        browserSessionStore.setMembership(
          sessionId,
          req.params.id,
          result.memberId,
          result.joinToken,
          memberAuth?.expiresAt,
        );
        broadcastToRoom(req.params.id, {
          type: 'room_state',
          state: result.state,
        });
        res.json({
          memberId: result.memberId,
          joinToken: result.joinToken,
          state: stateForMember(result.state, result.memberId),
          joinedAsSpectator: result.joinedAsSpectator,
        });
      } catch (err) {
        next(err);
      }
    },
  );
}
