import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

// Run the synced shop with a player at the fountain, an enemy and a friendly
// commander. Team IDs match commander IDs. Units 4 and 5 are wards.
const match = `
  VFS = {Include = function(file) return dofile("mutators/moba-rift/"..file) end}
  local cfg = VFS.Include("luarules/configs/moba_champions_and_items.lua")
  gadget, gadgetHandler = {}, {IsSyncedCode=function() return true end}
  CMD = {CLOAK=37382}
  Game = {mapSizeX=10000, mapSizeZ=10000}
  WeaponDefs = {{type="LaserCannon"}, {type="DGun"}}
  UnitDefs = {
    {customParams={iscommander=true, moba_class_commander="tempest"}, sightDistance=500,
      weapons={{weaponDef=1},{weaponDef=2}}},
    {name="zzz_moba_ward"},
  }
  local frame, gold, mana, capacity = 0, 20000, 250, 1000
  local rules, attrs, weapons = {}, {}, {[-1]={}, {}, {}}
  local hp, x, team = {1000,1000,1000}, {1000,1200,1100}, {1,2,3,2,3}
  local pending, cloak, refused = 0, 0, false
  local playerTeam, commander = 1, {1,2,3}
  local function side(t) return t == 2 and 1 or 0 end
  local m = {
    active=true, GetSideForTeam=side,
    layout={sides={[0]={fountain={x=0.1,z=0.1}}}},
    AdjustPendingRespawnGold=function(t, delta) pending = pending + delta end,
  }
  GG = { Moba=m, UnitAttributes={
    WEAPON_ALL=-1,
    SetUnitModifier=function(id,key,v,source)
      if source == "moba_items" then attrs[key] = v end
    end,
    SetUnitWeaponModifier=function(id,slot,key,v,source)
      if source == "moba_items" then weapons[slot][key] = v end
    end,
  }}
  Spring = {
    Echo=function() end,
    GetModOptions=function() return {moba_mode=1} end,
    GetGameFrame=function() return frame end,
    GetPlayerInfo=function(id) return "player",true,id == 0,playerTeam end,
    GetTeamInfo=function(t) return t,t,false,false end,
    GetTeamList=function() return {1} end,
    GetTeamUnits=function(t) return x[commander[t]] and {commander[t]} or {} end,
    GetTeamResources=function(t,kind)
      if kind == "metal" then return gold,20000 end
      return mana,capacity
    end,
    AddTeamResource=function(t,kind,n)
      if kind == "metal" then gold = gold+n else mana = mana+n end
    end,
    UseTeamResource=function(t,kind,n)
      if refused then return false end
      if kind == "metal" then gold = gold-n else mana = mana-n end
      return true
    end,
    SetTeamResource=function(t,kind,n) if kind == "es" then capacity = n end end,
    SetTeamRulesParam=function(t,k,v) rules[k] = v end,
    GetTeamRulesParam=function(t,k) return rules[k] end,
    AreTeamsAllied=function(a,b) return side(a) == side(b) end,
    GetUnitTeam=function(id) return team[id] end,
    GetUnitDefID=function(id) return id <= 3 and 1 or 2 end,
    GetUnitPosition=function(id) return x[id],0,1000 end,
    GetGroundHeight=function() return 0 end,
    GetUnitDirection=function() return 1,0,0 end,
    SetUnitPosition=function(id,nx) x[id]=nx end,
    GetUnitHealth=function(id) return hp[id],2000 end,
    SetUnitHealth=function(id,h) hp[id] = h end,
    AddUnitDamage=function(id,d) hp[id] = hp[id]-d end,
    GetUnitIsCloaked=function() return cloak == 2 end,
    SetUnitCloak=function(id,mode) cloak = mode end,
    DestroyUnit=function(id) x[id] = nil end,
    GetUnitsInCylinder=function(cx,cz,r)
      local ids = {}
      for id,pos in pairs(x) do
        if math.abs(pos-cx) <= r then ids[#ids+1] = id end
      end
      return ids
    end,
  }
  VFS.Include("luarules/gadgets/zzz_moba_shop.lua")
  gadget:Initialize()
  gadget:GameStart()
  local shop = gadget
  local function tick(n)
    for i=1,n do frame=frame+1 shop:GameFrame(frame) end
  end
  local function request(msg, success)
    tick(1)
    shop:RecvLuaMsg("moba_shop_"..msg,1)
    assert(rules.moba_shop_feedback_frame == frame and #rules.moba_shop_feedback > 0, msg)
    assert(rules.moba_shop_success == (success and 1 or 0), msg.." "..tostring(rules.moba_shop_feedback))
  end
  local function buy(id) request("buy:"..id,true) end
  local function sell(slot,id) request("sell:"..slot..":"..id,true) end
  local function near(actual, expected)
    assert(math.abs(actual-expected)<0.0001, "expected "..expected..", got "..actual)
  end
  local function pick(class)
    gadget = {}
    VFS.Include("luarules/gadgets/zzz_moba_champions.lua")
    gadget:Initialize()
    gadget:GameStart()
    gadget:RecvLuaMsg("moba_pick_class:"..class,1)
    assert(rules.moba_class == class)
  end
  local function incoming()
    local ordered = {gadget,shop}
    table.sort(ordered,function(a,b) return a:GetInfo().layer < b:GetInfo().layer end)
    local damage = 100
    for _, g in ipairs(ordered) do
      damage = g:UnitPreDamaged(1,1,1,damage,false,1,nil,2,1,2)
    end
    return damage
  end
`;

it('buys and resells the full catalog at listed prices and rejects duplicate unique items', () => {
  runLuaFixture(match + `
    local seen = {}
    assert(#cfg.itemOrder == 16)
    for _,id in ipairs(cfg.itemOrder) do
      local item, before = cfg.items[id], gold
      assert(not seen[id] and item.id == id and item.cost > 0)
      seen[id] = true
      buy(id)
      assert(gold == before-item.cost)
      if not item.consumable then
        assert(rules.moba_items == id and m.GetTeamItems(1)[1] == id)
        if item.unique then request("buy:"..id,false) end
        sell(1,id)
        assert(gold == before-item.cost+item.cost*7/10, id)
      end
      assert(rules.moba_items == "")
    end
  `);
});

it('rejects failed payments, unknown items, spectator requests and transactions away from home', () => {
  runLuaFixture(match + `
    gold = 649
    request("buy:boots_swift",false)
    request("buy:unknown",false)
    assert(gold == 649 and rules.moba_items == "")
    gold = 650
    shop:RecvLuaMsg("moba_shop_buy:boots_swift",0)
    refused = true
    request("buy:boots_swift",false)
    assert(gold == 650 and rules.moba_items == "")
    refused = false
    buy("boots_swift")
    assert(gold == 0)
    x[1], gold = 2000, 750
    request("sell:1:boots_swift",false)
    request("buy:field_kit",false)
    assert(gold == 750 and rules.moba_items == "boots_swift")
    x[1], pending = nil, 0
    buy("field_kit")
    sell(1,"boots_swift")
    assert(pending == -750+455 and gold == 455 and rules.moba_items == "field_kit")
  `);
});

it('rejects stale sale clicks after the inventory shifts and removes only the sold bonuses', () => {
  runLuaFixture(match + `
    buy("boots_swift")
    buy("vector_jets")
    near(attrs.speed,1.36)
    near(attrs.turnRate,1.70)
    sell(1,"boots_swift")
    local after = gold
    request("sell:1:boots_swift",false)
    request("sell:2:vector_jets",false)
    request("sell:1",false)
    assert(gold == after and rules.moba_items == "vector_jets")
    near(attrs.speed,1.14)
    near(attrs.turnRate,1.45)
    sell(1,"vector_jets")
    assert(not attrs.speed and not attrs.turnRate)
  `);
});

it('limits gear to six slots while Sweeper still clears only nearby hostile wards for 45s', () => {
  runLuaFixture(match + `
    for i=1,6 do buy("infinity_core") end
    near(weapons[-1].damage,2.40)
    request("buy:field_kit",false)
    local before = gold
    x[4], x[5] = 1600, 1050
    buy("oracle_sweeper")
    assert(not x[4] and x[5] and gold == before-150+30 and #m.GetTeamItems(1) == 6)
    assert(rules.moba_sweeper_end_frame == frame+1350)
    request("buy:oracle_sweeper",false)
    assert(gold == before-150+30 and rules.moba_sweeper_end_frame == frame+1349)
    x[4] = 1601
    tick(1365)
    assert(x[4] and rules.moba_sweeper_end_frame == 0)
    x[4] = 1100
    tick(15)
    assert(x[4])
  `);
});

it('combines HP and mana regeneration with sight and weapon range', () => {
  runLuaFixture(match + `
    buy("titan_plate")
    buy("field_kit")
    buy("field_kit")
    buy("signal_array")
    buy("siege_optics")
    near(attrs.maxHealth,1.20)
    near(attrs.losRadius,1.65)
    near(weapons[-1].maxWeaponRange,1.18)
    tick(30)
    near(hp[1],1044)
    near(mana,262)
    sell(4,"signal_array")
    near(attrs.losRadius,1.30)
    buy("titan_plate")
    buy("titan_plate")
    sell(2,"field_kit")
    buy("titan_plate")
    near(attrs.maxHealth,1.75)
  `);
});

it('caps weapon reload separately from ability haste and updates reactor mana on sale', () => {
  runLuaFixture(match + `
    buy("chrono_drive")
    buy("rapid_coil")
    buy("mana_reactor")
    near(weapons[-1].reloadTime,0.9*0.82)
    near(weapons[2].reloadTime,0.9*0.82)
    near(m.GetTeamAbilityHasteMult(1),0.9*0.82)
    near(capacity,1600)
    tick(30)
    near(mana,875)
    for i=1,3 do buy("rapid_coil") end
    near(weapons[-1].reloadTime,0.48)
    for i=1,3 do sell(4,"rapid_coil") buy("mana_reactor") end
    near(m.GetTeamAbilityHasteMult(1),0.55)
    near(weapons[2].reloadTime,0.55)
    sell(3,"mana_reactor")
    near(capacity,2800)
  `);
});

it('heals Siphon users only on non-paralyzing enemy hits and caps large hits', () => {
  runLuaFixture(match + `
    buy("vampiric_siphon")
    near(weapons[-1].damage,1.14)
    shop:UnitDamaged(3,1,3,100,false,1,nil,1,1,1)
    shop:UnitDamaged(2,1,2,100,true,1,nil,1,1,1)
    near(hp[1],1000)
    shop:UnitDamaged(2,1,2,100,false,1,nil,1,1,1)
    near(hp[1],1014)
    shop:UnitDamaged(2,1,2,10000,false,1,nil,1,1,1)
    near(hp[1],1314)
    UnitDefs[3] = {customParams={moba_minion_type="caster"}}
    shop:UnitDamaged(4,3,2,100,false,1,nil,1,1,1)
    near(hp[1],1321)
  `);
});

it('gates tactical cloak, charges upkeep, breaks on combat and clears on sale', () => {
  runLuaFixture(match + `
    assert(not shop:AllowCommand(1,1,1,CMD.CLOAK,{1}))
    buy("aegis_cloak")
    near(attrs.speed,1.15)
    assert(cloak == 0)
    x[1] = 2000
    tick(15)
    assert(cloak == 2)
    tick(30)
    near(mana,235)
    shop:UnitDamaged(1,1,1,100,false,1,nil,2,1,2)
    tick(89)
    assert(cloak == 0)
    tick(15)
    assert(cloak == 2)
    x[1] = 1000
    sell(1,"aegis_cloak")
    assert(cloak == 0 and not attrs.speed)
  `);
});

it('preserves Phantom Cloak combat delay when leveling replaces the commander', () => {
  runLuaFixture(match + `
    buy("aegis_cloak")
    x[1] = 2000
    tick(14)
    assert(cloak == 2)
    shop:UnitDamaged(2,1,2,100,false,1,nil,1,1,1)
    assert(cloak == 0)
    -- A kill evolves the attacker. Its replacement is created before the old unit is destroyed.
    m.IsEvolvingUnit = function(id) return id == 1 end
    team[3], x[3], commander[1] = 1, x[1], 3
    shop:UnitCreated(3,1,1)
    assert(cloak == 0, "evolution bypassed the combat delay")
    shop:UnitDestroyed(1,1,1)
    tick(89)
    assert(cloak == 0)
    tick(1)
    assert(cloak == 2)
  `);
});

it('reserves Ember Lance for primary fire against enemy commanders once per six seconds', () => {
  runLuaFixture(match + `
    buy("ember_lance")
    near(weapons[-1].damage,1.08)
    local function hit(id, weapon)
      return shop:UnitPreDamaged(id,Spring.GetUnitDefID(id),team[id],100,false,weapon,nil,1,1,1)
    end
    near(hit(3,1),100)
    near(hit(2,2),100)
    near(hit(2,-1),100)
    near(hit(4,1),100)
    near(hit(2,1),220)
    tick(179)
    near(hit(2,1),100)
    tick(1)
    near(hit(2,1),220)
  `);
});

it('raises Aegis Shield mitigation below 35% HP and multiplies it with Iron Bastion', () => {
  runLuaFixture(match + `
    pick("juggernaut")
    buy("aegis_shield")
    hp[1] = 700
    near(incoming(),88)
    hp[1] = 699
    near(incoming(),76)
    gadget:RecvLuaMsg("moba_cast_w",1)
    near(incoming(),76*0.55)
    sell(1,"aegis_shield")
    near(incoming(),55)
  `);
});

it('mitigates the whole Ember Lance hit when the target has a barrier and shield', () => {
  runLuaFixture(match + `
    pick("juggernaut")
    buy("aegis_shield")
    m.layout.sides[1] = m.layout.sides[0]
    playerTeam = 2
    buy("ember_lance")
    playerTeam = 1
    gadget:RecvLuaMsg("moba_cast_w",1)
    near(incoming(),220 * 0.55 * 0.88)
    near(incoming(),100 * 0.55 * 0.88)
  `);
});

it('amplifies both delayed Icefall and instant Frost Step through the live champion API', () => {
  runLuaFixture(match + `
    pick("tempest")
    buy("storm_prism")
    near(m.GetTeamSpellPowerMult(1),1.22)
    gadget:RecvLuaMsg("moba_cast_q",1)
    frame = frame+24
    gadget:GameFrame(frame)
    near(hp[2],1000-320*1.22)
    mana = 250
    gadget:RecvLuaMsg("moba_cast_w",1)
    near(hp[2],1000-(320+160)*1.22)
    near(hp[3],1000)
  `);
});
