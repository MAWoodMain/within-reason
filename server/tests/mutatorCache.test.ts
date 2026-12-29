import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CUSTOM_GAME_MODES, GAME_MODES } from '@within-reason/shared';
import { MutatorService, type MutatorServiceOptions } from '../src/mutators/index.js';

let cacheDir: string;
beforeEach(() => { cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-build-cache-')); });
afterEach(() => fs.rmSync(cacheDir, { recursive: true, force: true }));

function service(options: MutatorServiceOptions = {}) {
  return new MutatorService({
    cacheDir,
    mutatorsDirs: [path.resolve(import.meta.dirname, '../../mutators')],
    catalog: { readQuickStartConfig: () => 'return { commanderNonLabOptions = {} }' },
    ...options,
  });
}

describe('disk-backed mutator cache', () => {
  it('evicts least recently used entries from all lookups and rebuilds deterministically', () => {
    const svc = service({ maxArchiveEntries: 2 });
    const build = (id: string) => svc.buildComposedUnitsForGameType([id], 'BAR', 'a');
    const retained = build('zzz_test_arc_spire');
    const lost = build('zzz_test_prism_tank');
    expect(svc.getBuiltArchive(retained.spec.id, 'BAR', 'b')?.spec.downloadUrl).toContain('/rooms/b/');
    build('zzz_test_rail_bastion');
    expect(fs.existsSync(retained.archivePath)).toBe(true);
    expect(fs.existsSync(lost.archivePath)).toBe(false);
    expect(svc.getBuiltArchive(lost.spec.id, 'BAR', 'b')).toBeNull();
    expect(svc.getCachedArchiveById(lost.spec.id, 'b')).toBeNull();
    expect(build('zzz_test_prism_tank').spec).toEqual(lost.spec);
  });

  it('protects the precise revision in each room across late Quick Start downloads and eviction', () => {
    let ready = false;
    const svc = service({
      maxArchiveBytes: 1,
      catalog: { readQuickStartConfig: () => ready ? 'return { commanderNonLabOptions = {} }' : null },
    });
    const build = (room: string) =>
      svc.buildComposedUnitsForGameType(['zzz_votive_commander'], 'BAR', room);
    const first = build('a');
    svc.pinRoomArchives('a', [first]);
    ready = true;
    const next = build('b');
    svc.pinRoomArchives('b', [next]);
    expect(next.spec.id).toBe(first.spec.id);
    expect(next.spec.sha256).not.toBe(first.spec.sha256);
    expect(svc.getCachedArchiveById(first.spec.id, 'other', first.spec.sha256)?.archivePath)
      .toBe(first.archivePath);
    expect(svc.getCachedArchiveById(first.spec.id, 'other', 'unknown')).toBeNull();
    expect(() => svc.pinRoomArchives('a', [{ ...next, spec: first.spec }])).toThrow(/unavailable/);
    for (const [room, archive] of [['a', first], ['b', next]] as const) {
      const pinned = svc.getPinnedArchive(room, archive.spec.id)!;
      expect(pinned.spec).toEqual(archive.spec);
      expect(createHash('sha256').update(pinned.buffer).digest('hex')).toBe(archive.spec.sha256);
    }
    svc.pinRoomArchives('a', []);
    expect(svc.getPinnedArchive('a', first.spec.id)).toBeUndefined();
    expect(fs.existsSync(first.archivePath)).toBe(false);
    expect(fs.existsSync(next.archivePath)).toBe(true);
    svc.pinRoomArchives('b', []);
    expect(fs.existsSync(next.archivePath)).toBe(false);
  });

  it('retries a busy cache file without failing a launch or releasing its replacement', () => {
    const svc = service({ maxArchiveEntries: 1 });
    const build = (id: string) => svc.buildComposedUnitsForGameType([id], 'BAR', 'room');
    const old = build('zzz_test_arc_spire');
    const remove = fs.rmSync;
    const busy = vi.spyOn(fs, 'rmSync').mockImplementation((file, options) => {
      if (file === old.archivePath) throw new Error('busy');
      remove(file, options);
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const [replacement] = svc.buildAndPinRoomArchives('room', () => [build('zzz_test_prism_tank')]);
      expect(warn).toHaveBeenCalledOnce();
      expect(fs.existsSync(old.archivePath)).toBe(true);
      busy.mockRestore();
      svc.pinRoomArchives('room', [replacement]);
      expect(fs.existsSync(old.archivePath)).toBe(false);
      expect(svc.getPinnedArchive('room', replacement.spec.id)?.archivePath).toBe(replacement.archivePath);
    } finally {
      busy.mockRestore();
      warn.mockRestore();
    }
  });

  it('budgets builds across restarts and ignores unrelated files', () => {
    const first = service().buildPackForGameType('glasswake', 'BAR', 'a');
    const custom = path.join(path.dirname(first.archivePath), 'example.sdz');
    fs.writeFileSync(custom, 'keep');
    const restarted = service({ maxArchiveEntries: 1 });
    const next = restarted.buildPackForGameType('glasswake', 'BAR 2', 'a');
    expect(fs.existsSync(first.archivePath)).toBe(false);
    expect(fs.readFileSync(custom, 'utf8')).toBe('keep');
    fs.unlinkSync(next.archivePath);
    expect(restarted.buildPackForGameType('glasswake', 'BAR 2', 'a').buffer.length).toBeGreaterThan(0);
  });

  it('pins a multi-pack selection before eviction and rolls back a failed replacement', () => {
    const svc = service({ maxArchiveEntries: 1 });
    const pack = (id: string) => svc.buildComposedUnitsForGameType([id], 'BAR', 'a');
    const built = svc.buildAndPinRoomArchives('a', () => [
      pack('zzz_test_arc_spire'), pack('zzz_test_prism_tank'),
    ]);
    expect(() => svc.buildAndPinRoomArchives('a', () => [
      pack('zzz_test_rail_bastion'), pack('missing'),
    ])).toThrow(/Unknown custom unit/);
    expect(fs.readdirSync(path.dirname(built[0].archivePath))).toHaveLength(2);
    for (const archive of built) {
      const pinned = svc.getPinnedArchive('a', archive.spec.id);
      expect(pinned?.buffer.equals(archive.buffer)).toBe(true);
    }
    svc.pinRoomArchives('a', []);
    expect(fs.readdirSync(path.dirname(built[0].archivePath))).toHaveLength(1);
  });
});

describe('mode archive policy', () => {
  it.each(CUSTOM_GAME_MODES.filter(mode => GAME_MODES[mode].packId))(
    'infers %s from its pack before validation and cache hits',
    mode => {
      const svc = service();
      const id = GAME_MODES[mode].packId!;
      const inferred = svc.buildModeArchiveForGameType(id, 'BAR', 'a');
      const explicit = svc.buildModeArchiveForGameType(id, 'BAR', 'b', [], mode);
      expect(inferred.spec.sha256).toBe(explicit.spec.sha256);
      expect(() => svc.buildPackForGameType(id, 'BAR', 'b', 'standard')).toThrow(/not enabled/);
    },
  );

  it('does not bypass MOBA or TD eligibility when resolving solely by pack ID', () => {
    const svc = service();
    for (const mode of ['moba', 'td'] as const) {
      expect(() => svc.buildModeArchiveForGameType(
        GAME_MODES[mode].packId, 'BAR', 'a', ['zzz_test_prism_tank'],
      )).toThrow(`not enabled for game mode "${mode}"`);
    }
    const tower = svc.buildModeArchiveForGameType(
      GAME_MODES.td.packId, 'BAR', 'a', ['zzz_skyfair_clamp'],
    );
    const config = execFileSync('unzip', [
      '-p', tower.archivePath, 'luarules/configs/zzz_td_custom_packs.lua',
    ], { encoding: 'utf8' });
    expect(config).toContain('zzz_skyfair_clamp');
    expect(config).toContain('zzz_skyfair_pip');
  });
});
