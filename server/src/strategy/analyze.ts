// Deterministic projection of the screened PADL v0.1 duel observer stream.
// No order comments, input labels, player names or source IDs cross this boundary.
import { createHash } from 'node:crypto';
import type { StrategyAnalysis, StrategySeat } from '@within-reason/shared';

type Row = Record<string, unknown>;
export class AnalysisError extends Error {}

function check(ok: unknown, message = 'Invalid PADL evidence.'): asserts ok {
  if (!ok) throw new AnalysisError(message);
}
function object(value: unknown): Row {
  check(value && typeof value === 'object' && !Array.isArray(value));
  return value as Row;
}
function number(value: unknown, min = 0, max = 1e9): number {
  check(typeof value === 'number' && value >= min && value <= max);
  return value;
}
function integer(value: unknown, max = 1e9): number {
  check(Number.isInteger(value));
  return number(value, 0, max);
}
function text(value: unknown, pattern: RegExp): string {
  check(typeof value === 'string' && pattern.test(value));
  return value;
}
function optionalNumber(value: unknown) {
  return value == null ? null : number(value);
}
function point(value: unknown, bounds?: number[]) {
  if (value == null) return null;
  const p = object(value);
  if (bounds) {
    const x = number(p.x, -1e9);
    const z = number(p.z, -1e9);
    if (x < 0 || z < 0 || x > bounds[0] || z > bounds[1]) return null;
  }
  return { x: number(p.x, -1024, 65536), z: number(p.z, -1024, 65536) };
}
function resource(value: unknown) {
  const r = object(value);
  return {
    income: optionalNumber(r.income), stock: optionalNumber(r.stock), storage: optionalNumber(r.storage),
    demand: optionalNumber(r.demand), use: optionalNumber(r.use),
  };
}
function unit(value: unknown) {
  return text(value, /^(?:arm|cor|leg)[a-z0-9_]{1,48}$/);
}
function role(value: unknown) {
  return text(value, /^(?:commander|other|unknown|economy\.(?:extractor|generator)|factory\.(?:bot|vehicle|air|naval)|builder\.mobile|support\.reclaim|defence\.static|combat\.(?:scout|raider|assault|skirmisher|artillery|aa))$/);
}

const maps = new Map([
  ['Canis River v1.4', [7168, 7168]], ['Comet Catcher Remake 1.8', [8192, 6144]],
  ['Onyx Cauldron 2.2.2', [8192, 8192]], ['Eye Of Horus 1.7.1', [6144, 7168]],
  ['Ravaged Remake v1.2', [5120, 5120]], ['Avalanche 3.4', [4096, 4096]],
]);

function header(r: Row) {
  check(r.frame === 0 && r.seat === null && r.mode === 'Duel' && r.ranked === true &&
    r.inclusion === 'screened' && r.repeat_equal !== false && Array.isArray(r.missing_intervals) &&
    !r.missing_intervals.length, 'Expected a screened ranked duel without coverage gaps.');
  const build = text(r.build, /^Beyond All Reason test-\d{4,7}-[a-f0-9]{7,40}$/);
  check(r.settings_baseline === 'standard-' + build.split('-')[1] &&
    Object.entries(object(r.options)).every(([k,v]) =>
      ['allowpausegameplay', 'allowunitcontrolwidgets'].includes(k) && (v === '0' || v === '1')),
    'Unreviewed replay settings.');
  const map = text(r.map, /^.{1,80}$/);
  const dimensions = maps.get(map);
  check(dimensions && Array.isArray(r.dimensions) && r.dimensions[0] === dimensions[0] &&
    r.dimensions[1] === dimensions[1], 'Unsupported map or dimensions.');
  const fps = integer(r.fps, 120);
  const end = integer(r.observed_until, fps * 3600 + 1);
  const duration = optionalNumber(r.duration_s);
  check(fps && end > 1 && (duration === null || end <= (duration + 1) * fps));
  const split = r.split ?? null;
  check(split === null || split === 'development' || split === 'holdout');
  return {
    build, map, dimensions, fps, end, duration, split: split as StrategyAnalysis['split'],
    engine: text(r.engine, /^[0-9.]{3,30}$/), date: r.date == null ? null : text(r.date, /^\d{4}-\d\d-\d\d$/),
  };
}

// Input pseudonyms must already be assigned offline. The original study used
// randomized Pnnn codes. The operator observer uses keyed 16-hex pseudonyms.
function playerKey(value: unknown) {
  if (typeof value !== 'string' || !/^P(?:[0-9]{3}|[a-f0-9]{16})$/.test(value)) return null;
  const namespace = value.length === 4 ? 'bar-study-120:' : 'bar-observer:';
  return createHash('sha256').update(namespace + value).digest('hex').slice(0, 24);
}

function player(r: Row, seat: number) {
  check(r.frame === 0 && r.team === seat && (r.won == null || typeof r.won === 'boolean'));
  const known = r.source === 'BAR match_players pregame' && r.mu != null && r.sigma != null;
  const mu = known ? number(r.mu, -500, 500) : null;
  const uncertainty = known ? number(r.sigma, 0, 500) : null;
  const rating = mu !== null && uncertainty !== null ? Math.max(0, mu - uncertainty) : null;
  if (rating !== null && r.rating != null) check(Math.abs(number(r.rating) - rating) < 0.011, 'Inconsistent rating.');
  const summary: StrategySeat = {
    seat, faction: text(r.faction, /^(arm|cor|leg)$/), rating, uncertainty, won: r.won ?? null,
    factory: null, factorySeconds: null, armedSeconds: null, damageSeconds: null,
    extractors180: null, metal180: null, opening: [],
  };
  const detail = {
    seat, mu, playerKey: playerKey(r.player_key), focal: r.focal === true, spawn: point(r.spawn),
    commanderId: null as number | null,
    firstMobile: null as string | null, firstConstructorSeconds: null as number | null,
    firstEconomicHitSeconds: null as number | null,
    builds: [] as Row[], samples: [] as Row[], pressure: [] as Row[], losses: [] as Row[],
    sensors: [] as Row[], orders: [] as Row[], crossings: [] as Row[],
  };
  return { summary, detail, units: new Map<string, string>(), mobiles: new Set<string>(),
    tracked: new Set<string>(), previous: new Map<string, { x: number; z: number }>(), completed: new Set<string>() };
}

// Match-local ordinal to join evidence without publishing replay identifiers.
// Never allocate or return one for a radar-only contact.
class Entities {
  private ids = new Map<string, number>();
  ref(value: unknown) {
    if (value == null) return null;
    const id = text(value, /^\d{1,10}\.\d{1,8}$/);
    if (!this.ids.has(id)) this.ids.set(id, this.ids.size + 1);
    return this.ids.get(id)!;
  }
}

type Player = ReturnType<typeof player>;
type Match = ReturnType<typeof header>;
function event(r: Row, p: Player, frame: number, seconds: number, dimensions: number[], entities: Entities) {
  const { summary, detail } = p;
  if (r.event_type === 'START_BUILD' || r.event_type === 'FINISH_BUILD') {
    const id = text(r.subject_id, /^\d{1,10}\.\d{1,8}$/);
    const name = unit(r.unit_def);
    check(!p.units.has(id) || p.units.get(id) === name);
    p.units.set(id, name);
    if (r.event_type === 'START_BUILD') return;
    check(!p.completed.has(id), 'Duplicate completion.');
    p.completed.add(id);
    if (name.includes('_nationwars_')) return;
    if (r.role === 'commander') p.detail.commanderId = entities.ref(id);
    if (r.role === 'commander' || r.mobile_armed === true || r.role === 'builder.mobile' || r.role === 'support.reclaim') {
      p.tracked.add(id);
    }
    if (!frame) return;
    const type = role(r.role);
    const factory = r.factory === true;
    const armed = r.mobile_armed === true;
    const builder = typeof r.builder_id === 'string' ? p.units.get(r.builder_id) ?? null : null;
    detail.builds.push({ frame, seconds, id: entities.ref(id), builderId: entities.ref(r.builder_id), unit: name, role: type, armed, factory, builder,
      metal: optionalNumber(r.metal_cost), ...point(r.position) });
    if (summary.opening.length < 16) summary.opening.push({ unit: name, seconds });
    if (factory && !summary.factory) {
      summary.factory = name;
      summary.factorySeconds = seconds;
    }
    if (armed) {
      p.mobiles.add(id);
      summary.armedSeconds ??= seconds;
    }
    if (type === 'builder.mobile') detail.firstConstructorSeconds ??= seconds;
    if (armed || type === 'builder.mobile' || type === 'support.reclaim') detail.firstMobile ??= name;
  } else if (r.event_type === 'DAMAGE' && r.target_team === 1 - summary.seat && r.paralyzer === false && number(r.amount) > 0) {
    const targetRole = role(r.target_role);
    summary.damageSeconds ??= seconds;
    if (targetRole === 'economy.extractor' || targetRole === 'builder.mobile') detail.firstEconomicHitSeconds ??= seconds;
    detail.pressure.push({ frame, seconds, actorId: entities.ref(r.actor_id), targetId: entities.ref(r.target_id), targetRole, target: unit(r.target_def), amount: r.amount,
      attacker: r.unit_def == null ? null : unit(r.unit_def), ...point(r.position) });
  } else if (r.event_type === 'DESTROY') {
    detail.losses.push({ frame, id: entities.ref(r.subject_id), killerId: entities.ref(r.killer_id), unit: unit(r.unit_def), role: role(r.role),
      completed: typeof r.subject_id === 'string' && p.completed.has(r.subject_id), ...point(r.position) });
  } else if (r.event_type === 'LOS_ENTER' || r.event_type === 'LOS_EXIT') {
    detail.sensors.push({ frame, event: r.event_type, contact: entities.ref(r.subject_id) });
  } else if (r.event_type === 'RADAR_ENTER' || r.event_type === 'RADAR_EXIT') {
    detail.sensors.push({ frame, event: r.event_type });
  } else if (r.event_type === 'ORDER' && r.lua === false) {
    const command = number(r.command, -1e6, 1e6);
    check(Number.isInteger(command));
    // Some non-spatial commands use coordinate slots for arbitrary parameters.
    const spatial = command < 0 || [10, 15, 16, 20].includes(command);
    detail.orders.push({ frame, command, actorId: entities.ref(r.actor_id), targetId: entities.ref(r.target_id), queued: r.shift === true,
      actor: typeof r.actor_id === 'string' ? p.units.get(r.actor_id) ?? null : null,
      build: r.build_def == null ? null : unit(r.build_def), ...(spatial ? point(r.position, dimensions) : null) });
  }
}

function sample(r: Row, p: Player, m: Match, frame: number, seconds: number, entities: Entities) {
  check(frame === p.detail.samples.length * m.fps * 5, 'Unexpected state cadence.');
  const alive = integer(r.extractors_alive);
  const metal = resource(r.metal);
  const mobiles: [number, number, number][] = [];
  p.detail.samples.push({ frame, seconds, mobiles, metal, energy: resource(r.energy), commander: point(r.commander),
    extractorsAlive: alive, extractorsCompleted: integer(r.extractors_completed),
    armyMetal: optionalNumber(r.army_metal), activeFactories: optionalNumber(r.factory_building),
    idleFactories: optionalNumber(r.factory_not_building), activeBuilders: optionalNumber(r.builders_building) });
  if (seconds === 180) {
    p.summary.extractors180 = alive;
    p.summary.metal180 = metal.income;
  }

  // ravaged-1. Interpolate only adjacent observations and count each mobile once.
  const spawn = p.detail.spawn;
  const crossing = spawn && m.map === 'Ravaged Remake v1.2' && seconds <= 180;
  const next = new Map<string, { x: number; z: number }>();
  check(Array.isArray(r.positions));
  for (const entry of r.positions) {
    check(Array.isArray(entry));
    const [id, pos, complete] = entry;
    if (!p.tracked.has(id) || complete !== true) continue;
    const here = point(pos, m.dimensions);
    if (!here) continue;
    mobiles.push([entities.ref(id)!, here.x, here.z]);
    if (!crossing || !p.mobiles.has(id)) continue;
    const prev = p.previous.get(id);
    const sign = Math.sign(spawn.x - spawn.z);
    const from = prev ? sign * (prev.x - prev.z) : 0;
    const to = sign * (here.x - here.z);
    if (prev && from > 0 && to <= 0) {
      const fraction = from / (from - to);
      const x = prev.x + fraction * (here.x - prev.x);
      p.detail.crossings.push({ unit: p.units.get(id), frame: Math.round(frame - (1 - fraction) * m.fps * 5),
        lane: Math.abs(x - 2560) <= 880 ? 'inner' : 'outer' });
      p.mobiles.delete(id);
    } else next.set(id, here);
  }
  p.previous = next;
}

function finish(key: string, m: Match, seats: Map<number, Player>): StrategyAnalysis {
  const players = [seats.get(0), seats.get(1)];
  check(players.every(p => p && p.detail.samples.length === Math.ceil(m.end / (m.fps * 5))),
    'Incomplete duel or missing state samples.');
  return {
    id: createHash('sha256').update('bar-duel:' + key).digest('hex').slice(0, 24),
    version: 'padl-duel-1', map: m.map, build: m.build, duration: m.duration,
    split: m.split, observed: (m.end - 1) / m.fps, strategies: [],
    players: players.map(p => p!.summary),
    detail: { fps: m.fps, engine: m.engine, date: m.date, dimensions: m.dimensions, players: players.map(p => p!.detail) },
  };
}

export async function* analyzePadl(lines: AsyncIterable<string>): AsyncGenerator<StrategyAnalysis> {
  let key = '', match: Match | undefined, lastFrame = -1, lastSeq = -1;
  const seats = new Map<number, Player>();
  const seen = new Map<number, string>();
  let bytes = 0;
  let entities = new Entities();
  for await (const line of lines) {
    check(line.length <= 65536, 'PADL record too large.');
    let parsed: unknown;
    try { parsed = JSON.parse(line); } catch { throw new AnalysisError('Invalid PADL JSON.'); }
    const r = object(parsed);
    check(r.schema_version === '0.1');
    const k = text(r.match_key, /^[a-zA-Z0-9_-]{1,96}$/);
    const frame = integer(r.frame);
    const seq = integer(r.seq);
    if (k !== key) {
      check(k > key && r.kind === 'MATCH', 'Missing match or unsorted stream.');
      if (match) yield finish(key, match, seats);
      key = k;
      match = header(r);
      lastFrame = lastSeq = -1;
      bytes = 0;
      entities = new Entities();
      seats.clear();
      seen.clear();
    }
    check(match && frame < match.end);
    bytes += Buffer.byteLength(line);
    check(bytes <= 16 * 1024 * 1024 && seen.size < 50000, 'Duel evidence too large.');
    if (seen.has(seq)) {
      check(seen.get(seq) === line, 'Conflicting PADL sequence.');
      continue;
    }
    check(frame > lastFrame || (frame === lastFrame && seq > lastSeq), 'Unsorted PADL evidence.');
    seen.set(seq, line);
    lastFrame = frame;
    lastSeq = seq;
    const seat = r.seat === null ? null : integer(r.seat, 1);
    if (r.kind === 'MATCH') check(seen.size === 1);
    else if (r.kind === 'PLAYER') {
      check(seat !== null && !seats.has(seat));
      seats.set(seat, player(r, seat));
    } else if (r.kind === 'STATE' || r.kind === 'EVENT') {
      if (seat === null && r.kind === 'EVENT' && r.event_type === 'DAMAGE') continue;
      const p = seat === null ? undefined : seats.get(seat);
      check(p, 'Unknown duel seat.');
      const seconds = frame / match.fps;
      if (r.kind === 'STATE') sample(r, p, match, frame, seconds, entities);
      else event(r, p, frame, seconds, match.dimensions, entities);
    }
  }
  check(match, 'Empty PADL stream.');
  yield finish(key, match, seats);
}
