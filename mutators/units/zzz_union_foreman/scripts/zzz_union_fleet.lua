local key = UnitDefs[unitDefID].name:match("^zzz_union_(.+)$")
local base = piece("base")
local submarine = key == "sub" or key == "subk"
local screw = submarine and piece("screw")
local brush = key == "subk" and piece("brush")
local fan = key == "aas" and piece("fan")

function script.Create()
    if fan then Spin(fan, y_axis, 12, 6) end
    if brush then Spin(brush, x_axis, 7, 3) end
end

if submarine then
    function script.StartMoving() Spin(screw, z_axis, 16, 12) end
    function script.StopMoving() StopSpin(screw, z_axis, 8) end
end

-- Tubes are local to their mount. Bow and stern guns track independently.
local function battery(slot, rear, tubes, speed)
    local turret, barrel = piece("mount"..slot), piece("pipe"..slot)
    local tips = {}
    for i = 1, tubes do tips[i] = piece("tip"..slot.."_"..i) end
    local nextTube = 1
    local mask = 2^(slot-1)

    local function rest()
        SetSignalMask(mask)
        Sleep(2500)
        Turn(turret, y_axis, 0, speed)
        Turn(barrel, x_axis, 0, speed)
    end

    script["AimFromWeapon"..slot] = function() return barrel end
    script["QueryWeapon"..slot] = function() return tips[nextTube] end
    script["AimWeapon"..slot] = function(heading, pitch)
        Signal(mask)
        SetSignalMask(mask)
        -- Stern barrels face -Z in the mesh, so pitch is reversed.
        if rear then
            heading = heading % (2*math.pi) - math.pi
            pitch = -pitch
        end
        Turn(turret, y_axis, heading, speed)
        Turn(barrel, x_axis, -pitch, speed)
        WaitForTurn(turret, y_axis)
        WaitForTurn(barrel, x_axis)
        StartThread(rest)
        return true
    end
    script["Shot"..slot] = function()
        nextTube = nextTube % tubes + 1
    end
end

if submarine or key == "crus" then
    local tube = piece("torpedo")
    local slot = submarine and 1 or 3
    script["AimFromWeapon"..slot] = function() return tube end
    script["QueryWeapon"..slot] = function() return tube end
    script["AimWeapon"..slot] = function() return true end
end

if key == "aas" then
    -- The first slot is BAR's tracking-only AA weapon.
    function script.AimFromWeapon1() return fan end
    function script.QueryWeapon1() return fan end
    function script.AimWeapon1() return true end
    battery(2, false, 2, 6)
    battery(3, true, 2, 6)
elseif key == "bats" then
    battery(1, true, 3, 1.6)
    battery(2, false, 3, 1.6)
elseif key == "pship" then
    battery(1, true, 1, 3.5)
    battery(2, false, 1, 3.5)
elseif key == "crus" then
    battery(1, false, 2, 3)
    battery(2, true, 1, 5)
elseif key == "mship" then
    battery(1, false, 2, 3)
    battery(2, true, 2, 6)
elseif key == "pt" then
    battery(1, false, 1, 5)
    battery(2, true, 2, 6)
elseif key == "decade" then
    battery(1, false, 1, 5)
    battery(2, true, 1, 5)
end

function script.Killed(damage, health)
    Explode(base, SFX.SHATTER)
    return damage > health*.5 and 2 or 1
end
