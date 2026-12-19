#!/usr/bin/env python3
"""
Procedural 3D asset, texture, build icon, UnitDef, LUS, and manifest generator
for `zzz_eco_t4_singularity_reactor` (Singularity Reactor — T4 Economy Megastructure).
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

UNIT_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(REPO_ROOT / "scripts" / "moba_assets"))

from s3o_lib import (  # noqa: E402
    PieceMesh,
    UV_GLOW,
    UV_METAL,
    UV_PRIMARY,
    UV_TEAM,
    _rot_x,
    _rot_y,
    _rot_z,
    compose_tf,
    generate_moba_textures,
    render_build_icon_dds,
    translate_tf,
    validate_s3o,
    write_s3o,
)

UNIT_ID = "zzz_eco_t4_singularity_reactor"

# Palette: Deep obsidian-violet armor, platinum-team plating, radiant violet-white glow, dark tungsten
PRIMARY_RGB = (42, 44, 68)
SECONDARY_RGB = (184, 198, 228)
GLOW_RGB = (216, 118, 255)
METAL_RGB = (28, 30, 42)
ICON_ACCENT_RGB = (216, 118, 255)

CORE_Y = 78.0


def _rot_y_tf(ang: float):
    return lambda p: _rot_y(p, ang)


def _rot_x_tf(ang: float):
    return lambda p: _rot_x(p, ang)


def _rot_z_tf(ang: float):
    return lambda p: _rot_z(p, ang)


def build_model() -> PieceMesh:
    """Build the 10x10 (160x160 elmo, ~142 elmo tall) Singularity Reactor megastructure."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # ------------------------------------------------------------------
    # 1. Colossal Terraced Octagonal Citadel Deck (footprint 160x160)
    # ------------------------------------------------------------------
    oct_phase = math.pi / 8.0
    # Tier 0: Heavy tungsten foundation plinth
    base.add_prism(8, 76.0, 73.5, 0.0, 8.0, uv_side=UV_METAL, uv_cap=UV_PRIMARY, phase=oct_phase)
    # Tier 1: Sloped armored citadel deck
    base.add_prism(8, 69.5, 62.0, 8.0, 18.0, uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY, phase=oct_phase)
    # Tier 2: Raised inner containment sanctuary terrace
    base.add_prism(8, 54.0, 48.0, 18.0, 25.0, uv_side=UV_METAL, uv_cap=UV_PRIMARY, phase=oct_phase)
    # Teamcolor armored parapet bezel encircling the sanctuary
    base.add_ring(
        16,
        major_r=50.5,
        minor_rx=4.2,
        minor_ry=3.8,
        center=(0.0, 24.5, 0.0),
        uv_outer=UV_TEAM,
        uv_inner=UV_METAL,
        uv_cap=UV_TEAM,
    )

    # Central singularity focal pit & radiant floor lens
    base.add_prism(12, 34.0, 31.0, 25.0, 28.5, uv_side=UV_METAL, uv_cap=UV_METAL)
    base.add_ring(
        16,
        major_r=31.0,
        minor_rx=4.5,
        minor_ry=4.2,
        center=(0.0, 29.0, 0.0),
        uv_outer=UV_PRIMARY,
        uv_inner=UV_GLOW,
        uv_cap=UV_GLOW,
    )
    base.add_prism(12, 22.0, 18.0, 27.5, 31.5, uv_side=UV_GLOW, uv_cap=UV_GLOW)
    # Central lower emitter spire pointing up toward the singularity
    base.add_cone(8, 11.5, 31.5, 42.5, uv_side=UV_METAL, uv_cap=UV_METAL)
    base.add_octahedron(5.5, 7.0, center=(0.0, 44.5, 0.0), uv_rect=UV_GLOW)

    # 8 perimeter armor bollards at the octagonal corners
    for i in range(8):
        ang = oct_phase + i * (math.pi / 4.0)
        cx, cz = math.cos(ang) * 67.5, math.sin(ang) * 67.5
        base.add_prism(6, 5.8, 4.4, 8.0, 21.0, center=(cx, 0.0, cz), uv_side=UV_METAL, uv_cap=UV_TEAM)
        base.add_prism(6, 3.0, 2.2, 21.0, 25.0, center=(cx, 0.0, cz), uv_side=UV_GLOW, uv_cap=UV_GLOW)

    # ------------------------------------------------------------------
    # 2. Four Cardinal Power Capacitor & Radiator Wings (0, 90, 180, 270 deg)
    # ------------------------------------------------------------------
    for k in range(4):
        ang = k * (math.pi * 0.5)
        rot = _rot_y_tf(ang)
        # Heavy sloped armored capacitor bay projecting outward
        base.add_tapered_box(
            -14.0, 14.0, 44.0, 73.0, 2.0,
            -11.0, 11.0, 42.0, 66.0, 21.0,
            uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_TEAM, transform=rot,
        )
        # Outer tungsten armored bumper rib
        base.add_tapered_box(
            -9.0, 9.0, 68.0, 76.0, 0.0,
            -7.0, 7.0, 64.0, 71.0, 14.0,
            uv_side=UV_METAL, uv_top=UV_METAL, transform=rot,
        )
        # Twin glowing plasma conduit channels running radially into the core well
        for sx in (-5.5, 5.5):
            base.add_box(
                sx - 2.0, sx + 2.0, 18.5, 23.0, 32.0, 63.0,
                uv_side=UV_GLOW, uv_top=UV_GLOW, transform=rot,
            )
            # Radiator cooling fins flanking the conduits
            base.add_box(
                sx * 2.15 - 1.6, sx * 2.15 + 1.6, 8.0, 24.5, 48.0, 64.0,
                uv_side=UV_METAL, uv_top=UV_PRIMARY, transform=rot,
            )
        # Vertical power-bus pylon at the outer radiator tip
        base.add_tapered_box(
            -5.0, 5.0, 58.0, 66.0, 20.0,
            -3.2, 3.2, 56.0, 62.0, 36.0,
            uv_side=UV_PRIMARY, uv_top=UV_GLOW, uv_front=UV_TEAM, transform=rot,
        )
        base.add_octahedron(3.4, 5.5, center=(0.0, 40.5, 59.0), uv_rect=UV_GLOW, transform=rot)

    # ------------------------------------------------------------------
    # 3. Four Massive Diagonal Cathedral-Buttress Containment Pylons
    #    Sweep inward above the suspended singularity without clipping gimbals
    # ------------------------------------------------------------------
    for k in range(4):
        ang = math.pi * 0.25 + k * (math.pi * 0.5)
        rot = _rot_y_tf(ang)

        # Colossal corner bastion anchor block (z = +50..+76 in local rotated frame)
        base.add_tapered_box(
            -14.5, 14.5, 48.0, 75.0, 0.0,
            -11.5, 11.5, 49.0, 70.0, 26.0,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_TEAM, transform=rot,
        )
        # Flanking armored buttress cheeks with teamcolor chevrons
        for sx in (-12.0, 12.0):
            base.add_tapered_box(
                sx - 3.5, sx + 3.5, 44.0, 68.0, 4.0,
                sx * 0.85 - 2.4, sx * 0.85 + 2.4, 48.0, 64.0, 40.0,
                uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_TEAM, transform=rot,
            )

        # Sweeping segmented cathedral arch spine (inner edge stays >= 51 at y=78!)
        # Segment A: Anchor (z=61, y=22) -> Lower Knee (z=63, y=54)
        base.add_limb(rot((0.0, 22.0, 61.0)), rot((0.0, 54.0, 63.0)), 9.2, 8.2, sides=6, uv_side=UV_PRIMARY, uv_cap=UV_METAL)
        # Segment B: Lower Knee (z=63, y=54) -> Upper Elbow (z=59, y=86)
        base.add_limb(rot((0.0, 54.0, 63.0)), rot((0.0, 86.0, 59.0)), 8.2, 7.4, sides=6, uv_side=UV_PRIMARY, uv_cap=UV_METAL)
        # Segment C: Upper Elbow (z=59, y=86) -> Inward Arch Shoulder (z=45, y=116)
        base.add_limb(rot((0.0, 86.0, 59.0)), rot((0.0, 116.0, 45.0)), 7.4, 6.0, sides=6, uv_side=UV_PRIMARY, uv_cap=UV_METAL)
        # Segment D: Arch Shoulder (z=45, y=116) -> Crown Emitter Node (z=24, y=132)
        base.add_limb(rot((0.0, 116.0, 45.0)), rot((0.0, 132.0, 24.0)), 5.8, 4.2, sides=6, uv_side=UV_METAL, uv_cap=UV_TEAM)

        # Outer sweeping armored dorsal ridge blade (dramatic gothic-sci-fi silhouette!)
        base.add_blade(rot((0.0, 26.0, 70.0)), rot((0.0, 92.0, 67.5)), width=12.0, thickness=5.5, normal_hint=rot((1.0, 0.0, 0.0)), uv_rect=UV_TEAM)
        base.add_blade(rot((0.0, 86.0, 66.5)), rot((0.0, 142.0, 32.0)), width=11.0, thickness=4.8, normal_hint=rot((1.0, 0.0, 0.0)), uv_rect=UV_TEAM)

        # Secondary flying-buttress brace strut anchoring outer flank to elbow
        base.add_limb(rot((0.0, 10.0, 73.0)), rot((0.0, 64.0, 64.5)), 4.6, 3.6, sides=6, uv_side=UV_METAL, uv_cap=UV_METAL)
        # Twin inner deck stabilizer struts bracing sanctuary deck to pylon knee
        for sx in (-6.5, 6.5):
            base.add_limb(rot((sx, 22.0, 45.0)), rot((sx * 0.7, 50.0, 58.0)), 3.2, 2.6, sides=6, uv_side=UV_METAL)

        # Radiant plasma energy conduit running up the inner face of every pylon
        base.add_limb(rot((0.0, 25.0, 52.5)), rot((0.0, 55.0, 55.5)), 2.5, 2.3, sides=6, uv_side=UV_GLOW, uv_cap=UV_GLOW)
        base.add_limb(rot((0.0, 55.0, 55.5)), rot((0.0, 85.0, 52.0)), 2.3, 2.1, sides=6, uv_side=UV_GLOW, uv_cap=UV_GLOW)
        base.add_limb(rot((0.0, 85.0, 52.0)), rot((0.0, 113.0, 40.0)), 2.1, 1.9, sides=6, uv_side=UV_GLOW, uv_cap=UV_GLOW)
        base.add_limb(rot((0.0, 113.0, 40.0)), rot((0.0, 128.0, 23.0)), 1.9, 1.6, sides=6, uv_side=UV_GLOW, uv_cap=UV_GLOW)

        # Mid-elevation inward magnetic containment projector horn aimed at singularity
        base.add_limb(rot((0.0, 78.0, 57.0)), rot((0.0, 78.0, 49.5)), 4.5, 2.8, sides=6, uv_side=UV_METAL, uv_cap=UV_GLOW)
        base.add_octahedron(2.8, 3.2, center=rot((0.0, 78.0, 48.2)), uv_rect=UV_GLOW)

        # Crown apex emitter spire & glowing singularity focal crystal (peaks at y=142)
        base.add_tapered_box(
            -5.2, 5.2, 20.0, 30.0, 127.0,
            -3.4, 3.4, 21.0, 28.0, 138.0,
            uv_side=UV_PRIMARY, uv_top=UV_TEAM, transform=rot,
        )
        base.add_limb(rot((0.0, 130.0, 22.0)), rot((0.0, 120.0, 14.0)), 2.6, 1.2, sides=6, uv_side=UV_GLOW, uv_cap=UV_GLOW)
        base.add_cone(6, 3.2, 138.0, 142.0, center=(0.0, 0.0, 24.5), uv_side=UV_GLOW, uv_cap=UV_METAL, transform=rot)

    # Upper octagonal stabilizer crown halo linking the 4 cathedral arches at y=129
    base.add_ring(
        16,
        major_r=26.5,
        minor_rx=4.2,
        minor_ry=4.6,
        center=(0.0, 129.0, 0.0),
        uv_outer=UV_METAL,
        uv_inner=UV_GLOW,
        uv_cap=UV_TEAM,
    )

    # ------------------------------------------------------------------
    # 4. Three Nested Multi-Axis Gyroscopic Gimbal Rings (centered at CORE_Y=78)
    #    Non-colliding concentric spherical shells:
    #      gimbal_outer: r=41 (extent 44.5, clears pylons at r>=49.5) -> spins Y
    #      gimbal_mid:   r=32.5 (extent 35.5, clears outer inner 38.5) -> spins X
    #      gimbal_inner: r=24.0 (extent 26.8, clears mid inner 29.8)   -> spins Z
    #      singularity:  r=13.5..17.5 (clears inner inner 21.5)        -> spins Y
    # ------------------------------------------------------------------
    gimbal_outer = PieceMesh("gimbal_outer", (0.0, CORE_Y, 0.0))
    tilt_outer = _rot_x_tf(math.radians(22.0))
    gimbal_outer.add_ring(
        24,
        major_r=41.0,
        minor_rx=4.4,
        minor_ry=5.2,
        uv_outer=UV_PRIMARY,
        uv_inner=UV_GLOW,
        uv_cap=UV_TEAM,
        transform=tilt_outer,
    )
    # 4 armored field-coil stabilizer pods on outer gimbal
    for k in range(4):
        ang = k * (math.pi * 0.5)
        tf = compose_tf(_rot_y_tf(ang), tilt_outer)
        gimbal_outer.add_box(
            -4.2, 4.2, -4.0, 4.0, 38.0, 44.5,
            uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_GLOW, transform=tf,
        )
        gimbal_outer.add_octahedron(2.8, 3.6, center=(0.0, 0.0, 45.2), uv_rect=UV_GLOW, transform=tf)

    gimbal_mid = PieceMesh("gimbal_mid", (0.0, CORE_Y, 0.0))
    # Vertical ring tilted in XY/YZ so spinning around x_axis sweeps full 3D sphere
    tilt_mid = compose_tf(_rot_x_tf(math.radians(90.0)), _rot_y_tf(math.radians(32.0)))
    gimbal_mid.add_ring(
        24,
        major_r=32.5,
        minor_rx=3.6,
        minor_ry=4.4,
        uv_outer=UV_METAL,
        uv_inner=UV_GLOW,
        uv_cap=UV_PRIMARY,
        transform=tilt_mid,
    )
    for k in range(6):
        ang = k * (math.pi / 3.0)
        tf = compose_tf(_rot_y_tf(ang), tilt_mid)
        gimbal_mid.add_box(
            -2.8, 2.8, -3.2, 3.2, 30.2, 35.2,
            uv_side=UV_TEAM, uv_top=UV_GLOW, transform=tf,
        )

    gimbal_inner = PieceMesh("gimbal_inner", (0.0, CORE_Y, 0.0))
    # Oriented in YZ plane so spinning around z_axis tumbles orthogonally inside gimbal_mid
    tilt_inner = _rot_z_tf(math.radians(90.0))
    gimbal_inner.add_ring(
        20,
        major_r=24.0,
        minor_rx=3.0,
        minor_ry=3.4,
        uv_outer=UV_TEAM,
        uv_inner=UV_GLOW,
        uv_cap=UV_GLOW,
        transform=tilt_inner,
    )
    for k in range(4):
        ang = k * (math.pi * 0.5)
        tf = compose_tf(_rot_y_tf(ang), tilt_inner)
        gimbal_inner.add_octahedron(2.6, 3.4, center=(0.0, 0.0, 24.0), uv_rect=UV_GLOW, transform=tf)

    # ------------------------------------------------------------------
    # 5. Suspended Radiant Singularity Core Orb
    # ------------------------------------------------------------------
    singularity = PieceMesh("singularity", (0.0, CORE_Y, 0.0))
    # Radiant violet-white singularity core sphere
    singularity.add_ellipsoid(13.0, 13.0, 13.0, lat_segs=8, lon_segs=14, uv_rect=UV_GLOW)
    # Dark obsidian-violet gravitational lensing equator & accretion blades
    singularity.add_ring(
        16,
        major_r=16.5,
        minor_rx=2.4,
        minor_ry=1.6,
        uv_outer=UV_GLOW,
        uv_inner=UV_METAL,
        uv_cap=UV_GLOW,
        transform=_rot_x_tf(math.radians(16.0)),
    )
    for k in range(4):
        ang = k * (math.pi * 0.5)
        rot = _rot_y_tf(ang)
        singularity.add_blade(
            rot((0.0, -16.5, 0.0)),
            rot((0.0, 16.5, 0.0)),
            width=5.0,
            thickness=2.4,
            normal_hint=rot((1.0, 0.0, 0.0)),
            uv_rect=UV_PRIMARY,
        )

    base.children.extend([gimbal_outer, gimbal_mid, gimbal_inner, singularity])
    return base


def build_unitdef_lua() -> str:
    yardmap = " ".join(["oooooooooo"] * 10)
    return f'''return {{
\t{UNIT_ID} = {{
\t\tactivatewhenbuilt = true,
\t\tbuildangle = 4096,
\t\tbuildpic = "{UNIT_ID}.dds",
\t\tbuildtime = 5200000,
\t\tcanrepeat = false,
\t\tcollisionvolumeoffsets = "0 71 0",
\t\tcollisionvolumescales = "152 142 152",
\t\tcollisionvolumetype = "CylY",
\t\tenergycost = 1800000,
\t\tenergymake = 70000,
\t\tenergystorage = 300000,
\t\texplodeas = "ScavComBossExplo",
\t\tfootprintx = 10,
\t\tfootprintz = 10,
\t\thealth = 55000,
\t\tmaxacc = 0,
\t\tmaxdec = 0,
\t\tmaxslope = 15,
\t\tmaxwaterdepth = 0,
\t\tmetalcost = 195000,
\t\tobjectname = "{UNIT_ID}.s3o",
\t\tscript = "{UNIT_ID}.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "ScavComBossExplo",
\t\tsightdistance = 520,
\t\tyardmap = "{yardmap}",
\t\tcustomparams = {{
\t\t\tmodel_author = "Within Reason",
\t\t\tremovestop = true,
\t\t\tremovewait = true,
\t\t\ttechlevel = 4,
\t\t\tunitgroup = "energy",
\t\t}},
\t\tsounds = {{
\t\t\tcanceldestruct = "cancel2",
\t\t\tunderattack = "warning1",
\t\t\tcount = {{
\t\t\t\t[1] = "count6",
\t\t\t\t[2] = "count5",
\t\t\t\t[3] = "count4",
\t\t\t\t[4] = "count3",
\t\t\t\t[5] = "count2",
\t\t\t\t[6] = "count1",
\t\t\t}},
\t\t\tselect = {{
\t\t\t\t[1] = "fusion1",
\t\t\t}},
\t\t}},
\t}},
}}
'''


def build_lus_lua() -> str:
    return '''local base = piece("base")
local singularity = piece("singularity")
local gimbal_outer = piece("gimbal_outer")
local gimbal_mid = piece("gimbal_mid")
local gimbal_inner = piece("gimbal_inner")

function script.Create()
\tSpin(gimbal_outer, y_axis, math.rad(28))
\tSpin(gimbal_mid, x_axis, math.rad(-46))
\tSpin(gimbal_inner, z_axis, math.rad(72))
\tSpin(singularity, y_axis, math.rad(-110))
end

function script.Killed(recentDamage, maxHealth)
\tExplode(singularity, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(gimbal_inner, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(gimbal_mid, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(gimbal_outer, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
'''


def build_manifest() -> dict:
    return {
        "id": UNIT_ID,
        "name": "Singularity Reactor",
        "kind": "building",
        "category": "economy",
        "description": "T4 zero-point singularity powerhouse (+70,000 E/s, 300k E storage; cataclysmic blast)",
        "author": "Within Reason",
        "modes": ["standard"],
        "tags": ["t4", "energy", "singularity", "fusion", "experimental", "economy"],
        "builders": {
            "commander": ["armcom", "corcom", "legcom"],
            "t2": [
                "armack", "corack", "legack",
                "armacv", "coracv", "legacv",
                "armaca", "coraca", "legaca",
            ],
        },
        "options": [
            {
                "key": "commander_buildable",
                "type": "bool",
                "label": "Commander can build directly",
                "default": False,
                "effect": {"kind": "builder_group", "group": "commander"},
            },
            {
                "key": "t2_constructors",
                "type": "bool",
                "label": "T2 constructors can build",
                "default": True,
                "effect": {"kind": "builder_group", "group": "t2"},
            },
            {
                "key": "cost_mult",
                "type": "number",
                "label": "Cost multiplier",
                "min": 0.25,
                "max": 3.0,
                "step": 0.05,
                "default": 1.0,
                "effect": {
                    "kind": "unitdef_scale",
                    "fields": ["metalcost", "energycost", "buildtime"],
                },
            },
            {
                "key": "health_mult",
                "type": "number",
                "label": "Health multiplier",
                "min": 0.25,
                "max": 4.0,
                "step": 0.05,
                "default": 1.0,
                "effect": {"kind": "unitdef_scale", "fields": ["health"]},
            },
            {
                "key": "energy_mult",
                "type": "number",
                "label": "Energy output multiplier",
                "min": 0.25,
                "max": 4.0,
                "step": 0.05,
                "default": 1.0,
                "effect": {"kind": "unitdef_scale", "fields": ["energymake"]},
            },
        ],
    }


def main() -> None:
    root = build_model()
    s3o_path = UNIT_DIR / "objects3d" / f"{UNIT_ID}.s3o"
    tex1_name = f"{UNIT_ID}_1.png"
    tex2_name = f"{UNIT_ID}_2.png"

    write_s3o(
        s3o_path,
        root,
        tex1_name=tex1_name,
        tex2_name=tex2_name,
        radius=96.0,
        height=142.0,
        mid=(0.0, 62.0, 0.0),
    )
    t1_path, t2_path = generate_moba_textures(
        unit_id=UNIT_ID,
        pack_dir=UNIT_DIR,
        primary_rgb=PRIMARY_RGB,
        secondary_rgb=SECONDARY_RGB,
        glow_rgb=GLOW_RGB,
        metal_rgb=METAL_RGB,
        style="hextech",
        use_teamcolor=True,
    )
    dds_path = render_build_icon_dds(
        unit_id=UNIT_ID,
        root=root,
        accent_rgb=ICON_ACCENT_RGB,
        tex1_path=t1_path,
        tex2_path=t2_path,
        pack_dir=UNIT_DIR,
        badge="T4",
    )

    unitdef_path = UNIT_DIR / "units" / f"{UNIT_ID}.lua"
    unitdef_path.parent.mkdir(parents=True, exist_ok=True)
    unitdef_path.write_text(build_unitdef_lua(), encoding="utf-8")

    lus_path = UNIT_DIR / "scripts" / f"{UNIT_ID}.lua"
    lus_path.parent.mkdir(parents=True, exist_ok=True)
    lus_path.write_text(build_lus_lua(), encoding="utf-8")

    manifest_path = UNIT_DIR / "unit.json"
    manifest_path.write_text(json.dumps(build_manifest(), indent=2) + "\n", encoding="utf-8")

    info = validate_s3o(s3o_path, expected_tex1=tex1_name, expected_tex2=tex2_name)
    print(f"[{UNIT_ID}] {info['summary']}")
    print(f"  pieces: {info['pieces']}")
    print(f"  tex1={t1_path.name}, tex2={t2_path.name}, icon={dds_path.name}")


if __name__ == "__main__":
    main()
