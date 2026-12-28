local creature = VFS.Include("luarules/configs/zzz_gw_creature.lua")
local bell = creature({
    species = "bell", name = "Bell",
    description = "Lobs amber shells over defenses. Flank it with fast raiders.",
    cost = 245, health = 680, speed = 55, turnrate = 970, acceleration = 0.23,
    footprint = 3, volume = "31 33 33", movement = "RAPTORALLTERRAINBIGHOVER",
}, {
    name = "Amber mortar", weapontype = "Cannon",
    range = 820, reloadtime = 4, damage = { default = 320 },
    areaofeffect = 104, edgeeffectiveness = 0.35, accuracy = 180,
    hightrajectory = 1, weaponvelocity = 410, size = 6,
    rgbcolor = "1 0.6 0.09", rgbcolor2 = "1 0.9 0.44",
    explosiongenerator = "custom:zzz_gw_chime", soundstart = "cannon1", soundhit = "xplosml2",
}, "SURFACE")
return { zzz_gw_bell = bell }
