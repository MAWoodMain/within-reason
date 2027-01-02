-- Both tracked and wheeled chassis animate their wheels from signed road speed.
local name = UnitDefs[unitDefID].name
local recovery = name == "zzz_column_support_salvager"
local bridge = name == "zzz_column_support_bridge"
local relay = name == "zzz_column_support_relay"
local truck = recovery or relay
local radius = truck and 4.3 or 2.9
local axles = recovery and 3 or relay and 2 or 5
local wheels = {}
local SIG_DRIVE, SIG_GRAB = 1, 2
for i = 0, axles - 1 do
    wheels[#wheels + 1] = piece("wheel" .. i .. "l")
    wheels[#wheels + 1] = piece("wheel" .. i .. "r")
end

local function drive()
    SetSignalMask(SIG_DRIVE)
    while true do
        local vx, _, vz = Spring.GetUnitVelocity(unitID)
        local dx, _, dz = Spring.GetUnitDirection(unitID)
        local spin = (vx * dx + vz * dz) * 30 / radius
        for _, wheel in ipairs(wheels) do Spin(wheel, x_axis, spin, 36) end
        Sleep(150)
    end
end

function script.StartMoving()
    Signal(SIG_DRIVE)
    StartThread(drive)
end

function script.StopMoving()
    Signal(SIG_DRIVE)
    for _, wheel in ipairs(wheels) do StopSpin(wheel, x_axis, 44) end
end

local equipment
if recovery or bridge then
    local arm, jib, nano = piece("arm"), piece("jib"), piece("nano")
    local blade = bridge and piece("blade")
    local grapple = recovery and piece("grapple")
    local left = recovery and piece("left")
    local right = recovery and piece("right")
    equipment = jib

    function script.Create()
        Spring.SetUnitNanoPieces(unitID, {nano})
    end

    function script.QueryNanoPiece() return nano end

    local function grab()
        SetSignalMask(SIG_GRAB)
        while true do
            Turn(left, z_axis, 0.17, 1.2)
            Turn(right, z_axis, -0.17, 1.2)
            Sleep(430)
            Turn(left, z_axis, -0.35, 1.2)
            Turn(right, z_axis, 0.35, 1.2)
            Sleep(590)
        end
    end

    function script.StartBuilding(heading, pitch)
        if recovery then
            -- Rear-facing tow hook. Counter-rotate the cable to stay vertical.
            Signal(SIG_GRAB)
            Turn(arm, y_axis, heading + math.pi, 3.7)
            Turn(jib, x_axis, 0.32, 1.4)
            Turn(grapple, x_axis, -0.32, 1.4)
            StartThread(grab)
        else
            Turn(arm, y_axis, heading, 3.9)
            Turn(jib, x_axis, math.max(-0.75, math.min(0, -pitch - 0.25)), 1.7)
            Move(blade, y_axis, -1.4, 4)
        end
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
        return true
    end

    function script.StopBuilding()
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
        Turn(arm, y_axis, 0, 3.2)
        Turn(jib, x_axis, 0, 1.4)
        if recovery then
            Signal(SIG_GRAB)
            Turn(grapple, x_axis, 0, 1.4)
            Turn(left, z_axis, 0, 1.2)
            Turn(right, z_axis, 0, 1.2)
        else
            Move(blade, y_axis, 0, 4)
        end
    end
else
    equipment = piece("radar")
    function script.Activate()
        Spin(equipment, y_axis, relay and 1.65 or 3.5, 4)
        return 1
    end
    function script.Deactivate()
        StopSpin(equipment, y_axis, 4)
        return 0
    end
    function script.Create() end
end

function script.Killed(recentDamage, maxHealth)
    Explode(equipment, SFX.FALL + SFX.FIRE)
    Explode(wheels[1], SFX.FALL)
    Explode(wheels[#wheels], SFX.FALL)
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
