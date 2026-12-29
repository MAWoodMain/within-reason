export function parseScenarios(argv, maxPlayers) {
  let keepSandbox = false;
  let requireEngine = false;
  let listScenarios = false;
  let maxWaves = 50;
  let maxFrames = 95_000;
  const trial = { strategy: 'mixed', variant: 'base', limit: 45, policy: 'none', preset: 'endless', difficulty: 'normal' };
  const rawFilters = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: npm run verify:td -- [scenario ...] [options]',
          '',
          'Scenarios:',
          '  td-strategy        Opt-in controlled trial (see docs/TD_BALANCE_PLAN.md)',
          '  td-versus-load     Stress one late Endless wave at full Versus capacity',
          '  td-versus          Two to sixteen isolated lanes, elimination and sabotage [alias: versus]',
          '  td-evolutions      Evolve, fire and sell all 21 tower models [alias: evolutions]',
          '  td-mechanics        Core TD mechanics in real spring-headless [alias: mechanics]',
          '  td-balance-endless  Smart bot endless survival balance playtest [alias: balance, endless]',
          '  td-skyfair         Whaletail Pier and both Skyfair openings [alias: skyfair]',
          '  td-ui-audit         Exhaustive real BYAR .sdp widget & audio audit [alias: ui, audit]',
          '',
          'Options:',
          '  --strategy <name>   entrance, late, central, spread, heavy, mixed, sale or sky',
          '  --variant <name>    Isolated strategy experiment (default: base)',
          '  --preset <name>     endless (default) or standard_30 for td-strategy',
          '  --difficulty <name> normal (default), hard or insane for td-strategy',
          '  --all-packs         Include Classic creeps in a Skyfair strategy trial',
          '  --policy <name>     Ability policy for Classic trials (none, fixed, ready)',
          '  --replay <path>     Approximate TD orders from a local Recoil v5 demo',
          '  --max-waves <N>     Safety wave cap for endless balance run (default: 50)',
          '  --max-frames <N>    Safety frame cap for endless balance run (default: 95000)',
          '  --list-scenarios    Print selected scenario IDs without launching the engine',
          '  --keep-sandbox      Keep .test-sandbox/td-verify/<run> dirs after run',
          '  --require-engine    Exit 1 instead of 0 when local BAR is not installed',
        ].join('\n'),
      );
      return;
    }
    if (arg === '--keep-sandbox') {
      keepSandbox = true;
      continue;
    }
    if (arg === '--require-engine') {
      requireEngine = true;
      continue;
    }
    if (arg === '--list-scenarios') {
      listScenarios = true;
      continue;
    }
    if (arg === '--all-packs') {
      trial.allPacks = true;
      continue;
    }
    if (['--strategy', '--variant', '--replay', '--policy', '--preset', '--difficulty'].includes(arg)) {
      if (!argv[i+1] || argv[i+1].startsWith('-')) throw Error('Missing value for ' + arg);
      trial[arg.slice(2)] = argv[++i];
      continue;
    }
    if (arg === '--max-waves') {
      trial.limit = Number(argv[i + 1]);
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n >= 10) maxWaves = Math.floor(n);
      continue;
    }
    if (arg === '--max-frames') {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n >= 3000) maxFrames = Math.floor(n);
      continue;
    }
    if (arg && !arg.startsWith('-')) {
      rawFilters.push(arg.trim().toLowerCase());
    }
  }

  const aliasMap = {
    skyfair: 'td-skyfair',
    'skyfair-mortar': 'td-skyfair-mortar',
    'skyfair-press': 'td-skyfair-press',
    'skyfair-splits': 'td-skyfair-splits',
    'skyfair-no-aa': 'td-skyfair-no-aa',
    'skyfair-30': 'td-skyfair-standard30',
    'skyfair-standard30': 'td-skyfair-standard30',
    'skyfair-endless': 'td-skyfair-endless',
    'skyfair-all': 'td-skyfair-all',
    versus: 'td-versus',
    mechanics: 'td-mechanics',
    evolutions: 'td-evolutions',
    balance: 'td-balance-endless',
    endless: 'td-balance-endless',
    ui: 'td-ui-audit',
    audit: 'td-ui-audit',
  };

  const skyfairCoreIds = [
    'td-skyfair-mortar',
    'td-skyfair-press',
    'td-skyfair-splits',
    'td-skyfair-no-aa',
  ];
  const versusIds = Array.from({ length: maxPlayers - 1 }, (_, i) => `td-versus-${i + 2}`);
  const groupExpansions = {
    'td-versus': versusIds,
    'td-skyfair': skyfairCoreIds,
    'td-skyfair-all': [
      ...skyfairCoreIds,
      'td-skyfair-standard30',
      'td-skyfair-endless',
    ],
  };
  const individualIds = new Set([
    'td-strategy',
    'td-evolutions',
    'td-versus-load',
    ...versusIds,
    'td-mechanics',
    'td-balance-endless',
    'td-ui-audit',
    ...skyfairCoreIds,
    'td-skyfair-standard30',
    'td-skyfair-endless',
  ]);
  const defaultIds = ['td-mechanics', 'td-balance-endless', 'td-ui-audit', ...skyfairCoreIds, ...versusIds];

  let selected = defaultIds;
  if (rawFilters.length > 0) {
    const expanded = [];
    for (const raw of rawFilters) {
      const mapped = aliasMap[raw] ?? raw;
      if (groupExpansions[mapped]) {
        expanded.push(...groupExpansions[mapped]);
      } else if (individualIds.has(mapped)) {
        expanded.push(mapped);
      }
    }
    selected = [...new Set(expanded)];
    if (selected.length === 0) {
      throw new Error(`No matching scenarios for: ${rawFilters.join(', ')}`);
    }
  }

  if (trial.allPacks && !trial.strategy.startsWith('sky')) throw Error('--all-packs requires a Skyfair strategy');
  if (listScenarios) {
    for (const id of selected) {
      console.log(id);
    }
    return;
  }

  return { selected, versusIds, keepSandbox, requireEngine, maxWaves, maxFrames, trial };
}
