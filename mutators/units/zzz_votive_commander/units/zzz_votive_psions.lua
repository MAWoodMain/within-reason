local suits = VFS.Include("gamedata/zzz_votive_suits.lua")

-- A short, single-target paralysis pulse. Large targets require several
-- Hushers to overcome their health threshold, and still take no HP damage.
local husher = suits.infantry("husher", 1, "emp", {
    metalcost = 115, energycost = 1740, buildtime = 2400, health = 435,
    speed = 63, turnrate = 1490, sightdistance = 345, sightemitheight = 18,
    collisionvolumescales = "14 20 11",
})
suits.arm(husher, {
    name = "Stillness", weapontype = "BeamLaser", range = 245, reloadtime = 4.2,
    paralyzer = true, paralyzetime = 2, beamtime = 0.1, weaponvelocity = 800,
    thickness = 1.8, corethickness = 0.25, rgbcolor = "0.74 0.32 1",
    areaofeffect = 8, impactonly = true, impulsefactor = 0, tolerance = 6000,
    soundstart = "zzz_votive_stillness", soundtrigger = true, explosiongenerator = "custom:laserhit-emp",
    damage = { default = 950, vtol = 0, subs = 0 },
}, "EMPABLE")

local augur = suits.infantry("augur", 2, "weapon", {
    metalcost = 475, energycost = 8450, buildtime = 10700, health = 1170,
    speed = 46, turnrate = 1120, sightdistance = 475, sightemitheight = 29,
    collisionvolumescales = "24 40 16",
})
suits.arm(augur, {
    name = "Foretelling", weapontype = "LightningCannon", range = 580, reloadtime = 2.6,
    areaofeffect = 8, impactonly = true, impulsefactor = 0, energypershot = 75,
    intensity = 24, thickness = 2.2, duration = 5, rgbcolor = "1 0.12 0.87",
    weaponvelocity = 900, soundstart = "zzz_votive_arc", soundhit = "xplomed3",
    explosiongenerator = "custom:genericshellexplosion-medium-lightning2",
    damage = { default = 310, vtol = 0, subs = 0 },
}, "SURFACE")

-- Use a fresh copy of the Pall's stock shield so BAR's plasma interception
-- settings apply to both, but the mobile field has its own smaller limits.
local mantle = suits.infantry("mantle", 2, "util", {
    metalcost = 930, energycost = 17800, buildtime = 20900, health = 2250,
    speed = 41, turnrate = 780, sightdistance = 375, sightemitheight = 29,
    collisionvolumescales = "32 38 22",
    activatewhenbuilt = true, onoffable = true, canattack = false,
    category = "NOWEAPON", exemptcategory = "WEAPON", noautofire = true,
})
local gate = VFS.Include("units/armbuildings/landutil/armgate.lua").armgate
mantle.weapondefs, mantle.weapons = gate.weapondefs, gate.weapons
local field = mantle.weapondefs.repulsor.shield
field.energyupkeep = nil
field.radius, field.power, field.startingpower = 205, 1850, 825
field.powerregen, field.powerregenenergy = 55, 230
-- BAR's shield graphics and area damage checks read these separately.
mantle.customparams.shield_radius = field.radius
mantle.customparams.shield_power = field.power
mantle.customparams.shield_emit_height = 15
mantle.customparams.shield_color_mult = gate.customparams.shield_color_mult

return suits.defs
