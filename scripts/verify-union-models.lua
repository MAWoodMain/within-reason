-- Load every production model and script, then exercise the cargo rig.
-- This flat-map fixture checks naval model loading, not seaworthiness.
function gadget:GetInfo()
    return {name = "Union model test", layer = 500, enabled = true}
end

if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 25", "setmaxspeed 25") end
        if frame > 2400 or Spring.GetGameRulesParam("union_done") then Spring.SendCommands("quitforce") end
    end
    return
end

local carrier, cargo, unloading
function gadget:GameFrame(frame)
    if frame == 150 then
        local count = 0
        for index, def in ipairs(UnitDefs) do
            if def.name:match("^zzz_union_") then
                local x, z = 1000 + (count % 11)*200, 1000 + math.floor(count/11)*200
                if def.name == "zzz_union_atlas" then x, z = 1600, 500 end
                if def.name == "zzz_union_pw" then x, z = 1700, 500 end
                local id = assert(Spring.CreateUnit(index, x, Spring.GetGroundHeight(x,z), z, 0, 0), def.name)
                assert(Spring.GetUnitPieceMap(id).base, def.name .. " missing base")
                if def.name == "zzz_union_atlas" then carrier = id end
                if def.name == "zzz_union_pw" then cargo = id end
                count = count + 1
            end
        end
        Spring.Echo("WR_FACTIONS models loaded", count)
        assert(count == 108)
        Spring.GiveOrderToUnit(carrier, CMD.LOAD_UNITS, {cargo}, {})
    elseif frame > 150 and frame % 10 == 0 then
        if not unloading and Spring.GetUnitTransporter(cargo) == carrier then
            unloading = true
            Spring.GiveOrderToUnit(carrier, CMD.UNLOAD_UNITS, {2100, Spring.GetGroundHeight(2100,500), 500, 100}, {})
        elseif unloading and not Spring.GetUnitTransporter(cargo) then
            local x = Spring.GetUnitPosition(cargo)
            if x and x > 1900 then
                Spring.Echo("WR_FACTIONS PASS all Union models and cargo transfer")
                Spring.SetGameRulesParam("union_done", 1)
                gadgetHandler:RemoveGadget(self)
            end
        end
    end
end
