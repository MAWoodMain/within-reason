local function airframe(id, size, hitbox, role)
    return {
        objectname = id .. ".s3o", buildpic = id .. ".png", script = "zzz_votive_air.lua",
        canfly = true, canmove = true, canpatrol = true, blocking = false,
        footprintx = size, footprintz = size, maxslope = 10, maxwaterdepth = 0,
        collisionvolumetype = "Box", collisionvolumescales = hitbox, collisionvolumeoffsets = "0 0 0",
        explodeas = "smallExplosionGenericAir", selfdestructas = "mediumExplosionGenericSelfd",
        customparams = {techlevel = 1, armordef = "vtol", unitgroup = role, model_author = "The Order of the Last Toll"},
        sounds = {ok = {"vtolarmv"}, select = {"vtolarac"}, underattack = "warning1"},
    }
end

local swift = airframe("zzz_votive_swift", 2, "24 9 29", "aa")
swift.metalcost, swift.energycost, swift.buildtime = 83, 2930, 3530
swift.health, swift.speed, swift.cruisealtitude = 200, 288, 124
swift.sightdistance, swift.airsightdistance = 415, 960
swift.collide, swift.usesmoothmesh, swift.turnradius = false, true, 68
swift.maxacc, swift.maxdec = 0.19, 0.05
swift.maxaileron, swift.maxelevator, swift.maxrudder = 0.014, 0.011, 0.006
swift.maxbank, swift.maxpitch = 0.8, 0.62
swift.speedtofront, swift.wingangle, swift.wingdrag = 0.064, 0.063, 0.13
swift.customparams.fighter, swift.customparams.attacksafetydistance = 1, 310
swift.nochasecategory = "NOTAIR"
swift.weapondefs = {
    antiphon = {
        name = "Antiphon pursuit missile", weapontype = "MissileLauncher", canattackground = false,
        range = 670, reloadtime = 1.8, burst = 2, burstrate = 0.08, areaofeffect = 12,
        model = "cormissilefighter.s3o", cegtag = "missiletrailfighter", soundstart = "Rocklit3",
        explosiongenerator = "custom:genericshellexplosion-tiny-air",
        tracks = true, turnrate = 22000, startvelocity = 455, flighttime = 1.35,
        burnblow = true, tolerance = 12000, weaponacceleration = 440, weaponvelocity = 910,
        noselfdamage = true, collidefriendly = false, cratermult = 0, craterboost = 0,
        damage = {default = 10, commanders = 4, vtol = 125},
    },
}
swift.weapons = {{def = "ANTIPHON", onlytargetcategory = "VTOL"}}

local vesper = airframe("zzz_votive_vesper", 3, "35 13 28", "weapon")
vesper.metalcost, vesper.energycost, vesper.buildtime = 189, 3250, 6650
vesper.health, vesper.speed, vesper.cruisealtitude = 777, 164, 91
vesper.sightdistance, vesper.collide, vesper.hoverattack = 510, true, true
vesper.turninplaceanglelimit, vesper.turnrate = 360, 780
vesper.maxacc, vesper.maxdec = 0.15, 0.38
vesper.nochasecategory = "VTOL"
vesper.weapondefs = {
    knell = {
        name = "Knell twin autocannon", weapontype = "Cannon", turret = true, gravityaffected = true,
        range = 330, reloadtime = 1.8, burst = 8, burstrate = 0.1, areaofeffect = 22,
        accuracy = 36, sprayangle = 550, tolerance = 4500, weaponvelocity = 1120,
        size = 1.6, rgbcolor = "0.45 0.94 1", soundstart = "flashemg",
        explosiongenerator = "custom:plasmahit-small", damage = {default = 14, subs = 0},
        noselfdamage = true, avoidfeature = false, collidefriendly = false, cratermult = 0, craterboost = 0,
    },
}
vesper.weapons = {{def = "KNELL", onlytargetcategory = "SURFACE"}}

return {zzz_votive_swift = swift, zzz_votive_vesper = vesper}
