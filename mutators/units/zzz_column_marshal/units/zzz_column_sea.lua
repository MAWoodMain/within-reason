-- The Column's fleet shares the same crane, fire-control and propulsion rig.
local plans = VFS.Include("gamedata/zzz_column_plans.lua")
local wrecks = VFS.Include("gamedata/zzz_column_wrecks.lua")
local ships = {}

local function ship(id, tier, group, width, length, height, size, metal, energy, build, hp, speed, turn, vision, sonar)
    local sub = group == "sub"
    local key = "zzz_column_sea_" .. id
    local hull = {
        objectname = key .. ".s3o", buildpic = key .. ".png", script = "zzz_column_sea.lua",
        customparams = {
            model_author = "Dust Column", techlevel = tier, unitgroup = group,
            armordef = sub and "subs" or (size <= 3 and "lboats" or "hvyboats"),
        },
        collisionvolumeoffsets = sub and "0 0 0" or ("0 " .. (height / 2 - 6) .. " 0"),
        collisionvolumescales = width .. " " .. height .. " " .. length,
        collisionvolumetype = sub and "CylZ" or "Box",
        footprintx = size, footprintz = size,
        movementclass = sub and "UBOAT4" or ("BOAT" .. (size == 6 and 9 or size)),
        minwaterdepth = (sub or size > 3) and 15 or 10,
        floater = not sub, upright = sub, waterline = sub and 42 or 0,
        canmove = true, canpatrol = true, activatewhenbuilt = true,
        metalcost = metal, energycost = energy, buildtime = build, health = hp,
        speed = speed, turnrate = turn, maxacc = turn / 10000, maxdec = turn / 8000,
        turninplace = true, turninplaceanglelimit = 90,
        sightdistance = vision, sonardistance = sonar,
        movestate = 0, nochasecategory = "VTOL",
        explodeas = sub and "smallExplosionGeneric-uw" or "mediumExplosionGeneric",
        selfdestructas = sub and "smallExplosionGenericSelfd-uw" or "mediumExplosionGenericSelfd",
        sfxtypes = { explosiongenerators = { sub and "custom:subbubbles" or "custom:waterwake-small" } },
        weapondefs = {}, weapons = {},
    }
    wrecks.attach(hull, { sea = true })
    ships[key] = hull
    return hull
end

local function mount(hull, key, weapon, targets, avoid)
    weapon.noselfdamage = true
    weapon.turret = true
    weapon.cratermult = 0
    weapon.avoidfeature = false
    hull.weapondefs[key] = weapon
    table.insert(hull.weapons, { def = string.upper(key), onlytargetcategory = targets, badtargetcategory = avoid })
end

local function gun(hull, key, range, velocity, damage, burst, reload, splash)
    mount(hull, key, {
        name = "Deck cannon", weapontype = "Cannon", range = range, weaponvelocity = velocity,
        areaofeffect = splash, reloadtime = reload, burst = burst, burstrate = 0.14,
        soundstart = damage > 130 and "cannhvy1" or "cannon1",
        damage = { default = damage, subs = 0, vtol = 8 },
    }, "SURFACE", "VTOL")
end

local function torps(hull, range, damage, count, reload, hunter)
    -- Surface escorts reserve submerged tubes for divers. Subs must also be
    -- able to attack surface hulls, which lack the CANBEUW category.
    local targets = hull.floater and "CANBEUW UNDERWATER" or "NOTHOVER"
    mount(hull, "fish", {
        name = "Homing torpedo", weapontype = "TorpedoLauncher", model = "torpedo.s3o",
        range = range, startvelocity = 145, weaponvelocity = 235, weaponacceleration = 35,
        flighttime = 5, weapontimer = 5, turnrate = hunter and 24000 or 11000,
        tracks = true, waterweapon = true, burnblow = true, avoidfriendly = false,
        collidefriendly = false, tolerance = 12000, areaofeffect = 40,
        reloadtime = reload, burst = count, burstrate = 0.32, soundstart = "torpedo1",
        cegtag = "torpedotrail-small", explosiongenerator = "custom:genericshellexplosion-small-uw",
        damage = { default = damage, subs = hunter and damage * 1.3 or damage },
    }, targets, hunter and "NOTSUB" or "HOVER NOTSHIP")
end

local function rockets(hull, aa, range, damage, count, reload)
    mount(hull, "rockets", {
        name = aa and "Kite missile" or "Shore rocket", weapontype = "MissileLauncher",
        range = range, canattackground = not aa, tracks = true, turnrate = aa and 52000 or 5600,
        model = "cormissile.s3o", smoketrail = true, smoketime = 12, smokesize = 4,
        trajectoryheight = aa and 0 or 0.45, tolerance = 11000, flighttime = aa and 2 or 7,
        startvelocity = aa and 600 or 220, weaponvelocity = aa and 950 or 450, weaponacceleration = 120,
        burst = count, burstrate = 0.21, reloadtime = reload, areaofeffect = aa and 48 or 82,
        soundstart = "rocklit1", sprayangle = aa and 0 or 900,
        damage = aa and { default = 1, vtol = damage } or { default = damage, subs = 0 },
    }, aa and "VTOL" or "SURFACE", aa and "LIGHTAIRSCOUT" or "VTOL")
end

local function crane(hull, options, power, reach)
    hull.builder, hull.canassist, hull.canrepair, hull.canreclaim = true, true, true, true
    hull.builddistance, hull.workertime, hull.terraformspeed = reach, power, power * 10
    hull.energymake, hull.energystorage = 7, 50
    hull.buildoptions = options
end

-- Hull dimensions, footprint, construction costs, durability, speed, turning, sight, sonar.
local welder = ship("welder", 1, "builder", 29, 50, 24, 3, 195, 1880, 3420, 980, 69, 420, 390, 160)
crane(welder, plans.sea1, 120, 205)

local skipjack = ship("skipjack", 1, "weapon", 18, 43, 17, 3, 125, 960, 1950, 620, 124, 660, 620, 165)
gun(skipjack, "burst", 275, 630, 21, 4, 1.28, 12)

local jackal = ship("jackal", 1, "weapon", 25, 68, 23, 3, 355, 2540, 4470, 1780, 87, 440, 480, 180)
gun(jackal, "twin", 450, 365, 73, 2, 1.32, 34)

local needle = ship("needle", 1, "sub", 21, 52, 16, 3, 430, 3240, 6080, 810, 63, 440, 360, 455)
torps(needle, 510, 193, 2, 4.65, false)

local kite = ship("kite", 1, "aa", 27, 51, 21, 3, 180, 1750, 2770, 850, 94, 450, 510, 100)
kite.airsightdistance = 900
rockets(kite, true, 780, 96, 2, 2.25)

local dredger = ship("dredger", 1, "weaponsub", 35, 79, 30, 4, 650, 5250, 8850, 2850, 71, 335, 450, 685)
gun(dredger, "bow", 530, 398, 125, 1, 1.45, 42)
torps(dredger, 450, 240, 1, 2, true)

local salvager = ship("salvager", 2, "builder", 38, 76, 32, 4, 640, 8130, 15700, 2200, 59, 330, 420, 410)
crane(salvager, plans.sea2, 310, 285)

local stingray = ship("stingray", 2, "sub", 28, 70, 20, 4, 1100, 12900, 24500, 2360, 82, 525, 390, 670)
torps(stingray, 425, 285, 2, 2.75, true)

local tempest = ship("tempest", 2, "aa", 35, 88, 32, 4, 940, 10400, 18700, 3400, 73, 345, 540, 330)
tempest.airsightdistance, tempest.radardistance = 1130, 1620
rockets(tempest, true, 925, 145, 3, 2.6)
mount(tempest, "flak", {
    name = "Deck flak", weapontype = "Cannon", range = 740, weaponvelocity = 1550,
    canattackground = false, burnblow = true, areaofeffect = 150, reloadtime = 0.65,
    soundstart = "cannon1", explosiongenerator = "custom:genericshellexplosion-small-air",
    damage = { default = 1, vtol = 190 },
}, "VTOL", "LIGHTAIRSCOUT")

local monitor = ship("monitor", 2, "weapon", 42, 97, 32, 5, 1460, 15900, 28500, 3870, 42, 216, 485, 220)
gun(monitor, "bombard", 1150, 465, 810, 1, 5.5, 154)
monitor.weapondefs.bombard.accuracy = 405

local flare = ship("flare", 2, "weapon", 41, 108, 34, 5, 1880, 18700, 35000, 4180, 58, 265, 505, 245)
rockets(flare, false, 1290, 218, 6, 8.6)

local fortress = ship("fortress", 2, "weapon", 59, 151, 44, 6, 4950, 49500, 92000, 14600, 40, 170, 620, 510)
gun(fortress, "front", 960, 485, 315, 3, 2.75, 105)
gun(fortress, "rear", 960, 485, 315, 3, 2.75, 105)
-- The bridge blocks direct fire over the opposite end. Both batteries
-- can train on the same target when the ship presents its broadside.
fortress.weapons[1].maindir, fortress.weapons[1].maxangledif = "0 0 1", 260
fortress.weapons[2].maindir, fortress.weapons[2].maxangledif = "0 0 -1", 260
rockets(fortress, true, 720, 114, 2, 2.7)
torps(fortress, 470, 280, 1, 2.7, false)
return ships
