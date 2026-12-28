import { it } from 'vitest';
import { normalizeSiegeOptions } from '@within-reason/shared';
import { runLuaFixture } from './luaFixture.js';

function runHud(options: Record<string, string>, test: string) {
  const settings = Object.entries(normalizeSiegeOptions(options))
    .map(([key, value]) => `${key}="${value}"`).join(', ');
  runLuaFixture(`
    local width, height, charge = 1920, 1080, 99
    local spectator, replay, hidden = false, false, false
    local labels, messages = {}, {}
    local rules = {
      siege_anger = 35, siege_queens_killed = 2, siege_bonus = 5,
      siege_next_wave = "air", siege_wave_count = 4, siege_next_frame = 2100,
    }
    widget, WG, Game = {}, {}, { gameSpeed = 30 }
    Spring = {
      GetModOptions = function() return { ${settings} } end,
      GetViewGeometry = function() return width, height end,
      GetGameRulesParam = function(key) return rules[key] end,
      GetGameFrame = function() return 300 end,
      GetSpectatingState = function() return spectator end,
      IsReplay = function() return replay end,
      IsGUIHidden = function() return hidden end,
      GetMouseState = function() return 0, 0 end,
      GetMyTeamID = function() return 7 end,
      GetTeamRulesParam = function(team, key)
        assert(team == 7 and key == "siege_charge")
        return charge
      end,
      SendLuaRulesMsg = function(msg) messages[#messages + 1] = msg end,
    }
    gl = {
      Color = function() end,
      Rect = function(x1, y1, x2, y2)
        assert(x1 >= 0 and x2 <= width and y1 >= 0 and y2 <= height)
      end,
      Text = function(label, x, y) labels[label] = {x, y} end,
    }
    dofile("mutators/raptor-siege/luaui/widgets/gui_siege_hud.lua")
    widget:Initialize()
    local function draw()
      labels = {}
      widget:DrawScreen()
    end
    local function click(label)
      local x, y = table.unpack(labels[label])
      assert(widget:IsAbove(x, y))
      assert(widget:MousePress(x, y, 1))
      widget:MouseRelease()
    end
    ${test}
  `);
}

it('reports siege progress and only sends support requests for a charged player', () => {
  runHud({ siege_preset: 'evolving' }, `
    draw()
    assert(labels["Extra wave 5   Air Raid"] and labels["1:00"])
    assert(labels["Income +5%"] and labels["Queens slain  2 / 12"])
    click("Repair")
    charge, spectator = 100, true
    click("Supply")
    spectator, replay = false, true
    click("Repair")
    assert(#messages == 0)
    replay = false
    click("Repair")
    click("Supply")
    assert(messages[1] == "siege:repair" and messages[2] == "siege:supply")
    hidden = true
    assert(not widget:IsAbove(table.unpack(labels.Repair)))
    draw()
    assert(next(labels) == nil)
  `);
});

it('fits a small screen, clamps dragging and collapses without leaving invisible buttons', () => {
  runHud({ siege_support: '0', siege_waves: 'none' }, `
    width, height = 800, 600
    widget:ViewResize()
    rules.siege_next_wave, rules.siege_grace_end = "none", 3000
    draw()
    assert(not labels.Repair and labels.Off and labels["Grace  1:30"])
    local x, y = table.unpack(labels["HELL RAPTORS"])
    assert(widget:MousePress(x, y, 1))
    widget:MouseMove(0, 0, -1000, -1000)
    widget:MouseRelease()
    draw()
    local old = labels.Off
    click("-")
    draw()
    assert(not labels.Off and not widget:IsAbove(table.unpack(old)))
    click("+")
    draw()
    assert(labels.Off)
  `);
});
