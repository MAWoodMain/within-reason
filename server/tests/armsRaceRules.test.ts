import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

it('enforces the era at both order and creation time and accepts one pick per active commander', () => {
  runLuaFixture(`
    gadget, CMD, Game = {}, {BUILD=-1}, {gameSpeed=30}
    gadgetHandler = {
      IsSyncedCode=function() return true end,
      RegisterAllowCommand=function(_,cmd) assert(cmd==CMD.BUILD) end,
    }
    VFS = { Include=function(path) return dofile("mutators/arms-race/"..path) end }
    UnitDefs = {
      {name="armflash", buildOptions={}},
      {name="armap", buildOptions={}, customParams={restrictions_inclusion="_noair_"}},
      {name="armack", buildOptions={1,2,3,4,5,6}, customParams={techlevel="2"}},
      {name="corkorg", buildOptions={}, customParams={techlevel="3"}},
      {name="legsilo", buildOptions={}, customParams={unitgroup="nuke"}},
      {name="corbuzz", buildOptions={}, customParams={restrictions_inclusion="_nolrpc_noendgamelrpc_"}},
    }
    local era, blocks, picks = nil, {}, {}
    GG = { BuildBlocking = {
      AddBlockedUnit=function(id,team,key)
        assert(key=="armsrace" and team~=3)
        blocks[team*10+id]=true
      end,
      RemoveBlockedUnit=function(id,team,key)
        assert(key=="armsrace" and blocks[team*10+id])
        blocks[team*10+id]=nil
      end,
    } }
    Spring = {
      GetTeamList=function() return {0,1,2,3} end,
      GetGaiaTeamID=function() return 3 end,
      GetPlayerInfo=function(p) return "Test",p~=4,p==5,p>=4 and 0 or p end,
      GetTeamInfo=function(team) return team,0,team==1,team==2 end,
      GetTeamUnits=function() return {} end,
      AddTeamResource=function() end,
      SetGameRulesParam=function(k,v) assert(k=="wr_ar_era") era=v end,
      SetTeamRulesParam=function(t,k,v) picks[t..k]=v end,
    }
    VFS.Include("luarules/gadgets/zzz_arms_race.lua")
    gadget:Initialize()
    for stage=1,6 do
      if stage>1 then
        gadget:GameFrame((stage-1)*9000-1)
        assert(era==stage-1)
        gadget:RecvLuaMsg("wr_ar_pick:"..stage..":1",0)
      end
      gadget:GameFrame((stage-1)*9000)
      assert(era==stage)
      for id=1,6 do
        assert(gadget:AllowCommand(101,3,0,-id)==(id<=stage))
        assert(gadget:AllowUnitCreation(id)==(id<=stage))
        for team=0,2 do assert((not blocks[team*10+id])==(id<=stage)) end
      end
      if stage>1 then
        local key="wr_ar_pick_"..stage
        local msg="wr_ar_pick:"..stage..":"
        assert(picks[2 .. key]) -- bot
        for _,p in ipairs({1,3,4,5}) do gadget:RecvLuaMsg(msg.."1",p) end
        gadget:RecvLuaMsg(msg.."4",0)
        assert(not picks[0 .. key] and not picks[1 .. key] and not picks[3 .. key])
        gadget:RecvLuaMsg(msg.."2",0)
        gadget:RecvLuaMsg(msg.."3",0)
        assert(picks[0 .. key]==2)
      end
    end
    gadget:GameFrame(54000)
    assert(era==6 and not next(blocks))
  `);
});
