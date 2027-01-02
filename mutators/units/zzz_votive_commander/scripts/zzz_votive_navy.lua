local base, wake, turret, pivot = piece("base"), piece("wake"), piece("turret"), piece("pivot")
local diver = UnitDefs[unitDefID].customParams.unitgroup == "sub"
local screw = diver and piece("screw")
local tubes, flares = { piece("tube1") }, { piece("flare1") }
local nextTube = 1
local SIG_WAKE, SIG_AIM = 1, 2

function script.Create()
    if not diver then
        tubes[2], flares[2] = piece("tube2"), piece("flare2")
    end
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
    if screw then Spin(screw, z_axis, 16, 32) end
    StartThread(trail)
end

function script.StopMoving()
    Signal(SIG_WAKE)
    if screw then StopSpin(screw, z_axis, 20) end
end

function script.AimFromWeapon1() return turret end
function script.QueryWeapon1() return flares[nextTube] end

function script.AimWeapon1(heading, pitch)
    Signal(SIG_AIM)
    SetSignalMask(SIG_AIM)
    Turn(turret, y_axis, heading, 4.8)
    Turn(pivot, x_axis, -pitch, 4.8)
    WaitForTurn(turret, y_axis)
    WaitForTurn(pivot, x_axis)
    return true
end

local function recoil(tube)
    Move(tube, z_axis, -1.5, 32)
    Sleep(66)
    Move(tube, z_axis, 0, 7)
end

function script.Shot1()
    StartThread(recoil, tubes[nextTube])
    nextTube = nextTube % #tubes + 1
end

function script.Killed(recentDamage, maxHealth)
    Explode(turret, SFX.FALL)
    Explode(base, SFX.SHATTER)
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
