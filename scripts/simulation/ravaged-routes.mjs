// Offline PADL interpretation. Never supply replay positions to an opponent.
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { createGunzip } from 'node:zlib';
import { readPadl } from './read-padl.mjs';

// Ravaged v1.2 has opposite starts on the x+z=5120 diagonal. Estimate
// crossing of its perpendicular bisector using adjacent five-second samples.
export function crossing(before, after, spawn) {
  const sign = Math.sign(spawn.x - spawn.z);
  const d0 = sign * (before.x - before.z);
  const d1 = sign * (after.x - after.z);
  if (!(d0 > 0 && d1 <= 0)) return null;
  const fraction = d0 / (d0 - d1);
  const coordinate = before.x + (after.x - before.x) * fraction;
  return { fraction, coordinate, lane: Math.abs(coordinate - 2560) <= 880 ? 'inner' : 'outer' };
}

export async function* routeEvidence(lines) {
  let match, focal, mobiles;
  for await (const r of readPadl(lines)) {
    if (r.kind === 'MATCH') {
      match = r;
      focal = undefined;
      mobiles = new Map();
    }
    if (match.map !== 'Ravaged Remake v1.2' || match.dimensions.join(',') !== '5120,5120') continue;
    if (r.kind === 'PLAYER' && r.focal && Number.isFinite(r.rating)) {
      focal = r;
      yield { kind: 'seat', high: r.rating >= 31.79756736755371 };
    }
    if (!focal || r.seat !== focal.seat || r.frame > 180 * match.fps) continue;
    if (r.event_type === 'FINISH_BUILD' && r.mobile_armed && r.frame > 0) {
      mobiles.set(r.subject_id, { completion: r.seq });
    }
    if (r.kind !== 'STATE') continue;
    for (const [id, pos, complete] of r.positions) {
      const unit = mobiles.get(id);
      if (!unit || !complete || !pos) continue;
      const hit = unit.pos && r.frame - unit.frame === 5 * match.fps && crossing(unit.pos, pos, focal.spawn);
      if (hit) {
        yield {
          kind: 'crossing', rule_version: 'ravaged-1', lane: hit.lane,
          frame: Math.round(unit.frame + hit.fraction * (r.frame - unit.frame)),
          evidence: [unit.completion, unit.seq, r.seq],
        };
        mobiles.delete(id);
      } else {
        Object.assign(unit, { pos, frame: r.frame, seq: r.seq });
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const input = createReadStream(process.argv[2]).pipe(createGunzip());
  const groups = { high: [], other: [] };
  let current;
  for await (const event of routeEvidence(createInterface({ input }))) {
    if (event.kind === 'seat') {
      current = new Set();
      groups[event.high ? 'high' : 'other'].push(current);
    } else current.add(event.lane);
  }
  console.log('band,seats,innerOnly,outerOnly,both,neitherObserved');
  for (const [band, rows] of Object.entries(groups)) {
    const count = test => rows.filter(test).length;
    console.log([band, rows.length, ...['inner', 'outer'].map(lane => count(r => r.size === 1 && r.has(lane))),
      count(r => r.size === 2), count(r => !r.size)].join(','));
  }
}
