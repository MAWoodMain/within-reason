-- Shared pressure hull rig. Pieces identify fitted modules. The shoreline
-- gadget supplies mode changes to avoid a polling thread on every unit.
local def = UnitDefs[unitDefID]
local kind = def.name:match("^zzz_pelagic_(.+)$")
local p = Spring.GetUnitPieceMap(unitID)
local nano = p.nano or (kind == "nano" and p.flare)
local wet, deployed, moving = false, false, false
local WALK, AIM, RECOIL, SONAR = 1, 2, 4, 8

-- Left and right legs alternate along the hull. The two tripods never
-- lift together. Each hip drives the stride and the knee clears the ground.
local legs = {}
for i = 1, 8 do
    local hip = p["leg" .. i]
    if not hip then break end
    local side = i % 2 == 1 and -1 or 1
    legs[i] = {
        hip = hip, knee = p["knee" .. i], side = side,
        tripod = (i - 1) % 4 < 2 and side or -side,
    }
end

local function stance(swing, lift)
    local braced = kind == "barnacle" and deployed
    local folded = kind == "dreadnought" and wet
    for _, leg in ipairs(legs) do
        local bend = math.max(0, lift * leg.tripod)
        local hip = folded and 0.33 or braced and -0.18 or 0.21 * bend
        local knee = folded and 1.12 or braced and 0.45 or 0.22 * bend
        Turn(leg.hip, y_axis, leg.side * leg.tripod * swing, 6)
        Turn(leg.hip, z_axis, leg.side * hip, 3)
        Turn(leg.knee, z_axis, leg.side * knee, 4)
    end
    if p.body then
        Move(p.body, y_axis, braced and -1.4 or 0.65 * math.abs(lift), 8)
        Turn(p.body, z_axis, 0.026 * swing, 0.65)
    end
end

local function walk()
    SetSignalMask(WALK)
    local phase = 0
    local stride = math.max(18, def.xsize * 6)
    while true do
        local vx, _, vz = Spring.GetUnitVelocity(unitID)
        local dx, _, dz = Spring.GetUnitDirection(unitID)
        local speed = vx * dx + vz * dz
        phase = phase + math.max(-1, math.min(1, 4 * math.pi * speed / stride))
        local stroke = wet and 0.55 or 1
        stance(0.42 * math.sin(phase) * stroke, math.cos(phase) * stroke)
        Sleep(66)
    end
end

local function gait()
    if #legs == 0 then return end
    Signal(WALK)
    stance(0, 0)
    if moving and not deployed and not (kind == "dreadnought" and wet) then
        StartThread(walk)
    end
end

function script.StartMoving()
    moving = true
    gait()
    if kind == "angler" then Spin(p.rotor, z_axis, 16, 25) end
end

function script.StopMoving()
    moving = false
    gait()
    if kind == "angler" then StopSpin(p.rotor, z_axis, 12) end
end

function PelagicTransform(submerged, anchored)
    wet, deployed = submerged, anchored
    if kind == "dreadnought" then
        -- Sink the keel to the waterline as all six legs fold outward.
        Move(p.base, y_axis, wet and -12 or 0, 23)
    end
    if p.fin1 then
        local spread = wet and (kind == "mudskipper" and 0.75 or 0.4) or 0
        Turn(p.fin1, z_axis, spread, 1.6)
        Turn(p.fin2, z_axis, -spread, 1.6)
    end
    if p.crane1 then
        -- Swivel the two booms inward for short, submerged welding arcs.
        Turn(p.crane1, y_axis, wet and 0.32 or 0, 1)
        Turn(p.crane2, y_axis, wet and -0.32 or 0, 1)
    end
    if p.rotor and kind ~= "angler" then
        local axis = kind == "wind" and z_axis or y_axis
        local speed = ({wind = 2.5, tidal = 1.8, radar = 2.2, solar = 0.18})[kind] or 0.8
        Spin(p.rotor, axis, wet and speed * 0.7 or speed, 1)
    end
    gait()
end

function script.Create()
    if nano then Spring.SetUnitNanoPieces(unitID, {nano, p.nano2}) end
    if kind == "abyssal" then Turn(p.barrel, x_axis, -0.45) end
    PelagicTransform(Spring.GetUnitRulesParam(unitID, "pelagic_wet") == 1,
                     Spring.GetUnitRulesParam(unitID, "pelagic_deployed") == 1)
end

if nano then
    function script.QueryNanoPiece() return nano end
end

if p.pad and kind ~= "shelf" then
    function script.QueryBuildInfo() return p.pad end

    local function yard(open)
        local active = open and 1 or 0
        if p.crane1 then
            Move(p.crane1, y_axis, 5 * active, 9)
            Move(p.crane2, y_axis, 5 * active, 9)
        end
        Spring.UnitScript.SetUnitValue(COB.YARD_OPEN, active)
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, active)
    end

    function script.Activate() yard(true) end
    function script.Deactivate() yard(false) end
elseif kind == "shelf" then
    -- A mobile factory is a builder. Recoil sends it construction orders
    -- in open water instead of operating a static factory's yard.
    function script.StartBuilding()
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
        Spin(p.rotor, y_axis, 2.4, 1.8)
        return true
    end

    function script.StopBuilding()
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
        Spin(p.rotor, y_axis, 0.56, 1.8)
    end
elseif nano then
    local function point(heading, pitch, building)
        if p.arm1 then
            -- Harbourmaster's manipulators converge on the job without
            -- ever borrowing the gun turret from the weapons controller.
            local toe = building and 0.14 or -0.16
            Turn(p.arm1, y_axis, heading + toe, 3.8)
            Turn(p.arm2, y_axis, heading - toe, 3.8)
            Turn(p.arm1, x_axis, -pitch, 2.8)
            Turn(p.arm2, x_axis, -pitch, 2.8)
        else
            Turn(p.turret, y_axis, heading, 4.2)
            Turn(p.barrel, x_axis, -pitch, 3)
        end
    end

    function script.StartBuilding(heading, pitch)
        point(heading or 0, pitch or 0, true)
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
        return true
    end

    function script.StopBuilding()
        Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
        point(0, 0.12, false)
    end
end

-- In dual mounts slot one is dry and slot two wet. Slot three is the
-- Harbourmaster's manual disintegrator and takes priority on the gimbal.
local dual = #def.weapons >= 2
local manual, elevation = false, 0
local traverse = ({
    dreadnought = 1.65, abyssal = 0.8, hammerhead = 2.7,
    sandcrab = 7, aa = 8, skiff = 8, shelf = 6,
})[kind] or 4.5
local rest = kind == "abyssal" and -0.45 or 0

local function blocked(num, targetID)
    if kind == "barnacle" and not deployed then return true end
    -- A surface-running Mudskipper can still shoot dry and hovering targets.
    if p.tube and wet then
        if not targetID then return false end
        return (num == 1) ~= GG.PelagicDeckTarget(targetID)
    end
    if dual and num < 3 and (num == 2) ~= wet then return true end
    return manual and num ~= 3
end

if dual then script.BlockShot = blocked end

function script.AimFromWeapon(num)
    if p.tube and num == 2 then return p.tube end
    return p.turret or p.flare
end

function script.QueryWeapon(num)
    if p.tube and num == 2 then return p.tube end
    return p.flare
end

local function restore()
    SetSignalMask(AIM)
    Sleep(900)
    manual = false
    Sleep(1600)
    Turn(p.turret, y_axis, 0, traverse * 0.6)
    Turn(p.barrel, x_axis, rest, 1.6)
end

function script.AimWeapon(num, heading, pitch)
    if blocked(num) then return false end
    if not p.turret or (p.tube and num == 2) then return true end -- fixed rails
    Signal(AIM)
    SetSignalMask(AIM)
    manual = num == 3
    Turn(p.turret, y_axis, heading, manual and 6 or traverse)
    Turn(p.barrel, x_axis, -pitch, traverse)
    WaitForTurn(p.turret, y_axis)
    WaitForTurn(p.barrel, x_axis)
    elevation = pitch
    StartThread(restore)
    return not blocked(num)
end

local function recoil(distance)
    SetSignalMask(RECOIL)
    -- Translation is in turret space. Match both axes to the elevation
    -- so the pressure ram slides along its bore even on steep mortar shots.
    local vertical = math.sin(elevation) * distance
    local horizontal = math.cos(elevation) * distance
    local dy, dz = math.max(0.01, math.abs(vertical)), math.max(0.01, math.abs(horizontal))
    Move(p.barrel, y_axis, -vertical, dy * 13)
    Move(p.barrel, z_axis, -horizontal, dz * 13)
    Sleep(100)
    local recovery = kind == "abyssal" and 0.5 or 4
    Move(p.barrel, y_axis, 0, dy * recovery)
    Move(p.barrel, z_axis, 0, dz * recovery)
end

local kick = ({
    sandcrab = 0.45, hammerhead = 2, dreadnought = 3.5,
    kraken = 2.5, abyssal = 8, cuttlefish = 1.7,
})[kind] or 0.85

local function revealWake()
    SetSignalMask(SONAR)
    Spring.SetUnitSonarStealth(unitID, false)
    Sleep(5000)
    Spring.SetUnitSonarStealth(unitID, true)
end

function script.Shot(num)
    if kind == "angler" then
        Signal(SONAR)
        StartThread(revealWake)
    end
    if num == 3 then manual = false end
    if not p.barrel or (p.tube and num == 2) then return end
    Signal(RECOIL)
    StartThread(recoil, num == 3 and 3 or kick)
end

local hasHeap = FeatureDefNames[def.name .. "_heap"] ~= nil

function script.Killed(recentDamage, maxHealth)
    if p.turret then Explode(p.turret, SFX.FALL + SFX.FIRE) end
    if p.rotor then Explode(p.rotor, SFX.FALL + SFX.SMOKE) end
    if p.leg1 then
        Explode(p.leg1, SFX.FALL + SFX.SMOKE)
        Explode(p.leg4, SFX.FALL)
    end
    if not (def.wreckName and def.wreckName ~= "") then return 0 end
    if hasHeap and recentDamage and maxHealth and recentDamage > maxHealth * 0.5 then return 2 end
    return 1
end
