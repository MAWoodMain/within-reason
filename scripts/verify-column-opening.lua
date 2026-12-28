-- Full Metal Plate, one human against NullAI. Start with just the actual
-- spawned Marshal. Every other unit, including all income, comes from orders.
function gadget:GetInfo()
    return { name = "Dust Column unassisted opening", layer = 500, enabled = true }
end

local deadline = 30 * 600
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame >= deadline or Spring.GetGameRulesParam("wr_opening_done") then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

-- Orders are deliberately serial so the elapsed times include travel, factory
-- egress and resource shortages, not just nominal build times. Leave both
-- production lanes (+Z) clear. Positions are relative to the starting Marshal.
local marshal, barracks, arsenal = "zzz_column_marshal", "zzz_column_barracks", "zzz_column_arsenal"
local mex, solar = "zzz_column_base_mex", "zzz_column_base_solar"
local worker = "zzz_column_worker"
local plan = {
    {marshal, mex, -96, -96},
    {marshal, solar, 0, -128},
    {marshal, mex, 96, -96},
    {marshal, solar, -128, 16},
    {marshal, mex, -96, 128},
    {marshal, barracks, 128, 0},
    {barracks, worker},
    {barracks, "zzz_dust_rebel"},
    {barracks, "zzz_dust_rpg_trooper"},
}
for i = 1, 5 do
    local dx = 256 + 112 * (i - 1)
    plan[#plan + 1] = {marshal, mex, dx, -96}
    if i < 5 then plan[#plan + 1] = {marshal, solar, dx, 32} end
end
plan[#plan + 1] = {worker, arsenal, 464, 288}
plan[#plan + 1] = {arsenal, "zzz_column_engineer"}
plan[#plan + 1] = {arsenal, "zzz_dust_marauder"}

local units, completed = {}, {}
local index, started, produced = 1
local startX, startZ
local metalLow, energyLow = 0, 0
local interval = 5

local function log(text, ...)
    Spring.Echo("WR_FACTIONS opening " .. string.format(text, ...))
end

local function resources(kind)
    local amount, _, pull, income, expense = Spring.GetTeamResources(0, kind)
    -- Pressure estimate sampled every five frames, not a count of lost ticks.
    local low = amount < pull / 2 and pull > income and expense < pull
    return amount, income, low and interval or 0
end

local function issue(step)
    local source, target, dx, dz = unpack(step)
    local builder = assert(units[source], "missing " .. source)
    local defID = UnitDefNames[target].id
    assert(Spring.FindUnitCmdDesc(builder, -defID), "missing order for " .. target)
    local params = {}
    if dx then
        local x, z = startX + dx, startZ + dz
        params = {x, Spring.GetGroundHeight(x, z), z, 0}
        assert(Spring.TestBuildOrder(defID, unpack(params)) > 0, "blocked site for " .. target)
    end
    Spring.GiveOrderToUnit(builder, -defID, params, {})
    if target == arsenal then
        -- Compare immediate assistance against parallel solar expansion.
        local queued = {}
        if scenario == "solar" then
            local panel = UnitDefNames[solar].id
            for i = 1, 4 do
                local x, z = startX + 256 + 112 * (5 - i), startZ - 256
                local pos = {x, Spring.GetGroundHeight(x, z), z, 0}
                assert(Spring.TestBuildOrder(panel, unpack(pos)) > 0, "solar site blocked")
                Spring.GiveOrderToUnit(units[marshal], -panel, pos, queued)
                queued = {"shift"}
            end
        end
        Spring.GiveOrderToUnit(units[marshal], CMD.GUARD, {builder}, queued)
    end
end

local function stepOpening(frame)
    local metal, mi, lowM = resources("metal")
    local energy, ei, lowE = resources("energy")
    if not startX then
        local team = Spring.GetTeamUnits(0)
        assert(#team == 1 and Spring.GetUnitDefID(team[1]) == UnitDefNames[marshal].id, "expected only Marshal")
        units[marshal] = team[1]
        local x, _, z = Spring.GetUnitPosition(team[1])
        startX, startZ = x, z
        log("starting stock %.0f metal %.0f energy", metal, energy)
    end
    local step = plan[index]
    local source, target = step[1], step[2]
    if not started then
        issue(step)
        started = frame
    end
    metalLow, energyLow = metalLow + lowM, energyLow + lowE
    assert(frame < deadline - 30 and frame - started < 30 * 250, "timeout building " .. target)
    for _, id in ipairs(Spring.GetTeamUnitsByDefs(0, UnitDefNames[target].id)) do
        if not completed[id] and not Spring.GetUnitIsBeingBuilt(id) then
            local exitSeconds = 0
            if not step[3] then
                produced = produced or frame
                local x, _, z = Spring.GetUnitPosition(id)
                local fx, _, fz = Spring.GetUnitPosition(units[source])
                local radius = source == barracks and 64 or 88
                if math.max(math.abs(z - fz), math.abs(x - fx)) < radius then
                    assert(frame - produced < 30 * 20, "blocked factory exit for " .. target)
                    return
                end
                exitSeconds = (frame - produced) / 30
            end
            units[target], completed[id] = id, true
            if target == barracks or target == arsenal then
                local x, _, z = Spring.GetUnitPosition(id)
                Spring.GiveOrderToUnit(id, CMD.MOVE, {x, Spring.GetGroundHeight(x, z + 256), z + 256}, {})
            end
            log("t=%.1fs %s elapsed=%.1fs exit=%.1fs M=%.0f(+%.1f) E=%.0f(+%.1f) lowM=%.1fs lowE=%.1fs",
                frame / 30, target, (frame - started) / 30, exitSeconds, metal, mi, energy, ei,
                metalLow / 30, energyLow / 30)
            index, started, produced = index + 1, nil, nil
            if index > #plan then
                assert(mi > 2 and ei > 30, "income did not increase")
                if scenario == "solar" then assert(ei >= 230, "extra panels missing") end
                Spring.Echo("WR_FACTIONS PASS opening")
                return true
            end
            return
        end
    end
end

function gadget:GameFrame(frame)
    if frame < 150 or frame % interval ~= 0 then return end
    local ok, done = pcall(stepOpening, frame)
    if not ok then Spring.Echo("WR_FACTIONS FAIL opening", done) end
    if not ok or done then
        Spring.SetGameRulesParam("wr_opening_done", 1)
        gadgetHandler:RemoveGadget(self)
    end
end
