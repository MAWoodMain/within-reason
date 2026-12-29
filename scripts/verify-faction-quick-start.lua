-- Two humans launching as Armada and three stock NullAIs. BAR generates the
-- opening buildings and reconciles unused budget without any extra income.
local offshore = scenario == "quick-sea"
local first = pelagic and {commander = "zzz_pelagic_commander", prefix = "zzz_pelagic_", factory = "zzz_pelagic_yard"}
    or union and {commander = "zzz_union_foreman", prefix = "zzz_union_", factory = "zzz_union_lab"}
    or {commander = "zzz_votive_commander", prefix = "zzz_votive_", factory = "zzz_votive_chapel"}

function gadget:GetInfo()
    return { name = "Faction Quick Start verifier", layer = 500, enabled = true }
end

local discountOnly = scenario == "quick-discount"
-- The second Slipway can briefly stall on commander income alone.
local timeout = discountOnly and (pelagic and 2700 or 1500) or 210
if not gadgetHandler:IsSyncedCode() then
    local sent
    function gadget:Update()
        if sent or Spring.GetGameFrame() > 0 then return end
        sent = true
        local click = VFS.Include("luarules/configs/zzz_verify_picker.lua")
        local commander = UnitDefNames[first.commander]
        local ok, err = pcall(click, commander.customParams.wr_faction, "Dust Column", commander)
        if not ok then Spring.Echo("WR_FACTIONS FAIL picker", err) end
    end
    function gadget:GameFrame(frame)
        if frame == 1 and Spring.GetMyPlayerID() == 0 then
            Spring.SendCommands("setminspeed 20", "setmaxspeed 20")
        end
        if frame >= timeout or Spring.GetGameRulesParam("wr_discount_done") then Spring.SendCommands("quitforce") end
    end
    return
end

local quickStart = require("common/quick_start_shared")
local teams = {
    first,
    {commander = "armcom", prefix = "arm"},
    {commander = "corcom", prefix = "cor"},
    {commander = "legcom", prefix = "leg"},
    {commander = "zzz_column_marshal", prefix = "zzz_column_", factory = "zzz_column_barracks"},
}

-- Sample immediately before BAR initializes commanders and just after it
-- spends the budget, while mines and generators are still under construction.
local function snapshot(team)
    return {
        metal = Spring.GetTeamResources(team, "metal"),
        energy = Spring.GetTeamResources(team, "energy"),
        count = #Spring.GetTeamUnits(team),
    }
end

local function cost(id)
    local def = UnitDefs[id]
    return quickStart.calculateBudgetCost(def.metalCost, def.energyCost, def.buildTime)
end

local function checkTeam(team, expected, budget)
    local name = expected.commander
    local _, _, _, ai, side = Spring.GetTeamInfo(team, false)
    if team == 0 or team == 4 then
        assert(not ai and side:lower() == "armada", "expected Armada lobby player for " .. name)
    end
    local commanders = Spring.GetTeamUnitsByDefs(team, UnitDefNames[name].id)
    assert(#commanders == 1 and expected.before.count == 1, "wrong start for " .. name)
    local options = assert(quickStart.getCommanderBuildDefs(name), "no Quick Start options for " .. name)
    for _, role in ipairs({"mex", "windmill", "solar", "tidal", "converter", "floatingConverter",
                           "landEnergyStorage", "waterEnergyStorage"}) do
        local def = UnitDefs[assert(options[role], name .. " lacks " .. role)]
        assert(def.name:sub(1, #expected.prefix) == expected.prefix, name .. " maps " .. role .. " to " .. def.name)
    end
    local counts, spent, mines, power = {}, 0, 0, 0
    local units = Spring.GetTeamUnits(team)
    assert(#units == expected.after.count, "unexpected unit change for " .. name)
    for _, unit in ipairs(units) do
        if unit ~= commanders[1] then
            local id = Spring.GetUnitDefID(unit)
            local def = UnitDefs[id]
            assert(def.name:sub(1, #expected.prefix) == expected.prefix, name .. " received " .. def.name)
            assert(not Spring.GetUnitIsBeingBuilt(unit), "unfinished " .. def.name)
            if id == options.mex then
                mines = mines + 1
            elseif offshore then
                if id == options.tidal then power = power + 1
                else assert(id == options.floatingConverter or id == options.waterEnergyStorage, "unexpected sea build " .. def.name) end
            elseif id == options.solar or id == options.windmill then
                power = power + 1
            else
                assert(id == options.landEnergyStorage, "unexpected structure " .. def.name)
            end
            counts[def.name] = (counts[def.name] or 0) + 1
            spent = spent + cost(id)
        end
    end
    local list = {}
    for id, count in pairs(counts) do list[#list + 1] = id .. " x" .. count end
    table.sort(list)
    local metal = expected.before.metal - expected.after.metal
    local energy = expected.before.energy - expected.after.energy
    local refund = budget - spent
    Spring.Echo(string.format("WR_FACTIONS Quick Start %s spent=%d/%d refund=%d netCost=%.1fM %.1fE %s",
        name, spent, budget, refund, metal, energy, table.concat(list, ", ")))
    assert((offshore or mines > 0) and power > 0, "missing starting economy for " .. name)
    -- Several placement passes can each refund metal when a building
    -- cannot be placed. Verify the total against the actual resource delta.
    assert(spent > 0 and spent <= budget, "incorrect budget spend for " .. name)
    -- Allow one commander income tick between the two resource snapshots.
    assert(math.abs(metal + refund - 800) <= 2, "wrong metal deduction or refund for " .. name)
    assert(math.abs(energy - 400) <= 30, "wrong energy deduction for " .. name)
end

local function verify()
    for _, side in ipairs(Spring.GetSideData()) do
        local commander = UnitDefNames[side.startUnit]
        if commander and commander.customParams.wr_faction then
            local available = {}
            for _, id in ipairs(commander.buildOptions) do
                available[id] = true
                local def = UnitDefs[id]
                if def.isFactory then
                    assert(def.customParams.quickstart_discountable, "missing discount flag on " .. def.name)
                end
            end
            local mapped = assert(quickStart.getCommanderBuildDefs(commander.name), commander.name)
            for role in pairs(quickStart.config.commanderNonLabOptions.armcom) do
                assert(available[mapped[role]], commander.name .. " cannot build " .. role)
            end
        end
    end
    local budget = Spring.GetGameRulesParam("quickStartBudgetBase")
    assert(budget == 1200, "expected BAR normal budget")
    assert(Spring.GetGameRulesParam("quickStartMetalDeduction") == 800, "wrong base metal deduction")
    for i, team in ipairs(teams) do
        if not offshore or team.factory then checkTeam(i - 1, team, budget) end
    end
end

-- In discount-only mode, build two identical factories on opposite sides of
-- each commander. Comparing the same blueprint keeps costs and build time fixed.
local function orderFactory(team, state)
    local factory = UnitDefNames[state.factory]
    local x, _, z = Spring.GetUnitPosition(state.builder)
    x = x + (state.first and -128 or 128)
    local params = {x, Spring.GetGroundHeight(x, z), z, 0}
    assert(Spring.TestBuildOrder(factory.id, unpack(params)) > 0, "blocked " .. state.factory)
    assert(Spring.FindUnitCmdDesc(state.builder, -factory.id), "no build order for " .. state.factory)
    state.start = snapshot(team)
    Spring.GiveOrderToUnit(state.builder, -factory.id, params, {})
end

local function buildPair(frame, team, state, discount)
    if state.done then return true end
    local factory = UnitDefNames[state.factory]
    local used = Spring.GetTeamRulesParam(team, "quickStartFactoryDiscountUsed")
    if not state.builder then
        local start = snapshot(team)
        assert(start.count == 1 and start.metal >= 999 and start.energy >= 999, "base charged in discount-only mode")
        assert(factory.isFactory and factory.customParams.quickstart_discountable, "not eligible " .. state.factory)
        assert(not used, "discount already spent for " .. state.commander)
        state.builder = assert(Spring.GetTeamUnitsByDefs(team, UnitDefNames[state.commander].id)[1], state.commander)
        orderFactory(team, state)
        return
    end
    if not state.unit then
        for _, id in ipairs(Spring.GetTeamUnitsByDefs(team, factory.id)) do
            if id ~= state.first then state.unit, state.created = id, frame end
        end
        if not state.unit then return end
    end
    assert(used == 1, "missing discount flag for " .. state.commander)
    -- BAR adds the discount in increments of at least 1.2% per frame.
    -- After 90 frames only normal construction can add more progress.
    if frame - state.created < 90 then return end
    local progress = select(5, Spring.GetUnitHealth(state.unit))
    if frame - state.created == 90 then
        state.progress = progress
        local normal = 90 * UnitDefNames[state.commander].buildSpeed / (Game.gameSpeed * factory.buildTime)
        if state.first then
            assert(math.abs(progress - normal) < 0.05,
                string.format("%s second progress %.3f expected %.3f", state.factory, progress, normal))
        else
            local bonus = discount / cost(factory.id)
            assert(progress >= bonus - 0.02 and progress <= bonus + normal + 0.03,
                string.format("%s first progress %.3f expected boost %.3f", state.factory, progress, bonus))
        end
    end
    if progress < 1 then return end
    local finish = snapshot(team)
    local metal, energy = state.start.metal - finish.metal, state.start.energy - finish.energy
    Spring.Echo(string.format("WR_FACTIONS discount %s #%d bonus=%d/%d progressAt3s=%.3f netCost=%.1fM %.1fE",
        state.factory, state.first and 2 or 1, state.first and 0 or discount, cost(factory.id), state.progress, metal, energy))
    -- Stock changes include commander income and work during the bonus animation.
    if not state.first then
        assert(metal < factory.metalCost * 0.55, "first factory too expensive " .. state.factory)
        state.first, state.unit = state.unit, nil
        orderFactory(team, state)
    else
        assert(metal > factory.metalCost * 0.8, "second factory too cheap " .. state.factory)
        state.done = true
        return true
    end
end

local function verifyDiscount(frame)
    assert(Spring.GetModOptions().quick_start == "factory_discount_only", "expected discount-only mode")
    local discount = Spring.GetGameRulesParam("quickStartFactoryDiscountAmount")
    assert(discount and discount > 0, "missing factory discount")
    local firstDone = buildPair(frame, 0, teams[1], discount)
    local column = buildPair(frame, 4, teams[5], discount)
    assert(frame < timeout - 30, "factory discount timeout")
    return firstDone and column
end

-- Put each human commander in a separate open-water site on Supreme
-- Isthmus before BAR snapshots the starting positions at frame 62.
local function prepareWater(team, commander)
    local id = assert(Spring.GetTeamUnitsByDefs(team, UnitDefNames[commander].id)[1], commander)
    for z = 768, Game.mapSizeZ - 768, 256 do
        for x = 768, Game.mapSizeX - 768, 256 do
            local clear = true
            for dz = -448, 448, 112 do
                for dx = -448, 448, 112 do
                    if Spring.GetGroundHeight(x + dx, z + dz) > -40 then clear = false end
                end
            end
            if clear and #Spring.GetUnitsInCylinder(x, z, 1600) == 0 then
                Spring.GiveOrderToUnit(id, CMD.STOP, {}, {})
                Spring.SetUnitPosition(id, x, z)
                return
            end
        end
    end
    error("no deep water site for " .. commander)
end

function gadget:GameFrame(frame)
    if offshore and frame == 45 then
        prepareWater(0, teams[1].commander)
        prepareWater(4, teams[5].commander)
    elseif discountOnly then
        if frame < 150 then return end
        local ok, done = pcall(verifyDiscount, frame)
        if ok and not done then return end
        if ok then Spring.Echo("WR_FACTIONS PASS Quick Start discount")
        else Spring.Echo("WR_FACTIONS FAIL Quick Start discount", done) end
        Spring.SetGameRulesParam("wr_discount_done", 1)
        gadgetHandler:RemoveGadget(self)
    elseif frame == 61 or frame == 70 then
        for i, team in ipairs(teams) do team[frame == 61 and "before" or "after"] = snapshot(i - 1) end
    elseif frame == 180 then
        local ok, err = pcall(verify)
        if ok then Spring.Echo("WR_FACTIONS PASS Quick Start")
        else Spring.Echo("WR_FACTIONS FAIL Quick Start", err) end
    end
end
