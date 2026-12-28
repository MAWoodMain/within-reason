-- Shared rig. A piece is present only on frames fitted with that hardware.
local parts = Spring.GetUnitPieceMap(unitID)
local port = 1
local SIG_AIM, SIG_RETURN = 1, 2
local function spin(name, axis, speed)
    local p = parts[name]
    if p then Spin(p, axis, speed, math.abs(speed) * 2) end
end

function script.Create()
    spin("rotor1", y_axis, 14)
    spin("rotor2", y_axis, -14)
    spin("tailrotor", x_axis, 21)
    for i = 1, 4 do
        spin("prop" .. i, z_axis, i % 2 == 1 and 24 or -24)
    end
    spin("dish", y_axis, 1.8)
end

local function aim(heading, pitch)
    Turn(parts.turret, y_axis, heading, 6)
    Turn(parts.barrel, x_axis, -pitch, 5)
end

if parts.hook then
    function script.QueryTransport() return parts.hook end
    function script.BeginTransport()
        Move(parts.hook, y_axis, -2, 4)
    end
    function script.EndTransport()
        Move(parts.hook, y_axis, 0, 4)
    end
end

if parts.nano then
    function script.StartBuilding(heading, pitch)
        aim(heading, pitch)
        Move(parts.ram, z_axis, 4, 8)
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
    end
    function script.StopBuilding()
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
        Move(parts.ram, z_axis, 0, 8)
        aim(0,0)
    end
    function script.QueryNanoPiece() return parts.nano end
end

if parts.port1 then
    local function center()
        SetSignalMask(SIG_RETURN)
        Sleep(1650)
        aim(0, 0)
    end
    local function replaceStore(store)
        Hide(store)
        Sleep(1000)
        Show(store)
    end
    function script.AimFromWeapon1() return parts.turret or parts.base end
    function script.QueryWeapon1() return parts["port" .. port] end
    function script.AimWeapon1(heading, pitch)
        -- Missiles and bombs launch from fixed wing racks. Only the Shrike
        -- has a powered chin turret that needs to slew before opening fire.
        if parts.turret then
            Signal(SIG_AIM)
            Signal(SIG_RETURN)
            SetSignalMask(SIG_AIM)
            aim(heading, pitch)
            WaitForTurn(parts.turret, y_axis)
            WaitForTurn(parts.barrel, x_axis)
            StartThread(center)
        end
        return true
    end
    function script.Shot1()
        local store = parts["store" .. port]
        if store then StartThread(replaceStore, store) end
        port = 3 - port
    end
end

function script.Killed()
    if parts.rotor1 then Explode(parts.rotor1, SFX.FALL + SFX.FIRE) end
    if parts.dish then Explode(parts.dish, SFX.FALL) end
    Explode(parts.base, SFX.SHATTER)
    return 0
end
