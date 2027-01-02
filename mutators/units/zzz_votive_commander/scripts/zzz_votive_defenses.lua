-- Each salvo cycles through independently recoiling tubes on one shared mount.
local turret, pivot = piece("turret"), piece("pivot")
local cp = UnitDefs[unitDefID].customParams
local traverse, recoil = tonumber(cp.traverse), tonumber(cp.recoil)
local tubes, flares = {}, {}
for i = 1, tonumber(cp.tubes) do
    tubes[i], flares[i] = piece("tube" .. i), piece("flare" .. i)
end
local port, AIM = 1, 1

function script.Create()
    if cp.unitgroup == "aa" then Turn(pivot, x_axis, -0.58) end
end

function script.AimFromWeapon1() return pivot end
function script.QueryWeapon1() return flares[port] end

function script.AimWeapon1(heading, pitch)
    Signal(AIM)
    SetSignalMask(AIM)
    Turn(turret, y_axis, heading, traverse)
    Turn(pivot, x_axis, -pitch, traverse)
    WaitForTurn(turret, y_axis)
    WaitForTurn(pivot, x_axis)
    return true
end

local function cycle(tube)
    Move(tube, z_axis, -recoil, recoil * 18)
    WaitForMove(tube, z_axis)
    Move(tube, z_axis, 0, recoil * 3)
end

function script.Shot1()
    StartThread(cycle, tubes[port])
    port = port % #tubes + 1
end

function script.Killed(recentDamage, maxHealth)
    Explode(pivot, SFX.FALL + SFX.FIRE)
    Explode(turret, SFX.SHATTER)
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
