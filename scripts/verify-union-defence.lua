-- npm run verify:factions -- --union --exercise=defence
-- Six firing lanes, a shield under bombardment and two simultaneous strikes.
function gadget:GetInfo()
    return {name = "Union land defence trials", layer = 500, enabled = true}
end

local deadline = 210 * Game.gameSpeed
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 40", "setmaxspeed 40") end
        if frame >= deadline or Spring.GetGameRulesParam("union_defence_done") then Spring.SendCommands("quitforce") end
    end
    return
end

local function spawn(name, x, z, team)
    local id = assert(Spring.CreateUnit(name, x, Spring.GetGroundHeight(x,z), z, 0, team), name)
    local vision = {los = true, radar = true}
    Spring.SetUnitLosState(id, 1 - team, vision)
    Spring.SetUnitLosMask(id, 1 - team, vision)
    return id
end

local function stock(key, x, z, team)
    local def = UnitDefNames["zzz_union_"..key]
    local id = spawn(def.name, x, z, team)
    local weapon = def.weapons[1].weaponDef
    if gadgetHandler.RegisterProjectile then gadgetHandler:RegisterProjectile(weapon)
    else Script.SetWatchProjectile(weapon, true) end
    Spring.GiveOrderToUnit(id, CMD.STOCKPILE, {}, {})
    return id
end

local lanes, names = {}, {"llt","hlt","guard","brtha","rl","flak"}
local gate, previous, blocked, protected, exposed, amd, silo, second
local launch, missile, counter, intercepted, hit
local function setup()
    for team = 0, 1 do
        Spring.SetTeamResource(team, "ms", 50000)
        Spring.SetTeamResource(team, "es", 500000)
    end
    for i, key in ipairs(names) do
        local z = 1200 + i*1200
        local gun = spawn("zzz_union_"..key, 1800, z, 0)
        local target = spawn(i>4 and "armbrawl" or "armmstor", 1800+({290,400,850,1800,480,470})[i], z, 1)
        Spring.GiveOrderToUnit(target, CMD.FIRE_STATE, {0}, {})
        Spring.GiveOrderToUnit(gun, CMD.ATTACK, {target}, {})
        lanes[gun] = {key=key, target=target}
    end
    gate = spawn("zzz_union_gate", 6000, 2400, 0)
    local battery = spawn("armguard", 7000, 2400, 1)
    Spring.GiveOrderToUnit(battery, CMD.ATTACK, {gate}, {})

    protected = spawn("armsolar", 6000, 5800, 0)
    exposed = spawn("armsolar", 6000, 9400, 0)
    amd = stock("amd", 6500, 5800, 0)
    silo = stock("silo", 10300, 5800, 1)
    second = stock("silo", 10300, 9400, 1)
end

function gadget:UnitDamaged(id, _, _, damage, _, _, _, attacker)
    if damage <= 0 then return end
    local lane = lanes[attacker]
    if lane and lane.target == id and not lane.hit then
        lane.hit = true
        Spring.Echo("WR_FACTIONS first hit", lane.key, damage)
    elseif id == exposed and attacker == second and not hit then
        hit = true
        Spring.Echo("WR_FACTIONS silo damage", damage)
    end
end

function gadget:ProjectileCreated(pid, owner)
    if owner == silo then missile = pid end
    if owner == amd then counter = Spring.GetGameFrame() end
end

function gadget:ProjectileDestroyed(pid)
    if pid == missile then intercepted = Spring.GetGameFrame() end
end

local function tick(frame)
    if frame == 150 then setup() end
    for team = 0, 1 do
        Spring.AddTeamResource(team, "m", 5000)
        Spring.AddTeamResource(team, "e", 500000)
    end
    if not blocked then
        local active, energy = Spring.GetUnitShieldState(gate)
        if active and previous and energy < previous then
            blocked = true
            Spring.Echo("WR_FACTIONS gate absorbed shell", previous, energy)
        end
        previous = energy
    end
    if not launch and Spring.GetUnitStockpile(silo)>0 and Spring.GetUnitStockpile(second)>0 and Spring.GetUnitStockpile(amd)>0 then
        launch = frame
        Spring.GiveOrderToUnit(silo, CMD.ATTACK, {Spring.GetUnitPosition(protected)}, {})
        Spring.GiveOrderToUnit(second, CMD.ATTACK, {Spring.GetUnitPosition(exposed)}, {})
        Spring.Echo("WR_FACTIONS stocked", frame)
    end
    if frame >= deadline-30 or (hit and intercepted and frame > intercepted+90) then
        for _, lane in pairs(lanes) do assert(lane.hit, lane.key.." failed to hit") end
        assert(blocked, "gate did not absorb shell")
        assert(launch and hit, "silo failed to damage exposed target")
        assert(counter and intercepted and counter <= intercepted, "amd interception failed")
        local hp, max = Spring.GetUnitHealth(protected)
        assert(hp and hp == max, "defended target damaged")
        Spring.Echo("WR_FACTIONS PASS six firing lanes, gate, silo and amd", launch, counter, intercepted)
        return true
    end
end

function gadget:GameFrame(frame)
    if frame < 150 or frame%5 ~= 0 then return end
    local ok, done = pcall(tick, frame)
    if not ok then Spring.Echo("WR_FACTIONS FAIL defence", done) end
    if done or not ok then
        Spring.SetGameRulesParam("union_defence_done", 1)
        gadgetHandler:RemoveGadget(self)
    end
end
