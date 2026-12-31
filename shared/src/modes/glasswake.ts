export const GLASSWAKE_MODE_PACK_ID = 'glasswake';
export const GLASSWAKE_DIFFICULTIES = ['calm', 'surge', 'tempest'] as const;
export const GLASSWAKE_WAVES = ['6', '10', '14'] as const;
export const GLASSWAKE_MAX_PLAYERS = 8;
export const GLASSWAKE_DEFAULT_MOD_OPTIONS = Object.freeze({
  gw_difficulty: 'surge',
  gw_waves: '10',
} satisfies Record<string, string>);
