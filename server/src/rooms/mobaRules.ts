import { type CustomAllyTeamConfig, MOBA_MAP_NAME, MOBA_MAP_FILE_NAME } from '@within-reason/shared';
import { RoomError } from './roomModel.js';
import { type CustomConfigPatch } from './lobbyEdits.js';

export const MOBA_BLUE_HOST_COLOR: readonly [number, number, number] = [
  0.18, 0.56, 0.98,
];
const MOBA_LOCKED_ALLY_TEAMS: readonly CustomAllyTeamConfig[] = [
  {
    allyTeamId: 0,
    name: 'Blue Side',
    startBox: { left: 0, top: 0.75, right: 0.25, bottom: 1 },
  },
  {
    allyTeamId: 1,
    name: 'Red Side',
    startBox: { left: 0.75, top: 0, right: 1, bottom: 0.25 },
  },
];
export function cloneMobaLockedAllyTeams(): CustomAllyTeamConfig[] {
  return MOBA_LOCKED_ALLY_TEAMS.map((at) => ({
    allyTeamId: at.allyTeamId,
    name: at.name,
    startBox: { ...at.startBox },
  }));
}

export function validateMobaPatch(patch: CustomConfigPatch): void {
  if (patch.tierStart !== undefined && patch.tierStart !== null) {
    throw new RoomError(
      'MOBA_LOCKED',
      'Tier Start is not supported in MOBA mode',
      400,
    );
  }
  if (
    patch.mapName !== undefined &&
    (typeof patch.mapName !== 'string' ||
      patch.mapName.trim() !== MOBA_MAP_NAME)
  ) {
    throw new RoomError(
      'MOBA_LOCKED',
      `MOBA mode is locked to map ${MOBA_MAP_NAME}`,
      400,
    );
  }
  if (
    patch.mapFileName !== undefined &&
    typeof patch.mapFileName === 'string' &&
    patch.mapFileName.trim() !== '' &&
    patch.mapFileName.trim() !== MOBA_MAP_FILE_NAME
  ) {
    throw new RoomError(
      'MOBA_LOCKED',
      `MOBA mode is locked to map file ${MOBA_MAP_FILE_NAME}`,
      400,
    );
  }
  if (patch.isFfa === true) {
    throw new RoomError(
      'MOBA_LOCKED',
      'MOBA mode cannot be switched to FFA',
      400,
    );
  }
  if (
    patch.allyTeams !== undefined &&
    (!Array.isArray(patch.allyTeams) || patch.allyTeams.length !== 2)
  ) {
    throw new RoomError(
      'MOBA_LOCKED',
      'MOBA mode is locked to 2 teams (Blue vs Red)',
      400,
    );
  }
}
