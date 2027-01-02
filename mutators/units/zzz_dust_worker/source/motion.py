"""Generate self-contained BAR Lua unit scripts without unused rig branches."""


def animate(k, speed, reload):
    foot = k < 6
    armed = k not in (0, 4, 12)
    lua = 'local base = piece("base")\n'
    if k != 12:
        lua += 'local turret, barrel, flare = piece("turret"), piece("barrel"), piece("flare")\n'
    if foot:
        count = 7 if k == 3 else 1
        lua += """
local walkers = {}
for j = 0, %d do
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
        phase = (phase + math.pi/4) %% (2*math.pi)
        Sleep(%d)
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
""" % (count - 1, max(48, round(4350 / speed)))
        if k == 4:
            lua = lua.replace(
                "Turn(w.arm, z_axis, -swing * 0.12, 3)",
                'Turn(w.arm,x_axis,-swing*0.67,10)\n    Turn(piece("offhand"),x_axis,swing*0.67,10)',
            )
        if k == 3:
            lua += """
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
"""
        else:
            lua += "function script.Create() end\n"
        if k == 0:
            lua += """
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
"""
    else:
        tracked = k in (7, 8, 9)
        count = 5 if tracked else {11: 4, 12: 3}.get(k, 2)
        radius = (2.94 if tracked else 5.42 if k == 13 else 4.51) * 1.22
        lua += """
local wheels, whip = {}, piece("whip")
for i=0,%d do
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
            Spin(wheel, x_axis, (speed or 0)*30/%.2f, 48)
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
""" % (count - 1, radius)
    if armed:
        ports = {7: 4, 10: 6}.get(k, 1)
        lua += (
            "local ports = { "
            + (
                ", ".join('piece("muzzle%d")' % i for i in range(ports))
                if ports > 1
                else "flare"
            )
            + " }\n"
        )
        lua += """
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
    Turn(turret,y_axis,heading,%s)
    Turn(barrel,x_axis,%s,3.1)
    WaitForTurn(turret,y_axis)
    WaitForTurn(barrel,x_axis)
    StartThread(ReturnToRest)
    return true
end
local function Kick()
    SetSignalMask(32)
    Move(barrel,z_axis,-%.2f,42)
    Sleep(75)
    Move(barrel,z_axis,0,10)
end
""" % (
            "6" if foot else "3.5",
            (
                "-math.max(0.56,pitch)"
                if k == 11
                else "-math.max(0.19,pitch)" if k == 10 else "-pitch"
            ),
            {8: 1.88, 9: 2.53, 3: 0.22}.get(k, 0.53),
        )
        if k in (10, 11):
            lua += """
local function Reload(round)
    Hide(round)
    Sleep(%d)
    Show(round)
end
""" % int(reload * 940)
        lua += """
function script.Shot1()
    Signal(32)
    StartThread(Kick)
"""
        if k == 11:
            lua += '    StartThread(Reload,piece("rocket"))\n'
        if k == 10:
            lua += '    StartThread(Reload,piece("rocket"..(nextPort-1)))\n'
        lua += "    nextPort = nextPort % #ports + 1\nend\n"
    kamikaze = k in (4, 12)
    lua += "function script.Killed()\n" if kamikaze else "function script.Killed(recentDamage, maxHealth)\n"
    if not foot:
        lua += "    for i=1,#wheels,3 do Explode(wheels[i],SFX.FALL + SFX.SMOKE) end\n"
        if armed:
            lua += "    Explode(turret,SFX.FALL + SFX.FIRE)\n"
    else:
        lua += "    Explode(walkers[1].body,SFX.SHATTER)\n"
    if kamikaze:
        return lua + "    return 0\nend\n"
    return lua + "    return recentDamage and maxHealth and recentDamage > maxHealth * 0.5 and 2 or 1\nend\n"
