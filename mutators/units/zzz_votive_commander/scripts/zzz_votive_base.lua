local base = piece("base")
local rate = tonumber(UnitDefs[unitDefID].customParams.rotorrate)
local rotor = rate and piece("rotor")

function script.Activate()
    if rotor then Spin(rotor, y_axis, rate, 1.5) end
end

function script.Deactivate()
    if rotor then StopSpin(rotor, y_axis, 1.5) end
end

function script.Create()
    script.Activate()
end

local hasHeap = FeatureDefNames[UnitDefs[unitDefID].name .. "_heap"] ~= nil

function script.Killed(recentDamage, maxHealth)
    if rotor then Explode(rotor, SFX.FALL + SFX.FIRE) end
    Explode(base, SFX.SHATTER)
    if hasHeap and recentDamage and maxHealth and recentDamage > maxHealth * 0.5 then return 2 end
    return 1
end
