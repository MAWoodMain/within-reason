import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

// Exercise both production gadgets, including the JSON sent to the elected
// client. Stand in for the battlefield so each objective can finish on cue.
const fixture = String.raw`
  gadget, GG, CMD = {}, {}, {ANY=-1}
  gadgetHandler = { IsSyncedCode=function() return true end, RegisterAllowCommand=function() end }
  UnitDefs = { [1]={name="zzz_votive_commander", customParams={iscommander=true}} }
  local options = {lt_enabled=1, lt_mission=1, lt_enemy_team=1}
  local frame, spectator, result = 0, false, nil
  local packets = {}
  local function noop() end
  function SendToUnsynced(key, json)
    assert(key=="WR_TelemetryPayload")
    packets[#packets+1]=json
  end
  Spring = {
    GetModOptions=function() return options end,
    GetGameFrame=function() return frame end,
    GetTeamList=function(ally) if ally then return {ally} end return {1,0,2} end,
    GetGaiaTeamID=function() return 2 end,
    GetTeamInfo=function() return 1,0,false,true end,
    GetTeamUnits=function() return {} end,
    GetUnitAllyTeam=function() return 0 end,
    GetPlayerList=function() return {0} end,
    GetPlayerInfo=function() return "private name",true,spectator,0,0 end,
    SetGameRulesParam=noop, AddTeamResource=noop, SetTeamResource=noop,
    AreTeamsAllied=function(a,b) return a==b end,
    GameOver=function(winners) result=winners[1] end,
  }
  local telemetry = gadget
  dofile("mutators/features/telemetry/luarules/gadgets/zzz_wr_telemetry.lua")
  local function director()
    VFS = {Include=function(path)
      if path:match("enemy.lua$") then
        return {new=function() return {tick=noop, stop=noop, lost=noop} end}
      end
      if path:match("timing.lua$") then return dofile("mutators/last-toll/" .. path) end
      if path:match("layouts.lua$") then return {{}} end
      return {function(m)
        return function()
          if m.time==8.5 or m.time==39 then m.advance() end
          if m.time==47.5 then m.win() end
        end
      end}
    end}
    gadget={}
    dofile("mutators/last-toll/luarules/gadgets/zzz_lt_director.lua")
    gadget:Initialize()
    gadget:UnitFinished(10,1,0)
  end
  local function tick(f)
    frame=f
    gadget:GameFrame(f)
  end
  local function check(index, body)
    assert(packets[index] and packets[index]:find(body,1,true), packets[index] or "missing snapshot")
  end
`;

it('sends cumulative snapshots at transitions and during play, excluding the intro and closing film', () => {
  runLuaFixture(fixture + `
    telemetry:Initialize()
    director()
    telemetry:UnitCreated(10,1,0)
    telemetry:UnitFinished(10,1,0)
    tick(1)
    assert(#packets==0)
    local start=1051
    tick(start)
    check(1,'"campaign":{"completedStages":0,"stageSeconds":[0]}')
    tick(start+255)
    check(2,'"campaign":{"completedStages":1,"stageSeconds":[8,0]}')
    tick(start+900)
    check(3,'"campaign":{"completedStages":1,"stageSeconds":[8,21]}')
    tick(start+1170)
    check(4,'"campaign":{"completedStages":2,"stageSeconds":[8,30,0]}')
    telemetry:UnitDestroyed(12,3,1,10,1,0)
    tick(start+1425)
    assert(result==nil and #packets==5)
    check(5,'"campaign":{"completedStages":3,"stageSeconds":[8,30,8]}')
    check(5,'"units":[{"finished":1,"kills":1,"lost":0,"team":0},{"finished":0,"kills":0,"lost":1,"team":1}]')
    check(5,'"customUnitsBuiltCount":1')
    check(5,'"gameMode":"lasttoll"')
    check(5,'"gameFrame":2476')
    assert(not packets[5]:find("private name") and not packets[5]:find("winner"))
    tick(start+1425+540)
    assert(result==0)
    telemetry:GameOver({result})
    assert(#packets==5)
    telemetry:Shutdown()
    assert(not GG.WR_EmitCampaign)
  `);
});

it('retains the partial stage on commander loss, including after an intro skip', () => {
  runLuaFixture(fixture + `
    telemetry:Initialize()
    director()
    assert(gadget:RecvLuaMsg("lt:skip",0))
    tick(1)
    tick(256)
    gadget:UnitDestroyed(10,1,0)
    tick(360)
    check(3,'"campaign":{"completedStages":1,"failure":"commanders","stageSeconds":[8,3]}')
    tick(540)
    assert(result==1)
  `);
});

it('records no stage time if the crew resigns during the opening', () => {
  runLuaFixture(fixture + `
    telemetry:Initialize()
    director()
    tick(1)
    spectator=true
    gadget:PlayerChanged(0)
    tick(2)
    check(1,'"campaign":{"completedStages":0,"failure":"resigned","stageSeconds":[]}')
  `);
});

it('keeps campaign objectives playable with telemetry absent and leaves Standard reports alone', () => {
  runLuaFixture(fixture + `
    director()
    tick(1051)
    tick(1051+255)
    tick(1051+1170)
    tick(1051+1425)
    tick(1051+1425+540)
    assert(result==0 and #packets==0)
    options={}
    telemetry:Initialize()
    assert(not GG.WR_EmitCampaign)
    telemetry:GameOver({1})
    check(1,'"gameMode":"standard"')
    check(1,'"winner":1')
    assert(not packets[1]:find("campaign"))
  `);
});
