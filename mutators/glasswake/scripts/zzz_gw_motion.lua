-- All five meshes mount their attack organ and muzzle on the animated body.
local body, weapon, muzzle = piece("body", "weapon", "muzzle")
local gaitSignal = 1
local rad = math.rad

local function walk(stepTime, lift)
    local tripodA = { piece("l1", "r2", "l3") }
    local tripodB = { piece("r1", "l2", "r3") }

    -- Opposite yaw on opposite sides keeps the three planted feet together.
    local function stride(feet, phase)
        for i = 1, 3 do
            local sign = i == 2 and -1 or 1
            Turn(feet[i], y_axis, rad(19 * phase * sign), 760 / stepTime)
        end
    end

    local function raise(feet, height)
        for i = 1, 3 do
            Move(feet[i], y_axis, height, 2700 * lift / stepTime)
        end
    end

    local function gait()
        Signal(gaitSignal)
        SetSignalMask(gaitSignal)
        local phase = unitID % 2 == 0 and 1 or -1
        while true do
            local swinging = phase > 0 and tripodA or tripodB
            stride(tripodA, phase)
            stride(tripodB, phase)
            raise(swinging, lift)
            Turn(body, z_axis, rad(3 * phase), 130 / stepTime)
            Move(body, y_axis, lift * 0.28, 700 * lift / stepTime)
            Sleep(stepTime / 2)
            raise(swinging, 0)
            Move(body, y_axis, 0, 700 * lift / stepTime)
            Sleep(stepTime / 2)
            phase = -phase
        end
    end

    function script.StartMoving()
        StartThread(gait)
    end

    function script.StopMoving()
        Signal(gaitSignal)
        stride(tripodA, 0)
        stride(tripodB, 0)
        raise(tripodA, 0)
        raise(tripodB, 0)
        Turn(body, z_axis, 0, 1)
        Move(body, y_axis, 0, 10)
    end
end

function script.AimFromWeapon1() return weapon end
function script.QueryWeapon1() return muzzle end

function script.Killed()
    EmitSfx(body, 1024)
    Explode(weapon, SFX.SHATTER + SFX.NO_HEATCLOUD)
    return 0
end

return function(motion)
    if motion.step then
        walk(motion.step, motion.lift)
    end

    function script.AimWeapon1(heading, pitch)
        if motion.muzzlePitch then
            Turn(weapon, y_axis, heading, rad(230))
            Turn(weapon, x_axis, rad(motion.muzzlePitch) - pitch, rad(190))
            WaitForTurn(weapon, y_axis)
        end
        return true
    end

    function script.Shot1()
        EmitSfx(muzzle, 1025)
    end

    function script.FireWeapon1()
        -- Skips jab forward, while the Bell draws its trumpet back and the
        -- Crown's whole array sinks into the shell as pressure escapes.
        local axis = motion.axis or z_axis
        Move(weapon, axis, motion.kick, math.abs(motion.kick) * 12)
        Sleep(95)
        Move(weapon, axis, 0, math.abs(motion.kick) * 5)
    end
end
