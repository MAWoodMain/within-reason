-- Loaded only by verify-last-toll.mjs --graphics, from a separate observer SDZ.
-- Keep BAR's own HUD. The unmodified campaign widgets handle every interaction.
function widget:GetInfo()
    return {name="Last Toll screenshots", layer=100000, enabled=true, handler=true}
end

local function rule(key)
    return Spring.GetGameRulesParam("lt_" .. key) or 0
end

-- Observe only the cinema's calls, forwarding them to Recoil's real sound
-- engine. A missing clip, a disabled channel or a rejected call cannot pass.
local mission = tonumber(Spring.GetModOptions().lt_mission)
local audio = tostring(Spring.GetModOptions().wr_lt_audio) == "1"
local cinema, original, voices, effects = nil, nil, 0, 0
local function monitorAudio()
    if not cinema then
        cinema = assert(widgetHandler:FindWidget("The Forty-First Answer"), "Missing cinema audio")
        original = cinema.Spring
        local function play(path, ...)
            local accepted = original.PlaySoundFile(path, ...)
            if rule("phase") == 1 and accepted then
                if path:match("^sounds/zzz_lt_voice/"..mission.."_intro_%d+%.ogg$") then
                    voices = voices + 1
                elseif path:match("^sounds/zzz_votive_%w+%.wav$") then
                    effects = effects + 1
                else
                    return accepted
                end
                Spring.Echo("LT_CHECK audio accepted " .. path, Spring.GetGameFrame())
            end
            return accepted
        end
        cinema.Spring = setmetatable({PlaySoundFile=play}, {__index=original})
    end
    if rule("phase") == 2 then
        cinema.Spring = original
        local story = VFS.Include("luarules/configs/zzz_lt_story.lua")[mission]
        assert(voices == #story.intro, "Expected one accepted voice per line, got " .. voices)
        assert(effects > 0, "No accepted intro sound effects")
        Spring.Echo("LT_CHECK AUDIO PASS", voices, effects)
        audio = false
        Spring.SendCommands("setmaxspeed 4", "setminspeed 4")
    end
end

local function click(hud, tooltip)
    local width, height = Spring.GetViewGeometry()
    for x = width-12, math.floor(width*0.7), -10 do
        for y = height-20, math.floor(height*0.25), -10 do
            if hud:IsAbove(x, y) and hud:GetTooltip(x, y):find(tooltip, 1, true) then
                assert(hud:MousePress(x, y, 1), "Button rejected click: " .. tooltip)
                hud:MouseRelease(x, y, 1)
                return
            end
        end
    end
    error("Missing objective button: " .. tooltip)
end

local function look(x, z, height)
    Spring.SetCameraState({
        mode=1, name="ta", px=x, py=Spring.GetGroundHeight(x,z), pz=z,
        height=height, zscale=0.45,
    }, 0)
end

local captured = {}
local function shot(label)
    if captured[label] then return end
    captured[label] = true
    Spring.Echo("LT_CHECK shot " .. label, Spring.GetGameFrame())
    Spring.SendCommands("screenshot png")
end

-- The game clock can stop after GameOver. Let LuaUI draw the
-- results, capture the button, then use its actual hit test and click handler.
local gameOver, capturedAt, clickedAt
function widget:GameOver()
    gameOver = Spring.GetTimer()
end

local function checkReturn()
    local now = Spring.GetTimer()
    if clickedAt then
        assert(Spring.DiffTimers(now, clickedAt) < 5, "Return button did not close Recoil")
        return
    end
    local elapsed = Spring.DiffTimers(now, gameOver)
    assert(elapsed < 10, "No usable return button after GameOver")
    if elapsed < 0.5 then return end
    local cinema = assert(widgetHandler:FindWidget("The Forty-First Answer"), "Missing campaign results")
    local x, y, w, h = WG.ltCinema.returnBounds()
    if not x then return end
    x, y = x + w/2, y + h/2
    if not cinema:IsAbove(x, y) then return end
    if not capturedAt then
        assert(captured.ending, "Game ended before the closing film")
        shot("return")
        capturedAt = now
    elseif Spring.DiffTimers(now, capturedAt) >= 0.5 then
        assert(cinema:MousePress(x, y, 1), "Return button rejected the click")
        clickedAt = now
        Spring.Echo("LT_CHECK return clicked")
        Spring.Echo("LT_CHECK HUD PASS")
    end
end

local function check(frame)
    -- Hide console paths before any screenshot is requested.
    if WG.chat then WG.chat.setHide(true) end
    if gameOver then return checkReturn() end
    local hud = assert(widgetHandler:FindWidget("Last Toll objectives"), "Missing objectives")
    assert(widgetHandler:FindWidget("The Forty-First Answer") and WG.ltCinema, "Missing cinematics")
    Spring.SelectUnitArray({})
    local phase, stage = rule("phase"), rule("stage")
    local elapsed = (frame - rule("since")) / Game.gameSpeed
    if mission == 2 then
        if phase == 1 and elapsed >= 27 then
            shot("briefing")
        elseif phase == 2 and stage == 1 then
            look(950, 3080, 1590)
            if elapsed >= 6 then
                assert(rule("requiredUnit") == "zzz_votive_arsenal", "Missing Arsenal icon")
                shot("arsenal")
            end
        elseif phase == 2 and stage == 3 and rule("mid") > 0 then
            shot("crossing")
        elseif phase == 3 and elapsed >= 13 then
            assert(captured.briefing and captured.arsenal and captured.crossing, "Missed a Switchback shot")
            shot("ending")
        end
        return
    end
    if phase == 1 then
        if elapsed >= 5 then shot("opening") end
        if elapsed >= 16 then shot("muster") end
        if elapsed >= 20.7 then shot("answer") end
        if elapsed >= 22.8 then shot("spare") end
    elseif phase == 2 then
        if stage == 1 then
            look(1530, 3380, 1030)
            if elapsed >= 4 then shot("orders") end
        elseif stage == 2 then
            local age = (frame-rule("mid")) / Game.gameSpeed
            assert(rule("mid") > 0, "No inset after repair")
            look(2100, 1830, 3120)
            if age >= 4 then shot("inset") end
            if age >= 8 and not captured.log then
                if not WG.ltCinema.logOpen() then
                    click(hud, "dialogue log")
                    assert(WG.ltCinema.logOpen(), "Objective panel did not open transcript")
                elseif age >= 9 then
                    shot("log")
                end
            elseif age >= 10 and WG.ltCinema.logOpen() then
                click(hud, "dialogue log")
                assert(not WG.ltCinema.logOpen(), "Transcript failed to close")
                click(hud, "Center your camera")
            end
            if age >= 12 and not captured.warning then
                assert(rule("raid1") > frame and rule("progress") == "Lamps 1/2", "Missing lamp raid")
                shot("warning")
            end
        elseif stage == 3 then
            look(2048, 815, 1180)
            if frame-rule("mid") > 21*Game.gameSpeed and rule("raid1") > frame and rule("raid2") > frame then shot("lift") end
            if frame-rule("mid") > 39*Game.gameSpeed then shot("defense") end
        end
    elseif phase == 3 and elapsed >= 13 and not captured.ending then
        shot("ending")
        for _, name in ipairs({"opening", "muster", "answer", "spare", "orders", "inset", "log", "warning", "lift"}) do
            assert(captured[name], "Missed " .. name)
        end
    end
end

function widget:Update()
    local frame = Spring.GetGameFrame()
    local ok, err = true
    if audio then ok, err = pcall(monitorAudio) end
    if ok and frame >= 60 then ok, err = pcall(check, frame) end
    if not ok then
        Spring.Echo("LT_CHECK FAIL " .. tostring(err))
        Spring.SendCommands("quitforce")
    end
end
