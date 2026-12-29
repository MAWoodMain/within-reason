"""Suncrest Standard-Bearer, a gold-armored Marshal on the heavy commander rig."""

from __future__ import annotations

import math

from .s3o_lib import (
    UV_GLOW,
    UV_METAL as NAVY,
    UV_PRIMARY as GOLD,
    UV_TEAM,
    PieceMesh,
    Vec3,
)


def _standard(torso: PieceMesh, side: int) -> None:
    """Fold a forked pennant around its staff, with a gold hem on both faces."""
    torso.add_limb((side * 3, 8, -6), (side * 9, 20, -8), 1.4, 0.9, uv_side=NAVY)
    torso.add_limb((side * 8, 18, -7.7), (side * 9, 20, -8), 1.6, 1.3)
    torso.add_limb((side * 9, 19, -8), (side * 9, 30, -8), .65, .65)
    torso.add_octahedron(1.45, 2.7, (side * 9, 30, -8), GOLD)
    torso.add_octahedron(.7, 1.5, (side * 9, 30, -7), UV_GLOW)

    # Cross sections (distance from center, bottom, top, depth). The sheet
    # curves aft so both standards are legible from a high camera.
    folds = [
        (9, 17, 28, -8), (14, 16, 27, -8.5), (19, 17, 28, -12),
        (23, 16, 27, -13), (28, 13, 26, -17),
    ]

    def point(section, fraction):
        x, low, high, z = section
        if x == 28 and fraction == .5:
            x, z = 24, -14
        return (side * x, low + fraction * (high - low), z)

    for a, b in zip(folds, folds[1:]):
        for lo, hi, material in ((0, .09, GOLD), (.09, .5, NAVY), (.5, .91, NAVY), (.91, 1, GOLD)):
            for face in (-1, 1):
                torso.add_quad(point(a, lo), point(b, lo), point(b, hi), point(a, hi),
                               material, outward_hint=(0, 0, face))

    # Raised diamond insignia on the inner fold.
    torso.add_octahedron(3.1, 4.4, (side * 14, 21.5, -8.5), GOLD)
    torso.add_octahedron(2.1, 3.2, (side * 14, 21.5, -7), UV_TEAM)
    torso.add_octahedron(.85, 1.7, (side * 14, 21.5, -5.4), UV_GLOW)


def _helmet() -> PieceMesh:
    head = PieceMesh("head", (0, 15, 1))
    head.add_prism(8, 3.1, 3.9, 0, 6, uv_side=NAVY)
    head.add_prism(8, 4.1, 2.9, 5.6, 8.2)
    head.add_tapered_box(-2.3, 2.3, 2, 4.2, 1, -3.5, 3.5, 1.7, 4.7, 5.7, NAVY)
    head.add_box(-3.4, 3.4, 4.1, 5.25, 3.9, 4.9, UV_GLOW)
    head.add_box(-3.8, 3.8, 5.25, 6.3, 2.6, 5.2, GOLD)
    head.add_octahedron(1, 3.4, (0, 4.9, 4.9), GOLD)
    for side in (-1, 1):
        head.add_blade((side * 3.4, 5.7, 3.2), (side * 2.8, 0, 4.4), 2.6, 2, (0, 0, 1), GOLD)
    # Swept officer's crest, like a transverse horsehair brush.
    head.add_tapered_box(-3.4, 3.4, -1, 1.4, 7.4, -5.1, 5.1, -1.6, 1.3, 9.4)
    head.add_tapered_box(-5, 5, -1.3, 1, 9.2, -7.1, 7.1, -2.8, 0, 12, UV_TEAM)
    head.add_octahedron(1.6, 2.5, (0, 8.8, 1.7), GOLD)
    return head


def _arm(side: int) -> PieceMesh:
    arm = PieceMesh("armr" if side < 0 else "arml", (side * 10, 12, 0))
    arm.add_limb((0, 0, 0), (side * 3, -8, 1), 3.4, 2.8, uv_side=NAVY)
    arm.add_limb((side * 3, -8, 0), (side * 5, -6, 9), 3, 3.7, uv_side=GOLD)
    # Three tiers of overlapping epaulettes with team-colored crowns.
    for i in range(3):
        x, y = side * (3 - i * .55), -4.2 + i * 3
        arm.add_tapered_box(x-5.2, x+5.2, -5.7, 5.7, y,
                            x-4, x+4, -4.2, 4.2, y+3.5, GOLD, UV_TEAM,
                            UV_TEAM if i == 1 else GOLD)
    arm.add_octahedron(1.7, 2.4, (side * 2.6, 1, 5.4), GOLD)

    if side < 0:
        # A fluted solar cannon with a glowing core recessed in a flared muzzle.
        axis = (-5, -6, 0)
        arm.add_prism(8, 3.8, 2.8, 6, 17, axis, NAVY, axis="z")
        arm.add_prism(8, 3.6, 4.4, 15, 19, axis, GOLD, axis="z")
        arm.add_prism(8, 3.6, 3.5, 18.9, 19.4, axis, NAVY, axis="z")
        arm.add_prism(8, 2.3, 2, 19.3, 19.6, axis, UV_GLOW, axis="z")
        for i in range(6):
            x = 3.3 * math.cos(i * math.pi / 3)
            y = 3.3 * math.sin(i * math.pi / 3)
            arm.add_limb((-5+x, -6+y, 7), (-5+x, -6+y, 16), .7, .5, 4, UV_GLOW)
        arm.children.append(PieceMesh("flare_primary", (-5, -6, 20)))
    else:
        # The sun on the round shield doubles as the D-Gun aperture.
        axis = (5, -6, 0)
        arm.add_prism(16, 8.8, 8.4, 8, 10, axis, GOLD, axis="z")
        arm.add_prism(16, 7.6, 7.3, 9.9, 10.5, axis, UV_TEAM, axis="z")
        for i in range(8):
            x, y = math.cos(i * math.pi / 4), math.sin(i * math.pi / 4)
            arm.add_blade((5+2*x, -6+2*y, 10.8), (5+7*x, -6+7*y, 10.55),
                          2.3, 1.4, (0, 0, 1), GOLD)
        arm.add_prism(10, 3.8, 3, 10.4, 12.4, axis, GOLD, NAVY, axis="z")
        arm.add_octahedron(2.1, 2.4, (5, -6, 12.6), UV_GLOW)
        arm.children.extend([PieceMesh("flare_dgun", (5, -6, 15)), PieceMesh("nano", (5, -6, 15))])
    return arm


def _leg(side: int) -> PieceMesh:
    leg = PieceMesh("legr" if side < 0 else "legl", (side * 5, 22, 0))
    leg.add_limb((0, 1, 0), (side, -9, 1), 3.8, 3, uv_side=NAVY)
    leg.add_tapered_box(side-3.5, side+3.5, -3.7, 3.5, -19,
                        side-3, side+3, -2.5, 4.2, -8, GOLD, NAVY, UV_TEAM)
    leg.add_blade((side, -13, 4), (side, -18, 3.9), 2, 1, (0, 0, 1), GOLD)
    leg.add_octahedron(3.7, 4.5, (side, -9, 3.7), GOLD)
    leg.add_tapered_box(side-3.7, side+3.7, -4.3, 7.4, -22,
                        side-3, side+3, -3, 4.5, -18, NAVY, GOLD, GOLD)
    leg.add_box(side-3.8, side+3.8, -22, -21.1, -4.4, 7.6, NAVY)
    return leg


def build_com_marshal() -> tuple[PieceMesh, float, float, Vec3]:
    base = PieceMesh("base")
    torso = PieceMesh("torso", (0, 24, 0))
    base.children.append(torso)

    # Belt, split field coat and long armored tabard.
    torso.add_prism(8, 6.7, 5.7, -3, 7, uv_side=NAVY)
    torso.add_prism(8, 6.6, 6.6, 0, 2)
    torso.add_tapered_box(-2.6, 2.6, 6, 6.5, -12, -3.5, 3.5, 5, 6.3, 1, NAVY)
    torso.add_box(-2.85, 2.85, -12, -10.9, 5.7, 6.9)
    torso.add_octahedron(2, 3, (0, 1, 6.7), UV_GLOW)

    # The chevrons on the breastplate meet at the commander's insignia.
    torso.add_tapered_box(-6, 6, -5, 5, 4, -9, 9, -6, 7, 14, GOLD, GOLD, NAVY)
    torso.add_prism(8, 7, 5.6, 13, 16)
    torso.add_octahedron(3, 5, (0, 10, 7), GOLD)
    torso.add_octahedron(2, 3.3, (0, 10, 8.6), UV_GLOW)
    # Rear power pack supporting the standards and the officer's coat.
    torso.add_tapered_box(-4, 4, -7, -4, 3, -6, 6, -8, -5, 13, NAVY, GOLD)
    torso.add_octahedron(3.3, 5, (0, 8.5, -7.5), GOLD)
    torso.add_octahedron(1.8, 2.6, (0, 8.5, -9.7), UV_TEAM)
    torso.children.append(_helmet())
    for side in (-1, 1):
        for y in (6, 9.8):
            torso.add_blade((side, y, 5.9), (side * 9, y+4.5, 7), 3.4, 2.5, (0, 0, 1), GOLD)
        x = side * 5
        torso.add_tapered_box(x-4, x+4, -10, -8, -14, x-2, x+2, -5, -4, 1, NAVY)
        torso.add_box(x-4.1, x+4.1, -14.1, -13.3, -10.1, -7.9, GOLD)
        _standard(torso, side)
        torso.children.append(_arm(side))
        base.children.append(_leg(side))

    return base, 28, 56.7, (0, 27, 0)
