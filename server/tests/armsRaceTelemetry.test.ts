import { expect, it } from 'vitest';
import { parseLuaTelemetryMessage } from '../src/orchestrator/matchReportingSession.js';
import { runLuaFixture } from './luaFixture.js';

it('tags the final unit report with the shared era and excludes Gaia', () => {
  runLuaFixture(`
    gadget, GG = {}, {}
    gadgetHandler = { IsSyncedCode = function() return true end }
    local packet
    function SendToUnsynced(key, json)
      assert(key == "WR_TelemetryPayload")
      packet = json
    end
    Spring = {
      GetModOptions = function() return {wr_armsrace="1"} end,
      GetTeamList = function() return {2,1,0} end,
      GetGaiaTeamID = function() return 2 end,
      GetGameFrame = function() return 27000 end,
      GetGameRulesParam = function(key) assert(key=="wr_ar_era") return 4 end,
      AreTeamsAllied = function(a,b) return a==b end,
    }
    dofile("mutators/features/telemetry/luarules/gadgets/zzz_wr_telemetry.lua")
    gadget:Initialize()
    gadget:UnitFinished(11,1,0)
    gadget:UnitDestroyed(12,1,1,11,1,0)
    gadget:GameOver({0})
    assert(packet:find('"gameMode":"armsrace"',1,true))
    assert(packet:find('"armsRaceEra":4',1,true))
    assert(packet:find('"units":[{"finished":1,"kills":1,"lost":0,"team":0},{"finished":0,"kills":0,"lost":1,"team":1}]',1,true))
  `);
});

it('bounds participant counts and era values in client reports', () => {
  const wire = (teams: number, armsRaceEra: number) => 'WR_TELEMETRY:' + JSON.stringify({
    gameMode: 'armsrace', gameFrame: 45000, armsRaceEra,
    extra: { units: Array.from({ length: teams }, (_, team) => ({ team, finished: 1, lost: 0, kills: 0 })) },
  });
  expect(parseLuaTelemetryMessage(wire(16, 6), 'armsrace')).toMatchObject({ teamCount: 16, armsRaceEra: 6 });
  expect(parseLuaTelemetryMessage(wire(17, 6), 'armsrace')).toBeNull();
  expect(parseLuaTelemetryMessage(wire(2, 7), 'armsrace')?.armsRaceEra).toBeUndefined();
  expect(parseLuaTelemetryMessage(wire(2, 6), 'standard')).toBeNull();
});
