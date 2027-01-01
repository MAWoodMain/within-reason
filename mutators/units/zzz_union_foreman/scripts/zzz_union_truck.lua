local id = UnitDefs[unitDefID].name
local turret = piece("turret")

if id == "zzz_union_seer" then
    function script.Activate()
        Spin(turret, y_axis, 2, 4)
        return 1
    end

    function script.Deactivate()
        StopSpin(turret, y_axis, 3)
        return 0
    end
else
    local independent = id == "zzz_union_sam" or id == "zzz_union_croc"
    local flak = id == "zzz_union_york"
    local rocket = id == "zzz_union_merl"
    local gun, muzzle = piece("gun"), piece("flare")
    local traverse = id == "zzz_union_fav" and 8 or flak and 6 or 3.6

    local function rest(mask, base, barrel)
        SetSignalMask(mask)
        Sleep(2400)
        if rocket then Move(barrel, y_axis, 0, 21) end
        Turn(base, y_axis, 0, traverse)
        Turn(barrel, x_axis, 0, 3)
    end

    local function aim(mask, base, barrel, heading, pitch)
        Signal(mask)
        SetSignalMask(mask)
        Turn(base, y_axis, heading, traverse)
        Turn(barrel, x_axis, -pitch, 5)
        WaitForTurn(base, y_axis)
        WaitForTurn(barrel, x_axis)
        StartThread(rest, mask, base, barrel)
        return true
    end

    function script.AimFromWeapon1() return gun end
    function script.QueryWeapon1() return muzzle end
    function script.AimWeapon1(heading, pitch)
        -- The rangefinder must not compete with the flak gun for control.
        if flak then return true end
        if rocket then
            Move(gun, y_axis, 18, 55)
            return aim(1, turret, gun, 0, math.rad(80))
        end
        return aim(1, turret, gun, heading, pitch)
    end

    if independent then
        local upper, barrel, outlet = piece("turret2"), piece("gun2"), piece("flare2")
        function script.AimFromWeapon2() return barrel end
        function script.QueryWeapon2() return outlet end
        function script.AimWeapon2(heading, pitch)
            return aim(2, upper, barrel, heading, pitch)
        end
    elseif flak then
        script.AimFromWeapon2 = script.AimFromWeapon1
        script.QueryWeapon2 = script.QueryWeapon1
        function script.AimWeapon2(heading, pitch)
            return aim(1, turret, gun, heading, pitch)
        end
    elseif id == "zzz_union_janus" then
        -- Both tubs share a cradle. The second rocket is slaved to the first.
        local second = piece("flare2")
        script.AimFromWeapon2 = script.AimFromWeapon1
        function script.QueryWeapon2() return second end
        function script.AimWeapon2() return true end
    end
end

function script.Killed(damage, health)
    Explode(turret, SFX.FALL + SFX.SMOKE)
    return damage > health * .5 and 2 or 1
end
