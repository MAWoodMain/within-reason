import WebSocket from 'ws';

import type {
  ClientWsMessage,
  MutatorArchiveSpec,
  ServerWsMessage,
  TierStartConfig,
} from '@within-reason/shared';

import { Accounts } from '../security/accounts.js';
import { type BuiltMutatorArchive, MutatorService } from '../mutators/index.js';
import {
  RoomError,
  RoomManager,
  TD_MODE_PACK_ID,
  validateAiSlotInputs,
} from '../rooms/roomManager.js';
import { BrowserSessionStore } from '../security/browserSessionStore.js';

import type { MatchController } from '../index.js';
import { sendWs, type ConnectedClient } from '../websocket/send.js';
import { withSkyfairUnits } from '../mutators/roomArchives.js';
import { prepareConfig } from './configuration.js';
export async function handleRoomCommand(
  {
    roomManager,
    broadcastToRoom,
    mutatorService,
    resolveStandardCustomMutators,
    accounts,
    browserSessionStore,
    clients,
    closeRoomAndCleanup,
    matchController,
    stopRoomMatchSafely,
    startRoomMatch,
  }: {
    roomManager: RoomManager;
    broadcastToRoom: (roomId: string, msg: ServerWsMessage, excludeWs?: WebSocket) => void;
    mutatorService: MutatorService;
    resolveStandardCustomMutators: (
      roomId: string,
      baseGameType: string,
      enabledUnits: readonly string[] | undefined,
      tierStart: TierStartConfig | undefined,
    ) => BuiltMutatorArchive | null;
    accounts: Accounts | undefined;
    browserSessionStore: BrowserSessionStore;
    clients: Set<ConnectedClient>;
    closeRoomAndCleanup: (roomId: string, reason: string) => Promise<boolean>;
    matchController: MatchController;
    stopRoomMatchSafely: (roomId: string, detail: string) => Promise<void>;
    startRoomMatch: (roomId: string, isHost: boolean) => Promise<void>;
  },
  ws: WebSocket,
  roomId: string,
  auth: { memberId: string },
  liveRole: { isHost: boolean; isEditor: boolean },
  msg: ClientWsMessage,
) {
  switch (msg.type) {
    case 'lobby_activity':
      break;
    case 'set_timestamp': {
      if (!Number.isFinite(msg.targetFrame)) {
        throw new RoomError('INVALID_MESSAGE', 'targetFrame must be a finite number', 400);
      }
      const nextState = roomManager.setTimestamp(roomId, auth.memberId, msg.targetFrame);
      broadcastToRoom(roomId, {
        type: 'room_state',
        state: nextState,
      });
      break;
    }

    case 'claim_slot': {
      if (!Number.isInteger(msg.playerNum)) {
        throw new RoomError('INVALID_MESSAGE', 'playerNum must be an integer', 400);
      }
      const nextState = roomManager.claimSlot(roomId, auth.memberId, msg.playerNum);
      broadcastToRoom(roomId, {
        type: 'room_state',
        state: nextState,
      });
      break;
    }

    case 'claim_spectator': {
      const nextState = roomManager.claimSpectator(roomId, auth.memberId);
      broadcastToRoom(roomId, {
        type: 'room_state',
        state: nextState,
      });
      break;
    }

    case 'unclaim_slot': {
      if (msg.playerNum !== undefined && !Number.isInteger(msg.playerNum)) {
        throw new RoomError('INVALID_MESSAGE', 'playerNum must be an integer when provided', 400);
      }
      const nextState = roomManager.unclaimSlot(roomId, auth.memberId, msg.playerNum);
      broadcastToRoom(roomId, {
        type: 'room_state',
        state: nextState,
      });
      break;
    }

    case 'set_slot_mode': {
      if (!Number.isInteger(msg.playerNum) || (msg.mode !== 'ai' && msg.mode !== 'unclaimed')) {
        throw new RoomError(
          'INVALID_MESSAGE',
          'set_slot_mode requires integer playerNum and mode ai|unclaimed',
          400,
        );
      }
      const validatedAi = validateAiSlotInputs(msg.aiShortName, msg.aiVersion, msg.aiOptions);
      const nextState = roomManager.setSlotMode(
        roomId,
        auth.memberId,
        msg.playerNum,
        msg.mode,
        validatedAi.aiShortName,
        validatedAi.aiVersion,
        validatedAi.aiOptions,
      );
      broadcastToRoom(roomId, {
        type: 'room_state',
        state: nextState,
      });
      break;
    }

    case 'set_all_unclaimed_mode': {
      if (msg.mode !== 'ai' && msg.mode !== 'unclaimed') {
        throw new RoomError(
          'INVALID_MESSAGE',
          'set_all_unclaimed_mode requires mode ai|unclaimed',
          400,
        );
      }
      const validatedAi = validateAiSlotInputs(msg.aiShortName, msg.aiVersion, undefined);
      const nextState = roomManager.setAllUnclaimedMode(
        roomId,
        auth.memberId,
        msg.mode,
        validatedAi.aiShortName,
        validatedAi.aiVersion,
      );
      broadcastToRoom(roomId, {
        type: 'room_state',
        state: nextState,
      });
      break;
    }

    case 'set_ready': {
      if (typeof msg.ready !== 'boolean') {
        throw new RoomError('INVALID_MESSAGE', 'set_ready requires boolean ready', 400);
      }
      const nextState = roomManager.setReady(roomId, auth.memberId, msg.ready);
      broadcastToRoom(roomId, {
        type: 'room_state',
        state: nextState,
      });
      break;
    }

    case 'apply_preset':
    case 'update_custom_config': {
      if (!liveRole.isHost && !liveRole.isEditor) {
        throw new RoomError(
          'FORBIDDEN',
          'Only the room host or an editor can perform this action',
          403,
        );
      }

      const preset = msg.type === 'apply_preset' ? msg : undefined;
      if (
        preset &&
        preset.config !== undefined &&
        (!preset.config || typeof preset.config !== 'object' || Array.isArray(preset.config))
      )
        throw new RoomError('INVALID_MESSAGE', 'Expected preset configuration');
      const config = prepareConfig(
        { roomManager, mutatorService, resolveStandardCustomMutators },
        roomId,
        msg.type === 'apply_preset' ? (msg.config ?? {}) : msg,
        preset?.updates,
      );
      const nextState = preset
        ? roomManager.applyPreset(roomId, auth.memberId, {
            updates: preset.updates,
            presetName: preset.presetName,
            bots: preset.bots,
            config,
          })
        : roomManager.updateCustomConfig(roomId, auth.memberId, config);
      broadcastToRoom(roomId, { type: 'room_state', state: nextState });
      if (preset) sendWs(ws, { type: 'preset_applied', requestId: preset.requestId });
      break;
    }
    case 'set_mod_options': {
      const lobby = roomManager.getRoomState(roomId).customLobby;
      let roster: { enabledCustomUnits: string[]; mutators: MutatorArchiveSpec[] } | undefined;
      if ((liveRole.isHost || liveRole.isEditor) && lobby?.gameMode === 'td' && msg.updates) {
        const current = lobby.enabledCustomUnits ?? [];
        const ids = withSkyfairUnits(current, msg.updates);
        if (ids.length > current.length) {
          try {
            const validatedIds = mutatorService.validateUnitIds(ids, 'td');
            const built = mutatorService.buildModeArchiveForGameType(
              TD_MODE_PACK_ID,
              lobby.gameType,
              roomId,
              validatedIds,
              'td',
            );
            roster = { enabledCustomUnits: validatedIds, mutators: [built.spec] };
          } catch (err) {
            throw new RoomError('INVALID_MUTATOR', String(err), 400);
          }
        }
      }
      const nextState = roomManager.setModOptions(
        roomId,
        auth.memberId,
        msg.updates,
        msg.replaceAll,
        msg.presetName,
        roster,
      );
      broadcastToRoom(roomId, {
        type: 'room_state',
        state: nextState,
      });
      break;
    }

    case 'add_ai_slot': {
      if (!Number.isInteger(msg.allyTeamId)) {
        throw new RoomError('INVALID_MESSAGE', 'add_ai_slot requires integer allyTeamId', 400);
      }
      const nextState = roomManager.addAiSlot(roomId, auth.memberId, {
        allyTeamId: msg.allyTeamId,
        aiShortName: msg.aiShortName,
        aiVersion: msg.aiVersion,
        aiKind: msg.aiKind,
        aiOptions: msg.aiOptions,
        faction: msg.faction,
        handicap: msg.handicap,
        lane: msg.lane,
        startBranch: msg.startBranch,
      });
      broadcastToRoom(roomId, {
        type: 'room_state',
        state: nextState,
      });
      break;
    }

    case 'remove_slot': {
      if (!Number.isInteger(msg.playerNum)) {
        throw new RoomError('INVALID_MESSAGE', 'remove_slot requires integer playerNum', 400);
      }
      const nextState = roomManager.removeSlot(roomId, auth.memberId, msg.playerNum);
      broadcastToRoom(roomId, {
        type: 'room_state',
        state: nextState,
      });
      break;
    }

    case 'set_ally_team_count': {
      if (!Number.isInteger(msg.count)) {
        throw new RoomError('INVALID_MESSAGE', 'set_ally_team_count requires integer count', 400);
      }
      const nextState = roomManager.setAllyTeamCount(
        roomId,
        auth.memberId,
        msg.count,
        msg.startBoxes,
        msg.startBoxPresetIndex,
        msg.startBoxesSetEncoded,
      );
      broadcastToRoom(roomId, {
        type: 'room_state',
        state: nextState,
      });
      break;
    }

    case 'move_to_team': {
      if (
        !Number.isInteger(msg.allyTeamId) ||
        (msg.playerNum !== undefined && !Number.isInteger(msg.playerNum))
      ) {
        throw new RoomError(
          'INVALID_MESSAGE',
          'move_to_team requires integer allyTeamId and optional integer playerNum',
          400,
        );
      }
      const nextState = roomManager.moveToTeam(
        roomId,
        auth.memberId,
        msg.allyTeamId,
        msg.playerNum,
      );
      broadcastToRoom(roomId, {
        type: 'room_state',
        state: nextState,
      });
      break;
    }

    case 'update_slot_settings': {
      if (msg.playerNum !== undefined && !Number.isInteger(msg.playerNum)) {
        throw new RoomError('INVALID_MESSAGE', 'playerNum must be an integer when provided', 400);
      }
      const nextState = roomManager.updateSlotSettings(roomId, auth.memberId, {
        playerNum: msg.playerNum,
        faction: msg.faction,
        rgbColor: msg.rgbColor,
        handicap: msg.handicap,
        aiShortName: msg.aiShortName,
        aiVersion: msg.aiVersion,
        aiKind: msg.aiKind,
        aiOptions: msg.aiOptions,
        lane: msg.lane,
        startBranch: msg.startBranch,
      });
      broadcastToRoom(roomId, {
        type: 'room_state',
        state: nextState,
      });
      break;
    }

    case 'balance_teams': {
      const nextState = roomManager.balanceTeams(roomId, auth.memberId);
      broadcastToRoom(roomId, {
        type: 'room_state',
        state: nextState,
      });
      break;
    }

    case 'send_chat': {
      const message = roomManager.addChatMessage(roomId, auth.memberId, msg.text);
      broadcastToRoom(roomId, {
        type: 'chat_message',
        message,
      });
      break;
    }

    case 'kick_member': {
      if (!liveRole.isHost) {
        throw new RoomError('FORBIDDEN', 'Only the room host can kick members', 403);
      }
      if (typeof msg.memberId !== 'string' || msg.memberId.length === 0) {
        throw new RoomError('INVALID_MESSAGE', 'kick_member requires non-empty memberId', 400);
      }
      const { state: nextState } = roomManager.kickMember(roomId, auth.memberId, msg.memberId);
      accounts?.unbind(roomId, msg.memberId);
      browserSessionStore.revokeMember(roomId, msg.memberId);
      for (const c of [...clients]) {
        if (c.roomId === roomId && c.memberId === msg.memberId) {
          c.ws.close(4003, 'Kicked by host');
        }
      }
      broadcastToRoom(roomId, {
        type: 'room_state',
        state: nextState,
      });
      break;
    }

    case 'grant_edit_access': {
      if (!liveRole.isHost) {
        throw new RoomError('FORBIDDEN', 'Only the room host can grant edit access', 403);
      }
      if (typeof msg.targetMemberId !== 'string' || msg.targetMemberId.length === 0) {
        throw new RoomError(
          'INVALID_MESSAGE',
          'grant_edit_access requires non-empty targetMemberId',
          400,
        );
      }
      const nextState = roomManager.grantEditAccess(roomId, auth.memberId, msg.targetMemberId);
      broadcastToRoom(roomId, {
        type: 'room_state',
        state: nextState,
      });
      break;
    }

    case 'revoke_edit_access': {
      if (!liveRole.isHost) {
        throw new RoomError('FORBIDDEN', 'Only the room host can revoke edit access', 403);
      }
      if (typeof msg.targetMemberId !== 'string' || msg.targetMemberId.length === 0) {
        throw new RoomError(
          'INVALID_MESSAGE',
          'revoke_edit_access requires non-empty targetMemberId',
          400,
        );
      }
      const nextState = roomManager.revokeEditAccess(roomId, auth.memberId, msg.targetMemberId);
      broadcastToRoom(roomId, {
        type: 'room_state',
        state: nextState,
      });
      break;
    }

    case 'leave_room': {
      const left = roomManager.leaveRoom(roomId, auth.memberId);
      accounts?.unbind(roomId, auth.memberId);
      browserSessionStore.revokeMember(roomId, auth.memberId);
      for (const c of [...clients]) {
        if (c.roomId === roomId && c.memberId === auth.memberId) {
          c.ws.close(1000, 'Left room');
        }
      }
      broadcastToRoom(roomId, {
        type: 'room_state',
        state: left.state,
      });
      break;
    }

    case 'close_room': {
      if (!liveRole.isHost) {
        throw new RoomError('FORBIDDEN', 'Only the room host can close the lobby', 403);
      }
      await closeRoomAndCleanup(roomId, 'Lobby closed by host');
      break;
    }

    case 'start_match':
      await startRoomMatch(roomId, liveRole.isHost);
      break;
    case 'force_start': {
      if (!liveRole.isHost) {
        throw new RoomError('FORBIDDEN', 'Only the host can force start the match', 403);
      }
      const currentState = roomManager.getRoomState(roomId);
      if (currentState.matchStatus !== 'WAITING_FOR_CLIENTS') {
        throw new RoomError(
          'INVALID_STATE',
          'Force start is only available while waiting for players to connect',
          409,
        );
      }
      if (!matchController.forceStartMatch) {
        throw new RoomError(
          'UNSUPPORTED',
          'Force start is not supported by this match controller',
          501,
        );
      }
      await matchController.forceStartMatch(roomId);
      break;
    }

    case 'stop_match': {
      if (!liveRole.isHost) {
        throw new RoomError('FORBIDDEN', 'Only the host can stop the match', 403);
      }
      await stopRoomMatchSafely(roomId, 'Match stopped by host');
      break;
    }

    default: {
      throw new RoomError('INVALID_MESSAGE', 'Unknown WebSocket message type', 400);
    }
  }
}
