// Recoil numeric observer channels -> PADL v0.1. Unit IDs are local to the
// simulation and are qualified by creation ordinal because the engine reuses IDs.
const roles = new Map();
for (const [role, names] of Object.entries({
  commander: 'com', 'economy.extractor': 'mex moho amex expmex', 'economy.generator': 'solar advsol win geo fus afus tide',
  'factory.vehicle': 'vp avp', 'factory.bot': 'lab alab', 'factory.air': 'ap aap', 'factory.naval': 'sy asy',
  'builder.mobile': 'ck cv ca ack acv aca cs acs', 'support.reclaim': 'rectr necro',
  'combat.scout': 'fav flea peep figs fich', 'combat.raider': 'ak pw flash gator',
  'combat.assault': 'stump raid thud ham warrior war riot levlr', 'combat.skirmisher': 'rock storm',
  'combat.artillery': 'art arty wolverine', 'combat.aa': 'sam mist jeth crash',
  'defence.static': 'llt hlt rl sentry guard punish beamer hllt tl viper popup',
})) for (const name of names.split(' ')) roles.set(name, role);

function role(name) {
  return roles.get(name.slice(3)) ?? 'other';
}

function def(name) {
  if (name === '-') return null;
  if (!/^[a-z0-9_]{1,80}$/.test(name)) throw new Error('Invalid unit definition');
  return name;
}

export function padl(lines, { match, players }) {
  const rows = lines.map(l => l.trim().split(/\s+/)).filter(r => +r[0] <= 10800 && !r.join(' ').includes('xmas'));
  const [width, height, fps] = (rows.find(r => r[1] === 'MAP') ?? []).slice(2).map(Number);
  if (fps !== 30 || !width || !height) throw new Error('Missing map geometry or incompatible simulation speed');
  const position = (x,z) => x === '-' ? null : { x: +x, z: +z, nx: +(+x/width).toFixed(5), nz: +(+z/height).toFixed(5) };
  const records = [];
  function add(kind, seat, frame, data) {
    const record = { schema_version: '0.1', kind, match_key: match.match_key, seat, frame, seq: records.length, ...data };
    records.push(record);
    return record;
  }
  add('MATCH', null, 0, {
    ...match, fps, dimensions: [width, height], observed_until: 10801, mode: 'Duel', ranked: true,
    inclusion: 'screened', extractor: 'public-duel-1', taxonomy: 'bar-1', stop: 'six-minute cutoff',
    coverage: { states: '5s', orders: 'UnitCommand', damage: 'positive team damage', positions: '5s',
      visibility: 'engine', cancel: null, reclaim_income: null, overflow: null },
    missing_intervals: [], repeat_equal: null,
  });
  const observer = new Map();
  for (const team of [0,1]) {
    const ally = Number(rows.find(r => r[1] === 'ALLY' && +r[2] === team)?.[3]);
    const spawn = rows.find(r => r[0] === '0' && r[1] === 'F' && +r[2] === team && /^(arm|cor)com$/.test(r[4]));
    if (!spawn || ![0,1].includes(ally) || observer.has(ally)) throw new Error('Expected two opposing stock commanders');
    observer.set(ally,team);
    add('PLAYER',team,0,{ ...players[team], team, ally, faction: spawn[4].slice(0,3), spawn: position(spawn[5],spawn[6]) });
  }

  const units = new Map();
  const ref = id => units.get(id)?.subject_id ?? null;
  const states = [new Map(), new Map()];
  const completed = [0,0];
  const damage = new Map();
  let previous = 0;
  for (const r of rows) {
    const f = +r[0], kind = r[1], t = +r[2], id = r[3];
    if (!Number.isInteger(f) || f < previous) throw new Error('Unordered observation');
    previous = f;
    if (kind === 'MAP' || kind === 'ALLY') continue;
    if (![0,1].includes(t)) throw new Error('Unexpected team');
    const event = (event_type, seat, data) => add('EVENT', seat, f, { event_type, source: 'Recoil', visibility: 'observer', ...data });
    const unit = units.get(id);
    if (['C','F','D'].includes(kind)) {
      if (!/^\d{1,10}$/.test(id)) throw new Error('Invalid unit ID');
      if (!unit && kind !== 'C') throw new Error('Missing unit creation');
      const name = def(r[4]);
      const generation = (unit?.generation ?? 0) + 1;
      const data = {
        subject_id: kind === 'C' ? id + '.' + generation : ref(id), unit_def: name, role: role(name),
        position: position(r[5],r[6]), metal_cost: +r[9], factory: r[7] === '1', mobile_armed: r[8] === '1',
        builder_id: kind === 'C' ? ref(r[10]) : unit.builder_id,
      };
      if (kind === 'C') units.set(id,{ ...data, generation });
      if (kind === 'D') data.killer_id = ref(r[10]);
      if (kind === 'F' && data.role === 'economy.extractor') completed[t]++;
      event({ C: 'START_BUILD', F: 'FINISH_BUILD', D: 'DESTROY' }[kind], t, data);
    } else if (kind === 'ORDER' && unit) {
      event(kind,t,{ actor_id: ref(id), command: +r[4], build_def: def(r[5]), position: position(r[6],r[7]),
        target_id: ref(r[8]), shift: r[9] === '1', lua: r[10] === '1' });
    } else if (kind === 'TRANSFER') {
      event(kind,t,{ subject_id: ref(id), from_team: +r[4] });
    } else if (/^(RADAR|LOS)_(ENTER|EXIT)$/.test(kind) && unit) {
      event(kind,observer.get(+r[4]),{ subject_id: ref(id) });
    } else if (kind === 'DAMAGE') {
      const owner = ['0','1'].includes(r[5]) ? +r[5] : null;
      const key = [ref(r[4]),ref(id),Math.floor(f/fps),r[7],owner,t,r[9]].join(':');
      if (!damage.has(key)) damage.set(key,event(kind,owner,{
        actor_id: ref(r[4]), target_id: ref(id), target_team: t, target_def: def(r[8]), target_role: role(r[8]),
        unit_def: def(r[9]), position: position(r[10],r[11]), paralyzer: r[7] === '1', amount: 0, hits: 0,
      }));
      const hit = damage.get(key);
      hit.amount += +r[6];
      hit.hits++;
      hit.last_frame = f;
    } else if (kind === 'metal' || kind === 'energy') {
      if (!states[t].has(f)) states[t].set(f, add('STATE', t, f, {
        roles: {}, extractors_completed: completed[t], extractors_alive: 0, army_metal: 0, commander: null,
        factory_building: 0, factory_not_building: 0, builders_building: 0, positions: [],
      }));
      const state = states[t].get(f);
      if (state[kind]) throw new Error('Duplicate resource sample');
      state[kind] = { stock: +r[3], storage: +r[4], demand: +r[5], income: +r[6], use: +r[7], reclaim: null, overflow: null };
    } else if (kind === 'POS' && unit) {
      const state = states[t].get(f);
      const pos = position(r[5],r[6]);
      const full = r[7] === '1';
      state.positions.push([ref(id),pos,full,+r[8],ref(r[9]),+r[10]]);
      if (!full) continue;
      state.roles[unit.role] = (state.roles[unit.role] ?? 0) + 1;
      if (unit.role === 'commander') state.commander = pos;
      else if (unit.role === 'economy.extractor') state.extractors_alive++;
      else if (unit.mobile_armed) state.army_metal += unit.metal_cost;
      if (unit.factory) state[r[9] === '-1' ? 'factory_not_building' : 'factory_building']++;
      else if (r[9] !== '-1') state.builders_building++;
    }
  }
  for (const team of states) {
    for (let frame=0; frame<=10800; frame+=150) {
      const state = team.get(frame);
      if (!state?.metal || !state?.energy) throw new Error('Missing five-second snapshot');
    }
  }
  return records;
}
