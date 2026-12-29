import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

it('preserves in-flight combat, reloads and class through level-ups and a retried respawn', () => {
  runLuaFixture(`
    local root = 'mutators/moba-rift/luarules/'
    local cfg = dofile(root .. 'configs/moba_champions_and_items.lua')
    for _, class in ipairs(cfg.classOrder) do
      local function noop() end
      local m = {
        active = true, layout = {}, IsCommander = function() return true end,
        GetSideForTeam = function(team) return team == 1 and 0 or 1 end,
        GetFountainSpawnPoint = function() return 20, 0, 40 end,
        GrantTeamBounty = noop, SendBanner = noop,
      }
      GG = { Moba = m }
      CMD, Game = {}, {}
      gadgetHandler = { IsSyncedCode = function() return true end }
      UnitDefNames, UnitDefs = {}, {}
      local function define(name, cp)
        local id = #UnitDefs + 1
        UnitDefNames[name] = {id=id}
        UnitDefs[id] = {name=name, customParams=cp, weapons={{},{}}}
        return id
      end
      local red, blue = define('zzz_moba_red_buff', {}), define('zzz_moba_blue_buff', {})
      local start = define('armcom', {iscommander=true})
      local base = 'zzz_moba_com_' .. class
      for level = 1, 10 do
        local name = base .. (level == 1 and '' or 'lvl' .. level)
        local ud = dofile('mutators/moba-rift/units/' .. name .. '.lua')[name]
        assert(ud.customparams.moba_class_commander == class and tonumber(ud.customparams.moba_level) == level, name)
        assert(ud.weapons[2].def == 'DISINTEGRATOR', name)
        define(name, ud.customparams)
      end
      local frame, seq, blocked, burn = 0, 10, false
      local teamRules, live, def, reload = {{},{}}, {}, {}, {}
      local positioned, health = {}, {}
      local gadgets = {}
      Spring = {
        GetModOptions = function() return {moba_mode=1} end,
        GetGameFrame = function() return frame end,
        GetGaiaTeamID = function() return 99 end,
        GetTeamList = function() return {1,2} end,
        GetTeamInfo = function(t) return t end,
        GetTeamUnits = function(t) return {live[t]} end,
        GetUnitTeam = function(uid) return uid == live[1] and 1 or 2 end,
        GetUnitPosition = function() return 20, 0, 40 end,
        GetUnitDefID = function(uid) return def[uid] end,
        GetUnitIsDead = function(uid) return not def[uid] end,
        ValidUnitID = function(uid) return def[uid] ~= nil end,
        SetTeamRulesParam = function(t, k, v) teamRules[t][k] = v end,
        GetTeamRulesParam = function(t, k) return teamRules[t][k] end,
        SetGameRulesParam = noop, AddTeamResource = noop,
        GetUnitHealth = function() return 500, 1000 end,
        SetUnitHealth = function(uid, hp) health[uid] = hp end,
        SetUnitPosition = function(uid, x, y, z) positioned[uid] = x == 20 and y == 0 and z == 40 end,
        GetUnitWeaponState = function(uid, slot) return reload[uid][slot] end,
        SetUnitWeaponState = function(uid, slot, key, n)
          assert(key == 'reloadFrame')
          reload[uid][slot] = n
        end,
        CreateUnit = function(name, x, y, z, facing, t)
          if blocked then return end
          seq = seq + 1
          local uid = seq
          live[t], def[uid], reload[uid] = uid, UnitDefNames[name].id, {0,0}
          for _, g in ipairs(gadgets) do g:UnitCreated(uid, def[uid], t) end
          return uid
        end,
        DestroyUnit = function(uid)
          for _, g in ipairs(gadgets) do g:UnitDestroyed(uid, def[uid], 1) end
          def[uid] = nil
          if live[1] == uid then live[1] = nil end
        end,
        AddUnitDamage = function(uid, damage, _, source) burn = {uid, damage, source} end,
      }
      for _, name in ipairs({'respawn', 'jungle', 'leveling'}) do
        gadget = {}
        dofile(root .. 'gadgets/zzz_moba_' .. name .. '.lua')
        gadget:Initialize()
        gadgets[#gadgets+1] = gadget
      end
      local respawn, jungle, leveling = gadgets[1], gadgets[2], gadgets[3]
      local rules = teamRules[1]
      Spring.CreateUnit('armcom', 20, 0, 40, 0, 1)
      assert(m.SetTeamCommanderBasePrefix(1, base))
      assert(def[live[1]] == UnitDefNames[base].id)
      assert(positioned[live[1]] and health[live[1]] == 500)
      local enemy = Spring.CreateUnit('armcom', 20, 0, 40, 0, 2)
      local old = live[1]
      reload[old] = {20,660}
      jungle:UnitDestroyed(1, red, 99, old, def[old], 1)
      jungle:UnitDestroyed(2, blue, 99, old, def[old], 1)
      jungle:UnitDamaged(enemy, start, 2, 50, false, nil, nil, old, def[old], 1)
      respawn:UnitDamaged(old, def[old], 1, 50, false, nil, nil, enemy, start, 2)
      assert(m.GrantTeamXP(1, 320))
      local evolved = live[1]
      assert(evolved ~= old and def[evolved] == UnitDefNames[base .. 'lvl2'].id)
      assert(positioned[evolved] and health[evolved] == 650)
      assert(reload[evolved][1] == 20 and reload[evolved][2] == 660)
      -- BAR's first attribute pass applies haste to any pending reload again.
      frame, reload[evolved] = 1, {16,541}
      leveling:GameFrame(frame)
      assert(reload[evolved][1] == 20 and reload[evolved][2] == 660)
      assert(not rules.moba_deaths and not rules.moba_respawn_frame)
      assert(rules.moba_buff_red_until == 3600 and rules.moba_buff_blue_until == 3600)
      frame = 30
      jungle:GameFrame(frame)
      assert(burn[1] == enemy and burn[2] == 6 and burn[3] == evolved)
      Spring.DestroyUnit(evolved)
      assert(rules.moba_deaths == 1 and teamRules[2].moba_assists == 1)
      assert(rules.moba_buff_red_until == 0 and rules.moba_buff_blue_until == 0)
      assert(m.GetPendingDgunReload(1) == 660)
      assert(m.GrantTeamXP(1, 100000) and rules.moba_com_level == 10)
      frame, blocked = 330, true
      respawn:GameFrame(frame)
      assert(not live[1] and rules.moba_respawn_frame == 360)
      frame, blocked = 360, false
      respawn:GameFrame(frame)
      assert(def[live[1]] == UnitDefNames[base .. 'lvl10'].id)
      assert(rules.moba_respawn_frame == 0 and not m.GetPendingDgunReload(1))
      assert(reload[live[1]][2] == 660)
      leveling:GameFrame(frame) -- respawn runs before leveling in this frame
      frame, reload[live[1]][2] = 361, 606
      leveling:GameFrame(frame)
      assert(reload[live[1]][2] == 660)
      frame, reload[live[1]][2] = 362, 575
      leveling:GameFrame(frame)
      assert(reload[live[1]][2] == 575) -- later actual haste changes still apply
    end
  `);
});
