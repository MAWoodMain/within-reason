import fs from 'node:fs';
import path from 'node:path';
import { runHeadlessTdMatch, scanInfologErrors } from './match.mjs';
import { scriptsDir, TD_VERSUS_MAX_UNITS } from './runtime.mjs';
import { versusOverlay } from './versusOverlay.mjs';

export async function runVersusScenario(env, count, loadTest = false) {
  const id = loadTest ? 'td-versus-load' : `td-versus-${count}`;
  const result = await runHeadlessTdMatch({
    scenarioId: id,
    label: loadTest ? `Wave 46 with ${count} defenders` : `${count} independent defenders, ${count === 2 ? 'default settings' : 'sabotage enabled'}`,
    observerFileName: 'zzz_verify_td_versus.lua',
    observerLua: fs.readFileSync(path.join(scriptsDir, 'verify-td-versus.lua'), 'utf8'),
    extraZipEntries: versusOverlay(count, loadTest),
    modOptions: {
      td_layout: 'versus', td_variant: 'versus', td_wave_preset: 'endless',
      td_prep_mode: 'timed', td_lives: '4', td_start_metal: '2000',
      td_creep_team: String(count),
      maxunits: TD_VERSUS_MAX_UNITS,
      ...(loadTest ? { td_lives: '10000', td_verify_load: '1' } : {}),
      ...(count === 3 ? { td_tower_evolutions: '0' } : {}),
      td_team_lanes: Array.from({ length: count }, (_, i) => `${i}:${i + 1}`).join(','),
      ...(count === 2 ? {} : { td_sabotage: '1' }),
    },
    timeoutMs: loadTest ? 600000 : 60000,
    env,
  });
  const errors = scanInfologErrors(result.infolog);
  const status = result.infolog.match(/TDV_VERSUS .*/)?.[0];
  console.log('  ' + (status ?? result.spawnError ?? 'Observer did not finish'));
  if (errors.length) console.error(errors.slice(0, 5));
  const ok = !result.timedOut && !errors.length && !!status?.startsWith('TDV_VERSUS PASS');
  return { id, ok, elapsedSec: result.elapsedSec };
}
