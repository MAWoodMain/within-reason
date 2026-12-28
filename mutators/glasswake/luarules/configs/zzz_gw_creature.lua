-- Shared defaults for mode-only creatures. Each call receives fresh weapon
-- tables so BAR's unitdefs_post can safely rewrite costs and damage.
return function(spec, attack, targets)
    local id = "zzz_gw_" .. spec.species
    local unit = {
        name = spec.name, description = spec.description,
        buildpic = id .. ".png", objectname = id .. ".s3o", script = id .. ".lua",
        metalcost = spec.cost, energycost = spec.cost * 10, buildtime = spec.cost * 15,
        capturable = false, reclaimable = false, transportbyenemy = false,
        canmove = true, canattack = true, canfight = true, canpatrol = true,
        movestate = 1, nochasecategory = "VTOL",
        health = spec.health, mass = spec.health * 0.6,
        footprintx = spec.footprint, footprintz = spec.footprint,
        collisionvolumetype = "Ell", collisionvolumescales = spec.volume,
        sightdistance = math.max(520, attack.range + 70),
        sonardistance = attack.waterweapon and attack.range + 40 or 0,
        speed = spec.speed, turnrate = spec.turnrate,
        turninplace = true, turninplaceanglelimit = 120,
        maxacc = spec.acceleration, maxdec = spec.acceleration * 1.5,
        maxslope = 60, movementclass = spec.movement,
        customparams = {
            model_author = "Within Reason", unitgroup = "weapon",
            glasswake = spec.species,
        },
        sfxtypes = {
            explosiongenerators = {
                "custom:zzz_gw_fracture",
                "custom:zzz_gw_glint",
            },
        },
        weapondefs = { resonance = attack },
        weapons = {
            { def = "RESONANCE", onlytargetcategory = targets, fastautoretargeting = true },
        },
    }
    -- Front ranks should never stop the rest of the shoal from firing.
    attack.turret = true
    attack.tolerance = 10000
    attack.noselfdamage = true
    attack.avoidfriendly = false
    attack.collidefriendly = false
    attack.avoidfeature = false
    attack.cratermult = 0
    attack.impulsefactor = 0
    attack.soundhitwet = "sizzle"
    return unit
end
