-- Disposable observer mounted only for the two-client loopback match.
function gadget:GetInfo()
    return {name = "Siege co-op verifier", layer = 10000, enabled = true}
end

if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        local player = Spring.GetMyPlayerID()
        if frame == 30 then
            Spring.Echo("WR_SIEGE local=" .. player .. " team=" .. Spring.GetMyTeamID())
        elseif frame == 3030 and player == 0 then
            Spring.SendLuaRulesMsg("siege:repair")
        elseif frame == 3330 and player == 1 then
            Spring.SendLuaRulesMsg("siege:supply")
        elseif frame == 3900 then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

local function charge(team)
    return Spring.GetTeamRulesParam(team, "siege_charge")
end

local function check(ok, message)
    if not ok then
        gadgetHandler:RemoveGadget(gadget)
        error("WR_SIEGE FAIL " .. message)
    end
    Spring.Echo("WR_SIEGE ok " .. message)
end

local arm, cor, armHP, corHP
function gadget:GameFrame(frame)
    if frame == 30 then
        for id = 0, 1 do
            local _, active, spectator, team, ally = Spring.GetPlayerInfo(id, false)
            check(active and not spectator and team == id and ally == 0, "active defender " .. id)
        end
        arm = Spring.GetTeamUnitsByDefs(0, UnitDefNames.armcom.id)[1]
        cor = Spring.GetTeamUnitsByDefs(1, UnitDefNames.corcom.id)[1]
        check(arm and cor and Spring.GetTeamLuaAI(2) == "RaptorsAI"
            and not Spring.AreTeamsAllied(0, 2), "Armada and Cortex vs RaptorsAI team 2")
    elseif frame == 3000 then
        local hives = Spring.GetTeamUnitsByDefs(2, UnitDefNames.raptor_hive.id)
        check(#hives > 0 and Spring.GetUnitPosition(hives[1]) > Game.mapSizeX / 2
            and Spring.GetUnitPosition(arm) < Game.mapSizeX / 2
            and Spring.GetUnitPosition(cor) < Game.mapSizeX / 2, "west defenders vs east hives")
        check(charge(0) == 100 and charge(1) == 100 and charge(2) == nil, "defenders charged")
        armHP = Spring.GetUnitHealth(arm) / 2
        corHP = Spring.GetUnitHealth(cor) / 2
        Spring.SetUnitHealth(arm, armHP)
        Spring.SetUnitHealth(cor, corHP)
    elseif frame == 3150 then
        Spring.Echo("WR_SIEGE repair charge=" .. charge(0) .. "," .. charge(1)
            .. " health ratios=" .. Spring.GetUnitHealth(arm) / armHP .. "," .. Spring.GetUnitHealth(cor) / corHP)
        check(charge(0) < 10 and charge(1) == 100 and Spring.GetUnitHealth(arm) > armHP * 1.3
            and Spring.GetUnitHealth(cor) < corHP * 1.25, "only team 0 healed and spent charge")
    elseif frame == 3300 then
        for id = 0, 1 do
            Spring.SetTeamResource(id, "m", 0)
            Spring.SetTeamResource(id, "e", 0)
        end
    elseif frame == 3600 then
        Spring.Echo("WR_SIEGE supply charge=" .. charge(0) .. "," .. charge(1)
            .. " metal=" .. Spring.GetTeamResources(0, "metal") .. "," .. Spring.GetTeamResources(1, "metal")
            .. " energy=" .. Spring.GetTeamResources(0, "energy") .. "," .. Spring.GetTeamResources(1, "energy"))
        check(charge(0) >= 10 and charge(1) < 10 and Spring.GetTeamResources(1, "metal") >= 500
            and Spring.GetTeamResources(1, "energy") >= 5000 and Spring.GetTeamResources(0, "metal") < 500
            and Spring.GetTeamResources(0, "energy") < 5000, "supply only delivered to team 1")
        local count = 0
        for _, unit in ipairs(Spring.GetTeamUnits(2)) do
            if Spring.GetUnitRulesParam(unit, "siege_wave") == 1 then count = count + 1 end
        end
        check(count > 0 and Spring.GetGameRulesParam("siege_wave_count") == 1, "Raptor swarm")
        Spring.Echo("WR_SIEGE PASS swarm=" .. count .. " charge=" .. charge(0) .. "," .. charge(1)
            .. " health=" .. Spring.GetUnitHealth(arm) .. "," .. Spring.GetUnitHealth(cor)
            .. " metal=" .. Spring.GetTeamResources(0, "metal") .. "," .. Spring.GetTeamResources(1, "metal")
            .. " energy=" .. Spring.GetTeamResources(0, "energy") .. "," .. Spring.GetTeamResources(1, "energy"))
    elseif frame == 3750 then
        Spring.GameOver({0})
    end
end
