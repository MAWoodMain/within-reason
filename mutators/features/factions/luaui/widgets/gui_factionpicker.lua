-- Only packaged when several custom commanders share BAR's "zzz" label.
-- Use the engine's actual side names and paginate within a fixed HUD area.
function widget:GetInfo()
    return {name = "Factionpicker", desc = "Select a starting faction", layer = -1, enabled = true}
end

local team, left, bottom, width, height, row
local choices, page, perPage = {}, 1, 6
local function pageCount() return math.ceil(#choices / perPage) end
local function visible() return math.min(perPage, #choices - (page - 1) * perPage) end

function widget:ViewResize()
    local w, h = Spring.GetViewGeometry()
    local scale = math.max(0.6, math.min(h / 1080 * Spring.GetConfigFloat("ui_scale", 1), w / 960, h / 740))
    row = math.floor(40 * scale)
    -- Fit long faction names at the normal row font size. Measure every page
    -- so switching pages never moves the arrows out from under the pointer.
    local labelWidth = 0
    for _, choice in ipairs(choices) do
        labelWidth = math.max(labelWidth, gl.GetTextWidth(choice.label) * row * 0.4)
    end
    width = math.ceil(math.min(w * 0.8, 400 * scale, math.max(235 * scale, row + 18 + labelWidth)))
    height = row * (math.min(#choices, perPage) + 1)
    left = math.floor(w * 0.5 - width * 0.5)
    bottom = math.floor(h * 0.025)
end

function widget:Initialize()
    if Spring.GetSpectatingState() or Spring.GetGameFrame() > 0 then
        widgetHandler:RemoveWidget()
        return
    end
    team = Spring.GetLocalTeamID()
    local sides = {}
    for _, side in ipairs(Spring.GetSideData()) do sides[side.startUnit] = side.caseName or side.sideName end
    local current = Spring.GetTeamRulesParam(team, "startUnit")
    local valid = Spring.GetTeamRulesParam(team, "validStartUnits") or Spring.GetGameRulesParam("validStartUnits")
    for id in (valid or ""):gmatch("%d+") do
        local def = UnitDefs[tonumber(id)]
        if def then
            local label = def.customParams.wr_faction or sides[def.name] or def.humanName
            choices[#choices + 1] = {id = def.id, label = label}
            if current == def.id then page = math.ceil(#choices / perPage) end
        end
    end
    if #choices == 0 then widgetHandler:RemoveWidget() return end
    self:ViewResize()
end

function widget:GameFrame(frame)
    if frame > 0 then widgetHandler:RemoveWidget() end
end

local function hit(x, y)
    if Spring.IsGUIHidden() or Spring.GetSpectatingState() or (WG.topbar and WG.topbar.showingQuit()) then return end
    if x < left or x >= left + width or y < bottom or y >= bottom + height then return end
    return math.floor((bottom + height - 1 - y) / row)
end

function widget:IsAbove(x, y)
    return hit(x, y) ~= nil
end

function widget:MousePress(x, y, button)
    local index = hit(x, y)
    if not index then return false end
    if button ~= 1 then return true end
    if index == 0 then
        local delta = x < left + width / 2 and -1 or 1
        page = (page - 1 + delta) % pageCount() + 1
    elseif index <= visible() then
        Spring.SendLuaRulesMsg("changeStartUnit" .. choices[(page - 1) * perPage + index].id)
    end
    return true
end

function widget:DrawScreen()
    if Spring.IsGUIHidden() or Spring.GetSpectatingState() or (WG.topbar and WG.topbar.showingQuit()) then return end
    local hovered = hit(Spring.GetMouseState())
    local selected = Spring.GetTeamRulesParam(team, "startUnit")
    local y = bottom + height - row
    gl.Color(0.04, 0.06, 0.08, 0.93)
    gl.Rect(left, bottom, left + width, bottom + height)
    gl.Color(0.96, 0.82, 0.52, 1)
    local title = pageCount() == 1 and "Choose faction" or ("<    Factions  " .. page .. "/" .. pageCount() .. "    >")
    gl.Text(title, left + width / 2, y + row * 0.35, row * 0.36, "co")
    for i = 1, visible() do
        local choice = choices[(page - 1) * perPage + i]
        y = y - row
        if selected == choice.id then gl.Color(0.19, 0.46, 0.38, 1)
        elseif hovered == i then gl.Color(0.22, 0.28, 0.32, 1)
        else gl.Color(0.11, 0.14, 0.17, 1) end
        gl.Rect(left + 2, y + 1, left + width - 2, y + row - 1)
        gl.Color(1, 1, 1, 1)
        gl.Texture("#" .. choice.id)
        gl.TexRect(left + 4, y + 3, left + row - 2, y + row - 3)
        gl.Texture(false)
        local size = math.min(row * 0.4, (width - row - 18) / math.max(1, gl.GetTextWidth(choice.label)))
        gl.Text(choice.label, left + row + 8, y + (row - size) / 2, size, "o")
    end
    gl.Color(1, 1, 1, 1)
end
