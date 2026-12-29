import crypto from 'node:crypto';

import {
  GAME_MODES,
  type AiKind,
  type FactionChoice,
  type MobaLaneRole,
  type SlotAssignment,
  type TierStartBranch,
  type LobbyPresetBot,
  MOBA_MAX_PLAYERS_PER_SIDE,
} from '@within-reason/shared';
import { sanitizeScriptPlayerName } from '../orchestrator/scriptGenerator.js';
import {
  MAX_VALID_PLAYER_NUM,
  RoomError,
  type InitialCustomBotSpec,
  type InternalMember,
  type InternalRoom,
  type CustomRoom,
  requireHostOrEditor,
} from './roomModel.js';
import { SIEGE_BOT_ERROR } from './siegeRules.js';
import { SCAV_AI_NAME, requireEditableSlot } from './scavRules.js';
import { validateArmsRaceBot } from './armsRaceRules.js';
import { countNonSpectatorSlotsOnTeam, requireScenarioSeat } from './scenarioRules.js';
import { isTdVersus } from './tdRules.js';
import {
  VALID_FACTIONS,
  validateLane,
  validateStartBranch,
  assertStartBranchAllowedForTier,
  inferAiKindFromShortName,
  isPlainObject,
  humanFactions,
  validateFaction,
  validateRgbColor,
  validateAiSlotInputs,
} from './lobbyValidation.js';
import { syncFfaAllyTeams } from './startBoxes.js';

export const BAR_COLOR_PALETTE: readonly [number, number, number][] = [
  [0.12, 0.45, 0.95], // Blue
  [0.92, 0.18, 0.18], // Red
  [0.15, 0.78, 0.30], // Green
  [0.96, 0.80, 0.14], // Yellow
  [0.64, 0.28, 0.90], // Purple
  [0.12, 0.82, 0.86], // Cyan
  [0.96, 0.50, 0.12], // Orange
  [0.92, 0.32, 0.68], // Pink
  [0.52, 0.84, 0.18], // Lime
  [0.10, 0.56, 0.52], // Teal
  [0.72, 0.50, 0.28], // Brown
  [0.95, 0.95, 0.95], // White
  [0.95, 0.48, 0.48], // Coral
  [0.45, 0.64, 0.98], // Sky
  [0.78, 0.78, 0.20], // Olive
  [0.58, 0.20, 0.44], // Plum
];

export function pickUnusedPaletteColor(
  slots: SlotAssignment[],
): [number, number, number] {
  for (const paletteColor of BAR_COLOR_PALETTE) {
    const used = slots.some((s) => {
      if (!s.rgbColor) return false;
      return (
        Math.abs(s.rgbColor[0] - paletteColor[0]) < 0.02 &&
        Math.abs(s.rgbColor[1] - paletteColor[1]) < 0.02 &&
        Math.abs(s.rgbColor[2] - paletteColor[2]) < 0.02
      );
    });
    if (!used) {
      return [...paletteColor];
    }
  }
  return [...BAR_COLOR_PALETTE[slots.length % BAR_COLOR_PALETTE.length]];
}

export function ensureUniqueSanitizedName(
  room: InternalRoom,
  baseName: string,
): string {
  const usedSanitized = new Set<string>();
  const usedRaw = new Set<string>();
  for (const m of room.members.values()) {
    usedRaw.add(m.displayName);
    usedSanitized.add(sanitizeScriptPlayerName(m.displayName));
  }

  const isTaken = (candidate: string): boolean => {
    const sanitized = sanitizeScriptPlayerName(candidate);
    return (
      !sanitized ||
      usedRaw.has(candidate) ||
      usedSanitized.has(sanitized) ||
      sanitized.startsWith('BAR_AI_Worker_')
    );
  };

  if (!isTaken(baseName)) {
    return baseName;
  }

  let suffixNum = 2;
  while (suffixNum < 10_000) {
    const suffix = `_${suffixNum}`;
    const truncatedBase = baseName.slice(0, Math.max(1, 32 - suffix.length));
    const candidate = `${truncatedBase}${suffix}`;
    if (!isTaken(candidate)) {
      return candidate;
    }
    suffixNum += 1;
  }
  return `Player_${crypto.randomBytes(3).toString('hex')}`;
}

export function compactCustomSlots(room: InternalRoom): void {
  if (room.mode !== 'custom') {
    return;
  }
  const humanAndSpec = room.slots.filter(
    (s) => s.mode === 'human' || s.mode === 'spectator',
  );
  const aiAndOther = room.slots.filter(
    (s) => s.mode !== 'human' && s.mode !== 'spectator',
  );
  const ordered = [...humanAndSpec, ...aiAndOther];

  const oldPasswords = new Map(room.slotPasswords);
  const nextPasswords = new Map<number, string>();
  let nextTeamId = 0;

  ordered.forEach((slot, idx) => {
    const oldPlayerNum = slot.playerNum;
    slot.playerNum = idx;

    if (slot.mode === 'spectator') {
      slot.teamId = 0;
    } else {
      slot.teamId = nextTeamId;
      nextTeamId += 1;
    }

    if (slot.claimedByMemberId !== null) {
      const member = room.members.get(slot.claimedByMemberId);
      if (member) {
        member.claimedPlayerNum = idx;
      }
      const pw = oldPasswords.get(oldPlayerNum);
      if (pw) {
        nextPasswords.set(idx, pw);
      }
    }
  });

  room.slots = ordered;
  room.slotPasswords = nextPasswords;
}

export function addCustomBots(room: CustomRoom, bots: InitialCustomBotSpec[]): void {
  if (!Array.isArray(bots)) {
    throw new RoomError('INVALID_CUSTOM_CONFIG', 'bots must be an array of bot slot specs');
  }
  for (const spec of bots) {
    if (!isPlainObject(spec)) {
      throw new RoomError('INVALID_MESSAGE', 'Each bot spec must be an object');
    }
    appendBot(room, spec);
  }
  compactCustomSlots(room);
  if (room.customLobby.isFfa) syncFfaAllyTeams(room);
}

export function replaceCustomBots(room: CustomRoom, bots: LobbyPresetBot[]): void {
  // Scenario-controlled opponents are never part of a user-supplied preset.
  if (room.customLobby.gameMode !== 'scav') {
    room.slots = room.slots.filter(slot => slot.mode !== 'ai');
    compactCustomSlots(room);
  }
  addCustomBots(room, bots);
}

export function addScavengerOpponent(room: CustomRoom): void {
  appendBot(room, { allyTeamId: 1, aiShortName: SCAV_AI_NAME, aiKind: 'lua' }, true);
}

function appendBot(room: CustomRoom, spec: InitialCustomBotSpec, scenarioOpponent = false): void {
  const custom = room.customLobby;
  const mode = custom.gameMode ?? 'standard';
  if (!scenarioOpponent && !GAME_MODES[mode].allowsAi) {
    const message = mode === 'siege' ? SIEGE_BOT_ERROR
      : mode === 'scav' ? 'Scavenger Siege provides its own AI opponent'
      : mode === 'lasttoll' ? 'Campaign missions supply their own enemies'
      : `${GAME_MODES[mode].name} does not support player-side AI bots`;
    throw new RoomError(`${mode.toUpperCase()}_LOCKED`, message);
  }

  requireScenarioSeat(custom, room.slots);
  if (custom.gameMode === 'moba') {
    if (spec.allyTeamId !== 0 && spec.allyTeamId !== 1) {
      throw new RoomError(
        'INVALID_ALLY_TEAM',
        'MOBA mode only allows Blue Side (0) and Red Side (1)',
        400,
      );
    }
    if (
      countNonSpectatorSlotsOnTeam(room.slots, spec.allyTeamId) >=
      MOBA_MAX_PLAYERS_PER_SIDE
    ) {
      throw new RoomError(
        'TEAM_FULL',
        'MOBA teams are limited to 5 players per side',
        400,
      );
    }
  } else if (
    !Number.isInteger(spec.allyTeamId) ||
    spec.allyTeamId < 0 ||
    (!custom.isFfa && spec.allyTeamId >= custom.allyTeams.length)
  ) {
    throw new RoomError(
      'INVALID_ALLY_TEAM',
      `allyTeamId must be between 0 and ${custom.allyTeams.length - 1}`,
      400,
    );
  }

  const lane: MobaLaneRole | undefined =
    spec.lane !== undefined ? validateLane(spec.lane) : undefined;
  const startBranch: TierStartBranch | undefined =
    spec.startBranch !== undefined
      ? validateStartBranch(spec.startBranch)
      : undefined;
  assertStartBranchAllowedForTier(startBranch, custom.tierStart);

  const validatedAi = validateAiSlotInputs(
    spec.aiShortName,
    spec.aiVersion,
    spec.aiOptions,
  );
  const aiShortName = validatedAi.aiShortName?.trim() ?? '';
  if (!aiShortName) {
    throw new RoomError(
      'INVALID_MESSAGE',
      'aiShortName must be non-empty',
      400,
    );
  }

  let aiKind: AiKind;
  if (spec.aiKind !== undefined) {
    if (spec.aiKind !== 'skirmish' && spec.aiKind !== 'lua') {
      throw new RoomError(
        'INVALID_MESSAGE',
        'aiKind must be skirmish or lua',
        400,
      );
    }
    aiKind = spec.aiKind;
  } else {
    aiKind = inferAiKindFromShortName(aiShortName);
  }

  let aiVersion = validatedAi.aiVersion?.trim();
  if (!aiVersion && aiShortName === 'BARb') {
    aiVersion = 'stable';
  }

  const faction: FactionChoice =
    spec.faction !== undefined ? validateFaction(spec.faction) : 'Armada';
  let handicap = 0;
  if (spec.handicap !== undefined) {
    if (typeof spec.handicap !== 'number' || !Number.isFinite(spec.handicap)) {
      throw new RoomError(
        'INVALID_MESSAGE',
        'handicap must be a finite number',
        400,
      );
    }
    handicap = Math.max(0, Math.min(100, Math.round(spec.handicap)));
  }

  if (room.slots.length >= MAX_VALID_PLAYER_NUM) {
    throw new RoomError(
      'TOO_MANY_SLOTS',
      `Cannot exceed ${MAX_VALID_PLAYER_NUM} lobby slots`,
      400,
    );
  }

  const existingSameAiCount = room.slots.filter(
    (s) => s.mode === 'ai' && s.aiShortName === aiShortName,
  ).length;
  const aiDisplayName = `${aiShortName}_${existingSameAiCount + 1}`;
  const tempPlayerNum = room.slots.length;

  const aiSlot: SlotAssignment = {
    playerNum: tempPlayerNum,
    originalName: aiDisplayName,
    teamId: tempPlayerNum,
    allyTeamId: spec.allyTeamId,
    originalStatus: 'active',
    lastCommandFrame: null,
    mode: 'ai',
    claimedByMemberId: null,
    claimedByName: null,
    aiShortName,
    ...(aiVersion ? { aiVersion } : {}),
    ...(validatedAi.aiOptions && Object.keys(validatedAi.aiOptions).length > 0
      ? { aiOptions: { ...validatedAi.aiOptions } }
      : {}),
    aiKind,
    aiDisplayName,
    faction,
    rgbColor: pickUnusedPaletteColor(room.slots),
    handicap,
    ...(lane !== undefined ? { lane } : {}),
    ...(startBranch !== undefined ? { startBranch } : {}),
  };

  if (mode === 'armsrace') validateArmsRaceBot(aiSlot);
  room.slots.push(aiSlot);
}

export interface SlotSettingsPatch {
  playerNum?: number;
  faction?: FactionChoice;
  rgbColor?: [number, number, number];
  handicap?: number;
  aiShortName?: string;
  aiVersion?: string;
  aiKind?: AiKind;
  aiOptions?: Record<string, string>;
  lane?: MobaLaneRole | null;
  startBranch?: TierStartBranch | null;
}

export function updateSlotSettings(room: CustomRoom, member: InternalMember, patch: SlotSettingsPatch): void {
  const custom = room.customLobby;
  const { memberId } = member;
  let slot: SlotAssignment | undefined;
  if (patch.playerNum !== undefined) {
    slot = room.slots.find((s) => s.playerNum === patch.playerNum);
    if (!slot) {
      throw new RoomError(
        'SLOT_NOT_FOUND',
        `Slot ${patch.playerNum} does not exist`,
        404,
      );
    }
  } else if (member.claimedPlayerNum !== null) {
    slot = room.slots.find((s) => s.playerNum === member.claimedPlayerNum);
  }

  if (!slot) {
    throw new RoomError('SLOT_NOT_FOUND', 'Target slot does not exist', 404);
  }

  const isOwnSlot = slot.claimedByMemberId === memberId;
  if (!isOwnSlot) {
    requireHostOrEditor(member);
  }
  requireEditableSlot(custom, slot);

  if (custom.gameMode === 'rtd') {
    throw new RoomError('RTD_LOCKED', 'Reverse Tower Defense assigns player settings automatically');
  }
  if (custom.gameMode === 'lasttoll' && (
    (patch.handicap ?? 0) !== 0 || patch.startBranch != null || patch.lane != null
  )) {
    throw new RoomError('LASTTOLL_LOCKED', 'Campaign missions set starting resources and roles');
  }

  const hasHostOnlyFields =
    patch.handicap !== undefined ||
    patch.aiShortName !== undefined ||
    patch.aiVersion !== undefined ||
    patch.aiKind !== undefined ||
    patch.aiOptions !== undefined;

  if (!member.isHost && !member.isEditor && hasHostOnlyFields) {
    throw new RoomError(
      'FORBIDDEN',
      'Only the host or an editor can modify handicap or AI settings',
      403,
    );
  }

  if (patch.handicap !== undefined && patch.handicap !== 0) {
    if (custom.gameMode === 'siege') {
      throw new RoomError('SIEGE_LOCKED', 'Hell Raptors uses the same income settings for all defenders', 400);
    }
    if (isTdVersus(custom)) {
      throw new RoomError('TD_LOCKED', 'Tower Defense Versus requires zero resource bonus', 400);
    }
  }

  if (patch.faction !== undefined) {
    slot.faction = validateFaction(
      patch.faction,
      slot.mode === 'human' ? humanFactions(custom) : VALID_FACTIONS,
    );
  }

  if (patch.rgbColor !== undefined) {
    slot.rgbColor = validateRgbColor(patch.rgbColor);
  }

  if (patch.handicap !== undefined) {
    if (typeof patch.handicap !== 'number' || !Number.isFinite(patch.handicap)) {
      throw new RoomError(
        'INVALID_MESSAGE',
        'handicap must be a finite number',
        400,
      );
    }
    slot.handicap = Math.max(0, Math.min(100, Math.round(patch.handicap)));
  }

  if (patch.lane !== undefined) {
    if (patch.lane === null) {
      delete slot.lane;
    } else {
      slot.lane = validateLane(patch.lane);
    }
  }

  if (patch.startBranch !== undefined) {
    if (patch.startBranch === null) {
      delete slot.startBranch;
    } else {
      const startBranch = validateStartBranch(patch.startBranch);
      assertStartBranchAllowedForTier(startBranch, custom.tierStart);
      slot.startBranch = startBranch;
    }
  }

  const hasAiPatch =
    patch.aiShortName !== undefined ||
    patch.aiVersion !== undefined ||
    patch.aiKind !== undefined ||
    patch.aiOptions !== undefined;

  if (hasAiPatch) {
    if (slot.mode !== 'ai') {
      throw new RoomError(
        'INVALID_SLOT_MODE',
        'AI settings can only be updated on AI slots',
        400,
      );
    }
    const validatedAi = validateAiSlotInputs(
      patch.aiShortName,
      patch.aiVersion,
      patch.aiOptions,
    );
    if (validatedAi.aiShortName !== undefined) {
      const cleanShort = validatedAi.aiShortName.trim();
      if (!cleanShort) {
        throw new RoomError(
          'INVALID_MESSAGE',
          'aiShortName must be non-empty',
          400,
        );
      }
      slot.aiShortName = cleanShort;
      if (patch.aiKind === undefined) {
        slot.aiKind = inferAiKindFromShortName(cleanShort);
      }
    }
    if (validatedAi.aiVersion !== undefined) {
      const cleanVer = validatedAi.aiVersion.trim();
      if (cleanVer) {
        slot.aiVersion = cleanVer;
      } else {
        delete slot.aiVersion;
      }
    }
    if (patch.aiKind !== undefined) {
      if (patch.aiKind !== 'skirmish' && patch.aiKind !== 'lua') {
        throw new RoomError(
          'INVALID_MESSAGE',
          'aiKind must be skirmish or lua',
          400,
        );
      }
      slot.aiKind = patch.aiKind;
    }
    if (validatedAi.aiOptions !== undefined) {
      if (Object.keys(validatedAi.aiOptions).length > 0) {
        slot.aiOptions = { ...validatedAi.aiOptions };
      } else {
        delete slot.aiOptions;
      }
    }
    if (custom.gameMode === 'armsrace') validateArmsRaceBot(slot);
  }

}
