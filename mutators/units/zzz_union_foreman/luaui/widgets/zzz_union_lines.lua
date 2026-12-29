function widget:GetInfo()
    return {
        name = "Union production bonuses",
        desc = "Show line speed above selected appliance factories",
        layer = 0, enabled = true,
    }
end

local selected = {}
function widget:SelectionChanged(units)
    selected = {}
    for _, id in ipairs(units) do
        local def = UnitDefs[Spring.GetUnitDefID(id)]
        if def and def.customParams.union_line then selected[#selected + 1] = id end
    end
end

function widget:DrawScreen()
    if #selected == 0 or Spring.IsGUIHidden() then return end
    for _, id in ipairs(selected) do
        if Spring.IsUnitInView(id) and Spring.IsUnitAllied(id) then
            local x, y, z = Spring.GetUnitViewPosition(id)
            if x then
                local bonus = Spring.GetUnitRulesParam(id, "union_line_bonus") or 0
                local model = UnitDefs[Spring.GetUnitRulesParam(id, "union_line_model")]
                local name = model and model.translatedHumanName or "Line"
                local sx, sy = Spring.WorldToScreenCoords(x, y + Spring.GetUnitHeight(id), z)
                if bonus == 15 then gl.Color(1, 0.8, 0.28, 1) else gl.Color(0.45, 1, 0.88, 1) end
                gl.Text(name .. " +" .. bonus .. "%", sx, sy + 14, 15, "co")
            end
        end
    end
    gl.Color(1, 1, 1, 1)
end
