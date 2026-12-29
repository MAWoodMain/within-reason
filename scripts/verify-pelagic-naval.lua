-- npm run verify:factions -- --pelagic-naval --seed=41
-- Supreme Isthmus v2.1. Four independent bays, one pair of homogeneous
-- formations per bay. Keep each mirrored pair in the same position.
function gadget:GetInfo()
    return { name = "Pelagic sea trials", layer = 500, enabled = true }
end

local fps = Game.gameSpeed
local deadline = 2400 * fps
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setmaxspeed 80", "setminspeed 80") end
        if frame >= deadline or Spring.GetGameRulesParam("wr_pelagic_naval_done") then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

local function log(format, ...)
    Spring.Echo("WR_FACTIONS " .. string.format(format, ...))
end

-- Name, frigate, destroyer, light sub, sub hunter and battleship.
local opponents = {
    {"Armada", "armpship", "armroy", "armsub", "armsubk", "armbats"},
    {"Cortex", "corpship", "corroy", "corsub", "corshark", "corbats"},
    {"Legion", "legnavyfrigate", "legnavydestro", "legnavysub", "leganavybattlesub", "leganavybattleship"},
    {"Dust", "zzz_column_sea_jackal", "zzz_column_sea_dredger", "zzz_column_sea_needle",
        "zzz_column_sea_stingray", "zzz_column_sea_fortress"},
    {"Order", "zzz_votive_cutter", "zzz_votive_abbot", "zzz_votive_diver", "zzz_votive_knell", "zzz_votive_cathedral"},
}
local roles = {
    {name = "mudskipper", budget = 1800, near = 330, far = 710},
    {name = "mudskipper", budget = 2000, near = 330, far = 710},
    {name = "angler", budget = 2600, near = 330, far = 710},
    {name = "hammerhead", budget = 4200, near = 330, far = 710},
    {name = "dreadnought", budget = 10000, near = 630, far = 880, broadside = true},
}
local bays = {{4800,1400}, {4560,4000}, {7488,10888}, {7728,8288}}
local trials, members, misses = {}, {}, 0

-- Prefer even spending, with a mild penalty for deviating from the target
-- fleet size. Use the prices after BAR has processed both commanders' packs.
local function pair(role, rival)
    local pelagic = "zzz_pelagic_" .. role.name
    local a, b = assert(UnitDefNames[pelagic], pelagic), assert(UnitDefNames[rival], rival)
    local best, n, m = math.huge
    local limit = role.broadside and 7 or 12
    for i = 2, limit do
        for j = 2, limit do
            local x, y = a.metalCost * i, b.metalCost * j
            local mismatch = math.abs(x - y) / math.min(x, y)
            local score = mismatch + .04 * math.abs((x + y) / (2 * role.budget) - 1)
            if mismatch <= .06 and score < best then best, n, m = score, i, j end
        end
    end
    assert(n, "cannot match costs " .. pelagic .. " vs " .. rival)
    return {name = pelagic, count = n}, {name = rival, count = m}
end

local function plan()
    local function add(role, opponent, rival)
        local a, b = pair(role, rival)
        local bay = bays[#trials % #bays + 1]
        trials[#trials+1] = {
            role = role, opponent = opponent, a = a, b = b, x = bay[1], z = bay[2], sum = 0,
            width = (math.max(a.count, b.count) - 1) * (role.broadside and 164 or 76),
        }
    end
    -- Check torpedoes can engage the skimming hull in a mirror and when
    -- approached from beneath. A hover path class can exclude such targets.
    add(roles[1], "Mirror", "zzz_pelagic_mudskipper")
    for _, enemy in ipairs(opponents) do add(roles[1], enemy[1], enemy[4]) end
    for k, role in ipairs(roles) do
        for _, enemy in ipairs(opponents) do add(role, enemy[1], enemy[k+1]) end
    end
end

local function deploy(t, side, team, dir)
    local def = UnitDefNames[side.name]
    local x = t.x - dir * t.range / 2
    side.ids, side.first, side.weapon = {}, nil, "-"
    side.metal = def.metalCost * side.count
    local facing = dir == 1 and 1 or 3
    if t.role.broadside then facing = dir == 1 and 0 or 2 end
    for i = 1, side.count do
        local z = t.z + ((i-1) / (side.count-1) - .5) * t.width
        local h = Spring.GetGroundHeight(x, z)
        assert(h < -50, "shallow berth " .. side.name)
        local y = side.name == "zzz_pelagic_hammerhead" and h or 0
        local id = assert(Spring.CreateUnit(def.id, x, y, z, facing, team), side.name)
        Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {0}, {})
        Spring.GiveOrderToUnit(id, CMD.MOVE_STATE, {0}, {})
        -- Simulate a spotter for long range artillery ships only.
        if t.role.broadside then
            local sight = {los = true, radar = true}
            Spring.SetUnitLosState(id, 1-team, sight)
            Spring.SetUnitLosMask(id, 1-team, sight)
        end
        members[id] = {trial = t, side = side, x = t.x + dir * t.range / 2, z = z}
        side.ids[i] = id
    end
end

local attack, interference
function gadget:UnitDamaged(id, _, _, damage, paralyzer, weapon, _, attacker)
    local a, b = members[attacker], members[id]
    if not a or not b or paralyzer or damage <= 0 or not weapon or weapon < 0 then return end
    if a.trial ~= b.trial then interference = a.side.name .. " hit " .. b.side.name end
    if a.side ~= b.side and not a.side.first then
        a.side.first = (Spring.GetGameFrame() - attack) / fps
        a.side.weapon = WeaponDefs[weapon].name
    end
end

local function value(side)
    local total = 0
    for _, id in ipairs(side.ids) do
        local hp, max = Spring.GetUnitHealth(id)
        if hp and hp > 0 then total = total + math.min(1, hp / max) end
    end
    return total / side.count
end

local function advance(t, elapsed)
    for _, side in ipairs({t.a, t.b}) do
        for _, id in ipairs(side.ids) do
            if Spring.GetUnitHealth(id) then
                if elapsed == 0 then
                    if side.name:find("^zzz_pelagic_") then
                        assert(Spring.GetUnitRulesParam(id, "pelagic_wet") == 1, "dry hull " .. side.name)
                    end
                    Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {2}, {})
                end
                if elapsed == (t.role.broadside and 18 or 0) then
                    local ship = members[id]
                    Spring.GiveOrderToUnit(id, CMD.FIGHT, {ship.x, 0, ship.z}, {})
                end
            end
        end
    end
end

local function finish(t, elapsed, a, b)
    log("sea %s %dx%s(%dm) vs %dx%s(%dm) range=%d dir=%d t=%.1f first=%.2f/%.2f retained=%.3f/%.3f delta=%+.1f weapons=%s/%s",
        t.opponent, t.a.count, t.a.name, t.a.metal, t.b.count, t.b.name, t.b.metal,
        t.range, t.dir, elapsed, t.a.first or -1, t.b.first or -1, a, b, 100 * (a-b), t.a.weapon, t.b.weapon)
    if t.a.first or t.b.first then
        t.sum = t.sum + 100 * (a-b)
    else
        misses = misses + 1
    end
    for _, side in ipairs({t.a, t.b}) do
        for _, id in ipairs(side.ids) do
            members[id] = nil
            if Spring.GetUnitHealth(id) then Spring.DestroyUnit(id, false, true) end
        end
    end
    t.done = true
end

local start, wave, batch = 5 * fps, 0, {}
local function tick(frame)
    if frame >= deadline - fps then error("timeout") end
    assert(not interference, interference)
    if frame < start then return end
    if frame == start then
        if wave == 0 then plan() end
        local first = math.floor(wave / 4) * #bays + 1
        if first > #trials then
            assert(misses == 0, "encounters without contact: " .. misses)
            for _, t in ipairs(trials) do
                log("naval mean %s %s vs %s delta=%+.1fpp", t.opponent, t.role.name, t.b.name, t.sum / 4)
            end
            return true
        end
        attack = frame + 3 * fps
        batch = {}
        for i = first, math.min(#trials, first + #bays - 1) do
            local t = trials[i]
            batch[#batch+1] = t
            t.done, t.finish = false, nil
            t.range = wave % 4 < 2 and t.role.near or t.role.far
            t.dir = wave % 2 == 0 and 1 or -1
            for _, id in ipairs(Spring.GetFeaturesInCylinder(t.x, t.z, 1000)) do Spring.DestroyFeature(id) end
            if t.dir == 1 then
                deploy(t, t.a, 0, t.dir)
                deploy(t, t.b, 1, -t.dir)
            else
                deploy(t, t.b, 1, -t.dir)
                deploy(t, t.a, 0, t.dir)
            end
        end
        wave = wave + 1
    end
    if frame < attack then return end
    local elapsed, done = (frame - attack) / fps, true
    for _, t in ipairs(batch) do
        if not t.done then
            if elapsed == 0 or elapsed == 18 then advance(t, elapsed) end
            local a, b = value(t.a), value(t.b)
            if not t.finish and (a == 0 or b == 0) then t.finish = elapsed + 4 end
            if elapsed >= (t.finish or 60) or elapsed >= 60 then finish(t, elapsed, a, b) else done = false end
        end
    end
    if done then start = frame + 9 * fps end
end

function gadget:GameFrame(frame)
    if frame % 5 ~= 0 then return end
    local ok, done = pcall(tick, frame)
    if not ok or done then
        if ok then log("PASS pelagic-naval %d trials", #trials * 4)
        else log("FAIL pelagic-naval %s", tostring(done)) end
        Spring.SetGameRulesParam("wr_pelagic_naval_done", 1)
        gadgetHandler:RemoveGadget(self)
    end
end
