local p = Spring.GetUnitPieceMap(unitID)

function script.Create()
    for i = 1, 4 do
        local fan = p["fan" .. i]
        if fan then Spin(fan, y_axis, i % 2 == 1 and 14 or -14, 8) end
    end
    if p.dish then Spin(p.dish, y_axis, 2.6) end
end

if p.nano then
    local function aim(heading, pitch)
        Turn(p.turret, y_axis, heading, 5)
        Turn(p.pivot, x_axis, -pitch, 5)
    end
    function script.StartBuilding(heading, pitch)
        aim(heading, pitch)
        Move(p.lance, z_axis, 3, 7)
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
    end
    function script.StopBuilding()
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
        Move(p.lance, z_axis, 0, 7)
        aim(0, 0)
    end
    function script.QueryNanoPiece() return p.nano end
end

if p.hook then
    function script.QueryTransport() return p.hook end
    function script.BeginTransport() Move(p.hook, y_axis, -3, 6) end
    function script.EndTransport() Move(p.hook, y_axis, 0, 6) end
end

if p.rack1 then
    local count = p.rack4 and 4 or 1
    local port = 1
    local function replenish(rack)
        Hide(rack)
        Sleep(5300)
        Show(rack)
    end
    function script.AimFromWeapon1() return p.base end
    function script.QueryWeapon1() return p["rack" .. port] end
    -- Both fly directly over the drop point, with fixed external stores.
    function script.AimWeapon1() return true end
    function script.Shot1()
        StartThread(replenish, p["rack" .. port])
        port = port % count + 1
    end
end

function script.Killed()
    if p.dish then Explode(p.dish, SFX.FALL) end
    if p.fan1 then Explode(p.fan1, SFX.FALL + SFX.FIRE) end
    Explode(p.base, SFX.SHATTER)
    return 0
end
