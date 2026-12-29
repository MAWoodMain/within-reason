import { expect, it, vi } from 'vitest';
import { GuideWindow } from '../src/guideWindow.js';
import { byId, catalog, factions, matches, roster, suggestions } from '../src/atlas/catalog.js';
import { factionLore, unitLore } from '../src/atlas/lore.js';

it('makes every design reachable and gives each collection a lead and a story', () => {
  expect(roster.length).toBe(catalog.length);
  expect(byId.size).toBe(roster.length);
  for (const faction of factions) {
    expect(roster.find((u) => u.faction === faction.name)?.id).toBe(faction.lead);
    expect(factionLore[faction.name].story).toBeTruthy();
  }
  for (const u of roster) {
    expect(unitLore(u), u.id).toBeTruthy();
    expect(unitLore(u), u.id).not.toBe(factionLore[u.faction].story);
  }
});

it('pairs the complete Pelagic history with distinct field notes for the fleet', () => {
  const faction = 'The Pelagic Assembly';
  const history = factionLore[faction].history!;
  expect(history.title).toBe('The Thirteenth Lamp');
  expect(history.chapters).toHaveLength(7);
  for (const { heading, paragraphs } of history.chapters) {
    expect(heading).toMatch(/^[^#\r\n]+$/);
    expect(paragraphs.length).toBeGreaterThan(0);
    for (const paragraph of paragraphs) expect(paragraph).not.toMatch(/^#|^>|^!\[/m);
  }
  const fleet = roster.filter((u) => u.faction === faction);
  expect(fleet).toHaveLength(40);
  expect(new Set(fleet.map(unitLore)).size).toBe(fleet.length);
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
  expect(results.some((u) => u.id === 'legcom')).toBe(true);
  expect(results.every((u) => !selected.has(u) && u.kind === first.kind)).toBe(true);
});

it('opens a separate guide once and focuses it again without navigating the lobby', () => {
  const popup = { focus: vi.fn(), closed: false, opener: {} };
  const open = vi.fn(() => popup);
  vi.stubGlobal('window', { open });
  try {
    const guide = new GuideWindow();
    const event = { preventDefault: vi.fn() } as unknown as MouseEvent;
    guide.open(event);
    guide.open(event);
    expect(event.preventDefault).toHaveBeenCalledTimes(2);
    expect(open).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledWith(
      '/?popout=guide#guide',
      '_blank',
      expect.stringContaining('popup'),
    );
    expect(popup.opener).toBeNull();
    expect(popup.focus).toHaveBeenCalledOnce();
    popup.closed = true;
    guide.open(event);
    expect(open).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllGlobals();
  }
});
