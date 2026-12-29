local base, rotor, flare = piece("base"), piece("rotor"), piece("flare")
local SIG_CUT = 1

function script.Create()
    Spin(rotor, y_axis, 3, 2)
end

function script.AimFromWeapon1() return rotor end
function script.QueryWeapon1() return flare end

-- The ring of blades can cut in every direction.
function script.AimWeapon1()
    return true
end

local function Cut()
    SetSignalMask(SIG_CUT)
    Spin(rotor, y_axis, 18, 70)
    Move(rotor, y_axis, 2, 30)
    Sleep(100)
    Move(rotor, y_axis, 0, 12)
    Sleep(650)
    Spin(rotor, y_axis, 3, 9)
end

function script.Shot1()
    Signal(SIG_CUT)
    StartThread(Cut)
end

function script.Killed()
    Explode(rotor, SFX.FALL + SFX.SMOKE)
    Explode(base, SFX.SHATTER)
    return 1
end
