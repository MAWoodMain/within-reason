import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

const match = `
  local root = "mutators/moba-rift/"
  VFS = { Include = function(file) return dofile(root .. file) end }
  local cfg = VFS.Include("luarules/configs/moba_champions_and_items.lua")
  local class, frame, casts, distance, facing = "", 1, "", 200, 1
  local gold, inventory = {}, {}
  local level, lastOrder = 1, nil
  CMD = { MANUALFIRE = 105 }
  local function noop() end
  local m = {
    active = true,
    allyTeamBySide = {[0]=0, [1]=1},
    layout = { sides = {
      [0] = { fountain = {x = 0.1, z = 0.1} },
      [1] = { fountain = {x = 0.9, z = 0.9} },
    } },
    GetSideForTeam = function(t) return t == 1 and 0 or 1 end,
    IsCommander = function() return true end,
    BotCastAbility = function(_, slot) casts = casts .. slot return true end,
  }
  GG = { Moba = m }
  gadgetHandler = { IsSyncedCode = function() return true end }
  Spring = {
    GetModOptions = function() return {moba_mode = 1, moba_team_lanes = "1:support"} end,
    GetTeamList = function() return {1} end,
    GetTeamInfo = function(t) return t, t, false, true end,
    GetTeamRulesParam = function(t, k)
      if k == "moba_class" then return cfg.classOrder[t] end
      if k == "moba_com_level" then return level end
    end,
    SetTeamRulesParam = function(t, k, v) if k == "moba_items" then inventory[t] = v end end,
    GetTeamResources = function(t, k) return k == "metal" and (gold[t] or 0) or 1000, 1000 end,
    UseTeamResource = function(t, k, n)
      assert(k == "metal" and gold[t] >= n)
      gold[t] = gold[t] - n
      return true
    end,
    GetTeamUnits = function(t) return {t} end,
    GetUnitTeam = function(id) return id end,
    GetUnitLosState = function() return {los=true} end,
    GetUnitPosition = function(id) return 3000 + (id - 1) * distance, 0, 3000 end,
    GetUnitHealth = function(id) return id == 1 and 1000 or 200, 1000 end,
    GetUnitDirection = function() return facing, 0, 0 end,
    GetUnitsInCylinder = function() return {2, 1} end,
    GiveOrderToUnit = function(_, cmd) lastOrder = cmd end,
    Echo = noop,
  }
  local function loadGadget(name)
    gadget = {}
    VFS.Include("luarules/gadgets/zzz_moba_" .. name .. ".lua")
    gadget:Initialize()
    gadget:GameStart()
  end
`;

it('casts by class even in a support lane and checks forward impact and blink direction', () => {
  runLuaFixture(match + `
    m.GetTeamClass = function() return class end
    loadGadget("bot_ai")
    local function tick(id, range, direction)
      class, distance, facing, casts = id, range, direction or 1, ""
      frame = frame + 15
      gadget:GameFrame(frame)
      return casts
    end
    assert(tick("reaper", 260) == "qw")
    assert(tick("reaper", 261) == "w")
    assert(tick("marshal", 260) == "wq")
    assert(tick("marshal", 261) == "q")
    assert(tick("tempest", 340, -1) == "")
    assert(tick("tempest", 340) == "qw")
    assert(tick("tempest", 400) == "q")
    assert(tick("tempest", 600) == "")
    assert(lastOrder == nil)
    level = cfg.dgunUnlockLevel
    tick("tempest", 300)
    assert(lastOrder == CMD.MANUALFIRE)
  `);
});

it('shops through all seven builds and avoids recalling for unaffordable items', () => {
  runLuaFixture(match + `
    local teams, haste = {}, {}
    Spring.GetUnitDefID = function() return 1 end
    UnitDefs = {{weapons = {{weaponDef = 1}, {weaponDef = 2}}}}
    WeaponDefs = {{type = "LaserCannon"}, {type = "DGun"}}
    GG.UnitAttributes = {
      WEAPON_ALL = -1,
      SetUnitWeaponModifier = function(id, slot, attr, value)
        if attr == "reloadTime" and slot == 2 then haste[id] = value end
      end,
    }
    Spring.GetTeamUnits = function() return {} end -- waiting to respawn
    Spring.GetTeamList = function() return teams end
    for i in ipairs(cfg.classOrder) do teams[i], gold[i] = i, 650 end
    loadGadget("shop")
    gadget:GameFrame(90)
    for i, classId in ipairs(cfg.classOrder) do
      assert(inventory[i] == "boots_swift" and gold[i] == 0)
      -- A cheaper option later in the path can be ready before the next
      -- planned purchase. Check both sides of every such price boundary.
      local path = cfg.botBuildPaths[classId]
      local threshold = math.huge
      for slot=2,#path do
        local item = cfg.items[path[slot]]
        assert(item and not item.consumable, classId)
        if item.cost < threshold then
          assert(m.GetAffordableBotItem(i,item.cost) == item.id, classId)
          assert(m.GetAffordableBotItem(i,item.cost-1) ~= item.id, classId)
          threshold = item.cost
        end
      end
      assert(not m.GetAffordableBotItem(i,threshold-1), classId)
      gold[i] = 15000
    end
    gadget:GameFrame(180)
    for i, id in ipairs(cfg.classOrder) do
      local path = assert(cfg.botBuildPaths[id], id)
      assert(#path == cfg.shopMaxSlots and inventory[i] == table.concat(path, ","), id)
      local spent = 0
      for slot=2,#path do spent = spent+cfg.items[path[slot]].cost end
      assert(gold[i] == 15000-spent, id)
      assert(not m.GetAffordableBotItem(i, gold[i]))
      assert(m.ApplyShopItemsToUnit(i, i))
      assert((haste[i] or 1) == m.GetTeamAbilityHasteMult(i), "D-Gun missing ability haste for " .. id)
      if id == "tempest" then assert(haste[i] == 0.82 * 0.82) end
    end
  `);
});

it('buys a cheaper recommended item early and skips that copy when finishing the build', () => {
  runLuaFixture(match + `
    Spring.GetTeamRulesParam = function() return "juggernaut" end
    Spring.GetTeamUnits = function() return {} end
    gold[1] = 650+750+1600
    loadGadget("shop")
    gadget:GameFrame(90)
    assert(inventory[1] == "boots_swift,field_kit,aegis_shield" and gold[1] == 0)
    assert(not m.GetAffordableBotItem(1,1749))
    gold[1] = 1750*2+1800
    gadget:GameFrame(180)
    assert(inventory[1] == "boots_swift,field_kit,aegis_shield,titan_plate,vampiric_siphon,titan_plate")
    assert(gold[1] == 0)
  `);
});

it('ignores an undetected ward even within the usual commander decloak distance', () => {
  runLuaFixture(match + `
    local revealed = false
    distance = 50
    CMD.ATTACK = 20
    UnitDefNames = {zzz_moba_ward = {id=2}}
    m.IsCommander = function(id) return id == 1 end
    Spring.GetUnitDefID = function(id) return id end
    Spring.GetUnitIsCloaked = function(id) return id == 2 end
    Spring.GetUnitLosState = function() return {los=revealed} end
    loadGadget("bot_ai")
    gadget:GameFrame(16)
    assert(lastOrder ~= CMD.ATTACK and casts == "")
    revealed = true
    gadget:GameFrame(31)
    assert(lastOrder == CMD.ATTACK and casts == "")
  `);
});

it('requires current team sight to aim spells or attack a non-cloaked champion', () => {
  runLuaFixture(match + `
    level = cfg.dgunUnlockLevel
    local spotted = false
    m.allyTeamBySide[0] = 7
    Spring.GetUnitLosState = function(id, ally)
      assert(id == 2 and ally == 7)
      return {radar=true, typed=true, los=spotted}
    end
    local position = Spring.GetUnitPosition
    Spring.GetUnitPosition = function(id)
      assert(id ~= 2 or spotted, "enemy coordinates leaked through fog")
      return position(id)
    end
    loadGadget("bot_ai")
    gadget:GameFrame(16)
    assert(lastOrder == nil and casts == "")
    spotted = true
    gadget:GameFrame(31)
    assert(lastOrder == CMD.MANUALFIRE)
    spotted, lastOrder = false, nil
    gadget:GameFrame(46)
    assert(lastOrder == nil and casts == "")
  `);
});

it('only roams toward a jungler gank target while an ally can see it', () => {
  runLuaFixture(match + `
    m.layout.firstJungleSeconds = 0
    local spotted = false
    distance = 1300
    CMD.MOVE = 10
    Spring.GetTeamList = function() return {1,2} end
    Spring.GetModOptions = function() return {moba_mode=1, moba_team_lanes="1:jungle"} end
    Spring.GetUnitsInCylinder = function() return {1} end
    Spring.GetUnitIsCloaked = function(id) return id == 2 end
    Spring.GetUnitLosState = function() return {los=spotted} end
    Spring.GiveOrderToUnit = function(_, cmd, params)
      if cmd == CMD.MOVE then lastOrder = params[1] end
    end
    loadGadget("bot_ai")
    gadget:GameFrame(16)
    assert(lastOrder == nil)
    spotted = true
    gadget:GameFrame(31)
    assert(lastOrder == 4300)
  `);
});

it('walks to a known camp instead of tracking or attacking a fogged monster', () => {
  runLuaFixture(match + `
    m.layout.firstJungleSeconds = 0
    m.layout.jungleCamps = {{id="blue_blue", side=0, x=3400/8192, z=3000/8192}}
    local spotted = false
    CMD.MOVE, CMD.ATTACK = 10, 20
    Spring.GetGaiaTeamID = function() return 2 end
    Spring.GetUnitDefID = function(id) return id end
    Spring.GetModOptions = function() return {moba_mode=1, moba_team_lanes="1:jungle"} end
    Spring.GetUnitLosState = function() return {los=spotted} end
    Spring.GiveOrderToUnit = function(_, cmd, params) lastOrder = {cmd, params[1]} end
    loadGadget("bot_ai")
    gadget:GameFrame(16)
    assert(lastOrder[1] == CMD.MOVE and lastOrder[2] == 3400 and casts == "")
    spotted = true
    gadget:GameFrame(31)
    assert(lastOrder[1] == CMD.ATTACK and lastOrder[2] == 2)
  `);
});

const siege = match + `
  CMD.MOVE, CMD.ATTACK = 10, 20
  m.turretMeta = {[2]={side=1}}
  m.IsCommander = function(id) return id == 1 end
  m.IsLaneMinion = function(id) return id >= 3 end
  m.layout.sides[1].nexus = {x=5000/8192, z=3000/8192}
  local wave, towerX, towerZ, destination = {}, 3600, 3000, nil
  m.layout.sides[0].nexus = {x=800/8192, z=3000/8192}
  Spring.GetGameFrame = function() return frame end
  Spring.GetUnitTeam = function(id) return id == 2 and 2 or 1 end
  Spring.GetUnitPosition = function(id)
    if id == 2 then return towerX, 0, towerZ end
    return 3000, 0, 3000
  end
  Spring.GetUnitHealth = function(id) return wave[id-2] or 1200, 1200 end
  Spring.GetUnitsInCylinder = function(x,z,r)
    if x == towerX and z == towerZ then
      local ids = {}
      for i=1,#wave do ids[i] = 2+i end
      return ids
    end
    if (towerX-3000)^2 + (towerZ-3000)^2 <= r*r then return {1,2} end
    return {1}
  end
  Spring.GiveOrderToUnit = function(_,cmd,params) lastOrder, destination = cmd, params end
  loadGadget("bot_ai")
  local function tick(...)
    wave, lastOrder, destination = {...}, nil, nil
    frame = frame + 15
    gadget:GameFrame(frame)
    return lastOrder
  end
`;

it('pushes with durable minions, disengages on low cover and backs off under turret fire', () => {
  runLuaFixture(siege + `
    assert(tick(340,340,340) == CMD.ATTACK)
    assert(tick(560,560) == CMD.ATTACK)
    assert(tick(1200) == CMD.ATTACK)
    assert(tick(550) == CMD.MOVE)
    assert(tick(3200) == CMD.ATTACK)
    gadget:UnitDamaged(1,1,1,300,false,1,1,2,2,2)
    assert(tick(3200) == CMD.MOVE)
    frame = frame + 105
    assert(tick(3200) == CMD.ATTACK)
  `);
});

it('ignores off-path turrets and waits for a wave at a blocking turret', () => {
  runLuaFixture(siege + `
    towerX, towerZ = 3000, 3820
    assert(tick() == CMD.MOVE and destination[1] == 5000)
    towerX, towerZ = 3770, 3000
    for i=1,12 do assert(tick() == nil) end
    assert(tick(1200) == CMD.ATTACK)
  `);
});
