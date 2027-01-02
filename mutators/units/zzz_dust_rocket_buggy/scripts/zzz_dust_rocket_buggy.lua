local base = piece("base")
local turret, barrel, flare = piece("turret"), piece("barrel"), piece("flare")

local wheels, whip = {}, piece("whip")
for i=0,1 do
    wheels[#wheels+1] = piece("wheel"..i.."l")
    wheels[#wheels+1] = piece("wheel"..i.."r")
end
function script.Create() end
local function Drive()
    SetSignalMask(4)
    local side = 1
    while true do
        local _,_,_,speed = Spring.GetUnitVelocity(unitID)
        for _,wheel in ipairs(wheels) do
            Spin(wheel, x_axis, (speed or 0)*30/5.50, 48)
        end
        Turn(whip, x_axis, -0.23, 1.8)
        Turn(whip, z_axis, 0.14*side, 1.4)
        side = -side
        Sleep(195)
    end
end
function script.StartMoving()
    Signal(4)
    StartThread(Drive)
end
function script.StopMoving()
    Signal(4)
    for _,wheel in ipairs(wheels) do StopSpin(wheel,x_axis,66) end
    Turn(whip,x_axis,0,2)
    Turn(whip,z_axis,0,2)
end
local ports = { piece("muzzle0"), piece("muzzle1"), piece("muzzle2"), piece("muzzle3"), piece("muzzle4"), piece("muzzle5") }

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
    Turn(turret,y_axis,heading,3.5)
    Turn(barrel,x_axis,-math.max(0.19,pitch),3.1)
    WaitForTurn(turret,y_axis)
    WaitForTurn(barrel,x_axis)
    StartThread(ReturnToRest)
    return true
end
local function Kick()
    SetSignalMask(32)
    Move(barrel,z_axis,-0.53,42)
    Sleep(75)
    Move(barrel,z_axis,0,10)
end

local function Reload(round)
    Hide(round)
    Sleep(5640)
    Show(round)
end

function script.Shot1()
    Signal(32)
    StartThread(Kick)
    StartThread(Reload,piece("rocket"..(nextPort-1)))
    nextPort = nextPort % #ports + 1
end
function script.Killed(recentDamage, maxHealth)
    for i=1,#wheels,3 do Explode(wheels[i],SFX.FALL + SFX.SMOKE) end
    Explode(turret,SFX.FALL + SFX.FIRE)
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
