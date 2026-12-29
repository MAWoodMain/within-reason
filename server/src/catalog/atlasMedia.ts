import { open } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { createGunzip, gunzip } from 'node:zlib';
import type { Request, Response } from 'express';
import { type ModOptionsCatalogService, parseSdpEntries, poolFilePath } from './modOptionsParser.js';

const inflate = promisify(gunzip);
const unitSounds = /^sounds\/(replies|weapons|buildings|commands|weapons-mult|bombs|movement|movement-air|function)\/[a-z0-9_.-]+\.wav$/;
const unitModels = /^objects3d\/units\/[a-z0-9_.-]+\.s3o$/;
const unitTextures = /^unittextures\/(arm|cor|leg)_(color|other|shader)\.dds$/;
const unitPictures = /^unitpics\/[a-z0-9_.-]+\.dds$/;

export function atlasMediaType(name: string): string | undefined {
  if (unitSounds.test(name) || name === 'sounds/ui/warning1.wav') return 'audio/wav';
  if (unitModels.test(name) || unitTextures.test(name) || unitPictures.test(name)) {
    return 'application/octet-stream';
  }
}

// Only package-indexed assets are addressable. The filesystem path is derived
// from a binary SDP digest, never from the supplied VFS path.
export function atlasMedia(catalog: ModOptionsCatalogService) {
  let nextCheck = 0;
  let packageId = '';
  const files = new Map<string, { path: string; etag: string }>();

  function refresh() {
    if (Date.now() < nextCheck) return;
    nextCheck = Date.now() + 60_000;
    const pkg = catalog.resolveDefaultRapidPackage();
    if (pkg && packageId === pkg.md5) return;
    files.clear();
    packageId = '';
    if (!pkg) return;
    const entries = parseSdpEntries(pkg.rootDir, pkg.md5);
    if (!entries) return;
    for (const entry of entries) {
      const name = entry.name.toLowerCase();
      if (atlasMediaType(name)) {
        files.set(name, { path: poolFilePath(pkg.rootDir, entry), etag: `W/"${entry.md5Hex}"` });
      }
    }
    packageId = pkg.md5;
  }

  return async (req: Request, res: Response, path: string) => {
    const name = path.toLowerCase();
    const type = atlasMediaType(name);
    if (!type) {
      res.sendStatus(404);
      return;
    }
    refresh();
    const asset = files.get(name);
    const handle = asset && await open(asset.path, 'r').catch(() => null);
    if (!asset || !handle) {
      res.sendStatus(404);
      return;
    }

    try {
      res.set({ 'Content-Type': type, 'Cache-Control': 'private, max-age=86400', ETag: asset.etag });
      if (type !== 'audio/wav') res.vary('Accept-Encoding');
      if (req.fresh) {
        res.status(304).end();
        return;
      }
      if (type === 'audio/wav') {
        // Media elements can probe with a byte range against the decoded clip.
        const clip = await inflate(await handle.readFile(), { maxOutputLength: 8 * 1024 * 1024 });
        res.set('Accept-Ranges', 'bytes');
        const ranges = req.range(clip.length);
        if (ranges === -1) {
          res.status(416).set('Content-Range', `bytes */${clip.length}`).end();
        } else if (Array.isArray(ranges) && ranges.type === 'bytes' && ranges.length === 1) {
          const { start, end } = ranges[0];
          res.status(206).set('Content-Range', `bytes ${start}-${end}/${clip.length}`).send(clip.subarray(start, end + 1));
        } else {
          res.send(clip);
        }
        return;
      }
      // Stream large shared texture atlases straight from Rapid's gzip pool.
      if (req.acceptsEncodings('gzip')) {
        res.set('Content-Encoding', 'gzip');
        res.set('Content-Length', String((await handle.stat()).size));
        await pipeline(handle.createReadStream(), res);
      } else {
        await pipeline(handle.createReadStream(), createGunzip(), res);
      }
    } catch {
      if (res.headersSent) res.destroy();
      else res.status(404).set('Cache-Control', 'no-store').end();
    } finally {
      await handle.close();
    }
  };
}
