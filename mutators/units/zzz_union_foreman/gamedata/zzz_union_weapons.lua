-- Each chassis is a fresh UnitDef. Keep the Foreman's disintegrator and
-- underwater laser, and the Dishwasher's stock anti-submarine depth charges.
local function primary(unit, weapon)
    weapon.noselfdamage, weapon.turret, weapon.cratermult = true, true, 0
    unit.weapondefs = { main = weapon }
    unit.weapons = {{ def = "MAIN", onlytargetcategory = "SURFACE", fastautoretargeting = true }}
    unit.nochasecategory = "VTOL"
end

local function burner(air)
    return {
        name = air and "Superheated convection jets" or "Overloaded heating coils",
        weapontype = "Flame", firestarter = 100, flamegfxtime = 1,
        burst = 12, burstrate = 0.06667, reloadtime = 1,
        range = air and 325 or 213, weaponvelocity = air and 470 or 310,
        weapontimer = 1, tolerance = 3500, sprayangle = air and 465 or 175,
        areaofeffect = air and 60 or 42, edgeeffectiveness = 0.15,
        avoidfeature = false, impulsefactor = 0, sizegrowth = 0.8,
        cegtag = "burnflame-anim", explosiongenerator = "custom:burnblack",
        colormap = "1 0.95 0.6 0.035  1 0.52 0.18 0.032  0.45 0.19 0.1 0.024  0 0 0 0.01",
        soundhitwet = "sizzle", soundtrigger = true,
        soundstart = air and "zzz_union_fryer_fire" or "zzz_union_toaster_fire",
        damage = { default = air and 13 or 8, subs = 0, vtol = 0 },
    }
end

return function(unit, name)
    unit.script = "zzz_union_turret.lua"
    if name == "foreman" then
        for _, weapon in pairs(unit.weapondefs) do
            if weapon.weapontype == "BeamLaser" and not weapon.waterweapon then
                weapon.soundstart = "zzz_union_foreman_fire"
                weapon.rgbcolor = "1 0.46 0.09"
            end
        end
    elseif name == "roomba" then
        unit.script = "zzz_union_roomba.lua"
        unit.canattack, unit.kamikaze, unit.kamikazeuselos = true, true, true
        unit.kamikazedistance, unit.selfdestructcountdown = 41, 0
        unit.customparams.instantselfd = true
        unit.weapons = {}
        -- Losing one to screening fire only bursts the dust bag. Save the
        -- full charge for contact or a manual self-destruct.
        unit.explodeas, unit.selfdestructas = "tinyexplosiongeneric", "detonation"
        unit.weapondefs = {
            detonation = {
                name = "Overcharged battery pack", weapontype = "Cannon",
                areaofeffect = 154, edgeeffectiveness = 0.43, impulsefactor = 0,
                cratermult = 0, range = 154, weaponvelocity = 250, reloadtime = 1,
                soundhit = "zzz_union_roomba_fire",
                explosiongenerator = "custom:genericunitexplosion-medium-dirty",
                damage = { default = 880, commanders = 220, vtol = 0, subs = 0 },
            },
        }
    elseif name == "toaster" or name == "fryer" then
        primary(unit, burner(name == "fryer"))
    elseif name == "spin" then
        primary(unit, {
            name = "Centrifugal rotary cannon", weapontype = "Cannon",
            range = 350, burst = 6, burstrate = 0.1, reloadtime = 1,
            gravityaffected = true, weaponvelocity = 510, sprayangle = 215,
            areaofeffect = 24, edgeeffectiveness = 0.23, impulsefactor = 0.06,
            explosiongenerator = "custom:plasmahit-small",
            soundstart = "zzz_union_spin_fire", soundtrigger = true,
            damage = { default = 14, vtol = 0, subs = 0 },
        })
    elseif name == "fridge" then
        primary(unit, {
            name = "Flash-freeze coolant bolt", weapontype = "LaserCannon",
            range = 460, reloadtime = 1.1, weaponvelocity = 630,
            areaofeffect = 76, edgeeffectiveness = 0.5, impulsefactor = 0.09,
            thickness = 4, duration = 0.11, intensity = 1, rgbcolor = "0.16 0.83 1",
            explosiongenerator = "custom:laserhit-medium-blue", soundstart = "zzz_union_fridge_fire",
            damage = { default = 300, vtol = 0, subs = 0 },
        })
    elseif name == "dishwasher" then
        local spray = unit.weapondefs.plasma
        spray.name, spray.soundstart = "Twin pressure washers", "zzz_union_dishwasher_fire"
        spray.burst, spray.burstrate, spray.soundtrigger = 2, 0.2, true
        spray.damage.default, spray.damage.vtol = 118, 28
    elseif name == "blender" then
        unit.script = "zzz_union_blender.lua"
        unit.strafetoattack = false
        primary(unit, {
            name = "Industrial macerator", weapontype = "Melee", impactonly = true,
            range = 95, reloadtime = 0.3, weaponvelocity = 10000, tolerance = 32767,
            avoidfriendly = false, avoidfeature = false, impulsefactor = 0,
            explosiongenerator = "custom:plasmahit-medium", soundstart = "zzz_union_blender_fire",
            damage = { default = 450, commanders = 225, vtol = 0, subs = 0 },
        })
    end
    return unit
end
