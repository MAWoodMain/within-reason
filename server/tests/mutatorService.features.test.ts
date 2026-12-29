import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MutatorService,
  TELEMETRY_FEATURE_ID,
  TIER_START_FEATURE_ID,
} from '../src/mutators/index.js';
import { findRepoRoot } from '../src/orchestrator/matchRunner.js';
import { SCAV_MODE_PACK_ID, TD_MODE_PACK_ID } from '@within-reason/shared';
import { cleanups, createEnv } from './fixtures/mutators.js';

describe('Tier Start and telemetry features', () => {
  it('discovers mutators/features/tier-start separately from units/catalog and composes feature-only, unit-only, and merged standard archives', () => {
    const repoMutatorsDir = path.join(findRepoRoot(), 'mutators');
    const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-feat-cache-'));
    cleanups.push(() => fs.rmSync(cacheDir, { recursive: true, force: true }));

    const svc = new MutatorService({
      mutatorsDirs: [repoMutatorsDir],
      cacheDir,
      quietDiagnostics: true,
    });

    expect(TIER_START_FEATURE_ID).toBe('tier-start');
    expect(svc.hasFeaturePack(TIER_START_FEATURE_ID)).toBe(true);
    expect(svc.hasFeaturePack('does-not-exist')).toBe(false);
    expect(svc.hasFeaturePack('../evil')).toBe(false);

    // Features must never pollute listUnits() or listCatalog()
    const units = svc.listUnits();
    const catalog = svc.listCatalog();
    expect(units.some((u) => u.id.includes('tier_start') || u.id.includes('tier-start'))).toBe(false);
    expect(catalog.some((p) => p.id === TIER_START_FEATURE_ID)).toBe(false);

    const baseGameType = 'Beyond All Reason test-28000';

    const readZip = (archivePath: string) => {
      execFileSync('unzip', ['-t', archivePath], { stdio: 'pipe' });
      const pyOut = execFileSync(
        'python3',
        [
          '-c',
          'import json, sys, zipfile; zf=zipfile.ZipFile(sys.argv[1]); print(json.dumps({"names": zf.namelist(), "texts": {n: zf.read(n).decode("utf-8") for n in zf.namelist() if n.endswith((".lua", ".json"))}}))',
          archivePath,
        ],
        { encoding: 'utf8' },
      );
      return JSON.parse(pyOut) as {
        names: string[];
        texts: Record<string, string>;
      };
    };

    // 1. Feature-only composition -> custom-std-<hash>
    const featureOnly = svc.buildStandardMutatorForGameType({
      featureIds: [TIER_START_FEATURE_ID],
      baseGameType,
      roomId: 'room-feat-only',
    });
    expect(featureOnly.spec.id).toMatch(/^custom-std-[0-9a-f]{12}$/);
    expect(featureOnly.spec.fileName).toMatch(
      /^custom-std-[0-9a-f]{12}_[0-9a-f]{12}\.sdz$/,
    );

    const featOnlyZip = readZip(featureOnly.archivePath);
    expect([...featOnlyZip.names].sort()).toEqual([
      'luarules/configs/zzz_tier_start_config.lua',
      'luarules/gadgets/zzz_tier_start.lua',
      'luarules/gadgets/zzz_wr_draft.lua',
      'luarules/gadgets/zzz_wr_telemetry.lua',
      'luaui/widgets/gui_wr_bug_report.lua',
      'luaui/widgets/gui_wr_custom_unit_shape_fallback.lua',
      'modinfo.lua',
    ]);
    expect(featOnlyZip.texts['modinfo.lua']).toContain(`"${baseGameType}"`);
    expect(featOnlyZip.texts['modinfo.lua']).toContain('shortName = "BYAR",');
    expect(
      svc.getBuiltArchive(featureOnly.spec.id, baseGameType, 'room-lookup')?.spec
        .sha256,
    ).toBe(featureOnly.spec.sha256);
    expect(
      svc.getCachedArchiveById(featureOnly.spec.id, 'room-cached')?.spec.sha256,
    ).toBe(featureOnly.spec.sha256);

    // 2. Unit-only via buildStandardMutatorForGameType preserves custom-units-<hash>
    const unitsOnly = svc.buildStandardMutatorForGameType({
      unitIds: ['zzz_eco_t3_fusion_reactor'],
      baseGameType,
      roomId: 'room-units-only',
      gameMode: 'standard',
    });
    const legacyUnitsOnly = svc.buildComposedUnitsForGameType(
      ['zzz_eco_t3_fusion_reactor'],
      baseGameType,
      'room-units-only',
      'standard',
    );
    expect(unitsOnly.spec.id).toMatch(/^custom-units-[0-9a-f]{12}$/);
    expect(unitsOnly.spec.id).toBe(legacyUnitsOnly.spec.id);
    expect(unitsOnly.spec.sha256).toBe(legacyUnitsOnly.spec.sha256);

    // 3. Merged units + features -> single custom-std-<hash> containing both
    const mergedA = svc.buildStandardMutatorForGameType({
      unitIds: ['zzz_eco_t3_fusion_reactor'],
      featureIds: [TIER_START_FEATURE_ID],
      baseGameType,
      roomId: 'room-merged-a',
      gameMode: 'standard',
    });
    const mergedB = svc.buildStandardMutatorForGameType({
      unitIds: ['zzz_eco_t3_fusion_reactor', 'zzz_eco_t3_fusion_reactor'],
      featureIds: [TIER_START_FEATURE_ID, TIER_START_FEATURE_ID],
      baseGameType,
      roomId: 'room-merged-b',
      gameMode: 'standard',
    });
    expect(mergedA.spec.id).toMatch(/^custom-std-[0-9a-f]{12}$/);
    expect(mergedA.spec.id).toBe(mergedB.spec.id);
    expect(mergedA.spec.sha256).toBe(mergedB.spec.sha256);

    const mergedZip = readZip(mergedA.archivePath);
    expect(mergedZip.names).toContain('modinfo.lua');
    expect(mergedZip.names).toContain('units/zzz_eco_t3_fusion_reactor.lua');
    expect(mergedZip.names).toContain(
      'luarules/gadgets/zzz_mutator_buildoptions.lua',
    );
    expect(mergedZip.names).toContain(
      'language/en/zzz_within_reason_custom_units.json',
    );
    expect(mergedZip.names).toContain(
      'luarules/configs/zzz_tier_start_config.lua',
    );
    expect(mergedZip.names).toContain('luarules/gadgets/zzz_tier_start.lua');
    expect(mergedZip.texts['modinfo.lua']).toContain('shortName = "BYAR",');

    // 4. Rejects unknown feature IDs and empty unitIds+featureIds
    expect(() =>
      svc.buildStandardMutatorForGameType({
        featureIds: ['unknown-feature'],
        baseGameType,
        roomId: 'room-bad',
      }),
    ).toThrow(/feature/i);
    expect(() =>
      svc.buildStandardMutatorForGameType({
        unitIds: [],
        featureIds: [],
        baseGameType,
        roomId: 'room-empty',
      }),
    ).toThrow(/at least one/i);
    expect(() =>
      svc.buildStandardMutatorForGameType({
        baseGameType,
        roomId: 'room-omitted',
      }),
    ).toThrow(/at least one/i);
  });

  it('busts feature-pack cache on Lua edit and rejects unsafe feature-pack paths, collisions, and invalid Lua', () => {
    const { mutatorsDir, cacheDir } = createEnv();
    const baseGameType = 'Beyond All Reason test-28000';

    // Temp unit for collision & merged tests
    const unitDir = path.join(mutatorsDir, 'units', 'zzz_feat_test_unit');
    fs.mkdirSync(path.join(unitDir, 'units'), { recursive: true });
    fs.mkdirSync(path.join(unitDir, 'luarules', 'gadgets'), { recursive: true });
    fs.writeFileSync(
      path.join(unitDir, 'unit.json'),
      JSON.stringify({
        id: 'zzz_feat_test_unit',
        name: 'Feature Test Unit',
        kind: 'unit',
        category: 'ground',
        description: 'Temp test unit',
      }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(unitDir, 'units', 'zzz_feat_test_unit.lua'),
      'return { zzz_feat_test_unit = { health = 500 } }\n',
      'utf8',
    );
    fs.writeFileSync(
      path.join(unitDir, 'luarules', 'gadgets', 'zzz_shared_gadget.lua'),
      '-- unit gadget\n',
      'utf8',
    );

    // Valid temp feature pack (even if pack.json were ignored/absent, test normal feature)
    const featDir = path.join(mutatorsDir, 'features', 'custom-feat');
    fs.mkdirSync(path.join(featDir, 'luarules', 'gadgets'), { recursive: true });
    const featLuaPath = path.join(featDir, 'luarules', 'gadgets', 'zzz_custom_feat.lua');
    fs.writeFileSync(featLuaPath, 'local version = 1\nreturn version\n', 'utf8');

    const svc = new MutatorService({
      mutatorsDirs: [mutatorsDir],
      cacheDir,
      quietDiagnostics: true,
    });

    const build1 = svc.buildStandardMutatorForGameType({
      unitIds: ['zzz_feat_test_unit'],
      featureIds: ['custom-feat'],
      baseGameType,
      roomId: 'room-edit-1',
    });

    // Editing feature Lua file must invalidate cache and change archive ID + sha256
    fs.writeFileSync(featLuaPath, 'local version = 2\nreturn version\n', 'utf8');
    const build2 = svc.buildStandardMutatorForGameType({
      unitIds: ['zzz_feat_test_unit'],
      featureIds: ['custom-feat'],
      baseGameType,
      roomId: 'room-edit-2',
    });
    expect(build2.spec.id).not.toBe(build1.spec.id);
    expect(build2.spec.sha256).not.toBe(build1.spec.sha256);

    // Reject modinfo.lua inside feature pack
    const modinfoFeatDir = path.join(mutatorsDir, 'features', 'bad-modinfo');
    fs.mkdirSync(modinfoFeatDir, { recursive: true });
    fs.writeFileSync(path.join(modinfoFeatDir, 'modinfo.lua'), 'return {}\n', 'utf8');
    expect(() =>
      svc.buildStandardMutatorForGameType({
        featureIds: ['bad-modinfo'],
        baseGameType,
        roomId: 'room-bad-modinfo',
      }),
    ).toThrow(/modinfo\.lua/i);

    // Reject pack.json inside feature pack (and confirm listCatalog still ignores features/)
    const packJsonFeatDir = path.join(mutatorsDir, 'features', 'bad-packjson');
    fs.mkdirSync(packJsonFeatDir, { recursive: true });
    fs.writeFileSync(
      path.join(packJsonFeatDir, 'pack.json'),
      JSON.stringify({
        id: 'bad-packjson',
        name: 'Bad Pack',
        shortName: 'BP',
        version: 'v1',
        mutator: 'Bad',
        description: 'Should never appear in catalog',
        units: [],
      }),
      'utf8',
    );
    expect(svc.listCatalog().some((p) => p.id === 'bad-packjson')).toBe(false);
    expect(() =>
      svc.buildStandardMutatorForGameType({
        featureIds: ['bad-packjson'],
        baseGameType,
        roomId: 'room-bad-packjson',
      }),
    ).toThrow(/pack\.json/i);

    // Reject hidden files inside feature pack
    const hiddenFeatDir = path.join(mutatorsDir, 'features', 'bad-hidden');
    fs.mkdirSync(hiddenFeatDir, { recursive: true });
    fs.writeFileSync(path.join(hiddenFeatDir, '.secret.lua'), 'return {}\n', 'utf8');
    expect(() =>
      svc.buildStandardMutatorForGameType({
        featureIds: ['bad-hidden'],
        baseGameType,
        roomId: 'room-bad-hidden',
      }),
    ).toThrow(/hidden/i);

    // Reject symlink escaping feature dir
    const escapeTarget = path.join(mutatorsDir, 'outside-secret.txt');
    fs.writeFileSync(escapeTarget, 'secret\n', 'utf8');
    const symlinkFeatDir = path.join(mutatorsDir, 'features', 'bad-symlink');
    fs.mkdirSync(symlinkFeatDir, { recursive: true });
    fs.symlinkSync(escapeTarget, path.join(symlinkFeatDir, 'escaped.txt'));
    expect(() =>
      svc.buildStandardMutatorForGameType({
        featureIds: ['bad-symlink'],
        baseGameType,
        roomId: 'room-bad-symlink',
      }),
    ).toThrow(/outside|escape|symlink/i);

    // Reject path collision (case-insensitive) between unit and feature
    const collisionFeatDir = path.join(mutatorsDir, 'features', 'collide-feat');
    fs.mkdirSync(path.join(collisionFeatDir, 'luarules', 'gadgets'), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(collisionFeatDir, 'luarules', 'gadgets', 'ZZZ_SHARED_GADGET.lua'),
      '-- feature gadget\n',
      'utf8',
    );
    expect(() =>
      svc.buildStandardMutatorForGameType({
        unitIds: ['zzz_feat_test_unit'],
        featureIds: ['collide-feat'],
        baseGameType,
        roomId: 'room-collide',
      }),
    ).toThrow(/conflict|collision/i);

    // Reject invalid Lua syntax when luac is installed
    let hasLuac = false;
    try {
      execFileSync('luac', ['-v'], { stdio: 'ignore' });
      hasLuac = true;
    } catch {
      hasLuac = false;
    }
    if (hasLuac) {
      const badLuaFeatDir = path.join(mutatorsDir, 'features', 'bad-lua');
      fs.mkdirSync(path.join(badLuaFeatDir, 'luarules', 'gadgets'), {
        recursive: true,
      });
      fs.writeFileSync(
        path.join(badLuaFeatDir, 'luarules', 'gadgets', 'zzz_broken.lua'),
        'local x = (\n',
        'utf8',
      );
      expect(() =>
        svc.buildStandardMutatorForGameType({
          featureIds: ['bad-lua'],
          baseGameType,
          roomId: 'room-bad-lua',
        }),
      ).toThrow(/lua syntax/i);
    }
  });

  it('packages Scavenger Siege with Tier Start and telemetry, isolated from other modes', () => {
    const { cacheDir } = createEnv();
    const options = { cacheDir, mutatorsDirs: [path.join(findRepoRoot(), 'mutators')] };
    const svc = new MutatorService(options);
    const base = 'Beyond All Reason test-1';
    expect(svc.hasModePack(SCAV_MODE_PACK_ID)).toBe(true);
    expect(svc.listUnitCatalog().some(p => p.id === SCAV_MODE_PACK_ID)).toBe(false);
    expect(() => svc.resolveUnitIdsForPacks([SCAV_MODE_PACK_ID])).toThrow(/unit pack/);
    expect(() => svc.buildPackForGameType(SCAV_MODE_PACK_ID, base, 'room', 'standard'))
      .toThrow(/not enabled/);
    expect(() => svc.buildPackForGameType(TD_MODE_PACK_ID, base, 'room', 'scav'))
      .toThrow(/not enabled/);
    expect(() => svc.buildModeArchiveForGameType(
      SCAV_MODE_PACK_ID, base, 'room', ['zzz_skyfair_grandwhale'],
    )).toThrow(/not enabled for game mode "scav"/);

    const built = svc.buildModeArchiveForGameType(SCAV_MODE_PACK_ID, base, 'room', [], 'scav');
    expect(built.spec).toMatchObject({ id: SCAV_MODE_PACK_ID, name: 'Scavenger Siege' });
    const list = (archivePath: string) =>
      execFileSync('unzip', ['-Z1', archivePath], { encoding: 'utf8' }).trim().split('\n');
    const entries = list(built.archivePath);
    expect(entries).toEqual(expect.arrayContaining([
      'luarules/gadgets/zzz_siege_health.lua',
      'luarules/gadgets/zzz_siege_waves.lua',
      'luarules/gadgets/zzz_siege_salvage.lua',
      'luaui/widgets/gui_siege.lua',
      'luarules/gadgets/zzz_tier_start.lua',
      'luarules/configs/zzz_tier_start_config.lua',
      'luarules/gadgets/zzz_wr_telemetry.lua',
      'luaui/widgets/gui_wr_bug_report.lua',
    ]));
    expect(entries.some(p => p.startsWith('units/') || /zzz_(td|moba)_/.test(p))).toBe(false);
    const modinfo = execFileSync('unzip', ['-p', built.archivePath, 'modinfo.lua'], { encoding: 'utf8' });
    expect(modinfo).toContain('shortName = "BYAR"');
    expect(modinfo).toContain(base);

    const ids = ['zzz_test_prism_tank', 'zzz_eco_t3_constructor'];
    const custom = svc.buildModeArchiveForGameType(SCAV_MODE_PACK_ID, base, 'room', ids, 'scav');
    const repeated = new MutatorService(options).buildModeArchiveForGameType(
      SCAV_MODE_PACK_ID, base, 'other', [ids[1], ids[0], ids[1]], 'scav',
    );
    expect(custom.spec.id).toMatch(/^scavenger-siege-plus-[0-9a-f]{12}$/);
    expect(custom.spec.sha256).toBe(repeated.spec.sha256);
    expect(list(custom.archivePath)).toEqual(expect.arrayContaining([
      ...entries,
      ...ids.map(id => `units/${id}.lua`),
      'luarules/gadgets/zzz_mutator_buildoptions.lua',
    ]));
  });

  it('auto-injects telemetry feature across vanilla Standard, custom-unit, tier-start, TD, and MOBA archives under 32 KB', () => {
    const repoRoot = findRepoRoot();
    const repoMutatorsDir = path.join(repoRoot, 'mutators');
    const telemetryDir = path.join(repoMutatorsDir, 'features', 'telemetry');
    expect(fs.existsSync(path.join(telemetryDir, 'modinfo.lua'))).toBe(false);
    expect(fs.existsSync(path.join(telemetryDir, 'pack.json'))).toBe(false);

    const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-telemetry-feat-'));
    cleanups.push(() => fs.rmSync(cacheDir, { recursive: true, force: true }));

    const svc = new MutatorService({
      mutatorsDirs: [repoMutatorsDir],
      cacheDir,
      quietDiagnostics: true,
    });

    expect(TELEMETRY_FEATURE_ID).toBe('telemetry');
    expect(svc.hasFeaturePack(TELEMETRY_FEATURE_ID)).toBe(true);
    expect(
      svc.listUnits().some((u) => u.id.includes('telemetry') || u.id.includes('wr_')),
    ).toBe(false);
    expect(
      svc.listCatalog().some((p) => p.id === TELEMETRY_FEATURE_ID),
    ).toBe(false);

    const baseGameType = 'Beyond All Reason test-28000';
    const listZipEntries = (archivePath: string): string[] => {
      execFileSync('unzip', ['-t', archivePath], { stdio: 'pipe' });
      return JSON.parse(
        execFileSync(
          'python3',
          [
            '-c',
            'import json, sys, zipfile; zf=zipfile.ZipFile(sys.argv[1]); print(json.dumps(sorted(zf.namelist())))',
            archivePath,
          ],
          { encoding: 'utf8' },
        ),
      ) as string[];
    };

    // 1. Vanilla zero-mutator Standard .sdz
    const vanillaStd = svc.buildStandardMutatorForGameType({
      unitIds: [],
      featureIds: [TELEMETRY_FEATURE_ID],
      baseGameType,
      roomId: 'room-vanilla-std',
      gameMode: 'standard',
    });
    expect(vanillaStd.spec.id).toMatch(/^custom-std-[0-9a-f]{12}$/);
    expect(vanillaStd.buffer.byteLength).toBeLessThan(32 * 1024);
    expect(listZipEntries(vanillaStd.archivePath)).toEqual([
      'luarules/gadgets/zzz_wr_draft.lua',
      'luarules/gadgets/zzz_wr_telemetry.lua',
      'luaui/widgets/gui_wr_bug_report.lua',
      'luaui/widgets/gui_wr_custom_unit_shape_fallback.lua',
      'modinfo.lua',
    ]);

    // 2. Custom-unit Standard .sdz
    const customUnitsStd = svc.buildStandardMutatorForGameType({
      unitIds: ['zzz_test_prism_tank'],
      baseGameType,
      roomId: 'room-custom-units',
      gameMode: 'standard',
    });
    expect(customUnitsStd.spec.id).toMatch(/^custom-units-[0-9a-f]{12}$/);
    const customUnitEntries = listZipEntries(customUnitsStd.archivePath);
    expect(customUnitEntries).toContain('luaui/widgets/gui_wr_bug_report.lua');
    expect(customUnitEntries).toContain('luarules/gadgets/zzz_wr_telemetry.lua');

    // 3. Tier-start Standard .sdz
    const tierStartStd = svc.buildStandardMutatorForGameType({
      featureIds: [TIER_START_FEATURE_ID],
      baseGameType,
      roomId: 'room-tier-start',
      gameMode: 'standard',
    });
    const tierStartEntries = listZipEntries(tierStartStd.archivePath);
    expect(tierStartEntries).toContain('luaui/widgets/gui_wr_bug_report.lua');
    expect(tierStartEntries).toContain('luarules/gadgets/zzz_wr_telemetry.lua');
    expect(tierStartEntries).toContain('luarules/gadgets/zzz_tier_start.lua');

    // 4. TD mode .sdz
    const tdMode = svc.buildModeArchiveForGameType(
      'tower-defense',
      baseGameType,
      'room-td-telemetry',
      undefined,
      'td',
    );
    const tdEntries = listZipEntries(tdMode.archivePath);
    expect(tdEntries).toContain('luaui/widgets/gui_wr_bug_report.lua');
    expect(tdEntries).toContain('luarules/gadgets/zzz_wr_telemetry.lua');

    // 5. MOBA mode .sdz
    const mobaMode = svc.buildModeArchiveForGameType(
      'moba-rift',
      baseGameType,
      'room-moba-telemetry',
      undefined,
      'moba',
    );
    const mobaEntries = listZipEntries(mobaMode.archivePath);
    expect(mobaEntries).toContain('luaui/widgets/gui_wr_bug_report.lua');
    expect(mobaEntries).toContain('luarules/gadgets/zzz_wr_telemetry.lua');

    // Clean-mode allowlists & telemetry hooks
    const tdCleanLua = fs.readFileSync(
      path.join(repoMutatorsDir, 'tower-defense/luaui/widgets/gui_td_clean_mode.lua'),
      'utf8',
    );
    const mobaCleanLua = fs.readFileSync(
      path.join(repoMutatorsDir, 'moba-rift/luaui/widgets/gui_moba_clean_mode.lua'),
      'utf8',
    );
    expect(tdCleanLua).toContain('gui_wr_bug_report.lua');
    expect(tdCleanLua).toContain('within reason bug reporter');
    expect(mobaCleanLua).toContain('gui_wr_bug_report.lua');
    expect(mobaCleanLua).toContain('within reason bug reporter');

    const mobaCoreLua = fs.readFileSync(
      path.join(repoMutatorsDir, 'moba-rift/luarules/gadgets/zzz_moba_core.lua'),
      'utf8',
    );
    expect(mobaCoreLua).toContain('GG.WR_EmitTelemetry');
    expect(mobaCoreLua).toContain('turretFallTimes');
    expect(mobaCoreLua).toContain('champions');

    // Verify Lua syntax / balanced structure for all new & modified telemetry Lua files
    const luaPathsToCheck = [
      path.join(telemetryDir, 'luaui/widgets/gui_wr_bug_report.lua'),
      path.join(telemetryDir, 'luarules/gadgets/zzz_wr_telemetry.lua'),
      path.join(repoMutatorsDir, 'tower-defense/luaui/widgets/gui_td_clean_mode.lua'),
      path.join(repoMutatorsDir, 'tower-defense/luarules/gadgets/zzz_td_waves.lua'),
      path.join(repoMutatorsDir, 'tower-defense/luarules/gadgets/zzz_td_core.lua'),
      path.join(repoMutatorsDir, 'tower-defense/luarules/gadgets/zzz_td_abilities.lua'),
      path.join(repoMutatorsDir, 'moba-rift/luaui/widgets/gui_moba_clean_mode.lua'),
      path.join(repoMutatorsDir, 'moba-rift/luarules/gadgets/zzz_moba_core.lua'),
    ];
    let hasLuac = false;
    try {
      execFileSync('luac', ['-v'], { stdio: 'ignore' });
      hasLuac = true;
    } catch {
      hasLuac = false;
    }
    for (const filePath of luaPathsToCheck) {
      const src = fs.readFileSync(filePath, 'utf8');
      expect(src.length).toBeGreaterThan(100);
      if (hasLuac) {
        execFileSync('luac', ['-p', filePath], {
          stdio: ['ignore', 'ignore', 'pipe'],
          encoding: 'utf8',
        });
      } else {
        let parens = 0;
        let braces = 0;
        for (const ch of src) {
          if (ch === '(') parens += 1;
          else if (ch === ')') parens -= 1;
          else if (ch === '{') braces += 1;
          else if (ch === '}') braces -= 1;
          expect(parens).toBeGreaterThanOrEqual(0);
          expect(braces).toBeGreaterThanOrEqual(0);
        }
        expect(parens).toBe(0);
        expect(braces).toBe(0);
      }
    }
  });
});
