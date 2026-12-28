-- Supreme Isthmus. Use separate deep-water sites for construction, surface
-- combat and a submerged sonar target. Resources are supplied throughout.
function gadget:GetInfo()
    return {name = "Order fleet verifier", layer = 500, enabled = true}
end

local deadline = 15000
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame >= deadline or Spring.GetGameRulesParam("wr_fleet_done") then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

local function def(key)
    return assert(UnitDefNames["zzz_votive_" .. key], "missing " .. key)
end

local function deep(x, z, width)
    for dz = -128, 960, 32 do
        for dx = -128, width, 32 do
            if Spring.GetGroundHeight(x+dx, z+dz) > -60 then return false end
        end
    end
    return true
end

local function bay(yard, width)
    for z = 256, Game.mapSizeZ - 1088, 128 do
        for x = 256, Game.mapSizeX - width - 128, 128 do
            if deep(x, z, width)
                and #Spring.GetUnitsInCylinder(x, z+400, 2100, 0) == 0
                and #Spring.GetUnitsInCylinder(x, z+400, 2100, 1) == 0
                and Spring.TestBuildOrder(def(yard).id, x, 0, z, 0) == 2 then
                return x, z
            end
        end
    end
    error("no deep water for " .. yard)
end

local function spawn(key, x, z)
    local unit = def(key)
    assert(Spring.TestBuildOrder(unit.id, x, 0, z, 0) > 0, "invalid placement " .. key)
    local id = assert(Spring.CreateUnit(unit.id, x, 0, z, 0, 0), key)
    assert(next(Spring.GetUnitPieceMap(id)), "empty model " .. key)
    Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {0}, {})
    return id
end

local function build(builder, key, x, z)
    local id = def(key).id
    assert(Spring.FindUnitCmdDesc(builder, -id), "missing command " .. key)
    local params = {}
    if x then
        params = {x, 0, z, 0}
        assert(Spring.TestBuildOrder(id, unpack(params)) > 0, "invalid site " .. key)
    end
    Spring.GiveOrderToUnit(builder, -id, params, {})
    Spring.Echo("WR_FACTIONS fleet order", key)
end

local function finished(key)
    local id = Spring.GetTeamUnitsByDefs(0, def(key).id)[1]
    if id and not Spring.GetUnitIsBeingBuilt(id) then return id end
end

local port = {phase = "warden"}
local function setupPort()
    local x, z = bay("dock", 960)
    port.x, port.z = x, z
    build(spawn("dock", x, z), "warden")
    port.anchor = spawn("anchor", x+384, z+144)
    for i, key in ipairs({"tide", "buoy", "reef", "breakwater", "halo", "font"}) do
        spawn(key, x+i*144, z+864)
    end
    for i, key in ipairs({"skiff", "psalm", "almoner", "dirge", "knell", "sanctum"}) do
        spawn(key, x + 672 + (i%2)*160, z + math.floor((i-1)/2)*192)
    end
end

local function construct()
    local x, z = port.x, port.z
    if port.phase == "warden" then
        local id = finished("warden")
        if not id then return end
        build(id, "harbor", x+384, z+384)
        port.phase = "harbor"
    elseif port.phase == "harbor" then
        -- A second Harbor produces the battleship elsewhere. Identify this
        -- construction site by position and assist it with a floating nano.
        local site = Spring.GetUnitsInCylinder(x+384, z+384, 60, 0)
        for _, id in ipairs(site) do
            if Spring.GetUnitDefID(id) == def("harbor").id then
                port.harbor, port.phase = id, "assist"
                Spring.GiveOrderToUnit(port.anchor, CMD.REPAIR, {id}, {})
            end
        end
    elseif port.phase == "assist" and not Spring.GetUnitIsBeingBuilt(port.harbor) then
        build(port.harbor, "bishop")
        port.phase = "bishop"
    elseif port.phase == "bishop" then
        local id = finished("bishop")
        if not id then return end
        build(id, "current", x+144, z+640)
        port.phase = "current"
    elseif port.phase == "current" then
        local id = finished("current")
        if not id then return end
        local _, _, energy = Spring.GetUnitResources(id)
        if energy > 0 then
            Spring.Echo("WR_FACTIONS advanced offshore power", energy)
            port.phase = "done"
        end
    end
end

local lanes = {
    {yard = "dock", ship = "abbot", enemy = "corsub", sonar = true},
    {yard = "harbor", ship = "cathedral", enemy = "corcs"},
}
local function exercise(lane)
    if not lane.phase then
        lane.x, lane.z = bay(lane.yard, 128)
        build(spawn(lane.yard, lane.x, lane.z), lane.ship)
        lane.phase = "production"
    elseif lane.phase == "production" then
        local id = finished(lane.ship)
        if not id then return end
        Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {0}, {})
        Spring.GiveOrderToUnit(id, CMD.MOVE, {lane.x, 0, lane.z+240}, {})
        lane.id, lane.phase = id, "exit"
    elseif lane.phase == "exit" then
        local x, _, z = Spring.GetUnitPosition(lane.id)
        if z < lane.z + 195 then return end
        Spring.GiveOrderToUnit(lane.id, CMD.STOP, {}, {})
        local distance = lane.sonar and 605 or 405
        lane.target = assert(Spring.CreateUnit(lane.enemy, x, 0, z+distance, 2, 1), lane.enemy)
        Spring.GiveOrderToUnit(lane.target, CMD.FIRE_STATE, {0}, {})
        lane.phase = "contact"
    elseif lane.phase == "contact" then
        local state = Spring.GetUnitLosState(lane.target, Spring.GetUnitAllyTeam(lane.id), false)
        if lane.sonar then
            local _, y = Spring.GetUnitPosition(lane.target)
            if y >= -10 or not state.radar then return end
            local range = Spring.GetUnitSeparation(lane.id, lane.target, true)
            assert(range > def(lane.ship).losRadius, "sonar contact inside normal sight")
            Spring.Echo("WR_FACTIONS Abbot sonar contact", range, -y)
            Spring.GiveOrderToUnit(lane.id, CMD.MOVE, {lane.x, 0, lane.z+480}, {})
            lane.phase = "approach"
        elseif state.los then
            lane.phase = "attack"
            Spring.GiveOrderToUnit(lane.id, CMD.ATTACK, {lane.target}, {})
        end
    elseif lane.phase == "approach" and Spring.GetUnitSeparation(lane.id, lane.target, true) < 410 then
        lane.phase = "attack"
        Spring.GiveOrderToUnit(lane.id, CMD.ATTACK, {lane.target}, {})
    end
end

function gadget:UnitDamaged(unit, _, _, damage, _, weapon, _, attacker)
    for _, lane in ipairs(lanes) do
        if lane.phase == "attack" and unit == lane.target and attacker == lane.id and damage > 0 then
            local kind = WeaponDefs[weapon] and WeaponDefs[weapon].type
            if not lane.sonar or kind == "TorpedoLauncher" then
                Spring.Echo("WR_FACTIONS naval hit", lane.ship, kind, damage)
                lane.phase = "done"
            end
        end
    end
end

local function verify(frame)
    Spring.AddTeamResource(0, "m", 500)
    Spring.AddTeamResource(0, "e", 900)
    if frame == 150 then setupPort() end
    construct()
    for _, lane in ipairs(lanes) do exercise(lane) end
    if frame >= deadline - 60 then
        error("port " .. port.phase .. ", Abbot " .. lanes[1].phase .. ", Cathedral " .. lanes[2].phase)
    end
    return port.phase == "done" and lanes[1].phase == "done" and lanes[2].phase == "done"
end

local done
function gadget:GameFrame(frame)
    if done or frame < 150 or frame % 5 ~= 0 then return end
    local ok, result = pcall(verify, frame)
    if not ok or result then
        done = true
        Spring.Echo(ok and "WR_FACTIONS PASS fleet" or ("WR_FACTIONS FAIL " .. tostring(result)))
        Spring.SetGameRulesParam("wr_fleet_done", 1)
    end
end
