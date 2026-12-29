import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

it('rewards completed runs per factory and resets on a different chassis, even when cancelled', () => {
  runLuaFixture(`
    gadget, gadgetHandler = {}, { IsSyncedCode = function() return true end }
    UnitDefs = {
      {isFactory = true, customParams = {union_line = "1"}},
      {isFactory = true, customParams = {}},
      {isFactory = false, customParams = {}},
    }
    local factories = {[11] = 1, [12] = 1, [13] = 2, [14] = 3}
    local bonus, factor, model = {}, {}, {}
    Spring = {
      GetUnitDefID = function(id) return factories[id] end,
      SetUnitRulesParam = function(id, key, n, access)
        assert(access.allied)
        if key == "union_line_model" then model[id] = n
        elseif key == "union_line_bonus" then bonus[id] = n
        else error(key) end
      end,
    }
    GG = {UnitAttributes = {SetUnitModifier = function(id, attribute, value, source)
      assert(attribute == "buildSpeed" and source == "zzz_union_lines")
      factor[id] = value
    end}}
    dofile("mutators/units/zzz_union_foreman/luarules/gadgets/zzz_union_lines.lua")
    local function product(factory, model, cancel)
      gadget:UnitCreated(21, model, 0, factory)
      if cancel then gadget:UnitDestroyed(21) else gadget:UnitFinished(21, model) end
    end
    for i = 1, 7 do
      product(11, 5)
      assert(bonus[11] == math.min(15, 3 * i))
      assert(factor[11] == 1 + bonus[11] / 100)
    end
    product(12, 5)
    product(13, 5)
    product(14, 5)
    assert(bonus[12] == 3 and not bonus[13] and not bonus[14])
    product(11, 5, true)
    assert(bonus[11] == 15)
    product(11, 6, true)
    assert(bonus[11] == 0 and not factor[11] and model[11] == 6 and model[12] == 5)
    product(11, 5)
    assert(bonus[11] == 3)
    gadget:UnitDestroyed(11)
    product(11, 5)
    assert(bonus[11] == 3)
  `);
});

it('restores a truncated commander side only if its prefix is unique', () => {
  runLuaFixture(`
    gadgetHandler = { IsSyncedCode = function() return true end }
    local name = "The Union of Independent Appliances"
    UnitDefNames = {
      foreman = {id = 4, customParams = {wr_faction = name}},
      other = {id = 5, customParams = {wr_faction = name .. " Other"}},
    }
    local sides = {{startUnit = "foreman"}}
    local start
    Spring = {
      GetGameFrame = function() return 0 end,
      GetSideData = function(side) if not side then return sides end end,
      GetTeamList = function() return {0} end,
      GetGaiaTeamID = function() return 1 end,
      GetTeamInfo = function() return 0, 0, false, false, name:lower():sub(1, 31) end,
      GetTeamRulesParam = function() return "1|2|3" end,
      SetTeamRulesParam = function(team, key, value) if key == "startUnit" then start = value end end,
    }
    local function load()
      gadget, start = {}, nil
      dofile("mutators/features/factions/luarules/gadgets/zzz_wr_factions.lua")
      gadget:Initialize()
      return start
    end
    assert(load() == 4)
    sides[2] = {startUnit = "other"}
    assert(not load())
  `);
});

it('shows the retained model on an idle allied line and hides it on deselection', () => {
  runLuaFixture(`
    widget = {}
    local drawn, allied = {}, true
    UnitDefs = {
      {customParams = {union_line = "1"}},
      {translatedHumanName = "Spin Cycle", customParams = {}},
    }
    Spring = {
      GetUnitDefID = function(id) return id end,
      IsGUIHidden = function() return false end,
      IsUnitInView = function() return true end,
      IsUnitAllied = function() return allied end,
      GetUnitViewPosition = function() return 11, 12, 13 end,
      GetUnitHeight = function() return 25 end,
      WorldToScreenCoords = function() return 400, 400 end,
      GetUnitRulesParam = function(id, key)
        assert(id == 1)
        if key == "union_line_model" then return 2 end
        if key == "union_line_bonus" then return 15 end
      end,
    }
    gl = {Color = function() end, Text = function(text) drawn[#drawn + 1] = text end}
    dofile("mutators/units/zzz_union_foreman/luaui/widgets/zzz_union_lines.lua")
    widget:SelectionChanged({1,2})
    widget:DrawScreen()
    allied = false
    widget:DrawScreen()
    allied = true
    widget:SelectionChanged({})
    widget:DrawScreen()
    assert(#drawn == 1 and drawn[1] == "Spin Cycle +15%")
  `);
});
