import { type CustomGameMode, GLASSWAKE_MODE_PACK_ID, LAST_TOLL_MODE_PACK_ID, RTD_MODE_PACK_ID, SCAV_MODE_PACK_ID, SIEGE_MODE_PACK_ID, TD_MODE_PACK_ID } from '@within-reason/shared';
import { MOBA_MODE_PACK_ID } from '../rooms/roomManager.js';

export const MODE_PACK_IDS: Record<CustomGameMode, string | null> = {
  standard: null,
  moba: MOBA_MODE_PACK_ID,
  td: TD_MODE_PACK_ID,
  rtd: RTD_MODE_PACK_ID,
  scav: SCAV_MODE_PACK_ID,
  siege: SIEGE_MODE_PACK_ID,
  glasswake: GLASSWAKE_MODE_PACK_ID,
  lasttoll: LAST_TOLL_MODE_PACK_ID,
};
