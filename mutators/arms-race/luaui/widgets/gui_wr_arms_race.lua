function widget:GetInfo()
    return {
        name = "Arms Race", desc = "Shared era clock, technology schedule and team bonuses",
        author = "Within Reason", license = "GNU GPL, v2 or later",
        layer = -9, enabled = true,
    }
end

local config = VFS.Include("luarules/configs/zzz_arms_race.lua")
local bonuses = VFS.Include("luarules/configs/zzz_arms_race_bonuses.lua")
local eras, duration = config.eras, config.framesPerEra
local ink = {0.036, 0.057, 0.081, 0.96}
local steel = {0.086, 0.127, 0.168, 1}
local focus = {0.14, 0.225, 0.29, 1}
local amber = {1, 0.73, 0.32, 1}
local sky = {0.38, 0.85, 1, 1}
local white = {0.97, 0.98, 1, 1}
local muted = {0.70, 0.78, 0.84, 1}
local width, header, expanded = 356, 82, 356
local vsx, vsy, scale, left, top, drag
local height = 0
local open = false
local drawnTeam, drawnEra, ballot, selected
local picks = {}

local function visible()
    return Spring.GetGameFrame() > 0 and eras[Spring.GetGameRulesParam("wr_ar_era")]
        and not Spring.IsGUIHidden()
        and not (WG.topbar and WG.topbar.showingQuit and WG.topbar.showingQuit())
end

local function playingTeam()
    if Spring.GetSpectatingState() or Spring.IsReplay() then return end
    local team = Spring.GetMyTeamID()
    local _, _, dead = Spring.GetTeamInfo(team, false)
    if not dead then return team end
end

local function pick(team, era)
    local index = Spring.GetTeamRulesParam(team, "wr_ar_pick_" .. era)
    if bonuses[era][index] then return index end
end

local function position(x, y)
    left = math.max(0, math.min(x, vsx - width * scale))
    top = math.min(vsy, math.max(y, height * scale))
end

function widget:ViewResize()
    vsx, vsy = Spring.GetViewGeometry()
    scale = math.min(vsx / width, vsy / (expanded + 110),
        math.max(0.82, vsy / 1000 * Spring.GetConfigFloat("ui_scale", 1)))
    height, drag = 0, nil
    -- Leave the stock BAR top bar and the F9 reporter unobstructed.
    local reporterScale = math.max(0.75, math.min(1.45, vsy / 720))
    position(vsx - (width + 14) * scale, vsy - 101 * reporterScale)
end

function widget:Initialize()
    self:ViewResize()
end

local function box(x, y, w, h, color)
    gl.Color(color)
    gl.Rect(left + x * scale, top - (y + h) * scale, left + (x + w) * scale, top - y * scale)
end

local function text(label, x, y, size, color, limit, align)
    if limit then size = math.min(size, limit / math.max(1, gl.GetTextWidth(label))) end
    gl.Color(color)
    gl.Text(label, left + x * scale, top - y * scale, size * scale, align or "")
end

local function clock(frames)
    local seconds = math.ceil(math.max(0, frames) / Game.gameSpeed)
    return string.format("%d:%02d", math.floor(seconds / 60), seconds % 60)
end

-- Bind clicks to the last visible ballot, even across era changes or team switches.
local function hit(mx, my)
    if not visible() then return end
    local x, y = (mx - left) / scale, (top - my) / scale
    if x < 0 or x >= width or y < 0 or y >= height then return end
    if y < header then return "header" end
    if ballot and x >= 10 and x < width - 10 then
        if y >= 112 and y < 310 and (y - 112) % 66 < 62 then
            return 1 + math.floor((y - 112) / 66)
        end
        if selected and y >= 314 and y < 346 then return "confirm" end
    end
    return "panel"
end

function widget:IsAbove(x, y)
    return hit(x, y) ~= nil
end

function widget:GetTooltip(x, y)
    local action = hit(x, y)
    if action == "header" then
        local hint = "Click to " .. (open and "collapse" or ballot and "choose a bonus" or "view the schedule")
            .. ". Drag to move.\n" .. eras[drawnEra].description
        for i = 2, drawnEra do
            local bonus = picks[i] and bonuses[i][picks[i]]
            if bonus then hint = hint .. "\n" .. bonus.name .. "  /  " .. bonus.description end
        end
        return hint
    elseif action == "confirm" then
        return "This bonus lasts for the rest of the match and cannot be changed."
    elseif type(action) == "number" then
        return bonuses[ballot][action].description
    end
    return ""
end

function widget:MousePress(x, y, button)
    local action = hit(x, y)
    if not action then return false end
    if button ~= 1 then return true end
    if action == "header" then
        drag = {x = x, y = y, left = left, top = top}
    elseif ballot and playingTeam() == drawnTeam and not pick(drawnTeam, ballot) then
        if type(action) == "number" then
            selected = action
        elseif action == "confirm" then
            Spring.SendLuaRulesMsg("wr_ar_pick:" .. ballot .. ":" .. selected)
            selected = nil
        end
    end
    return true
end

function widget:MouseMove(x, y)
    if not drag then return end
    local dx, dy = x - drag.x, y - drag.y
    if drag.moved or dx * dx + dy * dy > 16 then
        drag.moved = true
        position(drag.left + dx, drag.top + dy)
    end
end

function widget:MouseRelease()
    if drag and not drag.moved then open = not open end
    drag = nil
end

local function drawClock(era, pending, hover)
    local remaining = era * duration - Spring.GetGameFrame()
    local nextEra = eras[era + 1]
    box(0, 0, width, header, hover == "header" and focus or steel)
    text("ARMS RACE", 12, 20, 14, amber)
    text("ERA " .. era .. " / " .. #eras, 113, 20, 13, muted)
    if pending > 0 then
        text(pending == 1 and "BONUS READY" or pending .. " BONUSES READY", 313, 20, 13, amber, 124, "r")
    end
    box(329, 13, 13, 2, white)
    if not open then box(334.5, 7.5, 2, 13, white) end
    text(eras[era].name, 12, 44, 19, white, 263)
    text(nextEra and clock(remaining) or "FINAL", 344, 44, 19, sky, 66, "r")
    text(nextEra and ("Next   /   " .. nextEra.name) or "All technology unlocked", 12, 65, 14, muted, 332)
    for i = 1, #eras do
        local span = (width - 20) / #eras
        local x = 12 + (i - 1) * span
        box(x, 74, span - 4, 3, (i < era or not nextEra) and sky or focus)
        if i == era and nextEra then
            local progress = math.min(1, math.max(0, 1 - remaining / duration))
            box(x, 74, (span - 4) * progress, 3, amber)
        end
    end
end

local function drawSchedule(era)
    for i, stage in ipairs(eras) do
        local y = 92 + (i - 1) * 43
        local bonus = i <= era and picks[i] and bonuses[i][picks[i]]
        if i == era then box(10, y, width - 20, 40, steel) end
        text(clock((i - 1) * duration), 17, y + 24, 15, i <= era and sky or muted)
        text(stage.name, 70, y + 16, 15, i == era and amber or white, 265)
        text(bonus and ("Active   /   " .. bonus.name) or stage.description,
            70, y + 33, 13, bonus and sky or muted, 265)
    end
end

local function drawBallot(hover)
    local title = ballot == drawnEra and eras[ballot].description
        or ("ERA " .. ballot .. "   /   " .. eras[ballot].name)
    text(title, 12, 103, 14, amber, 332)
    for i, bonus in ipairs(bonuses[ballot]) do
        local y = 112 + (i - 1) * 66
        local active = selected == i
        box(10, y, width - 20, 62, (hover == i or active) and focus or steel)
        if active then box(10, y, 3, 62, amber) end
        text(bonus.name, 22, y + 19, 16, active and amber or white, 310)
        local first, rest = bonus.description, ""
        while gl.GetTextWidth(first) * 14 > 312 do
            local shorter, word = first:match("^(.*) (%S+)$")
            if not shorter then break end
            first, rest = shorter, word .. (rest ~= "" and " " .. rest or "")
        end
        text(first, 22, y + 38, 14, muted, 312)
        if rest ~= "" then text(rest, 22, y + 54, 14, muted, 312) end
    end
    if selected then
        box(10, 314, width - 20, 32, hover == "confirm" and white or amber)
        text("Confirm " .. bonuses[ballot][selected].name, width / 2, 336, 16, ink, 310, "c")
    else
        text("Choose your permanent bonus", width / 2, 336, 15, sky, 310, "c")
    end
end

function widget:DrawScreen()
    if not visible() then return end
    local era, team = Spring.GetGameRulesParam("wr_ar_era"), playingTeam()
    local first, pending = nil, 0
    for i = 2, era do
        picks[i] = team and pick(team, i)
        if team and not picks[i] then
            first = first or i
            pending = pending + 1
        end
    end
    -- Recover outstanding choices from synced state on reconnect. A collapsed
    -- panel opens again at the next transition, never expiring an earlier pick.
    if team ~= drawnTeam or first ~= ballot then
        selected, open = nil, first ~= nil
    elseif first and era ~= drawnEra then
        open = true
    end
    drawnTeam, drawnEra, ballot = team, era, first
    height = open and expanded or header
    position(left, top)
    local hover = hit(Spring.GetMouseState())
    box(0, 0, width, height, ink)
    drawClock(era, pending, hover)
    if open then
        if ballot then drawBallot(hover) else drawSchedule(era) end
    end
    gl.Color(1, 1, 1, 1)
end
