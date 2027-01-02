local def = UnitDefs[unitDefID]
local base, torso, pivot = piece("base"), piece("torso"), piece("pivot")
local quad = def.name == "zzz_votive_carillon"
local tank = def.name == "zzz_votive_requiem"
local guns, flares, wheels, legs = {}, {}, {}, {}
local active = 1
local traverse = tonumber(def.customParams.traverse)
local kick = tonumber(def.customParams.kick)
local SIG_MOVE, SIG_AIM = 1, 2
local legLength

for i = 1, tonumber(def.customParams.muzzles) do
    guns[i], flares[i] = piece("gun"..i), piece("flare"..i)
end

if tank then
    for i = 0, 5 do
        for _, side in ipairs({"l", "r"}) do
            wheels[#wheels+1] = piece("wheel"..i..side)
        end
    end
elseif quad then
    for i = 1, 4 do
        local leg = "leg"..i
        legs[i] = {piece(leg), piece(leg.."shin"), piece(leg.."foot")}
    end
else
    for i, side in ipairs({"l", "r"}) do
        legs[i] = {piece(side.."thigh"), piece(side.."shin"), piece(side.."foot")}
    end
end

function script.Create()
    if not tank then
        local _, hip = Spring.GetUnitPiecePosDir(unitID, legs[1][1])
        local _, ankle = Spring.GetUnitPiecePosDir(unitID, legs[1][3])
        legLength = math.max(hip - ankle, 1)
    end
    if def.name == "zzz_votive_exarch" then Spin(piece("scanner"), y_axis, 2.3) end
    if quad then Turn(pivot, x_axis, -0.42) end
end

local function stride(swing, lift)
    for i, leg in ipairs(legs) do
        -- The Carillon advances diagonally opposing feet in pairs.
        local side = (i == 1 or i == 4) and 1 or -1
        local bend = math.max(0, lift * side)
        Turn(leg[1], x_axis, swing*side - bend*0.5, 9)
        Turn(leg[2], x_axis, bend, 12)
        Turn(leg[3], x_axis, -swing*side - bend*0.5, 9)
    end
    Move(base, y_axis, legLength * (math.cos(swing) - 1), 17)
end

local function drive()
    SetSignalMask(SIG_MOVE)
    local phase = 0
    while true do
        local vx, _, vz = Spring.GetUnitVelocity(unitID)
        local dx, _, dz = Spring.GetUnitDirection(unitID)
        local speed = vx*dx + vz*dz
        if tank then
            for _, wheel in ipairs(wheels) do Spin(wheel, x_axis, speed*6, 25) end
            Sleep(150)
        else
            phase = (phase + 2*math.pi*speed/legLength) % (2*math.pi)
            stride(-0.48*math.sin(phase), math.cos(phase))
            Sleep(66)
        end
    end
end

function script.StartMoving()
    Signal(SIG_MOVE)
    StartThread(drive)
end

function script.StopMoving()
    Signal(SIG_MOVE)
    if tank then
        for _, wheel in ipairs(wheels) do StopSpin(wheel, x_axis, 20) end
    else
        stride(0, 0)
    end
end

local function restore()
    SetSignalMask(SIG_AIM)
    Sleep(3200)
    Turn(torso, y_axis, 0, traverse*0.5)
    Turn(pivot, x_axis, quad and -0.42 or 0, traverse*0.5)
end

function script.AimFromWeapon1() return pivot end
function script.QueryWeapon1() return flares[active] end
function script.AimWeapon1(heading, pitch)
    Signal(SIG_AIM)
    SetSignalMask(SIG_AIM)
    Turn(torso, y_axis, heading, traverse)
    Turn(pivot, x_axis, -pitch, traverse)
    WaitForTurn(torso, y_axis)
    WaitForTurn(pivot, x_axis)
    StartThread(restore)
    return true
end

local function recoil(gun)
    Move(gun, z_axis, -kick, kick*15)
    Sleep(95)
    Move(gun, z_axis, 0, kick*4)
end

function script.Shot1()
    if kick > 0 then StartThread(recoil, guns[active]) end
    active = active % #flares + 1
end

function script.Killed(recentDamage, maxHealth)
    Explode(torso, SFX.SHATTER)
    for _, gun in ipairs(guns) do Explode(gun, SFX.FALL + SFX.SMOKE) end
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
