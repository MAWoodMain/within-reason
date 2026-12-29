import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

const fixture = `
  VFS = {Include=function(file) return dofile("mutators/reverse-td/" .. file) end}
  local game = VFS.Include("luarules/configs/zzz_rtd_game.lua")
  local C = VFS.Include("luarules/configs/zzz_rtd_combat.lua")
  local s
  local function send(team, command)
    return game.action(s, team, "rtd:" .. command)
  end
  local function advance()
    local phase = s.phase
    for i=1,600 do
      local winners = game.tick(s)
      if phase ~= s.phase or winners then return winners end
    end
    error("stuck in " .. phase)
  end
`;

it('rejects illegal plans, refunds only real spending and locks purchases at launch', () => {
  runLuaFixture(fixture + `
    s = game.new({}, {"One", "Two"})
    local p = s.players[1]
    assert(not send(2, "auto"))
    for _, msg in ipairs({"buy:0:1", "buy:1:0", "buy:1:3", "buy:3:7", "buy:2:2extra",
        "sell:1:1", "delay:1:-1", "delay:1:13", "lane:1:4", "formation:2:0",
        "clear:4", "tower:1:2", "upgrade:2", "ready:1", "buy:2:9999999999999999999"}) do
      assert(not send(0, msg), msg)
    end
    assert(p.budget == C.budget(1))
    for i=1,4 do assert(send(0, "buy:2:2")) end
    assert(not send(0, "buy:2:2"))
    assert(send(0, "ready") and not send(0, "clear:2"))
    assert(send(0, "ready") and send(0, "clear:2"))
    assert(p.budget == C.budget(1) and p.groups[2].counts[2] == 0)
    advance()
    assert(s.phase == "fight" and p.budget < C.units[1].cost and not send(0, "auto"))
  `);
});

it('keeps bounties and specialist unlocks across a retry without duplicating upgrades', () => {
  runLuaFixture(fixture + `
    s = game.new({rtd_difficulty="easy"}, {"One"})
    local p = s.players[1]
    assert(send(0, "auto") and send(0, "ready"))
    advance()
    advance()
    local kills = s.battle.kills
    assert(s.battle.won and kills > 0)
    advance()
    assert(s.round == 2 and p.budget == C.budget(2) + kills*C.bounty)
    assert(send(0, "upgrade:1") and not send(0, "upgrade:1"))
    for lives=2,0,-1 do
      assert(p.points == 0 and p.upgrades[1] == 1 and s.round == 2)
      assert(send(0, "buy:1:3") and send(0, "ready"))
      advance()
      advance()
      assert(s.lives == lives)
      local result = advance()
      if lives == 0 then assert(result[1] == 1) end
    end
  `);
});

it('gives all seats equal budgets within a cycle and ends endless versus after three shutouts', () => {
  runLuaFixture(fixture + `
    s = game.new({rtd_style="versus", rtd_length="endless"}, {"One","Two","Three"})
    for turn=1,9 do
      assert(s.architect == (turn-1)%3)
      assert(s.holds == math.floor((turn-1)/3))
      for _, p in ipairs(s.players) do
        assert(p.budget == s.players[1].initial)
        if p.team == s.architect then
          assert(not send(p.team,"tower:" .. #s.battle.towers .. ":1"))
          assert(not send(p.team,"tower:1:4"))
          assert(send(p.team,"tower:1:3") and not send(p.team,"auto"))
        else
          assert(send(p.team,"buy:1:1"))
        end
        assert(send(p.team,"ready"))
      end
      advance()
      advance()
      local winners = advance()
      if turn == 9 then assert(#winners == 0 and s.holds == 3) end
    end
  `);
});
