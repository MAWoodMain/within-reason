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
