// Convert isolated --flea --calibrated verifier logs into paired measurements.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function calibrationRows(logs, { recoverGameOver = false } = {}) {
  const keys = new Set();
  const rows = [];
  let revision;
  for (const log of logs) {
    const header = /^([\d.]+ Beyond All Reason test-[\w-]+) .*?verify-flea.lua (.+)$/m.exec(log);
    const pack = /^Campaign pack (\S+)/m.exec(log)?.[1];
    const args = header?.[2].split(' ') ?? [];
    const valley = args.includes('--death-valley');
    const seed = Number(args.find(a => a.startsWith('--seed='))?.slice(7) ?? 1);
    // The first batch asserted a full horizon even inside GameOver. Recover
    // only that exact endpoint, retaining the failed assertion in the data.
    const legacyEnd = recoverGameOver ? /\[f=(\d+)\] Error: .*callin=GameOver .*zzz_verify_factions\.lua"\]:\d+: early termination/.exec(log) : null;
    const end = /WR_FACTIONS flea end frame=(\d+)/.exec(log) ?? legacyEnd;
    if (!header || !pack || (!valley && !args.includes('--calibrated')) || (valley && !end) || !Number.isSafeInteger(seed) ||
        (!legacyEnd && !log.includes('WR_FACTIONS PASS flea')) || /WR_FACTIONS FAIL|Sync error for/i.test(log)) {
      throw new Error('Incomplete calibration log');
    }
    const build = [header[1], pack, valley, args.includes('--routes')].join(' ');
    revision ??= build;
    if (revision !== build) throw new Error('Mixed builds');
    const reverse = Number(args.includes('--reverse'));
    const peace = Number(args.includes('--peace'));
    const home = args[args.indexOf('--normal-campaign') + 1];
    const adaptive = Number(args.includes('--adaptive'));
    const defence = peace ? 'hold' : args.includes('--screen') ? 'screen' : 'guard';
    const away = args[args.indexOf('--normal-campaign') + 2];
    const opening = away === 'cortex' ? 'mirror' : away === 'armada' ? 'flea' :
      args.includes('--one-technical') ? 'one' : 'two';
    const routes = valley || args.includes('--routes');
    const approach = peace ? 'hold' : args.includes('--outer') ? 'outer' :
      args.includes('--shared-centre') ? 'shared-centre' : 'standard';
    const key = [seed, reverse, peace, opening, routes, approach, ...(valley ? [home, defence, adaptive] : [])].join(',');
    if (keys.has(key)) throw new Error('Duplicate trial ' + key);
    keys.add(key);
    const events = Array.from(log.matchAll(/WR_FACTIONS flea ([\w-]+) ([^\r\n]+)/g), ([, kind, line]) =>
      ({ kind, ...Object.fromEntries(line.split(' ').map(pair => pair.split('='))) }));
    for (const team of [0, 1]) {
      const own = events.filter(e => Number(e.team) === team);
      const start = own.find(e => e.kind === 'start');
      if (start?.faction !== (team ? away : valley ? home : 'cortex')) throw new Error('Unexpected faction ' + key);
      const fps = Number(start?.fps);
      const economy = own.filter(e => e.kind === 'economy');
      const state = own.filter(e => e.kind === 'state');
      const frames = end ? +end[1] : fps * 360;
      // GameOver can precede GameFrame on the exact snapshot boundary.
      // Keep that sample censored only for a logged natural early ending.
      const expectedSamples = Math.floor(frames / (5 * fps));
      const beforeTick = end && frames < fps * 360 && frames % (5 * fps) === 0 &&
        economy.length === expectedSamples - 1;
      const samples = beforeTick ? expectedSamples - 1 : expectedSamples;
      if (!(fps > 0) || samples < 1 || samples > 72 || (peace && samples < 72) ||
          economy.length !== samples || state.length !== samples || economy.some((e, i) =>
        +e.t !== 5 * (i + 1) || e.t !== state[i].t || +e.live !== state[i].mex - state[i].lost ||
        !Number.isFinite(+e.wind) || !Number.isFinite(+e.income))) throw new Error('Invalid snapshots ' + key);
      const seconds = e => e ? +(e.f / fps).toFixed(1) : null;
      const unit = (role, n = 1) => seconds(own.find(e => e.kind === 'unit' && e.role === role && +e.n === n));
      const row = {
        seed, reverse, peace, opening, team, faction: start.faction,
        observed: +(frames / fps).toFixed(1), recovered: Number(Boolean(legacyEnd)),
        factory: unit('factory'), armed: unit('scout'), worker: unit('worker'), secondWorker: unit('worker', 2),
        firstScorpion: start.faction === 'dust' ? unit('raider') : null,
        mex3: unit('mex', 3), mex4: unit('mex', 4), mex5: unit('mex', 5),
        hit: seconds(own.find(e => e.kind === 'hit')),
        economicHit: seconds(own.find(e => e.kind === 'economy-hit')),
        wind90: samples < 18 ? null : +(economy.slice(0, 18).reduce((sum, e) => sum + Number(e.wind), 0) / 18).toFixed(2),
      };
      for (const t of [180, 300, 360]) {
        const i = t / 5 - 1;
        if (i >= samples) {
          for (const k of ['live', 'income', 'mexLost', 'workersLost', 'armyLost']) row[k + t] = null;
          continue;
        }
        row['live' + t] = +economy[i].live;
        row['income' + t] = +economy[i].income;
        row['mexLost' + t] = +state[i].lost;
        row['workersLost' + t] = +state[i].workersLost;
        row['armyLost' + t] = own.filter(e => e.kind === 'casualty' && +e.f <= t * fps)
          .reduce((sum, e) => sum + Number(e.metal), 0);
      }
      const claims = own.filter(e => e.kind === 'claim' && +e.t <= 300);
      const sites = new Set(claims.map(e => e.dx + ',' + e.dz));
      row.repeatClaims300 = samples < 60 ? null : claims.length - sites.size;
      if (routes) {
        const issued = own.filter(e => e.kind === 'attack-route');
        const reached = own.filter(e => e.kind === 'gate');
        const expected = team && (valley || away === 'dust') && !peace ? (opening === 'one' ? 1 : 2) : null;
        if ((expected && issued.length !== expected) || reached.length > issued.length ||
            new Set(issued.map(e => e.unit)).size !== issued.length ||
            new Set(reached.map(e => e.unit)).size !== reached.length ||
            (valley && ((!team || peace) && issued.length || issued.some((e,i) =>
              +e.z !== 3584 || +e.x !== (approach === 'shared-centre' ? 3072 :
                3072 + (i === reverse ? 900 : -900))))) ||
            (!valley && team && approach === 'shared-centre' && issued.some(e => +e.x !== 2960 || +e.z !== 2960)) ||
            reached.some(e => !issued.some(a => a.unit === e.unit && +a.t <= +e.t))) {
          throw new Error('Invalid attack route telemetry ' + key);
        }
        row.approach = approach;
        row.lastSample = samples * 5;
        row.winnerAlly = events.find(e => e.kind === 'winner')?.ally ?? null;
        row.ordered = issued.length;
        row.reached = reached.length;
        row.firstGate = reached.length ? +reached[0].t : null;
        for (const kind of ['stalled', 'empty', 'resume-build']) {
          const count = own.filter(e => +e.t <= 300 && (e.kind === 'retry' ? e.reason === kind : e.kind === kind)).length;
          row[kind + '300'] = samples < 60 ? null : count;
        }
      }
      if (valley) {
        const first = kind => own.find(e => e.kind === kind);
        const cue = first('contact');
        const redirect = first('redirect');
        const raid = first('raid');
        const lead = own.filter(e => e.kind === 'unit' && e.role === 'scout' && +e.n <= 2);
        const expectedX = team === reverse ? 3488 : 2656;
        if (+start.x !== expectedX || +start.z !== (expectedX === 3488 ? 656 : 6512) ||
            own.filter(e => e.kind === 'redirect').length > 1 ||
            (redirect && (!team || !adaptive || peace || !cue || +cue.f !== +redirect.cue ||
              +redirect.f < +cue.f + fps || +redirect.f >= +cue.f + 2*fps || +redirect.f > 180*fps)) ||
            (first('rejoin') && (!redirect || +first('rejoin').t <= +redirect.f/fps)) ||
            (first('return-hit') && (!redirect || +first('return-hit').f < +redirect.f))) {
          throw new Error('Invalid Death Valley evidence ' + key);
        }
        const lost = own.filter(e => e.kind === 'scout-loss' && +e.n <= 2);
        const losses = own.filter(e => e.kind === 'economic-loss' && +e.f <= 180*fps);
        const by180 = e => +e.f <= 180*fps;
        const lossTick = losses[0];
        // Recovery of extractor count, not proof that the lost site was rebuilt.
        const mexLoss = own.find(e => e.kind === 'loss' && by180(e) && e.unit.endsWith('mex'));
        const before = mexLoss && economy.filter(e => e.t * fps < +mexLoss.f).at(-1);
        const recovered = before && economy.find(e => e.t * fps > +mexLoss.f && +e.live >= +before.live);
        Object.assign(row, {
          home, away, defence, adaptive, spawnX: +start.x, spawnZ: +start.z,
          secondScout: unit('scout',2), pairMetal: lead.reduce((n,e) => n + +e.cost, 0),
          sight: first('sight')?.t ?? null, intercept: seconds(first('intercept')),
          raid: seconds(raid), raidTarget: raid?.target ?? null,
          cue: seconds(cue), source: cue?.source ?? null, redirect: seconds(redirect),
          latency: redirect ? +((redirect.f-cue.f)/fps).toFixed(2) : null,
          rejoin: first('rejoin')?.t ?? null, returnHit: seconds(first('return-hit')),
          alive180: samples < 36 ? null : lead.filter(by180).length - lost.filter(by180).length,
          economicMetal180: samples < 36 ? null : losses.reduce((n,e) => n + +e.metal, 0),
          firstEconomicLoss180: seconds(lossTick), firstMexLoss180: seconds(mexLoss),
          mexRecovery: recovered ? +(+recovered.t - mexLoss.f / fps).toFixed(1) : null,
          scoutLoss1: seconds(lost.find(e => +e.n === 1)), scoutLoss2: seconds(lost.find(e => +e.n === 2)),
          powerShortage120: economy.filter(e => +e.t <= 120 && +e.energy < 5 && +e.demand > +e.gen).length,
        });
      }
      rows.push(row);
    }
  }
  return rows;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = process.argv.slice(2);
  const recoverGameOver = files[0] === '--recover-game-over';
  if (recoverGameOver) files.shift();
  const rows = calibrationRows(files.map(file => readFileSync(file, 'utf8')), { recoverGameOver });
  if (!rows.length) throw new Error('Supply verifier logs');
  console.log(Object.keys(rows[0]).join(','));
  for (const row of rows) console.log(Object.values(row).join(','));
}
