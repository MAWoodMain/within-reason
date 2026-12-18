import zlib from 'node:zlib';

export interface ZipEntryInput {
  path: string;
  data: Buffer;
  compress?: boolean;
}

const LOCAL_FILE_HEADER_SIG = 0x04034b50;
const CENTRAL_DIR_HEADER_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;

const VERSION_MADE_BY = 20;
const VERSION_NEEDED = 20;
const FLAG_UTF8 = 0x0800;
const METHOD_STORE = 0;
const METHOD_DEFLATE = 8;

// Fixed DOS timestamp: 00:00:00 on 2022-01-01 for deterministic archives.
const FIXED_DOS_MOD_TIME = 0x0000;
const FIXED_DOS_MOD_DATE = 0x5421;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let bit = 0; bit < 8; bit++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function normalizeZipPath(rawPath: string): string {
  if (rawPath.includes('\0')) {
    throw new Error(`Invalid ZIP entry path (NUL byte): ${JSON.stringify(rawPath)}`);
  }
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.endsWith('/')) {
    throw new Error(`Invalid ZIP entry path: ${JSON.stringify(rawPath)}`);
  }
  const segments = normalized.split('/');
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..') {
      throw new Error(
        `Invalid ZIP entry path segment in ${JSON.stringify(rawPath)}`,
      );
    }
  }
  return normalized;
}

/**
 * Builds a deterministic standard ZIP archive buffer using fixed timestamps,
 * normalized forward-slash paths, lexicographical entry sorting, and IEEE CRC-32.
 */
export function buildDeterministicZip(entries: ZipEntryInput[]): Buffer {
  if (entries.length > 0xffff) {
    throw new Error(`Too many ZIP entries (${entries.length} > 65535)`);
  }

  const seenPaths = new Set<string>();
  const normalizedEntries = entries.map((entry) => {
    const normalizedPath = normalizeZipPath(entry.path);
    if (seenPaths.has(normalizedPath)) {
      throw new Error(`Duplicate ZIP entry path: ${normalizedPath}`);
    }
    seenPaths.add(normalizedPath);
    return {
      path: normalizedPath,
      data: entry.data,
      compress: entry.compress,
    };
  });

  normalizedEntries.sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
  );

  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of normalizedEntries) {
    const nameBytes = Buffer.from(entry.path, 'utf8');
    if (nameBytes.length > 0xffff) {
      throw new Error(`ZIP entry path exceeds 65535 bytes: ${entry.path}`);
    }
    if (entry.data.length > 0xffffffff) {
      throw new Error(`ZIP entry exceeds 4 GiB limit: ${entry.path}`);
    }

    const crc = computeCrc32(entry.data);
    let method = METHOD_STORE;
    let payload = entry.data;

    if (entry.compress !== false && entry.data.length > 64) {
      const deflated = zlib.deflateRawSync(entry.data);
      if (deflated.length < entry.data.length) {
        method = METHOD_DEFLATE;
        payload = deflated;
      }
    }

    const localHeader = Buffer.allocUnsafe(30);
    localHeader.writeUInt32LE(LOCAL_FILE_HEADER_SIG, 0);
    localHeader.writeUInt16LE(VERSION_NEEDED, 4);
    localHeader.writeUInt16LE(FLAG_UTF8, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(FIXED_DOS_MOD_TIME, 10);
    localHeader.writeUInt16LE(FIXED_DOS_MOD_DATE, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(entry.data.length, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra field length

    localChunks.push(localHeader, nameBytes, payload);

    const centralHeader = Buffer.allocUnsafe(46);
    centralHeader.writeUInt32LE(CENTRAL_DIR_HEADER_SIG, 0);
    centralHeader.writeUInt16LE(VERSION_MADE_BY, 4);
    centralHeader.writeUInt16LE(VERSION_NEEDED, 6);
    centralHeader.writeUInt16LE(FLAG_UTF8, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(FIXED_DOS_MOD_TIME, 12);
    centralHeader.writeUInt16LE(FIXED_DOS_MOD_DATE, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(entry.data.length, 24);
    centralHeader.writeUInt16LE(nameBytes.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra field length
    centralHeader.writeUInt16LE(0, 32); // file comment length
    centralHeader.writeUInt16LE(0, 34); // disk number start
    centralHeader.writeUInt16LE(0, 36); // internal file attributes
    centralHeader.writeUInt32LE(0, 38); // external file attributes
    centralHeader.writeUInt32LE(offset, 42); // relative offset of local header

    centralChunks.push(centralHeader, nameBytes);

    offset += localHeader.length + nameBytes.length + payload.length;
    if (offset > 0xffffffff) {
      throw new Error('ZIP archive exceeds 4 GiB limit');
    }
  }

  const centralDirOffset = offset;
  let centralDirSize = 0;
  for (const chunk of centralChunks) {
    centralDirSize += chunk.length;
  }

  const eocd = Buffer.allocUnsafe(22);
  eocd.writeUInt32LE(EOCD_SIG, 0);
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // disk where central directory starts
  eocd.writeUInt16LE(normalizedEntries.length, 8);
  eocd.writeUInt16LE(normalizedEntries.length, 10);
  eocd.writeUInt32LE(centralDirSize, 12);
  eocd.writeUInt32LE(centralDirOffset, 16);
  eocd.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localChunks, ...centralChunks, eocd]);
}
