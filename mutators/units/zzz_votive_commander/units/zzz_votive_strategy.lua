-- Keep stock strategic weapon definitions in step with the installed game's
-- stockpile, interception, long-range artillery and shield rules.
local wrecks = VFS.Include("gamedata/zzz_votive_wrecks.lua")
local defs = {}
local function site(name, source, volume, scriptName)
    local id = "zzz_votive_" .. name
    local path = source == "armgate" and "landutil" or "landdefenceoffence"
    local def = VFS.Include("units/armbuildings/" .. path .. "/" .. source .. ".lua")[source]
    def.objectname, def.buildpic = id .. ".s3o", id .. ".png"
    def.script = scriptName or def.script
    def.usepiececollisionvolumes = nil
    def.collisionvolumetype, def.collisionvolumescales = "CylY", volume
    def.collisionvolumeoffsets = "0 0 0"
    def.corpse, def.featuredefs = nil, nil
    wrecks.attach(def)
    local cp = def.customparams
    cp.model_author = "The Order of the Last Toll"
    cp.normaltex, cp.subfolder = nil, nil
    cp.usebuildinggrounddecal, cp.buildinggrounddecaltype = nil, nil
    cp.buildinggrounddecalsizex, cp.buildinggrounddecalsizey = nil, nil
    cp.buildinggrounddecaldecayspeed = nil
    defs[id] = def
    return def
end

-- Both silo meshes expose hinges and status lights for their stock COBs.
-- The interceptor uses BAR's SetStockpile callback to indicate readiness.
site("aegis", "armamd", "59 58 59")
site("relic", "armsilo", "98 72 98")
local matins = site("matins", "armbrtha", "56 58 56", "zzz_votive_matins.lua")
for _, weapon in pairs(matins.weapondefs) do
    if weapon.weapontype == "Cannon" then weapon.soundstart = "zzz_votive_peal" end
end
local pall = site("pall", "armgate", "57 63 57", "zzz_votive_strategy.lua")
-- Recoil no longer accepts the legacy upkeep key inside the shield table.
local shield = pall.weapondefs.repulsor.shield
if shield then shield.energyupkeep = nil end
return defs
