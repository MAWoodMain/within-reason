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

function script.Killed()
    if rotor then Explode(rotor, SFX.FALL + SFX.FIRE) end
    Explode(base, SFX.SHATTER)
    return 0
end
