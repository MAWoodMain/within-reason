#!/usr/bin/env python3
"""
Master generator & verifier for the Within Reason BAR MOBA Mode mutator pack
(`mutators/moba-rift/`).

Generates/assembles:
  - All 8 structures (Nexus, Fountain Dais, Inhibitor, T1/T2/T3/Nexus Turrets, Stealth Ward)
  - All 5 lane minions & Herald Siege Ram
  - All 10 neutral Gaia jungle camp monsters
  - All 5 river & epic boss units (Scuttle, Vision Shrine, Drake, Herald, Baron)
  - Class-themed Champion Commanders (models/LUS/atlases and Lv 1-10 UnitDefs)
  - `language/en/zzz_moba.json` (unit display names & tooltips)
  - `pack.json` (kind: "mode" manifest consumed by MutatorService)

Usage:
  python3 scripts/generate-moba-mutator.py
  python3 scripts/generate-moba-mutator.py --previews /path/to/preview_dir
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any, Dict, List, Tuple

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from scripts.moba_assets import (  # noqa: E402
    build_commanders,
    build_epics,
    build_jungle,
    build_minions,
    build_structures,
)
from scripts.moba_assets.s3o_lib import validate_s3o  # noqa: E402

PACK_DIR = ROOT_DIR / "mutators" / "moba-rift"

VALID_CATEGORIES = {
    "economy",
    "defense",
    "ground",
    "air",
    "naval",
    "experimental",
    "utility",
}

REQUIRED_LUA_FILES = [
    "luarules/configs/moba_rift_layout.lua",
    "luarules/configs/moba_champions_and_items.lua",
    "luarules/gadgets/zzz_moba_core.lua",
    "luarules/gadgets/zzz_moba_respawn.lua",
    "luarules/gadgets/zzz_moba_waves.lua",
    "luarules/gadgets/zzz_moba_jungle.lua",
    "luarules/gadgets/zzz_moba_leveling.lua",
    "luarules/gadgets/zzz_moba_champions.lua",
    "luarules/gadgets/zzz_moba_shop.lua",
    "luarules/gadgets/zzz_moba_bot_ai.lua",
    "luarules/gadgets/zzz_moba_silence_bar_audio.lua",
    "luaui/widgets/gui_moba_clean_mode.lua",
    "luaui/widgets/gui_moba_hud.lua",
    "luaui/widgets/gui_moba_banners.lua",
    "luaui/widgets/gui_moba_minimap.lua",
    "luaui/widgets/gfx_moba_fountain.lua",
    "luaui/widgets/gui_moba_actionbar.lua",
    "luaui/widgets/gui_moba_shop.lua",
    "luaui/include/moba_item_icon.lua",
    "luaui/include/moba_widget_rules.lua",
    "luaui/widgets/snd_moba_audio.lua",
    "luaui/widgets/gui_chat.lua",
    "luaui/widgets/gui_advplayerslist.lua",
    "luaui/widgets/gui_advplayerslist_unittotals.lua",
]


UNIT_DISPLAY_METADATA: Dict[str, Tuple[str, str, str, str]] = {
    # Structures
    "zzz_moba_nexus": ("Nexus", "building", "utility", "Core team objective — destroy the enemy Nexus to win the match."),
    "zzz_moba_fountain": ("Nexus Obelisk", "building", "defense", "Invulnerable Fountain Obelisk — heals allies and vaporizes enemy divers."),
    "zzz_moba_inhibitor": ("Inhibitor", "building", "utility", "Lane Inhibitor — spawns allied minion waves; destroying it unlocks enemy Super Minions for 5:00."),
    "zzz_moba_turret_t1": ("Outer Turret", "building", "defense", "Tier 1 Outer Lane Turret with early-game Turret Plating."),
    "zzz_moba_turret_t2": ("Inner Turret", "building", "defense", "Tier 2 Inner Lane Turret — invulnerable while Outer Turret stands."),
    "zzz_moba_turret_t3": ("Inhibitor Turret", "building", "defense", "Tier 3 Inhibitor Turret guarding the base entrance."),
    "zzz_moba_turret_nexus": ("Nexus Turret", "building", "defense", "Twin Guardian Turret protecting the Nexus."),
    "zzz_moba_ward": ("Stealth Ward", "building", "utility", "Cloaked ward with 720 sight and 780 radar for 150s. Limit 3, or 4 for Vanguard Support."),
    # Lane Minions & Siege Ram
    "zzz_moba_minion_melee": ("Melee Minion", "unit", "ground", "Frontline armored lane brawler (3 per wave)."),
    "zzz_moba_minion_caster": ("Caster Minion", "unit", "ground", "Ranged arcane backline lane minion (3 per wave)."),
    "zzz_moba_minion_cannon": ("Siege Cannon Minion", "unit", "ground", "Heavy wheeled siege cannon dealing bonus damage to turrets."),
    "zzz_moba_minion_super": ("Super Minion", "unit", "ground", "Massive armored juggernaut spawned when an enemy Inhibitor falls."),
    "zzz_moba_herald_ram": ("Rift Herald Siege Ram", "unit", "ground", "Allied void-armored siege ram charging down the nearest lane into turrets."),
    # Standard Jungle Camps
    "zzz_moba_red_buff": ("Red Brambleback", "unit", "ground", "Neutral jungle sentinel — grants Crest of Cinders (+20% damage, burn DoT, HP regen)."),
    "zzz_moba_blue_buff": ("Blue Sentinel", "unit", "ground", "Neutral runic stone golem — grants Crest of Insight (-25% reload, +35% build speed, +E/s)."),
    "zzz_moba_raptor_big": ("Crimson Raptor", "unit", "ground", "Feathered alpha jungle predator guarding the Raptor camp."),
    "zzz_moba_raptor_small": ("Raptor Chick", "unit", "ground", "Agile Crimson Raptor pack member."),
    "zzz_moba_wolf_big": ("Greater Murk Wolf", "unit", "ground", "Two-headed shadow alpha wolf leading the Murk Wolf camp."),
    "zzz_moba_wolf_small": ("Murk Wolf", "unit", "ground", "Fast shadow pack wolf."),
    "zzz_moba_krug_big": ("Ancient Krug", "unit", "ground", "Heavy volcanic rock golem that splits into two Krugs on death."),
    "zzz_moba_krug_med": ("Krug", "unit", "ground", "Medium stone golem that splits into two Mini Krugs on death."),
    "zzz_moba_krug_small": ("Mini Krug", "unit", "ground", "Small rocky jungle beetle split from a Krug."),
    "zzz_moba_gromp": ("Gromp", "unit", "ground", "Giant bioluminescent ranged swamp toad — restores killer HP on death."),
    # River & Epic Monsters
    "zzz_moba_scuttle": ("Rift Scuttler", "unit", "ground", "Peaceful river crab that flees when attacked and leaves a Speed & Vision Shrine."),
    "zzz_moba_scuttle_shrine": ("Speed & Vision Shrine", "building", "utility", "River shrine granting vision and +28% movement speed to allies for 75s."),
    "zzz_moba_drake": ("Elemental Drake", "unit", "experimental", "Epic dragon granting permanent stacking team buffs and Dragon Soul at 4 stacks."),
    "zzz_moba_herald": ("Rift Herald", "unit", "experimental", "Pre-20m Void epic monster — slaying it deploys an allied Siege Ram down the nearest lane."),
    "zzz_moba_baron": ("Baron Nashor", "unit", "experimental", "Colossal Void raid boss — grants Hand of Baron and empowers allied lane minions."),
}

# Register all Lv 1-10 Class Champion Commander UnitDefs deterministically
for _spec in build_commanders.COMMANDER_SPECS:
    _base_id = _spec["base_id"]
    UNIT_DISPLAY_METADATA[_base_id] = (
        _spec["display_name"],
        "unit",
        "ground",
        _spec["description"],
    )
    for _lvl in range(2, 11):
        _uid = build_commanders.unit_id_for_level(_base_id, _lvl)
        UNIT_DISPLAY_METADATA[_uid] = (
            f"{_spec['short_name']} Lv.{_lvl} ({_spec['role_label']})",
            "unit",
            "ground",
            _spec["description"],
        )


def _normalize_unit_entry(raw: Dict[str, Any]) -> Dict[str, Any]:
    uid = str(raw.get("id") or raw.get("unit_id"))
    if not uid or uid == "None":
        raise KeyError(f"Missing id/unit_id in {raw!r}")
    meta = UNIT_DISPLAY_METADATA.get(uid)
    kind = meta[1] if meta else ("building" if raw.get("kind") == "building" else "unit")
    category = meta[2] if meta else str(raw.get("category") or ("defense" if kind == "building" else "ground"))
    if category not in VALID_CATEGORIES:
        category = "defense" if kind == "building" else "ground"
    name = meta[0] if meta else str(raw.get("name") or raw.get("display_name") or uid)
    description = meta[3] if meta else str(raw.get("description") or name)
    files = list(
        raw.get("files")
        or [
            f"units/{uid}.lua",
            f"objects3d/{uid}.s3o",
            f"unittextures/{uid}_1.png",
            f"unittextures/{uid}_2.png",
            f"unitpics/{uid}.dds",
            f"scripts/{uid}.lua",
        ]
    )
    return {
        "id": uid,
        "name": name,
        "kind": kind,
        "category": category,
        "description": description,
        "files": files,
    }


def assemble_pack(pack_dir: Path = PACK_DIR, preview_dir: Path | None = None) -> Dict[str, Any]:
    pack_dir.mkdir(parents=True, exist_ok=True)

    builders = [
        ("structures", build_structures.build_all, "showcase_structures.png"),
        ("minions", build_minions.build_all, "showcase_minions.png"),
        ("jungle", build_jungle.build_all, "showcase_jungle.png"),
        ("epics", build_epics.build_all, "showcase_epics.png"),
        ("commanders", build_commanders.build_all, "showcase_commanders.png"),
    ]

    units: List[Dict[str, Any]] = []
    seen_ids = set()

    for label, fn, preview_name in builders:
        preview_out = (preview_dir / preview_name) if preview_dir is not None else None
        raw_items = fn(pack_dir, preview_out=preview_out)
        for item in raw_items:
            entry = _normalize_unit_entry(item)
            if entry["id"] in seen_ids:
                raise ValueError(f"Duplicate MOBA unit ID: {entry['id']}")
            seen_ids.add(entry["id"])
            units.append(entry)
        print(f"  [{label}] built {len(raw_items)} units")

    # Sort deterministically by unit id
    units.sort(key=lambda u: u["id"])

    # Write language/en/zzz_moba.json
    lang_path = pack_dir / "language" / "en" / "zzz_moba.json"
    lang_path.parent.mkdir(parents=True, exist_ok=True)
    lang_payload = {
        "commands": {
            "moba_cmd_34501": "Champion Ability Q",
            "moba_cmd_34501_tooltip": "Cast your Champion's primary Q ability.",
            "moba_cmd_34502": "Champion Ability W",
            "moba_cmd_34502_tooltip": "Cast your Champion's secondary W ability.",
            "moba_cmd_34503": "Recall (B)",
            "moba_cmd_34503_tooltip": "Channel 6.0s to teleport back to your Fountain.",
        },
        "units": {
            "names": {u["id"]: u["name"] for u in units},
            "descriptions": {u["id"]: u["description"] for u in units},
        }
    }
    lang_path.write_text(json.dumps(lang_payload, indent=2) + "\n", encoding="utf-8")

    # Write pack.json (no quotes/apostrophes in name/shortName/version/mutator per MutatorService rules)
    pack_manifest = {
        "id": "moba-rift",
        "kind": "mode",
        "name": "Summoners Rift MOBA",
        "shortName": "MOBA",
        "version": "moba-v1",
        "mutator": "WithinReasonMobaRift",
        "description": (
            "Full Summoners Rift MOBA mode for Beyond All Reason on Rifted_V2: "
            "custom 3D structures, lane minions, neutral jungle camps, epic bosses, "
            f"and {len(build_commanders.COMMANDER_SPECS)} class-themed Champion Commanders (Lv 1-10), "
            "plus synced wave/tower/jungle/respawn gadgets and Hextech MOBA HUD widgets."
        ),
        "units": units,
    }
    manifest_path = pack_dir / "pack.json"
    manifest_path.write_text(json.dumps(pack_manifest, indent=2) + "\n", encoding="utf-8")

    # Verify all assets & Lua files exist and every .s3o validates cleanly
    missing: List[str] = []
    for rel in [*REQUIRED_LUA_FILES, "luaui/images/moba/items.png"]:
        if not (pack_dir / rel).is_file():
            missing.append(rel)
    for u in units:
        for rel in u["files"]:
            full = pack_dir / rel
            if not full.is_file():
                missing.append(rel)
            elif rel.endswith(".s3o"):
                validate_s3o(full)
    if missing:
        raise RuntimeError(f"Missing required MOBA pack files: {missing}")

    print(
        f"Assembled mutators/moba-rift/ successfully: "
        f"{len(units)} custom units/buildings, {len(REQUIRED_LUA_FILES)} Lua modules, "
        f"pack.json + language/en/zzz_moba.json verified."
    )
    return pack_manifest


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate & verify Within Reason MOBA mutator pack")
    parser.add_argument(
        "--previews",
        type=Path,
        default=None,
        help="Optional output directory to also re-render all showcase PNG sheets",
    )
    args = parser.parse_args()
    assemble_pack(PACK_DIR, args.previews)


if __name__ == "__main__":
    main()
