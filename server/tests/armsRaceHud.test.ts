import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

it('recovers outstanding Arms Race bonuses in order and confirms only the visible team choice', () => {
  runLuaFixture(`
    local width, height, frame, team = 1280, 720, 1, 0
    local spectator, replay, dead, hidden = false, false, false, false
    local picks, sent, labels = {}, {}, {}
    local function bounds(x, y)
      assert(x>=0 and x<=width and y>=0 and y<=height, "HUD outside viewport")
    end
    widget, WG, Game = {}, {}, {gameSpeed=30}
    VFS = {Include=function(path) return dofile("mutators/arms-race/"..path) end}
    local options = VFS.Include("luarules/configs/zzz_arms_race_bonuses.lua")
    Spring = {
      GetGameFrame=function() return frame end,
      GetGameRulesParam=function(key)
        if key=="wr_ar_era" then return math.min(6, 1 + math.floor(frame/9000)) end
      end,
      GetTeamRulesParam=function(id,key) if id==0 then return picks[key] end end,
      GetViewGeometry=function() return width,height end,
      GetConfigFloat=function() return 1 end,
      GetMyTeamID=function() return team end,
      GetTeamInfo=function() return team,0,dead end,
      GetSpectatingState=function() return spectator end,
      IsReplay=function() return replay end,
      IsGUIHidden=function() return hidden end,
      GetMouseState=function() return 0,0 end,
      SendLuaRulesMsg=function(msg) sent[#sent+1]=msg end,
    }
    gl = {
      Color=function() end,
      Rect=function(x,y,x2,y2) bounds(x,y) bounds(x2,y2) end,
      Text=function(label,x,y) bounds(x,y) labels[label]={x,y} end,
      GetTextWidth=function(label) return #label*0.55 end,
    }
    local function loadHud()
      widget = {}
      VFS.Include("luaui/widgets/gui_wr_arms_race.lua")
      widget:Initialize()
    end
    local function draw()
      labels = {}
      widget:DrawScreen()
    end
    local function click(label)
      local xy=assert(labels[label],label)
      assert(widget:MousePress(xy[1],xy[2],1))
      widget:MouseRelease()
      draw()
    end
    loadHud()
    draw()
    assert(labels["5:00"] and not labels["25:00"])
    click("ARMS RACE")
    assert(labels["25:00"])
    click("ARMS RACE")
    frame=8999
    draw()
    assert(labels["0:01"])
    frame=9000
    draw()
    assert(labels[options[2][1].name] and labels["5:00"])
    click("ARMS RACE")
    assert(labels["BONUS READY"] and not labels[options[2][1].name])
    click("ARMS RACE")
    click(options[2][1].name)
    local confirm = "Confirm "..options[2][1].name
    team=1
    click(confirm)
    assert(#sent==0)
    team=0
    draw()
    click(options[2][1].name)
    picks.wr_ar_pick_2=2  -- Another player on the team acted first.
    click(confirm)
    assert(#sent==0)
    frame=27000
    loadHud()
    draw()
    assert(labels["2 BONUSES READY"])
    for i=3,6 do
      frame=math.max(frame,(i-1)*9000)
      width,height=i*320,i*200
      widget:ViewResize()
      draw()
      for _,bonus in ipairs(options[i]) do click(bonus.name) end
      assert(#sent==i-3)
      click("Confirm "..options[i][3].name)
      assert(sent[i-2]=="wr_ar_pick:"..i..":3")
      picks["wr_ar_pick_"..i]=3
      draw()
    end
    click("ARMS RACE")
    assert(labels["FINAL"] and labels["Active   /   "..options[2][2].name])
    local xy=labels["ARMS RACE"]
    assert(widget:GetTooltip(xy[1],xy[2]):find(options[4][3].description,1,true))
    assert(widget:MousePress(xy[1],xy[2],1))
    widget:MouseMove(-200,-200)
    widget:MouseRelease()
    draw()
    picks={}
    for i=1,3 do
      spectator,replay,dead=i==1,i==2,i==3
      loadHud()
      draw()
      click("ARMS RACE")
      assert(labels["25:00"] and not labels[options[2][1].name])
    end
    hidden=true
    draw()
    assert(not next(labels) and not widget:IsAbove(xy[1],xy[2]))
  `);
});
