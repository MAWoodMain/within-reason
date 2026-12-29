import { it } from 'vitest';
import { siegeModOptions } from '@within-reason/shared';
import { runLuaFixture } from './luaFixture.js';

function runEconomy(options: Record<string, string>, test: string) {
  const settings = Object.entries(siegeModOptions(options))
    .map(([key, value]) => `${key}="${value}"`).join(', ');
  runLuaFixture(`
    gadget, GG, Game = {}, {}, { gameSpeed = 30 }
    gadgetHandler = { IsSyncedCode = function() return true end }
    BAR = { Utilities = { GetRaptorTeamID = function() return 8 end } }
    local frame, bonus, charge = 0, nil, {}
    local players = {
      [10] = { "Alice", true, false, 0 }, [11] = { "Bob", true, false, 3 },
      [12] = { "Co-owner", true, false, 0 }, [13] = { "Spectator", true, true, 0 },
      [14] = { "Offline", false, false, 0 },
    }
    local stock = { [0] = { metal = 0, energy = 0 }, [3] = { metal = 0, energy = 0 } }
    local units = { [0] = { 20, 21, 22, 23, 24 }, [3] = { 30 } }
    local hp = { [20] = 50, [21] = 95, [22] = 0, [23] = 10, [24] = 100, [30] = 70 }
    local scans = 0
    local function def(fields)
      return setmetatable(fields, { __index = {
        extractsMetal = 0, metalMake = 0, energyMake = 0, energyUpkeep = 0,
        windGenerator = 0, tidalGenerator = 0, customParams = {},
      } })
    end
    UnitDefs = {
      def({ extractsMetal = 1 }), def({ customParams = { energyconv_capacity = "600" } }),
      def({ windGenerator = 1 }), def({ energyUpkeep = -20 }),
      def({ name = "raptor_queen_epic" }), def({ name = "raptor_swarmer" }),
      def({ name = "zzz_eco_t3_metal_extractor", extractsMetal = 0.008 }),
      def({ name = "zzz_pelagic_moho", extractsMetal = 0.004 }),
    }
    local removed = {}
    GG.DynamicBuildOptions = { Remove = function(id, builder)
      assert(builder == nil)
      removed[id] = true
    end }
    -- Production and use are distinct. A converter spends energy to make metal.
    local production = { [20] = { 10, 0, 0, 0 }, [21] = { 10, 0, 0, 600 },
                         [24] = { 0, 0, 40, 0 }, [30] = { 0, 0, 20, 0 } }
    local byDef = { [0] = { 20, 21, 24 }, [3] = { [4] = 30 } }
    Spring = {
      GetModOptions = function() return { ${settings} } end,
      GetGameFrame = function() return frame end,
      GetGaiaTeamID = function() return 9 end,
      GetTeamList = function() return { 0, 3, 5, 6, 8, 9 } end,
      GetTeamInfo = function(id) return id, 10, id == 5, id == 6 end,
      GetPlayerInfo = function(id) return table.unpack(players[id] or {}) end,
      SetGameRulesParam = function(key, value, access)
        assert(key == "siege_bonus" and access.public)
        bonus = value
      end,
      SetTeamRulesParam = function(team, key, value, access)
        assert(key == "siege_charge" and access.allied and not access.public)
        assert(stock[team], "Only living human teams can charge support")
        charge[team] = value
      end,
      GetTeamUnits = function(team) scans = scans + 1 return units[team] end,
      GetUnitHealth = function(id) return hp[id], 100, 0, 0, id == 23 and 0.5 or 1 end,
      SetUnitHealth = function(id, value) hp[id] = value end,
      GetTeamResources = function(team, key) return stock[team][key], 10000 end,
      AddTeamResource = function(team, key, value)
        stock[team][key] = stock[team][key] + value
      end,
      GetTeamUnitsByDefs = function(team, defs)
        local result = {}
        for _, id in ipairs(defs) do
          result[#result + 1] = byDef[team][id]
        end
        return result
      end,
      GetUnitResources = function(id) return table.unpack(production[id] or {}) end,
    }
    dofile("mutators/raptor-siege/luarules/gadgets/zzz_siege_economy.lua")
    gadget:Initialize()
    gadget:GameFrame(0)
    local function advance(seconds)
      for i = 1, seconds * Game.gameSpeed do
        frame = frame + 1
        gadget:GameFrame(frame)
      end
    end
    ${test}
  `);
}

it('removes all extractor commands in conversion-only games and preserves Evolving converter income', () => {
  runEconomy({}, 'assert(next(removed) == nil)');
  runEconomy({ siege_conversion_only: '1', siege_preset: 'evolving' }, `
    assert(removed[1] and removed[7] and removed[8])
    for id in pairs(removed) do assert(UnitDefs[id].extractsMetal > 0) end
    byDef[0][1] = nil
    advance(60)
    assert(bonus == 5 and stock[0].metal == 0.5 and stock[0].energy == 2)
  `);
});

it('keeps restricted extractors off the Apex build menu when a commander changes faction', () => {
  runLuaFixture(`
    gadget, gadgetHandler = {}, { IsSyncedCode = function() return true end }
    VFS = { FileExists = function() return false end }
    Spring = { GetTeamList = function() return { 0 } end }
    UnitDefNames = {
      zzz_eco_t3_constructor = { id = 10 },
      armack = { buildOptions = { 1 } },
      corack = { buildOptions = { 2, 3 } },
    }
    UnitDefs = {
      { name = "armmakr", customParams = {} },
      { name = "cormoho", customParams = { modoption_blocked = "1" } },
      { name = "cormmkr", customParams = {} },
      { name = "corcom" },
    }
    local menu = {}
    GG = { DynamicBuildOptions = {
      Add = function(id, builder, _, team)
        assert(builder == 10 and team == 0)
        menu[id] = true
      end,
      Remove = function(id) menu[id] = nil end,
    } }
    dofile("mutators/units/zzz_eco_t3_constructor/luarules/gadgets/zzz_eco_t3_constructor_buildopts.lua")
    gadget:Initialize()
    assert(menu[1])
    gadget:UnitCreated(20, 4, 0)
    assert(not menu[1] and not menu[2] and menu[3])
  `);
});

it('shares one support charge per team and only heals its completed, living units', () => {
  runEconomy({}, `
    advance(99)
    gadget:RecvLuaMsg("siege:repair", 10)
    assert(scans == 0 and charge[0] == 99)
    advance(1)
    for _, player in ipairs({ 13, 14, 99 }) do gadget:RecvLuaMsg("siege:repair", player) end
    gadget:RecvLuaMsg("siege:repair:3", 10)
    assert(scans == 0 and charge[0] == 100 and charge[3] == 100)
    gadget:RecvLuaMsg("siege:repair", 10)
    gadget:RecvLuaMsg("siege:supply", 12)
    assert(hp[20] == 75 and hp[21] == 100 and hp[22] == 0 and hp[23] == 10)
    assert(charge[0] == 0 and stock[0].metal == 0 and stock[0].energy == 0)
    assert(charge[3] == 100 and hp[30] == 70)
    gadget:RecvLuaMsg("siege:supply", 11)
    assert(charge[3] == 0 and stock[3].metal == 500 and stock[3].energy == 5000)
    advance(100)
    assert(charge[0] == 100 and charge[3] == 100 and bonus == 0)
    assert(stock[0].metal == 0 and stock[0].energy == 0)
  `);
});

it('keeps charge for ineffective requests, throttles retries per team and respects storage limits', () => {
  runEconomy({}, `
    hp[20], hp[21] = 100, 100
    stock[3] = { metal = 10000, energy = 10000 }
    advance(110)
    gadget:RecvLuaMsg("siege:repair", 10)
    gadget:RecvLuaMsg("siege:repair", 12)
    gadget:RecvLuaMsg("siege:supply", 11)
    assert(scans == 1 and charge[0] == 100 and charge[3] == 100)
    stock[0] = { metal = 9800, energy = 6000 }
    stock[3].metal = 9900
    advance(1)
    gadget:RecvLuaMsg("siege:supply", 12)
    gadget:RecvLuaMsg("siege:supply", 11)
    for _, team in ipairs({ 0, 3 }) do
      assert(charge[team] == 0 and stock[team].metal == 10000 and stock[team].energy == 10000)
    end
  `);
});

it('scales current production once per second without compounding and caps at double income', () => {
  runEconomy({ siege_preset: 'evolving', siege_support: '0' }, `
    advance(59)
    assert(bonus == 0 and stock[0].metal == 0 and stock[3].energy == 0)
    advance(1)
    assert(bonus == 5 and stock[0].metal == 1 and stock[0].energy == 2)
    assert(stock[3].metal == 0 and stock[3].energy == 1)
    production[21] = nil
    production[24][3] = 20
    advance(59)
    assert(stock[0].metal == 30.5 and stock[0].energy == 61 and stock[3].energy == 60)
    gadget:RecvLuaMsg("siege:supply", 10)
    gadget:RecvLuaMsg("siege:repair", 11)
    assert(stock[0].metal == 30.5 and hp[30] == 70 and charge[0] == 0)
    advance(1)
    assert(bonus == 10 and stock[0].metal == 31.5 and stock[3].energy == 62)
    advance(18 * 60)
    assert(bonus == 100)
    local previous = stock[0].metal
    advance(61)
    assert(bonus == 100 and stock[0].metal == previous + 610)
  `);
});

it('stops support and income for a defeated team without disabling its surviving ally', () => {
  runEconomy({ siege_preset: 'evolving' }, `
    advance(100)
    gadget:TeamDied(3)
    local previous = stock[3].energy
    gadget:RecvLuaMsg("siege:repair", 11)
    gadget:RecvLuaMsg("siege:repair", 10)
    advance(1)
    assert(hp[30] == 70 and stock[3].energy == previous)
    assert(hp[20] == 75 and charge[0] == 1 and stock[0].metal == 42)
  `);
});

it('applies separate Raptor and queen health modifiers and preserves partial health without the BAR API', () => {
  runEconomy({ siege_hp: '2', siege_queen_hp: '0.5' }, `
    local modifiers = {}
    GG.UnitAttributes = { SetUnitModifier = function(id, attribute, value, source)
      assert(attribute == "maxHealth" and source == "siege")
      modifiers[id] = value
    end }
    gadget:UnitCreated(20, 1, 0)
    gadget:UnitCreated(40, 5, 8)
    gadget:UnitCreated(41, 6, 8)
    assert(not modifiers[20] and modifiers[40] == 0.5 and modifiers[41] == 2)
    GG.UnitAttributes = nil
    hp[42] = 60
    local maxHP = {}
    Spring.SetUnitMaxHealth = function(id, value) maxHP[id] = value end
    gadget:UnitCreated(42, 5, 8)
    assert(maxHP[42] == 50 and hp[42] == 30)
  `);
});
