-- Each mount owns independent train, elevation and recoil signals.
local definition = UnitDefs[unitDefID]
local base = piece("base")
local sub = definition.customParams.unitgroup == "sub"
local screw = sub and piece("prop")
local radar = definition.name == "zzz_column_sea_tempest" and piece("radar")
local mounts = {}

function script.Create()
    if radar then Spin(radar, y_axis, 2.1) end
    if definition.isBuilder then Spring.SetUnitNanoPieces(unitID, {script.QueryNanoPiece()}) end
end

local function wake()
    SetSignalMask(1)
    while true do
        EmitSfx(base, 1024)
        Sleep(165)
    end
end

function script.StartMoving()
    Signal(1)
    if screw then Spin(screw, z_axis, 14, 29) end
    StartThread(wake)
end

function script.StopMoving()
    Signal(1)
    if screw then StopSpin(screw, z_axis, 21) end
end

if definition.isBuilder then
    local crane, jib, nano = piece("crane"), piece("jib"), piece("nano")
    function script.QueryNanoPiece() return nano end
    function script.StartBuilding(heading, pitch)
        Turn(crane, y_axis, heading or 0, 2.9)
        Turn(jib, x_axis, -0.13, 0.6)
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
    end
    function script.StopBuilding()
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
        Turn(jib, x_axis, 0, 0.6)
        Turn(crane, y_axis, 0, 1.35)
    end
end

for i = 1, #definition.weapons do
    local ring = piece("ring" .. i)
    local rack = piece("rack" .. i)
    local flare = piece("flare" .. i)
    -- The second turret on Tempest and Fortress points aft at rest.
    local stern = i == 2 and (definition.name == "zzz_column_sea_tempest" or
        definition.name == "zzz_column_sea_fortress")
    local aim, fire = 2 ^ i, 2 ^ (i + 4)
    local rate = definition.metalCost > 1250 and 1.35 or 4.4
    local function recoil()
        SetSignalMask(fire)
        Move(rack, z_axis, stern and 1.1 or -1.1, 28)
        Sleep(49)
        Move(rack, z_axis, 0, 9)
    end
    mounts[i] = ring
    script["AimFromWeapon" .. i] = function() return ring end
    script["QueryWeapon" .. i] = function() return flare end
    script["Shot" .. i] = function()
        Signal(fire)
        StartThread(recoil)
    end
    script["AimWeapon" .. i] = function(heading, pitch)
        Signal(aim)
        SetSignalMask(aim)
        if stern then heading, pitch = heading + math.pi, -pitch end
        Turn(ring, y_axis, heading, rate)
        Turn(rack, x_axis, -pitch, rate)
        WaitForTurn(ring, y_axis)
        WaitForTurn(rack, x_axis)
        return true
    end
end

function script.Killed(recentDamage, maxHealth)
    for _, mount in ipairs(mounts) do
        Explode(mount, SFX.FALL + SFX.FIRE)
    end
    Explode(base, SFX.SHATTER)
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
