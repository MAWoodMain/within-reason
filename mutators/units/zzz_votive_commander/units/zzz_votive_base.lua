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
        maxslope = 15, maxwaterdepth = 0, sightdistance = 280,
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

-- Complementary high-resolution masks allow on-site extractor upgrades.
local mex = site("mex", "metal", 1, 4, "48 40 48", 50, 500, 1800, 275)
mex.yardmap = "h cbbbbbbc bsossbsb bbsbbsob bsbbbbsb bsbbbbsb bosbbsbb bsbssosb cbbbbbbc"
mex.extractsmetal, mex.energyupkeep, mex.metalstorage = 0.001, 3, 75
mex.customparams.metal_extractor = 1

local moho = site("moho", "metal", 2, 4, "56 56 56", 670, 9100, 15500, 2550)
moho.yardmap = "h cbbbbbbc bssssssb bsssossb bsobbssb bssbbosb bssosssb bssssssb cbbbbbbc"
moho.extractsmetal, moho.energyupkeep, moho.metalstorage = 0.004, 20, 600
moho.customparams.metal_extractor = 4

for _, drill in ipairs({ mex, moho }) do
    drill.category, drill.maxwaterdepth, drill.maxslope = "CANBEUW", 10000, 30
    drill.onoffable = true
    drill.customparams.standardextractor, drill.customparams.cvbuildable = true, true
    drill.customparams.rotorrate = 3
    drill.sounds.activate, drill.sounds.deactivate = "mexon", "mexoff"
end

local solar = site("solar", "energy", 1, 5, "70 22 70", 155, 0, 2600, 345)
solar.collisionvolumeoffsets = "0 -2 0"
solar.energymake, solar.energystorage = 20, 100

local tide = site("tide", "energy", 1, 3, "44 18 40", 90, 200, 2200, 390)
tide.maxwaterdepth, tide.minwaterdepth, tide.waterline = nil, 16, 0
tide.floater, tide.levelground = true, false
-- The hull spans y=-5 through 12. Only the two mast lights extend above it.
tide.collisionvolumetype, tide.collisionvolumeoffsets = "Box", "0 -8 0"
tide.yardmap = "www www www"
tide.tidalgenerator, tide.energystorage = 1, 100
tide.customparams.rotorrate = 1.4
wrecks.attach(tide, { sea = true })

local reactor = site("reactor", "energy", 2, 6, "82 52 82", 2700, 15000, 45000, 3400)
reactor.energymake, reactor.energystorage = 600, 3000
reactor.explodeas, reactor.selfdestructas = "fusionExplosion", "fusionExplosion"
reactor.customparams.rotorrate = 2.6

local radar = site("radar", "util", 1, 2, "22 50 22", 60, 630, 1140, 185)
radar.radardistance, radar.sightdistance = 2100, 650
radar.customparams.rotorrate = 1.6

local tower = site("tower", "weapon", 1, 2, "26 38 26", 90, 1000, 2600, 680)
tower.script = prefix .. "tower.lua"
tower.sightdistance = 490
tower.weapondefs = {
    peal = {
        name = "Threefold Peal", weapontype = "LaserCannon", turret = true,
        range = 410, weaponvelocity = 1200, reloadtime = 1, burst = 3, burstrate = 0.1,
        areaofeffect = 12, cratermult = 0, noselfdamage = true, impulsefactor = 0.12,
        thickness = 2.1, duration = 0.035, rgbcolor = "0.16 0.9 1",
        explosiongenerator = "custom:laserhit-medium-blue",
        soundstart = "zzz_votive_carbine", soundhitwet = "sizzle",
        damage = { default = 48, vtol = 0, subs = 0 },
    },
}
tower.weapons = {{ def = "PEAL", onlytargetcategory = "SURFACE", fastautoretargeting = true }}

return defs
