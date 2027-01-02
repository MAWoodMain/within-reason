local wrecks = VFS.Include("gamedata/zzz_votive_wrecks.lua")
local industry = {}
local prefix = "zzz_votive_"

local function building(name, group, size, volume, cost, energy, time, health)
    local id = prefix .. name
    local unit = {
        objectname = id .. ".s3o", buildpic = id .. ".png", script = prefix .. "base.lua",
        footprintx = size, footprintz = size, yardmap = string.rep("o", size * size),
        collisionvolumetype = "CylY", collisionvolumescales = volume, collisionvolumeoffsets = "0 0 0",
        maxslope = 15, maxwaterdepth = 0, sightdistance = 285,
        metalcost = cost, energycost = energy, buildtime = time, health = health,
        canrepeat = false, activatewhenbuilt = true, seismicsignature = 0,
        explodeas = "mediumBuildingExplosionGeneric", selfdestructas = "mediumBuildingExplosionGenericSelfd",
        customparams = { unitgroup = group, techlevel = 1, model_author = "The Order of the Last Toll" },
        sounds = { canceldestruct = "cancel2", underattack = "warning1" },
    }
    wrecks.attach(unit)
    industry[id] = unit
    return unit
end

local wind = building("wind", "energy", 3, "31 63 31", 40, 175, 1600, 185)
wind.windgenerator, wind.energystorage = 25, 0.5
wind.customparams.rotorrate = 2.1
wind.explodeas, wind.selfdestructas = "windboom", "windboom"

local vault = building("vault", "metal", 4, "54 31 54", 285, 1950, 4300, 2200)
vault.collisionvolumetype = "Box"
vault.metalstorage, vault.energystorage = 1500, 4000

local scribe = building("scribe", "builder", 3, "30 33 30", 230, 3100, 5150, 530)
scribe.corpse, scribe.featuredefs = nil, nil
-- A stationary constructor needs the NANO movement class and no factory yard.
scribe.script, scribe.yardmap = prefix .. "industry.lua", nil
scribe.movementclass, scribe.maxdec, scribe.turnrate = "NANO", 4.5, 1
scribe.maxacc, scribe.upright, scribe.canmove = 0, true, false
scribe.builder, scribe.canassist, scribe.canrepair, scribe.canreclaim = true, true, true, true
scribe.canguard, scribe.canpatrol, scribe.canfight, scribe.canstop = true, true, true, true
scribe.workertime, scribe.builddistance, scribe.terraformspeed = 195, 400, 1000
scribe.customparams.isnanoturret = true

-- Use the installed game's converter settings. Its MMStatus callback is COB-only.
local function press(name, stock, tier, volume)
    local id = prefix .. name
    local unit = VFS.Include("units/armbuildings/landeconomy/" .. stock .. ".lua")[stock]
    unit.objectname, unit.buildpic, unit.script = id .. ".s3o", id .. ".png", prefix .. "press.cob"
    unit.collisionvolumetype, unit.collisionvolumescales, unit.collisionvolumeoffsets = "Box", volume, "0 0 0"
    unit.corpse, unit.featuredefs = nil, nil
    if stock ~= "armmakr" then wrecks.attach(unit) end
    local cp = unit.customparams
    cp.techlevel, cp.unitgroup, cp.model_author = tier, "metal", "The Order of the Last Toll"
    cp.normaltex, cp.subfolder = nil, nil
    cp.usebuildinggrounddecal, cp.buildinggrounddecaltype = nil, nil
    cp.buildinggrounddecalsizex, cp.buildinggrounddecalsizey, cp.buildinggrounddecaldecayspeed = nil, nil, nil
    industry[id] = unit
end

press("mill", "armmakr", 1, "39 34 39")
-- The Alms Mill also serves as the starting converter on the seabed.
local mill = industry.zzz_votive_mill
mill.category, mill.maxwaterdepth = "CANBEUW", 10000
press("mint", "armmmkr", 2, "53 52 53")

return industry
