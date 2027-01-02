-- Preserve BAR's commander weapons and game-end semantics. VFS.Include
-- returns fresh tables so stock players and standalone Workers are untouched.
local plans = VFS.Include("gamedata/zzz_column_plans.lua")
local wrecks = VFS.Include("gamedata/zzz_column_wrecks.lua")
local defs = {
    zzz_column_marshal = {
        script = "zzz_column_marshal.lua",
        buildpic = "zzz_column_marshal.png",
        objectname = "zzz_column_marshal.s3o",
        collisionvolumetype = "Box",
        collisionvolumescales = "34 25 50",
        collisionvolumeoffsets = "0 -6 0",
        buildoptions = plans.marshal,
    },
    zzz_column_worker = { buildoptions = plans.worker },
    zzz_column_engineer = {
        buildoptions = plans.engineer,
        objectname = "zzz_column_engineer.s3o",
        collisionvolumescales = "15 30 20", collisionvolumeoffsets = "0 0 0", sightemitheight = 26,
        buildpic = "zzz_column_engineer.png",
        health = 650, workertime = 140, builddistance = 160,
        metalcost = 380, energycost = 4800, buildtime = 7200,
    },
}

local function inherit(id, source)
    local unit = VFS.Include("units/" .. source .. ".lua")[source]
    for field, value in pairs(defs[id]) do unit[field] = value end
    defs[id] = unit
    return unit.customparams
end

local commander = inherit("zzz_column_marshal", "armcom")
commander.normaltex = nil
commander.model_author = "Dust Column"
commander.techlevel = 1
commander.armordef = "commanders"
commander.canwearcosmetics = nil
commander.spawnpad_unit = nil
commander.wr_faction = "Dust Column"
inherit("zzz_column_worker", "zzz_dust_worker")
inherit("zzz_column_engineer", "zzz_dust_worker").techlevel = 2
wrecks.attach(defs.zzz_column_engineer)
return defs
