-- The Forge fields mobile specialist batteries. Basilica engines need escorts and spotters.
local defs = {}

local function battery(name, unit, weapon, tubes, traverse, recoil)
    local id = "zzz_votive_" .. name
    local tank = name == "requiem"
    local aa = name == "exarch"
    local tier = (aa or name == "martyr") and 2 or 3
    local size = tier == 2 and 3 or tank and 4 or 5
    unit.objectname, unit.buildpic, unit.script = id .. ".s3o", id .. ".png", "zzz_votive_titans.lua"
    unit.customparams = {
        techlevel = tier, unitgroup = aa and "aa" or "weapon", model_author = "The Order of the Last Toll",
        muzzles = tubes, traverse = traverse, kick = recoil,
    }
    unit.footprintx, unit.footprintz = size, size
    unit.movementclass = tier == 2 and "BOT3" or tank and "HTANK4" or "HABOT5"
    unit.maxslope, unit.maxwaterdepth = tank and 14 or 20, 12
    unit.collisionvolumetype = "Box"
    unit.canmove, unit.canpatrol, unit.upright = true, true, not tank
    unit.cantbetransported = tier == 3
    unit.turninplace, unit.turninplaceanglelimit = true, 85
    unit.maxacc, unit.maxdec = tier == 2 and 0.145 or 0.045, tier == 2 and 0.52 or 0.12
    unit.explodeas = tier == 2 and "mediumExplosionGeneric" or "explosiont3xl"
    unit.selfdestructas = tier == 2 and "mediumExplosionGenericSelfd" or "explosiont3xxl"
    unit.sounds = { canceldestruct = "cancel2", underattack = "warning1" }
    unit.corpse = "HEAP"
    unit.featuredefs = {
        heap = {
            blocking = false, category = "heaps", reclaimable = true, resurrectable = 0,
            footprintx = size, footprintz = size, height = 6, object = "Units/arm3X3F.s3o",
            damage = math.floor(unit.health / 4), metal = math.floor(unit.metalcost * 0.35),
        }
    }
    weapon.turret, weapon.noselfdamage, weapon.cratermult = true, true, 0
    unit.nochasecategory = aa and "NOTAIR" or "VTOL"
    unit.weapondefs = { main = weapon }
    unit.weapons = {{ def = "MAIN", onlytargetcategory = aa and "VTOL" or "SURFACE", fastautoretargeting = aa }}
    defs[id] = unit
end

battery("carillon", {
    metalcost = 5300, energycost = 108000, buildtime = 175000, health = 13700,
    speed = 31, turnrate = 245, sightdistance = 510, sightemitheight = 48,
    collisionvolumescales = "63 62 67", collisionvolumeoffsets = "0 -5 0",
}, {
    name = "Fourfold peal", weapontype = "Cannon", range = 1460, reloadtime = 10.8,
    burst = 4, burstrate = 0.5, weaponvelocity = 515, hightrajectory = 1,
    areaofeffect = 162, edgeeffectiveness = 0.25, gravityaffected = true, impulsefactor = 0.45,
    accuracy = 125, sprayangle = 335, predictboost = 0.3, soundstart = "zzz_votive_peal",
    explosiongenerator = "custom:genericshellexplosion-huge", cegtag = "arty-huge",
    damage = { default = 940, commanders = 595, vtol = 0, subs = 140 },
}, 4, 1.15, 6)

battery("sexton", {
    metalcost = 6100, energycost = 125000, buildtime = 185000, health = 30200,
    speed = 47, turnrate = 390, sightdistance = 540, sightemitheight = 61,
    collisionvolumescales = "60 69 39", collisionvolumeoffsets = "0 -11 0",
}, {
    name = "Procession cannons", weapontype = "Cannon", range = 460, reloadtime = 2.4,
    burst = 6, burstrate = 0.22, weaponvelocity = 910, gravityaffected = true,
    areaofeffect = 72, edgeeffectiveness = 0.33, impulsefactor = 0.26,
    explosiongenerator = "custom:genericshellexplosion-large", soundstart = "zzz_votive_broadside",
    damage = { default = 460, commanders = 340, vtol = 0, subs = 0 },
}, 2, 2.8, 4)

battery("requiem", {
    metalcost = 3550, energycost = 74000, buildtime = 108000, health = 9600,
    speed = 40, turnrate = 275, sightdistance = 595, sightemitheight = 34,
    collisionvolumescales = "56 36 65", collisionvolumeoffsets = "0 -5 0",
    leavetracks = true, tracktype = "armacv_tracks", trackstrength = 3, trackwidth = 53,
}, {
    name = "Forked lance", weapontype = "BeamLaser", range = 940, reloadtime = 4.0,
    -- A little dispersion keeps successive beams from tracing the same gap
    -- between collision pieces on multipart vehicles like Daedalus.
    minintensity = 0.85, accuracy = 160, weaponvelocity = 1200, beamtime = 0.3, thickness = 5, corethickness = 0.44,
    areaofeffect = 16, impactonly = true, tolerance = 5000, energypershot = 475,
    rgbcolor = "0.1 0.87 1", explosiongenerator = "custom:laserhit-medium-blue", soundstart = "zzz_votive_lance",
    damage = { default = 1670, commanders = 1070, vtol = 0, subs = 0 },
}, 1, 1.75, 0)

battery("exarch", {
    metalcost = 610, energycost = 11200, buildtime = 15900, health = 2310,
    speed = 51, turnrate = 770, sightdistance = 405, airsightdistance = 1020, sightemitheight = 32,
    collisionvolumescales = "31 34 19", collisionvolumeoffsets = "0 -3 0",
}, {
    name = "Twin flak guns", weapontype = "Cannon", range = 855, reloadtime = 1.25,
    burst = 2, burstrate = 0.14, weaponvelocity = 1650, gravityaffected = true, mygravity = 0.01,
    canattackground = false, burnblow = true, cylindertargeting = 1,
    areaofeffect = 126, edgeeffectiveness = 0.84, avoidfriendly = false, collidefriendly = false,
    explosiongenerator = "custom:flak", soundstart = "zzz_votive_flak", soundhit = "flakhit2",
    damage = { default = 1, vtol = 155 },
}, 2, 5.8, 1.8)

battery("martyr", {
    metalcost = 690, energycost = 11700, buildtime = 16400, health = 2620,
    speed = 45, turnrate = 690, sightdistance = 425, sightemitheight = 32,
    collisionvolumescales = "33 35 19", collisionvolumeoffsets = "0 -1 0",
}, {
    name = "Vigil barrage", weapontype = "MissileLauncher", range = 755, reloadtime = 6,
    burst = 6, burstrate = 0.19, areaofeffect = 108, edgeeffectiveness = 0.34,
    tracks = true, turnrate = 2900, trajectoryheight = 0.35, tolerance = 11000, flighttime = 5,
    startvelocity = 215, weaponvelocity = 560, weaponacceleration = 160, sprayangle = 950,
    model = "cormissile.s3o", smoketrail = true, smoketime = 12, smokesize = 4,
    explosiongenerator = "custom:genericshellexplosion-medium", soundstart = "zzz_votive_missile",
    damage = { default = 185, vtol = 0, subs = 0 },
}, 6, 2.4, 0)
return defs
