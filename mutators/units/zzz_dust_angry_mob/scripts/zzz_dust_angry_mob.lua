function script.Create() end

local left,right=piece("left"),piece("right")
local function Walk()
    SetSignalMask(4)
    local step=0.55
    while true do
        Turn(left,x_axis,step,6)
        Turn(right,x_axis,-step,6)
        Sleep(190)
        step=-step
    end
end
function script.StartMoving()
    Signal(4)
    StartThread(Walk)
end
function script.StopMoving()
    Signal(4)
    Turn(left,x_axis,0,6)
    Turn(right,x_axis,0,6)
end

local turret,barrel,flare=piece("turret"),piece("barrel"),piece("flare")
function script.AimFromWeapon1() return turret end
function script.QueryWeapon1() return flare end
function script.AimWeapon1(heading,pitch)
    Signal(2)
    SetSignalMask(2)
    Turn(turret,y_axis,heading,5)
    Turn(barrel,x_axis,-pitch,4)
    WaitForTurn(turret,y_axis)
    WaitForTurn(barrel,x_axis)
    return true
end
function script.Killed() return 0 end
