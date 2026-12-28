-- Dust Column aviation. Fixed-wing planes make attack runs, rotorcraft can hold
-- station. All frames share one piece-driven flight script.
local plans = VFS.Include("gamedata/zzz_column_plans.lua")
local units = {}

local function aircraft(name, tier, role, hover, metal, energy, time, hp, speed, altitude, sight, size, hitbox)
    local id = "zzz_column_air_" .. name
    local u = {
        objectname = id .. ".s3o", script = "zzz_column_air.lua", buildpic = id .. ".png",
        blocking = false, collide = hover, canfly = true, canmove = true, canpatrol = true,
        footprintx = size, footprintz = size, maxslope = 10, maxwaterdepth = 0,
        collisionvolumetype = "Box", collisionvolumescales = hitbox, collisionvolumeoffsets = "0 0 0",
        metalcost = metal, energycost = energy, buildtime = time, health = hp,
        speed = speed, cruisealtitude = altitude, sightdistance = sight,
        explodeas = tier == 1 and "smallExplosionGenericAir" or "mediumExplosionGeneric",
        selfdestructas = "mediumExplosionGenericSelfd",
        customparams = {techlevel = tier, armordef = "vtol", unitgroup = role, model_author = "Dust Column"},
        sounds = {ok = {"vtolarmv"}, select = {"vtolarac"}, underattack = "warning1"},
    }
    if hover then
        u.hoverattack, u.turninplaceanglelimit, u.turnrate = true, 360, 850
        u.maxacc, u.maxdec = 0.16, 0.38
    else
        u.usesmoothmesh, u.turnradius = true, 68
        u.maxacc, u.maxdec = 0.065, 0.05
        u.maxaileron, u.maxelevator, u.maxrudder = 0.014, 0.011, 0.006
        u.maxbank, u.maxpitch = 0.8, 0.62
        u.speedtofront, u.wingangle, u.wingdrag = 0.064, 0.063, 0.13
    end
    units[id] = u
    return u
end

local function construct(u, menu, work, reach)
    u.builder, u.canassist, u.canrepair, u.canreclaim = true, true, true, true
    u.turnrate, u.maxacc = 340, 0.095
    u.workertime, u.terraformspeed, u.builddistance = work, work * 5, reach
    u.buildoptions = menu
end
construct(aircraft("rigger", 1, "builder", true, 115, 2100, 5100, 195, 133, 72, 420, 2, "16 12 27"), plans.air1, 48, 142)
construct(aircraft("forge", 2, "builder", true, 360, 11400, 21600, 320, 162, 85, 445, 3, "36 14 28"), plans.air2, 122, 155)

local function arm(u, target, weapon)
    u.nochasecategory = target == "VTOL" and "NOTAIR" or "VTOL"
    weapon.cratermult, weapon.craterboost = 0, 0
    weapon.noselfdamage, weapon.avoidfeature, weapon.collidefriendly = true, false, false
    u.weapondefs = {payload = weapon}
    u.weapons = {{def = "PAYLOAD", onlytargetcategory = target}}
end

local lifter = aircraft("lifter", 1, "util", true, 89, 1560, 4140, 365, 191, 102, 430, 3, "19 15 36")
lifter.hoverattack, lifter.collide, lifter.turnrate = false, false, 535
lifter.loadingradius, lifter.verticalspeed, lifter.releaseheld = 280, 4, true
lifter.transportcapacity, lifter.transportmass, lifter.transportsize = 1, 750, 3
lifter.transportunloadmethod, lifter.customparams.crashable = 0, 0

local scout = aircraft("moth", 1, "util", false, 45, 1250, 2380, 80, 330, 174, 835, 2, "20 8 24")
scout.category, scout.radardistance, scout.maxacc = "LIGHTAIRSCOUT", 985, 0.19

local balloon = aircraft("lantern", 2, "util", true, 300, 9400, 16300, 1120, 98, 168, 980, 3, "23 23 48")
balloon.radardistance, balloon.radardistancejam = 2330, 425
balloon.turnrate, balloon.maxacc, balloon.maxdec = 290, 0.065, 0.16
balloon.onoffable, balloon.activatewhenbuilt, balloon.energyupkeep = true, true, 65

local function fighter(u, advanced)
    u.airsightdistance, u.maxacc = advanced and 1150 or 960, advanced and 0.24 or 0.19
    u.customparams.fighter, u.customparams.attacksafetydistance = 1, 310
    arm(u, "VTOL", {
        name = "Air pursuit missile", weapontype = "MissileLauncher", canattackground = false,
        model = "cormissilefighter.s3o", cegtag = "missiletrailfighter",
        soundstart = "Rocklit3", explosiongenerator = "custom:genericshellexplosion-tiny-air",
        range = advanced and 790 or 635, reloadtime = advanced and 1.28 or 1.7,
        burst = 2, burstrate = 0.14, areaofeffect = 12,
        tracks = true, turnrate = 22000, startvelocity = 455, flighttime = 1.35,
        burnblow = true, tolerance = 12000, weaponacceleration = 440, weaponvelocity = 910,
        damage = {default = 12, commanders = 4, vtol = advanced and 160 or 106},
    })
end
fighter(aircraft("thorn", 1, "aa", false, 78, 2770, 3310, 185, 295, 123, 420, 2, "22 9 29"), false)
fighter(aircraft("needle", 2, "aa", false, 166, 5940, 11400, 375, 371, 162, 460, 2, "24 9 37"), true)

arm(aircraft("shrike", 1, "weapon", true, 145, 2350, 5070, 545, 194, 83, 510, 2, "15 13 32"), "SURFACE", {
    name = "Chin autocannon", weapontype = "Cannon", turret = true, gravityaffected = true,
    range = 320, reloadtime = 1.4, burst = 6, burstrate = 0.095, areaofeffect = 24,
    accuracy = 36, sprayangle = 640, tolerance = 4500, weaponvelocity = 1120,
    size = 1.5, rgbcolor = "1 0.77 0.32", soundstart = "flashemg",
    explosiongenerator = "custom:plasmahit-small", damage = {default = 11, subs = 0},
})
arm(aircraft("hornet", 2, "weapon", true, 389, 7860, 18800, 1840, 147, 106, 560, 3, "29 16 43"), "SURFACE", {
    name = "Rocket rack", weapontype = "MissileLauncher", turret = true, range = 456,
    reloadtime = 3.2, burst = 6, burstrate = 0.155, areaofeffect = 52,
    model = "cormissilefighter.s3o", cegtag = "missiletrailfighter", soundstart = "Rocklit3",
    explosiongenerator = "custom:genericshellexplosion-small",
    startvelocity = 220, weaponacceleration = 235, weaponvelocity = 550, flighttime = 1.75,
    tolerance = 6000, sprayangle = 580, tracks = true, turnrate = 6700,
    damage = {default = 68, subs = 0},
})

local function bomb(u, heavy)
    arm(u, "SURFACE", {
        name = "Demolition charge", weapontype = "AircraftBomb", gravityaffected = true,
        range = 1280, reloadtime = heavy and 7.8 or 6.3, burst = heavy and 3 or 4,
        burstrate = heavy and 0.16 or 0.23, areaofeffect = heavy and 185 or 132,
        edgeeffectiveness = heavy and 0.71 or 0.52, model = heavy and "airbombt2.s3o" or "airbomb.s3o",
        explosiongenerator = heavy and "custom:genericshellexplosion-large-bomb" or "custom:genericshellexplosion-medium-bomb",
        soundhit = heavy and "bombsmed2" or "bombssml1", soundstart = "bombrel",
        damage = {default = heavy and 412 or 122, subs = heavy and 65 or 22},
    })
end
bomb(aircraft("kettle", 1, "weapon", false, 142, 4170, 4710, 660, 232, 161, 455, 3, "29 12 33"), false)
bomb(aircraft("squall", 2, "weapon", false, 258, 13200, 24500, 1230, 242, 209, 470, 3, "43 14 43"), true)

local gull = aircraft("gull", 2, "sub", false, 255, 9850, 16100, 945, 251, 109, 550, 3, "32 15 35")
gull.sonardistance = 650
arm(gull, "NOTHOVER", {
    name = "Underwing torpedoes", weapontype = "TorpedoLauncher", waterweapon = true,
    turret = false, tracks = true, burnblow = true, avoidfriendly = false,
    range = 425, reloadtime = 6.6, burst = 2, burstrate = 0.32, areaofeffect = 24,
    mygravity = 0.1, startvelocity = 38, turnrate = 20500, weaponacceleration = 40,
    weaponvelocity = 206, flighttime = 4, weapontimer = 6, tolerance = 2100,
    model = "cortorpedo.s3o", cegtag = "torpedotrail-small", soundstart = "bombrel",
    explosiongenerator = "custom:genericshellexplosion-large-uw",
    customparams = {speceffect = "torpwaterpen", land_damage_mult = 0.15, tracking_turn_radius = 500},
    damage = {default = 525},
})
gull.weapons[1].badtargetcategory = "NOTSHIP"
return units
