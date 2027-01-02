local name = UnitDefs[unitDefID].name
local tank = name == "zzz_votive_crusader"
local engineer = name == "zzz_votive_ferryman"
local tracked = tank or engineer
local mount = piece(tracked and "mount" or "array")
local radius = tracked and 2.85 or 4.3
local SIG_DRIVE, SIG_AIM = 1, 2
local wheels = {}
for axle = 0, (tracked and 4 or 2) do
    wheels[#wheels + 1] = piece("wheel" .. axle .. "l")
    wheels[#wheels + 1] = piece("wheel" .. axle .. "r")
end

local function Drive()
    SetSignalMask(SIG_DRIVE)
    while true do
        local vx, _, vz = Spring.GetUnitVelocity(unitID)
        local dx, _, dz = Spring.GetUnitDirection(unitID)
        local spin = (vx * dx + vz * dz) * 30 / radius
        for _, wheel in ipairs(wheels) do Spin(wheel, x_axis, spin, 30) end
        Sleep(160)
    end
end

function script.StartMoving()
    Signal(SIG_DRIVE)
    StartThread(Drive)
end

function script.StopMoving()
    Signal(SIG_DRIVE)
    for _, wheel in ipairs(wheels) do StopSpin(wheel, x_axis, 30) end
end

function script.Create()
    if engineer then Spring.SetUnitNanoPieces(unitID, {piece("nano")}) end
end

if engineer then
    local jib, nano = piece("jib"), piece("nano")
    function script.QueryNanoPiece() return nano end
    function script.StartBuilding(heading, pitch)
        Turn(mount, y_axis, heading, 4)
        Turn(jib, x_axis, math.max(-0.6, math.min(0.38, -pitch)), 2.4)
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
        return true
    end
    function script.StopBuilding()
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
        Turn(mount, y_axis, 0, 3)
        Turn(jib, x_axis, 0, 2)
    end
elseif tank then
    local pivot = piece("pivot")
    local tubes = {piece("tube1"), piece("tube2")}
    local flares = {piece("flare1"), piece("flare2")}
    local nextTube = 1
    function script.AimFromWeapon1() return pivot end
    function script.QueryWeapon1() return flares[nextTube] end
    function script.AimWeapon1(heading, pitch)
        Signal(SIG_AIM)
        SetSignalMask(SIG_AIM)
        Turn(mount, y_axis, heading, 3.8)
        Turn(pivot, x_axis, -pitch, 4.8)
        WaitForTurn(mount, y_axis)
        WaitForTurn(pivot, x_axis)
        return true
    end
    local function Recoil(tube)
        Move(tube, z_axis, -2, 36)
        Sleep(66)
        Move(tube, z_axis, 0, 9)
    end
    function script.Shot1()
        StartThread(Recoil, tubes[nextTube])
        nextTube = 3 - nextTube
    end
else
    function script.Activate()
        Spin(mount, y_axis, name == "zzz_votive_confessor" and 2.5 or -1.6, 4)
        return 1
    end
    function script.Deactivate()
        StopSpin(mount, y_axis, 4)
        return 0
    end
end

function script.Killed(recentDamage, maxHealth)
    Explode(mount, SFX.FALL + SFX.FIRE)
    Explode(wheels[1], SFX.FALL + SFX.SMOKE)
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
