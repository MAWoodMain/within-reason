local dish = piece("dish")
local speed = UnitDefs[unitDefID].name == "zzz_union_jamt" and 2.8 or 1.3

function script.Activate()
    Spin(dish, y_axis, speed, 2)
    return 1
end

function script.Deactivate()
    StopSpin(dish, y_axis, 2)
    return 0
end

function script.Killed(damage, health)
    Explode(dish, SFX.FALL + SFX.SMOKE)
    return damage > health * .5 and 2 or 1
end
