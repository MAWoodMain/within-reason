local plans = VFS.Include("gamedata/zzz_votive_plans.lua")
local suits = VFS.Include("gamedata/zzz_votive_suits.lua")
local infantry, arm = suits.infantry, suits.arm

infantry("deacon", 1, "builder", {
    metalcost = 125, energycost = 1700, buildtime = 3600, health = 710,
    speed = 42, turnrate = 1250, sightdistance = 380, maxwaterdepth = 25,
    collisionvolumescales = "18 21 14", sightemitheight = 20,
    builder = true, canassist = true, canrepair = true, canreclaim = true,
    workertime = 90, terraformspeed = 450, builddistance = 145, buildoptions = plans.deacon,
    energymake = 6, energystorage = 50,
})

local runner = infantry("runner", 1, "weapon", {
    metalcost = 36, energycost = 480, buildtime = 990, health = 170,
    speed = 108, turnrate = 1650, sightdistance = 550,
    collisionvolumescales = "14 20 10", sightemitheight = 18,
})
arm(runner, {
    name = "Signal carbine", weapontype = "BeamLaser", range = 180, reloadtime = 0.6,
    weaponvelocity = 900, beamtime = 0.1, thickness = 1, rgbcolor = "0.2 0.9 1",
    areaofeffect = 8, impactonly = true, tolerance = 10000,
    explosiongenerator = "custom:laserhit-small-blue", soundstart = "zzz_votive_carbine",
    damage = { default = 22, vtol = 0, subs = 0 },
}, "SURFACE")

local cantor = infantry("cantor", 1, "weapon", {
    metalcost = 150, energycost = 1550, buildtime = 2600, health = 1020,
    speed = 52, turnrate = 1120, sightdistance = 395,
    collisionvolumescales = "19 23 14", sightemitheight = 21,
})
arm(cantor, {
    name = "Triplet plasma rifle", weapontype = "Cannon", range = 300, reloadtime = 1.6,
    weaponvelocity = 620, sprayangle = 460, burst = 3, burstrate = 0.1, gravityaffected = true,
    areaofeffect = 18, edgeeffectiveness = 0.2, impulsefactor = 0.1,
    explosiongenerator = "custom:plasmahit-small", soundstart = "zzz_votive_pulse",
    damage = { default = 45, vtol = 0, subs = 0 },
}, "SURFACE")

local chime = infantry("chime", 1, "aa", {
    metalcost = 140, energycost = 1380, buildtime = 2360, health = 650,
    speed = 54, turnrate = 1200, sightdistance = 380, airsightdistance = 820,
    collisionvolumescales = "19 25 15", sightemitheight = 21,
})
arm(chime, {
    name = "Carillon missiles", weapontype = "MissileLauncher", range = 740, reloadtime = 3.6,
    burst = 4, burstrate = 0.2, areaofeffect = 36, canattackground = false,
    tracks = true, turnrate = 59000, flighttime = 2, tolerance = 9000, burnblow = true,
    weaponvelocity = 920, startvelocity = 550, weaponacceleration = 290,
    model = "cormissile.s3o", cegtag = "missiletrailaa", soundstart = "zzz_votive_missile",
    explosiongenerator = "custom:genericshellexplosion-tiny-aa", soundhit = "xplosml2",
    damage = { default = 0, vtol = 60 },
}, "VTOL")

local toller = infantry("toller", 2, "weapon", {
    metalcost = 590, energycost = 9700, buildtime = 13600, health = 5400,
    speed = 39, turnrate = 780, sightdistance = 425,
    collisionvolumescales = "34 35 21", sightemitheight = 31,
})
arm(toller, {
    name = "Double toll cannon", weapontype = "Cannon", range = 335, reloadtime = 2.1,
    weaponvelocity = 800, burst = 2, burstrate = 0.3, gravityaffected = true,
    areaofeffect = 48, edgeeffectiveness = 0.25, impulsefactor = 0.25,
    explosiongenerator = "custom:genericshellexplosion-medium", soundstart = "zzz_votive_broadside",
    damage = { default = 270, vtol = 0, subs = 0 },
}, "SURFACE")

local organ = infantry("organ", 2, "weapon", {
    metalcost = 420, energycost = 6900, buildtime = 12900, health = 1450,
    speed = 37, turnrate = 720, sightdistance = 390,
    collisionvolumescales = "30 38 21", sightemitheight = 30,
})
arm(organ, {
    name = "Five-pipe barrage", weapontype = "Cannon", range = 920, reloadtime = 5,
    weaponvelocity = 420, burst = 5, burstrate = 0.2, gravityaffected = true,
    hightrajectory = 1, accuracy = 110, sprayangle = 520,
    areaofeffect = 96, edgeeffectiveness = 0.3, impulsefactor = 0.2,
    explosiongenerator = "custom:genericshellexplosion-medium", soundstart = "zzz_votive_mortar",
    damage = { default = 108, vtol = 0, subs = 0 },
}, "SURFACE")

return suits.defs
