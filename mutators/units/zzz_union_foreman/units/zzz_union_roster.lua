local roster = VFS.Include("gamedata/zzz_union_chassis.lua")
local plans = VFS.Include("gamedata/zzz_union_plans.lua")
local arm = VFS.Include("gamedata/zzz_union_weapons.lua")

-- Keep stock assembly costs. A new line starts slightly slower and earns
-- back its speed on repeat orders. Only a factory can receive the bonus.
for _, key in ipairs({"lab", "vp", "ap", "sy", "alab", "avp", "aap", "asy", "shltx"}) do
    local factory = roster[key]
    factory.customparams.union_line = 1
    factory.workertime = math.floor(factory.workertime * 0.94 + 0.5)
end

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
local units = {}
for name, def in pairs(roster) do
    local id = "zzz_union_" .. name
    def.buildoptions = plans[name]
    def.customparams.techlevel = def.customparams.techlevel or 1
    if def.sounds then
        def.sounds.select, def.sounds.ok = nil, nil
    end
    if dimensions[name] then
        def.objectname = id .. ".s3o"
        def.buildpic = id .. ".png"
        def.collisionvolumetype = name == "roomba" and "CylY" or "Box"
        def.collisionvolumescales = dimensions[name]
        def.collisionvolumeoffsets = "0 0 0"
        def.usepiececollisionvolumes = nil
        def.customparams.model_author = "Within Reason"
        def.customparams.normaltex = nil
        arm(def, name)
    end
    units[id] = def
end
return units
