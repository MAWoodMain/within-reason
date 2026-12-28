local parts = Spring.GetUnitPieceMap(unitID)
local SIG_AIM, SIG_RESET = 1, 2
local port = 1

function script.Create()
    if parts.fan1 then
        Spin(parts.fan1, y_axis, 12, 9)
        Spin(parts.fan2, y_axis, -12, 9)
    end
end

function script.AimFromWeapon1() return parts.turret or parts.base end
function script.QueryWeapon1() return parts["flare" .. port] end

local function reset()
    SetSignalMask(SIG_RESET)
    Sleep(1500)
    Turn(parts.turret, y_axis, 0, 3)
    Turn(parts.pivot, x_axis, 0, 3)
end

function script.AimWeapon1(heading, pitch)
    -- The Swift launches off fixed wing rails. Only the Vesper traverses.
    if parts.turret then
        Signal(SIG_AIM)
        Signal(SIG_RESET)
        SetSignalMask(SIG_AIM)
        Turn(parts.turret, y_axis, heading, 7)
        Turn(parts.pivot, x_axis, -pitch, 6)
        WaitForTurn(parts.turret, y_axis)
        WaitForTurn(parts.pivot, x_axis)
        StartThread(reset)
    end
    return true
end

local function reload(rocket)
    Hide(rocket)
    Sleep(1250)
    Show(rocket)
end

function script.Shot1()
    local barrel = parts["barrel" .. port]
    if barrel then
        Move(barrel, z_axis, -1)
        Move(barrel, z_axis, 0, 7)
    else
        StartThread(reload, parts["rocket" .. port])
    end
    port = 3 - port
end

function script.Killed()
    if parts.fan1 then
        Explode(parts.fan1, SFX.FALL + SFX.FIRE)
        Explode(parts.fan2, SFX.FALL)
    end
    Explode(parts.base, SFX.SHATTER)
    return 0
end
