import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

const combat = `
  local C = dofile("mutators/reverse-td/luarules/configs/zzz_rtd_combat.lua")
  local function fight(counts, formation, delay)
    local s = C.new(4, "normal", 1)
    local group = {lane=2, formation=formation or 1, delay=delay or 0, counts=counts}
    C.start(s, {{team=0, upgrades={0,0,0}, groups={group}}})
    return s
  end
`;

it('waits for delayed groups and deploys line, wedge and column at distinct intervals', () => {
  runLuaFixture(combat + `
    local last = {}
    for formation = 1, 3 do
      local s = fight({5}, formation, 12)
      for i=1,120 do C.step(s) end
      assert(#s.units == 0 and not s.done)
      C.step(s)
      assert(math.abs(s.units[1].y - 250) <= 5)
      while #s.units < 5 and not s.done do C.step(s) end
      assert(#s.units == 5)
      last[formation] = s.tick
    end
    assert(last[1] == 121 and last[2] > last[1] and last[3] > last[2])
  `);
});

it('protects nearby tanks with a shield without stacking two fields', () => {
  runLuaFixture(combat + `
    local function loss(shields)
      local s = fight({0,1,shields})
      for i=1,#s.towers-1 do C.setTower(s, i, 1) end
      repeat C.step(s) until s.units[1].hp < s.units[1].maxHp or s.done
      return s.units[1].maxHp - s.units[1].hp
    end
    local base, one, two = loss(0), loss(1), loss(2)
    assert(base > one and one == two and one > 0)
  `);
});

it('EMP disables adjacent batteries and a surviving transport unloads behind the last line', () => {
  runLuaFixture(combat + `
    for _, kind in ipairs({6,7}) do
      local s = fight({[kind]=1})
      for i=1,#s.towers-1 do C.setTower(s, i, 3) end
      local disabled = 0
      while not s.done and #s.units < 2 and disabled == 0 do
        C.step(s)
        for _, t in ipairs(s.towers) do
          if t.stun > 0 then disabled = disabled + 1 end
        end
      end
      if kind == 6 then
        assert(disabled >= 2 and s.events[1].kind == "emp")
      else
        assert(s.units[1].hp == 0 and #s.units == 4)
        assert(s.units[2].kind == 2 and s.units[3].kind == 1 and s.units[4].kind == 1)
        for i=2,4 do assert(s.units[i].x > s.towers[1].x) end
      end
    end
  `);
});

it('replays identical plans in lockstep and grants one bounty per tower, excluding the core', () => {
  runLuaFixture(combat + `
    local a, b = fight({1,2,1,2}), fight({1,2,1,2})
    for tick=1,C.timeLimit*10 do
      C.step(a)
      C.step(b)
      assert(a.done == b.done and a.won == b.won and #a.events == #b.events)
      local destroyed = 0
      for i,t in ipairs(a.towers) do
        assert(t.hp == b.towers[i].hp)
        if i < #a.towers and t.hp == 0 then destroyed = destroyed + 1 end
      end
      assert(a.kills == destroyed)
      if a.done then break end
    end
    assert(a.done and a.kills > 0 and a.won == (a.towers[#a.towers].hp == 0))
  `);
});
