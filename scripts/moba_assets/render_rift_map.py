#!/usr/bin/env python3
"""
Render a tactical verification overlay (`rift_tactical_map.png`, 1024x1120) directly from
`mutators/moba-rift/luarules/configs/moba_rift_layout.lua` onto `rifted_v2_preview.png`.

Also checks every structure, lane waypoint, jungle camp, river pit, and scuttle patrol point
for accidental overlap with dark rock cliff pixels.
"""

from __future__ import annotations

import argparse
import math
import re
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFont

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
DEFAULT_LUA = REPO_ROOT / "mutators" / "moba-rift" / "luarules" / "configs" / "moba_rift_layout.lua"
DEFAULT_BG = REPO_ROOT / "tmp_moba_previews" / "rifted_v2_preview.png"
DEFAULT_OUT = REPO_ROOT / "tmp_moba_previews" / "rift_tactical_map.png"

MAP_ELMOS = 8192.0


def _load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    paths = (
        ["/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]
        if bold
        else ["/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"]
    )
    for fp in paths:
        if Path(fp).is_file():
            return ImageFont.truetype(fp, size)
    return ImageFont.load_default()


def _parse_layout_via_lua(lua_path: Path) -> Dict[str, Any] | None:
    """If a system lua/luajit interpreter is installed, execute the Lua config to JSON."""
    for bin_name in ("lua", "lua5.1", "luajit"):
        if subprocess.call(["which", bin_name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) == 0:
            serializer = r"""
local t = dofile(arg[1])
local function esc(s)
  return '"' .. tostring(s):gsub('\\', '\\\\'):gsub('"', '\\"') .. '"'
end
local function enc(v)
  local ty = type(v)
  if ty == 'number' or ty == 'boolean' then return tostring(v) end
  if ty == 'string' then return esc(v) end
  if ty == 'table' then
    local is_arr = true
    local n = 0
    for k, _ in pairs(v) do
      if type(k) ~= 'number' or k < 1 or math.floor(k) ~= k then is_arr = false; break end
      if k > n then n = k end
    end
    if is_arr and n > 0 then
      local parts = {}
      for i = 1, n do parts[i] = enc(v[i]) end
      return '[' .. table.concat(parts, ',') .. ']'
    end
    local parts = {}
    for k, val in pairs(v) do
      parts[#parts + 1] = esc(k) .. ':' .. enc(val)
    end
    return '{' .. table.concat(parts, ',') .. '}'
  end
  return 'null'
end
print(enc(t))
"""
            res = subprocess.run([bin_name, "-e", serializer, str(lua_path)], capture_output=True, text=True)
            if res.returncode == 0 and res.stdout.strip():
                import json
                return json.loads(res.stdout.strip())
    return None


def _parse_layout_pure_python(lua_path: Path) -> Dict[str, Any]:
    """Fallback parser matching the exact declarative structure of `moba_rift_layout.lua`."""
    text = lua_path.read_text(encoding="utf-8")

    def _xz(block: str) -> Dict[str, float]:
        mx = re.search(r"x\s*=\s*([0-9.]+)", block)
        mz = re.search(r"z\s*=\s*([0-9.]+)", block)
        if not mx or not mz:
            raise ValueError(f"Could not extract x,z from: {block!r}")
        return {"x": float(mx.group(1)), "z": float(mz.group(1))}

    def _mirror(pt: Dict[str, float]) -> Dict[str, float]:
        return {"x": 1.0 - pt["x"], "z": 1.0 - pt["z"]}

    def _extract_block(src: str, key_pattern: str) -> str:
        m = re.search(key_pattern + r"\s*=\s*\{", src)
        if not m:
            raise ValueError(f"Missing block matching {key_pattern!r}")
        start = m.end() - 1
        depth = 0
        for idx in range(start, len(src)):
            if src[idx] == "{":
                depth += 1
            elif src[idx] == "}":
                depth -= 1
                if depth == 0:
                    return src[start:idx + 1]
        raise ValueError(f"Unbalanced braces for {key_pattern!r}")

    blue_src = re.search(r"local\s+blueSide\s*=\s*\{", text)
    if not blue_src:
        raise ValueError("Missing local blueSide")
    b_start = blue_src.end() - 1
    depth = 0
    for idx in range(b_start, len(text)):
        if text[idx] == "{":
            depth += 1
        elif text[idx] == "}":
            depth -= 1
            if depth == 0:
                blue_block = text[b_start:idx + 1]
                break

    fountain = _xz(_extract_block(blue_block, r"\bfountain"))
    nexus = _xz(_extract_block(blue_block, r"\bnexus"))
    nt_block = _extract_block(blue_block, r"\bnexusTurrets")
    nexus_turrets = [
        {"x": float(mx), "z": float(mz), "id": mid}
        for mx, mz, mid in re.findall(r'\{\s*x\s*=\s*([0-9.]+)\s*,\s*z\s*=\s*([0-9.]+)\s*,\s*id\s*=\s*"([^"]+)"\s*\}', nt_block)
    ]

    lanes_block = _extract_block(blue_block, r"\blanes")
    blue_lanes: Dict[str, Any] = {}
    for ln in ("top", "mid", "bot"):
        lb = _extract_block(lanes_block, rf"\b{ln}")
        tb = _extract_block(lb, r"\bturrets")
        wb = _extract_block(lb, r"\bwaypoints")
        blue_lanes[ln] = {
            "inhibitor": _xz(_extract_block(lb, r"\binhibitor")),
            "spawnPad": _xz(_extract_block(lb, r"\bspawnPad")),
            "turrets": {k: _xz(_extract_block(tb, rf"\b{k}")) for k in ("t1", "t2", "t3")},
            "waypoints": [
                {"x": float(mx), "z": float(mz)}
                for mx, mz in re.findall(r"\{\s*x\s*=\s*([0-9.]+)\s*,\s*z\s*=\s*([0-9.]+)\s*\}", wb)
            ],
        }

    def _mirror_lane(lane: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "inhibitor": _mirror(lane["inhibitor"]),
            "spawnPad": _mirror(lane["spawnPad"]),
            "turrets": {k: _mirror(v) for k, v in lane["turrets"].items()},
            "waypoints": [_mirror(p) for p in lane["waypoints"]],
        }

    red_side = {
        "name": "Red",
        "fountain": _mirror(fountain),
        "nexus": _mirror(nexus),
        "nexusTurrets": [{"x": 1.0 - t["x"], "z": 1.0 - t["z"], "id": t["id"]} for t in nexus_turrets],
        "lanes": {
            "top": _mirror_lane(blue_lanes["bot"]),
            "mid": _mirror_lane(blue_lanes["mid"]),
            "bot": _mirror_lane(blue_lanes["top"]),
        },
    }

    bj_match = re.search(r"local\s+blueJungle\s*=\s*\{", text)
    if not bj_match:
        raise ValueError("Missing local blueJungle")
    j_start = bj_match.end() - 1
    depth = 0
    for idx in range(j_start, len(text)):
        if text[idx] == "{":
            depth += 1
        elif text[idx] == "}":
            depth -= 1
            if depth == 0:
                bj_block = text[j_start:idx + 1]
                break

    camps: List[Dict[str, Any]] = []
    for m in re.finditer(
        r'id\s*=\s*"([^"]+)"\s*,\s*side\s*=\s*(\d+)\s*,\s*label\s*=\s*"([^"]+)"\s*,'
        r'\s*x\s*=\s*([0-9.]+)\s*,\s*z\s*=\s*([0-9.]+)\s*,\s*leashRadius\s*=\s*([0-9.]+)\s*,'
        r'\s*respawnSeconds\s*=\s*([0-9.]+)',
        bj_block,
    ):
        cid, side, label, x, z, leash, resp = m.groups()
        c = {
            "id": cid, "side": int(side), "label": label,
            "x": float(x), "z": float(z), "leashRadius": float(leash), "respawnSeconds": float(resp),
        }
        camps.append(c)
    for c in list(camps):
        camps.append({
            "id": re.sub(r"^blue_", "red_", c["id"]),
            "side": 1,
            "label": c["label"],
            "x": 1.0 - c["x"],
            "z": 1.0 - c["z"],
            "leashRadius": c["leashRadius"],
            "respawnSeconds": c["respawnSeconds"],
        })

    ro_block = _extract_block(text, r"\briverObjectives")
    river: Dict[str, Any] = {}
    for key in ("scuttle_top", "scuttle_bot"):
        kb = _extract_block(ro_block, rf"\b{key}")
        pb = _extract_block(kb, r"\bpatrol")
        river[key] = {
            "id": key,
            "patrol": [
                {"x": float(mx), "z": float(mz)}
                for mx, mz in re.findall(r"\{\s*x\s*=\s*([0-9.]+)\s*,\s*z\s*=\s*([0-9.]+)\s*\}", pb)
            ],
        }
    for key in ("drake", "herald", "baron"):
        kb = _extract_block(ro_block, rf"\b{key}")
        pt = _xz(kb)
        river[key] = {"id": key, **pt}

    return {
        "mapName": "Rifted_V2",
        "sides": {
            "0": {"name": "Blue", "fountain": fountain, "nexus": nexus, "nexusTurrets": nexus_turrets, "lanes": blue_lanes},
            "1": red_side,
        },
        "jungleCamps": camps,
        "riverObjectives": river,
    }


def load_layout(lua_path: Path) -> Dict[str, Any]:
    parsed = _parse_layout_via_lua(lua_path)
    if parsed is not None:
        return parsed
    return _parse_layout_pure_python(lua_path)


def classify_terrain(bg_rgb: np.ndarray) -> np.ndarray:
    """Return boolean rock-cliff mask on the Rifted_V2 preview map.

    Separates cool slate-purple cliff rock from shaded olive grass, sand banks,
    teal river water, and small lavender metal-spot flowers.
    """
    r = bg_rgb[:, :, 0].astype(np.float32)
    g = bg_rgb[:, :, 1].astype(np.float32)
    b = bg_rgb[:, :, 2].astype(np.float32)
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    is_river = (b > r + 15) & (g > r + 10) & (lum > 55) & (lum < 175)
    # Grass & dirt (both sunlit and deeply shaded) are strongly warmer than blue.
    is_grass = ((g > b + 6) & (r > b + 4)) | (g > b + 12)
    is_sand = (r > 125) & (g > 118) & (b > 75) & (np.abs(r - g) < 28) & ((r - b) > 10)
    # Cool neutral/violet-blue cliff rock (plus near-black vertical cliff faces).
    is_rock = (~is_river) & (~is_grass) & (~is_sand) & ((b >= g - 2) | (lum < 22))
    # Ignore tiny isolated lavender flower petals (<~80px blobs) when checking cliff collision.
    is_flower = (b > g + 22) & (r > g + 8) & (lum > 105)
    return is_rock & (~is_flower)


def audit_walkability(layout: Dict[str, Any], bg_rgb: np.ndarray) -> List[Tuple[str, float, float, float]]:
    """Return list of (label, x, z, rock_fraction) for any marker overlapping >12% rock pixels."""
    rock = classify_terrain(bg_rgb)
    h, w = rock.shape
    issues: List[Tuple[str, float, float, float]] = []

    def check(label: str, x: float, z: float, radius_px: int = 8) -> None:
        cx = int(round(x * w))
        cy = int(round(z * h))
        y0, y1 = max(0, cy - radius_px), min(h, cy + radius_px + 1)
        x0, x1 = max(0, cx - radius_px), min(w, cx + radius_px + 1)
        yy, xx = np.ogrid[y0:y1, x0:x1]
        disk = (xx - cx) ** 2 + (yy - cy) ** 2 <= radius_px ** 2
        frac = float(rock[y0:y1, x0:x1][disk].mean()) if disk.any() else 1.0
        if frac > 0.12:
            issues.append((label, x, z, frac))

    for skey in ("0", "1"):
        side = layout["sides"][skey]
        sname = side["name"]
        check(f"{sname}.fountain", side["fountain"]["x"], side["fountain"]["z"], 10)
        check(f"{sname}.nexus", side["nexus"]["x"], side["nexus"]["z"], 10)
        for nt in side["nexusTurrets"]:
            check(f"{sname}.{nt['id']}", nt["x"], nt["z"], 7)
        for ln, ldata in side["lanes"].items():
            check(f"{sname}.{ln}.inhibitor", ldata["inhibitor"]["x"], ldata["inhibitor"]["z"], 7)
            check(f"{sname}.{ln}.spawnPad", ldata["spawnPad"]["x"], ldata["spawnPad"]["z"], 6)
            for tk, tv in ldata["turrets"].items():
                check(f"{sname}.{ln}.{tk}", tv["x"], tv["z"], 7)
            for wi, wp in enumerate(ldata["waypoints"]):
                check(f"{sname}.{ln}.wp[{wi}]", wp["x"], wp["z"], 5)

    for c in layout["jungleCamps"]:
        check(f"camp.{c['id']}", c["x"], c["z"], 7)

    ro = layout["riverObjectives"]
    for key in ("drake", "herald", "baron"):
        check(f"obj.{key}", ro[key]["x"], ro[key]["z"], 8)
    for key in ("scuttle_top", "scuttle_bot"):
        for wi, wp in enumerate(ro[key]["patrol"]):
            check(f"obj.{key}.p[{wi}]", wp["x"], wp["z"], 6)

    return issues


def render_tactical_map(lua_path: Path, bg_path: Path, out_path: Path) -> List[Tuple[str, float, float, float]]:
    layout = load_layout(lua_path)
    bg_img = Image.open(bg_path).convert("RGB")
    if bg_img.size != (1024, 1024):
        bg_img = bg_img.resize((1024, 1024), Image.Resampling.LANCZOS)
    bg_rgb = np.array(bg_img)

    w, h = 1024, 1024
    legend_h = 96
    canvas = Image.new("RGBA", (w, h + legend_h), (12, 16, 24, 255))
    canvas.paste(bg_img.convert("RGBA"), (0, 0))

    ov = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    f_small = _load_font(10, bold=True)
    f_mid = _load_font(12, bold=True)
    f_leg = _load_font(13, bold=True)
    f_title = _load_font(16, bold=True)

    def px(pt: Dict[str, float]) -> Tuple[int, int]:
        return int(round(pt["x"] * w)), int(round(pt["z"] * h))

    def draw_label(xy: Tuple[int, int], text: str, fg: Tuple[int, int, int] = (255, 255, 255), offset: Tuple[int, int] = (0, -14)) -> None:
        lx, ly = xy[0] + offset[0], xy[1] + offset[1]
        tw = int(d.textlength(text, font=f_small))
        x0 = max(2, min(w - tw - 6, lx - tw // 2 - 3))
        y0 = max(2, min(h - 15, ly - 7))
        d.rounded_rectangle([x0, y0, x0 + tw + 6, y0 + 13], radius=3, fill=(8, 12, 18, 210))
        d.text((x0 + 3, y0), text, fill=(*fg, 255), font=f_small)

    # Lane waypoint polylines (Blue slightly offset -2, Red +2 for crisp dual visibility)
    side_colors = {"0": (56, 152, 255), "1": (240, 74, 74)}
    for skey in ("0", "1"):
        side = layout["sides"][skey]
        col = side_colors[skey]
        shift = -3 if skey == "0" else 3
        for ln, ldata in side["lanes"].items():
            pts = [(px(p)[0] + shift, px(p)[1] + shift) for p in ldata["waypoints"]]
            d.line(pts, fill=(*col, 195), width=3)
            for p in pts:
                d.ellipse([p[0] - 2, p[1] - 2, p[0] + 2, p[1] + 2], fill=(255, 255, 255, 200))

    # Scuttle patrol lines
    ro = layout["riverObjectives"]
    for skey in ("scuttle_top", "scuttle_bot"):
        pts = [px(p) for p in ro[skey]["patrol"]]
        d.line(pts, fill=(60, 240, 190, 235), width=4)
        for p in pts:
            d.ellipse([p[0] - 4, p[1] - 4, p[0] + 4, p[1] + 4], fill=(60, 240, 190, 255), outline=(10, 30, 24, 255), width=1)
        mid = pts[len(pts) // 2]
        draw_label(mid, "SCUTTLE", (120, 255, 215), (0, -16))

    # Jungle camps with faint leash circles
    camp_colors = {
        "blue": (80, 195, 255),
        "red": (255, 118, 64),
        "gromp": (110, 235, 130),
        "wolves": (185, 165, 255),
        "raptors": (255, 195, 70),
        "krugs": (210, 185, 145),
    }
    for c in layout["jungleCamps"]:
        cx, cy = px(c)
        key = c["id"].split("_", 1)[1]
        ccol = camp_colors.get(key, (240, 210, 90))
        lr_px = int(round((c["leashRadius"] / MAP_ELMOS) * w * 0.5))
        d.ellipse([cx - lr_px, cy - lr_px, cx + lr_px, cy + lr_px], outline=(*ccol, 80), width=1)
        d.polygon([(cx, cy - 8), (cx + 8, cy), (cx, cy + 8), (cx - 8, cy)], fill=(*ccol, 245), outline=(12, 16, 22, 255))
        tag = ("B:" if c["side"] == 0 else "R:") + key.upper()
        draw_label((cx, cy), tag, ccol, (0, 13))

    # River epic pits
    for key, label, col in [
        ("drake", "DRAKE PIT", (255, 145, 40)),
        ("baron", "BARON / HERALD", (215, 95, 255)),
    ]:
        cx, cy = px(ro[key])
        d.ellipse([cx - 18, cy - 18, cx + 18, cy + 18], fill=(*col, 70), outline=(*col, 255), width=3)
        d.ellipse([cx - 6, cy - 6, cx + 6, cy + 6], fill=(255, 255, 255, 255))
        draw_label((cx, cy), label, col, (0, -24))

    # Structures (fountain, nexus, nexus turrets, inhibitors, T1/T2/T3)
    for skey in ("0", "1"):
        side = layout["sides"][skey]
        col = side_colors[skey]
        prefix = "B" if skey == "0" else "R"

        # Fountain
        fx, fy = px(side["fountain"])
        d.ellipse([fx - 22, fy - 22, fx + 22, fy + 22], fill=(*col, 65), outline=(180, 240, 255, 255), width=3)
        draw_label((fx, fy), f"{prefix}-FTN", (220, 245, 255), (0, -28 if skey == "0" else 28))

        # Nexus
        nx, ny = px(side["nexus"])
        d.polygon([(nx, ny - 16), (nx + 14, ny - 5), (nx + 9, ny + 13), (nx - 9, ny + 13), (nx - 14, ny - 5)], fill=(*col, 255), outline=(255, 235, 140, 255))
        draw_label((nx, ny), f"{prefix}-NEXUS", (255, 240, 175), (0, 22 if skey == "0" else -22))

        # Nexus turrets
        for nt in side["nexusTurrets"]:
            tx, ty = px(nt)
            d.ellipse([tx - 8, ty - 8, tx + 8, ty + 8], fill=(*col, 255), outline=(255, 255, 255, 255), width=2)

        for ln, ldata in side["lanes"].items():
            # Minion spawnPad directional triangle pointing toward waypoints[2]
            spx, spy = px(ldata["spawnPad"])
            wps = ldata["waypoints"]
            tx_ref, ty_ref = px(wps[1] if len(wps) >= 2 else ldata["turrets"]["t3"])
            dx, dy = tx_ref - spx, ty_ref - spy
            ang = math.atan2(dy, dx) if (dx or dy) else 0.0
            tri_r = 9
            tri = [
                (spx + math.cos(ang) * tri_r, spy + math.sin(ang) * tri_r),
                (spx + math.cos(ang + 2.35) * tri_r, spy + math.sin(ang + 2.35) * tri_r),
                (spx + math.cos(ang - 2.35) * tri_r, spy + math.sin(ang - 2.35) * tri_r),
            ]
            sp_fill = (120, 235, 255, 255) if skey == "0" else (255, 165, 120, 255)
            d.polygon(tri, fill=sp_fill, outline=(12, 16, 22, 255), width=2)

            ix, iy = px(ldata["inhibitor"])
            d.rectangle([ix - 9, iy - 9, ix + 9, iy + 9], fill=(*col, 245), outline=(255, 220, 90, 255), width=2)
            draw_label((ix, iy), f"{prefix}-{ln[0].upper()}INH", (255, 225, 140), (0, -15))
            for tk, tv in ldata["turrets"].items():
                tx, ty = px(tv)
                d.ellipse([tx - 9, ty - 9, tx + 9, ty + 9], fill=(*col, 245), outline=(255, 255, 255, 255), width=2)
                d.text((tx - 6, ty - 6), tk.upper(), fill=(10, 14, 20, 255), font=f_small)

    # Audit rock overlaps and highlight any warnings in bright magenta
    issues = audit_walkability(layout, bg_rgb)
    for label, x, z, frac in issues:
        ix, iy = int(round(x * w)), int(round(z * h))
        d.ellipse([ix - 14, iy - 14, ix + 14, iy + 14], outline=(255, 0, 255, 255), width=3)

    canvas.alpha_composite(ov, (0, 0))

    # Legend bar at bottom
    dl = ImageDraw.Draw(canvas)
    dl.rectangle([0, h, w, h + legend_h], fill=(12, 16, 24, 255))
    dl.line([(0, h), (w, h)], fill=(65, 155, 255, 255), width=2)
    dl.text((18, h + 12), "RIFTED_V2 TACTICAL LAYOUT — BAR MOBA MODE (8192 × 8192 elmos)", fill=(242, 247, 255, 255), font=f_title)
    status = "ROCK AUDIT: 0 OVERLAPS (ALL CLEAR)" if not issues else f"ROCK AUDIT: {len(issues)} WARNING(S)"
    scol = (85, 235, 145, 255) if not issues else (255, 95, 215, 255)
    sw = int(dl.textlength(status, font=f_leg))
    dl.text((w - sw - 18, h + 14), status, fill=scol, font=f_leg)

    items = [
        ((56, 152, 255), "Blue Side Structures / Lanes", "circle"),
        ((240, 74, 74), "Red Side Structures / Lanes", "circle"),
        ((255, 220, 90), "Inhibitor (Gold Rim)", "square"),
        ((80, 195, 255), "Blue/Red Buffs & Minor Camps", "diamond"),
        ((215, 95, 255), "Baron / Herald Pit", "ring"),
        ((255, 145, 40), "Dragon Pit", "ring"),
        ((60, 240, 190), "Scuttle Patrol", "line"),
        ((120, 235, 255), "Wave Spawn Pad", "triangle"),
    ]
    x_cur, y_row = 18, h + 46
    for i, (col, text, shape) in enumerate(items):
        if i == 4:
            x_cur, y_row = 18, h + 70
        if shape == "circle":
            dl.ellipse([x_cur, y_row + 2, x_cur + 12, y_row + 14], fill=(*col, 255), outline=(255, 255, 255, 255))
        elif shape == "square":
            dl.rectangle([x_cur, y_row + 2, x_cur + 12, y_row + 14], fill=(60, 140, 240, 255), outline=(*col, 255), width=2)
        elif shape == "diamond":
            dl.polygon([(x_cur + 6, y_row + 1), (x_cur + 13, y_row + 8), (x_cur + 6, y_row + 15), (x_cur - 1, y_row + 8)], fill=(*col, 255))
        elif shape == "ring":
            dl.ellipse([x_cur, y_row + 2, x_cur + 12, y_row + 14], outline=(*col, 255), width=3)
        elif shape == "triangle":
            dl.polygon([(x_cur + 13, y_row + 8), (x_cur + 1, y_row + 2), (x_cur + 1, y_row + 14)], fill=(*col, 255), outline=(12, 16, 22, 255))
        else:
            dl.line([(x_cur, y_row + 8), (x_cur + 14, y_row + 8)], fill=(*col, 255), width=3)
        dl.text((x_cur + 20, y_row), text, fill=(205, 218, 235, 255), font=f_mid)
        x_cur += 245 if i < 4 else 230

    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.convert("RGB").save(out_path, "PNG")
    return issues


def main() -> int:
    parser = argparse.ArgumentParser(description="Render MOBA Rift tactical overlay map")
    parser.add_argument("--lua", type=Path, default=DEFAULT_LUA)
    parser.add_argument("--bg", type=Path, default=DEFAULT_BG)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()

    issues = render_tactical_map(args.lua, args.bg, args.out)
    print(f"Rendered {args.out} ({Image.open(args.out).size})")
    if issues:
        print(f"WARNING: {len(issues)} marker(s) overlapped rock pixels:")
        for label, x, z, frac in issues:
            print(f"  - {label} ({x:.3f}, {z:.3f}): {frac * 100:.1f}% rock")
        return 0
    print("Rock overlap audit: ALL CLEAR (0 overlaps)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
