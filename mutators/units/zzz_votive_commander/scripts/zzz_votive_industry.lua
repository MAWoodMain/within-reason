local turret, pen, flare = piece("turret"), piece("pen"), piece("flare")
local AIM = 1
local function stance(active)
    Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, active)
end

function script.Create()
    Turn(pen, x_axis, -0.3)
end

function script.QueryNanoPiece() return flare end

function script.StartBuilding(heading, pitch)
    Signal(AIM)
    SetSignalMask(AIM)
    Turn(turret, y_axis, heading, 5)
    Turn(pen, x_axis, -pitch, 4)
    WaitForTurn(turret, y_axis)
    WaitForTurn(pen, x_axis)
    stance(1)
end

function script.StopBuilding()
    Signal(AIM)
    stance(0)
    Turn(pen, x_axis, -0.3, 4)
end

function script.Killed()
    Explode(pen, SFX.FALL + SFX.FIRE)
    Explode(turret, SFX.SHATTER)
    return 0
end
