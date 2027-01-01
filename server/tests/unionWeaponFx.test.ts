import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

const root = resolve(import.meta.dirname, '../../mutators/units/zzz_union_foreman');

it('routes Union secondary guns independently and preserves silent helpers and firing parameters', () => {
  runLuaFixture(`
    local fire = dofile("mutators/units/zzz_union_foreman/gamedata/zzz_union_fire.lua")
    local guns = {
      main = { weapontype = "Cannon", soundstart = "cannon2", soundstartvolume = 4, reloadtime = 1.6 },
      depth = { weapontype = "TorpedoLauncher", soundstart = "torpedo1" },
      beam = { weapontype = "BeamLaser", soundstart = "lasrfir3", soundtrigger = true },
      dummy = { weapontype = "Cannon" },
      blank = { weapontype = "Cannon", soundstart = "" },
      extra = { weapontype = "Flame", soundstart = "burn" },
    }
    local unit = { weapondefs = guns }
    fire(unit, "dishwasher")
    assert(guns.main.soundstart == "cannon2")
    fire(unit, "crus")
    assert(guns.main.soundstart == "zzz_union_crus_cannon_fire")
    assert(guns.depth.soundstart == "zzz_union_crus_torpedolauncher_fire")
    assert(guns.beam.soundstart == "zzz_union_crus_beamlaser_fire")
    assert(guns.main.soundstartvolume == 4 and guns.main.reloadtime == 1.6 and guns.beam.soundtrigger)
    assert(not guns.dummy.soundstart and guns.blank.soundstart == "" and guns.extra.soundstart == "burn")
  `);
});

it('ships distinct, unclipped mono firing cues for all new Union weapons in the Field guide', () => {
  const routes = readFileSync(resolve(root, 'gamedata/zzz_union_fire.lua'), 'utf8');
  const atlas = readFileSync(resolve(import.meta.dirname, '../../web/src/atlas/custom/zzz_union_foreman.json'), 'utf8');
  const samples = new Set<string>();
  for (const [, cue] of routes.matchAll(/"(zzz_union_\w+_fire)"/g)) {
    expect(atlas).toContain('/sounds/weapons/' + cue + '.wav');
    const wav = readFileSync(resolve(root, 'sounds/weapons', cue + '.wav'));
    expect(wav.readUInt16LE(20)).toBe(1);
    expect(wav.readUInt16LE(22)).toBe(1);
    expect(wav.readUInt32LE(24)).toBe(44100);
    expect(wav.readUInt16LE(34)).toBe(16);
    const pcm = wav.subarray(44);
    samples.add(pcm.toString('base64'));
    expect(pcm.readInt16LE(0)).toBe(0);
    expect(pcm.readInt16LE(pcm.length - 2)).toBe(0);
    let peak = 0;
    for (let i = 0; i < pcm.length; i += 2) peak = Math.max(peak, Math.abs(pcm.readInt16LE(i)));
    expect(peak, cue).toBeGreaterThan(0);
    expect(peak, cue).toBeLessThan(32767);
  }
  expect(samples.size).toBe(59);
});
