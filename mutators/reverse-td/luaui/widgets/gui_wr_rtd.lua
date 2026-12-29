function widget:GetInfo()
    return {
        name = "Reverse TD • Operations",
        desc = "Plan assault groups, configure fortress slots and track breaches",
        author = "Within Reason", license = "GNU GPL, v2 or later",
        enabled = true, handler = true, layer = -9,
    }
end

local C = VFS.Include("luarules/configs/zzz_rtd_combat.lua")
local lanes = {"Top", "Middle", "Bottom"}
local formations = {"Line", "Wedge", "Column"}
local paper = {0.95, 0.98, 1, 1}
local muted = {0.65, 0.75, 0.8, 1}
local faint = {0.42, 0.51, 0.57, 1}
local night = {0.024, 0.045, 0.066, 0.97}
local panel = {0.059, 0.096, 0.13, 1}
local tile = {0.105, 0.164, 0.204, 1}
local focus = {0.16, 0.28, 0.34, 1}
local mint = {0.33, 0.95, 0.78, 1}
local amber = {1, 0.74, 0.29, 1}
local coral = {1, 0.44, 0.35, 1}
local left, top, scale, width, height
local mx, my, hint, targets
local group, slot = 1, 1
local drawnRound, drawnRole, drawnTeam, drawnPhase
local clean, bars, indicators
local overlaysHidden

-- The planning panel takes over the right edge. Keep chat, settings, the
-- quit menu and F9, and remove overlapping RTS panels only for this match.
local stockPanels = {
    ["gui_advplayerslist.lua"] = true, ["gui_advplayerslist_gameinfo.lua"] = true,
    ["gui_advplayerslist_mascot.lua"] = true, ["gui_advplayerslist_music_new.lua"] = true,
    ["gui_advplayerslist_unittotals.lua"] = true, ["gui_spectator_hud.lua"] = true,
    ["gui_buildmenu.lua"] = true, ["gui_gridmenu.lua"] = true,
    ["gui_ordermenu.lua"] = true, ["gui_buildbar.lua"] = true,
    ["gui_unit_stats.lua"] = true, ["gui_idle_builders.lua"] = true,
    ["gui_teamstats.lua"] = true, ["gui_awards.lua"] = true,
    ["gui_tooltip.lua"] = true, ["gui_info.lua"] = true,
    ["gui_converter_usage.lua"] = true, ["gui_ecostats.lua"] = true,
    ["gui_minimap.lua"] = true, ["gui_pip_minimap.lua"] = true, ["gui_pip.lua"] = true,
    ["gui_unitgroups.lua"] = true, ["gui_unit_group_number.lua"] = true,
    ["snd_notifications.lua"] = true, ["snd_unit_finished.lua"] = true,
    ["snd_notifications_addon_playerstatus.lua"] = true,
    ["snd_notifications_addon_ally_alerts.lua"] = true,
}

local function trimHUD()
    clean = true
    local remove = {}
    for _, w in ipairs(widgetHandler.widgets) do
        local info = w.whInfo or {}
        local known = widgetHandler.knownWidgets[info.name] or {}
        local file = (known.filename or info.filename or ""):lower():match("[^/\\]+$")
        if stockPanels[file] then remove[#remove + 1] = w end
    end
    for _, w in ipairs(remove) do widgetHandler:RemoveWidget(w) end
    local bar = WG.topbar
    if bar and bar.setResourceBarsVisible and bar.getResourceBarsVisible then
        bars = bar.getResourceBarsVisible()
        bar.setResourceBarsVisible(false)
    end
    if bar and bar.setIndicatorsVisible and bar.getIndicatorsVisible then
        indicators = bar.getIndicatorsVisible()
        bar.setIndicatorsVisible(false)
    end
end

function widget:GamePreload()
    -- Notifications can queue the commander tutorial on the first Update.
    local voice = widgetHandler:FindWidget("Notifications")
    if voice then widgetHandler:RemoveWidget(voice) end
end

-- Widget removal is deferred. Info and Minimap restore native engine
-- overlays in Shutdown, so suppress them only after that queue drains.
function widget:Update()
    if not clean then
        trimHUD()
    elseif not overlaysHidden and Spring.GetGameFrame() >= 2 then
        -- Closing Picture-in-Picture registers a fresh stock Minimap in
        -- its Shutdown callback. Remove that instance before slaving GL.
        local replacement = widgetHandler:FindWidget("Minimap")
        if replacement then
            widgetHandler:RemoveWidget(replacement)
            return
        end
        gl.SlaveMiniMap(true)
        Spring.SetDrawSelectionInfo(false)
        Spring.SendCommands("tooltip 0")
        overlaysHidden = true
    end
end

local function visible()
    return WG.WR_RTD and not Spring.IsGUIHidden()
        and not (WG.topbar and WG.topbar.showingQuit and WG.topbar.showingQuit())
        and not (WG.options and WG.options.isvisible and WG.options.isvisible())
end

local function player(state)
    if Spring.GetSpectatingState() or Spring.IsReplay() then return end
    return state.players[Spring.GetMyTeamID() + 1]
end

local function panelWidth()
    local s = WG.WR_RTD
    return s and s.phase == "plan" and player(s) and 440 or 336
end

function widget:ViewResize()
    local vx, vy = Spring.GetViewGeometry()
    -- Leave room for the F9 button above the panel at every UI scale.
    top = vy - 98 * math.max(0.75, math.min(1.45, vy / 720))
    scale = math.min(vx / 1250, top / 802, vy / 920 * Spring.GetConfigFloat("ui_scale", 1))
    targets = {}
end

function widget:Initialize()
    self:ViewResize()
    WG.RTDPlannerWidth = function() return (panelWidth() + 12) * scale end
    WG.RTDSelection = function() return group, slot end
end

function widget:Shutdown()
    WG.RTDPlannerWidth = nil
    WG.RTDSelection = nil
    if overlaysHidden then
        gl.SlaveMiniMap(false)
        Spring.SetDrawSelectionInfo(true)
        Spring.SendCommands("tooltip 1")
    end
    if clean then
        local bar = WG.topbar
        if bars and bar and bar.setResourceBarsVisible then bar.setResourceBarsVisible(true) end
        if indicators and bar and bar.setIndicatorsVisible then bar.setIndicatorsVisible(true) end
    end
end

-- Virtual coordinates run down from the panel's top left.
local function box(x, y, w, h, color)
    gl.Color(color)
    gl.Rect(left + x * scale, top - (y + h) * scale, left + (x + w) * scale, top - y * scale)
end

local function text(label, x, y, size, color, align, maxWidth)
    label = tostring(label)
    if maxWidth then size = math.min(size, maxWidth / math.max(0.1, gl.GetTextWidth(label))) end
    gl.Color(color)
    gl.Text(label, left + x * scale, top - y * scale, size * scale, align or "")
end

local function portrait(def, x, y, size)
    local unit = UnitDefNames[def.model]
    gl.Color(1, 1, 1, 1)
    if unit and gl.Texture("#" .. unit.id) then
        gl.TexRect(left + x * scale, top - (y + size) * scale, left + (x + size) * scale, top - y * scale)
        gl.Texture(false)
    end
end

local function inside(x, y, x0, y0, w, h)
    return x >= x0 and x < x0 + w and y >= y0 and y < y0 + h
end

local function area(x, y, w, h, action, help)
    if action then
        targets[#targets + 1] = {x, y, w, h, action}
    end
    if inside(mx, my, x, y, w, h) then
        if help then hint = help end
        return action ~= nil and action ~= false
    end
    return false
end

local function button(x, y, w, h, label, action, help, selected, primary)
    local over = area(x, y, w, h, action, help)
    local fill = primary and (over and paper or mint) or over and focus or action and tile or panel
    box(x, y, w, h, fill)
    if selected then box(x, y + h - 3, w, 3, mint) end
    local ink = primary and night or selected and mint or action and paper or faint
    text(label, x + w / 2, y + h / 2 + 5, 16, ink, "c", w - 10)
end

local function groupSize(g)
    local total = 0
    for _, count in ipairs(g.counts) do total = total + count end
    return total
end

local function header(s, role)
    local accent = s.seconds <= 10 and s.phase ~= "over" and coral or amber
    box(0, 0, width, 60, panel)
    box(0, 0, width, 3, accent)
    for i = 0, 2 do
        box(15 + i * 7, 12 + i * 3, 5, 19 - i * 6, mint)
    end
    text(role, 45, 27, 19, paper)
    local endLabel = s.limit > 0 and " / " .. s.limit or "  +  ENDLESS"
    local label = s.style == "versus" and "CYCLE " or "ROUND "
    local subtitle = label .. s.round .. endLabel .. "    " .. s.difficulty:upper()
    if s.phase == "plan" and s.style == "coop" then subtitle = subtitle .. "    LIVES " .. s.lives end
    text(subtitle, 15, 50, 14, muted, "", width - 116)
    if s.phase ~= "over" then
        local seconds = math.max(0, s.seconds)
        text(string.format("%d:%02d", math.floor(seconds / 60), seconds % 60), width - 13, 42, 30, accent, "r")
    end
end

local function groupOptions(g, editable)
    local function choices(label, y, options, key)
        text(label, 14, y + 22, 15, muted)
        for i, name in ipairs(options) do
            local x = 106 + (i - 1) * 108
            local action = editable and key .. ":" .. group .. ":" .. i
            button(x, y, 104, 33, name, action, "Set " .. label:lower() .. " for group " .. group, g[key] == i)
        end
    end
    choices("Lane", 166, lanes, "lane")
    choices("Formation", 204, formations, "formation")
    text("Launch", 14, 264, 15, muted)
    local delay = "delay:" .. group .. ":"
    button(106, 242, 60, 33, "-1s", editable and g.delay > 0 and delay .. (g.delay - 1), "Launch one second earlier")
    text(g.delay == 0 and "Immediately" or "+" .. g.delay .. " seconds", 266, 264, 17, mint, "c")
    button(366, 242, 60, 33, "+1s", editable and g.delay < 12 and delay .. (g.delay + 1), "Delay launch up to 12 seconds")
end

local function unitShop(s, p, g, editable)
    for i, def in ipairs(C.units) do
        local y = 285 + (i - 1) * 45
        local open = s.round >= def.unlock
        local count = g.counts[i]
        local buy = editable and open and def.cost <= p.budget and "buy:" .. group .. ":" .. i
        local sell = editable and count > 0 and "sell:" .. group .. ":" .. i
        local help = not open and "Available from round " .. def.unlock
            or p.budget < def.cost and "Refund units to free up credits"
            or "Add " .. def.name .. " to group " .. group .. " for " .. def.cost .. " credits"
        local hover = area(12, y, 294, 42, buy, help)
        box(12, y, 294, 42, hover and focus or panel)
        portrait(def, 15, y + 3, 36)
        text(def.name, 60, y + 17, 16, open and paper or muted, "", 188)
        text(def.description, 60, y + 34, 13, muted, "", 240)
        text(def.cost, 298, y + 18, 16, open and amber or muted, "r")
        if open then
            button(308, y, 38, 42, "-", sell, "Refund one " .. def.name .. " for " .. def.cost .. " credits")
            text(count, 367, y + 27, 17, count > 0 and mint or muted, "c")
            button(388, y, 40, 42, "+", buy, help)
        else
            box(308, y, 120, 42, panel)
            text("Round " .. def.unlock, 368, y + 26, 15, muted, "c")
        end
    end
end

local function upgrades(p, editable)
    local available = p.points > 0
    text("UPGRADES", 14, 622, 14, muted)
    text(available and ("Choose free  x" .. p.points) or "Permanent  /  from round 2", 426, 622, 14,
        available and amber or muted, "r")
    for i, def in ipairs(C.upgrades) do
        local x = 12 + (i - 1) * 140
        local level = p.upgrades[i]
        local action = available and editable and level < 5 and "upgrade:" .. i
        local hover = area(x, 631, 136, 57, action, def.description)
        box(x, 631, 136, 57, hover and focus or tile)
        text(def.name, x + 68, 651, 16, action and amber or paper, "c", 124)
        text(def.description, x + 68, 669, 13, muted, "c", 124)
        for j = 1, 5 do box(x + 10 + (j - 1) * 24, 677, 20, 4, j <= level and mint or night) end
    end
end

-- The architect sees the fort, while attackers can coordinate their timing
-- without opening chat or leaving the purchase panel.
local function alliedPlans(s, p)
    local x, y = 12 - left / scale, top / scale - 12
    for i = #s.players, 1, -1 do
        local ally = s.players[i]
        if ally.team ~= p.team and ally.team ~= s.architect then
            y = y - 32
            box(x, y, 650, 30, night)
            text(ally.name, x + 10, y + 20, 16, paper, "", 125)
            text(ally.ready and "Ready" or "Editing", x + 145, y + 20, 15, ally.ready and mint or muted)
            for j, g in ipairs(ally.groups) do
                local count = groupSize(g)
                local label = count == 0 and "—" or (count .. " " .. lanes[g.lane] .. "  +" .. g.delay .. "s")
                text(label, x + 220 + (j-1)*144, y + 20, 15, muted, "", 132)
            end
        end
    end
end

local function planner(s, p)
    alliedPlans(s, p)
    header(s, "PLAN ASSAULT")
    local editable = not p.ready
    text("Destroy the core", 14, 89, 18, paper)
    text(p.budget .. " credits left", 426, 90, 22, amber, "r")
    for i, g in ipairs(p.groups) do
        local x = 12 + (i - 1) * 140
        local over = area(x, 102, 136, 54, i, "Inspect group " .. i .. " and adjust its deployment")
        box(x, 102, 136, 54, (over or i == group) and focus or panel)
        text("GROUP " .. i, x + 9, 122, 15, i == group and mint or paper)
        text("x" .. groupSize(g), x + 127, 122, 16, paper, "r")
        text(lanes[g.lane] .. "   +" .. g.delay .. "s", x + 9, 143, 14, muted)
        if i == group then box(x, 153, 136, 3, mint) end
    end
    groupOptions(p.groups[group], editable)
    unitShop(s, p, p.groups[group], editable)
    upgrades(p, editable)
    button(12, 700, 106, 46, "Clear " .. group, editable and "clear:" .. group, "Refund this group's units")
    button(123, 700, 114, 46, "Auto-fill", editable and "auto", "Spend remaining credits on ground units for group 1")
end

local function architect(s, p)
    header(s, "BUILD DEFENSE")
    text("Keep your core standing", 14, 92, 20, paper)
    text("1   Choose a numbered slot", 14, 130, 16, mint)
    local towers = s.battle.towers
    for lane, name in ipairs(lanes) do
        local y = 144 + (lane - 1) * 65
        text(name, 14, y + 36, 14, muted)
        for x = 92, 403, 21 do box(x, y + 30, 12, 2, tile) end
    end
    for i = 1, #towers - 1 do
        local t = towers[i]
        local x = 80 + 88 * (3 - math.floor((i - 1) / 3))
        local y = 144 + 65 * math.floor((t.y - 100) / 150 + 0.5)
        local def = C.towers[t.kind]
        local hover = area(x, y, 84, 61, i, "Inspect slot " .. i .. " and change its turret")
        box(x, y, 84, 61, (hover or i == slot) and focus or tile)
        text("#" .. i, x + 42, y + 23, 17, i == slot and mint or paper, "c")
        text(def.name, x + 42, y + 45, 16, muted, "c")
        if i == slot then box(x, y + 58, 84, 3, mint) end
    end
    text("2   Set turret for slot #" .. slot, 14, 378, 16, mint)
    for i = 1, #C.towers - 1 do
        local def = C.towers[i]
        local y = 395 + 78 * (i - 1)
        local selected = towers[slot].kind == i
        local action = not p.ready and "tower:" .. slot .. ":" .. i
        local hover = area(12, y, 416, 72, action, "Change slot #" .. slot .. " to " .. def.name)
        box(12, y, 416, 72, hover and focus or panel)
        portrait(def, 20, y + 8, 56)
        text(def.name, 90, y + 30, 20, selected and mint or paper)
        text(def.description, 90, y + 53, 16, muted, "", 320)
        if selected then text("ACTIVE", 412, y + 30, 14, mint, "r") end
    end
    text("Attackers approach from the left.", 14, 658, 16, paper)
    text("Stop them to earn a point. Roles rotate after each raid.", 14, 681, 15, muted, "", 412)
    text(p.points > 0 and ("Upgrades saved  x" .. p.points) or "Architect", 14, 730, 18, muted)
end

local function footer(s, p)
    local count = 0
    for _, other in ipairs(s.players) do
        if other.ready then count = count + 1 end
    end
    local tally = count .. "/" .. #s.players
    local label = (p.ready and "Edit plan" or "Ready") .. "    " .. tally
    button(242, 700, 186, 46, label, "ready",
        p.ready and "Unlock your plan to make changes" or "Lock plan and start when everyone is ready",
        false, not p.ready)
    local tip
    if p.ready then
        tip = "Plan locked. Waiting for the other players."
    elseif s.architect == p.team then
        tip = "Use flak against air and mortars against groups."
    elseif p.points > 0 then
        tip = "Choose a free upgrade or save it for a later round."
    elseif p.budget == p.initial then
        tip = "Buy units with + or use Auto-fill to get started."
    elseif s.style == "versus" then
        tip = "Tower rewards are shared at the end of each cycle."
    else
        tip = "Earn " .. C.bounty .. " extra credits per tower for the next wave."
    end
    box(0, 756, width, 34, panel)
    text(hint or tip, 14, 779, 15, muted, "", width - 28)
end

local function overview(s, p)
    local fort = s.battle
    local core = fort.towers[#fort.towers]
    local role = ({plan="PLANNING", fight="ASSAULT", result="REPORT", over="FINAL REPORT"})[s.phase]
    header(s, role)
    local status = s.style == "coop" and ("Lives left   " .. s.lives) or "Versus"
    if s.style == "versus" and s.limit == 0 then status = "Cycles held   " .. s.holds .. "/3" end
    text(status, 14, 88, 16, paper)
    text("Core   " .. math.ceil(100 * core.hp / core.maxHp) .. "%", width - 14, 88, 18, paper, "r")
    box(14, 100, width - 28, 7, tile)
    box(14, 100, (width - 28) * core.hp / core.maxHp, 7, coral)
    text("Towers down   " .. fort.kills .. "/" .. (#fort.towers - 1), 14, 136, 15, muted)
    local bounty = fort.kills * C.bounty
    local reward = s.style == "versus" and (bounty .. " pool")
        or (math.min(bounty, math.floor(C.budget(s.round) / 5)) .. " bounty")
    text("+" .. reward, width - 14, 136, 15, amber, "r")
    if s.phase == "result" or s.phase == "over" then
        text(s.message, width / 2, 174, 19, mint, "c", width - 26)
    elseif s.phase == "plan" then
        text("Spectating", 14, 174, 17, mint)
    else
        local alive = 0
        for _, u in ipairs(fort.units) do
            if u.hp > 0 then alive = alive + 1 end
        end
        text(alive .. " attackers in play", 14, 174, 17, mint)
    end
    for i, other in ipairs(s.players) do
        local y = 190 + 32 * (i - 1)
        box(12, y, 312, 29, panel)
        text(other.name, 20, y + 20, 15, other == p and mint or paper, "", 142)
        local defending = other.team == s.architect
        text(defending and "Architect" or "Attack", 172, y + 20, 14, defending and amber or muted)
        local value = s.phase == "plan" and (other.ready and "Ready" or "Editing")
            or s.style == "versus" and (other.score .. " pts") or ""
        text(value, width - 20, y + 20, 14, paper, "r")
    end
end

function widget:DrawScreen()
    targets = {}
    if not visible() then return end
    local s = WG.WR_RTD
    local p = player(s)
    if drawnPhase ~= s.phase or drawnRound ~= s.round or drawnRole ~= s.architect then
        group, slot = 1, 1
    end
    drawnPhase, drawnRound, drawnRole, drawnTeam = s.phase, s.round, s.architect, p and p.team
    width = panelWidth()
    height = width == 440 and 790 or 200 + #s.players * 32
    left = Spring.GetViewGeometry() - (width + 12) * scale
    mx, my = Spring.GetMouseState()
    mx, my, hint = (mx - left) / scale, (top - my) / scale, nil
    box(0, 0, width, height, night)
    if s.phase == "plan" and p then
        if p.team == s.architect then architect(s, p) else planner(s, p) end
        footer(s, p)
    else
        overview(s, p)
    end
    gl.Color(1, 1, 1, 1)
end

function widget:IsAbove(x, y)
    return left ~= nil and visible() and inside((x - left) / scale, (top - y) / scale, 0, 0, width, height)
end

-- Use the exact buttons last drawn. A click crossing a transition (or a
-- spectator switching teams) must never edit another player's wave.
function widget:MousePress(x, y, button)
    if not self:IsAbove(x, y) then return false end
    local s = WG.WR_RTD
    local p = player(s)
    if button ~= 1 or not p or p.team ~= drawnTeam or drawnPhase ~= "plan" or s.phase ~= "plan"
        or s.architect ~= drawnRole or s.round ~= drawnRound then return true end
    x, y = (x - left) / scale, (top - y) / scale
    for _, target in ipairs(targets) do
        if inside(x, y, target[1], target[2], target[3], target[4]) then
            local action = target[5]
            if type(action) == "number" then
                if p.team == s.architect then slot = action else group = action end
            elseif action == "ready" or not p.ready then
                Spring.SendLuaRulesMsg("rtd:" .. action)
            end
            break
        end
    end
    return true
end
