const stock = ['armada', 'cortex', 'legion'];
export const factions = ['dust', 'order', ...stock];
export const challengers = ['pelagic', 'union'];

// Preserve campaign order and the five original opponents in challenger sweeps.
// Explicit --away allows the two challengers to face each other.
export function campaignPairs(home, away) {
  const matrix = challengers.includes(home)
    ? [...factions, ...challengers.filter(side => side !== home && side === away)].map(right => [home, right])
    : factions.flatMap(left => stock.slice(stock.indexOf(left) + 1).map(right => [left, right]));
  return matrix.filter(([left, right]) => (!home || home === left) && (!away || away === right));
}

// Both recorded sequences start from the Cortex vehicle plant on Comet.
export function validateOpening(opening, { away, comet, late, flank }) {
  if (opening === undefined) return;
  if (!['scouts', 'raiders'].includes(opening) || away !== 'cortex' || !comet || late || flank) {
    throw new Error('Use --opening=scouts or --opening=raiders with Comet and Cortex away, without late or flank.');
  }
}

export function validateCalibration({ home, away, flea, args }) {
  const calibrated = args.includes('--calibrated');
  const oneTechnical = args.includes('--one-technical');
  if (calibrated && (!flea || home !== 'cortex' || !['armada', 'dust', 'cortex'].includes(away) ||
      args.includes('--no-tower') || args.includes('--adaptive'))) {
    throw new Error('Calibrated openings require Cortex defending against Armada, Cortex or Dust on Ravaged Remake.');
  }
  if (oneTechnical && (!calibrated || away !== 'dust')) {
    throw new Error('Use --one-technical with --flea --calibrated and Dust attacking.');
  }
  if (args.includes('--routes') && !calibrated) throw new Error('Expansion routes require --calibrated.');
  if (args.includes('--outer') && (!args.includes('--routes') || away !== 'dust' || args.includes('--peace'))) {
    throw new Error('Outer attack requires --routes with Dust attacking and combat enabled.');
  }
  if (args.includes('--shared-centre') && (!args.includes('--routes') || away !== 'dust' ||
      oneTechnical || args.includes('--outer') || args.includes('--peace'))) {
    throw new Error('Shared centre requires two attacking Technicals with --routes and no --outer.');
  }
  return { calibrated, oneTechnical };
}

// Separate the Death Valley harness from the older Ravaged balance matrices.
export function valleyScenario(home, away, args) {
  if (!args.includes('--death-valley')) return false;
  if (!['cortex','dust'].includes(home) || !['armada','dust'].includes(away) || home === away ||
      args.some(a => !['--normal-campaign','--flea','--death-valley','--reverse','--screen',
        '--shared-centre','--peace','--adaptive'].includes(a) && !/^--seed=\d+$/.test(a)) ||
      !args.includes('--flea') || (args.includes('--peace') && args.includes('--screen'))) {
    throw Error('Death Valley needs Cortex or Dust defending, Armada or Dust attacking, and a valid Flea policy.');
  }
  return true;
}
