-- The Pall's outer cage turns around a counter-rotating crystal.
local cage, core, light = piece("cage"), piece("core"), piece("light")

function script.Create()
    Hide(light)
end

function script.Activate()
    Spin(cage, y_axis, 0.52, 0.32)
    Spin(core, y_axis, -1.45, 0.65)
    Show(light)
end

function script.Deactivate()
    StopSpin(cage, y_axis, 0.45)
    StopSpin(core, y_axis, 0.85)
    Hide(light)
end

function script.AimFromWeapon1() return core end
function script.QueryWeapon1() return core end
function script.AimShield1()
    -- BAR disables the repulsor during overload recovery.
    return Spring.GetUnitIsActive(unitID) and Spring.GetUnitRulesParam(unitID, 531313) ~= 0
end

function script.Killed(recentDamage, maxHealth)
    Explode(cage, SFX.FALL + SFX.FIRE)
    Explode(core, SFX.SHATTER)
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
