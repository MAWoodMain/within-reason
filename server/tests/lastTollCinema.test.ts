import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

it('plays nine films, restores cameras and keeps local replays separate from skip voting', () => {
  runLuaFixture(`
    widget, WG, Game, GL = {}, {}, { gameSpeed=30 }, { TRIANGLE_FAN=1, QUADS=2 }
    local rules={lt_voters=2, lt_votes=0}
    local frame, spectator, replay, muted=1,false,false,true
    local models=0
    UnitDefNames=setmetatable({}, {__index=function(_,key) return {id=key} end})
    local labels, heard, messages, moves, previous={},{},{},{},{name="ta"}
    local function noop() end
    VFS = {Include=function(file) return dofile("mutators/last-toll/"..file) end}
    Spring = {
      GetGameRulesParam=function(k) return rules[k] end,
      GetGameFrame=function() return frame end,
      GetViewGeometry=function() return 1280,720 end,
      GetConfigInt=function() return muted and 0 or 1 end,
      GetConfigFloat=function() return 1 end,
      IsGUIHidden=function() return false end,
      GetSpectatingState=function() return spectator end,
      IsReplay=function() return replay end,
      GetMouseState=function() return 1,1 end,
      GetGroundHeight=function() return 10 end,
      GetTeamList=function(ally) return {ally} end,
      GetCameraState=function() return previous end,
      SetCameraState=function(c) moves[#moves+1]=c end,
      PlaySoundFile=function(file) heard[#heard+1]=file end,
      SendLuaRulesMsg=function(msg) messages[#messages+1]=msg end,
    }
    gl = {
      Color=noop, Rect=noop, BeginEnd=function(_,fn) fn() end, Vertex=noop,
      GetTextWidth=function(s) return #s * 0.6 end,
      Text=function(s,x,y) labels[s]={x,y} end,
      DepthTest=noop, DepthMask=noop, PushMatrix=noop, Translate=noop, Rotate=noop, PopMatrix=noop,
      UnitShape=function(_,side)
        assert(rules.lt_phase==1 and (side==0 or side==1))
        models=models+1
      end,
    }
    local function draw(n)
      labels,frame={},n
      widget:Update()
      widget:DrawWorld()
      widget:DrawScreen()
    end
    local function click(label)
      local pt=assert(labels[label],label)
      assert(widget:MousePress(pt[1],pt[2],1))
    end
    local story=VFS.Include("luarules/configs/zzz_lt_story.lua")
    local maps=VFS.Include("luarules/configs/zzz_lt_layouts.lua")
    dofile("mutators/last-toll/luaui/widgets/gui_lt_cinema.lua")
    widget:Initialize()
    for m,seconds in ipairs({35,30,38,32,28,36,37,33,39}) do
      local s=story[m]
      local timing=VFS.Include("luarules/configs/zzz_lt_timing.lua")[m]
      assert(timing.intro==seconds and timing.victory==(m==7 and 32 or m==9 and 45 or 18))
      models=0
      rules.lt_phase,rules.lt_since,rules.lt_mission,rules.lt_mid,rules.lt_line=1,1,m,0,0
      for i=0,seconds*2-1 do
        draw(1+i*15)
        local c=moves[#moves]
        assert(c.name=="spring" and c.px>=0 and c.px<=maps[m].w and c.pz>=0 and c.pz<=maps[m].h)
        assert(labels["Skip film   0/2"] and labels[math.ceil(seconds-i/2).."s"])
      end
      assert(models==seconds*2*#s.actors and models>0)
      spectator=true
      draw(frame)
      assert(not labels["Skip film   0/2"])
      spectator,replay=false,true
      draw(frame)
      assert(not labels["Skip film   0/2"])
      replay=false
      draw(frame)
      click("Skip film   0/2")
      draw(frame)
      click("Voted   0/2")
      assert(#messages==m and messages[m]=="lt:skip")
      rules.lt_phase,rules.lt_since=2,frame+1
      draw(frame+1)
      assert(moves[#moves]==previous and labels["FIELD ORDERS"])
      local before=#moves
      muted=false
      rules.lt_mid=frame+330
      draw(rules.lt_mid)
      assert(labels[string.upper(s.inset[1][3])])
      click("X")
      draw(frame+1)
      assert(not labels.X)
      WG.ltCinema.toggleLog()
      draw(frame+1)
      assert(WG.ltCinema.logOpen())
      click("Replay scene")
      assert(not WG.ltCinema.logOpen())
      local start=frame+1
      for i=0,s.insetSeconds-1 do draw(start+30*i) end
      assert(labels[string.upper(s.inset[2][3])])
      assert(#heard==2)
      heard,muted={},true
      for i,group in ipairs(s.radio) do
        rules.lt_line,rules.lt_lineframe=i,frame+600
        draw(rules.lt_lineframe)
        assert(labels[string.upper(group[1][1])])
        for j=2,#group do draw(frame+270) end
      end
      assert(before==#moves and #messages==m)
      rules.lt_phase,rules.lt_since=3,frame+1
      for i=0,timing.victory*2-1 do
        draw(rules.lt_since+15*i)
        assert(labels[math.ceil(timing.victory-i/2).."s"])
      end
      if m==9 then assert(labels["Eight hours later, Senn comes back."]) end
      assert(#heard==0)
    end
    -- Rejoining after a scene recovers its transcript without taking the camera.
    rules.lt_phase,rules.lt_since=2,frame-4800
    rules.lt_mid,rules.lt_lineframe=frame-1800,frame-1200
    draw(frame)
    assert(not labels.X)
    WG.ltCinema.toggleLog()
    draw(frame+1)
    assert(labels["Replay scene"] and labels["Senn signs for the morning."])
    click("Close")
    -- A warning gets priority. Both voice and inset are delivered once safe.
    rules.lt_phase=4
    draw(frame+1)
    rules.lt_phase,rules.lt_mission,rules.lt_line=2,6,1
    rules.lt_mid,rules.lt_lineframe,rules.lt_raid1=frame+1,frame+1,frame+150
    draw(frame+1)
    assert(not labels.X)
    draw(frame+151)
    assert(labels.KITE)
    draw(frame+241)
    assert(labels.CHILD)
    widget:Shutdown()
    assert(not WG.ltCinema)
  `);
});
