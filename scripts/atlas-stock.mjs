// Refresh the static atlas after updating BAR. No assets or Lua code are copied.
// npx tsc -b shared server && node scripts/atlas-stock.mjs <BAR data directory>
// The committed snapshot uses Beyond All Reason test-32317-cc6cdd6.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { atlasMediaType } from '../server/dist/src/catalog/atlasMedia.js';
import {
  parseSdpEntries, parseUnitTable, poolFilePath, resolveLatestBarRapidVersion,
} from '../server/dist/src/catalog/modOptionsParser.js';

const rapid = resolveLatestBarRapidVersion([process.argv[2]]);
if (!rapid) throw new Error('Supply a BAR data directory containing an installed Rapid package');
const entries = parseSdpEntries(rapid.rootDir, rapid.md5);
if (!entries) throw new Error('Missing package for ' + rapid.gameType);
const files = new Map(entries.map(entry => [entry.name.toLowerCase(), entry]));
function read(path) {
  const entry = files.get(path);
  if (!entry) throw new Error('Missing package entry ' + path);
  return gunzipSync(readFileSync(poolFilePath(rapid.rootDir, entry)));
}
function url(path) {
  if (!files.has(path)) throw new Error('Missing media ' + path);
  if (!atlasMediaType(path)) throw new Error('Review server media allowlist for ' + path);
  return '/api/atlas/' + path;
}

const { units } = JSON.parse(read('language/en/units.json'));
const defs = new Map();
const clips = new Map();
for (const path of files.keys()) {
  if (path.startsWith('sounds/') && path.endsWith('.wav')) clips.set(basename(path, '.wav'), path);
  if (!/^units\/(arm|cor|legion\/).*\.lua$/.test(path)) continue;
  const table = parseUnitTable(read(path).toString());
  for (const [id, unit] of Object.entries(table ?? {})) defs.set(id, unit);
}

// Walk build menus instead of listing every file, which includes experimental,
// campaign and special rules variants that cannot be built in Standard games.
const roster = new Set(['armcom', 'corcom', 'legcom']);
const builds = unit => Object.values(unit.buildoptions ?? {});
for (const id of roster) {
  if (!defs.has(id)) throw new Error('Missing unit ' + id);
  for (const child of builds(defs.get(id))) roster.add(child);
}

function model(unit) {
  const path = 'objects3d/' + unit.objectname.toLowerCase();
  const data = read(path);
  if (data.toString('ascii', 0, 11) !== 'Spring unit') throw new Error('Unsupported model ' + path);
  // S3O v0 header fields point to two NUL-terminated texture names.
  function texture(field) {
    const start = data.readUInt32LE(field);
    if (!start) return undefined;
    return url('unittextures/' + data.toString('utf8', start, data.indexOf(0, start)).toLowerCase());
  }
  return { url: url(path), texture: texture(44), secondary: texture(48) };
}

// The in-game selection gadget layers a distinct effect over the base sound.
// Use these assignments where present, including for walls with no UnitDef audio.
const soundConfig = read('luarules/configs/gui_soundeffects.lua').toString();
const gui = parseUnitTable(soundConfig.replace(/^[\s\S]*?GUIUnitSoundEffects\s*=/, 'return'));
if (!gui) throw new Error('Cannot read GUI sound assignments');
for (const [, id, source] of soundConfig.matchAll(/^GUIUnitSoundEffects\.(\w+)\s*=\s*GUIUnitSoundEffects\.(\w+)/gm)) {
  gui[id] = gui[source];
}

function sounds(id, unit, weapons) {
  const effects = gui[id];
  const result = new Map();
  function add(name, clipsOrId) {
    for (const id of typeof clipsOrId === 'string' ? [clipsOrId] : Object.values(clipsOrId ?? {})) {
      const path = clips.get(id?.toLowerCase());
      if (path && !result.has(path)) result.set(path, { name, url: url(path) });
    }
  }
  add('Select', effects?.BaseSoundSelectType ?? unit.sounds?.select);
  add('Effect', effects?.BaseSoundWeaponType);
  add('Order', effects?.BaseSoundMovementType ?? unit.sounds?.ok);
  add('Activate', effects?.BaseSoundActivate ?? unit.sounds?.activate);
  add('Deactivate', effects?.BaseSoundDeactivate ?? unit.sounds?.deactivate);
  for (const weapon of weapons) add('Fire', weapon.soundstart);
  return [...result.values()];
}

function describe(id) {
  const unit = defs.get(id);
  const weapons = Object.values(unit.weapons ?? {})
    .map(slot => unit.weapondefs?.[slot.def?.toLowerCase()]).filter(Boolean);
  return {
    id, name: units.names[id], faction: units.factions[id.slice(0, 3)],
    kind: unit.speed ? 'unit' : 'building', description: units.descriptions[id],
    tier: Number(unit.customparams?.techlevel ?? 1),
    metal: unit.metalcost, energy: unit.energycost, buildTime: unit.buildtime,
    health: unit.health, speed: unit.speed,
    range: Math.max(0, ...weapons.map(w => w.range ?? 0)) || undefined,
    sight: unit.sightdistance, buildPower: unit.workertime,
    // Switchable solar collectors express generation as negative upkeep.
    // Wind and tide yield depends on the map and is excluded from base output.
    energyProduction: (unit.energymake ?? 0) - Math.min(unit.energyupkeep ?? 0, 0) || undefined,
    energyStorage: unit.energystorage || undefined, metalStorage: unit.metalstorage || undefined,
    radar: unit.radardistance || undefined, sonar: unit.sonardistance || undefined,
    builds: unit.buildoptions && builds(unit),
    image: url('unitpics/' + unit.buildpic.toLowerCase()), model: model(unit),
    sounds: sounds(id, unit, weapons),
  };
}

const catalog = [...roster].sort().map(describe);
for (const unit of catalog) {
  const stats = [unit.tier, unit.metal, unit.energy, unit.buildTime, unit.health, unit.sight];
  if (!unit.name || !unit.description || !unit.faction || !unit.sounds.length || !stats.every(Number.isFinite)) {
    throw new Error('Incomplete atlas data for ' + unit.id);
  }
}
writeFileSync(new URL('../web/src/atlas/stock.json', import.meta.url),
  '[\n' + catalog.map(unit => JSON.stringify(unit)).join(',\n') + '\n]\n');
console.log('Updated', catalog.length, 'units from', rapid.gameType);
