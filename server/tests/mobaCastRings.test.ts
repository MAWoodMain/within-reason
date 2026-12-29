import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

it('shows Icefall timing inside the hit radius and hides enemy effects in fog', () => {
  runLuaFixture(`
    local frame, vision, hidden = 60, false, false
    local callback, circles
    local root = "mutators/moba-rift/"
    VFS = { Include = function(file) return dofile(root .. file) end }
    Game = { gameSpeed = 30 }
    Spring = {
      GetModOptions = function() return { moba_mode = "1" } end,
      GetGameFrame = function() return frame end,
      GetGroundHeight = function() return 18 end,
      GetSpectatingState = function() return false, false end,
      GetMyTeamID = function() return 1 end,
      AreTeamsAllied = function(a,b) return a == b end,
      IsPosInLos = function() return vision end,
      IsGUIHidden = function() return hidden end,
    }
    gadget = {}
    gadgetHandler = {
      IsSyncedCode = function() return false end,
      AddSyncAction = function(_, name, fn)
        assert(name == "moba_cast_ring")
        callback = fn
      end,
      RemoveSyncAction = function() callback = nil end,
    }
    gl = {
      LineWidth = function() end, Color = function() end,
      DrawGroundCircle = function(x,y,z,r)
        assert(x == 100 and y == 18 and z == 300)
        circles[#circles+1] = r
      end,
    }
    dofile(root .. "luarules/gadgets/zzz_moba_champions.lua")
    gadget:Initialize()
    local function draw(f)
      frame, circles = f, {}
      gadget:GameFrame(frame)
      gadget:DrawWorld()
      return #circles
    end
    callback(nil, 2, "tempest", "q", 100, 300)
    assert(draw(60) == 0)
    vision = true
    assert(draw(72) == 2 and circles[1] == 235 and circles[2] == 117.5)
    assert(draw(84) == 2 and circles[2] <= 1)
    assert(draw(90) == 2 and circles[2] == 117.5)
    assert(draw(96) == 0)
    vision, hidden = false, true
    callback(nil, 1, "marshal", "q", 100, 300)
    assert(draw(97) == 0)
    hidden = false
    assert(draw(98) == 2 and circles[1] == 440)
    gadget:Shutdown()
    assert(not callback)
  `);
});
