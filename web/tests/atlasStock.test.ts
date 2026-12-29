import { expect, it } from 'vitest';
import stock from '../src/atlas/stock.json';
import { byId, related } from '../src/atlas/catalog.js';

it('preserves all three commander production trees, including shared build options', () => {
  const reached = new Set(['armcom', 'corcom', 'legcom']);
  for (const id of reached) {
    const unit = byId.get(id)!;
    expect(unit, id).toBeDefined();
    const children = related(unit).builds;
    expect(children.map(child => child.id)).toEqual(unit.builds ?? []);
    for (const child of children) reached.add(child.id);
  }
  expect([...reached].sort()).toEqual(stock.map(unit => unit.id).sort());
  for (const faction of ['Armada', 'Cortex', 'Legion']) {
    const group = stock.filter(u => u.faction === faction);
    expect(group.some(u => u.tier === 3 && u.kind === 'unit')).toBe(true);
    expect(group.some(u => u.kind === 'building' && u.energy === 0)).toBe(true);
  }
});

it('provides renderable assets, comparison data and recorded audio for the stock roster', () => {
  for (const unit of stock) {
    expect(unit.name && unit.description, unit.id).toBeTruthy();
    const fields = [unit.tier, unit.metal, unit.energy, unit.buildTime, unit.health, unit.sight];
    expect(fields.every(n => Number.isFinite(n) && n >= 0), unit.id).toBe(true);
    expect(unit.image).toMatch(/^\/api\/atlas\/unitpics\/.+\.dds$/);
    expect(unit.model.url).toMatch(/^\/api\/atlas\/objects3d\/.+\.s3o$/);
    expect(unit.model.texture).toMatch(/^\/api\/atlas\/unittextures\/.+\.dds$/);
    expect(unit.sounds.length, unit.id).toBeGreaterThan(0);
    expect(unit.sounds.every(s => s.name && /^\/api\/atlas\/sounds\/.+\.wav$/.test(s.url))).toBe(true);
  }
});
