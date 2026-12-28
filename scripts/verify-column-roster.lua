-- Full Metal Plate has uniform metal. Space extractors far enough apart to
-- compare their actual production, without giving the test team resources.
function gadget:GetInfo()
    return { name = "Dust Column roster verifier", layer = 500, enabled = true }
end

if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame == 480 then Spring.SendCommands("quitforce") end
    end
    return
end

local marshal = "zzz_column_marshal"
local legacyWorker = "zzz_dust_worker"
local spawned = {}

local function inRoster(name)
    return name ~= legacyWorker and (name:match("^zzz_column_") or name:match("^zzz_dust_"))
end

local function verifyTree()
    local seen, roster = {}, {}
    local function visit(def)
        if seen[def.id] then return end
        seen[def.id] = true
        roster[#roster + 1] = def
        if #def.buildOptions > 0 then
            assert(def.buildSpeed > 0, "no build power on " .. def.name)
        end
        for _, id in ipairs(def.buildOptions) do
            local target = UnitDefs[id]
            assert(inRoster(target.name), def.name .. " escapes to " .. target.name)
            visit(target)
        end
    end
    visit(assert(UnitDefNames[marshal], "missing Marshal"))
    local missing = {}
    for id, def in pairs(UnitDefs) do
        if inRoster(def.name) then
            if not seen[id] then missing[#missing + 1] = def.name end
        else
            for _, target in ipairs(def.buildOptions) do
                local name = UnitDefs[target].name
                assert(not inRoster(name) and name ~= legacyWorker, def.name .. " can produce " .. name)
            end
        end
    end
    assert(#missing == 0, "unreachable units " .. table.concat(missing, ", "))
    -- A whole UnitDef file could fail to load and leave no edges to inspect.
    for _, path in ipairs(VFS.DirList("objects3d", "zzz_column_*.s3o")) do
        local name = path:match("(zzz_column_[%w_]+)%.s3o$")
        assert(name and UnitDefNames[name], "orphaned model " .. path)
    end
    return roster
end

local function spawnRoster()
    local roster = verifyTree()
    local start = Spring.GetTeamUnitsByDefs(0, UnitDefNames[marshal].id)
    assert(#start == 1, "expected exactly one Dust Column Marshal")
    local count, naval, builders, factories = 0, 0, 0, 0
    for _, def in ipairs(roster) do
        local name = def.name
        assert(def.metalCost > 0 and def.buildTime > 0 and def.health > 0, "invalid stats " .. name)
        if #def.buildOptions > 0 then builders = builders + 1 end
        if def.isFactory then factories = factories + 1 end
        if def.minWaterDepth > 0 then
            naval = naval + 1 -- exercised by the naval observer
        else
            local x = Game.mapSizeX / 2 + (count % 10 - 5) * 320
            local z = Game.mapSizeZ / 2 + (math.floor(count / 10) - 4) * 320
            local uid = start[1]
            if name ~= marshal then
                uid = Spring.CreateUnit(name, x, Spring.GetGroundHeight(x, z), z, 0, 0)
            end
            assert(uid and Spring.GetUnitDefID(uid) == def.id, "could not spawn " .. name)
            spawned[name] = uid
            count = count + 1
        end
    end
    Spring.Echo(string.format("WR_FACTIONS reachable=%d builders=%d factories=%d spawned=%d naval=%d",
        #roster, builders, factories, count, naval))
end

local function verifyLiveUnits()
    local commands = 0
    for name, uid in pairs(spawned) do
        local hp = Spring.GetUnitHealth(uid)
        assert(hp and hp > 0, "died during startup " .. name)
        local pieces = Spring.GetUnitPieceMap(uid)
        assert(pieces and next(pieces), "empty model " .. name)
        for _, target in ipairs(UnitDefNames[name].buildOptions) do
            assert(Spring.FindUnitCmdDesc(uid, -target), name .. " lacks command " .. UnitDefs[target].name)
            commands = commands + 1
        end
    end
    Spring.Echo("WR_FACTIONS live build commands=" .. commands)

    local function output(slug)
        local uid = assert(spawned["zzz_column_base_" .. slug], "missing " .. slug)
        local metal, _, energy, use = Spring.GetUnitResources(uid)
        return metal, energy - use
    end
    local mex, moho = output("mex"), output("moho")
    local _, solar = output("solar")
    local _, reactor = output("reactor")
    Spring.Echo(string.format("WR_FACTIONS income mex=%.2f moho=%.2f solar=%.2f reactor=%.2f",
        mex, moho, solar, reactor))
    assert(mex > 0 and moho > mex, "metal extraction did not scale")
    assert(solar > 0 and reactor > solar, "energy generation did not scale")
end

function gadget:GameFrame(frame)
    local test = frame == 150 and spawnRoster or frame == 450 and verifyLiveUnits
    if not test then return end
    local ok, err = pcall(test)
    if not ok then
        Spring.Echo("WR_FACTIONS FAIL " .. tostring(err))
        gadgetHandler:RemoveGadget(self)
    elseif frame == 450 then
        Spring.Echo("WR_FACTIONS PASS")
    end
end
