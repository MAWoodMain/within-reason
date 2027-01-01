local roster = VFS.Include("gamedata/zzz_union_chassis.lua")
local plans = VFS.Include("gamedata/zzz_union_plans.lua")
local fire = VFS.Include("gamedata/zzz_union_fire.lua")
local arm = VFS.Include("gamedata/zzz_union_weapons.lua")

-- Keep stock assembly costs. A new line starts slightly slower and earns
-- back its speed on repeat orders. Only a factory can receive the bonus.
for _, key in ipairs({"lab", "vp", "ap", "sy", "alab", "avp", "aap", "asy", "shltx"}) do
    local factory = roster[key]
    factory.customparams.union_line = 1
    factory.workertime = math.floor(factory.workertime * 0.94 + 0.5)
end

VFS.Include("gamedata/zzz_union_factories.lua")(roster)

-- Combined storage for Tier Start. Charge for both stores and leave the
-- cheaper energy-only version available for the Quick Start opening.
local function combine(storage, battery)
    storage.energystorage = battery.energystorage
    for _, field in ipairs({"metalcost", "energycost", "buildtime"}) do
        storage[field] = storage[field] + battery[field]
    end
end
combine(roster.mstor, roster.estor)
combine(roster.uwms, roster.uwes)

-- The stock shield includes a legacy zero-upkeep field Recoil rejects.
local shield = roster.gate.weapondefs.repulsor.shield
if shield then shield.energyupkeep = nil end

local vacuum = roster.roomba
vacuum.metalcost, vacuum.energycost, vacuum.buildtime = 60, 1100, 1900
vacuum.speed, vacuum.health, vacuum.sightdistance = 114, 165, 310
vacuum.category, vacuum.corpse, vacuum.featuredefs = nil, nil, nil
vacuum.customparams.armordef = "crawlingbombs"
roster.fridge.health = 6100
roster.blender.health = 16000
roster.atlas.customparams.unitgroup = "util"

-- The exported models have centered midpoints. Disable inherited stock
-- piece collision volumes so direct hits can land at track height.
local dimensions = {
    roomba = "16 8 16", toaster = "30 24 36", spin = "30 28 36",
    fridge = "45 35 50", fryer = "40 22 40", dishwasher = "40 38 78",
    blender = "75 100 75",
}
-- The fan and collectors retain the original animated COB pieces.
-- Energy conversion requires a binary MMStatus callback.
local buildings = {
    rad = "doorbell.lua", geo = "heatpump.lua",
    win = true, solar = true, advsol = true, fus = true, afus = true,
    mex = "mill.lua", moho = "mill.lua",
    mstor = "store.lua", estor = "store.lua", drag = "store.lua",
    makr = "converter.cob", mmkr = "converter.cob",
    fmkr = "converter.cob", uwmmm = "converter.cob",
    tide = "water.lua", uwms = "water.lua", uwes = "water.lua",
    uwfus = "water.lua", uwmme = "water.lua",
    nanotc = "water.lua", nanotcplat = "water.lua",
}
local scales = {
    mmkr = "60 55 60", tide = "37 26 39", fmkr = "40 26 40",
    uwms = "60 38 60", uwes = "60 23 60", uwfus = "84 40 56",
    uwmme = "58 42 58", uwmmm = "72 38 58",
    nanotc = "31 32 31", nanotcplat = "31 50 31",
}
-- The transport, strategic weapons and heavy walkers keep their COB
-- interfaces for cargo, stockpiling and trajectory selection.
local scripts = {
    builder = {"ck", "ack", "rectr", "cv", "acv", "ca", "aca", "cs", "acsub"},
    bot = {"pw", "rock", "ham", "jeth", "war", "fast", "zeus", "fido", "snipe", "aak", "spid"},
    truck = {"fav", "art", "janus", "sam", "pincer", "croc", "mart", "merl", "york", "seer"},
    air = {"peep", "fig", "thund", "kam", "pnix", "lance", "hawk", "awac"},
    fleet = {"decade", "pt", "pship", "sub", "subk", "crus", "aas", "bats", "mship"},
    signal = {"arad", "jamt", "frad", "ason"},
}
for script, keys in pairs(scripts) do
    for _, key in ipairs(keys) do
        local def = roster[key]
        def.script = "zzz_union_" .. script .. ".lua"
        def.usepiececollisionvolumes = nil
        if script == "bot" or script == "truck" then def.collisionvolumeoffsets = "0 0 0" end
    end
end
local units = {}
for name, def in pairs(roster) do
    local id = "zzz_union_" .. name
    def.buildoptions = plans[name]
    def.customparams.techlevel = def.customparams.techlevel or 1
    if def.sounds then
        def.sounds.select, def.sounds.ok = nil, nil
    end
    def.objectname = id .. ".s3o"
    def.buildpic = id .. ".png"
    def.customparams.model_author = "Within Reason"
    def.customparams.normaltex = nil
    fire(def, name)
    if dimensions[name] or buildings[name] then
        def.collisionvolumeoffsets = "0 0 0"
        def.usepiececollisionvolumes = nil
        if buildings[name] then
            def.customparams.usebuildinggrounddecal = false
            if buildings[name] ~= true then def.script = "zzz_union_" .. buildings[name] end
            if scales[name] then def.collisionvolumescales = scales[name] end
            def.collisionvolumetype = def.collisionvolumetype or "CylY"
        else
            def.collisionvolumetype = name == "roomba" and "CylY" or "Box"
            def.collisionvolumescales = dimensions[name]
            arm(def, name)
        end
    end
    units[id] = def
end
return units
