local turret, sleeve, barrel, flare = piece("turret"), piece("sleeve"), piece("barrel"), piece("flare")
local AIM = 1

function script.Create()
    Turn(sleeve, x_axis, -0.36)
end

function script.AimFromWeapon1() return sleeve end
function script.QueryWeapon1() return flare end

function script.AimWeapon1(heading, pitch)
    Signal(AIM)
    SetSignalMask(AIM)
    Turn(turret, y_axis, heading, 0.75)
    Turn(sleeve, x_axis, -pitch, 0.65)
    WaitForTurn(turret, y_axis)
    WaitForTurn(sleeve, x_axis)
    return true
end

function script.Shot1()
    Move(barrel, z_axis, -7)
    Move(barrel, z_axis, 0, 5)
end

function script.Killed(recentDamage, maxHealth)
    Explode(barrel, SFX.FALL + SFX.FIRE)
    Explode(turret, SFX.SHATTER)
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
