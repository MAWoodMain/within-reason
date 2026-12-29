local plans = VFS.Include("gamedata/zzz_votive_plans.lua")
local fleet = {}

local function vessel(name, group, size, unit)
    local id = "zzz_votive_" .. name
    local sub = group == "sub"
    unit.script = "zzz_votive_fleet.lua"
    unit.objectname, unit.buildpic = id .. ".s3o", id .. ".png"
    unit.customparams = {
        model_author = "The Order of the Last Toll", techlevel = 2,
        unitgroup = group, armordef = sub and "subs" or "hvyboats",
    }
    unit.collisionvolumetype = sub and "CylZ" or "Box"
    unit.collisionvolumeoffsets = "0 0 0"
    unit.footprintx, unit.footprintz = size, size
    unit.movementclass = sub and "UBOAT4" or ("BOAT" .. (size == 6 and 9 or size))
    unit.minwaterdepth, unit.waterline = sub and 30 or 20, sub and 42 or 0
    unit.floater, unit.upright = not sub, sub
    unit.canmove, unit.canpatrol, unit.activatewhenbuilt = true, true, true
    unit.turninplace, unit.turninplaceanglelimit, unit.movestate = true, 90, 0
    unit.maxacc, unit.maxdec = unit.turnrate / 10000, unit.turnrate / 8000
    unit.explodeas = sub and "smallExplosionGeneric-uw" or "mediumExplosionGeneric"
    unit.selfdestructas = sub and "smallExplosionGenericSelfd-uw" or "mediumExplosionGenericSelfd"
    unit.sfxtypes = { explosiongenerators = { sub and "custom:subbubbles" or "custom:waterwake-small" } }
    unit.sounds = { canceldestruct = "cancel2", underattack = "warning1" }
    unit.corpse = "HEAP"
    unit.featuredefs = {
        heap = {
            blocking = false, category = "heaps", reclaimable = true, resurrectable = 0,
            footprintx = size, footprintz = size, height = 4, object = "Units/arm3X3F.s3o",
            damage = math.floor(unit.health / 4), metal = math.floor(unit.metalcost * 0.35),
        },
    }
    fleet[id] = unit
    return unit
end

local function arm(unit, weapon, targets, avoid, dual)
    weapon.turret, weapon.noselfdamage, weapon.cratermult = true, true, 0
    unit.weapondefs = { main = weapon }
    local function mount(direction)
        return { def = "MAIN", onlytargetcategory = targets, badtargetcategory = avoid,
                 maindir = direction, maxangledif = dual and 260 or nil }
    end
    -- Bow and stern batteries overlap on the broadside, clear of the bell tower.
    unit.weapons = dual and { mount("0 0 1"), mount("0 0 -1") } or { mount() }
end

vessel("bishop", "builder", 4, {
    collisionvolumescales = "36 34 78",
    metalcost = 660, energycost = 8300, buildtime = 15200, health = 2300,
    speed = 58, turnrate = 320, sightdistance = 420, sonardistance = 400,
    builder = true, canassist = true, canrepair = true, canreclaim = true,
    builddistance = 290, workertime = 300, terraformspeed = 3000, buildoptions = plans.bishop,
    energymake = 7, energystorage = 50,
})

local cathedral = vessel("cathedral", "weapon", 6, {
    collisionvolumescales = "54 44 138",
    metalcost = 4200, energycost = 43800, buildtime = 82500, health = 13900,
    speed = 42, turnrate = 175, sightdistance = 620, sonardistance = 280,
    nochasecategory = "VTOL UNDERWATER",
})
arm(cathedral, {
    name = "Processional battery", weapontype = "Cannon", range = 1000,
    burst = 3, burstrate = 0.16, reloadtime = 3.8, weaponvelocity = 510,
    areaofeffect = 110, accuracy = 250, avoidfeature = false,
    soundstart = "zzz_votive_broadside", damage = { default = 345, vtol = 5, subs = 0 },
}, "SURFACE", "VTOL", true)

local dirge = vessel("dirge", "weapon", 5, {
    collisionvolumescales = "44 38 106",
    metalcost = 1900, energycost = 19900, buildtime = 36800, health = 4260,
    speed = 56, turnrate = 260, sightdistance = 510, sonardistance = 240,
    nochasecategory = "VTOL UNDERWATER",
})
arm(dirge, {
    name = "Sixfold lament", weapontype = "MissileLauncher", range = 1320,
    tracks = true, turnrate = 5700, model = "cormissile.s3o", smoketrail = true,
    smoketime = 12, smokesize = 4, trajectoryheight = 0.53, tolerance = 11000,
    flighttime = 7, startvelocity = 230, weaponvelocity = 460, weaponacceleration = 120,
    burst = 6, burstrate = 0.23, reloadtime = 8.2, areaofeffect = 84,
    soundstart = "zzz_votive_missile", sprayangle = 820, damage = { default = 185, subs = 0 },
}, "SURFACE", "VTOL")

local knell = vessel("knell", "sub", 4, {
    collisionvolumescales = "34 24 70",
    metalcost = 1180, energycost = 13100, buildtime = 25000, health = 2350,
    speed = 82, turnrate = 490, sightdistance = 380, sonardistance = 700,
    nochasecategory = "VTOL HOVER",
})
arm(knell, {
    name = "Echo torpedo", weapontype = "TorpedoLauncher", model = "torpedo.s3o",
    range = 490, startvelocity = 160, weaponvelocity = 265, weaponacceleration = 40,
    flighttime = 5, weapontimer = 5, turnrate = 24000, tolerance = 12000,
    tracks = true, waterweapon = true, burnblow = true, avoidfriendly = false,
    collidefriendly = false, areaofeffect = 40, reloadtime = 3, burst = 2, burstrate = 0.3,
    soundstart = "zzz_votive_torpedo", cegtag = "torpedotrail-small",
    explosiongenerator = "custom:genericshellexplosion-small-uw",
    damage = { default = 270, subs = 400 },
}, "NOTHOVER", "NOTSUB")

local sanctum = vessel("sanctum", "aa", 4, {
    collisionvolumescales = "38 34 92",
    metalcost = 980, energycost = 10200, buildtime = 19200, health = 3420,
    speed = 72, turnrate = 345, sightdistance = 530, sonardistance = 330,
    airsightdistance = 1110, radardistance = 1650, nochasecategory = "NOTAIR",
})
arm(sanctum, {
    name = "Vigil flak", weapontype = "Cannon", range = 810, weaponvelocity = 1580,
    canattackground = false, burnblow = true, areaofeffect = 146, reloadtime = 0.86,
    soundstart = "zzz_votive_flak", explosiongenerator = "custom:genericshellexplosion-small-air",
    damage = { default = 1, vtol = 188 },
}, "VTOL", "LIGHTAIRSCOUT", true)

return fleet
