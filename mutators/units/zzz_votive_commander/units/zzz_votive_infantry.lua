local plans = VFS.Include("gamedata/zzz_votive_plans.lua")
local defs = {}

local function infantry(name, tier, group, unit)
    local id = "zzz_votive_" .. name
    local size = tier == 1 and 2 or 3
    unit.objectname = id .. ".s3o"
    unit.buildpic = id .. ".png"
    unit.script = "zzz_votive_infantry.lua"
    unit.customparams = { techlevel = tier, unitgroup = group, model_author = "The Order of the Last Toll" }
    unit.footprintx, unit.footprintz = size, size
    unit.movementclass = "BOT" .. size
    unit.collisionvolumetype, unit.collisionvolumeoffsets = "Box", "0 0 0"
    unit.canmove, unit.canpatrol, unit.upright = true, true, true
    unit.turninplace, unit.turninplaceanglelimit = true, 90
    unit.maxslope, unit.maxwaterdepth = 20, unit.maxwaterdepth or 12
    unit.maxacc, unit.maxdec = tier == 1 and 0.32 or 0.14, 0.6
    unit.explodeas = tier == 1 and "smallExplosionGeneric" or "mediumExplosionGeneric"
    unit.selfdestructas = unit.explodeas .. "Selfd"
    unit.sounds = { canceldestruct = "cancel2", underattack = "warning1" }
    -- Ruined suits leave scrap that a Deacon can reclaim between assaults.
    unit.corpse = "HEAP"
    unit.featuredefs = {
        heap = {
            blocking = false, category = "heaps", reclaimable = true, resurrectable = 0,
            footprintx = size, footprintz = size, height = 4,
            object = tier == 1 and "Units/arm2X2F.s3o" or "Units/arm3X3F.s3o",
            damage = math.floor(unit.health / 4), metal = math.floor(unit.metalcost * 0.35),
        },
    }
    defs[id] = unit
    return unit
end

local function arm(unit, weapon, target)
    weapon.turret, weapon.noselfdamage, weapon.cratermult = true, true, 0
    unit.nochasecategory = target == "VTOL" and "NOTAIR" or "VTOL"
    unit.weapondefs = { main = weapon }
    unit.weapons = {{ def = "MAIN", onlytargetcategory = target, fastautoretargeting = true }}
end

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
    explosiongenerator = "custom:laserhit-small-blue", soundstart = "lasrfir1",
    damage = { default = 22, vtol = 0, subs = 0 },
}, "SURFACE")

local cantor = infantry("cantor", 1, "weapon", {
    metalcost = 150, energycost = 1550, buildtime = 2600, health = 1140,
    speed = 52, turnrate = 1120, sightdistance = 395,
    collisionvolumescales = "19 23 14", sightemitheight = 21,
})
arm(cantor, {
    name = "Triplet plasma rifle", weapontype = "Cannon", range = 300, reloadtime = 1.6,
    weaponvelocity = 980, burst = 3, burstrate = 0.1, gravityaffected = true,
    areaofeffect = 18, edgeeffectiveness = 0.2, impulsefactor = 0.1,
    explosiongenerator = "custom:plasmahit-small", soundstart = "flashemg",
    damage = { default = 52, vtol = 0, subs = 0 },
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
    model = "cormissile.s3o", cegtag = "missiletrailaa", soundstart = "rocklit1",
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
    explosiongenerator = "custom:genericshellexplosion-medium", soundstart = "cannhvy1",
    damage = { default = 285, vtol = 0, subs = 0 },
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
    explosiongenerator = "custom:genericshellexplosion-medium", soundstart = "cannhvy5",
    damage = { default = 108, vtol = 0, subs = 0 },
}, "SURFACE")

return defs
