-- Full Metal Plate. Run the six non-naval production lines in parallel.
-- Accelerate assembly to test every exit without changing movement speed.
function gadget:GetInfo()
    return { name = "Order production verifier", layer = 500, enabled = true }
end

local deadline = 9000
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame >= deadline or Spring.GetGameRulesParam("wr_order_roster_done") then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

local lines, seen, count = {}, {}, 0

local function check(id, def)
    assert(id and Spring.GetUnitDefID(id) == def.id, "missing " .. def.name)
    assert(not seen[def.id], "duplicate " .. def.name)
    seen[def.id], count = true, count + 1
    assert(def.metalCost > 0 and def.buildTime > 0 and def.health > 0, def.name)
    assert(next(Spring.GetUnitPieceMap(id)), "empty model " .. def.name)
    local menu = {}
    for _, target in ipairs(def.buildOptions) do
        local name = UnitDefs[target].name
        assert(not menu[target], "duplicate option " .. name)
        assert(Spring.FindUnitCmdDesc(id, -target), def.name .. " lacks " .. name)
        menu[target] = true
    end
end

local function setup()
    Spring.SetTeamResource(0, "ms", 100000)
    Spring.SetTeamResource(0, "es", 500000)
    local sites = 0
    for _, def in pairs(UnitDefs) do
        if def.name:match("^zzz_votive_") and def.minWaterDepth <= 0 then
            if def.name == "zzz_votive_commander" then
                check(Spring.GetTeamUnitsByDefs(0, def.id)[1], def)
            elseif def.isFactory then
                local x, z = 1800 + 1550 * #lines, 3000
                local id = Spring.CreateUnit(def.id, x, Spring.GetGroundHeight(x,z), z, 0, 0)
                check(id, def)
                Spring.SetUnitBuildSpeed(id, 10000)
                lines[#lines+1] = {id=id, menu=def.buildOptions, index=1, x=x, z=z}
            elseif def.isBuilding or def.customParams.isnanoturret then
                local x, z = 2000 + 400 * (sites % 10), 6500 + 400 * math.floor(sites / 10)
                check(Spring.CreateUnit(def.id, x, Spring.GetGroundHeight(x,z), z, 0, 0), def)
                sites = sites + 1
            end
        end
    end
    assert(#lines == 6, "unexpected land and air factory count " .. #lines)
end

local function advance(line, frame)
    local nextDef = line.menu[line.index]
    if not nextDef then return true end
    local def = UnitDefs[nextDef]
    if not line.start then
        Spring.GiveOrderToUnit(line.id, -nextDef, {}, {})
        line.start = frame
    end
    assert(frame - line.start < 1500, "factory stalled at " .. def.name)
    local id = Spring.GetTeamUnitsByDefs(0, nextDef)[1]
    if not id or Spring.GetUnitIsBeingBuilt(id) then return end
    if not line.moving then
        check(id, def)
        local x, z = line.x, line.z + 440
        Spring.GiveOrderToUnit(id, CMD.MOVE, {x, Spring.GetGroundHeight(x,z), z}, {})
        line.moving = true
    end
    if Spring.GetUnitSeparation(id, line.id, true) < 165 then return end
    Spring.Echo("WR_FACTIONS exited", def.name)
    Spring.DestroyUnit(id, false, true)
    line.start, line.moving, line.index = nil, nil, line.index + 1
end

local function verify(frame)
    if frame == 150 then setup() end
    assert(frame < deadline - 15, "roster timeout")
    Spring.AddTeamResource(0, "m", 40000)
    Spring.AddTeamResource(0, "e", 200000)
    local complete = true
    for _, line in ipairs(lines) do
        if not advance(line, frame) then complete = false end
    end
    if not complete then return end
    for id, def in pairs(UnitDefs) do
        if def.name:match("^zzz_votive_") and def.minWaterDepth <= 0 then
            assert(seen[id], "unverified land unit " .. def.name)
        end
    end
    Spring.Echo("WR_FACTIONS checked land and air units", count)
    return true
end

function gadget:GameFrame(frame)
    if frame < 150 or frame % 5 ~= 0 then return end
    local ok, done = pcall(verify, frame)
    if not ok or done then
        Spring.Echo(ok and "WR_FACTIONS PASS" or "WR_FACTIONS FAIL " .. tostring(done))
        Spring.SetGameRulesParam("wr_order_roster_done", 1)
        gadgetHandler:RemoveGadget(self)
    end
end
