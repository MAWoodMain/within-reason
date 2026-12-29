import type { AtlasUnit } from './types.js';
import stock from './stock.json';

// Keep the same global ID order as the exporter, even when private units
// sort before or after the commander that owns their pack.
const packs = import.meta.glob<AtlasUnit[]>('./custom/zzz_*.json', { eager: true, import: 'default' });
export const custom = Object.values(packs).flat().sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export const factions = [
  {
    name: 'The Order of the Last Toll',
    label: 'Last Toll',
    color: '#ffbd4a',
    lead: 'zzz_votive_commander',
    mark: 'M12 0l3 4-3 3-3-3zm-1 7v7l-8 5 3-11 2-2zm2 0 3-1 2 2 3 11-8-5zM2 22l10-6 10 6h-7l-3 2-3-2z',
  },
  {
    name: 'Dust Column',
    label: 'Dust Column',
    color: '#ff905f',
    lead: 'zzz_column_marshal',
    mark: 'M0 15 7 4l3 5-4 6zm7 0L16 1l8 14h-5l-3-6-4 6zM1 17h22l-3 3H4zm5 5h12l-6 2z',
  },
  {
    name: 'The Pelagic Assembly',
    label: 'Pelagic',
    color: '#52e6ea',
    lead: 'zzz_pelagic_commander',
    mark: 'M12 0a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM5 9h14l-2 3h-3v7l5-4-2-2h7l-2 7-1-2-9 6-9-6-1 2-2-7h7l-2 2 5 4v-7H7z',
  },
  {
    name: 'The Union of Independent Appliances',
    label: 'Union',
    color: '#5de3dc',
    lead: 'zzz_union_foreman',
    mark: 'M10 0h4v12h-4zM7 2a11 11 0 1 0 10 0v5a7 7 0 1 1-10 0z',
  },
  {
    name: 'Armada',
    label: 'Armada',
    color: '#68ceff',
    lead: 'armcom',
    mark: 'M12 0 24 22l-8-4-4-9-4 9-8 4zM12 13l3 7-3 4-3-4z',
  },
  {
    name: 'Cortex',
    label: 'Cortex',
    color: '#ff667b',
    lead: 'corcom',
    mark: 'M12 0l11 6v5l-11-6-6 4v6l6 4 11-6v5l-11 6-11-6V6zm0 8 7 4-7 4-4-2v-4z',
  },
  {
    name: 'Legion',
    label: 'Legion',
    color: '#bba2ff',
    lead: 'legcom',
    mark: 'M2 2l10 3 10-3-2 6-8 3-8-3zM1 9l9 4v10l-5-4v-5L1 12zm22 0v3l-4 2v5l-5 4V13z',
  },
  {
    name: 'Independent',
    label: 'Independent',
    color: '#6be0be',
    lead: 'zzz_test_prism_tank',
    mark: 'M12 0l5 7-5 3-5-3zm0 24-5-7 5-3 5 3zM0 12l6-4 4 4-4 4zm24 0-6 4-4-4 4-4z',
  },
  {
    name: 'Skyfair',
    label: 'Skyfair',
    color: '#f190d1',
    lead: 'zzz_skyfair_grandwhale',
    mark: 'M12 0l3 7 8-3-4 8 5 5-9-1-3 8-3-8-9 1 5-5-4-8 8 3zm0 8-3 4 3 3 3-3z',
  },
];
export const factionOf = (unit: AtlasUnit) => factions.find((f) => f.name === unit.faction)!;
export const catalog: AtlasUnit[] = [...custom, ...stock] as AtlasUnit[];
export const byId = new Map(catalog.map((u) => [u.id, u]));
export const roster = factions.flatMap((f) =>
  catalog
    .filter((u) => u.faction === f.name)
    .sort(
      (a, b) =>
        Number(b.id === f.lead) - Number(a.id === f.lead) ||
        (a.tier ?? 1) - (b.tier ?? 1) ||
        a.name.localeCompare(b.name, 'en'),
    ),
);

export function matches(unit: AtlasUnit, query: string) {
  const text = [unit.name, unit.description, unit.id, unit.faction, unit.kind, 'T' + unit.tier]
    .join(' ')
    .toLowerCase();
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}
export function related(unit: AtlasUnit) {
  return {
    builds: (unit.builds ?? []).flatMap((id) => byId.get(id) ?? []),
    builders: catalog.filter((candidate) => candidate.builds?.includes(unit.id)),
  };
}
export const stats = [
  ['metal', 'Metal'],
  ['energy', 'Energy'],
  ['buildTime', 'Build time'],
  ['tdCost', 'Gold'],
  ['bounty', 'Bounty'],
  ['livesCost', 'Lives lost'],
  ['health', 'Health'],
  ['range', 'Range'],
  ['speed', 'Speed'],
  ['sight', 'Sight'],
  ['buildPower', 'Build power'],
  ['energyProduction', 'Energy / s'],
  ['energyStorage', 'Energy storage'],
  ['metalStorage', 'Metal storage'],
  ['radar', 'Radar'],
  ['sonar', 'Sonar'],
] as const;
export const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
export const statNote =
  'Base values before match modifiers. Divide build time by build power for seconds. Speed is in map units per second.';

// Suggest the same role across production trees, then nearby tiers and costs.
export function suggestions(base: AtlasUnit, excluded: Set<AtlasUnit>) {
  const cost = (u: AtlasUnit) => u.metal ?? u.tdCost ?? u.bounty ?? 0;
  function score(u: AtlasUnit) {
    const capabilities = ['buildPower', 'range', 'energyProduction', 'bounty', 'tdCost'] as const;
    const differs = capabilities.filter((key) => !!u[key] !== !!base[key]).length;
    return (
      Math.abs((u.tier ?? 1) - (base.tier ?? 1)) * 3 +
      differs * 2 +
      Math.abs(Math.log1p(cost(u)) - Math.log1p(cost(base)))
    );
  }
  return roster
    .filter((u) => u.kind === base.kind && !excluded.has(u))
    .map((u) => ({ u, distance: score(u) }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 12)
    .map((pair) => pair.u);
}
