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
function script.Killed() return 0 end
