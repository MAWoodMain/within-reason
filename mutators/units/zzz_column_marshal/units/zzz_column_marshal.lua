-- Take fresh definitions from the installed game. Never change the stock
-- constructors or the standalone Dust Worker used by other factions.
local defs = {
    zzz_column_marshal = {
        "armmex", "armsolar", "armwin", "armmstor", "armestor", "armmakr",
        "zzz_column_barracks", "zzz_column_motor_pool", "armrad", "armdrag",
        "zzz_dust_stinger_site", "armllt", "armtide", "armuwms", "armuwes",
        "armtl", "armsy",
    },
    zzz_column_worker = {
        "armmex", "armsolar", "armwin", "armmstor", "armestor", "armmakr",
        "armadvsol", "armgeo", "zzz_column_barracks", "zzz_column_motor_pool",
        "zzz_column_arsenal", "armnanotc", "armrad", "armdrag", "armllt",
        "zzz_dust_stinger_site", "armhlt", "armjamt", "armguard", "armjuno",
    },
    zzz_column_barracks = {
        "zzz_column_worker", "zzz_dust_rebel", "zzz_dust_rpg_trooper",
        "zzz_dust_terrorist", "zzz_dust_angry_mob",
    },
    zzz_column_motor_pool = {
        "zzz_column_worker", "zzz_dust_technical", "zzz_dust_scorpion",
        "zzz_dust_quad_cannon", "zzz_dust_toxin_tractor", "zzz_dust_bomb_truck",
    },
    zzz_column_arsenal = {
        "zzz_column_engineer", "zzz_dust_sharpshooter", "zzz_dust_marauder",
        "zzz_dust_rocket_buggy", "zzz_dust_scud_launcher",
    },
    zzz_column_engineer = {
        "armmoho", "armfus", "armafus", "armmmkr", "armarad", "armflak",
        "armamd", "armgate", "armnanotc", "zzz_dust_scud_storm",
        "zzz_column_barracks", "zzz_column_motor_pool", "zzz_column_arsenal",
    },
}

local function derive(id, folder, source)
    local unit = VFS.Include("units/" .. folder .. source .. ".lua")[source]
    unit.buildoptions = defs[id]
    defs[id] = unit
    return unit
end

local marshal = derive("zzz_column_marshal", "", "armcom")
marshal.buildpic = "zzz_dust_marauder.png"
marshal.customparams.armordef = "commanders"
marshal.customparams.canwearcosmetics = nil
marshal.customparams.spawnpad_unit = nil
marshal.customparams.wr_faction = "Dust Column"
derive("zzz_column_worker", "", "zzz_dust_worker")
local engineer = derive("zzz_column_engineer", "", "zzz_dust_worker")
engineer.health, engineer.workertime, engineer.builddistance = 650, 140, 160
engineer.metalcost, engineer.energycost, engineer.buildtime = 380, 4800, 7200
engineer.customparams.techlevel = 2
local factories = "armbuildings/landfactories/"
derive("zzz_column_barracks", factories, "armlab")
derive("zzz_column_motor_pool", factories, "armvp")
derive("zzz_column_arsenal", factories, "armavp")
return defs
