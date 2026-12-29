import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

const cinemaFixture = `
    widget, WG, Game, GL = {}, {}, { gameSpeed=30 }, { TRIANGLE_FAN=1, QUADS=2 }
    local rules={lt_voters=2, lt_votes=0}
    local frame, spectator, replay, muted=1,false,false,true
    local gameOver, menu, commands, reloads=false,"",{},{}
    local hidden, paused, speed, now=false,false,1,0
    local models, text=0,{}
    UnitDefNames=setmetatable({}, {__index=function(_,key) return {id=key} end})
    local labels, heard, messages, moves, previous={},{},{},{},{name="ta"}
    local function noop() end
    VFS = {Include=function(file) return dofile("mutators/last-toll/"..file) end}
    VFS.DirList=function() return {} end
    VFS.FileExists=function() return false end
    Spring = {
      GetGameRulesParam=function(k) return rules[k] end,
      GetGameFrame=function() return frame end,
      GetViewGeometry=function() return 1280,720 end,
      GetConfigInt=function() return muted and 0 or 1 end,
      GetConfigFloat=function() return 1 end,
      IsGUIHidden=function() return hidden end,
      GetGameSpeed=function() return speed,speed,paused end,
      GetTimer=function() return now end,
      DiffTimers=function(a,b) return a-b end,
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

it('keeps the map name and title clear of the Switchback minimap', () => {
  runLuaFixture(`${cinemaFixture}
    loadCinema()
    rules.lt_phase,rules.lt_since,rules.lt_mission=1,1,2
    draw(1)
    assert(labels["THE SWITCHBACK"][1]>320 and labels["02   /   Return fares"][1]>320)
    Spring.GetMiniMapGeometry=function() return 4,440,400,280,false,false end
    draw(2)
    assert(labels["THE SWITCHBACK"][1]>404 and labels["02   /   Return fares"][1]>404)
  `);
});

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
      assert(not labels["Voice on"])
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

const voiceFixture = `${cinemaFixture}
    local voices, stops, active={},{},nil
    local function path(key) return "sounds/zzz_lt_voice/"..key..".ogg" end
    VFS.DirList=function(dir,pattern) return {dir..pattern} end
    VFS.FileExists=function() return true end
    Spring.PlaySoundFile=function(file,volume,channel)
      if file:match("%.ogg$") then
        assert(channel=="ui" and volume>0)
        assert(not active, "speech overlap: "..tostring(active).." / "..file)
        voices[#voices+1],active=file,file
      else
        heard[#heard+1]=file
      end
      return true
    end
    Spring.StopSoundByFilename=function(file,channel)
      assert(channel=="ui" and file==active)
      stops[#stops+1],active=file,nil
    end
    rules.lt_phase,rules.lt_mission,rules.lt_since=1,1,1
    muted=false
    loadCinema()
`;

it('voices the current cut once and stops locally on pause, mute, skip or dismissal', () => {
  runLuaFixture(`${voiceFixture}
    draw(1)
    draw(2)
    assert(active==path("1_intro_1") and #voices==1)
    paused=true
    draw(2)
    assert(not active and #stops==1)
    paused=false
    draw(3)
    assert(#voices==1)
    draw(121)
    assert(active==path("1_intro_2"))
    click("Voice on")
    assert(not active and not widget:GetConfigData().voiceOn)
    draw(211)
    assert(#voices==2 and #heard==1) -- voice toggle leaves the knock intact
    click("Voice off")
    draw(301)
    assert(active==path("1_intro_4"))
    click("Skip film   0/2")
    assert(#messages==1 and messages[1]=="lt:skip")
    rules.lt_phase,rules.lt_since=2,302
    draw(302)
    assert(not active and #voices==3 and labels["FIELD ORDERS"])
    rules.lt_mid=700
    draw(700)
    assert(active==path("1_inset_1"))
    click("X")
    assert(not active)
    WG.ltCinema.toggleLog()
    draw(701)
    click("Voice on")
    draw(702)
    assert(labels["Voice off"])
    click("Voice off")
    draw(703)
    click("Replay scene")
    draw(704)
    assert(active==path("1_inset_1"))
    draw(795)
    assert(active==path("1_inset_2"))
    rules.lt_line,rules.lt_lineframe=1,1000
    draw(1000)
    assert(active==path("1_radio_1_1"))
    draw(1270)
    assert(active==path("1_radio_1_2"))
    WG.ltCinema.toggleLog()
    assert(not active and #messages==1)
    widget:Shutdown()
  `);
});

it('avoids stale lines, silent beats and missing clips while preserving captions and effects', () => {
  runLuaFixture(`${voiceFixture}
    replay=true
    draw(80) -- joined during a line
    assert(#voices==0)
    speed=4
    draw(121)
    hidden,speed=true,1
    draw(211)
    assert(active==path("1_intro_3") and #heard==1)
    muted,hidden=true,false
    draw(301)
    assert(not active and #voices==1)
    muted=false
    VFS.FileExists=function(file) return file~=path("1_intro_5") end
    draw(451)
    assert(#voices==1)
    assertCaption(story[1].intro[5][4])
    draw(571)
    assert(active==path("1_intro_6"))
    speed=3
    draw(572)
    assert(not active)
    speed=1
    rules.lt_mission,rules.lt_phase,rules.lt_since=9,2,600
    rules.lt_mid,rules.lt_line,rules.lt_lineframe=601,3,2000
    draw(2000)
    assert(active==path("9_radio_3_1"))
    rules.lt_phase,rules.lt_since=3,2010
    draw(2010)
    assert(active==path("9_close_1"))
    local count=#heard
    draw(2460)
    draw(2473)
    draw(2486)
    assert(not active and #heard==count+3)
    draw(2550)
    assert(active==path("9_close_5"))
    widget:GameOver({0})
    assert(not active)
    widget:Shutdown()
  `);
});

it('avoids sample overlap on engines where the playing line cannot be stopped', () => {
  runLuaFixture(`${voiceFixture}
    Spring.StopSoundByFilename=nil
    draw(1)
    assert(active==path("1_intro_1"))
    now=0.5
    rules.lt_phase,rules.lt_since,rules.lt_mid=2,1,80
    draw(80)
    assert(#voices==1)
    now,active=4,nil
    draw(170)
    assert(active==path("1_inset_2"))
    widget:Shutdown()
  `);
});

it('starts UI audio without DrawScreen or unit acknowledgements and respects master and UI mute', () => {
  runLuaFixture(`${voiceFixture}
    local settings={snd_unitsound=0, snd_volui=60, snd_volmaster=85}
    Spring.GetConfigInt=function(key) return assert(settings[key],key) end
    VFS.DirList=function() return {} end
    rules.lt_mission,hidden,frame=2,true,19
    widget:Update() -- First update 600 ms into the film, no draw pass.
    assert(active==path("2_intro_1") and heard[1]=="sounds/zzz_votive_tool.wav")
    assert(#moves==0)
    hidden=false
    draw(20)
    widget:DrawScreen()
    assert(#voices==1 and #heard==1)
    settings.snd_volui=0
    draw(21)
    assert(not active)
    draw(121)
    assert(#voices==1)
    settings.snd_volui,settings.snd_volmaster=60,0
    draw(421)
    assert(#voices==1 and #heard==1)
    settings.snd_volmaster=85
    draw(451) -- A late unmute must not queue old effects.
    assert(#voices==1 and #heard==1)
    replay=true
    draw(1)
    assert(#voices==2 and #heard==2 and #messages==0)
    widget:Shutdown()
  `);
});

it('retries rejected samples briefly, schedules three distinct knocks and never duplicates a successful cue', () => {
  runLuaFixture(`${voiceFixture}
    local play, rejected=Spring.PlaySoundFile,{}
    Spring.PlaySoundFile=function(file,volume,channel)
      if not rejected[file] then rejected[file]=true return false end
      play(file,volume,channel) -- some backends return nil on success
    end
    draw(224)
    assert(#heard==0 and #voices==0)
    draw(225)
    assert(active==path("1_intro_3") and #heard==1)
    draw(226)
    draw(238)
    draw(239)
    draw(251)
    draw(252)
    assert(#voices==1 and #heard==3)
    widget:Shutdown()
  `);
});

it('waits out a late first speech sample without missing the next cut on engines without sample stopping', () => {
  runLuaFixture(`${voiceFixture}
    Spring.StopSoundByFilename=nil
    now=0.6
    draw(19)
    assert(active==path("1_intro_1"))
    now=4
    draw(121)
    assert(#voices==1)
    now,active=4.56,nil
    draw(138)
    assert(active==path("1_intro_2"))
    widget:Shutdown()
  `);
});

it('maps each spoken caption to a distinct clip in all nine missions', () => {
  runLuaFixture(`${voiceFixture}
    local seen={}
    local function check(key,caption)
      assert(active==path(key) and not seen[key],key)
      seen[key]=true
      assertCaption(caption)
    end
    for m,s in ipairs(story) do
      rules.lt_mission,rules.lt_line,rules.lt_mid=m,0,0
      for _,section in ipairs({"intro","inset","close"}) do
        rules.lt_phase=section=="intro" and 1 or section=="inset" and 2 or 3
        -- Enter play after the field recap so the inset can run immediately.
        local start=frame+300
        rules.lt_since=start
        if section=="inset" then
          rules.lt_mid=start
          rules.lt_since=start-300
        end
        for i,cut in ipairs(s[section]) do
          draw(start+cut[1]*Game.gameSpeed)
          if cut[4]:sub(1,1)=="[" then
            assert(not active)
          else
            check(m.."_"..section.."_"..i,cut[4])
          end
        end
        if section=="inset" then
          for g,group in ipairs(s.radio) do
            rules.lt_line,rules.lt_lineframe=g,frame+300
            for j,line in ipairs(group) do
              draw(frame+300)
              check(m.."_radio_"..g.."_"..j,line[2])
            end
          end
        end
      end
    end
    assert(#voices==141)
    widget:Shutdown()
  `);
});
