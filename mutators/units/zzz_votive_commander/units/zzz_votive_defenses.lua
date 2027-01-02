-- Defensive works. The wall and spinning sensor arrays use the base script.
local wrecks = VFS.Include("gamedata/zzz_votive_wrecks.lua")
local defs = {}
local prefix = "zzz_votive_"

local function site(key, group, tier, size, volume, metal, energy, time, hp)
    local id = prefix .. key
    local blast = tier == 2 and "largeBuildingExplosionGeneric" or "mediumBuildingExplosionGeneric"
    local unit = {
        objectname = id .. ".s3o", buildpic = id .. ".png", script = prefix .. "base.lua",
        footprintx = size, footprintz = size, yardmap = string.rep("o", size * size),
        collisionvolumetype = "CylY", collisionvolumescales = volume, collisionvolumeoffsets = "0 0 0",
        maxslope = 15, maxwaterdepth = 0, sightdistance = 350,
        metalcost = metal, energycost = energy, buildtime = time, health = hp,
        activatewhenbuilt = true, canrepeat = false, seismicsignature = 0,
        explodeas = blast, selfdestructas = blast,
        customparams = { unitgroup = group, techlevel = tier, model_author = "The Order of the Last Toll" },
        sounds = { canceldestruct = "cancel2", underattack = "warning1" },
    }
    wrecks.attach(unit)
    defs[id] = unit
    return unit
end

local wall = site("wall", "util", 1, 2, "31 17 29", 9, 0, 280, 2800)
wall.blocking, wall.crushresistance, wall.collisionvolumetype = true, 250, "Box"
wall.levelground, wall.maxslope, wall.repairable, wall.sightdistance = false, 60, false, 1
wall.yardmap, wall.explodeas, wall.selfdestructas = "ffff", "WallExplosionMetal", "WallExplosionMetal"
wall.customparams.objectify, wall.customparams.paralyzemultiplier = true, 0
wrecks.wall(wall)

local veil = site("veil", "util", 1, 2, "22 51 22", 240, 8000, 9500, 690)
veil.radardistancejam, veil.energyupkeep, veil.onoffable = 490, 40, true
veil.customparams.rotorrate = 2.3

local beacon = site("beacon", "util", 2, 3, "33 71 33", 440, 12900, 8600, 710)
beacon.radardistance, beacon.sightdistance, beacon.customparams.rotorrate = 3500, 960, 1.25

local function arm(unit, traverse, recoil, weapon)
    local aa = unit.customparams.unitgroup == "aa"
    unit.script = prefix .. "defenses.lua"
    unit.customparams.traverse, unit.customparams.recoil = traverse, recoil
    unit.customparams.tubes = weapon.burst
    weapon.turret, weapon.noselfdamage, weapon.cratermult = true, true, 0
    if aa then
        unit.airsightdistance = weapon.range + 100
        weapon.collidefriendly, weapon.avoidfriendly, weapon.canattackground = false, false, false
        weapon.burnblow, weapon.cylindertargeting = true, 1
    end
    unit.weapondefs = { salvo = weapon }
    unit.weapons = {{ def = "SALVO", onlytargetcategory = aa and "VTOL" or "SURFACE", fastautoretargeting = true }}
end

local belfry = site("belfry", "aa", 1, 2, "25 39 25", 165, 1550, 3650, 790)
arm(belfry, 5.8, 0.65, {
    name = "Twin chasers", weapontype = "MissileLauncher",
    range = 790, reloadtime = 1.9, burst = 2, burstrate = 0.18, areaofeffect = 30,
    tracks = true, turnrate = 50000, flighttime = 2, tolerance = 9000,
    weaponvelocity = 920, startvelocity = 510, weaponacceleration = 300,
    model = "cormissile.s3o", cegtag = "missiletrailaa", soundstart = "zzz_votive_missile",
    explosiongenerator = "custom:genericshellexplosion-tiny-aa", soundhit = "xplosml2",
    damage = { default = 0, vtol = 135 },
})

local rampart = site("rampart", "weapon", 2, 5, "65 42 65", 2690, 48000, 47000, 7150)
rampart.sightdistance = 725
arm(rampart, 1.55, 4.2, {
    name = "Double toll", weapontype = "Cannon",
    range = 940, reloadtime = 3.1, burst = 2, burstrate = 0.35, areaofeffect = 98,
    gravityaffected = true, weaponvelocity = 1000, energypershot = 170, edgeeffectiveness = 0.32,
    explosiongenerator = "custom:genericshellexplosion-medium",
    soundstart = "zzz_votive_mortar", soundhit = "xplomed2",
    damage = { default = 880, vtol = 0, subs = 0 },
})

local choir = site("choir", "aa", 2, 4, "52 42 52", 880, 13750, 18600, 1950)
choir.collisionvolumeoffsets = "0 -6 0"  -- Only the two horns reach above the housing.
arm(choir, 5.6, 2.1, {
    name = "Four part airburst", weapontype = "Cannon",
    range = 890, reloadtime = 1.25, burst = 4, burstrate = 0.12, areaofeffect = 145,
    gravityaffected = true, mygravity = 0.01, weaponvelocity = 1650, edgeeffectiveness = 0.82,
    explosiongenerator = "custom:flak", soundstart = "zzz_votive_flak", soundhit = "flakhit2",
    damage = { default = 1, vtol = 160 },
})

return defs
