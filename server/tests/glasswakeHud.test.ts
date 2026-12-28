import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

it('keeps Glasswake votes bound to the visible ballot and marks the synced danger zone', () => {
  runLuaFixture(`
    widget, WG, UnitDefNames = {}, {}, {}
    Game = { gameSpeed = 30, mapSizeX = 8192, mapSizeZ = 8192 }
    local rules = {
      gw_enabled = 1, gw_state = 1, gw_wave = 5, gw_waves = 6,
      gw_x = 1024, gw_z = 3072, gw_next = 1800, gw_crown = 1,
      gw_vote_end = 1800, gw_vote_supplies = 2, gw_vote_repair = 1,
    }
    local frame, spectator, replay, dead = 1500, false, false, false
    local messages, labels = {}, {}
    local function noop() end
    Spring = {
      GetGameRulesParam = function(key) return rules[key] end,
      GetGameFrame = function() return frame end,
      GetSpectatingState = function() return spectator end,
      IsReplay = function() return replay end,
      GetMyPlayerID = function() return 7 end,
      GetMyTeamID = function() return 0 end,
      GetTeamInfo = function() return 0, 7, dead, false, "Armada", 0 end,
      GetViewGeometry = function() return 1280, 720 end,
      GetConfigFloat = function() return 1 end,
      IsGUIHidden = function() return false end,
      GetMouseState = function() return 0, 0 end,
      GetGroundHeight = function() return 0 end,
      SendLuaRulesMsg = function(message) messages[#messages + 1] = message end,
    }
    gl = {
      Color = noop, Rect = noop, LineWidth = noop, GetTextWidth = string.len,
      Text = function(label, x, y) labels[label] = { x, y } end,
    }
    dofile("mutators/glasswake/luaui/widgets/gui_glasswake.lua")
    widget:Initialize()
    widget:DrawScreen()
    local function click(label)
      local point = assert(labels[label], label)
      assert(widget:MousePress(point[1], point[2], 1))
      widget:MouseRelease()
    end
    click("Supplies")
    click("Repair")
    assert(messages[1] == "gw_vote:1800:1" and messages[2] == "gw_vote:1800:2")
    spectator = true
    click("Repair")
    spectator, replay = false, true
    click("Repair")
    replay, dead = false, true
    click("Repair")
    dead, frame, rules.gw_vote_end = false, 1800, 0
    click("Repair")
    assert(#messages == 2, "ineligible or stale vote sent")

    rules.gw_wave, rules.gw_next, rules.gw_boss = 6, 0, 5
    rules.gw_pulse, rules.gw_pulse_x, rules.gw_pulse_z, rules.gw_radius = 1950, 500, 720, 240
    Spring.GetUnitPosition = function() return 1400, 0, 820 end
    local warned, focused = false, false
    gl.DrawGroundCircle = function(x, y, z, radius)
      if x == 500 and z == 720 and radius == 240 then warned = true end
    end
    Spring.SetCameraTarget = function(x, y, z) focused = x == 1400 and z == 820 end
    widget:DrawScreen()
    widget:DrawWorldPreUnit()
    click("Locate boss  >")
    assert(warned and focused and labels["RESONANCE"])
    warned, frame = false, 1950
    widget:DrawWorldPreUnit()
    assert(not warned, "danger marker persisted after impact")
  `);
});
