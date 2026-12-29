-- Visual responses only. The mission director owns progress and all gameplay effects.
local key = UnitDefs[unitDefID].customParams.lasttoll
local base = piece("base")
local SIG_MOVE, SIG_AIM = 1, 2
local wheels = {}
local axles = ({train=4, jack=4, sister=2, clerk=2, car=4})[key] or 0
for i = 0, axles - 1 do
    for _, side in ipairs({"l", "r"}) do
        wheels[#wheels+1] = piece("wheel" .. i .. side)
    end
end

local function movingParts(phase, running)
    local swing = running and math.sin(phase) or 0
    local rise = running and math.cos(phase) or 0
    if key == "suit" then
        for _, side in ipairs({"l", "r"}) do
            local sign = side == "l" and -1 or 1
            local stride = swing * sign * 0.48
            local bend = math.max(0, rise * sign) * 0.82
            Turn(piece(side.."thigh"), x_axis, stride - bend*0.5, 7)
            Turn(piece(side.."shin"), x_axis, bend, 10)
            Turn(piece(side.."foot"), x_axis, -stride - bend*0.5, 7)
            Turn(piece(side.."arm"), x_axis, -stride*0.63, 6)
        end
        Turn(piece("torso"), y_axis, swing*0.13, 3)
        Move(base, y_axis, 10*(math.cos(swing*0.48)-1), 20)
    elseif key == "assessor" then
        for i = 1, 6 do
            local sign = i % 2 == 0 and 1 or -1
            local leg = piece("leg"..i)
            Move(leg, y_axis, math.max(0, sign*rise)*4, 42)
            Move(leg, z_axis, sign*swing*5, 42)
        end
    end
end

local function walk()
    SetSignalMask(SIG_MOVE)
    local phase = 0
    while true do
        local vx, _, vz = Spring.GetUnitVelocity(unitID)
        local dx, _, dz = Spring.GetUnitDirection(unitID)
        local speed = vx*dx + vz*dz
        phase = (phase + speed * (key == "suit" and 0.58 or 0.37)) % (2*math.pi)
        movingParts(phase, true)
        Sleep(66)
    end
end

function script.StartMoving()
    Signal(SIG_MOVE)
    if key == "suit" or key == "assessor" then StartThread(walk) end
    for _, wheel in ipairs(wheels) do Spin(wheel, x_axis, 15, 75) end
    if key == "jack" then Spin(piece("cable"), x_axis, -4, 20) end
    if key == "plumb" then
        Spin(piece("prop"), z_axis, 12, 30)
        Move(piece("lead"), y_axis, 0, 5)
    end
end

function script.StopMoving()
    Signal(SIG_MOVE)
    movingParts(0, false)
    for _, wheel in ipairs(wheels) do StopSpin(wheel, x_axis, 75) end
    if key == "jack" then StopSpin(piece("cable"), x_axis, 20) end
    if key == "plumb" then
        StopSpin(piece("prop"), z_axis, 24)
        Move(piece("lead"), y_axis, -5, 5)
    end
end

local function stages()
    local last = 0
    while true do
        local phase = Spring.GetGameRulesParam("lt_phase")
        local stage = Spring.GetGameRulesParam("lt_stage") or 1
        if key == "lift" and phase == 3 then
            for _, drum in ipairs({"druml","drumr"}) do Spin(piece(drum), x_axis, 3) end
            Move(piece("deck"), y_axis, 24, 11)
            Turn(piece("bell"), x_axis, 0.42, 1.2)
            Sleep(550)
            Turn(piece("bell"), x_axis, -0.32, 1.2)
            Sleep(680)
            Turn(piece("bell"), x_axis, 0, 0.8)
            for _, drum in ipairs({"druml","drumr"}) do StopSpin(piece(drum), x_axis, 9) end
            return
        end
        if stage ~= last then
            if key == "switch" then Turn(piece("lever"), z_axis, (stage-2)*0.45, 0.78) end
            if key == "school" then Turn(piece("dock"), x_axis, stage < 2 and -0.94 or 0, 0.6) end
            if key == "vault" then Move(piece("shutter"), y_axis, stage < 3 and 0 or 14, 8) end
            if key == "assessor" and stage >= 3 then
                StopSpin(piece("winchl"), x_axis, 2)
                StopSpin(piece("winchr"), x_axis, 2)
                StopSpin(piece("wheel"), x_axis, 1)
            end
            if key == "hall" then
                Turn(piece("ladle"), y_axis, stage >= 2 and 1.32 or 0, 0.71)
                Turn(piece("pot"), z_axis, stage == 3 and 0.42 or 0, 0.84)
            end
            last = stage
        end
        if key == "well" then
            local sample = Spring.GetGameFrame() * 0.17
            Turn(piece("needle"), z_axis, 0.55*(stage-2) + 0.33*math.sin(sample), 2)
        end
        if phase == 3 or phase == 4 then return end
        Sleep(250)
    end
end

function script.Create()
    if key == "eye" then
        Spin(piece("optic"), y_axis, 0.73)
    elseif key == "pump" then
        Spin(piece("left"), x_axis, 1.6)
        Spin(piece("right"), x_axis, -1.6)
        Spin(piece("valve"), z_axis, 0.36)
    elseif key == "assessor" then
        Spin(piece("wheel"), x_axis, 0.5)
        Spin(piece("winchl"), x_axis, 1.4)
        Spin(piece("winchr"), x_axis, -1.4)
    elseif key == "clerk" then
        Spin(piece("rolll"), x_axis, 1.8)
        Spin(piece("rollr"), x_axis, -1.8)
    elseif key == "kite" then
        Spin(piece("propl"), y_axis, 24)
        Spin(piece("propr"), y_axis, -24)
    elseif key == "fare" then
        Spin(piece("counter"), x_axis, 0.66)
    elseif key == "sister" then
        Spin(piece("tines"), y_axis, 0.68)
    end
    if key == "assessor" or key == "lift" or key == "well" or key == "school"
        or key == "vault" or key == "hall" or key == "switch" then
        StartThread(stages)
    end
end

if key == "assessor" then
    local turret, pitch, flare = piece("turret"), piece("pitch"), piece("flare")
    function script.AimFromWeapon1() return pitch end
    function script.QueryWeapon1() return flare end
    function script.AimWeapon1(heading, elevation)
        Signal(SIG_AIM)
        SetSignalMask(SIG_AIM)
        Turn(turret, y_axis, heading, 1.65)
        Turn(pitch, x_axis, -elevation, 1)
        WaitForTurn(turret, y_axis)
        WaitForTurn(pitch, x_axis)
        return true
    end
end

function script.Killed()
    Explode(base, SFX.SHATTER)
    return 0
end
