local name = UnitDefs[unitDefID].name
local commander = name == "zzz_union_foreman"
local ship = name == "zzz_union_dishwasher"
local fryer = name == "zzz_union_fryer"
local turret, gun = piece("turret"), piece("gun")
local flare = piece("flare")
local second = (ship or fryer) and piece("flare2")
local depthCharge = ship and piece("torpedo")
local nano = commander and piece("nano")
local drum = name == "zzz_union_spin" and piece("drum")
local traverse = ship and 2.5 or name == "zzz_union_fridge" and 2.2 or drum and 3.6 or 6
local SIG_AIM, SIG_KICK = 1, 2
local manualFire, rightBarrel = false, false
local buildHeading, tracking

function script.Create()
    if commander then Spring.SetUnitNanoPieces(unitID, { nano }) end
    if fryer then
        Spin(piece("fanl"), y_axis, 24, 18)
        Spin(piece("fanr"), y_axis, -24, 18)
    end
end

if commander then
    function script.QueryNanoPiece() return nano end
    function script.StartBuilding(heading)
        buildHeading = heading
        if not tracking then Turn(turret, y_axis, heading, traverse) end
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
        return true
    end
    function script.StopBuilding()
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
        buildHeading = nil
        if not tracking then Turn(turret, y_axis, 0, traverse) end
    end
end

local function Restore()
    SetSignalMask(SIG_AIM)
    Sleep(900)
    manualFire = false
    Sleep(1100)
    tracking = false
    Turn(turret, y_axis, buildHeading or 0, traverse)
    Turn(gun, x_axis, 0, 3)
end

local function Aim(heading, pitch, manual)
    if manualFire and not manual then return false end
    Signal(SIG_AIM)
    SetSignalMask(SIG_AIM)
    manualFire, tracking = manual, true
    Turn(turret, y_axis, heading, traverse)
    Turn(gun, x_axis, -pitch, 6)
    WaitForTurn(turret, y_axis)
    WaitForTurn(gun, x_axis)
    StartThread(Restore)
    return true
end

local function Recoil(distance)
    SetSignalMask(SIG_KICK)
    if drum then Spin(drum, z_axis, 25, 200) end
    Move(gun, z_axis, -distance, 35)
    Sleep(66)
    Move(gun, z_axis, 0, 10)
    if drum then
        Sleep(220)
        StopSpin(drum, z_axis, 30)
    end
end

local function Kick(distance)
    Signal(SIG_KICK)
    StartThread(Recoil, distance)
end

function script.AimFromWeapon1() return gun end
function script.QueryWeapon1() return rightBarrel and second or flare end
function script.AimWeapon1(heading, pitch)
    if commander then
        local _, y = Spring.GetUnitPiecePosDir(unitID, gun)
        if y <= 0 then return false end
    end
    return Aim(heading, pitch, false)
end
function script.Shot1()
    if second then rightBarrel = not rightBarrel end
    if not fryer and name ~= "zzz_union_toaster" then
        Kick(drum and 0.35 or ship and 1.4 or 1)
    end
end

if commander then
    script.AimFromWeapon2, script.AimFromWeapon3 = script.AimFromWeapon1, script.AimFromWeapon1
    script.QueryWeapon2, script.QueryWeapon3 = script.QueryWeapon1, script.QueryWeapon1
    function script.AimWeapon2(heading, pitch)
        local _, y = Spring.GetUnitPiecePosDir(unitID, gun)
        return y <= 0 and Aim(heading, pitch, false)
    end
    function script.AimWeapon3(heading, pitch) return Aim(heading, pitch, true) end
    function script.Shot2()
        EmitSfx(flare, 1024)
        Kick(1)
    end
    function script.Shot3()
        manualFire = false
        EmitSfx(flare, 1025)
        Kick(2)
    end
elseif ship then
    -- The depth charges can fire independently of the surface cannons.
    function script.AimFromWeapon2() return depthCharge end
    function script.QueryWeapon2() return depthCharge end
    function script.AimWeapon2() return true end
end

function script.Killed()
    Explode(gun, SFX.FALL + SFX.SMOKE)
    Explode(turret, SFX.SHATTER)
    return fryer and 0 or 1
end
