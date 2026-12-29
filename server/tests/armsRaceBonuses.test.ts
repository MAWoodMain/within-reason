import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

const setup = `
  Game = { gameSpeed = 30 }
  VFS = { Include = function(path) return dofile("mutators/arms-race/" .. path) end }
  local choices = {}
  local effects = VFS.Include("luarules/utilities/zzz_arms_race_effects.lua")({1, 3, 4}, choices)
`;

it('stacks permanent effects by era and changes owners without creating reclaim profit', () => {
  runLuaFixture(setup + `
    local gun = { weaponDef=1 }
    WeaponDefs = { {} }
    UnitDefs = {
      { weapons={gun} },
      { weapons={gun}, isImmobile=true, isBuilder=true },
      { weapons={gun} },
    }
    -- Model the BAR attribute API: overwrite or remove one named factor.
    local modifiers = {}
    local function set(id, attr, factor, source)
      local key = id .. attr
      modifiers[key] = modifiers[key] or {}
      modifiers[key][source] = factor
    end
    local function check(id, attr, expected)
      local product = 1
      for _, factor in pairs(modifiers[id .. attr] or {}) do product = product * factor end
      assert(math.abs(product - expected) < 0.00001, id .. " " .. attr .. " = " .. product)
    end
    GG = { UnitAttributes = {
      SetUnitModifier=set, WEAPON_ALL=0,
      SetUnitWeaponModifier=function(id, slot, ...) assert(slot == 0) set(id, ...) end,
    } }
    local income, dead = {}, {}
    Spring = {
      GetTeamUnits=function(team) return ({ {11,12,13,14}, {21,22}, {31,32} })[team] end,
      GetUnitDefID=function(id) return math.min(3, id % 10) end,
      GetUnitIsBeingBuilt=function(id) return id == 13 end,
      GetTeamInfo=function(team) return team, 0, dead[team] end,
      AddTeamResource=function(team, kind, amount)
        income[team .. kind] = (income[team .. kind] or 0) + amount
      end,
    }

    -- Each team picks its own column on all five cards.
    for team = 1, 3 do
      choices[team] = {}
      for era = 2, 6 do
        choices[team][era] = team
        effects.Apply(team, era, team)
      end
    end
    check(11, "buildSpeed", 1)
    check(12, "buildSpeed", 1.2)
    check(11, "damage", 1.15)
    check(12, "damage", 1.15 * 1.15)
    check(13, "metalCost", 0.85)
    check(13, "energyCost", 0.85)
    check(14, "metalCost", 1) -- already complete
    check(21, "maxHealth", 1.1 * 1.2)
    check(22, "maxHealth", 1.2)
    check(31, "losRadius", 1.12)
    check(31, "maxWeaponRange", 1.1)
    check(31, "reloadTime", 0.9)
    check(32, "reloadTime", 1)
    check(32, "maxHealth", 1.2)
    check(32, "buildSpeed", 1.3)

    effects.UnitCreated(40, 3, 1)
    check(40, "metalCost", 0.85)
    check(40, "damage", 1.15)
    effects.UnitGiven(40, 3, 2, 1)
    check(40, "metalCost", 0.85)
    check(40, "damage", 1)
    check(40, "maxHealth", 1.1 * 1.2)
    effects.UnitGiven(40, 3, 1, 2)
    check(40, "maxHealth", 1)
    check(40, "damage", 1.15)

    effects.GameFrame(29)
    assert(not next(income))
    effects.GameFrame(30)
    assert(income["1metal"] == 4 and income["2metal"] == 20 and income["2energy"] == 350)
    dead[2] = true
    effects.GameFrame(60)
    assert(income["1metal"] == 8 and income["2metal"] == 20 and income["2energy"] == 350)
  `);
});

it('respects BAR shield downtime, activation, stun, capacity and ownership', () => {
  runLuaFixture(setup + `
    choices[1] = { [4]=2 }
    UnitDefs = { { weapons={ {weaponDef=1}, {weaponDef=2} } } }
    WeaponDefs = { {}, {shieldPower=1000} }
    local enabled, active, stunned, power = 0, true, false, 0
    GG = { Shields = { GetUnitShieldState = function() return enabled, power end } }
    Spring = {
      GetTeamInfo=function() return 1, 0, false end,
      GetUnitIsActive=function() return active end,
      GetUnitIsStunned=function() return stunned end,
      SetUnitShieldState=function(id, slot, value) assert(id == 5 and slot == 2) power = value end,
    }
    effects.UnitCreated(5, 1, 1)
    effects.GameFrame(30)
    assert(power == 0)
    enabled, power = 1, 950
    effects.GameFrame(60)
    assert(power == 980)
    active = false
    effects.GameFrame(90)
    active, stunned = true, true
    effects.GameFrame(120)
    assert(power == 980)
    stunned = false
    effects.GameFrame(150)
    assert(power == 1000)
    power = 500
    effects.UnitGiven(5, 1, 2, 1)
    effects.GameFrame(180)
    assert(power == 500)
    effects.UnitGiven(5, 1, 1, 2)
    effects.GameFrame(210)
    assert(power == 530)
    effects.UnitDestroyed(5)
    effects.GameFrame(240)
    assert(power == 530)
  `);
});
