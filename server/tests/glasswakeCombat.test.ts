import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

it('locks the Crown strike to a dodgeable ground position and excludes swarm and Gaia', () => {
  runLuaFixture(`
    Game = { gameSpeed = 30 }
    local rules, damage, comX = {}, {}, 1300
    local boss = 99
    Spring = {
      GetUnitPosition = function(id)
        if id == boss then return 0, 0, 0 end
        if id == 1 then return comX, 0, 50 end
        return 900, 0, 0
      end,
      SetGameRulesParam = function(name, value, access)
        assert(access.public)
        rules[name] = value
      end,
      GetGroundHeight = function() return 0 end,
      SpawnCEG = function() end,
      GetUnitsInCylinder = function(x, z, radius)
        assert(x == 600 and z == 50 and radius == rules.gw_radius)
        assert(comX > x + radius)
        return { 3, 4, 5 }
      end,
      GetUnitAllyTeam = function(id) return id - 3 end,
      AddUnitDamage = function(id, amount, paralyze, attacker)
        assert(attacker == boss and paralyze == 0)
        damage[id] = (damage[id] or 0) + amount
      end,
    }
    local pulse = dofile("mutators/glasswake/luarules/configs/zzz_gw_resonance.lua")
    pulse.update(15, boss, {1})
    assert(not rules.gw_pulse)
    comX = 600
    pulse.update(30, boss, {1, 2})
    assert(rules.gw_pulse == 180 and rules.gw_pulse_x == comX)
    comX = comX + 3 * 37.5
    for frame = 31, 179 do pulse.update(frame, boss, {1, 2}) end
    assert(next(damage) == nil)
    for frame = 180, 629 do pulse.update(frame, boss, {1, 2}) end
    assert(damage[3] == 650 and not damage[4] and not damage[5])
    assert(rules.gw_pulse == 0)
    pulse.update(630, boss, {1, 2})
    assert(rules.gw_pulse == 780 and rules.gw_pulse_x == comX)
  `);
});

it('matches forecasts and reserves a boss slot across player counts, difficulties and round lengths', () => {
  runLuaFixture(String.raw`
    local wave = dofile("mutators/glasswake/luarules/configs/zzz_gw_waves.lua")
    Game = { mapSizeX = 4096, mapSizeZ = 8192 }
    UnitDefNames = {}
    for i,name in ipairs({"skip", "bulwark", "bell", "kite", "crown"}) do
        UnitDefNames["zzz_gw_"..name] = {id=i, health=180*i, radius=i*8, canFly=i==4}
    end
    CMD = { FIGHT=16 }
    local live, created, counters, commanders, orders, limit = {}, {}, {}, {}, {}, 1000
    Spring = {
        GetUnitPosition=function(id) return 1024,0,id*512 end,
        GetGroundHeight=function(x,z) return 0 end,
        TestMoveOrder=function(id,x,y,z) return not (x<512 and z>2048) end,
        GetUnitsInCylinder=function() return {} end,
        GetTeamMaxUnits=function()return limit end,
        GetTeamUnitCount=function()return #live end,
        GetUnitTeam=function(id) return live[id] end,
        SetGameRulesParam=function(key,v) counters[key]=v end,
        CreateUnit=function(id,x,y,z,_,team)
            assert(x>0 and x<Game.mapSizeX and z>0 and z<Game.mapSizeZ)
            assert(#live<limit)
            created[id]=(created[id] or 0)+1
            live[#live+1]=team
            return #live
        end,
        SetUnitHealth=function(id,hp) assert(hp>0) end,
        SetUnitMaxHealth=function(id,hp) assert(hp>0) end,
        GiveOrderToUnit=function(id,cmd,params) assert(cmd==16) orders[id]=params end,
        GetUnitCurrentCommand=function(id) return orders[id] and 16 end,
    }
    for n=1,8 do
        commanders[#commanders+1]=n
        for _,difficulty in ipairs({"calm","surge","tempest"}) do
            for _,total in ipairs({6,10,14}) do
                wave.init(9,commanders,difficulty,total)
                for i=1,total do
                    live, created, orders={},{},{}
                    local plan=wave.plan(i,commanders)
                    local boss=wave.spawn(plan)
                    assert((i==total) == (boss ~=nil))
                    for frame=1,240 do wave.update(frame,commanders) end
                    assert(counters["gw_spawned_"..i]==#live)
                    for j,kind in ipairs({"skip","bulwark","bell","kite","crown"}) do
                        assert(plan[kind]==(created[j] or 0))
                    end
                    assert(#orders==#live, #orders.." "..#live)
                    live={}
                    for frame=241,340 do wave.update(frame,commanders) end
                end
            end
        end
    end
    limit=10
    wave.init(9,commanders,"tempest",6)
    wave.spawn(wave.plan(1,commanders))
    for frame=1,240 do wave.update(frame,commanders) end
    assert(#live==9)
    assert(wave.spawn(wave.plan(6,commanders))==10)
    for frame=241,480 do wave.update(frame,commanders) end
    assert(#live==10)
  `);
});

it('validates ballots, resolves ties and only helps living defenders once per vote', () => {
  runLuaFixture(String.raw`
    local frame, params, stockpile = 0, {}, {}
    local dead = {[2]=true}
    local players = {
      [0] = {true, false, 0},  -- defender
      [1] = {true, false, 1},  -- defender
      [2] = {true, false, 2},  -- dead team
      [3] = {true, false, 3},  -- opposing
      [4] = {true, true, 0},   -- observer
      [5] = {false, false, 1}, -- inactive
    }
    local hp = {10, 85, 100, 0, 50, 20, 50, 80}
    local teams = {[0]={1,2,3,4,5},[1]={6},[2]={7},[3]={8}}
    Spring = {
      GetGameFrame = function() return frame end,
      SetGameRulesParam = function(k, v, options)
        assert(options.public and k:sub(1,8) == 'gw_vote_')
        params[k:sub(9)] = v
      end,
      GetPlayerInfo = function(id)
        if players[id] then return 'defender', table.unpack(players[id]) end
      end,
      GetTeamInfo = function(id) return id, id, dead[id] or false end,
      GetTeamUnits = function(id) return teams[id] end,
      GetUnitHealth = function(id) return hp[id],100,0,0,id == 5 and 0.7 or 1 end,
      SetUnitHealth = function(id, value) hp[id] = value end,
      AddTeamResource = function(id, kind, value)
        stockpile[id] = stockpile[id] or {metal=0,energy=0}
        stockpile[id][kind] = stockpile[id][kind] + value
      end
    }
    local voting = dofile("mutators/glasswake/luarules/configs/zzz_gw_voting.lua")
    voting.init({0,1,2})
    assert(params['end']==0 and params.result==0)
    assert(not voting.receive('gw_vote:10:2',0))
    voting.open(10)
    assert(params['end']==10 and params.supplies==0 and params.repair==0)
    for i=2,6 do assert(not voting.receive('gw_vote:10:1',i)) end
    for _,m in ipairs({'td:10:1','gw_vote:10:3','gw_vote:10:1:2','gw_vote:0:2','gw_vote:10:2\0', 'gw_vote:10:1.0'}) do assert(not voting.receive(m,0)) end
    assert(voting.receive('gw_vote:10:1',0))
    assert(voting.receive('gw_vote:10:1',0))
    assert(params.supplies==1 and params.player_0==1)
    assert(voting.receive('gw_vote:10:2',0))
    assert(params.supplies==0 and params.player_0==2 and params.repair==1)
    frame=10
    assert(not voting.receive('gw_vote:10:1',0))
    voting.close()
    voting.close()
    assert(params['end']==0 and params.result==2)
    for i, expected in ipairs({45,100,100,0,50,55,50,80}) do assert(hp[i] == expected) end
    assert(next(stockpile)==nil)
    voting.open(20)
    assert(params.player_0==0 and params.result==0 and params.repair==0)
    assert(not voting.receive('gw_vote:10:2',0))
    assert(voting.receive('gw_vote:20:1',0))
    assert(voting.receive('gw_vote:20:2',1))
    frame=20
    voting.close()
    voting.close()
    assert(params.result==1 and params.supplies==1 and params.repair==1)
    assert(stockpile[0].metal==300 and stockpile[0].energy==3000)
    assert(stockpile[1].metal==300 and stockpile[1].energy==3000)
    assert(not stockpile[2] and not stockpile[3])
    voting.open(30)
    assert(voting.receive('gw_vote:30:2',0))
    players[0][2] = true
    frame=30
    voting.close()
    assert(params.player_0==0 and params.repair==0 and params.result==1 and stockpile[0].metal==600)
    voting.open(40)
    voting.cancel()
    frame=40
    voting.close()
    assert(params['end']==0 and params.result==0 and stockpile[0].metal==600)
  `);
});
