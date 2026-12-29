local plans = VFS.Include("gamedata/zzz_votive_plans.lua")
local suits = VFS.Include("gamedata/zzz_votive_suits.lua")
local infantry, arm = suits.infantry, suits.arm

local thurifer = infantry("thurifer", 1, "weapon", {
    metalcost = 120, energycost = 1540, buildtime = 2260, health = 770,
    speed = 66, turnrate = 1370, sightdistance = 350,
    collisionvolumescales = "19 24 13", sightemitheight = 21,
})
arm(thurifer, {
    name = "Votive flame", weapontype = "Flame", range = 205, reloadtime = 1.3,
    burst = 9, burstrate = 0.1, areaofeffect = 48, edgeeffectiveness = 0.45,
    weaponvelocity = 350, duration = 1, size = 5, sizegrowth = 1.2,
    colormap = "1 0.91 0.47 0.75  1 0.32 0.05 0.48  0.18 0.05 0.01 0.1  0 0 0 0",
    soundstart = "zzz_votive_furnace", soundtrigger = true, impulsefactor = 0,
    damage = { default = 20, vtol = 0, subs = 0 },
}, "SURFACE")

local lancet = infantry("lancet", 1, "weapon", {
    metalcost = 105, energycost = 1220, buildtime = 2010, health = 380,
    speed = 48, turnrate = 1220, sightdistance = 390,
    collisionvolumescales = "19 23 13", sightemitheight = 21,
})
arm(lancet, {
    name = "Piercing rocket", weapontype = "MissileLauncher", range = 465, reloadtime = 3.7,
    areaofeffect = 22, edgeeffectiveness = 0.15, tracks = true, turnrate = 7000,
    flighttime = 3, startvelocity = 170, weaponacceleration = 155, weaponvelocity = 455,
    trajectoryheight = 0.24, smoketrail = true, model = "cormissile.s3o",
    explosiongenerator = "custom:genericshellexplosion-medium", soundstart = "zzz_votive_missile",
    soundhit = "xplosml2", damage = { default = 195, vtol = 0, subs = 0 },
}, "SURFACE")

-- The field kit can restore damaged suits but cannot accelerate production.
infantry("curate", 1, "builder", {
    metalcost = 100, energycost = 1390, buildtime = 2300, health = 480,
    speed = 69, turnrate = 1380, sightdistance = 360,
    collisionvolumescales = "17 20 12", sightemitheight = 18,
    builder = true, canassist = false, canrepair = true, canreclaim = true,
    workertime = 130, builddistance = 158, canrestore = false,
})

local penitent = infantry("penitent", 2, "weapon", {
    metalcost = 415, energycost = 7300, buildtime = 8800, health = 440,
    speed = 42, turnrate = 980, sightdistance = 500,
    collisionvolumescales = "16 26 13", sightemitheight = 22,
    cancloak = true, cloakcost = 24, cloakcostmoving = 65, mincloakdistance = 150,
    decloakonfire = true,
})
arm(penitent, {
    name = "Silent verdict", weapontype = "BeamLaser", range = 735, reloadtime = 8.5,
    beamtime = 0.12, thickness = 1.9, rgbcolor = "0.21 0.91 1", weaponvelocity = 1800,
    areaofeffect = 8, impactonly = true, energypershot = 350, tolerance = 4000,
    explosiongenerator = "custom:laserhit-medium-blue", soundstart = "zzz_votive_lance",
    damage = { default = 650, vtol = 0, subs = 0 },
}, "SURFACE")

infantry("prelate", 2, "builder", {
    metalcost = 410, energycost = 5650, buildtime = 8600, health = 1180,
    speed = 38, turnrate = 960, sightdistance = 430, maxwaterdepth = 25,
    collisionvolumescales = "23 29 16", sightemitheight = 25,
    builder = true, canassist = true, canrepair = true, canreclaim = true,
    workertime = 175, terraformspeed = 875, builddistance = 185, buildoptions = plans.prelate,
    energymake = 12, energystorage = 100,
})

return suits.defs
