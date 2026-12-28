-- Loaded only by verify-siege-graphics.mjs, above an unmodified mode archive.
function widget:GetInfo()
    return {name = "HUD screenshots", layer = 100000, enabled = true, handler = true}
end

-- The simulation advances several frames between presented images at 10x.
-- Wait for a render after each interaction before asking Recoil for a PNG.
local shots = {
    {1300, "grace"}, {3100, "ready"}, {3810, "combat"},
    {4370, "collapsed"}, {4860, "dragged"}, {5400, "supply"},
    {5900, "tooltip"}, {6400, "recharging"}, {7100, "battle"}, {7500, "late"},
}
local index, captureAt = 1, nil

local function click(hud, x, y, dx, dy)
    assert(hud:MousePress(x, y, 1), "Hell Raptors HUD did not handle input")
    if dx then hud:MouseMove(x + dx, y + dy, dx, dy, 1) end
    hud:MouseRelease(x, y, 1)
end

function widget:Update()
    local frame = Spring.GetGameFrame()
    if frame < 150 or not shots[index] then return end
    -- The console prints full paths to earlier screenshots.
    if WG.chat then WG.chat.setHide(true) end
    Spring.SelectUnitArray({})
    Spring.SetCameraState({mode = 1, name = "ta", px = 860, py = 0, pz = 2048, height = 1140, zscale = 0.4}, 0)

    local start, name = shots[index][1], shots[index][2]
    if frame < start then return end
    local hud = assert(widgetHandler:FindWidget("Hell Raptors"), "Missing Hell Raptors HUD")
    local w, h = Spring.GetViewGeometry()
    local scale = math.max(0.82, h / 1080)
    local left, top = w - 278 * scale, h - 310
    local dx, dy = -math.max(w * 0.19, 342), 120
    local toggleX, toggleY = left + 249 * scale, top - 15 * scale
    local charge = Spring.GetTeamRulesParam(0, "siege_charge")

    if name == "tooltip" then
        local overview = hud:GetTooltip(left + dx + 80 * scale, top + dy - 66 * scale)
        assert(overview and overview:find("Evolving"), "Missing preset in tooltip")
        WG.tooltip.ShowTooltip("wr_siege", overview)
    end
    if not captureAt then
        if name == "grace" then
            assert(charge > 0 and charge < 100, "Expected partial support charge")
        elseif name == "ready" then
            assert(charge == 100, "Expected full support charge")
        elseif name == "collapsed" then
            click(hud, toggleX, toggleY)
            assert(hud:GetTooltip(toggleX, toggleY) == "Expand", "Collapse failed")
        elseif name == "dragged" then
            click(hud, toggleX, toggleY)
            click(hud, left + 45 * scale, toggleY, dx, dy)
            assert(hud:GetTooltip(toggleX + dx, toggleY + dy) == "Collapse", "Drag failed")
        elseif name == "supply" then
            click(hud, left + dx + 195 * scale, top + dy - 151 * scale)
        elseif name == "recharging" then
            assert(charge > 0 and charge < 100, "Supply failed to spend support charge")
        end
        captureAt = frame + 30
        return
    end
    if frame < captureAt then return end
    Spring.Echo("WR_HUD capture " .. name, frame, w, h, charge)
    Spring.SendCommands("screenshot png")
    index, captureAt = index + 1, nil
    if not shots[index] then Spring.Echo("WR_HUD PASS") end
end
