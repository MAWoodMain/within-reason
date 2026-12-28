-- npm run verify:factions -- --openings
-- Full Metal Plate 1.7, normal starting resources, one commander per team.
-- A controlled production comparison, not a combat or optimal build-order test.
function gadget:GetInfo()
    return {name = "Five faction vehicle openings", layer = 500, enabled = true}
end

local fps = Game.gameSpeed
local cutoff = 300 * fps
local deadline = cutoff + (scenario == "pushes" and 4 * 80 * fps or 0)
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 and Spring.GetMyPlayerID() == 0 then
            Spring.SendCommands("setminspeed 20", "setmaxspeed 20")
        end
        if frame >= deadline + fps or Spring.GetGameRulesParam("wr_openings_done") then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

-- With --pushes, replay the forces completed at minutes 2 through 5.
local pushes = scenario == "pushes" and VFS.Include("luarules/configs/zzz_verify_pushes.lua")
if pushes then
    function gadget:UnitDamaged(...) pushes.damaged(...) end
end

local function log(format, ...)
    Spring.Echo("WR_FACTIONS " .. string.format(format, ...))
end

-- The Technical is Dust Column's lightest fast vehicle. Report its higher
-- metal cost separately so the first-unit comparison remains interpretable.
local teams = {
    {name = "Order", commander = "zzz_votive_commander", mex = "zzz_votive_mex", solar = "zzz_votive_solar",
        factory = "zzz_votive_arsenal", scout = "zzz_votive_courier", tank = "zzz_votive_pilgrim"},
    {name = "Armada", commander = "armcom", mex = "armmex", solar = "armsolar",
        factory = "armvp", scout = "armfav", tank = "armstump"},
    {name = "Cortex", commander = "corcom", mex = "cormex", solar = "corsolar",
        factory = "corvp", scout = "corfav", tank = "corraid"},
    {name = "Legion", commander = "legcom", mex = "legmex", solar = "legsolar",
        factory = "legvp", scout = "legscout", tank = "leggat"},
    {name = "Dust", commander = "zzz_column_marshal", mex = "zzz_column_base_mex", solar = "zzz_column_base_solar",
        factory = "zzz_column_motor_pool", scout = "zzz_dust_technical", tank = "zzz_dust_scorpion"},
}

-- Identical offsets from each spawn, with a clear south exit for all plants.
-- Start production as soon as the plant finishes. Expand concurrently to
-- four extractors and six solar generators, then assist the vehicle line.
local plan = {
    {"mex", -112, 0}, {"solar", -112, -112}, {"mex", 0, -112}, {"mex", 112, -112},
    {"factory", 128, 32}, {"solar", -112, 112}, {"solar", -112, 224},
    {"mex", -112, 336}, {"solar", -112, 448}, {"solar", 0, 448}, {"solar", 0, 336},
}

local function setup(side, team)
    side.team, side.step, side.built, side.vehicles = team, 1, {}, 0
    for _, key in ipairs({"commander", "mex", "solar", "factory", "scout", "tank"}) do
        local def = assert(UnitDefNames[side[key]], "missing " .. side[key])
        side[key] = def
    end
    local start = Spring.GetTeamUnitsByDefs(team, side.commander.id)
    assert(#start == 1, "wrong commander for " .. side.name)
    side.builder = start[1]
    local x, _, z = Spring.GetUnitPosition(side.builder)
    side.x, side.z = x, z
end

local function order(builder, def, params, shift)
    assert(Spring.FindUnitCmdDesc(builder, -def.id), "no command " .. def.name)
    Spring.GiveOrderToUnit(builder, -def.id, params, shift and {"shift"} or {})
end

local function develop(side, frame)
    local site = plan[side.step]
    if not site then return end
    local key, dx, dz = unpack(site)
    local def = side[key]
    if not side.started then
        local x, z = side.x + dx, side.z + dz
        local params = {x, Spring.GetGroundHeight(x,z), z, 0}
        assert(Spring.TestBuildOrder(def.id, unpack(params)) > 0, side.name .. " bad site " .. side.step)
        order(side.builder, def, params)
        side.started = true
    end
    for _, id in ipairs(Spring.GetTeamUnitsByDefs(side.team, def.id)) do
        if not side.built[id] and not Spring.GetUnitIsBeingBuilt(id) then
            side.built[id] = true
            if key == "factory" then
                side.plant, side.factoryTime = id, frame / fps
                order(id, side.scout, {})
                for i = 1, 40 do order(id, side.tank, {}, true) end
            end
            side.started, side.step = false, side.step + 1
            if not plan[side.step] then
                side.assistTime = frame / fps
                Spring.GiveOrderToUnit(side.builder, CMD.GUARD, {side.plant}, {})
            end
            return
        end
    end
end

-- Count only completed, surviving vehicles. Move each into its own parking
-- space so the factory exit cannot skew production as the army accumulates.
local function army(side, frame)
    local metal, tanks = 0, 0
    for _, key in ipairs({"scout", "tank"}) do
        local def = side[key]
        for _, id in ipairs(Spring.GetTeamUnitsByDefs(side.team, def.id)) do
            if not Spring.GetUnitIsBeingBuilt(id) then
                metal = metal + def.metalCost
                if key == "tank" then tanks = tanks + 1 end
                if not side.built[id] then
                    side.built[id] = true
                    if key == "scout" then side.scoutTime = frame / fps end
                    if key == "tank" and not side.tankTime then side.tankTime = frame / fps end
                    local n = side.vehicles
                    local x = side.x + 432 - 64 * math.floor(n / 6)
                    local z = side.z + 112 + 64 * (n % 6)
                    Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {0}, {})
                    Spring.GiveOrderToUnit(id, CMD.MOVE, {x, Spring.GetGroundHeight(x,z), z}, {})
                    side.vehicles = n + 1
                end
            end
        end
    end
    return metal, tanks
end

local function sample(side, frame, metal, tanks)
    local stored, _, _, income = Spring.GetTeamResources(side.team, "metal")
    local _, _, _, energy = Spring.GetTeamResources(side.team, "energy")
    local latest = Spring.GetTeamStatsHistory(side.team)
    local stats = Spring.GetTeamStatsHistory(side.team, latest, latest)[1]
    log("opening %s t=%ds income=%.2fm/s %.2fe/s grossMetal=%.1f stored=%.1f standingMetal=%d tanks=%d",
        side.name, frame / fps, income, energy, stats.metalProduced, stored, metal, tanks)
    if pushes and frame >= 120 * fps then
        pushes.capture(side, frame / fps, metal, tanks)
        if frame == cutoff then
            Spring.GiveOrderToUnit(side.builder, CMD.STOP, {}, {})
            Spring.GiveOrderToUnit(side.plant, CMD.STOP, {}, {})
        end
    end
    if frame == cutoff then
        assert(side.assistTime, side.name .. " stalled at site " .. side.step)
        assert(side.scoutTime and side.tankTime and tanks > 0, side.name .. " vehicle production stalled")
        assert(stats.metalProduced > 0 and income > 0, side.name .. " missing metal")
        log("race %s factory=%.2fs scout=%.2fs (%s %dm) firstTank=%.2fs assist=%.2fs tanks=%d (%s %dm) standingMetal=%d grossMetal=%.1f",
            side.name, side.factoryTime, side.scoutTime, side.scout.name, side.scout.metalCost,
            side.tankTime, side.assistTime, tanks, side.tank.name, side.tank.metalCost, metal, stats.metalProduced)
    end
end

local function run(frame)
    if frame > cutoff then
        local finished = pushes.tick(frame - cutoff)
        if frame == deadline then assert(finished, "incomplete push trials") end
        return
    end
    for i, side in ipairs(teams) do
        if frame == 5 * fps then setup(side, i-1) end
        develop(side, frame)
        local metal, tanks = army(side, frame)
        if frame % (60 * fps) == 0 then sample(side, frame, metal, tanks) end
    end
end

local done
function gadget:GameFrame(frame)
    if done or frame < 5 * fps or frame % 5 ~= 0 then return end
    local ok, err = pcall(run, frame)
    if not ok or frame == deadline then
        done = true
        Spring.Echo(ok and "WR_FACTIONS PASS five vehicle openings" or ("WR_FACTIONS FAIL " .. tostring(err)))
        Spring.SetGameRulesParam("wr_openings_done", 1)
    end
end
