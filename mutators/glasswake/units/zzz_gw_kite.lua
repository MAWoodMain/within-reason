local creature = VFS.Include("luarules/configs/zzz_gw_creature.lua")
local kite = creature({
    species = "kite", name = "Kite",
    description = "Flying ray that strikes behind the front line. Deploy anti-air.",
    cost = 110, health = 390, speed = 174, turnrate = 960, acceleration = 0.32,
    footprint = 2, volume = "42 11 34",
}, {
    name = "Shard scatter", weapontype = "LaserCannon",
    range = 320, reloadtime = 1.2, damage = { default = 20 },
    burst = 3, burstrate = 0.1, areaofeffect = 16,
    weaponvelocity = 890, thickness = 2.2, duration = 0.055,
    rgbcolor = "1 0.63 0.2", rgbcolor2 = "1 0.94 0.64",
    explosiongenerator = "custom:zzz_gw_glint",
    soundstart = "lasrfir1", soundstartvolume = 0.7,
}, "NOTSUB")
kite.canfly = true
kite.blocking = false
kite.hoverattack = true
kite.cruisealtitude = 105
return { zzz_gw_kite = kite }
