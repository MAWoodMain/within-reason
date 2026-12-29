import fs from 'node:fs';
import path from 'node:path';
import { CUSTOM_FACTIONS } from '@within-reason/shared';
import { type ResolvedUnitEntry, isPlainObject } from './manifest.js';
import { collectSafeFeatureFiles } from './packFiles.js';
import { escapeLuaString, renderBuildOptionsGadgetLua, renderUnitDefWithModOptions } from './luaGeneration.js';
import type { MutatorCatalog } from './mutatorCatalog.js';

function readPackEnglishTranslations(packDir: string): {
  names: Record<string, string>;
  descriptions: Record<string, string>;
} {
  const names: Record<string, string> = {};
  const descriptions: Record<string, string> = {};
  const langDir = path.join(packDir, 'language', 'en');
  if (!fs.existsSync(langDir)) {
    return { names, descriptions };
  }
  let entries: string[];
  try {
    entries = fs
      .readdirSync(langDir)
      .filter((f) => f.endsWith('.json') && !f.startsWith('.'))
      .sort();
  } catch {
    return { names, descriptions };
  }

  for (const fileName of entries) {
    try {
      const parsed = JSON.parse(
        fs.readFileSync(path.join(langDir, fileName), 'utf8'),
      ) as unknown;
      if (!isPlainObject(parsed) || !isPlainObject(parsed.units)) {
        continue;
      }
      if (isPlainObject(parsed.units.names)) {
        for (const [k, v] of Object.entries(parsed.units.names)) {
          if (typeof v === 'string') {
            names[k] = v;
          }
        }
      }
      if (isPlainObject(parsed.units.descriptions)) {
        for (const [k, v] of Object.entries(parsed.units.descriptions)) {
          if (typeof v === 'string') {
            descriptions[k] = v;
          }
        }
      }
    } catch {
      // Ignore malformed translation files
    }
  }
  return { names, descriptions };
}

export function appendResolvedUnitEntries(
  catalog: MutatorCatalog,
  entriesMap: Map<string, Buffer>,
  resolvedUnits: ResolvedUnitEntry[],
  contextLabel: string,
  unitIndex?: ReadonlyMap<string, ResolvedUnitEntry>,
): void {
  const packTranslationCache = new Map<
    string,
    { names: Record<string, string>; descriptions: Record<string, string> }
  >();
  const langNames: Record<string, string> = {};
  const langDescriptions: Record<string, string> = {};

  const selected = new Set(resolvedUnits.map(({ unit }) => unit.id));
  const factions = CUSTOM_FACTIONS.filter(f => selected.has(f.commander));
  const roster = [...resolvedUnits];
  if (factions.length) {
    const index = unitIndex ?? catalog.buildUnitIndex();
    for (const faction of factions) {
      // A self-contained commander pack has no standalone units to import.
      if (faction.group === null) continue;
      const units = [...index.values()].filter(({ unit }) =>
        unit.group === faction.group && (unit.modes ?? ['standard']).includes('standard'));
      if (!units.length) throw new Error(`Missing roster for ${faction.name}`);
      for (const entry of units) {
        if (selected.has(entry.unit.id)) continue;
        selected.add(entry.unit.id);
        // An implicit dependency must not add build commands to stock units.
        roster.push({ ...entry, unit: { ...entry.unit, builders: undefined } });
      }
    }
  }
  const sortedResolved = roster.sort((a, b) =>
    a.unit.id < b.unit.id ? -1 : a.unit.id > b.unit.id ? 1 : 0,
  );

  const setEntryChecked = (relPath: string, fileData: Buffer): void => {
    const prev = entriesMap.get(relPath);
    if (prev) {
      if (!prev.equals(fileData)) {
        throw new Error(
          `Conflicting asset path "${relPath}" while composing ${contextLabel}`,
        );
      }
    } else {
      entriesMap.set(relPath, fileData);
    }
  };

  if (factions.length) {
    const dir = catalog.resolveFeatureDir('factions');
    if (!dir) throw new Error('Missing factions feature pack');
    for (const file of collectSafeFeatureFiles(dir, 'factions')) {
      // BAR keys labels on the first three letters of a commander ID.
      // Keep its native picker unless several sides would share a label.
      if (factions.length === 1 && file.path === 'luaui/widgets/gui_factionpicker.lua') continue;
      setEntryChecked(file.path, file.data);
    }
    if (factions.length === 1) {
      const faction = factions[0];
      const commander = resolvedUnits.find(({ unit }) => unit.id === faction.commander)!;
      setEntryChecked('language/en/zzz_faction_picker.json', Buffer.from(JSON.stringify({
        units: { factions: { zzz: faction.name.replace(/^The +/i, '').split(' ')[0] } },
        ui: { factionPicker: { factions: { zzz: commander.unit.description } } },
      })));
    }
    // BARb and the engine rely on the original four side indices.
    const sides = [
      { name: 'Armada', startunit: 'armcom' },
      { name: 'Cortex', startunit: 'corcom' },
      { name: 'Random', startunit: 'dummycom' },
      { name: 'Legion', startunit: 'legcom' },
      ...factions.map(f => ({ name: f.name, startunit: f.commander })),
    ];
    const rows = sides.map(s =>
      `  { name = "${escapeLuaString(s.name)}", startunit = "${escapeLuaString(s.startunit)}" },`);
    setEntryChecked('gamedata/sidedata.lua', Buffer.from(['return {', ...rows, '}', ''].join('\n')));
  }

  for (const { sourceDir, sourceLabel, unit } of sortedResolved) {
    const unitFiles = unit.files ?? [];
    const unitDefPath = `units/${unit.id}.lua`;
    let realSourceDir: string;
    try {
      realSourceDir = fs.realpathSync(sourceDir);
    } catch {
      throw new Error(`Missing mutator source directory for unit "${unit.id}" in ${sourceLabel}`);
    }
    const sourceRootPrefix = realSourceDir.endsWith(path.sep)
      ? realSourceDir
      : `${realSourceDir}${path.sep}`;

    for (const relPath of unitFiles) {
      const fullPath = path.resolve(sourceDir, relPath);
      let realFilePath: string;
      try {
        realFilePath = fs.realpathSync(fullPath);
      } catch {
        throw new Error(
          `Missing mutator asset "${relPath}" for unit "${unit.id}" in ${sourceLabel}`,
        );
      }
      if (!realFilePath.startsWith(sourceRootPrefix)) {
        throw new Error(
          `Unsafe mutator asset path "${relPath}" for unit "${unit.id}" in ${sourceLabel}`,
        );
      }

      let fileData = fs.readFileSync(realFilePath);
      if (relPath === unitDefPath && unit.options && unit.options.length > 0) {
        const wrapped = renderUnitDefWithModOptions(
          unit,
          fileData.toString('utf8'),
        );
        fileData = Buffer.from(wrapped, 'utf8');
      }

      setEntryChecked(relPath, fileData);
    }

    let translations = packTranslationCache.get(sourceDir);
    if (!translations) {
      translations = readPackEnglishTranslations(sourceDir);
      packTranslationCache.set(sourceDir, translations);
    }
    langNames[unit.id] = translations.names[unit.id] ?? unit.name;
    langDescriptions[unit.id] =
      translations.descriptions[unit.id] ?? unit.description;
  }

  const sortedLangNames: Record<string, string> = {};
  const sortedLangDescriptions: Record<string, string> = {};
  for (const { unit } of sortedResolved) {
    sortedLangNames[unit.id] = langNames[unit.id];
    sortedLangDescriptions[unit.id] = langDescriptions[unit.id];
  }
  setEntryChecked(
    'language/en/zzz_within_reason_custom_units.json',
    Buffer.from(
      JSON.stringify(
        {
          units: {
            names: sortedLangNames,
            descriptions: sortedLangDescriptions,
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    ),
  );

  const unitsWithBuilders = sortedResolved
    .map((r) => r.unit)
    .filter((u) => u.builders && Object.keys(u.builders).length > 0);
  if (unitsWithBuilders.length > 0) {
    const gadgetLua = renderBuildOptionsGadgetLua(unitsWithBuilders);
    setEntryChecked(
      'luarules/gadgets/zzz_mutator_buildoptions.lua',
      Buffer.from(gadgetLua, 'utf8'),
    );
  }
}
