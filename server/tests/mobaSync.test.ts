import fs from 'node:fs';
import path from 'node:path';
import { it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

const gadgets = path.resolve(import.meta.dirname, '../../mutators/moba-rift/luarules/gadgets');

// Exercise the production lookup with opposite engine enumeration orders.
for (const name of ['shop', 'bot_ai', 'champions']) {
  it(`selects the same living commander after a morph in ${name}`, () => {
    const src = fs.readFileSync(path.join(gadgets, `zzz_moba_${name}.lua`), 'utf8');
    const lookup = src.match(/^(\t*)local function (findLivingCommander(?:ForTeam)?)\(teamID\)[\s\S]*?^\1end$/m);
    if (!lookup) throw new Error('Missing commander lookup');
    runLuaFixture(`
      local units
      local function spGetTeamUnits() return units end
      local function spGetUnitTeam(uid) return uid == 99 and 2 or 1 end
      local function isVisibleTeam() return true end
      local function isUnitAlive(uid) return uid ~= 1 end
      local function isEvolvingUnit(uid) return uid == 2 end
      local function isCommanderUnit(uid) return uid ~= 3 end
      local function isCommanderUnitDef(ud) return ud and ud.commander end
      local tableSort = table.sort
      local Spring = {
        GetTeamUnits = spGetTeamUnits, GetUnitTeam = spGetUnitTeam,
        GetUnitDefID = function(uid) return isCommanderUnit(uid) and 1 or 2 end,
      }
      local UnitDefs = { {commander=true}, {} }
      local S = { moba = { IsEvolvingUnit = isEvolvingUnit } }
      ${lookup[0]}
      for _, order in ipairs({{5, 4, 3, 2, 1}, {1, 2, 3, 4, 5}}) do
        units = order
        S.commanderByTeam = {[1] = 99}
        assert(${lookup[2]}(1) == 4)
      end
    `);
  });
}
