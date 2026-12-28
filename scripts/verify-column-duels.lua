-- Test-only Full Metal Plate 1.7 overlay. Both starting commanders stay at x=512.
function gadget:GetInfo()
    return { name = "Dust Column equal-metal duels", layer = 500, enabled = true }
end

local start = 120
local cutoff = start + 100 * Game.gameSpeed
local settle = 8 * Game.gameSpeed -- shells still in flight when the last shooter dies
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame == cutoff + settle + 30 then Spring.SendCommands("quitforce") end
    end
    return
end

-- Two lines, equal spacing, starting separation in elmos. Compare the last
-- two AA forces against identical gunships, since flak cannot duel ground AA.
local cases = {
    {"zzz_dust_technical",      5, "corgator", 5,  400},
    {"zzz_dust_scorpion",       5, "corraid",  4,  500},
    {"zzz_dust_marauder",       8, "correap",  5,  550},
    {"zzz_column_heavy_convoy", 3, "corkarg",  8,  800},
    {"zzz_column_heavy_siege",  8, "armvang",  9, 1200},
    {"zzz_dust_quad_cannon",    4, "armbrawl", 3,  900},
    {"corsent",                 2, "armbrawl", 3,  900},
}
local lanes, byUnit = {}, {}
local failed = false

local function fail(reason)
    Spring.Echo("WR_FACTIONS FAIL " .. reason)
    failed = true
end

local function deploy(lane, name, count, team)
    local def = UnitDefNames[name]
    if not def then return fail("unknown duel unit " .. name) end
    local group = { name = name, ids = {}, cost = def.metalCost * count }
    local x = lane.x + (team - 0.5) * lane.distance
    for i = 1, count do
        local z = lane.z + (i - (count + 1) / 2) * 96
        local y = Spring.GetGroundHeight(x, z) + (def.canFly and 100 or 0)
        local id = Spring.CreateUnit(def.id, x, y, z, team == 0 and 1 or 3, team)
        if not id then return fail("could not deploy " .. name) end
        group.ids[i] = id
        byUnit[id] = lane
        -- Both sides get perfect spotting. Fire only at explicitly assigned enemies.
        local spotted = {los = true, radar = true}
        Spring.SetUnitLosState(id, 1 - team, spotted)
        Spring.SetUnitLosMask(id, 1 - team, spotted)
        Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {0}, {})
    end
    return group
end

local function setUp()
    for i, case in ipairs(cases) do
        local a, na, b, nb, distance = unpack(case)
        -- Swap team, starting side and spawn order for the second fight.
        for mirror = 0, 1 do
            local lane = {
                x = 3904 + mirror * 5440, z = 896 + (i - 1) * 1728,
                distance = distance, targets = {}, side = mirror == 0 and "west" or "east",
            }
            if mirror == 0 then
                lane.a = deploy(lane, a, na, 0)
                lane.b = deploy(lane, b, nb, 1)
            else
                lane.b = deploy(lane, b, nb, 0)
                lane.a = deploy(lane, a, na, 1)
            end
            if failed then return end
            local ca, cb = lane.a.cost, lane.b.cost
            if math.max(ca, cb) > 1.04 * math.min(ca, cb) then
                return fail(string.format("rebudget %s (%d) vs %s (%d)", a, ca, b, cb))
            end
            lanes[#lanes + 1] = lane
        end
    end
end

-- Retain the assigned target until it dies. Iterate in formation order for ties.
local function engage(lane, group, opponents)
    for _, id in ipairs(group.ids) do
        if byUnit[id] and not byUnit[lane.targets[id]] then
            local nearest, best
            for _, enemy in ipairs(opponents.ids) do
                if byUnit[enemy] then
                    local d = Spring.GetUnitSeparation(id, enemy, true)
                    if d and (not best or d < best) then nearest, best = enemy, d end
                    -- Focus on one target at a time, in stable formation order.
                    if scenario == "focus" then break end
                end
            end
            if nearest then
                Spring.GiveOrderToUnit(id, CMD.ATTACK, {nearest}, {})
                lane.targets[id] = nearest
            end
        end
    end
end

function gadget:UnitDestroyed(id)
    byUnit[id] = nil
end

function gadget:UnitDamaged(id, _, _, amount, paralyzer, weapon, _, attacker)
    local lane = byUnit[id]
    if not lane or amount <= 0 or paralyzer or not attacker then return end
    if byUnit[attacker] and lane ~= byUnit[attacker] then
        return fail("damage between duel lanes")
    end
    if byUnit[attacker] and weapon and weapon >= 0 and Spring.GetUnitTeam(id) ~= Spring.GetUnitTeam(attacker) then
        lane.contact = true
    end
end

-- Use live health to avoid counting overkill or splash twice. Include the
-- dead in the denominator, so percentages measure remaining starting strength.
local function measure(group)
    local alive, hp = 0, 0
    for _, id in ipairs(group.ids) do
        if byUnit[id] then
            local current, maximum = Spring.GetUnitHealth(id)
            if current and current > 0 then
                alive, hp = alive + 1, hp + current / maximum
            end
        end
    end
    group.alive = alive
    group.percent = 100 * hp / #group.ids
end

local function describe(group)
    return string.format("%s %d/%d alive %.1f%% HP (%dm)", group.name, group.alive,
        #group.ids, group.percent, group.cost)
end

local function update(lane, frame)
    if lane.done then return end
    local a, b = lane.a, lane.b
    measure(a)
    measure(b)
    if a.alive == 0 or b.alive == 0 then
        lane.stop = lane.stop or frame
        if frame < lane.stop + settle then return end
    elseif frame < cutoff then
        engage(lane, a, b)
        engage(lane, b, a)
        return
    end
    lane.done = true
    local winner = "timeout"
    if a.alive == 0 then winner = b.alive == 0 and "draw" or b.name
    elseif b.alive == 0 then winner = a.name end
    if not lane.contact then fail("no combat " .. a.name .. " vs " .. b.name) end
    Spring.Echo(string.format("WR_FACTIONS duel %s %s vs %s distance=%d winner=%s time=%.1fs",
        lane.side, describe(a), describe(b), lane.distance, winner, ((lane.stop or frame) - start) / Game.gameSpeed))
end

function gadget:GameFrame(frame)
    if frame < start or failed then return end
    if frame == start then setUp() end
    if failed then return end
    if (frame - start) % 3 == 0 then
        for _, lane in ipairs(lanes) do update(lane, frame) end
    end
    if frame == cutoff + settle and not failed then Spring.Echo("WR_FACTIONS PASS") end
end
