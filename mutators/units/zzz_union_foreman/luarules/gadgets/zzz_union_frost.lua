function gadget:GetInfo()
    return {
        name = "Union | Cold Reception",
        desc = "Coolant hits slow enemy movement by 30% for two seconds",
        layer = 2, enabled = true,
    }
end

if not gadgetHandler:IsSyncedCode() then return end

local frost = UnitDefNames.zzz_union_fridge.weapons[1].weaponDef
local source = "zzz_union_frost"
local visible = { inlos = true }
local expiry = {}

-- Use BAR's source-keyed modifier so subsequent hits refresh the duration
-- without stacking, and thawing preserves other modifiers (including EMP).
local function thaw(unitID)
    -- BAR may already have unloaded its modifier gadget during Shutdown.
    if GG.UnitAttributes then
        GG.UnitAttributes.SetUnitModifier(unitID, "speed", nil, source)
    end
    Spring.SetUnitRulesParam(unitID, source, nil, visible)
    expiry[unitID] = nil
end

function gadget:UnitDamaged(unitID, unitDefID, team, damage, _, weapon, _, _, _, attackerTeam)
    if weapon ~= frost or damage <= 0 or not attackerTeam or Spring.AreTeamsAllied(team, attackerTeam) then
        return
    end
    local def = UnitDefs[unitDefID]
    if def.canFly or def.speed <= 0 then return end
    if not expiry[unitID] then
        GG.UnitAttributes.SetUnitModifier(unitID, "speed", 0.7, source)
    end
    expiry[unitID] = Spring.GetGameFrame() + 2 * Game.gameSpeed
    Spring.SetUnitRulesParam(unitID, source, expiry[unitID], visible)
end

function gadget:GameFrame(frame)
    for unitID, deadline in pairs(expiry) do
        if frame >= deadline then thaw(unitID) end
    end
end

function gadget:UnitDestroyed(unitID)
    expiry[unitID] = nil
end

function gadget:Shutdown()
    for unitID in pairs(expiry) do thaw(unitID) end
end
