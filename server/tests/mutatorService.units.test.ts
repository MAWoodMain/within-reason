import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MutatorService } from '../src/mutators/index.js';
import { findRepoRoot } from '../src/orchestrator/matchRunner.js';
import {
  cleanups,
  makeValidS3oBuffer,
  makePngBytes,
  makeDdsBytes,
  createEnv,
  writeStandaloneUnit,
} from './fixtures/mutators.js';

describe('Standalone units and validation', () => {
  it('discovers mutators/units/<id>/unit.json, auto-collects VFS assets, ignores source/docs, and merges language files', () => {
    const { mutatorsDir, cacheDir } = createEnv();

    writeStandaloneUnit(
      mutatorsDir,
      'zzz_friend_mech',
      {
        id: 'zzz_friend_mech',
        name: 'Friend Assault Mech',
        kind: 'unit',
        category: 'ground',
        description: 'Fast dual-beam mech contributed by Alice',
        author: 'Alice',
        tags: ['mech', 'laser', 'mech'],
        builders: {
          t1: ['armlab', 'corlab'],
        },
        options: [
          {
            key: 'health_mult',
            type: 'number',
            label: 'Health multiplier',
            min: 0.5,
            max: 2.0,
            step: 0.1,
            default: 1.0,
            effect: { kind: 'unitdef_scale', fields: ['health'] },
          },
        ],
      },
      {
        'units/zzz_friend_mech.lua':
          'return {\n  zzz_friend_mech = {\n    health = 1800,\n    objectname = "zzz_friend_mech.s3o",\n    script = "zzz_friend_mech.lua",\n    buildpic = "zzz_friend_mech.dds",\n  },\n}\n',
        'objects3d/zzz_friend_mech.s3o': makeValidS3oBuffer(
          'zzz_friend_mech_1.png',
          'zzz_friend_mech_2.png',
        ),
        'unittextures/zzz_friend_mech_1.png': makePngBytes(),
        'unittextures/zzz_friend_mech_2.png': makePngBytes(),
        'unitpics/zzz_friend_mech.dds': makeDdsBytes(),
        'scripts/zzz_friend_mech.lua': 'function script.Create() end\n',
        'language/en/zzz_friend_mech.json': JSON.stringify({
          units: {
            names: { zzz_friend_mech: 'Friend Assault Mech (EN)' },
            descriptions: { zzz_friend_mech: 'Localized description' },
          },
        }),
        'README.md': '# Authoring notes that must not enter sdz\n',
        'source/build.py': '# Generator script that must not enter sdz\n',
        '.DS_Store': 'junk',
        'modinfo.lua': '-- ignored\n',
      },
    );

    const svc = new MutatorService({
      mutatorsDirs: [mutatorsDir],
      cacheDir,
      quietDiagnostics: true,
    });

    // units/ must NOT be mistaken for a pack
    expect(svc.listCatalog()).toEqual([]);

    const units = svc.listUnits();
    expect(units).toHaveLength(1);
    expect(units[0]).toMatchObject({
      id: 'zzz_friend_mech',
      name: 'Friend Assault Mech',
      kind: 'unit',
      category: 'ground',
      author: 'Alice',
      modes: ['standard'],
      tags: ['mech', 'laser'],
    });

    const validation = svc.validateAll();
    expect(validation.ok).toBe(true);
    expect(validation.checkedUnits).toEqual(['zzz_friend_mech']);
    expect(validation.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);

    const built = svc.buildComposedUnitsForGameType(
      ['zzz_friend_mech'],
      'Beyond All Reason test-28000',
      'room-standalone',
      'standard',
    );
    const pyOut = execFileSync(
      'python3',
      [
        '-c',
        'import json, sys, zipfile; zf=zipfile.ZipFile(sys.argv[1]); print(json.dumps({"names": sorted(zf.namelist()), "lang": zf.read("language/en/zzz_within_reason_custom_units.json").decode("utf-8")}))',
        built.archivePath,
      ],
      { encoding: 'utf8' },
    );
    const parsed = JSON.parse(pyOut) as { names: string[]; lang: string };
    expect(parsed.names).toEqual([
      'language/en/zzz_within_reason_custom_units.json',
      'luarules/gadgets/zzz_mutator_buildoptions.lua',
      'modinfo.lua',
      'objects3d/zzz_friend_mech.s3o',
      'scripts/zzz_friend_mech.lua',
      'unitpics/zzz_friend_mech.dds',
      'units/zzz_friend_mech.lua',
      'unittextures/zzz_friend_mech_1.png',
      'unittextures/zzz_friend_mech_2.png',
    ]);
    const langObj = JSON.parse(parsed.lang) as {
      units: { names: Record<string, string>; descriptions: Record<string, string> };
    };
    expect(langObj.units.names.zzz_friend_mech).toBe('Friend Assault Mech (EN)');
    expect(langObj.units.descriptions.zzz_friend_mech).toBe('Localized description');
  });

  it('filters selectable units by mode and lets Scavenger Siege use standard units', () => {
    const { mutatorsDir, cacheDir } = createEnv();

    const makeMinimalFiles = (id: string) => ({
      [`units/${id}.lua`]: `return { ${id} = { health = 500 } }\n`,
    });

    writeStandaloneUnit(
      mutatorsDir,
      'zzz_std_default',
      {
        id: 'zzz_std_default',
        name: 'Standard Default',
        kind: 'unit',
        category: 'ground',
        description: 'Defaults to standard mode',
      },
      makeMinimalFiles('zzz_std_default'),
    );
    writeStandaloneUnit(
      mutatorsDir,
      'zzz_moba_only',
      {
        id: 'zzz_moba_only',
        name: 'MOBA Only Tower',
        kind: 'building',
        category: 'defense',
        description: 'Only offered in MOBA lobbies',
        modes: ['moba'],
      },
      makeMinimalFiles('zzz_moba_only'),
    );
    writeStandaloneUnit(
      mutatorsDir,
      'zzz_scav_only',
      {
        id: 'zzz_scav_only',
        name: 'Siege Tank',
        kind: 'unit',
        category: 'ground',
        description: 'Only offered in Siege lobbies',
        modes: ['scav'],
      },
      makeMinimalFiles('zzz_scav_only'),
    );
    writeStandaloneUnit(
      mutatorsDir,
      'zzz_both_modes',
      {
        id: 'zzz_both_modes',
        name: 'Dual Mode Spire',
        kind: 'building',
        category: 'economy',
        description: 'Available in standard and MOBA',
        modes: ['standard', 'moba'],
      },
      makeMinimalFiles('zzz_both_modes'),
    );
    writeStandaloneUnit(
      mutatorsDir,
      'zzz_internal_helper',
      {
        id: 'zzz_internal_helper',
        name: 'Internal Helper',
        kind: 'unit',
        category: 'utility',
        description: 'Never offered in lobbies',
        modes: ['internal'],
      },
      makeMinimalFiles('zzz_internal_helper'),
    );

    const svc = new MutatorService({
      mutatorsDirs: [mutatorsDir],
      cacheDir,
      quietDiagnostics: true,
    });

    expect(svc.listUnits('standard').map((u) => u.id)).toEqual([
      'zzz_both_modes',
      'zzz_std_default',
    ]);
    expect(svc.listUnits('moba').map((u) => u.id)).toEqual([
      'zzz_both_modes',
      'zzz_moba_only',
    ]);
    expect(svc.listUnits('scav').map((u) => u.id)).toEqual([
      'zzz_both_modes',
      'zzz_scav_only',
      'zzz_std_default',
    ]);
    expect(svc.validateUnitIds(['zzz_std_default', 'zzz_scav_only'], 'scav')).toEqual([
      'zzz_scav_only',
      'zzz_std_default',
    ]);
    expect(() => svc.validateUnitIds(['zzz_scav_only'], 'standard')).toThrow(/not enabled/);
    expect(() => svc.validateUnitIds(['zzz_moba_only'], 'scav')).toThrow(/not enabled/);

    expect(svc.validateUnitIds(['zzz_std_default', 'zzz_both_modes'], 'standard')).toEqual([
      'zzz_both_modes',
      'zzz_std_default',
    ]);
    expect(() => svc.validateUnitIds(['zzz_moba_only'], 'standard')).toThrow(
      /not enabled for game mode "standard"/i,
    );
    expect(() => svc.validateUnitIds(['zzz_std_default'], 'moba')).toThrow(
      /not enabled for game mode "moba"/i,
    );
    expect(() => svc.validateUnitIds(['zzz_internal_helper'], 'standard')).toThrow(
      /not enabled for game mode "standard"/i,
    );
    expect(svc.validateUnitIds(['zzz_moba_only', 'zzz_both_modes'], 'moba')).toEqual([
      'zzz_both_modes',
      'zzz_moba_only',
    ]);
  });

  it('reports actionable validation errors for bad folder names, undefined builder groups, symlink escapes, building yardmaps, missing S3O textures, and cross-unit VFS collisions', () => {
    const { root, mutatorsDir, cacheDir } = createEnv();

    // 1. Folder name mismatch & missing zzz_ prefix
    writeStandaloneUnit(
      mutatorsDir,
      'bad_prefix_unit',
      {
        id: 'different_id',
        name: 'Bad Prefix',
        kind: 'unit',
        category: 'ground',
        description: 'Invalid id',
      },
      { 'units/different_id.lua': 'return { different_id = {} }\n' },
    );

    // 2. Undefined builder group + mismatched building yardmap + canmove warning + missing S3O tex2 & script
    writeStandaloneUnit(
      mutatorsDir,
      'zzz_broken_building',
      {
        id: 'zzz_broken_building',
        name: 'Broken Building',
        kind: 'building',
        category: 'defense',
        description: 'Has multiple defects',
        builders: {
          t1: ['armck'],
        },
        options: [
          {
            key: 'cmd_build',
            type: 'bool',
            label: 'Commander',
            default: true,
            effect: { kind: 'builder_group', group: 'missing_group' },
          },
          {
            key: 'tier',
            type: 'list',
            label: 'Tier',
            default: 't2',
            items: [{ key: 't2', name: 'T2', builderGroups: ['missing_list_group'] }],
          },
        ],
      },
      {
        'units/zzz_broken_building.lua': [
          'return {',
          '  zzz_broken_building = {',
          '    footprintx = 3,',
          '    footprintz = 3,',
          '    yardmap = "oooo",',
          '    canmove = true,',
          '    objectname = "zzz_broken_building.s3o",',
          '    script = "zzz_broken_building.lua",',
          '    buildpic = "zzz_broken_building.dds",',
          '  },',
          '}',
          '',
        ].join('\n'),
        'objects3d/zzz_broken_building.s3o': makeValidS3oBuffer(
          'zzz_broken_building_1.png',
          'zzz_broken_building_2.png',
        ),
        'unittextures/zzz_broken_building_1.png': makePngBytes(),
        // missing _2.png, missing script, missing buildpic
      },
    );

    // 3. Symlink escaping unit directory
    const outsideSecret = path.join(root, 'outside-secret.lua');
    fs.writeFileSync(outsideSecret, 'return { zzz_escape = {} }\n', 'utf8');
    const escapeDir = writeStandaloneUnit(
      mutatorsDir,
      'zzz_escape_unit',
      {
        id: 'zzz_escape_unit',
        name: 'Escape Unit',
        kind: 'unit',
        category: 'ground',
        description: 'Attempts symlink traversal',
      },
      {},
    );
    fs.mkdirSync(path.join(escapeDir, 'units'), { recursive: true });
    fs.symlinkSync(outsideSecret, path.join(escapeDir, 'units', 'zzz_escape_unit.lua'));

    // 4. Two valid units that collide on the same VFS gadget path
    writeStandaloneUnit(
      mutatorsDir,
      'zzz_collide_a',
      {
        id: 'zzz_collide_a',
        name: 'Collide A',
        kind: 'unit',
        category: 'ground',
        description: 'First collider',
      },
      {
        'units/zzz_collide_a.lua': 'return { zzz_collide_a = { health = 100 } }\n',
        'luarules/gadgets/zzz_shared_gadget.lua': '-- version A\n',
      },
    );
    writeStandaloneUnit(
      mutatorsDir,
      'zzz_collide_b',
      {
        id: 'zzz_collide_b',
        name: 'Collide B',
        kind: 'unit',
        category: 'ground',
        description: 'Second collider',
      },
      {
        'units/zzz_collide_b.lua': 'return { zzz_collide_b = { health = 100 } }\n',
        'luarules/gadgets/zzz_shared_gadget.lua': '-- version B\n',
      },
    );

    const svc = new MutatorService({
      mutatorsDirs: [mutatorsDir],
      cacheDir,
      quietDiagnostics: true,
    });
    const report = svc.validateAll();
    expect(report.ok).toBe(false);

    const codes = report.diagnostics.map((d) => `${d.severity}:${d.code}`);
    expect(codes).toContain('error:INVALID_UNIT_ID');
    expect(codes).toContain('error:FOLDER_ID_MISMATCH');
    expect(codes).toContain('error:UNKNOWN_BUILDER_GROUP');
    expect(codes).toContain('error:INVALID_YARDMAP');
    expect(codes).toContain('warning:BUILDING_HAS_MOVEMENT');
    expect(codes).toContain('error:MISSING_S3O_TEXTURE');
    expect(codes).toContain('error:MISSING_UNIT_ASSET');
    expect(codes).toContain('error:SYMLINK_ESCAPE');
    expect(codes).toContain('error:VFS_ASSET_COLLISION');
  });

  it('validate-custom-units CLI exits 0 on valid repo units and exits non-zero on invalid temp unit', () => {
    const repoRoot = findRepoRoot();
    const scriptPath = path.join(repoRoot, 'scripts', 'validate-custom-units.mjs');

    // Valid repo units pass with exit 0
    const okOut = execFileSync(process.execPath, [scriptPath], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    expect(okOut).toContain('zzz_test_arc_spire');
    expect(okOut).toContain('zzz_test_prism_tank');

    // Invalid temp unit fails with exit 1 and error diagnostic
    const { mutatorsDir } = createEnv();
    writeStandaloneUnit(
      mutatorsDir,
      'bad_cli_unit',
      {
        id: 'bad_cli_unit',
        name: 'Bad CLI Unit',
        kind: 'unit',
        category: 'ground',
        description: 'Missing zzz_ prefix',
      },
      { 'units/bad_cli_unit.lua': 'return { bad_cli_unit = {} }\n' },
    );

    let failedStatus = 0;
    let combinedOutput = '';
    try {
      execFileSync(process.execPath, [scriptPath, '--dir', mutatorsDir], {
        cwd: repoRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      const e = err as { status?: number; stdout?: string; stderr?: string };
      failedStatus = e.status ?? 1;
      combinedOutput = `${e.stdout ?? ''}\n${e.stderr ?? ''}`;
    }
    expect(failedStatus).not.toBe(0);
    expect(combinedOutput).toContain('INVALID_UNIT_ID');
  });

  it('catches case-insensitive VFS collisions even when filtering by one unit, parses concatenated yardmaps & factory canmove cleanly, enforces gameMode on buildPackForGameType, and reports FAIL in CLI for invalid unit.json id', () => {
    const { mutatorsDir, cacheDir } = createEnv();

    // 1. Concatenated yardmap + featuredefs footprintx + custom factory (builder = true, canmove = true) -> valid with 0 errors and 0 warnings
    writeStandaloneUnit(
      mutatorsDir,
      'zzz_custom_factory',
      {
        id: 'zzz_custom_factory',
        name: 'Custom Factory',
        kind: 'building',
        category: 'utility',
        description: 'Custom factory with concatenated yardmap and featuredefs',
      },
      {
        'units/zzz_custom_factory.lua': [
          'return {',
          '  zzz_custom_factory = {',
          '    health = 3200,',
          '    builder = true,',
          '    canmove = true,',
          '    featuredefs = {',
          '      dead = {',
          '        footprintx = 2,',
          '        footprintz = 2,',
          '      },',
          '    },',
          '    footprintx = 3,',
          '    footprintz = 3,',
          '    yardmap = "ooo" .. "ocy" .. "ocy",',
          '  },',
          '}',
          '',
        ].join('\n'),
      },
    );

    // 2. Case-insensitive VFS collision detected even when filtering validateAll to only zzz_case_b
    writeStandaloneUnit(
      mutatorsDir,
      'zzz_case_a',
      {
        id: 'zzz_case_a',
        name: 'Case A',
        kind: 'unit',
        category: 'ground',
        description: 'Ships zzz_Shared.lua',
      },
      {
        'units/zzz_case_a.lua': 'return { zzz_case_a = { health = 100 } }\n',
        'luarules/gadgets/zzz_Shared.lua': '-- version A\n',
      },
    );
    writeStandaloneUnit(
      mutatorsDir,
      'zzz_case_b',
      {
        id: 'zzz_case_b',
        name: 'Case B',
        kind: 'unit',
        category: 'ground',
        description: 'Ships zzz_shared.lua',
      },
      {
        'units/zzz_case_b.lua': 'return { zzz_case_b = { health = 100 } }\n',
        'luarules/gadgets/zzz_shared.lua': '-- version B\n',
      },
    );

    // 3. Pack with moba-only unit rejected when buildPackForGameType is called for 'standard'
    const packDir = path.join(mutatorsDir, 'moba-addon-pack');
    fs.mkdirSync(path.join(packDir, 'units'), { recursive: true });
    fs.writeFileSync(
      path.join(packDir, 'pack.json'),
      JSON.stringify({
        id: 'moba-addon-pack',
        name: 'MOBA Addon Pack',
        shortName: 'MAPK',
        version: 'v1',
        mutator: 'MobaAddon',
        description: 'MOBA only pack',
        kind: 'units',
        units: [
          {
            id: 'zzz_pack_moba_only',
            name: 'Pack MOBA Only',
            kind: 'unit',
            description: 'Only for MOBA',
            modes: ['moba'],
            files: ['units/zzz_pack_moba_only.lua'],
          },
        ],
      }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(packDir, 'units', 'zzz_pack_moba_only.lua'),
      'return { zzz_pack_moba_only = { health = 400 } }\n',
      'utf8',
    );

    const svc = new MutatorService({
      mutatorsDirs: [mutatorsDir],
      cacheDir,
      quietDiagnostics: true,
    });

    const facReport = svc.validateAll(['zzz_custom_factory']);
    expect(facReport.ok).toBe(true);
    expect(facReport.diagnostics).toEqual([]);

    const filteredCaseReport = svc.validateAll(['zzz_case_b']);
    expect(filteredCaseReport.ok).toBe(false);
    expect(
      filteredCaseReport.diagnostics.some(
        (d) => d.severity === 'error' && d.code === 'VFS_ASSET_COLLISION',
      ),
    ).toBe(true);

    expect(() =>
      svc.buildPackForGameType(
        'moba-addon-pack',
        'Beyond All Reason test-28000',
        'room-std',
        'standard',
      ),
    ).toThrow(/not enabled for game mode "standard"/i);

    // 4. CLI must print [FAIL ...] (never [OK]) when unit.json has an invalid id string like "bad-id!"
    const badEnv = createEnv();
    writeStandaloneUnit(
      badEnv.mutatorsDir,
      'zzz_bad_manifest_id',
      {
        id: 'bad-id!',
        name: 'Bad Manifest Id',
        kind: 'unit',
        category: 'ground',
        description: 'Has invalid id characters',
      },
      { 'units/zzz_bad_manifest_id.lua': 'return { zzz_bad_manifest_id = {} }\n' },
    );

    const repoRoot = findRepoRoot();
    const scriptPath = path.join(repoRoot, 'scripts', 'validate-custom-units.mjs');
    let cliOut = '';
    let cliStatus = 0;
    try {
      execFileSync(process.execPath, [scriptPath, '--dir', badEnv.mutatorsDir], {
        cwd: repoRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      const e = err as { status?: number; stdout?: string; stderr?: string };
      cliStatus = e.status ?? 1;
      cliOut = `${e.stdout ?? ''}\n${e.stderr ?? ''}`;
    }
    expect(cliStatus).not.toBe(0);
    expect(cliOut).toContain('[FAIL');
    expect(cliOut).not.toContain('[OK] zzz_bad_manifest_id');
  });

  it('supports NANO build turrets without warning, validates high-res h yardmaps, warns on LUS energy converters, and warns on missing unitdef_scale fields', () => {
    const { mutatorsDir, cacheDir } = createEnv();

    // 1. Valid NANO build turret -> 0 errors, 0 warnings
    writeStandaloneUnit(
      mutatorsDir,
      'zzz_valid_nano',
      {
        id: 'zzz_valid_nano',
        name: 'Valid Nano',
        kind: 'building',
        category: 'utility',
        description: 'Stationary nano turret',
      },
      {
        'units/zzz_valid_nano.lua': [
          'return {',
          '  zzz_valid_nano = {',
          '    builder = true,',
          '    canassist = true,',
          '    health = 1500,',
          '    movementclass = "NANO",',
          '    customparams = { isnanoturret = true },',
          '  },',
          '}',
          '',
        ].join('\n'),
      },
    );

    // 2. Valid high-res h yardmap (4x4 => 8x8 = 64 cells) -> 0 errors, 0 warnings
    const validHighResYardmap = `h ${'o'.repeat(64)}`;
    writeStandaloneUnit(
      mutatorsDir,
      'zzz_hires_mex',
      {
        id: 'zzz_hires_mex',
        name: 'HiRes Mex',
        kind: 'building',
        category: 'economy',
        description: '4x4 mex with h yardmap',
      },
      {
        'units/zzz_hires_mex.lua': [
          'return {',
          '  zzz_hires_mex = {',
          '    footprintx = 4,',
          '    footprintz = 4,',
          `    yardmap = "${validHighResYardmap}",`,
          '    extractsmetal = 0.008,',
          '    health = 5000,',
          '  },',
          '}',
          '',
        ].join('\n'),
      },
    );

    // 3. Invalid high-res h yardmap (only 16 cells instead of 64) -> INVALID_YARDMAP error
    writeStandaloneUnit(
      mutatorsDir,
      'zzz_bad_hires_mex',
      {
        id: 'zzz_bad_hires_mex',
        name: 'Bad HiRes Mex',
        kind: 'building',
        category: 'economy',
        description: '4x4 mex with too-short h yardmap',
      },
      {
        'units/zzz_bad_hires_mex.lua': [
          'return {',
          '  zzz_bad_hires_mex = {',
          '    footprintx = 4,',
          '    footprintz = 4,',
          '    yardmap = "h oooooooooooooooo",',
          '    health = 5000,',
          '  },',
          '}',
          '',
        ].join('\n'),
      },
    );

    // 4. Energy converter with .lua script + missing unitdef_scale field -> both warnings
    writeStandaloneUnit(
      mutatorsDir,
      'zzz_lus_converter',
      {
        id: 'zzz_lus_converter',
        name: 'LUS Converter',
        kind: 'building',
        category: 'economy',
        description: 'Wrongly uses LUS script and scales missing field',
        options: [
          {
            key: 'energy_mult',
            type: 'number',
            label: 'Energy output',
            min: 0.5,
            max: 2.0,
            step: 0.1,
            default: 1.0,
            effect: { kind: 'unitdef_scale', fields: ['energymake'] },
          },
        ],
      },
      {
        'units/zzz_lus_converter.lua': [
          'return {',
          '  zzz_lus_converter = {',
          '    health = 3000,',
          '    energyupkeep = -100,',
          '    script = "zzz_lus_converter.lua",',
          '    customparams = {',
          '      energyconv_capacity = 3500,',
          '      energyconv_efficiency = 0.02,',
          '    },',
          '  },',
          '}',
          '',
        ].join('\n'),
        'scripts/zzz_lus_converter.lua': 'function script.Create() end\n',
      },
    );

    // 5. Energy converter with .cob script -> 0 errors, 0 warnings
    writeStandaloneUnit(
      mutatorsDir,
      'zzz_cob_converter',
      {
        id: 'zzz_cob_converter',
        name: 'COB Converter',
        kind: 'building',
        category: 'economy',
        description: 'Properly uses COB script',
      },
      {
        'units/zzz_cob_converter.lua': [
          'return {',
          '  zzz_cob_converter = {',
          '    health = 3000,',
          '    script = "zzz_cob_converter.cob",',
          '    customparams = {',
          '      energyconv_capacity = 3500,',
          '      energyconv_efficiency = 0.02,',
          '    },',
          '  },',
          '}',
          '',
        ].join('\n'),
        'scripts/zzz_cob_converter.cob': Buffer.from([4, 0, 0, 0]),
      },
    );

    const svc = new MutatorService({
      mutatorsDirs: [mutatorsDir],
      cacheDir,
      quietDiagnostics: true,
    });

    expect(svc.validateAll(['zzz_valid_nano']).diagnostics).toEqual([]);
    expect(svc.validateAll(['zzz_hires_mex']).diagnostics).toEqual([]);
    expect(svc.validateAll(['zzz_cob_converter']).diagnostics).toEqual([]);

    const badHiRes = svc.validateAll(['zzz_bad_hires_mex']);
    expect(badHiRes.ok).toBe(false);
    expect(badHiRes.diagnostics.map((d) => `${d.severity}:${d.code}`)).toContain(
      'error:INVALID_YARDMAP',
    );

    const lusConv = svc.validateAll(['zzz_lus_converter']);
    expect(lusConv.ok).toBe(true);
    const lusCodes = lusConv.diagnostics.map((d) => `${d.severity}:${d.code}`);
    expect(lusCodes).toContain('warning:ENERGY_CONVERTER_REQUIRES_COB');
    expect(lusCodes).toContain('warning:MISSING_SCALED_UNITDEF_FIELD');
  });

  it('discovers and validates custom unit "group" metadata across real and temp units', () => {
    // 1. Real repository catalog groups
    const repoRoot = findRepoRoot();
    const realCacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-groups-real-'));
    cleanups.push(() => fs.rmSync(realCacheDir, { recursive: true, force: true }));
    const realSvc = new MutatorService({
      mutatorsDirs: [path.join(repoRoot, 'mutators')],
      cacheDir: realCacheDir,
      quietDiagnostics: true,
    });

    const stdUnits = realSvc.listUnits('standard');
    const byGroup = new Map<string, string[]>();
    for (const u of stdUnits) {
      if (!u.group) continue;
      const list = byGroup.get(u.group) ?? [];
      list.push(u.id);
      byGroup.set(u.group, list);
    }

    const t3Eco = (byGroup.get('T3 Eco') ?? []).sort();
    expect(t3Eco).toEqual([
      'zzz_eco_t2_nano_turret',
      'zzz_eco_t3_constructor',
      'zzz_eco_t3_energy_converter',
      'zzz_eco_t3_fusion_reactor',
      'zzz_eco_t3_metal_extractor',
      'zzz_eco_t3_nano_spire',
      'zzz_eco_t3_resource_vault',
    ]);

    const t4Eco = (byGroup.get('T4 Eco') ?? []).sort();
    expect(t4Eco).toEqual([
      'zzz_eco_t4_matter_synthesizer',
      'zzz_eco_t4_nano_array',
      'zzz_eco_t4_quantum_vault',
      'zzz_eco_t4_singularity_reactor',
    ]);

    const dustIds = stdUnits
      .filter((u) => u.id.startsWith('zzz_dust_'))
      .map((u) => u.id)
      .sort();
    expect(dustIds.length).toBeGreaterThanOrEqual(14);
    expect((byGroup.get('Dust Column') ?? []).sort()).toEqual(dustIds);
    expect((byGroup.get('Within Reason Classics') ?? []).sort()).toEqual([
      'zzz_test_arc_spire',
      'zzz_test_prism_tank',
      'zzz_test_rail_bastion',
      'zzz_test_sky_striker',
    ]);

    // 2. Temp unit parsing: trims valid group, rejects empty / overlong / control-char group
    const { mutatorsDir, cacheDir } = createEnv();
    const writeUnit = (id: string, group: unknown) => {
      const dir = path.join(mutatorsDir, 'units', id);
      fs.mkdirSync(path.join(dir, 'units'), { recursive: true });
      fs.writeFileSync(
        path.join(dir, 'unit.json'),
        JSON.stringify({
          id,
          name: `Unit ${id}`,
          kind: 'unit',
          category: 'ground',
          description: 'Test unit',
          ...(group !== undefined ? { group } : {}),
        }),
        'utf8',
      );
      fs.writeFileSync(
        path.join(dir, 'units', `${id}.lua`),
        `return { ${id} = { health = 500 } }\n`,
        'utf8',
      );
    };

    writeUnit('zzz_grp_valid', '  Custom Pack  ');
    writeUnit('zzz_grp_empty', '   ');
    writeUnit('zzz_grp_long', 'x'.repeat(65));
    writeUnit('zzz_grp_ctrl', 'Bad\nGroup');

    const svc = new MutatorService({
      mutatorsDirs: [mutatorsDir],
      cacheDir,
      quietDiagnostics: true,
    });
    const units = svc.listUnits('standard');
    expect(units.map((u) => u.id)).toEqual(['zzz_grp_valid']);
    expect(units[0].group).toBe('Custom Pack');
  });
});
