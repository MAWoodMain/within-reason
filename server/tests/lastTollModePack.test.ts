import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { LAST_TOLL_COMMANDER_ID as cantor, LAST_TOLL_MODE_PACK_ID as pack } from '@within-reason/shared';
import { MutatorService } from '../src/mutators/index.js';
import { runLuaFixture } from './luaFixture.js';

describe('Last Toll campaign archive', () => {
  const options = {
    cacheDir: fs.mkdtempSync(path.join(os.tmpdir(), 'wr-last-toll-')),
    mutatorsDirs: [path.resolve(import.meta.dirname, '../../mutators')],
  };
  afterAll(() => fs.rmSync(options.cacheDir, { recursive: true, force: true }));
  const service = new MutatorService(options);
  const game = 'Beyond All Reason test-1';
  const build = (units?: string[]) => service.buildModeArchiveForGameType(pack, game, 'alpha', units, 'lasttoll');
  const files = (archive: string) => execFileSync('unzip', ['-Z1', archive], { encoding: 'utf8' }).split('\n');

  it('always includes the complete Order and keeps a stable download across room rebuilds', () => {
    const first = build([cantor]);
    expect(first.spec.id).toBe(pack);
    expect(build([]).spec.sha256).toBe(first.spec.sha256);
    const rebuilt = new MutatorService(options).getBuiltArchive(pack, game, 'beta');
    expect(rebuilt?.spec.sha256).toBe(first.spec.sha256);
    expect(rebuilt?.spec.downloadUrl).toBe('/api/rooms/beta/mutators/lasttoll.sdz');
    const paths = files(first.archivePath);
    expect(paths).toEqual(expect.arrayContaining([
      'luarules/configs/zzz_lt_timing.lua',
      'units/zzz_votive_commander.lua', 'gamedata/zzz_votive_plans.lua', 'units/zzz_lt_assets.lua',
      'luarules/gadgets/zzz_wr_factions.lua', 'luarules/gadgets/zzz_lt_faction.lua',
      'luaui/widgets/gui_factionpicker.lua', 'luarules/gadgets/zzz_wr_telemetry.lua',
    ]));
    expect(paths).not.toContain('luarules/gadgets/zzz_tier_start.lua');
    expect(paths).not.toContain('luarules/gadgets/zzz_mutator_buildoptions.lua');
  });

  it('keeps one-offs out of other modes and rejects mismatched packs even with a warm cache', () => {
    build();
    expect(service.listUnits('lasttoll').map(u => u.id)).toEqual([cantor]);
    expect(service.listUnits().some(u => u.id.startsWith('zzz_lt_'))).toBe(false);
    expect(() => service.resolveUnitIdsForPacks([pack])).toThrow(/mode pack/i);
    expect(() => build([cantor, 'zzz_column_marshal'])).toThrow(/not enabled/);
    expect(() => build(['zzz_lt_suit'])).toThrow(/unknown custom unit/i);
    expect(() => service.buildPackForGameType(pack, game, 'alpha', 'standard')).toThrow(/Last Toll/i);
    expect(() => service.buildPackForGameType('tower-defense', game, 'alpha', 'lasttoll')).toThrow(/Last Toll/i);
    expect(() => service.buildStandardMutatorForGameType({
      baseGameType: game, roomId: 'alpha', gameMode: 'lasttoll', unitIds: [cantor],
    })).toThrow(/Last Toll/i);
    const ordinary = service.buildStandardMutatorForGameType({
      baseGameType: game, roomId: 'alpha', gameMode: 'standard', unitIds: [cantor],
    });
    expect(files(ordinary.archivePath).filter(file => /zzz_lt_|gui_factionpicker/.test(file))).toEqual([]);
  });
});

it('locks humans and allied NullAI to the High Cantor before the regular BAR spawn', () => {
  runLuaFixture(`
    GG = {}
    gadgetHandler = {IsSyncedCode = function() return true end, RemoveGadget = function() end}
    UnitDefNames = {zzz_votive_commander = {id = 99, customParams = {wr_faction = "The Order of the Last Toll"}}}
    local rules = {[0]={}, [1]={}}
    Spring = {
      GetGameFrame = function() return 0 end,
      GetSideData = function() return {{startUnit = "zzz_votive_commander"}} end,
      GetTeamList = function(ally) return ally == 0 and {0,1} or {0,1,2,3} end,
      GetGaiaTeamID = function() return 3 end,
      GetTeamInfo = function(team) return team,0,false,team ~= 0,"Armada" end,
      SetTeamRulesParam = function(team, key, value) rules[team][key] = value end,
    }
    gadget = {}
    dofile("mutators/last-toll/luarules/gadgets/zzz_lt_faction.lua")
    local lock = gadget
    gadget = {}
    dofile("mutators/features/factions/luarules/gadgets/zzz_wr_factions.lua")
    assert(lock:GetInfo().layer < 0 and gadget:GetInfo().layer > 0)
    lock:Initialize()
    for _, rule in pairs(rules) do rule.startUnit = 1 end -- BAR's layer 0 default
    gadget:Initialize()
    assert(lock:RecvLuaMsg("changeStartUnit1", 0))
    assert(not lock:RecvLuaMsg("ready", 0))
    for _, rule in pairs(rules) do
      assert(rule.startUnit == 99 and rule.validStartUnits == "99")
    end
    lock:GameStart()
    gadget:GameStart()
    assert(not GG.wrForcedStartUnits)
    assert(dofile("mutators/last-toll/luaui/widgets/gui_factionpicker.lua") == false)
  `);
});
