import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

const fixture = `
  widget, WG = {}, {}
  local base = "mutators/last-toll/"
  VFS = { Include = function(path) return dofile(base .. path) end }
  Game = { gameSpeed=30, mapSizeX=5120, mapSizeZ=5120 }
  GL = { TRIANGLES=1, TRIANGLE_FAN=2, LINE_LOOP=3, LINE_STRIP=4, LINES=5 }
  local rules = {
    lt_phase=2, lt_stage=2, lt_mission=3, lt_revision=9,
    lt_order="Connect the east transformer", lt_progress="Cables 1/2",
    lt_hint="Move Copper Jack into the east ring.", lt_action="Connect", lt_action2="",
    lt_count=3, lt_kind1="done", lt_label1="West", lt_x1=1030, lt_z1=2510, lt_radius1=150,
    lt_kind2="target", lt_label2="East", lt_x2=4090, lt_z2=2510, lt_radius2=175,
    lt_kind3="vehicle", lt_label3="Copper Jack", lt_x3=3010, lt_z3=3700, lt_radius3=50,
    lt_raid2=840,
  }
  local frame, angle, w, h = 300, 0, 1280, 720
  local hidden, spectator, replay, dead, logOpen = false, false, false, false, false
  local labels, messages, cameras, pings, rings, vertices = {}, {}, {}, {}, {}, {}
  local function noop() end
  WG.ltCinema = { logOpen=function() return logOpen end, toggleLog=function() logOpen=not logOpen end }
  Spring = {
    GetGameRulesParam=function(key) return rules[key] end,
    GetGameFrame=function() return frame end,
    GetSpectatingState=function() return spectator end,
    IsReplay=function() return replay end,
    GetMyTeamID=function() return 0 end,
    GetTeamInfo=function() return 0, 7, dead, false, "Order", 0 end,
    GetPlayerInfo=function(id) return "Partner", true, id==4, 1, id==8 and 1 or 0 end,
    GetViewGeometry=function() return w,h end,
    GetConfigFloat=function() return 1 end,
    IsGUIHidden=function() return hidden end,
    GetMouseState=function() return 0,0 end,
    GetGroundHeight=function() return 10 end,
    GetMiniMapRotation=function() return angle end,
    WorldToScreenCoords=function(x,y,z) return x/6, h-z/8, 0.5 end,
    SendLuaRulesMsg=function(message) messages[#messages+1] = message end,
    SendLuaUIMsg=function(message, channel) assert(channel=="allies") pings[#pings+1]=message end,
    SetCameraTarget=function(x,y,z) cameras[#cameras+1] = {x,y,z} end,
  }
  gl = {
    Color=noop, LineWidth=noop, Rect=noop,
    BeginEnd=function(mode, fn, ...) assert(mode) fn(...) end,
    Vertex=function(x,y) vertices[#vertices+1]={x,y} end,
    GetTextWidth=function(label) return #label * 0.54 end,
    Text=function(label, x, y, size) labels[label]={x,y,size} end,
    DrawGroundCircle=function(x,y,z,r) rings[x]={z,r} end,
  }
  dofile(base .. "luaui/widgets/gui_lt_objectives.lua")
  widget:Initialize()
  local function draw()
    labels, rings, vertices = {}, {}, {}
    widget:DrawScreen()
    widget:DrawWorldPreUnit()
  end
  local function click(label)
    local point = assert(labels[label], "missing " .. label)
    assert(widget:IsAbove(point[1], point[2]), "unclickable " .. label)
    assert(widget:MousePress(point[1], point[2], 1))
    widget:MouseRelease()
  end
`;

it('uses shared objective state for map symbols, raid deadlines, rotations and local camera cycling', () => {
  runLuaFixture(fixture + `
    draw()
    assert(labels["Cables 1/2"] and labels["NE raid in 18s"])
    assert(rings[4090][2]==175 and rings[3010] and not rings[1030])
    assert(rings[4810] and rings[4810][1]==1500)
    click("Locate")
    click("Locate")
    click("East")
    click("Locate")
    assert(cameras[1][1]==4090 and cameras[2][1]==3010 and cameras[3][1]==4090)
    assert(#messages==0)
    click("Log")
    assert(logOpen)
    for i = 0, 3 do
      angle = i * math.pi/2
      widget:DrawInMiniMap(512, 256)
      local x, y = labels["2"][1], labels["2"][2] + labels["2"][3]*0.36
      local expected = ({{409,130.5},{251,204.5},{103,125.5},{261,51.5}})[i+1]
      assert(math.abs(x-expected[1])<0.01 and math.abs(y-expected[2])<0.01, "rotation " .. i)
    end
    rules.lt_raid2_x, rules.lt_raid2_z = 950,4050
    rules.lt_x3, frame = 2600,330
    draw()
    assert(rings[2600] and not rings[3010])
    assert(rings[950][1]==4050 and labels["SW raid in 17s"])
    rules.lt_kind2, frame = "done", 331
    draw()
    click("Locate")
    assert(cameras[4][1]==2600, "Locate stayed on a completed site")
    frame=840
    draw()
    assert(not rings[950] and not labels["SW raid in 0s"])
    rules.lt_stage, rules.lt_count, rules.lt_revision=3,0,10
    draw()
    assert(not next(rings) and not labels.Locate and labels["Connect both cables"])
  `);
});

it('binds campaign actions to visible revisions and only accepts current allied pings', () => {
  runLuaFixture(fixture + `
    rules.lt_action2="Reverse feed"
    draw()
    click("Connect")
    click("Reverse feed")
    assert(messages[1]=="lt:act:9:1" and messages[2]=="lt:act:9:2")
    click("Ping")
    click("Ping")
    assert(#pings==1 and pings[1]=="lt:ping:9:2")
    widget:RecvLuaMsg(pings[1], 4)
    widget:RecvLuaMsg(pings[1], 8)
    widget:RecvLuaMsg("lt:ping:8:2", 7)
    draw()
    assert(not labels["PING  East"])
    widget:RecvLuaMsg(pings[1], 7)
    draw()
    assert(labels["PING  East"])
    frame=460
    draw()
    assert(not labels["PING  East"])
    spectator=true
    click("Connect")
    click("Ping")
    spectator, replay=false,true
    click("Reverse feed")
    replay, dead=false,true
    click("Connect")
    dead, rules.lt_revision=false,10
    click("Connect")
    click("Locate")
    assert(#messages==2 and #pings==1 and #cameras==0)
    spectator=true
    draw()
    assert(not labels.Connect and not labels.Ping and labels.Locate)
    for _,phase in ipairs({1,3,4}) do
      rules.lt_phase=phase
      draw()
      widget:DrawInMiniMap(180,180)
      assert(not next(labels) and not next(rings) and not next(vertices))
    end
  `);
});

it('keeps Mission 2 help focused on the remaining work and relocates to construction', () => {
  runLuaFixture(fixture + `
    rules.lt_mission, rules.lt_stage, rules.lt_count=2,1,1
    rules.lt_requiredUnit="zzz_votive_arsenal"
    rules.lt_order, rules.lt_hint, rules.lt_progress="Build an Arsenal","Turnspit ready. Bridge scouted.","Arsenal 0%"
    rules.lt_action, rules.lt_raid2="",0
    rules.lt_kind1, rules.lt_label1, rules.lt_x1, rules.lt_z1="target","Suggested site",680,3400
    draw()
    frame=frame+45*Game.gameSpeed
    draw()
    assert(labels["Arsenal 0%"] and labels["Suggested site"] and labels["Required vehicle factory"])
    for label in pairs(labels) do
      assert(not label:find("repair") and not label:find("Send a scout"),label)
    end
    click("Locate")
    UnitDefNames = {zzz_votive_arsenal={id=35}}
    gl.Texture = function() return false end
    gl.TexRect = function() error("attempted to draw a missing texture") end
    rules.lt_order, rules.lt_progress="Finish the Arsenal","Arsenal 64%"
    rules.lt_label1, rules.lt_x1, frame="Arsenal",1400,frame+15
    draw()
    click("Locate")
    assert(labels["Arsenal 64%"] and labels["Required vehicle factory"] and not labels["Suggested site"])
    assert(cameras[1][1]==680 and cameras[2][1]==1400)
  `);
});

it('matches the Arsenal build picture without issuing orders or disrupting Locate', () => {
  runLuaFixture(fixture + `
    rules.lt_mission, rules.lt_stage, rules.lt_requiredUnit=2,1,"zzz_votive_arsenal"
    rules.lt_order, rules.lt_hint, rules.lt_progress="Build an Arsenal","Select a Tinker.","Arsenal 0%"
    rules.lt_action, rules.lt_raid2="",0
    rules.lt_kind1, rules.lt_label1, rules.lt_x1, rules.lt_z1="target","Suggested site",680,3400
    rules.lt_kind2, rules.lt_label2, rules.lt_x2, rules.lt_z2="vehicle","Turnspit",1184,2704
    rules.lt_kind3, rules.lt_label3, rules.lt_x3, rules.lt_z3="target","North bridge",2650,1060
    UnitDefNames = {zzz_votive_arsenal={id=35},zzz_votive_chapel={id=36}}
    local texture, picture
    gl.Texture = function(name) texture=name return true end
    gl.TexRect = function(x1,y1,x2,y2)
      assert(texture=="#35" and x1>0 and y1>0 and x2<=w and y2<=h)
      assert(x2>x1 and math.abs((x2-x1)-(y2-y1))<0.01)
      picture={(x1+x2)/2,(y1+y2)/2,x2-x1}
    end
    w,h=1024,600
    widget:ViewResize()
    draw()
    assert(picture and texture==false and labels["Required vehicle factory"])
    local x,y,size=table.unpack(picture)
    assert(widget:IsAbove(x,y))
    local tip=widget:GetTooltip(x,y)
    assert(tip:find("Arsenal") and tip:find("Chapel"))
    assert(widget:MousePress(x,y,1) and widget:MousePress(x,y,3))
    assert(#messages==0 and #pings==0 and #cameras==0)
    click("Locate")
    click("-")
    picture=nil
    draw()
    assert(picture and picture[3]<size and labels["Arsenal 0%"] and not labels["Required vehicle factory"])
    click("Locate")
    click("+")
    rules.lt_progress, frame="Arsenal 64%",frame+15
    picture=nil
    draw()
    assert(picture and labels["Arsenal 64%"])
    click("Locate")
    assert(cameras[1][1]==680 and cameras[2][1]==1184 and cameras[3][1]==2650)
    rules.lt_requiredUnit, frame="",frame+15
    picture=nil
    draw()
    assert(not picture and not labels["Required vehicle factory"])
    rules.lt_requiredUnit, rules.lt_stage, frame="zzz_votive_arsenal",2,frame+15
    draw()
    assert(not picture and not labels["Required vehicle factory"])
  `);
});

it('keeps live orders and raid warnings collapsed, with extra help after a stall', () => {
  runLuaFixture(fixture + `
    draw()
    frame = frame + 45*Game.gameSpeed
    rules.lt_raid2=frame+30
    draw()
    local hint = false
    for label in pairs(labels) do
      if label:find("A Deacon builds the Vault", 1, true) then hint = true end
    end
    assert(hint, "missing additional help")
    click("-")
    draw()
    assert(labels.Connect and labels["Cables 1/2"] and labels["NE raid in 1s"])
    assert(not labels["Secure both pads"])
    click("+")
    for mission=1,9 do
      for stage=1,3 do
        rules.lt_mission, rules.lt_stage = mission,stage
        rules.lt_revision = rules.lt_revision + 1
        w,h=1024,600
        widget:ViewResize()
        draw()
        frame=frame+1500
        draw()
        assert(labels[stage.."/3"] and labels["Locate"])
        local point = labels.Locate
        assert(point[1]>=0 and point[1]<=w and point[2]>=0 and point[2]<=h)
      end
    end
    hidden=true
    draw()
    assert(not next(labels) and not next(rings))
  `);
});

it('keeps the selected ring caption and raid callout clear of the panel and minimap', () => {
  runLuaFixture(fixture + `
    Spring.GetMiniMapGeometry=function() return 0,h-250,250,250,false,false end
    local record, terrain = gl.Text, {}
    gl.Text = function(label, x, y, size, align)
      if not terrain[label] then terrain[label] = {x,y} end
      record(label,x,y,size,align)
    end
    Spring.WorldToScreenCoords=function(x)
      if x == 4090 then return w-100,h-260,0.6 end
      if x == 4810 then return 120,h-15,0.8 end
      return w/2,h/2,0.5
    end
    draw()
    terrain = {}
    draw()
    local east = assert(terrain.East)
    assert(east[2]>0 and not widget:IsAbove(east[1],east[2]), "East hidden behind orders")
    assert(terrain["NE raid in 18s"][2] < h-250, "raid caption under the map")
    Spring.GetMiniMapGeometry=function() return 0,0,0,0,true,false end
    terrain = {}
    draw()
    assert(terrain["NE raid in 18s"][2] < h*0.67, "raid caption under BAR's custom map")
    WG.ltCinema.bounds = function() return 390,455,500,150 end
    terrain = {}
    Spring.WorldToScreenCoords=function() return 400,535,0.5 end
    draw()
    local raid = terrain["NE raid in 18s"]
    assert(raid[1] < 390 or raid[2] < 455, "raid caption clipped by the inset")
    Spring.WorldToScreenCoords=function() return -500,h/2,0.7 end
    terrain = {}
    draw()
    local pointer = assert(terrain.East)
    assert(pointer[1] > 0 and pointer[1] < w/5, "missing off-screen pointer")
  `);
});
