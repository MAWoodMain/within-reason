local dish = piece("dish")
local name = UnitDefs[unitDefID].name
local speed = name == "zzz_union_jamt" and 2.8 or 1.3
local hasHeap = FeatureDefNames[name .. "_heap"] ~= nil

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
    if hasHeap and damage > health * .5 then return 2 end
    return 1
end
