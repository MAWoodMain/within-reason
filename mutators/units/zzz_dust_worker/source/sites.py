"""Worker-buildable field defences, also usable standalone from stock constructors."""

from models import (
    child,
    rod,
    box,
    oval,
    shell,
    head,
    antenna,
    steel,
    iron,
    team,
    sand,
    olive,
    brass,
    khaki,
    cream,
    wood,
    black,
    rust,
    red,
    tan,
    glass,
    wrap,
    fatigue,
)
from math import sin, cos, pi


def bags(base, radius, count, levels):
    for j in range(levels):
        for i in range(count):
            a = 2 * pi * (i + j * 0.5) / count
            if abs(a - pi) < 0.22:
                continue
            oval(
                base,
                khaki if (i + 2 * j) % 5 else tan,
                radius * sin(a),
                1.4 + j * 2.13,
                radius * cos(a),
                3.23,
                1.56,
                3.16,
                6,
            )


def hut(p, x, y, z, w, h, d):
    box(p, sand, x, y + h / 2, z, w, h, d, 0.95)
    box(p, cream, x, y + h, z, w + 1.2, 1.35, d + 1.2)
    box(p, team, x, y + h - 1.61, z, w, 0.98, d)
    box(p, wood, x, y + 3.47, z + d * 0.5, 4.04, 6.92, 0.61)
    rod(
        p,
        wood,
        (x, y + 6.83, z + d * 0.5 - 0.41),
        (x, y + 6.83, z + d * 0.5 + 0.33),
        2.04,
    )
    for s in (-1, 1):
        box(p, glass, x + w * 0.32 * s, y + 6, z + d * 0.5, 2.81, 3.11, 0.59)
        box(p, wood, x + w * 0.32 * s, y + 7.66, z + d * 0.5, 3.32, 0.61, 1.22)
        for j in (-1, 0, 1):
            box(
                p,
                black,
                x + w * 0.49 * s,
                y + h * 0.52,
                z + d * 0.28 * j,
                0.62,
                3,
                1.82,
            )
        box(p, tan, x + s * (w * 0.5 - 1.15), y + h + 1.45, z, 1.48, 2.8, d)
    oval(p, tan, x, y + h + 0.72, z, w * 0.33, 3.68, d * 0.38)
    rod(p, brass, (x, y + h + 3, z), (x, y + h + 6, z), 0.46, 0.25)


def stinger(b):
    rod(b, iron, (0, 0, 0), (0, 2, 0), 27, 1, 16)
    rod(b, sand, (0, 1.92, 0), (0, 3, 0), 26.6, 1, 16)
    bags(b, 26, 31, 3)
    hut(b, 0, 3, -13, 19, 11, 12)
    antenna(b, -8, 14, -17)
    for i, (x, z) in enumerate([(-15, 3), (0, 15), (15, 3)]):
        rod(b, wood, (x, 3, z), (x, 6, z), 6.52, 1, 10)
        rod(b, steel, (x, 6, z), (x, 6.54, z), 6.15, 1, 10)
        t = child(b, "gunner%d" % i, x, 6.5, z)
        for s in (-1, 1):
            rod(t, khaki, (s, 0, 1.26), (0.83 * s, 4, 0), 1.11)
            box(t, wood, s, 0.6, 1.26, 2, 1.35, 2.8)
        p = child(t, "coat%d" % i, 0, 4, 0)
        box(p, olive, 0, 2, 0, 4.5, 5.22, 3)
        head(p, [0, 1, 2][i])
        g = child(t, "tube%d" % i, 1.76, 8.9, 0)
        for s in (-1, 1):
            rod(g, khaki, (s * 1.92 - 1.76, -2, 0), (0, -0.75, 2 + s * 1.5), 0.8)
        rod(g, iron, (0, 0, -7), (0, 0, 8), 1.46)
        rod(g, olive, (0, 0, -5), (0, 0, 6), 1.63)
        rod(g, black, (0, 0, 7.99), (0, 0, 8.1), 1.29)
        rod(g, team, (0, 0, 3), (0, 0, 4.2), 1.71)
        child(g, "port%d" % i, 0, 0, 8.2)
        for a in (-1, 1):
            box(b, olive, x + a * 3, 5, z - 6, 5, 4, 3)
            box(b, wood, x + a * 3, 5, z - 6, 1, 4.4, 3.5)


def storm(b):
    shell(b, iron, [(0, 47, -47, 47), (4, 46, -46, 46)], 0.13)
    shell(b, sand, [(4, 45, -45, 45), (6, 43, -43, 43)], 0.14)
    for side in (-1, 1):
        x = 40 * side
        for z in range(-28, 34, 12):
            box(b, khaki, x, 8, z, 6, 6, 11.8, 0.86)
            box(b, cream, x, 11, z, 5.95, 1, 12)
            box(b, team, x, 9, z, 6, 1.17, 12)
        for z in (-36, 36):
            box(b, sand, x, 9, z, 9, 16, 9, 0.76)
            box(b, cream, x, 17, z, 9.6, 1, 9.6)
            box(b, team, x, 15, z, 8.3, 2, 8.3)
            rod(b, red, (x, 17, z), (x, 19, z), 1.6, 0.7)
        hut(b, side * 22, 6, -34, 21, 14, 14)
        for z in (3, 25):
            rod(b, iron, (side * 32, 6, z), (side * 32, 15, z), 3.15)
            rod(b, team, (side * 32, 11, z), (side * 32, 13, z), 3.26)
            rod(b, steel, (side * 32, 15, z), (side * 32, 17, z), 2.74, 0.65)
    antenna(b, -28, 20, -37)
    for i in range(9):
        x, z = (i % 3 - 1) * 19, (i // 3 - 1) * 19 + 6
        rod(b, iron, (x, 6, z), (x, 9, z), 8.91, 1, 12)
        rod(b, black, (x, 9, z), (x, 9.51, z), 7.36, 1, 12)
        for s in (-1, 1):
            box(b, steel, x + s * 6.21, 13, z, 1.41, 14, 2.11)
            box(b, brass, x + s * 6.21, 19, z, 2, 1.6, 3.5)
        m = child(b, "round%d" % i, x, 9.5, z)
        rod(m, olive, (0, 0, 0), (0, 5, 0), 4.55, 0.85, 10)
        rod(m, cream, (0, 5, 0), (0, 24, 0), 3.91, 1, 10)
        for y in (6, 18):
            rod(m, team, (0, y, 0), (0, y + 2, 0), 4, 1, 10)
        rod(m, rust, (0, 24, 0), (0, 34, 0), 3.9, 0.04, 10)
        box(m, olive, 0, 3, 0, 10, 6, 1)
        box(m, olive, 0, 3, 0, 1, 6, 11)
        child(b, "port%d" % i, x, 44, z)


crew = """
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
"""
salvo = """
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
"""


def site(k, uid, template):
    # Collision offsets are relative to the S3O midpoint. Keep the base on the ground.
    large = k == 15
    size = 6 if large else 4
    c, hp, sight = (9000, 5900, 620) if large else (390, 2000, 730)
    template.update(
        kind="building",
        category="defense",
        tags=["dust", "defense", "artillery" if large else "antiair"],
    )
    template["builders"] = {
        "commander": ["armcom", "corcom", "legcom"],
        "t1": ["armck", "corck", "legck", "armcv", "corcv", "legcv",
               "armca", "corca", "legca", "zzz_dust_worker"],
        "t2": ["armack", "corack", "legack", "armacv", "coracv", "legacv",
               "armaca", "coraca", "legaca", "zzz_dust_worker"],
    }
    tier = template["options"][1]
    tier.update(key="constructor_tier", label="Constructor tier")
    for item in tier["items"]:
        item["name"] = item["name"].replace("Factories", "Constructors")
    template["options"][0]["default"] = not large
    template["options"][1]["default"] = "t2" if large else "both"
    weapon = (
        """name="Storm barrage", weapontype="StarburstLauncher", model="corshiprocket.s3o",
        range=72000, burst=9, burstrate=0.37, reloadtime=120, sprayangle=160, accuracy=80,
        weaponvelocity=1600, weaponacceleration=120, weapontimer=5, flighttime=400,
        targetable=1, interceptedbyshieldtype=0, avoidfeature=false, collidefriendly=false,
        metalpershot=100, energypershot=12000, soundhit="nukearm",
        turnrate=14000, areaofeffect=620, edgeeffectiveness=0.18, avoidfriendly=false,
        explosiongenerator="custom:genericunitexplosion-huge-dirty", soundstart="rockhvy1",
        customparams={area_onhit_ceg="acid-area-150-repeat",area_onhit_damageceg="acid-damage-gen",
            area_onhit_time=10,area_onhit_range=180,area_onhit_damage=14,area_onhit_resistance="dust"},
        damage={default=1450,commanders=240,subs=0},"""
        if large
        else """name="Stinger", weapontype="MissileLauncher", model="cormissile.s3o",
        range=650, burst=3, burstrate=0.24, reloadtime=3.2, tracks=true, flighttime=4,
        weaponvelocity=760,startvelocity=220,weaponacceleration=255,turnrate=43000,
        tolerance=12000, areaofeffect=38,trajectoryheight=0.2, soundstart="rocklit1",
        explosiongenerator="custom:genericunitexplosion-small",
        damage={default=90,vtol=215,subs=0},"""
    )
    definition = f"""return {{
  {uid} = {{
    objectname="{uid}.s3o", script="{uid}.lua", buildpic="{uid}.png",
    metalcost={c}, energycost={c*14}, buildtime={c*20}, health={hp},
    footprintx={size}, footprintz={size}, yardmap="{' '.join(['o'*size]*size)}",
    maxslope=14, maxwaterdepth=0, sightdistance={sight}, firestate={0 if large else 2},
    collisionvolumetype="CylY", collisionvolumeoffsets="0 {-7 if large else -2} 0",
    collisionvolumescales="{'90 30 90' if large else '54 20 54'}",
    explodeas="mediumBuildingExplosionGeneric", selfdestructas="mediumBuildingExplosionGenericSelfd",
    customparams={{techlevel={2 if large else 1}, unitgroup="weapon",model_author="Dust Column"}},
    weapondefs={{
      main={{
        {weapon}
        turret=true, smoketrail=true, noselfdamage=true, cratermult=0,
      }},
    }},
    weapons={{{{def="MAIN", onlytargetcategory="{'SURFACE' if large else 'NOTSUB'}"}}}},
  }},
}}
"""
    return definition, salvo if large else crew
