-- npm run verify:factions -- --pelagic-coast --seed=41
-- Shore crossings on the central spit of Supreme Isthmus v2.1.
function gadget:GetInfo()
    return {name = "Pelagic beach assaults", layer = 500, enabled = true}
end

local fps = Game.gameSpeed
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setmaxspeed 80", "setminspeed 80") end
        if frame > 1600 * fps or Spring.GetGameRulesParam("wr_beach_done") then Spring.SendCommands("quitforce") end
    end
    return
end

-- The same near-equal-metal armor lines as the dry ground trials.
local attackers = {"Pelagic", "zzz_pelagic_mudskipper", 11}
local defenders = {
    {"Armada", "armstump", 11},
    {"Cortex", "corraid", 10},
    {"Legion", "leggat", 8},
    {"Dust", "zzz_dust_scorpion", 13},
    {"Order", "zzz_votive_pilgrim", 10},
}
local waves = {}
for _, inland in ipairs({144, 368}) do
    for _, dir in ipairs({1, -1}) do
        for _, army in ipairs(defenders) do
            waves[#waves+1] = {army = army, dir = dir, inland = inland}
        end
    end
end

local function log(format, ...)
    Spring.Echo("WR_FACTIONS " .. string.format(format, ...))
end

local function point(dir, offset, index, count)
    -- Bend the line to the actual water's edge at each Z. Rotate the
    -- approach by 180 degrees for the eastern beach.
    local z = 6000 + (index - (count+1)/2) * 64
    if dir < 0 then z = Game.mapSizeZ - z end
    for x = 4480, 5800, 8 do
        local coast = dir > 0 and x or Game.mapSizeX - x
        if Spring.GetGroundHeight(coast, z) >= 0 then
            return coast + offset * dir, z, coast
        end
    end
    error("no beach at " .. z)
end

local members, terrain = {}, {}
local function deploy(army, team, w)
    local def = assert(UnitDefNames[army[2]], army[2])
    local line = {ids = {}, cost = def.metalCost * army[3]}
    for i = 1, army[3] do
        local x, z, coast = point(w.dir, team == 0 and -480 or w.inland, i, army[3])
        local h = Spring.GetGroundHeight(x, z)
        assert(team == 0 and h < -10 or team == 1 and h >= 0, "bad spawn " .. army[1])
        local facing = (w.dir == 1) == (team == 0) and 1 or 3
        local id = assert(Spring.CreateUnit(def.id, x, math.max(0,h), z, facing, team), army[2])
        Spring.GiveOrderToUnit(id, CMD.MOVE_STATE, {0}, {})
        Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {2}, {})
        members[id], line.ids[i] = line, id
        if team == 0 then
            assert(Spring.GetUnitRulesParam(id, "pelagic_wet") == 1, "expected torpedo boat")
            -- Drive through the surf under fire, then fight up the beach.
            local landing, goal = coast + w.dir * 88, coast + w.dir * (w.inland + 96)
            Spring.GiveOrderToUnit(id, CMD.MOVE, {landing, Spring.GetGroundHeight(landing,z), z}, {})
            Spring.GiveOrderToUnit(id, CMD.FIGHT, {goal, Spring.GetGroundHeight(goal,z), z}, {"shift"})
        end
    end
    return line
end

local wave, nextFrame, w = 0, 5 * fps
function gadget:UnitDamaged(id, _, _, damage, emp, weapon, _, attacker)
    local a, b = members[attacker], members[id]
    if not a or not b or a == b or emp or not weapon or weapon < 0 or damage <= 0 then return end
    a.hit = true
    if b == w.a and Spring.GetUnitRulesParam(id, "pelagic_wet") == 1 then w.underFire = true end
    if a == w.a and Spring.GetUnitRulesParam(attacker, "pelagic_wet") == 0 then w.dryHit = true end
end

local function remaining(line)
    local value = 0
    for _, id in ipairs(line.ids) do
        local hp, max = Spring.GetUnitHealth(id)
        if hp and hp > 0 then
            value = value + math.min(1, hp / max)
            if line == w.a and not w.landed[id] and Spring.GetUnitRulesParam(id, "pelagic_wet") == 0 then
                local x, _, z = Spring.GetUnitPosition(id)
                if Spring.GetGroundHeight(x, z) >= 0 then
                    w.landed[id], w.count = true, w.count + 1
                end
            end
        end
    end
    return value / #line.ids
end

local function tick(frame)
    if frame < nextFrame then return end
    if frame == nextFrame then
        wave = wave + 1
        w = waves[wave]
        if not w then return true end
        for _, id in ipairs(Spring.GetAllFeatures()) do
            if wave == 1 then terrain[id] = true elseif not terrain[id] then Spring.DestroyFeature(id) end
        end
        w.landed, w.count = {}, 0
        w.b = deploy(w.army, 1, w)
        w.a = deploy(attackers, 0, w)
        assert(math.abs(w.a.cost / w.b.cost - 1) <= 0.04, "armor costs drifted")
    end
    local a, b = remaining(w.a), remaining(w.b)
    local elapsed = (frame - nextFrame) / fps
    if (a == 0 or b == 0) and not w.finish then w.finish = elapsed + 3 end
    if elapsed < math.min(w.finish or 65, 65) then return end
    log("beach %s dir=%d inland=%d cost=%d/%d crossed=%d/11 wetHit=%d dryHit=%d t=%.1f retained=%.3f/%.3f delta=%+.1f",
        w.army[1], w.dir, w.inland, w.a.cost, w.b.cost, w.count, w.underFire and 1 or 0,
        w.dryHit and 1 or 0, elapsed, a, b, 100 * (a-b))
    assert(w.b.hit and w.dryHit and w.count > 0, "missing shore combat " .. w.army[1])
    for id in pairs(members) do
        if Spring.GetUnitHealth(id) then Spring.DestroyUnit(id, false, true) end
    end
    members = {}
    nextFrame = frame + 6 * fps
end

function gadget:GameFrame(frame)
    if frame % 5 ~= 0 then return end
    local ok, done = pcall(tick, frame)
    if not ok or done then
        if ok then log("PASS pelagic-coast %d assaults", #waves)
        else log("FAIL pelagic-coast %s", tostring(done)) end
        Spring.SetGameRulesParam("wr_beach_done", 1)
        gadgetHandler:RemoveGadget(self)
    end
end
