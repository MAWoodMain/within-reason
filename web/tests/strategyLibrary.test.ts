import { afterEach, expect, it, vi } from 'vitest';
import { battlefieldFrame } from '../src/components/StrategyBattlefield.js';
import type { KnownStrategy, StrategyGame, StrategyMap, StrategyTimeline } from '@within-reason/shared';
import { renderStrategyLibrary } from '../src/components/StrategyLibrary.js';
import { collectAllText, createFakeDom, findNodes } from './fakeDom.js';

const map = 'Delta & Pass';
const strategy: KnownStrategy = {
  name: 'Outer <raid>', id: 'outer', revision: 2, description: 'Take the eastern lane.',
  steps: ['Build scouts'], tags: ['Raider'], evidence: [{ seat: 1, gameId: 'g1' }],
  maps: [{ map, games: 1, total: 4 }],
};
const maps: StrategyMap[] = [{ map, games: 4, strategies: [
  { id: strategy.id, name: strategy.name, games: 1 }, { id: 'other', name: 'Other', games: 3 },
] }];
const game: StrategyGame = {
  id: 'g1', map, build: 'test', duration: 420, observed: 180,
  players: [{ seat: 1, faction: 'Armada', rating: null, uncertainty: null, won: true, factory: 'armlab',
    factorySeconds: 59, armedSeconds: 61, damageSeconds: null, extractors180: 4, metal180: 10.4,
    opening: [{ unit: 'armflea', seconds: 61 }] }],
  strategies: [{ id: strategy.id, name: strategy.name, seat: 1 }],
};

async function render(hash: string) {
  const { root } = createFakeDom();
  Object.assign(window, { location: { hash: '' } });
  const mock = vi.fn(async (url: string) => Response.json(
    url.endsWith('/maps') ? maps : url.endsWith('/outer') ? strategy :
      url.includes('/games?') ? { items: [game], total: 1 } : { items: [strategy], total: 10 }));
  vi.stubGlobal('fetch', mock);
  await renderStrategyLibrary(root, hash);
  return { root, mock };
}

afterEach(() => vi.unstubAllGlobals());

it('uses the selected map and strategy, counts distinct games and exposes observed openings', async () => {
  const { root, mock } = await render('#strategies?map=Delta+%26+Pass&strategy=outer');
  expect(mock).toHaveBeenCalledWith(
    '/api/strategy-library/games?offset=0&limit=8&map=Delta+%26+Pass&strategy=outer',
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
  expect(root.querySelector('.sl-results')?.getAttribute('aria-live')).toBeNull();
  expect(findNodes(root, n => n.attrs.role === 'status')[0].textContent).toContain('Showing 1 of 1 game');
  const summaryNode = findNodes(root, n => n.tagName === 'SUMMARY' && n.parentNode?.className === 'sl-game')[0];
  expect(collectAllText(summaryNode)).toContain('Armada win');
  expect(collectAllText(summaryNode)).toContain('Outer <raid>');
  const mapPage = await render('#strategies?map=Delta+%26+Pass');
  const bars = findNodes(mapPage.root, n => n.className === 'sl-bar');
  expect(collectAllText(bars[0])).toContain('Other 3 / 4');
  expect(bars[1].attrs.href).toBe('#strategies?map=Delta+%26+Pass&strategy=outer');
  expect(collectAllText(bars[1])).toContain('Outer <raid> 1 / 4');
  const text = collectAllText(root);
  for (const fragment of ['Build scouts', 'Observed through 3:00', 'Unrated', '1:01 armflea', '10.4']) {
    expect(text).toContain(fragment);
  }
});

it('preserves search in pagination and encodes the submitted query', async () => {
  const { root } = await render('#strategies?q=Raid');
  expect(findNodes(root, n => n.textContent === 'Next →')[0].attrs.href).toBe('#strategies?q=Raid&offset=8');
  findNodes(root, n => n.tagName === 'INPUT')[0].value = ' Flea & Pawn ';
  findNodes(root, n => n.tagName === 'FORM')[0].dispatch('submit');
  expect(window.location.hash).toBe('#strategies?q=Flea+%26+Pawn');
});

it('offers a way back after a failed request without exposing the response', async () => {
  const { root } = createFakeDom();
  Object.assign(window, { location: { hash: '' } });
  vi.stubGlobal('fetch', async () => new Response('internal error', { status: 500 }));
  await renderStrategyLibrary(root, '#strategies');
  expect(collectAllText(root)).toContain('Retry');
  expect(collectAllText(root)).not.toContain('internal error');
});


const timeline: StrategyTimeline = {
  map, width: 1024, height: 800, observed: 180,
  players: [{
    seat: 1, spawn: null,
    buildings: [{ id: 1, unit: 'armmex', role: 'economy.extractor', seconds: 20, lost: 120, x: 54, z: 66 }],
    samples: [45, 50, 70, 75, 80, 85].map(seconds => ({ seconds, commander: null, mobiles: seconds === 80 ? [] :
      [{ id: 2, unit: 'armck', role: 'builder.mobile', x: seconds, z: 100 }] })),
    hits: [{ seconds: 65, x: 80, z: 100, amount: 300, target: 'corak' }],
  }],
};

it('only shows live structures, recent damage and consecutive paths without future leaks', () => {
  const side = timeline.players[0];
  expect(battlefieldFrame(side, 19).buildings).toHaveLength(0);
  expect(battlefieldFrame(side, 20).buildings).toHaveLength(1);
  expect(battlefieldFrame(side, 120).buildings).toHaveLength(0);
  expect(battlefieldFrame(side, 64).hits).toHaveLength(0);
  expect(battlefieldFrame(side, 65).hits).toHaveLength(1);
  expect(battlefieldFrame(side, 95).hits).toHaveLength(0);
  expect(battlefieldFrame(side, 55).current).toBeNull();
  expect(battlefieldFrame(side, 74).current?.seconds).toBe(70);
  expect(battlefieldFrame(side, 75).paths.map(path => path.map(p => p.x))).toEqual([[45, 50], [70, 75]]);
  expect(battlefieldFrame(side, 85).paths.map(path => path.map(p => p.x))).toEqual([[70, 75]]);
});

it('loads battlefield only on opening, then reuses it across layer changes, navigation and reopening', async () => {
  const { root, mock } = await render('#strategies?map=Delta+%26+Pass');
  const details = findNodes(root, n => n.className === 'sl-game')[0];
  expect(mock).not.toHaveBeenCalledWith('/api/strategy-library/games/g1/timeline');
  mock.mockResolvedValueOnce(Response.json(timeline));
  details.open = true;
  details.dispatch('toggle');
  await vi.waitFor(() => expect(findNodes(root, n => n.tagName === 'SVG')).toHaveLength(1));
  expect(mock).toHaveBeenCalledWith('/api/strategy-library/games/g1/timeline');
  const slider = findNodes(root, n => n.attrs.type === 'range')[0];
  expect(slider.value).toBe('180');
  slider.value = '75';
  slider.dispatch('input');
  expect(findNodes(root, n => n.tagName === 'RECT')).toHaveLength(1);
  expect(findNodes(root, n => n.tagName === 'POLYLINE')).toHaveLength(2);
  const structures = findNodes(root, n => n.attrs.type === 'checkbox')[0];
  structures.checked = false;
  structures.dispatch('change');
  expect(findNodes(root, n => n.tagName === 'RECT')).toHaveLength(0);
  findNodes(root, n => n.attrs.title === 'Jump to factory')[0].click();
  expect(slider.value).toBe('59');
  expect(findNodes(root, n => n.tagName === 'OUTPUT')).toHaveLength(0);
  expect(root.querySelector('.bf-readout')?.textContent).toBe('0:59 / 3:00');
  expect(root.querySelector('.bf-layers')?.getAttribute('role')).toBe('group');
  expect(root.querySelector('.bf-layers')?.getAttribute('aria-label')).toBe('Battlefield layers');
  expect(collectAllText(root.querySelector('.bf-key'))).toContain('Factory');
  expect(collectAllText(root.querySelector('.bf-key'))).toContain('Combat');
  findNodes(root, n => n.textContent === '+5s')[0].click();
  expect(slider.value).toBe('64');
  findNodes(root, n => n.textContent === '-5s')[0].click();
  expect(slider.value).toBe('59');
  expect(collectAllText(root.querySelector('.bf-sectors'))).toContain('Sectors at 0:59');
  const cancel = vi.fn();
  Object.assign(window, { setInterval: () => 7, clearInterval: cancel });
  const playBtn = findNodes(root, n => n.textContent === 'Play 10×')[0];
  expect(playBtn.attrs['aria-pressed']).toBe('false');
  playBtn.click();
  expect(playBtn.attrs['aria-pressed']).toBe('true');
  const calls = mock.mock.calls.length;
  details.open = false;
  details.dispatch('toggle');
  expect(cancel).toHaveBeenCalledWith(7);
  expect(playBtn.attrs['aria-pressed']).toBe('false');
  details.open = true;
  details.dispatch('toggle');
  expect(mock.mock.calls.length).toBe(calls);
});
