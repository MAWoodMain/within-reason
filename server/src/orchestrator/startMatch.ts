import WebSocket from 'ws';

import { campaignForMode, isHostableGameMode } from '@within-reason/shared';
import type {
  CustomGameMode,
  LastCompletedMatchSummary,
  MatchArchivePlayer,
  MatchTelemetry,
  ResumeConfigJson,
  RoomState,
  ServerWsMessage,
} from '@within-reason/shared';

import { UserMetricsService } from '../metrics/userMetricsService.js';
import { normalizePlayerKey } from '@within-reason/shared';
import { Accounts } from '../security/accounts.js';
import { MapStatsStore } from '../catalog/index.js';
import { MutatorService } from '../mutators/index.js';
import { MODE_PACK_IDS } from '../mutators/modePacks.js';
import { MatchCancelledError } from '../orchestrator/matchRunner.js';
import type { MatchArchiveStartMetadata } from '../orchestrator/matchReportingSession.js';
import { ServerPool } from '../orchestrator/serverPool.js';
import {
  type AIWorkerTeamAssignment,
  isMatchStatusActive,
  RoomError,
  RoomManager,
} from '../rooms/roomManager.js';
import { BrowserSessionStore } from '../security/browserSessionStore.js';

import type { MatchController, MatchControllerContext } from '../index.js';
import { resolveMatchArchives } from '../mutators/roomArchives.js';
export async function startRoomMatch(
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
  }: {
    closingRooms: Set<string>;
    roomManager: RoomManager;
    serverPool: ServerPool;
    latestAttemptByRoom: Map<string, string>;
    broadcastToRoom: (roomId: string, msg: ServerWsMessage, excludeWs?: WebSocket) => void;
    metrics: UserMetricsService | undefined;
    browserSessionStore: BrowserSessionStore;
    accounts: Accounts | undefined;
    mutatorService: MutatorService;
    matchController: MatchController;
    mapStatsStore: MapStatsStore;
  },
  roomId: string,
  isHost: boolean,
) {
  if (!isHost) {
    throw new RoomError('FORBIDDEN', 'Only the host can start the match', 403);
  }
  if (closingRooms.has(roomId)) {
    throw new RoomError('ROOM_CLOSING', 'Lobby is currently closing', 409);
  }
  const currentState = roomManager.getRoomState(roomId);
  if (isMatchStatusActive(currentState.matchStatus) || serverPool.getReservation(roomId) !== null) {
    throw new RoomError('MATCH_ACTIVE', 'Match is already running', 409);
  }

  if (currentState.mode === 'custom' && !isHostableGameMode(currentState.customLobby?.gameMode ?? 'standard')) {
    throw new RoomError('INVALID_CUSTOM_CONFIG', 'This game mode is no longer available.');
  }

  // Synchronously reserve a server port before any async work.
  let reservation;
  try {
    reservation = serverPool.reserve(roomId);
  } catch (err) {
    if (err instanceof Error && err.message === 'ROOM_ALREADY_RESERVED') {
      throw new RoomError('MATCH_ACTIVE', 'Match is already running', 409);
    }
    throw err;
  }
  if (!reservation) {
    throw new RoomError(
      'SERVER_POOL_FULL',
      'All game servers are currently in use. Waiting for available game server.',
      503,
    );
  }

  const attemptId = reservation.attemptId;
  const assignedPort = reservation.port;
  const { isCurrentAttempt, emitStatus, emitTelemetry, onMatchArchived, onCleanupComplete } =
    attemptCallbacks({ serverPool, latestAttemptByRoom, roomManager, broadcastToRoom, mutatorService }, roomId, attemptId);

  const emptyTelemetry: MatchTelemetry = {
    connectedPlayerNums: [],
    syncProgress: null,
    recentLogs: [],
  };

  const sessionHash = (memberId?: string | null) =>
    memberId ? metrics?.hash(browserSessionStore.findSession(roomId, memberId)) : undefined;
  const spectatorHash = (name: string) => {
    try {
      const member = roomManager
        .getRoomState(roomId)
        .members.find((m) => normalizePlayerKey(m.displayName) === normalizePlayerKey(name));
      return sessionHash(member?.memberId);
    } catch {
      return undefined;
    }
  };
  const gitSha =
    process.env.GIT_SHA?.trim() ||
    process.env.WITHIN_REASON_GIT_SHA?.trim() ||
    process.env.VITE_GIT_SHA?.trim() ||
    undefined;

  let prepared: Partial<MatchControllerContext>;
  let playedMap: string | undefined;
  let waitingState: RoomState | null;
  const targetFrame = currentState.mode === 'custom' ? 0 : currentState.targetFrame;
  try {
    roomManager.beginMatchAttempt(roomId, assignedPort, attemptId);
    latestAttemptByRoom.set(roomId, attemptId);
    if (currentState.mode === 'custom') {
      const plan = roomManager.buildCustomLaunchPlan(roomId);
      let campaignCredit: MatchControllerContext['campaignCredit'];
      let onCampaignVictory: MatchControllerContext['onCampaignVictory'];
      const startGameMode: CustomGameMode = currentState.customLobby?.gameMode ?? 'standard';
      const campaign = campaignForMode(startGameMode);
      if (accounts && campaign && plan.campaignCommanders) {
        // Freeze identities and mission at launch. Room membership and
        // display names may change before the dedicated server finishes.
        const mission = plan.customScriptInput.modOptions[campaign.missionOption];
        const owners = new Map<number, string>();
        for (const [num, member] of plan.campaignCommanders) {
          const owner = accounts.owner(roomId, member);
          if (owner) owners.set(num, owner.id);
        }
        campaignCredit = { mission, owners };
        onCampaignVictory = (playerNums) => {
          if (!isCurrentAttempt() || serverPool.getReservation(roomId)?.attemptId !== attemptId)
            return;
          const ids = playerNums.flatMap((num) => owners.get(num) ?? []);
          accounts.completeCampaignMission(ids, campaign, mission);
          broadcastToRoom(roomId, { type: 'room_state', state: roomManager.getRoomState(roomId) });
        };
      }
      const startModePackId = MODE_PACK_IDS[startGameMode];

      const custom = currentState.customLobby;
      if (!custom) throw new RoomError('NOT_CUSTOM_ROOM', 'Missing lobby configuration');
      const built = mutatorService.buildAndPinRoomArchives(roomId, () =>
        resolveMatchArchives(mutatorService, roomId, custom, plan.customScriptInput.modOptions),
      );
      roomManager.setAttemptMutators(
        roomId,
        attemptId,
        built.map((item) => item.spec),
      );
      const final = built.at(-1);
      const mutatorArchiveId = final?.spec.id;
      const mutatorSha256 = final?.spec.sha256;
      const modePackVersion = startModePackId ? final?.version : undefined;
      const customMutatorArchives = built.length
        ? built.map(({ spec, archivePath }) => ({
            fileName: spec.fileName,
            gameType: spec.gameType,
            archivePath,
          }))
        : undefined;
      const teamById = new Map(plan.customScriptInput.teams.map((t) => [t.teamId, t]));
      const archivePlayers: MatchArchivePlayer[] = [
        ...plan.customScriptInput.players
          .filter((p) => !p.name.startsWith('BAR_AI_Worker_'))
          .map((p) => {
            const team = p.teamId !== undefined ? teamById.get(p.teamId) : undefined;
            return {
              name: p.name,
              ...(p.teamId !== undefined ? { teamId: p.teamId } : {}),
              ...(team ? { allyTeamId: team.allyTeamId, faction: team.side } : {}),
              isSpectator: p.spectator,
              isAi: false,
            };
          }),
        ...plan.customScriptInput.ais.map((ai) => {
          const team = teamById.get(ai.teamId);
          return {
            name: ai.name,
            teamId: ai.teamId,
            ...(team ? { allyTeamId: team.allyTeamId, faction: team.side } : {}),
            isSpectator: false,
            isAi: true,
            aiShortName: ai.shortName,
          };
        }),
      ];
      const lobby = currentState.customLobby;
      const humanSlots = currentState.slots.filter(
        (s) => s.mode === 'human' || s.mode === 'spectator',
      );
      const aiPlayers = plan.customScriptInput.ais;
      const humanPlayers = plan.customScriptInput.players.filter(
        (p) => !p.name.startsWith('BAR_AI_Worker_'),
      );
      const customArchiveMetadata: MatchArchiveStartMetadata = {
        spectatorHash,
        settings: {
          modePackId: startModePackId ?? undefined,
          modePackVersion,
          baseGameType: lobby?.gameType,
          presetName: lobby?.presetName,
          isFfa: lobby?.isFfa,
          tierStart: lobby?.tierStart,
          enabledCustomUnits: lobby?.enabledCustomUnits,
          startPosType: plan.customScriptInput.startPosType,
          mapOptions: plan.customScriptInput.mapOptions,
          players: archivePlayers.map((p, i) => {
            const slot = humanSlots[i];
            const ai = aiPlayers[i - humanPlayers.length];
            return {
              ...p,
              playerNum: humanPlayers[i]?.playerNum,
              lobbyName: slot?.claimedByName ?? undefined,
              browserSessionHash: sessionHash(slot?.claimedByMemberId),
              aiVersion: ai?.version,
              aiOptions: ai?.options,
              lane: slot?.lane,
              startBranch: slot?.startBranch,
              handicap:
                slot?.handicap ??
                (p.teamId !== undefined ? teamById.get(p.teamId)?.handicap : undefined),
            };
          }),
        },
        roomId,
        roomMode: 'custom',
        gameMode: startGameMode,
        mapName: plan.customScriptInput.mapName || currentState.customLobby?.mapName || '',
        engineVersion: currentState.customLobby?.engineVersion ?? '',
        gameType:
          customMutatorArchives && customMutatorArchives.length > 0
            ? customMutatorArchives[customMutatorArchives.length - 1].gameType
            : plan.customScriptInput.gameType,
        ...(gitSha ? { gitSha } : {}),
        ...(mutatorArchiveId ? { mutatorArchiveId } : {}),
        ...(mutatorSha256 ? { mutatorSha256 } : {}),
        players: archivePlayers,
        modOptions: plan.customScriptInput.modOptions,
      };

      playedMap = plan.customScriptInput.mapName || custom.mapName;
      prepared = {
        mode: 'custom',
        customScriptInput: plan.customScriptInput,
        customWorkers: plan.customWorkers,
        customHumanPlayerNums: plan.customHumanPlayerNums,
        ...(customMutatorArchives ? { customMutatorArchives } : {}),
        deferCustomWorkersUntilHumanJoins: plan.customHumanPlayerNums.length > 0,
        archiveMetadata: customArchiveMetadata,
        campaignCredit,
        onCampaignVictory,
      };
    } else {
      let resumeConfig: ResumeConfigJson;
      let aiWorkerAssignments: Map<number, AIWorkerTeamAssignment[]>;
      let demoBuffer: Buffer;
      let resumeArchiveMetadata: MatchArchiveStartMetadata;
      resumeConfig = roomManager.buildResumeConfig(roomId);
      const expectedClients =
        resumeConfig.slots.filter(
          (s) => (s.role === 'human' || s.role === 'spectator') && Boolean(s.password),
        ).length + (resumeConfig.aiWorkers?.length ?? 0);

      if (expectedClients < 1) {
        throw new RoomError(
          'NO_PARTICIPANTS',
          'At least one claimed slot or AI slot is required to start',
          400,
        );
      }

      aiWorkerAssignments = roomManager.getAIWorkerAssignments(roomId, resumeConfig);
      demoBuffer = roomManager.getDemoBuffer(roomId);

      const resumeArchivePlayers: MatchArchivePlayer[] = currentState.slots
        .filter((s) => s.mode !== 'unclaimed')
        .map((s) => ({
          name: s.claimedByName ?? s.originalName,
          teamId: s.teamId,
          ...(s.allyTeamId !== null && s.allyTeamId !== undefined
            ? { allyTeamId: s.allyTeamId }
            : {}),
          isSpectator: s.mode === 'spectator',
          isAi: s.mode === 'ai',
          ...(s.aiShortName ? { aiShortName: s.aiShortName } : {}),
          ...(s.faction ? { faction: s.faction } : {}),
        }));
      const resumeSlots = currentState.slots.filter((s) => s.mode !== 'unclaimed');
      resumeArchiveMetadata = {
        spectatorHash,
        settings: {
          players: resumeArchivePlayers.map((p, i) => {
            const s = resumeSlots[i];
            return {
              ...p,
              playerNum: s.playerNum,
              browserSessionHash: sessionHash(s.claimedByMemberId),
              aiVersion: s.aiVersion,
              aiOptions: s.aiOptions,
              handicap: s.handicap,
            };
          }),
        },
        roomId,
        roomMode: 'resume',
        gameMode: 'standard',
        mapName: currentState.replay?.mapName ?? '',
        engineVersion: currentState.replay?.engineVersion ?? '',
        gameType: currentState.replay?.gameType ?? '',
        ...(gitSha ? { gitSha } : {}),
        players: resumeArchivePlayers,
      };

      playedMap = currentState.replay?.mapName;
      prepared = {
        mode: 'resume',
        targetFrame,
        demoBuffer,
        resumeConfig,
        aiWorkerAssignments,
        archiveMetadata: resumeArchiveMetadata,
      };
    }
    // Mark WAITING_FOR_CLIENTS synchronously before any await
    waitingState = roomManager.updateMatchStatus(
      roomId,
      'WAITING_FOR_CLIENTS',
      'Starting server and waiting for clients',
      undefined,
      undefined,
      emptyTelemetry,
    );
    if (waitingState) {
      broadcastToRoom(roomId, {
        type: 'room_state',
        state: waitingState,
      });
    }
    broadcastToRoom(roomId, {
      type: 'match_status',
      status: 'WAITING_FOR_CLIENTS',
      detail: 'Starting server and waiting for clients',
      targetFrame,
      telemetry: emptyTelemetry,
    });
  } catch (err) {
    onCleanupComplete();
    throw err;
  }
  try {
    await matchController.startMatch({
      ...prepared,
      roomId,
      hostPort: assignedPort,
      attemptId,
      roomState: waitingState ?? currentState,
      emitStatus,
      emitTelemetry,
      onMatchArchived,
      onCleanupComplete,
    });
    if (playedMap) {
      try {
        mapStatsStore.recordPlay(playedMap);
      } catch {
        /* Optional popularity statistics */
      }
    }
  } catch (err) {
    if (err instanceof MatchCancelledError) return;
    onCleanupComplete();
    if (!isCurrentAttempt() || !roomManager.hasRoom(roomId)) return;
    const status = roomManager.getRoomState(roomId).matchStatus;
    if (status === 'STOPPED') return;
    const message = err instanceof Error ? err.message : String(err);
    if (status !== 'ERROR') emitStatus('ERROR', message, undefined, targetFrame, message);
    broadcastToRoom(roomId, { type: 'error', code: 'MATCH_START_FAILED', message });
  }
}

export function attemptCallbacks(
  { serverPool, latestAttemptByRoom, roomManager, broadcastToRoom, mutatorService }:
    Pick<Parameters<typeof startRoomMatch>[0], 'serverPool' | 'latestAttemptByRoom' | 'roomManager' | 'broadcastToRoom' | 'mutatorService'>,
  roomId: string, attemptId: string,
) {
  const isCurrentAttempt = (): boolean => latestAttemptByRoom.get(roomId) === attemptId;

  const emitStatus: MatchControllerContext['emitStatus'] = (
    status,
    detail,
    currentFrame,
    targetFrame,
    matchError,
    telemetry,
  ) => {
    if (!isCurrentAttempt()) {
      return;
    }
    if (!isMatchStatusActive(status)) {
      roomManager.clearMatchAttempt(roomId, attemptId);
    }
    const updated = roomManager.updateMatchStatus(
      roomId,
      status,
      detail,
      currentFrame,
      matchError,
      telemetry,
    );
    if (!updated) {
      return;
    }
    broadcastToRoom(roomId, {
      type: 'room_state',
      state: updated,
    });
    broadcastToRoom(roomId, {
      type: 'match_status',
      status,
      detail,
      currentFrame,
      targetFrame,
      ...(telemetry ? { telemetry } : {}),
    });
  };

  const emitTelemetry: MatchControllerContext['emitTelemetry'] = (telemetry) => {
    if (!isCurrentAttempt()) {
      return;
    }
    const updated = roomManager.updateMatchTelemetry(roomId, telemetry);
    if (!updated) {
      return;
    }
    broadcastToRoom(roomId, {
      type: 'room_state',
      state: updated,
    });
  };

  const onMatchArchived = (summary: LastCompletedMatchSummary) => {
    if (!isCurrentAttempt()) {
      return;
    }
    const updated = roomManager.setLastCompletedMatch(roomId, summary);
    if (updated) {
      broadcastToRoom(roomId, {
        type: 'room_state',
        state: updated,
      });
    }
  };

  const onCleanupComplete = (cbAttemptId?: string) => {
    const targetAttemptId = cbAttemptId ?? attemptId;
    serverPool.release(targetAttemptId);
    roomManager.clearMatchAttempt(roomId, targetAttemptId);

    if (latestAttemptByRoom.get(roomId) === targetAttemptId)
      mutatorService.pinRoomArchives(roomId, []);
  };

  return { isCurrentAttempt, emitStatus, emitTelemetry, onMatchArchived, onCleanupComplete };
}
