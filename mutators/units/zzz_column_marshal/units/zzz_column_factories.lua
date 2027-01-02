local wrecks = VFS.Include("gamedata/zzz_column_wrecks.lua")
local defs = {}

local function factory(name, tier, domain, size, height, health, metal, energy, time, rate, roster)
    local id = "zzz_column_" .. name
    local sea = domain == "sea"
    local air = domain == "air"
    -- Keep a clear launch lane in front of the pad. Boat bows can extend
    -- behind the pad, so the rear half of a slipway is also navigable.
    local rows = {}
    for z = 1, size do
        rows[z] = string.rep((air or (not sea and z < size / 3)) and "o" or "e", size)
    end
    local cp = {
        model_author = "Dust Column", techlevel = tier,
        unitgroup = tier == 1 and "builder" or ("buildert" .. tier),
        quickstart_discountable = tier == 1 and true or nil,
    }
    local span = size * 16 - 6
    defs[id] = {
        objectname = id .. ".s3o", buildpic = id .. ".png", script = "zzz_column_factory.lua",
        builder = true, canmove = true, canpatrol = true, canrepeat = true, canstop = true,
        footprintx = size, footprintz = size, yardmap = table.concat(rows, " "),
        maxslope = 15, minwaterdepth = sea and 30 or nil, maxwaterdepth = not sea and 0 or nil,
        floater = sea, waterline = sea and 1 or nil, levelground = not sea,
        health = health, metalcost = metal, energycost = energy, buildtime = time,
        workertime = rate, terraformspeed = rate * 5, energystorage = tier * 100,
        metalstorage = tier * 100, sightdistance = 320, customparams = cp,
        collisionvolumetype = "Box", collisionvolumeoffsets = "0 " .. (-height / 4) .. " 0",
        collisionvolumescales = span .. " " .. (height / 2) .. " " .. span,
        explodeas = "largeBuildingexplosiongeneric",
        selfdestructas = "largeBuildingExplosionGenericSelfd",
        buildoptions = roster,
        sounds = { select = {"labsel1"}, underattack = "warning1" },
    }
    wrecks.attach(defs[id], { sea = sea })
end

factory("barracks", 1, "land", 6, 40, 2900, 500, 950, 5000, 150, {
    "zzz_column_worker", "zzz_dust_rebel", "zzz_dust_rpg_trooper",
    "zzz_dust_terrorist", "zzz_dust_angry_mob",
})
factory("motor_pool", 1, "land", 6, 45, 3200, 600, 1200, 5400, 150, {
    "zzz_column_worker", "zzz_dust_technical", "zzz_dust_scorpion",
    "zzz_dust_quad_cannon", "zzz_dust_toxin_tractor", "zzz_dust_bomb_truck",
    "zzz_column_support_salvager", "zzz_column_support_relay",
})
factory("arsenal", 2, "land", 9, 68, 4750, 2600, 14000, 27000, 600, {
    "zzz_column_engineer", "zzz_dust_sharpshooter", "zzz_dust_marauder",
    "zzz_dust_rocket_buggy", "zzz_dust_scud_launcher", "zzz_column_support_scrambler",
    "zzz_column_support_bridge",
})
factory("foundry", 3, "land", 12, 98, 15000, 7500, 52000, 60000, 1800, {
    "zzz_column_heavy_convoy", "zzz_column_heavy_siege", "zzz_column_heavy_bulwark",
})
factory("airstrip", 1, "air", 8, 54, 2100, 620, 1100, 5450, 150, {
    "zzz_column_air_rigger", "zzz_column_air_moth", "zzz_column_air_thorn",
    "zzz_column_air_shrike", "zzz_column_air_kettle", "zzz_column_air_lifter",
})
factory("aerodrome", 2, "air", 10, 72, 3900, 2700, 17000, 31000, 600, {
    "zzz_column_air_forge", "zzz_column_air_needle", "zzz_column_air_hornet",
    "zzz_column_air_gull", "zzz_column_air_squall", "zzz_column_air_lantern",
})
factory("wharf", 1, "sea", 8, 65, 4100, 490, 950, 5160, 165, {
    "zzz_column_sea_welder", "zzz_column_sea_skipjack", "zzz_column_sea_jackal",
    "zzz_column_sea_needle", "zzz_column_sea_kite", "zzz_column_sea_dredger",
})
factory("drydock", 2, "sea", 12, 90, 6000, 2600, 15000, 27000, 600, {
    "zzz_column_sea_salvager", "zzz_column_sea_stingray", "zzz_column_sea_tempest",
    "zzz_column_sea_monitor", "zzz_column_sea_flare", "zzz_column_sea_fortress",
})
return defs
