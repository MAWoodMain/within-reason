local plans = VFS.Include("gamedata/zzz_pelagic_plans.lua")
local defs = {}

local function hull(name, tier, group, size, dimensions, metal, energy, time, hp, speed, sight)
    local id = "zzz_pelagic_" .. name
    local unit = {
        objectname = id .. ".s3o", buildpic = id .. ".png", script = "zzz_pelagic.lua",
        customparams = { techlevel = tier, unitgroup = group, model_author = "The Pelagic Assembly" },
        metalcost = metal, energycost = energy, buildtime = time, health = hp,
        footprintx = size, footprintz = size, collisionvolumetype = "Box",
        collisionvolumescales = dimensions, collisionvolumeoffsets = "0 0 0",
        canmove = true, canpatrol = true, speed = speed, sightdistance = sight,
        activatewhenbuilt = true, cantbetransported = tier == 3,
        explodeas = tier == 3 and "explosiont3xl" or "mediumExplosionGeneric",
        selfdestructas = tier == 3 and "explosiont3xxl" or "mediumExplosionGenericSelfd",
        sounds = {
            select = { "zzz_pelagic_select" }, ok = { "zzz_pelagic_move" },
            underattack = "warning1", canceldestruct = "cancel2",
        },
    }
    if plans[name] then
        unit.builder, unit.canrepair, unit.canassist, unit.canreclaim = true, true, true, true
        unit.buildoptions, unit.sounds.build = plans[name], "zzz_pelagic_build"
        unit.terraformspeed = tier * 500
    end
    defs[id] = unit
    return unit
end

local function crawler(name, tier, group, class, dimensions, metal, energy, time, hp, speed, turn, sight)
    local size = tonumber(class:sub(-1))
    local unit = hull(name, tier, group, size, dimensions, metal, energy, time, hp, speed, sight)
    -- BAR treats HOVER3 with positive maxwaterdepth as a convertible ship.
    -- Keep it targetable by torpedoes even when running at the surface.
    unit.movementclass, unit.maxwaterdepth, unit.maxslope = class, 5000, 22
    -- BAR classifies convertible hulls as ships for torpedo targeting.
    -- Keep the land configuration buildable on maps without open water.
    if class == "HOVER3" or class == "HOVER7" then
        unit.customparams.restrictions_exclusion = "_nosea_"
    end
    unit.turnrate, unit.turninplace, unit.turninplaceanglelimit = turn, true, 90
    unit.maxacc, unit.maxdec = speed / 800, speed / 325
    unit.sonardistance = sight
    unit.corpse = "HEAP"
    unit.featuredefs = {
        heap = {
            blocking = false, category = "heaps", reclaimable = true, resurrectable = 0,
            footprintx = size, footprintz = size, height = 5, object = "Units/arm3X3F.s3o",
            damage = math.floor(hp / 4), metal = math.floor(metal * 0.35),
        },
    }
    return unit
end

local function mount(unit, key, targets, weapon)
    unit.weapondefs = unit.weapondefs or {}
    unit.weapons = unit.weapons or {}
    weapon.turret = not unit.canfly
    weapon.noselfdamage, weapon.cratermult = true, 0
    unit.weapondefs[key] = weapon
    unit.weapons[#unit.weapons + 1] = { def = key:upper(), onlytargetcategory = targets, fastautoretargeting = true }
    unit.nochasecategory = targets == "VTOL" and "NOTAIR" or "VTOL"
    return weapon
end

-- The terrain controller switches slots in place, preserving orders, XP and health.
local function gun(unit, name, range, reload, velocity, radius, damage, wet)
    local heavy = damage >= 200
    return mount(unit, wet and "sea" or "deck", "SURFACE", {
        name = name, weapontype = "Cannon", range = range, reloadtime = reload,
        weaponvelocity = velocity, gravityaffected = true, areaofeffect = radius,
        edgeeffectiveness = 0.24, impulsefactor = 0.22,
        soundstart = heavy and "zzz_pelagic_heavy" or "zzz_pelagic_light",
        soundhit = "zzz_pelagic_impact",
        explosiongenerator = "custom:genericshellexplosion-" .. (heavy and "large" or "small"),
        damage = { default = damage, vtol = 0, subs = 0 },
    })
end

local function torpedo(unit, range, reload, damage, subDamage)
    return mount(unit, "torpedo", "NOTHOVER", {
        name = "Cavitating torpedo", weapontype = "TorpedoLauncher",
        range = range, reloadtime = reload, areaofeffect = 32,
        startvelocity = 145, weaponvelocity = 255, weaponacceleration = 45,
        flighttime = 6, weapontimer = 6, turnrate = 21000, tolerance = 12000,
        tracks = true, waterweapon = true, firesubmersed = true, burnblow = true,
        avoidfriendly = false, collidefriendly = false, soundstart = "zzz_pelagic_torpedo",
        model = "torpedo.s3o", cegtag = "torpedotrail-small",
        explosiongenerator = "custom:genericshellexplosion-small-uw",
        damage = { default = damage, subs = subDamage or math.floor(damage * 1.18), vtol = 0 },
    })
end

local function missiles(unit, range, reload, damage)
    unit.airsightdistance = range + 270
    return mount(unit, "intercept", "VTOL", {
        name = "Breach missiles", weapontype = "MissileLauncher", canattackground = false,
        range = range, reloadtime = reload, tracks = true, burnblow = true,
        startvelocity = 560, weaponacceleration = 425, weaponvelocity = 1100,
        turnrate = unit.canfly and 35000 or 59000, flighttime = 2, tolerance = 12000,
        areaofeffect = unit.canfly and 90 or 55, edgeeffectiveness = 0.52, avoidfriendly = false,
        model = "cormissilefighter.s3o", cegtag = "missiletrailfighter",
        soundstart = "zzz_pelagic_missile", explosiongenerator = "custom:genericshellexplosion-tiny-aa",
        damage = { default = 1, vtol = damage },
    })
end

local tender = crawler("tender", 1, "builder", "ABOT3", "26 28 30", 155, 2050, 4370, 990, 52, 710, 385)
tender.workertime, tender.builddistance, tender.energymake = 95, 155, 6
local architect = crawler("architect", 2, "builder", "ABOT3", "36 34 36", 455, 6800, 11000, 1910, 49, 640, 415)
architect.workertime, architect.builddistance, architect.energymake = 225, 195, 13

local scout = crawler("sandcrab", 1, "weapon", "ABOT3", "20 15 24", 44, 490, 1210, 170, 126, 1080, 620)
mount(scout, "lamp", "SURFACE", {
    name = "Focusing lamp", weapontype = "BeamLaser", range = 225, reloadtime = 0.85,
    beamtime = 0.12, thickness = 1.15, rgbcolor = "0.2 0.9 1", weaponvelocity = 960,
    areaofeffect = 8, impactonly = true, tolerance = 10000,
    explosiongenerator = "custom:laserhit-small-blue", soundstart = "zzz_pelagic_beam",
    damage = { default = 33, vtol = 0, subs = 0 },
})
torpedo(scout, 230, 1.8, 53)

-- Surface skimmers cross the shoreline without a ship-only pathing restriction.
local tank = crawler("mudskipper", 1, "weapon", "HOVER3", "30 22 34", 220, 2120, 3780, 1630, 59, 545, 425)
local rivets = gun(tank, "Rivet thrower", 345, 1.63, 605, 40, 125)
rivets.damage.lboats, rivets.damage.hvyboats = 82, 43
local lightTube = torpedo(tank, 410, 2.5, 120, 36)
lightTube.damage.hvyboats = 70

local sentry = crawler("barnacle", 1, "weapon", "ABOT3", "22 18 22", 130, 1560, 2850, 1040, 51, 690, 455)
gun(sentry, "Anchor gun", 450, 1.2, 760, 28, 115)
torpedo(sentry, 475, 2.25, 209)

local skiff = crawler("skiff", 1, "aa", "HOVER3", "30 24 30", 180, 2190, 3420, 880, 60, 565, 390)
local pair = missiles(skiff, 730, 2.8, 109)
pair.burst, pair.burstrate = 2, 0.2

local mortar = crawler("cuttlefish", 1, "weapon", "ATANK3", "30 26 34", 175, 2410, 3540, 675, 45, 550, 380)
local lob = gun(mortar, "Ink mortar", 715, 5.4, 385, 104, 248)
lob.hightrajectory, lob.accuracy = 1, 100
torpedo(mortar, 555, 4.9, 202)

local raider = crawler("lobster", 2, "weapon", "ABOT3", "34 32 36", 350, 4930, 6260, 2080, 85, 850, 465)
local pinch = gun(raider, "Pincher autocannon", 310, 1.4, 780, 28, 83)
pinch.burst, pinch.burstrate = 3, 0.18
torpedo(raider, 365, 1.7, 200)

local siege = crawler("kraken", 2, "weapon", "ATANK3", "42 34 44", 660, 11600, 14100, 1830, 39, 390, 435)
local salvo = gun(siege, "Seismic mortar", 1040, 6.9, 495, 128, 458)
salvo.hightrajectory, salvo.accuracy, salvo.burst, salvo.burstrate = 1, 115, 2, 0.56
torpedo(siege, 685, 6.5, 491)

local heavy = crawler("hammerhead", 2, "weapon", "HABOT5", "48 46 48", 1050, 14700, 19400, 6880, 46, 475, 485)
gun(heavy, "Compression ram", 450, 2.0, 650, 79, 725)
torpedo(heavy, 505, 2.8, 350, 185)

local dread = crawler("dreadnought", 3, "weapon", "HOVER7", "74 60 100", 4900, 94500, 127000, 19300, 31, 245, 565)
dread.customparams.armordef = "hvyboats"
local land = gun(dread, "Beachhead battery", 740, 4.2, 695, 100, 865)
land.burst, land.burstrate = 3, 0.42
local sea = gun(dread, "Pelagic broadside", 1160, 5.2, 565, 125, 950, true)
sea.burst, sea.burstrate = 3, 0.38

local function submarine(name, dimensions, metal, energy, time, hp, speed, sight)
    local sub = hull(name, 2, "sub", 4, dimensions, metal, energy, time, hp, speed, sight)
    sub.movementclass, sub.minwaterdepth, sub.waterline = "UBOAT4", 34, 36
    sub.upright, sub.turninplace, sub.turnrate = true, true, 495
    sub.maxacc, sub.maxdec = 0.054, 0.085
    sub.customparams.armordef, sub.collisionvolumetype = "subs", "CylZ"
    sub.sonardistance = sight + 235
    sub.sounds.select = { "zzz_pelagic_sonar" }
    sub.explodeas, sub.selfdestructas = "smallExplosionGeneric-uw", "smallExplosionGenericSelfd-uw"
    return sub
end

local angler = submarine("angler", "28 22 64", 650, 9700, 12400, 1220, 71, 455)
angler.stealth, angler.sonarstealth = true, true
torpedo(angler, 485, 2.6, 260)
angler.nochasecategory = "VTOL HOVER"

local decoy = submarine("decoy", "14 12 16", 1, 1, 100, 60, 91, 515)
decoy.reclaimable, decoy.capturable, decoy.cantbetransported = false, false, true
decoy.decoyfor = "zzz_pelagic_angler"
decoy.blocking = false

local shelf = hull("shelf", 3, "builder", 9, "126 72 170", 7100, 121000, 162000, 21800, 43, 635)
shelf.movementclass, shelf.minwaterdepth, shelf.waterline = "BOAT9", 34, 16
shelf.floater, shelf.turninplace, shelf.turnrate = true, true, 175
shelf.maxacc, shelf.maxdec = 0.023, 0.04
shelf.customparams.armordef = "hvyboats"
shelf.sonardistance, shelf.radardistance = 810, 1650
shelf.workertime, shelf.builddistance, shelf.energystorage = 650, 345, 1500
shelf.canattack = true
local flak = missiles(shelf, 860, 2.4, 165)
flak.burst, flak.burstrate = 3, 0.14

local function aircraft(name, tier, group, dimensions, metal, energy, time, hp, speed, altitude)
    local unit = hull(name, tier, group, 3, dimensions, metal, energy, time, hp, speed, 465)
    unit.canfly, unit.blocking, unit.collide = true, false, false
    unit.sounds.select = { "zzz_pelagic_flight" }
    unit.usesmoothmesh, unit.turnradius, unit.cruisealtitude = true, 72, altitude
    unit.maxacc, unit.maxdec = group == "aa" and 0.23 or 0.078, 0.05
    unit.maxaileron, unit.maxelevator, unit.maxrudder = 0.014, 0.011, 0.006
    unit.maxbank, unit.maxpitch = 0.8, 0.62
    unit.speedtofront, unit.wingangle, unit.wingdrag = 0.064, 0.063, 0.13
    unit.customparams.armordef = "vtol"
    unit.explodeas = "smallExplosionGenericAir"
    if group == "aa" then
        unit.customparams.fighter = 1
        unit.customparams.attacksafetydistance = 270
    end
    return unit
end

local ray = aircraft("ray", 1, "aa", "30 10 30", 75, 3100, 3820, 182, 312, 149)
missiles(ray, 540, 1.38, 190)
local osprey = aircraft("osprey", 2, "aa", "35 13 35", 160, 6250, 12900, 335, 373, 161)
missiles(osprey, 780, 1.18, 380)
local shrimp = aircraft("shrimp", 1, "aa", "20 8 20", 1, 300, 500, 145, 282, 120)
shrimp.reclaimable, shrimp.capturable, shrimp.cantbetransported = false, false, true
missiles(shrimp, 490, 1.55, 118)

local function bomb(unit, advanced)
    mount(unit, "depthcharge", "SURFACE", {
        name = "Pressure charges", weapontype = "AircraftBomb", gravityaffected = true,
        range = 1280, reloadtime = advanced and 8 or 6.6, burst = advanced and 3 or 4,
        burstrate = 0.21, areaofeffect = advanced and 166 or 128, edgeeffectiveness = 0.6,
        model = advanced and "airbombt2.s3o" or "airbomb.s3o",
        soundstart = "zzz_pelagic_light", soundhit = "zzz_pelagic_impact",
        explosiongenerator = "custom:genericshellexplosion-medium-bomb",
        avoidfeature = false, collidefriendly = false, craterboost = 0,
        damage = { default = advanced and 410 or 125, subs = advanced and 105 or 35 },
    })
end
bomb(aircraft("petrel", 1, "weapon", "42 14 44", 155, 4450, 5100, 690, 226, 162), false)
bomb(aircraft("albatross", 2, "weapon", "52 18 52", 315, 15300, 26100, 1150, 250, 206), true)

return defs
