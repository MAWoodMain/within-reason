import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { MapMetadataResolver } from '../src/analyzer/mapMetadata.js';
import { createServerApp } from '../src/index.js';
import { MapCatalogService, ModOptionsCatalogService } from '../src/catalog/index.js';

const png = Buffer.from('89504e470d0a1a0a', 'hex');
const image = (type = 'image/png', length = png.length) =>
  new Response(png, { headers: { 'content-type': type, 'content-length': String(length) } });

it('authenticates terrain and PNG requests, caches signed heights and preserves local map settings', async () => {
  const root = mkdtempSync(join(tmpdir(), 'water-test-'));
  const dirs = { barDataDir: root, assetCacheDir: root };
  const mapCatalogService = new MapCatalogService({ ...dirs, fetchImpl: async () => Response.json([]) });
  const modOptionsCatalogService = new ModOptionsCatalogService(dirs);
  vi.spyOn(modOptionsCatalogService, 'getMapDefaultLavaConfig').mockReturnValue({
    source: 'sdp', initialLevel: 100, initialGrow: 0, damagePerSecond: 100,
    tideRhythm: [{ targetLevel: 100, speed: 1, dwellSeconds: 30000 }],
  });
  const upstream = vi.fn(async (url: unknown) => {
    if (String(url).endsWith('.json')) return Response.json([{ springName: 'Test', fileName: 'test.sd7' }]);
    if (String(url).endsWith('/test/height.png')) return image();
    return Response.json({ width: 24, height: 24, minDepth: -148, maxDepth: 655, tidalStrength: 20 });
  });
  const app = createServerApp({ hostSecret: 'test-secret', ...dirs, mapCatalogService,
    modOptionsCatalogService, mapMetadataOptions: { fetchImpl: upstream } });
  try {
    await new Promise<void>(resolve => app.server.listen(0, '127.0.0.1', resolve));
    const { port } = app.server.address() as { port: number };
    const get = (route: string, auth = true) => fetch('http://127.0.0.1:' + port + '/api/catalog/' + route,
      { headers: auth ? { 'x-host-secret': 'test-secret' } : {} });
    for (const route of ['map-terrain', 'heightmap']) {
      expect((await get(route + '?map=Test', false)).status).toBe(401);
      expect((await get(route)).status).toBe(400);
    }
    for (let i = 0; i < 2; i++) {
      expect(await (await get('map-terrain?map=Test')).json()).toMatchObject({
        minHeight: -148, maxHeight: 655, widthElmos: 12288, heightElmos: 12288, hasHeightmap: true,
        tidalStrength: 20, voidWater: false, defaultLava: { initialLevel: 100 },
      });
      const res = await get('heightmap?map=Test');
      expect(res.headers.get('content-type')).toBe('image/png');
      expect(res.headers.get('cache-control')).toBe('private, max-age=3600');
      expect(Buffer.from(await res.arrayBuffer())).toEqual(png);
    }
    expect(upstream).toHaveBeenCalledTimes(3);
    expect(await (await get('map-terrain?map=Local')).json()).toMatchObject({
      minHeight: null, maxHeight: null, slug: null, hasHeightmap: false, defaultLava: { initialLevel: 100 },
    });
    expect((await get('heightmap?map=Local')).status).toBe(404);
  } finally {
    await app.close();
    rmSync(root, { recursive: true, force: true });
  }
});

it('rejects invalid PNG content, oversized bodies and unsafe fallback slugs', async () => {
  for (const response of [image('image/jpeg'), image('image/png', 9000000),
    new Response('wrong', { headers: { 'content-type': 'image/png' } })]) {
    const resolver = new MapMetadataResolver({ fetchImpl: async url =>
      String(url).endsWith('.json') ? Response.json([]) : response });
    expect(await resolver.getHeightmapImage('Local', { fallbackFileName: 'test.sd7' })).toBeNull();
    expect(await resolver.getHeightmapImage('Local', { fallbackFileName: '../test' })).toBeNull();
  }
});

it('uses the same catalog fallback for texture and height when the metadata index omits a map', async () => {
  const resolver = new MapMetadataResolver({ fetchImpl: async url => {
    if (String(url).endsWith('.json')) return Response.json([]);
    if (String(url).endsWith('/hotstepper_5/height.png')) return image();
    if (String(url).endsWith('/hotstepper_5/texture-mq.jpg')) return image('image/jpeg');
    return new Response(null, { status: 404 });
  } });
  const lookup = { findFileName: async () => 'hotstepper_5.sd7' };
  expect(await resolver.getMinimapImage('Hotstepper 5', lookup)).toEqual(png);
  expect(await resolver.getHeightmapImage('Hotstepper 5', lookup)).toEqual(png);
});
