-- All suits share a hip, knee and ankle chain and a swivelling breastplate.
local base, torso = piece("base"), piece("torso")
local gun, flare = piece("gun"), piece("flare")
local tool, nano = piece("tool"), piece("nano")
local lthigh, lshin, lfoot = piece("lthigh"), piece("lshin"), piece("lfoot")
local rthigh, rshin, rfoot = piece("rthigh"), piece("rshin"), piece("rfoot")
local name = UnitDefs[unitDefID].name
local commander = name == "zzz_votive_commander"
local bell = commander and piece("bell")
local halo = name == "zzz_votive_mantle" and piece("halo")
local bells = name == "zzz_votive_augur" and piece("bells")
local unarmed = name == "zzz_votive_deacon" or name == "zzz_votive_curate" or name == "zzz_votive_prelate"
local builder = commander or unarmed
local SIG_WALK, SIG_AIM, SIG_RECOIL = 1, 2, 4
local legLength

function script.Create()
    local _, hip = Spring.GetUnitPiecePosDir(unitID, lthigh)
    local _, ankle = Spring.GetUnitPiecePosDir(unitID, lfoot)
    legLength = math.max(1, hip - ankle)
    if builder then Spring.SetUnitNanoPieces(unitID, {nano}) end
    if bells then Spin(bells, y_axis, 1.35, 0.8) end
end

local function Leg(thigh, shin, foot, angle, lift)
    -- Flex about the midpoint of the free leg. Cancel the chain's rotation
    -- at the ankle so the boot meets the ground flat on the next step.
    local bend = math.max(0, lift)
    Turn(thigh, x_axis, angle - bend * 0.5, 13)
    Turn(shin, x_axis, bend, 16)
    Turn(foot, x_axis, -angle - bend * 0.5, 13)
end

local function Walk()
    SetSignalMask(SIG_WALK)
    local phase = 0
    while true do
        local vx, _, vz = Spring.GetUnitVelocity(unitID)
        local dx, _, dz = Spring.GetUnitDirection(unitID)
        -- Two frames of signed travel. Each step covers roughly a leg length.
        local step = 2 * math.pi * (vx * dx + vz * dz) / legLength
        phase = (phase + math.max(-1.1, math.min(1.1, step))) % (2 * math.pi)
        local stride = math.min(1, math.abs(step) * 4)
        local swing = -0.52 * math.sin(phase) * stride
        local lift = math.cos(phase) * stride
        Leg(lthigh, lshin, lfoot, swing, lift)
        Leg(rthigh, rshin, rfoot, -swing, -lift)
        Move(base, y_axis, legLength * (math.cos(swing) - 1), 24)
        Turn(torso, z_axis, 0.05 * lift, 1)
        if bell then Turn(bell, x_axis, 0.28 * lift, 2.5) end
        Sleep(66)
    end
end

function script.StartMoving()
    Signal(SIG_WALK)
    StartThread(Walk)
end

function script.StopMoving()
    Signal(SIG_WALK)
    Leg(lthigh, lshin, lfoot, 0, 0)
    Leg(rthigh, rshin, rfoot, 0, 0)
    Move(base, y_axis, 0, 16)
    Turn(torso, z_axis, 0, 1)
    if bell then Turn(bell, x_axis, 0, 1.5) end
end

-- Combat owns the waist while tracking a target. The construction arm
-- compensates independently so a repair or reclaim can continue under fire.
local buildHeading, aimHeading
local function FaceTarget()
    local heading = aimHeading or buildHeading or 0
    Turn(torso, y_axis, heading, aimHeading and 6 or 4)
    if builder then Turn(tool, y_axis, buildHeading and buildHeading - heading or 0, 6) end
end

if builder then
    function script.QueryNanoPiece() return nano end

    function script.StartBuilding(heading, pitch)
        buildHeading = heading
        FaceTarget()
        Turn(tool, x_axis, -pitch, 4)
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
        return true
    end

    function script.StopBuilding()
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
        buildHeading = nil
        FaceTarget()
        Turn(tool, x_axis, 0, 4)
    end
end

local manualFire = false
local function Restore()
    SetSignalMask(SIG_AIM)
    Sleep(900)
    manualFire = false -- also release a cancelled disintegrator order
    Sleep(1100)
    aimHeading = nil
    FaceTarget()
    Turn(gun, x_axis, 0, 3)
end

local function Aim(heading, pitch, manual)
    if manualFire and not manual then return false end
    Signal(SIG_AIM)
    SetSignalMask(SIG_AIM)
    manualFire = manual
    aimHeading = heading
    FaceTarget()
    -- The Augur's bolt leaves the tip of an upright staff.
    if bells then pitch = math.max(-0.17, math.min(0.17, pitch)) end
    Turn(gun, x_axis, -pitch, 7)
    WaitForTurn(torso, y_axis)
    WaitForTurn(gun, x_axis)
    StartThread(Restore)
    return true
end

local function Recoil(distance)
    SetSignalMask(SIG_RECOIL)
    Move(gun, z_axis, -distance, 32)
    Sleep(66)
    Move(gun, z_axis, 0, 7)
end

local function Kick(distance)
    Signal(SIG_RECOIL)
    StartThread(Recoil, distance)
end

if halo then
    function script.Activate() Spin(halo, z_axis, 0.85, 0.7) end
    function script.Deactivate() StopSpin(halo, z_axis, 1.4) end
    function script.AimFromWeapon1() return torso end
    function script.QueryWeapon1() return torso end
    function script.AimShield1()
        -- Respect the same BAR overload lockout as the stationary Pall.
        return Spring.GetUnitIsActive(unitID) and Spring.GetUnitRulesParam(unitID, 531313) ~= 0
    end
elseif not unarmed then
    function script.AimFromWeapon1() return gun end
    function script.QueryWeapon1() return flare end
    function script.AimWeapon1(heading, pitch)
        if commander then
            local _, y = Spring.GetUnitPiecePosDir(unitID, gun)
            if y <= 0 then return false end
        end
        return Aim(heading, pitch, false)
    end
    function script.Shot1() Kick(legLength * 0.07) end
end

if commander then
    -- Inherited armcom weapons share a muzzle between the surface laser,
    -- underwater laser and manually targeted disintegrator.
    script.AimFromWeapon2 = script.AimFromWeapon1
    script.AimFromWeapon3 = script.AimFromWeapon1
    script.QueryWeapon2 = script.QueryWeapon1
    script.QueryWeapon3 = script.QueryWeapon1
    function script.AimWeapon2(heading, pitch)
        local _, y = Spring.GetUnitPiecePosDir(unitID, gun)
        if y > 0 then return false end
        return Aim(heading, pitch, false)
    end
    function script.AimWeapon3(heading, pitch) return Aim(heading, pitch, true) end
    function script.Shot2()
        EmitSfx(flare, 1024)
        Kick(legLength * 0.07)
    end
    function script.Shot3()
        manualFire = false
        EmitSfx(flare, 1025)
        Kick(2)
    end
end

local hasHeap = FeatureDefNames[UnitDefs[unitDefID].name .. "_heap"] ~= nil

function script.Killed(recentDamage, maxHealth)
    Explode(gun, SFX.FALL + SFX.SMOKE)
    Explode(torso, SFX.SHATTER)
    if hasHeap and recentDamage and maxHealth and recentDamage > maxHealth * 0.5 then return 2 end
    return 1
end
