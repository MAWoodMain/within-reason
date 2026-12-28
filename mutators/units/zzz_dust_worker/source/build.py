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
    ("Worker", 75, 240, 54, 0, 0, 0, 0, 0),
    ("Rebel", 45, 210, 70, 260, 10, 4, 1, 8),
    ("RPG Trooper", 95, 260, 52, 445, 126, 1, 3, 36),
    ("Angry Mob", 270, 1380, 56, 215, 22, 9, 1.45, 24),
    ("Terrorist", 120, 270, 108, 0, 0, 0, 0, 0),
    ("Sharpshooter", 330, 285, 48, 680, 440, 1, 8, 8),
    ("Technical", 105, 555, 124, 285, 15, 6, 1.25, 12),
    ("Quad Cannon", 240, 1050, 75, 455, 12, 12, 1.6, 16),
    ("Scorpion", 185, 1210, 85, 350, 102, 1, 1.8, 40),
    ("Marauder", 430, 3250, 57, 410, 230, 1, 2.1, 64),
    ("Rocket Buggy", 330, 520, 108, 730, 55, 6, 6, 40),
    ("SCUD Launcher", 730, 1020, 43, 1080, 880, 1, 13, 160),
    ("Bomb Truck", 185, 880, 96, 0, 0, 0, 0, 0),
    ("Toxin Tractor", 235, 1220, 69, 315, 14, 10, 1.8, 64),
    ("Stinger Site", 390, 2000, 0, 650, 90, 3, 3.2, 38),
    ("SCUD Storm", 9000, 5900, 0, 72000, 1450, 9, 120, 620),
]
roles = [
    "Builds Armada economy, factories and defences. Repairs and reclaims.",
    "Cheap burst rifle infantry",
    "Long range anti-armour infantry",
    "Seven fighters, short range barrage, shared health",
    "Fast proximity attacker. Keep clear of friendly groups.",
    "Cloaked precision marksman",
    "Fast pickup raider",
    "Four-barrel anti-air and ground support",
    "Light raiding tank",
    "Heavy salvage tank",
    "Fast long-range rocket volleys",
    "Heavy missile artillery",
    "Single-use demolition truck",
    "Close spray and lingering toxic ground. Attack an area to contaminate it.",
    "Three missile crews defend against aircraft and ground units.",
    "Strategic toxic barrage. Nine interceptable missiles, 120s reload. Order a ground attack.",
]
from motion import animate
from sites import stinger, storm, site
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


sheet = Image.new("RGB", (1200, 8 * 221), "#202829")
font = lib._load_font(19, True)


def create(k, row):
    # Collision offsets are relative to the S3O midpoint. Keep the base on the ground.
    name, c, hp, speed, r, d, n, reload, splash = row
    uid = "zzz_dust_" + name.lower().replace(" ", "_")
    folder = units / uid
    for sub in ["objects3d", "units", "unittextures", "scripts", "unitpics", "sounds"]:
        (folder / sub).mkdir(parents=True, exist_ok=True)
    foot = k < 6
    size = 2 if foot and k != 3 else 3
    tier = 2 if k in (5, 9, 10, 11, 15) else 1
    b = lib.PieceMesh("base")
    scale = 1.52 if foot and k != 3 else 1.29 if foot else 1.22
    if k >= 14:
        (stinger if k == 14 else storm)(b)
    else:
        (infantry if foot else vehicle)(k, b)
        b.scale_uniform(scale)
    a, f = [uid + "_" + i + ".png" for i in "12"]
    Image.fromarray(tex).save(folder / "unittextures" / a)
    Image.fromarray(spec).save(folder / "unittextures" / f)
    path = folder / "objects3d" / (uid + ".s3o")
    height = {14: 24, 15: 44}.get(k, round(scale * (17 if foot and k != 3 else 27)))
    lib.write_s3o(
        path,
        b,
        a,
        f,
        {14: 32, 15: 68}.get(k, scale * (13 if foot and k != 3 else 32)),
        height,
        (0, height / 2, 0),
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
        group="Dust Column",
        tags=["dust", "infantry" if foot else "vehicle", "t" + str(tier)],
    )
    if k >= 14:
        definition, script = site(k, uid, template)
        (folder / "unit.json").write_text(json.dumps(template, indent=2) + "\n")
        (folder / "scripts" / (uid + ".lua")).write_text(script)
        (folder / "units" / (uid + ".lua")).write_text(definition)
        return
    for j in (1, 2):
        template["builders"]["t" + str(j)] = [
            fac + ("a" if j == 2 else "") + ("lab" if foot else "vp")
            for fac in ["arm", "cor", "leg"]
        ]
    template["options"][1]["default"] = "t" + str(tier)
    if not r:
        template["options"].pop()
    (folder / "unit.json").write_text(json.dumps(template, indent=2) + "\n")
    script = animate(k, speed / scale, reload)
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
        if k == 13:
            # The fine spray and timed residue share a single animated nozzle.
            extra = (
                extra.replace('soundstart="minigun2"', 'soundstart="flamhvy1"')
                .replace("duration=1,", "duration=1, size=6, sizegrowth=1.1,")
                .replace(
                    "weapondefs = {",
                    """weapondefs={
      residue={
        name="Contaminate",weapontype="Cannon",turret=true,range=315,reloadtime=3.6,
        weaponvelocity=420,gravityaffected=true,areaofeffect=80,noselfdamage=true,
        rgbcolor="0.43 0.9 0.01",size=4,cratermult=0,impulsefactor=0,
        explosiongenerator="custom:acid-damage-gen",
        damage={default=31,subs=0},
        customparams={area_onhit_ceg="acid-area-150-repeat",area_onhit_damageceg="acid-damage-gen",
            area_onhit_time=6,area_onhit_range=105,area_onhit_damage=32,area_onhit_resistance="dust"},
      },""",
                )
                .replace(
                    "weapons={{",
                    'weapons={{def="RESIDUE",onlytargetcategory="SURFACE"},{',
                )
            )
            script += "\nscript.AimFromWeapon2=script.AimFromWeapon1\nscript.QueryWeapon2=script.QueryWeapon1\nfunction script.AimWeapon2() return true end\nscript.Shot2=script.Shot1\n"
    elif k == 0:
        extra = """
    builder=true, canassist=true, canrepair=true, canreclaim=true,
    workertime=55, builddistance=125, terraformSpeed=300,
    buildoptions={"armmex","armsolar","armwin","armmakr","armlab","armvp","armllt","armrad","armdrag"},
"""
    else:
        extra = "    canattack=true, kamikaze=true, kamikazedistance=47, kamikazeuseLOS=true, selfdestructcountdown=0,\n"
    (folder / "scripts" / (uid + ".lua")).write_text(script)
    width = 14 if foot and k != 3 else 32
    energy, work = (1800, 2600) if k == 4 else (c * 9, c * 16)
    death = (
        "crawl_blastsml"
        if k == 4
        else (
            "largeBuildingExplosionGenericSelfd"
            if k == 12
            else "mediumExplosionGenericSelfd"
        )
    )
    (folder / "units" / (uid + ".lua")).write_text(f"""return {{
  {uid} = {{
    objectname="{uid}.s3o", script="{uid}.lua", buildpic="{uid}.png",
    metalcost={c}, energycost={energy}, buildtime={work}, health={hp},
    canmove=true, canpatrol=true, speed={speed}, turnrate={1400 if foot else 495},
    footprintx={size}, footprintz={size}, movementclass="{'BOT' if foot else 'TANK'}{size}",
    maxacc={.3 if foot else .095}, maxdec=0.22, maxslope={30 if foot else 14}, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 0 0",
    collisionvolumescales="{width} {height} {width if foot else 41}",
    sightdistance={520 if k in (5,7) else 370},
    explodeas="{'smallExplosionGeneric' if foot else 'mediumExplosionGeneric'}",
    selfdestructas="{death}",
    customparams={{dustvoice="{uid}", {'areadamageresistance="luaareadamage_dust",' if k==13 else ""} dustinfantry={1 if foot else 0}, techlevel={tier}, model_author="Dust Column", unitgroup="{'builder' if not k else 'weapon'}"}},

{extra}  }},
}}
""")


if __name__ == "__main__":
    for k, row in enumerate(rows):
        create(k, row)
    sheet.save(units / "zzz_dust_worker/source/roster.jpg", quality=91)
