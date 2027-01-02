local base = piece("base")
local turret, barrel, flare = piece("turret"), piece("barrel"), piece("flare")

local walkers = {}
for j = 0, 0 do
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
        Sleep(122)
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
function script.Create() end

local function Dig()
    SetSignalMask(8)
    while true do
        Turn(barrel,x_axis,-0.83,2.9)
        Turn(walkers[1].body,x_axis,-0.12,0.9)
        Sleep(370)
        Turn(barrel,x_axis,0.12,5.8)
        Turn(walkers[1].body,x_axis,0.11,1.6)
        Sleep(430)
    end
end
function script.StartBuilding(heading,pitch)
    Signal(8)
    Turn(turret,y_axis,heading or 0,5)
    Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE,1)
    StartThread(Dig)
end
function script.StopBuilding()
    Signal(8)
    Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE,0)
    Turn(walkers[1].body,x_axis,0,2)
    Turn(barrel,x_axis,0,4)
    Turn(turret,y_axis,0,5)
end
function script.QueryNanoPiece() return flare end
function script.Killed(recentDamage, maxHealth)
    Explode(walkers[1].body,SFX.SHATTER)
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
