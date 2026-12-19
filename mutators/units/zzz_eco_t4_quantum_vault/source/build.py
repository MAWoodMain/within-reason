#!/usr/bin/env python3
"""
Procedural 3D asset, texture, build icon, UnitDef, LUS, and manifest generator
for `zzz_eco_t4_quantum_vault` (Singularity Resource Vault — T4 Economy Megastructure).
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
    _rot_y,
    generate_moba_textures,
    render_build_icon_dds,
    validate_s3o,
    write_s3o,
)

UNIT_ID = "zzz_eco_t4_quantum_vault"

# Palette: Armored charcoal-cobalt, platinum-team plating, vibrant turquoise-gold glow, dark steel
PRIMARY_RGB = (54, 62, 82)
SECONDARY_RGB = (178, 194, 218)
GLOW_RGB = (84, 244, 220)
METAL_RGB = (32, 36, 46)
ICON_ACCENT_RGB = (84, 244, 220)


def _rot_y_tf(ang: float):
    return lambda p: _rot_y(p, ang)


def build_model() -> PieceMesh:
    """Build the 8x8 (128x128 elmo, ~84 elmo tall) Singularity Resource Vault."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # ------------------------------------------------------------------
    # 1. Sloped Heavy Bastion Foundation (footprint 128x128)
    # ------------------------------------------------------------------
    # Lower heavy sloped bunker skirt
    base.add_tapered_box(
        -59.0, 59.0, -59.0, 59.0, 0.0,
        -53.0, 53.0, -53.0, 53.0, 12.0,
        uv_side=UV_METAL, uv_top=UV_PRIMARY, uv_front=UV_PRIMARY,
    )
    # Upper sloped fortress citadel deck
    base.add_tapered_box(
        -50.0, 50.0, -50.0, 50.0, 12.0,
        -42.0, 42.0, -42.0, 42.0, 22.0,
        uv_side=UV_PRIMARY, uv_top=UV_PRIMARY, uv_front=UV_TEAM,
    )
    # Central armored containment well collar & stasis floor emitter
    base.add_prism(8, 23.0, 20.5, 22.0, 30.0, uv_side=UV_METAL, uv_cap=UV_METAL, phase=math.pi / 8.0)
    base.add_ring(
        16,
        major_r=20.0,
        minor_rx=3.8,
        minor_ry=3.2,
        center=(0.0, 30.2, 0.0),
        uv_outer=UV_TEAM,
        uv_inner=UV_GLOW,
        uv_cap=UV_GLOW,
    )
    base.add_prism(8, 13.5, 11.0, 29.0, 33.0, uv_side=UV_GLOW, uv_cap=UV_GLOW, phase=math.pi / 8.0)

    # ------------------------------------------------------------------
    # 2. Four Massive Diagonal Armor Buttresses & Upper Containment Spire
    # ------------------------------------------------------------------
    for k in range(4):
        ang = math.pi * 0.25 + k * (math.pi * 0.5)
        rot = _rot_y_tf(ang)

        # Heavy sloped corner fortress glacis block
        base.add_tapered_box(
            -14.5, 14.5, 36.0, 62.0, 0.0,
            -11.0, 11.0, 34.0, 54.0, 36.0,
            uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_TEAM, transform=rot,
        )
        # Outer dark-steel armor bumper rib
        base.add_tapered_box(
            -7.5, 7.5, 55.0, 65.0, 0.0,
            -5.5, 5.5, 50.0, 58.0, 24.0,
            uv_side=UV_METAL, uv_top=UV_METAL, transform=rot,
        )
        # Upper bastion cap block rising to y=56
        base.add_tapered_box(
            -9.2, 9.2, 34.0, 49.0, 36.0,
            -6.5, 6.5, 31.0, 43.0, 54.0,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_TEAM, transform=rot,
        )
        # Recessed vertical glowing containment status strip on the bastion face
        base.add_box(
            -2.4, 2.4, 14.0, 50.0, 32.5, 36.0,
            uv_side=UV_GLOW, uv_top=UV_GLOW, transform=rot,
        )
        # Inward-pointing stasis field emitter prong aimed at the central crystal
        base.add_limb(rot((0.0, 49.0, 34.0)), rot((0.0, 49.0, 21.5)), 4.0, 2.2, sides=6, uv_side=UV_METAL, uv_cap=UV_GLOW)
        base.add_octahedron(2.4, 2.8, center=rot((0.0, 49.0, 20.5)), uv_rect=UV_GLOW)

        # Heavy angled diagonal strut rising cleanly INSIDE the rotating upper ring (r < 19 at y=68)
        base.add_limb(rot((0.0, 52.0, 35.0)), rot((0.0, 60.0, 18.0)), 4.2, 3.2, sides=6, uv_side=UV_METAL, uv_cap=UV_METAL)
        base.add_limb(rot((0.0, 60.0, 18.0)), rot((0.0, 74.0, 13.5)), 3.2, 2.6, sides=6, uv_side=UV_PRIMARY, uv_cap=UV_METAL)

    # Central upper vault crown spire (r <= 15 so `ring` orbits freely at r=23..30)
    base.add_prism(8, 15.5, 12.5, 72.0, 78.5, uv_side=UV_PRIMARY, uv_cap=UV_TEAM, phase=math.pi / 8.0)
    base.add_cone(8, 8.5, 78.5, 84.0, uv_side=UV_METAL, uv_cap=UV_METAL, phase=math.pi / 8.0)
    base.add_octahedron(3.4, 4.2, center=(0.0, 82.0, 0.0), uv_rect=UV_GLOW)

    # ------------------------------------------------------------------
    # 3. Four Twin-Tiered Liquid-Metal Compression Drums (`drums`)
    # ------------------------------------------------------------------
    drums = PieceMesh("drums", (0.0, 0.0, 0.0))
    for k in range(4):
        ang = k * (math.pi * 0.5)
        rot = _rot_y_tf(ang)
        cx, cz = rot((0.0, 0.0, 35.0))[0], rot((0.0, 0.0, 35.0))[2]

        # Armored base cradle pedestal
        drums.add_prism(8, 15.0, 14.2, 12.0, 18.0, center=(cx, 0.0, cz), uv_side=UV_METAL, uv_cap=UV_METAL)
        # Lower high-pressure compression cylinder
        drums.add_prism(12, 13.2, 13.2, 18.0, 36.0, center=(cx, 0.0, cz), uv_side=UV_PRIMARY, uv_cap=UV_METAL)
        # Lower teamcolor reinforcement collar + glowing fill-gauge band
        drums.add_ring(
            14,
            major_r=13.7,
            minor_rx=1.8,
            minor_ry=3.2,
            center=(cx, 23.0, cz),
            uv_outer=UV_TEAM,
            uv_inner=UV_METAL,
            uv_cap=UV_TEAM,
        )
        drums.add_ring(
            14,
            major_r=13.5,
            minor_rx=1.5,
            minor_ry=2.4,
            center=(cx, 31.0, cz),
            uv_outer=UV_GLOW,
            uv_inner=UV_METAL,
            uv_cap=UV_GLOW,
        )
        # Heavy mid-tier pressure flange
        drums.add_prism(12, 14.5, 14.0, 36.0, 39.5, center=(cx, 0.0, cz), uv_side=UV_METAL, uv_cap=UV_METAL)
        # Upper twin compression drum
        drums.add_prism(12, 11.2, 11.2, 39.5, 53.5, center=(cx, 0.0, cz), uv_side=UV_PRIMARY, uv_cap=UV_METAL)
        drums.add_ring(
            14,
            major_r=11.6,
            minor_rx=1.5,
            minor_ry=2.2,
            center=(cx, 46.5, cz),
            uv_outer=UV_GLOW,
            uv_inner=UV_METAL,
            uv_cap=UV_GLOW,
        )
        # Hemispherical armored pressure dome cap
        drums.add_dome(11.2, 7.2, center=(cx, 53.5, cz), lat_segs=4, lon_segs=12, uv_rect=UV_TEAM)
        # Feeder transfer pipe linking each compression drum directly into central containment well
        drums.add_limb(rot((0.0, 28.0, 24.0)), rot((0.0, 28.0, 17.0)), 3.2, 2.8, sides=8, uv_side=UV_METAL)
        drums.add_limb(rot((0.0, 44.0, 25.0)), rot((0.0, 44.0, 19.0)), 2.4, 2.0, sides=8, uv_side=UV_METAL)
        # Armored outer vertical pressure rib protecting the drum exterior
        drums.add_tapered_box(
            -4.2, 4.2, 46.5, 53.5, 10.0,
            -3.0, 3.0, 44.5, 49.5, 44.0,
            uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_TEAM, transform=rot,
        )

    # ------------------------------------------------------------------
    # 4. Central Suspended Glowing Crystal-Energy Stasis Core (`core`, spins -Y)
    # ------------------------------------------------------------------
    core = PieceMesh("core", (0.0, 49.0, 0.0))
    # Dual interlocking faceted stasis crystals (16-facet jewel silhouette)
    core.add_octahedron(11.5, 18.5, uv_rect=UV_GLOW)
    core.add_octahedron(13.0, 11.0, uv_rect=UV_GLOW, transform=_rot_y_tf(math.pi / 4.0))
    # Twin dark-steel stasis latitude containment bands
    core.add_ring(8, major_r=13.2, minor_rx=1.8, minor_ry=2.0, center=(0.0, 6.5, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_TEAM)
    core.add_ring(8, major_r=13.2, minor_rx=1.8, minor_ry=2.0, center=(0.0, -6.5, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_TEAM)

    # ------------------------------------------------------------------
    # 5. Armored Rotating Sensor/Containment Ring (`ring`, spins +Y)
    # ------------------------------------------------------------------
    ring = PieceMesh("ring", (0.0, 68.0, 0.0))
    ring.add_ring(
        16,
        major_r=25.5,
        minor_rx=4.6,
        minor_ry=5.0,
        uv_outer=UV_PRIMARY,
        uv_inner=UV_GLOW,
        uv_cap=UV_TEAM,
    )
    # 4 armored sensor/containment pods mounted around the outer rim
    for k in range(4):
        ang = k * (math.pi * 0.5)
        rot = _rot_y_tf(ang)
        ring.add_tapered_box(
            -4.6, 4.6, 25.0, 32.0, -3.5,
            -3.4, 3.4, 24.5, 30.0, 4.5,
            uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_GLOW, transform=rot,
        )
        ring.add_blade(
            rot((0.0, 0.0, 29.0)),
            rot((0.0, 5.0, 35.5)),
            width=5.0,
            thickness=2.2,
            normal_hint=rot((1.0, 0.0, 0.0)),
            uv_rect=UV_METAL,
        )

    base.children.extend([drums, core, ring])
    return base


def build_unitdef_lua() -> str:
    yardmap = " ".join(["oooooooo"] * 8)
    return f'''return {{
\t{UNIT_ID} = {{
\t\tbuildangle = 4096,
\t\tbuildpic = "{UNIT_ID}.dds",
\t\tbuildtime = 460000,
\t\tcanrepeat = false,
\t\tcollisionvolumeoffsets = "0 43 0",
\t\tcollisionvolumescales = "118 86 118",
\t\tcollisionvolumetype = "Box",
\t\tenergycost = 340000,
\t\tenergystorage = 1000000,
\t\texplodeas = "advenergystorage",
\t\tfootprintx = 8,
\t\tfootprintz = 8,
\t\thealth = 65000,
\t\tmaxacc = 0,
\t\tmaxdec = 0,
\t\tmaxslope = 15,
\t\tmaxwaterdepth = 0,
\t\tmetalcost = 19500,
\t\tmetalstorage = 250000,
\t\tobjectname = "{UNIT_ID}.s3o",
\t\tscript = "{UNIT_ID}.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "advenergystorageSelfd",
\t\tsightdistance = 360,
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
\t\t\t\t[1] = "storngy1",
\t\t\t}},
\t\t}},
\t}},
}}
'''


def build_lus_lua() -> str:
    return '''local base = piece("base")
local drums = piece("drums")
local core = piece("core")
local ring = piece("ring")

function script.Create()
\tSpin(ring, y_axis, math.rad(34))
\tSpin(core, y_axis, math.rad(-58))
end

function script.Killed(recentDamage, maxHealth)
\tExplode(core, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(ring, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(drums, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
'''


def build_manifest() -> dict:
    return {
        "id": UNIT_ID,
        "name": "Singularity Resource Vault",
        "kind": "building",
        "category": "economy",
        "description": "T4 fortress-grade mega-reserve (1.0M E + 250k M storage, 65k HP)",
        "author": "Within Reason",
        "modes": ["standard"],
        "tags": ["t4", "storage", "vault", "energy", "metal", "experimental", "economy"],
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
                "key": "storage_mult",
                "type": "number",
                "label": "Storage capacity multiplier",
                "min": 0.25,
                "max": 4.0,
                "step": 0.05,
                "default": 1.0,
                "effect": {
                    "kind": "unitdef_scale",
                    "fields": ["energystorage", "metalstorage"],
                },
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
        radius=74.0,
        height=84.0,
        mid=(0.0, 38.0, 0.0),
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
