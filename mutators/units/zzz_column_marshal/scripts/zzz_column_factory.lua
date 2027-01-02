local pad, nano, radar = piece("pad"), piece("nano"), piece("radar")

function script.Create()
    Spring.SetUnitNanoPieces(unitID, {nano})
    Spin(radar, y_axis, 1.1, 0.6)
end

function script.QueryBuildInfo() return pad end
function script.QueryNanoPiece() return nano end

function script.Activate()
    Spring.UnitScript.SetUnitValue(COB.YARD_OPEN, 1)
    Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
    Spin(radar, y_axis, 2.7, 1)
end

function script.Deactivate()
    Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
    Spring.UnitScript.SetUnitValue(COB.YARD_OPEN, 0)
    Spin(radar, y_axis, 1.1, 0.6)
end

function script.Killed(recentDamage, maxHealth)
    Explode(radar, SFX.FALL + SFX.SMOKE)
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
