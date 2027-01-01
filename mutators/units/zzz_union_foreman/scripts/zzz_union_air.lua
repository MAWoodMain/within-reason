-- Fixed-wing pilots steer the weapon with the aircraft. The gunship
-- instead tracks its target with the grinder's underslung spout.
local name = UnitDefs[unitDefID].name
local left, right = piece("left"), piece("right")
local gunship = name == "zzz_union_kam"
local scanner = name == "zzz_union_awac"

function script.Create()
    Spin(left, y_axis, 27)
    Spin(right, y_axis, -27)
    if scanner then Spin(piece("sensor"), y_axis, 2) end
end

if gunship then
    local turret, spout, muzzle = piece("turret"), piece("spout"), piece("muzzle")
    function script.AimFromWeapon1() return spout end
    function script.QueryWeapon1() return muzzle end
    function script.AimWeapon1(heading, pitch)
        Signal(1)
        SetSignalMask(1)
        Turn(turret, y_axis, heading, 9)
        Turn(spout, x_axis, -pitch, 8)
        WaitForTurn(turret, y_axis)
        WaitForTurn(spout, x_axis)
        return true
    end
elseif not scanner and name ~= "zzz_union_peep" then
    local muzzle = piece("muzzle")
    function script.AimFromWeapon1() return piece("base") end
    function script.QueryWeapon1() return muzzle end
    function script.AimWeapon1() return true end
end

function script.Killed()
    Explode(left, SFX.FALL + SFX.SMOKE)
    Explode(right, SFX.FALL + SFX.SMOKE)
    return 0
end
