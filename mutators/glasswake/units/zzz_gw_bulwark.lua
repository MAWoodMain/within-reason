local creature = VFS.Include("luarules/configs/zzz_gw_creature.lua")
local bulwark = creature({
    species = "bulwark", name = "Bulwark",
    description = "Armored crab that shields nearby attackers. Focus fire to break its shell.",
    cost = 280, health = 1600, speed = 54, turnrate = 860, acceleration = 0.18,
    footprint = 3, volume = "36 19 32", movement = "RAPTORALLTERRAINBIGHOVER",
}, {
    name = "Tidal lance", weapontype = "BeamLaser",
    range = 270, reloadtime = 1.2, damage = { default = 102 },
    waterweapon = true, firesubmersed = true, impactonly = true,
    areaofeffect = 16, beamtime = 0.23, weaponvelocity = 900,
    thickness = 3.5, corethickness = 0.4, laserflaresize = 7,
    rgbcolor = "0.17 0.93 0.86", rgbcolor2 = "1 0.8 0.33",
    explosiongenerator = "custom:zzz_gw_glint", soundstart = "lasrfir3",
}, "NOTAIR")

-- The shield gadget needs these custom parameters in addition to WeaponDef.
local shell = {
    radius = 105, power = 450, startingpower = 450, powerregen = 25, powerregenenergy = 0,
    intercepttype = 1, armortype = "shields", exterior = true, smart = true,
    repulser = false, visiblerepulse = true, alpha = 0.14,
    goodcolor = { 0.1, 0.87, 0.84, 0.14 }, badcolor = { 1, 0.42, 0.1, 0.2 },
}
bulwark.activatewhenbuilt = true
bulwark.customparams.shield_power = shell.power
bulwark.customparams.shield_radius = shell.radius
bulwark.weapondefs.shell = { name = "Reef veil", weapontype = "Shield", shield = shell }
bulwark.weapons[2] = { def = "SHELL" }
return { zzz_gw_bulwark = bulwark }
