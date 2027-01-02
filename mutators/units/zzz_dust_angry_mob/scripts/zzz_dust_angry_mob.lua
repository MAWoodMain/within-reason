local base = piece("base")
local turret, barrel, flare = piece("turret"), piece("barrel"), piece("flare")

local walkers = {}
for j = 0, 6 do
    walkers[j+1] = {
        body = piece("body"..j),
        arm = j == 0 and barrel or piece("arm"..j),
        left = piece("thigh"..j.."l"), right = piece("thigh"..j.."r"),
        shinL = piece("knee"..j.."l"), shinR = piece("knee"..j.."r"),
    }
end
local function stride(w, phase, walking)
    local swing = walking and math.sin(phase) or 0
    local lift = walking and math.cos(phase) or 0
    Turn(w.left, x_axis, swing * 0.61, 9)
    Turn(w.right, x_axis, -swing * 0.61, 9)
    Turn(w.shinL, x_axis, math.max(0, lift) * 0.89, 13)
    Turn(w.shinR, x_axis, math.max(0, -lift) * 0.89, 13)
    Move(w.body, y_axis, -0.61 * math.abs(swing), 9)
    Turn(w.body, z_axis, swing * 0.068, 2)
    Turn(w.body, y_axis, swing * 0.14, 3)
    Turn(w.arm, z_axis, -swing * 0.12, 3)
end
local function Walk()
    SetSignalMask(4)
    local phase = 0
    while true do
        for i,w in ipairs(walkers) do
            stride(w, phase + i*2.3, true)
        end
        phase = (phase + math.pi/4) % (2*math.pi)
        Sleep(100)
    end
end
function script.StartMoving()
    Signal(4)
    StartThread(Walk)
end
function script.StopMoving()
    Signal(4)
    for _,w in ipairs(walkers) do stride(w,0,false) end
end

local function Rally()
    local side = 1
    while true do
        Turn(piece("banner"), y_axis, side*0.52, 1.9)
        for i=2,#walkers do
            Turn(walkers[i].arm, x_axis, 0.2+side*0.43*(-1)^i, 3)
        end
        side = -side
        Sleep(480)
    end
end
function script.Create() StartThread(Rally) end
local ports = { flare }

local nextPort = 1
local function ReturnToRest()
    SetSignalMask(16)
    Sleep(2200)
    Turn(turret,y_axis,0,2.3)
    Turn(barrel,x_axis,0,1.9)
end
function script.AimFromWeapon1() return turret end
function script.QueryWeapon1() return ports[nextPort] end
function script.AimWeapon1(heading,pitch)
    Signal(2)
    Signal(16)
    SetSignalMask(2)
    Turn(turret,y_axis,heading,6)
    Turn(barrel,x_axis,-pitch,3.1)
    WaitForTurn(turret,y_axis)
    WaitForTurn(barrel,x_axis)
    StartThread(ReturnToRest)
    return true
end
local function Kick()
    SetSignalMask(32)
    Move(barrel,z_axis,-0.22,42)
    Sleep(75)
    Move(barrel,z_axis,0,10)
end

function script.Shot1()
    Signal(32)
    StartThread(Kick)
    nextPort = nextPort % #ports + 1
end
function script.Killed(recentDamage, maxHealth)
    Explode(walkers[1].body,SFX.SHATTER)
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
