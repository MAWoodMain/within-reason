-- npm run verify:factions -- --dogfights (or --interceptors or --pelagic-air)
-- Full Metal Plate, Order vs Cortex NullAI, both commander packs enabled.
-- Two mirrored pairs per opponent, with tight then wide lines. In the
-- interceptor trial, repeat both Legion T2 matchups at three more distances.
-- All sorties are independent and use natural acquisition and weapon tracking.
function gadget:GetInfo()
    return {name = "Faction fighter trials", layer = 500, enabled = true}
end

local fps = Game.gameSpeed
local focused = VFS.FileExists("luarules/configs/zzz_verify_interceptors.lua")
local sorties = {}
local function opponents(order, names, distances)
    for _, name in ipairs(names) do
        local match = {order, name, score = 0, wins = 0, losses = 0, count = #distances * 4}
        for _, distance in ipairs(distances) do
            for _, spacing in ipairs({48, 84}) do
                for _, direction in ipairs({1, -1}) do
                    sorties[#sorties+1] = {
                        match = match, distance = distance, spacing = spacing, direction = direction,
                    }
                end
            end
        end
    end
end
if scenario == "pelagic-air" then
    opponents("zzz_pelagic_ray", {"zzz_column_air_thorn", "zzz_votive_swift", "armfig", "corveng", "legfig"},
        {1240, 2320})
    opponents("zzz_pelagic_osprey", {"zzz_column_air_needle", "zzz_votive_seraph", "armhawk", "corvamp",
        "legafigdef", "legvenator"}, {1240, 2320})
else
    if not focused then
        opponents("zzz_votive_swift", {"zzz_column_air_thorn", "armfig", "corveng", "legfig"}, {1760})
    end
    opponents("zzz_votive_seraph", {"zzz_column_air_needle", "armhawk", "corvamp"}, {1760})
    opponents("zzz_votive_seraph", {"legafigdef", "legvenator"}, focused and {1760, 1240, 2320, 2800} or {1760})
end

local duration, pause = 16 * fps, 3 * fps
local deadline = 11 * fps + #sorties * (duration + pause)
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then
            local speed = scenario == "pelagic-air" and 80 or 20
            Spring.SendCommands("setmaxspeed "..speed, "setminspeed "..speed)
        end
        if frame >= deadline or Spring.GetGameRulesParam("wr_dogfights_done") then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

local function log(format, ...)
    Spring.Echo("WR_FACTIONS " .. string.format(format, ...))
end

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
local function deploy(name, count, team, direction, width, distance)
    local def = UnitDefNames[name]
    local x, z = Game.mapSizeX / 2, Game.mapSizeZ / 2
    local start, finish = x - direction * distance / 2, x + direction * distance / 2
    local wing = {ids = {}, metal = count * def.metalCost, weapon = def.weapons[1].weaponDef}
    for i = 1, count do
        local row = z + ((i-1) / (count-1) - .5) * width
        local y = Spring.GetGroundHeight(start, row) + 150
        local id = assert(Spring.CreateUnit(def.id, start, y, row, direction == 1 and 1 or 3, team), name)
        members[id], wing.ids[i] = wing, id
        Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {2}, {})
        -- Both lines fly through each other. Return across the same airspace
        -- if a pilot loses contact instead of idling after the initial pass.
        Spring.GiveOrderToUnit(id, CMD.FIGHT, {finish, Spring.GetGroundHeight(finish, row), row}, {})
        Spring.GiveOrderToUnit(id, CMD.PATROL, {start, Spring.GetGroundHeight(start, row), row}, {"shift"})
    end
    return wing
end

local startFrame, trial = nil, 1
local match, order, rival
local function launch(frame)
    local sortie = sorties[trial]
    match = sortie.match
    local n, m = squads(match)
    local direction = sortie.direction
    local width = (math.max(n, m) - 1) * sortie.spacing
    startFrame = frame
    -- Reverse the creation order as well as the direction of approach.
    if direction == 1 then
        order = deploy(match[1], n, 0, direction, width, sortie.distance)
        rival = deploy(match[2], m, 1, -direction, width, sortie.distance)
    else
        rival = deploy(match[2], m, 1, -direction, width, sortie.distance)
        order = deploy(match[1], n, 0, direction, width, sortie.distance)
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
    -- Include shots whose launching aircraft have already crashed.
    for _, projectile in ipairs(Spring.GetProjectilesInRectangle(0, 0, Game.mapSizeX, Game.mapSizeZ, false, true)) do
        local weapon = Spring.GetProjectileDefID(projectile)
        if weapon == order.weapon or weapon == rival.weapon then
            Spring.DeleteProjectile(projectile)
        end
    end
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
    local sortie = sorties[trial]
    log("dogfight %02d %dx%s(%dm) vs %dx%s(%dm) firstHit=%.2f/%.2fs alive=%d/%d retained=%.1f%%/%.1f%% delta=%+.1fpp%s",
        trial, #order.ids, match[1], order.metal, #rival.ids, match[2], rival.metal,
        order.first or -1, rival.first or -1, left, right, a * 100, b * 100, delta,
        string.format(" distance=%d spacing=%d dir=%d", sortie.distance, sortie.spacing, sortie.direction))
    assert(order.first or rival.first, "no fighter contact in trial " .. trial)
    match.score = match.score + delta
    if delta > 0 then match.wins = match.wins + 1 end
    if delta < 0 then match.losses = match.losses + 1 end
    if not sorties[trial+1] or sorties[trial+1].match ~= match then
        log("dogfight mean %s vs %s delta=%+.1fpp W/D/L=%d/%d/%d", match[1], match[2],
            match.score / match.count, match.wins, match.count - match.wins - match.losses, match.losses)
    end
    clear()
    trial = trial + 1
end

local function tick(frame)
    if frame >= deadline - fps then error("timeout at trial " .. trial) end
    if not startFrame or frame == startFrame + duration + pause then
        -- No simultaneous bouts. Reclaim every surviving or crashing aircraft
        -- and let projectiles expire for three seconds between trials.
        launch(frame)
    elseif frame == startFrame + duration then
        score()
        return trial > #sorties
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
