import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

it('releases the engine turret target after renewed aggro expires or a champion escapes', () => {
  runLuaFixture(`
    local turret, ally, attacker, evolved = 11, 12, 13, 14
    local frame, distance, locked = 0, 400, nil
    local resets = 0
    gadget, Game, CMD, UnitDefs = {}, {}, {}, {}
    gadgetHandler = { IsSyncedCode = function() return true end }
    GG = { Moba = {
      layout = {},
      turretMeta = { [turret] = { side = 0 } },
      GetSideForTeam = function(team) return team end,
      IsCommander = function(id) return id ~= turret end,
      GetEvolutionTarget = function(id) if id == attacker then return evolved end end,
    } }
    Spring = {
      GetModOptions = function() return {moba_mode=1} end,
      SetGameRulesParam = function() end,
      GetGameRulesParam = function() end,
      GetGameFrame = function() return frame end,
      ValidUnitID = function() return true end,
      GetUnitIsDead = function() return false end,
      GetUnitPosition = function(id) return id == turret and 0 or distance, 0, 0 end,
      SetUnitTarget = function(id, target, manual, user)
        assert(id == turret)
        if target then assert(user and not manual) else resets = resets + 1 end
        locked = target
      end,
    }
    dofile('mutators/moba-rift/luarules/gadgets/zzz_moba_waves.lua')
    gadget:Initialize()
    local function hit()
      gadget:UnitDamaged(ally, 1, 0, 100, false, 1, 1, attacker, 1, 1)
      assert(locked == attacker)
    end
    local function tick(f)
      frame = f
      gadget:GameFrame(f)
    end
    hit()
    tick(60)
    hit()
    gadget:UnitDestroyed(attacker, 1, 1)
    tick(90)
    assert(locked == evolved, 'aggro should survive evolution and last three seconds from the last hit')
    tick(150)
    assert(locked == nil and resets == 1, 'forced target persisted after timeout')
    hit()
    distance = 581
    tick(165)
    assert(locked == nil and resets == 2, 'forced target persisted outside the defensive radius')
    tick(180)
    assert(resets == 2, 'ordinary targeting was interrupted after aggro cleared')
  `);
});
