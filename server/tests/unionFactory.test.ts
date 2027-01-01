import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

it('opens the Union yard and runs both print heads until the line stops', () => {
  runLuaFixture(`
    local root = "mutators/units/zzz_union_foreman/"
    local roster = {
      sy = {customparams = {union_line = 1}, yardmap = "shipyard", waterline = 1},
      cs = {customparams = {}, script = "constructor"},
    }
    dofile(root .. "gamedata/zzz_union_factories.lua")(roster)
    assert(roster.cs.script == "constructor")
    local yard = roster.sy
    assert(yard.yardmap == "shipyard" and yard.waterline == 1)
    assert(yard.objectname == "zzz_union_sy.s3o" and yard.buildpic == "zzz_union_sy.png")

    local values, moves, thread, mask = {}, {}
    script, COB, z_axis = {}, {YARD_OPEN = 1, INBUILDSTANCE = 2}, 3
    function piece(name) return name end
    function SetSignalMask(id) mask = id end
    function Signal(id) if id == mask then thread = nil end end
    function StartThread(fn)
      thread = coroutine.create(fn)
      assert(coroutine.resume(thread))
    end
    WaitForMove = coroutine.yield
    function Move(name, axis, target)
      assert(axis == z_axis)
      moves[name] = target
    end
    Spring = {
      SetUnitNanoPieces = function(_, heads)
        assert(heads[1] == "nano1" and heads[2] == "nano2")
      end,
      UnitScript = {SetUnitValue = function(key, value) values[key] = value end},
    }
    dofile(root .. "scripts/" .. yard.script)
    script.Create()
    assert(script.QueryBuildInfo() == "pad")
    script.Activate()
    assert(values[1] == 1 and values[2] == 1)
    local first = moves.nano1
    assert(first ~= 0 and first == -moves.nano2)
    assert(coroutine.resume(thread))
    assert(moves.nano1 == -first and moves.nano2 == first)
    script.Deactivate()
    assert(not thread and moves.nano1 == 0 and moves.nano2 == 0)
    assert(values[1] == 0 and values[2] == 0)
  `);
});
