import { tdVfs } from './tdFixture.js';
import { readFileSync, readdirSync } from 'node:fs';
import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

const config = tdVfs + `
  Game = { gameSpeed = 30 }
  local p = dofile("mutators/tower-defense/luarules/configs/zzz_td_progression.lua")
  local catalog = dofile("mutators/tower-defense/luarules/configs/zzz_td_catalog.lua")
`;

it('increases the gains from each rank for weapons and detector coverage', () => {
  runLuaFixture(config + `
    local damage, radius = p.damageByRank, p.radius
    assert(damage[0] == 1 and damage[catalog.MAX_RANK] == 4)
    assert(radius(650,0) == 650 and radius(650,catalog.MAX_RANK) == 1138)
    local lastDamage, lastRadius = 0, 0
    for i = 1,catalog.MAX_RANK do
      local dd = damage[i] - damage[i-1]
      local dr = radius(650,i) - radius(650,i-1)
      assert(dd > lastDamage and dr > lastRadius, i)
      lastDamage, lastRadius = dd, dr
    end
  `);
});

it('exercises every Classic and Skyfair specialization and the custom tower fallbacks', () => {
  const units = new URL('../../mutators/units/', import.meta.url);
  const skyfair = readdirSync(units)
    .filter(id => id.startsWith('zzz_skyfair_'))
    .map(id => JSON.parse(readFileSync(new URL(`${id}/unit.json`, units), 'utf8')))
    .filter(unit => unit.td.role === 'tower')
    .map(unit => JSON.stringify(unit.id));
  runLuaFixture(config + `
    local pending = {}
    for _, tower in ipairs(catalog.towerList) do pending[tower.id] = true end
    for _, id in ipairs({${skyfair.join(',')}}) do pending[id] = true end
    local function testTower(id)
      assert(pending[id], id)
      pending[id] = nil
      return p.evolutionFor({id=id})
    end

    local ordinary = {domains={"standard"}, creepDef={tier=2}}
    local function check(id, normal, boosted, target, hp)
      local evo = testTower(id)
      assert(p.hitMultiplier(evo, ordinary, 0.5, 1) == normal, id)
      assert(p.hitMultiplier(evo, target or ordinary, hp or 0.5, 1) == boosted, id)
    end
    local heavy = {creepDef={tier=3}}
    check("zzz_td_twr_llt", 1.30, 2.00, {domains={"air","fast"}})
    check("zzz_td_twr_twin", 1.35, 1.85, nil, 0.40)
    check("zzz_td_twr_hlt", 1.30, 1.85, nil, 0.75)
    check("zzz_td_twr_guard", 1.35, 2.10, {domains={"swarm"}})
    check("zzz_td_twr_pb", 1.30, 1.85, {domains={"standard","armored"}})
    check("zzz_td_twr_vipe", 1.25, 2.15, nil, 0.40)
    check("zzz_td_twr_anni", 1.25, 1.90, {isBoss=true})
    check("zzz_td_twr_cir", 1.35, 2.00, nil, 0.40)
    check("zzz_td_twr_mercury", 1.30, 1.90, heavy)
    check("zzz_skyfair_springneedle", 1.35, 2.00, {splitDepth=1})
    check("zzz_skyfair_confettimortar", 1.35, 2.05, {creepDef={splitInto={count=2}}})
    check("zzz_skyfair_rivetpress", 1.30, 1.85, heavy)
    check("zzz_skyfair_kitereel", 1.30, 1.95, nil, 0.75)
    check("zzz_skyfair_skylance", 1.30, 2.00, heavy)

    local doom = testTower("zzz_td_twr_doom")
    assert(p.hitMultiplier(doom, ordinary, 1, 1) == 1.25)
    assert(p.hitMultiplier(doom, ordinary, 0.5, 1) == 1.625)
    assert(p.hitMultiplier(doom, ordinary, 0, 1) == 2)

    local function mark(id, initial, frames)
      local evo, target = testTower(id), {}
      assert(p.hitMultiplier(evo, target, 1, 10) == initial, id)
      assert(p.hitMultiplier(nil, target, 1, 10+frames-1) == 1.20, id)
      assert(p.hitMultiplier(nil, target, 1, 10+frames) == 1, id)
    end
    mark("zzz_td_twr_claw", 1.40, 60)
    mark("zzz_td_twr_pun", 1.25, 120)
    mark("zzz_td_twr_flak", 1.35, 90)
    mark("zzz_skyfair_spoolspinner", 1.35, 60)

    local sensor = testTower("zzz_td_twr_sensor")
    local lantern = testTower("zzz_skyfair_lanternhouse")
    assert(sensor.aura == 1.20 and p.radius(650,10,sensor) == 1365)
    assert(lantern.aura == 1.15 and lantern.stealthAura == 1.50 and p.radius(650,10,lantern) == 1365)
    assert(not next(pending), next(pending))

    local custom = p.evolutionFor({id="zzz_custom"})
    assert(p.hitMultiplier(custom, ordinary, 1, 1) == 1.55)
    local detector = p.evolutionFor({id="zzz_custom_detector", isSensor=true})
    assert(detector.aura == 1.20 and p.radius(400,10,detector) == 840)
  `);
});

it('refreshes exposure without stacking it or shortening a longer mark', () => {
  runLuaFixture(config + `
    local artillery = p.evolutionFor({id="zzz_td_twr_pun"})
    local claw = p.evolutionFor({id="zzz_td_twr_claw"})
    local target = {}
    p.hitMultiplier(artillery, target, 1, 10)
    assert(p.hitMultiplier(claw, target, 1, 20) == 1.4 * 1.2)
    assert(p.hitMultiplier(nil, target, 1, 129) == 1.2)
    p.hitMultiplier(claw, target, 1, 129)
    assert(p.hitMultiplier(nil, target, 1, 188) == 1.2)
    assert(p.hitMultiplier(nil, target, 1, 189) == 1)
  `);
});
