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
    assert(tick("reaper", 225) == "qw")
    assert(tick("reaper", 226) == "w")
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
    m.allyTeamBySide = {[0]=0}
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
