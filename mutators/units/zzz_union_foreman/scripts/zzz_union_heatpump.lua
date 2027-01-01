local fan = piece("fan")

function script.Activate()
    Spin(fan, y_axis, 3, 1)
    return 1
end

function script.Deactivate()
    StopSpin(fan, y_axis, 1)
    return 0
end

function script.Killed(damage, health)
    Explode(fan, SFX.FALL + SFX.SMOKE)
    return damage <= health * 0.5 and 1 or 2
end
