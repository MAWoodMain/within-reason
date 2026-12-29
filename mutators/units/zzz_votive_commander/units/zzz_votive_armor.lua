local plans = VFS.Include("gamedata/zzz_votive_plans.lua")
local defs = {}

local function vehicle(name, group, unit)
    local id = "zzz_votive_" .. name
    local scout = name == "courier"
    local size = scout and 2 or 3
    unit.objectname = id .. ".s3o"
    unit.buildpic = id .. ".png"
    unit.script = "zzz_votive_armor.lua"
    unit.customparams = { techlevel = 1, unitgroup = group, model_author = "The Order of the Last Toll" }
    unit.canmove, unit.canpatrol, unit.turninplace = true, true, true
    unit.turninplaceanglelimit = 90
    unit.footprintx, unit.footprintz = size, size
    unit.movementclass = "TANK" .. size
    unit.maxslope, unit.maxwaterdepth = 14, 12
    unit.maxacc, unit.maxdec = scout and 0.23 or 0.065, scout and 0.42 or 0.15
    unit.collisionvolumetype, unit.collisionvolumeoffsets = "Box", "0 0 0"
    unit.leavetracks, unit.tracktype = true, "armacv_tracks"
    unit.trackstrength, unit.trackwidth = 3, scout and 22 or 31
    unit.explodeas = scout and "smallExplosionGeneric" or "mediumExplosionGeneric"
    unit.selfdestructas = unit.explodeas .. "Selfd"
    unit.sounds = { canceldestruct = "cancel2", underattack = "warning1" }
    unit.corpse = "HEAP"
    unit.featuredefs = {
        heap = {
            blocking = false, category = "heaps", reclaimable = true, resurrectable = 0,
            footprintx = size, footprintz = size, height = 4,
            object = scout and "Units/arm2X2F.s3o" or "Units/arm3X3F.s3o",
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

vehicle("tinker", "builder", {
    metalcost = 155, energycost = 2150, buildtime = 4450, health = 1180,
    speed = 55, turnrate = 700, sightdistance = 365, collisionvolumescales = "32 22 32",
    builder = true, canassist = true, canreclaim = true, canrepair = true,
    workertime = 100, builddistance = 150, terraformspeed = 500, buildoptions = plans.tinker,
    energymake = 7, energystorage = 50,
})

local courier = vehicle("courier", "weapon", {
    metalcost = 39, energycost = 480, buildtime = 1220, health = 165,
    speed = 153, turnrate = 1080, sightdistance = 610, collisionvolumescales = "21 14 25",
})
arm(courier, {
    name = "Dispatch laser", weapontype = "BeamLaser", range = 205, reloadtime = 0.9,
    beamtime = 0.1, thickness = 1, rgbcolor = "0.2 0.9 1", weaponvelocity = 960,
    areaofeffect = 8, impactonly = true, tolerance = 10000,
    explosiongenerator = "custom:laserhit-small-blue", soundstart = "zzz_votive_carbine",
    damage = { default = 31, vtol = 0, subs = 0 },
}, "SURFACE")

local pilgrim = vehicle("pilgrim", "weapon", {
    metalcost = 245, energycost = 2440, buildtime = 3950, health = 2070,
    speed = 66, turnrate = 575, sightdistance = 420, collisionvolumescales = "32 20 33",
})
arm(pilgrim, {
    name = "Paired march guns", weapontype = "Cannon", range = 350, reloadtime = 1.8,
    weaponvelocity = 710, burst = 2, burstrate = 0.3, gravityaffected = true,
    areaofeffect = 44, edgeeffectiveness = 0.2, impulsefactor = 0.25,
    explosiongenerator = "custom:genericshellexplosion-small", soundstart = "zzz_votive_cannon",
    damage = { default = 80, vtol = 0, subs = 0 },
}, "SURFACE")

local censer = vehicle("censer", "weapon", {
    metalcost = 165, energycost = 2390, buildtime = 3520, health = 690,
    speed = 49, turnrate = 500, sightdistance = 365, collisionvolumescales = "32 23 32",
})
arm(censer, {
    name = "Bell mortar", weapontype = "Cannon", range = 710, reloadtime = 5.5,
    weaponvelocity = 370, gravityaffected = true, hightrajectory = 1, accuracy = 95,
    areaofeffect = 100, edgeeffectiveness = 0.25, impulsefactor = 0.3,
    explosiongenerator = "custom:genericshellexplosion-medium", soundstart = "zzz_votive_mortar",
    damage = { default = 235, vtol = 0, subs = 0 },
}, "SURFACE")

local reliquary = vehicle("reliquary", "aa", {
    metalcost = 185, energycost = 2240, buildtime = 3300, health = 990,
    speed = 65, turnrate = 640, sightdistance = 395, airsightdistance = 860,
    collisionvolumescales = "32 22 32",
})
arm(reliquary, {
    name = "Vigil missiles", weapontype = "MissileLauncher", range = 735, reloadtime = 2.8,
    burst = 2, burstrate = 0.2, areaofeffect = 44, canattackground = false,
    tracks = true, turnrate = 59000, flighttime = 2, tolerance = 9000, burnblow = true,
    weaponvelocity = 935, startvelocity = 560, weaponacceleration = 300,
    model = "cormissile.s3o", cegtag = "missiletrailaa", soundstart = "zzz_votive_missile",
    explosiongenerator = "custom:genericshellexplosion-tiny-aa", soundhit = "xplosml2",
    damage = { default = 0, vtol = 112 },
}, "VTOL")

local lancer = vehicle("lancer", "weapon", {
    metalcost = 285, energycost = 3250, buildtime = 4530, health = 1400,
    speed = 52, turnrate = 490, sightdistance = 490, collisionvolumescales = "32 18 32",
})
arm(lancer, {
    name = "Fork lance", weapontype = "BeamLaser", range = 480, reloadtime = 4.3,
    minintensity = 1, beamtime = 0.23, thickness = 3.4, rgbcolor = "0.15 0.85 1", weaponvelocity = 1200,
    areaofeffect = 10, impactonly = true, tolerance = 4200,
    explosiongenerator = "custom:laserhit-medium-blue", soundstart = "zzz_votive_lance",
    damage = { default = 510, vtol = 0, subs = 0 },
}, "SURFACE")

return defs
