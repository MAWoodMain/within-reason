-- Spend only unallocated credits. Leave lane, formation and timing choices intact.
local scout, tank, shield, artillery = 1, 2, 3, 4
local opening = {tank, tank, tank, artillery, scout}
local order = {tank, artillery, shield, tank, scout, scout}

return function(C, player, round)
    local counts = player.groups[1].counts
    local before
    repeat
        before = player.budget
        for _, kind in ipairs(round == 1 and opening or order) do
            local unit = C.units[kind]
            if unit.unlock <= round and player.budget >= unit.cost then
                counts[kind] = counts[kind] + 1
                player.budget = player.budget - unit.cost
            end
        end
    until before == player.budget
end
