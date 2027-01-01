import { valleyScenario } from './simulation/matchups.mjs';
import { valleyMatrix } from './simulation/death-valley.mjs';
import { valleyPairs } from './simulation/valley-pairs.mjs';
import { routePairs } from './simulation/route-pairs.mjs';
import { readPadl } from './simulation/read-padl.mjs';
// node --test scripts/simulate-normal.test.mjs
import { counterDatabase } from './simulation/counter-db.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readArena, simulate } from './simulate-normal.mjs';
import { crossing, routeEvidence } from './simulation/ravaged-routes.mjs';
import { calibrationRows } from './simulation/calibration.mjs';
import { campaignPairs, validateCalibration, validateOpening } from './simulation/matchups.mjs';

const names = ['order', 'dust', 'armada', 'cortex', 'legion'];
const formations = 'wheel foot line brawler husher flame escort armor armor_mix shock augur platoon assault lance tank_hunter heavy_mix';
function fixture(leftA, leftB, challenger) {
  const lines = [];
  for (const [i, a] of (challenger ? [challenger] : names).entries()) {
    for (const b of challenger ? names : names.slice(i + 1)) {
      for (const comp of formations.split(' ')) {
        for (const dir of [1, -1]) {
          lines.push('[time] WR_FACTIONS arena ' +
            `a=${a} b=${b} comp=${comp} budget=200 gap=230 dir=${dir} costA=200 costB=200 ` +
            `leftA=${leftA} leftB=${leftB} seed=1 time=10`);
        }
      }
    }
  }
  return [...lines, ...lines.map(line => line.replace('gap=230', 'gap=850'))];
}

test('Pelagic sweeps require all five opponents and reject mixed matrices', () => {
  const lines = fixture(0.5, 0.5, 'pelagic');
  const result = simulate(readArena(lines.join('\n')), 5000, 123);
  assert.equal(result.engineLanes, 320);
  for (const opponent of names) {
    const pair = result.pairs['pelagic/' + opponent];
    assert.equal(pair.games, 1000);
    assert.equal(pair.scorePctA, 50);
    assert.throws(() => readArena(lines.filter(line => !line.includes('b=' + opponent)).join('\n')), /pairing/);
  }
  assert.throws(() => readArena([...lines, ...fixture(0, 0)].join('\n')), /pairing/);
});

test('incomplete, duplicate and malformed measurements abort instead of skewing the sample', () => {
  const lines = fixture(0, 0);
  assert.throws(() => readArena(['Arena pack v1', 'Arena pack v2', ...lines].join('\n')), /Mixed arena packs/);
  assert.throws(() => readArena(['WR_FACTIONS FAIL ground', ...lines].join('\n')), /Failed engine/);
  assert.throws(() => readArena(lines.slice(1).join('\n')), /mirror/);
  assert.throws(() => readArena(lines.slice(2).join('\n')), /composition/);
  assert.throws(() => readArena(lines.filter(line => !line.includes('a=order b=dust')).join('\n')), /pair/);
  assert.throws(() => readArena(lines.join('\n').replaceAll('gap=850', 'gap=235')), /range/);
  assert.throws(() => readArena(lines.join('\n').replace('costA=200 costB=200', 'costA=199 costB=201')), /costs/);
  assert.throws(() => readArena([...lines, lines[0]].join('\n')), /Duplicate/);
  assert.throws(() => readArena(lines.join('\n').replace('leftB=0', 'leftB=15')), /Invalid/);
  assert.throws(() => readArena(lines.join('\n').replace('costA=200', 'costA=NaN')), /Invalid/);
});

test('symmetric measurements yield exactly symmetric outcomes with matched random shocks', () => {
  const input = fixture(0.5, 0.5);
  const arena = readArena(input.join('\n'));
  const report = simulate(arena, 10000, 123);
  assert.equal(report.engineLanes, 640);
  assert.equal(Object.keys(report.pairs).length, 10);
  for (const pair of Object.values(report.pairs)) {
    assert.equal(pair.games, 1000);
    assert.equal(pair.winsA + pair.winsB + pair.timeouts, pair.games);
    assert.equal(pair.scorePctA, 50);
    assert.equal(pair.raw.line.marginPct, 0);
    assert.equal(pair.splits.rush.games, 250);
    for (const cell of Object.values(pair.splits)) assert.equal(cell.winsA, cell.winsB);
  }
  assert.deepEqual(report, simulate(readArena(input.reverse().join('\n')), 10000, 123));
  assert.throws(() => simulate(arena, 101, 123), /divisible/);
});

test('a measured combat advantage follows the faction when the sides swap', () => {
  const run = (a, b) => simulate(readArena(fixture(a, b).join('\n')), 2000, 123).pairs['order/dust'];
  const strongA = run(0.8, 0);
  const strongB = run(0, 0.8);
  assert.equal(strongA.raw.line.marginPct, 80);
  assert.ok(strongA.winsA > strongA.winsB);
  assert.equal(strongA.winsA, strongB.winsB);
  assert.equal(strongA.winsB, strongB.winsA);
  assert.equal(strongA.timeouts, strongB.timeouts);
});

test('a positional advantage cancels out, and unfinished pushes never claim victory', () => {
  const lines = fixture(1, 0).map(line => line.includes('dir=-1')
    ? line.replace('leftA=1 leftB=0', 'leftA=0 leftB=1')
    : line);
  const run = log => simulate(readArena(log), 2000, 8).pairs['order/legion'];
  const result = run(lines.join('\n'));
  assert.equal(result.raw.armor.westPct, 100);
  assert.equal(result.raw.armor.eastPct, -100);
  assert.equal(result.scorePctA, 50);
  const timeout = run(lines.join('\n').replaceAll('time=10', 'time=1200'));
  assert.equal(timeout.timeouts, timeout.games);
  assert.equal(timeout.meanWaves, 0);
  assert.equal(timeout.scorePctA, 50);
});

test('Union-only runs require both directions of every matchup and exclude stock controls', () => {
  const lines = fixture(0.5, 0.5, 'union');
  assert.throws(() => readArena([...lines, ...fixture(0, 0, 'pelagic')].join('\n')), /pairing/);
  const report = simulate(readArena(lines.join('\n')), 10000, 123);
  assert.equal(report.engineLanes, 320);
  for (const name of names) assert.equal(report.pairs['union/' + name].games, 2000);
  assert.throws(() => readArena([...lines, ...fixture(0, 0)].join('\n')), /pairing/);
  assert.throws(() => readArena(lines.filter(line => !line.includes('b=order')).join('\n')), /pairing/);
  assert.throws(() => readArena(lines.slice(1).join('\n')), /mirror/);
});

test('campaign filters preserve stock controls and require explicit challenger pairings', () => {
  assert.deepEqual(campaignPairs(), [
    ['dust', 'armada'], ['dust', 'cortex'], ['dust', 'legion'],
    ['order', 'armada'], ['order', 'cortex'], ['order', 'legion'],
    ['armada', 'cortex'], ['armada', 'legion'], ['cortex', 'legion'],
  ]);
  assert.deepEqual(campaignPairs('cortex'), [['cortex', 'legion']]);
  assert.deepEqual(campaignPairs('dust', 'cortex'), [['dust', 'cortex']]);
  for (const challenger of ['union', 'pelagic']) {
    assert.deepEqual(campaignPairs(challenger).map(([, away]) => away),
      ['dust', 'order', 'armada', 'cortex', 'legion']);
    assert.deepEqual(campaignPairs(challenger, challenger), []);
  }
  assert.deepEqual(campaignPairs('union', 'pelagic'), [['union', 'pelagic']]);
});

test('replay openings only run with the observed faction, map and attack settings', () => {
  const options = { away: 'cortex', comet: true };
  for (const name of ['scouts', 'raiders']) {
    validateOpening(name, options);
    for (const change of [{ away: 'armada' }, { comet: false }, { late: true }, { flank: true }]) {
      assert.throws(() => validateOpening(name, { ...options, ...change }), /Cortex/);
    }
  }
  validateOpening(undefined, {});
  for (const invalid of ['', 'rush', 'false']) assert.throws(() => validateOpening(invalid, options), /Cortex/);
});

test('counter database preserves zero losses and rejects stale or duplicate evidence', () => {
  const lines = [
    '2026.09.03 Beyond All Reason test-1234-abcdef fixture',
    'Arena pack test.sdz',
    ...Array.from({ length: 8 }, (_, i) => 'WR_FACTIONS counter def id=u' + i + ' metal=50 work=100'),
    ...Array.from({ length: 144 }, (_, i) =>
      'WR_FACTIONS counter trial seed=1 basis=metalCost gap=' + (300 + i) +
      ' dir=1 flank=0 left=u0 right=u1 metalA=50 metalB=50 workA=100 workB=100 aliveA=1 aliveB=0 lostA=0 lostB=50 frames=30'),
    'WR_FACTIONS PASS counters',
  ];
  const log = lines.join('\n');
  const result = counterDatabase([log]);
  assert.equal(result.trials[0].lostA, 0);
  assert.equal(result.trials[0].result, 'left');
  assert.throws(() => counterDatabase([log, log]), /Duplicate/);
  assert.throws(() => counterDatabase([log, log.replace('test.sdz', 'changed.sdz')]), /Incompatible/);
  assert.throws(() => counterDatabase([log.replace('metalA=50', 'metalA=100')]), /budget/);
  assert.throws(() => counterDatabase([lines.slice(0, -1).join('\n')]), /Incomplete/);
});

test('PADL ignores exact repeats and rejects conflicting or unordered evidence', async () => {
  const header = { schema_version: '0.1', kind: 'MATCH', match_key: 'a', frame: 0, seq: 0, seat: null, fps: 30 };
  const event = { ...header, kind: 'EVENT', frame: 10, seq: 1, seat: 0 };
  const collect = async records => {
    const result = [];
    for await (const r of readPadl(records.map(x => JSON.stringify(x)))) result.push(r);
    return result;
  };
  assert.deepEqual(await collect([header, event, event]), [header, event]);
  await assert.rejects(collect([header, event, { ...event, seat: 1 }]), /Conflicting/);
  await assert.rejects(collect([header, event, { ...event, frame: 5, seq: 2 }]), /Unsorted/);
  await assert.rejects(collect([event]), /header/);
});

test('one Technical needs the calibrated Dust queue and the expansion opponent', () => {
  const trial = { home: 'cortex', away: 'dust', flea: true, args: ['--calibrated', '--one-technical'] };
  assert.deepEqual(validateCalibration(trial), { calibrated: true, oneTechnical: true });
  assert.equal(validateCalibration({ ...trial, away: 'cortex', args: ['--calibrated'] }).calibrated, true);
  for (const change of [{ away: 'cortex' }, { away: 'armada' }, { home: 'dust' }, { flea: false },
    { args: ['--one-technical'] }, { args: ['--calibrated', '--adaptive'] }]) {
    assert.throws(() => validateCalibration({ ...trial, ...change }));
  }
});

test('calibration keeps missing hits distinct from zero and checks both sides through six minutes', () => {
  const lines = [
    '1.2 Beyond All Reason test-123 fixture verify-flea.lua --normal-campaign cortex dust --flea --calibrated --one-technical --seed=17',
    'Campaign pack fixture.sdz',
  ];
  for (const team of [0, 1]) {
    lines.push(`WR_FACTIONS flea start team=${team} faction=${team ? 'dust' : 'cortex'} fps=20`);
    lines.push(`WR_FACTIONS flea unit team=${team} role=worker n=1 f=1610`);
    for (let t = 5; t <= 360; t += 5) {
      lines.push(`WR_FACTIONS flea economy team=${team} t=${t} live=3 income=8 wind=10`);
      lines.push(`WR_FACTIONS flea state team=${team} t=${t} mex=4 lost=1 workersLost=0`);
    }
  }
  lines.push('WR_FACTIONS flea hit team=1 f=2200', 'WR_FACTIONS PASS flea');
  const log = lines.join('\n');
  const [home, away] = calibrationRows([log]);
  const mirror = log.replace('cortex dust', 'cortex cortex').replace('faction=dust', 'faction=cortex').replace(' --one-technical', '');
  assert.equal(calibrationRows([mirror])[1].opening, 'mirror');
  assert.equal(home.hit, null);
  assert.equal(away.opening, 'one');
  assert.equal(away.hit, 110);
  assert.equal(away.worker, 80.5);
  assert.equal(away.live300, 3);
  const routed = log.replace('--calibrated', '--calibrated --routes --outer')
    .replace('WR_FACTIONS PASS flea', [
      'WR_FACTIONS flea attack-route team=1 unit=5 t=72 x=1120 z=1200',
      'WR_FACTIONS flea gate team=1 unit=5 t=90',
      'WR_FACTIONS flea retry team=1 reason=stalled t=120',
      'WR_FACTIONS PASS flea',
    ].join('\n'));
  const dust = calibrationRows([routed])[1];
  assert.equal(dust.stalled300, 1);
  assert.equal(dust.firstGate, 90);
  assert.equal(dust.approach, 'outer');
  const shared = routed.replace('--one-technical', '').replace('--outer', '--shared-centre')
    .replace('x=1120 z=1200', 'x=2960 z=2960')
    .replace('WR_FACTIONS PASS flea', 'WR_FACTIONS flea attack-route team=1 unit=6 t=84 x=2960 z=2960\nWR_FACTIONS PASS flea');
  const pair = calibrationRows([shared, shared.replace('--shared-centre', '').replace('unit=6 t=84 x=2960 z=2960', 'unit=6 t=84 x=2160 z=2160')]);
  assert.deepEqual(pair.filter(r => r.team).map(r => r.approach), ['shared-centre', 'standard']);
  assert.equal(pair[1].reached, 1);
  assert.throws(() => calibrationRows([shared.replace('unit=6 t=84 x=2960', 'unit=6 t=84 x=2160')]), /route telemetry/);
  assert.throws(() => calibrationRows([routed.replace('gate team=1 unit=5', 'gate team=1 unit=7')]), /route telemetry/);
  assert.throws(() => calibrationRows([routed, log]), /Mixed/);
  const short = lines.filter(l => !/ t=3(05|[1-6]\d) /.test(l)).join('\n')
    .replace('WR_FACTIONS PASS flea', '[f=6002] Error: Lua callin=GameOver "zzz_verify_factions.lua"]:309: early termination');
  assert.throws(() => calibrationRows([short]), /Incomplete/);
  const [early] = calibrationRows([short], { recoverGameOver: true });
  assert.equal(early.live300, 3);
  assert.equal(early.live360, null);
  assert.equal(early.recovered, 1);
  const boundary = short.replace(/\[f=6002\].*/, 'WR_FACTIONS flea end frame=6100\nWR_FACTIONS PASS flea');
  assert.equal(calibrationRows([boundary])[0].live300, 3);
  assert.throws(() => calibrationRows([boundary.replace('6100', '6101')]), /snapshots/);
  assert.throws(() => calibrationRows([log, log]), /Duplicate/);
  assert.throws(() => calibrationRows([log.replace('live=3', 'live=4')]), /snapshots/);
  assert.throws(() => calibrationRows([log.replace('PASS', 'FAIL')]), /Incomplete/);
  assert.throws(() => calibrationRows([log, log.replace('test-123', 'test-456')]), /Mixed/);
});

test('shared centre requires two attacking Technicals and persistent routes', () => {
  const options = { home: 'cortex', away: 'dust', flea: true };
  const args = ['--calibrated', '--routes', '--shared-centre'];
  validateCalibration({ ...options, args });
  for (const flag of ['--peace', '--one-technical', '--outer']) {
    assert.throws(() => validateCalibration({ ...options, args: [...args, flag] }));
  }
  assert.throws(() => validateCalibration({ ...options, args: args.filter(a => a !== '--routes') }));
  assert.throws(() => validateCalibration({ ...options, away: 'armada', args }));
});

test('outer approaches require a calibrated Dust attack with persistent routes', () => {
  const options = { home: 'cortex', away: 'dust', flea: true };
  const args = ['--calibrated', '--routes', '--outer'];
  validateCalibration({ ...options, args });
  for (const invalid of [['--routes'], ['--calibrated', '--outer'], [...args, '--peace']]) {
    assert.throws(() => validateCalibration({ ...options, args: invalid }));
  }
  assert.throws(() => validateCalibration({ ...options, away: 'armada', args }));
});

test('Ravaged midline uses spawn orientation and consecutive samples, once per mobile', async () => {
  const a = { x: 2900, z: 2100 };
  const b = { x: 2200, z: 3000 };
  assert.equal(crossing(a, b, a).lane, 'inner');
  assert.equal(crossing(b, a, b).lane, 'inner');
  assert.equal(crossing(b, a, a), null);
  assert.equal(crossing({ x: 1200, z: 1000 }, { x: 1000, z: 1200 }, a).lane, 'outer');
  const rows = [
    { kind: 'MATCH', seat: null, fps: 30, map: 'Ravaged Remake v1.2', dimensions: [5120, 5120] },
    { kind: 'PLAYER', focal: true, rating: 40, spawn: a },
    { kind: 'EVENT', event_type: 'FINISH_BUILD', frame: 30, mobile_armed: true, subject_id: '1.1' },
    ...[a, b, a, b].map((p, i) => ({ kind: 'STATE', frame: 150 * (i + 1), positions: [['1.1', p, true]] })),
  ].map((r, seq) => JSON.stringify({ schema_version: '0.1', match_key: 'm', frame: 0, seat: 0, seq, ...r }));
  const results = [];
  for await (const r of routeEvidence(rows)) results.push(r);
  assert.equal(results.length, 2);
  assert.equal(results[1].frame, 225);
  assert.deepEqual(results[1].evidence, [2, 3, 4]);
  rows.splice(4, 2);
  for await (const r of routeEvidence(rows)) assert.equal(r.kind, 'seat');
});

test('route comparisons require both starts and drop only censored measurements', () => {
  const rows = [];
  for (const reverse of [0, 1]) {
    for (const opening of ['one', 'two']) {
      for (const approach of ['hold', 'standard', 'outer']) {
        rows.push({ team: 1, faction: 'dust', seed: 42, opening, approach, reverse,
          live300: opening === 'two' ? 12 : reverse ? null : 13, worker: opening === 'two' ? 90 : 75 });
      }
    }
  }
  const paired = routePairs(rows);
  const live = paired.find(r => r.metric === 'live300');
  assert.equal(live.paired, 1);
  assert.equal(live.higher, 1);
  assert.equal(live.missing, 1);
  assert.equal(paired.find(r => r.metric === 'worker').median, -15);
  assert.throws(() => routePairs(rows.slice(0, 6)), /Incomplete/);
  assert.throws(() => routePairs(rows.slice(1)), /Incomplete/);
  assert.throws(() => routePairs([...rows, rows[0]]), /unique/);
});

test('Death Valley pairs isolate one controller change and require mirrored starts', () => {
  const rows = [];
  for (const reverse of [0,1]) {
    const matrix = valleyMatrix(307,reverse);
    assert.equal(matrix.length,19);
    for (const args of matrix) {
      const [,home,away] = args;
      assert.ok(valleyScenario(home,away,[args[0],...args.slice(3)]));
      assert.equal(args.includes('--reverse'),Boolean(reverse));
      const hold = args.includes('--peace');
      for (const team of [0,1]) {
        rows.push({seed:307,reverse,home,away,team,faction:team ? away : home,
          approach:hold ? 'hold' : args.includes('--shared-centre') ? 'shared-centre' : 'standard',
          defence:hold ? 'hold' : args.includes('--screen') ? 'screen' : 'guard',
          adaptive:Number(args.includes('--adaptive')),pairMetal:home==='dust'?240:86,
          economicMetal180:home==='dust'?50:20,raid:hold ? null : 141,
          income300:team ? 10 : null});
      }
    }
  }
  const extra = rows.filter(r => r.home === 'dust' &&
    (r.defence === 'hold' || (r.defence === 'screen' && r.approach === 'standard')))
    .map(r => ({...r,adaptive:1}));
  assert.equal(valleyMatrix(307,false,true).length,2);
  assert.equal(valleyPairs([...rows,...extra]).filter(p => p.method === 'followup').length,4);
  assert.throws(() => valleyPairs([...rows,...extra.slice(0,4)]), /Incomplete/);
  const results=valleyPairs(rows);
  assert.equal(results.length,48);
  assert.ok(results.filter(p=>p.method==='resistance').every(p=>p.defendEconomicLost180===30));
  assert.ok(results.filter(p=>p.method==='pressure').every(p=>p.firstRaid===null));
  assert.ok(results.every(p=>p.defendIncome300===null && p.attackIncome300===0));
  assert.throws(()=>valleyPairs(rows.slice(0,38)), /Incomplete/);
  assert.throws(()=>valleyPairs(rows.slice(1)), /Missing/);
  assert.throws(()=>valleyPairs([...rows,rows[0]]), /Invalid/);
  rows[4].pairMetal=999;
  assert.throws(()=>valleyPairs(rows), /cost/);
  for (const args of [['--death-valley'],['--death-valley','--flea','--outer'],
    ['--death-valley','--flea','--screen','--peace']]) {
    assert.throws(()=>valleyScenario('dust','armada',args));
  }
});

test('Death Valley evidence checks mirrored gates, cue order, redirection and recovery', () => {
  const lines = [
    '1.2 Beyond All Reason test-123 fixture verify-flea.lua --normal-campaign cortex dust --flea --death-valley --screen --adaptive --seed=307',
    'Campaign pack fixture.sdz',
    'WR_FACTIONS flea start team=0 faction=cortex x=3488 z=656 fps=30',
    'WR_FACTIONS flea start team=1 faction=dust x=2656 z=6512 fps=30',
    'WR_FACTIONS flea attack-route team=1 t=70 unit=1 x=3972 z=3584',
    'WR_FACTIONS flea attack-route team=1 t=95 unit=2 x=2172 z=3584',
    'WR_FACTIONS flea contact team=1 f=3001 source=damage',
    'WR_FACTIONS flea redirect team=1 f=3060 cue=3001',
    'WR_FACTIONS flea rejoin team=1 t=135',
    'WR_FACTIONS flea loss team=0 unit=cormex f=3153',
  ];
  for (const team of [0,1]) for (let t=5;t<=360;t+=5) {
    const lost=Number(!team && t>105);
    const mex=3+Number(!team && t>=120);
    lines.push('WR_FACTIONS flea economy team='+team+' t='+t+' live='+(mex-lost)+' wind=8 income=10');
    lines.push('WR_FACTIONS flea state team='+team+' t='+t+' mex='+mex+' lost='+lost+' workersLost=0');
  }
  lines.push('WR_FACTIONS flea end frame=10800','WR_FACTIONS PASS flea');
  const log=lines.join('\n');
  const [home,away]=calibrationRows([log]);
  assert.equal(home.mexRecovery,14.9);
  assert.equal(away.latency,1.97);
  assert.equal(away.raid,null);
  assert.equal(away.reached,0);
  for (const invalid of [log.replace('x=3972','x=3072'),log.replace('cue=3001','cue=3061'),
    log.replace('--adaptive',''),log.replace('t=135\nWR_FACTIONS flea loss','t=90\nWR_FACTIONS flea loss')]) {
    assert.throws(()=>calibrationRows([invalid]));
  }
});
