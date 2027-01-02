-- Common drive, sighting and recoil for the Dust Column heavy rigs.
local name = UnitDefs[unitDefID].name
local siege = name == "zzz_column_heavy_siege"
local truck = name == "zzz_column_heavy_bulwark"
local turret, pivot, whip = piece("turret"), piece("pivot"), piece("whip")
local wheels, muzzles, barrels = {}, {}, {}
local secondary, autogun, tip
local active = 1
for i = 0, (truck and 4 or 5) do
    for _, suffix in ipairs({"l", "r"}) do
        wheels[#wheels+1] = piece("wheel" .. i .. suffix)
    end
end
for i = 0, (truck and 7 or siege and 0 or 1) do
    muzzles[i+1] = piece("flare" .. i)
    if not truck then barrels[i+1] = piece("gun" .. i) end
end

function script.Create()
    if truck then Spin(piece("scanner"), y_axis, 2.3) end
    if siege then Turn(pivot, x_axis, -0.26) end
end

local function drive()
    SetSignalMask(1)
    local direction = 1
    while true do
        local _, _, _, speed = Spring.GetUnitVelocity(unitID)
        for _, wheel in ipairs(wheels) do
            Spin(wheel, x_axis, (speed or 0) * 30 / 5.8, 20)
        end
        Turn(whip, z_axis, 0.12 * direction, 1.3)
        direction = -direction
        Sleep(230)
    end
end

function script.StartMoving()
    Signal(1)
    StartThread(drive)
end
function script.StopMoving()
    Signal(1)
    for _, wheel in ipairs(wheels) do StopSpin(wheel, x_axis, 15) end
    Turn(whip, z_axis, 0, 1.4)
end

local function aim(signal, mount, trunnion, heading, pitch, rate)
    Signal(signal)
    SetSignalMask(signal)
    Turn(mount, y_axis, heading, rate)
    Turn(trunnion, x_axis, -pitch, rate)
    WaitForTurn(mount, y_axis)
    WaitForTurn(trunnion, x_axis)
    return true
end

local function kick(gun, depth, delay)
    Move(gun, z_axis, -depth, depth * 15)
    Sleep(delay)
    Move(gun, z_axis, 0, depth * 2)
end

function script.AimFromWeapon1() return pivot end
function script.QueryWeapon1() return muzzles[active] end
function script.AimWeapon1(heading, pitch)
    return aim(2, turret, pivot, heading, pitch, truck and 5 or siege and 1.1 or 1.65)
end
function script.Shot1()
    if not truck then StartThread(kick, barrels[active], siege and 8 or 4, 130) end
    active = active % #muzzles + 1
end

if not siege then
    secondary, autogun, tip = piece("secondary"), piece("autogun"), piece("tip")
    function script.AimFromWeapon2() return secondary end
    function script.QueryWeapon2() return tip end
    function script.AimWeapon2(heading, pitch)
        return aim(4, secondary, autogun, heading, pitch, 4.8)
    end
    function script.Shot2() StartThread(kick, autogun, 1.3, 67) end
end

function script.Killed(recentDamage, maxHealth)
    Explode(turret, SFX.SHATTER)
    if secondary then Explode(secondary, SFX.FALL + SFX.FIRE) end
    for i = 1, #wheels, 3 do Explode(wheels[i], SFX.FALL + SFX.SMOKE) end
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
