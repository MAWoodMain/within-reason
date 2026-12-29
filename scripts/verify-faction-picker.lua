-- Exercise the packaged widget in headless Recoil. Capture text in place of
-- GPU draws. The selected row still sends a real pregame message to the host.
return function(first, second, paged)
    first, second = first or "Dust Column", second or "Fixture"
    paged = paged or UnitDefNames.zzz_fixture_commander
    local labels = {}
    local function noop() end
    local api = setmetatable({
        GetViewGeometry = function() return 1920, 1080 end,
        GetMouseState = function() return -1, -1 end,
        IsGUIHidden = function() return false end,
        GetConfigFloat = function() return 1 end,
    }, {__index = Spring})
    local menu = {}
    local env = {
        Spring = api, UnitDefs = UnitDefs, widget = menu, WG = {},
        gl = {
            Color = noop, Rect = noop, Texture = noop, TexRect = noop,
            GetTextWidth = function(text) return #text / 2 end,
            Text = function(text, x, y, size) labels[text] = {x, y, size} end,
        },
        math = math, tonumber = tonumber, ipairs = ipairs,
    }
    VFS.Include("luaui/widgets/gui_factionpicker.lua", env)
    menu:Initialize()
    local function drawPage()
        labels = {}
        env.widget:DrawScreen()
        for caption, pos in pairs(labels) do
            if caption:find("Factions", 1, true) then return pos[1], pos[2], caption end
        end
    end
    -- The Union can be on a later page with all registered factions enabled.
    -- Each client checks the label it will actually click.
    local name = Spring.GetLocalTeamID() == 0 and first or second
    local seen = {}
    local hx, hy, page = drawPage()
    while not labels[name] do
        assert(page and not seen[page], "missing picker label " .. name)
        seen[page] = true
        assert(menu:MousePress(hx + 16, hy, 1), "missed next page")
        hx, hy, page = drawPage()
    end
    local x, y, size = unpack(labels[name])
    assert(size >= 14, "undersized picker label " .. name)
    assert(menu:MousePress(x, y, 1), "missed " .. name)
    Spring.Echo("WR_FACTIONS clicked " .. name)

    -- Exercise forward and backward paging even in smaller lobbies.
    api.GetTeamRulesParam = function(_, key)
        if key == "startUnit" then return UnitDefNames.armcom.id end
        if key == "validStartUnits" then
            local stock = UnitDefNames.armcom.id
            return string.rep(stock .. "|", 6) .. paged.id
        end
    end
    env.widget = {}
    VFS.Include("luaui/widgets/gui_factionpicker.lua", env)
    env.widget:Initialize()
    hx, hy = drawPage()
    assert(hx, "missing page control")
    assert(not labels[paged.customParams.wr_faction], "last entry on first page")
    env.widget:MousePress(hx + 16, hy, 1)
    drawPage()
    assert(labels[paged.customParams.wr_faction], "missing second page")
    env.widget:MousePress(hx - 16, hy, 1)
    drawPage()
    assert(not labels[paged.customParams.wr_faction], "failed to return to first page")
    Spring.Echo("WR_FACTIONS picker pagination passed")
end
