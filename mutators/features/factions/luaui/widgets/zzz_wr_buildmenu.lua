-- BAR's classic menu reads one shared array, with unknown units sorted by ID.
-- Use the running game's order so changes to stock priorities are picked up.
function widget:GetInfo()
    return { name = "Within Reason faction build order", layer = 1, enabled = true }
end

local previous
local function apply(menu)
    local order = menu.getOrder()
    local position, rank = {}, {}
    for index, id in ipairs(order) do position[id] = index end
    for _, file in ipairs(VFS.DirList("gamedata/", "zzz_*_buildmenu.lua", VFS.ZIP)) do
        for name, counterpart in pairs(VFS.Include(file, nil, VFS.ZIP)) do
            local custom, stock = UnitDefNames[name], UnitDefNames[counterpart]
            if name:sub(1, 4) == "zzz_" and custom and stock then
                rank[custom.id] = position[stock.id]
            end
        end
    end

    -- Only exchange mapped building slots. Leave every other button in place.
    local slots, buildings = {}, {}
    for index, id in ipairs(order) do
        if rank[id] then
            slots[#slots + 1] = index
            buildings[#buildings + 1] = id
        end
    end
    table.sort(buildings, function(a, b)
        if rank[a] == rank[b] then return a < b end
        return rank[a] < rank[b]
    end)
    for i, index in ipairs(slots) do order[index] = buildings[i] end
    -- Invalidate cached buttons if the menu was already drawn during a switch.
    if menu.getShowPrice and menu.setShowPrice then menu.setShowPrice(menu.getShowPrice()) end
end

-- Players can switch menus or reload LuaUI during a game.
function widget:Update()
    local menu = WG.buildmenu
    if previous == menu then return end
    previous = menu
    if menu and menu.getOrder and menu.getDynamicIconsize then apply(menu) end
end

widget.Initialize = widget.Update
