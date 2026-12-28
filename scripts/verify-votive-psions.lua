-- npm run verify:factions -- --votive --psions
-- Full Metal Plate. Supply energy to isolate the three effects from economy.
function gadget:GetInfo()
    return { name = "Last Toll psion verifier", layer = 500, enabled = true }
end

local fps = Game.gameSpeed
local start, deadline = 5 * fps, 60 * fps
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if Spring.GetGameRulesParam("wr_votive_psions_done") or frame >= deadline then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

local function spawn(name, x, z, team)
    local y = Spring.GetGroundHeight(x, z)
    local id = assert(Spring.CreateUnit(name, x, y, z, team == 0 and 1 or 3, team), name)
    Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {0}, {})
    local spotted = {los = true, radar = true}
    Spring.SetUnitLosState(id, 1 - team, spotted)
    Spring.SetUnitLosMask(id, 1 - team, spotted)
    return id
end

local husher, scout, augur, tank, tankHP, mantle
local covered, exposed, gun, controlGun
local stun, recovered, lightning, firing, previous, blocked, controlHit
local switchedOff
local function setUp()
    Spring.SetTeamResource(0, "es", 20000)
    husher = spawn("zzz_votive_husher", 4096, 2048, 0)
    scout = spawn("armpw", 4256, 2048, 1)
    augur = spawn("zzz_votive_augur", 4096, 4096, 0)
    tank = spawn("corgol", 4516, 4096, 1)
    tankHP = Spring.GetUnitHealth(tank)

    -- Matched guns, range and infantry. Start the Mantle outside the lane,
    -- then walk it beside the first Cantor without obstructing the shot.
    covered = spawn("zzz_votive_cantor", 4096, 6144, 0)
    exposed = spawn("zzz_votive_cantor", 4096, 8192, 0)
    gun = spawn("armguard", 4736, 6144, 1)
    controlGun = spawn("armguard", 4736, 8192, 1)
    mantle = spawn("zzz_votive_mantle", 4096, 6624, 0)
    Spring.GiveOrderToUnit(mantle, CMD.MOVE, {4096, Spring.GetGroundHeight(4096, 6240), 6240}, {})
end

function gadget:UnitDamaged(id, _, _, damage, paralyzer, weapon, _, attacker)
    if not weapon or weapon < 0 or damage <= 0 or paralyzer then return end
    if id == tank and attacker == augur and WeaponDefs[weapon].type == "LightningCannon" then
        lightning = (lightning or 0) + damage
    elseif id == exposed and attacker == controlGun then
        controlHit = true
    end
end

local function tick(frame)
    if frame == start then setUp() end
    if frame % 5 == 0 then Spring.AddTeamResource(0, "e", 20000) end
    if switchedOff then
        local elapsed = frame - switchedOff
        -- BAR scans manual toggles every 90 frames and reports numeric 0/1
        -- in the shield rework. Lua treats zero as truthy.
        if elapsed == 4 * fps then
            local state, charge = Spring.GetUnitShieldState(mantle)
            Spring.Echo("WR_FACTIONS Mantle off", state, charge)
            assert(not Spring.GetUnitIsActive(mantle), "Mantle ignored off command")
            assert((not state or state == 0) and charge == 0, "Mantle shield stayed on")
            Spring.GiveOrderToUnit(mantle, CMD.ONOFF, {1}, {})
        elseif elapsed == 8 * fps then
            local state, charge = Spring.GetUnitShieldState(mantle)
            Spring.Echo("WR_FACTIONS Mantle on", state, charge)
            assert(Spring.GetUnitIsActive(mantle), "Mantle ignored on command")
            assert(state and state ~= 0 and charge > 0, "Mantle shield did not reactivate")
            Spring.Echo("WR_FACTIONS PASS psions")
            return true
        end
        return
    end
    if frame == start + fps then
        Spring.GiveOrderToUnit(husher, CMD.ATTACK, {scout}, {})
        Spring.GiveOrderToUnit(augur, CMD.ATTACK, {tank}, {})
    end

    local hp, max, paralysis = Spring.GetUnitHealth(scout)
    assert(hp and hp == max, "Husher caused HP loss")
    if Spring.GetUnitIsStunned(scout) then
        if not stun and paralysis > 0 then
            stun = frame
            Spring.GiveOrderToUnit(husher, CMD.STOP, {}, {})
        end
    elseif stun and not recovered then
        recovered = frame
        Spring.Echo("WR_FACTIONS Husher stun seconds", (frame - stun) / fps, "HP unchanged", hp)
    end

    local enabled, charge = Spring.GetUnitShieldState(mantle)
    if not firing then
        local x, _, z = Spring.GetUnitPosition(mantle)
        if (x - 4096)^2 + (z - 6144)^2 < 140^2 and enabled and enabled ~= 0 and charge >= 900 then
            firing = frame
            Spring.GiveOrderToUnit(gun, CMD.ATTACK, {covered}, {})
            Spring.GiveOrderToUnit(controlGun, CMD.ATTACK, {exposed}, {})
        end
    elseif charge < previous then
        blocked = (blocked or 0) + previous - charge
    end
    previous = charge

    if firing and frame >= firing + 6 * fps then
        local remaining, full = Spring.GetUnitHealth(covered)
        assert(remaining and remaining == full, "Mantle did not protect ally")
        if blocked and controlHit and recovered and lightning then
            local removed = tankHP - (Spring.GetUnitHealth(tank) or 0)
            assert(removed > 0, "Augur did not damage armor")
            Spring.Echo("WR_FACTIONS Augur lightning net HP removed", removed)
            Spring.Echo("WR_FACTIONS Mantle charge spent", blocked, "ally HP saved",
                full - (Spring.GetUnitHealth(exposed) or 0))
            Spring.GiveOrderToUnit(gun, CMD.STOP, {}, {})
            Spring.GiveOrderToUnit(mantle, CMD.ONOFF, {0}, {})
            switchedOff = frame
            return
        end
    end
    if frame >= deadline - fps then
        Spring.Echo("WR_FACTIONS timeout stun/recovery", stun, recovered, "lightning", lightning,
            "shield/charge", enabled, charge, "guns/blocked/control", firing, blocked, controlHit)
        error("psion timeout")
    end
end

function gadget:GameFrame(frame)
    if frame < start then return end
    local ok, done = pcall(tick, frame)
    if not ok then Spring.Echo("WR_FACTIONS FAIL psions", done) end
    if done or not ok then
        Spring.SetGameRulesParam("wr_votive_psions_done", 1)
        gadgetHandler:RemoveGadget(self)
    end
end
