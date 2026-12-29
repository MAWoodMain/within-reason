import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import { isUnitEnabledForMode, RTD_MODE_PACK_ID as packId } from '@within-reason/shared';
import { MutatorService } from '../src/mutators/index.js';
import { MODE_PACK_IDS } from '../src/mutators/modePacks.js';
import { runLuaFixture } from './luaFixture.js';

describe('Reverse Tower Defense archive', () => {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-rtd-'));
  afterAll(() => fs.rmSync(cacheDir, { recursive: true, force: true }));
  const options = { mutatorsDirs: [path.resolve(import.meta.dirname, '../../mutators')], cacheDir };
  const baseGameType = 'Beyond All Reason test-1';
  const service = new MutatorService(options);
  const build = () => service.buildModeArchiveForGameType(packId, baseGameType, 'alpha', [], 'rtd');

  it('reserves the pack for its own mode and keeps the roster fixed, even after a cache hit', () => {
    expect(MODE_PACK_IDS.rtd).toBe(packId);
    expect(service.listCatalog().find(p => p.id === packId)).toMatchObject({ kind: 'mode', units: [] });
    expect(service.listUnits('rtd')).toEqual([]);
    expect(isUnitEnabledForMode({ modes: ['rtd'] }, 'rtd')).toBe(false);
    build();
    expect(() => service.resolveUnitIdsForPacks([packId])).toThrow(/cannot be added as a unit pack/);
    expect(() => service.buildPackForGameType(packId, baseGameType, 'alpha', 'td')).toThrow(/reverse tower defense/i);
    expect(() => service.buildPackForGameType('tower-defense', baseGameType, 'alpha', 'rtd')).toThrow(/reverse tower defense/i);
    expect(() => service.buildStandardMutatorForGameType({
      baseGameType, roomId: 'alpha', gameMode: 'rtd', featureIds: ['telemetry'],
    })).toThrow(/reverse tower defense/i);
    expect(() => service.buildModeArchiveForGameType(
      packId, baseGameType, 'alpha', ['zzz_test_prism_tank'],
    )).toThrow(/not enabled for game mode "rtd"/);
  });

  it('rebuilds the identical archive on download with the correct room URL', () => {
    const first = build();
    const second = new MutatorService(options).getBuiltArchive(packId, baseGameType, 'beta');
    expect(second?.buffer.equals(first.buffer)).toBe(true);
    expect(second?.spec.downloadUrl).toBe('/api/rooms/beta/mutators/reverse-td.sdz');
  });

  it('ships loadable scripts with the BAR dependency, HUD, simulation and telemetry', () => {
    const root = path.join(cacheDir, 'unpacked');
    execFileSync('unzip', ['-q', build().archivePath, '-d', root]);
    const files = fs.readdirSync(root, { recursive: true, encoding: 'utf8' })
      .map(file => file.split(path.sep).join('/'));
    expect(files).not.toContain('pack.json');
    expect(files).not.toContain('units');
    expect(files).toEqual(expect.arrayContaining([
      'luarules/gadgets/zzz_rtd.lua',
      'luarules/configs/zzz_rtd_combat.lua',
      'luarules/configs/zzz_rtd_game.lua',
      'luarules/configs/zzz_rtd_auto.lua',
      'luaui/widgets/gui_wr_rtd.lua',
      'luaui/widgets/gui_wr_rtd_field.lua',
      'luaui/widgets/gui_wr_rtd_bridge.lua',
      'luarules/gadgets/zzz_wr_telemetry.lua',
      'luaui/widgets/gui_wr_bug_report.lua',
    ]));
    const scripts = files.filter(file => file.endsWith('.lua'));
    runLuaFixture(`
      local root = ${JSON.stringify(root + '/')}
      for _, file in ipairs({${scripts.map(f => JSON.stringify(f)).join(',')}}) do
        assert(loadfile(root .. file))
      end
      local info = dofile(root .. 'modinfo.lua')
      assert(info.depend[1] == "${baseGameType}")
      assert(info.shortName == "BYAR")
    `);
  });
});
