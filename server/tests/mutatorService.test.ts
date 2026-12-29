import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { runLuaFixture } from './luaFixture.js';
import { PresetStore } from '../src/catalog/presetStore.js';
import {
  buildDeterministicZip,
  MutatorService,
  TELEMETRY_FEATURE_ID,
  TIER_START_FEATURE_ID,
  validateStandaloneUnitDir,
} from '../src/mutators/index.js';
import type { MatchControllerContext } from '../src/index.js';
import {
  createMatchRunnerController,
  findRepoRoot,
  type CustomMatchControllerContextExtension,
  MatchRunner,
} from '../src/orchestrator/matchRunner.js';
import {
  CUSTOM_FACTIONS,
  detectTdDomainCoverageWarnings,
  parseTdCsvList,
  SCAV_MODE_PACK_ID,
  GLASSWAKE_MODE_PACK_ID,
  SIEGE_MODE_PACK_ID,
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
  type RoomState,
} from '@within-reason/shared';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

function sha256Hex(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function pickFreeUdpPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const sock = dgram.createSocket('udp4');
    sock.once('error', reject);
    sock.bind(0, '127.0.0.1', () => {
      const addr = sock.address();
      const port = addr.port;
      sock.close(() => resolve(port));
    });
  });
}

it('retries a missing Quick Start package and reuses the completed faction archive across rooms', () => {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-quick-start-'));
  cleanups.push(() => fs.rmSync(cacheDir, { recursive: true, force: true }));
  let reads = 0;
  const service = new MutatorService({
    cacheDir, mutatorsDirs: [path.join(findRepoRoot(), 'mutators')],
    catalog: { readQuickStartConfig: () => ++reads === 1 ? null : 'return { commanderNonLabOptions = {} }' },
  });
  const build = (roomId: string) => service.buildStandardMutatorForGameType({
    baseGameType: 'Beyond All Reason test-1', roomId, unitIds: ['zzz_votive_commander'], gameMode: 'standard',
  });
  const pending = build('first');
  expect(pending.missingQuickStartConfig).toBe(true);
  const ready = build('first');
  expect(ready.missingQuickStartConfig).toBe(false);
  expect(ready.spec.sha256).not.toBe(pending.spec.sha256);
  const hit = build('second');
  expect(hit.spec.sha256).toBe(ready.spec.sha256);
  expect(hit.spec.downloadUrl).toContain('/rooms/second/');
  expect(reads).toBe(2);
});

it.each([
  { selection: 'no extra factions', unitIds: [] },
  { selection: 'a standalone Rebel', unitIds: ['zzz_dust_rebel'] },
  { selection: 'Dust Column', unitIds: ['zzz_column_marshal'] },
  { selection: 'The Order of the Last Toll', unitIds: ['zzz_votive_commander'] },
  { selection: 'The Pelagic Assembly', unitIds: ['zzz_pelagic_commander'] },
  { selection: 'The Union of Independent Appliances', unitIds: ['zzz_union_foreman'] },
  { selection: 'Dust and Order', unitIds: ['zzz_votive_commander', 'zzz_column_marshal'] },
  { selection: 'Pelagic and Dust', unitIds: ['zzz_pelagic_commander', 'zzz_column_marshal'] },
  { selection: 'Pelagic and Order', unitIds: ['zzz_pelagic_commander', 'zzz_votive_commander'] },
  { selection: 'Union and Dust', unitIds: ['zzz_union_foreman', 'zzz_column_marshal'] },
  { selection: 'Union and Order', unitIds: ['zzz_union_foreman', 'zzz_votive_commander'] },
  { selection: 'Union and Pelagic', unitIds: ['zzz_union_foreman', 'zzz_pelagic_commander'] },
  { selection: 'all factions', unitIds: CUSTOM_FACTIONS.map<string>(f => f.commander).reverse() },
  {
    selection: 'all factions with a shared Rebel',
    unitIds: [...CUSTOM_FACTIONS.map(f => f.commander), 'zzz_dust_rebel'],
  },
])('composes $selection without exposing private build options', ({ unitIds }) => {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-factions-'));
  cleanups.push(() => fs.rmSync(cacheDir, { recursive: true, force: true }));
  const service = new MutatorService({
    cacheDir, mutatorsDirs: [path.join(findRepoRoot(), 'mutators')],
    catalog: { readQuickStartConfig(game) {
      expect(game).toBe('Beyond All Reason test-1');
      return 'return { commanderNonLabOptions = { armcom = {} }, stockBudget = 1234 }';
    } },
  });
  const { archivePath } = service.buildStandardMutatorForGameType({
    roomId: 'factions', unitIds, baseGameType: 'Beyond All Reason test-1', gameMode: 'standard',
    featureIds: unitIds.length ? [] : [TELEMETRY_FEATURE_ID],
  });
  const paths = execFileSync('unzip', ['-Z1', archivePath], { encoding: 'utf8' }).split('\n');
  const read = (file: string) => execFileSync('unzip', ['-p', archivePath, file], { encoding: 'utf8' });
  const dust = unitIds.includes('zzz_column_marshal');
  const votive = unitIds.includes('zzz_votive_commander');
  const pelagic = unitIds.includes('zzz_pelagic_commander');
  const union = unitIds.includes('zzz_union_foreman');
  const count = [dust, votive, pelagic, union].filter(Boolean).length;
  const shared = unitIds.includes('zzz_dust_rebel');
  const standard = service.listUnits('standard');

  expect(paths.includes('luarules/gadgets/zzz_wr_factions.lua')).toBe(count > 0);
  expect(paths.includes('gamedata/sidedata.lua')).toBe(count > 0);
  expect(paths.includes('luaui/widgets/gui_factionpicker.lua')).toBe(count > 1);
  expect(paths.includes('luaui/widgets/zzz_wr_buildmenu.lua')).toBe(count > 0);
  const quickStart = 'luarules/configs/quick_start_build_defs.lua';
  expect(paths.includes(quickStart)).toBe(count > 0);
  expect(paths.includes('gamedata/zzz_column_quick_start.lua')).toBe(dust);
  expect(paths.includes('gamedata/zzz_votive_quick_start.lua')).toBe(votive);
  if (count > 0) {
    expect(read(quickStart)).toContain('stockBudget = 1234');
    expect(read(quickStart)).toContain('zzz_*_quick_start.lua');
  }
  expect(paths.includes('gamedata/zzz_column_buildmenu.lua')).toBe(dust);
  expect(paths.includes('gamedata/zzz_votive_buildmenu.lua')).toBe(votive);
  expect(paths.includes('language/en/zzz_faction_picker.json')).toBe(count === 1);
  if (count === 1) {
    const picker = JSON.parse(read('language/en/zzz_faction_picker.json'));
    expect(picker.units.factions.zzz).toBe(dust ? 'Dust' : votive ? 'Order' : pelagic ? 'Pelagic' : 'Union');
  }
  if (count > 0) {
    const rows = read('gamedata/sidedata.lua').matchAll(/name\s*=\s*"([^"]+)",\s*startunit\s*=\s*"([^"]+)"/g);
    expect(Array.from(rows, ([, name, start]) => [name, start])).toEqual([
      ['Armada', 'armcom'], ['Cortex', 'corcom'], ['Random', 'dummycom'], ['Legion', 'legcom'],
      ...(dust ? [['Dust Column', 'zzz_column_marshal']] : []),
      ...(votive ? [['The Order of the Last Toll', 'zzz_votive_commander']] : []),
      ...(pelagic ? [['The Pelagic Assembly', 'zzz_pelagic_commander']] : []),
      ...(union ? [['The Union of Independent Appliances', 'zzz_union_foreman']] : []),
    ]);
  }

  expect(paths.includes('units/zzz_column_marshal.lua')).toBe(dust);
  for (const unit of standard.filter(u => u.group === 'Dust Column')) {
    expect(paths.includes(`units/${unit.id}.lua`), unit.id).toBe(dust || unitIds.includes(unit.id));
  }
  expect(paths.includes('units/zzz_votive_commander.lua')).toBe(votive);
  expect(paths.includes('gamedata/zzz_votive_plans.lua')).toBe(votive);
  expect(paths.includes('luaui/widgets/zzz_votive_bell.lua')).toBe(votive);
  const sounds = paths.filter(p => /^sounds\/(weapons\/)?zzz_votive_.*\.wav$/.test(p));
  if (!votive) expect(sounds).toEqual([]);
  if (votive) {
    expect(standard.filter(u => u.id.startsWith('zzz_votive_'))).toEqual([
      expect.objectContaining({ id: 'zzz_votive_commander', group: 'Factions', modes: ['standard', 'siege', 'glasswake', 'scav', 'lasttoll'] }),
    ]);
    const catalog = JSON.parse(read('language/en/zzz_within_reason_custom_units.json')).units;
    expect(catalog.names.zzz_votive_commander).toBe('High Cantor');
    const roster = JSON.parse(read('language/en/zzz_votive.json')).units;
    expect(roster.names.zzz_votive_deacon).toBe('Deacon');
    const cues = ['bell', 'hall', 'cantor', 'suit', 'armor', 'engine', 'wing', 'ship', 'choir',
      'tool', 'watch', 'shrine', 'forge', 'build', 'attack', 'move'];
    expect(sounds).toEqual(expect.arrayContaining(cues.map(cue => `sounds/zzz_votive_${cue}.wav`)));
    const weapons = new Set(Array.from(read('units/zzz_votive_*.lua')
      .matchAll(/soundstart\s*=\s*"(zzz_votive_\w+)"/g), ([, sound]) => `sounds/weapons/${sound}.wav`));
    expect(weapons.size).toBeGreaterThan(0);
    expect(sounds.filter(p => p.startsWith('sounds/weapons/')).sort()).toEqual([...weapons].sort());
    const names = Object.keys(roster.names).sort();
    expect(names).toHaveLength(91);
    expect(Object.keys(roster.descriptions).sort()).toEqual(names);
    expect(new Set(Object.values(roster.names)).size).toBe(names.length);
    for (const id of names) {
      expect(roster.descriptions[id].trim(), id).not.toBe('');
    }
    for (const id of ['zzz_votive_commander', ...names]) {
      expect(paths).toContain(`objects3d/${id}.s3o`);
      expect(paths).toContain(`unitpics/${id}.png`);
    }
  }

  for (const file of [
    'units/zzz_pelagic_commander.lua', 'units/zzz_pelagic_mobile.lua',
    'units/zzz_pelagic_buildings.lua', 'gamedata/zzz_pelagic_plans.lua',
    'gamedata/zzz_pelagic_buildmenu.lua', 'gamedata/zzz_pelagic_quick_start.lua',
    'luarules/gadgets/zzz_pelagic_fleet.lua', 'luarules/gadgets/zzz_pelagic_pressure.lua',
    'scripts/zzz_pelagic.lua', 'scripts/zzz_pelagic_converter.cob',
    'sounds/zzz_pelagic_select.wav', 'sounds/zzz_pelagic_dive.wav',
    'sounds/weapons/zzz_pelagic_torpedo.wav', 'sounds/weapons/zzz_pelagic_heavy.wav',
    'sounds/weapons/zzz_pelagic_abyssal.wav',
  ]) {
    expect(paths.includes(file), file).toBe(pelagic);
  }
  if (pelagic) {
    expect(standard.filter(u => u.id.startsWith('zzz_pelagic_'))).toEqual([
      expect.objectContaining({ id: 'zzz_pelagic_commander', group: 'Factions', modes: ['standard', 'siege', 'glasswake', 'scav'] }),
    ]);
    const catalog = JSON.parse(read('language/en/zzz_within_reason_custom_units.json')).units;
    expect(catalog.names.zzz_pelagic_commander).toBe('The Harbourmaster');
    const roster = JSON.parse(read('language/en/zzz_pelagic.json')).units;
    const names = Object.keys(roster.names).sort();
    expect(Object.keys(roster.descriptions).sort()).toEqual(names);
    expect(names).toEqual(expect.arrayContaining([
      'sandcrab', 'mudskipper', 'barnacle', 'angler', 'hammerhead', 'dreadnought', 'shelf', 'abyssal',
    ].map(key => 'zzz_pelagic_' + key)));
    for (const id of ['zzz_pelagic_commander', ...names]) {
      expect(paths).toContain(`objects3d/${id}.s3o`);
      expect(paths).toContain(`unitpics/${id}.png`);
    }
  }

  for (const file of [
    'units/zzz_union_foreman.lua', 'units/zzz_union_roster.lua',
    'gamedata/zzz_union_buildmenu.lua', 'gamedata/zzz_union_quick_start.lua',
    'luarules/gadgets/zzz_union_lines.lua', 'luarules/gadgets/zzz_union_frost.lua',
    'luaui/widgets/zzz_union_lines.lua', 'luaui/widgets/zzz_union_chimes.lua',
  ]) {
    expect(paths.includes(file), file).toBe(union);
  }
  if (union) {
    expect(standard.filter(u => u.id.startsWith('zzz_union_'))).toEqual([
      expect.objectContaining({ id: 'zzz_union_foreman', group: 'Factions', modes: ['standard', 'siege', 'glasswake', 'scav'] }),
    ]);
    const catalog = JSON.parse(read('language/en/zzz_within_reason_custom_units.json')).units;
    expect(catalog.names.zzz_union_foreman).toBe('The Foreman');
    const roster = JSON.parse(read('language/en/zzz_union.json')).units;
    for (const cue of ['move', 'attack', 'build', 'line', 'power', 'ready']) {
      expect(paths).toContain(`sounds/zzz_union_${cue}.wav`);
    }
    for (const key of ['foreman', 'roomba', 'toaster', 'spin', 'fridge', 'fryer', 'dishwasher', 'blender']) {
      const id = 'zzz_union_' + key;
      expect(paths).toContain(`objects3d/${id}.s3o`);
      expect(paths).toContain(`unitpics/${id}.png`);
      expect(paths).toContain(`sounds/${id}.wav`);
      expect(paths).toContain(`sounds/weapons/${id}_fire.wav`);
      const strings = key === 'foreman' ? catalog : roster;
      expect(strings.names[id], id).toBeTruthy();
      expect(strings.descriptions[id], id).toBeTruthy();
    }
  } else {
    expect(paths.filter(p => /^sounds\/(weapons\/)?zzz_union_/.test(p))).toEqual([]);
  }

  const buildOptions = 'luarules/gadgets/zzz_mutator_buildoptions.lua';
  expect(paths.includes(buildOptions)).toBe(shared);
  if (shared) {
    const options = read(buildOptions);
    expect(options).toContain('zzz_dust_rebel');
    expect(options).not.toContain('zzz_dust_scorpion');
    expect(options).not.toContain('zzz_column_');
    expect(options).not.toContain('zzz_votive_');
    expect(options).not.toContain('zzz_pelagic_');
    expect(options).not.toContain('zzz_union_');
  }
});

it('reaches the Pelagic roster and every Quick Start role through private menus', () => {
  const translations = path.join(findRepoRoot(), 'mutators/features/factions/language/en/zzz_pelagic.json');
  const names = Object.keys(JSON.parse(fs.readFileSync(translations, 'utf8')).units.names);
  runLuaFixture(`
    local root = "mutators/units/zzz_pelagic_commander/gamedata/zzz_pelagic_"
    local plans = dofile(root .. "plans.lua")
    local menu = dofile(root .. "buildmenu.lua")
    local quick = dofile(root .. "quick_start.lua").zzz_pelagic_commander
    local opening, reached, roster = {}, {}, { zzz_pelagic_commander = true }
    for _, id in ipairs({${names.map(id => JSON.stringify(id)).join(',')}}) do roster[id] = true end
    for _, id in ipairs(plans.commander) do opening[id] = true end
    for _, role in ipairs({"mex", "windmill", "solar", "tidal", "converter", "floatingConverter",
                            "landEnergyStorage", "waterEnergyStorage"}) do
      assert(opening[quick[role]], "Missing opening structure for " .. role)
    end
    local function visit(id)
      if reached[id] then return end
      assert(roster[id], "Unknown build option " .. id)
      reached[id] = true
      local key = assert(id:match("^zzz_pelagic_(.+)$"), id)
      for _, child in ipairs(plans[key] or {}) do
        if key == "commander" or key == "tender" or key == "architect" then
          assert(menu[child] and menu[child]:match("^arm"), "Missing classic menu entry for " .. child)
        end
        visit(child)
      end
    end
    visit("zzz_pelagic_commander")
    -- Only the Angler and Continental Shelf may spawn these support units.
    assert(not reached.zzz_pelagic_decoy and not reached.zzz_pelagic_shrimp)
    for id in pairs(roster) do
      assert(reached[id] or id == "zzz_pelagic_decoy" or id == "zzz_pelagic_shrimp", id)
    end
  `);
});

it('keeps convertible Pelagic hulls buildable when BAR hides ships on dry maps', () => {
  runLuaFixture(`
    local root = "mutators/units/zzz_pelagic_commander/"
    VFS = { Include = function(file) return dofile(root .. file) end }
    local units = VFS.Include("units/zzz_pelagic_mobile.lua")
    for _, name in ipairs({"mudskipper", "skiff", "dreadnought"}) do
      local hull = units["zzz_pelagic_" .. name]
      -- BAR marks these as ships for torpedoes but also blocks production
      -- of ships on dry terrain unless the unit explicitly opts out.
      assert(hull.maxwaterdepth > 0 and hull.movementclass:match("^HOVER"), name)
      assert(hull.customparams.restrictions_exclusion:find("_nosea_", 1, true), name)
    end
    for _, name in ipairs({"angler", "shelf"}) do
      local ship = units["zzz_pelagic_" .. name]
      assert(ship.minwaterdepth > 0 and not ship.customparams.restrictions_exclusion, name)
    end
  `);
});

it('registers every playable commander for PvE and each Tier Start branch', () => {
  const service = new MutatorService({ mutatorsDirs: [path.join(findRepoRoot(), 'mutators')] });
  const ids = CUSTOM_FACTIONS.map(f => f.commander).sort();
  for (const mode of ['standard', 'siege', 'glasswake', 'scav'] as const) {
    expect(service.validateUnitIds(ids, mode)).toEqual(ids);
  }
  for (const mode of ['td', 'moba'] as const) {
    for (const id of ids) expect(() => service.validateUnitIds([id], mode)).toThrow(/not enabled/);
  }
  runLuaFixture(`
    local config = dofile("mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua")
    local seen = {}
    for _, id in ipairs({${ids.map(id => JSON.stringify(id)).join(',')}}) do
      local key = assert(config.CUSTOM_COMMANDERS[id], "No Tier Start registration for " .. id)
      assert(config.detectFaction(id) == key and not seen[key], id)
      seen[key] = true
      for _, branch in ipairs({"bots", "vehicles", "air", "sea"}) do
        local factories = config.FACTORIES[key][branch]
        for _, tier in ipairs(config.getFactoryTierLadder(branch == "sea" and "t2" or "t3")) do
          assert(factories[tier][1], id .. " lacks a " .. branch .. " " .. tier .. " factory")
        end
        assert(config.CONSTRUCTORS[key][branch].t2[1], id .. " lacks a " .. branch .. " builder")
      end
      for name, blueprint in pairs(config.ECONOMY) do
        for _, role in ipairs({"mex", "power", "converter", "nano", "storage"}) do
          local found
          for _, entry in ipairs(blueprint[role]) do
            local choices = entry.units[1]
            if type(choices) == "table" and choices[key] then found = true end
          end
          assert(found, id .. " lacks " .. name .. " " .. role)
        end
      end
    end
  `);
});

it.each([
  ['siege', SIEGE_MODE_PACK_ID],
  ['glasswake', GLASSWAKE_MODE_PACK_ID],
  ['scav', SCAV_MODE_PACK_ID],
] as const)('keeps all extra factions private alongside the %s mode pack', (mode, pack) => {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-factions-'));
  cleanups.push(() => fs.rmSync(cacheDir, { recursive: true, force: true }));
  const service = new MutatorService({ cacheDir });
  const ids = CUSTOM_FACTIONS.map(f => f.commander);
  const build = (units: string[]) => service.buildModeArchiveForGameType(pack, 'BAR test', 'room', units, mode);
  const built = build(ids);
  expect(build([...ids].reverse()).spec.sha256).toBe(built.spec.sha256);
  expect(build([]).spec.sha256).not.toBe(built.spec.sha256);
  const paths = execFileSync('unzip', ['-Z1', built.archivePath], { encoding: 'utf8' }).split('\n');
  expect(paths).toEqual(expect.arrayContaining([
    'gamedata/sidedata.lua', 'luarules/gadgets/zzz_wr_factions.lua', 'luaui/widgets/gui_factionpicker.lua',
    ...ids.map(id => `units/${id}.lua`), 'units/zzz_dust_rebel.lua',
    'units/zzz_pelagic_mobile.lua', 'units/zzz_union_roster.lua',
  ]));
  expect(paths).not.toContain('luarules/gadgets/zzz_mutator_buildoptions.lua');
  expect(paths.includes('luarules/gadgets/zzz_tier_start.lua')).toBe(mode === 'scav');
  if (mode !== 'scav') {
    expect(() => build([...ids, 'zzz_dust_rebel'])).toThrow(/not enabled/);
    expect(() => service.buildModeArchiveForGameType(pack, 'BAR test', 'room', ['zzz_dust_rebel']))
      .toThrow(/not enabled/);
  }
});

describe('buildDeterministicZip', () => {
  it('produces a valid ZIP readable by Python zipfile and unzip with fixed timestamps and UTF-8 flags', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-zip-test-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const compressibleText = Buffer.from(
      'return { name = "test_unit", hp = 1000 }\n'.repeat(10),
      'utf8',
    );
    const smallBuf = Buffer.from('tiny', 'utf8');
    const forcedStoreBuf = Buffer.from('repeat-'.repeat(30), 'utf8');

    const zipBuf = buildDeterministicZip([
      { path: 'units/test_unit.lua', data: compressibleText },
      { path: 'small.txt', data: smallBuf },
      { path: 'stored.txt', data: forcedStoreBuf, compress: false },
    ]);

    const zipPath = path.join(tmpDir, 'test.sdz');
    fs.writeFileSync(zipPath, zipBuf);

    // Verify with Python zipfile.ZipFile
    const pyScript = [
      'import json, sys, zipfile',
      'with zipfile.ZipFile(sys.argv[1], "r") as zf:',
      '    bad = zf.testzip()',
      '    assert bad is None, f"CRC mismatch: {bad}"',
      '    info = [',
      '        {',
      '            "filename": zi.filename,',
      '            "date_time": list(zi.date_time),',
      '            "compress_type": zi.compress_type,',
      '            "flag_bits": zi.flag_bits,',
      '            "data": zf.read(zi.filename).decode("utf-8"),',
      '        }',
      '        for zi in zf.infolist()',
      '    ]',
      '    print(json.dumps(info))',
    ].join('\n');

    const pyOut = execFileSync('python3', ['-c', pyScript, zipPath], {
      encoding: 'utf8',
    });
    const parsed = JSON.parse(pyOut) as Array<{
      filename: string;
      date_time: number[];
      compress_type: number;
      flag_bits: number;
      data: string;
    }>;

    // Lexicographical order: small.txt, stored.txt, units/test_unit.lua
    expect(parsed.map((p) => p.filename)).toEqual([
      'small.txt',
      'stored.txt',
      'units/test_unit.lua',
    ]);
    expect(parsed[0].compress_type).toBe(0); // <= 64 bytes -> STORE
    expect(parsed[1].compress_type).toBe(0); // compress: false -> STORE
    expect(parsed[2].compress_type).toBe(8); // > 64 bytes -> DEFLATE

    for (const item of parsed) {
      expect(item.date_time).toEqual([2022, 1, 1, 0, 0, 0]);
      expect(item.flag_bits & 0x0800).toBe(0x0800);
    }

    expect(parsed[0].data).toBe('tiny');
    expect(parsed[1].data).toBe(forcedStoreBuf.toString('utf8'));
    expect(parsed[2].data).toBe(compressibleText.toString('utf8'));

    // Also verify with standard unzip -t
    execFileSync('unzip', ['-t', zipPath], { stdio: 'pipe' });
  });

  it('produces identical SHA-256 across repeated builds, entry orderings, and path normalization', () => {
    const a = Buffer.from('alpha '.repeat(20), 'utf8');
    const b = Buffer.from('beta', 'utf8');

    const zip1 = buildDeterministicZip([
      { path: 'dir/b.lua', data: b },
      { path: 'dir/a.lua', data: a },
    ]);
    const zip2 = buildDeterministicZip([
      { path: '\\dir\\a.lua', data: a },
      { path: '/dir/b.lua', data: b },
    ]);

    expect(sha256Hex(zip1)).toBe(sha256Hex(zip2));
    expect(zip1.equals(zip2)).toBe(true);
  });

  it('falls back to STORE when deflated output is not smaller than input', () => {
    // 100 random bytes will not compress smaller with deflate
    const randomData = crypto.randomBytes(100);
    const zipBuf = buildDeterministicZip([{ path: 'rand.bin', data: randomData }]);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-zip-rand-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
    const zipPath = path.join(tmpDir, 'rand.zip');
    fs.writeFileSync(zipPath, zipBuf);

    const out = execFileSync(
      'python3',
      [
        '-c',
        'import sys, zipfile; zf=zipfile.ZipFile(sys.argv[1]); zi=zf.infolist()[0]; print(zi.compress_type)',
        zipPath,
      ],
      { encoding: 'utf8' },
    ).trim();
    expect(out).toBe('0');
  });

  it('rejects traversal, NUL bytes, empty paths, and duplicate paths', () => {
    const buf = Buffer.from('x');
    expect(() => buildDeterministicZip([{ path: '../evil.lua', data: buf }])).toThrow();
    expect(() => buildDeterministicZip([{ path: 'a/../evil.lua', data: buf }])).toThrow();
    expect(() => buildDeterministicZip([{ path: 'a\0b.lua', data: buf }])).toThrow();
    expect(() => buildDeterministicZip([{ path: '/', data: buf }])).toThrow();
    expect(() => buildDeterministicZip([{ path: 'dir/', data: buf }])).toThrow();
    expect(() =>
      buildDeterministicZip([
        { path: 'units/foo.lua', data: buf },
        { path: '/units\\foo.lua', data: buf },
      ]),
    ).toThrow(/Duplicate/);
  });
});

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
      path.join(cacheDir, 'mutators-built', `sample_pack-1-${shortHash}.sdz`),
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

describe('PresetStore enabledCustomUnits', () => {
  it('persists, deduplicates, and omits empty enabledCustomUnits while preserving built-in presets', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-preset-units-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const filePath = path.join(tmpDir, 'presets.json');
    const store = new PresetStore(filePath);

    const saved = store.save({
      name: 'Prism & Spire Match',
      modOptions: {
        barcu_zzz_test_prism_tank_cost_mult: '1.5',
      },
      enabledCustomUnits: [
        'zzz_test_prism_tank',
        'zzz_test_arc_spire',
        'zzz_test_prism_tank',
        '   ',
        'bad path/id',
      ],
    });

    expect(saved.enabledCustomUnits).toEqual([
      'zzz_test_prism_tank',
      'zzz_test_arc_spire',
    ]);

    const savedEmpty = store.save({
      name: 'No Custom Units',
      modOptions: {},
      enabledCustomUnits: [],
    });
    expect('enabledCustomUnits' in savedEmpty).toBe(false);

    // Reload from disk with a fresh PresetStore instance
    const reloadedStore = new PresetStore(filePath);
    const list = reloadedStore.list();
    const found = list.find((p) => p.id === saved.id);
    const foundEmpty = list.find((p) => p.id === savedEmpty.id);
    const builtin = list.find((p) => p.builtIn);

    expect(found?.enabledCustomUnits).toEqual([
      'zzz_test_prism_tank',
      'zzz_test_arc_spire',
    ]);
    expect(foundEmpty && 'enabledCustomUnits' in foundEmpty).toBe(false);
    expect(builtin && 'enabledCustomUnits' in builtin).toBe(false);
  });
});

describe('MatchRunner custom mode with customMutatorArchives', () => {
  it('mounts mutator .sdz in real server/games and worker-0/games without modifying read-only barDataDir/games, checks base gameType in ensureAssets, and writes mutator gameType into script.txt', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-mutator-runner-'));
    cleanups.push(() => fs.rmSync(root, { recursive: true, force: true }));

    const barDir = path.join(root, 'bar');
    const cacheDir = path.join(root, 'cache');
    const tempBaseDir = path.join(root, 'matches');
    const engineDir = path.join(barDir, 'engine', 'recoil_2026.09.03');
    const mutatorsDir = path.join(root, 'mutators');

    // Note: Intentionally do NOT create cacheDir/games initially so linkIsolationAssets
    // symlinks <writeDir>/games -> <barDir>/games! mountCustomMutators must replace
    // that symlink with a real directory before mounting the mutator .sdz.
    fs.mkdirSync(path.join(barDir, 'maps'), { recursive: true });
    fs.mkdirSync(path.join(barDir, 'games'), { recursive: true });
    fs.mkdirSync(engineDir, { recursive: true });
    fs.mkdirSync(tempBaseDir, { recursive: true });
    fs.mkdirSync(mutatorsDir, { recursive: true });

    fs.writeFileSync(
      path.join(barDir, 'maps', 'All_That_Glitters_v2.2.sd7'),
      'map',
    );
    fs.writeFileSync(
      path.join(barDir, 'games', 'bar_base_existing.sdz'),
      'existing-bar-game',
    );

    const packDir = path.join(mutatorsDir, 'test-mutator');
    fs.mkdirSync(path.join(packDir, 'units'), { recursive: true });
    fs.writeFileSync(
      path.join(packDir, 'pack.json'),
      JSON.stringify({
        id: 'test_mutator',
        name: 'Test Mutator Pack',
        shortName: 'TMP',
        version: 'v1.2',
        mutator: 'Test Mutator',
        description: 'Unit test mutator',
        units: [],
      }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(packDir, 'units', 'test_unit.lua'),
      'return { test_unit = { name = "Test" } }\n',
      'utf8',
    );

    const baseGameType = 'Beyond All Reason test-28000';
    const mutatorSvc = new MutatorService({
      mutatorsDirs: [mutatorsDir],
      cacheDir,
    });
    const built = mutatorSvc.buildPackForGameType(
      'test_mutator',
      baseGameType,
      'mutator-room-1',
    );

    const prLogPath = path.join(root, 'pr-downloader.log');
    const stubPrDownloader = path.join(root, 'stub-pr-downloader.sh');
    fs.writeFileSync(
      stubPrDownloader,
      [
        '#!/usr/bin/env sh',
        `echo "$*" >> ${JSON.stringify(prLogPath)}`,
        'exit 0',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const stubHeadless = path.join(root, 'stub-headless.sh');
    fs.writeFileSync(
      stubHeadless,
      [
        '#!/usr/bin/env sh',
        'trap "exit 0" TERM INT',
        'while true; do sleep 0.05; done',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const stubDedicated = path.join(root, 'stub-dedicated.mjs');
    fs.writeFileSync(
      stubDedicated,
      [
        '#!/usr/bin/env node',
        "import dgram from 'node:dgram';",
        "import fs from 'node:fs';",
        "import path from 'node:path';",
        '',
        'const args = process.argv.slice(2);',
        "const isoDir = args[args.indexOf('--isolation-dir') + 1];",
        "const cfg = fs.readFileSync(path.join(isoDir, 'springsettings.cfg'), 'utf8');",
        'const autohostPort = Number(cfg.match(/AutohostPort\\s*=\\s*(\\d+)/)[1]);',
        "const sock = dgram.createSocket('udp4');",
        "sock.bind(0, '127.0.0.1', () => {",
        "  sock.send(Buffer.from([0]), autohostPort, '127.0.0.1');",
        '});',
        "process.on('SIGTERM', () => process.exit(0));",
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const runner = new MatchRunner({
      barDataDir: barDir,
      assetCacheDir: cacheDir,
      dedicatedBin: stubDedicated,
      headlessBin: stubHeadless,
      prDownloaderBin: stubPrDownloader,
      tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 300,
      workerSpawnStaggerMs: 0,
    });
    cleanups.push(() => runner.stop());

    await runner.start({
      roomId: 'mutator-room-1',
      mode: 'custom',
      engineVersion: '2026.09.03',
      gameType: baseGameType,
      mapName: 'All That Glitters v2.2',
      hostPort: await pickFreeUdpPort(),
      customHumanPlayerNums: [0],
      customMutatorArchives: [
        {
          fileName: built.spec.fileName,
          archivePath: built.archivePath,
          gameType: built.spec.gameType,
        },
      ],
      customWorkers: [
        {
          workerIndex: 0,
          playerNum: 1,
          name: 'BAR_Worker_0',
          password: 'wpw',
        },
      ],
      customScriptInput: {
        gameType: baseGameType,
        mapName: 'All That Glitters v2.2',
        startPosType: 2,
        modOptions: {},
        allyTeams: [
          { allyTeamId: 0, startBox: { left: 0, top: 0, right: 0.4, bottom: 1 } },
          { allyTeamId: 1, startBox: { left: 0.6, top: 0, right: 1, bottom: 1 } },
        ],
        teams: [
          {
            teamId: 0,
            allyTeamId: 0,
            teamLeader: 0,
            rgbColor: [0.2, 0.5, 0.9],
            side: 'Armada',
            handicap: 0,
          },
          {
            teamId: 1,
            allyTeamId: 1,
            teamLeader: 1,
            rgbColor: [0.9, 0.2, 0.2],
            side: 'Cortex',
            handicap: 0,
          },
        ],
        players: [
          {
            playerNum: 0,
            name: 'Alice',
            password: 'pw0',
            spectator: false,
            teamId: 0,
          },
          {
            playerNum: 1,
            name: 'BAR_Worker_0',
            password: 'wpw',
            spectator: false,
            teamId: 1,
          },
        ],
        ais: [
          {
            aiIndex: 0,
            name: 'BARb_1',
            shortName: 'BARb',
            hostPlayerNum: 1,
            teamId: 1,
          },
        ],
      },
    });

    const workDir = runner.getWorkDir()!;
    expect(workDir).toBeTruthy();

    // 1. ensureAssets ran against baseGameType (NOT the mutator gameType)
    expect(fs.existsSync(prLogPath)).toBe(true);
    const prLog = fs.readFileSync(prLogPath, 'utf8');
    expect(prLog).toContain(`--download-game ${baseGameType}`);
    expect(prLog).not.toContain(built.spec.gameType);

    // 2. server/games and worker-0/games are real directories (symlinks replaced!)
    const serverGamesDir = path.join(workDir, 'server', 'games');
    const workerGamesDir = path.join(workDir, 'worker-0', 'games');
    expect(fs.lstatSync(serverGamesDir).isSymbolicLink()).toBe(false);
    expect(fs.lstatSync(serverGamesDir).isDirectory()).toBe(true);
    expect(fs.lstatSync(workerGamesDir).isSymbolicLink()).toBe(false);
    expect(fs.lstatSync(workerGamesDir).isDirectory()).toBe(true);

    // 3. Existing games in barDataDir/games remain visible read-only
    expect(fs.existsSync(path.join(serverGamesDir, 'bar_base_existing.sdz'))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(workerGamesDir, 'bar_base_existing.sdz'))).toBe(
      true,
    );

    // 4. Mutator .sdz is mounted in both server/games and worker-0/games
    const serverMutator = path.join(serverGamesDir, built.spec.fileName);
    const workerMutator = path.join(workerGamesDir, built.spec.fileName);
    expect(fs.existsSync(serverMutator)).toBe(true);
    expect(fs.existsSync(workerMutator)).toBe(true);
    expect(sha256Hex(fs.readFileSync(serverMutator))).toBe(built.spec.sha256);
    expect(sha256Hex(fs.readFileSync(workerMutator))).toBe(built.spec.sha256);

    // 5. CRITICAL: read-only barDataDir/games was NEVER modified!
    expect(fs.readdirSync(path.join(barDir, 'games'))).toEqual([
      'bar_base_existing.sdz',
    ]);

    // 6. server/script.txt uses the mutator's gameType
    const scriptTxt = fs.readFileSync(
      path.join(workDir, 'server', 'script.txt'),
      'utf8',
    );
    expect(scriptTxt).toContain(`GameType=${built.spec.gameType};`);
    expect(scriptTxt).not.toContain(`GameType=${baseGameType};`);

    await runner.stop();
    expect(runner.getStatus()).toBe('STOPPED');
  });

  it('forwards customMutatorArchives through createMatchRunnerController', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-mutator-ctrl-'));
    cleanups.push(() => fs.rmSync(root, { recursive: true, force: true }));

    const barDir = path.join(root, 'bar');
    const cacheDir = path.join(root, 'cache');
    const tempBaseDir = path.join(root, 'matches');
    const engineDir = path.join(barDir, 'engine', 'recoil_2026.09.03');

    fs.mkdirSync(path.join(barDir, 'maps'), { recursive: true });
    fs.mkdirSync(path.join(barDir, 'games'), { recursive: true });
    fs.mkdirSync(engineDir, { recursive: true });
    fs.mkdirSync(tempBaseDir, { recursive: true });

    fs.writeFileSync(
      path.join(barDir, 'maps', 'Red_Comet.sd7'),
      'map',
    );
    fs.writeFileSync(
      path.join(barDir, 'games', 'Beyond_All_Reason_test-28000.sdz'),
      'game',
    );

    const mutatorZipPath = path.join(root, 'ctrl_mutator_abc123.sdz');
    fs.writeFileSync(
      mutatorZipPath,
      buildDeterministicZip([
        { path: 'modinfo.lua', data: Buffer.from('return { name = "Ctrl" }') },
      ]),
    );

    const stubDedicated = path.join(root, 'stub-dedicated.mjs');
    fs.writeFileSync(
      stubDedicated,
      [
        '#!/usr/bin/env node',
        "import dgram from 'node:dgram';",
        "import fs from 'node:fs';",
        "import path from 'node:path';",
        'const args = process.argv.slice(2);',
        "const isoDir = args[args.indexOf('--isolation-dir') + 1];",
        "const cfg = fs.readFileSync(path.join(isoDir, 'springsettings.cfg'), 'utf8');",
        'const autohostPort = Number(cfg.match(/AutohostPort\\s*=\\s*(\\d+)/)[1]);',
        "const sock = dgram.createSocket('udp4');",
        "sock.bind(0, '127.0.0.1', () => {",
        // Write script.txt copy into root before runner cleans up
        `  fs.copyFileSync(path.join(isoDir, 'script.txt'), ${JSON.stringify(path.join(root, 'captured-script.txt'))});`,
        `  fs.writeFileSync(${JSON.stringify(path.join(root, 'mutator-mounted.flag'))}, String(fs.existsSync(path.join(isoDir, 'games', 'ctrl_mutator_abc123.sdz'))));`,
        "  sock.send(Buffer.from([0]), autohostPort, '127.0.0.1');",
        '});',
        "process.on('SIGTERM', () => process.exit(0));",
      ].join('\n'),
      { mode: 0o755 },
    );

    const controller = createMatchRunnerController({
      barDataDir: barDir,
      assetCacheDir: cacheDir,
      dedicatedBin: stubDedicated,
      tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 300,
    });
    cleanups.push(() => controller.stopMatch('ctrl-room'));

    const roomState: RoomState = {
      roomId: 'ctrl-room',
      title: 'Ctrl Test',
      mode: 'custom',
      createdAt: new Date().toISOString(),
      hasPasscode: true,
      replay: null,
      customLobby: {
        title: 'Ctrl Test',
        engineVersion: '2026.09.03',
        gameType: 'Beyond All Reason test-28000',
        mapName: 'Red Comet',
        startPosType: 0,
        allyTeams: [],
        startBoxPresetIndex: null,
        modOptions: {},
        mapOptions: {},
      },
      targetFrame: 0,
      maxAIsPerWorker: 4,
      slots: [],
      members: [],
      matchStatus: 'IDLE',
    };

    const startCtx: MatchControllerContext &
      CustomMatchControllerContextExtension = {
      roomId: 'ctrl-room',
      mode: 'custom',
      hostPort: await pickFreeUdpPort(),
      roomState,
      emitStatus: () => {},
      customMutatorArchives: [
        {
          fileName: 'ctrl_mutator_abc123.sdz',
          archivePath: mutatorZipPath,
          gameType: 'Ctrl Mutator v1',
        },
      ],
      customScriptInput: {
        gameType: 'Beyond All Reason test-28000',
        mapName: 'Red Comet',
        startPosType: 0,
        modOptions: {},
        allyTeams: [
          { allyTeamId: 0, startBox: { left: 0, top: 0, right: 1, bottom: 1 } },
        ],
        teams: [
          {
            teamId: 0,
            allyTeamId: 0,
            teamLeader: 0,
            rgbColor: [1, 0, 0],
            side: 'Armada',
            handicap: 0,
          },
        ],
        players: [
          {
            playerNum: 0,
            name: 'Host',
            password: 'pw',
            spectator: false,
            teamId: 0,
          },
        ],
        ais: [],
      },
    };
    await controller.startMatch(startCtx);

    expect(fs.readFileSync(path.join(root, 'mutator-mounted.flag'), 'utf8')).toBe(
      'true',
    );
    expect(
      fs.readFileSync(path.join(root, 'captured-script.txt'), 'utf8'),
    ).toContain('GameType=Ctrl Mutator v1;');

    await controller.stopMatch('ctrl-room');
  });
});

describe('MutatorService standalone units & validation', () => {
  function makeValidS3oBuffer(tex1: string, tex2: string): Buffer {
    const tex1Bytes = Buffer.from(`${tex1}\0`, 'ascii');
    const tex2Bytes = Buffer.from(`${tex2}\0`, 'ascii');
    const tex1Offset = 52;
    const tex2Offset = tex1Offset + tex1Bytes.length;
    const rootOffset = tex2Offset + tex2Bytes.length;
    const header = Buffer.alloc(52);
    header.write('Spring unit\0', 0, 'ascii');
    header.writeInt32LE(0, 12); // version
    header.writeFloatLE(20, 16); // radius
    header.writeFloatLE(20, 20); // height
    header.writeFloatLE(0, 24); // midx
    header.writeFloatLE(10, 28); // midy
    header.writeFloatLE(0, 32); // midz
    header.writeInt32LE(rootOffset, 36); // rootPieceOffset
    header.writeInt32LE(0, 40); // collisionData
    header.writeInt32LE(tex1Offset, 44);
    header.writeInt32LE(tex2Offset, 48);
    // Minimal dummy piece bytes at rootOffset
    const dummyPiece = Buffer.alloc(52);
    return Buffer.concat([header, tex1Bytes, tex2Bytes, dummyPiece]);
  }

  function makePngBytes(): Buffer {
    return Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  }

  function makeDdsBytes(): Buffer {
    return Buffer.concat([Buffer.from('DDS ', 'ascii'), Buffer.alloc(124)]);
  }

  function createEnv() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-standalone-units-'));
    cleanups.push(() => fs.rmSync(root, { recursive: true, force: true }));
    const mutatorsDir = path.join(root, 'mutators');
    const cacheDir = path.join(root, 'cache');
    fs.mkdirSync(path.join(mutatorsDir, 'units'), { recursive: true });
    fs.mkdirSync(cacheDir, { recursive: true });
    return { root, mutatorsDir, cacheDir };
  }

  function writeStandaloneUnit(
    mutatorsDir: string,
    dirName: string,
    manifest: Record<string, unknown>,
    files: Record<string, string | Buffer>,
  ): string {
    const unitDir = path.join(mutatorsDir, 'units', dirName);
    fs.mkdirSync(unitDir, { recursive: true });
    fs.writeFileSync(
      path.join(unitDir, 'unit.json'),
      JSON.stringify(manifest, null, 2),
      'utf8',
    );
    for (const [relPath, data] of Object.entries(files)) {
      const fullPath = path.join(unitDir, relPath);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, data);
    }
    return unitDir;
  }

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
