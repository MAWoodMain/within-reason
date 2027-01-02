local pad, nano, bell = piece("pad"), piece("nano"), piece("bell")
local SIG_BELL = 1
local rotor

function script.Create()
    Spring.SetUnitNanoPieces(unitID, {nano})
    rotor = Spring.GetUnitPieceMap(unitID).rotor
    if rotor then Spin(rotor, y_axis, 0.4, 1) end
end

function script.QueryBuildInfo() return pad end
function script.QueryNanoPiece() return nano end

local function ring()
    SetSignalMask(SIG_BELL)
    local angle = 0.48
    while true do
        Turn(bell, x_axis, angle, 1.2)
        WaitForTurn(bell, x_axis)
        Sleep(100)
        angle = -angle
    end
end

function script.Activate()
    Spring.UnitScript.SetUnitValue(COB.YARD_OPEN, 1)
    Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
    Signal(SIG_BELL)
    if rotor then Spin(rotor, y_axis, 2, 1) end
    StartThread(ring)
end

function script.Deactivate()
    Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
    Spring.UnitScript.SetUnitValue(COB.YARD_OPEN, 0)
    Signal(SIG_BELL)
    if rotor then Spin(rotor, y_axis, 0.4, 1) end
    Turn(bell, x_axis, 0, 0.8)
end

function script.Killed(recentDamage, maxHealth)
    Explode(bell, SFX.FALL + SFX.SMOKE)
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
