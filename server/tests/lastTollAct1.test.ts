import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

const setup = String.raw`
  local cfg = "mutators/last-toll/luarules/configs/zzz_lt_"
  local acts, layouts = dofile(cfg.."act1.lua"), dofile(cfg.."layouts.lua")
  local actors, raids, ready = {}, {}, {}
  local blocked, won, inset, stops = false, false, false, 0
  local function noop() end
  CMD = {STOP=0}
  Spring = {
    GetUnitsInCylinder=function() return {41} end,
    GetUnitAllyTeam=function() return 0 end,
    SetUnitAlwaysVisible=noop,
    AddTeamResource=noop,
    GiveOrderToUnit=function(_, cmd) assert(cmd==CMD.STOP) stops=stops+1 end,
  }
  local m={stage=1, time=0, teams={0,1}, enemy=2}
  function m.spawn(name, p, team, hp)
    actors[name]={point=p,hp=hp or 1}
    return actors[name]
  end
  function m.story(key,p,hp) return m.spawn(key,p,0,hp) end
  function m.offset(p,dx,dz) return {p[1]+dx,p[2]+dz} end
  function m.pos(unit) return unit.point end
  function m.hp(unit) return unit.hp end
  function m.near(unit,p) return unit.point==p end
  function m.travel(unit,p) unit.point=p return true end
  local escort=true
  function m.clear() return not blocked,escort end
  function m.secure() return not blocked,blocked and 0 or 60 end
  function m.built(name,p) return ready[name] or ready[p] end
  function m.construction(key)
    local site = ready[key]
    if site then return site, site.fraction end
    return nil,0
  end
  function m.raid(lane,_,role) raids[#raids+1]={lane,role} end
  function m.advance() m.stage=m.stage+1 end
  function m.mid() assert(not inset) inset=true end
  function m.win() assert(inset and m.stage==3) won=true end
  function m.show(order, hint, progress, first, second, requiredUnit)
    m.requiredUnit=requiredUnit
    m.order,m.hint,m.progress,m.buttons=order,hint,progress,{first,second}
  end
  m.line,m.guard,m.mark=noop,noop,noop
  local function chapter(index)
    m.layout=layouts[index]
    local run=acts[index](m)
    return m.layout,function(button)
      m.action=button
      run()
      m.time=m.time+0.5
    end
  end
`;

it('shares lamp credit and holds the lift until the zone clears', () => {
  runLuaFixture(setup + `
    local p,tick=chapter(1)
    ready.mex,ready.chapel,ready.solar=true,true,true
    tick()
    assert(m.stage==1 and not inset)
    actors.suit.hp=0.5
    tick()
    ready.solar=nil
    ready[p.b]=true
    tick()
    tick()
    assert(m.stage==2 and #raids==1 and raids[1][1]==2)
    ready[p.b],ready[p.a]=nil,true
    tick()
    blocked=true
    tick()
    assert(not won and m.stage==3 and #raids==2)
    blocked=false
    tick()
    assert(won)
  `);
});

it('guides a player who repaired Turnspit and scouted before starting the Arsenal', () => {
  runLuaFixture(setup + `
    local p,tick=chapter(2)
    local marker
    function m.mark(point,label)
      assert(not marker, "completed work still marked")
      marker={point,label}
    end
    actors.train.hp=1
    tick()
    assert(m.stage==1 and m.order=="Build an Arsenal" and m.progress=="Arsenal 0%")
    assert(m.requiredUnit=="zzz_votive_arsenal" and m.hint:find("Only the Arsenal counts"))
    assert(m.hint:find("Scribes can only assist") and m.hint:find("Bridge scouted"))
    assert(marker[2]=="Suggested site")
    Spring.GetUnitsInCylinder=function() return {} end
    marker=nil
    ready.arsenal={point=p.start2,fraction=0.64}
    tick()
    assert(m.order=="Finish the Arsenal" and m.progress=="Arsenal 64%")
    assert(marker[1]==p.start2 and marker[2]=="Arsenal")
    ready.arsenal.fraction=1
    tick()
    assert(m.stage==2)
  `);
});

it('switches to repairs and scouting when the Arsenal is finished first', () => {
  runLuaFixture(setup + `
    local p,tick=chapter(2)
    local scout=Spring.GetUnitsInCylinder
    Spring.GetUnitsInCylinder=function() return {} end
    ready.arsenal={fraction=1}
    tick()
    assert(not m.requiredUnit)
    assert(m.order=="Repair Turnspit to 75%" and m.progress=="Turnspit 27% HP")
    actors.train.hp=0.75
    tick()
    assert(m.stage==1 and m.order=="Scout either crossing")
    Spring.GetUnitsInCylinder=scout
    tick()
    assert(m.stage==2)
  `);
});

it('cancels a stale dispatch if the chosen bridge comes under attack', () => {
  runLuaFixture(setup + `
    local p,tick=chapter(2)
    ready.arsenal,actors.train.hp={fraction=1},0.75
    tick()
    ready[p.a],ready[p.b]=true,true
    tick()
    function m.clear(point) return point~=p.a end
    tick(1)
    assert(m.stage==2 and #raids==0 and m.buttons[1]=="Send south")
    tick(1)
    assert(m.stage==3 and raids[1][1]==2)
  `);
});

it('keeps a southern dispatch on its original route when the north signal opens concurrently', () => {
  runLuaFixture(setup + `
    local p,tick=chapter(2)
    ready.arsenal,actors.train.hp={fraction=1},0.75
    tick()
    ready[p.b]=true
    tick()
    assert(m.buttons[1]=="Send south")
    ready[p.a]=true
    tick(1)
    assert(m.stage==3 and raids[1][2]=="air")
    assert(raids[2][2]=="intercept" and raids[2][1]==1)
    blocked=true
    tick()
    assert(stops==1 and actors.train.point==p.d)
    blocked=false
    tick()
    tick()
    assert(actors.train.point==p.b and inset)
    escort=false
    for _=1,3 do tick() end
    assert(not won and actors.train.point==p.c and m.order=="Send troops to the Fare House")
    escort=true
    tick()
    assert(won)
  `);
});

it('requires explicit cable confirmation and repair after a stalled reversal', () => {
  runLuaFixture(setup + `
    local p,tick=chapter(3)
    ready[p.a],ready[p.b],ready.vault=true,true,true
    tick()
    tick()
    tick()
    assert(m.buttons[2]=="Drive east")
    actors.jack.point=p.b
    tick(2)
    assert(m.progress=="Cables 0/2" and m.buttons[2]=="Connect east")
    tick(2)
    tick()
    assert(m.progress=="Cables 1/2")
    tick(1)
    tick()
    tick(1)
    assert(m.stage==3)
    tick()
    tick(1)
    actors.zzz_votive_solar.hp=0.2
    tick()
    actors.zzz_votive_solar.hp=0.4
    for _=1,190 do tick() end
    assert(not won and not inset)
    actors.zzz_votive_solar.hp=0.5
    for _=1,180 do tick() end
    assert(won)
  `);
});
