-- npm run verify:factions -- --broadsides
-- Supreme Isthmus v2.1. Four bays, each repeated from both sides at two ranges.
-- T1 includes scouts, frigates, destroyers and submarines. T2 tests spotted
-- surface batteries only. Use Cortex NullAI to leave both fleets under test control.
function gadget:GetInfo()
    return { name = "Order naval balance trials", layer = 500, enabled = true }
end

local fps = Game.gameSpeed
local deadline = 645 * fps
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame >= deadline or Spring.GetGameRulesParam("wr_broadsides_done") then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

local function log(format, ...)
    Spring.Echo("WR_FACTIONS " .. string.format(format, ...))
end

local order = {
    {"zzz_votive_skiff", "zzz_votive_cutter", "zzz_votive_abbot", "zzz_votive_diver"},
    {"zzz_votive_cathedral", "zzz_votive_dirge"},
}
local lanes = {
    {name = "Dust", x = 4800, z = 1400,
        {"zzz_column_sea_skipjack", "zzz_column_sea_jackal", "zzz_column_sea_dredger", "zzz_column_sea_needle"},
        {"zzz_column_sea_fortress", "zzz_column_sea_flare"}},
    {name = "Armada", x = 4560, z = 4000,
        {"armdecade", "armpship", "armroy", "armsub"}, {"armbats", "armmship"}},
    {name = "Cortex", x = 7488, z = 10888,
        {"coresupp", "corpship", "corroy", "corsub"}, {"corbats", "cormship"}},
    {name = "Legion", x = 7728, z = 8288,
        {"legnavyscout", "legnavyfrigate", "legnavydestro", "legnavysub"},
        {"leganavybattleship", "leganavymissileship"}},
}

-- Enumerate whole ships using the active game version's prices. No discount
-- or fractional hulls. Prefer comparable spending per role inside the 1% cap.
local limits = {{4, 4, 2, 3}, {5, 5}}
local function fleets(names, tier)
    local choices, counts = {}, {}
    local function add(role, metal)
        if role > #names then
            local option = {metal = metal, counts = {unpack(counts)}, shares = {}}
            for i, name in ipairs(names) do
                option.shares[i] = counts[i] * UnitDefNames[name].metalCost / metal
            end
            choices[#choices + 1] = option
            return
        end
        local cost = assert(UnitDefNames[names[role]], names[role]).metalCost
        for n = 1, limits[tier][role] do
            counts[role] = n
            add(role + 1, metal + n * cost)
        end
    end
    add(1, 0)
    return choices
end

local function match(lane, tier)
    local target = tier == 1 and 3500 or 12500
    local best, rivals = math.huge, fleets(lane[tier], tier)
    for _, a in ipairs(fleets(order[tier], tier)) do
        for _, b in ipairs(rivals) do
            if math.abs(a.metal - b.metal) <= math.min(a.metal, b.metal) * .01 then
                local penalty = math.abs(a.metal + b.metal - 2 * target) / (4 * target)
                for i, share in ipairs(a.shares) do
                    penalty = penalty + math.abs(share - b.shares[i])
                end
                if penalty < best then
                    best, lane.a, lane.b = penalty, a, b
                end
            end
        end
    end
    assert(best < math.huge, "no equal-metal fleets for " .. lane.name)
    lane.sum, lane.wins = 0, 0
    log("navy T%d %s counts in role order %s(%dm) vs %s(%dm)", tier, lane.name,
        table.concat(lane.a.counts, "/"), lane.a.metal, table.concat(lane.b.counts, "/"), lane.b.metal)
end

local tier, trial, range, attack
local members, contamination = {}, nil
local offsets = {{-100, 0, 105, 210}, {0, 180}}
local function deploy(lane, side, names, team, direction)
    side.ships, side.hit = {}, false
    local spacing = tier == 1 and 104 or 180
    for role, name in ipairs(names) do
        local def, count = UnitDefNames[name], side.counts[role]
        local x = lane.x - direction * (range / 2 + offsets[tier][role])
        for n = 1, count do
            local z = lane.z + (n - (count + 1) / 2) * spacing
            assert(Spring.GetGroundHeight(x, z) < -50, "shallow berth " .. lane.name)
            -- Broadside mounts need their flank to the enemy. T1 ships close bow first.
            local facing = tier == 2 and (direction == 1 and 0 or 2) or (direction == 1 and 1 or 3)
            local id = assert(Spring.CreateUnit(def.id, x, 0, z, facing, team), name)
            Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {0}, {})
            Spring.GiveOrderToUnit(id, CMD.MOVE_STATE, {0}, {})
            if tier == 2 then
                local spotted = {los = true, radar = true}
                Spring.SetUnitLosState(id, 1 - team, spotted)
                Spring.SetUnitLosMask(id, 1 - team, spotted)
            end
            members[id] = {side = side, lane = lane}
            side.ships[#side.ships + 1] = {id = id, cost = def.metalCost, z = z, dir = direction}
        end
    end
end

function gadget:UnitDamaged(id, _, _, damage, paralyzer, weapon, _, attacker)
    local a, b = members[attacker], members[id]
    if not a or not b or paralyzer or damage <= 0 or not weapon or weapon < 0 then return end
    if a.lane ~= b.lane then contamination = a.lane.name .. " hit " .. b.lane.name end
    if a.side ~= b.side then a.side.hit = true end
end

local function surviving(side)
    local metal = 0
    for _, ship in ipairs(side.ships) do
        local hp, maxHP = Spring.GetUnitHealth(ship.id)
        if hp and hp > 0 then metal = metal + ship.cost * hp / maxHP end
    end
    return metal / side.metal
end

local function advance(lane, seconds)
    for _, side in ipairs({lane.a, lane.b}) do
        for _, ship in ipairs(side.ships) do
            local id = ship.id
            if Spring.GetUnitHealth(id) then
                if seconds == 0 then Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {2}, {}) end
                -- Keep the initial T2 broadside for two missile cycles, then
                -- allow both lines to close on ships outside their gun arcs.
                if seconds == (tier == 1 and 0 or 18) then
                    Spring.GiveOrderToUnit(id, CMD.FIGHT, {lane.x + ship.dir * range / 2, 0, ship.z}, {})
                end
            end
        end
    end
end

local function finish(lane, seconds)
    local a, b = surviving(lane.a), surviving(lane.b)
    assert(lane.a.hit and lane.b.hit, "missing return fire " .. lane.name .. " T" .. tier)
    local score = a - b
    lane.sum = lane.sum + score
    if score > 0 then lane.wins = lane.wins + 1 end
    log("navy T%d %s trial=%d range=%d t=%.1fs Order=%.3f rival=%.3f delta=%+.3f",
        tier, lane.name, trial, range, seconds, a, b, score)
    if trial == 4 then
        log("navy T%d %s Order wins=%d/4 mean_delta=%+.3f", tier, lane.name, lane.wins, lane.sum / 4)
    end
    for _, side in ipairs({lane.a, lane.b}) do
        for _, ship in ipairs(side.ships) do
            members[ship.id] = nil
            if Spring.GetUnitHealth(ship.id) then Spring.DestroyUnit(ship.id, false, true) end
        end
    end
    lane.done = true
end

local wave, start = 0, 5 * fps
local function tick(frame)
    if frame >= deadline - fps then error("timeout") end
    assert(not contamination, contamination)
    if frame < start then return end
    if frame == start then
        wave = wave + 1
        tier, trial = math.ceil(wave / 4), (wave - 1) % 4 + 1
        range = tier == 1 and (trial <= 2 and 440 or 710) or (trial <= 2 and 630 or 880)
        local direction = trial % 2 == 1 and 1 or -1
        for _, lane in ipairs(lanes) do
            if trial == 1 then match(lane, tier) end
            lane.done, lane.endAt = false, nil
            -- Clear battle debris in these otherwise empty open-water lanes.
            for _, id in ipairs(Spring.GetFeaturesInCylinder(lane.x, lane.z, 1000)) do
                Spring.DestroyFeature(id)
            end
            deploy(lane, lane.a, order[tier], 0, direction)
            deploy(lane, lane.b, lane[tier], 1, -direction)
        end
        attack = frame + 3 * fps
    end
    if frame < attack then return end
    local seconds, done = (frame - attack) / fps, true
    for _, lane in ipairs(lanes) do
        if not lane.done then
            if seconds == 0 or seconds == 18 then advance(lane, seconds) end
            if not lane.endAt and (surviving(lane.a) == 0 or surviving(lane.b) == 0) then
                lane.endAt = seconds + 4 -- include shots already in flight
            end
            if seconds >= (lane.endAt or 66) or seconds >= 66 then
                finish(lane, seconds)
            else
                done = false
            end
        end
    end
    if done then
        if wave == 8 then return true end
        start = frame + 9 * fps
    end
end

function gadget:GameFrame(frame)
    if frame % 5 ~= 0 then return end
    local ok, done = pcall(tick, frame)
    if not ok or done then
        if ok then log("PASS broadsides") else log("FAIL broadsides %s", tostring(done)) end
        Spring.SetGameRulesParam("wr_broadsides_done", 1)
        gadgetHandler:RemoveGadget(self)
    end
end
