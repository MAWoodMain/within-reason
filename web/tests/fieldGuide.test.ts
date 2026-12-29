import { expect, it } from 'vitest';
import { byId, catalog, factions, matches, roster, suggestions } from '../src/atlas/catalog.js';
import { factionLore, unitLore } from '../src/atlas/lore.js';

it('makes every design reachable and gives each collection a lead and a story', () => {
  expect(roster.length).toBe(catalog.length);
  expect(byId.size).toBe(roster.length);
  for (const faction of factions) {
    expect(roster.find(u => u.faction === faction.name)?.id).toBe(faction.lead);
    expect(factionLore[faction.name].story).toBeTruthy();
  }
  for (const u of roster) {
    expect(unitLore(u), u.id).toBeTruthy();
    expect(unitLore(u), u.id).not.toBe(factionLore[u.faction].story);
  }
});

it('searches across roles, tiers, names and factions, ignoring case and spacing', () => {
  const marshal = byId.get('zzz_column_marshal')!;
  expect(matches(marshal, ' T1    MARSHAL commander  dust ')).toBe(true);
  expect(matches(marshal, 'building')).toBe(false);
  expect(matches(marshal, 'Cortex')).toBe(false);
});

it('suggests similar entries without adding duplicates to comparisons', () => {
  const first = byId.get('armcom')!;
  const selected = new Set([first, byId.get('corcom')!]);
  const results = suggestions(first, selected);
  expect(results.some(u => u.id === 'legcom')).toBe(true);
  expect(results.every(u => !selected.has(u) && u.kind === first.kind)).toBe(true);
});
