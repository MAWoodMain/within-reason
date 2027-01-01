-- A walking gearbox with independently elevating tools on the Air Purifier.
local def = UnitDefs[unitDefID]
local purifier = def.name == "zzz_union_aak"
local whisk = def.name == "zzz_union_fast" and piece("whisk")
local count = def.name == "zzz_union_spid" and 6 or def.name == "zzz_union_fido" and 4 or 2
local boots = {}
for i = 1, count do boots[i] = piece("boot" .. i) end

local SIG_WALK = 1
local stride = count > 2 and 0.27 or 0.43
local period = math.max(105, math.floor(10000 / def.speed))

local function walk()
    SetSignalMask(SIG_WALK)
    local step = 1
    while true do
        for i, boot in ipairs(boots) do
            -- Diagonally opposite feet move together.
            local side = (i % 4 == 1 or i % 4 == 0) and step or -step
            Turn(boot, x_axis, stride * side, stride * 2000 / period)
            Move(boot, y_axis, side > 0 and 0 or 1.7, 26)
        end
        Sleep(period)
        step = -step
    end
end

function script.StartMoving()
    Signal(SIG_WALK)
    StartThread(walk)
end

function script.StopMoving()
    Signal(SIG_WALK)
    for _, boot in ipairs(boots) do
        Turn(boot, x_axis, 0, 5)
        Move(boot, y_axis, 0, 26)
    end
end

local function mount(n, turret, gun, flare)
    local aim, kick = 2^n, 2^(n+2)
    local function restore()
        SetSignalMask(aim)
        Sleep(1800)
        Turn(turret, y_axis, 0, 4)
        Turn(gun, x_axis, 0, 4)
    end
    local function recoil()
        SetSignalMask(kick)
        if whisk then Spin(whisk, z_axis, 32, 250) end
        Move(gun, z_axis, -0.7, 24)
        Sleep(66)
        Move(gun, z_axis, 0, 8)
        if whisk then
            Sleep(250)
            StopSpin(whisk, z_axis, 45)
        end
    end
    script["AimFromWeapon" .. n] = function() return gun end
    script["QueryWeapon" .. n] = function() return flare end
    script["AimWeapon" .. n] = function(heading, pitch)
        Signal(aim)
        SetSignalMask(aim)
        Turn(turret, y_axis, heading, 8)
        Turn(gun, x_axis, -pitch, 6)
        WaitForTurn(turret, y_axis)
        WaitForTurn(gun, x_axis)
        StartThread(restore)
        return true
    end
    script["Shot" .. n] = function()
        Signal(kick)
        StartThread(recoil)
    end
end

mount(1, piece(purifier and "mount1" or "turret"), piece("gun"), piece("flare"))
if purifier then mount(2, piece("mount2"), piece("gun2"), piece("flare2")) end

function script.Killed(damage, health)
    Signal(SIG_WALK)
    Explode(piece("gun"), SFX.FALL + SFX.SMOKE)
    for _, boot in ipairs(boots) do Explode(boot, SFX.FALL) end
    return damage > health*.5 and 2 or 1
end
