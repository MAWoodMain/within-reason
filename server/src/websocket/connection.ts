import { maintenanceGate } from '../maintenance.js';
import http from 'node:http';
import WebSocket, { WebSocketServer } from 'ws';

import type { ClientWsMessage, ServerWsMessage } from '@within-reason/shared';

import { InvalidReplayError } from '../analyzer/sdfzParser.js';
import { UserMetricsService } from '../metrics/userMetricsService.js';
import { Accounts } from '../security/accounts.js';
import { MapStatsStore } from '../catalog/index.js';
import { MutatorService } from '../mutators/index.js';
import { ServerPool } from '../orchestrator/serverPool.js';
import { isMatchStatusActive, RoomError, RoomManager } from '../rooms/roomManager.js';
import { AuthRateLimiter } from '../security/authRateLimiter.js';
import { BrowserSessionStore } from '../security/browserSessionStore.js';

import type { MatchController } from '../index.js';
import { enablePatches, sendWs, type ConnectedClient } from '../websocket/send.js';
import { startRoomMatch as startMatchAttempt } from '../orchestrator/startMatch.js';
import { handleRoomCommand } from './roomCommands.js';
export function connectWebSockets({
  server,
  maintenance,
  accounts,
  getUpgradeClientIp,
  authRateLimiter,
  closingRooms,
  getBrowserSessionIdFromHeader,
  browserSessionStore,
  roomManager,
  wss,
  clients,
  broadcastToRoom,
  mutatorService,
  closeRoomAndCleanup,
  matchController,
  stopRoomMatchSafely,
  serverPool,
  latestAttemptByRoom,
  metrics,
  mapStatsStore,
}: {
  server: http.Server;
  maintenance: ReturnType<typeof maintenanceGate>;
  accounts: Accounts | undefined;
  getUpgradeClientIp: (req: http.IncomingMessage) => string;
  authRateLimiter: AuthRateLimiter;
  closingRooms: Set<string>;
  getBrowserSessionIdFromHeader: (cookieHeader: string | undefined) => string | null;
  browserSessionStore: BrowserSessionStore;
  roomManager: RoomManager;
  wss: WebSocketServer;
  clients: Set<ConnectedClient>;
  broadcastToRoom: (roomId: string, msg: ServerWsMessage, excludeWs?: WebSocket) => void;
  mutatorService: MutatorService;
  closeRoomAndCleanup: (roomId: string, reason: string) => Promise<boolean>;
  matchController: MatchController;
  stopRoomMatchSafely: (roomId: string, detail: string) => Promise<void>;
  serverPool: ServerPool;
  latestAttemptByRoom: Map<string, string>;
  metrics: UserMetricsService | undefined;
  mapStatsStore: MapStatsStore;
}) {
  const startRoomMatch = (roomId: string, isHost: boolean) =>
    startMatchAttempt(
      {
        closingRooms,
        roomManager,
        serverPool,
        latestAttemptByRoom,
        broadcastToRoom,
        metrics,
        browserSessionStore,
        accounts,
        mutatorService,
        matchController,
        mapStatsStore,
      },
      roomId,
      isHost,
    );
  server.on('upgrade', (req, socket, head) => {
    if (maintenance.locked()) {
      socket.end(
        'HTTP/1.1 503 Service Unavailable\r\nRetry-After: 10\r\nConnection: close\r\n\r\n',
      );
      return;
    }
    let url: URL;
    try {
      url = new URL(req.url ?? '/', 'http://localhost');
    } catch {
      socket.destroy();
      return;
    }

    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }

    if (accounts && req.headers.origin) {
      let allowed = false;
      try {
        allowed = new URL(req.headers.origin).host === req.headers.host;
      } catch {
        /* invalid origin */
      }
      if (!allowed) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        return;
      }
    }
    const ip = getUpgradeClientIp(req);
    const rateCheck = authRateLimiter.check(ip);
    if (!rateCheck.allowed) {
      socket.write(
        `HTTP/1.1 429 Too Many Requests\r\nRetry-After: ${rateCheck.retryAfterSeconds}\r\nConnection: close\r\n\r\n`,
      );
      socket.destroy();
      return;
    }

    const roomId = url.searchParams.get('room') ?? '';
    if (closingRooms.has(roomId)) {
      socket.write('HTTP/1.1 409 Conflict\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    const queryToken = url.searchParams.get('token') ?? '';
    let resolvedToken = queryToken;
    let cookieSessionId: string | null = null;
    if (!resolvedToken && roomId) {
      cookieSessionId = getBrowserSessionIdFromHeader(req.headers.cookie);
      if (cookieSessionId) {
        const membership = browserSessionStore.getMembership(cookieSessionId, roomId);
        if (membership) {
          resolvedToken = membership.token;
        }
      }
    }
    const auth = roomManager.authenticateMember(roomId, resolvedToken);

    if (!auth || (accounts && !accounts.owner(roomId, auth.memberId, req))) {
      if (cookieSessionId && roomId) {
        browserSessionStore.removeMembership(cookieSessionId, roomId);
      }
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, roomId, { memberId: auth.memberId });
    });
  });
  wss.on(
    'connection',
    (ws: WebSocket, _req: http.IncomingMessage, roomId: string, auth: { memberId: string }) => {
      const incremental = new URL(_req.url ?? '/', 'http://localhost').searchParams.get('sync') === '1';
      if (incremental) enablePatches(ws);
      let lastAction = 0;
      const client: ConnectedClient = {
        ws,
        roomId,
        memberId: auth.memberId,
      };
      maintenance.touch();
      clients.add(client);

      const connectedState = roomManager.setMemberConnected(roomId, auth.memberId, true);
      if (connectedState) {
        broadcastToRoom(roomId, { type: 'room_state', state: connectedState });
      }

      ws.on('message', async (raw) => {
        if (maintenance.locked()) return ws.close(1012, 'Server updating');
        let requestId: string | undefined;
        let actionId: number | undefined;
        try {
          if (accounts) {
            const user = accounts.owner(roomId, auth.memberId, _req);
            if (
              !user ||
              (!user.can_host && roomManager.getMemberRole(roomId, auth.memberId)?.isHost)
            ) {
              ws.close(4001, 'Sign in again to play.');
              return;
            }
          }
          let parsed: unknown;
          try {
            parsed = JSON.parse(raw.toString('utf8'));
          } catch {
            throw new RoomError('INVALID_JSON', 'WebSocket message must be valid JSON', 400);
          }

          if (
            typeof parsed !== 'object' ||
            parsed === null ||
            typeof (parsed as { type?: unknown }).type !== 'string'
          ) {
            throw new RoomError(
              'INVALID_MESSAGE',
              'WebSocket message must have a string type',
              400,
            );
          }

          if (incremental && (parsed as { type: string }).type === 'lobby_action') {
            const { id, command } = parsed as import('@within-reason/shared').LobbyAction;
            if (!Number.isSafeInteger(id) || id <= lastAction) return;
            lastAction = actionId = id;
            if (!command || typeof command.type !== 'string' || command.type === 'apply_preset') {
              throw new RoomError('INVALID_MESSAGE', 'Invalid lobby action');
            }
            parsed = command;
          }
          const msg = parsed as ClientWsMessage;

          if (msg.type === 'apply_preset') {
            if (
              typeof msg.requestId !== 'string' ||
              !msg.requestId.trim() ||
              msg.requestId.length > 128
            )
              throw new RoomError('INVALID_MESSAGE', 'Preset request ID required');
            requestId = msg.requestId;
          }
          if (accounts && !['leave_room', 'lobby_activity'].includes(msg.type)) {
            const owner = accounts.owner(roomId, auth.memberId, _req);
            if (
              owner &&
              accounts.privacy.required(owner.id) &&
              !isMatchStatusActive(roomManager.getRoomState(roomId).matchStatus)
            ) {
              throw new RoomError(
                'PRIVACY_REQUIRED',
                'Please acknowledge the updated privacy policy.',
                428,
              );
            }
          }
          const liveRole = roomManager.getMemberRole(roomId, auth.memberId);
          if (!liveRole) {
            throw new RoomError('UNAUTHORIZED', 'You are no longer a member of this room', 401);
          }

          await handleRoomCommand(
            {
              roomManager,
              broadcastToRoom,
              mutatorService,
              accounts,
              metrics,
              browserSessionStore,
              clients,
              closeRoomAndCleanup,
              matchController,
              stopRoomMatchSafely,
              startRoomMatch,
            },
            ws,
            roomId,
            auth,
            liveRole,
            msg,
          );
          // Only accepted member actions count, never polling or socket pings.
          roomManager.recordLobbyActivity(roomId);
          if (actionId) sendWs(ws, { type: 'action_applied', id: actionId });
        } catch (err) {
          const correlation = actionId ? { actionId } : requestId ? { requestId } : {};
          if (err instanceof RoomError || err instanceof InvalidReplayError) {
            sendWs(ws, {
              type: 'error',
              ...correlation,
              code: err.code,
              message: err.message,
            });
            return;
          }
          const busy = (err as { errcode?: number } | null)?.errcode === 5;
          const message = busy ? 'Lobby busy. Check the room before trying again.' :
            'Could not confirm the change. Check the lobby before trying again.';
          sendWs(ws, {
            type: 'error',
            ...correlation,
            code: busy ? 'STORAGE_BUSY' : 'INTERNAL_ERROR',
            message,
          });
        }
      });

      ws.on('close', () => {
        maintenance.touch();
        clients.delete(client);
        const stillConnected = [...clients].some(
          (c) => c.roomId === roomId && c.memberId === auth.memberId,
        );
        if (!stillConnected) {
          const disconnectedState = roomManager.setMemberConnected(roomId, auth.memberId, false);
          if (disconnectedState) {
            broadcastToRoom(roomId, {
              type: 'room_state',
              state: disconnectedState,
            });
          }
        }
      });
    },
  );
}
