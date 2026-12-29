function gadget:GetInfo()
    return {
        name = "Within Reason factions",
        desc = "Register extra human starting units after BAR initializes its stock choices",
        layer = 100, enabled = true,
    }
end

if not gadgetHandler:IsSyncedCode() then return end

local choices = {}
local function selectCommander(team, id)
    Spring.SetTeamRulesParam(team, "startUnit", id, { allied = true, public = false })
end

function gadget:Initialize()
    if Spring.GetGameFrame() > 0 then return end
    local added, shortened = {}, {}
    for _, side in ipairs(Spring.GetSideData()) do
        local def = UnitDefNames[side.startUnit]
        if def and def.customParams.wr_faction then
            choices[def.id] = true
            added[#added + 1] = def.id
            -- Recoil truncates the team's side in GetTeamInfo to 31 bytes.
            -- Use a prefix only if unambiguous and no exact side exists.
            local name = def.customParams.wr_faction:lower()
            if #name > 31 then
                local prefix = name:sub(1, 31)
                if shortened[prefix] == nil then
                    shortened[prefix] = def
                else
                    shortened[prefix] = false
                end
            end
        end
    end
    for _, team in ipairs(Spring.GetTeamList()) do
        local _, _, _, ai, side = Spring.GetTeamInfo(team, false)
        local forced = GG and GG.wrForcedStartUnits and GG.wrForcedStartUnits[team]
        if forced then
            -- The mission owns this choice, including allied NullAI seats.
            -- BAR still spawns exactly one commander through its normal path.
            selectCommander(team, forced)
            Spring.SetTeamRulesParam(team, "validStartUnits", tostring(forced))
        elseif not ai and team ~= Spring.GetGaiaTeamID() then
            local def = UnitDefNames[Spring.GetSideData(side)] or shortened[side:lower()]
            -- BAR replaces unrecognized commanders with a random stock one
            -- during Initialize. Restore the lobby choice before GameStart.
            if def and choices[def.id] then selectCommander(team, def.id) end
            local valid = Spring.GetTeamRulesParam(team, "validStartUnits")
                or Spring.GetGameRulesParam("validStartUnits")
            if valid and #added > 0 then
                Spring.SetTeamRulesParam(team, "validStartUnits", valid .. "|" .. table.concat(added, "|"))
            end
        end
    end
end

function gadget:RecvLuaMsg(message, player)
    local id = tonumber(message:match("^changeStartUnit(%d+)$"))
    if not choices[id] then return end
    local _, active, spectator, team = Spring.GetPlayerInfo(player, false)
    if active and not spectator then
        selectCommander(team, id)
        GG.playerStartingUnits[player] = id
        return true
    end
end

function gadget:GameStart()
    gadgetHandler:RemoveGadget(self)
end
