#!/usr/bin/env python3
"""
Procedural 3D asset, texture, build icon, UnitDef, LUS, and manifest generator
for `zzz_eco_t4_matter_synthesizer` (Quantum Matter Synthesizer — T4 Economy Megastructure).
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

UNIT_ID = "zzz_eco_t4_matter_synthesizer"

# Palette: Forged gunmetal-indigo, gold-platinum team bands, incandescent solar-gold glow, dark tungsten
PRIMARY_RGB = (52, 54, 70)
SECONDARY_RGB = (192, 188, 168)
GLOW_RGB = (255, 206, 68)
METAL_RGB = (32, 34, 42)
ICON_ACCENT_RGB = (255, 206, 68)


def _rot_y_tf(ang: float):
    return lambda p: _rot_y(p, ang)


def build_model() -> PieceMesh:
    """Build the 8x8 (128x128 elmo, ~108 elmo tall) Quantum Matter Synthesizer."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # ------------------------------------------------------------------
    # 1. Wide Armored Hexagonal Deck & Sunken Crucible Well (128x128)
    # ------------------------------------------------------------------
    # Tier 0: Heavy dark tungsten hexagonal plinth
    base.add_prism(6, 60.0, 57.5, 0.0, 7.0, uv_side=UV_METAL, uv_cap=UV_PRIMARY)
    # Tier 1: Sloped forged gunmetal-indigo main deck
    base.add_prism(6, 54.5, 48.0, 7.0, 16.0, uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY)
    # Tier 2: Central crucible collar
    base.add_prism(12, 36.0, 33.5, 16.0, 22.0, uv_side=UV_METAL, uv_cap=UV_PRIMARY)
    # Glowing crucible aperture halo
    base.add_ring(
        18,
        major_r=22.0,
        minor_rx=4.2,
        minor_ry=3.4,
        center=(0.0, 22.5, 0.0),
        uv_outer=UV_METAL,
        uv_inner=UV_GLOW,
        uv_cap=UV_GLOW,
    )

    # ------------------------------------------------------------------
    # 2. Six Radiating Induction Buttresses & Coolant Manifolds
    # ------------------------------------------------------------------
    for i in range(6):
        ang = i * (math.pi / 3.0)
        rot = _rot_y_tf(ang)
        is_primary_tower = (i % 2 == 0)

        # Heavy sloped induction buttress rib radiating outward
        base.add_tapered_box(
            -8.5, 8.5, 34.0, 58.0, 2.0,
            -6.2, 6.2, 36.0, 51.0, 28.0,
            uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_TEAM, transform=rot,
        )
        # Rising induction spine leaning slightly inward over the lower rotor
        top_y = 60.0 if is_primary_tower else 44.0
        top_z = 40.0 if is_primary_tower else 43.0
        base.add_limb(rot((0.0, 24.0, 44.5)), rot((0.0, top_y, top_z)), 6.0, 4.2, sides=6, uv_side=UV_PRIMARY, uv_cap=UV_METAL)
        # Outer armored fin blade
        base.add_blade(
            rot((0.0, 16.0, 53.0)),
            rot((0.0, top_y + 5.0, top_z + 4.5)),
            width=8.5,
            thickness=3.6,
            normal_hint=rot((1.0, 0.0, 0.0)),
            uv_rect=UV_TEAM,
        )
        # Glowing solar-gold plasma induction strip facing the central forge
        base.add_limb(rot((0.0, 24.0, 38.0)), rot((0.0, top_y - 3.0, top_z - 3.6)), 2.0, 1.5, sides=6, uv_side=UV_GLOW, uv_cap=UV_GLOW)
        if is_primary_tower:
            # Capacitor crown on the 3 primary anchor towers
            base.add_octahedron(4.0, 5.5, center=rot((0.0, top_y + 4.0, top_z)), uv_rect=UV_GLOW)

        # Coolant manifold pipes & cylindrical heat-exchanger drum linking adjacent buttresses
        next_ang = (i + 1) * (math.pi / 3.0)
        mid_ang = 0.5 * (ang + next_ang)
        mid_rot = _rot_y_tf(mid_ang)
        p_a = _rot_y((0.0, 19.0, 46.5), ang + 0.14)
        p_b = _rot_y((0.0, 19.0, 46.5), next_ang - 0.14)
        p_a2 = _rot_y((0.0, 13.0, 49.5), ang + 0.14)
        p_b2 = _rot_y((0.0, 13.0, 49.5), next_ang - 0.14)
        base.add_limb(p_a, p_b, 2.8, 2.8, sides=8, uv_side=UV_METAL, uv_cap=UV_METAL)
        base.add_limb(p_a2, p_b2, 2.4, 2.4, sides=8, uv_side=UV_METAL, uv_cap=UV_METAL)
        # Vertical coolant canister at midpoint between buttresses
        base.add_prism(
            8, 6.2, 6.2, 8.0, 26.0,
            center=mid_rot((0.0, 0.0, 43.0)),
            uv_side=UV_METAL, uv_cap=UV_TEAM,
        )
        base.add_ring(
            12,
            major_r=6.5,
            minor_rx=1.4,
            minor_ry=2.2,
            center=mid_rot((0.0, 18.0, 43.0)),
            uv_outer=UV_GLOW,
            uv_inner=UV_METAL,
            uv_cap=UV_GLOW,
        )

    # ------------------------------------------------------------------
    # 3. Elevating Quantum Lattice Column (`core`)
    # ------------------------------------------------------------------
    core = PieceMesh("core", (0.0, 20.0, 0.0))
    # Incandescent solar-gold central quantum column
    core.add_prism(6, 11.0, 9.2, 0.0, 56.0, uv_side=UV_GLOW, uv_cap=UV_GLOW)
    # Four dark tungsten hexagonal lattice containment collars
    for cy in (8.0, 24.0, 40.0, 54.0):
        core.add_ring(
            6,
            major_r=12.6,
            minor_rx=2.6,
            minor_ry=3.0,
            center=(0.0, cy, 0.0),
            uv_outer=UV_METAL,
            uv_inner=UV_GLOW,
            uv_cap=UV_TEAM,
        )
    # Six helical/diagonal quantum cage struts climbing the lattice column
    for i in range(6):
        a0 = i * (math.pi / 3.0)
        a1 = a0 + math.pi / 3.0
        core.add_limb(
            (math.cos(a0) * 13.0, 8.0, math.sin(a0) * 13.0),
            (math.cos(a1) * 12.6, 54.0, math.sin(a1) * 12.6),
            1.4, 1.4, sides=5, uv_side=UV_METAL,
        )
    # Crown synthesis crystal at top of column
    core.add_octahedron(11.5, 14.5, center=(0.0, 67.0, 0.0), uv_rect=UV_GLOW)
    core.add_cone(6, 5.2, 74.0, 82.0, uv_side=UV_TEAM, uv_cap=UV_METAL)

    # ------------------------------------------------------------------
    # 4. Lower Rotating Collector Turbine (`rotor_low`, spins +Y)
    # ------------------------------------------------------------------
    rotor_low = PieceMesh("rotor_low", (0.0, 34.0, 0.0))
    # Inner heavy magnetic drive ring
    rotor_low.add_ring(
        18,
        major_r=22.5,
        minor_rx=4.4,
        minor_ry=5.8,
        uv_outer=UV_METAL,
        uv_inner=UV_GLOW,
        uv_cap=UV_PRIMARY,
    )
    # Outer collector shroud rail
    rotor_low.add_ring(
        18,
        major_r=33.5,
        minor_rx=3.2,
        minor_ry=4.0,
        uv_outer=UV_TEAM,
        uv_inner=UV_PRIMARY,
        uv_cap=UV_METAL,
    )
    # 6 swept turbine collector vanes with glowing induction coils
    for i in range(6):
        ang = i * (math.pi / 3.0)
        rot = _rot_y_tf(ang)
        rotor_low.add_blade(
            rot((0.0, 0.0, 22.0)),
            rot((4.0, 2.5, 36.5)),
            width=7.2,
            thickness=2.8,
            normal_hint=rot((0.35, 0.94, 0.0)),
            uv_rect=UV_PRIMARY,
        )
        rotor_low.add_box(
            -2.4, 2.4, -3.4, 3.4, 24.0, 32.0,
            uv_side=UV_GLOW, uv_top=UV_GLOW, transform=rot,
        )

    # ------------------------------------------------------------------
    # 5. Upper Counter-Rotating Magnetic Forge Crown (`rotor_high`, spins -Y)
    #    Crowned by 3 massive inward-angled emitter needles peaking at y=108
    # ------------------------------------------------------------------
    rotor_high = PieceMesh("rotor_high", (0.0, 72.0, 0.0))
    # Main upper magnetic forge ring
    rotor_high.add_ring(
        18,
        major_r=27.5,
        minor_rx=5.0,
        minor_ry=6.2,
        uv_outer=UV_PRIMARY,
        uv_inner=UV_GLOW,
        uv_cap=UV_TEAM,
    )
    # Upper focusing accelerator halo
    rotor_high.add_ring(
        12,
        major_r=21.5,
        minor_rx=3.4,
        minor_ry=3.6,
        center=(0.0, 12.0, 0.0),
        uv_outer=UV_METAL,
        uv_inner=UV_GLOW,
        uv_cap=UV_TEAM,
    )
    # 3 massive inward-angled emitter needles (0, 120, 240 deg) -> world y = 72 + 36 = 108
    for i in range(3):
        ang = i * (2.0 * math.pi / 3.0)
        rot = _rot_y_tf(ang)
        # Armored pylon base mounted to forge crown ring
        rotor_high.add_tapered_box(
            -5.2, 5.2, 23.0, 33.0, -4.0,
            -3.8, 3.8, 21.0, 29.0, 15.0,
            uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_TEAM, transform=rot,
        )
        # Sweeping inward emitter needle spine
        rotor_high.add_limb(rot((0.0, 12.0, 25.5)), rot((0.0, 27.0, 15.0)), 4.0, 2.4, sides=6, uv_side=UV_METAL, uv_cap=UV_METAL)
        # Sharp glowing solar-gold needle tip focusing above the quantum lattice column
        rotor_high.add_limb(rot((0.0, 27.0, 15.0)), rot((0.0, 36.0, 7.5)), 2.2, 0.5, sides=6, uv_side=UV_GLOW, uv_cap=UV_GLOW)
        # Outer sweeping gold-platinum crown crest fin
        rotor_high.add_blade(
            rot((0.0, 4.0, 32.5)),
            rot((0.0, 33.0, 16.5)),
            width=7.5,
            thickness=2.6,
            normal_hint=rot((1.0, 0.0, 0.0)),
            uv_rect=UV_TEAM,
        )
    # 3 intermediate counterbalance capacitor pods at 60, 180, 300 deg
    for i in range(3):
        ang = math.pi / 3.0 + i * (2.0 * math.pi / 3.0)
        rot = _rot_y_tf(ang)
        rotor_high.add_box(
            -3.2, 3.2, -3.5, 4.5, 25.0, 31.5,
            uv_side=UV_METAL, uv_top=UV_GLOW, uv_front=UV_GLOW, transform=rot,
        )

    base.children.extend([core, rotor_low, rotor_high])
    return base


def build_unitdef_lua() -> str:
    yardmap = " ".join(["oooooooo"] * 8)
    return f'''return {{
\t{UNIT_ID} = {{
\t\tactivatewhenbuilt = true,
\t\tbuildangle = 4096,
\t\tbuildpic = "{UNIT_ID}.dds",
\t\tbuildtime = 760000,
\t\tcanrepeat = false,
\t\tcollisionvolumeoffsets = "0 54 0",
\t\tcollisionvolumescales = "120 108 116",
\t\tcollisionvolumetype = "CylY",
\t\tenergycost = 1250000,
\t\texplodeas = "customfusionexplo",
\t\tfootprintx = 8,
\t\tfootprintz = 8,
\t\thealth = 12000,
\t\tmaxacc = 0,
\t\tmaxdec = 0,
\t\tmaxslope = 15,
\t\tmaxwaterdepth = 0,
\t\tmetalcost = 22000,
\t\tobjectname = "{UNIT_ID}.s3o",
\t\tscript = "{UNIT_ID}.cob",
\t\tseismicsignature = 0,
\t\tselfdestructas = "advancedFusionExplosionSelfd",
\t\tsightdistance = 440,
\t\tyardmap = "{yardmap}",
\t\tcustomparams = {{
\t\t\tenergyconv_capacity = 17500,
\t\t\tenergyconv_efficiency = 0.021,
\t\t\tmodel_author = "Within Reason",
\t\t\tremovestop = true,
\t\t\tremovewait = true,
\t\t\ttechlevel = 4,
\t\t\tunitgroup = "metal",
\t\t}},
\t\tsounds = {{
\t\t\tactivate = "arm-bld-mm-activate",
\t\t\tcanceldestruct = "cancel2",
\t\t\tdeactivate = "arm-bld-mm-deactivate",
\t\t\tunderattack = "warning1",
\t\t\tworking = "arm-bld-metalmaker",
\t\t\tcount = {{
\t\t\t\t[1] = "count6",
\t\t\t\t[2] = "count5",
\t\t\t\t[3] = "count4",
\t\t\t\t[4] = "count3",
\t\t\t\t[5] = "count2",
\t\t\t\t[6] = "count1",
\t\t\t}},
\t\t\tselect = {{
\t\t\t\t[1] = "metlon1",
\t\t\t}},
\t\t}},
\t}},
}}
'''


def build_converter_cob() -> bytes:
    """Compile a minimal COB v4 script matching this S3O's exact piece hierarchy.

    BAR's stock `game_energy_conversion.lua` calls `Spring.CallCOBScript(uID, "MMStatus", 0, 1|0)`,
    which requires a COB script in Recoil (calling it on an LUS unit throws a Lua runtime error).
    """
    import struct

    pieces = ["base", "core", "rotor_low", "rotor_high"]
    core_idx = pieces.index("core")
    rlow_idx = pieces.index("rotor_low")
    rhigh_idx = pieces.index("rotor_high")
    LINEAR = 65536
    ANG = 182  # COB angular constant (~65536 / 360)

    def u32(v: int) -> int:
        return v & 0xFFFFFFFF

    code: list[int] = []
    scripts: list[tuple[str, int]] = []

    # Script 0: MMStatus(state)
    scripts.append(("MMStatus", len(code)))
    code += [0x10022000]  # CREATE_LOCAL (local 0 = state)
    code += [0x10021002, 0, 0x10023004, 0]  # static[0] = state
    code += [0x10021002, 0, 0x10066000]  # JUMP_NOT_EQUAL else_addr
    else_patch = len(code)
    code.append(0)
    # Active: elevate core +10 elmos Y, counter-rotate rotors + spin core
    code += [0x10021001, u32(14 * LINEAR), 0x10021001, u32(10 * LINEAR), 0x10001000, core_idx, 1]
    code += [0x10021001, u32(90 * ANG), 0x10021001, u32(135 * ANG), 0x10003000, rlow_idx, 1]
    code += [0x10021001, u32(110 * ANG), 0x10021001, u32(-175 * ANG), 0x10003000, rhigh_idx, 1]
    code += [0x10021001, u32(45 * ANG), 0x10021001, u32(60 * ANG), 0x10003000, core_idx, 1]
    code += [0x10064000]  # JUMP end_addr
    end_patch = len(code)
    code.append(0)
    # Idle: lower core to 0 Y, decelerate rotors and core to stop
    code[else_patch] = len(code)
    code += [0x10021001, u32(10 * LINEAR), 0x10021001, 0, 0x10001000, core_idx, 1]
    code += [0x10021001, u32(60 * ANG), 0x10004000, rlow_idx, 1]
    code += [0x10021001, u32(60 * ANG), 0x10004000, rhigh_idx, 1]
    code += [0x10021001, u32(30 * ANG), 0x10004000, core_idx, 1]
    code[end_patch] = len(code)
    code += [0x10021001, 0, 0x10065000]  # return 0

    # Script 1: Create()
    scripts.append(("Create", len(code)))
    code += [0x10021001, 0, 0x10023004, 0]  # static[0] = 0
    code += [0x10021001, 0, 0x10065000]  # return 0

    # Script 2: Killed(severity, corpsetype)
    scripts.append(("Killed", len(code)))
    code += [0x10022000, 0x10022000]  # local 0 = severity, local 1 = corpsetype
    for p_idx in range(len(pieces)):
        code += [0x10021001, 0xA0, 0x10071000, p_idx]  # EXPLODE (BITMAPONLY | NOHEATCLOUD)
    code += [0x10021001, 0, 0x10023002, 1]  # corpsetype = 0
    code += [0x10021002, 1, 0x10065000]  # return corpsetype

    n_scripts = len(scripts)
    n_pieces = len(pieces)
    off_code = 44
    off_script_ptrs = off_code + 4 * len(code)
    off_script_names = off_script_ptrs + 4 * n_scripts
    off_piece_names = off_script_names + 4 * n_scripts
    off_names = off_piece_names + 4 * n_pieces

    name_buf = bytearray()
    script_name_offs: list[int] = []
    for name, _ in scripts:
        script_name_offs.append(off_names + len(name_buf))
        name_buf.extend(name.encode("ascii") + b"\x00")
    piece_name_offs: list[int] = []
    for pname in pieces:
        piece_name_offs.append(off_names + len(name_buf))
        name_buf.extend(pname.encode("ascii") + b"\x00")

    header = struct.pack(
        "<11i",
        4,  # VersionSignature (COB v4)
        n_scripts,
        n_pieces,
        len(code),
        1,  # NumberOfStaticVars
        0,  # Unknown_2
        off_script_ptrs,
        off_script_names,
        off_piece_names,
        off_code,
        off_names,
    )
    return (
        header
        + struct.pack(f"<{len(code)}I", *code)
        + struct.pack(f"<{n_scripts}i", *(ptr for _, ptr in scripts))
        + struct.pack(f"<{n_scripts}i", *script_name_offs)
        + struct.pack(f"<{n_pieces}i", *piece_name_offs)
        + bytes(name_buf)
    )


def build_manifest() -> dict:
    return {
        "id": UNIT_ID,
        "name": "Quantum Matter Synthesizer",
        "kind": "building",
        "category": "economy",
        "description": "T4 hyper-efficient matter fabricator (17,500 E/s -> 367.5 M/s at 47.6 E/M; hazardous)",
        "author": "Within Reason",
        "modes": ["standard"],
        "tags": ["t4", "metal", "converter", "synthesizer", "experimental", "economy"],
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
                "key": "energyconv_capacity",
                "type": "number",
                "label": "Conversion capacity (E/s)",
                "min": 5000,
                "max": 40000,
                "step": 500,
                "default": 17500,
                "effect": {"kind": "customparam", "param": "energyconv_capacity"},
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
        radius=76.0,
        height=108.0,
        mid=(0.0, 48.0, 0.0),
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

    cob_path = UNIT_DIR / "scripts" / f"{UNIT_ID}.cob"
    cob_path.parent.mkdir(parents=True, exist_ok=True)
    cob_path.write_bytes(build_converter_cob())
    obsolete_lua = UNIT_DIR / "scripts" / f"{UNIT_ID}.lua"
    if obsolete_lua.exists():
        obsolete_lua.unlink()

    manifest_path = UNIT_DIR / "unit.json"
    manifest_path.write_text(json.dumps(build_manifest(), indent=2) + "\n", encoding="utf-8")

    info = validate_s3o(s3o_path, expected_tex1=tex1_name, expected_tex2=tex2_name)
    print(f"[{UNIT_ID}] {info['summary']}")
    print(f"  pieces: {info['pieces']}")
    print(f"  tex1={t1_path.name}, tex2={t2_path.name}, icon={dds_path.name}")


if __name__ == "__main__":
    main()
