local def = UnitDefs[unitDefID]
local base, wake = piece("base"), piece("wake")
local screw = def.customParams.unitgroup == "sub" and piece("screw")
local radar = def.customParams.unitgroup == "aa" and piece("radar")
local mounts = {}
local bell = def.name == "zzz_votive_cathedral" and piece("bell")

local function toll()
    SetSignalMask(8)
    for _, pitch in ipairs({0.42, -0.3, 0.18, 0}) do
        Turn(bell, x_axis, pitch, 1.7)
        WaitForTurn(bell, x_axis)
    end
end

function script.Create()
    if radar then Spin(radar, y_axis, 2.1) end
    if def.isBuilder then Spring.SetUnitNanoPieces(unitID, {script.QueryNanoPiece()}) end
end

local function trail()
    SetSignalMask(1)
    while true do
        EmitSfx(wake, 1024)
        Sleep(160)
    end
end

function script.StartMoving()
    Signal(1)
    if screw then Spin(screw, z_axis, 16, 32) end
    StartThread(trail)
end

function script.StopMoving()
    Signal(1)
    if screw then StopSpin(screw, z_axis, 20) end
end

if def.isBuilder then
    local crane, jib, nano = piece("crane"), piece("jib"), piece("nano")
    function script.QueryNanoPiece() return nano end
    function script.StartBuilding(heading, pitch)
        Turn(crane, y_axis, heading or 0, 2.8)
        Turn(jib, x_axis, -0.24, 0.7)
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
    end
    function script.StopBuilding()
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
        Turn(jib, x_axis, 0, 0.7)
        Turn(crane, y_axis, 0, 1.7)
    end
end

local function recoil(tube, distance)
    Move(tube, z_axis, distance, 32)
    Sleep(60)
    Move(tube, z_axis, 0, 8)
end

for i = 1, #def.weapons do
    local turret, rack = piece("turret"..i), piece("rack"..i)
    local stern, signal = i == 2, 2 ^ i
    local missiles = def.name == "zzz_votive_dirge"
    local count = missiles and 6 or bell and 3 or 2
    local rate = bell and 1.4 or radar and 6 or 3.5
    local tubes, flares, nextTube = {}, {}, 1
    for j = 1, count do
        flares[j] = piece("flare"..i.."_"..j)
        if not missiles then tubes[j] = piece("tube"..i.."_"..j) end
    end
    mounts[i] = turret
    script["AimFromWeapon"..i] = function() return turret end
    script["QueryWeapon"..i] = function() return flares[nextTube] end
    script["AimWeapon"..i] = function(heading, pitch)
        Signal(signal)
        SetSignalMask(signal)
        if stern then heading, pitch = heading + math.pi, -pitch end
        Turn(turret, y_axis, heading, rate)
        Turn(rack, x_axis, -pitch, rate)
        WaitForTurn(turret, y_axis)
        WaitForTurn(rack, x_axis)
        return true
    end
    script["Shot"..i] = function()
        if bell and nextTube == 1 then
            Signal(8)
            StartThread(toll)
        end
        if tubes[nextTube] then StartThread(recoil, tubes[nextTube], stern and 2 or -2) end
        nextTube = nextTube % count + 1
    end
end

function script.Killed(recentDamage, maxHealth)
    for _, turret in ipairs(mounts) do Explode(turret, SFX.FALL + SFX.FIRE) end
    Explode(base, SFX.SHATTER)
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
