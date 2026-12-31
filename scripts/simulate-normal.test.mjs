import { readPadl } from './simulation/read-padl.mjs';
// node --test scripts/simulate-normal.test.mjs
import { counterDatabase } from './simulation/counter-db.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readArena, simulate } from './simulate-normal.mjs';
import { campaignPairs, validateOpening } from './simulation/matchups.mjs';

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
