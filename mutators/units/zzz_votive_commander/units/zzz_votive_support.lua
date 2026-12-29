local plans = VFS.Include("gamedata/zzz_votive_plans.lua")
local defs = {}

local function vehicle(role, group, amphibious, unit)
    local id = "zzz_votive_" .. role
    unit.objectname, unit.buildpic = id .. ".s3o", id .. ".png"
    unit.script = "zzz_votive_support.lua"
    unit.footprintx, unit.footprintz = 3, 3
    unit.movementclass = amphibious and "ATANK3" or "TANK3"
    unit.maxwaterdepth, unit.maxslope = amphibious and 255 or 12, 16
    unit.collisionvolumetype = "Box"
    unit.canmove, unit.canpatrol, unit.canattack = true, true, group == "weapon"
    unit.turninplace, unit.turninplaceanglelimit = true, 90
    unit.maxacc, unit.maxdec = amphibious and 0.06 or 0.11, 0.2
    unit.movestate = 0
    unit.customparams = {
        model_author = "The Order of the Last Toll", techlevel = 1, unitgroup = group,
        juno_kill = group == "util" or nil,
    }
    unit.explodeas = "smallExplosionGeneric"
    unit.selfdestructas = "smallExplosionGenericSelfd"
    unit.sounds = { canceldestruct = "cancel2", underattack = "warning1" }
    unit.corpse = "HEAP"
    unit.featuredefs = {
        heap = {
            blocking = false, category = "heaps", reclaimable = true, resurrectable = 0,
            footprintx = 3, footprintz = 3, height = 4, object = "Units/arm3X3F.s3o",
            damage = math.floor(unit.health / 4), metal = math.floor(unit.metalcost * 0.35),
        },
    }
    defs[id] = unit
    return unit
end

vehicle("confessor", "util", false, {
    metalcost = 100, energycost = 1550, buildtime = 3410, health = 325,
    speed = 87, turnrate = 710, sightdistance = 460, sightemitheight = 26,
    collisionvolumescales = "22 22 30", collisionvolumeoffsets = "0 -2 0",
    activatewhenbuilt = true, radardistance = 1300, radaremitheight = 26,
})

local jammer = vehicle("shroud", "util", false, {
    metalcost = 165, energycost = 2350, buildtime = 4920, health = 590,
    speed = 60, turnrate = 580, sightdistance = 340,
    collisionvolumescales = "22 26 30", collisionvolumeoffsets = "0 -1 0",
    activatewhenbuilt = true, onoffable = true, radardistancejam = 360, energyupkeep = 55,
})
jammer.customparams.off_on_stun, jammer.customparams.deactivate_time = true, 8

vehicle("ferryman", "builder", true, {
    metalcost = 160, energycost = 2200, buildtime = 4120, health = 950,
    speed = 51, turnrate = 510, sightdistance = 365, sonardistance = 250,
    collisionvolumescales = "28 21 37", collisionvolumeoffsets = "0 -2 0",
    builder = true, canrepair = true, canassist = true, canreclaim = true,
    workertime = 90, builddistance = 156, terraformspeed = 450,
    buildoptions = plans.ferryman,
})

vehicle("crusader", "weapon", true, {
    metalcost = 235, energycost = 2430, buildtime = 3920, health = 1850,
    speed = 57, turnrate = 470, sightdistance = 420,
    collisionvolumescales = "28 23 37", collisionvolumeoffsets = "0 0 0",
    nochasecategory = "VTOL UNDERWATER",
    weapondefs = {
        salutation = {
            name = "Twin shore guns", weapontype = "Cannon", turret = true,
            range = 345, reloadtime = 1.8, burst = 2, burstrate = 0.2,
            weaponvelocity = 515, gravityaffected = true, areaofeffect = 32,
            cratermult = 0, noselfdamage = true, impulsefactor = 0.2,
            soundstart = "zzz_votive_cannon", explosiongenerator = "custom:genericshellexplosion-small",
            damage = { default = 98, subs = 0, vtol = 0 },
        },
    },
    weapons = {{ def = "SALUTATION", onlytargetcategory = "SURFACE", fastautoretargeting = true }},
})
return defs
