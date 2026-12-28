local creature = VFS.Include("luarules/configs/zzz_gw_creature.lua")
local crown = creature({
    species = "crown", name = "Crown",
    description = "Swarm leader. Immune to paralysis. Destroy the Crown to win.",
    cost = 6000, health = 36000, speed = 44, turnrate = 560, acceleration = 0.1,
    footprint = 4, volume = "80 70 78", movement = "RAPTORQUEENHOVER",
}, {
    name = "Cathedral volley", weapontype = "Cannon",
    range = 640, reloadtime = 3, damage = { default = 330 },
    waterweapon = true, firesubmersed = true,
    burst = 5, burstrate = 0.23, areaofeffect = 86, edgeeffectiveness = 0.5,
    weaponvelocity = 620, sprayangle = 750, size = 8,
    rgbcolor = "1 0.48 0.12", rgbcolor2 = "1 0.89 0.41",
    explosiongenerator = "custom:zzz_gw_chime", soundstart = "cannhvy1", soundhit = "xplosml2",
}, "NOTAIR")
crown.customparams.paralyzemultiplier = 0
return { zzz_gw_crown = crown }
