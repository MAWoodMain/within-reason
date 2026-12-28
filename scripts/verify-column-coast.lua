-- Supreme Isthmus. Four simultaneous 40-second approaches against stationary
-- battleships, with the same launch distance and perfect spotting in each lane.
function gadget:GetInfo()
    return { name = "Dust Column coastal strike verifier", layer = 500, enabled = true }
end

local start, seconds = 150, 40
local cutoff = start + seconds * Game.gameSpeed
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame >= cutoff + 30 or Spring.GetGameRulesParam("wr_coast_done") == 1 then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

local lanes = {
    { plane = "zzz_column_air_gull" }, { plane = "cortitan" },
    { plane = "zzz_column_air_gull", guarded = true }, { plane = "cortitan", guarded = true },
}

-- Leave room for the turn after each pass. Torpedoes must have clear water
-- from any direction on subsequent runs. Ignore Gaia's ambient critters.
local function clear(x, z)
    for _, lane in ipairs(lanes) do
        if lane.x and (x - lane.x)^2 + (z - lane.z)^2 <= 3400^2 then return false end
    end
    for dz = -640, 640, 64 do
        for dx = -640, 640, 64 do
            if Spring.GetGroundHeight(x + dx, z + dz) > -38 then return false end
        end
    end
    return #Spring.GetUnitsInCylinder(x, z, 3400, 0) == 0
       and #Spring.GetUnitsInCylinder(x, z, 3400, 1) == 0
end

local function place()
    local index = 1
    for z = 1792, Game.mapSizeZ - 1792, 128 do
        for x = 1792, Game.mapSizeX - 1792, 128 do
            if clear(x, z) then
                lanes[index].x, lanes[index].z = x, z
                index = index + 1
                if index > #lanes then return end
            end
        end
    end
    error("insufficient open water for coastal lane " .. index)
end

local function launch(lane)
    local x, z = lane.x, lane.z
    lane.damage, lane.hits, lane.flak = 0, 0, 0
    lane.target = assert(Spring.CreateUnit("corbats", x, 0, z, 2, 1), "corbats")
    Spring.GiveOrderToUnit(lane.target, CMD.FIRE_STATE, {0}, {})
    local spotted = {los = true, radar = true}
    Spring.SetUnitLosState(lane.target, 0, spotted)
    Spring.SetUnitLosMask(lane.target, 0, spotted)
    lane.bomber = assert(Spring.CreateUnit(lane.plane, x, 120, z - 1100, 0, 0), lane.plane)
    Spring.GiveOrderToUnit(lane.bomber, CMD.ATTACK, {lane.target}, {})
    if lane.guarded then
        lane.escort = assert(Spring.CreateUnit("corarch", x - 200, 0, z - 280, 2, 1), "corarch")
        Spring.SetUnitLosState(lane.bomber, 1, spotted)
        Spring.SetUnitLosMask(lane.bomber, 1, spotted)
        Spring.GiveOrderToUnit(lane.escort, CMD.ATTACK, {lane.bomber}, {})
    end
end

function gadget:UnitDamaged(unit, _, _, damage, _, weapon, _, attacker)
    if damage <= 0 then return end
    for _, lane in ipairs(lanes) do
        if unit == lane.target and attacker == lane.bomber and WeaponDefs[weapon]
            and WeaponDefs[weapon].type == "TorpedoLauncher" then
            lane.damage, lane.hits = lane.damage + damage, lane.hits + 1
            lane.first = lane.first or (Spring.GetGameFrame() - start) / Game.gameSpeed
        elseif unit == lane.bomber and lane.guarded and attacker == lane.escort then
            lane.flak = lane.flak + damage
        end
    end
end

local function measure()
    for _, lane in ipairs(lanes) do
        local cost = UnitDefNames[lane.plane].metalCost
        lane.efficiency = lane.damage * 100 / (seconds * cost)
        Spring.Echo(string.format(
            "WR_FACTIONS coast %s vs corbats escort=%s metal=%d seconds=%d hits=%d first=%s damage=%.1f dps/100m=%.2f AA=%.1f alive=%s",
            lane.plane, lane.guarded and "corarch" or "none", cost, seconds, lane.hits,
            lane.first and string.format("%.2fs", lane.first) or "none", lane.damage, lane.efficiency,
            lane.flak, tostring((Spring.GetUnitHealth(lane.bomber) or 0) > 0)))
    end
    for _, lane in ipairs(lanes) do
        if lane.guarded then
            assert(lane.flak > 0, "escort did not hit " .. lane.plane)
        else
            assert(lane.hits > 0, lane.plane .. " failed unopposed torpedo strike")
        end
    end
    Spring.Echo(string.format("WR_FACTIONS coast unescorted Gull/Titan damage per metal %.2fx",
        lanes[1].efficiency / lanes[2].efficiency))
end

function gadget:GameFrame(frame)
    if frame ~= start and frame ~= cutoff then return end
    local ok, reason = pcall(function()
        if frame == start then
            place()
            for _, lane in ipairs(lanes) do launch(lane) end
        else
            measure()
        end
    end)
    if not ok or frame == cutoff then
        Spring.Echo(ok and "WR_FACTIONS PASS" or ("WR_FACTIONS FAIL " .. reason))
        Spring.SetGameRulesParam("wr_coast_done", 1)
    end
end
