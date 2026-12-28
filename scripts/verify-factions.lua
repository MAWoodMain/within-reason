function gadget:GetInfo()
    return { name = "Faction verifier", layer = 500, enabled = true }
end

if not gadgetHandler:IsSyncedCode() then
    local sent
    function gadget:Update()
        if sent or Spring.GetGameFrame() > 0 then return end
        if UnitDefNames.zzz_fixture_commander then
            sent = true
            local ok, err = pcall(VFS.Include("luarules/configs/zzz_verify_picker.lua"))
            if not ok then Spring.Echo("WR_FACTIONS FAIL picker", err) end
            return
        end
        local side = select(5, Spring.GetTeamInfo(0, false))
        if side:lower() == "cortex" then
            sent = true
            Spring.Echo("WR_FACTIONS select Marshal")
            Spring.SendLuaRulesMsg("changeStartUnit" .. UnitDefNames.zzz_column_marshal.id)
        end
    end
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame == 7800 then Spring.SendCommands("quitforce") end
    end
    return
end

local function check(ok, message)
    if not ok then
        gadgetHandler:RemoveGadget(gadget)
        error("WR_FACTIONS FAIL " .. message)
    end
end

local function canBuild(builder, name)
    local id = UnitDefNames[name].id
    for _, option in ipairs(UnitDefNames[builder].buildOptions) do
        if id == option then return true end
    end
end

local function verifyStarts()
    local commanders = {"zzz_column_marshal", "armcom", "corcom", "legcom"}
    local fixture = UnitDefNames.zzz_fixture_commander
    if fixture then commanders[5] = fixture.name end
    for i, name in ipairs(commanders) do
        local team = i - 1
        local side = select(5, Spring.GetTeamInfo(team, false))
        local units = Spring.GetTeamUnitsByDefs(team, UnitDefNames[name].id)
        check(#units == 1, "wrong spawn for " .. side)
        if team ~= 0 or side ~= "cortex" then
            check(Spring.GetSideData(side) == name, "wrong side for " .. side)
        end
        Spring.Echo("WR_FACTIONS spawn " .. side .. " " .. name)
    end
    check(UnitDefNames.zzz_column_marshal.armorType == UnitDefNames.armcom.armorType, "commander armor")
    check(UnitDefNames.zzz_column_marshal.customParams.iscommander, "commander death rules")
    local valid = "|" .. Spring.GetTeamRulesParam(0, "validStartUnits") .. "|"
    check(valid:find("|" .. UnitDefNames.zzz_column_marshal.id .. "|", 1, true), "missing picker entry")
    if fixture then
        check(valid:find("|" .. fixture.id .. "|", 1, true), "missing second picker entry")
    end
    for _, name in ipairs({"armlab", "corlab", "leglab"}) do
        check(not canBuild(name,"zzz_dust_rebel"), name .. " gained infantry")
    end
    check(canBuild("zzz_column_engineer","zzz_dust_scud_storm"), "missing strategic weapon")
    check(canBuild("zzz_column_motor_pool","zzz_dust_quad_cannon"), "missing AA")
end

-- Normal opening economy, then supply the late tech test to isolate production time.
local steps = {
    {"zzz_column_marshal", "zzz_column_barracks", 128, 0},
    {"zzz_column_barracks", "zzz_column_worker"},
    {"zzz_column_barracks", "zzz_dust_rebel"},
    {"zzz_column_worker", "zzz_column_arsenal", 160, 0},
    {"zzz_column_arsenal", "zzz_column_engineer"},
    {"zzz_column_arsenal", "zzz_dust_marauder"},
    {"zzz_column_marshal", "zzz_column_motor_pool", -220, 180},
    {"zzz_column_motor_pool", "zzz_dust_quad_cannon"},
}
local current, started = 1, nil
function gadget:GameFrame(frame)
    if frame == 10 then verifyStarts() end
    if frame < 150 or frame % 10 ~= 0 or current > #steps then return end
    if current > 3 then
        Spring.AddTeamResource(0, "m", 500)
        Spring.AddTeamResource(0, "e", 500)
    end
    local source, target, dx, dz = unpack(steps[current])
    local def = UnitDefNames[target].id
    if not started then
        local builder = Spring.GetTeamUnitsByDefs(0, UnitDefNames[source].id)[1]
        check(builder and Spring.FindUnitCmdDesc(builder,-def), "missing command " .. target)
        local params = {}
        if dx then
            local x, _, z = Spring.GetUnitPosition(builder)
            x, z = x + dx, z + dz
            params = {x, Spring.GetGroundHeight(x,z), z, 0}
            check(Spring.TestBuildOrder(def,unpack(params)) > 0, "bad placement " .. target)
        end
        Spring.GiveOrderToUnit(builder, -def, params, {})
        if target == "zzz_column_arsenal" then
            local marshal = Spring.GetTeamUnitsByDefs(0, UnitDefNames.zzz_column_marshal.id)[1]
            Spring.GiveOrderToUnit(marshal, CMD.GUARD, {builder}, {})
        end
        started = frame
    end
    for _, id in ipairs(Spring.GetTeamUnitsByDefs(0,def)) do
        if not Spring.GetUnitIsBeingBuilt(id) then
            Spring.Echo("WR_FACTIONS built " .. target .. " in " .. (frame-started)/30 .. "s")
            started, current = nil, current + 1
            if current > #steps then Spring.Echo("WR_FACTIONS PASS") end
            return
        end
    end
end
