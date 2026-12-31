import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CUSTOM_GAME_MODES,
  GAME_MODES,
  HOSTABLE_GAME_MODES,
  isHostableGameMode,
  LAST_TOLL_COMMANDER_ID,
  TIER_START_LOCKED_MODES,
  isCustomGameMode,
  isUnitEnabledForMode,
  supportsExtraFactions,
} from '@within-reason/shared';
import { MODE_PACK_IDS, modeForPack } from '../src/mutators/modePacks.js';

describe('shared game mode definitions', () => {
  it('maps each bundled mode pack to exactly one game mode', () => {
    const mutators = fileURLToPath(new URL('../../mutators/', import.meta.url));
    const bundled: string[] = [];
    for (const folder of readdirSync(mutators)) {
      const path = join(mutators, folder, 'pack.json');
      if (!existsSync(path)) continue;
      const manifest = JSON.parse(readFileSync(path, 'utf8'));
      if (manifest.kind === 'mode') bundled.push(manifest.id);
    }

    expect(Object.values(MODE_PACK_IDS).filter(Boolean).sort()).toEqual(bundled.sort());
    expect(MODE_PACK_IDS.standard).toBeNull();
    for (const mode of CUSTOM_GAME_MODES) {
      const id = MODE_PACK_IDS[mode];
      if (id) expect(modeForPack(id)).toBe(mode);
    }
    expect(modeForPack()).toBeUndefined();
    expect(modeForPack('unregistered-pack')).toBeUndefined();
    expect(isCustomGameMode('resume')).toBe(false);
    expect(isCustomGameMode('constructor')).toBe(false);
  });

  it('keeps retired modes readable while restricting hosting to the active list', () => {
    expect(isCustomGameMode('rtd')).toBe(true);
    expect(HOSTABLE_GAME_MODES).toEqual(CUSTOM_GAME_MODES.filter(mode => mode !== 'rtd'));
    expect(CUSTOM_GAME_MODES.filter(isHostableGameMode)).toEqual(HOSTABLE_GAME_MODES);
    expect(isHostableGameMode('constructor')).toBe(false);
    expect(isHostableGameMode(null)).toBe(false);
  });

  it('keeps lobby permissions independent of unit manifests', () => {
    expect(CUSTOM_GAME_MODES.filter(mode => GAME_MODES[mode].allowsAi)).toEqual(['standard', 'moba', 'armsrace']);
    expect(CUSTOM_GAME_MODES.filter(mode => !TIER_START_LOCKED_MODES[mode])).toEqual(['standard', 'scav']);
    expect(CUSTOM_GAME_MODES.filter(supportsExtraFactions)).toEqual([
      'standard', 'scav', 'glasswake', 'siege', 'lasttoll',
    ]);
  });

  it('filters standalone units and registered commanders for every mode', () => {
    const modes = [...CUSTOM_GAME_MODES];
    const eligible = (id: string) => CUSTOM_GAME_MODES.filter(mode => isUnitEnabledForMode({ id, modes }, mode));
    expect(eligible('zzz_example')).toEqual(['standard', 'moba', 'td', 'scav']);
    expect(eligible('zzz_column_marshal')).toEqual(['standard', 'moba', 'td', 'scav', 'glasswake', 'siege']);
    expect(eligible(LAST_TOLL_COMMANDER_ID)).toEqual(CUSTOM_GAME_MODES.filter(mode => mode !== 'rtd' && mode !== 'armsrace'));
    expect(CUSTOM_GAME_MODES.filter(mode => isUnitEnabledForMode({}, mode))).toEqual(['standard', 'scav']);
    expect(CUSTOM_GAME_MODES.filter(mode =>
      isUnitEnabledForMode({ id: LAST_TOLL_COMMANDER_ID, modes: ['internal'] }, mode),
    )).toEqual([]);
  });
});
