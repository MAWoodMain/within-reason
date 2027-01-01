// One matched comparison per seed and orientation. Use the two seat rows
// together so an attacker's contact is never credited to its defender.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { calibrationRows } from './calibration.mjs';

export function valleyPairs(rows) {
  const blocks = new Map();
  for (const r of rows) {
    const block = r.seed + '/' + r.reverse;
    if (!blocks.has(block)) blocks.set(block, new Map());
    const games = blocks.get(block);
    const key = [r.home,r.away,r.approach,r.defence,r.adaptive].join('/');
    if (!games.has(key)) games.set(key, []);
    const seats = games.get(key);
    if (seats[r.team] || r.faction !== (r.team ? r.away : r.home)) throw Error('Invalid seat ' + block);
    seats[r.team] = r;
  }
  const results = [];
  const followup = [...blocks.values()].some(games => games.size > 19);
  for (const [id,games] of blocks) {
    const [seed,reverse] = id.split('/').map(Number);
    if (!blocks.has(seed + '/' + (1-reverse)) || games.size !== (followup ? 21 : 19)) throw Error('Incomplete block ' + id);
    function game(home,away,route,guard,adaptive=0) {
      const key = [home,away,route,guard,adaptive].join('/');
      const pair = games.get(key);
      if (!pair?.[0] || !pair[1]) throw Error('Missing seats ' + key);
      return pair;
    }
    function compare(method, left, right) {
      const [d,a] = left, [control,baseline] = right;
      const label = r => [r.home,r.away,r.approach,r.defence,r.adaptive].join('/');
      const delta = (l,r) => l == null || r == null ? null : +(l-r).toFixed(2);
      results.push({
        seed,reverse,method,left:label(a),right:label(baseline),
        firstRaid:delta(a.raid,baseline.raid),
        attackSurvivors180:delta(a.alive180,baseline.alive180),
        attackArmyLost180:delta(a.armyLost180,baseline.armyLost180),
        attackLive180:delta(a.live180,baseline.live180),
        defendEconomicLost180:delta(d.economicMetal180,control.economicMetal180),
        defendMexLost180:delta(d.mexLost180,control.mexLost180),
        defendWorkersLost180:delta(d.workersLost180,control.workersLost180),
        defendArmyLost180:delta(d.armyLost180,control.armyLost180),
        defendIncome300:delta(d.income300,control.income300),
        attackIncome300:delta(a.income300,baseline.income300),
        wind90:delta(a.wind90,baseline.wind90),
      });
    }
    for (const route of ['standard','shared-centre']) {
      for (const defence of ['guard','screen']) {
        const stock = game('cortex','armada',route,defence);
        compare('resistance',game('dust','armada',route,defence),stock);
        compare('execution',game('cortex','dust',route,defence),stock);
      }
      for (const [home,away] of [['dust','armada'],['cortex','armada'],['cortex','dust']]) {
        const guard = game(home,away,route,'guard');
        const screen = game(home,away,route,'screen');
        if (guard[0].pairMetal !== screen[0].pairMetal) throw Error('Unmatched screen cost');
        compare('counterplay',screen,guard);
        compare('pressure',guard,game(home,away,'hold','hold'));
      }
    }
    if (followup) {
      for (const [route,defence] of [['standard','screen'],['hold','hold']]) {
        compare('followup',game('dust','armada',route,defence,1),game('dust','armada',route,defence));
      }
    }
    for (const away of ['armada','dust']) {
      for (const [route,defence] of [['standard','screen'],['hold','hold']]) {
        compare('adaptation',game('cortex',away,route,defence,1),game('cortex',away,route,defence));
      }
    }
  }
  if (!results.length) throw Error('No Death Valley results');
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = valleyPairs(calibrationRows(process.argv.slice(2).map(f => readFileSync(f,'utf8'))));
  console.log(Object.keys(rows[0]).join(','));
  for (const row of rows) console.log(Object.values(row).join(','));
}
