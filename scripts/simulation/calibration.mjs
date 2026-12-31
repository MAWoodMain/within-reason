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
    const seed = Number(args.find(a => a.startsWith('--seed='))?.slice(7) ?? 1);
    // The first batch asserted a full horizon even inside GameOver. Recover
    // only that exact endpoint, retaining the failed assertion in the data.
    const legacyEnd = recoverGameOver ? /\[f=(\d+)\] Error: .*callin=GameOver .*zzz_verify_factions\.lua"\]:\d+: early termination/.exec(log) : null;
    const end = /WR_FACTIONS flea end frame=(\d+)/.exec(log) ?? legacyEnd;
    if (!header || !pack || !args.includes('--calibrated') || !Number.isSafeInteger(seed) ||
        (!legacyEnd && !log.includes('WR_FACTIONS PASS flea')) || /WR_FACTIONS FAIL|Sync error for/i.test(log)) {
      throw new Error('Incomplete calibration log');
    }
    const build = header[1] + ' ' + pack;
    revision ??= build;
    if (revision !== build) throw new Error('Mixed builds');
    const reverse = Number(args.includes('--reverse'));
    const peace = Number(args.includes('--peace'));
    const away = args[args.indexOf('--normal-campaign') + 2];
    const opening = away === 'cortex' ? 'mirror' : away === 'armada' ? 'flea' :
      args.includes('--one-technical') ? 'one' : 'two';
    const key = [seed, reverse, peace, opening].join(',');
    if (keys.has(key)) throw new Error('Duplicate trial ' + key);
    keys.add(key);
    const events = Array.from(log.matchAll(/WR_FACTIONS flea ([\w-]+) ([^\r\n]+)/g), ([, kind, line]) =>
      ({ kind, ...Object.fromEntries(line.split(' ').map(pair => pair.split('='))) }));
    for (const team of [0, 1]) {
      const own = events.filter(e => Number(e.team) === team);
      const start = own.find(e => e.kind === 'start');
      if (start?.faction !== (team ? away : 'cortex')) throw new Error('Unexpected faction ' + key);
      const fps = Number(start?.fps);
      const economy = own.filter(e => e.kind === 'economy');
      const state = own.filter(e => e.kind === 'state');
      const frames = end ? +end[1] : fps * 360;
      const samples = Math.floor(frames / (5 * fps));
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
