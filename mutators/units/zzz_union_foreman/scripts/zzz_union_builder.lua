local name = UnitDefs[unitDefID].name
local turret, nano = piece("turret"), piece("nano")
local aircraft = name == "zzz_union_ca" or name == "zzz_union_aca"
local SIG_DRIVE = 1

function script.Create()
    Spring.SetUnitNanoPieces(unitID, {nano})
    if aircraft then
        for i = 0, (name == "zzz_union_aca" and 1 or 0) do
            Spin(piece("fan" .. i .. "l"), y_axis, 16)
            Spin(piece("fan" .. i .. "r"), y_axis, -16)
        end
    end
end

function script.QueryNanoPiece() return nano end

function script.StartBuilding(heading)
    Turn(turret, y_axis, heading + (name == "zzz_union_cv" and math.pi or 0), 4)
    Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
    return true
end

function script.StopBuilding()
    Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
    Turn(turret, y_axis, 0, 3)
end

if name == "zzz_union_ck" or name == "zzz_union_ack" or name == "zzz_union_rectr" then
    local left, right = piece("left"), piece("right")
    local function walk()
        SetSignalMask(SIG_DRIVE)
        local direction = 1
        while true do
            Turn(left, x_axis, direction * .38, 3)
            Turn(right, x_axis, -direction * .38, 3)
            local foot = direction == 1 and left or right
            Move(foot, y_axis, 2, 18)
            Sleep(133)
            Move(foot, y_axis, 0, 18)
            Sleep(133)
            direction = -direction
        end
    end
    function script.StartMoving()
        Signal(SIG_DRIVE)
        StartThread(walk)
    end
    function script.StopMoving()
        Signal(SIG_DRIVE)
        for _, foot in ipairs({left, right}) do
            Turn(foot, x_axis, 0, 3)
            Move(foot, y_axis, 0, 18)
        end
    end
elseif name == "zzz_union_cv" or name == "zzz_union_acv" then
    local wheels = {}
    for i = 0, 2 do
        wheels[#wheels+1] = piece("wheel" .. i .. "l")
        wheels[#wheels+1] = piece("wheel" .. i .. "r")
    end
    local function drive()
        SetSignalMask(SIG_DRIVE)
        while true do
            local vx, _, vz = Spring.GetUnitVelocity(unitID)
            local dx, _, dz = Spring.GetUnitDirection(unitID)
            local speed = (vx * dx + vz * dz) * 30 / 5.5
            for _, wheel in ipairs(wheels) do Spin(wheel, x_axis, speed, 30) end
            Sleep(150)
        end
    end
    function script.StartMoving()
        Signal(SIG_DRIVE)
        StartThread(drive)
    end
    function script.StopMoving()
        Signal(SIG_DRIVE)
        for _, wheel in ipairs(wheels) do StopSpin(wheel, x_axis, 40) end
    end
end

function script.Killed(damage, health)
    Signal(SIG_DRIVE)
    Explode(turret, SFX.FALL + SFX.SMOKE)
    if aircraft then return 0 end
    if name == "zzz_union_cs" or name == "zzz_union_acsub" then return 1 end
    return damage > health * .5 and 2 or 1
end
