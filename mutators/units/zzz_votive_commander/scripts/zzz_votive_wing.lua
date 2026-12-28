local parts = Spring.GetUnitPieceMap(unitID)
local SIG_AIM, SIG_RESET = 1, 2

function script.Create()
    if parts.dish then Spin(parts.dish, y_axis, 1.8) end
    for i = 1, 4 do
        local fan = parts["fan" .. i]
        if fan then Spin(fan, y_axis, i % 2 == 1 and 15 or -15, 10) end
    end
    if parts.nano then Spring.SetUnitNanoPieces(unitID, {parts.nano}) end
end

local function point(heading, pitch)
    Turn(parts.mount, y_axis, heading, 6)
    Turn(parts.pivot, x_axis, -pitch, 5)
end

if parts.nano then
    function script.QueryNanoPiece() return parts.nano end
    function script.StartBuilding(heading, pitch)
        point(heading, pitch)
        Move(parts.arm, z_axis, 3, 7)
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
    end
    function script.StopBuilding()
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
        Move(parts.arm, z_axis, 0, 7)
        point(0, 0)
    end
end

if parts.port1 then
    local port = 1
    local function reset()
        SetSignalMask(SIG_RESET)
        Sleep(1500)
        point(0, 0)
    end
    local function restock(store)
        Hide(store)
        Sleep(1100)
        Show(store)
    end
    function script.AimFromWeapon1() return parts.mount or parts.base end
    function script.QueryWeapon1() return parts["port" .. port] end
    function script.AimWeapon1(heading, pitch)
        if parts.mount then
            Signal(SIG_AIM)
            Signal(SIG_RESET)
            SetSignalMask(SIG_AIM)
            point(heading, pitch)
            WaitForTurn(parts.mount, y_axis)
            WaitForTurn(parts.pivot, x_axis)
            StartThread(reset)
        end
        return true
    end
    function script.Shot1()
        local store = parts["store" .. port]
        if store then StartThread(restock, store) end
        port = parts["port" .. (port + 1)] and port + 1 or 1
    end
end

function script.Killed()
    if parts.dish then Explode(parts.dish, SFX.FALL) end
    if parts.fan1 then Explode(parts.fan1, SFX.FALL + SFX.FIRE) end
    Explode(parts.base, SFX.SHATTER)
    return 0
end
