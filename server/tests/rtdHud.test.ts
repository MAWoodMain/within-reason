import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

it('keeps Reverse TD orders tied to the visible role, group, slot and round', () => {
  runLuaFixture(`
    local function noop() end
    local sent, labels = {}, {}
    local frameX, frameY, team, spectator, replay = 1280, 720, 0, false, false
    local function checkBounds(x,y)
      assert(x>=0 and y>=0 and x<=frameX and y<=frameY, "HUD outside viewport")
    end
    widget, WG, UnitDefNames = {}, {}, {}
    local removed, minimapHidden, command = {}
    local replacement = {whInfo={name="Replacement"}}
    widgetHandler = {
      widgets = {
        {whInfo={name="Minimap",filename="LuaUI/Widgets/gui_minimap.lua"}},
        {whInfo={name="Reporter",filename="LuaUI/Widgets/gui_wr_bug_report.lua"}},
      },
      knownWidgets = {},
      FindWidget = function(_, name)
        if name=="Minimap" then return replacement end
        if name=="Notifications" then return {whInfo={name=name}} end
      end,
      RemoveWidget = function(_, w)
        removed[w.whInfo.name]=true
        if w==replacement then replacement=nil end
      end,
    }
    Spring = {
      GetGameFrame = function() return 0 end, SetDrawSelectionInfo = noop,
      SendCommands = function(msg) command=msg end,
      IsGUIHidden = function() return false end,
      GetSpectatingState = function() return spectator end,
      IsReplay = function() return replay end,
      GetMyTeamID = function() return team end,
      GetViewGeometry = function() return frameX,frameY end,
      GetConfigFloat = function() return 1 end,
      GetMouseState = function() return 0,0 end,
      SendLuaRulesMsg = function(msg) sent[#sent+1] = msg end,
    }
    gl = {
      Color = noop, SlaveMiniMap = function(hide) minimapHidden=hide end,
      Rect = function(x,y,x2,y2) checkBounds(x,y) checkBounds(x2,y2) end,
      GetTextWidth = function(str) return #str*0.55 end,
      Text = function(str,x,y) checkBounds(x,y) labels[str] = {x,y} end,
    }
    VFS = {Include = function(path) return dofile("mutators/reverse-td/" .. path) end}
    local C = VFS.Include("luarules/configs/zzz_rtd_combat.lua")
    local loop = VFS.Include("luarules/configs/zzz_rtd_game.lua")
    local s = loop.new({rtd_length="endless",rtd_difficulty="hard"}, {"Player"})
    local p = s.players[1]
    WG.WR_RTD = s
    VFS.Include("luaui/widgets/gui_wr_rtd.lua")
    widget:Initialize()
    widget:GamePreload()
    assert(removed.Notifications)
    widget:Update()
    assert(not minimapHidden and not command)
    Spring.GetGameFrame = function() return 2 end
    widget:Update()
    assert(removed.Replacement and not minimapHidden)
    widget:Update()
    assert(removed.Minimap and not removed.Reporter and minimapHidden and command=="tooltip 0")
    local function draw()
      labels = {}
      widget:DrawScreen()
    end
    local function click(label, command)
      local coords = assert(labels[label], label)
      local n = #sent
      assert(widget:MousePress(coords[1], coords[2], 1))
      assert(#sent == n + (command and 1 or 0), label)
      if command then
        assert(sent[#sent]=="rtd:" .. command, sent[#sent])
        assert(loop.action(s, team, sent[#sent]), sent[#sent])
      end
    end
    draw()
    click("GROUP 2")
    draw()
    click("Bottom", "lane:2:3")
    click("Column", "formation:2:3")
    click("+1s", "delay:2:3")
    click("Tank", "buy:2:2")
    click("Transport")
    click("Auto-fill", "auto")
    click("Clear 2", "clear:2")
    click("Ready    0/1", "ready")
    assert(p.ready)
    click("Tank")
    p.ready, s.round, p.points, p.budget = false, 4, 1, C.budget(4)
    click("Tank")
    draw()
    click(C.upgrades[1].name, "upgrade:1")
    click("Transport", "buy:1:7")
    spectator = true
    click("Tank")
    spectator, replay = false, true
    click("Tank")
    replay, team = false, 1
    click("Tank")
    team, s.style, s.architect = 0, "versus", 0
    click("Tank")
    s.players[2]={team=1,name="Opponent",score=3,groups={}}
    s.battle=C.new(10, "hard", 1)
    draw()
    click("#2")
    draw()
    click(C.towers[1].name, "tower:2:1")
    s.phase = "fight"
    click(C.towers[1].name)
    draw()
    assert(labels["ASSAULT"] and labels["3 pts"] and labels["+0 pool"] and labels["Cycles held   0/3"])
    s.phase, s.message = "over", "Game over"
    draw()
    assert(labels[s.message])
    spectator, s.phase = true, "plan"
    draw()
    assert(labels["Spectating"] and not labels["Ready    0/2"])
    spectator = false
    s = loop.new({rtd_style="versus"}, {"One","Two","Three","Four"})
    WG.WR_RTD = s
    assert(loop.action(s,2,"rtd:buy:2:1"))
    for _, res in ipairs({{800,600},{1920,1080},{3440,1440}}) do
      frameX,frameY = res[1],res[2]
      widget:ViewResize()
      for role=0,1 do
        s.architect=role
        draw()
        assert((labels["1 Top  +2s"] ~= nil) == (role == 1))
      end
    end
    widget:Shutdown()
    assert(not WG.RTDSelection and not WG.RTDPlannerWidth and not minimapHidden and command=="tooltip 1")
  `);
});
