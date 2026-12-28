-- Exercise the packaged widget in headless Recoil. Capture text in place of
-- GPU draws. The selected row still sends a real pregame message to the host.
return function()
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
            Text = function(text, x, y) labels[text] = {x, y} end,
        },
        math = math, tonumber = tonumber, ipairs = ipairs,
    }
    VFS.Include("luaui/widgets/gui_factionpicker.lua", env)
    menu:Initialize()
    menu:DrawScreen()
    for _, name in ipairs({"Dust Column", "Fixture"}) do
        assert(labels[name], "missing picker label " .. name)
    end
    local team = Spring.GetLocalTeamID()
    local name = team == 0 and "Dust Column" or "Fixture"
    local x, y = unpack(labels[name])
    assert(menu:MousePress(x, y, 1), "missed " .. name)
    Spring.Echo("WR_FACTIONS clicked " .. name)

    -- Exercise paging with seven entries without registering a third faction.
    local function drawPage()
        labels = {}
        env.widget:DrawScreen()
        for caption, pos in pairs(labels) do
            if caption:find("Factions", 1, true) then return pos[1], pos[2] end
        end
        error("missing page control")
    end
    api.GetTeamRulesParam = function(_, key)
        if key == "startUnit" then return UnitDefNames.armcom.id end
        if key == "validStartUnits" then
            local stock = UnitDefNames.armcom.id
            return string.rep(stock .. "|", 6) .. UnitDefNames.zzz_fixture_commander.id
        end
    end
    env.widget = {}
    VFS.Include("luaui/widgets/gui_factionpicker.lua", env)
    env.widget:Initialize()
    local hx, hy = drawPage()
    assert(not labels.Fixture, "last entry on first page")
    env.widget:MousePress(hx + 16, hy, 1)
    drawPage()
    assert(labels.Fixture, "missing second page")
    env.widget:MousePress(hx - 16, hy, 1)
    drawPage()
    assert(not labels.Fixture, "failed to return to first page")
    Spring.Echo("WR_FACTIONS picker pagination passed")
end
