function gadget:GetInfo()
    return {name="Dust poison (scud_storm)", enabled=true, layer=0}
end
if not gadgetHandler:IsSyncedCode() then return end
-- Both units can ship alone. Only the tractor handles damage when both ship.
if UnitDefNames.zzz_dust_toxin_tractor then return false end

local infantry, spray = {}, {}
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

function gadget:UnitPreDamaged(unitID, defID, team, damage, paralyzer, weaponID)
    -- BAR registers environmental IDs during initialization.
    if infantry[defID] and weaponID and
       (spray[weaponID] or weaponID == Game.envDamageTypes.LuaAreaDamage_dust) then
        return damage * 2, 1
    end
    return damage, 1
end
