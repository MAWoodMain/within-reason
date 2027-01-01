local pad, left, right = piece("pad"), piece("nano1"), piece("nano2")
local SIG_RAILS = 1

function script.Create()
    Spring.SetUnitNanoPieces(unitID, {left, right})
end

function script.QueryBuildInfo() return pad end
function script.QueryNanoPiece() return left end

-- Sweep the two print heads in opposite directions along their rails.
local function printPasses()
    SetSignalMask(SIG_RAILS)
    local target = 6
    while true do
        Move(left, z_axis, target, 12)
        Move(right, z_axis, -target, 12)
        WaitForMove(left, z_axis)
        target = -target
    end
end

function script.Activate()
    Spring.UnitScript.SetUnitValue(COB.YARD_OPEN, 1)
    Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
    Signal(SIG_RAILS)
    StartThread(printPasses)
end

function script.Deactivate()
    Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
    Spring.UnitScript.SetUnitValue(COB.YARD_OPEN, 0)
    Signal(SIG_RAILS)
    Move(left, z_axis, 0, 12)
    Move(right, z_axis, 0, 12)
end

function script.Killed(recentDamage, maxHealth)
    Signal(SIG_RAILS)
    Explode(left, SFX.FALL + SFX.SMOKE)
    Explode(right, SFX.FALL + SFX.SMOKE)
    -- The floating yards only define a wreck, with no secondary heap.
    if recentDamage > maxHealth * 0.5 and UnitDefs[unitDefID].minWaterDepth <= 0 then return 2 end
    return 1
end
