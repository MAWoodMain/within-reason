import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

it('previews rank benefits and keeps evolution separate from ordinary upgrades', () => {
  runLuaFixture(`
    widget, GL = {}, {}
    local params = {
      td_tower_id = "zzz_td_twr_llt", td_rank = 9, td_levelup_cost = 80,
      td_dmg_mult = 3.35, td_next_dmg_mult = 4,
      td_evolve_cost = 170,
    }
    local selection, metal, labels, sent = {7}, 170, {}, {}
    local mouseX, mouseY, enabled = 0, 0, true
    Spring = {
      GetUnitRulesParam = function(_, name) return params[name] end,
      GetMouseState = function() return mouseX, mouseY end,
      GetSelectedUnits = function() return selection end,
      GetTeamResources = function() return metal end,
      GetUnitTeam = function() return 0 end,
      ValidUnitID = function() return true end,
      GetUnitIsDead = function() return false end,
      GetModOptions = function() return {td_mode="1"} end,
      GetGameRulesParam = function(name)
        if name == "td_catalog_json" then
          if enabled then
            return '[{"id":"zzz_td_twr_llt","name":"Light Laser","cost":85,"evolveCost":170,"evolutionName":"Flashpoint","evolutionDescription":"+30% damage, +100% instead vs fast creeps."}]'
          end
          return '[{"id":"zzz_td_twr_llt"},{"id":"zzz_skyfair_lanternhouse","isSensor":true}]'
        end
      end,
      SendLuaRulesMsg = function(msg) table.insert(sent, msg) end,
    }
    gl = setmetatable({
      GetTextWidth = function(txt) return #txt * 0.6 end,
      Text = function(txt, x, y) labels[txt] = { x, y } end,
      BeginEnd = function(_, fn, ...) fn(...) end,
    }, { __index = function() return function() end end })
    dofile("mutators/tower-defense/luaui/widgets/gui_td_hud.lua")
    widget:Initialize()
    local function draw()
      labels = {}
      widget:DrawScreen()
    end
    local function click(label)
      local pos = assert(labels[label], label)
      assert(widget:MousePress(pos[1] - 3, pos[2], 1))
    end
    widget:ViewResize(800, 600)
    selection = {}
    draw()
    mouseX, mouseY = labels["85 M"][1], labels["85 M"][2]
    draw()
    assert(labels.Flashpoint and labels["Evolve at 10   170 M"] and labels["creeps."])
    mouseX, mouseY, selection = 0, 0, {7}
    draw()
    assert(labels["DMG  3.35x   Next 4.00x"] and labels.Flashpoint and labels["Evolve at 10   170 M"])
    assert(labels["+30% damage, +100% instead vs fast "] and labels["creeps."][2] > labels["LEVEL UP [U]"][2])
    assert(not widget:KeyPress(101, {}, false))
    click("Flashpoint")
    assert(#sent == 0)
    click("LEVEL UP [U]")
    assert(table.remove(sent) == "td_levelup:7")

    params.td_rank, params.td_levelup_cost, metal = 10, 0, 169
    draw()
    click("EVOLVE [E]   170 M")
    assert(not widget:KeyPress(101, {}, false) and #sent == 0)
    metal = 170
    draw()
    assert(not widget:KeyPress(117, {}, false) and not widget:KeyPress(101, {}, true))
    assert(#sent == 0)
    click("EVOLVE [E]   170 M")
    assert(table.remove(sent) == "td_evolve:7")
    assert(widget:KeyPress(101, {}, false) and table.remove(sent) == "td_evolve:7")
    selection = {9}
    click("EVOLVE [E]   170 M")
    selection = {7,9}
    draw()
    assert(not labels.Flashpoint and not widget:KeyPress(101, {}, false) and #sent == 0)

    selection = {7}
    params.td_evolve_cost, params.td_evolved, params.td_dmg_mult = 0, 1, 5.2
    draw()
    assert(labels.Flashpoint and labels.EVOLVED and labels["DMG  5.20x"] and labels["creeps."])
    assert(not widget:KeyPress(101, {}, false))
    params.td_evolved, enabled = 0, false
    widget:Update(1)
    draw()
    assert(not labels.Flashpoint and labels["MAX RANK"] and not widget:KeyPress(101, {}, false))

    params.td_tower_id, params.td_rank, params.td_levelup_cost = "zzz_skyfair_lanternhouse", 1, 60
    params.td_detector_radius, params.td_next_detector_radius = 666, 686
    draw()
    assert(labels["Sight  666   Next 686"] and not labels["Kills: "])
    assert(widget:KeyPress(117, {}, false) and table.remove(sent) == "td_levelup:7")
  `);
});

it('marks evolved footprints and draws the selected detector at its current radius', () => {
  runLuaFixture(`
    widget, WG, GL = {}, {}, { LINES = 1, LINE_LOOP = 2 }
    local evolved, marker, radius, primitive = 1
    Spring = {
      GetModOptions = function() return {td_mode="1"} end,
      GetGameRulesParam = function(key)
        if key == "td_arena_grid" then return string.rep("P", 28*20) end
        if key == "td_catalog_json" then
          return '[{"id":"zzz_td_twr_sensor","footprint":[2,2],"isSensor":true,"detectorRadius":650}]'
        end
      end,
      GetTeamUnits = function() return {7} end,
      GetSelectedUnits = function() return {7} end,
      ValidUnitID = function() return true end,
      GetUnitDefID = function() return 1 end,
      GetUnitPosition = function() return 100, 0, 100 end,
      GetUnitRulesParam = function(_, key)
        if key == "td_tower_id" then return "zzz_td_twr_sensor" end
        if key == "td_evolved" then return evolved end
        if key == "td_detector_radius" then return 1365 end
      end,
    }
    UnitDefs = {{name="zzz_td_twr_sensor"}}
    gl = setmetatable({
      BeginEnd = function(kind, fn) primitive = kind fn() end,
      Vertex = function(x, y, z)
        if primitive == GL.LINES and x == 82 and z == 82 then marker = true end
        if primitive == GL.LINE_LOOP then radius = math.max(radius or 0, x-100) end
      end,
    }, { __index = function() return function() end end })
    dofile("mutators/tower-defense/luaui/widgets/gui_td_builder.lua")
    widget:Initialize()
    widget:Update(0.5)
    widget:DrawWorldPreUnit()
    assert(marker)
    widget:DrawWorld()
    assert(radius == 1365)
    evolved, marker = 0, false
    widget:Update(0.5)
    widget:DrawWorldPreUnit()
    assert(not marker)
  `);
});
