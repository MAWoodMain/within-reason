-- npm run verify:factions -- --union --exercise=flight
-- Test actual damage, reconnaissance and an armed landing on Supreme Isthmus.
function gadget:GetInfo()
    return {name = "Union air strikes", layer = 500, enabled = true}
end

local deadline = 2400
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setmaxspeed 30", "setminspeed 30") end
        if frame > deadline or Spring.GetGameRulesParam("flight_done") then Spring.SendCommands("quitforce") end
    end
    return
end

local function spawn(name, x, z, team)
    local def = assert(UnitDefNames[name], name)
    local y = math.max(0, Spring.GetGroundHeight(x,z)) + (def.canFly and 150 or 0)
    return assert(Spring.CreateUnit(def.id, x,y,z, team == 0 and 1 or 3, team), name)
end

local function aircraft(key,x,z)
    return spawn("zzz_union_"..key, x, z, 0)
end

local strikes, flights, passed = {}, {}, {}
local function check(key, evidence)
    if passed[key] then return end
    Spring.Echo("WR_FACTIONS flight", key, evidence)
    passed[key] = true
end

local function strike(key, enemy, x, z)
    local plane = aircraft(key, x-950, z)
    local target = spawn(enemy, x, z, 1)
    Spring.GiveOrderToUnit(plane, CMD.ATTACK, {target}, {})
    strikes[plane] = {key = key, target = target}
end

function gadget:UnitDamaged(id, _, _, damage, emp, weapon, _, attacker)
    local strike = strikes[attacker]
    if strike and strike.target == id and damage > 0 and not emp and weapon and weapon >= 0 then
        check(strike.key, WeaponDefs[weapon].name.." hit for "..math.ceil(damage))
    end
end

local function scout(key, sensor, z)
    local target = spawn("armtide", 8000, z, 1)
    local plane = aircraft(key, 4600, z)
    assert(not Spring.GetUnitLosState(target, 0)[sensor], "already detected "..key)
    Spring.GiveOrderToUnit(plane, CMD.MOVE, {8000, 150, z}, {})
    flights[key] = {target = target, sensor = sensor}
end

local carrier, cargo, unloading
local function deploy()
    strike("fig", "armca", 2800, 2800)
    strike("hawk", "armca", 9400, 7600)
    strike("lance", "armsy", 4800, 1400)
    for i, key in ipairs({"thund", "pnix", "kam", "fryer"}) do
        local z = 2500 + i*900
        local x = 6144
        assert(Spring.GetGroundHeight(x, z) >= 0, "bad land site "..key)
        strike(key, "armmstor", x, z)
    end
    scout("peep", "los", 1300)
    scout("awac", "radar", 8900)
    carrier = aircraft("atlas", 5500, 5000)
    cargo = spawn("zzz_union_pw", 5650, 5000, 0)
    strikes[cargo] = {key = "atlas", target = spawn("armmstor", 6600, 5000, 1)}
    Spring.GiveOrderToUnit(carrier, CMD.LOAD_UNITS, {cargo}, {})
end

local function landing()
    if not unloading and Spring.GetUnitTransporter(cargo) == carrier then
        unloading = true
        Spring.GiveOrderToUnit(carrier, CMD.UNLOAD_UNITS, {6440, Spring.GetGroundHeight(6440,5000), 5000, 100}, {})
    elseif unloading and not Spring.GetUnitTransporter(cargo) then
        local x = Spring.GetUnitPosition(cargo)
        if x and x > 6200 then
            Spring.GiveOrderToUnit(cargo, CMD.ATTACK, {strikes[cargo].target}, {})
            carrier = nil
        end
    end
end

function gadget:GameFrame(frame)
    if frame == 150 then deploy() end
    if frame < 150 or frame % 10 ~= 0 then return end
    for key, flight in pairs(flights) do
        if not passed[key] and Spring.GetUnitLosState(flight.target,0)[flight.sensor] then
            check(key, flight.sensor.." contact")
        end
    end
    if carrier then landing() end
    for _, test in pairs(strikes) do
        if not passed[test.key] then return end
    end
    if not carrier and passed.peep and passed.awac then
        Spring.Echo("WR_FACTIONS PASS aircraft combat, spotting and armed landing")
        Spring.SetGameRulesParam("flight_done", 1)
        gadgetHandler:RemoveGadget(self)
    end
end
