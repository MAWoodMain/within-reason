import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach } from 'vitest';

export const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

export function sha256Hex(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function makeValidS3oBuffer(tex1: string, tex2: string): Buffer {
  const tex1Bytes = Buffer.from(`${tex1}\0`, 'ascii');
  const tex2Bytes = Buffer.from(`${tex2}\0`, 'ascii');
  const tex1Offset = 52;
  const tex2Offset = tex1Offset + tex1Bytes.length;
  const rootOffset = tex2Offset + tex2Bytes.length;
  const header = Buffer.alloc(52);
  header.write('Spring unit\0', 0, 'ascii');
  header.writeInt32LE(0, 12); // version
  header.writeFloatLE(20, 16); // radius
  header.writeFloatLE(20, 20); // height
  header.writeFloatLE(0, 24); // midx
  header.writeFloatLE(10, 28); // midy
  header.writeFloatLE(0, 32); // midz
  header.writeInt32LE(rootOffset, 36); // rootPieceOffset
  header.writeInt32LE(0, 40); // collisionData
  header.writeInt32LE(tex1Offset, 44);
  header.writeInt32LE(tex2Offset, 48);
  // Minimal dummy piece bytes at rootOffset
  const dummyPiece = Buffer.alloc(52);
  return Buffer.concat([header, tex1Bytes, tex2Bytes, dummyPiece]);
}

export function makePngBytes(): Buffer {
  return Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
}

export function makeDdsBytes(): Buffer {
  return Buffer.concat([Buffer.from('DDS ', 'ascii'), Buffer.alloc(124)]);
}

export function createEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-standalone-units-'));
  cleanups.push(() => fs.rmSync(root, { recursive: true, force: true }));
  const mutatorsDir = path.join(root, 'mutators');
  const cacheDir = path.join(root, 'cache');
  fs.mkdirSync(path.join(mutatorsDir, 'units'), { recursive: true });
  fs.mkdirSync(cacheDir, { recursive: true });
  return { root, mutatorsDir, cacheDir };
}

export function writeStandaloneUnit(
  mutatorsDir: string,
  dirName: string,
  manifest: Record<string, unknown>,
  files: Record<string, string | Buffer>,
): string {
  const unitDir = path.join(mutatorsDir, 'units', dirName);
  fs.mkdirSync(unitDir, { recursive: true });
  fs.writeFileSync(
    path.join(unitDir, 'unit.json'),
    JSON.stringify(manifest, null, 2),
    'utf8',
  );
  for (const [relPath, data] of Object.entries(files)) {
    const fullPath = path.join(unitDir, relPath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, data);
  }
  return unitDir;
}
