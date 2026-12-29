import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

const cinemaFixture = `
    widget, WG, Game, GL = {}, {}, { gameSpeed=30 }, { TRIANGLE_FAN=1, QUADS=2 }
    local rules={lt_voters=2, lt_votes=0}
    local frame, spectator, replay, muted=1,false,false,true
    local gameOver, menu, commands, reloads=false,"",{},{}
    local models, text=0,{}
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
      IsGameOver=function() return gameOver end,
      GetMenuName=function() return menu end,
      SendCommands=function(cmd) commands[#commands+1]=cmd end,
      Reload=function(args) reloads[#reloads+1]=args end,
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
      Text=function(s,x,y)
        labels[s]={x,y}
        text[#text+1]=s
      end,
      DepthTest=noop, DepthMask=noop, PushMatrix=noop, Translate=noop, Rotate=noop, PopMatrix=noop,
      UnitShape=function(_,side)
        assert(rules.lt_phase==1 and (side==0 or side==1))
        models=models+1
      end,
    }
    local function draw(n)
      labels,text,frame={},{},n
      widget:Update()
      widget:DrawWorld()
      widget:DrawScreen()
    end
    local function assertCaption(line)
      -- The widget may wrap dialogue across several gl.Text calls.
      assert(table.concat(text," "):find(line,1,true),line)
    end
    local function click(label)
      local pt=assert(labels[label],label)
      assert(widget:MousePress(pt[1],pt[2],1))
    end
    local story=VFS.Include("luarules/configs/zzz_lt_story.lua")
    local maps=VFS.Include("luarules/configs/zzz_lt_layouts.lua")
    local function loadCinema()
      widget={}
      dofile("mutators/last-toll/luaui/widgets/gui_lt_cinema.lua")
      widget:Initialize()
    end
    local function assertOutsideReleased()
      assert(not widget:IsAbove(1,1) and not widget:MousePress(1,1,1))
    end
    local function assertNoReturn()
      assert(not labels["Return to lobby"] and not WG.ltCinema.returnBounds())
      assert(#commands==0 and #reloads==0)
    end
`;

it('plays nine films, restores cameras and keeps local replays separate from skip voting', () => {
  runLuaFixture(`${cinemaFixture}
    loadCinema()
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
      assert(labels[string.upper(s.inset[#s.inset][3])])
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
      assertCaption(s.close[#s.close][4])
      assert(#heard==0)
      assert(widget:IsAbove(1,1))
      assertNoReturn()
      -- The last simulation frame can stay frozen before the engine reports the result.
      draw(rules.lt_since+timing.victory*Game.gameSpeed)
      assert(not labels["0s"] and not labels[string.upper(maps[m].name)])
      assertOutsideReleased()
      assertNoReturn()
    end
    -- Rejoining after a scene recovers its transcript without taking the camera.
    rules.lt_phase,rules.lt_since=2,frame-4800
    rules.lt_mid,rules.lt_lineframe=frame-1800,frame-1200
    draw(frame)
    assert(not labels.X)
    WG.ltCinema.toggleLog()
    draw(frame+1)
    assert(labels["Replay scene"])
    local lastGroup=story[rules.lt_mission].radio[rules.lt_line]
    assertCaption(lastGroup[#lastGroup][2])
    click("Close")
    -- A warning gets priority. Both voice and inset are delivered once safe.
    rules.lt_phase=4
    draw(frame+1)
    rules.lt_phase,rules.lt_mission,rules.lt_line=2,6,1
    rules.lt_mid,rules.lt_lineframe,rules.lt_raid1=frame+1,frame+1,frame+150
    draw(frame+1)
    assert(not labels.X)
    draw(frame+151)
    local s=story[rules.lt_mission]
    assert(labels[string.upper(s.inset[1][3])])
    draw(frame+s.insetSeconds*Game.gameSpeed+1)
    assert(labels[string.upper(s.radio[1][1][1])])
    widget:Shutdown()
    assert(not WG.ltCinema)
  `);
});

it('offers a local return only after the engine ends a mission, including on UI reload', () => {
  runLuaFixture(`${cinemaFixture}
    local function finish(phase, fromReload, isReplay, menuName)
      rules.lt_mission,rules.lt_since,rules.lt_phase=1,1,phase
      commands,reloads,gameOver,replay,menu={},{},fromReload,isReplay,menuName
      frame=1+VFS.Include("luarules/configs/zzz_lt_timing.lua")[1].victory*Game.gameSpeed
      loadCinema()
      if not fromReload then
        draw(frame)
        assertNoReturn()
        widget:GameOver({phase==3 and 0 or 1})
      end
      draw(frame)
      draw(frame)
      assertOutsideReleased()
      assert(#commands==0 and #reloads==0 and not labels["0s"])
      if replay then
        assertNoReturn()
      else
        local x,y,w,h=WG.ltCinema.returnBounds()
        local label=assert(labels["Return to lobby"])
        assert(label[1]>=x and label[1]<x+w and label[2]>=y and label[2]<y+h)
        local cx,cy=x+w/2,y+h/2
        assert(widget:IsAbove(cx,cy))
        widget:MousePress(cx,cy,3)
        assert(#commands==0 and #reloads==0)
        draw(frame)
        assert(widget:MousePress(cx,cy,1))
        if menuName=="" then
          assert(#commands==1 and commands[1]:lower()=="quitforce" and #reloads==0)
        else
          assert(#reloads==1 and reloads[1]=="" and #commands==0)
        end
      end
      assert(#messages==0)
      widget:Shutdown()
    end
    finish(3,false,false,"")
    finish(4,false,false,"")
    finish(3,true,false,"Chobby")
    finish(3,false,true,"")
    finish(4,true,true,"")
  `);
});
