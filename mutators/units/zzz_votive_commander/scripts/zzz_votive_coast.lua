local base, turret = piece("base"), piece("turret")
local role = UnitDefs[unitDefID].customParams.unitgroup
local twin = role == "weapon" or role == "aa"
local pivot = piece(twin and "pivot" or "barrel")
local muzzles, tubes = {}, {}
local nextTube, SIG_AIM = 1, 1

function script.Create()
    if twin then
        muzzles = { piece("flare1"), piece("flare2") }
        tubes = { piece("tube1"), piece("tube2") }
        if role == "aa" then Turn(pivot, x_axis, -0.62) end
    else
        muzzles = { piece("flare") }
    end
end

local function aim(heading, pitch)
    Signal(SIG_AIM)
    SetSignalMask(SIG_AIM)
    local speed = role == "weapon" and 2.9 or 5.4
    Turn(turret, y_axis, heading, speed)
    -- The underwater launch tube stays horizontal below the pontoon.
    if role ~= "sub" then
        Turn(pivot, x_axis, -pitch, speed)
        WaitForTurn(pivot, x_axis)
    end
    WaitForTurn(turret, y_axis)
end

function script.QueryNanoPiece() return muzzles[1] end
function script.StartBuilding(heading, pitch)
    aim(heading, pitch)
    Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
end

function script.StopBuilding()
    Signal(SIG_AIM)
    Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
    Turn(pivot, x_axis, 0, 4)
end

function script.AimFromWeapon1() return pivot end
function script.QueryWeapon1() return muzzles[nextTube] end
function script.AimWeapon1(heading, pitch)
    aim(heading, pitch)
    return true
end

function script.Shot1()
    if twin then
        local tube = tubes[nextTube]
        nextTube = 3 - nextTube
        Move(tube, z_axis, role == "aa" and -1 or -2.5)
        Move(tube, z_axis, 0, 10)
    end
end

local def = UnitDefs[unitDefID]
local hasWreck = def.wreckName and def.wreckName ~= ""
local hasHeap = FeatureDefNames[def.name .. "_heap"] ~= nil

function script.Killed(recentDamage, maxHealth)
    Explode(turret, SFX.FALL + SFX.FIRE)
    Explode(base, SFX.SHATTER)
    if not hasWreck then return 0 end
    if hasHeap and recentDamage and maxHealth and recentDamage > maxHealth * 0.5 then return 2 end
    return 1
end
