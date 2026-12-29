import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

// The engine verifier takes the first available action. With simulated travel
// we can miss a timing window, take either branch and contest a site mid-hold.
const setup = String.raw`
  local cfg = "mutators/last-toll/luarules/configs/zzz_lt_"
  local acts, layouts = dofile(cfg.."act3.lua"), dofile(cfg.."layouts.lua")
  local units, available, secure, contested, raids = {}, {}, {}, {}, {}
  local function noop() end
  CMD = {STOP=0, MOVE_STATE=50}
  Spring = {
    SetUnitNeutral=noop, SetUnitAlwaysVisible=noop, GiveOrderToUnit=noop,
    SpawnCEG=noop, GetGroundHeight=function() return 64 end,
    GetUnitsInCylinder=function() return {} end,
  }
  local m = {teams={0,1}, enemy=2, stage=1, time=0}
  function m.spawn(name, point, team, hp)
    local unit = {name=name, at=point, team=team or 0, hp=hp or 1}
    units[#units+1] = unit
    return unit
  end
  function m.story(name, point) return m.spawn("zzz_lt_"..name, point) end
  function m.guard(unit, value) unit.guarded=value end
  function m.offset(at,x,z) return {at[1]+x, at[2]+z} end
  function m.travel(unit, point) unit.at=point return true end
  m.move = m.travel
  function m.pos(unit) return unit.at end
  function m.hp(unit) return unit.hp end
  function m.built(key, point)
    if available[key] == true or (available[key] and available[key][point]) then return 1 end
  end
  function m.secure(key) return secure[key], secure[key] and 10 or 0 end
  function m.clear(point) return not contested[point] end
  function m.raid(lane) raids[#raids+1]=lane end
  function m.mark(point,label) assert(point and #label>0) end
  function m.show(order,hint,progress,a,b)
    assert(#order<=50 and #hint<=90 and #progress<=26, order)
    m.progress, m.actions = progress, {a,b}
  end
  function m.advance() m.stage=m.stage+1 m.actions={} end
  function m.mid() assert(not m.inset) m.inset=true end
  function m.line(i) m.radio=i end
  function m.win() assert(m.stage==3 and m.inset) m.won=true end
  local function find(name)
    for _, u in ipairs(units) do if u.name==name and u.hp>0 then return u end end
    error("No live "..name)
  end
  local function chapter(number)
    m.layout=layouts[number]
    local tick=acts[number](m)
    return m.layout, function(n, action)
      for i=1,n do
        m.action=nil
        if action then
          if m.actions[1]==action then m.action=1 else assert(m.actions[2]==action, action) m.action=2 end
        end
        tick()
        m.time=m.time+0.5
      end
    end
  end
`;

it('credits early battery kills and waits for repaired shutters and a clear upload ring', () => {
  runLuaFixture(setup + `
    local l, step=chapter(7)
    local vault=find("zzz_lt_vault")
    vault.hp=0.2
    for _, u in ipairs(units) do if u.name=="corhlt" then u.hp=0 end end
    available.reactor=true
    step(1)
    assert(m.stage==1)
    available.moho={[l.e]=true}
    secure.archive=true
    step(2)
    assert(m.stage==2 and m.progress=="Shutters 20%")
    vault.hp=0.5
    step(2)
    step(1,"Send Clerk")
    assert(#raids==2)
    step(20)
    contested[l.d]=true
    step(60)
    assert(not m.won and m.progress=="Sent 10/30s")
    contested[l.d]=false
    step(40)
    assert(m.won)
  `);
});

it('recovers from a missed east pour, switches to north and protects the hull until both winches break', () => {
  runLuaFixture(setup + `
    local l, step=chapter(8)
    local boss=find("zzz_lt_assessor")
    secure.channel2=true
    available.basilica,available.scribe=true,true
    step(2)
    assert(m.actions[1]=="Arm East")
    secure.channel1=true
    step(1)
    assert(m.actions[1]=="Arm East" and m.actions[2]=="Arm North")
    step(1,"Arm East")
    for _, u in ipairs(units) do if u.name=="corcv" then u.hp=0 end end
    step(41)
    assert(m.stage==2 and boss.at==l.d and boss.guarded)
    step(60)
    step(1,"Arm North")
    find("corcv").hp=0
    step(1)
    assert(boss.at==l.a)
    step(1,"Pour")
    assert(m.stage==3)
    find("corhlt").hp=0
    step(1)
    assert(boss.guarded and m.radio==1)
    find("corhlt").hp=0
    step(1)
    assert(not boss.guarded and m.radio==2 and #raids==2)
    boss.hp=0.4
    step(3)
    assert(#raids==3)
    boss.hp=0
    step(1)
    assert(m.won)
  `);
});

it('queues the opposite watch, pauses the north handover and requires an explicit gate opening', () => {
  runLuaFixture(setup + `
    local l, step=chapter(9)
    local car=find("zzz_lt_car")
    available.scribe, available.belfry, available.tower=true,{[l.b]=true},{[l.a]=true,[l.c]=true}
    secure.yard1, secure.yard2, secure.yard3=true,true,true
    step(1)
    step(1,"Send East")
    step(1)
    assert(car.at==l.b)
    step(1,"Queue West")
    step(2)
    assert(m.stage==2 and car.at==l.d and m.radio==1)
    step(1)
    step(1,"Send North")
    step(89)
    contested[l.c]=true
    step(24)
    assert(m.radio==1 and not m.won)
    contested[l.c]=false
    step(1)
    assert(m.radio==2 and find("zzz_votive_ark"))
    step(91)
    assert(m.stage==3 and m.radio==3)
    step(1,"Via East")
    contested[l.b]=true
    step(10)
    assert(car.at==l.b and not m.actions[1])
    contested[l.b]=false
    step(3)
    assert(not m.won and car.at==l.d)
    step(1,"Open school gate")
    assert(m.won)
  `);
});
