function gadget:GetInfo()
    return {
        name = "Union production lines",
        desc = "Dedicated appliance factories gain build power on repeat orders",
        layer = 0, enabled = true,
    }
end

if not gadgetHandler:IsSyncedCode() then return end

local factories, lines, products = {}, {}, {}
for id, def in pairs(UnitDefs) do
    if def.isFactory and def.customParams.union_line then factories[id] = true end
end

local function apply(factory, bonus)
    -- Preserve other modifiers, including experience and lobby settings.
    GG.UnitAttributes.SetUnitModifier(factory, "buildSpeed",
        bonus > 0 and (1 + bonus / 100) or nil, "zzz_union_lines")
    Spring.SetUnitRulesParam(factory, "union_line_bonus", bonus, {allied = true})
end

function gadget:UnitCreated(id, def, team, builder)
    if not builder or not factories[Spring.GetUnitDefID(builder)] then return end
    -- A queue edit costs nothing until the new chassis is actually started.
    local line = lines[builder]
    if not line or line.model ~= def then
        line = {model = def, bonus = 0}
        lines[builder] = line
        Spring.SetUnitRulesParam(builder, "union_line_model", def, {allied = true})
        apply(builder, 0)
    end
    products[id] = builder
end

function gadget:UnitFinished(id, def)
    local factory = products[id]
    if not factory then return end
    products[id] = nil
    local line = lines[factory]
    if line and line.model == def and line.bonus < 15 then
        line.bonus = line.bonus + 3
        apply(factory, line.bonus)
    end
end

function gadget:UnitDestroyed(id)
    products[id], lines[id] = nil, nil
end
