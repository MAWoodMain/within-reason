local turret, barrel = piece("turret"), piece("barrel")
local cp = UnitDefs[unitDefID].customParams
local speed, recoil = tonumber(cp.traverse), tonumber(cp.kick)
local ports = {}
for i = 1, tonumber(cp.muzzles) do ports[i] = piece("flare" .. i) end
local nextPort = 1
local AIM, KICK = 1, 2

function script.Create()
    if cp.elevation then Turn(barrel, x_axis, -tonumber(cp.elevation)) end
end

function script.AimFromWeapon1() return barrel end
function script.QueryWeapon1() return ports[nextPort] end

function script.AimWeapon1(heading, pitch)
    Signal(AIM)
    SetSignalMask(AIM)
    Turn(turret, y_axis, heading, speed)
    Turn(barrel, x_axis, -pitch, speed)
    WaitForTurn(turret, y_axis)
    WaitForTurn(barrel, x_axis)
    return true
end

local function kick()
    SetSignalMask(KICK)
    Move(barrel, z_axis, -recoil, recoil * 20)
    Sleep(55)
    Move(barrel, z_axis, 0, recoil * 5)
end

function script.Shot1()
    nextPort = nextPort % #ports + 1
    if recoil > 0 then
        Signal(KICK)
        StartThread(kick)
    end
end

function script.Killed(recentDamage, maxHealth)
    Explode(barrel, SFX.FALL + SFX.FIRE)
    Explode(turret, SFX.SHATTER)
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
