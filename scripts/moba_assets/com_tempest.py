"""Tempest's Voltaic Stormcaller. Uses the Strider animation rig."""

import math
from typing import Tuple

from .s3o_lib import (
    PieceMesh, Vec3, UV_GLOW, UV_METAL, UV_PRIMARY, UV_TEAM,
    _rot_z, compose_tf, translate_tf,
)


# A single bright stripe of the glow atlas keeps the narrow bolts legible.
_ARC = (0.29, 0.559, 0.33, 0.565)


def _build_coils() -> PieceMesh:
    # Both pylons and the corona move together when the chassis leans into a run.
    coils = PieceMesh("wings", (0, 11, -6))
    coils.add_box(-6, 6, -4, 3, -2, 2, UV_METAL, UV_TEAM)
    coils.add_box(-4, 4, -2, 2, -2.5, -1, UV_TEAM)
    for s in (-1, 1):
        coils.add_limb((s * 3, -1, 0), (s * 9, 4, -1), 3, 2.2, uv_side=UV_PRIMARY)
        angle = math.radians(-25 * s)
        tilt = compose_tf(lambda p: _rot_z(p, angle), translate_tf(s * 8, 2, -1))

        # Ceramic insulator, winding and four separated induction plates.
        coils.add_prism(8, 3.5, 2.8, -0.5, 5.4, uv_side=UV_TEAM, transform=tilt)
        coils.add_prism(8, 3.1, 3.5, 3, 5, uv_side=UV_PRIMARY, transform=tilt)
        coils.add_prism(8, 1.9, 1.7, 5, 16, uv_side=UV_GLOW, transform=tilt)
        for y in (5, 7.5, 10, 12.5):
            coils.add_prism(10, 3.3, 3.6, y, y + 1, uv_side=UV_METAL, uv_cap=UV_PRIMARY, transform=tilt)
        coils.add_prism(10, 3, 4.5, 14.5, 16, uv_side=UV_METAL, transform=tilt)
        coils.add_prism(10, 4.5, 4.5, 16, 17, uv_side=UV_GLOW, transform=tilt)
        coils.add_prism(10, 4.5, 2.5, 17, 18.5, uv_side=UV_PRIMARY, uv_cap=UV_METAL, transform=tilt)
        coils.add_octahedron(1.7, 3, center=tilt((0, 18, 0)), uv_rect=UV_GLOW)

    points = [
        (-13, 18, -1), (-8, 21, -1), (-8.5, 19, -1), (-1, 22, -1),
        (-2, 20, -1), (6, 22.5, -1), (5.5, 20, -1), (13, 18, -1),
    ]
    for a, b in zip(points, points[1:]):
        coils.add_limb(a, b, 0.52, 0.44, sides=4, uv_side=_ARC)
    return coils


def _build_leg(s: int) -> PieceMesh:
    leg = PieceMesh("legl" if s > 0 else "legr", (s * 3.4, 21, 0))
    knee = (s * 2, -8, 2)
    ankle = (s * 3, -18, -1)
    leg.add_limb((0, 0, 0), knee, 3, 2.3, uv_side=UV_METAL)
    leg.add_limb((s, -1, 0), knee, 3.4, 2, uv_side=UV_TEAM)
    leg.add_limb(knee, ankle, 2.5, 1.8, uv_side=UV_METAL)
    leg.add_prism(8, 2.5, 2.5, -3, 3, knee, UV_METAL, _ARC, axis="x")
    # Forward knee shield and flared, split-color greave.
    leg.add_tapered_box(-2, 2, 2, 4, -11, -2.7, 2.7, 1, 5, -6,
                        transform=translate_tf(s * 2, 0, 0))
    boot = translate_tf(s * 3, 0, 0)
    leg.add_tapered_box(-2.2, 2.2, -3, 2, -18, -3.2, 3.2, -4, 3, -11,
                        uv_top=UV_METAL, transform=boot)
    leg.add_tapered_box(-1, 1, 1.5, 2.4, -17, -2, 2, 2, 3.5, -11,
                        uv_side=UV_TEAM, transform=boot)
    leg.add_box(-3.2, 3.2, -21, -19.5, -4, 6, UV_METAL, transform=boot)
    leg.add_tapered_box(-3, 3, -4, 6, -19.6, -2, 2, -3, 1.5, -16.7, transform=boot)
    return leg


def _build_arm(s: int) -> PieceMesh:
    primary = s < 0
    arm = PieceMesh("armr" if primary else "arml", (s * 7.8, 11, 0))
    elbow = (s * 4, -7, 0)
    arm.add_limb((0, 0, 0), elbow, 3, 2, uv_side=UV_METAL)
    shoulder = translate_tf(s * 2.7, 0, 0)
    arm.add_tapered_box(-4.5, 4.5, -4, 4, -3, -3.5, 3.5, -3.4, 3.5, 3,
                        uv_side=UV_TEAM, transform=shoulder)
    arm.add_tapered_box(-4.8, 4.8, -4.4, 4.4, -0.6, -3, 3, -3.5, 3, 3.6,
                        transform=shoulder)
    arm.add_box(-1.8, 1.8, 3, 3.8, -3.2, 3.2, UV_TEAM, transform=shoulder)
    # Swept outer plates protect the exposed shoulder joints.
    arm.add_blade((s * 3, 1, 1), (s * 9, 4, -4),
                  width=4.6, thickness=2.6, normal_hint=(0, 1, 0), uv_rect=UV_PRIMARY)
    arm.add_blade((s * 3, 0, 0), (s * 10, 2, -4),
                  width=4, thickness=2, normal_hint=(0, 1, 0), uv_rect=UV_TEAM)
    arm.add_prism(8, 2.8, 4, -2, 6, elbow, UV_METAL, axis="z")
    arm.add_prism(8, 3.5, 4, 0, 5, elbow, UV_PRIMARY, axis="z")
    arm.add_prism(8, 3.6, 3.6, 6, 7.5, elbow, UV_TEAM, UV_METAL, axis="z")
    # Right rail emitter and left three-prong D-Gun share a capacitor cuff.
    length = 16 if primary else 12
    arm.add_prism(8, 2.2, 1.3, 7, length, elbow, _ARC, axis="z")
    count = 2 if primary else 3
    for i in range(count):
        angle = i * math.tau / count
        x, y = math.sin(angle), math.cos(angle)
        start = (elbow[0] + 2.5 * x, elbow[1] + 2.5 * y, 7)
        tip = (elbow[0] + 3 * x, elbow[1] + 3 * y, length + 1)
        arm.add_limb(start, tip, 1.8, 1, sides=5, uv_side=UV_METAL, uv_cap=_ARC)
    muzzle = (elbow[0], elbow[1], length + 1)
    arm.children.append(PieceMesh("flare_primary" if primary else "flare_dgun", muzzle))
    if not primary:
        arm.children.append(PieceMesh("nano", muzzle))
    return arm


def build_com_tempest() -> Tuple[PieceMesh, float, float, Vec3]:
    """Build an ice-white pulse caster with a backpack Tesla array."""
    base = PieceMesh("base", (0, 0, 0))
    torso = PieceMesh("torso", (0, 22, 0))
    torso.add_tapered_box(-5, 5, -3.5, 3.5, -3, -4.2, 4.2, -3, 3, 5,
                          uv_side=UV_METAL)
    torso.add_box(-5.8, 5.8, -1, 1, -4, 4, UV_TEAM)
    torso.add_tapered_box(-4.5, 4.5, -4, 4, 2, -8.5, 8.5, -5, 5, 13)
    torso.add_prism(8, 4.8, 4.2, 4, 6, (0, 9, 0), UV_TEAM, UV_METAL, axis="z")
    # Bolt insignia stands proud of the breastplate.
    for a, b in [((1.8, 12, 6), (-1.4, 9, 6)), ((-1.4, 9, 6), (1.4, 9, 6)),
                 ((1.4, 9, 6), (-1.8, 6, 6))]:
        torso.add_limb(a, b, 0.85, 0.6, sides=5, uv_side=_ARC)

    head = PieceMesh("head", (0, 13, 0.5))
    head.add_prism(8, 2.3, 3, -1, 2, uv_side=UV_METAL)
    head.add_tapered_box(-2.2, 2.2, -3, 3.5, 1, -3.5, 3.5, -3.5, 4, 6,
                         uv_side=UV_METAL)
    head.add_tapered_box(-4, 4, -4, 4.5, 5.2, -2, 2, -3.5, 2.6, 8.5)
    for s in (-1, 1):
        head.add_limb((0, 3, 4), (s * 3, 4.5, 4), 0.75, 0.55, uv_side=_ARC)
        head.add_prism(8, 2, 2, -1, 1, (s * 3.6, 4.5, 0), UV_PRIMARY, UV_TEAM, axis="x")
        head.add_blade((s * 3.7, 4.5, 0), (s * 5, 10.5, -3.5),
                       width=2, thickness=1.5, normal_hint=(1, 0, 0), uv_rect=UV_PRIMARY)

    torso.children.extend([head, _build_coils(), _build_arm(-1), _build_arm(1)])
    base.children.extend([torso, _build_leg(-1), _build_leg(1)])
    return base, 27.0, 56.0, (0.0, 27.0, 0.0)
