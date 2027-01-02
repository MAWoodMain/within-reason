
local index, rack, ports = 1, {}, {}
for i=0,8 do rack[i+1],ports[i+1] = piece("round"..i),piece("port"..i) end
function script.Create() end
function script.AimFromWeapon1() return piece("base") end
function script.QueryWeapon1() return ports[index] end
function script.AimWeapon1() return true end
local function Reload(missile)
    Hide(missile)
    Sleep(116000)
    Show(missile)
end
function script.Shot1()
    StartThread(Reload,rack[index])
    index=index%9+1
end
function script.Killed(recentDamage, maxHealth)
    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1
end
