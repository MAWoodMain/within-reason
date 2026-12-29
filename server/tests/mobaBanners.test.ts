import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

const fixture = `
  local rules = {moba_active=1}
  local now, hidden, respawn = 0, false, 0
  local banner, labels
  local function noop() end
  widget, GL = {}, {}
  gl = {
    Color=noop, Rect=noop, BeginEnd=noop, Vertex=noop, LineWidth=noop,
    Text=function(text) labels[text]=true end,
  }
  widgetHandler = { RegisterGlobal=function(_, name, fn) if name == 'MobaBanner' then banner = fn end end }
  Spring = {
    GetModOptions=function() return {moba_mode=1} end,
    GetGameFrame=function() return math.floor(now*30) end,
    GetGameRulesParam=function(key) return rules[key] end,
    GetTeamRulesParam=function(t, key) if key == 'moba_respawn_frame' then return respawn end end,
    GetLocalTeamID=function() return 0 end,
    GetSpectatingState=function() return false end,
    GetViewGeometry=function() return 1280, 720 end,
    GetTimer=function() return now end,
    DiffTimers=function(a,b) return a-b end,
    IsGUIHidden=function() return hidden end,
  }
  dofile('mutators/moba-rift/luaui/widgets/gui_moba_banners.lua')
  widget:Initialize()
  local function tick(dt)
    now = now + dt
    widget:Update(dt)
    labels = {}
    widget:DrawScreen()
  end
  tick(1)
`;

it('shows each tower destruction once and keeps polling as a fallback', () => {
  runLuaFixture(fixture + `
    rules.moba_blue_turrets = 2
    banner('turret', 'Red Top T1 Turret Destroyed!', '', 0)
    banner('turret', 'Red Mid T1 Turret Destroyed!', '', 0)
    tick(1)
    assert(labels['RED TOP T1 TURRET DESTROYED!'])
    tick(5)
    assert(labels['RED MID T1 TURRET DESTROYED!'])
    tick(5)
    assert(not next(labels), 'generic banner duplicated a synced event')
    rules.moba_blue_turrets = 3
    tick(1)
    assert(labels['BLUE TEAM DESTROYED A TURRET'])
  `);
});

it('uses the actual inhibitor respawn time, hides with the HUD and prioritizes victory', () => {
  runLuaFixture(fixture + `
    rules.moba_inhib_1_mid = (2 + 125)*30
    respawn = 600
    tick(1)
    assert(labels['Super Minions Deploying · Respawns in 2:05'] and labels['COMMANDER FALLEN'])
    hidden = true
    tick(1)
    assert(not next(labels))
    hidden = false
    banner('kill','Elimination!', '', 0)
    banner('victory','Blue Team Victory!', '', 0)
    tick(1)
    assert(labels['BLUE TEAM VICTORY!'] and not labels['COMMANDER FALLEN'])
    tick(9)
    assert(not next(labels), 'stale event after victory')
  `);
});
