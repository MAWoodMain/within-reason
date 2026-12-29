import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { CUSTOM_FACTIONS } from '@within-reason/shared';
import { describe, expect, it } from 'vitest';
import custom from '../src/atlas/custom.json';
import { byId } from '../src/atlas/catalog.js';

const mutators = new URL('../../mutators/', import.meta.url);

describe('Custom field guide snapshot', () => {
  it('covers standalone packs and private faction rosters with working build links', () => {
    const ids = new Set(custom.map(u => u.id));
    expect(ids.size).toBe(custom.length);
    const units = new URL('units/', mutators);
    for (const pack of readdirSync(units)) {
      if (!existsSync(new URL(pack + '/unit.json', units))) continue;
      expect(ids.has(pack), pack).toBe(true);
    }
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

  it('references local models, textures, portraits and playable clips', () => {
    const assets = new Set<string>();
    for (const unit of custom) {
      expect(unit.model.url).toMatch(/^\/atlas-media\/.+\.s3o$/);
      expect(unit.sounds.some(clip => clip.url.endsWith('.wav')), unit.id).toBe(true);
      for (const url of [unit.image, ...Object.values(unit.model), ...unit.sounds.map(s => s.url)]) {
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
