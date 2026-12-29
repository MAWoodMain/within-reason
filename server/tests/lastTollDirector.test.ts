import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

// Exercise the shipped director with a short two-stage scenario. Both stages
// use the same caption so an obsolete button is distinguishable only by revision.
function runDirector(checks: string, mission = 1): void {
  runLuaFixture(`
    local rules, orders, results = {}, {}, {}
    local stopped, ticks = 0, 0
    local function noop() end
    local missionApi
    local function scenario(m)
      missionApi=m
      return function()
        if m.action then
          orders[#orders + 1] = m.action
          if m.stage == 2 then m.win() return end
          m.advance()
        end
        m.show("Send the next crew", nil, nil, "Dispatch", m.stage == 1 and "Divert" or nil)
      end
    end
    local mission = ${mission}
    VFS = {Include = function(path)
      if path == "luarules/configs/zzz_lt_layouts.lua" then return {[mission]={}} end
      if path == "luarules/configs/zzz_lt_timing.lua" then return dofile("mutators/last-toll/"..path) end
      if path == "luarules/configs/zzz_lt_act"..math.ceil(mission/3)..".lua" then return {[mission]=scenario} end
      assert(path == "luarules/configs/zzz_lt_enemy.lua", path)
      return {new = function()
        return {
          tick = function() ticks = ticks + 1 end,
          stop = function() stopped = stopped + 1 end,
        }
      end}
    end}
    CMD = {ANY = -1}
    UnitDefs = {{customParams = {iscommander = true}}}
    gadget = {}
    gadgetHandler = {IsSyncedCode = function() return true end, RegisterAllowCommand = noop}
    Spring = {
      GetModOptions = function() return {lt_enabled="1", lt_mission=tostring(mission), lt_enemy_team="2"} end,
      GetTeamList = function(ally) return ally == 0 and {0,1} or {2} end,
      GetTeamInfo = function(team) return team, 0, false, team == 2 end,
      GetGaiaTeamID = function() return 3 end,
      GetTeamUnits = function() return {} end,
      GetPlayerList = function() return {0,1,2} end,
      GetPlayerInfo = function(id)
        -- The spectator is watching an allied team and must still be excluded.
        return "observer-" .. id, true, id == 2, id % 2, 0
      end,
      GetUnitAllyTeam = function() return 0 end,
      SetGameRulesParam = function(key, value) rules[key] = value end,
      SetTeamResource = noop, AddTeamResource = noop,
      GameOver = function(winners) results[#results + 1] = winners[1] end,
    }
    dofile("mutators/last-toll/luarules/gadgets/zzz_lt_director.lua")
    gadget:Initialize()
    gadget:UnitFinished(10, 1, 0)
    gadget:UnitFinished(11, 1, 1)
    local function act(player, revision, slot)
      return gadget:RecvLuaMsg("lt:act:" .. revision .. ":" .. slot, player)
    end
    local function begin()
      assert(gadget:RecvLuaMsg("lt:skip", 0))
      assert(gadget:RecvLuaMsg("lt:skip", 1))
      gadget:GameFrame(1)
      assert(rules.lt_phase == 2 and rules.lt_stage == 1)
    end
    ${checks}
  `);
}

it('counts only active allied players for the introductory skip vote', () => {
  runDirector(`
    assert(not gadget:RecvLuaMsg("lt:skip", 2))
    assert(gadget:RecvLuaMsg("lt:skip", 0))
    assert(gadget:RecvLuaMsg("lt:skip", 0))
    gadget:GameFrame(1)
    assert(rules.lt_phase == 1 and rules.lt_votes == 1 and rules.lt_voters == 2 and ticks == 0)
    assert(not act(1, rules.lt_revision, 1))
    assert(gadget:RecvLuaMsg("lt:skip", 1))
    gadget:GameFrame(2)
    assert(rules.lt_phase == 2 and rules.lt_since == 2 and ticks == 1)
    assert(not gadget:RecvLuaMsg("lt:skip", 1))
    assert(not act(2, rules.lt_revision, 1))
  `);
});

it('dispatches once per revision and rejects stale or unavailable actions through victory', () => {
  runDirector(`
    begin()
    local first = rules.lt_revision
    assert(act(1, first, 2))
    assert(not act(1, first, 2) and not act(0, first, 1))
    gadget:GameFrame(16)
    assert(#orders == 1 and orders[1] == 2 and rules.lt_stage == 2)
    local second = rules.lt_revision
    assert(second > first and rules.lt_action == "Dispatch")
    assert(not act(0, first, 1) and not act(0, second, 2))
    assert(act(0, second, 1))
    gadget:GameFrame(31)
    assert(rules.lt_phase == 3 and stopped == 1 and #orders == 2 and orders[2] == 1)
    assert(not act(0, rules.lt_revision, 1))
    assert(#results == 0)
    gadget:GameFrame(31 + 18 * 30)
    gadget:GameFrame(32 + 18 * 30)
    assert(#results == 1 and results[1] == 0 and stopped == 1)
  `);
});

it('keeps playing after one commander dies and prioritizes last commander loss over a pending win', () => {
  runDirector(`
    begin()
    gadget:UnitDestroyed(10, 1, 0)
    assert(act(1, rules.lt_revision, 1))
    gadget:GameFrame(16)
    assert(rules.lt_phase == 2 and rules.lt_stage == 2)
    assert(act(1, rules.lt_revision, 1))
    gadget:UnitDestroyed(11, 1, 1)
    gadget:GameFrame(31)
    assert(rules.lt_phase == 4 and #orders == 1 and stopped == 1)
    assert(#results == 0)
    gadget:GameFrame(31 + 6 * 30)
    gadget:GameFrame(32 + 6 * 30)
    assert(#results == 1 and results[1] == 1 and stopped == 1)
  `);
});

it('releases all nine films and ends the match on the exact final frame', () => {
  for (let mission = 1; mission <= 9; mission++) {
    runDirector(`
      local timing = dofile("mutators/last-toll/luarules/configs/zzz_lt_timing.lua")[mission]
      local release = 1 + timing.intro * 30
      gadget:GameFrame(1)
      gadget:GameFrame(release - 1)
      assert(rules.lt_phase == 1 and ticks == 0)
      gadget:GameFrame(release)
      assert(rules.lt_phase == 2 and rules.lt_since == release)
      assert(act(0, rules.lt_revision, 1))
      gadget:GameFrame(release + 15)
      assert(act(1, rules.lt_revision, 1))
      gadget:GameFrame(release + 30)
      local last = release + 30 + timing.victory * 30
      gadget:GameFrame(last - 1)
      assert(rules.lt_phase == 3 and #results == 0)
      gadget:GameFrame(last)
      assert(#results == 1 and results[1] == 0)
    `, mission);
  }
});

it('locates the furthest allied construction without counting an unfinished or out-of-ring factory', () => {
  runDirector(`
    begin()
    UnitDefNames={zzz_votive_arsenal={id=8}}
    local progress={[21]=0.33,[22]=0.77}
    Spring.GetTeamUnitsByDefs=function(team,def)
      assert(def==8 and team<2)
      return {21+team}
    end
    Spring.GetUnitHealth=function(id) return 100,100,0,0,progress[id] end
    Spring.GetUnitPosition=function(id) return (id-21)*800,0,80 end
    local site,fraction=missionApi.construction("arsenal")
    assert(site==22 and fraction==0.77 and not missionApi.built("arsenal"))
    progress[22]=1
    assert(missionApi.built("arsenal")==22)
    assert(not missionApi.built("arsenal",{0,80},400))
    progress[21]=1
    assert(missionApi.built("arsenal",{0,80},400)==21)
  `,2);
});

it('requires a completed ground escort and an uncontested arrival ring', () => {
  runDirector(`
    begin()
    UnitDefs[2]={speed=70}
    UnitDefs[3]={speed=120,canFly=true}
    UnitDefs[4]={speed=0,isBuilding=true}
    local progress, enemy = 0.98, false
    Spring.GetUnitsInCylinder=function() return enemy and {2,3,4,5} or {2,3,4} end
    Spring.GetUnitTeam=function(id) return id==5 and 2 or 1 end
    Spring.GetUnitDefID=function(id) return id==5 and 2 or id end
    Spring.GetUnitHealth=function(id) return 10,10,0,0,id==2 and progress or 1 end
    local function check(clear, escort)
      local free, friendly=missionApi.clear({100,150},340)
      assert(free==clear and friendly==escort)
    end
    check(true,false)
    progress=1
    check(true,true)
    enemy=true
    check(false,false)
  `, 2);
});
