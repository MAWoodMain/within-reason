-- Dust Column heavy yard. Ground-only big guns depend on the Skywarden for cover.
local wrecks = VFS.Include("gamedata/zzz_column_wrecks.lua")
local units = {}
local function rig(name, size, metal, energy, work, hp, speed, turn, sight, volume, offset)
    local id = "zzz_column_heavy_" .. name
    local unit = {
        objectname = id .. ".s3o", buildpic = id .. ".png", script = "zzz_column_heavy.lua",
        footprintx = size, footprintz = size, movementclass = size == 5 and "HTANK7" or "HTANK4",
        collisionvolumetype = "Box", collisionvolumescales = volume, collisionvolumeoffsets = offset,
        metalcost = metal, energycost = energy, buildtime = work, health = hp,
        canmove = true, canpatrol = true, cantbetransported = true,
        speed = speed, maxacc = 0.031, maxdec = 0.064, maxslope = 14, maxwaterdepth = 12,
        turnrate = turn, turninplace = true, turninplaceanglelimit = 75,
        sightdistance = sight, nochasecategory = "VTOL",
        leavetracks = true, tracktype = "armacv_tracks", trackstrength = 3, trackwidth = size * 11,
        explodeas = "explosiont3xl", selfdestructas = "explosiont3xxl",
        customparams = { techlevel = 3, unitgroup = "weapon", model_author = "Dust Column" },
        sounds = { underattack = "warning1", canceldestruct = "cancel2" },
    }
    wrecks.attach(unit)
    units[id] = unit
    return unit
end

local function chainGun(range, damage)
    return {
        name = "Deck autocannon", weapontype = "Cannon", turret = true,
        range = range, reloadtime = 1.4, burst = 5, burstrate = 0.12, weaponvelocity = 1100,
        areaofeffect = 28, gravityaffected = true, cratermult = 0, noselfdamage = true,
        soundstart = "flashemg", explosiongenerator = "custom:genericshellexplosion-small",
        damage = { default = damage, vtol = 0, subs = 0 },
    }
end

local convoy = rig("convoy", 5, 6550, 132000, 210000, 35500, 42, 205, 570, "62 34 78", "0 -6 3")
convoy.weapondefs = {
    broadside = {
        name = "Twin salvage cannons", weapontype = "Cannon", turret = true,
        range = 610, reloadtime = 2.5, burst = 2, burstrate = 0.3, weaponvelocity = 650,
        areaofeffect = 96, edgeeffectiveness = 0.32, noselfdamage = true,
        gravityaffected = true, cratermult = 0, impulsefactor = 0.3,
        soundstart = "cannhvy1", explosiongenerator = "custom:genericshellexplosion-large",
        damage = { default = 1050, commanders = 655, subs = 0, vtol = 0 },
    },
    chaingun = chainGun(405, 80),
}
convoy.weapons = {
    { def = "BROADSIDE", onlytargetcategory = "SURFACE" },
    { def = "CHAINGUN", onlytargetcategory = "SURFACE" },
}

local siege = rig("siege", 4, 3700, 79000, 127000, 8150, 32, 240, 475, "51 27 68", "0 -7 0")
siege.weapondefs = {
    howitzer = {
        name = "Foundry shell", weapontype = "Cannon", turret = true,
        range = 1390, reloadtime = 8.8, weaponvelocity = 505, hightrajectory = 1,
        areaofeffect = 200, edgeeffectiveness = 0.21, noselfdamage = true,
        gravityaffected = true, cratermult = 0, impulsefactor = 0.65, predictboost = 0.28,
        soundstart = "cannhvy5", explosiongenerator = "custom:genericshellexplosion-huge",
        cegtag = "arty-huge", damage = { default = 1750, commanders = 1100, subs = 340, vtol = 0 },
    },
}
siege.weapons = { { def = "HOWITZER", onlytargetcategory = "SURFACE" } }

local bulwark = rig("bulwark", 4, 2850, 53500, 90000, 10500, 55, 330, 555, "41 32 65", "0 -9 0")
bulwark.radardistance = 1550
bulwark.airsightdistance = 1250
bulwark.customparams.unitgroup = "aa"
bulwark.weapondefs = {
    interceptor = {
        name = "Eight-cell sky battery", weapontype = "MissileLauncher", turret = true,
        canattackground = false, tracks = true, avoidfriendly = false, collidefriendly = false,
        areaofeffect = 68, edgeeffectiveness = 0.35, range = 1190, reloadtime = 3.6,
        burst = 4, burstrate = 0.2, startvelocity = 620, weaponacceleration = 780,
        weaponvelocity = 1420, turnrate = 57000, flighttime = 2.2, tolerance = 8500,
        smoketrail = true, smoketime = 12, smokesize = 6, smokeperiod = 2,
        model = "corscreamermissile.s3o", soundstart = "aarocket", soundhit = "impact",
        noselfdamage = true, cratermult = 0, damage = { default = 0, vtol = 370 },
    },
    chaingun = chainGun(465, 62),
}
bulwark.weapons = {
    { def = "INTERCEPTOR", onlytargetcategory = "VTOL" },
    { def = "CHAINGUN", onlytargetcategory = "SURFACE" },
}
return units
