-- Two independent production, launch and live-fire lanes on Supreme Isthmus.
function gadget:GetInfo()
    return { name = "Dust Column sea verifier", layer = 500, enabled = true }
end

local timeout = 4500
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame >= timeout or Spring.GetGameRulesParam("wr_sea_done") == 1 then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

local lanes = {
    { yard = "zzz_column_wharf", vessel = "zzz_column_sea_dredger", enemy = "corsub", sonar = true },
    { yard = "zzz_column_drydock", vessel = "zzz_column_sea_monitor", enemy = "corcs" },
}

-- Keep the pad, exit, target and torpedo track in deep water. Keep each lane
-- outside the other lane's weapon range and away from starting commanders.
local function deepWater(x, z, depth)
    for dz = -128, 960, 32 do
        for dx = -128, 128, 32 do
            if Spring.GetGroundHeight(x + dx, z + dz) > -depth then return false end
        end
    end
    return true
end

local function launch(lane)
    local yard = UnitDefNames[lane.yard].id
    local ship = UnitDefNames[lane.vessel].id
    -- Gaia's ambient critters are common at sea and must not exclude whole bays.
    local depth = lane.sonar and 60 or 35
    for z = 256, Game.mapSizeZ - 1088, 128 do
        for x = 256, Game.mapSizeX - 256, 128 do
            if deepWater(x, z, depth)
                and #Spring.GetUnitsInCylinder(x, z + 400, 1800, 0) == 0
                and #Spring.GetUnitsInCylinder(x, z + 400, 1800, 1) == 0
                and Spring.TestBuildOrder(yard, x, 0, z, 0) == 2 then
                lane.x, lane.z = x, z
                lane.factory = assert(Spring.CreateUnit(yard, x, 0, z, 0, 0), lane.yard)
                assert(Spring.FindUnitCmdDesc(lane.factory, -ship), "missing build command " .. lane.vessel)
                Spring.GiveOrderToUnit(lane.factory, -ship, {}, {})
                lane.phase = "production"
                Spring.Echo("WR_FACTIONS sea production", lane.yard, x, z)
                return
            end
        end
    end
    error("no suitable deep water for " .. lane.yard)
end

local function advance(lane, frame)
    if lane.phase == "production" then
        local id = Spring.GetTeamUnitsByDefs(0, UnitDefNames[lane.vessel].id)[1]
        if not id or Spring.GetUnitIsBeingBuilt(id) then return end
        lane.ship, lane.phase = id, "exit"
        Spring.Echo("WR_FACTIONS sea built", lane.vessel, (frame - 150) / 30, "seconds")
        Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {0}, {})
        Spring.GiveOrderToUnit(id, CMD.MOVE, {lane.x, 0, lane.z + 240}, {})
    elseif lane.phase == "exit" then
        local x, _, z = Spring.GetUnitPosition(lane.ship)
        if z < lane.z + 195 then return end
        Spring.GiveOrderToUnit(lane.ship, CMD.STOP, {}, {})
        -- Dredger sees 450 but has 685 sonar. Monitor has 485 sight.
        local distance = lane.sonar and 565 or 410
        lane.target = assert(Spring.CreateUnit(lane.enemy, x, 0, z + distance, 2, 1), lane.enemy)
        Spring.GiveOrderToUnit(lane.target, CMD.FIRE_STATE, {0}, {})
        lane.phase = "contact"
    elseif lane.phase == "contact" then
        local state = Spring.GetUnitLosState(lane.target, Spring.GetUnitAllyTeam(lane.ship), false)
        if lane.sonar then
            local _, y = Spring.GetUnitPosition(lane.target)
            if y >= -10 or not state.radar then return end
            local range = Spring.GetUnitSeparation(lane.ship, lane.target, true)
            assert(range > UnitDefs[Spring.GetUnitDefID(lane.ship)].losRadius, "contact inside sight range")
            Spring.Echo("WR_FACTIONS sea sonar", lane.vessel, "range", range, "depth", -y)
            -- Close inside the shorter torpedo range, not just deck-gun range.
            Spring.GiveOrderToUnit(lane.ship, CMD.MOVE, {lane.x, 0, lane.z + 480}, {})
            lane.phase = "approach"
            return
        elseif not state.los then
            return
        end
        lane.phase = "attack"
        Spring.GiveOrderToUnit(lane.ship, CMD.ATTACK, {lane.target}, {})
    elseif lane.phase == "approach" and Spring.GetUnitSeparation(lane.ship, lane.target, true) < 380 then
        lane.phase = "attack"
        Spring.GiveOrderToUnit(lane.ship, CMD.ATTACK, {lane.target}, {})
    end
end

function gadget:UnitDamaged(unit, _, _, damage, _, weapon, _, attacker)
    for _, lane in ipairs(lanes) do
        if lane.phase == "attack" and unit == lane.target and attacker == lane.ship and damage > 0 then
            local kind = WeaponDefs[weapon] and WeaponDefs[weapon].type
            if kind == (lane.sonar and "TorpedoLauncher" or "Cannon") then
                Spring.Echo("WR_FACTIONS sea hit", lane.vessel, kind, lane.enemy, damage)
                lane.phase = "done"
            end
        end
    end
end

local function verify(frame)
    Spring.AddTeamResource(0, "m", 500)
    Spring.AddTeamResource(0, "e", 500)
    for _, lane in ipairs(lanes) do
        if frame == 150 then launch(lane) end
        advance(lane, frame)
        if frame >= timeout - 30 and lane.phase ~= "done" then
            error(lane.vessel .. " stalled at " .. lane.phase)
        end
    end
    return lanes[1].phase == "done" and lanes[2].phase == "done"
end

local finished
function gadget:GameFrame(frame)
    if finished or frame < 150 or frame % 5 ~= 0 then return end
    local ok, result = pcall(verify, frame)
    if not ok or result then
        finished = true
        Spring.Echo(ok and "WR_FACTIONS PASS" or ("WR_FACTIONS FAIL " .. result))
        Spring.SetGameRulesParam("wr_sea_done", 1)
    end
end
