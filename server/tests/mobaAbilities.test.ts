import { describe, it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

// Drive the synced gadget through its public player, command and bot paths.
// Positions are in elmos, facing east. The actor and ally are on separate teams.
const match = `
  local root = "mutators/moba-rift/"
  VFS = { Include = function(file) return dofile(root..file) end }
  local config = VFS.Include("luarules/configs/moba_champions_and_items.lua")
  gadget, gadgetHandler = {}, { IsSyncedCode = function() return true end }
  CMD = { MANUALFIRE = 105, MOVE = 10 }
  Game = { mapSizeX = 8192, mapSizeZ = 8192 }
  WeaponDefs = { {type="LaserCannon"}, {type="DGun"} }
  UnitDefs = {
    {customParams={iscommander=true}, weapons={{weaponDef=1},{weaponDef=2}}},
    {name="zzz_moba_minion_melee"}, {name="zzz_moba_turret_t1"}, {name="zzz_moba_drake"},
  }
  local frame, rules, mana, units = 0, {}, {}, {}
  local function spawn(id, team, def, offset, hp)
    units[id] = {team=team, def=def, x=1000+offset, z=1000, hp=hp or 2000, attrs={}}
    if not rules[team] then rules[team], mana[team] = {moba_com_level=3}, 1000 end
  end
  spawn(11, 1, 1, 0, 1000)
  spawn(21, 2, 1, 100, 1900)
  spawn(22, 2, 2, 150, 1000) -- friendly minion
  spawn(31, 3, 1, 600, 1000) -- distant ally
  spawn(41, 4, 1, 150, 1000)
  spawn(42, 4, 2, 200)
  spawn(43, 4, 3, 180)
  spawn(44, 4, 4, 650)
  local function side(team) return team == 4 and 1 or 0 end
  local function setAttr(id, key, value, source)
    local attrs = units[id].attrs
    attrs[key] = attrs[key] or {}
    attrs[key][source] = value
  end
  local function modifier(id, key)
    local result = 1
    for _, mult in pairs(units[id].attrs[key] or {}) do result = result * mult end
    return result
  end
  GG = {
    Moba = {
      active=true, turretMeta={[43]={}}, GetSideForTeam=side,
      IsCommander=function(id) return units[id].def == 1 end,
      GetFountainSpawnPoint=function() return 500, 0, 500 end,
    },
    UnitAttributes = {
      WEAPON_ALL=-1, SetUnitModifier=setAttr,
      SetUnitWeaponModifier=function(id, slot, ...) setAttr(id, ...) end,
    },
  }
  Spring = {
    GetModOptions=function() return {moba_mode=1} end,
    GetGameFrame=function() return frame end,
    GetGroundHeight=function() return 0 end,
    GetPlayerInfo=function(id) return "player", true, id == 0, math.max(id, 1) end,
    GetTeamList=function() return {1,2,3,4} end,
    GetTeamInfo=function(team) return team, team, false, false end,
    AreTeamsAllied=function(a,b) return side(a) == side(b) end,
    GetTeamRulesParam=function(team,k) return rules[team][k] end,
    SetTeamRulesParam=function(team,k,v) rules[team][k] = v end,
    GetTeamResources=function(team) return mana[team], 1000 end,
    UseTeamResource=function(team, kind, cost)
      assert(kind == "energy" and mana[team] >= cost)
      mana[team] = mana[team] - cost
      return true
    end,
    GetAllUnits=function()
      local ids = {}
      for id in pairs(units) do ids[#ids+1] = id end
      return ids
    end,
    GetUnitDefID=function(id) return units[id].def end,
    GetUnitTeam=function(id) return units[id].team end,
    ValidUnitID=function(id) return units[id] ~= nil end,
    GetUnitPosition=function(id) return units[id].x, 0, units[id].z end,
    SetUnitPosition=function(id,x,z) units[id].x, units[id].z = x,z end,
    GetUnitDirection=function() return 1,0,0 end,
    GetUnitHealth=function(id) return units[id].hp, 2000 end,
    SetUnitHealth=function(id,hp) units[id].hp = hp end,
    AddUnitDamage=function(id,dmg,_,attacker)
      units[id].hp = units[id].hp - dmg
      units[id].attacker = attacker
    end,
    GetUnitsInCylinder=function(x,z,radius)
      local ids = {}
      for id,u in pairs(units) do
        if (u.x-x)^2 + (u.z-z)^2 <= radius^2 then ids[#ids+1] = id end
      end
      return ids
    end,
  }
  local xpGrade, registered = 0.01, {}
  Spring.SetExperienceGrade = function(step) xpGrade = step end
  function gadgetHandler:RegisterAllowCommand(cmd) registered[cmd] = true end
  VFS.Include("luarules/gadgets/zzz_moba_champions.lua")
  gadget:Initialize()
  gadget:GameStart()
  local function advance(frames)
    for i=1,frames do
      frame = frame+1
      gadget:GameFrame(frame)
    end
  end
  local function pick(class, team)
    team = team or 1
    gadget:RecvLuaMsg("moba_pick_class:"..class, team)
    assert(rules[team].moba_class == class and GG.Moba.GetTeamClass(team) == class)
    return config.classes[class].abilities
  end
  local function cast(slot, team)
    gadget:RecvLuaMsg("moba_cast_"..slot, team or 1)
  end
  local function levelUp()
    spawn(12,1,1,units[11].x-1000,units[11].hp)
    rules[1].moba_com_level = 4
    gadget:UnitCreated(12,1,1)
    GG.Moba.GetEvolutionTarget = function(id) if id == 11 then return 12 end end
    gadget:UnitDestroyed(11,1,1)
    units[11] = nil
  end
  local function near(actual, expected)
    assert(math.abs(actual - expected) < 0.0001, "expected "..expected..", got "..actual)
  end
  local function incoming(id, weapon)
    local u = units[id]
    local attacker = u.team == 4 and 11 or 41
    return gadget:UnitPreDamaged(id,u.def,u.team,100,false,weapon or 1,nil,attacker,1,units[attacker].team)
  end
`;

describe('MOBA champion abilities', () => {
  it.each(['marksman', 'juggernaut', 'mage', 'support', 'reaper', 'tempest', 'marshal'])(
    '%s pays once per slot and respects haste, mana and cooldown boundaries',
    classId => runLuaFixture(match + `
      local kit = pick("${classId}")
      GG.Moba.GetTeamAbilityHasteMult = function() return 0.8 end
      for _,slot in ipairs({"q", "w"}) do
        local ab, cd = kit[slot], "moba_cd_"..slot.."_frame"
        mana[1] = ab.manaCost - 1
        cast(slot)
        assert(mana[1] == ab.manaCost - 1 and rules[1][cd] == 0)
        mana[1] = 1000
        cast(slot, 0) -- spectator
        assert(mana[1] == 1000 and rules[1][cd] == 0)
        cast(slot)
        local duration = math.floor(ab.cooldown * 30 * 0.8 + 0.5)
        assert(rules[1][cd] == frame + duration and mana[1] == 1000 - ab.manaCost)
        advance(duration - 1)
        assert(not GG.Moba.BotCastAbility(1, slot) and mana[1] == 1000 - ab.manaCost)
        advance(1)
        assert(GG.Moba.BotCastAbility(1, slot) and mana[1] == 1000 - 2*ab.manaCost)
      end
    `),
  );

  it('stacks Overclock with Rally and expires the two reload buffs independently of Dash', () => {
    runLuaFixture(match + `
      pick("marksman")
      pick("marshal", 2)
      cast("q")
      cast("w")
      near(modifier(11,"speed"), 1.08*1.85)
      near(modifier(11,"reloadTime"), 0.68)
      advance(30)
      local base = modifier(21,"reloadTime")
      cast("q", 2)
      near(modifier(11,"reloadTime"), 0.68*0.8)
      near(modifier(21,"reloadTime"), base*0.8)
      for _,id in ipairs({22,31,41}) do near(modifier(id,"reloadTime"), 1) end
      advance(40)
      near(modifier(11,"speed"), 1.08)
      advance(50)
      near(modifier(11,"reloadTime"), 0.8)
      advance(30)
      near(modifier(11,"reloadTime"), 1)
    `);
  });

  it('slams nearby enemies only and restores movement when the slow ends', () => {
    runLuaFixture(match + `
      pick("juggernaut")
      cast("q")
      near(units[41].hp, 1000-380*1.24)
      near(units[42].hp, 2000-380*1.24)
      for _,id in ipairs({11,21,22,43,44}) do assert(not units[id].attacker) end
      near(modifier(41,"speed"), 0.60)
      advance(75)
      near(modifier(41,"speed"), 1)
    `);
  });

  it('applies the stronger of Bastion and Barrier only for its own duration', () => {
    runLuaFixture(match + `
      pick("juggernaut")
      pick("support", 2)
      cast("w")
      near(modifier(11,"speed"), 1.28)
      advance(30)
      cast("w", 2)
      near(incoming(11), 55)
      near(incoming(21), 65)
      for _,id in ipairs({22,31,41}) do near(incoming(id),100) end
      advance(75)
      near(incoming(11), 65)
      near(modifier(11,"speed"), 1.25)
      advance(30)
      near(incoming(11), 100)
      near(modifier(11,"speed"), 1)
    `);
  });

  it('heals allied commanders once each, limited by radius and max HP', () => {
    runLuaFixture(match + `
      pick("support")
      cast("q")
      near(units[11].hp,1440)
      near(units[21].hp,2000)
      for _,id in ipairs({22,31,41}) do near(units[id].hp,1000) end
    `);
  });

  it('casts Arcane Nova at the post-blink position', () => {
    runLuaFixture(match + `
      pick("mage")
      units[41].x, units[42].x = 1500, 900
      cast("w")
      near(units[11].x,1260)
      near(units[11].z,1000)
      cast("q")
      near(units[41].hp,1000-390*1.24)
      near(units[42].hp,2000)
    `);
  });

  it('scales Cull with target missing health and keeps Blood Rush during Barrier and level-up', () => {
    runLuaFixture(match + `
      pick("reaper")
      pick("support", 2)
      cast("q")
      near(units[41].hp,1000-280*1.24*1.5)
      near(units[42].hp,2000-280*1.24)
      local speed, reload = modifier(11,"speed"), modifier(11,"reloadTime")
      cast("w")
      cast("w", 2)
      near(modifier(11,"speed"),speed*1.35*1.25)
      near(modifier(11,"reloadTime"),reload*0.75)
      advance(30)
      levelUp()
      near(modifier(12,"speed"),speed*1.35*1.25)
      near(modifier(12,"reloadTime"),reload*0.75)
      advance(60)
      near(modifier(12,"speed"),speed*1.25)
      near(modifier(12,"reloadTime"),reload)
    `);
  });

  it('anchors Icefall at cast time, checking targets and applying a slow only at impact', () => {
    runLuaFixture(match + `
      pick("tempest")
      cast("q")
      units[11].x, units[41].x = 2000, 1000 -- caster moves and enemy dodges
      units[44].x = 1500 -- enters the strike area
      advance(23)
      near(units[42].hp,2000)
      near(modifier(42,"speed"),1)
      advance(1)
      near(units[42].hp,2000-320*1.24)
      near(units[44].hp,2000-320*1.24)
      assert(units[44].attacker == 11)
      for _,id in ipairs({22,41,43}) do assert(not units[id].attacker) end
      near(modifier(42,"speed"),0.65)
      advance(61)
      near(modifier(42,"speed"),1)
      near(units[42].hp,2000-320*1.24)
    `);
  });

  it('cancels Icefall if the caster dies before impact', () => {
    runLuaFixture(match + `
      pick("tempest")
      cast("q")
      gadget:UnitDestroyed(11,1,1)
      units[11] = nil
      advance(30)
      assert(not units[41].attacker)
    `);
  });

  it('keeps Icefall damage at cast level and credits the new commander after level-up', () => {
    runLuaFixture(match + `
      pick("tempest")
      cast("q")
      levelUp()
      advance(24)
      near(units[42].hp,2000-320*1.24)
      assert(units[42].attacker == 12)
    `);
  });

  it('snapshots Storm Prism for Icefall without boosting slow, normal attacks or D-Gun', () => {
    runLuaFixture(match + `
      pick("tempest")
      rules[1].moba_com_level = 4
      GG.Moba.GetTeamSpellPowerMult = function(team) return team == 1 and 1.22 or 1 end
      cast("q")
      near(incoming(41,1),100)
      near(incoming(41,2),142)
      GG.Moba.GetTeamSpellPowerMult = function() return 1 end -- sold during wind-up
      advance(24)
      near(units[42].hp,2000-320*1.36*1.22)
      near(modifier(42,"speed"),0.65)
      cast("w")
      near(units[42].hp,2000-320*1.36*1.22-160*1.36)
    `);
  });

  it('applies spell power once per Reprisal target while leaving healing unchanged', () => {
    runLuaFixture(match + `
      pick("marshal")
      GG.Moba.GetTeamSpellPowerMult = function(team) return team == 1 and 1.22 or 1 end
      cast("w")
      near(units[41].hp,1000-255*1.24*1.22)
      near(units[42].hp,2000-255*1.24*1.22)
      near(units[11].hp,1160)
    `);
  });

  it('hits enemies at Frost Step arrival but not at departure', () => {
    runLuaFixture(match + `
      pick("tempest")
      units[41].x, units[42].x = 1300, 950
      cast("w")
      near(units[11].x,1195)
      near(units[41].hp,1000-160*1.24)
      near(units[42].hp,2000)
      assert(not units[21].attacker and not units[43].attacker)
    `);
  });

  it('rejects a blocked Frost Step without spending mana, interrupting Recall or damaging enemies', () => {
    runLuaFixture(match + `
      pick("tempest")
      Spring.TestMoveOrder = function() return false end
      cast("recall")
      cast("w")
      near(units[11].x,1000)
      assert(mana[1] == 1000 and rules[1].moba_cd_w_frame == 0)
      assert(rules[1].moba_recall_end_frame == 180)
      assert(not units[41].attacker and not units[42].attacker)
    `);
  });

  it.each([0, 2, 5])('limits Reprisal healing to four valid hits against %i targets', count => {
    runLuaFixture(match + `
      pick("marshal")
      units[41].x, units[42].x = 1500, 1500
      for i=1,${count} do spawn(50+i,4,2,80) end
      cast("w")
      near(units[11].hp,1000+80*math.min(4,${count}))
      for i=1,${count} do near(units[50+i].hp,2000-255*1.24) end
      assert(not units[43].attacker and not units[21].attacker)
    `);
  });

  it('finishes Reprisal and heals the replacement commander if the first kill levels up Marshal', () => {
    runLuaFixture(match + `
      pick("marshal")
      units[41].hp = 1
      local hit = Spring.AddUnitDamage
      Spring.AddUnitDamage = function(id,...)
        hit(id,...)
        if units[id].hp <= 0 then levelUp() end
      end
      cast("w")
      assert(units[42].attacker == 12)
      near(units[12].hp,1160)
    `);
  });

  it('resets even small combat XP gains before BAR reapplies Marshal’s max HP', () => {
    runLuaFixture(match + `
      pick("marshal")
      -- Recoil recomputes HP on every XP gain. The attributes gadget can
      -- restore class HP at layer 1 only if a grade boundary was crossed.
      local expected = 2200 * config.classes.marshal.stats.healthMult
      local xp, maxHp, dirty = 0, expected, false
      local function setXp(id, nextXp)
        assert(id == 11)
        if math.floor(nextXp / xpGrade) ~= math.floor(xp / xpGrade) then
          dirty = true
          gadget:UnitExperience(id,1,1,nextXp,xp)
        end
        xp, maxHp = nextXp, 2200 * (1 + 2.5 * nextXp / (1 + nextXp))
      end
      Spring.SetUnitExperience = setXp
      setXp(11, 0.00161215) -- measured Reprisal hit
      assert(xp > 0 and maxHp < expected)
      gadget:UnitExperience(22,2,2,1,0) -- minion XP is untouched
      advance(1)
      assert(gadget:GetInfo().layer < 1 and xp == 0 and dirty)
      near(2200 * modifier(11, "maxHealth"), expected)
    `);
  });

  it('gates D-Gun, reports its reload and scales damage by level and target type', () => {
    runLuaFixture(match + `
      pick("reaper")
      assert(registered[CMD.MANUALFIRE] and registered[CMD.MOVE])
      assert(not gadget:AllowCommand(11,1,1,CMD.MANUALFIRE))
      rules[1].moba_com_level = 4
      assert(gadget:AllowCommand(11,1,1,CMD.MANUALFIRE))
      near(incoming(41,2),142)
      near(incoming(42,2),142*0.75)
      near(incoming(43,2),142*0.15)
      near(incoming(44,2),142*0.40)
      Spring.GetUnitWeaponState = function(id,slot,key)
        if id == 11 and slot == 2 then return key == "reloadFrame" and 40 or 18.03 end
      end
      advance(10)
      assert(rules[1].moba_cd_r_frame == 40 and rules[1].moba_cd_r_duration == 541)
      advance(30)
      assert(rules[1].moba_cd_r_frame == 0)
    `);
  });

  it('interrupts Recall on a cast and teleports only after the full next channel', () => {
    runLuaFixture(match + `
      pick("marshal")
      cast("recall")
      assert(rules[1].moba_recall_end_frame == 180)
      cast("q")
      assert(rules[1].moba_recall_end_frame == 0)
      advance(15)
      cast("recall")
      advance(179)
      near(units[11].x,1000)
      advance(1)
      near(units[11].x,500)
      near(units[11].z,500)
    `);
  });
});
