import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CUSTOM_FACTIONS } from '@within-reason/shared';
import { describe, expect, it } from 'vitest';
import stock from '../src/atlas/stock.json';
import { byId, custom } from '../src/atlas/catalog.js';
import type { AtlasUnit } from '../src/atlas/types.js';

const mutators = new URL('../../mutators/', import.meta.url);

describe('Custom field guide snapshot', () => {
  it('exports designs by defining pack, supports portraits and checks S3O headers', () => {
    execFileSync('python3', [fileURLToPath(new URL('./atlas-custom-fixtures.py', import.meta.url))], {
      stdio: 'pipe',
    });
  });

  it('loads one snapshot per manifest in global unit ID order', () => {
    const snapshots = new URL('../src/atlas/custom/', import.meta.url);
    const units = new URL('units/', mutators);
    const packs = readdirSync(units).filter(pack => existsSync(new URL(pack + '/unit.json', units)));
    expect(readdirSync(snapshots).filter(file => file.endsWith('.json')).sort())
      .toEqual(packs.map(pack => pack + '.json').sort());
    const ids = packs.flatMap(pack => {
      const rows: AtlasUnit[] = JSON.parse(readFileSync(new URL(pack + '.json', snapshots), 'utf8'));
      const keys = rows.map(row => row.id);
      expect(keys, pack).toContain(pack);
      expect(keys, pack).toEqual([...keys].sort());
      return keys;
    });
    expect(custom.map(row => row.id)).toEqual(ids.sort());
  });

  it('covers private faction rosters with working build links', () => {
    const ids = new Set(custom.map(u => u.id));
    expect(ids.size).toBe(custom.length);
    const translations = new URL('features/factions/language/en/', mutators);
    for (const file of readdirSync(translations).filter(name => name.endsWith('.json'))) {
      const { units } = JSON.parse(readFileSync(new URL(file, translations), 'utf8'));
      for (const [id, name] of Object.entries(units.names)) {
        expect(byId.get(id)?.name, id).toBe(name);
      }
    }
    for (const faction of CUSTOM_FACTIONS) {
      expect(byId.get(faction.commander)?.faction).toBe(faction.name);
      expect(byId.get(faction.commander)?.builds?.length).toBeGreaterThan(0);
    }
    for (const unit of custom) {
      for (const child of unit.builds ?? []) expect(byId.has(child), unit.id + ' → ' + child).toBe(true);
    }
  });

  it('references local media or stock previews from the BAR catalog', () => {
    const assets = new Set<string>();
    const inherited = new Set(stock.flatMap(u => [u.image, ...Object.values(u.model)]));
    for (const unit of custom) {
      const { model } = unit;
      if (model?.url.startsWith('/api/atlas/')) {
        expect(stock.find(u => u.model.url === model.url)?.model).toEqual(model);
      } else if (model) {
        expect(model.url).toMatch(/^\/atlas-media\/.+\.s3o$/i);
      }
      if (!unit.image || !unit.sounds) throw new Error('Missing guide media fields for ' + unit.id);
      for (const clip of unit.sounds) expect(clip.url, unit.id).toMatch(/\.(wav|ogg)$/i);
      for (const url of [unit.image, ...Object.values(model ?? {}), ...unit.sounds.map(s => s.url)]) {
        if (inherited.has(url)) continue;
        if (!url.startsWith('/api/atlas/sounds/')) assets.add(url);
      }
    }
    for (const url of assets) {
      expect(url).toMatch(/^\/atlas-media\//);
      const path = url.slice('/atlas-media/'.length);
      const local = path.startsWith('tower-defense/') ? path : 'units/' + path;
      expect(existsSync(new URL(local, mutators)), local).toBe(true);
    }
  });

  it('links the private Union tree from the Foreman with original portraits and audio for every signature appliance', () => {
    const reached = new Set(['zzz_union_foreman']);
    for (const id of reached) {
      for (const child of byId.get(id)!.builds ?? []) reached.add(child);
    }
    expect([...reached].sort()).toEqual(custom.map(u => u.id).filter(id => id.startsWith('zzz_union_')).sort());
    const appliances = [...reached].map(id => byId.get(id)!).filter(unit =>
      unit.model?.url.includes('/atlas-media/zzz_union_foreman/objects3d/'));
    expect(appliances).toHaveLength(108);
    for (const unit of appliances) {
      expect(unit.image).toContain('/atlas-media/zzz_union_foreman/unitpics/');
      expect(unit.model?.url).toContain('/' + unit.id + '.s3o');
      expect(unit.sounds?.some(s => s.name === 'Select' && s.url.endsWith('/' + unit.id + '.wav'))).toBe(true);
    }
  });

  it('distinguishes tower gold and creep bounties from standard build costs', () => {
    for (const unit of custom) {
      expect(unit.health, unit.id).toBeGreaterThan(0);
      if (unit.faction === 'Skyfair') {
        expect(unit.metal).toBeUndefined();
        expect(unit.kind === 'building' ? unit.tdCost : unit.bounty).toBeGreaterThan(0);
      } else {
        expect(unit.metal, unit.id).toBeGreaterThanOrEqual(0);
        expect(unit.energy, unit.id).toBeGreaterThanOrEqual(0);
        expect(unit.buildTime, unit.id).toBeGreaterThan(0);
      }
    }
  });
});
