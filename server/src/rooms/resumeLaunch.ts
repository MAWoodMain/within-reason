import crypto from 'node:crypto';

import {
  type ResumeAIWorkerConfigJson,
  type ResumeConfigJson,
  type ResumeSlotConfigJson,
  type SlotAssignment,
} from '@within-reason/shared';
import { type ParsedReplay } from '../analyzer/sdfzParser.js';
import {
  MAX_VALID_PLAYER_NUM,
  RoomError,
  type AIWorkerTeamAssignment,
  type InternalRoom,
} from './roomModel.js';

/**
 * Builds the exact ResumeConfigJson consumed by Phase 1 CResumeController::LoadConfig.
 * AI teams are sharded strictly per allyTeam (at most maxAIsPerWorker per worker),
 * and AI worker playerNums are allocated strictly > maxPlayerNumSeen.
 */
export function buildResumeConfig(room: InternalRoom, parsedReplay: ParsedReplay): ResumeConfigJson {
  // Guard co-op same-teamId: if a team already has a claimed human player,
  // never attach an AI worker to that same teamId.
  const humanTeamIds = new Set<number>();
  for (const slot of room.slots) {
    if (slot.mode === 'human' && slot.claimedByMemberId) {
      humanTeamIds.add(slot.teamId);
    }
  }

  const slots: ResumeSlotConfigJson[] = [];
  const aiSlotsByTeam = new Map<number, SlotAssignment>();

  for (const slot of room.slots) {
    if (slot.mode === 'human' && slot.claimedByMemberId) {
      let password = room.slotPasswords.get(slot.playerNum);
      if (!password) {
        password = crypto.randomBytes(16).toString('hex');
        room.slotPasswords.set(slot.playerNum, password);
      }
      slots.push({
        playerNum: slot.playerNum,
        role: 'human',
        newName: slot.claimedByName ?? slot.originalName,
        password,
        teamId: slot.teamId,
      });
    } else if (slot.mode === 'spectator' && slot.claimedByMemberId) {
      let password = room.slotPasswords.get(slot.playerNum);
      if (!password) {
        password = crypto.randomBytes(16).toString('hex');
        room.slotPasswords.set(slot.playerNum, password);
      }
      slots.push({
        playerNum: slot.playerNum,
        role: 'spectator',
        newName: slot.claimedByName ?? slot.originalName,
        password,
      });
    } else if (slot.mode === 'spectator') {
      slots.push({
        playerNum: slot.playerNum,
        role: 'spectator',
      });
    } else if (slot.mode === 'ai' && !humanTeamIds.has(slot.teamId)) {
      slots.push({
        playerNum: slot.playerNum,
        role: 'ai',
        teamId: slot.teamId,
        aiShortName: slot.aiShortName ?? 'BARb',
        ...(slot.aiVersion ? { aiVersion: slot.aiVersion } : {}),
      });
      if (!aiSlotsByTeam.has(slot.teamId)) {
        aiSlotsByTeam.set(slot.teamId, slot);
      }
    } else {
      slots.push({
        playerNum: slot.playerNum,
        role: 'unclaimed',
        teamId: slot.teamId,
      });
    }
  }

  // Group AI teams by allyTeamId (never mix two different allyTeams in one worker)
  const teamsByAllyTeam = new Map<number, SlotAssignment[]>();
  for (const aiSlot of aiSlotsByTeam.values()) {
    const allyKey = aiSlot.allyTeamId ?? -1;
    let group = teamsByAllyTeam.get(allyKey);
    if (!group) {
      group = [];
      teamsByAllyTeam.set(allyKey, group);
    }
    group.push(aiSlot);
  }

  const sortedAllyTeamKeys = [...teamsByAllyTeam.keys()].sort((a, b) => a - b);
  let nextWorkerPlayerNum =
    Math.max(
      parsedReplay.summary.maxPlayerNumSeen,
      ...room.slots.map((s) => s.playerNum),
    ) + 1;

  const aiWorkers: ResumeAIWorkerConfigJson[] = [];
  let workerIndex = 0;

  for (const allyKey of sortedAllyTeamKeys) {
    const group = teamsByAllyTeam.get(allyKey)!;
    group.sort((a, b) => a.teamId - b.teamId);

    for (let i = 0; i < group.length; i += room.maxAIsPerWorker) {
      if (nextWorkerPlayerNum > MAX_VALID_PLAYER_NUM) {
        throw new RoomError(
          'TOO_MANY_AI_WORKERS',
          `Allocated AI worker playerNum ${nextWorkerPlayerNum} exceeds engine max ${MAX_VALID_PLAYER_NUM}`,
          400,
        );
      }
      const shard = group.slice(i, i + room.maxAIsPerWorker);
      aiWorkers.push({
        workerIndex,
        playerNum: nextWorkerPlayerNum,
        name: `WithinReasonAI_${workerIndex}`,
        password: crypto.randomBytes(16).toString('hex'),
        assignedTeams: shard.map((s) => s.teamId),
      });
      workerIndex += 1;
      nextWorkerPlayerNum += 1;
    }
  }

  return {
    hostPort: room.activeHostPort ?? room.hostPort,
    keepDemoChat: false,
    handoffCountdownSec: 3,
    slots,
    aiWorkers,
  };
}

export function getAIWorkerAssignments(
  room: InternalRoom,
  resumeConfig: ResumeConfigJson,
): Map<number, AIWorkerTeamAssignment[]> {
  const slotByTeam = new Map<number, SlotAssignment>();
  for (const slot of room.slots) {
    if (slot.mode === 'ai' && !slotByTeam.has(slot.teamId)) {
      slotByTeam.set(slot.teamId, slot);
    }
  }

  const result = new Map<number, AIWorkerTeamAssignment[]>();
  for (const worker of resumeConfig.aiWorkers ?? []) {
    const list: AIWorkerTeamAssignment[] = worker.assignedTeams.map(
      (teamId) => {
        const slot = slotByTeam.get(teamId);
        return {
          teamId,
          aiShortName: slot?.aiShortName ?? 'BARb',
          ...(slot?.aiVersion ? { aiVersion: slot.aiVersion } : {}),
          name: `BARb_${teamId}`,
        };
      },
    );
    result.set(worker.workerIndex, list);
  }
  return result;
}
