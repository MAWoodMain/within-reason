import { describe, it } from 'vitest';
import { SCAV_DEFAULT_MOD_OPTIONS, SCAV_STRIKES } from '@within-reason/shared';
import { runLuaFixture } from './luaFixture.js';

// Drive the real synced call-ins with sparse team IDs, including a defeated
// defender and Gaia. Simulate the engine clock in frames, including deadlines.
const match = `
  local root = "mutators/scavenger-siege/"
  local options = { ${Object.entries(SCAV_DEFAULT_MOD_OPTIONS).map(([key, value]) => `${key}="${value}"`).join(', ')} }
  local rules, frame = {}, 0
  local allies = { [0]=0, [2]=0, [4]=0, [7]=1, [8]=2 }
  local teams = { [0]={0,2,4}, [1]={7}, [2]={8} }
  local units = { [0]={10,11}, [2]={20}, [4]={}, [7]={70}, [8]={} }
  Game = { gameSpeed = 30, mapSizeX = 8192, mapSizeZ = 8192 }
  gadget = {}
  gadgetHandler = { IsSyncedCode = function() return true end }
  Spring = {
    GetModOptions = function() return options end,
    GetGameFrame = function() return frame end,
    GetGameRulesParam = function(k) return rules[k] end,
    SetGameRulesParam = function(k, v) rules[k] = v end,
    GetTeamList = function(ally) return teams[ally] or {0,2,4,7,8} end,
    GetTeamLuaAI = function(t) return t == 7 and "ScavengersAI" or "" end,
    GetTeamInfo = function(t) return t, 0, t == 4, t == 7, "", allies[t] end,
    GetTeamUnits = function(t) return units[t] end,
    GetGroundHeight = function() return 10 end,
  }
  local function loadGadget(name)
    dofile(root.."luarules/gadgets/zzz_siege_"..name..".lua")
    if gadget.Initialize then gadget:Initialize() end
  end
  local function advance(seconds)
    for _ = 1, seconds * Game.gameSpeed do
      frame = frame + 1
      gadget:GameFrame(frame)
    end
  end
`;

it('scales only Scavenger hulls and preserves damage after stock boss scaling', () => {
  runLuaFixture(match + `
    options.siege_hp, options.siege_boss_hp = "0.5", "2"
    BAR = { Utilities = { GetScavTeamID = function() return 7 end } }
    UnitDefs = {
      {name="armsh_scav", customParams={}},
      {name="scavengerbossv5", customParams={ispvefinalboss="1"}},
    }
    local hp, maxHP, attributes = {}, {}, {}
    function Spring.GetUnitHealth(id)
      if id == 71 then return 750, 3000 end
      return 50, 100
    end
    function Spring.SetUnitHealth(id, value) hp[id] = value end
    function Spring.SetUnitMaxHealth(id, value) maxHP[id] = value end
    GG = { UnitAttributes = { SetUnitAttribute = function(id, key, value)
      assert(key == "maxHealth")
      attributes[id] = value
    end } }
    loadGadget("health")
    gadget:UnitCreated(10, 1, 0)
    assert(not hp[10] and not maxHP[10] and not attributes[10])
    gadget:UnitCreated(70, 1, 7)
    assert(hp[70] == 25 and maxHP[70] == 50 and attributes[70] == 50)
    gadget:UnitCreated(71, 2, 7)
    assert(hp[71] == 1500 and maxHP[71] == 6000 and attributes[71] == 6000)
    GG.UnitAttributes = nil
    gadget:UnitCreated(72, 1, 7)
    assert(hp[72] == 25 and maxHP[72] == 50)
    gadget:GameFrame()
    -- Recoil replaces max HP even when the XP gain is too small for UnitExperience.
    function Spring.GetUnitHealth(id) return 20, 100 end
    gadget:UnitDamaged(10, 1, 0, 10, false, 1, 1, 70)
    gadget:UnitDestroyed(72)
    gadget:GameFrame()
    assert(hp[70] == 10 and hp[71] == 1200 and hp[72] == 25)
  `);
});

it('leaves standard matches untouched even if siege options remain set', () => {
  runLuaFixture(match + `
    options.scav_siege, options.siege_hp = "0", "2"
    for _, name in ipairs({"health", "salvage", "waves"}) do
      gadget = {}
      loadGadget(name)
      assert(not gadget.UnitCreated and not gadget.UnitDestroyed and not gadget.GameFrame)
    end
    widget = {}
    dofile(root.."luaui/widgets/gui_siege.lua")
    assert(not widget.DrawScreen and next(rules) == nil)
  `);
});

const salvage = match + `
  UnitDefs = { {metalCost = 101}, {metalCost = 3000} }
  local players = { [0]=0, [1]=2, [2]=0, [3]=0, [4]=4, [5]=7 }
  function Spring.GetPlayerInfo(p)
    local t = players[p]
    if t then return "player"..p, p ~= 3, p == 2, t, allies[t] end
  end
  local healed, resources = {}, { [0]={}, [2]={} }
  function Spring.GetUnitHealth(id)
    return id == 10 and 90 or 30, 100, 0, 0, id == 11 and 0.5 or 1
  end
  function Spring.SetUnitHealth(id, hp) healed[id] = hp end
  function Spring.GetTeamResources(t, res)
    return t == 0 and 990 or 0, res == "metal" and 1000 or 10000
  end
  function Spring.AddTeamResource(t, res, amount)
    assert(resources[t], "resources awarded outside living defenders")
    resources[t][res] = (resources[t][res] or 0) + amount
  end
  local function kills(n)
    for i = 1, n do gadget:UnitDestroyed(100+i, 2, 7, 10, 1, 0) end
    advance(1)
  end
  loadGadget("salvage")
`;

describe('Scavenger Siege salvage', () => {
  it('credits only defender kills and accepts one changeable vote per eligible player', () => {
    runLuaFixture(salvage + `
      gadget:UnitDestroyed(70, 1, 7) -- environmental death
      gadget:UnitDestroyed(10, 1, 0, 70, 2, 7)
      gadget:UnitDestroyed(71, 1, 7, 80, 1, 8)
      assert(rules.siege_salvage_points == 0)
      gadget:UnitDestroyed(72, 1, 7, 20, 2, 2)
      kills(2)
      assert(rules.siege_salvage_points == 22 and rules.siege_vote_end == 0)
      kills(1)
      assert(rules.siege_vote_id == 1 and rules.siege_vote_end == frame + 20*30)
      for _, p in ipairs({2, 3, 4, 5, 99}) do gadget:RecvLuaMsg("siege_vote:1:1", p) end
      gadget:RecvLuaMsg("siege_vote:2:1", 1)
      gadget:RecvLuaMsg("siege_vote:1:3", 1)
      assert(rules.siege_vote_supply == 0 and rules.siege_vote_repair == 0)
      gadget:RecvLuaMsg("siege_vote:1:1", 0)
      gadget:RecvLuaMsg("siege_vote:1:1", 0)
      assert(rules.siege_vote_supply == 1)
      gadget:RecvLuaMsg("siege_vote:1:2", 0)
      assert(rules.siege_vote_supply == 0 and rules.siege_vote_repair == 1)
      assert(rules.siege_vote_player_0 == 2)
      gadget:RecvLuaMsg("siege_vote:1:1", 1)
      players[1] = nil -- voter leaves before the tie is resolved
      advance(19)
      assert(next(healed) == nil)
      advance(1)
      assert(rules.siege_vote_result == 2 and rules.siege_vote_end == 0)
      assert(healed[10] == 100 and healed[20] == 55, "repairs capped at full health")
      assert(not healed[11] and not healed[70], "unfinished or enemy unit repaired")
      assert(next(resources[0]) == nil and next(resources[2]) == nil)
    `);
  });

  it('supplies both teams on ties, caps storage and rejects stale votes after cooldown', () => {
    runLuaFixture(salvage + `
      kills(3)
      gadget:RecvLuaMsg("siege_vote:1:1", 0)
      gadget:RecvLuaMsg("siege_vote:1:2", 1)
      advance(20)
      assert(rules.siege_vote_result == 1 and rules.siege_vote_resolved == frame)
      assert(resources[0].metal == 10 and resources[0].energy == 3000)
      assert(resources[2].metal == 300 and resources[2].energy == 3000)
      assert(next(healed) == nil)
      assert(rules.siege_salvage_goal == 40)
      kills(8)
      assert(rules.siege_salvage_points == 40, "bank at most one ballot")
      advance(58)
      assert(rules.siege_vote_end == 0)
      advance(1)
      assert(rules.siege_vote_id == 2 and rules.siege_vote_end > frame)
      gadget:RecvLuaMsg("siege_vote:1:2", 1)
      assert(rules.siege_vote_supply == 0 and rules.siege_vote_repair == 0)
      assert((rules.siege_vote_player_1 or 0) == 0)
      advance(20)
      assert(rules.siege_vote_result == 1 and resources[2].metal == 600)
    `);
  });
});

const waves = match + `
  CMD = { FIGHT = 16 }
  UnitDefs = { {isFactory=true, isBuilding=true}, {isBuilding=true} }
  UnitDefNames = {}
  for i, name in ipairs({"armsh_scav", "armbrawl_scav", "armmh_scav", "corhal_scav", "corshiva_scav"}) do
    UnitDefNames[name] = {id=10+i, canFly=i == 2}
    UnitDefs[10+i] = UnitDefNames[name]
  end
  local spawned, orders = {}, {}
  function Spring.GetUnitDefID(id) return id == 10 and 1 or 2 end
  function Spring.GetUnitPosition(id) return id * 50, 10, 4000 end
  function Spring.GetAllyTeamStartBox(ally)
    assert(ally == 1)
    return 6144, 0, 8192, 8192
  end
  function Spring.GetUnitsInCylinder() return {} end
  function Spring.TestMoveOrder() return true end
  function Spring.CreateUnit(name, x, y, z, facing, team)
    assert(team == 7 and UnitDefNames[name], "wrong Scavenger team or roster")
    assert(x >= 6144 and x <= 8192 and z >= 0 and z <= 8192, "outside spawn box")
    spawned[#spawned+1] = name
    return 100 + #spawned
  end
  function Spring.GiveOrderToUnit(id, cmd, target)
    assert(spawned[id-100] and cmd == CMD.FIGHT)
    assert(target[1] == rules.siege_wave_target_x and target[3] == rules.siege_wave_target_z)
    orders[#orders+1] = id
  end
`;

describe('Scavenger Siege special strikes', () => {
  it('warns at lobby thresholds and dispatches each strike once toward the announced base', () => {
    runLuaFixture(waves + `
      loadGadget("waves")
      for wave, anger in ipairs({${SCAV_STRIKES.map(strike => strike.anger).join(', ')}}) do
        rules.scavBossAnger = anger - 1
        advance(1)
        assert(rules.siege_wave == 0)
        rules.scavBossAnger = anger
        advance(1)
        assert(rules.siege_wave == wave and rules.siege_wave_frame == frame + 30*30)
        assert(rules.siege_wave_x >= 6144 and rules.siege_wave_target_x == (wave % 2 == 1 and 500 or 1000))
        local planned, before = rules.siege_wave_count, #spawned
        advance(29)
        assert(#spawned == before)
        advance(1)
        assert(planned > 0 and #spawned == before + planned and #orders == #spawned)
        assert(rules.siege_wave_mask == 2^wave - 1)
        advance(15)
        assert(rules.siege_wave == 0)
      end
      local before = #spawned
      rules.scavBossAnger = 0
      advance(1)
      rules.scavBossAnger = 90
      advance(60)
      assert(#spawned == before and rules.siege_wave == 0)
    `);
  });

  it('skips disabled strikes even when anger jumps past several thresholds', () => {
    runLuaFixture(waves + `
      options.siege_wave_raiders, options.siege_wave_artillery, options.siege_wave_titans = "0", "0", "0"
      loadGadget("waves")
      rules.scavBossAnger = 85
      advance(1)
      assert(rules.siege_wave == 2)
      advance(30)
      assert(#spawned > 0 and rules.siege_wave_mask == 2)
      for _, name in ipairs(spawned) do assert(UnitDefNames[name].canFly) end
      advance(60)
      assert(rules.siege_wave == 0 and rules.siege_wave_mask == 2)
    `);
  });

  it('requires a fresh countdown when defenders move into the spawn area', () => {
    runLuaFixture(waves + `
      loadGadget("waves")
      rules.scavBossAnger = 15
      advance(1)
      assert(rules.siege_wave == 1)
      function Spring.GetUnitsInCylinder() return {10} end
      function Spring.GetUnitAllyTeam() return 0 end
      advance(30)
      assert(#spawned == 0 and rules.siege_wave_mask == 0)
      function Spring.GetUnitsInCylinder() return {} end
      advance(1)
      assert(rules.siege_wave == 1 and rules.siege_wave_frame == frame + 30*30)
      advance(30)
      assert(#spawned > 0 and rules.siege_wave_mask == 1)
    `);
  });

  it('resets strikes on endless boss defeat and cancels pending launches at game over', () => {
    runLuaFixture(waves + `
      options.scav_endless = "1"
      loadGadget("waves")
      rules.scavBossAnger = 15
      advance(31)
      assert(rules.siege_wave_mask == 1)
      local before = #spawned
      rules.BossFightStarted, rules.scavBossAnger = 1, 100
      advance(16)
      assert(rules.siege_wave == 0)
      rules.BossFightStarted, rules.scavBossAnger = 0, 0
      advance(1)
      assert(rules.siege_wave_mask == 0)
      rules.scavBossAnger = 15
      advance(1)
      assert(rules.siege_wave == 1)
      gadget:GameOver()
      advance(31)
      assert(rules.siege_wave == 0 and #spawned == before)
    `);
  });
});

it('does not present votes or strikes when the host disables both features', () => {
  runLuaFixture(waves + `
    options.siege_salvage = "0"
    ${SCAV_STRIKES.map(({ key }) => `options.${key} = "0"`).join('\n    ')}
    loadGadget("salvage")
    assert(not gadget.RecvLuaMsg and not gadget.UnitDestroyed)
    gadget, widget = {}, {}
    dofile(root.."luaui/widgets/gui_siege.lua")
    assert(not widget.DrawScreen)
    loadGadget("waves")
    rules.scavBossAnger = 90
    if gadget.GameFrame then advance(60) end
    assert(#spawned == 0 and (rules.siege_wave or 0) == 0)
  `);
});

it('routes HUD clicks into the current vote and focuses the advertised strike without observer votes', () => {
  runLuaFixture(salvage + `
    kills(3)
    rules.siege_wave, rules.siege_wave_frame = 1, frame + 900
    rules.siege_wave_x, rules.siege_wave_z = 1024, 2048
    rules.siege_wave_target_x, rules.siege_wave_target_z = 4096, 4096
    local spectator, hidden, camera, labels = false, false, nil, {}
    function Spring.GetViewGeometry() return 1280, 720 end
    function Spring.GetMyPlayerID() return 0 end
    function Spring.GetMouseState() return 0, 0 end
    function Spring.GetSpectatingState() return spectator end
    function Spring.IsReplay() return false end
    function Spring.IsGUIHidden() return hidden end
    function Spring.SendLuaRulesMsg(msg) gadget:RecvLuaMsg(msg, 0) end
    function Spring.SetCameraTarget(x, y, z) camera = {x, y, z} end
    gl = {
      GetTextWidth = function(s) return #s * 0.5 end,
      Color = function() end, Rect = function() end,
      Text = function(s, x, y) labels[s:match("^%S+") or ""] = {x, y} end,
    }
    widget = {}
    dofile(root.."luaui/widgets/gui_siege.lua")
    widget:Initialize()
    local function click(label)
      labels = {}
      widget:DrawScreen()
      local point = assert(labels[label], "missing button "..label)
      assert(widget:MousePress(point[1], point[2], 1))
      widget:MouseRelease(point[1], point[2], 1)
    end
    click("Focus")
    assert(camera[1] == 1024 and camera[3] == 2048)
    click("Supply")
    assert(rules.siege_vote_player_0 == 1)
    click("Repairs")
    assert(rules.siege_vote_player_0 == 2)
    spectator = true
    click("Supply")
    assert(rules.siege_vote_player_0 == 2)
    hidden = true
    widget:DrawScreen()
    assert(not widget:MousePress(labels.Supply[1], labels.Supply[2], 1))
  `);
});
