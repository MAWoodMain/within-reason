-- Only the campaign director spawns these. They have no factory options or corpses.
local assets = {}

local function asset(key, name, hp, size, volume, group)
    local id = "zzz_lt_" .. key
    local unit = {
        name = name, objectname = id .. ".s3o", buildpic = id .. ".png", script = "zzz_lt_assets.lua",
        footprintx = size, footprintz = size, collisionvolumetype = "Box", collisionvolumescales = volume,
        collisionvolumeoffsets = "0 0 0", sightdistance = 410, health = hp,
        metalcost = 250, energycost = 3000, buildtime = 4500, mass = hp,
        capturable = false, reclaimable = false, cantbetransported = true, canselfdestruct = false,
        repairable = true, maxslope = 20, maxwaterdepth = 12, autoheal = 0, idleautoheal = 0,
        customparams = { model_author = "Within Reason", lasttoll = key, unitgroup = group, techlevel = 1 },
    }
    assets[id] = unit
    return unit
end

local function vehicle(key, name, hp, speed, volume, chassis, size)
    local u = asset(key, name, hp, size or 3, volume, "util")
    u.canmove, u.canpatrol, u.upright = true, true, true
    u.maxacc, u.maxdec, u.turnrate = 0.16, 0.42, 780
    u.turninplace, u.turninplaceanglelimit = true, 110
    u.speed, u.movementclass = speed, chassis or "BOT3"
    return u
end

vehicle("suit", "Forty-One", 1400, 57, "23 27 16", "BOT2", 2)
vehicle("train", "Turnspit", 3300, 61, "22 25 43")
vehicle("jack", "Copper Jack", 2300, 53, "21 24 28")
vehicle("sister", "Still Sister", 2200, 49, "22 34 26")
vehicle("clerk", "The Clerk", 2600, 64, "22 23 27")
vehicle("car", "Night Car", 3600, 66, "22 26 44")

local sub = vehicle("plumb", "Plumb", 1700, 77, "27 18 44", "UBOAT4", 4)
sub.minwaterdepth, sub.maxwaterdepth, sub.waterline = 15, nil, 32
sub.customparams.armordef, sub.customparams.unitgroup = "subs", "sub"
sub.sonardistance, sub.turnrate = 690, 535
sub.collisionvolumetype = "CylZ"

local kite = asset("kite", "Kite", 2600, 3, "42 18 42", "util")
kite.canfly, kite.canmove, kite.canpatrol = true, true, true
kite.blocking, kite.collide, kite.hoverattack = false, false, true
kite.speed, kite.maxacc, kite.maxdec, kite.turnrate = 163, 0.18, 0.38, 510
kite.cruisealtitude, kite.turninplaceanglelimit, kite.maxwaterdepth = 110, 360, 0
kite.customparams.armordef, kite.customparams.crashable = "vtol", 0

local dredger = vehicle("assessor", "The Assessor", 35000, 31, "95 76 109", "HABOT5", 5)
dredger.turnrate, dredger.maxacc, dredger.maxdec = 245, 0.05, 0.16
dredger.metalcost, dredger.energycost, dredger.buildtime = 7100, 118000, 150000
dredger.canattack, dredger.canfight, dredger.nochasecategory = true, true, "VTOL"
dredger.customparams.unitgroup, dredger.customparams.techlevel = "weapon", 3
dredger.explodeas = "largeExplosionGeneric"
dredger.sightdistance, dredger.sightemitheight = 685, 67
dredger.weapondefs = {
    cutter = {
        name = "Salvage torch", weapontype = "BeamLaser", turret = true,
        range = 625, reloadtime = 3.6, weaponvelocity = 1200, beamtime = 0.45,
        thickness = 5, corethickness = 0.38, rgbcolor = "1 0.28 0.06", tolerance = 5500,
        areaofeffect = 30, noselfdamage = true, cratermult = 0, soundstart = "zzz_votive_lance",
        damage = { default = 760, commanders = 410, vtol = 0, subs = 0 },
    }
}
dredger.weapons = {{ def = "CUTTER", onlytargetcategory = "SURFACE" }}

local function site(key, name, volume)
    local u = asset(key, name, 4900, 5, volume, "util")
    u.yardmap = string.rep("o", 25)
    u.maxwaterdepth, u.levelground, u.activatewhenbuilt = 0, false, true
    return u
end

site("lift", "Freight Lift", "78 81 64")
site("fare", "Fare House", "74 47 65")
site("switch", "Weigh Switch", "70 56 59")
site("well", "Listening Well", "70 45 67")
site("school", "Windlass School", "70 62 67")
site("vault", "Carbon Vault", "72 45 65")
site("hall", "Casting Hall", "72 49 69")
site("pump", "Heart Pump", "73 48 69")
local tower = site("eye", "Needle Eye", "52 75 52")
tower.radardistance, tower.radaremitheight, tower.health = 1600, 60, 2900
tower.customparams.unitgroup = "util"

return assets
