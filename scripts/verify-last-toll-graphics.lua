-- Loaded only by verify-last-toll.mjs --graphics, from a separate observer SDZ.
-- Keep BAR's own HUD. The unmodified campaign widgets handle every interaction.
function widget:GetInfo()
    return {name="Last Toll screenshots", layer=100000, enabled=true, handler=true}
end

local function rule(key)
    return Spring.GetGameRulesParam("lt_" .. key) or 0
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

local function check(frame)
    -- Hide console paths before any screenshot is requested.
    if WG.chat then WG.chat.setHide(true) end
    local hud = assert(widgetHandler:FindWidget("Last Toll objectives"), "Missing objectives")
    assert(widgetHandler:FindWidget("The Forty-First Answer") and WG.ltCinema, "Missing cinematics")
    Spring.SelectUnitArray({})
    local phase, stage = rule("phase"), rule("stage")
    local elapsed = (frame - rule("since")) / Game.gameSpeed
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
        Spring.Echo("LT_CHECK HUD PASS")
    end
end

function widget:Update()
    local frame = Spring.GetGameFrame()
    if frame < 60 then return end
    local ok, err = pcall(check, frame)
    if not ok then
        Spring.Echo("LT_CHECK FAIL " .. tostring(err))
        Spring.SendCommands("quitforce")
    end
end
