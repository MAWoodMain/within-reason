function widget:GetInfo()
    return {
        name = "Last Toll objectives", desc = "Shared orders, mission actions and battlefield markers",
        author = "Within Reason", license = "GNU GPL, v2 or later", layer = -9, enabled = true,
    }
end

local ink = {0.048, 0.086, 0.095, 0.96}
local slate = {0.095, 0.158, 0.165, 0.98}
local hover = {0.18, 0.28, 0.27, 1}
local brass = {1, 0.82, 0.46, 1}
local paper = {0.97, 0.95, 0.89, 1}
local muted = {0.74, 0.81, 0.78, 1}
local mint = {0.52, 0.9, 0.82, 1}
local coral = {1, 0.58, 0.46, 1}
local tick = {0.58, 0.78, 0.72, 0.82}

local function rule(key)
    return Spring.GetGameRulesParam("lt_" .. key)
end

local function commander()
    if Spring.GetSpectatingState() or Spring.IsReplay() then return false end
    local _, _, dead, _, _, ally = Spring.GetTeamInfo(Spring.GetMyTeamID(), false)
    return not dead and ally == 0
end

local function shape(x, y, r, vertices)
    for i = 1, #vertices, 2 do
        gl.Vertex(x + r * vertices[i], y + r * vertices[i+1])
    end
end

local diamond = {0, 1, 1, 0, 0, -1, -1, 0}
local square = {-1, 1, 1, 1, 1, -1, -1, -1}
local check = {-0.62, 0.06, -0.18, -0.38, 0.62, 0.46}
local plug = {-0.34, 0.66, -0.34, 0.16, 0.34, 0.16, 0.34, 0.66,
    -0.44, 0.16, -0.44, -0.14, -0.44, -0.14, 0, -0.38,
    0.44, 0.16, 0.44, -0.14, 0.44, -0.14, 0, -0.38, 0, -0.38, 0, -0.72}
local circle = {}
for i = 0, 19 do
    local angle = i * math.pi / 10
    circle[#circle+1] = math.cos(angle)
    circle[#circle+1] = math.sin(angle)
end

-- Same silhouettes on the panel, above the formation and on the minimap.
local function symbol(kind, x, y, r, stage)
    local vehicle, done = kind == "vehicle", kind == "done"
    local outline = vehicle and square or done and circle or diamond
    gl.Color(ink)
    gl.BeginEnd(GL.TRIANGLE_FAN, shape, x, y, r + 2, outline)
    gl.Color(vehicle and mint or done and tick or brass)
    gl.LineWidth(2)
    gl.BeginEnd(GL.LINE_LOOP, shape, x, y, r, outline)
    if done or vehicle then
        gl.BeginEnd(done and GL.LINE_STRIP or GL.LINES, shape, x, y, r, done and check or plug)
    else
        gl.Text(tostring(stage), x, y - 0.36 * r, r, "c")
    end
    gl.LineWidth(1)
end

local function arrow(x, y, dx, dy, radius, color)
    local length = math.max(1, math.sqrt(dx * dx + dy * dy))
    dx, dy = dx * radius / length, dy * radius / length
    gl.Color(color)
    gl.BeginEnd(GL.TRIANGLES, function()
        gl.Vertex(x + dx, y + dy)
        gl.Vertex(x - dx - dy, y - dy + dx)
        gl.Vertex(x - dx + dy, y - dy - dx)
    end)
end

local width = 350
local left, top, scale, vsx, vsy, height
local dragging, compact = false, false

local function position(x, y)
    left = math.floor(math.max(0, math.min(x, vsx - width * scale)))
    top = math.floor(math.min(vsy, math.max(y, height * scale)))
end

function widget:ViewResize()
    vsx, vsy = Spring.GetViewGeometry()
    scale = math.min(0.28 * vsx / width, vsy / 600,
        math.max(0.85, vsy / 880 * Spring.GetConfigFloat("ui_scale", 1)))
    height = 0
    dragging = false
    -- Clear BAR's top bar and the F9 bug reporter.
    position(vsx - (width + 12) * scale, vsy - math.min(155, math.max(83, vsy * 0.15)))
end

function widget:Initialize()
    self:ViewResize()
end

local function box(x, y, w, h, color)
    gl.Color(color)
    gl.Rect(left + x * scale, top - (y + h) * scale, left + (x + w) * scale, top - y * scale)
end

local function text(label, x, y, size, color, maxWidth, align)
    if maxWidth then size = math.min(size, maxWidth / math.max(1, gl.GetTextWidth(label))) end
    gl.Color(color)
    gl.Text(label, left + x * scale, top - y * scale, size * scale, align or "")
end

local layouts = VFS.Include("luarules/configs/zzz_lt_layouts.lua")
local story = VFS.Include("luarules/configs/zzz_lt_story.lua")

-- Past-tense labels are reconstructed even when a player joins a later
-- stage. Help is deliberately local. Looking at the log or moving a camera
-- must never reset the other player's hint or steal their selected site.
local completed = {
    {"Repair Forty-One", "Light both yards"},
    {"Prepare the train and scout a bridge", "Dispatch Turnspit"},
    {"Secure both pads", "Connect both cables"},
    {"Blind the Needle Eye", "Build the Harbor"},
    {"Break both jammers", "Silence the hammers"},
    {"Open a flight path", "Restore the school"},
    {"Expand the works", "Secure the archive"},
    {"Prepare the levee", "Lock the tracks"},
    {"Relieve both watches", "Load the last watch"},
}
local help = {
    {"Build on a metal spot. A High Cantor or a Deacon can repair the suit.",
     "Place each Solar Shrine inside its ring. Train a Deacon at the Chapel for the far yard.",
     "Leave troops by the lift. Clear hostile ground units to resume the hold."},
    {"Use Locate to cycle through unfinished tasks. Either commander can help.",
     "Build a Scribe with a Tinker and remove enemy troops from your chosen crossing.",
     "Clear enemy ground units and buildings from the marked signal to get the train moving."},
    {"Keep ground troops by a pad and finish a Solar Shrine inside the ring.",
     "A Deacon builds the Vault. Bring the cable drum into the remaining ring.",
     "Repair the starter to half health and clear the northern approach."},
    {"Build a Dock in deep water. Plumb can wait over the cable while escorts draw fire.",
     "Send the Arsenal's Ferryman across the seabed or a Warden from the Dock.",
     "Fly a Mote forward so the Cathedral can see the coast guns."},
    {"Train a Deacon at a Chapel to raise a Forge. Use your Mantle against plasma.",
     "Use a Deacon to build a Vigil. Reach the pit and check both cutoffs.",
     "Keep the rig at the well and clear any enemy in the pit."},
    {"Take the ground path up a shoulder to clear flak before flying in.",
     "Fly an Acolyte from the Spire to repair the school and build a Belfry.",
     "Keep Swifts along the flight path and clear the runway for the next class."},
    {"A Prelate from the Forge can build a Deep Tithe on a metal spot and a reactor.",
     "Spot the guns for a Carillon. Move ground troops in when the terrace is safe.",
     "Keep a reserve at the rail exit. Clear the ring to resume transmission."},
    {"A Prelate builds the Basilica. Secure a fork with ground troops.",
     "Arm a fork and break the marked tug. Pour when the dredger reaches the spill.",
     "Focus fire on the exposed winches before the hull. Move out of cutter range."},
    {"Use a Deacon for each Scribe. Leave defenders inside the loading ring.",
     "Keep the north yard clear. Cover the car while it takes on the last shift.",
     "Follow the lit road, remove the blockade and open the gate."},
}

local function visible()
    return rule("phase") == 2 and story[rule("mission")] and not Spring.IsGUIHidden()
        and not (WG.topbar and WG.topbar.showingQuit and WG.topbar.showingQuit())
end

local function lines(label, size, limit)
    local result, current = {}, ""
    for word in label:gmatch("%S+") do
        local candidate = current == "" and word or current .. " " .. word
        if current ~= "" and gl.GetTextWidth(candidate) * size > limit then
            result[#result+1], current = current, word
        else
            current = candidate
        end
    end
    if current ~= "" then result[#result+1] = current end
    return result
end

-- A frame can draw the minimap before the terrain. Keep one shared set of
-- positions, including the moving vehicle, for all three views.
local snapshot, lastChange, selection, located, ping
local function state()
    local frame, revision = Spring.GetGameFrame(), rule("revision")
    if snapshot and frame == snapshot.frame and revision == snapshot.revision then return snapshot end
    local mission, stage = rule("mission"), rule("stage")
    local model = {
        frame = frame, revision = revision, stage = stage, mission = mission,
        order = rule("order") or "", hint = rule("hint") or "", progress = rule("progress") or "",
        requiredUnit = rule("requiredUnit"),
        markers = {}, choices = {}, raids = {}, actions = {rule("action") or "", rule("action2") or ""},
    }
    for i = 1, rule("count") or 0 do
        local x, z, kind = rule("x" .. i), rule("z" .. i), rule("kind" .. i)
        if x and z and kind then
            local marker = {
                x = x, z = z, kind = kind, id = i, label = rule("label" .. i) or "",
                radius = rule("radius" .. i) or 0,
            }
            model.markers[i] = marker
            if kind ~= "done" then model.choices[#model.choices+1] = marker end
        end
    end
    for i = 1, 2 do
        local key = "raid" .. i
        local seconds = math.ceil(((rule(key) or 0) - frame) / Game.gameSpeed)
        if seconds > 0 then
            local start = layouts[mission][key]
            local x, z = rule(key .. "_x") or start[1], rule(key .. "_z") or start[2]
            local side = (z < Game.mapSizeZ / 2 and "N" or "S") .. (x < Game.mapSizeX / 2 and "W" or "E")
            model.raids[#model.raids+1] = {
                x = x, z = z, label = side .. " raid in " .. seconds .. "s", kind = "danger",
            }
        end
    end
    -- A construction site can disappear, or a lane can finish, without an
    -- action changing. Don't leave Locate pointing at the old array index.
    local function changed(id)
        if not id then return false end
        local old, new = snapshot.markers[id], model.markers[id]
        return not old or not new or old.kind ~= new.kind
            or (old.kind == "target" and (old.x ~= new.x or old.z ~= new.z))
    end
    if not snapshot or stage ~= snapshot.stage or frame < snapshot.frame or revision ~= snapshot.revision then
        selection, located, ping = nil, nil, nil
    else
        if changed(selection) then selection, located = nil, nil end
        if ping and changed(ping.id) then ping = nil end
    end
    if not snapshot or stage ~= snapshot.stage or frame < snapshot.frame
        or model.progress ~= snapshot.progress or model.order ~= snapshot.order then
        lastChange = frame
    end
    if not selection then
        for _, m in ipairs(model.choices) do
            if m.kind == "target" then selection = m.id break end
        end
        if not selection and model.choices[1] then selection = model.choices[1].id end
    end
    snapshot = model
    return model
end

-- Only share an index into this exact objective set, never arbitrary message
-- text or coordinates. Pings are transient, ally-only and do not move cameras.
local sentPing = -math.huge
function widget:RecvLuaMsg(message, player)
    local revision, index = message:match("^lt:ping:(%d+):(%d+)$")
    if not revision or not visible() then return end
    local _, active, spec, _, ally = Spring.GetPlayerInfo(player, false)
    if not active or spec or ally ~= 0 then return end
    local model = state()
    local m = model.markers[tonumber(index)]
    if tonumber(revision) == model.revision and m and m.kind ~= "done" then
        ping = {id = m.id, untilFrame = model.frame + 5 * Game.gameSpeed}
    end
end

local function pinged(m, frame)
    return ping and ping.id == m.id and frame < ping.untilFrame
end

local function ground(m)
    return math.max(0, Spring.GetGroundHeight(m.x, m.z))
end

local function focus(m)
    Spring.SetCameraTarget(m.x, ground(m), m.z, 0.4)
end

local buttons, drawn
local function hit(x, y)
    if not drawn or not visible() then return end
    x, y = (x - left) / scale, (top - y) / scale
    if x < 0 or x >= width or y < 0 or y >= height then return end
    for _, b in ipairs(buttons) do
        if x >= b.x and x < b.x+b.w and y >= b.y and y < b.y+b.h then return b end
    end
    if y < 36 then return {key = "drag", tip = "Drag to reposition orders."} end
    return {key = "panel", tip = drawn.hint}
end

function widget:IsAbove(x, y)
    return hit(x, y) ~= nil
end

function widget:GetTooltip(x, y)
    local b = hit(x, y)
    return b and b.tip or ""
end

function widget:MousePress(x, y, button)
    local b = hit(x, y)
    if not b then return false end
    if button ~= 1 then return true end
    -- A partner may advance the mission between render and click. Never
    -- reinterpret the old button as a new order or the next camera target.
    if b.key == "drag" then
        dragging = true
    elseif b.key == "toggle" then
        compact = not compact
    elseif b.key == "log" then
        if WG.ltCinema then WG.ltCinema.toggleLog() end
    elseif drawn.revision == rule("revision") and drawn.stage == rule("stage") then
        if b.key == "act" and commander() then
            Spring.SendLuaRulesMsg(string.format("lt:act:%d:%d", drawn.revision, b.id))
        elseif b.key == "site" then
            selection, located = b.id, nil
        elseif b.key == "locate" and drawn.markers[selection] then
            if located == selection then
                for i, m in ipairs(drawn.choices) do
                    if m.id == selection then selection = drawn.choices[i % #drawn.choices + 1].id break end
                end
            end
            located = selection
            focus(drawn.markers[selection])
        elseif b.key == "ping" and drawn.markers[selection] and commander() and drawn.frame - sentPing >= Game.gameSpeed then
            sentPing = drawn.frame
            Spring.SendLuaUIMsg(string.format("lt:ping:%d:%d", drawn.revision, selection), "allies")
        elseif b.key == "raid" then
            focus(drawn.raids[b.id])
        end
    end
    return true
end

function widget:MouseMove(_, _, dx, dy)
    if dragging then position(left + dx, top + dy) end
end

function widget:MouseRelease()
    dragging = false
end

local function button(key, id, x, y, w, h, label, tip, color, active)
    local b = {key=key, id=id, x=x, y=y, w=w, h=h, tip=tip}
    buttons[#buttons+1] = b
    local mx, my = Spring.GetMouseState()
    box(x, y, w, h, (active or hit(mx, my) == b) and hover or slate)
    if active or key == "act" then box(x, y+h-2, w, 2, color) end
    if label then text(label, x+w/2, y+h/2+5, 15, color, w-10, "c") end
end

-- Match the builder's menu. This is a reference image, never a build command.
local function arsenalPreview(unit, y, size)
    local def = UnitDefNames and UnitDefNames[unit]
    if not (def and def.id and gl.Texture and gl.TexRect) then return end
    local x = width - 14 - size
    gl.Color(1, 1, 1, 1)
    if gl.Texture("#" .. def.id) then
        gl.TexRect(left+x*scale, top-(y+size)*scale, left+(x+size)*scale, top-y*scale)
        gl.Texture(false)
    end
end

local function panel(model)
    local mission, stage = model.mission, model.stage
    local arsenal = mission == 2 and stage == 1 and model.requiredUnit == "zzz_votive_arsenal"
    local iconSize = compact and 23 or 48
    local orderWidth = width-64 - (arsenal and (iconSize+8) or 0)
    local order = lines(model.order, 19, orderWidth)
    local subtitleHeight = arsenal and not compact and 30 or 0
    local orderHeight = #order*23 + subtitleHeight
    local canAct = commander()
    local action = canAct and model.actions[1] ~= ""
    -- Never hide a consequence behind a collapsed panel with a live button.
    local hint = (not compact or action) and lines(model.hint, 16, width-30) or {}
    local stuck = model.frame - lastChange >= 45 * Game.gameSpeed
    local extra = not compact and stuck and lines(help[mission][stage], 15, width-30) or {}
    local completedRows = compact and 0 or stage-1
    local siteRows = compact and 0 or math.ceil(#model.choices / 2)
    height = 43 + completedRows*22 + orderHeight + #hint*20 + #extra*19 + 44 +
        siteRows*31 + (action and 38 or 0) + #model.raids*32
    position(left, top)
    buttons, drawn = {}, model

    box(0, 0, width, height, ink)
    box(0, 0, width, 35, slate)
    box(0, 0, 4, 35, brass)
    text(string.format("%02d   %s", mission, story[mission].title), 12, 24, 18, paper, 188)
    text(stage .. "/3", 228, 23, 16, brass, 38, "c")
    if WG.ltCinema then
        button("log", nil, 251, 3, 57, 29, "Log", "Open or close the dialogue log.", mint, WG.ltCinema.logOpen())
    end
    button("toggle", nil, 312, 3, 35, 29, compact and "+" or "-", "Expand or collapse orders.", paper)
    local y = 43
    for i = 1, completedRows do
        symbol("done", left+22*scale, top-(y+9)*scale, 8*scale)
        text(completed[mission][i], 42, y+14, 15, muted)
        y = y+22
    end
    symbol("target", left+29*scale, top-(y+13)*scale, 15*scale, stage)
    if arsenal then
        arsenalPreview(model.requiredUnit, y, iconSize)
        buttons[#buttons+1] = {
            key = "panel", x = 0, y = y, w = width, h = orderHeight,
            tip = "Required vehicle factory. Choose the Arsenal to produce Tinkers and Pilgrim tanks. The Chapel trains infantry.",
        }
    end
    for _, line in ipairs(order) do
        text(line, 50, y+18, 19, brass, orderWidth)
        y = y+23
    end
    if subtitleHeight > 0 then
        text("Required vehicle factory", 50, y+17, 16, paper, orderWidth)
        y = y+subtitleHeight
    end
    for _, line in ipairs(hint) do
        text(line, 15, y+16, 16, muted, width-30)
        y = y+20
    end
    for _, line in ipairs(extra) do
        text(line, 15, y+15, 15, mint, width-30)
        y = y+19
    end
    y = y+5
    if model.markers[selection] then
        text(model.progress, 15, y+21, 17, paper, canAct and 169 or 228)
        button("locate", nil, 193, y, canAct and 81 or 145, 30, "Locate",
            "Center your camera. Click again for the next active site.", brass)
        if canAct then
            button("ping", nil, 279, y, 59, 30, "Ping", "Highlight the selected site for your partner.", mint)
        end
    else
        text(model.progress, 15, y+21, 17, paper, width-30)
    end
    y = y+34
    if siteRows > 0 then
        for i, m in ipairs(model.choices) do
            local x = 12 + (i-1)%2 * 165
            local row = y + math.floor((i-1)/2) * 31
            local color = m.kind == "vehicle" and mint or m.kind == "danger" and coral or brass
            button("site", m.id, x, row, 161, 27, nil, "Highlight " .. m.label, color, m.id == selection)
            if m.kind == "danger" then
                arrow(left+(x+16)*scale, top-(row+14)*scale, 1, 0, 8*scale, coral)
            else
                symbol(m.kind, left+(x+16)*scale, top-(row+14)*scale, 9*scale, stage)
            end
            text(m.label, x+33, row+19, 15, pinged(m, model.frame) and mint or paper, 121)
        end
        y = y+siteRows*31
    end
    if action then
        local span = model.actions[2] == "" and 330 or 165
        for i, label in ipairs(model.actions) do
            if label ~= "" then
                button("act", i, 12+(i-1)*span, y, span-4, 34, label, model.hint, mint)
            end
        end
        y = y+38
    end
    for i, raid in ipairs(model.raids) do
        button("raid", i, 12, y, 326, 28, raid.label, "Locate the incoming raid.", coral)
        arrow(left+28*scale, top-(y+14)*scale, 1, 0, 7*scale, coral)
        y = y+32
    end
end

local function eachMarker(model, draw)
    for _, m in ipairs(model.markers) do draw(m) end
    for _, m in ipairs(model.raids) do draw(m) end
end

function widget:DrawWorldPreUnit()
    if not visible() then return end
    local model = state()
    eachMarker(model, function(m)
        if m.kind == "done" then return end
        local danger = m.kind == "danger"
        local r = m.radius or 90
        local y = ground(m)
        gl.LineWidth(m.id == selection and 3 or 2)
        if r > 0 then
            gl.Color(danger and coral or m.kind == "vehicle" and mint or brass)
            gl.DrawGroundCircle(m.x, y, m.z, r, 48)
        end
        if pinged(m, model.frame) or danger then
            gl.Color(danger and coral or mint)
            gl.DrawGroundCircle(m.x, y, m.z, r + 100 * (model.frame % Game.gameSpeed) / Game.gameSpeed, 48)
        end
    end)
    gl.LineWidth(1)
    gl.Color(1, 1, 1, 1)
end

local function terrainLabels(model)
    local occupied = {}
    local mapX, mapY, mapW, mapH, minimized, maximized
    if Spring.GetMiniMapGeometry then
        mapX, mapY, mapW, mapH, minimized, maximized = Spring.GetMiniMapGeometry()
    end
    if maximized then return end
    -- BAR can minimize the engine map and paint its own upper-left square.
    local mapCorner = math.min(vsy*0.33, vsx*0.23)
    local cx, cy, cw, ch
    if WG.ltCinema and WG.ltCinema.bounds then cx, cy, cw, ch = WG.ltCinema.bounds() end
    eachMarker(model, function(m)
        local x, y, depth = Spring.WorldToScreenCoords(m.x, ground(m)+30, m.z)
        if not x then return end
        local danger, selected = m.kind == "danger", m.id and m.id == selection
        local marked = pinged(m, model.frame)
        local color = danger and coral or m.kind == "vehicle" and mint or brass
        local r = (selected and 19 or 15) * scale
        local label = (marked and "PING  " or "") .. m.label
        local size = math.min(16, 172 / math.max(1, gl.GetTextWidth(label))) * scale
        local half = gl.GetTextWidth(label)*size/2 + 7*scale
        local dx, dy = x - vsx/2, y - vsy/2
        local behind = depth and depth > 1
        local offscreen = behind or x < r or x > vsx-r or y < r or y > vsy-r
        if offscreen then
            if not (selected or marked or danger) then return end
            if behind then dx, dy = -dx, -dy end
            local ratio = math.max(math.abs(dx)/(0.46*vsx), math.abs(dy)/(0.34*vsy), 0.001)
            x, y = vsx/2 + dx/ratio, vsy/2 + dy/ratio
        end
        -- Reserve space for both icon and caption. Flip the whole marker
        -- below the site if the top bar, map or orders would cover it.
        local function overlaps(bx, by, w, h)
            return x+half >= bx and x-half <= bx+w and y+80*scale >= by and y-80*scale <= by+h
        end
        local ceiling = vsy - 45*scale
        if overlaps(0, vsy-mapCorner, mapCorner, mapCorner) then
            ceiling = math.min(ceiling, vsy-mapCorner-6*scale)
        end
        if overlaps(left, top-height*scale, width*scale, height*scale) then
            ceiling = math.min(ceiling, top-height*scale-6*scale)
        end
        if mapX and not minimized then
            -- BAR docks its minimap against the upper edge. Its geometry
            -- can be relative to the opposite corner from DrawScreen.
            local edge = math.max(mapY, vsy-mapY-mapH)
            if overlaps(mapX, edge, mapW, mapH) then ceiling = math.min(ceiling, edge-6*scale) end
        end
        if cx and overlaps(cx, cy, cw, ch) then
            -- Keep the pointer over the site when there is room above
            -- the card. Otherwise put the caption alongside the inset.
            local gap = 7*scale
            if x-half < cx then x = cx-half-gap
            elseif x+half > cx+cw then x = cx+cw+half+gap
            else ceiling = math.min(ceiling, cy-gap) end
        end
        local below = y+80*scale > ceiling
        local side = below and -1 or 1
        if offscreen then
            y = math.max(r, math.min(ceiling-r, y))
            arrow(x, y, dx, dy, r, color)
        else
            y = math.max(r, math.min(ceiling-r, y+side*32*scale))
            if danger then
                arrow(x, y, vsx/2-x, vsy/2-y, r, coral)
            else
                symbol(m.kind, x, y, r, model.stage)
            end
        end
        if m.kind == "done" then return end
        y = y + side * (r + 13*scale)
        x = math.max(half, math.min(vsx-half, x))
        for _, area in ipairs(occupied) do
            if math.abs(x-area.x) < half+area.half and math.abs(y-area.y) < 24*scale then
                y = area.y + side*25*scale
            end
        end
        y = math.max(12*scale, math.min(vsy-12*scale, y))
        occupied[#occupied+1] = {x=x, y=y, half=half}
        gl.Color(ink)
        gl.Rect(x-half, y-11*scale, x+half, y+12*scale)
        gl.Color(marked and mint or color)
        gl.Text(label, x, y-5*scale, size, "c")
    end)
end

function widget:DrawScreen()
    if not visible() then drawn, dragging = nil, false return end
    local model = state()
    terrainLabels(model)
    panel(model)
    gl.Color(1, 1, 1, 1)
end

function widget:DrawInMiniMap(w, h)
    if not visible() or w <= 0 or h <= 0 then return end
    local model = state()
    local angle = Spring.GetMiniMapRotation and Spring.GetMiniMapRotation() or 0
    local turns = math.floor(angle * 2 / math.pi + 0.5) % 4
    eachMarker(model, function(m)
        local u, v = m.x / Game.mapSizeX, 1 - m.z / Game.mapSizeZ
        for _ = 1, turns do u, v = 1-v, u end
        local r = math.max(7, math.min(12, math.min(w, h)*0.04))
        local x, y = math.max(r, math.min(w-r, u*w)), math.max(r, math.min(h-r, v*h))
        if m.kind == "danger" then
            arrow(x, y, w/2-x, h/2-y, r+2, ink)
            arrow(x, y, w/2-x, h/2-y, r, coral)
        else
            symbol(m.kind, x, y, m.kind == "done" and r*0.75 or r, model.stage)
        end
        if pinged(m, model.frame) or m.id == selection then
            gl.Color(pinged(m, model.frame) and mint or brass)
            gl.BeginEnd(GL.LINE_LOOP, shape, x, y, r+2+5*(model.frame%30)/30, circle)
        end
    end)
    gl.Color(1, 1, 1, 1)
end
