-- Shared chassis defaults. Each roster gets an independent set of definitions.
local wrecks = VFS.Include("gamedata/zzz_votive_wrecks.lua")
local defs = {}

local function infantry(name, tier, group, unit)
    local id = "zzz_votive_" .. name
    local size = tier == 1 and 2 or 3
    unit.objectname = id .. ".s3o"
    unit.buildpic = id .. ".png"
    unit.script = "zzz_votive_infantry.lua"
    unit.customparams = { techlevel = tier, unitgroup = group, model_author = "The Order of the Last Toll" }
    unit.footprintx, unit.footprintz = size, size
    unit.movementclass = "BOT" .. size
    unit.collisionvolumetype, unit.collisionvolumeoffsets = "Box", "0 0 0"
    unit.canmove, unit.canpatrol, unit.upright = true, true, true
    unit.turninplace, unit.turninplaceanglelimit = true, 90
    unit.maxslope, unit.maxwaterdepth = 20, unit.maxwaterdepth or 12
    unit.maxacc, unit.maxdec = tier == 1 and 0.32 or 0.14, 0.6
    unit.explodeas = tier == 1 and "smallExplosionGeneric" or "mediumExplosionGeneric"
    unit.selfdestructas = unit.explodeas .. "Selfd"
    unit.sounds = { canceldestruct = "cancel2", underattack = "warning1" }
    -- Ruined suits leave standard BAR wreckage and scrap for reclaiming or resurrection.
    wrecks.attach(unit)
    defs[id] = unit
    return unit
end

local function arm(unit, weapon, target)
    weapon.turret, weapon.noselfdamage, weapon.cratermult = true, true, 0
    unit.nochasecategory = target == "VTOL" and "NOTAIR" or "VTOL"
    unit.weapondefs = { main = weapon }
    unit.weapons = {{ def = "MAIN", onlytargetcategory = target, fastautoretargeting = true }}
end

return { defs = defs, infantry = infantry, arm = arm }
