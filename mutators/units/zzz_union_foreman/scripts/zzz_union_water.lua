local name = UnitDefs[unitDefID].name
local builder = name == "zzz_union_nanotc" or name == "zzz_union_nanotcplat"

if builder then
    local turret, head, nano = piece("turret"), piece("head"), piece("nano")
    function script.Create()
        Spring.SetUnitNanoPieces(unitID, {nano})
    end

    function script.QueryNanoPiece() return nano end

    function script.StartBuilding(heading, pitch)
        Turn(turret, y_axis, heading, 4)
        Turn(head, x_axis, -pitch, 3)
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
        return true
    end

    function script.StopBuilding()
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
        Turn(head, x_axis, 0, 3)
    end
else
    function script.Create()
        if name == "zzz_union_tide" then
            Spin(piece("wheel"), x_axis, 1.25)
        elseif name == "zzz_union_uwmme" then
            Spin(piece("rotor"), y_axis, 3)
        end
    end
end

function script.Killed()
    Explode(piece("base"), SFX.SHATTER)
    return 1
end
