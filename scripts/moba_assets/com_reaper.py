"""Revenant Scytheblade, a hooded strider carrying a crescent gun-scythe."""

from __future__ import annotations

import math

from .s3o_lib import PieceMesh, UV_GLOW, UV_METAL, UV_PRIMARY, UV_TEAM, Vec3

# Sample one solid crimson band from the emissive quadrant so the eyes
# and cutting edge stay legible at the tactical camera's scale.
_CRIMSON = (0.05, 0.668, 0.11, 0.677)


def _scythe(arm: PieceMesh) -> None:
    # The entire weapon recoils with the right arm. Its emitter faces +Z,
    # independent of the angle of the shaft and the sweep of the blade.
    arm.add_limb((-3, -23, 4.5), (-9, 14, 12), 0.85, 1.15, uv_side=UV_METAL)
    arm.add_limb((-3.8, -18, 5.5), (-2, -27, 3.7), 1.6, 0)
    for y in (-19, -11, -3, 1, 5):
        x, z = -3 - (y + 23) * 6 / 37, 4.5 + (y + 23) * 7.5 / 37
        arm.add_prism(8, 1.4, 1.4, -0.55, 0.55, (x, y, z), UV_GLOW if y == 1 else UV_PRIMARY)

    # Sweep a beveled, six-sided blade profile around the crescent. It
    # curves forward as well as down so the hook reads from the game camera.
    def section(angle: float) -> list[Vec3]:
        t = math.radians(angle)
        width = 6.5 * (1 - (angle / 102) ** 2)
        ring = []
        for fraction, bevel in ((0, 0), (0.22, -0.17), (0.74, -0.15),
                                (1, 0), (0.74, 0.15), (0.22, 0.17)):
            radius = 23 - fraction * width
            reach = math.sin(t) * radius
            ring.append((-9 - 0.88 * reach + 0.47 * bevel * width,
                         -7 + math.cos(t) * radius,
                         12 + 0.47 * reach + 0.88 * bevel * width))
        return ring

    materials = (UV_METAL, UV_PRIMARY, _CRIMSON, _CRIMSON, UV_PRIMARY, UV_METAL)
    last = section(-12)
    arm.add_convex_polyhedron([(last, UV_METAL)], centroid=(-9, 12.6, 12))
    for angle in range(-6, 103, 6):
        ring = section(angle)
        for i, material in enumerate(materials):
            j = (i + 1) % len(ring)
            arm.add_quad(last[i], last[j], ring[j], ring[i], material)
        last = ring

    # Back-spike and lens set into the hub of the crescent.
    arm.add_blade((-8, 12, 12), (-0.8, 16, 8), 5, 2.2, (0, 0, 1), UV_METAL)
    arm.add_prism(8, 3.7, 3.1, 7.8, 15.6, (-9, 12.6, 0), UV_METAL, UV_PRIMARY, axis="z")
    arm.add_prism(8, 2.4, 1.9, 15.5, 17.4, (-9, 12.6, 0), UV_TEAM, UV_GLOW, axis="z")
    arm.children.append(PieceMesh("flare_primary", (-9, 12.6, 17.6)))


def _hood() -> PieceMesh:
    head = PieceMesh("head", (0, 14, 1.2))
    head.add_prism(8, 2.7, 2, -2, 3, uv_side=UV_METAL)
    head.add_tapered_box(-2, 2, -3, 4, 0, -3.8, 3.8, -4, 4.8, 6)
    head.add_octahedron(1.4, 2.4, (0, 2.2, 4.1), UV_METAL)
    # A ridge over the brow breaks the hood into two angular folds.
    for s in (-1, 1):
        peak, tail = (0, 9, 6.5), (0, 11, -6)
        temple, nape = (4.3*s, 6, 5.1), (4*s, 6, -5.5)
        cheek, rear = (5.4*s, -1, 2.6), (5.8*s, -1, -4)
        head.add_convex_polyhedron([
            ((peak, tail, nape, temple), UV_PRIMARY),
            ((temple, nape, rear, cheek), UV_PRIMARY),
            ((tail, peak, (0, 0, 1)), UV_PRIMARY),
            ((peak, temple, cheek, (0, 0, 1)), UV_PRIMARY),
            ((tail, nape, rear, (0, 0, 1)), UV_PRIMARY),
            ((cheek, rear, (0, 0, 1)), UV_PRIMARY),
        ])
        head.add_blade(peak, temple, 1.25, 1.1, (0, 0, 1), UV_METAL)
        head.add_blade(temple, (4.9*s, -3, 5), 2.2, 2, (0, 0, 1), UV_PRIMARY)
        head.add_blade((0.3*s, 3.8, 4.8), (3.5*s, 5.5, 4.8), 1.3, 1, (0, 0, 1), _CRIMSON)
    head.add_blade((0, 9, 6.4), (0, 6, 6.8), 2.3, 1, (0, 0, 1), _CRIMSON)
    return head


def build_com_reaper() -> tuple[PieceMesh, float, float, Vec3]:
    base = PieceMesh("base")
    torso = PieceMesh("torso", (0, 24, 0))
    cloak = PieceMesh("wings", (0, 13.5, -4))
    base.children.append(torso)
    torso.children.extend((_hood(), cloak))

    # Narrow spine, layered ribcage and a red power cell at the sternum.
    torso.add_prism(8, 5.4, 3.1, -3, 4.5, uv_side=UV_METAL)
    torso.add_tapered_box(-3, 3, -3, 3.2, 3, -7.6, 7.6, -4.8, 5.4, 14)
    torso.add_prism(8, 5.5, 6.7, 12, 14.5, uv_side=UV_PRIMARY, uv_cap=UV_TEAM)
    torso.add_octahedron(1.6, 3.8, (0, 10, 5.3), _CRIMSON)
    torso.add_blade((0, 2, 4.5), (0, -9, 6.5), 4.2, 1.5, (0, 0, 1), UV_TEAM)

    for s in (-1, 1):
        for i in range(3):
            torso.add_blade(((6.7-i)*s, 13-i*3, 4-i*0.6), (0, 8.6-i*3.2, 6-i*0.7),
                            3.8-i*0.6, 2, (0, 0, 1), UV_TEAM if i == 0 else UV_METAL)
        torso.add_blade((4*s, 2, 0), (8*s, -8, -3), 7, 2.5, (1, 0, 0), UV_PRIMARY)

        # Jagged tails splay away from the animated legs.
        for i in range(3):
            cloak.add_blade((2*i*s, 0, 0), ((4+i*6)*s, -31+i*5, -15-i*2),
                            8, 1.3, (0, 0, 1), UV_TEAM if i == 1 else UV_PRIMARY)
        cloak.add_blade((s, 0, 0), (20*s, 5, -19), 4.6, 1, (0, 1, 0), UV_TEAM)

        arm = PieceMesh("armr" if s < 0 else "arml", (7.5*s, 11, 0))
        torso.children.append(arm)
        arm.add_limb((0, 0, 0), (4*s, -7, 0), 2.7, 1.8, uv_side=UV_METAL)
        arm.add_limb((4*s, -7, 0), (6*s, -6, 8), 2, 2.6)
        arm.add_blade((2*s, -2, 1), (10*s, 7, -6), 8.5, 4, (0, 1, 0), UV_TEAM)
        arm.add_blade((3*s, -3, 1), (10*s, 2, -7), 8, 2.5, (0, 1, 0), UV_PRIMARY)
        arm.add_prism(6, 2.8, 2.2, -2, 3, (2*s, 1, 0), UV_PRIMARY, UV_METAL, axis="z")
        arm.add_octahedron(1.2, 1.7, (2*s, 1, 3))
        if s < 0:
            arm.add_prism(8, 2.8, 2.2, 6.6, 10, (-6, -6, 0), UV_METAL, UV_PRIMARY, axis="z")
            _scythe(arm)
        else:
            # Three retractable talons around the off-hand D-Gun.
            arm.add_prism(8, 2.7, 1.9, 7, 13, (6, -6, 0), UV_METAL, UV_GLOW, axis="z")
            for x, y in ((8, -6), (5, -4), (5, -8)):
                arm.add_blade((x, y, 6), (x, y, 17), 2.8, 1.6, (1, 0, 0), UV_METAL)
            arm.children.extend((PieceMesh("flare_dgun", (6, -6, 13.2)),
                                 PieceMesh("nano", (6, -4, 13.2))))

        # Digitigrade struts and split toe-claws, grounded at world y=0.
        leg = PieceMesh("legr" if s < 0 else "legl", (3.6*s, 23, 0))
        base.children.append(leg)
        knee, hock = (1.9*s, -8, 3), (3*s, -16, -3)
        leg.add_limb((0, 1, 0), knee, 3.3, 2.4)
        leg.add_limb(knee, hock, 2.2, 1.5, uv_side=UV_METAL)
        leg.add_limb((2*s, -8, 0), (3*s, -16, -4), 0.7, 0.5, uv_side=UV_GLOW)
        leg.add_blade((2*s, -5, 5), (3*s, -16, 0), 5, 3, (0, 0, 1), UV_TEAM)
        leg.add_limb(hock, (3*s, -22, 0), 2.4, 1.7)
        leg.add_blade(hock, (4*s, -13, -10), 3, 1.7, (1, 0, 0), UV_METAL)
        leg.add_tapered_box(3*s-2, 3*s+2, -4, 3, -23, 3*s-2, 3*s+2, -2, 2, -20)
        for x in (3*s-1.2, 3*s+1.2):
            leg.add_tapered_box(x-1, x+1, 1, 7, -23, x-0.8, x+0.8, 1, 4, -20.3, UV_METAL, uv_front=UV_PRIMARY)

    return base, 25, 51, (0, 25, 1)
