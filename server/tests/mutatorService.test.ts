import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MutatorService } from '../src/mutators/index.js';
import { findRepoRoot } from '../src/orchestrator/matchRunner.js';
import { cleanups, sha256Hex } from './fixtures/mutators.js';

describe('MutatorService', () => {
  function createTempMutatorEnv() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-mutator-svc-'));
    cleanups.push(() => fs.rmSync(root, { recursive: true, force: true }));
    const mutatorsDir = path.join(root, 'mutators');
    const overrideDir = path.join(root, 'override-mutators');
    const cacheDir = path.join(root, 'cache');
    fs.mkdirSync(mutatorsDir, { recursive: true });
    fs.mkdirSync(overrideDir, { recursive: true });
    fs.mkdirSync(cacheDir, { recursive: true });
    return { root, mutatorsDir, overrideDir, cacheDir };
  }

  function writePack(
    rootDir: string,
    dirName: string,
    manifest: Record<string, unknown>,
    files: Record<string, string>,
  ): string {
    const packDir = path.join(rootDir, dirName);
    fs.mkdirSync(packDir, { recursive: true });
    fs.writeFileSync(
      path.join(packDir, 'pack.json'),
      JSON.stringify(manifest, null, 2),
      'utf8',
    );
    for (const [relPath, content] of Object.entries(files)) {
      const fullPath = path.join(packDir, relPath);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, content, 'utf8');
    }
    return packDir;
  }

  it('discovers valid packs, ignores invalid ones, stamps modinfo.lua, and caches deterministic .sdz archives', () => {
    const { mutatorsDir, cacheDir } = createTempMutatorEnv();

    writePack(
      mutatorsDir,
      'sample-pack',
      {
        id: 'sample_pack-1',
        name: 'Sample Custom Pack',
        shortName: 'SCP',
        version: 'v1.0',
        mutator: 'Sample Pack',
        description: 'Adds "mega" unit\nLine 2 \\ slash',
        units: [
          {
            id: 'arm_super_bot',
            name: 'Super Bot',
            kind: 'unit',
            description: 'Fast assault bot',
          },
        ],
      },
      {
        'units/arm_super_bot.lua': 'return { arm_super_bot = { name = "Super Bot" } }\n',
        'gamedata/unitdefs_post.lua': '-- hook\n',
        'modinfo.lua': '-- stale modinfo that must be ignored\n',
        '.hidden-file': 'secret',
        '.hidden-dir/ignored.lua': 'ignored',
      },
    );

    // Invalid pack (unsafe Lua quote in name) should be skipped
    writePack(
      mutatorsDir,
      'bad-pack',
      {
        id: 'bad_pack',
        name: 'Bad "Quote" Pack',
        shortName: 'BAD',
        version: 'v1',
        mutator: 'Bad',
        description: 'Bad',
        units: [],
      },
      {},
    );

    // Invalid pack id (path-like) should be skipped
    writePack(
      mutatorsDir,
      'bad-id',
      {
        id: '../evil',
        name: 'Evil',
        shortName: 'EVL',
        version: 'v1',
        mutator: 'Evil',
        description: 'Evil',
        units: [],
      },
      {},
    );

    const svc = new MutatorService({
      mutatorsDirs: [mutatorsDir],
      cacheDir,
    });

    const catalog = svc.listCatalog();
    expect(catalog).toEqual([
      {
        id: 'sample_pack-1',
        name: 'Sample Custom Pack',
        version: 'v1.0',
        description: 'Adds "mega" unit\nLine 2 \\ slash',
        kind: 'units',
        units: [
          {
            id: 'arm_super_bot',
            name: 'Super Bot',
            kind: 'unit',
            description: 'Fast assault bot',
            modes: ['standard'],
          },
        ],
      },
    ]);

    expect(svc.hasPack('sample_pack-1')).toBe(true);
    expect(svc.hasPack('bad_pack')).toBe(false);
    expect(svc.hasPack('../evil')).toBe(false);

    const baseGameType = 'Beyond All Reason test-28000';
    const built1 = svc.buildPackForGameType(
      'sample_pack-1',
      baseGameType,
      'room alpha',
    );

    const expectedSha = sha256Hex(built1.buffer);
    const shortHash = expectedSha.slice(0, 12);

    expect(built1.spec).toEqual({
      id: 'sample_pack-1',
      name: 'Sample Custom Pack',
      fileName: `sample_pack-1_${shortHash}.sdz`,
      sha256: expectedSha,
      downloadUrl: '/api/rooms/room%20alpha/mutators/sample_pack-1.sdz',
      gameType: 'Sample Custom Pack v1.0',
    });
    expect(built1.archivePath).toBe(
      path.join(cacheDir, 'mutators-built', `sample_pack-1-${expectedSha}.sdz`),
    );
    expect(fs.existsSync(built1.archivePath)).toBe(true);
    expect(fs.readFileSync(built1.archivePath).equals(built1.buffer)).toBe(true);

    // Inspect archive contents via Python zipfile
    const pyOut = execFileSync(
      'python3',
      [
        '-c',
        'import json, sys, zipfile; zf=zipfile.ZipFile(sys.argv[1]); print(json.dumps({n: zf.read(n).decode("utf-8") for n in zf.namelist()}))',
        built1.archivePath,
      ],
      { encoding: 'utf8' },
    );
    const filesInZip = JSON.parse(pyOut) as Record<string, string>;

    expect(Object.keys(filesInZip).sort()).toEqual([
      'gamedata/unitdefs_post.lua',
      'modinfo.lua',
      'units/arm_super_bot.lua',
    ]);
    expect(filesInZip['pack.json']).toBeUndefined();
    expect(filesInZip['.hidden-file']).toBeUndefined();
    expect(filesInZip['.hidden-dir/ignored.lua']).toBeUndefined();

    const modinfo = filesInZip['modinfo.lua'];
    expect(modinfo).toContain('name = "Sample Custom Pack",');
    expect(modinfo).toContain('shortName = "SCP",');
    expect(modinfo).toContain('version = "v1.0",');
    expect(modinfo).toContain('mutator = "Sample Pack",');
    expect(modinfo).toContain(
      'description = "Adds \\"mega\\" unit\\nLine 2 \\\\ slash",',
    );
    expect(modinfo).toContain('game = "Beyond All Reason",');
    expect(modinfo).toContain('shortGame = "BYAR",');
    expect(modinfo).toContain('modtype = 1,');
    expect(modinfo).toContain(`    depend = {\n        "${baseGameType}",\n    },`);

    // Second build with different roomId hits cache for archive/sha256 but updates downloadUrl
    const built2 = svc.buildPackForGameType(
      'sample_pack-1',
      baseGameType,
      'room-2',
    );
    expect(built2.spec.sha256).toBe(expectedSha);
    expect(built2.archivePath).toBe(built1.archivePath);
    expect(built2.spec.downloadUrl).toBe(
      '/api/rooms/room-2/mutators/sample_pack-1.sdz',
    );

    // getBuiltArchive works for valid packs and returns null for missing/invalid IDs
    const got = svc.getBuiltArchive('sample_pack-1', baseGameType, 'room-3');
    expect(got?.spec.sha256).toBe(expectedSha);
    expect(got?.spec.downloadUrl).toBe(
      '/api/rooms/room-3/mutators/sample_pack-1.sdz',
    );
    expect(svc.getBuiltArchive('nonexistent', baseGameType, 'room-3')).toBeNull();
    expect(svc.getBuiltArchive('../escape', baseGameType, 'room-3')).toBeNull();

    // Rejects invalid/traversal pack IDs on buildPackForGameType
    expect(() =>
      svc.buildPackForGameType('../escape', baseGameType, 'room-1'),
    ).toThrow(/Invalid mutator pack id/);
    expect(() =>
      svc.buildPackForGameType('sample_pack-1/sub', baseGameType, 'room-1'),
    ).toThrow(/Invalid mutator pack id/);
    expect(() =>
      svc.buildPackForGameType('missing_pack', baseGameType, 'room-1'),
    ).toThrow(/Mutator pack not found/);
  });

  it('respects search directory precedence when duplicate pack IDs exist', () => {
    const { mutatorsDir, overrideDir, cacheDir } = createTempMutatorEnv();
    writePack(
      overrideDir,
      'pack',
      {
        id: 'shared_pack',
        name: 'Override Pack',
        shortName: 'OVR',
        version: 'v2',
        mutator: 'Override',
        description: 'First dir wins',
        units: [],
      },
      { 'a.txt': 'override' },
    );
    writePack(
      mutatorsDir,
      'pack',
      {
        id: 'shared_pack',
        name: 'Fallback Pack',
        shortName: 'FBK',
        version: 'v1',
        mutator: 'Fallback',
        description: 'Should lose',
        units: [],
      },
      { 'a.txt': 'fallback' },
    );

    const svc = new MutatorService({
      mutatorsDirs: [overrideDir, mutatorsDir],
      cacheDir,
    });
    const catalog = svc.listCatalog();
    expect(catalog).toHaveLength(1);
    expect(catalog[0].name).toBe('Override Pack');
  });

  it('validates all discovered standalone units in repo mutators/units/ and composes partial unit subsets cleanly', () => {
    const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-granular-cache-'));
    cleanups.push(() => fs.rmSync(cacheDir, { recursive: true, force: true }));

    const repoMutatorsDir = path.join(findRepoRoot(), 'mutators');
    const svc = new MutatorService({
      mutatorsDirs: [repoMutatorsDir],
      cacheDir,
    });

    // Legacy within-reason-test-pack is retired
    expect(svc.hasPack('within-reason-test-pack')).toBe(false);

    // Every unit under mutators/units/ must validate cleanly with zero errors
    const validation = svc.validateAll();
    expect(validation.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(validation.ok).toBe(true);
    expect(validation.checkedUnits.length).toBeGreaterThanOrEqual(4);

    const allUnits = svc.listUnits();
    const byId = new Map(allUnits.map((u) => [u.id, u]));

    const standardIds = svc.listUnits('standard').map((u) => u.id);
    const mobaIds = svc.listUnits('moba').map((u) => u.id);

    const exampleIds = [
      'zzz_test_arc_spire',
      'zzz_test_rail_bastion',
      'zzz_test_prism_tank',
      'zzz_test_sky_striker',
    ] as const;

    for (const id of exampleIds) {
      expect(byId.has(id)).toBe(true);
      expect(standardIds).toContain(id);
      const unit = byId.get(id)!;
      expect(unit.builders).toBeDefined();
      expect(Object.keys(unit.builders!).sort()).toEqual(['commander', 't1', 't2']);
      expect(unit.options).toBeDefined();
      expect(unit.options!.length).toBeGreaterThanOrEqual(5);
      expect(unit.options!.map((o) => o.key)).toContain('commander_buildable');
      expect(unit.options!.map((o) => o.key)).toContain('cost_mult');
      expect(unit.options!.map((o) => o.key)).toContain('health_mult');
    }

    expect(byId.get('zzz_test_arc_spire')?.category).toBe('economy');
    expect(byId.get('zzz_test_rail_bastion')?.category).toBe('defense');
    expect(byId.get('zzz_test_prism_tank')?.category).toBe('ground');
    expect(byId.get('zzz_test_sky_striker')?.category).toBe('air');

    // Mode scoping on example units: Arc Spire opts into standard+moba, others standard-only
    expect(mobaIds).toContain('zzz_test_arc_spire');
    expect(mobaIds).not.toContain('zzz_test_prism_tank');
    expect(mobaIds).not.toContain('zzz_test_rail_bastion');
    expect(mobaIds).not.toContain('zzz_test_sky_striker');

    expect(svc.hasUnit('zzz_test_prism_tank')).toBe(true);
    expect(svc.hasUnit('does_not_exist')).toBe(false);
    expect(svc.hasUnit('../evil')).toBe(false);

    expect(
      svc.validateUnitIds(
        [
          'zzz_test_sky_striker',
          'zzz_test_prism_tank',
          'zzz_test_sky_striker',
        ],
        'standard',
      ),
    ).toEqual(['zzz_test_prism_tank', 'zzz_test_sky_striker']);
    expect(() => svc.validateUnitIds(['unknown_unit'])).toThrow(
      /Unknown custom unit id/,
    );
    expect(() => svc.validateUnitIds(['../bad'])).toThrow(
      /Invalid custom unit id/,
    );

    const baseGameType = 'Beyond All Reason test-28000';
    // Every discovered unit composes into a valid .sdz
    for (const unit of allUnits) {
      const builtUnit = svc.buildComposedUnitsForGameType(
        [unit.id],
        baseGameType,
        'room-all-check',
      );
      execFileSync('unzip', ['-t', builtUnit.archivePath], { stdio: 'pipe' });
    }

    const builtSingle = svc.buildComposedUnitsForGameType(
      ['zzz_test_prism_tank'],
      baseGameType,
      'room-granular',
      'standard',
    );

    expect(builtSingle.spec.id).toMatch(/^custom-units-[0-9a-f]{12}$/);
    expect(builtSingle.spec.fileName).toMatch(
      /^custom-units-[0-9a-f]{12}_[0-9a-f]{12}\.sdz$/,
    );

    execFileSync('unzip', ['-t', builtSingle.archivePath], { stdio: 'pipe' });

    const pyOut = execFileSync(
      'python3',
      [
        '-c',
        'import json, sys, zipfile; zf=zipfile.ZipFile(sys.argv[1]); print(json.dumps({"names": zf.namelist(), "texts": {n: zf.read(n).decode("utf-8") for n in zf.namelist() if n.endswith((".lua", ".json"))}}))',
        builtSingle.archivePath,
      ],
      { encoding: 'utf8' },
    );
    const parsedZip = JSON.parse(pyOut) as {
      names: string[];
      texts: Record<string, string>;
    };
    const zipNames = [...parsedZip.names].sort();
    const filesInZip = parsedZip.texts;

    expect(filesInZip['modinfo.lua']).toContain('shortName = "BYAR",');

    expect(zipNames).toEqual([
      'language/en/zzz_within_reason_custom_units.json',
      'luarules/gadgets/zzz_mutator_buildoptions.lua',
      'luarules/gadgets/zzz_wr_draft.lua',
      'luarules/gadgets/zzz_wr_telemetry.lua',
      'luaui/widgets/gui_wr_bug_report.lua',
      'luaui/widgets/gui_wr_custom_unit_shape_fallback.lua',
      'modinfo.lua',
      'objects3d/zzz_test_prism_tank.s3o',
      'scripts/zzz_test_prism_tank.lua',
      'unitpics/zzz_test_prism_tank.dds',
      'units/zzz_test_prism_tank.lua',
      'unittextures/zzz_test_prism_tank_1.png',
      'unittextures/zzz_test_prism_tank_2.png',
    ]);

    // Disabled units' assets must be completely excluded
    for (const disabledId of [
      'zzz_test_arc_spire',
      'zzz_test_rail_bastion',
      'zzz_test_sky_striker',
    ]) {
      expect(zipNames.some((n) => n.includes(disabledId))).toBe(false);
      expect(filesInZip['luarules/gadgets/zzz_mutator_buildoptions.lua']).not.toContain(
        disabledId,
      );
    }

    // Language JSON only contains the enabled unit
    const langJson = JSON.parse(
      filesInZip['language/en/zzz_within_reason_custom_units.json'],
    ) as {
      units: { names: Record<string, string>; descriptions: Record<string, string> };
    };
    expect(Object.keys(langJson.units.names)).toEqual(['zzz_test_prism_tank']);
    expect(Object.keys(langJson.units.descriptions)).toEqual([
      'zzz_test_prism_tank',
    ]);
    expect(langJson.units.names.zzz_test_prism_tank).toBe('Prism Vanguard');

    // UnitDef Lua wrapper includes Spring.GetModOptions hooks for all stat options
    const prismUnitLua = filesInZip['units/zzz_test_prism_tank.lua'];
    expect(prismUnitLua).toContain('Spring.GetModOptions');
    expect(prismUnitLua).toContain('barcu_zzz_test_prism_tank_cost_mult');
    expect(prismUnitLua).toContain('barcu_zzz_test_prism_tank_health_mult');
    expect(prismUnitLua).toContain('barcu_zzz_test_prism_tank_damage_mult');
    expect(prismUnitLua).toContain('math.max(1, math.floor(');
    expect(prismUnitLua).toContain('return _origDefs');
    expect(prismUnitLua).not.toContain('//');

    // Buildoptions gadget includes ModOptions builder hooks for prism tank only
    const gadgetLua = filesInZip['luarules/gadgets/zzz_mutator_buildoptions.lua'];
    expect(gadgetLua).toContain('Spring.GetModOptions');
    expect(gadgetLua).toContain('barcu_zzz_test_prism_tank_commander_buildable');
    expect(gadgetLua).toContain('barcu_zzz_test_prism_tank_factory_tier');
    expect(gadgetLua).toContain('GG.DynamicBuildOptions.Add(builtDef.id, builderDef.id)');
    expect(gadgetLua).toContain('["t1"] = { "armvp", "corvp", "legvp", "armlab", "corlab", "leglab" }');

    // modinfo.lua references baseGameType and contains no modOptions state
    const modinfoLua = filesInZip['modinfo.lua'];
    expect(modinfoLua).toContain(`"${baseGameType}"`);
    expect(modinfoLua).not.toContain('barcu_');

    // Determinism across input ordering & duplicate unit IDs, and cache lookup by id
    const builtOrderA = svc.buildComposedUnitsForGameType(
      ['zzz_test_sky_striker', 'zzz_test_prism_tank'],
      baseGameType,
      'room-a',
    );
    const builtOrderB = svc.buildComposedUnitsForGameType(
      ['zzz_test_prism_tank', 'zzz_test_sky_striker', 'zzz_test_prism_tank'],
      baseGameType,
      'room-b',
    );
    expect(builtOrderA.spec.id).toBe(builtOrderB.spec.id);
    expect(builtOrderA.spec.sha256).toBe(builtOrderB.spec.sha256);
    expect(builtOrderA.archivePath).toBe(builtOrderB.archivePath);

    const lookedUp = svc.getBuiltArchive(
      builtSingle.spec.id,
      baseGameType,
      'room-lookup',
    );
    expect(lookedUp?.spec.sha256).toBe(builtSingle.spec.sha256);
    expect(lookedUp?.spec.downloadUrl).toBe(
      `/api/rooms/room-lookup/mutators/${builtSingle.spec.id}.sdz`,
    );
    expect(
      svc.getCachedArchiveById(builtSingle.spec.id, 'room-cached')?.spec.sha256,
    ).toBe(builtSingle.spec.sha256);
  });

  it('generates unitdef_set and customparam Lua hooks and validates Lua 5.1 block balance', () => {
    const { mutatorsDir, cacheDir } = createTempMutatorEnv();
    writePack(
      mutatorsDir,
      'custom-effects-pack',
      {
        id: 'custom_effects',
        name: 'Custom Effects Pack',
        shortName: 'CEP',
        version: 'v1',
        mutator: 'CustomEffects',
        description: 'Tests unitdef_set and customparam options',
        units: [
          {
            id: 'arm_custom_bot',
            name: 'Custom Bot',
            kind: 'unit',
            description: 'Bot with unitdef_set and customparam',
            files: ['units/arm_custom_bot.lua'],
            builders: {
              t1: ['armlab'],
            },
            options: [
              {
                key: 'cloakable_override',
                type: 'bool',
                label: 'Cloakable',
                default: true,
                effect: { kind: 'unitdef_set', field: 'cancloak' },
              },
              {
                key: 'beam_mode',
                type: 'list',
                label: 'Beam mode',
                default: 'pulse',
                items: [
                  { key: 'pulse', name: 'Pulse' },
                  { key: 'burst', name: 'Burst' },
                ],
                effect: { kind: 'customparam', param: 'beam_mode' },
              },
            ],
          },
        ],
      },
      {
        'units/arm_custom_bot.lua':
          'return { arm_custom_bot = { name = "Custom Bot", cancloak = false } }\n',
      },
    );

    const svc = new MutatorService({
      mutatorsDirs: [mutatorsDir],
      cacheDir,
    });
    const built = svc.buildComposedUnitsForGameType(
      ['arm_custom_bot'],
      'Beyond All Reason test-28000',
      'room-effects',
    );
    const pyOut = execFileSync(
      'python3',
      [
        '-c',
        'import json, sys, zipfile; zf=zipfile.ZipFile(sys.argv[1]); print(json.dumps({n: zf.read(n).decode("utf-8") for n in zf.namelist()}))',
        built.archivePath,
      ],
      { encoding: 'utf8' },
    );
    const filesInZip = JSON.parse(pyOut) as Record<string, string>;
    const unitLua = filesInZip['units/arm_custom_bot.lua'];
    const gadgetLua = filesInZip['luarules/gadgets/zzz_mutator_buildoptions.lua'];

    expect(unitLua).toContain('_ud["cancloak"] = _val');
    expect(unitLua).toContain('_ud.customparams["beam_mode"] = tostring(_val)');
    expect(unitLua).toContain('barcu_arm_custom_bot_cloakable_override');
    expect(unitLua).toContain('barcu_arm_custom_bot_beam_mode');
    // Unit without builder options still activates its declared builder group
    expect(gadgetLua).toContain('activeGroups["t1"] = true');
  });

  it('discovers mode packs separately from unit packs and builds deterministic mode archives with optional extra custom units', () => {
    const { mutatorsDir, cacheDir } = createTempMutatorEnv();

    writePack(
      mutatorsDir,
      'moba-rift',
      {
        id: 'moba-rift',
        name: 'MOBA Rift',
        shortName: 'MOBA',
        version: 'v0.1',
        mutator: 'MOBA Rift',
        kind: 'mode',
        description: '5v5 lane mode for BAR',
        units: [
          {
            id: 'zzz_moba_tower',
            name: 'Lane Tower',
            kind: 'building',
            description: 'Defensive lane turret',
            // Even when every unit lists files, mode packs must still include all gadgets/configs/widgets
            files: ['units/zzz_moba_tower.lua'],
          },
        ],
      },
      {
        'luarules/gadgets/zzz_moba_mode.lua': '-- mode gadget\n',
        'luarules/configs/zzz_moba_config.lua': 'return { lanes = 3 }\n',
        'luaui/widgets/zzz_moba_hud.lua': '-- mode hud widget\n',
        'units/zzz_moba_tower.lua': 'return { zzz_moba_tower = { name = "Lane Tower" } }\n',
        'objects3d/zzz_moba_tower.s3o': 'fake-s3o',
        'unittextures/zzz_moba_tower_1.png': 'fake-png',
        'unitpics/zzz_moba_tower.dds': 'fake-dds',
        'scripts/zzz_moba_tower.lua': '-- tower script\n',
        'language/en/zzz_moba_units.json': JSON.stringify({
          units: {
            names: { zzz_moba_tower: 'Lane Tower' },
            descriptions: { zzz_moba_tower: 'Defensive lane turret' },
          },
        }),
      },
    );

    writePack(
      mutatorsDir,
      'extra-unit-pack',
      {
        id: 'extra-units',
        name: 'Extra Units',
        shortName: 'EXU',
        version: 'v1.0',
        mutator: 'ExtraUnits',
        kind: 'units',
        description: 'Optional RTS custom units',
        units: [
          {
            id: 'zzz_extra_tank',
            name: 'Extra Tank',
            kind: 'unit',
            description: 'Extra heavy tank',
            modes: ['standard', 'moba'],
            files: [
              'units/zzz_extra_tank.lua',
              'objects3d/zzz_extra_tank.s3o',
            ],
            builders: {
              t1: ['armvp'],
            },
            options: [
              {
                key: 'health_mult',
                type: 'number',
                label: 'Health',
                min: 0.5,
                max: 2,
                step: 0.1,
                default: 1,
                effect: { kind: 'unitdef_scale', fields: ['health'] },
              },
            ],
          },
        ],
      },
      {
        'units/zzz_extra_tank.lua':
          'return { zzz_extra_tank = { name = "Extra Tank", health = 1200 } }\n',
        'objects3d/zzz_extra_tank.s3o': 'extra-s3o',
      },
    );

    // Invalid kind value should be skipped during discovery
    writePack(
      mutatorsDir,
      'invalid-kind-pack',
      {
        id: 'bad-kind',
        name: 'Bad Kind Pack',
        shortName: 'BADK',
        version: 'v1',
        mutator: 'BadKind',
        kind: 'campaign',
        description: 'Invalid kind',
        units: [],
      },
      {},
    );

    const svc = new MutatorService({
      mutatorsDirs: [mutatorsDir],
      cacheDir,
    });

    const catalog = svc.listCatalog();
    expect(catalog.map((p) => [p.id, p.kind])).toEqual([
      ['extra-units', 'units'],
      ['moba-rift', 'mode'],
    ]);

    const unitCatalog = svc.listUnitCatalog();
    expect(unitCatalog.map((p) => [p.id, p.kind])).toEqual([
      ['extra-units', 'units'],
    ]);

    expect(svc.hasModePack('moba-rift')).toBe(true);
    expect(svc.hasModePack('extra-units')).toBe(false);
    expect(svc.hasModePack('bad-kind')).toBe(false);
    expect(svc.hasModePack('../evil')).toBe(false);

    // Mode-internal units must NOT be indexed as standard RTS custom units
    expect(svc.hasUnit('zzz_moba_tower')).toBe(false);
    expect(svc.hasUnit('zzz_extra_tank')).toBe(true);
    expect(() => svc.validateUnitIds(['zzz_moba_tower'])).toThrow(
      /Unknown custom unit id/,
    );

    const baseGameType = 'Beyond All Reason test-28000';

    // Rejects non-mode, missing, and invalid pack IDs
    expect(() =>
      svc.buildModeArchiveForGameType('extra-units', baseGameType, 'room-1'),
    ).toThrow(/not a mode pack/);
    expect(() =>
      svc.buildModeArchiveForGameType('missing-mode', baseGameType, 'room-1'),
    ).toThrow(/Mode pack not found/);
    expect(() =>
      svc.buildModeArchiveForGameType('../escape', baseGameType, 'room-1'),
    ).toThrow(/Invalid mode pack id/);

    // 1. Mode archive without extra custom units
    const modeOnly = svc.buildModeArchiveForGameType(
      'moba-rift',
      baseGameType,
      'room-moba',
    );
    const modeOnlyEmptyArr = svc.buildModeArchiveForGameType(
      'moba-rift',
      baseGameType,
      'room-moba-empty',
      [],
    );
    const modeViaPackBuild = svc.buildPackForGameType(
      'moba-rift',
      baseGameType,
      'room-moba-pack',
    );

    expect(modeOnly.spec.id).toBe('moba-rift');
    expect(modeOnly.spec.name).toBe('MOBA Rift');
    expect(modeOnlyEmptyArr.spec.sha256).toBe(modeOnly.spec.sha256);
    expect(modeViaPackBuild.spec.sha256).toBe(modeOnly.spec.sha256);
    expect(modeViaPackBuild.archivePath).toBe(modeOnly.archivePath);
    expect(modeOnly.spec.downloadUrl).toBe(
      '/api/rooms/room-moba/mutators/moba-rift.sdz',
    );

    execFileSync('unzip', ['-t', modeOnly.archivePath], { stdio: 'pipe' });

    const inspectZip = (archivePath: string) => {
      const out = execFileSync(
        'python3',
        [
          '-c',
          'import json, sys, zipfile; zf=zipfile.ZipFile(sys.argv[1]); print(json.dumps({"names": zf.namelist(), "texts": {n: zf.read(n).decode("utf-8") for n in zf.namelist() if n.endswith((".lua", ".json"))}}))',
          archivePath,
        ],
        { encoding: 'utf8' },
      );
      return JSON.parse(out) as {
        names: string[];
        texts: Record<string, string>;
      };
    };

    const modeOnlyZip = inspectZip(modeOnly.archivePath);
    expect([...modeOnlyZip.names].sort()).toEqual([
      'language/en/zzz_moba_units.json',
      'luarules/configs/zzz_moba_config.lua',
      'luarules/gadgets/zzz_moba_mode.lua',
      'luaui/widgets/zzz_moba_hud.lua',
      'modinfo.lua',
      'objects3d/zzz_moba_tower.s3o',
      'scripts/zzz_moba_tower.lua',
      'unitpics/zzz_moba_tower.dds',
      'units/zzz_moba_tower.lua',
      'unittextures/zzz_moba_tower_1.png',
    ]);
    expect(modeOnlyZip.texts['modinfo.lua']).toContain(`"${baseGameType}"`);
    expect(modeOnlyZip.texts['modinfo.lua']).toContain('name = "MOBA Rift",');
    expect(modeOnlyZip.texts['modinfo.lua']).toContain('shortName = "MOBA",');

    expect(svc.getCachedArchiveById('moba-rift', 'room-c')?.spec.sha256).toBe(
      modeOnly.spec.sha256,
    );
    expect(
      svc.getBuiltArchive('moba-rift', baseGameType, 'room-b')?.spec.sha256,
    ).toBe(modeOnly.spec.sha256);

    // 2. Mode archive WITH extra custom units
    const modePlus = svc.buildModeArchiveForGameType(
      'moba-rift',
      baseGameType,
      'room-plus',
      ['zzz_extra_tank'],
    );
    const modePlusDup = svc.buildModeArchiveForGameType(
      'moba-rift',
      baseGameType,
      'room-plus-2',
      ['zzz_extra_tank', 'zzz_extra_tank'],
    );
    const expectedUnitHash = sha256Hex(Buffer.from('zzz_extra_tank', 'utf8')).slice(
      0,
      12,
    );
    expect(modePlus.spec.id).toBe(`moba-rift-plus-${expectedUnitHash}`);
    expect(modePlus.spec.name).toBe(`MOBA Rift + Custom (${expectedUnitHash})`);
    expect(modePlus.spec.fileName).toMatch(
      new RegExp(`^moba-rift-plus-${expectedUnitHash}_[0-9a-f]{12}\\.sdz$`),
    );
    expect(modePlusDup.spec.sha256).toBe(modePlus.spec.sha256);
    expect(modePlusDup.archivePath).toBe(modePlus.archivePath);

    execFileSync('unzip', ['-t', modePlus.archivePath], { stdio: 'pipe' });

    const modePlusZip = inspectZip(modePlus.archivePath);
    expect([...modePlusZip.names].sort()).toEqual([
      'language/en/zzz_moba_units.json',
      'language/en/zzz_within_reason_custom_units.json',
      'luarules/configs/zzz_moba_config.lua',
      'luarules/gadgets/zzz_moba_mode.lua',
      'luarules/gadgets/zzz_mutator_buildoptions.lua',
      'luaui/widgets/zzz_moba_hud.lua',
      'modinfo.lua',
      'objects3d/zzz_extra_tank.s3o',
      'objects3d/zzz_moba_tower.s3o',
      'scripts/zzz_moba_tower.lua',
      'unitpics/zzz_moba_tower.dds',
      'units/zzz_extra_tank.lua',
      'units/zzz_moba_tower.lua',
      'unittextures/zzz_moba_tower_1.png',
    ]);
    expect(modePlusZip.texts['units/zzz_extra_tank.lua']).toContain(
      'Spring.GetModOptions',
    );
    expect(modePlusZip.texts['units/zzz_extra_tank.lua']).toContain(
      'barcu_zzz_extra_tank_health_mult',
    );
    expect(modePlusZip.texts['luarules/gadgets/zzz_mutator_buildoptions.lua']).toContain(
      'zzz_extra_tank',
    );
    expect(modePlusZip.texts['modinfo.lua']).toContain('shortName = "MOBA",');
    expect(modePlusZip.texts['luarules/gadgets/zzz_mutator_buildoptions.lua']).toContain(
      'GG.DynamicBuildOptions.Add',
    );
    const customLang = JSON.parse(
      modePlusZip.texts['language/en/zzz_within_reason_custom_units.json'],
    ) as {
      units: { names: Record<string, string>; descriptions: Record<string, string> };
    };
    expect(customLang.units.names).toEqual({ zzz_extra_tank: 'Extra Tank' });
    expect(modePlusZip.texts['modinfo.lua']).toContain(
      `name = "MOBA Rift + Custom (${expectedUnitHash})",`,
    );
    expect(modePlusZip.texts['modinfo.lua']).toContain(`"${baseGameType}"`);

    expect(
      svc.getCachedArchiveById(modePlus.spec.id, 'room-lookup')?.spec.sha256,
    ).toBe(modePlus.spec.sha256);
    expect(
      svc.getBuiltArchive(modePlus.spec.id, baseGameType, 'room-lookup')?.spec
        .sha256,
    ).toBe(modePlus.spec.sha256);
  });

  it('rejects conflicting asset paths when composing extra custom units onto a mode pack', () => {
    const { mutatorsDir, cacheDir } = createTempMutatorEnv();

    writePack(
      mutatorsDir,
      'conflict-mode',
      {
        id: 'conflict-mode',
        name: 'Conflict Mode',
        shortName: 'CFM',
        version: 'v1',
        mutator: 'ConflictMode',
        kind: 'mode',
        description: 'Mode with conflicting asset',
        units: [],
      },
      {
        'units/shared_unit.lua': 'return { shared_unit = { name = "Mode Version" } }\n',
      },
    );

    writePack(
      mutatorsDir,
      'conflict-units',
      {
        id: 'conflict-units',
        name: 'Conflict Units',
        shortName: 'CFU',
        version: 'v1',
        mutator: 'ConflictUnits',
        kind: 'units',
        description: 'Unit pack colliding with mode pack',
        units: [
          {
            id: 'shared_unit',
            name: 'Shared Unit',
            kind: 'unit',
            description: 'Collides with mode pack',
            files: ['units/shared_unit.lua'],
          },
        ],
      },
      {
        'units/shared_unit.lua': 'return { shared_unit = { name = "Unit Version" } }\n',
      },
    );

    const svc = new MutatorService({
      mutatorsDirs: [mutatorsDir],
      cacheDir,
    });

    expect(() =>
      svc.buildModeArchiveForGameType(
        'conflict-mode',
        'Beyond All Reason test-28000',
        'room-conflict',
        ['shared_unit'],
      ),
    ).toThrow(/Conflicting asset path "units\/shared_unit\.lua"/);
  });

  it('lets fresh MutatorService delegate mode packs through buildPackForGameType even with file-listed units', () => {
    const { mutatorsDir, cacheDir } = createTempMutatorEnv();

    writePack(
      mutatorsDir,
      'fresh-mode',
      {
        id: 'fresh-mode',
        name: 'Fresh Mode',
        shortName: 'FRM',
        version: 'v1',
        mutator: 'FreshMode',
        kind: 'mode',
        description: 'Cold-cache delegation test',
        units: [
          {
            id: 'zzz_fresh_unit',
            name: 'Fresh Unit',
            kind: 'unit',
            description: 'Listed unit',
            files: ['units/zzz_fresh_unit.lua'],
          },
        ],
      },
      {
        'units/zzz_fresh_unit.lua': 'return { zzz_fresh_unit = { name = "Fresh" } }\n',
        'luarules/gadgets/zzz_fresh_gadget.lua': '-- gadget\n',
        'luaui/widgets/zzz_fresh_widget.lua': '-- widget\n',
      },
    );

    const svc = new MutatorService({
      mutatorsDirs: [mutatorsDir],
      cacheDir,
    });

    const built = svc.buildPackForGameType(
      'fresh-mode',
      'Beyond All Reason test-28000',
      'room-fresh',
    );
    const out = execFileSync(
      'python3',
      [
        '-c',
        'import json, sys, zipfile; zf=zipfile.ZipFile(sys.argv[1]); print(json.dumps(sorted(zf.namelist())))',
        built.archivePath,
      ],
      { encoding: 'utf8' },
    );
    expect(JSON.parse(out)).toEqual([
      'luarules/gadgets/zzz_fresh_gadget.lua',
      'luaui/widgets/zzz_fresh_widget.lua',
      'modinfo.lua',
      'units/zzz_fresh_unit.lua',
    ]);
  });
});
