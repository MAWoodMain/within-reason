local base = piece("base")

local wheels, whip = {}, piece("whip")
for i=0,2 do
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
            Spin(wheel, x_axis, (speed or 0)*30/4.51, 48)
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
function script.Killed()
    for i=1,#wheels,3 do Explode(wheels[i],SFX.FALL + SFX.SMOKE) end
    return 0
end
