import { afterEach, expect, it, vi } from 'vitest';
import type { StrategyDensity } from '@within-reason/shared';
import { strategyDensity } from '../src/components/StrategyDensity.js';
import { collectAllText, createFakeDom, findNodes } from './fakeDom.js';

const data: StrategyDensity = {
  map: 'Wide + Flat', gameId: 'g1', width: 800, height: 600, grid: 32,
  windows: [
    { start: 0, end: 60, games: 10, hits: [], extractors: [[0, 31, 7]], buildings: [] },
    { start: 60, end: 120, games: 8, hits: [[12, 17, 3]], extractors: [], buildings: [] },
  ],
};
afterEach(() => vi.unstubAllGlobals());

it('lazy loads activity once, handles strategy filters and exposes per-minute game denominators', async () => {
  createFakeDom();
  const fetch = vi.fn(async () => Response.json(data));
  vi.stubGlobal('fetch', fetch);
  const [panel] = findNodes(strategyDensity(data.map, 'scouts'), n => n.tagName === 'DETAILS');
  expect(fetch).not.toHaveBeenCalled();
  panel.open = true;
  panel.dispatch('toggle');
  await vi.waitFor(() => expect(collectAllText(panel)).toContain('3 of 8 games'));
  expect(fetch).toHaveBeenCalledWith('/api/strategy-library/density?map=Wide+%2B+Flat&strategy=scouts');
  panel.dispatch('toggle');
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(findNodes(panel, n => n.tagName === 'IMG')[0].attrs.src).toBe('/api/strategy-library/games/g1/minimap');
  const [button] = findNodes(panel, n => n.textContent === 'Extractors');
  button.click();
  expect(button.attrs['aria-pressed']).toBe('true');
  expect(collectAllText(panel)).toContain('No completed extractors');
  const [slider] = findNodes(panel, n => n.tagName === 'INPUT');
  slider.value = '0';
  slider.dispatch('input');
  expect(collectAllText(panel)).toContain('7 of 10 games');
  const [cell] = findNodes(panel, n => n.attrs.title === '7 / 10 games');
  expect(cell.style).toMatchObject({ gridColumn: '1', gridRow: '32' });
  expect(cell.style.backgroundColor).not.toContain('--cortex');
  const overlay = findNodes(panel, n => n.className === 'sd-overlay')[0];
  expect(overlay.style['--grid-size']).toBe('32');
  cell.click();
  expect(collectAllText(panel.querySelector('.sd-inspect'))).toContain('SW (1, 32) · 7 of 10 games');
  expect(collectAllText(panel.querySelector('.sd-sectors'))).toContain('SW 7');
});

it('retries failed lookups and retains the heat layer if terrain is unavailable', async () => {
  createFakeDom();
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json(data)));
  const [panel] = findNodes(strategyDensity(data.map), n => n.tagName === 'DETAILS');
  panel.open = true;
  panel.dispatch('toggle');
  await vi.waitFor(() => expect(collectAllText(panel)).toContain('Retry'));
  findNodes(panel, n => n.textContent === 'Retry')[0].click();
  await vi.waitFor(() => expect(collectAllText(panel)).toContain('3 of 8 games'));
  findNodes(panel, n => n.tagName === 'IMG')[0].dispatch('error');
  expect(collectAllText(panel)).toContain('Terrain unavailable');
  expect(collectAllText(panel)).toContain('3 of 8 games');
});
