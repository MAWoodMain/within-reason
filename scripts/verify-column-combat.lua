-- Test-only overlay for Full Metal Plate 1.7. Keep both commanders west of x=1500.
function gadget:GetInfo()
    return { name = "Dust Column combat verifier", layer = 500, enabled = true }
end

local spawnFrame, attackFrame, endFrame = 120, 180, 1380
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame == endFrame + 30 then Spring.SendCommands("quitforce") end
    end
    return
end

-- Shooter, stock target, initial horizontal separation. Gunships patrol across
-- the line of fire. The Rebel and Grunt fire both ways at similar metal costs.
local cases = {
    {"zzz_column_air_shrike",    "corsumo", 235},
    {"zzz_column_air_hornet",    "corsumo", 355},
    {"corape",                   "corsumo", 355},
    {"zzz_column_base_nest",     "corsumo", 220},
    {"zzz_column_heavy_convoy",  "corgol",  350},
    {"zzz_column_heavy_siege",   "corsumo", 1100},
    {"zzz_column_heavy_bulwark", "corsumo", 335},
    {"zzz_column_base_gun",      "corsumo", 350},
    {"zzz_column_base_howitzer", "cormstor", 840},
    {"zzz_column_base_bastion",  "corsumo", 420},
    {"zzz_column_base_mortar",   "corsumo", 495},
    {"zzz_dust_rebel",           "corak",   175, true},
    {"zzz_column_base_flak",     "corcrwh", 400},
    {"zzz_column_base_battery",  "corcrwh", 540},
    {"zzz_column_heavy_bulwark", "corcrwh", 790},
    {"zzz_column_air_thorn",     "corcrwh", 425},
    {"zzz_column_air_needle",    "corcrwh", 550},
    {"zzz_column_air_kettle",    "cormstor", 1050},
    {"zzz_column_air_squall",    "cormstor", 1050},
}
local lanes, byShooter = {}, {}

local function deploy(name, x, z, team)
    local def = UnitDefNames[name]
    if not def then return end
    local y = Spring.GetGroundHeight(x, z) + (def.canFly and 120 or 0)
    local id = Spring.CreateUnit(def.id, x, y, z, team == 0 and 1 or 3, team)
    if not id then return end
    Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {0}, {})
    -- Supply spotting for the artillery without putting spotters in its line of fire.
    local spotted = {los = true, radar = true}
    Spring.SetUnitLosState(id, 1 - team, spotted)
    Spring.SetUnitLosMask(id, 1 - team, spotted)
    return id
end

local function track(shooter, target, name, opponent, range)
    local lane = {
        shooter = shooter, target = target, name = name, opponent = opponent,
        range = range, hits = 0, damage = 0,
    }
    lanes[#lanes + 1] = lane
    byShooter[shooter] = lane
end

local function setUp()
    -- The howitzer needs 1900 energy in one shot; the starting commander alone
    -- cannot store that much, regardless of the rate at which we resupply it.
    Spring.SetTeamResource(0, "es", 5000)
    for i, case in ipairs(cases) do
        local name, opponent, range, duel = unpack(case)
        local x = 3456 + ((i - 1) % 4) * 2112
        local z = 1536 + math.floor((i - 1) / 4) * 2304
        local shooter = deploy(name, x, z, 0)
        local target = deploy(opponent, x + range, z, 1)
        if not shooter or not target then
            Spring.Echo("WR_FACTIONS FAIL could not spawn " .. (not shooter and name or opponent))
            return false
        end
        track(shooter, target, name, opponent, range)
        if duel then track(target, shooter, opponent, name, range) end
        if UnitDefNames[opponent].canFly then
            local y = Spring.GetGroundHeight(x + range, z)
            Spring.GiveOrderToUnit(target, CMD.MOVE, {x + range, y, z - 180}, {})
            Spring.GiveOrderToUnit(target, CMD.PATROL, {x + range, y, z + 180}, {"shift"})
        end
    end
    return true
end

function gadget:UnitDamaged(id, _, _, amount, paralyzer, weapon, _, attacker)
    local lane = byShooter[attacker]
    if not lane or id ~= lane.target or paralyzer or not weapon or weapon < 0 or amount <= 0 then return end
    local frame = Spring.GetGameFrame()
    if frame < attackFrame or frame >= endFrame then return end
    lane.firstHit = lane.firstHit or frame
    lane.hits = lane.hits + 1
    lane.damage = lane.damage + amount
end

function gadget:UnitDestroyed(id)
    for _, lane in ipairs(lanes) do
        if id == lane.shooter or id == lane.target then
            lane.stop = lane.stop or Spring.GetGameFrame()
        end
    end
end

local function report()
    local passed = true
    for _, lane in ipairs(lanes) do
        local seconds = math.max(1, (lane.stop or endFrame) - attackFrame) / Game.gameSpeed
        local dps = lane.damage / seconds
        local metal = UnitDefNames[lane.name].metalCost
        if not lane.firstHit then
            passed = false
            Spring.Echo("WR_FACTIONS FAIL no hits " .. lane.name .. " vs " .. lane.opponent)
        else
            Spring.Echo(string.format(
                "WR_FACTIONS %s vs %s range=%d first=%.2fs hits=%d damage=%.0f duration=%.2fs dps=%.1f dps/100m=%.2f",
                lane.name, lane.opponent, lane.range, (lane.firstHit - attackFrame) / Game.gameSpeed,
                lane.hits, lane.damage, seconds, dps, 100 * dps / metal))
        end
    end
    if passed then Spring.Echo("WR_FACTIONS PASS") end
end

local ready
function gadget:GameFrame(frame)
    if frame == spawnFrame then ready = setUp() end
    if not ready then return end
    if frame % 10 == 0 then
        Spring.AddTeamResource(0, "e", 500)
        Spring.AddTeamResource(1, "e", 500)
    end
    if frame == attackFrame then
        local energy, storage = Spring.GetTeamResources(0, "energy")
        if energy < 1900 then
            Spring.Echo(string.format("WR_FACTIONS FAIL insufficient howitzer energy %.0f/%.0f", energy, storage))
            ready = false
            return
        end
        for _, lane in ipairs(lanes) do
            Spring.GiveOrderToUnit(lane.shooter, CMD.ATTACK, {lane.target}, {})
        end
    elseif frame == endFrame then
        report()
    end
end
