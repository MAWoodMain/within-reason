-- npm run verify:factions -- --escort
-- Full Metal Plate. Exchange attack and defense roles against each Legion
-- fighter at two warning distances. Unopposed pairs check both payloads.
function gadget:GetInfo()
    return {name = "Last Toll escorted raids", layer = 500, enabled = true}
end

local fps = Game.gameSpeed
local first, duration, interval = 5 * fps, 26 * fps, 32 * fps
local raids = {}
local function pair(attacker, fighter, distance)
    for _, direction in ipairs({1, -1}) do
        raids[#raids + 1] = {team = attacker, fighter = fighter, distance = distance, dir = direction}
    end
end
for team = 0, 1 do pair(team, nil, 3712) end
for _, fighter in ipairs({"legafigdef", "legvenator"}) do
    for _, distance in ipairs({2176, 3712}) do
        for team = 0, 1 do pair(team, fighter, distance) end
    end
end

if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame >= first + #raids * interval or Spring.GetGameRulesParam("wr_escort_done") then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

local function log(format, ...)
    Spring.Echo("WR_FACTIONS " .. string.format(format, ...))
end

local function point(x, z)
    return {x, Spring.GetGroundHeight(x, z), z}
end

local terrain, members, raid = {}, {}, nil
local function wing(name, count, team, dir, x, width, goal)
    local def = assert(UnitDefNames[name], name)
    local group = {ids = {}, metal = count * def.metalCost, energy = count * def.energyCost}
    for i = 1, count do
        local z = raid.z + dir * width * ((i - 1) / (count - 1) - 0.5)
        local y = Spring.GetGroundHeight(x, z) + 180
        local id = assert(Spring.CreateUnit(def.id, x, y, z, dir == 1 and 1 or 3, team), name)
        members[id], group.ids[i] = group, id
        if goal then
            -- Sweep the actual approach corridor with normal vision and AA
            -- target selection. Return to the lane if the first pass misses.
            Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {2}, {})
            Spring.GiveOrderToUnit(id, CMD.FIGHT, point(goal, z), {})
            Spring.GiveOrderToUnit(id, CMD.PATROL, point(x, z), {"shift"})
        else
            Spring.GiveOrderToUnit(id, CMD.ATTACK, {raid.target}, {})
        end
    end
    return group
end

local budget = 2180
local function fighters(name, metal, team, dir, x, goal)
    local count = math.floor(metal / UnitDefNames[name].metalCost + 0.5)
    return wing(name, count, team, dir, x, 960, goal)
end

local function launch(index)
    raid = raids[index]
    local dir, team = raid.dir, raid.team
    -- Fresh target footprint for every sortie, reflected across the map
    -- center for the return leg. Keep the commanders out of the flight path.
    local x = Game.mapSizeX / 2 + dir * 1856
    local z = 1536 + math.floor((index - 1) / 2) * 1024
    local start = x - dir * raid.distance
    raid.x, raid.z, raid.through = x, z, {}
    raid.target = assert(Spring.CreateUnit("armavp", x, Spring.GetGroundHeight(x,z), z, 0, 1 - team))
    raid.hp = Spring.GetUnitHealth(raid.target)
    -- The industrial site is known. Aircraft must acquire each other normally.
    local spotted = {los = true, radar = true}
    Spring.SetUnitLosState(raid.target, team, spotted)
    Spring.SetUnitLosMask(raid.target, team, spotted)

    local function attack()
        raid.bomber = team == 0 and "zzz_votive_eclipse" or "legphoenix"
        raid.bombs = wing(raid.bomber, team == 0 and 3 or 2, team, dir, start, 192)
        if raid.fighter then
            local name = team == 0 and "zzz_votive_seraph" or raid.fighter
            raid.escort = fighters(name, budget - raid.bombs.metal, team, dir, start + dir * 256, x + dir * 512)
        end
    end
    local function defend()
        if not raid.fighter then return end
        local name = team == 0 and raid.fighter or "zzz_votive_seraph"
        raid.cap = fighters(name, budget, 1 - team, -dir, x - dir * 320, start)
    end
    -- Reverse spawn order to avoid always favoring the same IDs.
    if dir == 1 then attack() defend() else defend() attack() end
end

function gadget:UnitPreDamaged(id, _, team, damage, paralyzer, weapon, _, attacker, _, attackerTeam)
    if raid and attacker and damage > 0 and not paralyzer and weapon and weapon >= 0 then
        if id == raid.target and members[attacker] == raid.bombs then
            raid.strike = true
        elseif members[id] and members[attacker] and team ~= attackerTeam then
            raid.contact = true
        end
    end
    return damage, 1
end

local function alive(id)
    return Spring.ValidUnitID(id) and not Spring.GetUnitIsDead(id) and not (GG.Crashing and GG.Crashing[id])
end

local function losses(group)
    local lost = 0
    for _, id in ipairs(group.ids) do
        if not alive(id) then lost = lost + 1 end
    end
    return lost
end

local function report(index)
    local through = 0
    for _ in pairs(raid.through) do through = through + 1 end
    local damage = raid.hp - (Spring.GetUnitHealth(raid.target) or 0)
    local bombs, escort, cap = raid.bombs, raid.escort, raid.cap
    local stats = string.format("through=%d/%d bombersLost=%d targetDamage=%.0f/%.0f",
        through, #bombs.ids, losses(bombs), damage, raid.hp)
    if raid.fighter then
        local cost = bombs.metal + escort.metal
        log("escort %02d attack=%s legionFighter=%s start=%d dir=%d budget=%dm/%dm energy=%de/%de %s escortLost=%d/%d defendersLost=%d/%d",
            index, raid.bomber, raid.fighter, raid.distance, raid.dir, cost, cap.metal, bombs.energy + escort.energy,
            cap.energy, stats, losses(escort), #escort.ids, losses(cap), #cap.ids)
        assert(math.abs(cost - cap.metal) <= budget * 0.05, "unmatched aircraft metal")
        assert(raid.contact, "no air-to-air contact in raid " .. index)
    else
        log("escort control %02d attack=%s dir=%d %s", index, raid.bomber, raid.dir, stats)
        assert(through > 0 and raid.strike and damage > 0, "unopposed bombing failed " .. raid.bomber)
    end

    -- Only one raid exists at a time. Reclaim survivors and crashing aircraft,
    -- then allow six seconds for projectiles to expire before clearing wrecks.
    local target = raid.target
    raid = nil
    members[target] = true
    for id in pairs(members) do
        if Spring.ValidUnitID(id) and not Spring.GetUnitIsDead(id) then Spring.DestroyUnit(id, false, true) end
    end
    members = {}
end

local function tick(frame)
    if frame == first then
        for _, id in ipairs(Spring.GetAllFeatures()) do terrain[id] = true end
        for team = 0, 1 do Spring.SetTeamResource(team, "es", 10000) end
    end
    if frame % 10 == 0 then
        for team = 0, 1 do Spring.AddTeamResource(team, "e", 10000) end
    end
    local index = math.floor((frame - first) / interval) + 1
    local elapsed = (frame - first) % interval
    if elapsed == 0 then
        for _, id in ipairs(Spring.GetAllFeatures()) do
            if not terrain[id] then Spring.DestroyFeature(id) end
        end
        launch(index)
    elseif elapsed == duration then
        report(index)
        return index == #raids
    elseif raid then
        -- Count each live bomber entering the last 512 elmos only once,
        -- independent of payload spread, repeated passes or crash damage.
        for _, id in ipairs(raid.bombs.ids) do
            if not raid.through[id] and alive(id) then
                local x, _, z = Spring.GetUnitPosition(id)
                if (x - raid.x)^2 + (z - raid.z)^2 <= 512^2 then raid.through[id] = true end
            end
        end
    end
end

local done
function gadget:GameFrame(frame)
    if done or frame < first then return end
    local ok, result = pcall(tick, frame)
    if not ok or result then
        done = true
        if ok then log("PASS escort %d raids including 4 controls", #raids)
        else log("FAIL escort %s", tostring(result)) end
        Spring.SetGameRulesParam("wr_escort_done", 1)
    end
end
