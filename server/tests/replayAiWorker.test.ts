import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

it('attaches replay AIs with defaults and warns once for nonempty legacy options', () => {
  runLuaFixture(`
    local frame, messages, commands = 11, {}, {}
    widget = {}
    Spring = {
      GetGameFrame = function() return frame end,
      GetMyPlayerID = function() return 1 end,
      GetMyAllyTeamID = function() return 0 end,
      GetTeamInfo = function() return nil,1,false,false,nil,0 end,
      Echo = function(message) messages[#messages + 1] = message end,
      SendCommands = function(cmd) commands[#commands + 1] = cmd end,
    }
    VFS = {LoadFile=function() return [[{"targetFrame":12,"assignments":[
      {"teamId":1,"aiShortName":"BARb","aiVersion":"stable","name":"Team One","options":{"profile":"ignored"}},
      {"teamId":2,"aiShortName":"BARb","options":{}},
      {"teamId":3,"aiShortName":"BARb"}
    ]}]] end}
    dofile("ai-worker/LuaUI/Widgets/within_reason_ai_worker.lua")
    widget:Initialize()
    widget:Update()
    assert(#commands == 0)
    frame = 12
    widget:GameFrame(frame)
    widget:Update()
    assert(#commands == 3 and commands[1] == "aicontrol 1 BARb stable Team_One")
    assert(commands[2] == "aicontrol 2 BARb" and commands[3] == "aicontrol 3 BARb")
    local warnings = 0
    for _, line in ipairs(messages) do
      assert(not line:find("ignored"))
      if line:find("default AI options") then warnings = warnings + 1 end
    end
    assert(warnings == 1)
  `);
});
