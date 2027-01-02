-- Derive the mechanics from the installed game to stay in sync with the
-- shield, stockpile and energy conversion gadgets on the host's BAR build.
local wrecks = VFS.Include("gamedata/zzz_column_wrecks.lua")
local defs = {}
local function structure(name, path, source, scriptName, size, tier)
    local id = "zzz_column_strat_" .. name
    local def = VFS.Include("units/armbuildings/" .. path .. "/" .. source .. ".lua")[source]
    def.objectname = id .. ".s3o"
    def.buildpic = id .. ".png"
    def.script = scriptName or def.script
    def.collisionvolumetype = "Box"
    def.collisionvolumescales = size
    def.collisionvolumeoffsets = "0 0 0"
    def.corpse, def.featuredefs = nil, nil
    if source ~= "armmakr" then wrecks.attach(def) end
    local cp = def.customparams
    cp.techlevel, cp.model_author = tier, "Dust Column"
    cp.normaltex, cp.subfolder = nil, nil
    cp.usebuildinggrounddecal, cp.buildinggrounddecaltype = nil, nil
    cp.buildinggrounddecalsizex, cp.buildinggrounddecalsizey = nil, nil
    cp.buildinggrounddecaldecayspeed = nil
    defs[id] = def
end

local converter = "zzz_column_strat_converter.cob"
structure("still", "landeconomy", "armmakr", converter, "43 33 43", 1)
-- The Still also serves as the starting converter on the seabed.
local still = defs.zzz_column_strat_still
still.category, still.maxwaterdepth = "CANBEUW", 10000
structure("bazaar", "landeconomy", "armmmkr", converter, "60 46 60", 2)
-- The hatch rig exposes the same pieces to the stock anti-nuke COB, including
-- SetStockpile's two status lamps. A Lua script cannot receive this COB call.
structure("umbrella", "landdefenceoffence", "armamd", nil, "59 61 59", 2)
structure("shield", "landutil", "armgate", "zzz_column_strat_shield.lua", "59 43 59", 2)
-- Recoil no longer recognizes the legacy nested upkeep field on armgate.
local shield = defs.zzz_column_strat_shield.weapondefs.repulsor.shield
if shield then shield.energyupkeep = nil end
return defs
