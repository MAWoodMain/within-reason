import {
  type CustomAllyTeamConfig,
  type CustomLobbyConfig,
  type SlotAssignment,
  parseTdCsvList,
  tdMapForLayout,
  tdPrepSecondsDefault,
  TD_BUILTIN_TOWERS,
  TD_DEFAULT_MOD_OPTIONS,
  TD_VERSUS_LOCKED_OPTIONS,
  TD_VERSUS_MAX_PLAYERS,
  TD_VERSUS_MIN_PLAYERS,
  TD_DIFFICULTIES,
  TD_WAVE_PRESETS,
} from '@within-reason/shared';
import { RoomError, type CustomConfigPatch } from './roomModel.js';
import type { ModePhase } from './scenarioRules.js';

const TD_LOCKED_ALLY_TEAMS: readonly CustomAllyTeamConfig[] = [
  {
    allyTeamId: 0,
    name: 'Defenders (Co-op)',
    startBox: { left: 0.2, top: 0.2, right: 0.8, bottom: 0.8 },
  },
];

export function isTdVersus(lobby: CustomLobbyConfig): boolean {
  return lobby.gameMode === 'td' && lobby.modOptions.td_variant === 'versus';
}

export function applyTdRules(
  options: Record<string, string>,
  explicit: Readonly<Record<string, string | null>>,
  phase: ModePhase,
): Record<string, string> {
  if (phase === 'create') {
    options.td_prep_seconds = explicit.td_prep_seconds ?? tdPrepSecondsDefault(options.td_variant);
  }
  for (const key of Object.keys(options)) {
    if (key !== key.toLowerCase() && /^(td_|deathmode$|globallos$)/i.test(key)) {
      throw new RoomError('TD_LOCKED', `Use lowercase for ${key}`, 400);
    }
  }
  if (options.td_variant !== undefined && options.td_variant !== 'coop' && options.td_variant !== 'versus') {
    throw new RoomError('TD_LOCKED', 'Tower Defense variant must be Co-op or Versus', 400);
  }
  options.td_variant ??= 'coop';
  // Match the engine's catalog fallbacks before broadcasting or archiving the settings.
  if (options.td_difficulty !== undefined && !TD_DIFFICULTIES.some(({ id }) => id === options.td_difficulty)) {
    options.td_difficulty = TD_DEFAULT_MOD_OPTIONS.td_difficulty;
  }
  if (options.td_wave_preset !== undefined && !TD_WAVE_PRESETS.some(({ id }) => id === options.td_wave_preset)) {
    options.td_wave_preset = TD_DEFAULT_MOD_OPTIONS.td_wave_preset;
  }
  if (options.td_tower_evolutions !== undefined && !['0', '1'].includes(options.td_tower_evolutions)) {
    throw new RoomError('INVALID_MOD_OPTION', 'Tower evolutions must be on (1) or off (0)', 400);
  }
  if (options.td_variant === 'versus' || !['observe', 'manual', 'adaptive'].includes(options.td_director)) {
    options.td_director = 'off';
  }
  options.td_sabotage = options.td_variant === 'versus' && options.td_sabotage === '1' ? '1' : '0';
  options.deathmode = 'neverend';
  options.td_mode = '1';
  options.globallos = '1';
  delete options.td_team_lanes;

  if (options.td_variant === 'versus') {
    for (const [key, value] of Object.entries(TD_VERSUS_LOCKED_OPTIONS)) {
      if (explicit[key] != null && explicit[key] !== value) {
        throw new RoomError('TD_LOCKED', `Tower Defense Versus requires ${value} for ${key}`, 400);
      }
      options[key] = value;
    }
    const builtinTowerIds = TD_BUILTIN_TOWERS.map((tower) => tower.id);
    if (parseTdCsvList(options.td_enabled_towers, builtinTowerIds).some((id) => !builtinTowerIds.includes(id)) ||
        Object.keys(options).some((key) => /^tweak(?:defs|units)/i.test(key))) {
      throw new RoomError('TD_LOCKED', 'Tower Defense Versus uses built-in units and unit settings', 400);
    }
  } else if (options.td_layout === 'versus') {
    if (explicit.td_layout === 'versus') {
      throw new RoomError('TD_LOCKED', 'Versus Lanes requires the Versus variant', 400);
    }
    options.td_layout = TD_DEFAULT_MOD_OPTIONS.td_layout;
  }
  return options;
}

export function requireTdVersusBuiltInUnits(unitIds: readonly string[] | undefined): void {
  if (unitIds?.length) {
    throw new RoomError('TD_LOCKED', 'Disable custom units to play Tower Defense Versus', 400);
  }
}

export function validateTdVersusSeats(slots: readonly SlotAssignment[], launching = false): void {
  const humans = slots.filter((slot) => slot.mode === 'human' && slot.claimedByMemberId !== null);
  if (humans.length > TD_VERSUS_MAX_PLAYERS || (launching && humans.length < TD_VERSUS_MIN_PLAYERS)) {
    throw new RoomError('TD_VERSUS_PLAYER_COUNT', `Tower Defense Versus requires ${TD_VERSUS_MIN_PLAYERS}–${TD_VERSUS_MAX_PLAYERS} active players`, 400);
  }
  if (slots.some((slot) => slot.mode === 'ai' || (slot.mode === 'human' && (slot.handicap ?? 0) !== 0))) {
    throw new RoomError('TD_LOCKED', 'Tower Defense Versus requires human defenders with zero resource bonus', 400);
  }
}

export function cloneTdLockedAllyTeams(versus = false): CustomAllyTeamConfig[] {
  return TD_LOCKED_ALLY_TEAMS.map((at) => ({
    allyTeamId: at.allyTeamId,
    name: versus ? 'Versus Defenders' : at.name,
    startBox: { ...at.startBox },
  }));
}

export function validateTdConfig(patch: CustomConfigPatch, options: Record<string, string>, phase: ModePhase): void {
  const tdMap = tdMapForLayout(options.td_layout);
  if (phase === 'create') {
    // Co-op accepts a generic create request and selects its own map.
    if (options.td_variant === 'versus' && (
      patch.mapName !== tdMap.name ||
      (patch.mapFileName !== undefined && patch.mapFileName !== tdMap.fileName) ||
      patch.isFfa === true
    )) {
      throw new RoomError('TD_LOCKED', `Tower Defense Versus requires ${tdMap.name} with allied defenders`);
    }
    return;
  }
  if (patch.tierStart !== undefined && patch.tierStart !== null) {
    throw new RoomError(
      'TD_LOCKED',
      'Tier Start is not supported in Tower Defense mode',
      400,
    );
  }
  if (
    patch.mapName !== undefined &&
    (typeof patch.mapName !== 'string' ||
      patch.mapName.trim() !== tdMap.name)
  ) {
    throw new RoomError(
      'TD_LOCKED',
      `Tower Defense mode is locked to map ${tdMap.name}`,
      400,
    );
  }
  if (
    patch.mapFileName !== undefined &&
    (typeof patch.mapFileName !== 'string' || patch.mapFileName.trim() !== tdMap.fileName)
  ) {
    throw new RoomError(
      'TD_LOCKED',
      `Tower Defense mode is locked to map file ${tdMap.fileName}`,
      400,
    );
  }
  if (patch.isFfa === true) {
    throw new RoomError(
      'TD_LOCKED',
      'Tower Defense mode cannot be switched to FFA',
      400,
    );
  }
  if (
    patch.allyTeams !== undefined &&
    (!Array.isArray(patch.allyTeams) || patch.allyTeams.length !== 1)
  ) {
    throw new RoomError(
      'TD_LOCKED',
      'Tower Defense mode uses one ally team for defenders',
      400,
    );
  }
}

export function prepareTdUpdates(
  next: Record<string, string>,
  updates: Record<string, string | null>,
  previous: Record<string, string>,
  replaceAll = false,
): void {
  if (replaceAll && !Object.hasOwn(updates, 'td_variant')) next.td_variant = previous.td_variant ?? 'coop';
  if (!Object.hasOwn(updates, 'td_director')) next.td_director = previous.td_director ?? 'off';
  if (!Object.hasOwn(updates, 'td_sabotage')) next.td_sabotage = previous.td_sabotage ?? '0';
  if (updates.td_prep_seconds == null && next.td_variant !== previous.td_variant) {
    next.td_prep_seconds = tdPrepSecondsDefault(next.td_variant);
  }
}
