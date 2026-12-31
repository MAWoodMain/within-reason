import crypto from 'node:crypto';
import { isMatchStatusActive, type CustomLobbyConfig, type SlotAssignment } from '@within-reason/shared';
import { sanitizeScriptPlayerName } from '../orchestrator/scriptGenerator.js';
import { ORDER_SIDE } from './lastTollRules.js';
import { compactCustomSlots, pickUnusedPaletteColor } from './lobbyRoster.js';
import { reconcileHumanFactions } from './lobbyValidation.js';
import {
  MAX_VALID_PLAYER_NUM, RoomError, requireHostOrEditor,
  type CustomRoom, type InternalMember, type InternalRoom,
} from './roomModel.js';
import { requireTeamSeat, teamForJoin } from './rosterSeats.js';
import { requireEditableSlot } from './scavRules.js';
import { preservesPlayerNumbers } from './scenarioRules.js';
import { syncFfaAllyTeams } from './startBoxes.js';
import { isTdVersus } from './tdRules.js';

function humanSlot(
  room: InternalRoom,
  member: InternalMember,
  allyTeamId: number,
): SlotAssignment {
  return {
    playerNum: room.slots.length,
    originalName: member.displayName,
    teamId: room.slots.length,
    allyTeamId,
    originalStatus: 'active',
    lastCommandFrame: null,
    mode: 'human',
    claimedByMemberId: member.memberId,
    claimedByName: member.displayName,
    faction: room.customLobby?.gameMode === 'lasttoll' ? ORDER_SIDE : 'Armada',
    rgbColor: pickUnusedPaletteColor(room.slots),
    handicap: 0,
  };
}

function refreshSlots(room: InternalRoom): void {
  compactCustomSlots(room);
  if (room.customLobby?.isFfa) syncFfaAllyTeams(room);
}

export function joinCustomPlayer(
  room: InternalRoom,
  custom: CustomLobbyConfig,
  member: InternalMember,
  joinToken: string,
  spectatorOnly: boolean,
) {
  const matchActive = isMatchStatusActive(room.matchStatus);
  const team = spectatorOnly || matchActive ? null : teamForJoin(custom, room.slots);
  // Live joins preserve engine IDs. Some scenarios also reserve departed viewers’ numbers.
  const playerNum = matchActive
    ? Math.max((room.nextLiveSpectatorNum ?? 0) - 1, ...room.slots.map(s => s.playerNum)) + 1
    : room.slots.length;
  if (team === null && playerNum > MAX_VALID_PLAYER_NUM) {
    throw new RoomError(
      'TOO_MANY_SPECTATORS',
      `Allocated spectator playerNum ${playerNum} exceeds engine max ${MAX_VALID_PLAYER_NUM}`,
    );
  }
  const slot: SlotAssignment = team === null ? {
    playerNum,
    originalName: member.displayName,
    teamId: 0,
    allyTeamId: null,
    originalStatus: 'spectator',
    lastCommandFrame: null,
    mode: 'spectator',
    claimedByMemberId: member.memberId,
    claimedByName: member.displayName,
    ...(matchActive ? { isDynamicSpectator: true } : {}),
  } : humanSlot(room, member, team);
  const password = crypto.randomBytes(16).toString('hex');
  room.slots.push(slot);
  room.slotPasswords.set(playerNum, password);
  member.claimedPlayerNum = playerNum;
  room.members.set(member.memberId, member);
  room.tokenToMemberId.set(joinToken, member.memberId);

  if (!matchActive) {
    refreshSlots(room);
    return { joinedAsSpectator: team === null };
  }
  if (preservesPlayerNumbers(custom)) room.nextLiveSpectatorNum = playerNum + 1;
  return {
    joinedAsSpectator: true,
    liveSpectatorAuth: { playerNum, name: sanitizeScriptPlayerName(member.displayName), password },
  };
}

export function moveCustomPlayer(
  room: CustomRoom,
  member: InternalMember,
  allyTeamId: number,
  targetPlayerNum: number | undefined,
  requireMission: (memberId: string) => void,
): void {
  const custom = room.customLobby;
  const { memberId } = member;
  if (custom.gameMode === 'moba') {
    if (allyTeamId !== 0 && allyTeamId !== 1) {
      throw new RoomError(
        'INVALID_ALLY_TEAM',
        'MOBA mode only allows Blue Side (0) and Red Side (1)',
        400,
      );
    }
  } else if (custom.gameMode === 'siege' && allyTeamId !== 0) {
    throw new RoomError('SIEGE_LOCKED', 'Hell Raptors only allows players on the defender team', 400);
  } else if (custom.gameMode === 'td') {
    if (allyTeamId !== 0) {
      throw new RoomError(
        'TD_LOCKED',
        'Tower Defense only allows Defenders (allyTeamId 0)',
        400,
      );
    }
  } else if (custom.gameMode === 'scav') {
    if (allyTeamId !== 0) {
      throw new RoomError('SCAV_LOCKED', 'Players can only join the Defenders in Scavenger Siege');
    }
  } else if (
    !Number.isInteger(allyTeamId) ||
    allyTeamId < 0 ||
    (!custom.isFfa && allyTeamId >= custom.allyTeams.length)
  ) {
    throw new RoomError(
      'INVALID_ALLY_TEAM',
      `allyTeamId must be between 0 and ${custom.allyTeams.length - 1}`,
      400,
    );
  }

  let targetSlot: SlotAssignment | undefined;
  if (targetPlayerNum !== undefined) {
    targetSlot = room.slots.find((s) => s.playerNum === targetPlayerNum);
    if (!targetSlot) {
      throw new RoomError(
        'SLOT_NOT_FOUND',
        `Slot ${targetPlayerNum} does not exist`,
        404,
      );
    }
    if (targetSlot.claimedByMemberId !== memberId) {
      requireHostOrEditor(member);
    }
  } else {
    targetSlot =
      member.claimedPlayerNum !== null
        ? room.slots.find((s) => s.playerNum === member.claimedPlayerNum)
        : room.slots.find((s) => s.claimedByMemberId === memberId);

    if (!targetSlot) {
      requireTeamSeat(custom, room.slots, allyTeamId);
      requireMission(memberId);
      targetSlot = humanSlot(room, member, allyTeamId);
      room.slots.push(targetSlot);
      member.claimedPlayerNum = targetSlot.playerNum;
      room.slotPasswords.set(targetSlot.playerNum, crypto.randomBytes(16).toString('hex'));
      refreshSlots(room);
      return;
    }
  }

  requireEditableSlot(custom, targetSlot);
  requireMission(targetSlot.claimedByMemberId ?? '');
  requireTeamSeat(custom, room.slots, allyTeamId, targetSlot);
  if (targetSlot.mode === 'spectator') {
    if (isTdVersus(custom) && (targetSlot.handicap ?? 0) !== 0) {
      throw new RoomError('TD_LOCKED', 'Set resource bonus to zero before joining a Versus lane', 400);
    }
    targetSlot.mode = 'human';
    targetSlot.originalStatus = 'active';
    targetSlot.faction = targetSlot.faction ?? 'Armada';
    reconcileHumanFactions(custom, [targetSlot]);
    targetSlot.rgbColor =
      targetSlot.rgbColor ?? pickUnusedPaletteColor(room.slots);
    targetSlot.handicap = targetSlot.handicap ?? 0;
    if (!room.slotPasswords.has(targetSlot.playerNum)) {
      room.slotPasswords.set(
        targetSlot.playerNum,
        crypto.randomBytes(16).toString('hex'),
      );
    }
  }
  targetSlot.allyTeamId = allyTeamId;
  refreshSlots(room);
}
