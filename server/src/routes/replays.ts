import express, { type NextFunction, type Request, type Response } from 'express';
import WebSocket from 'ws';

import type { ReplayPreviewData, RoomState, ServerWsMessage } from '@within-reason/shared';

import { parseSdfzBuffer } from '../analyzer/sdfzParser.js';
import { UserMetricsService } from '../metrics/userMetricsService.js';
import { Accounts, AccountError } from '../security/accounts.js';
import { isMatchStatusActive, RoomError, RoomManager } from '../rooms/roomManager.js';
import { BrowserSessionStore } from '../security/browserSessionStore.js';
import { SessionCookieSigner } from '../security/sessionCookie.js';
import { fetchGuardedReplay } from '../security/urlGuard.js';

import type { ServerAppOptions } from '../index.js';

export function registerReplayRoutes({
  app,
  requireHostAuthPreUpload,
  maybeMulter,
  handleCreateCustomRoom,
  options,
  maxUploadBytes,
  maxDecompressedBytes,
  roomManager,
  verifiedHostName,
  hostPort,
  maxAIsPerWorker,
  accounts,
  sessionSigner,
  clearLegacyRoomCookieIfPresent,
  browserSessionStore,
  metrics,
  recordLobby,
  requireRoomEditorPreUpload,
  resolveRoomMemberAuth,
  previewCache,
  broadcastToRoom,
}: {
  app: express.Express;
  requireHostAuthPreUpload: (req: Request, res: Response, next: NextFunction) => Promise<void>;
  maybeMulter: (req: Request, res: Response, next: NextFunction) => void;
  handleCreateCustomRoom: (req: Request, res: Response) => Promise<void>;
  options: ServerAppOptions;
  maxUploadBytes: number;
  maxDecompressedBytes: number;
  roomManager: RoomManager;
  verifiedHostName: (req: Request, legacyName?: string) => string | undefined;
  hostPort: number;
  maxAIsPerWorker: number;
  accounts: Accounts | undefined;
  sessionSigner: SessionCookieSigner;
  clearLegacyRoomCookieIfPresent: (req: Request, res: Response) => void;
  browserSessionStore: BrowserSessionStore;
  metrics: UserMetricsService | undefined;
  recordLobby: (state: RoomState, memberId: string, sessionId: string) => void;
  requireRoomEditorPreUpload: (req: Request, res: Response, next: NextFunction) => Promise<void>;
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
  previewCache: Map<string, ReplayPreviewData>;
  broadcastToRoom: (roomId: string, msg: ServerWsMessage, excludeWs?: WebSocket) => void;
}) {
  app.post(
    '/api/rooms',
    requireHostAuthPreUpload,
    maybeMulter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.is('multipart/form-data') && req.body?.mode === 'custom') {
          await handleCreateCustomRoom(req, res);
          return;
        }

        const rawPasscode = req.body?.passcode;
        if (rawPasscode !== undefined && typeof rawPasscode !== 'string') {
          throw new RoomError('INVALID_PASSCODE', 'Room passcode must be a string', 400);
        }
        const passcode = rawPasscode ?? '';
        const title = typeof req.body?.title === 'string' ? req.body.title : undefined;

        let targetFrame: number | undefined;
        if (req.body?.targetFrame !== undefined && req.body?.targetFrame !== '') {
          const parsedFrame = Number(req.body.targetFrame);
          if (!Number.isFinite(parsedFrame)) {
            throw new RoomError('INVALID_FRAME_RANGE', 'targetFrame must be a finite number', 400);
          }
          targetFrame = parsedFrame;
        }

        const hostName = typeof req.body?.hostName === 'string' ? req.body.hostName : undefined;

        let demoBuffer: Buffer;
        if (req.is('multipart/form-data')) {
          const files = req.files as Record<string, Express.Multer.File[]> | undefined;
          const file = files?.replay?.[0] ?? files?.file?.[0];
          if (!file || !file.buffer || file.buffer.length === 0) {
            throw new RoomError(
              'MISSING_REPLAY',
              'Multipart upload must include a non-empty .sdfz replay file',
              400,
            );
          }
          demoBuffer = file.buffer;
        } else {
          const replayUrl = req.body?.replayUrl;
          if (typeof replayUrl !== 'string' || replayUrl.trim().length === 0) {
            throw new RoomError(
              'MISSING_REPLAY_URL',
              'Request must include a replayUrl or multipart .sdfz file',
              400,
            );
          }
          const fetched = await fetchGuardedReplay(replayUrl.trim(), {
            ...options.urlGuardOptions,
            maxBytes: maxUploadBytes,
          });
          demoBuffer = fetched.buffer;
        }

        const parsedReplay = await parseSdfzBuffer(demoBuffer, maxDecompressedBytes);

        const created = roomManager.createRoom({
          parsedReplay,
          demoBuffer,
          passcode,
          title,
          targetFrame,
          hostName: verifiedHostName(req, hostName),
          hostPort,
          maxAIsPerWorker,
        });

        if (!accounts) sessionSigner.setHostCookie(req, res);
        accounts?.bind(req, created.roomId, created.memberId);
        clearLegacyRoomCookieIfPresent(req, res);
        const sessionId = sessionSigner.ensureBrowserSessionId(req, res, browserSessionStore);
        accounts?.trackBrowser(req, metrics?.hash(sessionId));
        const hostAuth = roomManager.authenticateMember(created.roomId, created.hostToken);
        browserSessionStore.setMembership(
          sessionId,
          created.roomId,
          created.memberId,
          created.hostToken,
          hostAuth?.expiresAt,
        );
        recordLobby(created.state, created.memberId, sessionId);
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    '/api/rooms/:id/replay',
    requireRoomEditorPreUpload,
    maybeMulter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const roomId = String(req.params.id);
        const actorMemberId = res.locals.replayActorMemberId as string | undefined;
        const currentState = roomManager.getRoomState(roomId);
        if (isMatchStatusActive(currentState.matchStatus)) {
          throw new RoomError(
            'MATCH_ACTIVE',
            'Stop the active match before loading a new replay',
            409,
          );
        }

        let targetFrame: number | undefined;
        if (req.body?.targetFrame !== undefined && req.body?.targetFrame !== '') {
          const parsedFrame = Number(req.body.targetFrame);
          if (!Number.isFinite(parsedFrame)) {
            throw new RoomError('INVALID_FRAME_RANGE', 'targetFrame must be a finite number', 400);
          }
          targetFrame = parsedFrame;
        }

        let demoBuffer: Buffer;
        if (req.is('multipart/form-data')) {
          const files = req.files as Record<string, Express.Multer.File[]> | undefined;
          const file = files?.replay?.[0] ?? files?.file?.[0];
          if (!file || !file.buffer || file.buffer.length === 0) {
            throw new RoomError(
              'MISSING_REPLAY',
              'Multipart upload must include a non-empty .sdfz replay file',
              400,
            );
          }
          demoBuffer = file.buffer;
        } else {
          const replayUrl = req.body?.replayUrl;
          if (typeof replayUrl !== 'string' || replayUrl.trim().length === 0) {
            throw new RoomError(
              'MISSING_REPLAY_URL',
              'Request must include a replayUrl or multipart .sdfz file',
              400,
            );
          }
          const fetched = await fetchGuardedReplay(replayUrl.trim(), {
            ...options.urlGuardOptions,
            maxBytes: maxUploadBytes,
          });
          demoBuffer = fetched.buffer;
        }

        const parsedReplay = await parseSdfzBuffer(demoBuffer, maxDecompressedBytes);

        if (accounts && !resolveRoomMemberAuth(req, roomId)) {
          throw new AccountError(401, 'Sign in to edit the lobby.');
        }
        const state = roomManager.replaceReplay(roomId, {
          parsedReplay,
          demoBuffer,
          targetFrame,
          actorMemberId,
        });

        previewCache.delete(roomId);
        broadcastToRoom(roomId, { type: 'room_state', state });
        res.status(200).json({ state });
      } catch (err) {
        next(err);
      }
    },
  );
}
