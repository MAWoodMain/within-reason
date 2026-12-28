-- Aerie production. Fixed-wing aircraft make attack runs while the two
-- lift-fan chassis carry independent ventral mounts.
local plans = VFS.Include("gamedata/zzz_votive_plans.lua")
local defs = {}

local function airframe(name, role, hover, hitbox, metal, energy, time, hp, speed, altitude, sight)
    local id = "zzz_votive_" .. name
    local unit = {
        objectname = id .. ".s3o", buildpic = id .. ".png", script = "zzz_votive_wing.lua",
        metalcost = metal, energycost = energy, buildtime = time, health = hp,
        canfly = true, canmove = true, canpatrol = true, blocking = false, collide = hover,
        footprintx = 3, footprintz = 3, maxslope = 10, maxwaterdepth = 0,
        collisionvolumetype = "Box", collisionvolumescales = hitbox, collisionvolumeoffsets = "0 0 0",
        speed = speed, cruisealtitude = altitude, sightdistance = sight,
        explodeas = "mediumExplosionGeneric", selfdestructas = "mediumExplosionGenericSelfd",
        customparams = {techlevel = 2, armordef = "vtol", unitgroup = role, model_author = "The Order of the Last Toll"},
        sounds = {ok = {"vtolarmv"}, select = {"vtolarac"}, underattack = "warning1"},
    }
    if hover then
        unit.hoverattack, unit.turninplaceanglelimit, unit.turnrate = true, 360, 680
        unit.maxacc, unit.maxdec = 0.14, 0.38
    else
        unit.usesmoothmesh, unit.turnradius = true, 76
        unit.maxacc, unit.maxdec = 0.09, 0.05
        unit.maxaileron, unit.maxelevator, unit.maxrudder = 0.014, 0.011, 0.006
        unit.maxbank, unit.maxpitch = 0.8, 0.62
        unit.speedtofront, unit.wingangle, unit.wingdrag = 0.064, 0.063, 0.13
    end
    defs[id] = unit
    return unit
end

local function weapon(unit, target, payload)
    unit.nochasecategory = target == "VTOL" and "NOTAIR" or "VTOL"
    payload.cratermult, payload.craterboost, payload.noselfdamage = 0, 0, true
    payload.avoidfeature, payload.collidefriendly = false, false
    unit.weapondefs = {payload = payload}
    unit.weapons = {{def = "PAYLOAD", onlytargetcategory = target}}
end

local archon = airframe("archon", "builder", true, "37 13 34", 376, 11900, 21900, 365, 158, 86, 445)
archon.builder, archon.canassist, archon.canrepair, archon.canreclaim = true, true, true, true
archon.workertime, archon.terraformspeed, archon.builddistance = 126, 630, 160
archon.turnrate, archon.maxacc, archon.buildoptions = 360, 0.095, plans.archon

local oracle = airframe("oracle", "util", false, "42 13 39", 280, 9500, 14900, 780, 224, 195, 990)
oracle.radardistance, oracle.airsightdistance = 2450, 1300
oracle.activatewhenbuilt = true

local seraph = airframe("seraph", "aa", false, "26 9 37", 155, 6000, 13000, 315, 378, 159, 470)
seraph.airsightdistance, seraph.maxacc = 1170, 0.24
seraph.customparams.fighter, seraph.customparams.attacksafetydistance = 1, 310
weapon(seraph, "VTOL", {
    name = "Catena intercept missiles", weapontype = "MissileLauncher", canattackground = false,
    range = 780, reloadtime = 1.15, edgeeffectiveness = 0.56, avoidfriendly = false, areaofeffect = 110,
    model = "cormissilefighter.s3o", cegtag = "missiletrailfighter", soundstart = "Rocklit3",
    explosiongenerator = "custom:genericshellexplosion-tiny-air",
    tracks = true, turnrate = 35000, startvelocity = 585, flighttime = 1.5,
    burnblow = true, tolerance = 12000, weaponacceleration = 450, weaponvelocity = 1100,
    damage = {default = 12, commanders = 4, vtol = 375},
})

local eclipse = airframe("eclipse", "weapon", false, "46 10 32", 310, 14900, 26200, 1090, 249, 210, 485)
eclipse.stealth = true
weapon(eclipse, "SURFACE", {
    name = "Burial charges", weapontype = "AircraftBomb", gravityaffected = true,
    range = 1280, reloadtime = 8, burst = 3, burstrate = 0.18, areaofeffect = 175,
    edgeeffectiveness = 0.67, model = "airbombt2.s3o", soundhit = "bombsmed2", soundstart = "bombrel",
    explosiongenerator = "custom:genericshellexplosion-large-bomb",
    damage = {default = 410, subs = 60},
})

local judgement = airframe("judgement", "weapon", true, "42 16 33", 470, 9140, 22200, 2150, 136, 105, 580)
weapon(judgement, "SURFACE", {
    name = "Edict beam array", weapontype = "BeamLaser", turret = true,
    range = 450, reloadtime = 0.65, beamtime = 0.18, areaofeffect = 16,
    weaponvelocity = 1050, tolerance = 7000, thickness = 2.5, rgbcolor = "0.2 0.9 1",
    explosiongenerator = "custom:laserhit-medium-blue", soundstart = "lasrhvy2",
    damage = {default = 96, subs = 0},
})

local herald = airframe("herald", "weapon", false, "36 13 42", 350, 12000, 21300, 1195, 235, 129, 630)
weapon(herald, "SURFACE", {
    name = "Dispatch strike missiles", weapontype = "MissileLauncher",
    range = 595, reloadtime = 5.4, burst = 4, burstrate = 0.12, areaofeffect = 68,
    model = "cormissilefighter.s3o", cegtag = "missiletrailfighter", soundstart = "Rocklit3",
    explosiongenerator = "custom:genericshellexplosion-medium",
    startvelocity = 270, weaponacceleration = 280, weaponvelocity = 610, flighttime = 2.2,
    tolerance = 11000, tracks = true, turnrate = 9300,
    damage = {default = 142, subs = 0},
})
return defs
