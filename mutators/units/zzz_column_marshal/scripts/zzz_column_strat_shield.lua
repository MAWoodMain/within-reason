local reflector, focus, charge = piece("reflector"), piece("focus"), piece("charge")

function script.Create()
    Hide(charge)
end

function script.Activate()
    Spin(reflector, y_axis, 0.46, 0.2)
    Show(charge)
end

function script.Deactivate()
    StopSpin(reflector, y_axis, 0.4)
    Hide(charge)
end

function script.AimFromWeapon1() return focus end
function script.QueryWeapon1() return focus end
function script.AimShield1()
    -- BAR's shield rework sets this rule to zero during overload recovery.
    return Spring.GetUnitIsActive(unitID) and Spring.GetUnitRulesParam(unitID, 531313) ~= 0
end

function script.Killed(recentDamage, maxHealth)
    Explode(reflector, SFX.FALL + SFX.FIRE)
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
