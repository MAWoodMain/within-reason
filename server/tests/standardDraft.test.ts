import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

it('holds BAR draft messages across alliances and releases every player once in roster order', () => {
  const script = `
    Game = { startPosType = 2 }
    Spring = {
      GetModOptions = function() return { zzz_wr_draft_players = "0,2,10" } end,
      GetGameFrame = function() return 0 end,
    }
    local joined = {}
    local message = "i_have_joined_fair"
    gadget = {}
    gadgetHandler = {
      IsSyncedCode = function() return true end,
      RecvLuaMsg = function(self, msg, player)
        if gadget:RecvLuaMsg(msg, player) then return end
        assert(msg == message)
        joined[#joined + 1] = player
      end,
    }
    dofile("mutators/features/telemetry/luarules/gadgets/zzz_wr_draft.lua")
    assert(not gadget:RecvLuaMsg("joined_game", 0))
    gadgetHandler:RecvLuaMsg(message, 2)
    gadgetHandler:RecvLuaMsg(message, 1)
    gadgetHandler:RecvLuaMsg(message, 0)
    gadgetHandler:RecvLuaMsg(message, 0)
    assert(gadget:RecvLuaMsg("vote_wait_too_long", 0))
    assert(#joined == 0)
    gadgetHandler:RecvLuaMsg(message, 10)
    assert(table.concat(joined, ",") == "0,2,10")
    assert(not gadget:RecvLuaMsg("send_me_the_info_again", 2))
    assert(not gadget:RecvLuaMsg(message, 2))
  `;
  runLuaFixture(script);
});
