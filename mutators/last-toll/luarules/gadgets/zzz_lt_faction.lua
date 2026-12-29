function gadget:GetInfo()
    return {
        name = "Last Toll campaign faction",
        desc = "Reserve the High Cantor for every defending team",
        layer = -100, enabled = true,
    }
end

if not gadgetHandler:IsSyncedCode() then return false end

-- BAR accepts stock faction changes in game_initial_spawn at layer 0.
-- Intercept them first, then let the shared faction gadget apply our
-- selection after BAR initializes each team's default startUnit.
function gadget:Initialize()
    if Spring.GetGameFrame() > 0 then return end
    GG.wrForcedStartUnits = {}
    for _, team in ipairs(Spring.GetTeamList(0)) do
        if team ~= Spring.GetGaiaTeamID() then
            GG.wrForcedStartUnits[team] = UnitDefNames.zzz_votive_commander.id
        end
    end
end

function gadget:RecvLuaMsg(message)
    return message:sub(1, 15) == "changeStartUnit"
end

function gadget:GameStart()
    GG.wrForcedStartUnits = nil
    gadgetHandler:RemoveGadget(self)
end
