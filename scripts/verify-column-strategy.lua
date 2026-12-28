-- Full Metal Plate. Supply the team, but let BAR run conversion, recharging,
-- production and the full interceptor stockpile countdown.
function gadget:GetInfo()
    return { name = "Dust Column strategy verifier", layer = 500, enabled = true }
end

local deadline = 3900
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame >= deadline or Spring.GetGameRulesParam("wr_strategy_done") then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

local function spawn(name, x)
    local z = Game.mapSizeZ / 2
    return assert(Spring.CreateUnit("zzz_column_" .. name, x, Spring.GetGroundHeight(x, z), z, 0, 0), name)
end

local still, bazaar, shield, umbrella, product
local function tick(frame)
    if frame == 150 then
        local x = Game.mapSizeX / 2
        still = spawn("strat_still", x - 640)
        bazaar = spawn("strat_bazaar", x - 320)
        shield = spawn("strat_shield", x)
        umbrella = spawn("strat_umbrella", x + 320)
        local foundry = spawn("foundry", x + 640)
        product = UnitDefNames.zzz_column_heavy_bulwark.id
        assert(Spring.FindUnitCmdDesc(foundry, -product), "missing Foundry build command")
        assert(Spring.FindUnitCmdDesc(umbrella, CMD.STOCKPILE), "missing interceptor command")
        Spring.SetTeamResource(0, "ms", 50000)
        Spring.SetTeamResource(0, "es", 200000)
        Spring.SetUnitBuildSpeed(foundry, 9000)
        Spring.GiveOrderToUnit(foundry, -product, {}, {})
        Spring.GiveOrderToUnit(umbrella, CMD.STOCKPILE, {}, {})
    end
    Spring.AddTeamResource(0, "m", 1000)
    Spring.AddTeamResource(0, "e", 200000)
    if frame < 450 or frame % 30 ~= 0 then return end

    local basic, _, _, basicDraw = Spring.GetUnitResources(still)
    local advanced, _, _, advancedDraw = Spring.GetUnitResources(bazaar)
    local enabled, charge = Spring.GetUnitShieldState(shield)
    local ready, queued, progress = Spring.GetUnitStockpile(umbrella)
    local heavy = Spring.GetTeamUnitsByDefs(0, product)[1]
    local built = heavy and not Spring.GetUnitIsBeingBuilt(heavy)
    local passed = basic > 0 and basicDraw > 0 and advanced > basic and advancedDraw > basicDraw
        and enabled and charge > 0 and ready > 0 and built
    if passed or frame >= deadline - 60 then
        Spring.Echo("WR_FACTIONS strategy metal/energy", basic, basicDraw, advanced, advancedDraw,
            "shield", enabled, charge, "stockpile", ready, queued, progress, "T3 built", tostring(built))
        assert(passed, "strategy timeout")
        Spring.Echo("WR_FACTIONS PASS strategy")
        return true
    end
end

function gadget:GameFrame(frame)
    if frame < 150 or frame % 5 ~= 0 then return end
    local ok, done = pcall(tick, frame)
    if not ok then Spring.Echo("WR_FACTIONS FAIL strategy", done) end
    if done or not ok then
        Spring.SetGameRulesParam("wr_strategy_done", 1)
        gadgetHandler:RemoveGadget(self)
    end
end
