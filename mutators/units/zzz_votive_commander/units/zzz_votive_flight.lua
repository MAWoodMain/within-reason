local plans = VFS.Include("gamedata/zzz_votive_plans.lua")
local units = {}

local function flight(name, role, vtol, size, hitbox, cost, energy, time, hp, speed, altitude, sight)
    local id = "zzz_votive_" .. name
    local u = {
        objectname = id .. ".s3o", buildpic = id .. ".png", script = "zzz_votive_flight.lua",
        canfly = true, canmove = true, canpatrol = true, blocking = false, collide = false,
        footprintx = size, footprintz = size, maxslope = 10, maxwaterdepth = 0,
        collisionvolumetype = "Box", collisionvolumescales = hitbox, collisionvolumeoffsets = "0 0 0",
        explodeas = "smallExplosionGenericAir", selfdestructas = "mediumExplosionGenericSelfd",
        customparams = {techlevel = 1, armordef = "vtol", unitgroup = role, model_author = "The Order of the Last Toll"},
        sounds = {ok = {"vtolarmv"}, select = {"vtolarac"}, underattack = "warning1"},
        metalcost = cost, energycost = energy, buildtime = time, health = hp,
        speed = speed, cruisealtitude = altitude, sightdistance = sight,
    }
    if vtol then
        u.maxacc, u.maxdec, u.turnrate = 0.16, 0.38, 540
        u.turninplaceanglelimit = 360
    else
        u.usesmoothmesh, u.turnradius = true, 68
        u.maxacc, u.maxdec = 0.065, 0.05
        u.maxaileron, u.maxelevator, u.maxrudder = 0.014, 0.011, 0.006
        u.maxbank, u.maxpitch = 0.8, 0.62
        u.speedtofront, u.wingangle, u.wingdrag = 0.064, 0.063, 0.13
    end
    units[id] = u
    return u
end

local acolyte = flight("acolyte", "builder", true, 2, "21 13 20", 120, 2150, 5100, 215, 124, 75, 420)
acolyte.builder, acolyte.canassist, acolyte.canrepair, acolyte.canreclaim = true, true, true, true
acolyte.collide, acolyte.hoverattack, acolyte.maxacc, acolyte.turnrate = true, true, .1, 355
acolyte.workertime, acolyte.terraformspeed, acolyte.builddistance = 48, 240, 145
acolyte.buildoptions = plans.acolyte

local ark = flight("ark", "util", true, 3, "26 15 38", 98, 1700, 4240, 420, 178, 100, 430)
ark.loadingradius, ark.verticalspeed, ark.releaseheld = 280, 4, true
ark.transportcapacity, ark.transportmass, ark.transportsize = 1, 750, 3
ark.transportunloadmethod, ark.customparams.crashable = 0, 0

local mote = flight("mote", "util", false, 2, "16 9 23", 46, 1220, 2400, 84, 339, 168, 825)
mote.category, mote.radardistance, mote.maxacc = "LIGHTAIRSCOUT", 975, .19

local incense = flight("incense", "weapon", false, 3, "34 13 34", 148, 4300, 4920, 685, 225, 162, 465)
incense.nochasecategory = "VTOL"
incense.weapondefs = {
    censer = {
        name = "Censer demolition charge", weapontype = "AircraftBomb", gravityaffected = true,
        range = 1280, reloadtime = 6.6, burst = 4, burstrate = 0.23, areaofeffect = 135,
        edgeeffectiveness = 0.53, model = "airbomb.s3o", soundhit = "bombssml1", soundstart = "bombrel",
        explosiongenerator = "custom:genericshellexplosion-medium-bomb",
        noselfdamage = true, avoidfeature = false, collidefriendly = false, cratermult = 0, craterboost = 0,
        damage = {default = 128, subs = 18},
    },
}
incense.weapons = {{def = "CENSER", onlytargetcategory = "SURFACE"}}

local petrel = flight("petrel", "sub", false, 3, "26 14 36", 248, 9450, 15400, 890, 218, 105, 540)
petrel.sonardistance, petrel.nochasecategory = 650, "VTOL"
petrel.weapondefs = {
    plummet = {
        name = "Plummet torpedo", weapontype = "TorpedoLauncher", waterweapon = true,
        turret = false, tracks = true, burnblow = true, avoidfriendly = false,
        range = 430, reloadtime = 6.5, areaofeffect = 26, mygravity = 0.1,
        startvelocity = 38, turnrate = 20500, weaponacceleration = 42, weaponvelocity = 209,
        flighttime = 4, weapontimer = 6, tolerance = 2100,
        model = "cortorpedo.s3o", cegtag = "torpedotrail-small", soundstart = "bombrel",
        explosiongenerator = "custom:genericshellexplosion-large-uw",
        noselfdamage = true, avoidfeature = false, collidefriendly = false, cratermult = 0, craterboost = 0,
        customparams = {speceffect = "torpwaterpen", land_damage_mult = 0.15, tracking_turn_radius = 500},
        damage = {default = 510},
    },
}
petrel.weapons = {{def = "PLUMMET", onlytargetcategory = "NOTHOVER", badtargetcategory = "NOTSHIP"}}

return units
