-- BAR converts stock blueprints by their three-letter prefix. Extra sides
-- share a prefix, so match their classic menu roles on commander changes.
function widget:GetInfo()
    return {name = "Within Reason faction build queue", layer = 2, enabled = true}
end

local team, previous, substitution
local equivalents = {}

local function role(id)
    if equivalents[id] then return equivalents[id] end
    if not substitution then
        substitution = require("luaui/Include/blueprint_substitution/logic")
    end
    return substitution.getEquivalentUnitDefID(id, substitution.SIDES.ARMADA)
end

local function convert(menu, commander)
    local allowed, targets = {}, {}
    for _, id in ipairs(commander.buildOptions) do
        allowed[id] = true
        targets[role(id)] = id
    end
    local function translate(id)
        return allowed[id] and id or targets[role(id)]
    end

    local quick = WG.quickStart
    local auto = quick and quick.getAutoGenerateSuggestions()
    local queue = {}
    for _, item in ipairs(menu.getBuildQueue()) do
        if not (auto and item.quickStartGenerated) then
            local id = translate(item[1])
            if id then
                item[1] = id
                queue[#queue + 1] = item
            end
        end
    end
    menu.setBuildQueue(queue)
    local selected = menu.getPreGameDefID()
    if selected then menu.setPreGamestartDefID(translate(selected)) end
    menu.forceRefresh()
    -- BAR normally regenerates only when the player moves the start point.
    -- Recalculate the reserve and generated buildings for the new commander.
    if auto then quick.setAutoGenerateSuggestions(true) end
end

function widget:Initialize()
    if Spring.GetSpectatingState() or Spring.GetGameFrame() > 0 then
        widgetHandler:RemoveWidget()
        return
    end
    team = Spring.GetMyTeamID()
    previous = Spring.GetTeamRulesParam(team, "startUnit")
    for _, file in ipairs(VFS.DirList("gamedata/", "zzz_*_buildmenu.lua", VFS.ZIP)) do
        for name, counterpart in pairs(VFS.Include(file, nil, VFS.ZIP)) do
            local custom, stock = UnitDefNames[name], UnitDefNames[counterpart]
            if custom and stock then equivalents[custom.id] = stock.id end
        end
    end
end

function widget:Update()
    if Spring.GetGameFrame() > 0 then widgetHandler:RemoveWidget() return end
    local menu = WG["pregame-build"]
    local current = Spring.GetTeamRulesParam(team, "startUnit")
    if not menu or not current or current == previous then return end
    local before, after = UnitDefs[previous], UnitDefs[current]
    previous = current
    if after and (after.customParams.wr_faction or (before and before.customParams.wr_faction)) then
        convert(menu, after)
    end
end
