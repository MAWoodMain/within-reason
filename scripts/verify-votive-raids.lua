-- npm run verify:factions -- --raids
-- Full Metal Plate 1.7. Five independent tower lines receive the same raid.
-- Each mirrored trial uses a fresh strip of terrain, clear of prior wrecks.
function gadget:GetInfo()
    return {name = "Last Toll tower trials", layer = 500, enabled = true}
end

local towers = {"zzz_votive_tower", "zzz_column_base_nest", "armllt", "corllt", "leglht"}
local waves = {{"corak", 12}, {"armflash", 6}}
local budget = 350
local first, period = 5 * Game.gameSpeed, 45 * Game.gameSpeed
local stop = first + 2 * #waves * period

if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame >= stop + 30 or Spring.GetGameRulesParam("wr_raids_done") then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

local lanes, membership, interference
local function deploy(name, count, team, lane, x, z, direction, spacing)
    local def = assert(UnitDefNames[name], name)
    local group = {name = name, spent = count * def.metalCost, ids = {}}
    for i = 1, count do
        local row = z + direction * (i - (count + 1) / 2) * spacing
        local facing = (team == 0) == (direction == 1) and 1 or 3
        local id = assert(Spring.CreateUnit(def.id, x, Spring.GetGroundHeight(x, row), row, facing, team), name)
        membership[id], group.ids[i] = lane, id
        Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {2}, {})
        if team == 1 then
            -- Advance through the line with natural detection and target choice.
            local goal = x - direction * 896
            Spring.GiveOrderToUnit(id, CMD.FIGHT, {goal, Spring.GetGroundHeight(goal, row), row}, {})
        end
    end
    return group
end

local function launch(trial)
    lanes, membership = {}, {}
    local wave = waves[math.ceil(trial / 2)]
    local direction = trial % 2 == 1 and 1 or -1
    local mid = Game.mapSizeX * (0.25 + 0.2 * (trial - 1))
    for i, name in ipairs(towers) do
        local z = Game.mapSizeZ * (i - 0.5) / #towers
        if direction < 0 then z = Game.mapSizeZ - z end
        local count = math.max(1, math.floor(budget / assert(UnitDefNames[name], name).metalCost + 0.5))
        local lane = {direction = direction, hits = 0}
        lanes[i] = lane
        lane.defense = deploy(name, count, 0, lane, mid - direction * 352, z, direction, 64)
        lane.raid = deploy(wave[1], wave[2], 1, lane, mid + direction * 352, z, direction, 40)
    end
end

function gadget:UnitDamaged(id, _, team, damage, paralyzer, _, _, attacker, _, attackerTeam)
    local lane = membership and membership[id]
    if not lane or damage <= 0 or paralyzer or not attacker then return end
    if membership[attacker] ~= lane then
        interference = true
    elseif team == 1 and attackerTeam == 0 then
        lane.hits = lane.hits + 1
    end
end

-- Log both surviving hull value and HP-weighted metal to expose close wins.
local function tally(group)
    local hp, alive, weighted = 0, 0, 0
    local price = group.spent / #group.ids
    for _, id in ipairs(group.ids) do
        local health, maxHealth = Spring.GetUnitHealth(id)
        if health and health > 0 and not Spring.GetUnitIsDead(id) then
            alive, hp = alive + 1, hp + health
            weighted = weighted + price * health / maxHealth
        end
    end
    return string.format("%s count=%d spent=%.0f alive=%d hp=%.0f metal=%.0f weighted=%.1f",
        group.name, #group.ids, group.spent, alive, hp, alive * price, weighted)
end

local function report(trial)
    assert(not interference, "raid lane interference")
    for _, lane in ipairs(lanes) do
        assert(lane.hits > 0, "no tower hits " .. lane.defense.name)
        Spring.Echo(string.format("WR_FACTIONS raid trial=%d facing=%d defense=%s attack=%s hits=%d",
            trial, lane.direction, tally(lane.defense), tally(lane.raid), lane.hits))
    end
    for id in pairs(membership) do
        if Spring.ValidUnitID(id) then Spring.DestroyUnit(id, false, true) end
    end
    lanes, membership = nil, nil
end

local function run(frame)
    if frame == first then
        assert(Game.mapSizeX >= 10240 and Game.mapSizeZ >= 8192, "raid lanes need Full Metal Plate")
        Spring.SetTeamResource(0, "es", 5000)
    end
    -- Isolate combat from the upkeep of stock laser turrets.
    Spring.AddTeamResource(0, "e", 2000)
    local elapsed = frame - first
    if elapsed % period ~= 0 then return end
    local trial = elapsed / period
    if trial > 0 then report(trial) end
    if frame < stop then launch(trial + 1) end
end

local done
function gadget:GameFrame(frame)
    if done or frame < first or frame % 5 ~= 0 then return end
    local ok, err = pcall(run, frame)
    if not ok or frame == stop then
        done = true
        Spring.Echo(ok and "WR_FACTIONS PASS" or ("WR_FACTIONS FAIL " .. tostring(err)))
        Spring.SetGameRulesParam("wr_raids_done", 1)
    end
end
