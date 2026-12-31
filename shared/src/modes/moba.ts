export type MobaLaneRole = 'top' | 'jungle' | 'mid' | 'bot' | 'support';
export const MOBA_MAP_NAME = 'Rifted_V2';
export const MOBA_MAP_FILE_NAME = 'rifted_v2.sd7';
export const MOBA_MODE_PACK_ID = 'moba-rift';
export const MOBA_MAX_PLAYERS_PER_SIDE = 5;
export const MOBA_DEFAULT_MOD_OPTIONS = {
  deathmode: 'neverend',
  moba_mode: '1',
  startmetal: '500',
  startenergy: '1500',
  moba_wave_interval: '30',
  moba_respawn_scale: '1.0',
  moba_tower_scale: '1.0',
  moba_buff_duration: '120',
  moba_commander_mode: 'standard',
  moba_inhib_respawn: '300',
  moba_turret_plating: '1',
  moba_passive_metal: '2',
} as const;

// Preserve the lobby’s existing display and reset comparisons for missing
// settings. New rooms use the lower economy values above.
export const MOBA_SETTING_FALLBACKS = {
  ...MOBA_DEFAULT_MOD_OPTIONS,
  startmetal: '1000',
  moba_passive_metal: '4',
} as const;
