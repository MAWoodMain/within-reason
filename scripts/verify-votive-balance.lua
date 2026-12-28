-- npm run verify:factions -- --balance
-- Full Metal Plate 1.7, The Order of the Last Toll vs Cortex NullAI. The opening uses only
-- actual build orders. Spawn the combat trials AFTER measuring the economy.
function gadget:GetInfo()
    return { name = "The Order of the Last Toll balance verifier", layer = 500, enabled = true }
end

local fps = Game.gameSpeed
local deadline = 1900 * fps
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame >= deadline or Spring.GetGameRulesParam("wr_votive_balance_done") then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

local function log(format, ...)
    Spring.Echo("WR_FACTIONS " .. string.format(format, ...))
end

-- Fixed coordinates on this uniform metal map. Leave the +Z side of both
-- factories clear. The commander assists the Deacon on the advanced factory.
local opening = {
    {"commander", "mex", 400, 512},
    {"commander", "solar", 400, 400},
    {"commander", "mex", 512, 400},
    {"commander", "mex", 624, 400},
    {"commander", "chapel", 640, 544},
    {"chapel", "deacon"},
    {"chapel", "cantor"},
    {"commander", "mex", 400, 624},
    {"commander", "mex", 512, 624},
    {"commander", "mex", 512, 736},
    {"commander", "solar", 400, 736},
    {"commander", "solar", 288, 736},
    {"commander", "solar", 288, 624},
    {"deacon", "forge", 912, 784},
    {"forge", "toller"},
    {"forge", "prelate"},
    -- Send both builders to assist the Prelate, with fresh metal fields
    -- down the east edge of the base. Keep the Basilica's exit clear.
    {"prelate", "reactor", 1184, 928},
    {"prelate", "moho", 1312, 928},
    {"prelate", "moho", 1456, 928},
    {"prelate", "moho", 1600, 928},
    {"prelate", "moho", 1744, 928},
    {"prelate", "vault", 1744, 1056},
    {"prelate", "basilica", 1488, 1248},
    {"basilica", "carillon"},
}
local built, index, started = {}, 1, nil
local function advance(frame)
    local source, target, x, z = unpack(opening[index])
    local def = UnitDefNames["zzz_votive_" .. target]
    if not started then
        local builder = assert(built[source], "missing " .. source)
        assert(Spring.FindUnitCmdDesc(builder, -def.id), "missing command " .. target)
        local params = {}
        if x then
            params = {x, Spring.GetGroundHeight(x, z), z, 0}
            assert(Spring.TestBuildOrder(def.id, unpack(params)) > 0, "placement " .. target)
        end
        Spring.GiveOrderToUnit(builder, -def.id, params, {})
        if target == "reactor" then
            Spring.GiveOrderToUnit(built.commander, CMD.GUARD, {builder}, {})
            Spring.GiveOrderToUnit(built.deacon, CMD.GUARD, {builder}, {})
        elseif target == "forge" then
            Spring.GiveOrderToUnit(built.commander, CMD.GUARD, {builder}, {})
        end
        started = frame
    end
    for _, id in ipairs(Spring.GetTeamUnitsByDefs(0, def.id)) do
        if not built[id] and not Spring.GetUnitIsBeingBuilt(id) then
            built[target], built[id] = id, true
            local _, _, _, metal = Spring.GetTeamResources(0, "metal")
            local _, _, _, energy = Spring.GetTeamResources(0, "energy")
            log("opening t=%.1fs %s took %.1fs income=%.1fm/s %.1fe/s",
                frame / fps, target, (frame - started) / fps, metal, energy)
            if target == "toller" then
                Spring.GiveOrderToUnit(id, CMD.MOVE, {768, 0, 1328}, {})
            elseif target == "chapel" then
                local income = Spring.GetUnitResources(built.mex)
                local _, _, power = Spring.GetUnitResources(built.solar)
                assert(income > 0 and power > 0, "opening production")
                log("mex %.2fm/s metal payback=%.1fs solar %.1fe/s",
                    income, UnitDefNames.zzz_votive_mex.metalCost / income, power)
            end
            index, started = index + 1, nil
            return not opening[index]
        end
    end
end

-- Pitched fights start at a fixed separation. Match the squad metal budget
-- to the closest whole Grunt. The artillery and AA drills use spotted targets.
local lanes = {
    {"runner", "corak", 145},
    {"cantor", "armwar", 220},
    {"toller", "armzeus", 230},
    {"tower", "corraid", 260},
    {"cantor", "corak", 180, 3},
    {"organ", "cormstor", 820, drill = true},
    {"chime", "corape", 420, drill = true},
}
local attack, members = nil, {}
local function deploy(lane, name, team, count, x, center)
    local def = UnitDefNames[name]
    local side = {name = name, count = count, metal = def.metalCost * count, ids = {}, lane = lane}
    for i = 1, count do
        local z = center + (i - (count + 1) / 2) * 40
        local y = Spring.GetGroundHeight(x, z) + (def.canFly and 120 or 0)
        local id = assert(Spring.CreateUnit(def.id, x, y, z, team == 0 and 1 or 3, team), name)
        Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {0}, {})
        Spring.GiveOrderToUnit(id, CMD.MOVE_STATE, {0}, {})
        local spotted = {los = true, radar = true}
        Spring.SetUnitLosState(id, 1 - team, spotted)
        Spring.SetUnitLosMask(id, 1 - team, spotted)
        members[id] = side
        side.ids[i] = id
    end
    return side
end

local function setUp(frame)
    attack = frame + 2 * fps
    for i, lane in ipairs(lanes) do
        local unit, stock, range, squad = unpack(lane)
        local z = 1000 + (i - 1) * 1600
        lane.a = deploy(lane, "zzz_votive_" .. unit, 0, squad or 1, 4800, z)
        local opponents = squad and math.floor(lane.a.metal / UnitDefNames[stock].metalCost + 0.5) or 1
        lane.b = deploy(lane, stock, 1, opponents, 4800 + range, z)
        if UnitDefNames[stock].canFly then
            local x = 4800 + range
            Spring.GiveOrderToUnit(lane.b.ids[1], CMD.MOVE, {x, Spring.GetGroundHeight(x,z), z - 160}, {})
            Spring.GiveOrderToUnit(lane.b.ids[1], CMD.PATROL, {x, Spring.GetGroundHeight(x,z), z + 160}, {"shift"})
        end
    end
end

function gadget:UnitDamaged(id, _, _, damage, paralyzer, weapon, _, attacker)
    local side = members[attacker]
    if not side or side.first or paralyzer or damage <= 0 or not weapon or weapon < 0 then return end
    local victim = members[id]
    if victim and victim ~= side and victim.lane == side.lane then
        side.first = Spring.GetGameFrame()
    end
end

local function health(side)
    local hp, survivors = 0, 0
    for _, id in ipairs(side.ids) do
        local current = Spring.GetUnitHealth(id)
        if current and current > 0 then
            hp, survivors = hp + current, survivors + 1
        end
    end
    return hp, survivors
end

local function combat(frame)
    if frame < attack then return end
    local complete = frame > attack
    for _, lane in ipairs(lanes) do
        local a, b = lane.a, lane.b
        if frame == attack then
            a.hp, b.hp = health(a), health(b)
            for _, side in ipairs(lane.drill and {a} or {a,b}) do
                for _, id in ipairs(side.ids) do
                    Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {2}, {})
                    if side.count == 1 then
                        local target = side == a and b.ids[1] or a.ids[1]
                        Spring.GiveOrderToUnit(id, CMD.ATTACK, {target}, {})
                    end
                end
            end
        elseif not lane.done then
            local hpA, leftA = health(a)
            local hpB, leftB = health(b)
            local seconds = (frame - attack) / fps
            if leftA == 0 or leftB == 0 or seconds >= 45 then
                assert(a.first and hpB < b.hp, "no damage from " .. a.name .. " vs " .. b.name)
                assert(lane.drill or b.first, "no return fire from " .. b.name)
                -- Net HP removed over the whole encounter includes aim time
                -- and excludes overkill, unlike summing raw damage events.
                local dps = (b.hp - hpB) / seconds
                log("%dx%s(%dm) vs %dx%s(%dm) range=%d first=%.2fs duration=%.2fs survivors=%d/%d hp=%.0f/%.0f dps=%.1f dps/100m=%.1f",
                    a.count, a.name, a.metal, b.count, b.name, b.metal, lane[3],
                    (a.first - attack) / fps, seconds, leftA, leftB, hpA, hpB, dps, 100 * dps / a.metal)
                lane.done = true
            else
                complete = false
            end
        end
    end
    return complete
end

local function tick(frame)
    if frame >= deadline - fps then
        error("timeout " .. (attack and "combat" or opening[index][2]))
    end
    if attack then return combat(frame) end
    if frame % 5 ~= 0 then return end
    if not built.commander then
        built.commander = assert(Spring.GetTeamUnitsByDefs(0, UnitDefNames.zzz_votive_commander.id)[1], "commander")
    end
    if advance(frame) then setUp(frame) end
end

function gadget:GameFrame(frame)
    if frame < 150 then return end
    local ok, done = pcall(tick, frame)
    if not ok or done then
        if ok then log("PASS Votive balance") else log("FAIL Votive balance %s", tostring(done)) end
        Spring.SetGameRulesParam("wr_votive_balance_done", 1)
        gadgetHandler:RemoveGadget(self)
    end
end
