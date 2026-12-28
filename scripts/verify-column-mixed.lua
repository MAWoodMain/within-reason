-- npm run verify:factions -- --mixed
-- Full Metal Plate 1.7. Dust Column team 0, Cortex NullAI team 1.
function gadget:GetInfo()
    return {name = "Dust Column combined arms trials", layer = 500, enabled = true}
end

local fps = Game.gameSpeed
local start, limit, settle = 4*fps, 110*fps, 8*fps
local deadline = start + limit + settle + 2*fps
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame >= deadline or Spring.GetGameRulesParam("wr_column_mixed_done") then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

-- Each name/count pair forms a rank, front to back. At each tier keep the
-- Cortex force constant while trading some Dust armor for fire support.
local trials = {
    {
        control = {"zzz_dust_scorpion", 5},
        mixed   = {"zzz_dust_scorpion", 4, "zzz_dust_rpg_trooper", 2},
        cortex  = {"corraid", 3, "corstorm", 2},
    },
    {
        control = {"zzz_dust_marauder", 8},
        mixed   = {"zzz_dust_marauder", 5, "zzz_dust_rocket_buggy", 4},
        cortex  = {"correap", 4, "cormart", 2},
    },
    {
        control = {"zzz_column_heavy_convoy", 2},
        mixed   = {"zzz_column_heavy_convoy", 1, "zzz_dust_marauder", 5,
                   "zzz_dust_rocket_buggy", 2, "zzz_column_heavy_siege", 1},
        cortex  = {"corkarg", 4, "correap", 2, "cormart", 2, "corvroc", 1},
    },
}

local lanes, byUnit, margins = {}, {}, {}
local completed, contamination = 0, nil

local function deploy(lane, roster, team, dir)
    local group = {units = {}, cost = 0}
    for i = 1, #roster, 2 do
        local name, count = roster[i], roster[i+1]
        local def = assert(UnitDefNames[name], name)
        local rank = (i-1)/2
        local x = lane.x - dir * (lane.gap/2 + rank*96)
        for j = 1, count do
            local z = lane.z + (j - (count+1)/2)*96
            local id = assert(Spring.CreateUnit(def.id, x, Spring.GetGroundHeight(x,z),
                z, dir == 1 and 1 or 3, team), "spawn "..name)
            byUnit[id] = lane
            group.cost = group.cost + def.metalCost
            group.units[#group.units+1] = {
                id = id, metal = def.metalCost, z = z,
                goal = lane.x + dir * (lane.gap/2 + (3-rank)*96),
            }
        end
    end
    return group
end

local function setup()
    for tier, trial in ipairs(trials) do
        margins[tier] = {}
        for row, label in ipairs({"control", "mixed"}) do
            margins[tier][label] = {}
            for col, gap in ipairs({320, 320, 1120, 1120}) do
                local dir = col % 2 == 1 and 1 or -1
                local lane = {
                    tier = tier, label = label, gap = gap, dir = dir,
                    x = 3008 + (col-1)*2560, z = 1024 + (2*tier + row - 3)*2048,
                }
                -- Spawn the west side first in both mirrors. Facing lines
                -- share ordinary team vision, with no LOS masks or spotters.
                if dir == 1 then
                    lane.dust = deploy(lane, trial[label], 0, dir)
                    lane.cortex = deploy(lane, trial.cortex, 1, -dir)
                else
                    lane.cortex = deploy(lane, trial.cortex, 1, -dir)
                    lane.dust = deploy(lane, trial[label], 0, dir)
                end
                local a, b = lane.dust.cost, lane.cortex.cost
                assert(math.max(a,b) <= math.min(a,b)*1.05,
                    string.format("T%d %s budget %d/%d", tier, label, a, b))
                lanes[#lanes+1] = lane
            end
        end
    end
    for _, lane in ipairs(lanes) do
        for _, group in ipairs({lane.dust, lane.cortex}) do
            for _, u in ipairs(group.units) do
                Spring.GiveOrderToUnit(u.id, CMD.FIRE_STATE, {2}, {})
                Spring.GiveOrderToUnit(u.id, CMD.FIGHT,
                    {u.goal, Spring.GetGroundHeight(u.goal, u.z), u.z}, {})
            end
        end
    end
end

function gadget:UnitDamaged(id, _, team, amount, paralyzer, weapon, _, attacker, _, attackerTeam)
    if not attacker or amount <= 0 or paralyzer then return end
    local lane = byUnit[id]
    if lane ~= byUnit[attacker] then
        contamination = "outside damage "..attacker.." -> "..id
    elseif lane and attackerTeam ~= team and weapon and weapon >= 0 then
        lane.first = lane.first or Spring.GetGameFrame()
    end
end

-- HP-weight the metal of each survivor so a damaged heavy counts differently
-- from a damaged escort. Dead units contribute zero; overkill is never credited.
local function measure(lane, group)
    local value, count = 0, 0
    for _, u in ipairs(group.units) do
        local hp, max = Spring.GetUnitHealth(u.id)
        if hp and hp > 0 then
            local x, _, z = Spring.GetUnitPosition(u.id)
            assert(math.abs(x-lane.x) < 984 and math.abs(z-lane.z) < 720,
                "left isolated lane T"..lane.tier.." "..lane.label.." unit "..u.id)
            value = value + u.metal * math.min(1, hp/max)
            count = count + 1
        end
    end
    group.alive = count
    return 100 * value / group.cost
end

local function record(lane, frame)
    local a, b = lane.dust, lane.cortex
    local leftA, leftB = measure(lane, a), measure(lane, b)
    if not lane.stop and (a.alive == 0 or b.alive == 0 or frame >= start + limit) then
        lane.stop = frame
        for _, group in ipairs({a,b}) do
            for _, u in ipairs(group.units) do
                if Spring.ValidUnitID(u.id) then
                    Spring.GiveOrderToUnit(u.id, CMD.FIRE_STATE, {0}, {})
                    Spring.GiveOrderToUnit(u.id, CMD.STOP, {}, {})
                end
            end
        end
    end
    if not lane.stop or frame < lane.stop + settle then return end
    assert(lane.first, "no contact T"..lane.tier.." "..lane.label)
    local result = "timeout"
    if a.alive == 0 then result = b.alive == 0 and "draw" or "Cortex"
    elseif b.alive == 0 then result = "Dust" end
    local margin = leftA-leftB
    Spring.Echo(string.format(
        "WR_FACTIONS mixed T%d %s gap=%d dir=%d metal=%d/%d survivors=%d:%d/%d:%d left=%.1f/%.1f margin=%+.1f result=%s contact=%.1fs stop=%.1fs",
        lane.tier, lane.label, lane.gap, lane.dir, a.cost, b.cost, a.alive, #a.units,
        b.alive, #b.units, leftA, leftB, margin, result, (lane.first-start)/fps, (lane.stop-start)/fps))
    local row = margins[lane.tier][lane.label]
    row[lane.gap] = (row[lane.gap] or 0) + margin/2
    lane.done, completed = true, completed+1
end

local function run(frame)
    assert(not contamination, contamination)
    if frame == start then setup() end
    for _, lane in ipairs(lanes) do
        if not lane.done then record(lane, frame) end
    end
    if completed == #lanes then
        assert(completed == 24, "missing mixed trials")
        for tier, row in ipairs(margins) do
            for _, gap in ipairs({320, 1120}) do
                local control, mixed = row.control[gap], row.mixed[gap]
                Spring.Echo(string.format(
                    "WR_FACTIONS mixed-summary T%d gap=%d meanMargin control=%+.1f mixed=%+.1f delta=%+.1f",
                    tier, gap, control, mixed, mixed-control))
            end
        end
        return true
    end
    assert(frame < deadline - fps, "mixed timeout")
end

function gadget:GameFrame(frame)
    if frame < start or frame % 3 ~= 0 then return end
    local ok, result = pcall(run, frame)
    if not ok or result then
        Spring.Echo(ok and "WR_FACTIONS PASS mixed 24" or "WR_FACTIONS FAIL mixed "..tostring(result))
        Spring.SetGameRulesParam("wr_column_mixed_done", 1)
        gadgetHandler:RemoveGadget(self)
    end
end
