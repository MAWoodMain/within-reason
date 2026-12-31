// Aggregate the private, pre-screened PADL v0.1 study. No per-player output.
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import { readPadl } from './read-padl.mjs';

const source = createReadStream(process.argv[2]).pipe(createGunzip());
const groups = { development: [], holdout: [] };
const players = new Set();
// Keep the original study boundary at full precision, including ties.
const threshold = 31.79756736755371;
let match, focal;
for await (const r of readPadl(createInterface({ input: source }))) {
  if (r.kind === 'MATCH') {
    match = r;
    focal = undefined;
  }
  if (r.kind === 'PLAYER' && r.focal && r.rating >= threshold) {
    if (players.has(r.player_key) || !match.ranked || match.inclusion !== 'screened') {
      throw new Error('Expected distinct focal players in screened ranked duels');
    }
    players.add(r.player_key);
    focal = { seat: r.seat, team: r.team, units: new Map(), mex: 0 };
    groups[match.split].push(focal);
  }
  if (!focal || r.seat !== focal.seat) continue;
  const seconds = r.frame / match.fps;
  if (r.event_type === 'START_BUILD') focal.units.set(r.subject_id, r.unit_def);
  if (r.event_type === 'FINISH_BUILD' && seconds > 0) {
    if (r.factory) focal.factory ??= seconds;
    if (r.role === 'builder.mobile') focal.worker ??= seconds;
    if (r.mobile_armed) focal.armed ??= seconds;
    if (r.role === 'economy.extractor') {
      focal.mex++;
      focal['mex' + focal.mex] = seconds;
      focal['by' + focal.mex] = focal.units.get(r.builder_id);
    }
  }
  if (r.event_type === 'DAMAGE' && r.target_team != null && r.target_team !== focal.team && !r.paralyzer) {
    focal.hit ??= seconds;
    if (['economy.extractor', 'builder.mobile'].includes(r.target_role)) focal.economicHit ??= seconds;
  }
  if (r.kind === 'STATE' && [180, 300].includes(seconds)) {
    focal['live' + seconds] = r.extractors_alive;
    focal['income' + seconds] = r.metal.income;
  }
}

function quartiles(rows, key) {
  const values = rows.map(row => row[key]).filter(Number.isFinite).sort((a, b) => a - b);
  const points = [0.25, 0.5, 0.75].map(q => {
    const index = q * (values.length - 1);
    const low = values[Math.floor(index)];
    return (low + (values[Math.ceil(index)] - low) * (index % 1)).toFixed(2);
  });
  return [values.length, ...(values.length ? points : ['', '', ''])];
}

console.log('split,players,commanderThird,basicMobileFourth,ecoHitBy180,metric,observed,q1,median,q3');
for (const [split, rows] of Object.entries(groups)) {
  const counts = [rows.length, rows.filter(r => /^(arm|cor)com$/.test(r.by3)).length,
    rows.filter(r => /^(arm|cor)c[kv]$/.test(r.by4)).length, rows.filter(r => r.economicHit <= 180).length];
  for (const key of ['factory', 'worker', 'armed', 'mex3', 'mex4', 'mex5', 'hit', 'economicHit',
    'live180', 'income180', 'live300', 'income300']) {
    console.log([split, ...counts, key, ...quartiles(rows, key)].join(','));
  }
}
