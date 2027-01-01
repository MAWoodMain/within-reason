local rotor = piece("rotor")

function script.Activate()
    Spin(rotor, y_axis, 1.6, 2)
    return 1
end

function script.Deactivate()
    StopSpin(rotor, y_axis, 2)
    return 0
end

function script.Killed(recentDamage, maxHealth)
    Explode(rotor, SFX.FALL + SFX.SMOKE)
    return recentDamage > maxHealth * .5 and 2 or 1
end
