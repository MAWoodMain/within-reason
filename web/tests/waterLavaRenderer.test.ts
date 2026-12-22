import { expect, it } from 'vitest';
import { getCatalogHeightmapUrl } from '../src/api.js';
import { buildWaterLavaLut, sampleHeightAtNormalized, WaterLavaCanvasRenderer,
  type WaterLavaRenderParams } from '../src/components/WaterLavaCanvasRenderer.js';

const grid = { width: 2, height: 1, pixels: Uint8Array.of(0, 255), histogram: new Uint32Array(256) };
const params: WaterLavaRenderParams = {
  minHeight: 0, maxHeight: 255, lavaActive: false, waterLevel: 30, lavaLevel: 20,
  unitFilter: 'all', overlayOpacity: 1, timeSec: 0,
};

it('uses authenticated image URLs and clamps samples at the map edges', () => {
  expect(getCatalogHeightmapUrl('Test Map', 'a+b')).toBe('/api/catalog/heightmap?map=Test%20Map&token=a%2Bb');
  expect(sampleHeightAtNormalized(grid, -1, 0, -10, 20)).toBe(-10);
  expect(sampleHeightAtNormalized(grid, 1, 1, -10, 20)).toBe(20);
  expect(sampleHeightAtNormalized(grid, 1, 1, 5, 5)).toBe(5);
});

it('colors overlap zones, unit access and lethal lava at the composed height', () => {
  const color = (h: number, patch: Partial<WaterLavaRenderParams> = {}) =>
    buildWaterLavaLut({ ...params, ...patch }).slice(h * 4, h * 4 + 4);
  expect(color(30)[3]).toBe(0);
  expect(new Set([29, 24, 22, 14, 9].map(h => color(h).join())).size).toBe(5);
  expect(color(22, { unitFilter: 'ships' })).not.toEqual(color(23, { unitFilter: 'ships' }));
  const molten = color(49, { lavaActive: true });
  expect(molten[0]).toBeGreaterThan(molten[2]);
  expect(color(50, { lavaActive: true })[3]).toBe(0);
  expect(color(0, { minHeight: 40, maxHeight: 40 })[3]).toBe(0);
});

it('falls back without a GPU and composites sample colors', () => {
  const data = new Uint8ClampedArray(8);
  const canvas = { getContext: (type: string) => type === '2d' ? {
    clearRect() {}, drawImage() {}, createImageData: () => ({ data }), putImageData() {},
  } : null };
  const renderer = new WaterLavaCanvasRenderer(() => canvas as unknown as HTMLCanvasElement);
  renderer.setTextures(null, null, grid);
  expect(renderer.backend).toBe('canvas2d');
  expect(renderer.render(2, 1, params)).toBe(canvas);
  expect(data[3]).toBeGreaterThan(0);
  expect(data[7]).toBe(0);
  renderer.destroy();
});
