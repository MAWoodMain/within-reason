-- Synced helper for the five-faction opening observer. Replay production
-- snapshots on fresh units without moving the actual armies out of their bases.
local fps = Game.gameSpeed
local period = 80 * fps
local snapshots, lanes, members, terrain = {}, {}, {}, {}
local completed, interference = 0, nil

local function capture(side, seconds, metal, tanks)
    assert(metal == side.scout.metalCost + tanks * side.tank.metalCost,
        side.name .. " expected one completed scout at " .. seconds)
    snapshots[seconds] = snapshots[seconds] or {}
    snapshots[seconds][side.name] = {side = side, metal = metal, tanks = tanks}
end

local function deploy(lane, snapshot, dir)
    local side = snapshot.side
    local group = {units = {}, snapshot = snapshot}
    -- Scouts lead by 80 elmos. Tanks advance in a single line behind them.
    for i = 0, snapshot.tanks do
        local def = i == 0 and side.scout or side.tank
        local x = lane.x - dir * (i == 0 and 400 or 480)
        local z = lane.z + (i == 0 and 0 or (i - (snapshot.tanks+1)/2)*72)
        local id = assert(Spring.CreateUnit(def.id, x, Spring.GetGroundHeight(x,z),
            z, dir == 1 and 1 or 3, side.team), "spawn "..def.name)
        members[id] = lane
        group.units[#group.units+1] = {id = id, cost = def.metalCost}
        local goal = lane.x + dir * (i == 0 and 560 or 480)
        Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {2}, {})
        Spring.GiveOrderToUnit(id, CMD.FIGHT, {goal, Spring.GetGroundHeight(goal,z), z}, {})
    end
    return group
end

local function setup(seconds)
    local forces = assert(snapshots[seconds], "missing snapshot "..seconds)
    for row, name in ipairs({"Order", "Armada", "Cortex", "Legion"}) do
        for _, dir in ipairs({1, -1}) do
            local lane = {x = dir == 1 and 6400 or 10368, z = 1536 + (row-1)*3072,
                seconds = seconds, name = name, dir = dir}
            -- Swap starting side and spawn order without switching owners.
            if dir == 1 then
                lane.dust = deploy(lane, forces.Dust, dir)
                lane.other = deploy(lane, forces[name], -dir)
            else
                lane.other = deploy(lane, forces[name], -dir)
                lane.dust = deploy(lane, forces.Dust, dir)
            end
            lanes[#lanes+1] = lane
        end
    end
end

local function damaged(id, _, team, amount, paralyzer, weapon, _, attacker, _, attackerTeam)
    if amount <= 0 or paralyzer or not attacker then return end
    local lane = members[id]
    if lane ~= members[attacker] then
        interference = "push outside damage "..attacker.." -> "..id
    elseif lane and attackerTeam ~= team and weapon and weapon >= 0 then
        lane.contact = true
    end
end

local function value(group)
    local metal = 0
    for _, u in ipairs(group.units) do
        local hp, max = Spring.GetUnitHealth(u.id)
        if hp and hp > 0 then metal = metal + u.cost * math.min(1, hp/max) end
    end
    return metal
end

local function score(lane, elapsed)
    local a, b = lane.dust, lane.other
    local va, vb = value(a), value(b)
    if not lane.stop and (va == 0 or vb == 0 or elapsed >= 75*fps) then
        lane.stop = elapsed
        for _, group in ipairs({a, b}) do
            for _, u in ipairs(group.units) do
                if Spring.ValidUnitID(u.id) then
                    Spring.GiveOrderToUnit(u.id, CMD.FIRE_STATE, {0}, {})
                    Spring.GiveOrderToUnit(u.id, CMD.STOP, {}, {})
                end
            end
        end
    end
    -- Resolve shells in flight before measuring HP-weighted surviving metal.
    if not lane.stop or elapsed < lane.stop + 3*fps then return end
    assert(lane.contact, "no push contact vs "..lane.name)
    local result = "timeout"
    if va == 0 then result = vb == 0 and "draw" or lane.name
    elseif vb == 0 then result = "Dust" end
    Spring.Echo(string.format(
        "WR_FACTIONS push Dust vs %s t=%ds dir=%d tanks=%d/%d metal=%d/%d leftMetal=%.1f/%.1f result=%s time=%.2fs",
        lane.name, lane.seconds, lane.dir, a.snapshot.tanks, b.snapshot.tanks,
        a.snapshot.metal, b.snapshot.metal, va, vb, result, (lane.stop-5)/fps))
    lane.done, completed = true, completed+1
end

local function tick(frame)
    assert(not interference, interference)
    local elapsed = (frame-1) % period + 1
    local wave = math.ceil(frame / period)
    if frame == 5 then
        for _, id in ipairs(Spring.GetAllFeatures()) do terrain[id] = true end
    end
    if elapsed == 5 then setup(60 + 60*wave) end
    for _, lane in ipairs(lanes) do
        if not lane.done then score(lane, elapsed) end
    end
    if elapsed ~= period then return end
    assert(completed == 8*wave, "missing push battles")
    for _, lane in ipairs(lanes) do
        for _, group in ipairs({lane.dust, lane.other}) do
            for _, u in ipairs(group.units) do
                if Spring.ValidUnitID(u.id) then Spring.DestroyUnit(u.id, false, true) end
            end
        end
    end
    -- Clear wrecks east of the opening bases, preserving original map features.
    for _, id in ipairs(Spring.GetAllFeatures()) do
        if not terrain[id] and Spring.GetFeaturePosition(id) > 5000 then Spring.DestroyFeature(id) end
    end
    lanes, members = {}, {}
    return completed == 32
end

return {capture = capture, tick = tick, damaged = damaged}
