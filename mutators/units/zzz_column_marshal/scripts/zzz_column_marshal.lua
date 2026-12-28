local turret, barrel, flare = piece("turret"), piece("barrel"), piece("flare")
local boom, nano, whip = piece("boom"), piece("nano"), piece("whip")
local wheels = {}
for axle = 0, 3 do
    wheels[#wheels + 1] = piece("wheel" .. axle .. "l")
    wheels[#wheels + 1] = piece("wheel" .. axle .. "r")
end

local SIG_DRIVE, SIG_AIM, SIG_RECOIL = 1, 2, 4
local manualFire = false

local function Drive()
    SetSignalMask(SIG_DRIVE)
    local sway = 1
    while true do
        -- Signed travel lets all eight wheels reverse with the chassis.
        local vx, _, vz = Spring.GetUnitVelocity(unitID)
        local dx, _, dz = Spring.GetUnitDirection(unitID)
        local spin = (vx * dx + vz * dz) * 30 / 5
        for _, wheel in ipairs(wheels) do Spin(wheel, x_axis, spin, 24) end
        Turn(whip, x_axis, -0.02 * spin, 1.5)
        Turn(whip, z_axis, 0.09 * sway, 1.2)
        sway = -sway
        Sleep(160)
    end
end

function script.StartMoving()
    Signal(SIG_DRIVE)
    StartThread(Drive)
end

function script.StopMoving()
    Signal(SIG_DRIVE)
    for _, wheel in ipairs(wheels) do StopSpin(wheel, x_axis, 28) end
    Turn(whip, x_axis, 0, 1.5)
    Turn(whip, z_axis, 0, 1.5)
end

function script.Create()
    Spring.SetUnitNanoPieces(unitID, {nano})
end

function script.QueryNanoPiece() return nano end

-- The rear-facing jib is independent of the weapon, including while
-- repairing, reclaiming, capturing or assisting another builder.
function script.StartBuilding(heading, pitch)
    Turn(boom, y_axis, heading + math.pi, 4)
    Turn(boom, x_axis, math.max(0.10, math.min(0.38, 0.22 + pitch)), 1.2)
    Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
    return true
end

function script.StopBuilding()
    Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
    Turn(boom, y_axis, 0, 3)
    Turn(boom, x_axis, 0, 1.2)
end

local function Restore()
    SetSignalMask(SIG_AIM)
    Sleep(900)
    manualFire = false -- also release the turret if the order was cancelled
    Sleep(1300)
    Turn(turret, y_axis, 0, 2.4)
    Turn(barrel, x_axis, 0, 1.8)
end

-- Both automatic lasers and the manual disintegrator share one mount.
local function Aim(heading, pitch, manual)
    if manualFire and not manual then return false end
    Signal(SIG_AIM)
    SetSignalMask(SIG_AIM)
    manualFire = manual
    Turn(turret, y_axis, heading, math.rad(manual and 360 or 300))
    Turn(barrel, x_axis, -pitch, math.rad(390))
    WaitForTurn(turret, y_axis)
    WaitForTurn(barrel, x_axis)
    StartThread(Restore)
    return true
end

local function AimLaser(heading, pitch, underwater)
    local _, y = Spring.GetUnitPiecePosDir(unitID, turret)
    if (y <= 0) ~= underwater then return false end
    return Aim(heading, pitch, false)
end

function script.AimFromWeapon1() return turret end
function script.AimFromWeapon2() return turret end
function script.AimFromWeapon3() return turret end
function script.QueryWeapon1() return flare end
function script.QueryWeapon2() return flare end
function script.QueryWeapon3() return flare end
function script.AimWeapon1(heading, pitch) return AimLaser(heading, pitch, false) end
function script.AimWeapon2(heading, pitch) return AimLaser(heading, pitch, true) end
function script.AimWeapon3(heading, pitch) return Aim(heading, pitch, true) end

local function Recoil(distance)
    SetSignalMask(SIG_RECOIL)
    Move(barrel, z_axis, -distance, 42)
    Sleep(90)
    Move(barrel, z_axis, 0, 10)
end

function script.Shot1()
    Signal(SIG_RECOIL)
    StartThread(Recoil, 0.6)
end

function script.Shot2()
    EmitSfx(flare, 1024)
    Signal(SIG_RECOIL)
    StartThread(Recoil, 1)
end

function script.Shot3()
    manualFire = false
    EmitSfx(flare, 1025)
    Signal(SIG_RECOIL)
    StartThread(Recoil, 3)
end

function script.Killed()
    Explode(boom, SFX.FALL + SFX.SMOKE)
    Explode(turret, SFX.FALL + SFX.FIRE)
    return 1
end
