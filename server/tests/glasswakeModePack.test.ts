import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import { CUSTOM_FACTIONS, GLASSWAKE_MODE_PACK_ID as packId } from '@within-reason/shared';
import { hasValidImageMagic, MutatorService, parseS3oHeader } from '../src/mutators/index.js';
import { runLuaFixture } from './luaFixture.js';

const mutatorsDir = path.resolve(import.meta.dirname, '../../mutators');
const baseGameType = 'Beyond All Reason test-1';
const creatures = ['bell', 'bulwark', 'crown', 'kite', 'skip'].map(name => `zzz_gw_${name}`);

describe('Glasswake mode archive', () => {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-glasswake-'));
  afterAll(() => fs.rmSync(cacheDir, { recursive: true, force: true }));
  const options = { mutatorsDirs: [mutatorsDir], cacheDir };
  const service = new MutatorService(options);
  const build = () => service.buildModeArchiveForGameType(packId, baseGameType, 'alpha', [], 'glasswake');

  it('keeps all five creatures private to the mode', () => {
    const pack = service.listCatalog().find(p => p.id === packId);
    expect(pack?.kind).toBe('mode');
    expect(pack?.units.map(u => u.id).sort()).toEqual(creatures);
    expect(service.listUnits('glasswake').map(u => u.id)).toEqual(CUSTOM_FACTIONS.map(f => f.commander).sort());
    expect(service.listUnits().filter(u => creatures.includes(u.id))).toEqual([]);
    expect(() => service.resolveUnitIdsForPacks([packId])).toThrow(/glasswake/i);
    expect(() => service.validateUnitIds(['zzz_gw_crown'], 'standard')).toThrow(/unknown custom unit/i);
  });

  it('rejects custom units and mismatched packs even with a warm cache', () => {
    build();
    expect(() => service.buildModeArchiveForGameType(
      packId, baseGameType, 'alpha', ['zzz_test_prism_tank'], 'glasswake',
    )).toThrow(/glasswake/i);
    expect(() => service.buildPackForGameType(packId, baseGameType, 'alpha', 'standard')).toThrow(/glasswake/i);
    expect(() => service.buildPackForGameType('tower-defense', baseGameType, 'alpha', 'glasswake')).toThrow(/glasswake/i);
    expect(() => service.buildStandardMutatorForGameType({
      baseGameType, roomId: 'alpha', gameMode: 'glasswake', featureIds: ['telemetry'],
    })).toThrow(/glasswake/i);
  });

  it('rebuilds identical bytes through the download fallback with a room-specific URL', () => {
    const first = build();
    const second = new MutatorService(options).getBuiltArchive(packId, baseGameType, 'beta');
    expect(second?.buffer.equals(first.buffer)).toBe(true);
    expect(second?.spec.sha256).toBe(createHash('sha256').update(first.buffer).digest('hex'));
    expect(second?.spec.downloadUrl).toBe('/api/rooms/beta/mutators/glasswake.sdz');
    expect(first.spec.downloadUrl).toBe('/api/rooms/alpha/mutators/glasswake.sdz');
  });

  it('loads the shipped UnitDefs and checks their scripts, art, game rules and HUD', () => {
    const { archivePath } = build();
    const root = path.join(cacheDir, 'unpacked');
    execFileSync('unzip', ['-q', archivePath, '-d', root]);
    const files = fs.readdirSync(root, { recursive: true, encoding: 'utf8' })
      .map(file => file.split(path.sep).join('/'));
    expect(files).not.toContain('pack.json');
    expect(files).toEqual(expect.arrayContaining([
      'luarules/gadgets/zzz_gw_director.lua',
      'luarules/configs/zzz_gw_waves.lua',
      'luarules/configs/zzz_gw_voting.lua',
      'luaui/widgets/gui_glasswake.lua',
      'luarules/gadgets/zzz_wr_telemetry.lua',
      'luaui/widgets/gui_wr_bug_report.lua',
      'effects/zzz_gw_resonance.lua',
    ]));
    expect(files.filter(f => f.startsWith('units/')).sort()).toEqual(creatures.map(id => `units/${id}.lua`));

    const read = (name: string) => fs.readFileSync(path.join(root, name));
    const { units } = JSON.parse(read('language/en/zzz_gw_units.json').toString());
    for (const id of creatures) {
      expect(units.names[id]).toBeTruthy();
      expect(units.descriptions[id]).toBeTruthy();
      const header = parseS3oHeader(read(`objects3d/${id}.s3o`));
      if (!header.ok) throw new Error(`${id}: ${header.error}`);
      for (const asset of [`unittextures/${header.tex1}`, `unittextures/${header.tex2}`, `unitpics/${id}.png`]) {
        expect(hasValidImageMagic(asset, read(asset)), asset).toBe(true);
      }
    }

    // Resolve includes only from the exported .sdz to catch missing dependencies.
    const luaFiles = files.filter(f => f.endsWith('.lua'));
    runLuaFixture(`
      local root = ${JSON.stringify(root + '/')}
      local function readLua(file) return dofile(root .. file) end
      VFS = { Include = readLua }
      function include(file) return readLua("scripts/" .. file) end
      function piece(...) return ... end
      for _, file in ipairs({${luaFiles.map(f => JSON.stringify(f)).join(',')}}) do
        assert(loadfile(root .. file))
      end
      assert(readLua('modinfo.lua').depend[1] == "${baseGameType}")
      local effects = readLua('effects/zzz_gw_resonance.lua')
      for _, id in ipairs({${creatures.map(id => JSON.stringify(id)).join(',')}}) do
        local unit = assert(readLua('units/' .. id .. '.lua')[id], id)
        assert(unit.objectname == id .. '.s3o', id)
        assert(unit.buildpic == id .. '.png', id)
        assert(unit.script == id .. '.lua', id)
        script = {}
        include(unit.script)
        assert(script.AimWeapon1 and script.QueryWeapon1() and script.AimFromWeapon1(), id)
        assert(unit.health > 0 and unit.speed > 0 and #unit.weapons > 0, id)
        for _, slot in ipairs(unit.weapons) do
          local weapon = assert(unit.weapondefs[slot.def:lower()], id .. ' missing weapon ' .. slot.def)
          if weapon.explosiongenerator then
            assert(effects[weapon.explosiongenerator:match('^custom:(.*)')], id .. ' missing effect')
          end
        end
      end
    `);
  });
});
