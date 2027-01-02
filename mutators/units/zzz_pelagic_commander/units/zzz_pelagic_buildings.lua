local plans = VFS.Include("gamedata/zzz_pelagic_plans.lua")
local wrecks = VFS.Include("gamedata/zzz_pelagic_wrecks.lua")
local defs = {}
local prefix = "zzz_pelagic_"

-- Pressure hulls seat directly on rock or seabed. Only the weather
-- generators depend on a particular surface.
local function site(key, group, tier, size, width, height, metal, energy, time, hp)
    local id = prefix .. key
    local blast = tier > 1 and "largeBuildingExplosionGeneric" or "mediumBuildingExplosionGeneric"
    local unit = {
        objectname = id .. ".s3o", buildpic = id .. ".png", script = "zzz_pelagic.lua",
        footprintx = size, footprintz = size, yardmap = string.rep("o", size * size),
        category = "CANBEUW", maxwaterdepth = 10000, maxslope = 16,
        collisionvolumetype = "CylY", collisionvolumeoffsets = "0 0 0",
        collisionvolumescales = width .. " " .. height .. " " .. width,
        metalcost = metal, energycost = energy, buildtime = time, health = hp,
        activatewhenbuilt = true, canrepeat = false, seismicsignature = 0,
        sightdistance = 280, explodeas = blast, selfdestructas = blast .. "Selfd",
        customparams = { unitgroup = group, techlevel = tier, model_author = "The Pelagic Assembly" },
        sounds = { select = { prefix .. "select" }, canceldestruct = "cancel2", underattack = "warning1" },
    }
    wrecks.attach(unit)
    defs[id] = unit
    return unit
end

-- Complementary high-resolution yard masks allow a Moho to be started
-- on the original intake without removing the working extractor first.
local mex = site("mex", "metal", 1, 4, 43, 24, 54, 550, 1900, 305)
mex.yardmap = "h cbbbbbbc bsossbsb bbsbbsob bsbbbbsb bsbbbbsb bosbbsbb bsbssosb cbbbbbbc"
mex.extractsmetal, mex.energyupkeep, mex.metalstorage = 0.001, 3, 60
mex.customparams.metal_extractor = 1

local moho = site("moho", "metal", 2, 4, 56, 35, 710, 9600, 16000, 2750)
moho.yardmap = "h cbbbbbbc bssssssb bsssossb bsobbssb bssbbosb bssosssb bssssssb cbbbbbbc"
moho.extractsmetal, moho.energyupkeep, moho.metalstorage = 0.004, 20, 600
moho.customparams.metal_extractor = 4
for _, pump in ipairs({ mex, moho }) do
    pump.maxslope, pump.onoffable = 30, true
    pump.customparams.standardextractor, pump.customparams.cvbuildable = true, true
end

local solar = site("solar", "energy", 1, 4, 57, 28, 160, 0, 2800, 360)
solar.category, solar.maxwaterdepth = nil, 0
solar.energymake, solar.energystorage = 20, 75

local wind = site("wind", "energy", 1, 3, 30, 74, 43, 180, 1650, 200)
wind.category, wind.maxwaterdepth = nil, 0
wind.windgenerator, wind.energystorage = 25, 0.5
wind.explodeas, wind.selfdestructas = "windboom", "windboom"

local tide = site("tidal", "energy", 1, 3, 43, 28, 85, 200, 2100, 400)
tide.category, tide.maxwaterdepth = nil, nil
tide.floater, tide.waterline, tide.levelground = true, 8, false
tide.yardmap = "www www www"
tide.minwaterdepth, tide.tidalgenerator, tide.energystorage = 12, 1, 75
wrecks.attach(tide, { sea = true })

local fusion = site("fusion", "energy", 2, 6, 87, 70, 4550, 28000, 72000, 4700)
fusion.energymake, fusion.energystorage = 1000, 3000
fusion.explodeas, fusion.selfdestructas = "fusionExplosion", "fusionExplosion"

local storage = site("storage", "metal", 1, 4, 57, 32, 460, 3100, 6700, 2450)
storage.collisionvolumetype = "Box"
storage.metalstorage, storage.energystorage = 3000, 11000

-- Inherit the installed BAR exchange rates. Its converter gadget dispatches
-- MMStatus directly to COB, so these are the two exceptions to the Lua rig.
local function converter(key, source, tier, size, width, height)
    local stock = VFS.Include("units/armbuildings/landeconomy/" .. source .. ".lua")[source]
    local unit = site(key, "metal", tier, size, width, height,
        stock.metalcost, stock.energycost, stock.buildtime, stock.health)
    unit.script = prefix .. "converter.cob"
    unit.explodeas, unit.selfdestructas = stock.explodeas, stock.selfdestructas
    unit.customparams.energyconv_capacity = stock.customparams.energyconv_capacity
    unit.customparams.energyconv_efficiency = stock.customparams.energyconv_efficiency
    unit.customparams.removestop, unit.customparams.removewait = true, true
    if source == "armmakr" then unit.corpse, unit.featuredefs = nil, nil end
end
converter("converter", "armmakr", 1, 3, 41, 35)
converter("refinery", "armmmkr", 2, 4, 56, 45)

local nano = site("nano", "builder", 1, 3, 38, 36, 245, 3300, 5300, 610)
nano.corpse, nano.featuredefs = nil, nil
nano.movementclass, nano.yardmap, nano.maxdec, nano.turnrate = "NANO", nil, 4.5, 1
nano.maxacc, nano.upright, nano.canmove = 0, true, false
nano.builder, nano.canassist, nano.canrepair, nano.canreclaim = true, true, true, true
nano.canguard, nano.canpatrol, nano.canfight, nano.canstop = true, true, true, true
nano.workertime, nano.builddistance, nano.terraformspeed = 200, 410, 1000
nano.customparams.isnanoturret = true

local function factory(key, tier, size, height, metal, energy, time, hp, rate)
    local group = tier == 1 and "builder" or "buildert" .. tier
    local unit = site(key, group, tier, size, size * 16 - 6, height, metal, energy, time, hp)
    -- A straight flooded channel through both ends leaves room for large
    -- hulls and lets builders walk out even from an aircraft slipway.
    unit.yardmap = string.rep("o" .. string.rep("e", size - 2) .. "o", size)
    unit.collisionvolumetype = "Box"
    unit.builder, unit.canmove, unit.canpatrol, unit.canrepeat, unit.canstop = true, true, true, true, true
    unit.activatewhenbuilt, unit.buildoptions = false, plans[key]
    unit.workertime, unit.terraformspeed = rate, rate * 5
    unit.metalstorage, unit.energystorage = tier * 100, tier * 100
    unit.customparams.quickstart_discountable = tier == 1 and true or nil
    unit.sounds.build = prefix .. "build"
end

factory("yard", 1, 8, 55, 700, 1550, 6200, 3700, 175)
factory("air", 1, 8, 45, 690, 1550, 6150, 2700, 150)
factory("advanced", 2, 10, 70, 2700, 15500, 28000, 5800, 600)
factory("air2", 2, 10, 55, 2850, 18000, 31000, 4550, 600)
factory("gantry", 3, 12, 110, 8500, 61000, 69000, 17000, 1800)

local radar = site("radar", "util", 1, 2, 24, 56, 94, 950, 1650, 240)
radar.radardistance, radar.sonardistance, radar.sightdistance = 1900, 1150, 530

local turret = site("turret", "weapon", 1, 2, 30, 30, 128, 1350, 3200, 800)
turret.sightdistance, turret.sonardistance = 465, 420
turret.weapondefs = {
    arc = {
        name = "Diving arc", weapontype = "BeamLaser", turret = true,
        waterweapon = true, firesubmersed = true, range = 415, reloadtime = 0.7,
        beamtime = 0.15, thickness = 2, weaponvelocity = 1600, energypershot = 12,
        rgbcolor = "0.15 0.78 1", areaofeffect = 10, noselfdamage = true, cratermult = 0,
        explosiongenerator = "custom:laserhit-medium-blue", soundstart = prefix .. "beam",
        damage = { default = 93, subs = 72, vtol = 0 },
    },
}
turret.weapons = {{ def = "ARC", onlytargetcategory = "NOTAIR", fastautoretargeting = true }}

local aa = site("aa", "aa", 1, 3, 42, 40, 185, 1800, 3900, 860)
aa.airsightdistance = 890
aa.weapondefs = {
    flare = {
        name = "Signal flare", weapontype = "MissileLauncher", turret = true,
        firesubmersed = true, waterweapon = true, canattackground = false,
        range = 790, reloadtime = 1.6, areaofeffect = 32, cylindertargeting = 1,
        tracks = true, turnrate = 50000, flighttime = 2, tolerance = 9000,
        weaponvelocity = 950, startvelocity = 475, weaponacceleration = 330,
        burnblow = true, avoidfriendly = false, collidefriendly = false,
        model = "cormissile.s3o", cegtag = "missiletrailaa", soundstart = prefix .. "missile",
        explosiongenerator = "custom:genericshellexplosion-tiny-aa", soundhit = prefix .. "impact",
        damage = { default = 0, vtol = 245 },
    },
}
aa.weapons = {{ def = "FLARE", onlytargetcategory = "VTOL", fastautoretargeting = true }}

-- BAR's stockpile gadget calls SetStockpile on the COB. Keep the installed
-- interceptor script, launch rules, coverage and ammunition costs together.
local defense = VFS.Include("units/armbuildings/landdefenceoffence/armamd.lua").armamd
local silo = site("stormbreak", "antinuke", 2, 4, 58, 42,
    defense.metalcost, defense.energycost, defense.buildtime, defense.health)
silo.script, silo.canattack, silo.noautofire = defense.script, defense.canattack, defense.noautofire
silo.radardistance, silo.sightdistance = defense.radardistance, defense.sightdistance
silo.customparams.removestop, silo.customparams.removewait = true, true
silo.weapondefs, silo.weapons = defense.weapondefs, defense.weapons
silo.weapondefs.amd_rocket.firesubmersed = true
silo.weapondefs.amd_rocket.waterweapon = true

-- Retain BAR's artillery restrictions, aiming rules and shield interaction.
-- The pressure chamber stores a much heavier shot and takes longer to refill.
local gun = site("abyssal", "weapon", 3, 8, 115, 90, 15400, 225000, 215000, 10500)
local artillery = VFS.Include("units/armbuildings/landdefenceoffence/armbrtha.lua").armbrtha
gun.maxslope, gun.energystorage = 10, 12500
gun.explodeas, gun.selfdestructas = artillery.explodeas, artillery.selfdestructas
gun.customparams.islrpc, gun.customparams.canareaattack = true, 1
gun.customparams.restrictions_inclusion = artillery.customparams.restrictions_inclusion
gun.weapondefs, gun.weapons = artillery.weapondefs, artillery.weapons
local shell = gun.weapondefs.lrpc
shell.name, shell.range, shell.reloadtime = "Abyssal pressure shell", 6500, 19
shell.waterweapon, shell.firesubmersed = true, true
shell.energypershot, shell.areaofeffect, shell.accuracy = 12000, 240, 340
shell.weaponvelocity, shell.size, shell.rgbcolor = 1080, 7, "0.3 0.85 1"
shell.soundstart, shell.soundhit = prefix .. "abyssal", prefix .. "impact"
shell.damage = { default = 4800, shields = 2400, subs = 1500, vtol = 0 }

return defs
