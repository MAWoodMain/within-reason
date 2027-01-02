local ship = UnitDefs[unitDefID]
local base, wake = piece("base"), piece("wake")
local dish = ship.name == "zzz_votive_psalm" and piece("dish")
local SIG_WAKE = 1

function script.Create()
    if dish then Spin(dish, y_axis, 2.3) end
    if ship.isBuilder then Spring.SetUnitNanoPieces(unitID, {script.QueryNanoPiece()}) end
end

local function trail()
    SetSignalMask(SIG_WAKE)
    while true do
        EmitSfx(wake, 1024)
        Sleep(165)
    end
end

function script.StartMoving()
    Signal(SIG_WAKE)
    StartThread(trail)
end

function script.StopMoving()
    Signal(SIG_WAKE)
end

if ship.isBuilder then
    local crane, arm, nano = piece("crane"), piece("arm"), piece("nano")
    local tug = ship.name == "zzz_votive_almoner"

    local function grab(angle)
        if not tug then return end
        Turn(piece("left"), z_axis, angle, 1.3)
        Turn(piece("right"), z_axis, -angle, 1.3)
    end

    function script.QueryNanoPiece() return nano end
    function script.StartBuilding(heading, pitch)
        Turn(crane, y_axis, heading or 0, 3)
        Turn(arm, x_axis, tug and -0.25 or 0.3, 0.8)
        grab(0.28)
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
    end
    function script.StopBuilding()
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
        grab(0)
        Turn(arm, x_axis, 0, 0.8)
        Turn(crane, y_axis, 0, 1.5)
    end
end

-- The destroyer's deck gun and keel launcher can track separate targets.
for i = 1, #ship.weapons do
    local turret, barrel = piece("turret" .. i), piece("barrel" .. i)
    local flare, other = piece("flare" .. i), dish and piece("second")
    local aim, fire = 2 ^ i, 2 ^ (i + 2)
    local rate = dish and 8 or 4.5
    local function recoil()
        SetSignalMask(fire)
        Move(barrel, z_axis, -1, 32)
        Sleep(55)
        Move(barrel, z_axis, 0, 12)
    end
    script["AimFromWeapon" .. i] = function() return turret end
    script["QueryWeapon" .. i] = function() return flare end
    script["AimWeapon" .. i] = function(heading, pitch)
        Signal(aim)
        SetSignalMask(aim)
        Turn(turret, y_axis, heading, rate)
        Turn(barrel, x_axis, -pitch, rate)
        WaitForTurn(turret, y_axis)
        WaitForTurn(barrel, x_axis)
        return true
    end
    script["Shot" .. i] = function()
        if other then
            flare, other = other, flare
        else
            Signal(fire)
            StartThread(recoil)
        end
    end
end

function script.Killed(recentDamage, maxHealth)
    Explode(ship.isBuilder and piece("crane") or piece("turret1"), SFX.FALL + SFX.FIRE)
    Explode(base, SFX.SHATTER)
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
