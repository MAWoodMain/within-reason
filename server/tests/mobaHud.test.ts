import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

const hud = `
  local root = "mutators/moba-rift/"
  VFS = { Include = function(file) return dofile(root .. file) end }
  local cfg = VFS.Include("luarules/configs/moba_champions_and_items.lua")
  local w, h, mx, my, frame = 1280, 720, 0, 0, 0
  local hidden, spectator, writing, active = false, false, false, nil
  local labels, messages, rules = {}, {}, {}
  local function noop() end
  local function team() return 1 end
  UnitDefs = { {customParams = {iscommander = "1"}} }
  UnitDefNames = {zzz_moba_ward = {id = 2}}
  for i, id in ipairs(cfg.classOrder) do UnitDefNames["zzz_moba_com_" .. id] = { id = i + 2 } end
  CMD = { MANUALFIRE = 105 }
  Spring = {
    GetGameFrame = function() return frame end,
    GetTimer = function() return frame / 30 end,
    DiffTimers = function(a, b) return a - b end,
    GetViewGeometry = function() return w, h end,
    GetTeamRulesParam = function(_, k) return rules[k] end,
    GetGameRulesParam = noop, GetMouseState = function() return mx, my end,
    GetModOptions = function() return { moba_mode = "1" } end,
    GetSpectatingState = function() return spectator end,
    IsGUIHidden = function() return hidden end, IsUserWriting = function() return writing end,
    GetMyTeamID = team, GetLocalTeamID = team, GetUnitTeam = team,
    GetTeamResources = function() return 1000, 1200 end,
    GetTeamUnits = function() return {43} end, GetUnitDefID = function() return 1 end,
    GetUnitHealth = function() return 1800, 2000 end, GetUnitIsDead = noop,
    ValidUnitID = function(id) return id == 43 end,
    GetActiveCommand = function() return nil, active end,
    SetActiveCommand = function(cmd)
      if cmd == "manualfire" then active = 105
      elseif cmd == "buildunit_zzz_moba_ward" then active = -UnitDefNames.zzz_moba_ward.id end
    end,
    SendLuaRulesMsg = function(msg) messages[#messages + 1] = msg end,
  }
  GL = {}
  local minimapX, minimapSize, checkChat
  local icons, texture = {}, nil
  local function inside(x, y)
    if checkChat then assert(x > w * 0.255, "scoreboard overlaps MOBA chat") end
    if minimapX and y < minimapSize then
      assert(x < minimapX or x > minimapX + minimapSize, "overlap with minimap")
    end
    assert(x >= 0 and x <= w and y >= 0 and y <= h,
      ("offscreen at %.1f %.1f in %dx%d"):format(x, y, w, h))
  end
  gl = {
    Color = noop, LineWidth = noop, Texture = function(name) texture = name return true end,
    TexRect = function(x1, y1, x2, y2, u1, v1, u2, v2)
      inside(x1, y1)
      inside(x2, y2)
      if texture == "luaui/images/moba/items.png" then
        assert(0 <= u1 and u1 < u2 and u2 <= 1 and 0 <= v2 and v2 < v1 and v1 <= 1)
        -- Map the sample center into the atlas's 4x4 grid.
        local column, row = math.floor(2 * (u1 + u2)), math.floor(2 * (v1 + v2))
        icons[#icons + 1] = { x = (x1 + x2) / 2, y = (y1 + y2) / 2, cell = 1 + row * 4 + column }
      end
    end,
    BeginEnd = function(_, fn, ...) fn(...) end,
    Vertex = inside, Rect = function(a,b,c,d) inside(a,b) inside(c,d) end,
    GetTextWidth = function(s) return #s * 0.55 end,
    Text = function(label, x, y)
      inside(x, y)
      labels[label] = {x, y}
    end,
  }
  local function init()
    widget, WG, rules, messages = {}, {}, {}, {}
    frame, active, mx, my = 0, nil, 0, 0
    dofile(root .. "luaui/widgets/gui_moba_actionbar.lua")
    widget:Initialize()
  end
  local function draw()
    labels, icons = {}, {}
    if widget.Update then widget:Update(0.1) end
    widget:DrawScreen()
  end
  local function hover(label)
    local p = assert(labels[label], "missing " .. label)
    mx, my = p[1], p[2]
    assert(widget:IsAbove(mx, my), label .. " outside HUD hitbox")
    draw()
  end
  local function click(button)
    assert(widget:MousePress(mx, my, button or 1))
  end
  local function openShop()
    local bar = widget
    widget = {}
    dofile(root .. "luaui/widgets/gui_moba_shop.lua")
    widget:Initialize()
    assert(bar:KeyPress(string.byte("p"), {}, false) and WG.MobaShop.isOpen())
  end
`;

it('keeps every champion selectable at small, tall, wide and full HD viewport sizes', () => {
  runLuaFixture(hud + `
    assert(#cfg.classOrder == 7)
    for _, size in ipairs({{800,600}, {1024,768}, {1280,720}, {1920,1080}, {2560,1080}}) do
      for _, id in ipairs(cfg.classOrder) do
        init()
        w, h = size[1], size[2]
        widget:ViewResize()
        draw()
        local name = cfg.classes[id].name
        hover(name)
        local ab = cfg.classes[id].abilities
        assert(labels[ab.q.name] and labels[ab.w.name], "incorrect preview for " .. name)
        click()
        assert(#messages == 0, "sent before match started")
        frame = 1
        widget:GameStart()
        draw()
        draw()
        assert(#messages == 1 and messages[1] == "moba_pick_class:" .. id, "wrong pick for " .. name)
        rules.moba_class = id
        draw()
        assert(not widget:IsAbove(mx, my), "picker still blocks map after selection")
        widget:Shutdown()
      end
    end
  `);
});

it('maps ability tiles, tooltips and keys to the selected class and gates manual fire by level', () => {
  runLuaFixture(hud + `
    init()
    frame = 900
    for _, id in ipairs(cfg.classOrder) do
      rules.moba_class = id
      draw()
      for _, key in ipairs({"Q", "W"}) do
        local ability = cfg.classes[id].abilities[key:lower()]
        hover(key)
        assert(labels[ability.name], "wrong tooltip for " .. ability.name)
        messages = {}
        click()
        assert(widget:KeyPress(key:lower():byte(), {}, false))
        local expected = "moba_cast_" .. key:lower()
        assert(#messages == 2 and messages[1] == expected and messages[2] == expected)
      end
    end
    hover("E")
    click()
    assert(active == -UnitDefNames.zzz_moba_ward.id)
    active = nil
    hover("B")
    click()
    assert(messages[#messages] == "moba_cast_recall")
    hover("R")
    click()
    assert(not active, "premature manual fire")
    rules.moba_com_level = cfg.dgunUnlockLevel
    draw()
    assert(widget:KeyPress(string.byte("r"), {}, false))
    assert(active == CMD.MANUALFIRE)
    rules.moba_cd_q_frame, rules.moba_cd_w_frame = frame + 180, frame + 270
    draw()
    assert(labels["6s"] and labels["9s"], "cooldowns not synchronized")
    frame = frame + 270
    draw()
    assert(not labels["6s"] and not labels["9s"])
  `);
});

it('prevents hidden, spectator or chat input from casting abilities', () => {
  runLuaFixture(hud + `
    init()
    frame, rules.moba_class = 30, "marshal"
    draw()
    hover("Q")
    hidden = true
    widget:MousePress(mx, my, 1)
    widget:KeyPress(113, {}, false)
    hidden, writing = false, true
    widget:KeyPress(113, {}, false)
    writing, spectator = false, true
    draw()
    widget:MousePress(mx, my, 1)
    widget:KeyPress(113, {}, false)
    assert(#messages == 0)
  `);
});

it('leaves room for MOBA chat and a corner minimap in 4:3 layouts', () => {
  runLuaFixture(hud + `
    Spring.GetMiniMapGeometry = function() return minimapX, 0, minimapSize, minimapSize, false, false end
    for _, size in ipairs({{800,600}, {1024,768}}) do
      w, h = size[1], size[2]
      minimapSize = h * 0.32
      for _, x in ipairs({0, w - minimapSize}) do
        minimapX = x
        init()
        draw()
        hover("Marshal")
        frame, rules.moba_class = 1800, "marshal"
        rules.moba_items = "boots_swift,infinity_core,rapid_coil,titan_plate,field_kit,vector_jets"
        draw()
        for i = 1, 6 do
          mx, my = icons[i].x, icons[i].y
          draw()
        end
        widget:Shutdown()
      end
      checkChat, widget = true, {}
      dofile(root .. "luaui/widgets/gui_moba_hud.lua")
      widget:Initialize()
      draw()
      assert(next(labels))
      checkChat = false
    end
  `);
});

it('shows the last second of active buffs and objective timers, and floors spendable mana', () => {
  runLuaFixture(hud + `
    local cost = cfg.classes.marshal.abilities.q.manaCost
    Spring.GetTeamResources = function() return cost - 0.25, 1200 end
    init()
    frame, rules.moba_class = 42000, "marshal"
    draw()
    hover("Q")
    assert(labels["Insufficient Mana"])
    local game = {
      moba_blue_kills = 42, moba_red_kills = 56, moba_wave_number = 47,
      moba_next_drake_frame = frame + 1, moba_next_baron_frame = frame + 1,
      moba_blue_baron_until = frame + 1, moba_next_drake_element = "ocean",
    }
    Spring.GetGameRulesParam = function(k) return game[k] end
    rules.moba_buff_red_until, rules.moba_buff_blue_until, rules.moba_buff_baron_until = frame + 31, frame + 1, frame + 1
    rules.moba_com_level, rules.moba_kills, rules.moba_deaths, rules.moba_assists, rules.moba_cs = 10, 15, 14, 23, 187
    widget = {}
    dofile(root .. "luaui/widgets/gui_moba_hud.lua")
    widget:Initialize()
    draw()
    assert(labels["15 / 14 / 23"] and labels["187 CS"] and labels["LV 10 MAX"])
    assert(labels[(cost - 1) .. " / 1200"])
    assert(labels["23:20"] and labels["OCN  0:01"] and labels["BRN  0:01"])
    assert(labels["RED 0:02"] and labels["BLU 0:01"] and labels["BRN 0:01"] and labels["BARON 0:01"])
    frame = frame + 1
    draw()
    assert(labels["RED 0:01"] and not labels["BLU 0:01"] and not labels["BRN 0:01"])
  `);
});

it('allows trading during respawn without advertising available casts or mistaking a reused unit ID for the champion', () => {
  runLuaFixture(hud + `
    local def = 1
    Spring.GetUnitDefID = function() return def end
    init()
    frame, rules.moba_class = 2400, "reaper"
    draw()
    def, rules.moba_respawn_frame, rules.moba_in_fountain = 2, frame + 301, 1
    hover("Q")
    assert(labels["RESPAWN IN 11s"] and labels["Respawning in 11s"] and not labels.FOUNTAIN)
    click()
    assert(widget:KeyPress(string.byte("b"), {}, false) and #messages == 0)
    openShop()
    rules.moba_in_fountain = 0
    draw()
    assert(labels["Respawning in 11s"] and not labels["At fountain"])
    hover(cfg.items.boots_swift.name)
    click()
    assert(messages[1] == "moba_shop_buy:boots_swift")
    frame, rules.moba_in_fountain = rules.moba_respawn_frame, 1
    draw()
    assert(labels["At fountain"])
  `);
});

it('lets spectators browse with the shop hotkey but keeps combat and purchases disabled', () => {
  runLuaFixture(hud + `
    init()
    spectator, frame, rules.moba_class, rules.moba_in_fountain = true, 900, "marshal", 1
    draw()
    hover("W")
    assert(labels.Spectating and not widget:KeyPress(string.byte("w"), {}, false))
    openShop()
    draw()
    hover(cfg.items.boots_swift.name)
    click()
    assert(#messages == 0 and labels.SPECTATOR)
  `);
});

it('reopens the picker after an unconfirmed selection without granting abilities locally', () => {
  runLuaFixture(hud + `
    init()
    frame = 60
    draw()
    hover("Reaper")
    click()
    draw()
    assert(not labels.Reaper)
    widget:KeyPress(113, {}, false)
    assert(#messages == 1 and messages[1] == "moba_pick_class:reaper")
    frame = frame + 120
    draw()
    hover("Tempest")
    click()
    assert(#messages == 2 and messages[2] == "moba_pick_class:tempest")
  `);
});

it('gives the open shop exclusive mouse input and requires the full item price', () => {
  runLuaFixture(hud + `
    init()
    frame, rules.moba_in_fountain = 120, 1
    draw()
    hover("Marshal")
    local bar, boots = widget, cfg.items.boots_swift
    local gold = boots.cost - 0.25
    Spring.GetTeamResources = function() return gold, 1200 end
    openShop()
    assert(not bar:IsAbove(mx, my) and not bar:MousePress(mx, my, 1), "stale picker hitbox")
    draw()
    hover(boots.name)
    click()
    assert(#messages == 0 and labels["NEED 1g"], "rounded up fractional gold")
    gold = boots.cost
    widget:DrawScreen()
    hidden = true
    assert(not widget:IsAbove(mx, my) and not widget:MousePress(mx, my, 1))
    hidden = false
    click()
    assert(#messages == 1 and messages[1] == "moba_shop_buy:boots_swift")
    assert(widget:KeyPress(27, {}, false) and not WG.MobaShop.isOpen())
  `);
});

it('draws a distinct shop icon and routes every visible purchase at each viewport size', () => {
  runLuaFixture(hud + `
    assert(#cfg.itemOrder == 16)
    Spring.GetTeamResources = function() return 10000, 1200 end
    init()
    frame, rules.moba_in_fountain, rules.moba_class = 120, 1, "marshal"
    local bar = widget
    openShop()
    for _, size in ipairs({{800,600}, {1024,768}, {1280,720}, {1920,1080}, {2560,1080}}) do
      w, h = size[1], size[2]
      bar:ViewResize()
      bar:DrawScreen()
      widget:ViewResize()
      draw()
      local tiles = {}
      for _, icon in ipairs(icons) do tiles[icon.cell] = true end
      for i = 1, 16 do assert(tiles[i], "missing atlas tile " .. i) end
      for _, id in ipairs(cfg.itemOrder) do
        local item = cfg.items[id]
        hover(item.name)
        messages = {}
        click()
        assert(#messages == 1 and messages[1] == "moba_shop_buy:" .. id, "misdirected purchase " .. id)
      end
    end
  `);
});

it('filters shop cards, pins an item for comparison, and sells only from the fountain', () => {
  runLuaFixture(hud + `
    init()
    frame, rules.moba_in_fountain = 120, 0
    openShop()
    draw()
    hover("Defense")
    click()
    draw()
    for _, id in ipairs(cfg.itemOrder) do
      local item = cfg.items[id]
      assert((labels[item.name] ~= nil) == (item.category == "defense"), "incorrect category " .. id)
    end
    local plate = cfg.items.titan_plate
    hover(plate.name)
    click(3)
    hover("All")
    click()
    draw()
    hover(cfg.items.boots_swift.name)
    local pinned = false
    for text in pairs(labels) do
      if text:find(plate.name:upper(), 1, true) then pinned = true end
    end
    assert(pinned, "pinned item lost after filtering")
    click()
    assert(#messages == 0, "purchased outside fountain")
    rules.moba_items = "boots_swift"
    draw()
    local slot
    for _, icon in ipairs(icons) do
      if not slot or icon.y < slot.y then slot = icon end
    end
    mx, my = slot.x, slot.y
    click(3)
    assert(#messages == 0, "sold outside fountain")
    rules.moba_in_fountain = 1
    draw()
    rules.moba_items = "titan_plate"
    click()
    assert(#messages == 0, "sold from a stale inventory hitbox")
    rules.moba_items = "boots_swift"
    draw()
    click()
    click(3)
    assert(#messages == 1 and messages[1] == "moba_shop_sell:1:boots_swift", "repeated a pending sale")
    frame = frame + 1
    rules.moba_shop_feedback_frame, rules.moba_shop_feedback = frame, "Sale declined"
    rules.moba_shop_success = 0
    draw()
    assert(labels["Sale declined"])
    click(3)
    assert(#messages == 2 and messages[2] == messages[1])
  `);
});

it('matches every equipment icon to its HUD tooltip and identifies the displayed slot on sale', () => {
  runLuaFixture(hud + `
    init()
    frame, rules.moba_class, rules.moba_in_fountain = 120, "tempest", 1
    for index, id in ipairs(cfg.itemOrder) do
      local item = cfg.items[id]
      if not item.consumable then
        rules.moba_items = "field_kit," .. id
        draw()
        local slot = assert(icons[2], "missing actionbar icon for " .. id)
        assert(slot.cell == index, "incorrect icon " .. id)
        mx, my = slot.x, slot.y
        draw()
        assert(labels[item.name], "incorrect inventory tooltip " .. id)
        messages = {}
        click(3)
        click(3)
        assert(#messages == 1 and messages[1] == "moba_shop_sell:2:" .. id, "duplicate or incorrect sale " .. id)
        frame = frame + 1
        rules.moba_items = "field_kit"
        rules.moba_shop_feedback_frame, rules.moba_shop_success = frame, 1
        rules.moba_shop_feedback = "Sold " .. item.name
        draw()
        assert(labels[rules.moba_shop_feedback], "missing sale feedback for " .. id)
      end
    end
  `);
});

it('offers class-specific recommendations for all seven champions', () => {
  runLuaFixture(hud + `
    init()
    frame = 120
    openShop()
    for _, id in ipairs(cfg.classOrder) do
      rules.moba_class = id
      draw()
      hover("Recommended")
      click()
      draw()
      local expected = {}
      for _, item in ipairs(cfg.botBuildPaths[id]) do expected[item] = true end
      for _, item in ipairs(cfg.itemOrder) do
        assert((labels[cfg.items[item].name] ~= nil) == (expected[item] == true), id .. ": " .. item)
      end
    end
  `);
});

it('keeps Sweeper available with full slots and blocks repeat purchases while active', () => {
  runLuaFixture(hud + `
    init()
    frame, rules.moba_in_fountain = 120, 1
    rules.moba_items = "boots_swift,infinity_core,rapid_coil,titan_plate,field_kit,vector_jets"
    openShop()
    draw()
    hover(cfg.items.boots_swift.name)
    click()
    assert(#messages == 0 and labels.OWNED)
    hover(cfg.items.field_kit.name)
    click()
    assert(#messages == 0 and labels.FULL)
    hover(cfg.items.oracle_sweeper.name)
    click()
    rules.moba_sweeper_end_frame = frame + 45 * 30
    draw()
    click()
    assert(#messages == 1 and messages[1] == "moba_shop_buy:oracle_sweeper")
    frame = rules.moba_sweeper_end_frame
    draw()
    click()
    assert(#messages == 2 and messages[2] == messages[1])
  `);
});
