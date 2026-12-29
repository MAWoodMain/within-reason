function widget:GetInfo()
    return {
        name = "The Forty-First Answer", desc = "Field films, radio captions and the duty log",
        author = "Within Reason", license = "GNU GPL, v2 or later", layer = -98000, enabled = true,
    }
end

local stories = VFS.Include("luarules/configs/zzz_lt_story.lua")
local maps = VFS.Include("luarules/configs/zzz_lt_layouts.lua")
local plate = VFS.Include("luarules/configs/zzz_lt_plates.lua")
local timing = VFS.Include("luarules/configs/zzz_lt_timing.lua")
local fps = Game.gameSpeed
local min, max = math.min, math.max
local ink, brass = {0.032,0.054,0.067,1}, {1,0.82,0.46,1}
local pale, mint = {0.98,0.96,0.9,1}, {0.52,0.9,0.82,1}
local slate, hover = {0.1,0.16,0.18,1}, {0.16,0.28,0.29,1}
local black = {0.012,0.023,0.03,1}

local function rule(key)
    return Spring.GetGameRulesParam("lt_" .. key) or 0
end

local function showing()
    return Spring.GetGameFrame()>0 and not Spring.IsGUIHidden()
        and not (WG.topbar and WG.topbar.showingQuit and WG.topbar.showingQuit())
end

local function mayVote()
    return rule("phase")==1 and not Spring.IsReplay() and not Spring.GetSpectatingState()
end

local function lerp(a,b,t)
    return a + (b-a)*t
end

-- Both camera and subtitles seek directly to a simulation time. No local
-- animation, pause, replay seek or widget reload can change the release frame.
local function at(seq, seconds, length)
    for i=#seq,1,-1 do
        local start = seq[i][1]
        if start<=seconds then
            local finish = seq[i+1] and seq[i+1][1] or length
            return seq[i], min(1,(seconds-start)/(finish-start)), i, finish-start
        end
    end
    return seq[1],0,1,length
end

local saved
local function restore()
    if saved then
        Spring.SetCameraState(saved, 0)
        saved = nil
    end
end

local function fly(m, seconds)
    local shot, t = at(stories[m].shots,seconds,timing[m].intro)
    local a,b = maps[m][shot[2]],maps[m][shot[3]]
    t = t*t*(3-2*t)
    local x,z = lerp(a[1],b[1],t), lerp(a[2],b[2],t)
    if not saved then saved = Spring.GetCameraState() end
    local distance=lerp(shot[4],shot[5],t)
    Spring.SetCameraState({
        name="spring", mode=2, px=x+distance*0.068, py=max(0, Spring.GetGroundHeight(x,z))+10, pz=z,
        dist=distance, rx=2.14+0.16*t, ry=0.45-0.66*t, rz=0, fov=41,
    },0)
end

-- The director builds the battlefield only on release. Render just the
-- actors in the script before then. These models have no orders or sight.
function widget:DrawWorld()
    if not saved or rule("phase")~=1 or not gl.UnitShape or not showing() then return end
    local m=rule("mission")
    local seconds=(Spring.GetGameFrame()-rule("since"))/fps
    local ally,enemy=Spring.GetTeamList(0)[1],Spring.GetTeamList(1)[1]
    gl.DepthTest(true)
    gl.DepthMask(true)
    gl.Color(1,1,1,1)
    for _,actor in ipairs(stories[m].actors) do
        local def,anchor=UnitDefNames[actor[1]],maps[m][actor[2]]
        local x,z,altitude=anchor[1]+(actor[4] or 0),anchor[2]+(actor[5] or 0),0
        local motion=actor[7]
        if motion then
            local t=max(0,min(1,(seconds-motion[1])/(motion[2]-motion[1])))
            x,z,altitude=x+t*motion[3],z+t*motion[4],motion[5] or 0
        end
        if def then
            gl.PushMatrix()
            gl.Translate(x,max(0,Spring.GetGroundHeight(x,z))+altitude,z)
            gl.Rotate(actor[3],0,1,0)
            gl.UnitShape(def.id,actor[6] and enemy or ally,false,true,true)
            gl.PopMatrix()
        end
    end
    gl.DepthMask(false)
    gl.DepthTest(false)
end

-- Use samples, never BAR's shared music stream. Recoil versions without
-- StopSoundByFilename have to let a sample finish even after a skip or mute.
local voiceOn, sample = true, nil
local voiceMissions = {}
local sampleStart, sampleLength
local lastCue, spoken, beats, nextBeat
local function stopVoice()
    if sample and Spring.StopSoundByFilename then
        Spring.StopSoundByFilename(sample,"ui")
        sample=nil
    end
end

function widget:GetConfigData()
    return {voiceOn=voiceOn}
end

function widget:SetConfigData(data)
    voiceOn=data.voiceOn~=false
end

local width,height,scale
local buttons, page, open = {},1,false
local phase, pending, playing, lineSeen, midSeen, voted = 0,{},nil,0,false,false
-- The director starts the victory film before it ends the match. Only the
-- engine can confirm the result. The simulation clock then stops advancing.
local finished, leaving, dismissed = false, false, false
function widget:GameOver()
    finished = true
    stopVoice()
end

local function gameOver()
    return finished or (Spring.IsGameOver and Spring.IsGameOver())
end

local function victoryFilm(m)
    return phase==3 and not gameOver()
        and Spring.GetGameFrame()-rule("since") < timing[m].victory*fps
end

local function returnBounds()
    for _,b in ipairs(buttons) do
        if b.key=="leave" then return b.x,b.y,b.w,b.h end
    end
end

local function hit(x,y)
    if not showing() or rule("phase")~=phase then return end
    for _,b in ipairs(buttons) do
        if x>=b.x and x<b.x+b.w and y>=b.y and y<b.y+b.h then return b.key end
    end
    -- Never dispatch a click through a matte to a hidden build-menu slot.
    if phase==1 or victoryFilm(rule("mission")) then return "film" end
end

function widget:IsAbove(x,y)
    return hit(x,y)~=nil
end

local function toggle()
    open = not open
    if open then stopVoice() end
    page, buttons = 1,{}
end

function widget:MousePress(x,y,button)
    local key = hit(x,y)
    if key=="film" then return true end
    if button~=1 or not key then return false end
    if key=="leave" and gameOver() and not Spring.IsReplay() and not leaving then
        leaving=true
        local menu=Spring.GetMenuName and Spring.GetMenuName() or ""
        if menu:lower():find("chobby",1,true) then
            Spring.Reload("")
        else
            Spring.SendCommands("quitforce")
        end
    elseif key=="hideResult" then
        dismissed=true
    elseif key=="skip" and mayVote() and not voted then
        Spring.SendLuaRulesMsg("lt:skip")
        voted=true
    elseif key=="voice" then
        voiceOn=not voiceOn
        if not voiceOn then stopVoice() end
    elseif key=="dismiss" then
        stopVoice()
        playing=nil
    elseif key=="close" then
        toggle()
    elseif key=="older" then
        page=page+1
    elseif key=="newer" then
        page=max(1,page-1)
    elseif key=="replay" and midSeen then
        toggle()
        local story=stories[rule("mission")]
        table.insert(pending,1,{sequence=story.inset, duration=story.insetSeconds, manual=true})
        playing,lastCue=nil,nil
    end
    buttons={}
    return true
end

function widget:ViewResize()
    width,height=Spring.GetViewGeometry()
    scale=min(width/1230,height/700,height/910*Spring.GetConfigFloat("ui_scale",1))
end

-- Also used by the world-marker overlay to keep imminent warnings legible.
local function bounds()
    if phase~=2 or not showing() then return end
    local w=504*scale
    if open then
        local h=522*scale
        return (width-w)/2,(height-h)/2,w,h
    end
    if playing then
        local h=(playing.sequence and 160 or 128)*scale
        return (width-w)/2,height*0.86-h,w,h
    end
end

function widget:Initialize()
    self:ViewResize()
    WG.ltCinema={toggleLog=toggle, logOpen=function() return open end, bounds=bounds, returnBounds=returnBounds}
end

function widget:Shutdown()
    stopVoice()
    restore()
    WG.ltCinema=nil
end

local function queueLine(speaker,line,clip)
    pending[#pending+1]={speaker=speaker,line=line,duration=min(9,2+#line/15),clip=clip}
end

local function danger(frame)
    for i=1,2 do
        local gap = rule("raid"..i)-frame
        if gap>0 and gap<=8*fps then return true end
    end
end

local function field(story,frame,elapsed)
    local mid = rule("mid")
    if not midSeen and mid>0 then
        midSeen=true
        if frame-mid<=fps then
            pending[#pending+1]={sequence=story.inset,duration=story.insetSeconds,expires=mid+16*fps}
        end
    end
    local group = rule("line")
    if group>lineSeen then
        -- The two winches can fall on the same frame. Queue both exchanges
        -- even when the client only observes the second counter value.
        if frame-rule("lineframe")<=fps then
            for i=lineSeen+1,min(group,#story.radio) do
                for j,line in ipairs(story.radio[i]) do
                    queueLine(line[1],line[2],"radio_"..i.."_"..j)
                end
            end
        end
        lineSeen=group
    end
    if playing and elapsed-playing.start>=playing.duration then playing=nil end
    if open then return end
    if playing and playing.sequence and not playing.manual and danger(frame) then playing=nil end
    while not playing and #pending>0 do
        local nextItem = pending[1]
        if nextItem.expires and frame>nextItem.expires then
            table.remove(pending,1)
        elseif nextItem.sequence and not nextItem.manual and danger(frame) then
            return
        else
            playing=table.remove(pending,1)
            playing.start=elapsed
        end
    end
end

-- Pick only the current subtitle. A seek, a late join or a muted line
-- must never build up a second queue of speech behind the picture.
local function dialogue(m,story,t)
    local seq,kind,length
    if phase==1 then
        seq,kind,length=story.intro,"intro",timing[m].intro
    elseif phase==3 then
        seq,kind,length=story.close,"close",timing[m].victory
    elseif phase==2 and playing and not open then
        t=t-playing.start
        if playing.clip then return playing,t,playing.duration,playing.clip end
        seq,kind,length=playing.sequence,"inset",playing.duration
    end
    if not seq or t>=length then return end
    local cut,_,index,duration=at(seq,t,length)
    local clip = cut[4]:sub(1,1)~="[" and kind.."_"..index
    return cut,t-cut[1],duration,clip
end

-- Run both tracks from Update. The UI sound channel still works when the
-- HUD is hidden or unit acknowledgements are disabled. Drawing the same
-- caption again must never replay a line or a knock.
local function updateAudio(m,story,t)
    if open then return end
    local line,age,duration,clip=dialogue(m,story,t)
    if line~=lastCue then
        stopVoice()
        lastCue,spoken,beats,nextBeat=line,false,0,0
    end
    if not line then return end
    local wanted,speed,paused=Spring.GetGameSpeed()
    if paused or wanted>1.05 or speed>1.15 or gameOver()
        or Spring.GetConfigInt("snd_volmaster",100)<=0 or Spring.GetConfigInt("snd_volui",100)<=0 then
        stopVoice()
        return
    end
    -- Allow a few missed updates at a cut, without replaying stale audio
    -- after a seek. Wait for older engines' samples in real time, since
    -- the simulation may advance faster or slower than the sound card.
    local grace = 0.7
    if not voiceOn then
        stopVoice()
    elseif age<=grace and not spoken and clip and voiceMissions[m]
        and (not sample or Spring.DiffTimers(Spring.GetTimer(),sampleStart)>=sampleLength) then
        local path="sounds/zzz_lt_voice/"..m.."_"..clip..".ogg"
        if not VFS.FileExists(path) then
            spoken=true
        elseif Spring.PlaySoundFile(path,1,"ui")~=false then
            spoken=true
            sample=path
            sampleStart,sampleLength=Spring.GetTimer(),duration-0.08
        end
    end
    local sound=line[5]
    if not sound or age<nextBeat or age>nextBeat+grace then return end
    local taps=sound=="taps"
    if beats<(taps and 3 or 1) then
        local path="sounds/zzz_votive_"..(taps and "tool" or sound)..".wav"
        if Spring.PlaySoundFile(path,taps and 0.26 or 0.33,"ui")~=false then
            beats,nextBeat=beats+1,age+0.42
        end
    end
end

local previousFrame
function widget:Update()
    local m,frame = rule("mission"),Spring.GetGameFrame()
    local story=stories[m]
    if previousFrame and frame<previousFrame then
        -- Replay seeks can rewind a camera move or a queued radio exchange.
        stopVoice()
        phase, finished=0,false
    end
    previousFrame=frame
    if frame<=0 or not story then stopVoice() restore() return end
    if voiceMissions[m]==nil then
        voiceMissions[m]=VFS.FileExists("sounds/zzz_lt_voice/"..m.."_intro_1.ogg")
            or #VFS.DirList("sounds/zzz_lt_voice/",m.."_*.ogg")>0
    end
    local elapsed = max(0,(frame-rule("since"))/fps)
    if phase~=rule("phase") then
        stopVoice()
        phase=rule("phase")
        open, playing, pending, buttons, lastCue = false,nil,{},{},nil
        lineSeen, midSeen, voted = 0,false,false
        if phase==2 then
            if elapsed<1 then
                queueLine("Field orders",story.recap)
            else
                -- A fresh widget can join exactly as a new exchange begins.
                lineSeen=max(0,rule("line")-1)
            end
        end
    end
    if phase==1 and showing() then fly(m,elapsed) else restore() end
    if phase==2 then field(story,frame,elapsed) end
    updateAudio(m,story,elapsed)
end

local function rect(x,y,w,h,color)
    gl.Color(color)
    gl.Rect(x,y,x+w,y+h)
end

local function label(text,x,y,size,color,align,limit)
    gl.Color(color)
    if limit then size=min(size,limit/max(0.01,gl.GetTextWidth(text))) end
    gl.Text(text,x,y,size,align or "")
end

local function button(key,text,x,y,w)
    local h=31*scale
    buttons[#buttons+1]={key=key,x=x,y=y,w=w,h=h}
    rect(x,y,w,h,hit(Spring.GetMouseState())==key and hover or slate)
    label(text,x+w/2,y+9*scale,15*scale,mint,"c",w-9*scale)
end

local function caption(line,x,y,size,limit,count)
    local lines,part = {},""
    for word in line:gmatch("%S+") do
        local nextText = part=="" and word or part.." "..word
        if #lines<count-1 and part~="" and gl.GetTextWidth(nextText)*size>limit then
            lines[#lines+1],part=part,word
        else
            part=nextText
        end
    end
    lines[#lines+1]=part
    for i,text in ipairs(lines) do
        label(text,x,y-(i-1)*size*1.21,size,pale,"",limit)
    end
end

local function illustrate(seq,t,length,x,y,w)
    local cut, progress = at(seq,t,length)
    plate(cut[2],x,y,w,progress)
    return cut[3],cut[4]
end

local function film(m,story,t)
    local intro = phase==1
    local length = intro and timing[m].intro or timing[m].victory
    local s = scale
    local w = 1010*s
    local left = (width-w)/2
    local title = string.format("%02d   /   %s",m,story.title)
    local h = 115*s
    -- Mask stock side panels only while the film is on screen. Never mutate
    -- the player's minimap preferences, selection, bindings or control groups.
    local edge=width*0.21
    rect(0,0,edge,height,black)
    rect(width-edge,0,edge,height,black)
    for i=1,3 do
        local lit = t >= story.shots[i][1]
        rect(edge-28*s,height/2+(2-i)*32*s,9*s,22*s,lit and brass or slate)
        rect(width-edge+19*s,height/2+(2-i)*32*s,9*s,22*s,lit and brass or slate)
    end
    rect(0,height-h,width,h,ink)
    -- The stock minimap can be drawn above this matte. Reserve BAR's
    -- upper-left quarter even when its widget hides the engine minimap.
    local corner = width*0.25
    if Spring.GetMiniMapGeometry then
        local x,y,mw,mh,minimized,maximized = Spring.GetMiniMapGeometry()
        if x and not minimized and not maximized and x<corner and y+mh>height-h then
            corner = max(corner,x+mw)
        end
    end
    local titleX = min(max(left,corner+16*s),left+w*0.45)
    local room = min(550*s,left+w-titleX-320*s)
    label(title,titleX,height-88*s,31*s,pale,"",room)
    label(string.upper(maps[m].name),titleX,height-49*s,15*s,brass,"",room)
    label(intro and "THE FORTY-FIRST ANSWER" or m==9 and "END OF WATCH" or "MISSION COMPLETE",
        left+w,height-76*s,19*s,brass,"r")
    local seq = intro and story.intro or story.close
    local y = 26*s
    local pw = 300*s
    local x = left
    local tx,tw=left+334*s,w-334*s
    rect(0,0,width,214*s,ink)
    rect(0,214*s,width,3*s,slate)
    rect(0,214*s,width*min(1,t/length),3*s,brass)
    if not intro then
        rect(0,214*s,width,height-214*s-h,black)
        pw=700*s
        x,y=(width-pw)/2,(height+118*s-pw*128/240)/2
        tx,tw=left,w
    end
    local speaker,line=illustrate(seq,t,length,x,y,pw)
    label(string.upper(speaker),tx,155*s,18*s,brass,"",tw)
    caption(line,tx,111*s,26*s,tw,3)
    local status = math.ceil(max(0,length-t)).."s"
    if intro and voiceMissions[m] then
        button("voice",voiceOn and "Voice on" or "Voice off",left+w-300*s,12*s,113*s)
    end
    if intro and mayVote() then
        local text = (voted and "Voted" or "Skip film").."   "..rule("votes").."/"..rule("voters")
        button("skip",text,left+w-173*s,12*s,173*s)
    end
    label(status,tx,21*s,15*s,mint)
end

local function fieldCard(item, elapsed)
    local s=scale
    local x,y,w,h=bounds()
    rect(x,y,w,h,ink)
    rect(x,y,3*s,h,brass)
    local speaker,line = item.speaker,item.line
    local tx = x+17*s
    if item.sequence then
        speaker,line=illustrate(item.sequence,elapsed-item.start,item.duration,x+14*s,y+23*s,206*s)
        tx=x+230*s
    end
    button("dismiss","X",x+w-38*s,y+h-38*s,31*s)
    label(string.upper(speaker),tx,y+h-29*s,15*s,brass,"",x+w-tx-43*s)
    caption(line,tx,y+h-57*s,18*s,x+w-tx-14*s,item.sequence and 5 or 4)
end

-- Build from synced progress, including after reconnect or a skipped opening.
-- Group by source so a missing network frame can't lose a conversation.
local function log(story)
    local rows={}
    local function add(name,line) rows[#rows+1]={name,line} end
    for _,cut in ipairs(story.intro) do add(cut[3],cut[4]) end
    add("Field orders",story.recap)
    if midSeen then
        for _,cut in ipairs(story.inset) do add(cut[3],cut[4]) end
    end
    for i=1,min(lineSeen,#story.radio) do
        for _,line in ipairs(story.radio[i]) do add(line[1],line[2]) end
    end
    local s=scale
    local x,y,w,h=bounds()
    rect(x,y,w,h,ink)
    rect(x,y+h-3*s,w,3*s,brass)
    local pages=math.ceil(#rows/5)
    page=min(page,pages)
    label("DUTY LOG    /    "..page.." OF "..pages,x+15*s,y+h-36*s,17*s,brass)
    if voiceMissions[rule("mission")] then
        button("voice",voiceOn and "Voice on" or "Voice off",x+w-210*s,y+h-46*s,113*s)
    end
    button("close","Close",x+w-85*s,y+h-46*s,71*s)
    local last=#rows-5*(page-1)
    local first=max(1,last-4)
    for i=first,last do
        local row=rows[i]
        local top=y+h-(77+81*(i-first))*s
        label(row[1],x+15*s,top,15*s,brass)
        caption(row[2],x+15*s,top-20*s,16*s,w-30*s,3)
    end
    if page<pages then button("older","< Older",x+14*s,y+13*s,99*s) end
    if midSeen then button("replay","Replay scene",x+168*s,y+13*s,168*s) end
    if page>1 then button("newer","Newer >",x+w-113*s,y+13*s,99*s) end
end

-- Leave the battlefield, awards and native quit menu usable behind this strip.
local function result(m)
    if dismissed or leaving or Spring.IsReplay() then return end
    local s=scale
    local w,h=552*s,64*s
    local x,y=(width-w)/2,height-119*s
    rect(x,y,w,h,ink)
    rect(x,y,3*s,h,brass)
    label(phase==4 and "MISSION FAILED" or m==#stories and "CAMPAIGN COMPLETE" or "MISSION COMPLETE",
        x+18*s,y+38*s,16*s,brass)
    label(string.format("%02d   /   %s",m,stories[m].title),x+18*s,y+13*s,18*s,pale,"",285*s)
    button("leave","Return to lobby",x+320*s,y+16*s,170*s)
    button("hideResult","X",x+502*s,y+16*s,31*s)
end

function widget:DrawScreen()
    buttons={}
    local m=rule("mission")
    if not stories[m] or not showing() or phase~=rule("phase") then return end
    local elapsed=max(0,(Spring.GetGameFrame()-rule("since"))/fps)
    if phase==1 or victoryFilm(m) then
        film(m,stories[m],elapsed)
    elseif (phase==3 or phase==4) and gameOver() then
        result(m)
    elseif phase==2 then
        if open then log(stories[m]) elseif playing then fieldCard(playing,elapsed) end
    end
    gl.Color(1,1,1,1)
end
