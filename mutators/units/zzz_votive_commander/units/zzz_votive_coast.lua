-- Offshore platforms float at y=0 except for the seabed storage drum.
local wrecks = VFS.Include("gamedata/zzz_votive_wrecks.lua")
local defs = {}
local prefix = "zzz_votive_"

local function station(key, group, tier, size, depth, volume, metal, energy, time, hp)
    local id = prefix .. key
    local blast = tier == 2 and "largeBuildingExplosionGeneric" or "mediumBuildingExplosionGeneric"
    local unit = {
        objectname = id .. ".s3o", buildpic = id .. ".png", script = prefix .. "base.lua",
        footprintx = size, footprintz = size, yardmap = string.rep("w", size * size),
        minwaterdepth = depth, waterline = 0, floater = true, levelground = false,
        collisionvolumetype = "CylY", collisionvolumescales = volume, collisionvolumeoffsets = "0 0 0",
        metalcost = metal, energycost = energy, buildtime = time, health = hp,
        activatewhenbuilt = true, canrepeat = false, seismicsignature = 0, sightdistance = 300,
        explodeas = blast, selfdestructas = blast,
        customparams = { unitgroup = group, techlevel = tier, model_author = "The Order of the Last Toll" },
        sounds = { canceldestruct = "cancel2", underattack = "warning1" },
    }
    wrecks.attach(unit, { sea = true })
    defs[id] = unit
    return unit
end

local buoy = station("buoy", "util", 1, 3, 13, "30 48 30", 150, 1300, 2300, 335)
buoy.radardistance, buoy.sonardistance, buoy.sightdistance = 1750, 1200, 600
buoy.customparams.rotorrate = 1.7

local current = station("current", "energy", 2, 5, 24, "73 58 73", 3500, 21400, 53000, 3800)
current.energymake, current.tidalgenerator, current.energystorage = 700, 1, 2700
current.customparams.rotorrate = 2.7

local font = station("font", "metal", 1, 4, 35, "55 32 55", 290, 2230, 4400, 2300)
font.category, font.floater, font.waterline = "CANBEUW", false, nil
font.yardmap, font.maxslope = string.rep("o", 16), 20
font.metalstorage, font.energystorage = 1500, 5000

local anchor = station("anchor", "builder", 1, 3, 12, "36 42 36", 235, 3200, 5300, 575)
anchor.corpse, anchor.featuredefs = nil, nil
anchor.script, anchor.customparams.isnanoturret = prefix .. "coast.lua", true
-- A yardmap would classify this stationary builder as a production facility.
anchor.yardmap, anchor.movementclass, anchor.canmove = nil, "NANO", false
anchor.maxwaterdepth, anchor.maxacc, anchor.maxdec, anchor.turnrate = 50000000, 0, 4.5, 1
anchor.upright, anchor.cantbetransported, anchor.mass = true, true, 700
anchor.builder, anchor.canassist, anchor.canrepair, anchor.canreclaim = true, true, true, true
anchor.canguard, anchor.canpatrol, anchor.canfight, anchor.canstop = true, true, true, true
anchor.workertime, anchor.builddistance, anchor.terraformspeed, anchor.sightdistance = 200, 400, 1000, 380
anchor.explodeas, anchor.selfdestructas = "nanoboom", "nanoselfd"
anchor.sounds.build, anchor.sounds.repair, anchor.sounds.working = "nanlath1", "repair1", "reclaim1"

local function arm(unit, target, weapon)
    unit.script = prefix .. "coast.lua"
    unit.weapondefs = { battery = weapon }
    unit.weapons = {{ def = "BATTERY", onlytargetcategory = target, fastautoretargeting = true }}
end

local reef = station("reef", "sub", 1, 3, 17, "40 35 40", 195, 1680, 3950, 1250)
reef.sonardistance, reef.sightdistance = 555, 485
arm(reef, "NOTHOVER", {
    name = "Undertow torpedo", weapontype = "TorpedoLauncher", turret = true,
    model = "torpedo.s3o", range = 545, reloadtime = 1.8, areaofeffect = 32,
    startvelocity = 175, weaponvelocity = 295, weaponacceleration = 48,
    flighttime = 4, weapontimer = 4, turnrate = 9000, tolerance = 12000,
    tracks = true, waterweapon = true, burnblow = true, noselfdamage = true, cratermult = 0,
    soundstart = "zzz_votive_torpedo", cegtag = "torpedotrail-small",
    explosiongenerator = "custom:genericshellexplosion-small-uw",
    damage = { default = 255, subs = 315 },
})
reef.weapons[1].badtargetcategory = "NOTSUB"

local breakwater = station("breakwater", "weapon", 1, 4, 10, "55 36 55", 510, 6350, 9900, 3900)
breakwater.sightdistance = 555
arm(breakwater, "SURFACE", {
    name = "Twin shore guns", weapontype = "Cannon", turret = true,
    range = 650, weaponvelocity = 790, gravityaffected = true, areaofeffect = 54,
    burst = 2, burstrate = 0.24, reloadtime = 2.1, noselfdamage = true, cratermult = 0,
    explosiongenerator = "custom:genericshellexplosion-medium",
    soundstart = "zzz_votive_cannon", soundhit = "xplomed2",
    damage = { default = 266, subs = 0, vtol = 0 },
})

local halo = station("halo", "aa", 1, 3, 10, "40 43 40", 225, 2460, 4600, 970)
halo.sightdistance, halo.airsightdistance = 430, 825
arm(halo, "VTOL", {
    name = "Twin airburst guns", weapontype = "Cannon", turret = true,
    range = 715, weaponvelocity = 1550, mygravity = 0.01, areaofeffect = 58,
    burst = 2, burstrate = 0.1, reloadtime = 0.9, noselfdamage = true, cratermult = 0,
    edgeeffectiveness = 0.8, canattackground = false, burnblow = true, cylindertargeting = 1,
    avoidfriendly = false, collidefriendly = false,
    explosiongenerator = "custom:flak", soundstart = "zzz_votive_flak", soundhit = "flakhit2",
    damage = { default = 1, vtol = 85 },
})

return defs
