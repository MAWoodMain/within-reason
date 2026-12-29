"""Skyfair unit definitions and TD catalog data."""

from dataclasses import dataclass


PREFIX = "zzz_skyfair_"


@dataclass(frozen=True)
class Tower:
    name: str
    description: str
    category: str
    cost: int
    footprint: int
    range: int
    damage: int = 0
    reload: float = 0
    splash: int = 0
    velocity: int = 0


@dataclass(frozen=True)
class Float:
    name: str
    description: str
    domain: str
    tier: int
    hp: int
    speed: int
    bounty: int
    lives: int
    child: str | None = None


TOWERS = (
    Tower("Spring Needle", "Fast single shots against ground runners.",
          "basic", 90, 2, 435, 55, 0.36, 8, 1650),
    Tower("Spool Spinner", "Rapid bursts against tight ground packs.",
          "splash", 180, 2, 350, 92, 0.56, 106, 980),
    Tower("Confetti Mortar", "Long arcing shots scatter wide bursts of confetti.",
          "splash", 300, 3, 720, 440, 1.35, 166, 450),
    Tower("Rivet Press", "Heavy single hits punch through armored floats.",
          "heavy", 420, 3, 820, 880, 1.9, 12, 1800),
    Tower("Kite Reel", "Tracking cable hooks target airborne kites.",
          "anti_air", 260, 2, 820, 264, 0.48, 68, 840),
    Tower("Lantern House", "Reveals Mistbells within 650 elmos. Ranks extend range.",
          "support", 120, 2, 650),
)

FLOATS = (
    Float("Pip", "Tiny canvas runner with a winding key.", "standard", 1, 100, 85, 6, 1),
    Float("Twinpod", "Teal twin-lobed shell that releases two Pips.",
          "standard", 2, 120, 62, 4, 2, "pip"),
    Float("Concertina", "Pleated parade float that releases two Pips.",
          "standard", 3, 410, 68, 14, 2, "pip"),
    Float("Carousel", "Striped canopy float that releases two Twinpods.",
          "standard", 4, 610, 56, 12, 4, "twinpod"),
    Float("Button", "A small sewn disc rolling on a single wheel.",
          "swarm", 1, 50, 102, 4, 1),
    Float("Whistler", "Swept fins mark this fast ground runner.",
          "fast", 2, 155, 135, 12, 1),
    Float("Clamp", "Riveted crab shell that releases two Pips.",
          "armored", 3, 2150, 40, 53, 2, "pip"),
    Float("Mistbell", "A concealed bell float. Reveal it with a Lantern or Juno.",
          "stealth", 2, 260, 78, 20, 1),
    Float("Skimmer", "A high triangular paper kite. Target it with a Kite Reel.",
          "air", 1, 205, 115, 16, 1),
    Float("Manta", "A broad double-wing kite. Target it with a Kite Reel.",
          "air", 3, 820, 78, 42, 2),
    Float("Drum Major", "Towering bass drum that releases two Twinpods.",
          "boss", 4, 8300, 44, 248, 5, "twinpod"),
    Float("Grand Whale", "The navy parade flagship releases two Clamps.",
          "boss", 5, 12000, 38, 320, 5, "clamp"),
)


def key(unit):
    return unit.name.lower().replace(" ", "")


def manifest(unit):
    tower = isinstance(unit, Tower)
    if tower:
        category = "utility" if unit.category == "support" else "defense"
        td = {
            "role": "tower", "category": unit.category, "cost": unit.cost,
            "footprint": [unit.footprint, unit.footprint], "sellRefundRatio": 0.75,
        }
        if unit.category == "support":
            td["counters"] = ["stealth"]
        elif unit.category == "anti_air":
            td["counters"] = ["air"]
    else:
        category = "air" if unit.domain == "air" else "ground"
        td = {
            "role": "creep", "domains": [unit.domain], "tier": unit.tier,
            "hp": unit.hp, "speed": unit.speed, "bounty": unit.bounty, "livesCost": unit.lives,
        }
        if unit.child:
            td["splitInto"] = {"unitId": PREFIX + unit.child, "count": 2}
    td["packTag"] = "skyfair"
    return {
        "id": PREFIX + key(unit),
        "name": unit.name,
        "kind": "building" if tower else "unit",
        "category": category,
        "group": "Skyfair",
        "description": unit.description,
        "author": "Within Reason",
        "modes": ["td"],
        "tags": ["skyfair", unit.category if tower else unit.domain],
        "td": td,
    }


def tower_weapon(unit):
    anti_air = unit.category == "anti_air"
    mortar = key(unit) == "confettimortar"
    spinner = key(unit) == "spoolspinner"
    fields = {
        "name": unit.name,
        "weapontype": "MissileLauncher" if anti_air else ("Cannon" if mortar else "BeamLaser"),
        "range": unit.range,
        "reloadtime": unit.reload,
        "weaponvelocity": unit.velocity,
        "areaofeffect": unit.splash,
        "edgeeffectiveness": 0.45 if anti_air else (0.62 if spinner or mortar else 0.15),
        "avoidfriendly": False,
        "avoidfeature": False,
        "avoidground": False,
        "collidefriendly": False,
        "collidefeature": False,
        "collideground": mortar,
        "canattackground": not anti_air,
        "noselfdamage": True,
        "turret": True,
        "tolerance": 6000,
        "craterareaofeffect": 0,
        "craterboost": 0,
        "cratermult": 0,
        "impulsefactor": 0,
        "impulseboost": 0,
        "energypershot": 0,
        "damage": {"default": unit.damage, "vtol": unit.damage if anti_air else 0},
        "explosiongenerator": "custom:zzz_skyfair_" + key(unit) + "_impact",
    }
    if anti_air:
        fields.update(tracks=True, turnrate=52000, startvelocity=300, weaponacceleration=920,
                      flighttime=2, smoketrail=False, cylinderTargeting=1,
                      castshadow=False, model="zzz_skyfair_kitehook.s3o")
    elif mortar:
        fields.update(hightrajectory=0, gravityaffected=True, size=4, rgbcolor="0.95 0.47 0.23")
    else:
        fields.update(thickness=2.6 if spinner else 1.8, corethickness=0.68,
                      beamtime=0.08, beamttl=3, beamdecay=0.7, minintensity=1,
                      laserflaresize=2.5, targetmoveerror=0, rgbcolor="1.0 0.53 0.18")
    return fields


def unit_definition(unit, bounds):
    ident = PREFIX + key(unit)
    tower = isinstance(unit, Tower)
    air = not tower and unit.domain == "air"
    stealth = not tower and unit.domain == "stealth"
    support = tower and unit.category == "support"
    anti_air = tower and unit.category == "anti_air"
    width, height, length = bounds
    footprint = unit.footprint if tower else (3 if unit.tier >= 4 else 2)
    custom = {
        "techlevel": 1 if tower else min(unit.tier, 4),
        "unitgroup": ("util" if support else "aa" if anti_air or air else "weapon"),
        "td_role": "tower" if tower else "creep",
        "i18n_en_humanname": unit.name,
        "i18n_en_tooltip": unit.description,
    }
    definition = {
        "name": unit.name,
        "description": unit.description,
        "objectname": ident + ".s3o",
        "script": ident + ".lua",
        "buildpic": ident + ".png",
        "health": 1500 if tower else unit.hp,
        "metalcost": unit.cost if tower else unit.bounty,
        "energycost": 0,
        "energyupkeep": 0,
        "buildtime": 1 if tower else 100,
        "footprintx": footprint,
        "footprintz": footprint,
        "maxslope": 36,
        "maxwaterdepth": 0,
        "reclaimable": False,
        "canreclaim": False,
        "canselfd": False,
        "canattack": tower and not support,
        "cancloak": stealth,
        "initcloaked": stealth,
        "corpse": "",
        "explodeas": "NOWEAPON",
        "selfdestructas": "NOWEAPON",
        "category": "ALL VTOL" if air else "ALL SURFACE NOTAIR",
        "sightdistance": max(650, unit.range) if tower else 160,
        "collisionvolumetype": "Box" if tower or air else "Ell",
        "collisionvolumeoffsets": "0 0 0",
        "collisionvolumescales": f"{round(width)} {round(height)} {round(length)}",
        "customparams": custom,
    }
    if tower:
        definition.update(yardmap=" ".join(["o" * footprint] * footprint),
                          nochasecategory="SURFACE" if anti_air else "VTOL")
        custom.update(td_category=unit.category, td_base_cost=unit.cost)
        if support:
            definition["radardistance"] = unit.range
            custom["td_detector_radius"] = unit.range
        else:
            definition["weapondefs"] = {"launcher": tower_weapon(unit)}
            definition["weapons"] = [{
                "def": "LAUNCHER", "onlytargetcategory": "VTOL" if anti_air else "SURFACE",
                "fastautoretargeting": True,
            }]
    else:
        definition.update(
            canmove=True, canfly=air, blocking=not air, speed=unit.speed,
            maxacc=0.34 if air else 0.28, maxdec=0.31 if air else 0.32,
            turninplace=True, turninplaceanglelimit=360, turnrate=1240,
            stealth=stealth, nochasecategory="ALL",
        )
        custom.update(td_tier=unit.tier, td_bounty=unit.bounty, td_lives_cost=unit.lives)
        if air:
            definition.update(hoverattack=True, cruisealtitude=86, collide=False, canland=False)
            custom["armordef"] = "vtol"
        else:
            definition["movementclass"] = "TANK3" if footprint == 3 else "TANK2"
        if stealth:
            definition.update(cloakcost=0, cloakcostmoving=0, mincloakdistance=0)
    return {ident: definition}
