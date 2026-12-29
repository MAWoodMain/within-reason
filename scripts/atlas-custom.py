#!/usr/bin/env python3
"""Rebuild the web atlas from the repository and a read-only BAR Rapid package.

Run with Python 3.10+ and liblua 5.3/5.4:
    python3 scripts/atlas-custom.py /path/to/data/packages/<byar-digest>.sdp
The checked-in snapshot uses Beyond All Reason test-32317-cc6cdd6.
"""
import argparse
import ctypes as C
import ctypes.util
import gzip
import json
import re
import struct
from pathlib import Path

from rapid_package import rapid_files

ROOT = Path(__file__).resolve().parents[1]
UNITS = ROOT / "mutators/units"
TD = ROOT / "mutators/tower-defense"


def run_lua(program):
    library = ctypes.util.find_library("lua5.4") or ctypes.util.find_library("lua5.3")
    if not library:
        raise RuntimeError("Install liblua 5.3 or 5.4 to refresh the atlas")
    lua = C.CDLL(library)
    lua.luaL_newstate.restype = C.c_void_p
    lua.luaL_openlibs.argtypes = [C.c_void_p]
    lua.luaL_loadstring.argtypes = [C.c_void_p, C.c_char_p]
    lua.lua_pcallk.argtypes = [C.c_void_p, C.c_int, C.c_int, C.c_int, C.c_ssize_t, C.c_void_p]
    lua.lua_tolstring.argtypes = [C.c_void_p, C.c_int, C.POINTER(C.c_size_t)]
    lua.lua_tolstring.restype = C.c_char_p
    lua.lua_close.argtypes = [C.c_void_p]
    state = lua.luaL_newstate()
    try:
        lua.luaL_openlibs(state)
        if lua.luaL_loadstring(state, program.encode()) or lua.lua_pcallk(state, 0, 1, 0, 0, None):
            raise RuntimeError(lua.lua_tolstring(state, -1, None).decode())
        return json.loads(lua.lua_tolstring(state, -1, None))
    finally:
        lua.lua_close(state)


def definitions(stock):
    # The Union also inherits mobile units. Include Armada's definitions
    # here, evaluating only files requested through VFS.Include.
    sources = {}
    for name, path in stock.items():
        if name.startswith("units/arm") and name.endswith(".lua"):
            with gzip.open(path, "rt") as f:
                sources[name] = f.read()
    with gzip.open(stock["weapons/unit_explosions.lua"], "rt") as f:
        sources["weapons/unit_explosions.lua"] = f.read()
    for pattern in ("*/units/*.lua", "*/gamedata/*.lua"):
        for path in sorted(UNITS.glob(pattern)):
            name = path.relative_to(path.parents[1]).as_posix()
            if name in sources:
                raise ValueError(f"Duplicate Lua source: {name}")
            sources[name] = path.read_text()
    # Keep source text quoted. Include evaluates it with a data-only environment.
    prelude = "local sources = {}\n" + "".join(
        f"sources[{json.dumps(k)}] = {json.dumps(v, ensure_ascii=False)}\n"
        for k, v in sources.items()
    )
    return run_lua(prelude + Path(__file__).with_suffix(".lua").read_text())


def widget_table(path, key):
    # Sound banks are local Lua literals in the respective sound widgets.
    block = re.search(r"local " + key + r" = \{([^}]+)\}", path.read_text())[1]
    return dict(re.findall(r'(\w+)\s*=\s*"(\w+)"', block))


def sound_banks(units):
    bell = UNITS / "zzz_votive_commander/luaui/widgets/zzz_votive_bell.lua"
    skyfair = TD / "luaui/widgets/snd_td_skyfair.lua"
    selection, completion = {}, {"commander": "bell"}
    for factory, voice in widget_table(bell, "production").items():
        selection[factory] = "forge"
        completion[factory] = "hall"
        for child in units["zzz_votive_" + factory]["buildoptions"]:
            selection[child.removeprefix("zzz_votive_")] = voice
    selection.update(widget_table(bell, "special"))
    return selection, completion, widget_table(skyfair, "CREEPS"), widget_table(skyfair, "BOSS")


def local_url(path):
    if path.is_relative_to(TD):
        return "/atlas-media/tower-defense/" + path.relative_to(TD).as_posix()
    return "/atlas-media/" + path.relative_to(UNITS).as_posix()


def sounds_for(key, unit, audio, banks):
    sounds = {}

    def add(label, name):
        if isinstance(name, list):
            for item in name:
                add(label, item)
        elif name and name.lower() in audio:
            sounds.setdefault(audio[name.lower()], label)

    if key.startswith("zzz_votive_"):
        selection, completion, _, _ = banks
        name = key.removeprefix("zzz_votive_")
        add("Select", "zzz_votive_" + selection.get(name, "watch" if unit.get("weapons") else "shrine"))
        if name in completion:
            add("Completion", "zzz_votive_" + completion[name])
        if unit.get("speed"):
            add("Move", "zzz_votive_move")
        if unit.get("builder"):
            add("Build", "zzz_votive_build")
        if unit.get("weapons"):
            add("Attack", "zzz_votive_attack")
    if key.startswith("zzz_pelagic_"):
        name = key.removeprefix("zzz_pelagic_")
        if name in {"commander", "tender", "architect", "sandcrab", "mudskipper", "barnacle",
                    "skiff", "cuttlefish", "lobster", "hammerhead", "kraken", "dreadnought"}:
            add("Waterline", "zzz_pelagic_dive")
        if name == "barnacle":
            add("Anchor", "zzz_pelagic_deploy")
        if name == "angler":
            add("Decoy", "zzz_pelagic_sonar")
    if key.startswith("zzz_union_"):
        line = unit["customparams"].get("union_line")
        cue = "zzz_union_line" if line else "zzz_union_power"
        add("Select", key if key in audio else cue)
        if line:
            add("Line at full speed", "zzz_union_ready")
        if unit.get("speed"):
            add("Move", "zzz_union_move")
        if unit.get("builder"):
            add("Build", "zzz_union_build")
        if unit.get("weapons") or unit.get("kamikaze"):
            add("Attack", "zzz_union_attack")
    if key.startswith("zzz_skyfair_"):
        _, _, creeps, bosses = banks
        name = key.removeprefix("zzz_skyfair_")
        if name in bosses:
            add("Arrival", bosses[name])
        if name in creeps:
            cue = creeps[name]
            add("Burst", [f"pop_{i}" for i in range(1, 5)] if cue == "pop" else cue)
        else:
            add("Fire", name)
            add("Construction", "build")
    if voice := unit["customparams"].get("dustvoice"):
        for order in ("select", "ok", "attack", "build", "repair"):
            for i in range(1, 21):
                add("Order" if order == "ok" else order.title(), f"{voice}_{order}_{i}")
        # The voice widget also ships WAV replies, usable without Ogg support.
        add("Select", voice + "_select")
        add("Order", voice + "_ok")
    if key == "zzz_aegis_juno_battery":
        add("Target lock", "zzz_aegis_juno_lock")
    for order in ("select", "ok", "activate", "deactivate", "build", "repair", "working"):
        if key.startswith(("zzz_votive_", "zzz_union_")) and order in {"select", "ok"}:
            continue  # Faction widgets replace inherited stock replies.
        add("Order" if order == "ok" else order.title(), unit.get("sounds", {}).get(order))
    for _, weapon in sorted(unit.get("weapondefs", {}).items()):
        add("Fire", weapon.get("soundstart"))
        add("Impact", weapon.get("soundhit"))
    if not sounds:
        add("Destruction", unit.get("deathSound"))
        add("Under attack", unit.get("sounds", {}).get("underattack"))
    return [{"name": label, "url": url} for url, label in sounds.items()]


def model_for(path, assets):
    # The web viewer only decodes S3O. Other Recoil models use their build picture.
    if path.suffix.lower() != ".s3o":
        return None
    data = path.read_bytes()
    if len(data) < 52 or data[:12] != b"Spring unit\0" or struct.unpack_from("<I", data, 12)[0] != 0:
        raise ValueError(f"Expected an S3O v0 model: {path}")
    model = {"url": local_url(path)}
    for field, offset in zip(("texture", "secondary"), struct.unpack_from("<II", data, 44)):
        if offset:
            end = data.find(0, offset)
            if offset < 52 or end <= offset:
                raise ValueError(f"Invalid S3O {field} offset in {path}")
            texture = data[offset:end].decode().lower()
            model[field] = local_url(assets["unittextures/" + texture])
    return model


def catalog(stock):
    units = definitions(stock)
    banks = sound_banks(units)
    # Inherited media stay in Rapid. Use only URLs already validated by atlas-stock.mjs.
    stock_catalog = json.loads((ROOT / "web/src/atlas/stock.json").read_text())
    pictures = {u["image"].removeprefix("/api/atlas/"): u["image"] for u in stock_catalog}
    models = {u["model"]["url"].removeprefix("/api/atlas/"): u["model"] for u in stock_catalog}
    names, descriptions = {}, {}
    for folder in [ROOT / "mutators/features/factions", *sorted(UNITS.iterdir())]:
        for path in sorted(folder.glob("language/en/*.json")):
            words = json.loads(path.read_text())["units"]
            names.update(words["names"])
            descriptions.update(words["descriptions"])
    manifests = {p.parent.name: json.loads(p.read_text()) for p in UNITS.glob("*/unit.json")}
    assets = {p.relative_to(pack).as_posix().lower(): p for pack in sorted(UNITS.iterdir())
              for p in sorted(pack.rglob("*")) if p.is_file()}
    # Underwater impacts and footstep clips fall outside the server media allowlist.
    audio = {Path(path).stem: "/api/atlas/" + path for path in stock
             if path.startswith("sounds/") and path.endswith(".wav")
             and not path.startswith(("sounds/uw/", "sounds/unit/"))}
    audio.update({p.stem: local_url(p) for p in (TD / "sounds/skyfair").glob("*.wav")})
    audio.update({p.stem: local_url(p) for key, p in assets.items() if key.startswith("sounds/")})
    for key, unit in sorted(units.items()):
        manifest = manifests.get(key, {})
        params = unit["customparams"]
        td = manifest.get("td", {})
        faction = ("Dust Column" if key.startswith(("zzz_column_", "zzz_dust_"))
                   else "The Order of the Last Toll" if key.startswith("zzz_votive_")
                   else "The Pelagic Assembly" if key.startswith("zzz_pelagic_")
                   else "The Union of Independent Appliances" if key.startswith("zzz_union_")
                   else "Skyfair" if key.startswith("zzz_skyfair_") else "Independent")
        image = "unitpics/" + unit["buildpic"].lower()
        model = "objects3d/" + unit["objectname"].lower()
        entry = {
            "id": key, "name": names.get(key) or manifest["name"],
            "description": descriptions.get(key) or manifest["description"],
            "faction": faction, "kind": manifest.get("kind") or ("unit" if unit.get("speed") else "building"),
            "tier": td.get("tier", params.get("techlevel", 1)),
            "health": td.get("hp", unit["health"]), "speed": td.get("speed", unit.get("speed")),
            "sight": unit.get("sightdistance"), "buildPower": unit.get("workertime"),
            "radar": unit.get("radardistance") or None,
            "sonar": unit.get("sonardistance") or None,
            "energyStorage": unit.get("energystorage") or None,
            "metalStorage": unit.get("metalstorage") or None,
            # Negative upkeep is generation. Exclude variable wind and tidal output.
            "energyProduction": unit.get("energymake", 0) - min(0, unit.get("energyupkeep", 0)) or None,
            # A local detonation WeaponDef describes a blast, not firing range.
            "range": max((unit.get("kamikazedistance") or w.get("range", 0)
                          for w in unit.get("weapondefs", {}).values()
                          if w.get("weapontype") != "Shield"), default=0) or None,
            # The T3 constructor replaces its static seed with a team-specific menu.
            "builds": None if key == "zzz_eco_t3_constructor" else unit.get("buildoptions") or None,
            "image": local_url(assets[image]) if image in assets else pictures[image],
            "model": model_for(assets[model], assets) if model in assets else models[model],
            "sounds": sounds_for(key, unit, audio, banks),
        }
        if td:
            entry.update(tdCost=td.get("cost"), bounty=td.get("bounty"), livesCost=td.get("livesCost"))
        else:
            entry.update(metal=unit["metalcost"], energy=unit["energycost"], buildTime=unit["buildtime"])
        pack = assets[unit["atlasSource"].lower()].parents[1].name
        yield pack, {k: v for k, v in entry.items() if v is not None}


def write_snapshots(entries, output):
    packs = {p.parent.name: [] for p in UNITS.glob("*/unit.json")}
    for pack, row in entries:
        packs[pack].append(row)
    for pack, rows in packs.items():
        if not any(row["id"] == pack for row in rows):
            raise ValueError(f"Missing primary unit for {pack}")

    output.mkdir(parents=True, exist_ok=True)
    for pack, rows in sorted(packs.items()):
        path = output / f"{pack}.json"
        rows.sort(key=lambda row: row["id"])
        data = "[\n" + ",\n".join("  " + json.dumps(row, ensure_ascii=False) for row in rows) + "\n]\n"
        if not path.exists() or path.read_text(encoding="utf-8") != data:
            path.write_text(data, encoding="utf-8")
    for path in output.glob("zzz_*.json"):
        if path.stem not in packs:
            path.unlink()
    return len(packs)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", type=Path)
    stock = dict(rapid_files(parser.parse_args().package))
    count = write_snapshots(catalog(stock), ROOT / "web/src/atlas/custom")
    print(f"Exported {count} custom packs")
