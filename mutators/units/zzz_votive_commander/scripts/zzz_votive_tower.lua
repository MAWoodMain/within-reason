local turret, barrel, flare = piece("turret"), piece("barrel"), piece("flare")
local AIM = 1

function script.Create()
    Turn(barrel, x_axis, -0.1)
end

function script.AimFromWeapon1() return barrel end
function script.QueryWeapon1() return flare end

function script.AimWeapon1(heading, pitch)
    Signal(AIM)
    SetSignalMask(AIM)
    Turn(turret, y_axis, heading, 5.6)
    Turn(barrel, x_axis, -pitch, 4.8)
    WaitForTurn(turret, y_axis)
    WaitForTurn(barrel, x_axis)
    return true
end

function script.Shot1()
    Move(barrel, z_axis, -1.2)
    Move(barrel, z_axis, 0, 14)
end

function script.Killed(recentDamage, maxHealth)
    Explode(barrel, SFX.FALL + SFX.FIRE)
    Explode(turret, SFX.SHATTER)
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
