-- Real orders on Full Metal Plate. Resources are supplied to measure factory
-- work, not economy. The commander must first place the vehicle plant itself.
function gadget:GetInfo()
    return {name = "Union production test", layer = 500, enabled = true}
end

if not gadgetHandler:IsSyncedCode() then
    local sent
    function gadget:Update()
        if sent or Spring.GetGameFrame() > 0 then return end
        sent = true
        if select(5, Spring.GetTeamInfo(0, false)):lower() == "cortex" then
            Spring.Echo("WR_FACTIONS select Foreman")
            Spring.SendLuaRulesMsg("changeStartUnit" .. UnitDefNames.zzz_union_foreman.id)
        end
    end
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 25", "setmaxspeed 25") end
        if frame > 18000 or Spring.GetGameRulesParam("union_done") then Spring.SendCommands("quitforce") end
    end
    return
end

local function check(value, reason)
    if value then return value end
    Spring.SetGameRulesParam("union_done", 1)
    error("WR_FACTIONS FAIL " .. reason)
end

local function def(key) return UnitDefNames["zzz_union_" .. key].id end
local function bonus(id) return Spring.GetUnitRulesParam(id, "union_line_bonus") or 0 end
local factory, firstTime, start, count, constructor, advanced
local queue = {"spin", "spin", "spin", "spin", "spin", "spin", "toaster", "cv"}

function gadget:UnitCreated(id, unitDef, team, builder)
    if not factory or builder ~= factory then return end
    check(unitDef == def(queue[count + 1]), "wrong product")
    check(Spring.GetUnitRulesParam(builder, "union_line_model") == unitDef, "wrong model label")
    check(bonus(builder) == (count < 6 and math.min(count * 3, 15) or 0), "incorrect line on start")
    start = Spring.GetGameFrame()
end

function gadget:UnitFinished(id, unitDef, team)
    if team ~= 0 then return end
    if unitDef == def("vp") then
        factory, count = id, 0
        local com = Spring.GetTeamUnitsByDefs(0, def("foreman"))[1]
        Spring.GiveOrderToUnit(com, CMD.MOVE, {300, Spring.GetGroundHeight(300, 300), 300}, {})
        for _, key in ipairs(queue) do
            check(Spring.FindUnitCmdDesc(id, -def(key)), "missing order " .. key)
            Spring.GiveOrderToUnit(id, -def(key), {}, {})
        end
    elseif factory and start and unitDef == def(queue[count + 1]) then
        count = count + 1
        local elapsed = Spring.GetGameFrame() - start
        start = nil
        Spring.Echo("WR_FACTIONS made", queue[count], elapsed, "frames, next bonus", bonus(factory))
        check(bonus(factory) == (count <= 6 and math.min(count * 3, 15) or 3), "incorrect line on finish")
        if count == 1 then firstTime = elapsed end
        if count == 6 then check(elapsed < firstTime * 0.93, "speed did not increase") end
        if count == #queue then constructor = id end
    elseif unitDef == def("avp") then
        advanced = id
        Spring.GiveOrderToUnit(id, -def("fridge"), {}, {})
    elseif advanced and unitDef == def("fridge") then
        check(bonus(advanced) == 3 and bonus(factory) == 3, "factory interference")
        Spring.Echo("WR_FACTIONS PASS production and advanced construction")
        Spring.SetGameRulesParam("union_done", 1)
    end
end

function gadget:GameFrame(frame)
    if frame % 10 ~= 0 then return end
    Spring.AddTeamResource(0, "m", 500)
    Spring.AddTeamResource(0, "e", 500)
    if frame == 150 then
        local foreman = UnitDefs[def("foreman")]
        check(foreman.armorType == UnitDefNames.armcom.armorType and foreman.customParams.iscommander, "commander rules")
        check(not UnitDefNames.zzz_column_marshal and not UnitDefNames.zzz_votive_commander, "pack isolation")
        local com = check(Spring.GetTeamUnitsByDefs(0, foreman.id)[1], "wrong commander spawn")
        local x, _, z = Spring.GetUnitPosition(com)
        Spring.GiveOrderToUnit(com, -def("vp"), {x + 144, Spring.GetGroundHeight(x + 144,z), z, 0}, {})
    end
    if constructor then
        local x, _, z = Spring.GetUnitPosition(factory)
        local cx, _, cz = Spring.GetUnitPosition(constructor)
        if (cx - x)^2 + (cz - z)^2 > 90^2 then
            Spring.GiveOrderToUnit(constructor, -def("avp"), {x + 320, Spring.GetGroundHeight(x + 320,z), z, 0}, {})
            constructor = nil
        end
    end
end
