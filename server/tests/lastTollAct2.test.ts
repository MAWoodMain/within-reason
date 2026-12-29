import { describe, it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

// Run the production mission closures on the director's half-second clock.
// Journeys take one tick per leg so the tests can interrupt individual legs.
function scenario(chapter: number, players: number, script: string) {
  runLuaFixture(`
    local base = "mutators/last-toll/luarules/configs/zzz_lt_"
    local layout = dofile(base .. "layouts.lua")[${chapter}]
    local m = {layout=layout, stage=1, time=0, teams=${players === 1 ? '{0}' : '{0, 1}'}, enemy=2}
    local units, byName, built, buttons, raids = {}, {}, {}, {}, {}
    local won, mid, blocked, shots = false, false, false, 0
    local function noop() end
    local function unit(name, index)
      return units[byName[name][index or 1]]
    end
    UnitDefNames = {}
    function m.spawn(name, pos, team, health)
      local id = #units + 1
      units[id] = {name=name, pos=pos, hp=health or 1, team=team or m.teams[1]}
      byName[name] = byName[name] or {}
      table.insert(byName[name], id)
      UnitDefNames[name] = {id=name}
      return id
    end
    function m.story(key, pos, health) return m.spawn("zzz_lt_" .. key, pos, 0, health) end
    function m.offset(p, dx, dz) return {p[1]+dx, p[2]+dz} end
    function m.pos(id) return units[id].pos end
    function m.move(id, p) units[id].pos = p end
    function m.travel(id, p) m.move(id, p) return true end
    function m.hp(id) return units[id] and units[id].hp or 0 end
    function m.built(key, p) return built[key] == p end
    function m.near(id, p, radius)
      local q = m.pos(id)
      return (p[1]-q[1])^2 + (p[2]-q[2])^2 <= radius^2
    end
    function m.clear() return not blocked end
    function m.guard(id, value) units[id].guard = value end
    function m.raid(lane, delay, role) table.insert(raids, {lane=lane, role=role}) end
    function m.advance() m.stage = m.stage + 1 end
    function m.mid() assert(not mid, "duplicate cutaway") mid = true end
    function m.win() assert(not won and mid, "unexpected victory") won = true end
    function m.show(order, hint, progress, first, second) buttons = {first, second} end
    m.mark, m.line = noop, noop
    Spring = {
      GetUnitDefID=function(id) if units[id].hp > 0 then return units[id].name end end,
      SetUnitAlwaysVisible=noop,
      GetUnitsInCylinder=function() return {} end,
      SpawnCEG=function() shots = shots + 1 end,
      DestroyUnit=function(id) units[id].hp = 0 end,
      GetUnitHealth=function(id) return units[id].hp, 1 end,
      SetUnitHealth=function(id, health) units[id].hp = health end,
    }
    local update = dofile(base .. "act2.lua")[${chapter}](m)
    local function tick(count)
      for _=1,count or 1 do
        update()
        m.action, m.time = nil, m.time + 0.5
      end
    end
    local function click(label)
      assert(buttons[1] == label or buttons[2] == label, "missing button " .. label)
      m.action = buttons[1] == label and 1 or 2
      tick()
    end
    tick()
    ${script}
    assert(won, "mission did not finish")
  `);
}

describe.each([1, 2])('Act II with %i commander(s)', players => {
  it('replaces Plumb at a working Dock, then blinds the Eye with a full cable survey', () => {
    scenario(4, players, `
      unit("zzz_lt_plumb").hp = 0
      built.dock = layout.e
      tick(60)
      assert(#byName.zzz_lt_plumb == 1, "replaced before 30 seconds")
      built.dock = nil
      tick(90)
      assert(shots == 1 and #byName.zzz_lt_plumb == 1, "replacement needs a live Dock")
      built.dock = layout.e
      tick()
      assert(#byName.zzz_lt_plumb == 2)
      click("Send Plumb")
      tick(29)
      assert(m.stage == 1 and not mid, "survey takes 15 seconds")
      tick()
      assert(m.stage == 2 and mid and unit("zzz_lt_eye").hp == 0)
      built.harbor = layout.b
      tick()
      assert(m.stage == 3 and #byName.zzz_votive_cathedral == 1)
      unit("corpun").hp = 0
      tick(150)
      assert(not won and shots == 1, "one gun left, but no more spotting salvos")
      assert(raids[#raids].role == "torpedo")
      unit("corpun", 2).hp = 0
      tick()
    `);
  });

  it('allows either hammer order and banks clear signal through interference and relocation', () => {
    scenario(5, players, `
      built.forge = layout.d
      unit("corjamt").hp = 0
      unit("corjamt", 2).name = "corak" -- engine reused a fallen jammer's id
      tick(2)
      local southFirst = #m.teams == 2
      click(southFirst and "Stop south" or "Stop north")
      assert(mid and raids[1].lane == (southFirst and 2 or 1))
      click(southFirst and "Stop north" or "Stop south")
      assert(raids[1].lane ~= raids[2].lane)
      click("Send rig")
      tick()
      assert(m.stage == 2, "waiting for the Vigil")
      built.radar = southFirst and layout.b or layout.a
      tick()
      assert(m.stage == 3)
      tick(20)
      assert(#byName.corfav == 3)
      blocked = true
      tick(100)
      blocked = false
      unit("zzz_lt_sister").pos = layout.start1
      tick(40)
      assert(not won)
      click("Send rig")
      tick(19)
      assert(not won and #byName.corfav == 3)
      tick()
    `);
  });

  it('honors the displayed corridor and preserves the first class after a failed second flight', () => {
    scenario(6, players, `
      built.spire = layout.d
      unit("corflak", 2).hp = 0
      tick()
      built.belfry = layout.c
      tick()
      assert(m.stage == 2, "the school is still damaged")
      unit("zzz_lt_school").hp = 0.6
      tick(2)
      assert(buttons[1] == "Fly east" and not buttons[2])
      unit("corflak").hp = 0 -- west opened between draw and dispatch
      click("Fly east")
      tick()
      local kite = unit("zzz_lt_kite")
      assert(kite.pos == layout.b and kite.guard == 0.1)
      tick(4)
      assert(mid and not won and raids[#raids].lane == 2)
      click("Fly west")
      tick(2)
      assert(kite.pos == layout.c)
      kite.hp = 0.2
      tick(2)
      assert(not won and kite.hp == 1 and kite.guard == true, "aborted trip must return and refit")
      click(#m.teams == 2 and "Fly west" or "Fly east")
      tick(4)
    `);
  });
});
