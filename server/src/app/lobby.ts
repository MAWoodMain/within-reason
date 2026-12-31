import type WebSocket from 'ws';
import {
  CAMPAIGNS,
  campaignForMode,
  isMatchStatusActive,
  type CampaignDefinition,
  type ReplayPreviewData,
  type RoomState,
  type ServerWsMessage,
} from '@within-reason/shared';

import { maintenanceGate } from '../maintenance.js';
import type { MutatorService } from '../mutators/index.js';
import { ServerPool, type MultiLobbyPoolConfig } from '../orchestrator/serverPool.js';
import { RoomManager } from '../rooms/roomManager.js';
import type { Accounts } from '../security/accounts.js';
import { BrowserSessionStore } from '../security/browserSessionStore.js';
import { sendWs, type ConnectedClient } from '../websocket/send.js';
import type { MatchController } from './contracts.js';

const MAX_PREVIEW_CACHE_ENTRIES = 32;

interface LobbyOptions {
  accounts?: Accounts;
  now: () => number;
  roomAccessMaxAgeMs: number;
  poolConfig: MultiLobbyPoolConfig;
  matchController: MatchController;
  mutatorService: MutatorService;
}

export function createLobby({
  accounts,
  now,
  roomAccessMaxAgeMs,
  poolConfig,
  matchController,
  mutatorService,
}: LobbyOptions) {
  const serverPool = new ServerPool(poolConfig.basePort, poolConfig.maxGameServers);
  const previewCache = new Map<string, ReplayPreviewData>();
  const latestAttemptByRoom = new Map<string, string>();
  const closingRooms = new Set<string>();
  const clients = new Set<ConnectedClient>();
  const browserSessionStore = new BrowserSessionStore({
    now,
    maxAgeMs: roomAccessMaxAgeMs,
  });

  const setPreviewCache = (roomId: string, preview: ReplayPreviewData): void => {
    if (previewCache.has(roomId)) {
      previewCache.delete(roomId);
    } else if (previewCache.size >= MAX_PREVIEW_CACHE_ENTRIES) {
      const oldestKey = previewCache.keys().next().value;
      if (oldestKey !== undefined) {
        previewCache.delete(oldestKey);
      }
    }
    previewCache.set(roomId, preview);
  };

  function campaignProgress(accountId: string) {
    if (!accounts) return undefined;
    return Object.fromEntries(
      CAMPAIGNS.map((c) => [c.id, accounts.campaignCompleted(accountId, c)]),
    );
  }

  function memberProgress(roomId: string, memberId: string, campaign: CampaignDefinition) {
    const owner = accounts?.owner(roomId, memberId);
    return accounts && owner ? accounts.campaignCompleted(owner.id, campaign) : -1;
  }

  // Personal progress belongs only on the receiving member's copy, never in
  // the common room state, match metadata, or another member's response.
  function stateForMember(state: RoomState, memberId: string): RoomState {
    const campaign = campaignForMode(state.customLobby?.gameMode);
    if (!accounts || !campaign) return state;
    return { ...state, campaignCompleted: memberProgress(state.roomId, memberId, campaign) };
  }

  const broadcastToRoom = (roomId: string, msg: ServerWsMessage, excludeWs?: WebSocket): void => {
    if (msg.type === 'room_state') matchController.checkpointRoom?.(roomId);
    for (const client of clients) {
      if (client.roomId === roomId && client.ws !== excludeWs) {
        sendWs(
          client.ws,
          msg.type === 'room_state'
            ? { ...msg, state: stateForMember(msg.state, client.memberId) }
            : msg,
        );
      }
    }
  };

  function releaseRoomResources(roomId: string, reason: string): void {
    previewCache.delete(roomId);
    latestAttemptByRoom.delete(roomId);
    mutatorService.pinRoomArchives(roomId, []);
    accounts?.unbind(roomId);
    browserSessionStore.revokeRoom(roomId);
    for (const client of [...clients]) {
      if (client.roomId === roomId) {
        client.ws.close(1000, reason);
      }
    }
  }

  const roomManager = new RoomManager({
    campaignCompleted: accounts ? memberProgress : undefined,
    canHost: accounts ? (room, member) => !!accounts.owner(room, member)?.can_host : undefined,
    now,
    hostDisconnectGraceMs: poolConfig.hostDisconnectGraceSeconds * 1000,
    lobbyIdleTimeoutMs: poolConfig.lobbyIdleTimeoutMinutes * 60_000,
    roomAccessMaxAgeMs,
    onRoomStateChanged: (roomId, state) => {
      broadcastToRoom(roomId, { type: 'room_state', state });
    },
    onAfkWarning: (roomId, remainingMs) => {
      broadcastToRoom(roomId, { type: 'afk_warning', remainingMs });
    },
    onRoomExpired: (roomId, _reason) => {
      releaseRoomResources(roomId, 'Lobby expired due to inactivity');
    },
  });

  const stopRoomMatchSafely = async (roomId: string, detail: string): Promise<void> => {
    const reservationBeforeStop = serverPool.getReservation(roomId);
    const attemptBeforeStop = reservationBeforeStop?.attemptId ?? latestAttemptByRoom.get(roomId);
    await matchController.stopMatch(roomId);
    if (reservationBeforeStop) {
      serverPool.release(reservationBeforeStop.attemptId);
      roomManager.clearMatchAttempt(roomId, reservationBeforeStop.attemptId);
    }
    if (latestAttemptByRoom.get(roomId) !== attemptBeforeStop) {
      return;
    }
    mutatorService.pinRoomArchives(roomId, []);
    if (roomManager.hasRoom(roomId) && roomManager.getRoomState(roomId).matchStatus !== 'STOPPED') {
      const stoppedState = roomManager.updateMatchStatus(roomId, 'STOPPED', detail);
      if (stoppedState) {
        broadcastToRoom(roomId, {
          type: 'room_state',
          state: stoppedState,
        });
      }
      broadcastToRoom(roomId, {
        type: 'match_status',
        status: 'STOPPED',
        detail,
      });
    }
  };

  const closeRoomAndCleanup = async (roomId: string, reason: string): Promise<boolean> => {
    if (!roomManager.hasRoom(roomId) || closingRooms.has(roomId)) {
      return false;
    }
    closingRooms.add(roomId);
    try {
      const reservationBeforeClose = serverPool.getReservation(roomId);
      // A lost worker response is not proof that its port is free.
      if (matchController.detach) await matchController.stopMatch(roomId);
      else await matchController.stopMatch(roomId).catch(() => {});
      if (reservationBeforeClose) {
        serverPool.release(reservationBeforeClose.attemptId);
        roomManager.clearMatchAttempt(roomId, reservationBeforeClose.attemptId);
      }
      const remainingReservation = serverPool.getReservation(roomId);
      if (remainingReservation) {
        if (matchController.detach) await matchController.stopMatch(roomId);
        else await matchController.stopMatch(roomId).catch(() => {});
        serverPool.release(remainingReservation.attemptId);
        roomManager.clearMatchAttempt(roomId, remainingReservation.attemptId);
      }
      releaseRoomResources(roomId, reason);
      roomManager.deleteRoom(roomId);
      return true;
    } finally {
      closingRooms.delete(roomId);
    }
  };

  function closeInvalidSessions() {
    if (!accounts) return;
    roomManager.reconcileHosting();
    for (const client of clients) {
      const user = accounts.owner(client.roomId, client.memberId);
      if (
        !user ||
        (!user.can_host && roomManager.getMemberRole(client.roomId, client.memberId)?.isHost)
      ) {
        client.ws.close(4001, 'Sign in again to play.');
      }
    }
  }

  const maintenance = maintenanceGate(
    now,
    (since, requireEmpty) =>
      clients.size > 0 ||
      serverPool.getCapacity().inUse > 0 ||
      roomManager
        .getAdminRoomSnapshots()
        .some(
          (room) =>
            requireEmpty ||
            room.connectedCount > 0 ||
            isMatchStatusActive(room.matchStatus) ||
            !!matchController.getRuntimeInfo?.(room.roomId) ||
            !room.idleSince ||
            !(Date.parse(room.idleSince) <= since),
        ),
    () => {
      const rooms = roomManager.getAdminRoomSnapshots();
      return !matchController.detach || rooms.length !== serverPool.getCapacity().inUse ||
        rooms.some(room => !isMatchStatusActive(room.matchStatus) || !matchController.getRuntimeInfo?.(room.roomId));
    },
  );

  return {
    roomManager,
    serverPool,
    browserSessionStore,
    maintenance,
    previewCache,
    setPreviewCache,
    latestAttemptByRoom,
    closingRooms,
    clients,
    broadcastToRoom,
    campaignProgress,
    stateForMember,
    stopRoomMatchSafely,
    closeRoomAndCleanup,
    closeInvalidSessions,
  };
}
