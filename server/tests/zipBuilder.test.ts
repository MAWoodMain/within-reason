import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildDeterministicZip } from '../src/mutators/index.js';
import { cleanups, sha256Hex } from './fixtures/mutators.js';

describe('buildDeterministicZip', () => {
  it('produces a valid ZIP readable by Python zipfile and unzip with fixed timestamps and UTF-8 flags', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-zip-test-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const compressibleText = Buffer.from(
      'return { name = "test_unit", hp = 1000 }\n'.repeat(10),
      'utf8',
    );
    const smallBuf = Buffer.from('tiny', 'utf8');
    const forcedStoreBuf = Buffer.from('repeat-'.repeat(30), 'utf8');

    const zipBuf = buildDeterministicZip([
      { path: 'units/test_unit.lua', data: compressibleText },
      { path: 'small.txt', data: smallBuf },
      { path: 'stored.txt', data: forcedStoreBuf, compress: false },
    ]);

    const zipPath = path.join(tmpDir, 'test.sdz');
    fs.writeFileSync(zipPath, zipBuf);

    // Verify with Python zipfile.ZipFile
    const pyScript = [
      'import json, sys, zipfile',
      'with zipfile.ZipFile(sys.argv[1], "r") as zf:',
      '    bad = zf.testzip()',
      '    assert bad is None, f"CRC mismatch: {bad}"',
      '    info = [',
      '        {',
      '            "filename": zi.filename,',
      '            "date_time": list(zi.date_time),',
      '            "compress_type": zi.compress_type,',
      '            "flag_bits": zi.flag_bits,',
      '            "data": zf.read(zi.filename).decode("utf-8"),',
      '        }',
      '        for zi in zf.infolist()',
      '    ]',
      '    print(json.dumps(info))',
    ].join('\n');

    const pyOut = execFileSync('python3', ['-c', pyScript, zipPath], {
      encoding: 'utf8',
    });
    const parsed = JSON.parse(pyOut) as Array<{
      filename: string;
      date_time: number[];
      compress_type: number;
      flag_bits: number;
      data: string;
    }>;

    // Lexicographical order: small.txt, stored.txt, units/test_unit.lua
    expect(parsed.map((p) => p.filename)).toEqual([
      'small.txt',
      'stored.txt',
      'units/test_unit.lua',
    ]);
    expect(parsed[0].compress_type).toBe(0); // <= 64 bytes -> STORE
    expect(parsed[1].compress_type).toBe(0); // compress: false -> STORE
    expect(parsed[2].compress_type).toBe(8); // > 64 bytes -> DEFLATE

    for (const item of parsed) {
      expect(item.date_time).toEqual([2022, 1, 1, 0, 0, 0]);
      expect(item.flag_bits & 0x0800).toBe(0x0800);
    }

    expect(parsed[0].data).toBe('tiny');
    expect(parsed[1].data).toBe(forcedStoreBuf.toString('utf8'));
    expect(parsed[2].data).toBe(compressibleText.toString('utf8'));

    // Also verify with standard unzip -t
    execFileSync('unzip', ['-t', zipPath], { stdio: 'pipe' });
  });

  it('produces identical SHA-256 across repeated builds, entry orderings, and path normalization', () => {
    const a = Buffer.from('alpha '.repeat(20), 'utf8');
    const b = Buffer.from('beta', 'utf8');

    const zip1 = buildDeterministicZip([
      { path: 'dir/b.lua', data: b },
      { path: 'dir/a.lua', data: a },
    ]);
    const zip2 = buildDeterministicZip([
      { path: '\\dir\\a.lua', data: a },
      { path: '/dir/b.lua', data: b },
    ]);

    expect(sha256Hex(zip1)).toBe(sha256Hex(zip2));
    expect(zip1.equals(zip2)).toBe(true);
  });

  it('falls back to STORE when deflated output is not smaller than input', () => {
    // 100 random bytes will not compress smaller with deflate
    const randomData = crypto.randomBytes(100);
    const zipBuf = buildDeterministicZip([{ path: 'rand.bin', data: randomData }]);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-zip-rand-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
    const zipPath = path.join(tmpDir, 'rand.zip');
    fs.writeFileSync(zipPath, zipBuf);

    const out = execFileSync(
      'python3',
      [
        '-c',
        'import sys, zipfile; zf=zipfile.ZipFile(sys.argv[1]); zi=zf.infolist()[0]; print(zi.compress_type)',
        zipPath,
      ],
      { encoding: 'utf8' },
    ).trim();
    expect(out).toBe('0');
  });

  it('rejects traversal, NUL bytes, empty paths, and duplicate paths', () => {
    const buf = Buffer.from('x');
    expect(() => buildDeterministicZip([{ path: '../evil.lua', data: buf }])).toThrow();
    expect(() => buildDeterministicZip([{ path: 'a/../evil.lua', data: buf }])).toThrow();
    expect(() => buildDeterministicZip([{ path: 'a\0b.lua', data: buf }])).toThrow();
    expect(() => buildDeterministicZip([{ path: '/', data: buf }])).toThrow();
    expect(() => buildDeterministicZip([{ path: 'dir/', data: buf }])).toThrow();
    expect(() =>
      buildDeterministicZip([
        { path: 'units/foo.lua', data: buf },
        { path: '/units\\foo.lua', data: buf },
      ]),
    ).toThrow(/Duplicate/);
  });
});
