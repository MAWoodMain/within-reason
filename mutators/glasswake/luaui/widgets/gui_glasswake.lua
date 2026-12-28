function widget:GetInfo()
    return {
        name = "Glasswake",
        desc = "Swarm forecast, commander watch and support voting",
        author = "Within Reason", license = "GNU GPL, v2 or later",
        layer = -9, enabled = true,
    }
end

-- Keep the standard RTS HUD. This panel starts below the top bar and F9
-- reporter. All coordinates inside it are measured down from its top edge.
local width, maxHeight = 336, 260
local left, top, scale, vsx, vsy
local dragging, collapsed, height = false, false, 0
local background = {0.025, 0.066, 0.085, 0.94}
local tile = {0.069, 0.139, 0.166, 1}
local highlight = {0.11, 0.27, 0.31, 1}
local white = {0.94, 0.99, 1, 1}
local muted = {0.65, 0.78, 0.82, 1}
local amber = {1, 0.72, 0.28, 1}
local mint = {0.32, 0.94, 0.82, 1}
local coral = {1, 0.41, 0.29, 1}

local creatures = {
    {key = "skip", name = "Skip", hint = "Fast rush. Cover the gaps between turrets."},
    {key = "bulwark", name = "Bulwark", hint = "Heavy armor. Focus fire with hard hitters."},
    {key = "bell", name = "Bell", hint = "Siege fire. Flank the back line with raiders."},
    {key = "kite", name = "Kite", hint = "Air attack. Bring fighters or anti-air."},
    {key = "crown", name = "Crown", hint = "Kill the Crown to win. Keep a commander alive."},
}
local support = {
    {name = "Supplies", key = "vote_supplies", detail = "+300 metal, +3000 energy"},
    {name = "Repair", key = "vote_repair", detail = "+35% max health"},
}
local function rule(key)
    return Spring.GetGameRulesParam("gw_" .. key) or 0
end

local function visible()
    return rule("enabled") == 1 and Spring.GetGameFrame() > 0 and not Spring.IsGUIHidden()
        and not (WG.topbar and WG.topbar.showingQuit and WG.topbar.showingQuit())
end

local function canVote()
    if Spring.GetSpectatingState() or Spring.IsReplay() then return false end
    local _, _, dead, _, _, ally = Spring.GetTeamInfo(Spring.GetMyTeamID(), false)
    return not dead and ally == 0
end

local function position(x, y)
    left = math.floor(math.max(0, math.min(x, vsx - width * scale)))
    top = math.floor(math.min(vsy, math.max(y, maxHeight * scale)))
end

function widget:ViewResize()
    vsx, vsy = Spring.GetViewGeometry()
    scale = math.min(vsx / width, vsy / maxHeight,
        math.max(0.75, vsy / 1000 * Spring.GetConfigFloat("ui_scale", 1)))
    position(vsx - (width + 14) * scale, vsy - math.min(148, math.max(80, vsy * 0.14)))
end

function widget:Initialize()
    for _, creature in ipairs(creatures) do
        local def = UnitDefNames["zzz_gw_" .. creature.key]
        if def then creature.texture = "#" .. def.id end
    end
    self:ViewResize()
end

local function box(x, y, w, h, color)
    gl.Color(color)
    gl.Rect(left + scale * x, top - scale * (y + h), left + scale * (x + w), top - scale * y)
end

local function text(label, x, y, size, color, align, maxWidth)
    if maxWidth then size = math.min(size, maxWidth / gl.GetTextWidth(label)) end
    gl.Color(color)
    gl.Text(label, left + x * scale, top - y * scale, size * scale, align or "")
end

local function pulseTime()
    if rule("state") == 1 then
        return math.max(0, rule("pulse") - Spring.GetGameFrame()) / Game.gameSpeed
    end
    return 0
end

local function portrait(creature, x, y, size)
    gl.Color(1, 1, 1, 1)
    if creature.texture and gl.Texture(creature.texture) then
        gl.TexRect(left + x * scale, top - (y + size) * scale,
            left + (x + size) * scale, top - y * scale)
        gl.Texture(false)
    end
end

-- Input always uses the last *drawn* ballot and wave. A click crossing a
-- boundary must not vote in a different round or jump to the next location.
local ballot, targetWave
local function hit(mx, my)
    if not visible() then return end
    local x, y = (mx - left) / scale, (top - my) / scale
    if x < 0 or x >= width or y < 0 or y >= height then return end
    if y < 34 then return x > width - 34 and "toggle" or "drag" end
    if ballot and y >= 207 and y < 251 and canVote() then
        if x >= 10 and x < 165 then return 1 end
        if x >= 171 and x < 326 then return 2 end
    end
    if targetWave and x >= 10 and x < 326 and y >= 66 and y < 155 then return "focus" end
    return "panel"
end

function widget:IsAbove(x, y)
    return hit(x, y) ~= nil
end

function widget:GetTooltip(x, y)
    local action = hit(x, y)
    if action == "toggle" then return collapsed and "Show forecast" or "Collapse forecast" end
    if action == "drag" then return "Drag to move Glasswake" end
    if action == "focus" then return "Click to move the camera to the marked threat." end
    if action == 1 then return "Each team receives resources up to its storage capacity. Ties favor supplies." end
    if action == 2 then return "Restore up to 35% of maximum health to all finished allied units and buildings." end
    return "Protect at least one commander and kill the Crown in the final wave."
end

local function target()
    if rule("state") >= 2 then return end
    if rule("next") > 0 then
        local x, z = rule("x"), rule("z")
        return x, Spring.GetGroundHeight(x, z), z
    end
    local id = rule("boss")
    if id >= 0 then return Spring.GetUnitPosition(id) end
end

function widget:MousePress(x, y, button)
    local action = hit(x, y)
    if not action then return false end
    if button ~= 1 then return true end
    if action == "drag" then
        dragging = true
    elseif action == "toggle" then
        collapsed = not collapsed
    elseif action == "focus" and targetWave == rule("wave") then
        local tx, ty, tz = target()
        if tx then Spring.SetCameraTarget(tx, ty, tz, 0.45) end
    elseif type(action) == "number" and ballot > Spring.GetGameFrame() and rule("state") < 2 then
        Spring.SendLuaRulesMsg(string.format("gw_vote:%d:%d", ballot, action))
    end
    return true
end

function widget:MouseMove(_, _, dx, dy)
    if dragging then position(left + dx, top + dy) end
end

function widget:MouseRelease()
    dragging = false
end

local function drawForecast(wave, hover, mx, my)
    box(10, 66, 316, 89, hover == "focus" and highlight or tile)
    text("NEXT   /   WAVE " .. (wave + 1), 19, 84, 14, amber)
    text("Show approach  >", 316, 84, 13, white, "r")
    local count = 0
    for _, creature in ipairs(creatures) do
        creature.count = rule(creature.key)
        if creature.count > 0 then count = count + 1 end
    end
    if count == 0 then return end
    local span, index, hovered, strongest = 310 / count, 0
    for _, creature in ipairs(creatures) do
        if creature.count > 0 then
            local x = 13 + span * (index + 0.5)
            if math.abs(mx - x) <= span / 2 and my >= 89 and my <= 155 then hovered = creature end
            portrait(creature, x - 18, 91, 36)
            text(creature.count .. " " .. creature.name .. (creature.count == 1 and "" or "s"),
                x, 145, 13, hovered == creature and amber or white, "c", span - 4)
            index, strongest = index + 1, creature
        end
    end
    local hint = (hovered or strongest).hint
    if wave == 0 and not hovered then hint = "Keep one commander alive. Kill the final Crown." end
    text(hint, width / 2, 174, 13, muted, "c", 312)
end

local function drawBoss(percent, hover)
    box(10, 66, 316, 89, hover == "focus" and highlight or tile)
    portrait(creatures[5], 18, 74, 72)
    text("CROWN", 102, 95, 17, amber)
    text(percent .. "%", 314, 95, 17, white, "r")
    box(102, 104, 212, 7, background)
    box(102, 104, 2.12 * percent, 7, coral)
    text("Locate boss  >", 102, 138, 14, white)
    local pulse = pulseTime()
    if pulse > 0 then
        text("Resonance in " .. math.ceil(pulse) .. "s. Leave the red circle!",
            width / 2, 174, 15, coral, "c", 318)
    else
        text("Destroy the Crown to win.", width / 2, 174, 14, muted, "c")
    end
end

local function drawVote(hover)
    local allowed = canVote()
    local chosen = rule("vote_player_" .. Spring.GetMyPlayerID())
    text(allowed and "VOTE FOR SUPPORT" or "SUPPORT VOTE", 12, 199, 13, mint)
    text(allowed and chosen > 0 and "Click to change" or "Ties favor supplies", 324, 199, 12, muted, "r")
    for i, option in ipairs(support) do
        local x = i == 1 and 10 or 171
        local selected = allowed and i == chosen
        box(x, 207, 155, 44, (hover == i or selected) and highlight or tile)
        if selected then box(x, 248, 155, 3, mint) end
        text(option.name, x + 8, 225, 15, selected and mint or white)
        text(tostring(rule(option.key)), x + 146, 225, 15, amber, "r")
        text(option.detail, x + 8, 242, 12, muted, "", 139)
    end
end

function widget:DrawScreen()
    if not visible() then return end
    local wave, total, state = rule("wave"), rule("waves"), rule("state")
    local frame, deadline = Spring.GetGameFrame(), rule("next")
    local voting = rule("vote_end")
    local ended = state >= 2
    local boss = deadline == 0 and wave == total
    local percent = math.ceil(100 * rule("boss_hp") / math.max(1, rule("boss_max")))
    local seconds = math.max(0, math.ceil((deadline - frame) / Game.gameSpeed))
    local timer = string.format("%d:%02d", math.floor(seconds / 60), seconds % 60)
    local phase = wave == 0 and "PREP" or ("WAVE " .. wave .. "/" .. total)
    local result = support[rule("vote_result")]
    local color = seconds <= 10 and coral or amber
    if ended then
        phase = state == 2 and "VICTORY" or "DEFEAT"
        timer, color = "", state == 2 and mint or coral
    elseif boss then
        if pulseTime() > 0 then
            phase, timer = "RESONANCE", math.ceil(pulseTime()) .. "s"
        else
            timer = percent .. "%"
        end
    elseif voting > frame and collapsed then
        phase = "VOTE"
    end
    targetWave = not ended and not collapsed and wave
    ballot = targetWave and voting > frame and voting
    height = collapsed and 34 or ended and 94 or ballot and maxHeight or result and 212 or 184

    local mx, my = Spring.GetMouseState()
    local hover = hit(mx, my)
    box(0, 0, width, height, background)
    box(0, 0, width, 2, color)
    box(0, 2, width, 32, tile)
    for i = 0, 4 do
        local h = 17 - 5 * math.abs(i - 2)
        box(11 + 4 * i, 18 - h / 2, 2, h, amber)
    end
    text("GLASSWAKE", 37, 24, 15, white)
    text(phase, 194, 24, 14, color, "c", 94)
    text(timer, 295, 25, 20, color, "r")
    if hover == "toggle" then box(302, 2, 34, 32, highlight) end
    box(313, 17, 12, 2, white)
    if collapsed then box(318, 12, 2, 12, white) end
    if not collapsed then
        local commanders = rule("commanders")
        text(commanders .. (commanders == 1 and " commander" or " commanders"), 12, 55, 14, mint)
        local alive = rule("alive")
        text(alive .. (alive == 1 and " enemy" or " enemies"), width / 2, 55, 14, white, "c")
        text(rule("kills") .. " slain", 324, 55, 14, muted, "r")
        if ended then
            text(state == 2 and "The Crown has fallen." or "The swarm broke through.",
                width / 2, 81, 16, color, "c")
        else
            if boss then drawBoss(percent, hover)
            else drawForecast(wave, hover, (mx - left) / scale, (top - my) / scale) end
            if ballot then drawVote(hover)
            elseif result then text("Last support  /  " .. result.name, width / 2, 200, 14, mint, "c") end
        end
    end
    gl.Color(1, 1, 1, 1)
end

-- Both displays use the synced target. The warning stays fixed even if
-- the targeted commander moves while the Crown charges its attack.
function widget:DrawWorldPreUnit()
    if not visible() then return end
    local x, y, z = target()
    if x then
        local phase = Spring.GetGameFrame() % 60 / 60
        gl.LineWidth(2)
        gl.Color(1, 0.65, 0.15, 0.9)
        gl.DrawGroundCircle(x, y, z, 102, 40)
        gl.Color(1, 0.65, 0.15, 0.8 * (1 - phase))
        gl.DrawGroundCircle(x, y, z, 102 + phase * 114, 48)
    end
    local pulse = pulseTime()
    if pulse > 0 then
        local px, pz, r = rule("pulse_x"), rule("pulse_z"), rule("radius")
        local py = Spring.GetGroundHeight(px, pz)
        gl.LineWidth(4)
        gl.Color(1, 0.14, 0.09, 1)
        gl.DrawGroundCircle(px, py, pz, r, 64)
        gl.LineWidth(2)
        gl.Color(coral)
        gl.DrawGroundCircle(px, py, pz, r * (pulse % 1), 64)
    end
    gl.LineWidth(1)
    gl.Color(1, 1, 1, 1)
end

local function diamond(x, y, r)
    gl.Vertex(x - r, y)
    gl.Vertex(x, y + r)
    gl.Vertex(x + r, y)
    gl.Vertex(x, y - r)
end

local function minimapPoint(x, z, w, h)
    local u, v = x / Game.mapSizeX, 1 - z / Game.mapSizeZ
    local angle = Spring.GetMiniMapRotation and Spring.GetMiniMapRotation() or 0
    local turns = math.floor(angle * 2 / math.pi + 0.5) % 4
    for _ = 1, turns do u, v = 1 - v, u end
    return w * u, h * v, w / (turns % 2 == 0 and Game.mapSizeX or Game.mapSizeZ)
end

local function circle(x, y, radius)
    for i = 0, 31 do
        local angle = i * math.pi / 16
        gl.Vertex(x + radius * math.cos(angle), y + radius * math.sin(angle))
    end
end

function widget:DrawInMiniMap(w, h)
    if not visible() then return end
    local x, _, z = target()
    if x then
        local u, v = minimapPoint(x, z, w, h)
        local radius = 8 + 2 * math.sin(Spring.GetGameFrame() * 0.12)
        gl.LineWidth(4)
        gl.Color(background)
        gl.BeginEnd(GL.LINE_LOOP, diamond, u, v, radius)
        gl.LineWidth(2)
        gl.Color(amber)
        gl.BeginEnd(GL.LINE_LOOP, diamond, u, v, radius)
    end
    if pulseTime() > 0 then
        local u, v, pixels = minimapPoint(rule("pulse_x"), rule("pulse_z"), w, h)
        gl.LineWidth(3)
        gl.Color(1, 0.14, 0.09, 1)
        gl.BeginEnd(GL.LINE_LOOP, circle, u, v, rule("radius") * pixels)
    end
    gl.LineWidth(1)
    gl.Color(1, 1, 1, 1)
end
