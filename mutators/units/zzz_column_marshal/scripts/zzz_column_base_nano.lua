local turret, barrel, flare = piece("turret"), piece("barrel"), piece("flare")
function script.Create() end
function script.QueryNanoPiece() return flare end
function script.StartBuilding(heading, pitch)
    Signal(1)
    SetSignalMask(1)
    Turn(turret, y_axis, heading, 5)
    Turn(barrel, x_axis, -pitch, 4)
    WaitForTurn(turret, y_axis)
    Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
end

function script.StopBuilding()
    Signal(1)
    Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
    Turn(barrel, x_axis, 0, 4)
end

function script.Killed()
    Explode(barrel, SFX.FALL + SFX.FIRE)
    Explode(turret, SFX.SHATTER)
    return 0
end
