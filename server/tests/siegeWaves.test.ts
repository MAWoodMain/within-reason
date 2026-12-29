import { it } from 'vitest';
import { SIEGE_WAVES, siegeModOptions } from '@within-reason/shared';
import { runLuaFixture } from './luaFixture.js';

function runWaves(defenders: number, options: Record<string, string>, test: string) {
  const settings = siegeModOptions({ siege_grace: '1', ...options });
  runLuaFixture(`
    local raptors = ${defenders}
    local teams = {}
    for team = 0, raptors + 1 do teams[#teams + 1] = team end -- defenders, Raptors, Gaia
    local rules = { raptorGracePeriod = 60 }
    local hives, units = {1, 2}, {}
    local nativeCount, blocked, removed = 0, false, false
    local swarm = "raptor_allterrain_swarmer_basic_t2_v1"
    UnitDefNames = {
      raptor_hive = { id = 1 },
      [swarm] = { id = 2 },
      raptor_air_gunship_basic_t2_v1 = { id = 3, canFly = true },
      raptor_allterrain_assault_basic_t2_v1 = { id = 4 },
      raptor_allterrain_arty_basic_t2_v1 = { id = 5 },
      raptor_matriarch_basic = { id = 6 },
      raptor_air_bomber_acid_t2_v1 = { id = 7, canFly = true },
    }
    Game = { gameSpeed = 30, maxUnits = 1000, mapSizeX = 4096, mapSizeZ = 4096 }
    BAR = { Utilities = { GetRaptorTeamID = function() return raptors end } }
    gadget = {}
    gadgetHandler = {
      IsSyncedCode = function() return true end,
      RemoveGadget = function(_, g) assert(g == gadget) removed = true end,
    }
    Spring = {
      GetModOptions = function()
        return { siege_waves = "${settings.siege_waves}", siege_spawn = "${settings.siege_spawn}" }
      end,
      GetGameRulesParam = function(key) return rules[key] end,
      SetGameRulesParam = function(key, value, access)
        assert(access.public)
        rules[key] = value
      end,
      GetTeamList = function() return teams end,
      GetTeamUnitCount = function(team)
        assert(team == raptors)
        return nativeCount + #units
      end,
      GetTeamUnitsByDefs = function(team, def)
        assert(team == raptors and def == UnitDefNames.raptor_hive.id)
        return hives
      end,
      GetUnitPosition = function(hive) return hive == 1 and 1024 or 3072, 0, 2048 end,
      GetGroundHeight = function() return 0 end,
      TestMoveOrder = function(_, x) return not blocked or x > 2048 end,
      CreateUnit = function(name, x, y, z, facing, team)
        assert(team == raptors and UnitDefNames[name])
        units[#units + 1] = { name = name, hive = x < 2048 and 1 or 2 }
        return #units
      end,
      SetUnitRulesParam = function(id, key, value) units[id][key] = value end,
    }
    dofile("mutators/raptor-siege/luarules/gadgets/zzz_siege_waves.lua")
    gadget:Initialize()
    local function tick(seconds) gadget:GameFrame(seconds * Game.gameSpeed) end
    local function scheduled(wave, seconds)
      assert(rules.siege_next_wave == wave, "expected " .. wave .. ", got " .. rules.siege_next_wave)
      assert(rules.siege_next_frame == seconds * Game.gameSpeed, "wrong ETA for " .. wave)
    end
    tick(1)
    ${test}
  `);
}

it.each([
  [1, 1, 18],
  [2, 1, 26],
  [4, 2, 72],
  [8, 5, 96],
])('scales swarms for %i defenders at %ix spawns, capped at 96', (defenders, spawn, size) => {
  runWaves(defenders, { siege_spawn: String(spawn) }, `
    assert(rules.siege_grace_end == 60 * Game.gameSpeed)
    scheduled("swarm", 105)
    tick(104)
    assert(#units == 0)
    tick(105)
    assert(#units == ${size} and rules.siege_wave_count == 1)
    for _, u in ipairs(units) do
      assert(u.name == swarm and u.siege_wave == 1 and u.hive == 1)
    end
  `);
});

it.each(SIEGE_WAVES.filter(w => w.anger > 0))('unlocks $id at the lobby anger threshold', wave => {
  runWaves(2, { siege_waves: wave.id }, `
    rules.raptorQueenAnger = ${wave.anger - 1}
    tick(100)
    scheduled("none", 0)
    rules.raptorQueenAnger = ${wave.anger}
    tick(101)
    scheduled("${wave.id}", 146)
    tick(146)
    assert(rules.siege_anger == ${wave.anger} and rules.siege_wave_count == 1)
  `);
});

it('rotates unlocked waves and hives, with one matriarch leading the escort', () => {
  runWaves(4, { siege_waves: 'swarm,matriarch,bombers', siege_spawn: '1' }, `
    rules.raptorQueenAnger = 60
    tick(105)
    scheduled("matriarch", 195)
    tick(195)
    assert(#units == 56 and units[37].name == "raptor_matriarch_basic")
    for i = 37, 56 do
      assert(units[i].hive == 2 and units[i].siege_wave == 2)
      if i > 37 then assert(units[i].name == swarm) end
    end
    scheduled("swarm", 285)
    tick(285)
    assert(units[57].hive == 1 and units[57].siege_wave == 3)
  `);
});

it('retries the same wave at another hive after a blocked spawn, respecting the native cap', () => {
  runWaves(2, {}, `
    hives = {}
    tick(105)
    scheduled("swarm", 115)
    hives, nativeCount = {1, 2}, 800
    tick(115)
    scheduled("swarm", 125)
    nativeCount, blocked = 797, true
    tick(125)
    scheduled("swarm", 135)
    assert(#units == 0 and rules.siege_wave_count == 0)
    tick(135)
    assert(#units == 3 and units[1].hive == 2 and rules.siege_wave_count == 1)
  `);
});

it('reserves room for native units as the Raptor team limit changes', () => {
  runWaves(4, {}, `
    local limit = 500
    Spring.GetTeamMaxUnits = function(team)
      assert(team == raptors)
      return limit
    end
    nativeCount = 400
    tick(105)
    scheduled("swarm", 115)
    assert(#units == 0)
    limit = 507
    tick(115)
    assert(#units == 5)
    limit, nativeCount = 1500, 793
    tick(205)
    assert(#units == 7)
  `);
});

it('keeps native counters live with extra waves disabled and publishes final kills on victory', () => {
  runWaves(2, { siege_waves: 'none' }, `
    rules.raptorQueenAnger, rules.raptorQueensKilled = 100, 11
    tick(300)
    scheduled("none", 0)
    assert(rules.siege_anger == 100 and rules.siege_queens_killed == 11)
    rules.raptorQueenAnger, rules.raptorQueensKilled = 0, 12
    gadget:TeamDied(raptors)
    assert(removed and rules.siege_anger == 0 and rules.siege_queens_killed == 12)
  `);
});

it('continues after a defender falls and cancels the pending wave on defeat', () => {
  runWaves(2, {}, `
    gadget:TeamDied(0)
    assert(not removed)
    scheduled("swarm", 105)
    gadget:GameOver({1})
    assert(removed)
    scheduled("none", 0)
  `);
});
