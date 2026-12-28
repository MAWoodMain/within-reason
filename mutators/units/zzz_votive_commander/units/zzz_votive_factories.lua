local plans = VFS.Include("gamedata/zzz_votive_plans.lua")
local factories = {}

local function factory(name, size, height, health, metal, energy, time, rate)
    local id = "zzz_votive_" .. name
    local sea = name == "dock"
    local tier = name == "forge" and 2 or 1
    -- The ship channel is open through the stern. Land units walk out
    -- towards +Z, while aircraft ascend over a solid landing platform.
    local lane = "o" .. string.rep("e", size - 2) .. "o"
    local rows = {}
    for z = 1, size do
        local solid = name == "spire" or (not sea and z < size / 3)
        rows[z] = solid and string.rep("o", size) or lane
    end
    local span = size * 16 - 6
    factories[id] = {
        objectname = id .. ".s3o", buildpic = id .. ".png", script = "zzz_votive_factory.lua",
        builder = true, canmove = true, canpatrol = true, canrepeat = true, canstop = true,
        buildoptions = plans[name], workertime = rate, terraformspeed = rate * 5,
        footprintx = size, footprintz = size, yardmap = table.concat(rows, " "),
        maxslope = 15, levelground = not sea, floater = sea, waterline = sea and 1 or nil,
        minwaterdepth = sea and 30 or nil, maxwaterdepth = not sea and 0 or nil,
        health = health, metalcost = metal, energycost = energy, buildtime = time,
        energystorage = tier * 100, metalstorage = tier * 100, sightdistance = 320,
        collisionvolumetype = "Box", collisionvolumeoffsets = "0 " .. (-height / 4) .. " 0",
        collisionvolumescales = span .. " " .. (height / 2) .. " " .. span,
        explodeas = "largeBuildingExplosionGeneric",
        selfdestructas = "largeBuildingExplosionGenericSelfd",
        customparams = {
            model_author = "The Order of the Last Toll", techlevel = tier,
            unitgroup = tier == 1 and "builder" or "buildert2",
        },
        sounds = { select = {"labsel1"}, underattack = "warning1" },
    }
end

factory("chapel", 6, 56, 2900, 500, 950, 5000, 150)
factory("forge", 9, 84, 4800, 2350, 13000, 24000, 600)
factory("dock", 8, 56, 3700, 500, 950, 5200, 165)
factory("spire", 8, 76, 2200, 620, 1100, 5500, 150)

return factories
