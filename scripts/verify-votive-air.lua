-- Full Metal Plate. Three Spires run concurrently with boosted resources.
-- Check actual cargo delivery, construction and weapon damage, not just spawns.
function gadget:GetInfo()
    return { name = "Order aviation verifier", layer = 500, enabled = true }
end

local deadline = 13500
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame >= deadline or Spring.GetGameRulesParam("wr_flight_done") then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

local function def(key)
    return assert(UnitDefNames["zzz_votive_" .. key], "missing " .. key)
end

local function spawn(key, x, z)
    local id = assert(Spring.CreateUnit(def(key).id, x, Spring.GetGroundHeight(x,z), z, 0, 0), key)
    Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {0}, {})
    return id
end

local function build(builder, key, x, z)
    local id = def(key).id
    assert(Spring.FindUnitCmdDesc(builder, -id), "missing command " .. key)
    local params = {}
    if x then
        params = {x, Spring.GetGroundHeight(x,z), z, 0}
        assert(Spring.TestBuildOrder(id, unpack(params)) > 0, "invalid site " .. key)
    end
    Spring.GiveOrderToUnit(builder, -id, params, {})
end

local function finished(key)
    local unit = Spring.GetTeamUnitsByDefs(0, def(key).id)[1]
    if unit and not Spring.GetUnitIsBeingBuilt(unit) then return unit end
end

local passengers = { "cantor", "pilgrim" }
local nextLoad, phase = 1, "production"
local carrier, cargo
local function transport()
    local key = passengers[nextLoad]
    if not key then return end
    local z = 960 + 460 * nextLoad
    if phase == "production" then
        carrier = finished("ark")
        if not carrier then return end
        phase = "pickup"
    end
    if phase == "pickup" then
        cargo = spawn(key, 768, z)
        Spring.GiveOrderToUnit(carrier, CMD.LOAD_UNITS, {cargo}, {})
        phase = "loading"
    elseif phase == "loading" then
        if Spring.GetUnitTransporter(cargo) ~= carrier then return end
        Spring.Echo("WR_FACTIONS loaded", key)
        Spring.GiveOrderToUnit(carrier, CMD.UNLOAD_UNITS, {1568, Spring.GetGroundHeight(1568,z), z, 110}, {})
        phase = "delivery"
    elseif phase == "delivery" then
        if Spring.GetUnitTransporter(cargo) then return end
        local x, _, drop = Spring.GetUnitPosition(cargo)
        assert(x and math.abs(x-1568) < 180 and math.abs(z-drop) < 180, "failed drop " .. key)
        Spring.Echo("WR_FACTIONS delivered", key, x, drop)
        nextLoad, phase = nextLoad + 1, "pickup"
    end
end

local attacks = {
    {key = "incense", x = 2128, z = 2608},
    {key = "judgement", x = 3200, z = 2400},
}
local function combat()
    local complete = true
    for _, lane in ipairs(attacks) do
        if not lane.ship then
            lane.ship = finished(lane.key)
            if lane.ship then
                local x, z = lane.x, lane.z
                -- Ground observer supplies sight until the aircraft reaches the target.
                spawn("radar", x + 240, z)
                lane.target = assert(Spring.CreateUnit("corsolar", x, Spring.GetGroundHeight(x,z), z, 2, 1))
                Spring.GiveOrderToUnit(lane.ship, CMD.ATTACK, {lane.target}, {})
            end
        end
        if not lane.hit then complete = false end
    end
    return complete
end

function gadget:UnitDamaged(unit, _, _, damage, _, weapon, _, attacker)
    for _, lane in ipairs(attacks) do
        if lane.target == unit and attacker == lane.ship and damage > 0 and not lane.hit then
            local kind = WeaponDefs[weapon] and WeaponDefs[weapon].type
            if lane.key ~= "incense" or kind == "AircraftBomb" then
                lane.hit = true
                Spring.Echo("WR_FACTIONS air hit", lane.key, kind, damage)
            end
        end
    end
end

local acolyte, assisted, aerie
local function upgrade()
    if not acolyte then
        acolyte = finished("acolyte")
        if not acolyte then return end
        build(acolyte, "aerie", 3200, 1504)
        Spring.Echo("WR_FACTIONS Acolyte constructing Aerie")
    elseif not assisted then
        local site = Spring.GetTeamUnitsByDefs(0, def("aerie").id)[1]
        if not site then return end
        -- Assist only after the aircraft has visibly started the factory.
        for _, x in ipairs({2960, 3440}) do
            Spring.GiveOrderToUnit(spawn("scribe", x, 1504), CMD.REPAIR, {site}, {})
        end
        assisted = true
    elseif not aerie then
        aerie = finished("aerie")
        if not aerie then return end
        build(aerie, "judgement")
        Spring.Echo("WR_FACTIONS Aerie producing Judgement")
    end
end

local function verify(frame)
    Spring.AddTeamResource(0, "m", 500)
    Spring.AddTeamResource(0, "e", 900)
    if frame == 150 then
        build(spawn("spire", 768, 896), "ark")
        build(spawn("spire", 2128, 896), "incense")
        build(spawn("spire", 3200, 896), "acolyte")
        -- Exercise remaining airframes and their scripts without letting
        -- idle aircraft kill a target intended for a particular attack run.
        for i, key in ipairs({"mote", "petrel", "archon", "seraph", "eclipse", "oracle", "herald", "swift", "vesper"}) do
            local id = spawn(key, 768 + i * 300, 3328)
            assert(def(key).canFly, "grounded " .. key)
            assert(next(Spring.GetUnitPieceMap(id)), "empty model " .. key)
            if key == "archon" then
                assert(Spring.FindUnitCmdDesc(id, -def("basilica").id), "missing advanced air build route")
            end
        end
    end
    transport()
    upgrade()
    if combat() and not passengers[nextLoad] then return true end
    if frame >= deadline - 60 then
        error("stalled at " .. phase .. " #" .. nextLoad .. ", Aerie " .. tostring(aerie)
            .. ", bomber hit " .. tostring(attacks[1].hit) .. ", gunship hit " .. tostring(attacks[2].hit))
    end
end

local done
function gadget:GameFrame(frame)
    if done or frame < 150 or frame % 5 ~= 0 then return end
    local ok, result = pcall(verify, frame)
    if not ok or result then
        done = true
        Spring.Echo(ok and "WR_FACTIONS PASS aviation" or ("WR_FACTIONS FAIL " .. tostring(result)))
        Spring.SetGameRulesParam("wr_flight_done", 1)
    end
end
