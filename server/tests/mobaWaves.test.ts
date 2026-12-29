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

it('doubles new wave scaling steps after 30 minutes and caps them at 60 minutes', () => {
  runLuaFixture(`
    local root = 'mutators/moba-rift/luarules/'
    local units = {}
    gadget, Game, CMD = {}, {}, {MOVE_STATE=1, FIGHT=2}
    UnitDefs = {
      {name='zzz_moba_minion_melee'}, {name='zzz_moba_minion_caster'}, {name='zzz_moba_minion_cannon'},
    }
    gadgetHandler = { IsSyncedCode = function() return true end }
    local function record(id, attribute, value, source)
      assert(source == 'moba_wave_scale' and not units[id][attribute], 'existing minion was rescaled')
      units[id][attribute] = value
    end
    GG = {
      Moba = { layout=dofile(root .. 'configs/moba_rift_layout.lua'), laneTeamBySide={[0]=10,[1]=11} },
      UnitAttributes = {
        WEAPON_ALL = -1, SetUnitModifier = record,
        SetUnitWeaponModifier = function(id, weapon, ...)
          assert(weapon == -1)
          record(id, ...)
        end,
      },
    }
    Spring = {
      GetModOptions = function() return {moba_mode=1} end,
      SetGameRulesParam = function() end, GetGameRulesParam = function() end,
      ValidUnitID = function(id) return units[id] ~= nil end,
      GetUnitIsDead = function() return false end,
      GetGroundHeight = function() return 0 end,
      GetUnitPosition = function(id) return units[id].x, 0, units[id].z end,
      GiveOrderToUnit = function() end,
      CreateUnit = function(def, x, y, z, facing, team)
        units[#units+1] = {team=team, x=x, z=z}
        return #units
      end,
    }
    dofile(root .. 'gadgets/zzz_moba_waves.lua')
    gadget:Initialize()
    local function wave(minute, hp, damage)
      local previous = #units
      -- Include every staggered spawn in the six lanes, including cannons.
      for offset=0,60,10 do gadget:GameFrame(minute*60*30 + offset) end
      local counts = {[10]=0, [11]=0}
      for i=previous+1,#units do
        local unit = units[i]
        counts[unit.team] = counts[unit.team] + 1
        assert(math.abs(unit.maxHealth - hp) < 1e-6, 'incorrect health at minute ' .. minute)
        assert(math.abs(unit.damage - damage) < 1e-6, 'incorrect damage at minute ' .. minute)
      end
      assert(counts[10] == 21 and counts[11] == 21, 'expected complete waves on both sides')
    end
    wave(27, 1.99, 1.81)
    wave(30, 2.10, 1.90)
    wave(32, 2.10, 1.90)
    wave(33, 2.32, 2.08)
    wave(45, 3.20, 2.80)
    wave(60, 4.30, 3.70)
    wave(63, 4.30, 3.70)
  `);
});
