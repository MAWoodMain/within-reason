
local nextGun, guns, tubes, ports = 1, {}, {}, {}
for i=0,2 do
    guns[i+1],tubes[i+1],ports[i+1] = piece("gunner"..i),piece("tube"..i),piece("port"..i)
end
function script.Create() end
function script.AimFromWeapon1() return guns[2] end
function script.QueryWeapon1() return ports[nextGun] end
function script.AimWeapon1(heading,pitch)
    Signal(2)
    SetSignalMask(2)
    for i=1,3 do
        Turn(guns[i],y_axis,heading,4)
        Turn(tubes[i],x_axis,-pitch,3)
    end
    WaitForTurn(guns[1],y_axis)
    WaitForTurn(tubes[1],x_axis)
    return true
end
local function Kick(tube)
    Move(tube,z_axis,-1,18)
    Sleep(95)
    Move(tube,z_axis,0,6)
end
function script.Shot1()
    StartThread(Kick,tubes[nextGun])
    nextGun=nextGun%3+1
end
function script.Killed(recentDamage, maxHealth)
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
