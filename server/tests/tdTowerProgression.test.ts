import { readFileSync } from 'node:fs';
import { SKYFAIR_TOWERS, TD_BUILTIN_TOWERS } from '@within-reason/shared';
import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

const skyfair = SKYFAIR_TOWERS.map(id => {
  const file = new URL(`../../mutators/units/${id}/unit.json`, import.meta.url);
  const { td } = JSON.parse(readFileSync(file, 'utf8'));
  return `{id="${id}", category="${td.category}", cost=${td.cost}, counters={"${(td.counters ?? ['standard']).join('","')}"}}`;
}).join(',\n');

function runCore(options: string, test: string) {
  runLuaFixture(`
    gadget, gadgetHandler, UnitDefNames = {}, { IsSyncedCode = function() return true end }, {}
    local targets, projectiles = {}, {}
    function gadgetHandler:RegisterWeaponTarget(id) targets[id] = true end
    function gadgetHandler:RegisterProjectile(id) projectiles[id] = true end
    local td = { ValidateBuildPos = function(_, x, z) return true, x, z end }
    GG = { TD = td }
    VFS = {
      FileExists = function(path) return path == "luarules/configs/zzz_td_custom_packs.lua" end,
      Include = function(path)
        if VFS.FileExists(path) then
          return { towers = { ${skyfair}, {id="zzz_test_custom", category="basic", cost=100} } }
        end
        return dofile("mutators/tower-defense/" .. path)
      end,
    }
    local metal, rules, xp, position = 1000000, {}, {}, 0
    local gameRules, defs, reloads, nextID, failCreate = {}, {}, {}, 0, false
    Spring = {
      GetModOptions = function() return {td_mode="1", td_start_metal=metal, td_creep_team=2, ${options}} end,
      GetGameFrame = function() return 30 end,
      GetPlayerInfo = function(id) return "P"..id, true, id == 3, id end,
      GetPlayerList = function(team) return {team} end,
      GetTeamInfo = function(team) return team, nil, false, false, nil, team == 2 and 1 or 0 end,
      GetTeamResources = function() return metal end,
      UseTeamResource = function(_,_,cost) metal = metal - cost return true end,
      AddTeamResource = function(_,_,refund) metal = metal + refund end,
      SetGameRulesParam = function(k,v) gameRules[k] = v end,
      GetUnitRulesParam = function(uid,key) return rules[uid][key] end,
      SetUnitRulesParam = function(uid,key,value) rules[uid][key] = value end,
      GetUnitPosition = function() return position,0,0 end,
      GetUnitHealth = function() return 10000,10000 end,
      GetUnitExperience = function(uid) return xp[uid] end,
      SetUnitExperience = function(uid,exp) xp[uid] = exp end,
      GetUnitWeaponState = function(uid,slot,key) return reloads[uid][slot] end,
      SetUnitWeaponState = function(uid,slot,key,value)
        reloads[uid][slot] = type(key) == "table" and key.reloadFrame or value
      end,
      CreateUnit = function(def)
        if failCreate then return nil end
        nextID = nextID+1
        rules[nextID], defs[nextID], reloads[nextID] = {}, def, {}
        return nextID
      end,
      DestroyUnit = function(uid)
        assert(defs[uid])
        defs[uid] = nil
        gadget:UnitDestroyed(uid)
      end,
      GetUnitDefID = function(uid) return defs[uid] end,
      ValidUnitID = function(uid) return defs[uid] ~= nil or uid == 99 end,
    }
    UnitDefs = {}
    local function define(id,name,sensor,params)
      UnitDefs[id] = {id=id, name=name, weapons=sensor and {} or {{weaponDef=id}}, customParams=params}
      UnitDefNames[name] = UnitDefs[id]
    end
    local function evolvedName(id)
      local suffix = id:match("^zzz_td_twr_(.+)") or id:match("^zzz_skyfair_(.+)")
      if suffix then return "zzz_td_evo_"..suffix end
    end
    for i,tower in ipairs(VFS.Include("luarules/configs/zzz_td_catalog.lua").towerList) do
      local native = evolvedName(tower.id)
      define(i,tower.id,tower.isSensor,{td_evolved_def=native})
      if native then define(100+i,native,tower.isSensor,{td_base_tower=tower.id}) end
    end
    VFS.Include("luarules/gadgets/zzz_td_core.lua")
    gadget:Initialize()
    local function maxRank(id, lane)
      local uid = assert(td.BuildTower(id,0,0,0,lane))
      for rank=1,10 do assert(td.LevelUpTower(uid,lane)) end
      return uid, rules[uid]
    end
    local function hit(uid,domain,lane)
      -- Co-op creeps have path IDs even though towers have no defender lane.
      td.creeps[99] = {domains={domain},laneId=lane or "north",isStealth=domain=="stealth"}
      return gadget:UnitPreDamaged(99,1,2,100,false,nil,nil,uid,1,td.versus and lane-1 or 0)
    end
    ${test}
  `);
}

it('gives every stock and Skyfair tower a distinct evolution and supports custom towers', () => {
  runCore('', `
    local seen = {}
    assert(#td.catalog.towerList == ${TD_BUILTIN_TOWERS.length + SKYFAIR_TOWERS.length + 1})
    for _,tower in ipairs(td.catalog.towerList) do
      local uid, r = maxRank(tower.id)
      local cost = r.td_evolve_cost
      assert(cost == 2*tower.cost and r.td_rank == 10 and r.td_levelup_cost == 0, tower.id)
      local ok, name, spent, newUid = td.EvolveTower(uid)
      assert(ok and name and spent == cost, tower.id)
      local native = evolvedName(tower.id)
      if native then
        assert(newUid ~= uid and not defs[uid] and not td.towers[uid], tower.id)
        assert(defs[newUid] == UnitDefNames[native].id and td.towers[newUid].unitID == newUid, tower.id)
        assert(r.td_evolved_into == newUid and rules[newUid].td_evolved_from == uid, tower.id)
      else
        assert(newUid == uid and defs[uid] == UnitDefNames[tower.id].id, tower.id)
      end
      r = rules[newUid]
      assert(r.td_tower_id == tower.id and r.td_rank == 10 and xp[newUid] == xp[uid], tower.id)
      assert(not seen[name], tower.id)
      seen[name] = true
      local preview = '"evolutionName":"'..name..'","evolutionDescription":"'
      assert(gameRules.td_catalog_json:find(preview, 1, true), tower.id)
      assert(r.td_evolved == 1 and r.td_evolve_cost == 0, tower.id)
    end
  `);
});

it('accelerates paid ranks and charges once for the advertised combat upgrade, including resale', () => {
  runCore('', `
    local id = "zzz_td_twr_llt"
    local uid = assert(td.BuildTower(id,0,0,0))
    local r, start = rules[uid], metal
    assert(not td.EvolveTower(uid) and metal == start)
    local first, last
    for rank=1,10 do
      local before, preview = r.td_dmg_mult, r.td_next_dmg_mult
      assert(td.LevelUpTower(uid))
      assert(r.td_dmg_mult == preview and preview > before)
      first, last = first or preview-before, preview-before
    end
    assert(last > first and r.td_dmg_mult == 4 and hit(uid,"standard") == 400)
    td.RecordCreepKill(uid,td.creeps[99])
    td.BeginTowerWave(30)
    reloads[uid][1] = 120
    gadget:RecvLuaMsg("td_target:closest:"..uid,0)
    local cost, invested = r.td_evolve_cost, r.td_invested_metal
    metal = cost - 1
    local ok, reason = td.EvolveTower(uid)
    assert(not ok and reason == "insufficient_metal" and metal == cost-1 and r.td_evolved == 0)
    metal = cost
    gadget:RecvLuaMsg("td_evolve:"..uid, 3)
    assert(metal == cost)
    gadget:RecvLuaMsg("td_evolve:"..uid, 0)
    uid = assert(r.td_evolved_into)
    r = rules[uid]
    assert(r.td_kills == 1 and r.td_damage_dealt == 400)
    assert(r.td_wave_start_damage == 400 and reloads[uid][1] == 120)
    assert(td.ConsumeCreepLastAttacker(99) == uid and not td.ConsumeCreepLastAttacker(99))
    assert(r.td_target_mode == "closest" and td.towers[uid].targetMode == "closest")
    assert(metal == 0 and r.td_invested_metal == invested+cost)
    assert(hit(uid,"standard") == 520 and hit(uid,"fast") == 800)
    assert(td.GetTowerTelemetrySummary()[id].totalMetalInvested == invested+cost)
    metal = cost
    assert(not td.EvolveTower(uid) and metal == cost)
    local refund = math.floor((invested + cost)*0.75 + 0.5)
    assert(r.td_sell_refund == refund and td.SellTower(uid) and metal == cost+refund)
  `);
});

it.each([false, true])('credits shells in flight to a live evolved tower in versus=%s', (versus) => {
  runCore(versus ? 'td_variant="versus", td_team_lanes="0:1,1:2"' : '', `
    local lane = td.versus and 1 or nil
    local uid, r = maxRank("zzz_td_twr_guard", lane)
    assert(projectiles[defs[uid]])
    gadget:ProjectileCreated(42,uid)
    gadget:ProjectileCreated(43,uid)
    assert(td.EvolveTower(uid,lane))
    local evolved = assert(r.td_evolved_into)
    local function impact(projectile, targetLane, attacker)
      td.creeps[99] = {domains={"standard"},laneId=targetLane}
      return gadget:UnitPreDamaged(99,1,2,100,false,nil,projectile,attacker,nil,nil)
    end
    local rejected = td.versus and 0 or 100
    if td.versus then assert(impact(42,2) == 0) end
    assert(impact(42,1) == 540 and td.ConsumeCreepLastAttacker(99) == evolved)
    assert(impact(43,1,uid) == 540 and rules[evolved].td_damage_dealt == 1080)
    gadget:ProjectileDestroyed(42)
    assert(impact(42,1) == rejected)
    assert(td.SellTower(evolved,lane))
    assert(impact(43,1) == rejected)
  `);
});

it('retains stronger organic ranks while blocking evolution messages when disabled', () => {
  runCore('td_tower_evolutions="0"', `
    local uid = assert(td.BuildTower("zzz_td_twr_llt",0,0,0))
    local start, r = metal, rules[uid]
    assert(not gameRules.td_catalog_json:find("evolutionName"))
    assert(targets[defs[uid]] and not targets[UnitDefNames.zzz_td_evo_llt.id])
    assert(not next(projectiles))
    xp[uid] = td.catalog.rankThresholds[10]
    gadget:GameFrame(30)
    assert(r.td_rank == 10 and r.td_dmg_mult == 4 and r.td_evolve_cost == 0)
    gadget:RecvLuaMsg("td_evolve:"..uid, 0)
    assert(not td.EvolveTower(uid) and r.td_evolved == 0 and metal == start)
  `);
});

it('extends Lantern House detection and applies the strongest co-op aura until sold', () => {
  runCore('', `
    local gun = assert(td.BuildTower("zzz_td_twr_llt",0,0,0))
    local lantern, r = maxRank("zzz_skyfair_lanternhouse")
    position = r.td_detector_radius + 1
    rules[99] = {}
    td.creeps[99] = {isStealth=true, laneId="north"}
    td.RegisterStealthCreep(99)
    gadget:GameFrame(30)
    assert(not td.creeps[99].revealed)
    assert(td.EvolveTower(lantern))
    lantern = assert(r.td_evolved_into)
    r = rules[lantern]
    assert(td.creeps[99].revealed and r.td_detector_radius >= position)
    assert(math.abs(hit(gun,"standard") - 115) < 0.001 and hit(gun,"stealth") == 150)
    local beacon = maxRank("zzz_td_twr_sensor")
    assert(td.EvolveTower(beacon))
    beacon = assert(rules[beacon].td_evolved_into)
    assert(hit(gun,"standard") == 120 and hit(gun,"stealth") == 150)
    assert(td.SellTower(lantern) and hit(gun,"stealth") == 120)
    assert(td.SellTower(beacon) and hit(gun,"standard") == 100)
  `);
});

it('respects Versus ownership, lane balances and non-stacking detector coverage', () => {
  runCore('td_variant="versus", td_team_lanes="0:1,1:2"', `
    local a,b = td.lanes[1],td.lanes[2]
    local own = assert(td.BuildTower("zzz_td_twr_llt",0,0,0,1))
    for _,id in ipairs({defs[own],UnitDefNames.zzz_td_evo_llt.id}) do
      assert(targets[id] and projectiles[id])
    end
    local other = assert(td.BuildTower("zzz_td_twr_llt",0,0,0,2))
    local uid, r = maxRank("zzz_td_twr_sensor",1)
    local startA, startB, cost = a.metal, b.metal, r.td_evolve_cost
    assert(r.td_detector_radius > 650)
    local msg = "td_evolve:"..uid
    gadget:RecvLuaMsg(msg,1)
    assert(r.td_evolved == 0 and a.metal == startA and b.metal == startB)
    local radius = r.td_detector_radius
    gadget:RecvLuaMsg(msg,0)
    local newUid = assert(r.td_evolved_into)
    r = rules[newUid]
    assert(not a.units[uid] and a.units[newUid] and r.td_lane == 1)
    assert(not td.sensorTowers[uid] and td.sensorTowers[newUid] == td.towers[newUid])
    assert(r.td_detector_radius > radius and a.metal == startA-cost and b.metal == startB)
    local second = maxRank("zzz_td_twr_sensor",1)
    assert(td.EvolveTower(second,1))
    position = r.td_detector_radius-1
    assert(hit(own,"standard",1) == 120 and hit(other,"standard",2) == 100)
    position = r.td_detector_radius+1
    assert(hit(own,"standard",1) == 100)
  `);
});

it('keeps the original tower and its investment when the engine cannot create the new unit', () => {
  runCore('', `
    local id = "zzz_td_twr_llt"
    local uid, r = maxRank(id)
    local before, invested, cost = metal, r.td_invested_metal, r.td_evolve_cost
    failCreate = true
    assert(not td.EvolveTower(uid))
    assert(metal == before and td.GetTowerTelemetrySummary()[id].totalMetalInvested == invested)
    assert(defs[uid] and not r.td_evolved_into and r.td_evolved == 0 and r.td_evolve_cost == cost)
    assert(r.td_invested_metal == invested and hit(uid,"standard") == 400)
    failCreate = false
    assert(td.EvolveTower(uid) and metal == before-cost)
  `);
});
