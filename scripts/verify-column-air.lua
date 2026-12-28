-- Isolated Full Metal Plate test. Both runways produce real aircraft while
-- an infantryman and a tank wait for two separate lifts.
function gadget:GetInfo()
    return { name = "Dust Column aviation verifier", layer = 500, enabled = true }
end

local deadline = 6400
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame >= deadline or Spring.GetGameRulesParam("wr_air_done") then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

local function spawn(name, x, z, team)
    return assert(Spring.CreateUnit(name, x, Spring.GetGroundHeight(x,z), z, 0, team or 0), name)
end

local function build(factory, name)
    local id = UnitDefNames[name].id
    assert(Spring.FindUnitCmdDesc(factory, -id), "missing production command " .. name)
    Spring.GiveOrderToUnit(factory, -id, {}, {})
end

local function finished(name)
    local unit = Spring.GetTeamUnitsByDefs(0, UnitDefNames[name].id)[1]
    if unit and not Spring.GetUnitIsBeingBuilt(unit) then return unit end
end

local passengers = {
    {name = "zzz_dust_rebel", z = 1500},
    {name = "zzz_dust_scorpion", z = 2050},
}
local nextPassenger, phase = 1, "production"
local lifter, aerodrome, forge, hornet, target, strike
local function transport(frame)
    local cargo = passengers[nextPassenger]
    if not cargo then return end
    if phase == "production" then
        lifter = finished("zzz_column_air_lifter")
        if not lifter then return end
        Spring.Echo("WR_FACTIONS air built Lifter", (frame-150)/30, "seconds")
        phase = "pickup"
    end
    if phase == "pickup" then
        Spring.GiveOrderToUnit(lifter, CMD.LOAD_UNITS, {cargo.id}, {})
        phase = "loading"
    elseif phase == "loading" then
        if Spring.GetUnitTransporter(cargo.id) ~= lifter then return end
        Spring.Echo("WR_FACTIONS air loaded", cargo.name)
        Spring.GiveOrderToUnit(lifter, CMD.UNLOAD_UNITS,
            {2000, Spring.GetGroundHeight(2000, cargo.z), cargo.z, 125}, {})
        phase = "delivery"
    elseif phase == "delivery" then
        if Spring.GetUnitTransporter(cargo.id) then return end
        local x, _, z = Spring.GetUnitPosition(cargo.id)
        assert(x and math.abs(x-2000) < 220 and math.abs(z-cargo.z) < 220, "incorrect drop")
        Spring.Echo("WR_FACTIONS air unloaded", cargo.name, x, z)
        nextPassenger, phase = nextPassenger + 1, "pickup"
    end
end

local function advanced(frame)
    if not forge then
        forge = finished("zzz_column_air_forge")
        if not forge then return end
        Spring.Echo("WR_FACTIONS air built Forge", (frame-150)/30, "seconds")
        local id = UnitDefNames.zzz_column_base_depot.id
        assert(Spring.FindUnitCmdDesc(forge, -id), "Forge cannot construct depots")
        Spring.GiveOrderToUnit(forge, -id, {2800, Spring.GetGroundHeight(2800,1400), 1400, 0}, {})
        build(aerodrome, "zzz_column_air_hornet")
    elseif not hornet then
        hornet = finished("zzz_column_air_hornet")
        if not hornet then return end
        target = spawn("corsolar", 3456, 1408, 1)
        Spring.GiveOrderToUnit(hornet, CMD.ATTACK, {target}, {})
    elseif not strike then
        local hp, max = Spring.GetUnitHealth(target)
        if not hp or hp < max then
            strike = true
            Spring.Echo("WR_FACTIONS air Hornet hit", hp, max)
        end
    end
end

local function tick(frame)
    Spring.AddTeamResource(0, "m", 500)
    Spring.AddTeamResource(0, "e", 900)
    if frame == 150 then
        for _, cargo in ipairs(passengers) do cargo.id = spawn(cargo.name, 1408, cargo.z) end
        build(spawn("zzz_column_airstrip", 1344, 1024), "zzz_column_air_lifter")
        aerodrome = spawn("zzz_column_aerodrome", 3008, 1024)
        build(aerodrome, "zzz_column_air_forge")
    end
    transport(frame)
    advanced(frame)
    if strike and nextPassenger > #passengers and finished("zzz_column_base_depot") then
        Spring.Echo("WR_FACTIONS PASS aviation")
        return true
    end
    if frame >= deadline - 60 then
        error("timeout: transport " .. phase .. " #" .. nextPassenger ..
            ", Forge " .. tostring(forge) .. ", depot " .. tostring(finished("zzz_column_base_depot")) ..
            ", Hornet " .. tostring(hornet) .. ", hit " .. tostring(strike))
    end
end

function gadget:GameFrame(frame)
    if frame < 150 or frame % 5 ~= 0 then return end
    local ok, done = pcall(tick, frame)
    if not ok then Spring.Echo("WR_FACTIONS FAIL aviation", done) end
    if done or not ok then
        Spring.SetGameRulesParam("wr_air_done", 1)
        gadgetHandler:RemoveGadget(self)
    end
end
