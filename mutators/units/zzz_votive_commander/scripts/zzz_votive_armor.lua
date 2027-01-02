local name = UnitDefs[unitDefID].name
local scout = name == "zzz_votive_courier"
local aa = name == "zzz_votive_reliquary"
local mortar = name == "zzz_votive_censer"
local twin = aa or name == "zzz_votive_pilgrim"
local radius = scout and 4 or 3
local turret = piece("turret")
local guns = {piece("gun")}
local wheels = {}
local DRIVE, AIM, KICK = 1, 2, 4

for i = 0, scout and 1 or 4 do
    wheels[#wheels+1] = piece("wheel" .. i .. "l")
    wheels[#wheels+1] = piece("wheel" .. i .. "r")
end

local function Drive()
    SetSignalMask(DRIVE)
    while true do
        local vx, _, vz = Spring.GetUnitVelocity(unitID)
        local dx, _, dz = Spring.GetUnitDirection(unitID)
        local speed = (vx * dx + vz * dz) * 30 / radius
        for _, wheel in ipairs(wheels) do Spin(wheel, x_axis, speed, 42) end
        Sleep(150)
    end
end

function script.StartMoving()
    Signal(DRIVE)
    StartThread(Drive)
end

function script.StopMoving()
    Signal(DRIVE)
    for _, wheel in ipairs(wheels) do StopSpin(wheel, x_axis, 48) end
end

if name == "zzz_votive_tinker" then
    local nano = piece("nano")
    function script.Create() Spring.SetUnitNanoPieces(unitID, {nano}) end
    function script.QueryNanoPiece() return nano end

    function script.StartBuilding(heading, pitch)
        Turn(turret, y_axis, heading, 3.6)
        Turn(guns[1], x_axis, math.min(0.32, -pitch), 2)
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
        return true
    end

    function script.StopBuilding()
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
        Turn(turret, y_axis, 0, 2)
        Turn(guns[1], x_axis, 0, 2)
    end
else
    local flares = {piece("flare")}
    if twin then
        guns[2], flares[2] = piece("twin"), piece("flare2")
    end
    local index = 1
    local rest = mortar and -0.62 or aa and -0.23 or 0
    local traverse = scout and 7 or aa and 5 or mortar and 2 or 3

    function script.Create()
        if aa then Spin(piece("scanner"), y_axis, 3) end
        for _, gun in ipairs(guns) do Turn(gun, x_axis, rest) end
    end

    local function Restore()
        SetSignalMask(AIM)
        Sleep(2500)
        Turn(turret, y_axis, 0, 2)
        for _, gun in ipairs(guns) do Turn(gun, x_axis, rest, 2) end
    end

    function script.AimFromWeapon1() return guns[index] end
    function script.QueryWeapon1() return flares[index] end
    function script.AimWeapon1(heading, pitch)
        Signal(AIM)
        SetSignalMask(AIM)
        Turn(turret, y_axis, heading, traverse)
        for _, gun in ipairs(guns) do Turn(gun, x_axis, -pitch, 5) end
        WaitForTurn(turret, y_axis)
        WaitForTurn(guns[1], x_axis)
        StartThread(Restore)
        return true
    end

    local function Kickback(gun, mask)
        SetSignalMask(mask)
        Move(gun, z_axis, mortar and -2.3 or -1.2, 35)
        Sleep(90)
        Move(gun, z_axis, 0, 6)
    end

    function script.Shot1()
        local mask = KICK * index
        Signal(mask)
        StartThread(Kickback, guns[index], mask)
        index = index % #guns + 1
    end
end

function script.Killed(recentDamage, maxHealth)
    Explode(turret, SFX.FALL + SFX.FIRE)
    Explode(wheels[1], SFX.FALL)
    Explode(wheels[#wheels], SFX.FALL)
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
