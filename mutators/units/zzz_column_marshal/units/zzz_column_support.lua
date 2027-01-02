-- Vehicles assigned to the Motor Pool and Arsenal by the Dust Column tech tree.
local wrecks = VFS.Include("gamedata/zzz_column_wrecks.lua")
local support = {}
local function vehicle(role, tier, group, cost, energy, time, hp, speed, turn, vision, hitbox, offset)
    local id = "zzz_column_support_" .. role
    local def = {
        objectname = id .. ".s3o", buildpic = id .. ".png", script = "zzz_column_support_vehicle.lua",
        footprintx = 3, footprintz = 3, movementclass = "TANK3", maxwaterdepth = 10,
        collisionvolumetype = "Box", collisionvolumescales = hitbox,
        collisionvolumeoffsets = offset,
        metalcost = cost, energycost = energy, buildtime = time, health = hp,
        canmove = true, canpatrol = true, canattack = false, movestate = 0,
        speed = speed, turnrate = turn, turninplace = true, turninplaceanglelimit = 90,
        maxacc = tier == 1 and 0.092 or 0.05, maxdec = 0.18, maxslope = 16,
        sightdistance = vision, seismicsignature = 0,
        explodeas = "smallExplosionGeneric", selfdestructas = "smallExplosionGenericSelfd",
        customparams = {model_author = "Dust Column", unitgroup = group, techlevel = tier},
    }
    wrecks.attach(def)
    support[id] = def
    return def
end

local salvager = vehicle("salvager", 1, "builder", 115, 1300, 2730, 440, 81, 640, 390, "24 20 38", "0 -5 0")
salvager.builder, salvager.canrepair, salvager.canreclaim = true, true, true
salvager.canassist, salvager.canrestore = false, false
salvager.builddistance, salvager.workertime = 123, 160

local relay = vehicle("relay", 1, "util", 96, 1480, 3450, 295, 90, 730, 495, "22 23 30", "0 -6 0")
relay.radardistance, relay.activatewhenbuilt = 1280, true
relay.customparams.juno_kill = true

local scrambler = vehicle("scrambler", 2, "util", 145, 2250, 6300, 680, 49, 460, 345, "28 25 34", "0 -5 0")
scrambler.radardistancejam, scrambler.energyupkeep = 440, 76
scrambler.onoffable, scrambler.activatewhenbuilt = true, true
scrambler.customparams.juno_kill, scrambler.customparams.off_on_stun = true, true
scrambler.customparams.deactivate_time = 8

local bridge = vehicle("bridge", 2, "buildert2", 210, 3430, 7600, 1440, 47, 345, 360, "30 21 39", "0 -4 2")
bridge.movementclass, bridge.maxwaterdepth = "ATANK3", 255
bridge.featuredefs.dead.blocking = false
bridge.builder, bridge.canrepair, bridge.canreclaim, bridge.canassist = true, true, true, true
bridge.workertime, bridge.builddistance, bridge.terraformspeed = 105, 142, 525
bridge.buildoptions = VFS.Include("gamedata/zzz_column_plans.lua").air1

return support
