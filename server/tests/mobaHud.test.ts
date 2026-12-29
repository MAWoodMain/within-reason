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
  local function inside(x, y)
    if checkChat then assert(x > w * 0.255, "scoreboard overlaps MOBA chat") end
    if minimapX and y < minimapSize then
      assert(x < minimapX or x > minimapX + minimapSize, "overlap with minimap")
    end
    assert(x >= 0 and x <= w and y >= 0 and y <= h,
      ("offscreen at %.1f %.1f in %dx%d"):format(x, y, w, h))
  end
  gl = {
    Color = noop, LineWidth = noop, Texture = function() return true end,
    TexRect = function(a,b,c,d) inside(a,b) inside(c,d) end,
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
    labels = {}
    widget:Update(0.1)
    widget:DrawScreen()
  end
  local function hover(label)
    local p = assert(labels[label], "missing " .. label)
    mx, my = p[1], p[2]
    assert(widget:IsAbove(mx, my), label .. " outside HUD hitbox")
    draw()
  end
  local function click()
    assert(widget:MousePress(mx, my, 1))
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
    widget = {}
    dofile(root .. "luaui/widgets/gui_moba_shop.lua")
    widget:Initialize()
    assert(bar:KeyPress(string.byte("p"), {}, false) and WG.MobaShop.isOpen())
    assert(not bar:IsAbove(mx, my) and not bar:MousePress(mx, my, 1), "stale picker hitbox")
    widget:DrawScreen()
    local point = assert(labels[boots.name])
    mx, my = point[1], point[2]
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
