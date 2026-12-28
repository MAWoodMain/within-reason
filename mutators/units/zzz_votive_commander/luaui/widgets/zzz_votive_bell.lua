function widget:GetInfo()
    return {
        name = "The Last Toll",
        desc = "Sound the shift bell for the High Cantor and completed production halls",
        author = "Within Reason", layer = 1, enabled = true,
    }
end

local bells, lastToll = {}, nil
function widget:Initialize()
    for _, name in ipairs({"commander", "chapel", "forge", "spire", "dock"}) do
        local def = UnitDefNames["zzz_votive_" .. name]
        bells[def.id] = true
    end
end

function widget:UnitFinished(_, defID, team)
    if not bells[defID] or Spring.GetSpectatingState() or team ~= Spring.GetMyTeamID() then return end
    local now = Spring.GetTimer()
    if lastToll and Spring.DiffTimers(now, lastToll) < 3 then return end
    Spring.PlaySoundFile("sounds/zzz_votive_bell.wav", 0.65, "ui")
    lastToll = now
end
