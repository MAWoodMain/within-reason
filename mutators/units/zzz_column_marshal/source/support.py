"""Recovery trucks, field signals and amphibious engineers for Dust Column."""
from column import *


def truck_chassis(long):
    body = lib.PieceMesh("base")
    paint = rust if long else sand
    axles = [-14, -4, 12] if long else [-10, 10]
    length, half = (19, 9) if long else (15, 8)
    wheels(body, False, axles, half, 4.3, paint)
    shell(body, iron, [(3, half-2, -length, length), (6, half, -length, length)])
    shell(body, paint, [(5, half, -length, length), (8.5, half-0.4, -length, length-1)])
    cab(body, paint, length, half, False, False)
    box(body, team, 0, 17.94, length-9, 5, .3, 9)
    box(body, iron, 0, 7, length, 10, 4, 1.3)
    box(body, steel, 0, 4, length, half*2+3, 1.4, 2)
    box(body, iron, 0, 5, -length, 2*half, 1.1, 2)
    for x in range(-4, 5, 2):
        box(body, steel, x, 7, length+.7, .75, 3.5, .55)
    for s in sides:
        x = half*s
        for z in axles:
            box(body, paint, x, 9.3, z, 5.2, 1.4, 9.8, .85)
        box(body, red, x*.8, 6, -length, 2, 1.5, .7)
        box(body, lamp, x*.8, 7.2, length, 3, 2, .78)
        box(body, khaki, x*.8, 11, -length+5, 4.6, 4.4, 10)
        for z in [-length+1, -length+8]:
            box(body, iron, x*.8, 11, z, 4.9, 4.7, .5)
        box(body, team, x*1.06, 11, -length+5, .6, 2.2, 9)
    return body


def salvage():
    b = truck_chassis(True)
    # Tow cable, two beacon lights and a rotating recovery crane.
    rod(b, tread, (-5, 11, -17), (5, 11, -17), 2.6)
    for s in sides:
        rod(b, steel, (4*s, 11, -17), (5*s, 11, -17), 3)
        rod(b, lamp, (5*s, 18, 7), (5*s, 19.8, 7), 1.1)
        rod(b, iron, (10*s, 8, 2), (10*s, 18, 2), .8)
    rod(b, iron, (0, 8, -7), (0, 13, -7), 5)
    arm = child(b, "arm", 0, 13, -7)
    box(arm, sand, 0, 1, 0, 8, 5, 8, .8)
    for s in sides:
        x = 3*s
        rod(arm, tan, (x, 1, -2), (x*.56, 16, -4), 1.6, .78)
        rod(arm, steel, (x, 1, 3), (x*.56, 14, -4), .61)
        rod(arm, iron, (x, 1, 3), (x*.71, 9, -1.3), .92)
    rod(arm, iron, (-3, 16, -4), (3, 16, -4), 1.9)
    jib = child(arm, "jib", 0, 16, -4)
    box(jib, rust, 0, 0, -6, 4, 3.8, 14)
    for z in (-3, -6, -9):
        box(jib, team, 0, 0, z, 4.17, 4, 1.5)
    rod(jib, steel, (0, 0, -13), (0, 0, -17), 1.25)
    grapple = child(jib, "grapple", 0, 0, -17)
    rod(grapple, iron, (0, 0, 0), (0, -6, 0), .65)
    rod(grapple, tan, (0, -6, 0), (0, -8, 0), 1.7, 1.75)
    rod(grapple, lamp, (0, -8, 0), (0, -8.8, 0), 1.8)
    for s in sides:
        finger = child(grapple, "left" if s < 0 else "right", s*2, -7, 0)
        rod(finger, iron, (0, 0, 0), (2*s, -4, 0), 1, .86)
        rod(finger, steel, (2*s, -4, 0), (-.5*s, -6.5, 0), 1, .18)
    child(grapple, "nano", 0, -9, 0)
    return b


def relay():
    b = truck_chassis(False)
    rod(b, iron, (0, 8, -7), (0, 17, -7), 2.3, .7)
    for s in sides:
        rod(b, team, (4*s, 10, -10), (0, 18, -7), .72)
        rod(b, iron, (4*s, 10, -3), (0, 18, -7), .72)
    radar = child(b, "radar", 0, 18, -7)
    rod(radar, iron, (0, 0, 0), (0, 8, -3), 1.4)
    # Wire-fed dish pitched up to clear the cab.
    def dish(r, a):
        x, y, z = r*cos(a), r*sin(a)*.78, .026*r*r - 3
        return x, 9+.86*y+.51*z, .86*z-.51*y
    for i in range(16):
        a, e = i*pi/8, (i+1)*pi/8
        for radius in (5.5, 11):
            pts = [dish(radius-5.5, a), dish(radius-5.5, e), dish(radius, e), dish(radius, a)]
            for sign, color in [(1, team if i%4==1 else cream), (-1, sand)]:
                panel(radar, color, pts, (0, .51*sign, .86*sign))
        rod(radar, iron, dish(11, a), dish(11, e), .33, n=5)
        rod(radar, iron, dish(0, a), dish(11, a), .25, n=5)
        if i % 4 == 0:
            rod(radar, steel, dish(11, a), (0, 13, 7), .28)
    rod(radar, rust, (0, 12, 5), (0, 13, 7), 1.3, .75)
    return b


def crawler(amphibious):
    body = lib.PieceMesh("base")
    paint = sand if amphibious else olive
    wheels(body, True, [-12, -6, 0, 6, 12], 11, 2.9, paint)
    shell(body, iron, [(2, 8,-15,14), (7, 11,-17,17)])
    shell(body, paint, [(7, 13,-17,17), (10, 12,-17,16), (13, 10,-16,12)])
    for s in sides:
        box(body, camo, 11*s, 8.3, 0, 6, 1.6, 33)
        box(body, team, 11*s, 9.6, 0, 6, 1.15, 30)
        for z in range(-12, 16, 6):
            box(body, paint, 12*s, 11.6, z, 4, 2.9, 5.7, .77)
        box(body, iron, 8*s, 10, 15, 4, 2.5, 3)
        box(body, lamp, 8*s, 10, 16.61, 2.5, 1.5, .4)
        box(body, red, 8*s, 9, -17, 3, 2, .75)
        for j in range(5):
            box(body, black, 4*s, 8+1.14*j, -17, 7, .43, 1)
        rod(body, iron, (8*s, 12, -14), (8*s, 17, -14), 1.25)
        rod(body, black, (8*s, 17, -14), (8*s, 17.4, -14), .9)
    return body


def jammer():
    b = crawler(False)
    shell(b, olive, [(12, 9, -13, 13), (17, 7, -12, 8)])
    shell(b, glass, [(14, 7, 9, 13), (16, 6, 8, 11)])
    # Splayed directional signal towers and a horizontal spinning induction loop.
    for s in sides:
        x = 6*s
        rod(b, iron, (x, 14, -6), (x*2, 27, -12), 2, .55)
        rod(b, team, (x*2, 27, -12), (x*2.3, 31, -14), 1.07)
        rod(b, iron, (x*2.3, 31, -14), (x*2.58, 35, -16), .99, .25)
        for h in range(3):
            y = 17+h*2.8
            box(b, steel, s*(6+(y-14)*.46), y, -6-(y-14)*.46, 2.4, .56, 10-1.2*h)
        for i in range(3):
            box(b, tan, 8*s, 14.5, -1+3*i, 3, 3.3, 2.3, .85)
    rod(b, iron, (0, 17, 2), (0, 22, 2), 4.5, .48)
    radio = child(b, "radar", 0, 22, 2)
    rod(radio, lamp, (0, 0, 0), (0, 6, 0), 1.5)
    for i in (0, 1, 2):
        y = 1+2*i
        radius = 7+2*i
        radio.add_ring(16, radius, 1.3, 1.3, (0, y, 0), uv(brass), uv(iron))
    for i in range(4):
        a = i*pi/2
        rod(radio, steel, (0, 0, 0), (11*sin(a), 5, 11*cos(a)), .8)
        box(radio, team, 11*sin(a), 5, 11*cos(a), 2, 3, 2)
    return b


def bridge():
    b = crawler(True)
    # Twin pressurized tanks, sealed canopy and a bucket blade.
    for s in sides:
        x = s*11.5
        rod(b, rust, (x, 15, -16), (x, 15, 15), 3, n=12)
        for z in (-13, -2, 10):
            rod(b, team, (x, 15, z), (x, 15, z+2.7), 3.2, n=12)
        for z in (-16, 15):
            oval(b, tan, x, 15, z, 3, 3, 3)
        rod(b, iron, (x, 9, 6), (x, 5, 20), 1.4)
    blade = child(b, "blade", 0, 6, 20)
    box(blade, steel, 0, 0, 0, 29, 6, 2)
    for x in range(-12, 14, 4):
        box(blade, brass, x, -2.5, 1.2, 2.25, 4, 2.1, .74)
    oval(b, glass, 0, 13, -10, 7, 6.5, 7, 12)
    for s in sides:
        rod(b, steel, (s*4, 14,-16), (s*3, 19,-10), .56)
        rod(b, steel, (s*3, 19,-10), (s*4, 14,-4), .56)
    rod(b, iron, (0, 12, 4), (0, 17, 4), 5, .69)
    arm = child(b, "arm", 0, 17, 4)
    for s in sides:
        x = 3*s
        rod(arm, tan, (x, 0, 3), (x*.6, 10, 5), 1.6, .72)
        rod(arm, steel, (x, 0, -2), (x*.6, 10, 5), .64)
    rod(arm, iron, (-3, 10, 5), (3, 10, 5), 1.92)
    jib = child(arm, "jib", 0, 10, 5)
    rod(jib, olive, (0, 0, 0), (0, -5, 14), 2.3, .8)
    rod(jib, team, (0, -2, 5.6), (0, -3, 8.4), 2.2, .9)
    rod(jib, brass, (0, -5, 14), (0, -6, 16.8), 1.9, .6)
    child(jib, "nano", 0, -6, 16.8)
    for s in sides:
        rod(jib, iron, (s*2.3, 0, 0), (s*2.3, -5, 14), .45)
        rod(jib, lamp, (s*2.3, -5, 14), (s*2.3, -6, 16.8), .79)
    return b


if __name__ == "__main__":
    export("zzz_column_support_salvager", salvage(), 24, 31)
    export("zzz_column_support_relay", relay(), 21, 35)
    export("zzz_column_support_scrambler", jammer(), 22, 35, 2)
    export("zzz_column_support_bridge", bridge(), 24, 29, 2)
    sheet("support")
