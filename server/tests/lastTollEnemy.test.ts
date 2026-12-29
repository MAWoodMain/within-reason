import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

const setup = String.raw`
  Game = {gameSpeed=30}
  CMD = {FIGHT=16, ATTACK=20, MOVE=10, STOP=0, FIRE_STATE=45}
  UnitDefNames, UnitDefs = {}, {}
  for i, name in ipairs({"corak","corthud","corstorm","corfav","corgator","corraid","corlevlr","corwolv",
                         "corape","corveng","coresupp","corpship","corsub","zzz_lt_jack","zzz_votive_commander","zzz_lt_train"}) do
    UnitDefs[i] = {id=i, name=name, canFly=name=="corveng" or name=="corape"}
    UnitDefNames[name] = UnitDefs[i]
  end
  local path = "mutators/last-toll/luarules/configs/"
  local Enemy = dofile(path .. "zzz_lt_enemy.lua")
  local maps = dofile(path .. "zzz_lt_layouts.lua")
  local frame, limit, active, stage = 900, 200, 2, 1
  local units, commands, log, rules, visible, contacts = {}, {}, {}, {}, {}, {}
  local blocked, created = false, 0
  Spring = {
    GetGameFrame=function() return frame end,
    GetTeamInfo=function() return 9,0,false,true,"Cortex",1 end,
    GetPlayerList=function() return {1,2,3} end,
    GetPlayerInfo=function(id) return "player", id<=active or id==3, id==3, id, 0 end,
    GetTeamMaxUnits=function() return limit end,
    GetTeamUnitCount=function() return created + 1 end,
    GetUnitTeam=function(id) return units[id] and units[id].team end,
    GetGroundHeight=function() return 24 end,
    TestMoveOrder=function() return not blocked end,
    GetUnitsInCylinder=function(x,z,r) return r == 680 and contacts or {} end,
    GetUnitCurrentCommand=function(id) return commands[id] and commands[id].cmd end,
    GetUnitLosState=function(id,ally) assert(ally==1) return {los=visible[id] or false, radar=true} end,
    GetUnitAllyTeam=function(id) assert(visible[id]) return 0 end,
    GetUnitDefID=function(id) assert(visible[id]) return units[id].def end,
    GetUnitPosition=function(id)
      local u=assert(units[id])
      assert(u.team==9 or visible[id], "read hidden position")
      return u.x,24,u.z
    end,
    SetGameRulesParam=function(k,v,access) assert(access.public) rules[k]=v end,
    CreateUnit=function(def,x,y,z,_,team)
      assert(team==9)
      created = created + 1
      units[created]={def=def,x=x,z=z,team=team}
      return created
    end,
    GiveOrderToUnit=function(id,cmd,args)
      assert(units[id].team==9 and id~=99, "commandeered an unrelated unit")
      commands[id]={cmd=cmd,args=args}
      log[#log+1]=id
    end
  }
  units[99]={team=9} -- An unrelated mission structure
  local function step(ai, frames)
    for _=1,frames do
      frame=frame+1
      ai:tick(frame-900,stage)
    end
  end
`;

it('publishes absolute deadlines, staggers solo attacks and preserves the tutorial opening', () => {
  runLuaFixture(setup + `
    local ai = Enemy.new(1,maps[1],9,1)
    step(ai,220*30)
    assert(created==0 and rules.lt_raid1==0)
    stage=2
    ai:raid(1,30)
    ai:raid(2,30)
    assert(rules.lt_raid1==frame+900 and rules.lt_raid2==frame+1800)
    step(ai,899)
    assert(created==0)
    step(ai,1)
    assert(created==2 and rules.lt_raid1==0 and commands[1].args[1]==maps[1].a[1])
    stage=3
    step(ai,900)
    assert(created==4 and rules.lt_raid2==0 and commands[3].args[1]==maps[1].c[1])
    ai:raid(1,10)
    ai:stop()
    step(ai,300)
    assert(created==4 and rules.lt_raid1==0 and commands[4].cmd==CMD.STOP)
  `);
});

it('sends typed land, air and sea parties along the announced routes in all nine chapters', () => {
  runLuaFixture(setup + `
    for m,layout in ipairs(maps) do
      frame, created = 900,0
      local ai = Enemy.new(m,layout,9,2)
      stage=m==2 and 2 or 3
      step(ai, (m==1 and 210 or m==2 and 60 or 120)*30)
      assert(rules.lt_raid1==frame+25*30)
      local x,z = rules.lt_raid1_x, rules.lt_raid1_z
      step(ai,25*30)
      assert(created>0 and rules.lt_raid1==0)
      for id=1,created do
        local u=units[id]
        assert(math.abs(u.x-x)<=100 and math.abs(u.z-z)<=100)
        local name=UnitDefs[u.def].name
        if m==4 then assert(name=="corsub" and x==5850 and z==2390)
        elseif m==6 then assert(name=="corveng")
        else assert(not UnitDefs[u.def].canFly) end
        assert(commands[id].cmd==CMD.FIGHT)
      end
    end
  `);
});

it('keeps alternating Switchback patrols until dispatch and retires them only at their gate', () => {
  runLuaFixture(setup + `
    for players=1,2 do
      frame,created,stage=900,0,1
      local ai=Enemy.new(2,maps[2],9,players)
      local interval=players==2 and 80 or 105
      Spring.DestroyUnit=function(id,selfDestruct,reclaimed)
        assert(not selfDestruct and reclaimed and units[id].team==9)
        ai:lost(id)
        units[id]=nil
      end
      step(ai,60*30-1)
      assert(not rules.lt_raid1 or rules.lt_raid1==0)
      step(ai,1)
      for n=1,6 do
        local lane=1+(n-1)%2
        assert(rules["lt_raid"..lane]==frame+25*30)
        local old=created
        step(ai,25*30)
        assert(created>old and ai.count<=(players==2 and 14 or 8))
        if n==1 then
          -- A surviving member that hasn't reached the gate must remain.
          units[2].x=units[2].x+490
          assert(created==3+players)
        elseif n==2 then
          assert(units[2] and not units[1] and ai.count==1+players)
          units[2].x=units[2].x-490
          assert(created-old==players and UnitDefs[units[created].def].canFly)
          stage=2
        elseif n==5 then
          assert(created-old==3+players and not units[2])
        end
        if n<6 then step(ai,(interval-25)*30) end
      end
      stage=3
      step(ai,300*30)
      assert(ai.scheduled==6 and ai.count==0 and rules.lt_raid1==0 and rules.lt_raid2==0)
    end
  `);
});

it('announces a depot intercept, ignores Turnspit and redirects fire to a visible escort', () => {
  runLuaFixture(setup + `
    local depot=maps[2].c
    for players=1,2 do
      frame,created,stage,contacts,visible=900,0,3,{},{}
      local ai=Enemy.new(2,maps[2],9,players)
      local lane=players
      ai:raid(3-lane,22,lane==1 and "air" or "column")
      ai:raid(lane,46,"intercept")
      local key="lt_raid"..lane
      local x,z=rules[key.."_x"],rules[key.."_z"]
      local dist=(x-depot[1])^2+(z-depot[2])^2
      assert(rules[key]==frame+46*30 and dist>420^2 and dist<700^2)
      step(ai,46*30-1)
      local first=created+1
      step(ai,1)
      assert(created-first+1==3+players and rules[key]==0)
      for id=first,created do
        local order=commands[id]
        assert(not UnitDefs[units[id].def].canFly and order.cmd==CMD.FIGHT)
        assert(order.args[1]==depot[1] and order.args[3]==depot[2])
        assert(math.abs(units[id].x-x)<=60 and math.abs(units[id].z-z)<=60)
      end
      units[first].x,units[first].z=depot[1],depot[2]
      units[90]={team=0,def=UnitDefNames.zzz_lt_train.id,x=depot[1],z=depot[2]}
      units[91]={team=0,def=UnitDefNames.zzz_votive_commander.id,x=depot[1]-100,z=depot[2]}
      contacts,visible[90]={90,91},true
      step(ai,40*30)
      assert(commands[first].cmd==CMD.FIGHT and ai.scheduled==0)
      visible[91]=true
      step(ai,30)
      assert(commands[first].cmd==CMD.ATTACK and commands[first].args[1]==91)
    end
  `);
});

it('keeps a solo-sized intercept available after a partner leaves a full Switchback patrol', () => {
  runLuaFixture(setup + `
    local ai=Enemy.new(2,maps[2],9,2)
    ai:raid(1,1,"column")
    ai:raid(2,1,"column")
    ai:raid(1,1,"flank")
    step(ai,21*30)
    assert(ai.count==14)
    active,stage=1,3
    step(ai,30)
    ai:raid(1,22,"column")
    ai:raid(2,46,"intercept")
    assert(rules.lt_raid2-rules.lt_raid1==24*30)
    step(ai,rules.lt_raid2-frame)
    assert(created==22 and commands[22].args[1]==maps[2].c[1])
  `);
});

it('focuses a visible cable layer, drops radar-only targets and never follows a hidden position', () => {
  runLuaFixture(setup + `
    local ai = Enemy.new(3,maps[3],9,1)
    ai:raid(1,1)
    step(ai,30)
    units[90]={team=0,def=14,x=560,z=1500}
    units[91]={team=0,def=15,x=350,z=1500}
    units[92]={team=0,def=14,x=560,z=1500}
    contacts={92,91,90}
    visible[90],visible[91],visible[92]=true,true,true
    step(ai,30)
    assert(commands[1].cmd==CMD.ATTACK and commands[1].args[1]==90)
    local issued=#log
    step(ai,60)
    assert(#log==issued, "attack animation reset")
    visible,units[90].x={},1020
    step(ai,30)
    assert(commands[1].cmd==CMD.FIGHT and commands[1].args[1]==560)
    step(ai,120)
    assert(commands[1].args[1]==maps[3].a[1])
    ai:lost(1)
    units[1]={team=0}
    step(ai,60)
    ai:stop()
  `);
});

it('breaks siege focus when the scout falls and reroutes a stranded column', () => {
  runLuaFixture(setup + `
    local ai=Enemy.new(7,maps[7],9,1)
    ai:raid(1,0,"siege")
    step(ai,1)
    units[90]={team=0,def=15,x=740,z=440}
    contacts,visible[90]={90},true
    step(ai,30)
    assert(commands[3].cmd==CMD.ATTACK)
    ai:lost(1)
    step(ai,30)
    assert(commands[3].cmd==CMD.FIGHT and commands[3].args[1]==740)
    step(ai,16*30)
    assert(commands[3].args[1]==maps[7].c[1])
    step(ai,12*30)
    assert(commands[3].cmd==CMD.MOVE and commands[3].args[1]==maps[7].raid1[1])
  `);
});

it('cuts the rail exit and the north pump directly during their timed holds', () => {
  runLuaFixture(setup + `
    for _,m in ipairs({7,9}) do
      local ai=Enemy.new(m,maps[m],9,2)
      stage=m==7 and 3 or 2
      created=0
      ai:raid(1,1,"tank")
      ai:raid(2,1,"tank")
      step(ai,30)
      local target=m==7 and maps[m].d or maps[m].c
      assert(created==10 and commands[1].args[1]==target[1])
      assert(commands[6].args[1]==maps[m].c[1])
    end
  `);
});

it('caps pressure, leaves room for story units, and reduces new raids after disconnects', () => {
  runLuaFixture(setup + `
    local ai=Enemy.new(8,maps[8],9,2)
    limit=15
    ai:raid(1,1)
    step(ai,30)
    assert(created==2)
    limit,blocked=200,true
    step(ai,300)
    assert(created==2)
    ai:raid(2,1)
    step(ai,30)
    assert(created==2 and rules.lt_raid2==0)
    active,blocked=1,false
    step(ai,30)
    ai:raid(1,1)
    ai:raid(2,1)
    assert(rules.lt_raid2-rules.lt_raid1==24*30)
    step(ai,30*60)
    assert(created==10)
    step(ai,30*60*25)
    assert(created==10, "ambient pressure consumed the story reserve")
    ai:raid(1,1,"siege")
    ai:raid(2,1,"tank")
    step(ai,30*60)
    assert(created==16 and rules.lt_raid1==0 and rules.lt_raid2==0)
  `);
});
