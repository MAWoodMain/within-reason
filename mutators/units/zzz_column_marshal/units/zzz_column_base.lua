-- Private Dust Column structures. Each entry gets independent customparams
-- and weapon tables so BAR can postprocess names and damage safely.
local wrecks = VFS.Include("gamedata/zzz_column_wrecks.lua")
local defs = {}
local prefix = "zzz_column_base_"

local function site(key, tier, group, metal, energy, time, hp, size, width, height, depth)
    local id = prefix .. key
    local blast = tier == 2 and "largeBuildingExplosionGeneric" or "mediumBuildingExplosionGeneric"
    local u = {
        objectname = id .. ".s3o", buildpic = id .. ".png", script = prefix .. "static.lua",
        metalcost = metal, energycost = energy, buildtime = time, health = hp,
        footprintx = size, footprintz = size, maxslope = 15,
        yardmap = string.rep(depth and "w" or "o", size * size),
        collisionvolumetype = "CylY", collisionvolumeoffsets = "0 0 0",
        collisionvolumescales = width .. " " .. height .. " " .. width,
        sightdistance = 280, explodeas = blast, selfdestructas = blast,
        activatewhenbuilt = true, canrepeat = false, seismicsignature = 0,
        customparams = { unitgroup = group, techlevel = tier, model_author = "Dust Column" },
        sounds = { canceldestruct = "cancel2", underattack = "warning1" },
    }
    if depth then
        u.minwaterdepth, u.waterline = depth, 0
    else
        u.maxwaterdepth = 0
    end
    wrecks.attach(u, { sea = depth ~= nil })
    defs[id] = u
    return u
end

local function drill(key, advanced)
    local u
    if advanced then
        u = site(key, 2, "metal", 670, 9100, 15500, 2500, 4, 57, 56)
        u.yardmap = "h cbbbbbbc bssssssb bsssossb bsobbssb bssbbosb bssosssb bssssssb cbbbbbbc"
        u.extractsmetal, u.metalstorage, u.energyupkeep = 0.004, 550, 20
        u.customparams.metal_extractor = 4
    else
        u = site(key, 1, "metal", 50, 500, 1800, 275, 4, 45, 40)
        u.yardmap = "h cbbbbbbc bsossbsb bbsbbsob bsbbbbsb bsbbbbsb bosbbsbb bsbssosb cbbbbbbc"
        u.extractsmetal, u.metalstorage, u.energyupkeep = 0.001, 50, 3
        u.customparams.metal_extractor = 1
    end
    u.category, u.maxwaterdepth, u.maxslope, u.onoffable = "CANBEUW", 10000, 30, true
    u.customparams.standardextractor, u.customparams.cvbuildable = true, true
    u.customparams.rotorrate = 3
    u.sounds.activate, u.sounds.deactivate = "mexon", "mexoff"
end

drill("mex", false)
drill("moho", true)
local solar = site("solar", 1, "energy", 155, 0, 2600, 345, 5, 64, 26)
solar.energymake, solar.energystorage = 20, 50

local wind = site("wind", 1, "energy", 40, 175, 1600, 185, 3, 31, 62)
wind.windgenerator, wind.energystorage = 25, 0.5
wind.customparams.rotoraxis, wind.customparams.rotorrate = "z", 2.2
wind.explodeas, wind.selfdestructas = "windboom", "windboom"

local tide = site("tide", 1, "energy", 90, 200, 2200, 390, 3, 44, 23, 16)
tide.tidalgenerator, tide.energystorage = 1, 50
tide.customparams.rotoraxis, tide.customparams.rotorrate = "x", 1.5

local depot = site("depot", 1, "metal", 285, 1950, 4300, 2200, 4, 57, 33)
depot.metalstorage, depot.energystorage = 1500, 4000
depot.category, depot.maxwaterdepth = "CANBEUW", 10000
depot.collisionvolumetype = "Box"

local reactor = site("reactor", 2, "energy", 3350, 18500, 54000, 3700, 6, 79, 52)
reactor.energymake, reactor.energystorage = 750, 2500
reactor.explodeas, reactor.selfdestructas = "fusionExplosion", "fusionExplosion"
reactor.customparams.rotorrate = 4
local turbine = site("turbine", 2, "energy", 4400, 26000, 73500, 4500, 5, 74, 54, 24)
turbine.energymake, turbine.energystorage = 1000, 3000
turbine.customparams.rotorrate = 5

local radar = site("radar", 1, "util", 60, 630, 1140, 185, 2, 24, 50)
radar.radardistance, radar.sightdistance, radar.customparams.rotorrate = 2080, 670, 1.85
local buoy = site("buoy", 1, "util", 155, 1250, 2350, 310, 3, 37, 42, 13)
buoy.radardistance, buoy.sonardistance, buoy.sightdistance = 1850, 1100, 600
buoy.customparams.rotorrate = 1.45
local jammer = site("jammer", 1, "util", 235, 8400, 9880, 750, 2, 25, 47)
jammer.radardistancejam, jammer.energyupkeep, jammer.onoffable = 480, 38, true
jammer.customparams.rotorrate = 2.9
local longwave = site("longwave", 2, "util", 420, 13200, 8400, 650, 3, 32, 70)
longwave.radardistance, longwave.sightdistance, longwave.customparams.rotorrate = 3500, 985, 1.3

local wall = site("wall", 1, "util", 8, 0, 255, 2650, 2, 30, 16)
wall.blocking, wall.crushresistance, wall.collisionvolumetype = true, 250, "Box"
wall.levelground, wall.maxslope, wall.repairable, wall.sightdistance = false, 60, false, 1
wall.yardmap, wall.explodeas, wall.selfdestructas = "ffff", "WallExplosionMetal", "WallExplosionMetal"
wall.customparams.objectify, wall.customparams.paralyzemultiplier = true, 0
wrecks.wall(wall)

local nano = site("nano", 1, "builder", 230, 3100, 5150, 530, 3, 33, 32)
nano.corpse, nano.featuredefs = nil, nil
nano.script, nano.customparams.isnanoturret = prefix .. "nano.lua", true
-- A stationary builder needs NANO and no yardmap or the engine treats it as a factory.
nano.movementclass, nano.yardmap, nano.canmove = "NANO", nil, false
nano.maxacc, nano.maxdec, nano.turnrate, nano.upright = 0, 4.5, 1, true
nano.builder, nano.canassist, nano.canrepair, nano.canreclaim = true, true, true, true
nano.canguard, nano.canpatrol, nano.canfight, nano.canstop = true, true, true, true
nano.workertime, nano.builddistance, nano.terraformspeed = 195, 400, 1000

local function arm(u, weapon, count, traverse, kick, category)
    u.script = prefix .. "gun.lua"
    u.customparams.muzzles, u.customparams.traverse, u.customparams.kick = count, traverse, kick
    u.weapondefs = { main = weapon }
    u.weapons = {{ def = "MAIN", onlytargetcategory = category or "SURFACE", fastautoretargeting = true }}
    u.sightdistance = math.min(weapon.range + 80, 560)
end

local function cannon(name, range, damage, reload, speed, splash, shots, interval)
    return {
        name = name, weapontype = "Cannon", turret = true, range = range,
        weaponvelocity = speed, burst = shots or 1, burstrate = interval or 0.1,
        reloadtime = reload, areaofeffect = splash, gravityaffected = true,
        noselfdamage = true, cratermult = 0, edgeeffectiveness = 0.28,
        explosiongenerator = "custom:genericshellexplosion-medium",
        soundstart = "cannhvy1", soundhit = "xplomed2",
        damage = { default = damage, vtol = 0, subs = 0 },
    }
end

local nest = site("nest", 1, "weapon", 85, 650, 2300, 580, 2, 26, 34)
local mg = cannon("Belt-fed gun", 365, 21, 0.96, 1180, 10, 6, 0.075)
mg.explosiongenerator, mg.soundstart, mg.soundhit = "custom:plasmahit-small", "minigun3", nil
arm(nest, mg, 1, 5.9, 0.6)
local gun = site("gun", 1, "weapon", 390, 4100, 9800, 2550, 3, 39, 32)
arm(gun, cannon("Field cannon", 575, 510, 2.2, 960, 50), 1, 2.9, 2.6)
local mortar = site("mortar", 1, "weapon", 890, 10500, 19500, 2300, 3, 40, 22)
local shell = cannon("Fragmentation mortar", 1120, 285, 3.6, 420, 125)
shell.hightrajectory, shell.accuracy = 1, 110
mortar.customparams.elevation = 0.91
arm(mortar, shell, 1, 2, 3.2)
local fort = site("fort", 1, "weapon", 485, 6250, 9650, 3870, 4, 53, 29, 8)
arm(fort, cannon("Harbor guns", 660, 235, 1.86, 820, 54, 2, 0.2), 2, 2.8, 2.25)
local bastion = site("bastion", 2, "weapon", 2860, 52000, 49000, 7200, 5, 65, 41)
local twin = cannon("Twin siege guns", 980, 975, 3.35, 1050, 105, 2, 0.32)
twin.energypershot, twin.soundstart = 190, "cannhvy5"
arm(bastion, twin, 2, 1.4, 4.6)
bastion.sightdistance = 755
local howitzer = site("howitzer", 2, "weapon", 4350, 64000, 82500, 4320, 5, 70, 37)
local siege = cannon("Long-range howitzer", 3900, 1540, 8, 820, 148)
siege.accuracy, siege.energypershot, siege.soundstart = 430, 1900, "cannhvy5"
howitzer.customparams.elevation = 0.35
arm(howitzer, siege, 1, 0.96, 7)
howitzer.sightdistance = 350

local function antiAir(u, range, damage, reload, count, splash)
    local w = cannon("Airburst salvo", range, 1, reload, 1640, splash, count, 0.1)
    w.damage.vtol, w.mygravity, w.edgeeffectiveness = damage, 0.01, 0.85
    w.canattackground, w.burnblow, w.cylindertargeting = false, true, 1
    w.avoidfriendly, w.collidefriendly = false, false
    w.explosiongenerator, w.soundstart, w.soundhit = "custom:flak", "flakfire", "flakhit2"
    u.customparams.elevation = 0.58
    arm(u, w, count, 5.8, 1.2, "VTOL")
end
antiAir(site("flak", 1, "aa", 175, 1670, 3900, 885, 2, 29, 32), 650, 60, 0.75, 2, 48)
antiAir(site("battery", 2, "aa", 870, 13400, 19000, 1950, 4, 48, 39), 885, 155, 1.25, 4, 155)

local function torpedoes(u, range, damage, reload, count)
    local w = {
        name = "Homing torpedoes", weapontype = "TorpedoLauncher", waterweapon = true,
        turret = true, tracks = true, turnrate = 5000, flighttime = 3.5,
        areaofeffect = 28, model = "cortorpedo.s3o", cratermult = 0, noselfdamage = true,
        explosiongenerator = "custom:genericshellexplosion-small-uw", soundstart = "torpedo1",
        startvelocity = 230, weaponacceleration = 60, weaponvelocity = 350,
        range = range, reloadtime = reload, burst = count, burstrate = 0.26,
        damage = { default = damage, subs = damage },
    }
    u.sonardistance = range
    arm(u, w, count, 3.7, 0, "NOTHOVER")
    u.weapons[1].badtargetcategory = "HOVER NOTSHIP"
end
torpedoes(site("torpedo", 1, "sub", 190, 1680, 3950, 1260, 3, 43, 31, 15), 560, 202, 2.35, 2)
torpedoes(site("reef", 2, "sub", 1000, 9120, 11300, 3400, 4, 58, 34, 15), 815, 356, 3.1, 4)

return defs
