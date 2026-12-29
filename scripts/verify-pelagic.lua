-- node scripts/verify-factions.mjs --pelagic
-- Supreme Isthmus v2.1. Supply resources and accelerate assembly only.
-- Movement, aiming, damage, transformation and ability timers run normally.
function gadget:GetInfo()
    return {name = "Pelagic Assembly verifier", layer = 500, enabled = true}
end

local deadline = 24000
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame >= deadline or Spring.GetGameRulesParam("wr_pelagic_done") then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

local prefix = "zzz_pelagic_"
local function def(key)
    return assert(UnitDefNames[prefix .. key], "missing " .. key)
end

local function owned(key)
    return Spring.GetTeamUnitsByDefs(0, def(key).id)
end

local function verifyRoster()
    assert(not UnitDefNames.zzz_column_marshal and not UnitDefNames.zzz_votive_commander, "other packs enabled")
    local commander = def("commander")
    assert(#owned("commander") == 1 and commander.customParams.iscommander
        and commander.armorType == UnitDefNames.armcom.armorType, "wrong commander")
    assert(commander.customParams.wr_faction == "The Pelagic Assembly", "wrong faction")
    local reached, count = {}, 0
    local function visit(unit)
        if reached[unit.id] then return end
        reached[unit.id], count = true, count + 1
        assert(unit.name:sub(1, #prefix) == prefix, "foreign unit " .. unit.name)
        assert(VFS.FileExists("objects3d/" .. unit.name .. ".s3o"), "missing model " .. unit.name)
        assert(VFS.FileExists("unitpics/" .. unit.name .. ".png")
            or VFS.FileExists("unitpics/" .. unit.name .. ".dds"), "missing icon " .. unit.name)
        for _, id in ipairs(unit.buildOptions) do visit(UnitDefs[id]) end
    end
    visit(commander)
    for id, unit in pairs(UnitDefs) do
        if unit.name:sub(1, #prefix) == prefix then
            assert(reached[id] or id == def("decoy").id or id == def("shrimp").id, "unreachable " .. unit.name)
        else
            for _, option in ipairs(unit.buildOptions) do
                assert(UnitDefs[option].name:sub(1, #prefix) ~= prefix, "leaked to " .. unit.name)
            end
        end
    end
    Spring.Echo("WR_FACTIONS Pelagic reachable", count)
end

local function spawn(key, x, z)
    local unit = def(key)
    if unit.isBuilding then
        assert(Spring.TestBuildOrder(unit.id, x, Spring.GetGroundHeight(x,z), z, 0) > 0, "bad site " .. key)
    end
    local id = assert(Spring.CreateUnit(unit.id, x, Spring.GetGroundHeight(x,z), z, 0, 0), key)
    Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {0}, {})
    return id
end

local function move(id, x, z)
    Spring.GiveOrderToUnit(id, CMD.MOVE, {x, Spring.GetGroundHeight(x,z), z}, {})
end

-- Each step creates a one-shot order and a predicate polled until success.
local queue, index, started, complete = {}, 1
local function step(name, start)
    queue[#queue+1] = {name=name, start=start}
end

local created = {}
function gadget:UnitCreated(id, unitDef, team, builder)
    if team == 0 and builder then created[builder] = id end
end

local currentBuilder
local function production(label, x, z)
    local units = {}
    step(label .. " placement", function()
        units.commander = owned("commander")[1]
        Spring.SetUnitPosition(units.commander, x-144, z)
        units.fusion = spawn("fusion", x-160, z+352)
        return function() return select(3, Spring.GetUnitResources(units.fusion)) > 0 end
    end)
    local function build(source, key, dx, dz)
        step(label .. " " .. source .. " -> " .. key, function()
            local builder, unit = units[source], def(key)
            assert(Spring.FindUnitCmdDesc(builder, -unit.id), "no build button " .. key)
            local params = {}
            if dx then
                params = {x+dx, Spring.GetGroundHeight(x+dx, z+dz), z+dz, 0}
                assert(Spring.TestBuildOrder(unit.id, unpack(params)) > 0, "invalid site " .. key)
            end
            Spring.SetUnitBuildSpeed(builder, 10000)
            currentBuilder = builder
            created[builder] = nil
            Spring.GiveOrderToUnit(builder, -unit.id, params, {})
            return function()
                local id = created[builder]
                if not id or Spring.GetUnitIsBeingBuilt(id) then return end
                assert(Spring.GetUnitDefID(id) == unit.id and next(Spring.GetUnitPieceMap(id)), key)
                if not units[key] then
                    units[key] = id
                    if not dx then
                        local bx, _, bz = Spring.GetUnitPosition(builder)
                        move(id, bx, bz + (key == "dreadnought" and 640 or 240))
                    end
                end
                return dx or Spring.GetUnitSeparation(id, builder, true) >= 135
            end
        end)
    end
    build("commander", "yard", 0, 0)
    build("yard", "tender")
    build("tender", "advanced", 192, 192)
    build("advanced", "architect")
    build("architect", "gantry", 384, 384)
    build("gantry", "dreadnought")
    build("tender", "air", 464, 0)
    build("air", "ray")
    build("architect", "air2", 720, 0)
    build("air2", "osprey")
    if label == "sea" then
        build("advanced", "angler")
        build("gantry", "shelf")
        -- The Shelf is a mobile builder. It lays down craft at a chosen
        -- launch site instead of queuing them on a stationary factory pad.
        build("shelf", "sandcrab", 608, 640)
        step("Shelf flight deck", function()
            return function()
                local planes = #owned("shrimp")
                assert(planes <= 4, "drone cap exceeded")
                return planes == 4
            end
        end)
    end
end

local attacker, target, hit
function gadget:UnitDamaged(id, _, _, damage, _, weapon, _, source)
    if id == target and source == attacker and damage > 0 and not hit then
        hit = weapon
        Spring.Echo("WR_FACTIONS Pelagic hit", WeaponDefs[weapon].type, damage)
    end
end

local function attack(label, shooter, slot, enemy, x, z)
    step(label, function()
        attacker = shooter()
        target = assert(Spring.CreateUnit(enemy, x, math.max(0, Spring.GetGroundHeight(x,z)), z, 2, 1), enemy)
        Spring.GiveOrderToUnit(target, CMD.FIRE_STATE, {0}, {})
        local spotted = {los=true, radar=true}
        Spring.SetUnitLosState(target, 0, spotted)
        Spring.SetUnitLosMask(target, 0, spotted)
        Spring.GiveOrderToUnit(attacker, CMD.ATTACK, {target}, {})
        return function()
            if not hit then return end
            local unit = UnitDefs[Spring.GetUnitDefID(attacker)]
            assert(hit == unit.weapons[slot].weaponDef, "wrong weapon " .. label)
            if Spring.ValidUnitID(target) then Spring.DestroyUnit(target, false, true) end
            Spring.GiveOrderToUnit(attacker, CMD.STOP, {}, {})
            hit, attacker, target = nil, nil, nil
            return true
        end
    end)
end

-- One Mudskipper must cross the beach under its own power in both directions.
local boat, wetSpeed
local function crossing(x, wet)
    step(wet == 1 and "enter water" or "return to land", function()
        move(boat, x, 6000)
        return function()
            local bx, _, bz = Spring.GetUnitPosition(boat)
            if (bx-x)^2 + (bz-6000)^2 > 80^2 or Spring.GetUnitRulesParam(boat, "pelagic_wet") ~= wet then return end
            local speed = Spring.GetUnitMoveTypeData(boat).maxSpeed
            Spring.Echo("WR_FACTIONS Mudskipper wet", wet, "max speed", speed)
            if wet == 1 then wetSpeed = speed else assert(speed < wetSpeed, "missing wet speed bonus") end
            return true
        end
    end)
end
attack("Mudskipper gun", function()
    boat = spawn("mudskipper", 5760, 6000)
    return boat
end, 1, "corsolar", 6000, 6000)
crossing(4480, 1)
attack("Mudskipper torpedo", function() return boat end, 2, "corcs", 4480, 6240)
attack("Mudskipper vs hovercraft", function() return boat end, 1, "armsh", 4480, 5760)
crossing(5760, 0)

local barnacle
for state = 1, 0, -1 do
    step("Barnacle deployed=" .. state, function()
        barnacle = barnacle or spawn("barnacle", 3296, 8096)
        assert(Spring.FindUnitCmdDesc(barnacle, 34581), "no deploy command")
        Spring.GiveOrderToUnit(barnacle, 34581, {}, {})
        return function() return Spring.GetUnitRulesParam(barnacle, "pelagic_deployed") == state end
    end)
    if state == 1 then
        attack("Barnacle anchored", function() return barnacle end, 1, "corsolar", 3296, 8352)
    end
end

local angler
step("Angler decoy", function()
    angler = spawn("angler", 10000, 9600)
    assert(Spring.FindUnitCmdDesc(angler, 34582), "no decoy command")
    Spring.GiveOrderToUnit(angler, 34582, {}, {})
    return function() return #owned("decoy") == 1 end
end)
step("decoy cooldown and expiry", function()
    Spring.GiveOrderToUnit(angler, 34582, {}, {})
    return function()
        local n = #owned("decoy")
        assert(n <= 1, "decoy cooldown failed")
        return n == 0
    end
end)

attack("Abyssal submerged", function() return spawn("abyssal", 4352, 4480) end, 1, "cormstor", 6304, 4480)
attack("Abyssal surface", function() return spawn("abyssal", 3520, 7680) end, 1, "cormstor", 1632, 7680)
production("land", 7360, 2752)
production("sea", 4672, 1664)

local silo
step("Stormbreak interceptors", function()
    assert(Spring.GetUnitStockpile(silo) > 0, "no interceptor ready")
    return function() return true end
end)

local function verify(frame)
    if frame == 150 then
        verifyRoster()
        Spring.SetTeamResource(0, "ms", 100000)
        Spring.SetTeamResource(0, "es", 500000)
        silo = spawn("stormbreak", 4800, 8560)
        Spring.GiveOrderToUnit(silo, CMD.STOCKPILE, {}, {})
    end
    Spring.AddTeamResource(0, "m", 40000)
    Spring.AddTeamResource(0, "e", 200000)
    local current = queue[index]
    if not complete then
        Spring.Echo("WR_FACTIONS Pelagic checking", current.name)
        started, complete = frame, current.start()
    end
    if frame - started >= 1800 or frame >= deadline - 15 then
        if currentBuilder then
            Spring.Echo("WR_FACTIONS Builder position", Spring.GetUnitPosition(currentBuilder))
            local product = created[currentBuilder]
            if product then Spring.Echo("WR_FACTIONS Product position", Spring.GetUnitPosition(product)) end
        end
        error("stalled at " .. current.name)
    end
    if complete() then
        complete, index = nil, index+1
        return index > #queue
    end
end

function gadget:GameFrame(frame)
    if frame < 150 or frame % 5 ~= 0 then return end
    local ok, done = pcall(verify, frame)
    if not ok or done then
        Spring.Echo(ok and "WR_FACTIONS PASS" or ("WR_FACTIONS FAIL " .. tostring(done)))
        Spring.SetGameRulesParam("wr_pelagic_done", 1)
        gadgetHandler:RemoveGadget(self)
    end
end
