-- npm run verify:factions -- --votive --combat
-- Supplied live-fire drills on Full Metal Plate. Use the separate --balance
-- scenario for unboosted economics, two-way duels and equal-metal squads.
function gadget:GetInfo()
    return { name = "Last Toll live fire verifier", layer = 500, enabled = true }
end

local fps = Game.gameSpeed
local spawnFrame, attackFrame, endFrame = 4 * fps, 6 * fps, 66 * fps
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame >= endFrame + fps then Spring.SendCommands("quitforce") end
    end
    return
end

-- Each lane has an independent stock target. AA units must track a gunship
-- crossing their line of fire. Artillery gets spotting from the test harness.
local lanes = {
    {"thurifer", "corsumo", 130},
    {"lancet", "corgol", 320},
    {"penitent", "corsumo", 520},
    {"courier", "corsumo", 140},
    {"pilgrim", "corgol", 310},
    {"censer", "cormstor", 610},
    {"reliquary", "corcrwh", 460},
    {"lancer", "corgol", 400},
    {"crusader", "corgol", 250},
    {"belfry", "corcrwh", 400},
    {"rampart", "corsumo", 410},
    {"choir", "corcrwh", 520},
    {"exarch", "corcrwh", 550},
    {"martyr", "corsumo", 640},
    {"sexton", "corsumo", 390},
    {"requiem", "corsumo", 740},
    {"carillon", "cormstor", 1240},
    {"matins", "cormstor", 2100},
}

local function spawn(name, x, z, team)
    local def = UnitDefNames[name]
    local y = Spring.GetGroundHeight(x, z) + (def.canFly and 120 or 0)
    local id = assert(Spring.CreateUnit(def.id, x, y, z, team == 0 and 1 or 3, team), name)
    Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {0}, {})
    return id
end

local targets = {}
local patient, initialHP
local function setUp()
    Spring.SetTeamResource(0, "es", 25000)
    for i, lane in ipairs(lanes) do
        local suffix, opponent, range = unpack(lane)
        local x = 2688 + (i - 1) % 3 * 3200
        local z = 1152 + math.floor((i - 1) / 3) * 1920
        local name = "zzz_votive_" .. suffix
        lane.shooter = spawn(name, x, z, 0)
        lane.target = spawn(opponent, x + range, z, 1)
        lane.maxHP = Spring.GetUnitHealth(lane.target)
        lane.hits = 0
        targets[lane.target] = lane
        local spotted = {los = true, radar = true}
        Spring.SetUnitLosState(lane.target, 0, spotted)
        Spring.SetUnitLosMask(lane.target, 0, spotted)
        if UnitDefNames[opponent].canFly then
            local y = Spring.GetGroundHeight(x + range, z)
            Spring.GiveOrderToUnit(lane.target, CMD.MOVE, {x + range, y, z - 180}, {})
            Spring.GiveOrderToUnit(lane.target, CMD.PATROL, {x + range, y, z + 180}, {"shift"})
        end
    end
    -- Give the combat engineer a damaged, stationary friendly vehicle.
    local curate = spawn("zzz_votive_curate", 1152, 8192, 0)
    patient = spawn("zzz_votive_confessor", 1232, 8192, 0)
    initialHP = Spring.GetUnitHealth(patient) / 2
    Spring.SetUnitHealth(patient, initialHP)
    Spring.GiveOrderToUnit(curate, CMD.REPAIR, {patient}, {})
end

function gadget:UnitDamaged(id, _, _, amount, paralyzer, weapon, _, attacker)
    local lane = targets[id]
    if not lane or attacker ~= lane.shooter or paralyzer or not weapon or weapon < 0 or amount <= 0 then return end
    local frame = Spring.GetGameFrame()
    if frame < attackFrame then return end
    lane.first = lane.first or frame
    lane.hits = lane.hits + 1
end

function gadget:UnitDestroyed(id)
    local lane = targets[id]
    if lane then lane.stop = Spring.GetGameFrame() end
end

local function report()
    local failures = {}
    for _, lane in ipairs(lanes) do
        local name, opponent, range = unpack(lane)
        local seconds = math.max(1, (lane.stop or endFrame) - attackFrame) / fps
        local removed = lane.maxHP - (Spring.GetUnitHealth(lane.target) or 0)
        if not lane.first or removed <= 0 then
            failures[#failures + 1] = name
        else
            local dps = removed / seconds
            local metal = UnitDefNames["zzz_votive_" .. name].metalCost
            Spring.Echo(string.format(
                "WR_FACTIONS %s vs %s range=%d first=%.2fs hits=%d duration=%.2fs netDPS=%.1f dps/100m=%.2f",
                name, opponent, range, (lane.first - attackFrame) / fps, lane.hits, seconds, dps, 100 * dps / metal))
        end
    end
    assert(#failures == 0, "no damage from " .. table.concat(failures, ", "))
    local hp, maximum = Spring.GetUnitHealth(patient)
    assert(hp == maximum and hp > initialHP, "Curate did not fully repair Confessor")
    Spring.Echo("WR_FACTIONS PASS live fire lanes", #lanes, "Curate repair", hp - initialHP)
end

function gadget:GameFrame(frame)
    if frame == spawnFrame then setUp() end
    if frame >= spawnFrame and frame % 10 == 0 then Spring.AddTeamResource(0, "e", 25000) end
    if frame == attackFrame then
        for _, lane in ipairs(lanes) do
            Spring.GiveOrderToUnit(lane.shooter, CMD.ATTACK, {lane.target}, {})
        end
    elseif frame == endFrame then
        report()
    end
end
