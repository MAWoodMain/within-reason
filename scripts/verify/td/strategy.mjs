import { runHeadlessTdMatch, scanInfologErrors } from './match.mjs';
import { repoRoot, PIER_MAP, SKYFAIR_OPTIONS } from './runtime.mjs';

export async function runStrategy(env, opts) {
  const { experiment } = await import('../../td-experiment.mjs');
  const sky = opts.strategy.startsWith('sky');
  if (!['standard_30','endless'].includes(opts.preset) || !['normal','hard','insane'].includes(opts.difficulty))
    throw Error('Invalid trial preset or difficulty');
  if (!sky && (opts.preset !== 'endless' || opts.difficulty !== 'normal') && !['base','current'].includes(opts.variant))
    throw Error('Classic tuning trials require Normal Endless');
  const id = 'td-strategy-' + opts.strategy + '-' + opts.variant;
  const result = await runHeadlessTdMatch({
    scenarioId: id, label: id, observerFileName: 'zzz_verify_td_strategy.lua',
    ...experiment(repoRoot, opts),
    modOptions: {
      ...(sky ? SKYFAIR_OPTIONS : { td_layout: 'serpentine', td_creep_pack: 'builtin' }),
      td_wave_preset: opts.preset, td_difficulty: opts.difficulty, td_start_metal: '600',
      ...(opts.allPacks ? {td_creep_pack: 'all'} : {}),
      td_lives: '20', td_prep_mode: 'timed', td_prep_seconds: '20',
    },
    timeoutMs: 1200000, env: { ...env, mapName: sky ? PIER_MAP.name : env.mapName },
  });
  const errors = scanInfologErrors(result.infolog);
  for (const line of result.infolog.split('\n')) if (line.includes('TRIAL_')) console.log(line);
  if (errors.length) console.error(errors.slice(0, 5));
  if (result.timedOut) console.error('Inconclusive: timeout');
  const ok = !result.timedOut && !errors.length && result.infolog.includes('TRIAL_DONE ');
  return { id, ok, elapsedSec: result.elapsedSec };
}
