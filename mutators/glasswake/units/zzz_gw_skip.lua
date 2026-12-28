local creature = VFS.Include("luarules/configs/zzz_gw_creature.lua")
local skip = creature({
    species = "skip", name = "Skip",
    description = "Fast swarmer with a short piercing bite. Use splash damage.",
    cost = 32, health = 180, speed = 113, turnrate = 1850, acceleration = 0.42,
    footprint = 2, volume = "17 10 24", movement = "RAPTORALLTERRAINHOVER",
}, {
    name = "Glassbite", weapontype = "BeamLaser",
    range = 95, reloadtime = 0.6, damage = { default = 25 },
    waterweapon = true, firesubmersed = true, impactonly = true,
    areaofeffect = 10, beamtime = 0.08, weaponvelocity = 1000,
    thickness = 1.8, corethickness = 0.5, laserflaresize = 3,
    rgbcolor = "1 0.64 0.21", rgbcolor2 = "1 0.91 0.55",
    explosiongenerator = "custom:zzz_gw_glint",
    soundstart = "sizzle", soundstartvolume = 0.45,
}, "NOTAIR")
return { zzz_gw_skip = skip }
