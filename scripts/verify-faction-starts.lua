-- Two human defenders choose different sides before BAR spawns the commanders.
local first = pelagic and "zzz_pelagic_commander" or union and "zzz_union_foreman" or "zzz_votive_commander"

function gadget:GetInfo()
    return { name = "Verify faction deployment", layer = 19, enabled = true }
end

if not gadgetHandler:IsSyncedCode() then
    local sent
    function gadget:Update()
        if sent or Spring.GetGameFrame() > 0 then return end
        sent = true
        local click = VFS.Include("luarules/configs/zzz_verify_picker.lua")
        local commander = UnitDefNames[first]
        local ok, err = pcall(click, commander.customParams.wr_faction, "Dust Column", commander)
        if not ok then Spring.Echo("WR_FACTIONS FAIL picker", err) end
    end
    function gadget:GameFrame(frame)
        if frame == 1 and Spring.GetMyPlayerID() == 0 then
            Spring.SendCommands("setminspeed 20", "setmaxspeed 20")
        end
        if frame == 150 then Spring.SendCommands("quitforce") end
    end
    return
end

local function requireUnit(team, name)
    local def = assert(UnitDefNames[name], "missing definition " .. name)
    return assert(Spring.GetTeamUnitsByDefs(team, def.id)[1], "team " .. team .. " missing " .. name)
end

-- Move the commanders into deep water before Tier Start's layer 20.
local function offshore(id)
    for z = 768, Game.mapSizeZ - 768, 256 do
        for x = 768, Game.mapSizeX - 768, 256 do
            local clear = true
            for dz = -448, 448, 112 do
                for dx = -448, 448, 112 do
                    if Spring.GetGroundHeight(x + dx, z + dz) > -40 then clear = false end
                end
            end
            if clear and #Spring.GetUnitsInCylinder(x, z, 1600) == 0 then
                Spring.SetUnitPosition(id, x, z)
                return
            end
        end
    end
    error("no deep water site")
end

local function check(team, prefix, commander, gantry, units)
    local count = 0
    for _, id in ipairs(Spring.GetTeamUnits(team)) do
        local def = UnitDefs[Spring.GetUnitDefID(id)]
        if def.customParams.iscommander then count = count + 1 end
        if def.isFactory then assert(def.name:find(prefix, 1, true) == 1, def.name) end
    end
    assert(count == 1, "expected one commander")
    requireUnit(team, prefix .. commander)
    if not units then return end
    for _, suffix in ipairs(units) do
        local id = requireUnit(team, prefix .. suffix)
        -- The Assembly shares its factories and economy between land and
        -- sea. Names alone would also pass after a landlocked fallback.
        if prefix == "zzz_pelagic_" then
            local x, _, z = Spring.GetUnitPosition(id)
            local coastalWater = scenario == "coast" and (suffix == "yard" or suffix == "advanced"
                or suffix == "architect" or suffix == "nano")
            assert((Spring.GetGroundHeight(x, z) < 0) == (scenario == "sea" or coastalWater), "wrong terrain for " .. suffix)
        end
    end
    if scenario == "t4" then
        requireUnit(team, "zzz_eco_t4_singularity_reactor")
        local apex = requireUnit(team, "zzz_eco_t3_constructor")
        assert(Spring.FindUnitCmdDesc(apex, -UnitDefNames[prefix .. gantry].id), "Apex lacks " .. gantry)
        assert(not Spring.FindUnitCmdDesc(apex, -UnitDefNames.armshltx.id), "Apex leaked Armada")
    end
    local target = ({t2 = 2500, sea = 2500, coast = 2500, t3 = 8000, scav = 8000, t4 = 25000})[scenario]
    local metal, storage = Spring.GetTeamResources(team, "metal")
    assert(storage * 0.9 >= target and metal >= target, "starting metal capped for " .. prefix)
    local _, _, _, income = Spring.GetTeamResources(team, "energy")
    assert(income > 500, "insufficient energy for " .. prefix)
end

local function verify()
    local order, dust
    if scenario == "siege" then
        assert(Spring.GetTeamLuaAI(2) == "RaptorsAI")
    elseif scenario == "glasswake" then
        assert(Spring.GetGameRulesParam("gw_commanders") == 2, "Glasswake defender count")
    elseif scenario == "sea" then
        order = {"dock", "harbor", "bishop", "current", "anchor", "font", "mill"}
        dust = {"wharf", "drydock", "sea_salvager", "base_turbine", "base_depot", "strat_still"}
    elseif scenario == "coast" then
        order = {"dock", "harbor", "bishop", "reactor", "anchor", "vault", "mint"}
        dust = {"wharf", "drydock", "sea_salvager", "base_reactor", "base_depot", "strat_bazaar"}
        requireUnit(1, "armnanotcplat")
    elseif scenario == "t2" then
        order = {"chapel", "forge", "prelate", "reactor", "mint", "vault", "scribe"}
        dust = {"motor_pool", "arsenal", "engineer", "base_reactor", "strat_bazaar", "base_depot", "base_nano"}
    elseif scenario == "t3" then
        order = {"spire", "aerie", "archon", "basilica", "reactor", "mint"}
        dust = {"airstrip", "aerodrome", "air_forge", "foundry", "base_reactor", "strat_bazaar"}
    else
        if scenario == "scav" then assert(Spring.GetTeamLuaAI(2) == "ScavengersAI") end
        order = {"arsenal", "forge", "prelate", "basilica"}
        dust = {"barracks", "arsenal", "engineer", "foundry"}
    end
    if pelagic then
        local assembly
        if scenario == "t2" or scenario == "sea" or scenario == "coast" then
            assembly = {"yard", "advanced", "architect", "fusion", "refinery", "storage", "nano"}
        elseif scenario == "t3" then
            assembly = {"air", "air2", "gantry", "architect", "fusion", "refinery"}
        elseif scenario == "scav" or scenario == "t4" then
            assembly = {"yard", "advanced", "gantry", "architect"}
        end
        check(0, "zzz_pelagic_", "commander", "gantry", assembly)
    elseif union then
        local lineup = {
            sea = {"sy", "asy", "acsub", "uwfus", "uwms", "nanotcplat", "uwmmm"},
            coast = {"sy", "asy", "acsub", "fus", "mstor", "nanotcplat", "mmkr"},
            t2 = {"lab", "alab", "ack", "fus", "mmkr", "mstor", "nanotc", "moho"},
            t3 = {"ap", "aap", "aca", "shltx", "fus", "mmkr", "mstor"},
            scav = {"vp", "avp", "acv", "shltx", "fus", "mmkr", "mstor"},
            t4 = {"vp", "avp", "acv", "shltx"},
        }
        check(0, "zzz_union_", "foreman", "shltx", lineup[scenario])
    else
        check(0, "zzz_votive_", "commander", "basilica", order)
    end
    check(1, "zzz_column_", "marshal", "foundry", dust)
end

function gadget:GameFrame(frame)
    if frame == 1 and scenario == "sea" then
        offshore(requireUnit(0, first))
        offshore(requireUnit(1, "zzz_column_marshal"))
    elseif frame == 1 and scenario == "coast" then
        -- Same dry beach sites on Supreme Isthmus as the stock Tier Start test.
        Spring.SetUnitPosition(requireUnit(0, first), 1850, 9800)
        Spring.SetUnitPosition(requireUnit(1, "zzz_column_marshal"), 10400, 2500)
    elseif frame == 100 then
        local ok, err = pcall(verify)
        Spring.Echo(ok and "WR_FACTIONS PASS " .. scenario or "WR_FACTIONS FAIL " .. tostring(err))
    end
end
