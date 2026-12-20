function gadget:GetInfo()
    return {name="Dust poison (scud_storm)", enabled=true, layer=0}
end
if not gadgetHandler:IsSyncedCode() then return end
-- Both units can ship alone. Only the tractor handles damage when both ship.
if UnitDefNames.zzz_dust_toxin_tractor then return false end

local spAreTeamsAllied = Spring.AreTeamsAllied
local spGetUnitTeam = Spring.GetUnitTeam

local infantry, spray = {}, {}
local unitTeamCache = {}
for id, def in pairs(UnitDefs) do
    local cp = def.customParams
    local move = def.moveDef
    local lightBot = move and move.id == UnitDefNames.armpw.moveDef.id and def.metalCost <= 180
    if not def.isBuilding and not def.canFly and not cp.iscommander and
       (cp.dustinfantry == "1" or (not cp.dustinfantry and lightBot)) then
        infantry[id] = true
    end
end
local tractor = UnitDefNames.zzz_dust_toxin_tractor
if tractor then
    for _, mount in ipairs(tractor.weapons) do spray[mount.weaponDef] = true end
end

function gadget:UnitCreated(unitID, defID, unitTeam)
    unitTeamCache[unitID] = unitTeam
end

function gadget:UnitGiven(unitID, defID, newTeam)
    unitTeamCache[unitID] = newTeam
end

local function resolveSourceTeam(attackerID, attackerTeam)
    if attackerTeam ~= nil then return attackerTeam end
    if attackerID then
        local t = spGetUnitTeam(attackerID) or unitTeamCache[attackerID]
        if t ~= nil then return t end
    end
    local area = GG and GG.InTimedDamageArea and GG.InTimedDamageArea[1]
    if area and area.owner then
        return spGetUnitTeam(area.owner) or unitTeamCache[area.owner]
    end
    return nil
end

function gadget:UnitPreDamaged(unitID, defID, team, damage, paralyzer, weaponID, projectileID, attackerID, attackerDefID, attackerTeam)
    -- BAR registers environmental IDs during initialization.
    local isDustPoison = weaponID and (spray[weaponID] or weaponID == Game.envDamageTypes.LuaAreaDamage_dust)
    if not isDustPoison then
        return damage, 1
    end
    local srcTeam = resolveSourceTeam(attackerID, attackerTeam)
    if srcTeam ~= nil and team ~= nil and spAreTeamsAllied(team, srcTeam) then
        -- Mitigate friendly fire from toxin clouds and spray; never double friendly damage.
        return damage * 0.2, 1
    end
    if infantry[defID] then
        return damage * 2, 1
    end
    return damage, 1
end
