import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

it('refreshes Cold Reception on enemy vehicles without stacking or clearing other modifiers', () => {
  runLuaFixture(`
    local time, writes, expiry, speed = 10, 0
    gadget, gadgetHandler = {}, { IsSyncedCode = function() return true end }
    Game = { gameSpeed = 30 }
    UnitDefNames = { zzz_union_fridge = { weapons = {{ weaponDef = 7 }} } }
    UnitDefs = {{speed = 70}, {speed = 0}, {speed = 160, canFly = true}}
    Spring = {
      GetGameFrame = function() return time end,
      AreTeamsAllied = function(a, b) return a == b end,
      SetUnitRulesParam = function(id, key, value, access)
        assert(id == 33 and key == "zzz_union_frost" and access.inlos)
        expiry = value
      end,
    }
    GG = { UnitAttributes = { SetUnitModifier = function(id, key, value, source)
      assert(id == 33 and key == "speed" and source == "zzz_union_frost")
      writes, speed = writes + 1, value
    end }}
    dofile("mutators/units/zzz_union_foreman/luarules/gadgets/zzz_union_frost.lua")

    local function hit(def, team, weapon, damage)
      gadget:UnitDamaged(33, def, team, damage, false, weapon, nil, 101, 8, 9)
    end
    hit(2, 1, 7, 50) -- structure
    hit(3, 1, 7, 50) -- aircraft
    hit(1, 9, 7, 50) -- allied
    hit(1, 1, 6, 50) -- different weapon
    hit(1, 1, 7, 0)
    assert(writes == 0 and not expiry)

    hit(1, 1, 7, 50)
    assert(writes == 1 and speed == 0.7 and expiry == 70)
    time = 50
    hit(1, 1, 7, 50)
    gadget:GameFrame(70)
    assert(writes == 1 and speed == 0.7 and expiry == 110)
    gadget:GameFrame(110)
    assert(writes == 2 and speed == nil and expiry == nil)

    time = 120
    hit(1, 1, 7, 50)
    gadget:UnitDestroyed(33)
    gadget:GameFrame(180)
    assert(writes == 3) -- an expired effect must not mutate a reused ID

    hit(1, 1, 7, 50)
    gadget:Shutdown()
    assert(writes == 5 and speed == nil and expiry == nil)

    hit(1, 1, 7, 50)
    GG.UnitAttributes = nil
    gadget:Shutdown()
    assert(writes == 6 and expiry == nil)
  `);
});
