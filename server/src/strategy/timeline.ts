import type { StrategyAnalysis, StrategyTimeline } from '@within-reason/shared';

type Point = { x: number; z: number };
type TimelineSeat = StrategyTimeline['players'][number];

// Only the fields consumed from the validated analyzer projection. The source
// detail also carries machine-only identities, commands and sensor transitions.
interface Evidence {
  fps: number;
  dimensions: [number, number];
  players: {
    seat: number;
    spawn: Point | null;
    builds: (Partial<Point> & {
      id: number; unit: string; role: string; seconds: number; armed: boolean;
    })[];
    samples: {
      seconds: number; commander: Point | null; mobiles?: [number, number, number][];
    }[];
    losses: { id: number; frame: number }[];
    pressure: (Partial<Point> & { seconds: number; amount: number; target: string })[];
  }[];
}

export function timeline(game: StrategyAnalysis): StrategyTimeline {
  const { dimensions: [width, height], fps, players } = game.detail as unknown as Evidence;
  function point(p: Partial<Point> | null): Point | null {
    const x = p?.x, z = p?.z;
    if (typeof x !== 'number' || typeof z !== 'number' || !(x >= 0 && x <= width && z >= 0 && z <= height)) return null;
    return { x, z };
  }

  return {
    map: game.map, observed: game.observed, width, height,
    players: players.map(p => {
      const losses = new Map(p.losses.map(loss => [loss.id, loss.frame / fps]));
      const buildings: TimelineSeat['buildings'] = [];
      const mobile = new Map<number, { unit: string; role: string }>();
      for (const b of p.builds) {
        const { id, unit, role, seconds } = b;
        if (role === 'commander') continue;
        if (b.armed || role === 'builder.mobile' || role === 'support.reclaim') {
          mobile.set(id, { unit, role });
          continue;
        }
        const position = point(b);
        if (position) buildings.push({ id, unit, role, seconds, ...position, lost: losses.get(id) ?? null });
      }
      const samples = p.samples.map(s => {
        const mobiles: TimelineSeat['samples'][number]['mobiles'] = [];
        for (const [id, x, z] of s.mobiles ?? []) {
          const def = mobile.get(id);
          const position = point({ x, z });
          if (def && position) mobiles.push({ id, ...def, ...position });
        }
        return { seconds: s.seconds, commander: point(s.commander), mobiles };
      });
      const hits: TimelineSeat['hits'] = [];
      for (const hit of p.pressure) {
        const position = point(hit);
        if (position) hits.push({ seconds: hit.seconds, amount: hit.amount, target: hit.target, ...position });
      }
      return { seat: p.seat, spawn: point(p.spawn), buildings, samples, hits };
    }),
  };
}
