"""The civilian fleet of Mercy Basin. +Z forward, Y up, dimensions in elmos."""

from math import cos, pi, sin
from votive import (
    black,
    box,
    brass,
    child,
    cream,
    fatigue,
    glass,
    hair,
    iron,
    lamp,
    lib,
    olive,
    oval,
    panel,
    rod,
    rust,
    sand,
    shell,
    sides,
    skin,
    steel,
    tan,
    team,
    wood,
)
from regalia import bell, seal, fork
from command import lower_body, breastplate
from armor import pressure_stack, road_wheels


def plate(piece, slot, x, y, z, side):
    panel(
        piece,
        slot,
        [(x + a * side / 2, y + b * side / 2, z) for a, b in [(-1, -1), (1, -1), (1, 1), (-1, 1)]],
        (0, 0, 1),
    )


def suit():
    # Senn's heavy training rig predates the Deacon's shoulder crane.
    p = lib.PieceMesh("base")
    lower_body(p, False)
    body = child(p, "torso", 0, 17, 0)
    breastplate(body, False)
    for s, name in zip(sides, "lr"):
        arm = child(body, name + "arm", s * 12, 10, 0)
        rod(arm, iron, (0, 0, 0), (s * 0.7, -10, 0), 2.42)
        rod(arm, brass, (0, -5, 0), (0, -7, 0), 3.05)
        rod(arm, cream, (0, -9, 0), (s * 1.1, -12, 5), 3.75, 0.85)
        rod(arm, rust, (s * 1.1, -12, 5), (s * 1.1, -12.6, 6), 3.65, 0.85)
        # The outer edge of the instruction glove is crushed by a valve.
        for j in range(4):
            box(arm, tan, 1.25 * j - 1.85 + s, -12, 7, 1.14, 3.5, 4 - 1.2 * (j == 0 and s < 0), 0.83)
        if s > 0:
            rod(arm, steel, (1, -19, 7), (1, 3, 7), 1.25, n=6)
            rod(arm, brass, (1, -18, 7), (1, -16, 7), 1.62)
            rod(arm, steel, (1, 1, 7), (1, 4, 7), 1.35, 2.6, 6)
            for k in sides:
                rod(arm, steel, (1 + 2.63 * k, 3.3, 7), (1 + 3 * k, 8, 7), 1.23, 0.76, 6)
    box(body, iron, -11.9, 10.7, 6.18, 7, 6, 0.75)
    plate(body, wood, -11.9, 10.7, 6.59, 5.8)
    return p.scale_uniform(0.76)


def lift():
    p = lib.PieceMesh("base")
    shell(p, olive, [(0, 40, -33, 33), (4, 40, -33, 33), (7, 38, -33, 33)], 0.12)
    shell(p, brass, [(6, 39, -33, 33), (7.5, 39, -33, 33)], 0.12)
    deck = child(p, "deck", 0, 7.4, 0)
    box(deck, iron, 0, 1, 0, 42, 2, 66)
    for j in range(-6, 7):
        box(deck, steel, 0, 2, j * 5, 40, 0.64, 4.8)
    for j in range(-5, 6):
        rod(p, tan, (j * 3.7 - 1.5, 0.5, 33.12), (j * 3.7 + 1, 5.4, 33.12), 1.05, n=4)
    for s, name in zip(sides, "lr"):
        for k in [11, 20]:
            box(deck, brass if k == 20 else iron, k * s, 2.65, 0, 1.45, 1, 66)
        for j in range(3):
            rod(deck, tan, (s * 0.4, 2.64, 18 + 3 * j), (s * 4, 2.64, 20 + 3 * j), 0.76, n=4)
        for j in range(-3, 4):
            rod(deck, brass, (s * 20, 2, 10 * j), (s * 20, 8, 10 * j), 0.42, n=5)
        rod(deck, brass, (s * 20, 8, -30), (s * 20, 8, 30), 0.52, n=5)
        x = s * 30
        for y, w, h, d, c in [
            (10, 18, 6, 36, iron),
            (13, 18, 1, 34, tan),
            (17, 17, 7, 30, olive),
            (21, 17, 2, 30, brass),
            (44, 14, 45, 20, iron),
            (66, 15, 2, 22, tan),
            (70, 14, 6, 20, sand),
            (74, 15, 2, 22, brass),
            (76, 13, 2, 19, iron),
            (78, 10, 2, 15, tan),
        ]:
            box(p, c, x, y, -11, w, h, d)
        for i in range(-1, 2):
            box(p, team, x + s * 7, 40, i * 6 - 11, 1.6, 34, 4)
            box(p, tan, x + s * 7, 43, i * 6 - 13, 1.6, 41, 0.85)
            box(p, lamp, x + s * 7, 61, i * 6 - 11, 1.6, 4, 2)
            box(p, lamp, x, 17 + i * 2, 4.24, 11, 0.8, 0.8)
        box(p, team, x, 43, -0.71, 10, 39, 1)
        plate(p, skin, x, 48, -0.1, 8.7)
        for j in range(3):
            for k in sides:
                rod(p, tan, (x, 35 + j * 2.5, 0), (x + k * 2.5, 33.5 + j * 2.5, 0), 0.62, n=4)
        rod(p, iron, (x, 78, -11), (x, 82, -11), 3)
        rod(p, lamp, (x, 82, -11), (x, 84, -11), 2.5)
        for y in [61, 70]:
            for j, c in enumerate([steel, brass, black, lamp]):
                rod(p, c, (x, y, j * 0.8 - 1), (x, y, j * 0.8 + 0.2), 4 - j * 0.8)
        w = child(p, "drum" + name, x, 14, 18)
        box(p, iron, x, 10, 18, 16, 6, 19)
        rod(w, black, (-6, 0, 0), (6, 0, 0), 5.4, n=12)
        for k in sides:
            rod(w, brass, (k * 5, 0, 0), (k * 7, 0, 0), 7, n=12)
            rod(w, team, (k * 7, 0, 0), (k * 8, 0, 0), 4.8)
            rod(w, tan, (k * 8, 0, 0), (k * 9, 0, 0), 2.6, n=6)
            box(w, iron, k * 9, 0, 0, 0.55, 1.3, 3.7)
            rod(p, steel, (x + k * 4.35, 15, 23), (x + k * 5.55, 61, 1), 0.56)
            box(p, tan, x + k * 5.7, 42, -0.14, 1.1, 41, 1.3)
        rod(p, brass, (x, 11, -29), (x, 59, -20), 1.8)
        rod(p, brass, (s * 23, 47, -11), (s * 8, 69, -11), 2.1, n=4)
    for y, h, d, c in [(68, 3, 14, brass), (71, 5, 12, olive), (74, 1, 14, tan), (75, 1, 12, steel)]:
        box(p, c, 0, y, -11, 49, h, d)
    for i in range(-8, 9):
        box(p, brass, i * 2.6, 71, -4.86, 1.33, 4, 0.7)
    bell(child(p, "bell", 0, 67, -11), 0, -19, 0, 12)
    return p


def chassis(offsets=(-9, 9), radius=3.5, tracked=False):
    p = lib.PieceMesh("base")
    road_wheels(p, offsets, 8, radius, 0 if tracked else None)
    z = offsets[-1] + 4
    shell(p, olive, [(2, 6, -z, z), (7, 9, -z - 1, z + 1), (8, 10, -z, z)])
    shell(p, brass, [(8, 11, -z, z), (9, 10, -z, z)])
    for s in sides:
        for k in sides:
            box(p, lamp if k > 0 else rust, s * 6, 6, k * (z + 0.56), 3, 1.2, 0.6)
        box(p, team, s * 8.5, 9, 0, 4, 1.5, z * 1.86, 0.85)
        box(p, tan, s * 8.5, 9.8, 0, 2, 0.4, z * 1.73)
    return p


def train():
    p = chassis((-15, -5, 5, 15), 4.6)
    for i in range(-9, 10):
        box(p, brass, 0, 1.52, i * 2, 4, 2, 1)
    rod(p, iron, (0, 14, -7), (0, 14, 16), 6.35, n=12)
    for z in [-6, -2, 4, 9, 14]:
        rod(p, brass, (0, 14, z), (0, 14, z + 1), 6.57, n=12)
    for r, z, c in [(6.1, 16, team), (5.5, 17, tan), (4.6, 18, black)]:
        rod(p, c, (0, 14, z), (0, 14, z + 1), r, n=12)
    seal(p, 0, 14, 19.1, 6.7)
    pressure_stack(p, 0, 19, 9, 9, 2.5)
    bell(p, 0, 20, -1, 2.8)
    box(p, team, 0, 15, -12, 15, 13, 12)
    box(p, glass, 0, 21, -12, 15.5, 5.6, 12.6)
    box(p, brass, 0, 24, -12, 18, 1.4, 15)
    box(p, olive, 0, 25, -12, 18, 1.5, 15, 0.78)
    for s in sides:
        for z in [-18, -14, -10, -6]:
            box(p, tan, s * 7.9, 21, z, 0.72, 6, 0.7)
        rod(p, steel, (s * 8.5, 11, -7), (s * 8.5, 11, 13), 1.18)
        rod(p, brass, (s * 8, 11, 12), (s * 8, 16, 12), 1.38)
        rod(p, iron, (s * 11.52, 4, -15), (s * 11.52, 4, 15), 0.99, n=6)
        for j in range(5):
            rod(p, brass, (s * j * 2.1, 7, 19), (s * j * 2.4, 1, 25 - 1.1 * j), 0.64, n=4)
    return p


def spool(p, width, r, cable):
    rod(p, iron, (-width, 0, 0), (width, 0, 0), r * 0.78, n=12)
    for i in range(-5, 6):
        x = width * i / 6
        rod(p, cable, (x - width * 0.075, 0, 0), (x + width * 0.075, 0, 0), r * 0.8, n=14)
    for s in sides:
        rod(p, brass, (s * width * 0.87, 0, 0), (s * width, 0, 0), r, n=12)
        rod(p, olive, (s * width, 0, 0), (s * (width + 0.2), 0, 0), r * 0.87, n=12)
        for j in range(6):
            a = j * pi / 3
            x = s * (width + 0.24)
            rod(p, tan, (x, 0, 0), (x, 0.86 * r * sin(a), 0.86 * r * cos(a)), r * 0.069, n=4)
        rod(p, steel, (s * width, 0, 0), (s * (width + 0.74), 0, 0), r * 0.31)


def jack():
    p = chassis((-9, -3, 3, 9), 3, True)
    spool(child(p, "cable", 0, 17, -2), 8, 9.1, rust)
    for s in sides:
        for k in sides:
            rod(p, team, (s * 9.3, 9, k * 9), (s * 9.3, 17, -2), 1.58, n=4)
        rod(p, tan, (s * 9.3, 17, -2), (s * 11, 17, -2), 1.9)
    box(p, olive, 0, 11, 10, 12, 5, 7, 0.84)
    box(p, lamp, 0, 12, 13.35, 7, 1, 0.77)
    rod(p, brass, (-7, 13.7, 11), (7, 13.7, 11), 1)
    for j in range(3):
        box(p, steel, 0, 11, -11.4 - j, 11 - j * 2, 3, 0.9)
    return p


def sister():
    p = chassis()
    box(p, cream, 0, 11, 0, 16, 5, 24, 0.81)
    box(p, iron, 0, 12, 11.9, 9, 2, 1)
    box(p, hair, 0, 12, 12.4, 7, 1, 1)
    rod(p, brass, (0, 13, 0), (0, 15, 0), 6.7, 0.83, n=12)
    fork(child(p, "tines", 0, 15, 0), 0, 0, 0, 25, hair)
    for s in sides:
        for k in sides:
            rod(p, steel, (s * 8, 10, k * 7), (s * 1.3, 21, k * 1.3), 0.79)
            rod(p, team, (s * 8, 10, k * 7), (s * 5, 15, k * 4.6), 1.31)
        rod(p, olive, (s * 7, 11, -10), (s * 7, 17, -10), 1.7)
        rod(p, hair, (s * 7, 17, -10), (s * 7, 19, -10), 1.3)
    return p


def clerk():
    p = chassis()
    box(p, iron, 0, 13, 0, 20, 9, 22, 0.8)
    box(p, brass, 0, 16, 0, 18, 1, 20)
    for s, name in zip(sides, "lr"):
        spool(child(p, "roll" + name, 0, 20, s * 5), 7, 4.9, cream)
        box(p, team, s * 9, 13.2, 0, 3, 6, 15, 0.67)
        for z in range(-5, 6, 2):
            box(p, black, s * 10.5, 13, z, 0.48, 3, 0.7)
        rod(p, tan, (s * 7, 19, 5), (s * 7, 19, -5), 0.6)
    box(p, olive, 0, 14, 11, 15, 2, 2)
    for j in range(3):
        box(p, cream, 0, 12 - j * 0.92, 12 + j, 9, 1, 1.4)
    return p


def car():
    p = chassis((-16, -9, 9, 16), 3.4)
    shell(p, team, [(9, 9, -20, 20), (17, 9.7, -21, 21)])
    shell(p, glass, [(17, 9.4, -20.8, 20.8), (23, 9, -20, 20)])
    shell(p, cream, [(23, 10, -21, 21), (24, 10, -21, 21), (26, 8, -18, 18)])
    box(p, brass, 0, 26, 0, 9, 1, 34, 0.84)
    box(p, iron, 0, 27, 0, 6, 1.2, 29, 0.83)
    for s in sides:
        box(p, tan, s * 9.5, 16.5, 0, 0.9, 1.4, 37)
        for z in range(-18, 19, 4):
            box(p, brass, s * 9.28, 20, z, 0.76, 6, 0.65)
        for z in [-14, 14]:
            box(p, olive, s * 9.74, 16, z, 0.78, 14, 5)
            box(p, lamp, s * 10.1, 19, z, 0.47, 6, 3.5)
        for k in sides:
            box(p, brass, 5 * k, 19.7, 20.43 * s, 0.55, 6.1, 1)
            rod(p, brass, (6 * k, 13, s * 20), (6 * k, 13, s * 21.6), 1.74)
            rod(p, lamp, (6 * k, 13, s * 21.6), (6 * k, 13, s * 22), 1.16)
        rod(p, steel, (0, 8, s * 18), (0, 8, s * 23), 1.45)
        box(p, iron, 0, 8, s * 23, 9, 2, 1)
    box(p, black, 0, 13, 21, 8, 7, 0.62)
    plate(p, fatigue, 0, 13, 21.35, 6.8)
    return p


def plumb():
    p = lib.PieceMesh("base")
    oval(p, iron, 0, 0, 0, 8.8, 6, 22, 14)
    rod(p, team, (0, 0, -8), (0, 0, 7), 7, n=12)
    rod(p, brass, (0, 0, 7), (0, 0, 16), 7, 0.72, 12)
    oval(p, glass, 0, 0, 16, 5, 4.8, 4.6, 12)
    for z in [-9, -3, 4, 12]:
        r = 7.31 if z < 10 else 6.22
        rod(p, tan, (0, 0, z), (0, 0, z + 0.75), r, n=12)
    box(p, cream, 0, 8, -5, 6, 5, 12, 0.76)
    rod(p, brass, (0, 10, -3), (0, 14, -3), 1.13)
    rod(p, iron, (0, 14, -3), (0, 14, 0), 1.47)
    rod(p, lamp, (0, 14, 0), (0, 14, 0.5), 1.21)
    for s in sides:
        box(p, steel, s * 10, 0, 0, 10, 1.6, 8, 0.66)
        rod(p, olive, (s * 12, 0, -8), (s * 12, 0, 10), 2.92, n=10)
        rod(p, lamp, (s * 12, 0, 10), (s * 12, 0, 11), 2, 0.73)
        rod(p, rust, (s * 12, 0, -8), (s * 12, 0, -10), 2.64, 0.8)
    rod(p, steel, (0, 0, -12), (0, 0, -22), 1.74)
    prop = child(p, "prop", 0, 0, -22)
    for i in range(4):
        rod(prop, brass, (0, 0, 0), (6 * cos(0.5 * pi * i), 6 * sin(0.5 * pi * i), 0), 0.86, 1.82, 5)
    drop = child(p, "lead", 0, -7, 4)
    rod(drop, steel, (0, 0, 0), (0, 6, 0), 0.27)
    rod(drop, tan, (0, 0, 0), (0, -2.9, 0), 1.27, 1.42)
    return p


def kite():
    p = lib.PieceMesh("base")
    shell(p, tan, [(7, 6, -13, 19), (14, 7, -10, 15), (16, 5, -10, 10)])
    shell(p, glass, [(8, 6, 11, 20), (12, 6, 11, 19), (15, 4, 11, 14)])
    box(p, cream, 0, 13, -1, 43, 3, 11, 0.86)
    box(p, brass, 0, 13, -20, 35, 1.5, 6, 0.88)
    box(p, olive, 0, 7, 0, 14, 2, 27)
    cradle = child(p, "cradle", 0, 5, 0)
    box(cradle, tan, 0, -1, 0, 15, 7, 25, 0.95)
    for s, name in zip(sides, "lr"):
        x = 16 * s
        box(p, team, x, 13, -8, 5, 4, 34, 0.86)
        box(p, cream, x, 16, -21, 3, 9, 9, 0.66)
        rod(p, iron, (x, 9, 5), (x, 15, 5), 6.1, 0.78, 12)
        rod(p, brass, (x, 10, 5), (x, 11, 5), 6.2, n=12)
        prop = child(p, "prop" + name, x, 16, 5)
        rod(prop, team, (0, -1, 0), (0, 1.2, 0), 2.2, 0.73)
        for i in range(4):
            a = i * pi / 2
            rod(prop, iron, (0, 0, 0), (9 * cos(a), 0, 9 * sin(a)), 0.65, 1.22, 5)
            rod(prop, tan, (8 * cos(a), 0, 8 * sin(a)), (9 * cos(a), 0, 9 * sin(a)), 0.83, n=5)
        for z in range(-10, 11, 4):
            box(cradle, glass, s * 7.5, 0, z, 0.53, 2, 3)
        for z in [-8, 8]:
            rod(p, iron, (s * 11, 12, z), (s * 10, 0, z), 0.6)
        rod(p, steel, (s * 10, 0, -11), (s * 10, 0, 11), 0.76)
        box(p, lamp, s * 4, 8, 19.5, 2, 1, 0.8)
    return p
