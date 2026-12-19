function script.Create() end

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
