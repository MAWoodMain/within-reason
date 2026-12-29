local plans = VFS.Include("gamedata/zzz_votive_plans.lua")
local ships = {}

local function hull(id, role, volume, metal, energy, build, hp, speed, turn, sight, sonar)
    local key = "zzz_votive_" .. id
    local size = role == "weaponsub" and 4 or 3
    local ship = {
        objectname = key .. ".s3o", buildpic = key .. ".png", script = "zzz_votive_flotilla.lua",
        customparams = {
            model_author = "The Order of the Last Toll", techlevel = 1,
            unitgroup = role, armordef = size == 4 and "hvyboats" or "lboats",
        },
        collisionvolumetype = "Box", collisionvolumescales = volume, collisionvolumeoffsets = "0 0 0",
        movementclass = "BOAT" .. size, footprintx = size, footprintz = size,
        floater = true, waterline = 0, minwaterdepth = size == 4 and 15 or 10,
        canmove = true, canpatrol = true, activatewhenbuilt = true,
        metalcost = metal, energycost = energy, buildtime = build, health = hp,
        speed = speed, turnrate = turn, maxacc = turn / 10000, maxdec = turn / 8000,
        turninplace = true, turninplaceanglelimit = 90, movestate = 0,
        sightdistance = sight, sonardistance = sonar, nochasecategory = "VTOL",
        sfxtypes = { explosiongenerators = { "custom:waterwake-small" } },
        explodeas = "mediumExplosionGeneric", selfdestructas = "mediumExplosionGenericSelfd",
        sounds = { canceldestruct = "cancel2", underattack = "warning1" },
        corpse = "HEAP",
        featuredefs = {
            heap = {
                blocking = false, category = "heaps", reclaimable = true, resurrectable = 0,
                footprintx = size, footprintz = size, height = 4, object = "Units/arm3X3F.s3o",
                damage = math.floor(hp / 4), metal = math.floor(metal * 0.35),
            },
        },
    }
    ships[key] = ship
    return ship
end

local function equipCrane(ship, power, reach)
    ship.builder, ship.canrepair, ship.canassist, ship.canreclaim = true, true, true, true
    ship.workertime, ship.builddistance, ship.terraformspeed = power, reach, power * 10
end

local warden = hull("warden", "builder", "29 24 50", 205, 1920, 3500, 1010, 68, 425, 400, 170)
equipCrane(warden, 125, 210)
warden.buildoptions = plans.warden
warden.energymake, warden.energystorage = 7, 50

local almoner = hull("almoner", "builder", "31 23 39", 145, 1550, 2800, 840, 99, 520, 395, 275)
equipCrane(almoner, 150, 145)

local function gun(ship, range, velocity, damage, count, reload, splash)
    ship.weapondefs = {
        volley = {
            name = "Deck cannon", weapontype = "Cannon", turret = true,
            range = range, weaponvelocity = velocity, areaofeffect = splash,
            reloadtime = reload, burst = count, burstrate = 0.14,
            noselfdamage = true, cratermult = 0, avoidfeature = false, soundstart = "zzz_votive_cannon",
            damage = { default = damage, subs = 0, vtol = 5 },
        },
    }
    ship.weapons = { { def = "VOLLEY", onlytargetcategory = "SURFACE", badtargetcategory = "VTOL" } }
end

local skiff = hull("skiff", "weapon", "19 16 41", 110, 900, 1830, 540, 132, 680, 635, 190)
gun(skiff, 275, 625, 23, 3, 1.25, 12)

local psalm = hull("psalm", "aa", "25 22 51", 195, 1850, 2900, 880, 95, 480, 510, 120)
psalm.airsightdistance = 920
psalm.weapondefs = {
    refrain = {
        name = "Refrain interceptors", weapontype = "MissileLauncher", turret = true,
        canattackground = false, tracks = true, burnblow = true, noselfdamage = true,
        range = 790, turnrate = 53000, tolerance = 11000, flighttime = 2,
        startvelocity = 590, weaponvelocity = 965, weaponacceleration = 155,
        burst = 2, burstrate = 0.2, reloadtime = 2.25, areaofeffect = 48,
        model = "cormissile.s3o", smoketrail = true, smoketime = 12, smokesize = 4,
        soundstart = "zzz_votive_missile", damage = { default = 1, vtol = 102 },
    },
}
psalm.weapons = { { def = "REFRAIN", onlytargetcategory = "VTOL", badtargetcategory = "LIGHTAIRSCOUT" } }

local abbot = hull("abbot", "weaponsub", "33 28 75", 675, 5340, 8900, 2890, 69, 330, 460, 690)
gun(abbot, 520, 415, 135, 1, 1.55, 44)
abbot.weapondefs.depth = {
    name = "Depth seeker", weapontype = "TorpedoLauncher", turret = true, model = "torpedo.s3o",
    tracks = true, waterweapon = true, burnblow = true, noselfdamage = true,
    avoidfriendly = false, collidefriendly = false, cratermult = 0,
    range = 475, reloadtime = 2.2, areaofeffect = 40, turnrate = 23500, tolerance = 12000,
    startvelocity = 145, weaponvelocity = 240, weaponacceleration = 35, flighttime = 5, weapontimer = 5,
    soundstart = "zzz_votive_torpedo", cegtag = "torpedotrail-small",
    explosiongenerator = "custom:genericshellexplosion-small-uw",
    damage = { default = 240, subs = 335 },
}
abbot.weapons[2] = { def = "DEPTH", onlytargetcategory = "CANBEUW UNDERWATER", badtargetcategory = "NOTSUB" }

return ships
