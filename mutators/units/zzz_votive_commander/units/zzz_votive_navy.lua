local wrecks = VFS.Include("gamedata/zzz_votive_wrecks.lua")
local defs = {
    zzz_votive_cutter = {
        objectname = "zzz_votive_cutter.s3o", buildpic = "zzz_votive_cutter.png",
        script = "zzz_votive_navy.lua",
        customparams = { model_author = "The Order of the Last Toll", techlevel = 1, unitgroup = "weapon", armordef = "lboats" },
        collisionvolumetype = "Box", collisionvolumescales = "29 20 58", collisionvolumeoffsets = "0 -1 0",
        footprintx = 3, footprintz = 3, movementclass = "BOAT3",
        minwaterdepth = 10, floater = true, waterline = 0,
        canmove = true, canpatrol = true, activatewhenbuilt = true,
        metalcost = 310, energycost = 2280, buildtime = 3980, health = 1470,
        speed = 96, turnrate = 480, maxacc = 0.048, maxdec = 0.06,
        turninplace = true, turninplaceanglelimit = 90, movestate = 0,
        sightdistance = 490, sonardistance = 160, nochasecategory = "VTOL UNDERWATER",
        explodeas = "mediumExplosionGeneric", selfdestructas = "mediumExplosionGenericSelfd",
        sfxtypes = { explosiongenerators = { "custom:waterwake-small" } },
        weapondefs = {
            double_knell = {
                name = "Double knell", weapontype = "Cannon", turret = true,
                range = 420, weaponvelocity = 415, areaofeffect = 32,
                burst = 2, burstrate = 0.2, reloadtime = 1.6,
                noselfdamage = true, cratermult = 0, avoidfeature = false,
                soundstart = "zzz_votive_cannon", damage = { default = 82, subs = 0, vtol = 6 },
            },
        },
        weapons = { { def = "DOUBLE_KNELL", onlytargetcategory = "SURFACE", badtargetcategory = "VTOL" } },
    },
    zzz_votive_diver = {
        objectname = "zzz_votive_diver.s3o", buildpic = "zzz_votive_diver.png",
        script = "zzz_votive_navy.lua",
        customparams = { model_author = "The Order of the Last Toll", techlevel = 1, unitgroup = "sub", armordef = "subs" },
        collisionvolumetype = "CylZ", collisionvolumescales = "30 20 50", collisionvolumeoffsets = "0 0 0",
        footprintx = 4, footprintz = 4, movementclass = "UBOAT4",
        minwaterdepth = 15, upright = true, waterline = 32,
        canmove = true, canpatrol = true, activatewhenbuilt = true,
        metalcost = 470, energycost = 3620, buildtime = 6600, health = 910,
        speed = 72, turnrate = 470, maxacc = 0.047, maxdec = 0.058,
        turninplace = true, turninplaceanglelimit = 90, movestate = 0,
        sightdistance = 355, sonardistance = 630, nochasecategory = "VTOL HOVER",
        explodeas = "smallExplosionGeneric-uw", selfdestructas = "smallExplosionGenericSelfd-uw",
        sfxtypes = { explosiongenerators = { "custom:subbubbles" } },
        weapondefs = {
            sounding = {
                name = "Sounding torpedo", weapontype = "TorpedoLauncher", turret = true,
                model = "torpedo.s3o", range = 450, reloadtime = 2.8, areaofeffect = 40,
                startvelocity = 145, weaponvelocity = 240, weaponacceleration = 35,
                flighttime = 5, weapontimer = 5, turnrate = 22000, tolerance = 12000,
                tracks = true, waterweapon = true, burnblow = true,
                noselfdamage = true, avoidfriendly = false, collidefriendly = false, cratermult = 0,
                soundstart = "zzz_votive_torpedo", cegtag = "torpedotrail-small",
                explosiongenerator = "custom:genericshellexplosion-small-uw",
                damage = { default = 205, subs = 310 },
            },
        },
        weapons = { { def = "SOUNDING", onlytargetcategory = "NOTHOVER", badtargetcategory = "NOTSUB" } },
    },
}
wrecks.attach(defs.zzz_votive_cutter, { sea = true })
wrecks.attach(defs.zzz_votive_diver, { sea = true })
return defs
