import { afterEach, expect, it, vi } from 'vitest';
import type { MapTerrainMetadata } from '@within-reason/shared';
import { WaterLavaPlannerModal } from '../src/components/WaterLavaPlannerModal.js';
import { collectAllText, createFakeDom, findNodes } from './fakeDom.js';

const original = { document: globalThis.document, window: globalThis.window };
afterEach(() => { Object.assign(globalThis, original); });
const terrain: MapTerrainMetadata = {
  mapName: 'Test', slug: 'test', widthElmos: 512, heightElmos: 512, minHeight: -10, maxHeight: 80,
  notDeformable: false, voidWater: false, voidGround: false, tidalStrength: null,
  hasHeightmap: false, defaultLava: null,
};

function setup(modOptions: Record<string, string> = {}, meta = terrain, canEdit = true) {
  const { body, dispatchDocumentKey } = createFakeDom();
  const onApply = vi.fn();
  const modal = new WaterLavaPlannerModal();
  modal.open({ mapName: 'Test', mapDisplayName: 'Test', mapWidth: 1, mapHeight: 1,
    allyTeams: [], isFfa: false, modOptions, terrain: meta, terrainLoading: false,
    minimapImage: null, heightmapImage: null, sampleGrid: null, canEdit, onApply, onClose() {} });
  const button = (label: string) => findNodes(body, n => n.tagName === 'BUTTON' && n.textContent === label)[0];
  function input(label: string, value: string) {
    const node = findNodes(body, n => n.attrs['aria-label'] === label)[0];
    node.value = value;
    node.dispatch('input');
  }
  return { body, modal, button, input, onApply, dispatchDocumentKey };
}

it('keeps drafts local including values outside the slider range and applies one atomic diff', () => {
  const { button, input, onApply, modal, body } = setup({ disablemapdamage: '1' });
  expect(collectAllText(body)).toContain('Terrain heightmap unavailable');
  input('Water level', '1500');
  button('Reset to Map Default').click();
  input('Water level', '1500');
  button('Enable Map Deformation').click();
  expect(onApply).not.toHaveBeenCalled();
  button('Apply to Lobby').click();
  expect(onApply).toHaveBeenCalledTimes(1);
  expect(onApply).toHaveBeenCalledWith({ map_waterlevel: '1500', disablemapdamage: null });
  expect(modal.isOpen()).toBe(false);
});

it('allows local exploration after losing permissions and cancels on Escape', () => {
  const { modal, input, button, onApply, dispatchDocumentKey, body } = setup();
  input('Water level', '10');
  modal.updateContext({ canEdit: false });
  expect(collectAllText(body)).toContain('Read-only');
  input('Water level', '12');
  button('Apply to Lobby')?.click();
  dispatchDocumentKey('Escape');
  expect(modal.isOpen()).toBe(false);
  expect(onApply).not.toHaveBeenCalled();
});

it('locks native lava and sends the override flag with custom tides', () => {
  const { button, body, onApply, input } = setup({}, { ...terrain, defaultLava: {
    initialLevel: 4, initialGrow: 0, damagePerSecond: 100, source: 'sdp',
    tideRhythm: [{ targetLevel: 4, speed: 1, dwellSeconds: 30000 }],
  } });
  expect(button('Water').attrs.disabled).toBeDefined();
  button('Custom').click();
  input('High level', '140');
  input('Tide time', '301');
  expect(collectAllText(body)).toContain('Rising');
  button('Apply to Lobby').click();
  expect(onApply).toHaveBeenCalledWith({ map_waterislava: '1', map_lavatiderhythm: 'enabled', map_lavahighlevel: '140' });
});

it('shows void water warnings and clears existing custom rhythms only on request', () => {
  const voidMap = setup({}, { ...terrain, voidWater: true });
  expect(collectAllText(voidMap.body)).toContain('void water');
  expect(voidMap.button('Lava').attrs.disabled).toBeDefined();
  voidMap.button('Cancel').click();
  const { button, onApply } = setup({ map_waterislava: '1', map_lavatiderhythm: 'enabled', map_tweaklava: '{0,5,10},{60,3,5}' });
  button('Switch to Standard High/Low').click();
  button('Apply to Lobby').click();
  expect(onApply).toHaveBeenCalledWith({ map_tweaklava: null });
});

it('retains the local water draft while loading a heightmap and computes peak risk inside the polygon', () => {
  const { modal, body, button, input, onApply } = setup();
  input('Water level', '10');
  const histogram = new Uint32Array(256);
  histogram[0] = 1;
  histogram[255] = 3;
  modal.updateContext({
    terrain: { ...terrain, hasHeightmap: true },
    sampleGrid: { pixels: Uint8Array.of(0, 255, 255, 255), histogram, width: 2, height: 2 },
    allyTeams: [{ allyTeamId: 1, startBox: { left: 0, top: 0, right: 1, bottom: 1 },
      startPoly: [{ x: 0, y: 0 }, { x: 0.6, y: 0 }, { x: 0, y: 0.6 }] }],
  });
  expect(collectAllText(body)).toContain('75% dry');
  expect(collectAllText(body)).toContain('100% of the start area');
  button('Lava').click();
  button('Custom').click();
  input('High level', '100');
  expect(collectAllText(body)).toContain('0% safe at peak');
  button('High (100)').click();
  expect(collectAllText(body)).toContain('Holding high');
  button('Apply to Lobby').click();
  expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ map_waterlevel: '10' }));
});
