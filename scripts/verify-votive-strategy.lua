-- npm run verify:factions -- --votive --strategy
-- Full Metal Plate. Supply both teams, but use the real factory, Scribe,
-- stockpile timers, resource conversion and missile interception.
function gadget:GetInfo()
    return { name = "Last Toll strategy verifier", layer = 500, enabled = true }
end

local fps = Game.gameSpeed
local deadline = 360 * fps
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame >= deadline or Spring.GetGameRulesParam("wr_votive_strategy_done") then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

local function spawn(name, x, z, team)
    local y = Spring.GetGroundHeight(x, z)
    return assert(Spring.CreateUnit("zzz_votive_" .. name, x, y, z, 0, team or 0), name)
end

local wind, mill, mint, pall, aegis, relic, scribe
local product = UnitDefNames.zzz_votive_carillon
local launch, missile, counter, destroyed, assisted, completed, economy
local function setUp()
    for team = 0, 1 do
        Spring.SetTeamResource(team, "ms", 50000)
        Spring.SetTeamResource(team, "es", 200000)
    end
    mill = spawn("mill", 3072, 2048)
    mint = spawn("mint", 3328, 2048)
    pall = spawn("pall", 3584, 2048)
    local factory = spawn("basilica", 4096, 2048)
    scribe = spawn("scribe", 4320, 2048)
    assert(Spring.FindUnitCmdDesc(factory, -product.id), "missing Carillon command")
    Spring.GiveOrderToUnit(factory, -product.id, {}, {})
    Spring.GiveOrderToUnit(scribe, CMD.GUARD, {factory}, {})

    -- Separate the shield from the target. Only the Aegis protects the wind farm.
    wind = spawn("wind", 3072, 8192)
    aegis = spawn("aegis", 3840, 8192)
    relic = spawn("relic", 10240, 8192, 1)
    for _, id in ipairs({aegis, relic}) do
        local weapon = UnitDefs[Spring.GetUnitDefID(id)].weapons[1].weaponDef
        if gadgetHandler.RegisterProjectile then gadgetHandler:RegisterProjectile(weapon)
        else Script.SetWatchProjectile(weapon, true) end
        assert(Spring.FindUnitCmdDesc(id, CMD.STOCKPILE), "missing stockpile command")
        Spring.GiveOrderToUnit(id, CMD.STOCKPILE, {}, {})
    end
end

function gadget:ProjectileCreated(pid, owner)
    if not launch then return end
    if owner == relic then missile = pid end
    if owner == aegis then counter = Spring.GetGameFrame() end
end

function gadget:ProjectileDestroyed(pid)
    if pid == missile then destroyed = Spring.GetGameFrame() end
end

local function checkEconomy()
    local basic, _, _, basicDraw = Spring.GetUnitResources(mill)
    local advanced, _, _, advancedDraw = Spring.GetUnitResources(mint)
    local _, _, power = Spring.GetUnitResources(wind)
    local enabled, charge = Spring.GetUnitShieldState(pall)
    if basic > 0 and basicDraw > 0 and advanced > basic and advancedDraw > basicDraw
        and enabled and charge > 0 and power > 0 then
        Spring.Echo(string.format("WR_FACTIONS Mill %.2fm/%.1fe Mint %.2fm/%.1fe wind %.1fe shield %.1f",
            basic, basicDraw, advanced, advancedDraw, power, charge))
        economy = true
    end
end

local function tick(frame)
    if frame == 150 then setUp() end
    for team = 0, 1 do
        if Spring.GetTeamResources(team, "metal") < 20000 then Spring.AddTeamResource(team, "m", 5000) end
        Spring.AddTeamResource(team, "e", 200000)
    end
    if not completed then
        local heavy = Spring.GetTeamUnitsByDefs(0, product.id)[1]
        if heavy and not Spring.GetUnitIsBeingBuilt(heavy) then
            assert(assisted, "Scribe did not assist Carillon")
            completed = true
            Spring.Echo("WR_FACTIONS Carillon built with Scribe assistance in seconds", (frame - 150) / fps)
        elseif heavy and Spring.GetUnitIsBuilding(scribe) == heavy then
            local _, metalDraw = Spring.GetUnitResources(scribe)
            if metalDraw > 0 then assisted = true end
        end
    end
    if not economy and frame >= 450 then checkEconomy() end
    local interceptors = Spring.GetUnitStockpile(aegis)
    local warheads = Spring.GetUnitStockpile(relic)
    if not launch and interceptors > 0 and warheads > 0 then
        launch = frame
        local x, y, z = Spring.GetUnitPosition(wind)
        Spring.GiveOrderToUnit(relic, CMD.ATTACK, {x, y, z}, {})
        Spring.Echo("WR_FACTIONS Relic and Aegis stocked after seconds", (frame - 150) / fps)
    end
    if destroyed and frame >= destroyed + 2 * fps then
        assert(counter and counter <= destroyed, "no interceptor before warhead destruction")
        local hp, max = Spring.GetUnitHealth(wind)
        assert(hp and hp == max, "wind farm hit")
        if completed and economy then
            Spring.Echo("WR_FACTIONS PASS Relic intercepted by Aegis, target unharmed", (destroyed - launch) / fps)
            return true
        end
    end
    if frame >= deadline - fps then
        Spring.Echo("WR_FACTIONS strategy timeout stockpiles", interceptors, warheads,
            "missile", missile, "counter", counter, "destroyed", destroyed,
            "assisted", assisted, "production", completed, "economy", economy)
        error("strategy timeout")
    end
end

function gadget:GameFrame(frame)
    if frame < 150 or frame % 5 ~= 0 then return end
    local ok, done = pcall(tick, frame)
    if not ok then Spring.Echo("WR_FACTIONS FAIL strategy", done) end
    if done or not ok then
        Spring.SetGameRulesParam("wr_votive_strategy_done", 1)
        gadgetHandler:RemoveGadget(self)
    end
end
