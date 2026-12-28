-- Full Metal Plate test overlay. Fire into passive targets with perfect sight.
-- "raised" recreates the former double Y offset on a disposable duplicate.
-- A hit here means positive damage, including splash. Count full hits separately.
function gadget:GetInfo()
    return { name = "Dust Column shell geometry", layer = 500, enabled = true }
end

local start = 180
local cutoff = start + 72 * Game.gameSpeed
local done = cutoff + 8 * Game.gameSpeed
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame == done + 30 then Spring.SendCommands("quitforce") end
    end
    return
end

-- Stock and Dust firing at identical targets isolates shell speed from hitbox effects.
local scorpion, marauder = "zzz_dust_scorpion", "zzz_dust_marauder"
local trials = {
    {"corraid", scorpion, "corraid", 310},
    {scorpion, scorpion, "corraid", 310},
    {"correap", marauder, "correap", 365},
    {marauder, marauder, "correap", 365},
    {"corwolv", scorpion, "corraid", 620},
    {"corwolv", marauder, "correap", 620},
    {"corraid", scorpion, "corraid", 160},
    {"correap", marauder, "correap", 190},
}
local lanes, byShooter, projectiles, watched, described = {}, {}, {}, {}, {}
-- The standalone pack supplies both the factory Worker and Engineer templates.
local audit = {
    "zzz_dust_angry_mob", "zzz_dust_bomb_truck", "zzz_dust_marauder", "zzz_dust_quad_cannon",
    "zzz_dust_rebel", "zzz_dust_rocket_buggy", "zzz_dust_rpg_trooper", "zzz_dust_scorpion",
    "zzz_dust_scud_launcher", "zzz_dust_scud_storm", "zzz_dust_sharpshooter",
    "zzz_dust_stinger_site", "zzz_dust_technical", "zzz_dust_terrorist",
    "zzz_dust_toxin_tractor", "zzz_dust_worker", "zzz_column_worker", "zzz_column_engineer",
}
local samples = {}
local failed = false

local function fail(reason)
    if not failed then Spring.Echo("WR_FACTIONS FAIL " .. reason) end
    failed = true
end

local function deploy(name, x, z, team)
    local id = Spring.CreateUnit(name, x, Spring.GetGroundHeight(x, z), z, team == 0 and 1 or 3, team)
    if not id then return fail("could not spawn " .. name) end
    Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {0}, {})
    Spring.GiveOrderToUnit(id, CMD.MOVE_STATE, {0}, {})
    local spotted = {los = true, radar = true}
    Spring.SetUnitLosState(id, 1 - team, spotted)
    Spring.SetUnitLosMask(id, 1 - team, spotted)
    return id
end

local function setUp()
    for row, trial in ipairs(trials) do
        local name, dust, stock, distance = unpack(trial)
        local weapon = UnitDefNames[name].weapons[1].weaponDef
        if not watched[weapon] then
            if gadgetHandler.RegisterProjectile then gadgetHandler:RegisterProjectile(weapon)
            else Script.SetWatchProjectile(weapon, true) end
            watched[weapon] = true
        end
        for col = 1, 6 do
            local kind = (col - 1) % 3
            local victim = kind == 0 and stock or dust
            local x, z = 2496 + (col - 1) * 1664, 864 + (row - 1) * 1472
            local shooter = deploy(name, x, z, 0)
            local target = deploy(victim, x + distance, z, 1)
            if failed then return end
            local lane = {
                shooter = shooter, target = target, x = x + distance, z = z,
                name = name, victim = victim, raised = kind == 2, moving = col > 3,
                distance = distance, hp = UnitDefNames[victim].health,
                rounds = 0, hits = 0, full = 0, damage = 0, impacts = 0,
                deltaX = 0, deltaZ = 0, impactY = 0, flight = 0, muzzleY = 0,
                nominal = WeaponDefs[weapon].damages[UnitDefNames[victim].armorType],
            }
            lanes[#lanes+1] = lane
            byShooter[shooter] = lane
        end
    end
end

local function geometry(id, label, raised, checkBase)
    local sx, sy, sz, ox, oy, oz, shape, test, axis = Spring.GetUnitCollisionVolumeData(id)
    if raised then
        Spring.SetUnitCollisionVolumeData(id, sx, sy, sz, ox, math.floor(sy / 2), oz, shape, test, axis)
        oy = select(5, Spring.GetUnitCollisionVolumeData(id))
    end
    if raised then label = label .. "/raised" end
    if described[label] and not checkBase then return end
    described[label] = true
    local x,y,z,mx,my,mz,ax,ay,az = Spring.GetUnitPosition(id, true, true)
    local base = my-y+oy-sy/2
    Spring.Echo(string.format(
        "WR_FACTIONS %s %s xyz=%.1f,%.1f,%.1f mid_rel=%.1f,%.1f,%.1f aim_rel=%.1f,%.1f,%.1f size=%.1fx%.1fx%.1f offset=%.1f,%.1f,%.1f boxY_rel=%.1f..%.1f height=%.1f armor=%d",
        checkBase and "audit" or "hull", label, x,y,z, mx-x,my-y,mz-z, ax-x,ay-y,az-z, sx,sy,sz, ox,oy,oz,
        base, base+sy, Spring.GetUnitHeight(id), UnitDefs[Spring.GetUnitDefID(id)].armorType))
    if checkBase and math.abs(base) > 0.5 then
        fail(string.format("%s collision bottom %.1f above unit base", label, base))
    end
end

function gadget:ProjectileCreated(pid, owner)
    local lane = byShooter[owner]
    if not lane then return end
    local _, y = Spring.GetProjectilePosition(pid)
    local _, ground = Spring.GetUnitPosition(owner)
    lane.muzzleY = lane.muzzleY + (y and y - ground or 0)
    lane.rounds = lane.rounds + 1
    projectiles[pid] = { lane = lane, frame = Spring.GetGameFrame() }
end

function gadget:ProjectileDestroyed(pid)
    local p = projectiles[pid]
    if not p then return end
    projectiles[pid] = nil
    local x, y, z = Spring.GetProjectilePosition(pid)
    local tx, ty, tz = Spring.GetUnitPosition(p.lane.target)
    if not (x and tx) then return end
    local lane = p.lane
    lane.impacts = lane.impacts + 1
    lane.flight = lane.flight + Spring.GetGameFrame() - p.frame
    lane.deltaX = lane.deltaX + x - tx
    lane.impactY = lane.impactY + y - ty
    lane.deltaZ = lane.deltaZ + math.abs(z - tz)
end

function gadget:UnitDamaged(id, _, _, amount, paralyzer, weapon, _, attacker)
    local lane = byShooter[attacker]
    if not lane or amount <= 0 or paralyzer or not weapon or weapon < 0 then return end
    if id ~= lane.target then return fail("ballistics crossfire " .. lane.name) end
    lane.hits = lane.hits + 1
    lane.damage = lane.damage + amount
    if amount >= lane.nominal * 0.99 then lane.full = lane.full + 1 end
end

local function report()
    for _, l in ipairs(lanes) do
        local n, m = math.max(l.rounds, 1), math.max(l.impacts, 1)
        Spring.Echo(string.format(
            "WR_FACTIONS shots %s -> %s%s %s range=%d shots=%d hits=%d full=%d damage=%.1f per=%.2f nominal=%.1f yield=%.1f%% muzzleY=%.1f flight=%.2fs impact_dx=%.1f impact_y=%.1f abs_dz=%.1f tracked=%d",
            l.name, l.victim, l.raised and "/raised" or "", l.moving and "patrol" or "still",
            l.distance, l.rounds, l.hits, l.full, l.damage, l.damage/n, l.nominal,
            l.damage*100/(n*l.nominal), l.muzzleY/n, l.flight/m/Game.gameSpeed, l.deltaX/m,
            l.impactY/m, l.deltaZ/m, l.impacts))
        if l.rounds == 0 then fail("no rounds for " .. l.name .. " vs " .. l.victim) end
        -- Splash previously gave 100% apparent hits but only 32-37% damage.
        -- Require direct damage on the long stationary stock-tank trials.
        if not l.moving and not l.raised and
                ((l.name == "corraid" and l.victim == scorpion and l.distance == 310) or
                 (l.name == "correap" and l.victim == marauder and l.distance == 365)) and
                (l.rounds < 10 or l.full < l.rounds * 0.95) then
            fail(string.format("%s -> %s only %d/%d full hits", l.name, l.victim, l.full, l.rounds))
        end
    end
    for i, name in ipairs(audit) do geometry(samples[i], name, false, true) end
    if not failed then Spring.Echo("WR_FACTIONS PASS") end
end

function gadget:GameFrame(frame)
    if failed then return end
    if frame == 120 then setUp() end
    if frame < start or failed then return end
    -- Give new models a second to settle. Keep them outside the firing lanes
    -- and create them after salvos to avoid perturbing the trial RNG.
    if frame == done - Game.gameSpeed then
        for i, name in ipairs(audit) do
            samples[i] = deploy(name, 1408, 2304 + 448 * i, 0)
            if failed then return end
        end
    end
    if frame == done then report() return end
    for _, lane in ipairs(lanes) do
        if frame == start then
            geometry(lane.target, lane.victim, lane.raised)
            if lane.moving then
                for i, dz in ipairs({128, -128}) do
                    local x, z = lane.x, lane.z + dz
                    Spring.GiveOrderToUnit(lane.target, i == 1 and CMD.MOVE or CMD.PATROL,
                        {x, Spring.GetGroundHeight(x,z), z}, i == 1 and {} or {"shift"})
                end
            end
            Spring.GiveOrderToUnit(lane.shooter, CMD.ATTACK, {lane.target}, {})
        elseif frame == cutoff then
            Spring.GiveOrderToUnit(lane.shooter, CMD.STOP, {}, {})
        end
        -- Prevent early deaths or progressive veterancy skewing later shots.
        Spring.SetUnitHealth(lane.target, lane.hp)
        Spring.SetUnitExperience(lane.shooter, 0)
    end
end
