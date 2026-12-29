import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

const fixture = `
  local function zero() return 0 end
  local function fallback(_, default) return default end
  local width, height, moba = 1920, 1080, "1"
  local root = "mutators/moba-rift/"
  local teams = {0, 1, 2, 3}
  local hidden = {[1] = true}
  local counted = {}
  widget, WG, LOG, UnitDefs, FeatureDefs, Game = {}, {}, {}, {}, {}, {}
  Spring = {
    GetConfigFloat = fallback, GetConfigInt = fallback, GetConfigString = fallback, GetKeyBindings = function() return {} end,
    GetViewGeometry = function() return width, height, 0, 0 end,
    GetModOptions = function() return { moba_mode = moba } end,
    GetLocalTeamID = zero, GetLocalPlayerID = zero, GetLocalAllyTeamID = zero,
    GetPlayerList = function() return {} end,
    GetPlayerInfo = function() return "test" end,
    GetSpectatingState = function() return false end,
    GetTeamRulesParam = function(id, name)
      assert(name == "moba_hidden_team")
      return hidden[id] and 1 or nil
    end,
    GetAllyTeamList = function() return {0, 1} end,
    GetTeamList = function(allyID)
      if allyID == nil then return teams end
      if allyID == 0 then return {0,1} end
      if allyID == 1 then return {2,3} end
    end,
    GetGaiaTeamID = function() return 3 end,
    GetGameFrame = function() return 1 end,
    GetTeamUnitCount = function(id)
      counted[#counted+1] = id
      return 10
    end,
  }
  gl = {GetViewSizes = Spring.GetViewGeometry}
  VFS = {LoadFile = function() return nil end, Include = function(path) return dofile(root .. path) end}
  WG.FlowUI = {Draw={}, elementPadding=5, elementCorner=3, elementMargin=4}
  WG.fonts = {getFont = function() return {GetTextWidth = function() return 1 end} end}
`;

it('excludes neutral and dynamically hidden teams from both the roster and unit totals', () => {
  runLuaFixture(fixture + `
    local rules = VFS.Include("luaui/include/moba_widget_rules.lua")
    assert(table.concat(rules.visibleTeams(), ",") == "0,2" and #teams == 4)
    assert(table.concat(rules.visibleTeams(0), ",") == "0")
    assert(#rules.visibleTeams(2) == 0)
    assert(loadfile(root .. "luaui/widgets/gui_advplayerslist.lua"))
    dofile(root .. "luaui/widgets/gui_advplayerslist_unittotals.lua")
    widget:Update(1.1)
    assert(table.concat(counted, ",") == "0,2")
    counted, hidden = {}, {[0] = true}
    widget:Update(1.1)
    assert(table.concat(counted, ",") == "1,2")
    assert(table.concat(rules.visibleTeams(0), ",") == "1")
  `);
});

it('keeps MOBA chat at the top left after resizing and follows the stock top bar in regular games', () => {
  runLuaFixture(fixture + `
    BAR = {Utilities = {IsDevMode = function() return false end}, I18N = function(key) return key end}
    require = function() return {GetAutocompleteAliases = function() return {} end, GetImagePath = zero} end
    math.clamp = function(n, lo, hi) return math.max(lo, math.min(n,hi)) end
    WG.topbar = {GetPosition = function() return {400,500} end}
    local function area()
      widget:ViewResize()
      for i=1,200 do
        local name, value = debug.getupvalue(widget.ViewResize, i)
        if name == "activationArea" then return value end
      end
      error("missing chat activation area")
    end
    dofile(root .. "luaui/widgets/gui_chat.lua")
    local bounds = area()
    assert(bounds[1] == 15 and bounds[3] == 489 and bounds[4] == 1063)
    width, height = 1280, 720
    bounds = area()
    assert(bounds[1] == 10 and bounds[3] == 326 and bounds[4] == 709)
    widget, moba = {}, "0"
    dofile(root .. "luaui/widgets/gui_chat.lua")
    bounds = area()
    assert(bounds[1] == 400 and bounds[3] == 947 and bounds[4] == 496)
  `);
});

it('reproduces the packaged BAR widget overrides without an engine install', () => {
  execFileSync('python3', [path.resolve(import.meta.dirname, '../../scripts/moba_assets/widgets/overrides.py')]);
});
