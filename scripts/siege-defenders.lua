-- Synced benchmark for Armada on Full Metal Plate. The plan is relative to
-- each commander's start, defending east. Only load in the test archive.
-- Pool 80% of surviving local build power (travel/idle allowance), paying
-- stock unit costs progressively. Completed units fight normally. This omits
-- pathfinding for builders, vulnerable nanoframes, reclaim and manual repairs.
local standard, fortified, bases = {}, {}, {}
local order = standard
local function add(name, x, z)
    order[#order + 1] = { name = name, x = x, z = z }
end

-- This map has uniform metal and constant strong wind.
for i = -3, 3 do
    add("armwin", -192, i * 96)
    add("armmex", -288, i * 96)
end
add("armlab", 0, -288)
add("armck", 0, -144)
add("armnanotc", 192, -96)
for i = -3, 3 do add("armwin", -384, i * 96) end
add("armalab", 0, 288)
add("armack", 0, 144)
add("armnanotc", 192, 96)
add("armmoho", -96, 0)
add("armmoho", -96, 96)
add("armfus", -544, 0)
add("armarad", 96, 0)
add("armnanotc", 192, 0)
for i = -2, 2 do
    add("armmoho", -480, i * 96 + (i < 0 and -144 or 144))
    add("armpb", 512, i * 288)
    if i % 2 == 0 then add("armflak", 320, i * 192) end
end
add("armamb", 416, 0)
add("armfus", -672, 192)
add("armanni", 416, 288)
add("armanni", 416, -288)
add("armfus", -672, -192)
for i = -1, 1 do
    add("armnanotc", 192, i * 96 + (i < 0 and -192 or 192))
    add("armmoho", -96, i * 96 - 192)
end
add("armshltx", 160, 640)
for _, sign in ipairs({ -1, 1 }) do
    add("armflak", 320, sign * 192)
    add("armamb", 416, sign * 576)
    add("armfus", -672, sign * 384)
    add("armanni", 416, sign * 432)
    add("armnanotc", 288, sign * 288)
end
add("armtarg", 96, 96)
add("armgate", 320, 96)
add("armgate", 320, -96)

-- An alternative for experienced groups. Invest the starting bank in more
-- build power and a perimeter before saving up for experimental units.
order = fortified
for i = -4, 4 do
    add("armwin", -192, i * 96)
    add("armmex", -288, i * 96)
    add("armwin", -384, i * 96)
end
add("armlab", 0, -288)
add("armck", 0, -144)
add("armnanotc", 192, 0)
add("armalab", 0, 288)
add("armack", 0, 144)
add("armfus", -544, 0)
for i = -2, 2 do
    add("armnanotc", 96, i * 96)
    add("armmoho", -480, i * 96 + (i < 0 and -144 or 144))
end
add("armfus", -544, -480)
add("armarad", 0, -480)
for i = -5, 5 do
    add("armbeamer", 736, i * 128)
    add("armbeamer", -736, i * 128)
    add("armbeamer", i * 128, 736)
    add("armbeamer", i * 128, -736)
end
for _, sign in ipairs({ -1, 1 }) do
    add("armflak", 320, sign * 384)
    add("armflak", -384, sign * 480)
    add("armfus", -288, sign * 544)
    for i = -2, 2 do
        add("armpb", 608, i * 288 + sign * 64)
        add("armmoho", -112, i * 96 + sign * 288)
        add("armnanotc", 192, i * 96 + sign * 288)
    end
end
for _, sign in ipairs({ -1, 1 }) do
    add("armamb", 512, sign * 192)
    add("armamb", 512, sign * 384)
    add("armamb", 512, sign * 576)
    add("armanni", 416, sign * 144)
    add("armanni", 416, sign * 432)
    add("armfus", -160, sign * 608)
    add("armgate", 320, sign * 192)
    add("armbrtha", 0, sign * 576)
end
add("armtarg", 0, 480)
add("armshltx", 352, 0)

local reinforcements = { "armraz", "armvang", "armthor", "armbanth" }

local function selectProject(base, team)
    -- Earlier slots restore tech and economy first after casualties.
    local power = 0
    local function addPower(unit)
        local def = UnitDefs[Spring.GetUnitDefID(unit)]
        if not def.isFactory then power = power + def.buildSpeed end
    end
    addPower(base.commander)
    if base.advanced then
        for _, id in ipairs(Spring.GetTeamUnitsByDefs(team, UnitDefNames.armrespawn.id)) do
            addPower(id)
        end
    end
    local nextSlot
    for index, slot in ipairs(base.order) do
        local id = base.units[index]
        if id and Spring.GetUnitTeam(id) == team then
            addPower(id)
        elseif not nextSlot then
            nextSlot = index
        end
    end
    local slot = base.order[nextSlot]
    local name = slot and slot.name or reinforcements[base.produced % #reinforcements + 1]
    -- The standard opening abandons an unfinished project to replace losses.
    -- Experienced teams resume it after restoring the perimeter.
    if not base.advanced and nextSlot ~= base.slot then base.progress = {} end
    base.slot = nextSlot
    if name == "armck" or name == "armack" or not slot then
        local factory = name == "armck" and "armlab" or name == "armack" and "armalab" or "armshltx"
        power = power + UnitDefNames[factory].buildSpeed
    end
    return slot, UnitDefNames[name], power * 0.8
end

return function(frame, team, advanced)
    if frame <= 0 or frame % Game.gameSpeed ~= 0 then return end
    local base = bases[team]
    if not base then
        local commander = Spring.GetTeamUnitsByDefs(team, UnitDefNames.armcom.id)[1]
        if not commander then return end
        local x, _, z = Spring.GetUnitPosition(commander)
        base = { commander = commander, x = x, z = z, units = {}, progress = {}, produced = 0,
            advanced = advanced, order = advanced and fortified or standard }
        bases[team] = base
    end
    if Spring.GetUnitTeam(base.commander) ~= team then return end
    local slot, def, power = selectProject(base, team)
    local metal = Spring.GetTeamResources(team, "metal")
    local energy = Spring.GetTeamResources(team, "energy")
    local project = base.slot or 0  -- zero represents the gantry queue
    local progress = base.progress[project] or 0
    local fraction = math.min(1 - progress, power / def.buildTime,
        metal / def.metalCost, energy / def.energyCost)
    if fraction <= 0 then return end
    Spring.UseTeamResource(team, "metal", fraction * def.metalCost)
    Spring.UseTeamResource(team, "energy", fraction * def.energyCost)
    base.progress[project] = progress + fraction
    if base.progress[project] < 1 then return end

    local x = base.x + (slot and slot.x or (base.advanced and 512 or 384))
    local z = base.z + (slot and slot.z or (base.advanced and 0 or 704))
    local id = assert(Spring.CreateUnit(def.name, x, Spring.GetGroundHeight(x, z), z, 1, team),
        "Siege defender placement failed: " .. def.name)
    if slot then
        base.units[base.slot] = id
    else
        local destination = base.z + ((base.produced % 9) - 4) * 160
        Spring.GiveOrderToUnit(id, CMD.FIGHT, {base.x + 720, 0, destination}, {})
        base.produced = base.produced + 1
    end
    base.progress[project] = nil
end
