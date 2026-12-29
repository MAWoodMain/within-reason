import {
  LAST_TOLL_COMMANDER_ID,
  type CustomAllyTeamConfig,
  type CustomLobbyConfig,
  type MutatorArchiveSpec,
  type StartBoxRect,
  type UpdateCustomConfig,
  type ApplyPresetMessage,
  normalizeSiegeOptions,
  tdMapForLayout,
  tdPrepSecondsDefault,
  TIER_START_LOCKED_MODES,
} from '@within-reason/shared';
import { RoomError, type InternalMember, type CustomRoom } from './roomModel.js';
import {
  validateSiegeSetup,
  validateScavOptions,
  validateScavLayout,
  applyRtdRules,
  validateRtdConfig,
  rtdTitle,
  applyGlasswakeRules,
  validateGlasswakeConfig,
  lastTollMap,
  applyLastTollRules,
  validateLastTollConfig,
} from './scenarioRules.js';
import { cloneMobaLockedAllyTeams, validateMobaPatch } from './mobaRules.js';
import {
  isTdVersus,
  applyTdRules,
  requireTdVersusBuiltInUnits,
  validateTdVersusSeats,
  cloneTdLockedAllyTeams,
  validateTdPatch,
} from './tdRules.js';
import {
  TDF_VALUE_FORBIDDEN_RE,
  applyOptionUpdates,
  MAX_MOD_OPTIONS_COUNT,
  resolveNextTierStartConfig,
  sanitizeEnabledCustomUnits,
  isPlainObject,
  validateOptionMap,
  validateStartPosType,
  reconcileHumanFactions,
} from './lobbyValidation.js';
import {
  generateDefaultAllyTeams,
  generateDefaultStartBox,
  normalizeAllyTeamsInput,
  normalizeStartBoxRect,
  syncFfaAllyTeams,
} from './startBoxes.js';
import { replaceCustomBots } from './lobbyRoster.js';

/** Only server-resolved archives can be attached to a room. */
export interface CustomConfigPatch extends Omit<UpdateCustomConfig, 'mutatorIds' | 'enabledCustomUnits'> {
  mutators?: MutatorArchiveSpec[] | null;
  enabledCustomUnits?: string[] | null;
}

export interface PresetEdit extends Pick<ApplyPresetMessage, 'updates' | 'presetName' | 'bots'> {
  config?: CustomConfigPatch;
}

function setPresetName(custom: CustomLobbyConfig, name?: string | null): void {
  if (name === undefined) return;
  if (name !== null && typeof name !== 'string') {
    throw new RoomError('INVALID_CUSTOM_CONFIG', 'presetName must be a string or null');
  }
  if (name?.trim()) custom.presetName = name.trim().slice(0, 120);
  else delete custom.presetName;
}

export function updateCustomConfig(room: CustomRoom, patch: CustomConfigPatch): void {
  const custom = room.customLobby;
  if (custom.gameMode === 'siege') validateSiegeSetup(patch);
  if (custom.gameMode === 'rtd') validateRtdConfig(patch);
  if (custom.gameMode === 'lasttoll') validateLastTollConfig(patch, custom.modOptions.lt_mission);
  if (custom.gameMode === 'glasswake') {
    validateGlasswakeConfig(patch);
  }
  if (custom.gameMode === 'scav') validateScavLayout(patch);

  if (custom.gameMode === 'moba') validateMobaPatch(patch);
  if (custom.gameMode === 'td') validateTdPatch(custom, patch);

  const nextAllyTeams = patch.allyTeams === undefined
    ? undefined
    : custom.gameMode === 'moba'
      ? cloneMobaLockedAllyTeams()
      : custom.gameMode === 'td'
        ? cloneTdLockedAllyTeams(isTdVersus(custom))
        : normalizeAllyTeamsInput(patch.allyTeams, custom.gameMode);

  let nextEnabledUnits = custom.enabledCustomUnits;
  if (custom.gameMode === 'lasttoll') {
    nextEnabledUnits = [LAST_TOLL_COMMANDER_ID];
  } else if (patch.enabledCustomUnits !== undefined) {
    const ids = sanitizeEnabledCustomUnits(patch.enabledCustomUnits ?? []);
    nextEnabledUnits = ids.length ? ids : undefined;
  }
  if (isTdVersus(custom)) requireTdVersusBuiltInUnits(nextEnabledUnits);

  const nextTierStart =
    TIER_START_LOCKED_MODES[custom.gameMode ?? 'standard']
      ? undefined
      : resolveNextTierStartConfig(
          custom.tierStart,
          patch.tierStart,
          nextEnabledUnits,
          patch.enabledCustomUnits !== undefined,
        );

  if (patch.title !== undefined) {
    if (typeof patch.title !== 'string' || patch.title.trim().length === 0) {
      throw new RoomError(
        'INVALID_CUSTOM_CONFIG',
        'title must be a non-empty string',
        400,
      );
    }
    custom.title = patch.title.trim().slice(0, 100);
    room.title = custom.title;
    room.hasCustomTitle = true;
  }

  if (patch.mapName !== undefined) {
    if (
      typeof patch.mapName !== 'string' ||
      patch.mapName.trim().length === 0 ||
      TDF_VALUE_FORBIDDEN_RE.test(patch.mapName)
    ) {
      throw new RoomError(
        'INVALID_CUSTOM_CONFIG',
        'mapName must be a non-empty valid string',
        400,
      );
    }
    const nextMapName = patch.mapName.trim();
    const mapChanged = nextMapName !== custom.mapName;
    custom.mapName = nextMapName;
    if (mapChanged) {
      if (custom.gameMode === 'scav' && !nextAllyTeams) {
        custom.allyTeams = normalizeAllyTeamsInput(undefined, 'scav');
      }
      if (patch.mapFileName === undefined) {
        delete custom.mapFileName;
      }
      if (patch.startBoxPresetIndex === undefined) {
        custom.startBoxPresetIndex = null;
      }
      if (patch.startBoxesSetEncoded === undefined) {
        delete custom.startBoxesSetEncoded;
      }
    }
  }

  if (patch.mapFileName !== undefined) {
    if (typeof patch.mapFileName === 'string' && patch.mapFileName.trim()) {
      custom.mapFileName = patch.mapFileName.trim();
    } else {
      delete custom.mapFileName;
    }
  }

  if (patch.gameType !== undefined) {
    if (
      typeof patch.gameType !== 'string' ||
      patch.gameType.trim().length === 0 ||
      TDF_VALUE_FORBIDDEN_RE.test(patch.gameType)
    ) {
      throw new RoomError(
        'INVALID_CUSTOM_CONFIG',
        'gameType must be a non-empty valid string',
        400,
      );
    }
    custom.gameType = patch.gameType.trim();
  }

  if (patch.startPosType !== undefined) {
    custom.startPosType =
      custom.gameMode === 'moba' || custom.gameMode === 'td'
        ? 0
        : validateStartPosType(patch.startPosType);
  }

  updateStartBoxSelection(custom, patch);

  if (nextAllyTeams) {
    custom.allyTeams = nextAllyTeams;
    for (const slot of room.slots) {
      if (
        slot.mode !== 'spectator' &&
        slot.allyTeamId !== null &&
        slot.allyTeamId >= custom.allyTeams.length
      ) {
        slot.allyTeamId = slot.allyTeamId % custom.allyTeams.length;
      }
    }
  }

  if (patch.isFfa !== undefined) {
    if (typeof patch.isFfa !== 'boolean') {
      throw new RoomError(
        'INVALID_CUSTOM_CONFIG',
        'isFfa must be a boolean',
        400,
      );
    }
    const wasFfa = Boolean(custom.isFfa);
    if (patch.isFfa) {
      custom.isFfa = true;
      syncFfaAllyTeams(room);
    } else {
      custom.isFfa = false;
      if (wasFfa && patch.allyTeams === undefined) {
        custom.allyTeams = generateDefaultAllyTeams(2);
        delete custom.startBoxesSetEncoded;
        const humanSlots = room.slots.filter((s) => s.mode === 'human');
        const aiSlots = room.slots.filter((s) => s.mode === 'ai');
        humanSlots.forEach((slot, idx) => {
          slot.allyTeamId = idx % 2;
        });
        const offset = humanSlots.length;
        aiSlots.forEach((slot, idx) => {
          slot.allyTeamId = (offset + idx) % 2;
        });
      }
    }
  } else if (custom.isFfa && patch.allyTeams !== undefined) {
    syncFfaAllyTeams(room);
  }

  if (patch.mapOptions !== undefined) {
    custom.mapOptions = validateOptionMap(patch.mapOptions, 'mapOptions');
  }

  setPresetName(custom, patch.presetName);

  if (patch.mutators !== undefined) {
    if (patch.mutators === null || patch.mutators.length === 0) {
      delete custom.mutators;
    } else {
      custom.mutators = patch.mutators.map((m) => ({ ...m }));
    }
  }

  if (patch.enabledCustomUnits !== undefined) {
    if (nextEnabledUnits && nextEnabledUnits.length > 0) {
      custom.enabledCustomUnits = nextEnabledUnits;
    } else {
      delete custom.enabledCustomUnits;
    }
  }

  if (patch.tierStart !== undefined || patch.enabledCustomUnits !== undefined) {
    if (nextTierStart) {
      custom.tierStart = nextTierStart;
    } else {
      delete custom.tierStart;
    }
  }

  reconcileHumanFactions(custom, room.slots);

  if (
    custom.tierStart &&
    (custom.tierStart.tier === 't3' || custom.tierStart.tier === 't4')
  ) {
    for (const slot of room.slots) {
      if (slot.startBranch === 'sea') {
        slot.startBranch = 'auto';
      }
    }
  }
}

export function setModOptions(
  room: CustomRoom,
  member: InternalMember,
  updates: Record<string, string | null>,
  replaceAll?: boolean,
  presetName?: string | null,
  config?: CustomConfigPatch,
): void {
  const custom = room.customLobby;
  if (!isPlainObject(updates)) {
    throw new RoomError(
      'INVALID_MOD_OPTION',
      'updates must be a plain object',
      400,
    );
  }

  const changedSiegePreset = custom.gameMode === 'siege' &&
    updates.siege_preset !== undefined && updates.siege_preset !== custom.modOptions.siege_preset;
  let next: Record<string, string> = replaceAll || changedSiegePreset
    ? {}
    : { ...custom.modOptions };

  applyOptionUpdates(next, updates);

  if (custom.gameMode === 'rtd') {
    applyRtdRules(next);
    if (!room.hasCustomTitle) custom.title = rtdTitle(next);
  } else if (custom.gameMode === 'glasswake') {
    applyGlasswakeRules(next);
  } else if (custom.gameMode === 'lasttoll') {
    applyLastTollRules(next);
  } else if (custom.gameMode === 'moba') {
    next.deathmode = 'neverend';
    next.moba_mode = '1';
  } else if (custom.gameMode === 'td') {
    if (replaceAll && !Object.hasOwn(updates, 'td_variant')) {
      next.td_variant = custom.modOptions.td_variant ?? 'coop';
    }
    if (!Object.hasOwn(updates, 'td_sabotage')) {
      next.td_sabotage = custom.modOptions.td_sabotage ?? '0';
    }
    if (updates.td_prep_seconds == null && next.td_variant !== custom.modOptions.td_variant) {
      next.td_prep_seconds = tdPrepSecondsDefault(next.td_variant);
    }
    applyTdRules(next, updates);
    if (!member.isHost && next.td_sabotage !== (custom.modOptions.td_sabotage ?? '0')) {
      throw new RoomError('FORBIDDEN', 'Only the host can change sabotage', 403);
    }
    if (next.td_variant === 'versus') {
      requireTdVersusBuiltInUnits(config?.enabledCustomUnits === undefined
        ? custom.enabledCustomUnits : config.enabledCustomUnits ?? undefined);
      validateTdVersusSeats(room.slots);
    }
  } else if (custom.gameMode === 'scav') {
    next = validateScavOptions(next);
  }

  if (Object.keys(next).length > MAX_MOD_OPTIONS_COUNT) {
    throw new RoomError(
      'TOO_MANY_MOD_OPTIONS',
      `Total modOptions exceed maximum of ${MAX_MOD_OPTIONS_COUNT}`,
      400,
    );
  }

  if (custom.gameMode === 'lasttoll') {
    const map = lastTollMap(next.lt_mission);
    if (custom.mapName !== map.name) {
      for (const player of room.members.values()) player.ready = false;
      custom.mapName = map.name;
      custom.mapFileName = map.fileName;
    }
  } else if (custom.gameMode === 'td') {
    const map = tdMapForLayout(next.td_layout);
    custom.mapName = map.name;
    custom.mapFileName = map.fileName;
    if (next.td_variant !== (custom.modOptions.td_variant ?? 'coop')) {
      custom.allyTeams = cloneTdLockedAllyTeams(next.td_variant === 'versus');
      if (!room.hasCustomTitle) {
        custom.title = next.td_variant === 'versus' ? 'Tower Defense (Versus)' : 'Tower Defense (Co-op)';
      }
    }
  }
  custom.modOptions = custom.gameMode === 'siege' ? normalizeSiegeOptions(next) : next;
  if (config) updateCustomConfig(room, config);
  else reconcileHumanFactions(custom, room.slots);
  setPresetName(custom, presetName);
}

export function applyPreset(room: CustomRoom, member: InternalMember, preset: PresetEdit): void {
  if (!isPlainObject(preset.updates) || Object.values(preset.updates).some(value => typeof value !== 'string') ||
      typeof preset.presetName !== 'string' || !preset.presetName.trim()) {
    throw new RoomError('INVALID_CUSTOM_CONFIG', 'Expected a preset name and string options');
  }
  if (preset.config !== undefined && !isPlainObject(preset.config)) {
    throw new RoomError('INVALID_CUSTOM_CONFIG', 'Expected a preset configuration object');
  }
  if (preset.config?.allyTeams !== undefined &&
      (!Array.isArray(preset.config.allyTeams) ||
        preset.config.allyTeams.length !== room.customLobby.allyTeams.length)) {
    throw new RoomError('INVALID_ALLY_TEAM_COUNT', 'The preset must have one start box per team');
  }
  setModOptions(room, member, preset.updates, true, preset.presetName, preset.config);
  if (preset.bots !== undefined) replaceCustomBots(room, preset.bots);
  // In FFA, replacing bots can resize the team list and regenerate start boxes.
  if (preset.config?.allyTeams && preset.config.allyTeams.length !== room.customLobby.allyTeams.length) {
    throw new RoomError('INVALID_ALLY_TEAM_COUNT', 'The preset roster needs a different number of start boxes');
  }
}

export function setAllyTeamCount(
  room: CustomRoom,
  count: number,
  startBoxes?: StartBoxRect[],
  startBoxPresetIndex?: number | null,
  startBoxesSetEncoded?: string | null,
): void {
  const custom = room.customLobby;
  if (custom.gameMode === 'siege') {
    throw new RoomError('SIEGE_LOCKED', 'Hell Raptors uses one allied team for defenders', 400);
  }
  if (custom.gameMode === 'rtd') {
    throw new RoomError('RTD_LOCKED', 'Reverse Tower Defense assigns teams automatically');
  }
  if (custom.gameMode === 'glasswake') {
    throw new RoomError('GLASSWAKE_LOCKED', 'Glasswake uses one ally team for defenders');
  }
  if (custom.gameMode === 'lasttoll') {
    throw new RoomError('LASTTOLL_LOCKED', 'Campaign commanders fight on the same side');
  }
  if (custom.gameMode === 'moba') {
    throw new RoomError(
      'MOBA_LOCKED',
      'MOBA mode is locked to 2 teams (Blue vs Red)',
      400,
    );
  }
  if (custom.gameMode === 'td') {
    throw new RoomError(
      'TD_LOCKED',
      'Tower Defense mode uses one ally team for defenders',
      400,
    );
  }

  if (custom.gameMode === 'scav') {
    throw new RoomError('SCAV_LOCKED', 'Scavenger Siege requires Defenders and Scavengers');
  }

  if (!Number.isInteger(count) || count < 2 || count > 16) {
    throw new RoomError(
      'INVALID_ALLY_TEAM_COUNT',
      'AllyTeam count must be an integer between 2 and 16',
      400,
    );
  }

  if (startBoxes !== undefined && !Array.isArray(startBoxes)) {
    throw new RoomError(
      'INVALID_START_BOX',
      'startBoxes must be an array of StartBoxRect objects',
      400,
    );
  }

  const nextAllyTeams: CustomAllyTeamConfig[] = [];
  for (let i = 0; i < count; i += 1) {
    const box =
      startBoxes && startBoxes[i] !== undefined
        ? normalizeStartBoxRect(startBoxes[i])
        : generateDefaultStartBox(i, count);
    nextAllyTeams.push({
      allyTeamId: i,
      name: custom.allyTeams[i]?.name ?? `Team ${i + 1}`,
      startBox: box,
    });
  }

  custom.allyTeams = nextAllyTeams;
  for (const slot of room.slots) {
    if (slot.mode !== 'spectator') {
      if (slot.allyTeamId === null || slot.allyTeamId < 0) {
        slot.allyTeamId = 0;
      } else if (slot.allyTeamId >= count) {
        slot.allyTeamId = slot.allyTeamId % count;
      }
    }
  }

  updateStartBoxSelection(custom, { startBoxPresetIndex, startBoxesSetEncoded });
}

function updateStartBoxSelection(custom: CustomLobbyConfig, patch: CustomConfigPatch): void {
  if (patch.startBoxPresetIndex !== undefined) {
    if (patch.startBoxPresetIndex === null) {
      custom.startBoxPresetIndex = null;
    } else if (
      typeof patch.startBoxPresetIndex === 'number' &&
      Number.isInteger(patch.startBoxPresetIndex) &&
      patch.startBoxPresetIndex >= 0
    ) {
      custom.startBoxPresetIndex = patch.startBoxPresetIndex;
    } else {
      throw new RoomError(
        'INVALID_CUSTOM_CONFIG',
        'startBoxPresetIndex must be null or a non-negative integer',
        400,
      );
    }
  }

  if (custom.gameMode !== 'scav' && patch.startBoxesSetEncoded !== undefined) {
    if (
      patch.startBoxesSetEncoded === null ||
      (typeof patch.startBoxesSetEncoded === 'string' && !patch.startBoxesSetEncoded.trim())
    ) {
      delete custom.startBoxesSetEncoded;
    } else if (
      typeof patch.startBoxesSetEncoded === 'string' &&
      !TDF_VALUE_FORBIDDEN_RE.test(patch.startBoxesSetEncoded)
    ) {
      custom.startBoxesSetEncoded = patch.startBoxesSetEncoded.trim();
    } else {
      throw new RoomError(
        'INVALID_CUSTOM_CONFIG',
        'startBoxesSetEncoded must be null or a valid string',
        400,
      );
    }
  }
}
