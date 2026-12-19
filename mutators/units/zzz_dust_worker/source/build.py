"""Run with Python, numpy and Pillow from the Within Reason checkout."""

import sys, json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont

units = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(units.parents[1] / "scripts/moba_assets"))
import s3o_lib as lib

# Metal, health, speed, range, damage, burst, reload, splash
rows = [
    ("Worker", 65, 240, 54, 0, 0, 0, 0, 0),
    ("Rebel", 45, 195, 70, 260, 10, 4, 1, 8),
    ("RPG Trooper", 95, 280, 52, 460, 126, 1, 3, 36),
    ("Angry Mob", 270, 1500, 56, 205, 23, 9, 1.45, 24),
    ("Terrorist", 55, 125, 93, 0, 0, 0, 0, 0),
    ("Sharpshooter", 330, 260, 48, 680, 420, 1, 8, 8),
    ("Technical", 105, 570, 129, 295, 16, 6, 1.25, 12),
    ("Quad Cannon", 240, 1100, 75, 470, 14, 12, 1.6, 16),
    ("Scorpion", 185, 1300, 87, 355, 102, 1, 1.8, 40),
    ("Marauder", 430, 3150, 57, 410, 222, 1, 2.1, 64),
    ("Rocket Buggy", 315, 520, 119, 775, 55, 6, 6, 40),
    ("SCUD Launcher", 710, 1020, 45, 1110, 910, 1, 13, 175),
    ("Bomb Truck", 195, 730, 92, 0, 0, 0, 0, 0),
    ("Toxin Tractor", 210, 1140, 65, 275, 18, 8, 1.6, 64),
]
roles = [
    "Builds Armada economy, factories and defences. Repairs and reclaims.",
    "Cheap burst rifle infantry",
    "Long range anti-armour infantry",
    "Seven fighters, short range barrage, shared health",
    "Single-use demolition runner",
    "Cloaked precision marksman",
    "Fast pickup raider",
    "Four-barrel anti-air and ground support",
    "Light raiding tank",
    "Heavy salvage tank",
    "Fast long-range rocket volleys",
    "Heavy missile artillery",
    "Single-use demolition truck",
    "Short range spray, splash damage",
]
from motion import animate
from models import infantry, vehicle, tex, spec


def render(b, yaw, w, h):
    fg = lib._render_mesh_view(
        b, tex, spec, (44, 180, 120), (255, 170, 55), w, h, yaw, 21, 0.87, 0.5, 2
    )[0]
    Y, X = np.indices((h, w))
    light = np.clip(1 - ((X / w - 0.5) ** 2 + (Y / h - 0.46) ** 2) * 2, 0, 1)
    shadow = np.exp(-((X / w - 0.5) ** 2 * 22 + (Y / h - 0.88) ** 2 * 380))
    bg = Image.fromarray(
        np.clip(
            np.array([28, 37, 40]) + (light * 52 - shadow * 54)[:, :, None], 0, 255
        ).astype("uint8")
    )
    bg.paste(fg, mask=fg.getchannel("A"))
    return bg


sheet = Image.new("RGB", (1200, 7 * 221), "#202829")
font = lib._load_font(19, True)


def create(k, row):
    name, c, hp, speed, r, d, n, reload, splash = row
    uid = "zzz_dust_" + name.lower().replace(" ", "_")
    folder = units / uid
    for sub in ["objects3d", "units", "unittextures", "scripts", "unitpics", "sounds"]:
        (folder / sub).mkdir(parents=True, exist_ok=True)
    foot = k < 6
    size = 2 if foot and k != 3 or k in (6, 10, 13) else 3
    tier = 2 if k in (5, 9, 10, 11) else 1
    b = lib.PieceMesh("base")
    (infantry if foot else vehicle)(k, b)
    a, f = [uid + "_" + i + ".png" for i in "12"]
    Image.fromarray(tex).save(folder / "unittextures" / a)
    Image.fromarray(spec).save(folder / "unittextures" / f)
    path = folder / "objects3d" / (uid + ".s3o")
    height = 17 if foot and k != 3 else 27
    lib.write_s3o(
        path, b, a, f, 13 if foot and k != 3 else 32, height, (0, height / 2, 0)
    )
    lib.validate_s3o(path, a, f)
    x = k % 2 * 600
    y = k // 2 * 221
    for i, yaw in enumerate((-38, 128)):
        im = render(b, yaw, 287, 182)
        sheet.paste(im, (x + 7 + 288 * i, y))
        if not i:
            icon = render(b, yaw, 256, 256)
            draw = ImageDraw.Draw(icon)
            for j in range(tier):
                x0 = 10 + 18 * j
                draw.polygon(
                    [(x0, 26), (x0 + 8, 8), (x0 + 19, 8), (x0 + 11, 26)], fill="#ffcd72"
                )
            icon.resize((128, 128), Image.Resampling.LANCZOS).save(
                folder / "unitpics" / (uid + ".png")
            )
    ImageDraw.Draw(sheet).text((x + 14, y + 188), name, font=font, fill="#edcc8c")
    template = json.loads((units / "zzz_test_prism_tank/unit.json").read_text())
    template.update(
        id=uid,
        name=name,
        description=roles[k],
        author="Dust Column",
        tags=["dust", "infantry" if foot else "vehicle", "t" + str(tier)],
    )
    for j in (1, 2):
        template["builders"]["t" + str(j)] = [
            fac + ("a" if j == 2 else "") + ("lab" if foot else "vp")
            for fac in ["arm", "cor", "leg"]
        ]
    template["options"][1]["default"] = "t" + str(tier)
    if not r:
        template["options"].pop()
    (folder / "unit.json").write_text(json.dumps(template, indent=2) + "\n")
    script = animate(k, speed, reload)
    widget = folder / "luaui/widgets"
    widget.mkdir(exist_ok=True, parents=True)
    (widget / (uid + "_voice.lua")).write_text(
        Path(__file__).with_name("reply.lua").read_text().replace("__UNIT__", uid)
    )
    extra = ""
    if r:
        rocket = k in (2, 10, 11)
        kind = "MissileLauncher" if rocket else "Flame" if k == 13 else "Cannon"
        params = (
            "startvelocity=160, weaponacceleration=140, smoketrail=true, trajectoryheight=0.35, flighttime=6, tracks=true, turnrate=8000,"
            if rocket
            else (
                'colormap="0.4 0.7 0.1 0.7  0.3 0.6 0.1 0.4  0 0 0 0", duration=1,'
                if k == 13
                else "gravityaffected=true,"
            )
        )
        extra = f"""
    weapondefs = {{
      main = {{
        name="{name} attack", weapontype="{kind}", turret=true,
        range={r}, reloadtime={reload}, burst={n}, burstrate=0.075,
        areaofeffect={splash}, noselfdamage=true, cratermult=0,
        weaponvelocity={460 if rocket else 320 if k==13 else 880},
        soundstart="{'rocklit1' if rocket else 'cannhvy1' if k in (8,9) else 'minigun2'}",
        {params}
        damage={{default={d}, vtol={32 if k==7 else d}, subs=0}},
      }},
    }},
    weapons={{{{def="MAIN", onlytargetcategory="{'NOTSUB' if k in (2,7) else 'SURFACE'}"}}}},
"""
        if k == 5:
            extra += "    cancloak=true, cloakcost=20, cloakcostmoving=55, mincloakdistance=135,\n"
    elif k == 0:
        extra = """
    builder=true, canassist=true, canrepair=true, canreclaim=true,
    workertime=65, builddistance=125, terraformSpeed=300,
    buildoptions={"armmex","armsolar","armwin","armmakr","armlab","armvp","armllt","armrad","armdrag"},
"""
    else:
        extra = "    canattack=true, kamikaze=true, kamikazedistance=40, kamikazeuseLOS=true, selfdestructcountdown=0,\n"
    (folder / "scripts" / (uid + ".lua")).write_text(script)
    width = 10 if foot and k != 3 else 26
    death = "largeBuildingExplosionGeneric" if k == 12 else "mediumExplosionGeneric"
    (folder / "units" / (uid + ".lua")).write_text(f"""return {{
  {uid} = {{
    objectname="{uid}.s3o", script="{uid}.lua", buildpic="{uid}.png",
    metalcost={c}, energycost={c*9}, buildtime={c*16}, health={hp},
    canmove=true, canpatrol=true, speed={speed}, turnrate={1400 if foot else 495},
    footprintx={size}, footprintz={size}, movementclass="{'BOT' if foot else 'TANK'}{size}",
    maxacc={.3 if foot else .095}, maxdec=0.22, maxslope={30 if foot else 14}, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 {height//2} 0",
    collisionvolumescales="{width} {height} {width if foot else 34}",
    sightdistance={520 if k in (5,7) else 370},
    explodeas="{'smallExplosionGeneric' if foot else 'mediumExplosionGeneric'}",
    selfdestructas="{death}Selfd",
    customparams={{dustvoice="{uid}", techlevel={tier}, model_author="Dust Column", unitgroup="{'builder' if not k else 'weapon'}"}},

{extra}  }},
}}
""")


if __name__ == "__main__":
    for k, row in enumerate(rows):
        create(k, row)
    sheet.save(units / "zzz_dust_worker/source/roster.jpg", quality=91)
