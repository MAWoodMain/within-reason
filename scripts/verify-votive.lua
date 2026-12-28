-- Isolated acceptance checks. Factory orders receive resources to isolate
-- production and launch failures. Use --balance for unassisted pacing.
function gadget:GetInfo()
    return { name = "The Order of the Last Toll verifier", layer = 500, enabled = true }
end

local prefix = "zzz_votive_"
local commander = prefix .. "commander"
local sea = Game.mapName:find("Supreme Isthmus", 1, true)
local timeout = 10500
if not gadgetHandler:IsSyncedCode() then
    local sent
    function gadget:Update()
        if sent or Spring.GetGameFrame() > 0 then return end
        if VFS.FileExists("luarules/configs/zzz_verify_picker.lua") then
            sent = true
            local check = VFS.Include("luarules/configs/zzz_verify_picker.lua")
            local ok, err = pcall(check, "The Order of the Last Toll", "Dust Column", UnitDefNames[commander])
            if not ok then Spring.Echo("WR_FACTIONS FAIL picker", err) end
            return
        end
        local side = select(5, Spring.GetTeamInfo(0, false))
        if side:lower() == "cortex" then
            sent = true
            Spring.Echo("WR_FACTIONS select Votive")
            Spring.SendLuaRulesMsg("changeStartUnit" .. UnitDefNames[commander].id)
        end
    end
    function gadget:GameFrame(frame)
        if frame == 1 and Spring.GetMyPlayerID() == 0 then
            Spring.SendCommands("setminspeed 20", "setmaxspeed 20")
        end
        if frame >= timeout or Spring.GetGameRulesParam("wr_votive_done") == 1 then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

local owned = {}
local function definition(key)
    return assert(UnitDefNames[prefix .. key], "missing " .. key)
end

local function remember(key, id)
    assert(id, "missing spawn " .. key)
    owned[key] = id
    for _, target in ipairs(definition(key).buildOptions) do
        assert(Spring.FindUnitCmdDesc(id, -target), key .. " lacks command " .. UnitDefs[target].name)
    end
end

local function verifyStarts()
    local expected = sea and {commander, "corcom"} or {commander, "armcom", "corcom", "legcom"}
    local marshal = "zzz_column_marshal"
    if Spring.GetModOptions().wr_verify_both then
        expected[5] = marshal
    else
        assert(not UnitDefNames[marshal], "Dust Column leaked into the solo test")
    end
    for i, name in ipairs(expected) do
        local team = i - 1
        local _, leader, _, ai, side = Spring.GetTeamInfo(team, false)
        local units = Spring.GetTeamUnitsByDefs(team, UnitDefNames[name].id)
        assert(#units == 1, "wrong spawn for " .. name)
        if team ~= 0 or side:lower() ~= "cortex" then
            assert(Spring.GetSideData(side) == name, "side mismatch " .. side)
        end
        if name == commander or name == marshal then
            local _, active, spectator, slot = Spring.GetPlayerInfo(leader, false)
            assert(not ai and active and not spectator and slot == team, "missing human for " .. name)
            local valid = "|" .. Spring.GetTeamRulesParam(team, "validStartUnits") .. "|"
            for _, choice in ipairs({commander, marshal}) do
                local def = UnitDefNames[choice]
                if def then
                    assert(valid:find("|" .. def.id .. "|", 1, true), "missing picker entry " .. choice)
                end
            end
        end
        if team == 0 then remember("commander", units[1]) end
        Spring.Echo("WR_FACTIONS spawn " .. side .. " " .. name)
    end
    local def = definition("commander")
    assert(def.customParams.iscommander and def.armorType == UnitDefNames.armcom.armorType, "commander rules")
    assert(def.customParams.wr_faction == "The Order of the Last Toll", "wrong faction name")
end

local function verifyTree()
    local reached, count = {}, 0
    local function visit(def)
        if reached[def.id] then return end
        reached[def.id], count = true, count + 1
        assert(def.name:sub(1, #prefix) == prefix, "foreign option " .. def.name)
        assert(VFS.FileExists("unitpics/" .. def.name .. ".png"), "missing icon " .. def.name)
        for _, id in ipairs(def.buildOptions) do visit(UnitDefs[id]) end
    end
    visit(definition("commander"))
    -- Basic engineers must still build an advanced factory before a mine
    -- upgrade or a reactor. The Bishop retains offshore extraction.
    for _, builder in ipairs({"commander", "deacon", "tinker", "acolyte", "ferryman", "warden",
                              "prelate", "archon", "bishop"}) do
        local menu = {}
        for _,id in ipairs(definition(builder).buildOptions) do menu[UnitDefs[id].name] = true end
        local advanced = builder == "prelate" or builder == "archon"
        assert((menu[prefix .. "moho"] or false) == (advanced or builder == "bishop"), builder .. " mine tier")
        assert((menu[prefix .. "reactor"] or false) == advanced, builder .. " power tier")
    end
    for id, def in pairs(UnitDefs) do
        if not reached[id] then
            assert(def.name:sub(1, #prefix) ~= prefix, "unreachable " .. def.name)
            for _, target in ipairs(def.buildOptions) do
                assert(not reached[target], def.name .. " leaked " .. UnitDefs[target].name)
            end
        end
    end
    for _, path in ipairs(VFS.DirList("objects3d", "zzz_votive_*.s3o")) do
        assert(UnitDefNames[path:match("(zzz_votive_[%w_]+)%.s3o$")], "orphaned model " .. path)
    end
    assert(count == 92, "expected 92 Order units, found " .. count)
    Spring.Echo("WR_FACTIONS reachable", count)
end

local function landSetup()
    -- Full Metal Plate provides uniform metal. Separate extractors so they
    -- have independent yields. Spawn other non-production models for LUS checks.
    for i, key in ipairs({"mex", "moho", "solar", "reactor", "tower", "radar", "runner",
                          "chime", "organ", "spire"}) do
        local x, z = 1100 + i % 5 * 360, 1450 + math.floor(i / 5) * 360
        remember(key, Spring.CreateUnit(prefix .. key, x, Spring.GetGroundHeight(x, z), z, 0, 0))
    end
end

local function verifyIncome()
    local mex = Spring.GetUnitResources(owned.mex)
    local moho = Spring.GetUnitResources(owned.moho)
    local _, _, solar = Spring.GetUnitResources(owned.solar)
    local _, _, reactor = Spring.GetUnitResources(owned.reactor)
    Spring.Echo(string.format("WR_FACTIONS income mex=%.2f moho=%.2f solar=%.2f reactor=%.2f",
        mex, moho, solar, reactor))
    assert(mex > 0 and moho > mex and solar > 0 and reactor > solar, "income failed")
end

local function seaSetup()
    local dock, tide = definition("dock"), definition("tide")
    for z = 256, Game.mapSizeZ - 768, 128 do
        for x = 256, Game.mapSizeX - 256, 128 do
            if Spring.GetGroundHeight(x,z) < -60 and Spring.GetGroundHeight(x,z+400) < -60
                and Spring.TestBuildOrder(dock.id, x, 0, z, 0) == 2
                and Spring.TestBuildOrder(tide.id, x+160, 0, z, 0) == 2 then
                remember("dock", Spring.CreateUnit(dock.id, x, 0, z, 0, 0))
                remember("tide", Spring.CreateUnit(tide.id, x+160, 0, z, 0, 0))
                Spring.Echo("WR_FACTIONS naval placement", x, z)
                return
            end
        end
    end
    error("no naval placement")
end

local steps = sea and {{"dock", "cutter"}, {"dock", "diver"}} or {
    {"commander", "chapel", 128, 0},
    {"chapel", "deacon"},
    {"chapel", "cantor"},
    {"deacon", "forge", 176, 0},
    {"forge", "toller"},
    {"spire", "swift"},
    {"spire", "vesper"},
}
local targets = {cantor = "corsolar", swift = "corape", vesper = "cormstor", cutter = "corcs", diver = "corsub"}
local current, started, target, hit = 1
function gadget:UnitDamaged(id, _, _, damage, _, _, _, attacker)
    if id ~= target then return end
    local key = steps[current][2]
    if attacker == owned[key] and damage > 0 and not hit then
        Spring.Echo("WR_FACTIONS " .. key .. " hit", damage)
        hit = true
    end
end

local function production(frame)
    local source, key, dx, dz = unpack(steps[current])
    local builder, def = owned[source], definition(key)
    if not started then
        local params = {}
        if dx then
            local x, _, z = Spring.GetUnitPosition(builder)
            x, z = x + dx, z + dz
            params = {x, Spring.GetGroundHeight(x,z), z, 0}
            assert(Spring.TestBuildOrder(def.id, unpack(params)) > 0, "bad site " .. key)
        end
        Spring.GiveOrderToUnit(builder, -def.id, params, {})
        if key == "forge" then Spring.GiveOrderToUnit(owned.commander, CMD.GUARD, {builder}, {}) end
        started = frame
    end
    local id = Spring.GetTeamUnitsByDefs(0, def.id)[1]
    if not id or Spring.GetUnitIsBeingBuilt(id) then return end
    if not owned[key] then
        remember(key, id)
        Spring.Echo("WR_FACTIONS built", key, (frame - started) / 30, "seconds")
        if not dx then
            local x, _, z = Spring.GetUnitPosition(builder)
            Spring.GiveOrderToUnit(id, CMD.MOVE, {x, math.max(0, Spring.GetGroundHeight(x,z+180)), z+180}, {})
        end
    end
    if not dx and Spring.GetUnitSeparation(builder, id, true) < 130 then return end
    if targets[key] and not target then
        local x, _, z = Spring.GetUnitPosition(id)
        local y = sea and 0 or Spring.GetGroundHeight(x, z+225)
        target = assert(Spring.CreateUnit(targets[key], x, y, z+225, 2, 1))
        Spring.GiveOrderToUnit(target, CMD.FIRE_STATE, {0}, {})
        if key == "swift" then
            Spring.GiveOrderToUnit(target, CMD.MOVE, {x+280, y, z+225}, {})
        end
        Spring.GiveOrderToUnit(id, CMD.ATTACK, {target}, {})
    end
    if targets[key] and not hit then return end
    if target and Spring.ValidUnitID(target) then Spring.DestroyUnit(target, false, true) end
    target, hit = nil, nil
    Spring.Echo("WR_FACTIONS ready", key)
    current, started = current + 1, nil
    return current > #steps
end

local function verify(frame)
    if frame == 10 then
        verifyStarts()
        verifyTree()
    end
    if frame < 150 then return end
    if frame == 150 then
        if sea then seaSetup() else landSetup() end
    end
    if frame == 450 and not sea then verifyIncome() end
    if frame >= timeout - 30 then error("stalled at " .. steps[current][2]) end
    Spring.AddTeamResource(0, "m", 500)
    Spring.AddTeamResource(0, "e", 500)
    return production(frame)
end

local done
function gadget:GameFrame(frame)
    if done or frame % 10 ~= 0 then return end
    local ok, result = pcall(verify, frame)
    if not ok or result then
        done = true
        Spring.Echo(ok and "WR_FACTIONS PASS" or ("WR_FACTIONS FAIL " .. tostring(result)))
        Spring.SetGameRulesParam("wr_votive_done", 1)
    end
end
