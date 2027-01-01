local chime = piece("chime")

function script.Activate()
    Spin(chime, y_axis, 1.6, 3)
end

function script.Deactivate()
    StopSpin(chime, y_axis, 3)
end

function script.Killed(damage, health)
    Explode(chime, SFX.FALL + SFX.SMOKE)
    return damage > health * 0.5 and 2 or 1
end
