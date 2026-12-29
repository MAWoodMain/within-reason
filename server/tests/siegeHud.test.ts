import { it } from 'vitest';
import { siegeModOptions } from '@within-reason/shared';
import { runLuaFixture } from './luaFixture.js';

function runHud(options: Record<string, string>, test: string) {
  const settings = Object.entries(siegeModOptions(options))
    .map(([key, value]) => `${key}="${value}"`).join(', ');
  runLuaFixture(`
    local width, height, charge = 1920, 1080, 99
    local spectator, replay, hidden = false, false, false
    local labels, messages = {}, {}
    local mouseX, mouseY, tooltip = 0, 0, nil
    local right, bottom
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
      GetMouseState = function() return mouseX, mouseY end,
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
        right, bottom = math.max(right, x2), math.min(bottom, y1)
      end,
      Text = function(label, x, y) labels[label] = {x, y} end,
    }
    dofile("mutators/raptor-siege/luaui/widgets/gui_siege_hud.lua")
    widget:Initialize()
    local function draw()
      labels, tooltip = {}, nil
      right, bottom = 0, height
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
    assert(labels["Preset: Evolving"])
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

it('shows conversion only alongside the evolving income bonus', () => {
  runHud({ siege_preset: 'evolving', siege_conversion_only: '1' }, `
    draw()
    assert(labels["No extractors"] and labels["Income +5%"])
    local overview = widget:GetTooltip(table.unpack(labels["HELL RAPTORS"]))
    assert(overview:find("Preset: Evolving", 1, true))
    assert(overview:find("Conversion only", 1, true))
    assert(overview:find("T3 and T4 economy buildings", 1, true))
  `);
});

it('keeps controls clear of BAR’s player list, stacked game info and spectator strip', () => {
  runHud({}, `
    width, height = 1280, 720
    local function strip(top)
      return { GetPosition = function() return { top, 1050, 0, width, 0.82 } end }
    end
    WG.advplayerlist_api = strip(240)
    WG.music, WG.displayinfo, WG.playertv = strip(255), strip(275), strip(295)
    widget:ViewResize()
    draw()
    assert(right < 1050 or bottom > 275)
    local repair = labels.Repair
    click("-")
    draw()
    assert(labels["Preset: Normal"])
    assert(not widget:IsAbove(table.unpack(repair)))
    click("+")
    draw()
    assert(widget:IsAbove(table.unpack(repair)))
    WG.displayinfo = strip(255)
    draw()
    assert(right > 1050 and bottom > 255)
    spectator = true
    draw()
    assert(labels.Spectating and (right < 1050 or bottom > 295))
    spectator = false
    WG.displayinfo, WG.music = nil, { GetPosition = function() return false end }
    WG.advplayerlist_api = strip(320)
    draw()
    assert(right < 1050 or bottom > 320)
  `);
});

it('shows action and overview tooltips on hover and suppresses them while dragging', () => {
  runHud({ siege_queens: '1', siege_waves: 'swarm,air' }, `
    WG.tooltip = { ShowTooltip = function(_, text) tooltip = text end }
    draw()
    assert(tooltip == nil)
    mouseX, mouseY = table.unpack(labels.Repair)
    draw()
    assert(tooltip:find("25%", 1, true))
    mouseX, mouseY = table.unpack(labels.Supply)
    draw()
    assert(tooltip:find("500 metal", 1, true))
    mouseX, mouseY = table.unpack(labels["HELL RAPTORS"])
    draw()
    assert(tooltip:find("Raptor AI difficulty: Epic", 1, true))
    assert(tooltip:find("Defeat the queen.", 1, true))
    assert(tooltip:find("Extra waves: Swarm, Air Raid", 1, true))
    assert(widget:MousePress(mouseX, mouseY, 1))
    draw()
    assert(tooltip == nil)
    widget:MouseRelease()
    assert(#messages == 0)
  `);
});

it('fits a small screen, clamps dragging and collapses without leaving invisible buttons', () => {
  runHud({ siege_preset: 'easy', siege_support: '0', siege_waves: 'none' }, `
    width, height = 800, 600
    widget:ViewResize()
    rules.siege_next_wave, rules.siege_grace_end = "none", 3000
    draw()
    assert(not labels.Repair and labels.Off and labels["Grace  1:30"])
    assert(widget:GetTooltip(table.unpack(labels["Preset: Easy"])):find("Raptor AI difficulty: Normal", 1, true))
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
