-- npm run verify:factions -- --dogfights
-- Full Metal Plate, Order vs Cortex NullAI, both commander packs enabled.
-- Each opposing airframe gets two mirrored pairs, with tight then wide lines.
-- All sorties are independent and use natural acquisition and weapon tracking.
function gadget:GetInfo()
    return {name = "Last Toll fighter trials", layer = 500, enabled = true}
end

local fps = Game.gameSpeed
local deadline = 695 * fps
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame >= deadline or Spring.GetGameRulesParam("wr_dogfights_done") then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

local function log(format, ...)
    Spring.Echo("WR_FACTIONS " .. string.format(format, ...))
end

local matchups = {}
local function opponents(order, names)
    for _, name in ipairs(names) do
        matchups[#matchups+1] = {order, name, score = 0, wins = 0, losses = 0}
    end
end
opponents("zzz_votive_swift", {"zzz_column_air_thorn", "armfig", "corveng", "legfig"})
opponents("zzz_votive_seraph", {"zzz_column_air_needle", "armhawk", "corvamp", "legafigdef", "legvenator"})

-- Keep squads small where possible, without rounding a whole fighter's worth
-- of metal in favor of either side. Read costs after BAR applies its modifiers.
local function squads(match)
    local a, b = assert(UnitDefNames[match[1]], match[1]), assert(UnitDefNames[match[2]], match[2])
    assert(a.canFly and b.canFly, "expected aircraft")
    for n = 6, 40 do
        local budget = n * a.metalCost
        local m = math.floor(budget / b.metalCost + .5)
        if math.abs(m * b.metalCost - budget) <= .01 * budget then
            return n, m
        end
    end
    error("cannot match costs for " .. match[1] .. " vs " .. match[2])
end

local members = {}
local function deploy(name, count, team, direction, width, x, z)
    local def = UnitDefNames[name]
    local wing = {ids = {}, metal = count * def.metalCost}
    for i = 1, count do
        local row = z + ((i-1) / (count-1) - .5) * width
        local start = x - direction * 880
        local y = Spring.GetGroundHeight(start, row) + 150
        local id = assert(Spring.CreateUnit(def.id, start, y, row, direction == 1 and 1 or 3, team), name)
        members[id], wing.ids[i] = wing, id
        Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {2}, {})
        -- Both lines fly through each other. Return across the same airspace
        -- if a pilot loses contact instead of idling after the initial pass.
        local finish = x + direction * 880
        Spring.GiveOrderToUnit(id, CMD.FIGHT, {finish, Spring.GetGroundHeight(finish, row), row}, {})
        Spring.GiveOrderToUnit(id, CMD.PATROL, {start, Spring.GetGroundHeight(start, row), row}, {"shift"})
    end
    return wing
end

local startFrame, trial = nil, 1
local match, order, rival
local function launch(frame)
    match = matchups[math.ceil(trial / 4)]
    local n, m = squads(match)
    local direction = trial % 2 == 1 and 1 or -1
    local width = (math.max(n, m) - 1) * ((trial-1) % 4 < 2 and 48 or 84)
    local x, z = Game.mapSizeX / 2, Game.mapSizeZ / 2
    startFrame = frame
    -- Reverse the creation order as well as the direction of approach.
    if direction == 1 then
        order = deploy(match[1], n, 0, direction, width, x, z)
        rival = deploy(match[2], m, 1, -direction, width, x, z)
    else
        rival = deploy(match[2], m, 1, -direction, width, x, z)
        order = deploy(match[1], n, 0, direction, width, x, z)
    end
end

-- Record hits before BAR's crashing-aircraft gadget can cancel lethal damage.
function gadget:UnitPreDamaged(id, _, _, damage, paralyzer, weapon, _, attacker)
    local wing = members[attacker]
    if wing and members[id] and wing ~= members[id] and damage > 0 and not paralyzer
        and weapon and weapon >= 0 and not wing.first then
        wing.first = (Spring.GetGameFrame() - startFrame) / fps
    end
    return damage, 1
end

local function value(wing)
    local count, fraction = 0, 0
    for _, id in ipairs(wing.ids) do
        local hp, maximum = Spring.GetUnitHealth(id)
        if hp and hp > 0 and not (GG.Crashing and GG.Crashing[id]) then
            count = count + 1
            fraction = fraction + math.min(1, hp / maximum)
        end
    end
    -- All units within one wing cost the same, so this is remaining metal
    -- weighted by health and divided by that wing's starting metal.
    return count, fraction / #wing.ids
end

local function clear()
    members = {}
    for _, wing in ipairs({order, rival}) do
        for _, id in ipairs(wing.ids) do
            if Spring.ValidUnitID(id) and not Spring.GetUnitIsDead(id) then
                Spring.DestroyUnit(id, false, true)
            end
        end
    end
end

local function score()
    local left, a = value(order)
    local right, b = value(rival)
    local delta = (a - b) * 100
    log("dogfight %02d %dx%s(%dm) vs %dx%s(%dm) firstHit=%.2f/%.2fs alive=%d/%d retained=%.1f%%/%.1f%% delta=%+.1fpp",
        trial, #order.ids, match[1], order.metal, #rival.ids, match[2], rival.metal,
        order.first or -1, rival.first or -1, left, right, a * 100, b * 100, delta)
    assert(order.first or rival.first, "no fighter contact in trial " .. trial)
    match.score = match.score + delta
    if delta > 0 then match.wins = match.wins + 1 end
    if delta < 0 then match.losses = match.losses + 1 end
    if trial % 4 == 0 then
        log("dogfight mean %s vs %s delta=%+.1fpp W/D/L=%d/%d/%d", match[1], match[2],
            match.score / 4, match.wins, 4 - match.wins - match.losses, match.losses)
    end
    clear()
    trial = trial + 1
end

local function tick(frame)
    if frame >= deadline - fps then error("timeout at trial " .. trial) end
    if not startFrame or frame == startFrame + 19 * fps then
        -- No simultaneous bouts. Reclaim every surviving or crashing aircraft
        -- and let projectiles expire for three seconds between trials.
        launch(frame)
    elseif frame == startFrame + 16 * fps then
        score()
        return trial > #matchups * 4
    end
end

local done
function gadget:GameFrame(frame)
    if done or frame < 5 * fps then return end
    local ok, result = pcall(tick, frame)
    if not ok or result then
        done = true
        if ok then log("PASS dogfights %d sorties", trial - 1) else log("FAIL dogfights %s", tostring(result)) end
        Spring.SetGameRulesParam("wr_dogfights_done", 1)
    end
end
