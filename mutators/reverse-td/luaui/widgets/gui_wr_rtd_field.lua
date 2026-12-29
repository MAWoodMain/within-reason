function widget:GetInfo()
    return {
        name = "Reverse TD battlefield", desc = "Tactical formation preview and assault spectator",
        author = "Within Reason", license = "GNU GPL v2 or later", layer = 20,
        enabled = true, hidden = true,
    }
end

local C = VFS.Include("luarules/configs/zzz_rtd_combat.lua")
local cyan, red = {0.23, 0.95, 0.94}, {1, 0.43, 0.26}
local gold, emp = {1, 0.83, 0.37}, {0.65, 0.6, 1}
local floor, min, max, pi = math.floor, math.min, math.max, math.pi
local centerX, centerZ = Game.mapSizeX / 2, Game.mapSizeZ / 2
local scale, ground = 2, Spring.GetGroundHeight(centerX, centerZ) + 4
local camera, effects, labels = nil, {}, {}
local tick, tickFrame, previous, current = -1, 0, {}, {}
local nextSound = {}

local function color(rgb, alpha)
    gl.Color(rgb[1], rgb[2], rgb[3], alpha or 1)
end

-- Full Metal Plate is flat. Use a single world transform for models, decals,
-- health bars and tracers. Labels are projected separately for crisp text.
local function screen(x, y, elevation)
    return Spring.WorldToScreenCoords(centerX + (x - 500) * scale,
        ground + elevation * scale, centerZ + (y - 250) * scale)
end

-- Use BAR's existing battle sounds. A whole volley only needs one cue.
local function playEvent(e)
    local cue
    if e.kind == "kill" then
        cue = e.defense and "xplolrg1" or "xplomed2"
    elseif e.kind == "emp" then
        cue = "mismed1emp"
    elseif e.defense then
        cue = e.unit == 2 and "flakfire" or "lasrfir3"
    else
        cue = e.unit == 4 and "cannhvy5" or "cannon1"
    end
    if tickFrame >= (nextSound[cue] or 0) then
        Spring.PlaySoundFile("sounds/weapons/" .. cue .. ".wav", 0.32,
            centerX + (e.x - 500) * scale, ground, centerZ + (e.y - 250) * scale, "battle")
        nextSound[cue] = tickFrame + 9
    end
end

function widget:Update()
    local s = WG.WR_RTD
    if not s or not s.battle then return end
    local w, h = Spring.GetViewGeometry()
    local right = WG.RTDPlannerWidth and WG.RTDPlannerWidth() or 0
    local width = max(w * 0.45, w - right)
    local perPixel = max(1200 / width, 685 / h) * scale
    if Spring.GetGameFrame() > 0 then
        if not camera then camera = Spring.GetCameraState() end
        -- Offset the look-at point so the whole arena stays to the left of
        -- the planner, including at 4:3 and while the planner is collapsed.
        Spring.SetCameraState({
            name = "spring", mode = 2, px = centerX - 25 * scale + right * perPixel / 2, py = ground, pz = centerZ,
            dist = perPixel * h / (2 * math.tan(pi / 8)), rx = 2.80, ry = 0, rz = 0, fov = 45,
        }, 0)
    end

    local b = s.battle
    if tick ~= b.tick then
        tick, tickFrame = b.tick, Spring.GetGameFrame()
        previous, current = current, b.units
        if tick == 0 then previous, effects = {}, {} end
        for _, e in ipairs(b.events) do
            effects[#effects + 1] = {event = e, start = tickFrame}
            playEvent(e)
        end
    end
end

function widget:Shutdown()
    if camera then Spring.SetCameraState(camera, 0) end
end

local function quad(x1, y1, x2, y2)
    gl.Vertex(x1, 0, y1)
    gl.Vertex(x1, 0, y2)
    gl.Vertex(x2, 0, y2)
    gl.Vertex(x2, 0, y1)
end

local function arena(lane)
    gl.Color(0.01, 0.03, 0.065, 0.65)
    quad(-1600, -1600, 2600, 2100)
    for i = 1, 3 do
        local y = i * 150 - 50
        color(cyan, lane == i and 0.15 or 0.055)
        quad(-10, y - 70, 1010, y + 70)
        color(red, 0.085)
        quad(635, y - 70, 1010, y + 70)
        color(cyan, lane == i and 0.85 or 0.35)
        quad(-10, y - 70, -6, y + 70)
        for x = 10, 610, 30 do quad(x, y - 1, x + 12, y + 1) end
        for x = 270, 600, 150 do
            for side = -1, 1, 2 do
                gl.Vertex(x, 0, y - 11 * side)
                gl.Vertex(x + 6, 0, y - 11 * side)
                gl.Vertex(x + 16, 0, y)
                gl.Vertex(x + 10, 0, y)
            end
        end
        color(red, 0.6)
        quad(1006, y - 70, 1010, y + 70)
    end
end

local ring = {}
for i = 0, 40 do
    local a = pi * i / 20
    ring[i] = {math.cos(a), math.sin(a)}
end

local function circle(x, y, r, filled)
    gl.BeginEnd(filled and GL.TRIANGLE_FAN or GL.LINE_LOOP, function()
        if filled then gl.Vertex(x, 0, y) end
        for i = 0, 40 do
            gl.Vertex(x + ring[i][1] * r, 0, y + ring[i][2] * r)
        end
    end)
end

local function label(x, y, elevation, text, rgb)
    local sx, sy = screen(x, y, elevation)
    labels[#labels + 1] = {x = sx, y = sy, text = text, rgb = rgb}
end

local function model(spec, team, x, y, radius, facing, height, rgb)
    gl.Color(0, 0, 0, 0.45)
    circle(x, y, radius, true)
    color(rgb, 0.82)
    circle(x, y, radius, false)
    local def = UnitDefNames[spec.model]
    if not def or not gl.UnitShape then
        circle(x, y, radius * 0.7, true)
        return
    end
    gl.PushMatrix()
    gl.Translate(x, height, y)
    gl.Rotate(facing, 0, 1, 0)
    local size = radius * 1.14 / max(1, def.radius)
    gl.Scale(size, size, size)
    gl.DepthTest(true)
    gl.DepthMask(true)
    gl.Color(1, 1, 1, 1)
    gl.UnitShape(def.id, team, false, true, false)
    gl.DepthMask(false)
    gl.DepthTest(false)
    gl.PopMatrix()
end

local function bar(x, y, radius, obj, rgb)
    gl.Color(0, 0, 0, 0.9)
    gl.BeginEnd(GL.QUADS, quad, x - radius - 1, y - 1, x + radius + 1, y + 4)
    color(rgb)
    gl.BeginEnd(GL.QUADS, quad, x - radius, y, x + radius * (2 * obj.hp / obj.maxHp - 1), y + 3)
end

local function fort(s, selected)
    local team = s.architect >= 0 and s.architect or #s.players
    local mx, my = Spring.GetMouseState()
    for slot, t in ipairs(s.battle.towers) do
        local core = slot == #s.battle.towers
        local spec, r = C.towers[t.kind], core and 47 or 28
        local sx, sy = screen(t.x, t.y, 0)
        local hovered = s.phase == "plan" and (sx - mx)^2 + (sy - my)^2 <= r^2
        local stunned = t.stun > 0
        local rgb = stunned and emp or ((selected == slot or hovered) and gold or red)
        if t.hp <= 0 then
            color(red, 0.25)
            circle(t.x, t.y, r, false)
        else
            if selected == slot or hovered then
                color(gold, 0.08)
                circle(t.x, t.y, spec.range, true)
                color(gold, 0.7)
                circle(t.x, t.y, spec.range, false)
            end
            model(spec, team, t.x, t.y, r, -90, 0, rgb)
            bar(t.x, t.y + r + 4, r, t, rgb)
            if hovered then
                label(t.x, t.y + r + 25, 0, floor(t.hp) .. " HP  /  " .. spec.description, gold)
            end
            if core or s.phase == "plan" or stunned then
                local title = core and "CORE" or (slot .. "   " .. spec.name)
                label(t.x, t.y - r - 18, 0, stunned and "EMP" or title, rgb)
            end
        end
    end
end

local function preview(player, selection)
    -- Show the selected squad at full spacing. Compressed columns keep the
    -- tail of a long queue on the field, in front of the deployment gate.
    local group = player.groups[selection]
    local y = group.lane * 150 - 50
    local count = 0
    for _, n in ipairs(group.counts) do count = count + n end
    local squeeze = min(1, 165 / max(1, (count - 1) * 14))
    local index = 0
    for kind, n in ipairs(group.counts) do
        for _ = 1, n do
            local dx, dy = C.offsets(group.formation, index)
            if group.formation == 3 then dx = dx * squeeze end
            model(C.units[kind], player.team, 210 - dx, y + dy, 9, 90, 0, cyan)
            index = index + 1
        end
    end
    label(154, y - 90, 0, "GROUP " .. selection .. "   /   +" .. group.delay .. "s", cyan)
end

local function attackers(battle, frame)
    local t = min(1, (frame - tickFrame) / 3)
    for i, u in ipairs(battle.units) do
        if u.hp > 0 then
            local from = previous[i] or u
            local dx, dy = u.x - from.x, u.y - from.y
            local x, y = from.x + t * dx, from.y + t * dy
            local spec = C.units[u.kind]
            local r = spec.cost <= 10 and 8 or 12
            if u.kind == 3 then
                color(cyan, 0.1)
                circle(x, y, C.shieldRadius, true)
                color(cyan, 0.55)
                circle(x, y, C.shieldRadius, false)
            end
            local angle = dy == 0 and 90 or math.deg(math.atan2(dx, dy))
            model(spec, u.team, x, y, r, angle, spec.air and 38 or 0, cyan)
            if u.hp < u.maxHp then bar(x, y + r + 2, r, u, cyan) end
        end
    end
end

local function drawEffects(frame)
    for i = #effects, 1, -1 do
        local e = effects[i].event
        local shot = e.kind == "shot"
        local t = (frame - effects[i].start) / (shot and 6 or 15)
        if t >= 1 then
            table.remove(effects, i)
        elseif shot then
            local air = C.units[e.defense and e.target or e.unit].air
            local height = air and 40 or 8
            color(e.defense and red or cyan, 1 - t)
            gl.BeginEnd(GL.LINES, function()
                gl.Vertex(e.x, e.defense and 20 or height, e.y)
                gl.Vertex(e.tx, e.defense and height or 20, e.ty)
            end)
            circle(e.tx, e.ty, 8 * (1 - t), true)
        else
            local pulse = e.kind == "emp"
            local radius = pulse and 165 or (e.defense and 62 or 24)
            color(pulse and emp or gold, 1 - t)
            circle(e.tx, e.ty, 4 + t * radius, false)
            color(pulse and emp or red, (1 - t) * 0.5)
            circle(e.tx, e.ty, 4 + t * radius, true)
        end
    end
end

function widget:DrawWorld()
    local s = WG.WR_RTD
    if not s or not s.battle then return end
    local player = s.players[Spring.GetMyTeamID() + 1]
    local group, slot
    if player and not Spring.GetSpectatingState() and s.phase == "plan" and WG.RTDSelection then
        local g, d = WG.RTDSelection()
        if player.team == s.architect then slot = d else group = g end
    end
    labels = {}
    gl.PushMatrix()
    gl.Translate(centerX - 500 * scale, ground, centerZ - 250 * scale)
    gl.Scale(scale, scale, scale)
    gl.DepthTest(false)
    gl.Blending(GL.SRC_ALPHA, GL.ONE_MINUS_SRC_ALPHA)
    gl.BeginEnd(GL.QUADS, arena, group and player.groups[group].lane)
    gl.LineWidth(2)
    for i = 1, 3 do label(-39, i * 150 - 50, 0, tostring(i), cyan) end
    fort(s, slot)
    if group then preview(player, group) end
    local frame = Spring.GetGameFrame() + Spring.GetFrameTimeOffset()
    attackers(s.battle, frame)
    drawEffects(frame)
    gl.LineWidth(1)
    gl.Color(1, 1, 1, 1)
    gl.PopMatrix()
end

function widget:DrawScreen()
    if Spring.IsGUIHidden() or not WG.WR_RTD then return end
    local w, h = Spring.GetViewGeometry()
    local size = max(11, floor(min(h / 62, w / 108)))
    for _, l in ipairs(labels) do
        local pad = gl.GetTextWidth(l.text) * size / 2 + 9
        gl.Color(0.02, 0.05, 0.08, 0.92)
        gl.Rect(l.x - pad, l.y - size * 0.78, l.x + pad, l.y + size * 0.78)
        color(l.rgb)
        gl.Text(l.text, l.x, l.y - size * 0.32, size, "co")
    end
    gl.Color(1, 1, 1, 1)
end
