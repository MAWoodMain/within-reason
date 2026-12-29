import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';
import { MutatorService, TELEMETRY_FEATURE_ID } from '../src/mutators/index.js';
import { findRepoRoot } from '../src/orchestrator/matchRunner.js';
import {
  CUSTOM_FACTIONS,
  SCAV_MODE_PACK_ID,
  GLASSWAKE_MODE_PACK_ID,
  SIEGE_MODE_PACK_ID,
} from '@within-reason/shared';
import { cleanups } from './fixtures/mutators.js';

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
  const base = build([]);
  expect(base.spec.sha256).not.toBe(built.spec.sha256);
  const paths = execFileSync('unzip', ['-Z1', built.archivePath], { encoding: 'utf8' }).split('\n');
  expect(paths).toEqual(expect.arrayContaining([
    'gamedata/sidedata.lua', 'luarules/gadgets/zzz_wr_factions.lua', 'luaui/widgets/gui_factionpicker.lua',
    ...ids.map(id => `units/${id}.lua`), 'units/zzz_dust_rebel.lua',
    'units/zzz_pelagic_mobile.lua', 'units/zzz_union_roster.lua',
  ]));
  const menu = 'luarules/gadgets/zzz_mutator_buildoptions.lua';
  if (mode === 'siege') {
    expect(paths).toContain('luarules/configs/zzz_tier_start_config.lua');
    expect(paths).toContain('luarules/gadgets/zzz_siege_faction_builders.lua');
    // Adding factions must leave the stock builders' shared economy menu unchanged.
    expect(execFileSync('unzip', ['-p', built.archivePath, menu]))
      .toEqual(execFileSync('unzip', ['-p', base.archivePath, menu]));
  } else {
    expect(paths).not.toContain(menu);
  }
  expect(paths.includes('luarules/gadgets/zzz_tier_start.lua')).toBe(mode === 'scav');
  if (mode !== 'scav') {
    expect(() => build([...ids, 'zzz_dust_rebel'])).toThrow(/not enabled/);
    expect(() => service.buildModeArchiveForGameType(pack, 'BAR test', 'room', ['zzz_dust_rebel']))
      .toThrow(/not enabled/);
  }
});
