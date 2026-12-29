import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MutatorService, validateStandaloneUnitDir } from '../src/mutators/index.js';
import {
  detectTdDomainCoverageWarnings,
  parseTdCsvList,
  TD_BUILTIN_CREEPS,
  TD_BUILTIN_TOWERS,
  TD_DEFAULT_MOD_OPTIONS,
  TD_DIFFICULTIES,
  TD_DOMAINS,
  TD_LAYOUTS,
  TD_MAP_FILE_NAME,
  TD_MAP_NAME,
  TD_MODE_PACK_ID,
  TD_PREP_MODES,
  TD_TOWER_CATEGORIES,
  TD_WAVE_PRESETS,
  type BarMutatorUnitSummary,
} from '@within-reason/shared';
import { createEnv } from './fixtures/mutators.js';

describe('Tower Defense catalogs, manifests and split graphs', () => {
  it('exposes curated TD catalog constants, CSV parsing, and domain coverage warnings', () => {
    expect(TD_MAP_NAME).toBe('Full Metal Plate 1.7');
    expect(TD_MAP_FILE_NAME).toBe('full_metal_plate_1.7.sd7');
    expect(TD_MODE_PACK_ID).toBe('tower-defense');

    expect(TD_LAYOUTS.map((l) => l.id)).toEqual([
      'serpentine',
      'spiral',
      'dual_merge',
      'u_bend',
      'whaletail_pier',
    ]);
    expect(TD_DOMAINS.map((d) => d.id)).toEqual([
      'standard',
      'swarm',
      'fast',
      'armored',
      'stealth',
      'air',
      'boss',
    ]);
    expect(TD_TOWER_CATEGORIES.map((c) => c.id)).toEqual([
      'basic',
      'splash',
      'heavy',
      'anti_air',
      'support',
    ]);
    expect(TD_WAVE_PRESETS.map((w) => w.id)).toEqual([
      'quick_15',
      'standard_30',
      'endless',
    ]);
    expect(TD_DIFFICULTIES.map((d) => d.id)).toEqual([
      'casual',
      'normal',
      'hard',
      'insane',
    ]);
    expect(TD_PREP_MODES.map((p) => p.id)).toEqual(['timed', 'manual', 'auto']);

    expect(TD_BUILTIN_TOWERS).toHaveLength(14);
    expect(new Set(TD_BUILTIN_TOWERS.map((t) => t.id)).size).toBe(14);
    for (const t of TD_BUILTIN_TOWERS) {
      expect(t.id).toMatch(/^zzz_td_twr_/);
      expect(t.cost).toBeGreaterThan(0);
    }
    const mercury = TD_BUILTIN_TOWERS.find((t) => t.id === 'zzz_td_twr_mercury');
    expect(mercury?.rangeOverride).toBe(1600);
    expect(mercury?.footprint).toEqual([4, 4]);
    const sensor = TD_BUILTIN_TOWERS.find((t) => t.id === 'zzz_td_twr_sensor');
    expect(sensor?.counters).toContain('stealth');

    expect(TD_BUILTIN_CREEPS).toHaveLength(16);
    expect(new Set(TD_BUILTIN_CREEPS.map((c) => c.id)).size).toBe(16);
    for (const c of TD_BUILTIN_CREEPS) {
      expect(c.id).toMatch(/^zzz_td_crp_/);
      expect(c.baseHp).toBeGreaterThan(0);
      expect(c.baseSpeed).toBeGreaterThan(0);
    }
    const coveredDomains = new Set(TD_BUILTIN_CREEPS.flatMap((c) => c.domains));
    expect([...coveredDomains].sort()).toEqual(
      ['air', 'armored', 'boss', 'fast', 'standard', 'stealth', 'swarm'].sort(),
    );

    expect(TD_DEFAULT_MOD_OPTIONS.td_mode).toBe('1');
    expect(TD_DEFAULT_MOD_OPTIONS.td_layout).toBe('serpentine');
    expect(TD_DEFAULT_MOD_OPTIONS.deathmode).toBe('neverend');
    expect(TD_DEFAULT_MOD_OPTIONS.globallos).toBe('1');

    expect(parseTdCsvList(undefined, ['a', 'b'])).toEqual(['a', 'b']);
    expect(parseTdCsvList(' zzz_a , zzz_b , zzz_a , ', ['fallback'])).toEqual([
      'zzz_a',
      'zzz_b',
    ]);
    expect(parseTdCsvList('', ['fallback'])).toEqual([]);

    const allIds = TD_BUILTIN_TOWERS.map((t) => t.id);
    expect(
      detectTdDomainCoverageWarnings(allIds, ['standard', 'air', 'stealth']),
    ).toEqual([]);

    const noAntiAir = allIds.filter(
      (id) => !['zzz_td_twr_flak', 'zzz_td_twr_cir', 'zzz_td_twr_mercury'].includes(id),
    );
    const airWarn = detectTdDomainCoverageWarnings(noAntiAir, ['standard', 'air']);
    expect(airWarn.some((w) => /air/i.test(w))).toBe(true);

    const noSensor = allIds.filter((id) => id !== 'zzz_td_twr_sensor');
    const stealthWarn = detectTdDomainCoverageWarnings(noSensor, ['standard', 'stealth']);
    expect(stealthWarn.some((w) => /stealth/i.test(w))).toBe(true);

    const customStealthTower: BarMutatorUnitSummary = {
      id: 'zzz_custom_detector',
      name: 'Custom Detector',
      kind: 'building',
      description: 'Detects stealth',
      modes: ['td'],
      td: {
        role: 'tower',
        category: 'support',
        cost: 120,
        counters: ['stealth'],
      },
    };
    expect(
      detectTdDomainCoverageWarnings(
        [...noSensor, 'zzz_custom_detector'],
        ['standard', 'stealth'],
        [customStealthTower],
      ),
    ).toEqual([]);
  });

  it('validates custom TD tower/creep unit.json manifests, scopes listUnits("td"), and emits zzz_td_custom_packs.lua', () => {
    const { mutatorsDir, cacheDir } = createEnv();

    const writeStandaloneTdUnit = (
      id: string,
      manifestExtra: Record<string, unknown>,
      kind: 'unit' | 'building' = 'building',
    ): string => {
      const unitDir = path.join(mutatorsDir, 'units', id);
      fs.mkdirSync(path.join(unitDir, 'units'), { recursive: true });
      fs.writeFileSync(
        path.join(unitDir, 'unit.json'),
        JSON.stringify({
          id,
          name: `Unit ${id}`,
          kind,
          description: `TD test ${id}`,
          ...manifestExtra,
        }),
        'utf8',
      );
      fs.writeFileSync(
        path.join(unitDir, 'units', `${id}.lua`),
        `return { ${id} = { health = 500 } }\n`,
        'utf8',
      );
      return unitDir;
    };

    // 1. Valid TD tower
    const towerDir = writeStandaloneTdUnit('zzz_td_pack_dart', {
      group: 'BTD Towers',
      modes: ['td'],
      td: {
        role: 'tower',
        category: 'basic',
        cost: 200,
        footprint: [2, 2],
        counters: ['standard', 'fast'],
        levelCostMult: 0.65,
        sellRefundRatio: 0.75,
        packTag: 'btd',
      },
    });
    const towerParsed = JSON.parse(
      fs.readFileSync(path.join(towerDir, 'unit.json'), 'utf8'),
    ) as BarMutatorUnitSummary;
    const towerCheck = validateStandaloneUnitDir(
      towerDir,
      'zzz_td_pack_dart',
      towerParsed,
      [],
    );
    expect(towerCheck.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);

    // 2. Valid TD creep with splitInto (plus its target leaf creep)
    writeStandaloneTdUnit(
      'zzz_btd_red',
      {
        group: 'BTD Bloons',
        modes: ['td'],
        td: {
          role: 'creep',
          domains: ['swarm'],
          tier: 1,
          hp: 50,
          speed: 80,
          bounty: 3,
          livesCost: 1,
          packTag: 'btd',
        },
      },
      'unit',
    );
    const creepDir = writeStandaloneTdUnit(
      'zzz_td_pack_blue_bloon',
      {
        group: 'BTD Bloons',
        modes: ['td'],
        td: {
          role: 'creep',
          domains: ['swarm'],
          tier: 1,
          hp: 100,
          speed: 70,
          bounty: 5,
          livesCost: 1,
          splitInto: { unitId: 'zzz_btd_red', count: 2 },
          packTag: 'btd',
        },
      },
      'unit',
    );
    const creepParsed = JSON.parse(
      fs.readFileSync(path.join(creepDir, 'unit.json'), 'utf8'),
    ) as BarMutatorUnitSummary;
    const creepCheck = validateStandaloneUnitDir(
      creepDir,
      'zzz_td_pack_blue_bloon',
      creepParsed,
      [],
    );
    expect(creepCheck.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);

    // 3. Invalid TD manifests: negative cost, unknown category, unknown domain, invalid splitInto.count <= 0
    const badCostDir = writeStandaloneTdUnit('zzz_td_bad_cost', {
      modes: ['td'],
      td: { role: 'tower', category: 'basic', cost: -50 },
    });
    const badCatDir = writeStandaloneTdUnit('zzz_td_bad_cat', {
      modes: ['td'],
      td: { role: 'tower', category: 'orbital_nuke', cost: 100 },
    });
    const badDomainDir = writeStandaloneTdUnit(
      'zzz_td_bad_domain',
      {
        modes: ['td'],
        td: { role: 'creep', domains: ['alien_void'], tier: 1, hp: 100, speed: 60, bounty: 5 },
      },
      'unit',
    );
    const badSplitDir = writeStandaloneTdUnit(
      'zzz_td_bad_split',
      {
        modes: ['td'],
        td: {
          role: 'creep',
          domains: ['swarm'],
          tier: 1,
          hp: 100,
          speed: 60,
          bounty: 5,
          splitInto: { unitId: 'zzz_btd_red', count: 0 },
        },
      },
      'unit',
    );

    const svc = new MutatorService({
      mutatorsDirs: [mutatorsDir],
      cacheDir,
      quietDiagnostics: true,
    });

    // Mode filtering: TD units appear in listUnits('td'), NOT listUnits('standard')
    const tdUnits = svc.listUnits('td');
    const stdUnits = svc.listUnits('standard');
    expect(tdUnits.map((u) => u.id)).toEqual([
      'zzz_btd_red',
      'zzz_td_pack_blue_bloon',
      'zzz_td_pack_dart',
    ]);
    expect(stdUnits.map((u) => u.id)).not.toContain('zzz_td_pack_dart');
    expect(stdUnits.map((u) => u.id)).not.toContain('zzz_td_pack_blue_bloon');
    expect(tdUnits[1].td).toEqual({
      role: 'creep',
      domains: ['swarm'],
      tier: 1,
      hp: 100,
      speed: 70,
      bounty: 5,
      livesCost: 1,
      splitInto: { unitId: 'zzz_btd_red', count: 2 },
      packTag: 'btd',
    });
    expect(tdUnits[2].td).toEqual({
      role: 'tower',
      category: 'basic',
      cost: 200,
      footprint: [2, 2],
      counters: ['standard', 'fast'],
      levelCostMult: 0.65,
      sellRefundRatio: 0.75,
      packTag: 'btd',
    });

    // Invalid TD units fail validateAll & validateStandaloneUnitDir
    for (const [id, dir] of [
      ['zzz_td_bad_cost', badCostDir],
      ['zzz_td_bad_cat', badCatDir],
      ['zzz_td_bad_domain', badDomainDir],
      ['zzz_td_bad_split', badSplitDir],
    ] as const) {
      const report = svc.validateAll([id]);
      expect(report.ok).toBe(false);
      expect(report.diagnostics.some((d) => d.severity === 'error')).toBe(true);

      const rawBad = JSON.parse(
        fs.readFileSync(path.join(dir, 'unit.json'), 'utf8'),
      ) as BarMutatorUnitSummary;
      const directRes = validateStandaloneUnitDir(dir, id, rawBad, []);
      expect(directRes.diagnostics.some((d) => d.severity === 'error')).toBe(true);
    }

    // 4. Mode archive composition for 'tower-defense' with gameMode='td' emits zzz_td_custom_packs.lua
    const tdModeDir = path.join(mutatorsDir, 'tower-defense');
    fs.mkdirSync(path.join(tdModeDir, 'luarules', 'gadgets'), { recursive: true });
    fs.writeFileSync(
      path.join(tdModeDir, 'pack.json'),
      JSON.stringify({
        id: 'tower-defense',
        name: 'Tower Defense',
        shortName: 'TD',
        version: 'td-v1',
        mutator: 'TowerDefense',
        kind: 'mode',
        description: 'Co-op Tower Defense mode pack',
        units: [],
      }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(tdModeDir, 'luarules', 'gadgets', 'zzz_td_stub.lua'),
      '-- stub\n',
      'utf8',
    );

    const builtTd = svc.buildModeArchiveForGameType(
      'tower-defense',
      'Beyond All Reason test-28000',
      'room-td-custom',
      ['zzz_td_pack_dart', 'zzz_td_pack_blue_bloon'],
      'td',
    );
    execFileSync('unzip', ['-t', builtTd.archivePath], { stdio: 'pipe' });

    const pyOut = execFileSync(
      'python3',
      [
        '-c',
        'import json, sys, zipfile; zf=zipfile.ZipFile(sys.argv[1]); print(json.dumps({n: zf.read(n).decode("utf-8") for n in zf.namelist() if n.endswith((".lua", ".json"))}))',
        builtTd.archivePath,
      ],
      { encoding: 'utf8' },
    );
    const zipTexts = JSON.parse(pyOut) as Record<string, string>;
    const customPacksLua = zipTexts['luarules/configs/zzz_td_custom_packs.lua'];
    expect(customPacksLua).toBeDefined();
    expect(customPacksLua).toContain('zzz_td_pack_dart');
    expect(customPacksLua).toContain('zzz_td_pack_blue_bloon');
    expect(customPacksLua).toContain('splitInto');
    expect(customPacksLua).toContain('zzz_btd_red');
    expect(customPacksLua).toContain('count = 2');
  });

  it('validates TD splitInto graphs: transitively includes descendants and rejects missing, non-creep, and cyclic references', () => {
    const { mutatorsDir, cacheDir } = createEnv();
    const unitsDir = path.join(mutatorsDir, 'units');
    fs.mkdirSync(unitsDir, { recursive: true });

    const writeTdUnit = (
      unitId: string,
      kind: 'building' | 'unit',
      td: Record<string, unknown>,
    ) => {
      const unitDir = path.join(unitsDir, unitId);
      fs.mkdirSync(path.join(unitDir, 'units'), { recursive: true });
      fs.writeFileSync(
        path.join(unitDir, 'unit.json'),
        JSON.stringify({
          id: unitId,
          name: unitId,
          kind,
          description: `Test unit ${unitId}`,
          modes: ['td'],
          td,
        }),
        'utf8',
      );
      fs.writeFileSync(
        path.join(unitDir, 'units', `${unitId}.lua`),
        `return {\n  ${unitId} = {\n    name = "${unitId}",\n    health = 200,\n    footprintx = 2,\n    footprintz = 2,\n    ${kind === 'building' ? 'yardmap = "oo oo",\n' : 'canmove = true,\n    movementclass = "KBOT2",\n'}  },\n}\n`,
        'utf8',
      );
    };

    writeTdUnit('zzz_td_split_leaf', 'unit', {
      role: 'creep',
      domains: ['standard'],
      tier: 1,
      hp: 100,
      speed: 85,
      bounty: 6,
      livesCost: 1,
    });
    writeTdUnit('zzz_td_split_mid', 'unit', {
      role: 'creep',
      domains: ['armored'],
      tier: 3,
      hp: 1000,
      speed: 40,
      bounty: 40,
      livesCost: 2,
      splitInto: { unitId: 'zzz_td_split_leaf', count: 2 },
    });
    writeTdUnit('zzz_td_split_boss', 'unit', {
      role: 'creep',
      domains: ['boss'],
      tier: 5,
      hp: 10000,
      speed: 35,
      bounty: 250,
      livesCost: 5,
      splitInto: { unitId: 'zzz_td_split_mid', count: 2 },
    });
    writeTdUnit('zzz_td_split_missing', 'unit', {
      role: 'creep',
      domains: ['standard'],
      tier: 2,
      hp: 200,
      speed: 60,
      bounty: 10,
      splitInto: { unitId: 'zzz_td_nonexistent_child', count: 2 },
    });
    writeTdUnit('zzz_td_split_self', 'unit', {
      role: 'creep',
      domains: ['standard'],
      tier: 2,
      hp: 200,
      speed: 60,
      bounty: 10,
      splitInto: { unitId: 'zzz_td_split_self', count: 2 },
    });
    writeTdUnit('zzz_td_split_cyc_a', 'unit', {
      role: 'creep',
      domains: ['standard'],
      tier: 2,
      hp: 200,
      speed: 60,
      bounty: 10,
      splitInto: { unitId: 'zzz_td_split_cyc_b', count: 2 },
    });
    writeTdUnit('zzz_td_split_cyc_b', 'unit', {
      role: 'creep',
      domains: ['standard'],
      tier: 2,
      hp: 200,
      speed: 60,
      bounty: 10,
      splitInto: { unitId: 'zzz_td_split_cyc_a', count: 2 },
    });
    writeTdUnit('zzz_td_split_tower', 'building', {
      role: 'tower',
      category: 'basic',
      cost: 100,
    });
    writeTdUnit('zzz_td_split_to_tower', 'unit', {
      role: 'creep',
      domains: ['standard'],
      tier: 2,
      hp: 200,
      speed: 60,
      bounty: 10,
      splitInto: { unitId: 'zzz_td_split_tower', count: 2 },
    });

    const tdModeDir = path.join(mutatorsDir, 'tower-defense');
    fs.mkdirSync(path.join(tdModeDir, 'luarules', 'gadgets'), { recursive: true });
    fs.writeFileSync(
      path.join(tdModeDir, 'pack.json'),
      JSON.stringify({
        id: 'tower-defense',
        name: 'Tower Defense',
        shortName: 'TD',
        version: 'td-v1',
        mutator: 'TowerDefense',
        kind: 'mode',
        description: 'Co-op Tower Defense mode pack',
        units: [],
      }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(tdModeDir, 'luarules', 'gadgets', 'zzz_td_stub.lua'),
      '-- stub\n',
      'utf8',
    );

    const svc = new MutatorService({
      mutatorsDirs: [mutatorsDir],
      cacheDir,
      quietDiagnostics: true,
    });

    // Partial selection of boss automatically pulls in transitive descendants (mid + leaf)
    expect(svc.validateUnitIds(['zzz_td_split_boss'], 'td')).toEqual([
      'zzz_td_split_boss',
      'zzz_td_split_leaf',
      'zzz_td_split_mid',
    ]);

    const built = svc.buildModeArchiveForGameType(
      'tower-defense',
      'Beyond All Reason test-28000',
      'room-partial-split',
      ['zzz_td_split_boss'],
      'td',
    );
    const pyOut = execFileSync(
      'python3',
      [
        '-c',
        'import json, sys, zipfile; zf=zipfile.ZipFile(sys.argv[1]); print(json.dumps({n: zf.read(n).decode("utf-8") for n in zf.namelist() if n.endswith(".lua")}))',
        built.archivePath,
      ],
      { encoding: 'utf8' },
    );
    const zipTexts = JSON.parse(pyOut) as Record<string, string>;
    expect(zipTexts['units/zzz_td_split_boss.lua']).toBeDefined();
    expect(zipTexts['units/zzz_td_split_mid.lua']).toBeDefined();
    expect(zipTexts['units/zzz_td_split_leaf.lua']).toBeDefined();
    expect(zipTexts['luarules/configs/zzz_td_custom_packs.lua']).toContain('zzz_td_split_leaf');

    // Missing, cyclic, and non-creep targets throw on validateUnitIds
    expect(() => svc.validateUnitIds(['zzz_td_split_missing'], 'td')).toThrow(
      /missing splitInto/i,
    );
    expect(() => svc.validateUnitIds(['zzz_td_split_self'], 'td')).toThrow(
      /cyclic/i,
    );
    expect(() => svc.validateUnitIds(['zzz_td_split_cyc_a'], 'td')).toThrow(
      /cyclic/i,
    );
    expect(() => svc.validateUnitIds(['zzz_td_split_to_tower'], 'td')).toThrow(
      /not a TD creep/i,
    );

    // Static validator (npm run validate:units) catches the same split graph defects
    expect(svc.validateAll(['zzz_td_split_boss']).ok).toBe(true);
    const missingRep = svc.validateAll(['zzz_td_split_missing']);
    expect(missingRep.ok).toBe(false);
    expect(missingRep.diagnostics.some((d) => d.code === 'TD_SPLIT_MISSING_TARGET')).toBe(true);

    const selfRep = svc.validateAll(['zzz_td_split_self']);
    expect(selfRep.ok).toBe(false);
    expect(selfRep.diagnostics.some((d) => d.code === 'TD_SPLIT_CYCLE')).toBe(true);

    const cycRep = svc.validateAll(['zzz_td_split_cyc_a']);
    expect(cycRep.ok).toBe(false);
    expect(cycRep.diagnostics.some((d) => d.code === 'TD_SPLIT_CYCLE')).toBe(true);

    const towerRep = svc.validateAll(['zzz_td_split_to_tower']);
    expect(towerRep.ok).toBe(false);
    expect(towerRep.diagnostics.some((d) => d.code === 'TD_SPLIT_INVALID_TARGET')).toBe(true);

    // Boundary check on split depth limit: 8 split edges (9 bodies) accepted; 9 split edges (10 bodies) rejected
    for (let i = 9; i >= 0; i -= 1) {
      writeTdUnit(`zzz_td_chain_${i}`, 'unit', {
        role: 'creep',
        domains: ['standard'],
        tier: 1,
        hp: 100,
        speed: 70,
        bounty: 5,
        livesCost: 1,
        ...(i < 9 ? { splitInto: { unitId: `zzz_td_chain_${i + 1}`, count: 1 } } : {}),
      });
    }
    const chainSvc = new MutatorService({
      mutatorsDirs: [mutatorsDir],
      cacheDir,
      quietDiagnostics: true,
    });

    // zzz_td_chain_1 -> ... -> zzz_td_chain_9 has exactly 8 split edges (9 bodies): allowed
    expect(chainSvc.validateUnitIds(['zzz_td_chain_1'], 'td')).toEqual([
      'zzz_td_chain_1',
      'zzz_td_chain_2',
      'zzz_td_chain_3',
      'zzz_td_chain_4',
      'zzz_td_chain_5',
      'zzz_td_chain_6',
      'zzz_td_chain_7',
      'zzz_td_chain_8',
      'zzz_td_chain_9',
    ]);
    expect(chainSvc.validateAll(['zzz_td_chain_1']).ok).toBe(true);

    // zzz_td_chain_0 -> ... -> zzz_td_chain_9 has 9 split edges (10 bodies): rejected
    expect(() => chainSvc.validateUnitIds(['zzz_td_chain_0'], 'td')).toThrow(
      /maximum depth of 8/i,
    );
    const overDepthRep = chainSvc.validateAll(['zzz_td_chain_0']);
    expect(overDepthRep.ok).toBe(false);
    expect(overDepthRep.diagnostics.some((d) => d.code === 'TD_SPLIT_MAX_DEPTH')).toBe(true);
  });
});
