-- External observer. Simulate UI messages from both players, leave era timing,
-- build restrictions, factory production, attribute updates and combat to BAR.
function gadget:GetInfo()
    return { name = "Arms Race observer", layer = 10000, enabled = true }
end

local scenario = Spring.GetModOptions().wr_verify
local coop = scenario == "coop"
local step = 5 * 60 * Game.gameSpeed
local target = coop and 3 * step or 5 * step
local picks = {
    [0] = coop and { nil, 3, 2, 2 } or { nil, 2, 1, 1, 3, 2 },
    [1] = { nil, 1, 3, 3, 1, 3 },
}

if not gadgetHandler:IsSyncedCode() then
    local function send(era, n)
        Spring.SendLuaRulesMsg("wr_ar_pick:" .. era .. ":" .. n)
    end
    function gadget:GameFrame(frame)
        local team = Spring.GetMyTeamID()
        if frame == 1 and team == 0 then Spring.SendCommands("setmaxspeed 100", "setminspeed 100") end
        if frame == 100 then send(2, 3) end -- early
        local era = math.floor(frame / step) + 1
        if frame % step == 30 and era >= 2 then
            send(era, 4) -- unknown card
            -- Player 1 banks the first selection for a full era.
            if team == 1 and era == 3 then send(2, picks[1][2]) end
            if team ~= 1 or era ~= 2 then
                send(era, picks[team][era])
                send(era, picks[team][era] % 3 + 1) -- cannot change a selection
            end
        end
        if frame >= target + 1800 or Spring.GetGameRulesParam("wr_verify_done") then
            Spring.SendCommands("quitforce")
        end
    end
    function gadget:GameOver()
        Spring.SendCommands("quitforce")
    end
    return
end

local function log(fmt, ...)
    Spring.Echo("AR_CHECK " .. string.format(fmt, ...))
end

local function spawn(name, team, x, z)
    return assert(Spring.CreateUnit(name, x, Spring.GetGroundHeight(x, z), z, 0, team), name)
end

local function near(actual, expected, desc)
    assert(actual and math.abs(actual - expected) <= math.max(0.01, expected * 0.001),
        desc .. ": expected " .. expected .. ", got " .. tostring(actual))
end

local function gate(id, name, shouldAllow)
    local index = assert(Spring.FindUnitCmdDesc(id, -UnitDefNames[name].id), "missing command " .. name)
    local desc = Spring.GetUnitCmdDescs(id, index, index)[1]
    assert(desc.disabled == not shouldAllow, name .. " availability")
    local api = GG.BuildBlocking
    if api and api.IsUnitBlocked then
        for team = 0, 1 do
            local blocked = api.IsUnitBlocked(UnitDefNames[name].id, team, Spring.GetUnitDefID(id))
            assert(blocked == not shouldAllow, name .. " grid availability for team " .. team)
        end
    end
end

local function pick(team, era)
    return Spring.GetTeamRulesParam(team, "wr_ar_pick_" .. era)
end

local factory, constructor, advanced, tank, opponent, experimental, enemyCommander, shield
local production, bots, created = 0, 0, 0
local function checkGates(era)
    gate(factory, "armstump", true)
    gate(factory, "armjanus", era >= 2)
    gate(constructor, "armap", era >= 2)
    gate(constructor, "armalab", era >= 3)
    if advanced then
        gate(advanced, "armamd", true)
        gate(advanced, "armshltx", era >= 4)
        gate(advanced, "armsilo", era >= 5)
        gate(advanced, "armvulc", era >= 6)
    end
end

local required = VFS.Include("luarules/configs/zzz_arms_race_units.lua")
function gadget:UnitCreated(id, defID, team, builder)
    if not builder then return end
    local def = UnitDefs[defID]
    assert(required(def) <= 1 + math.floor(Spring.GetGameFrame() / step), "premature production " .. def.name)
    if team == 2 then created = created + 1 end
end

function gadget:UnitFinished(id, defID, team)
    local def = UnitDefs[defID]
    if team == 0 and def.name == "armjanus" then production = production + 1 end
    if team == 2 and def.canMove and not def.customParams.iscommander then bots = bots + 1 end
end

local function checkPicks(era)
    for team = 0, 1 do
        for n = 2, era do
            local deferred = team == 1 and era == 2
            local expected = deferred and 0 or picks[team][n]
            assert((pick(team, n) or 0) == expected, "pick team " .. team .. " era " .. n)
        end
    end
    if coop then
        local bot = pick(2, era)
        assert(bot and bot >= 1 and bot <= 3, "BARb pick")
    end
    log("era %d picks %s/%s%s", era, pick(0, era), pick(1, era) or "pending", coop and "/" .. pick(2, era) or "")
end

local function checkBonuses(era)
    local attrs = GG.UnitAttributes
    local health = select(2, Spring.GetUnitHealth(tank))
    near(health, UnitDefNames.armstump.health * 1.1 * (era == 6 and 1.2 or 1), "stacked health")
    if era >= 3 then
        near(attrs.GetUnitAttributeValue(factory, "buildSpeed"), UnitDefNames.armvp.buildSpeed * 1.2, "factory")
    end
    if era >= 4 then
        local weapon = WeaponDefs[UnitDefNames.corraid.weapons[1].weaponDef]
        near(Spring.GetUnitWeaponState(opponent, 1, "range"), weapon.range * 1.1, "range")
    end
    if era >= 5 then
        local weapon = WeaponDefs[UnitDefNames.armstump.weapons[1].weaponDef]
        near(attrs.GetUnitWeaponAttributeValue(tank, 1, "reloadTime"), weapon.reload * 0.9, "reload time")
    end
end

local function observe(frame)
    if frame == 90 then
        enemyCommander = assert(Spring.GetTeamUnitsByDefs(1, UnitDefNames.corcom.id)[1], "Cortex start")
        assert(Spring.GetTeamUnitsByDefs(0, UnitDefNames.armcom.id)[1], "Armada start")
        if coop then
            -- The human clients have no micro. Give them static defenses so
            -- BARb can still fight while the clients test their choice cards.
            for team, z in pairs({ [0] = 2048, [1] = 5376 }) do
                for i = -2, 2 do
                    spawn("armhlt", team, 1344, z + i * 144)
                    spawn("armsolar", team, 704, z + i * 144)
                end
                spawn("armcir", team, 1216, z)
            end
            return
        end
        factory = spawn("armvp", 0, 1280, 2048)
        constructor = spawn("armck", 0, 1620, 2060)
        tank = spawn("armstump", 0, 1280, 1856)
        opponent = spawn("corraid", 1, 6340, 5376)
        checkGates(1)
        Spring.GiveOrderToUnit(factory, -UnitDefNames.armjanus.id, {}, {})
        Spring.GiveOrderToUnit(factory, CMD.INSERT, { 0, -UnitDefNames.armjanus.id, 0 }, CMD.OPT_ALT)
    elseif frame == 180 and not coop then
        assert(#Spring.GetFactoryCommands(factory, -1) == 0, "locked order queued")
    end
    local era = 1 + math.floor(frame / step)
    local elapsed = frame % step
    if elapsed == step - 1 or elapsed == 0 and frame > 0 then
        assert(Spring.GetGameRulesParam("wr_ar_era") == era, "incorrect era at " .. frame)
        if not coop then checkGates(era) end
        if elapsed == 0 then
            log("frame %d era %d", frame, era)
            assert((pick(0, era) or 0) == 0, "early pick")
            if not coop and era == 2 then
                Spring.GiveOrderToUnit(factory, -UnitDefNames.armjanus.id, {}, {})
            elseif not coop and era == 3 then
                assert(production == 1, "unlocked factory did not finish exactly one Janus")
                advanced = spawn("armack", 0, 1856, 2048)
                checkGates(3)
            end
        end
    end
    if coop and frame == target + 750 then
        -- Measure a fresh shield away from the fighting. A shield defending
        -- the base may be damaged or on cooldown when we sample the tick.
        spawn("armfus", 0, 576, 400)
        shield = spawn("armgate", 0, 400, 400)
    elseif era >= 2 and elapsed == 900 then
        checkPicks(era)
        if coop then return end
        checkBonuses(era)
        if era == 4 then
            experimental = spawn("armbanth", 0, 1776, 2560)
        elseif era == 6 then
            Spring.DestroyUnit(enemyCommander, false, false, tank)
        end
    elseif coop and frame == target + 929 then
        -- Deplete a powered, active shield immediately before a recharge tick.
        Spring.SetUnitShieldState(shield, 1, 1000)
    elseif coop and frame == target + 930 then
        local state, power = Spring.GetUnitShieldState(shield)
        local capacity = WeaponDefs[UnitDefNames.armgate.weapons[1].weaponDef].shieldPower
        assert(state == 1 and power >= 1000 + 0.03 * capacity and power < 1000 + 0.04 * capacity,
            "shield bonus: state " .. tostring(state) .. ", charge " .. tostring(power))
        assert(created > 0 and bots > 0, "BARb did not produce mobile units")
        log("PASS coop BARb builds=%d mobile units=%d shield=%.1f", created, bots, power)
        Spring.SetGameRulesParam("wr_verify_done", 1)
    elseif era == 4 and elapsed == 930 then
        for _, key in ipairs({ "metalCost", "energyCost" }) do
            near(GG.UnitAttributes.GetUnitAttributeValue(experimental, key), UnitDefNames.armbanth[key] * 0.85, key)
        end
    end
end

function gadget:GameFrame(frame)
    local ok, msg = pcall(observe, frame)
    if not ok then
        log("FAIL %s", msg)
        Spring.SetGameRulesParam("wr_verify_done", 1)
    end
end

function gadget:GameOver(winners)
    assert(not coop and Spring.GetGameFrame() >= target + 900 and #winners == 1 and winners[1] == 0, "victory")
    log("PASS pvp commander victory")
end
