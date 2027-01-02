import { expect, it, vi } from 'vitest';
import {
  findNodes,
  collectAllText,
  createFakeDom,
  flushMicrotasks,
} from './fixtures/roomBrowser.js';

it('filters match history by Hell Raptors and keeps the mode in match links', async () => {
  const dom = createFakeDom();
  const { renderHistory } = await import('../src/components/MatchHistory.js');
  globalThis.fetch = vi.fn<typeof fetch>(async () => Response.json({
    total: 1, played: 1, wins: 1, losses: 0, seconds: 3000, pageSize: 25,
    matches: [{
      id: 'siege-1', map: 'Field', mode: 'siege', game: 'siege', started: '2026-12-01T00:00:00Z',
      result: 'win', seconds: 3000, humans: 1, bots: 1, difficulty: 'evolving',
    }],
  }));
  await renderHistory(dom.root, '#history?mode=siege');
  expect(globalThis.fetch).toHaveBeenCalledWith(
    '/api/history?mode=siege&page=0',
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
  const tab = findNodes(dom.root, n => n.attrs.href === '#history?mode=siege')[0];
  expect(tab.textContent).toBe('Hell Raptors');
  expect(tab.attrs['aria-current']).toBe('page');
  const row = findNodes(dom.root, n => n.attrs.href === '#history/siege-1?mode=siege&page=0')[0];
  expect(collectAllText(row)).toContain('Hell Raptors · Evolving');
  expect(findNodes(dom.root, n => n.attrs['aria-live'] === 'polite')).toHaveLength(0);
  expect(findNodes(dom.root, n => n.attrs.role === 'status')[0].textContent).toContain('Showing 1 of 1 match');
  expect(findNodes(dom.root, n => n.className === 'history-pages')[0].attrs['aria-label']).toBe('Match history pages');
});

it('shows the last Arms Race era and keeps AI opponents in the roster', async () => {
  const dom = createFakeDom();
  document.createDocumentFragment = () => document.createElement('div') as unknown as DocumentFragment;
  const { renderHistory } = await import('../src/components/MatchHistory.js');
  globalThis.fetch = vi.fn<typeof fetch>(async () => Response.json({
    map: 'Field', mode: 'armsrace', game: 'armsrace', started: '2026-12-01T00:00:00Z',
    players: [], lanes: [], units: [], waves: [], towers: [], humans: 2, bots: 3, armsRaceEra: 5,
  }));
  await renderHistory(dom.root, '#history/game?mode=armsrace');
  const text = collectAllText(dom.root);
  expect(text).toContain('Arms Race');
  expect(text).toContain('2 players + 3 AI');
  expect(text).toMatch(/Final era\s*5/);
});

it('sorts the tower breakdown by raw efficiency in both directions with missing data last', async () => {
  const dom = createFakeDom();
  document.createDocumentFragment = () => document.createElement('div') as unknown as DocumentFragment;
  const { renderHistory } = await import('../src/components/MatchHistory.js');
  globalThis.fetch = vi.fn<typeof fetch>(async () => Response.json({
    map: 'Field', mode: 'td', game: 'td', started: '2026-12-01T00:00:00Z',
    players: [], lanes: [], units: [], waves: [],
    towers: [
      { type: 'Flak', damagePerMetalWave: null },
      { type: 'Laser', damagePerMetalWave: 2.001 },
      { type: 'Plasma', damagePerMetalWave: 2.004 },
      { type: 'Beam', damagePerMetalWave: 10 },
    ],
  }));
  await renderHistory(dom.root, '#history/game');
  const button = (title: string) => findNodes(dom.root, n => n.tagName === 'BUTTON' && n.textContent === title)[0];
  const order = () => findNodes(dom.root, n => n.tagName === 'TBODY')[0].children.map(row => row.children[0].textContent);
  const rate = button('DMG / Metal / Wave');
  rate.click();
  expect(order()).toEqual(['Beam', 'Plasma', 'Laser', 'Flak']);
  expect(rate.parentNode?.getAttribute('aria-sort')).toBe('descending');
  rate.click();
  expect(order()).toEqual(['Laser', 'Plasma', 'Beam', 'Flak']);
  button('Tower').click();
  expect(order()).toEqual(['Beam', 'Flak', 'Laser', 'Plasma']);
  expect(rate.parentNode?.getAttribute('aria-sort')).toBeNull();
});

it('requires explicit selection and inline confirmation before linking a historical player slot', async () => {
  createFakeDom();
  const { historyReview } = await import('../src/components/HistoryReview.js');
  const writes: unknown[] = [];
  globalThis.fetch = vi.fn<typeof fetch>(async (path, init) => {
    expect(path).toBe('/api/admin/accounts/target/history');
    const body = JSON.parse(String(init?.body));
    if (body.selected) {
      writes.push(body.selected);
      return Response.json({ changed: 1 });
    }
    return Response.json({ rows: [1, 2].map(slot => ({
      participant: slot, slot, match: 'past', name: 'Echo', map: 'Field',
      started: '2026-12-20', seconds: 100, mode: 'td', imported: 1,
    })), more: false });
  });
  const panel = historyReview({ name: 'Echo', id: 'target', email: 'test@example.org', can_host: false, admin: false });
  const button = (label: string) => findNodes(panel, n => n.tagName === 'BUTTON' && n.textContent.startsWith(label))[0] as unknown as HTMLButtonElement;
  const searchInput = findNodes(panel, n => n.attrs.type === 'search')[0] as unknown as HTMLInputElement;
  searchInput.value = '   ';
  searchInput.oninput!(new Event('input'));
  expect(button('Find past games').disabled).toBe(true);
  searchInput.value = 'Echo';
  searchInput.oninput!(new Event('input'));
  expect(button('Find past games').disabled).toBe(false);

  button('Find past games').onclick!(new Event('click') as PointerEvent);
  await flushMicrotasks();
  const apply = button('Link selected');
  expect(apply.disabled).toBe(true);

  // Typing in search box keeps existing results visible until submitted
  searchInput.value = 'Echo2';
  searchInput.oninput!(new Event('input'));
  expect(findNodes(panel, n => n.attrs.type === 'checkbox')).toHaveLength(2);

  // Select all on page works and toggles
  button('Select all on page').onclick!(new Event('click') as PointerEvent);
  expect(apply.disabled).toBe(false);
  expect(apply.textContent).toBe('Link selected (2)');
  button('Clear selection').onclick!(new Event('click') as PointerEvent);
  expect(apply.disabled).toBe(true);

  const slot = findNodes(panel, n => n.attrs.type === 'checkbox')[1] as unknown as HTMLInputElement;
  slot.checked = true;
  slot.onchange!(new Event('change'));
  expect(apply.disabled).toBe(false);
  apply.onclick!(new Event('click') as PointerEvent);
  expect(writes).toEqual([]);
  button('Cancel').onclick!(new Event('click') as PointerEvent);
  expect(writes).toEqual([]);
  apply.onclick!(new Event('click') as PointerEvent);
  button('Confirm link').onclick!(new Event('click') as PointerEvent);
  await flushMicrotasks();
  expect(writes).toEqual([[{ participant: 2, match: 'past' }]]);
  expect(collectAllText(panel)).toContain('Linked 1');
});

it('hides zeroed stats when empty, clamps invalid page, inspects wave bars, and ignores stale responses', async () => {
  const dom = createFakeDom();
  document.createDocumentFragment = () => document.createElement('div') as unknown as DocumentFragment;
  const { renderHistory } = await import('../src/components/MatchHistory.js');

  let resolveFirst!: (r: Response) => void;
  const firstPromise = new Promise<Response>(r => { resolveFirst = r; });
  globalThis.fetch = vi.fn<typeof fetch>()
    .mockImplementationOnce(() => firstPromise)
    .mockResolvedValueOnce(Response.json({
      total: 0, played: 0, wins: 0, losses: 0, seconds: 0, pageSize: 25, matches: [],
    }));
  const first = renderHistory(dom.root, '#history?page=-5');
  const second = renderHistory(dom.root, '#history?page=abc');
  await second;
  expect(globalThis.fetch).toHaveBeenLastCalledWith('/api/history?mode=&page=0', expect.any(Object));
  expect(dom.root.querySelector('.history-stats')).toBeNull();
  // Resolve stale first response; it must not overwrite the empty second view
  resolveFirst(Response.json({
    total: 5, played: 5, wins: 5, losses: 0, seconds: 900, pageSize: 25,
    matches: [{ id: 'stale', map: 'StaleMap', mode: 'td', game: 'td', started: '2026-12-01T00:00:00Z', result: 'win', seconds: 100, humans: 1, bots: 0 }],
  }));
  await first;
  expect(collectAllText(dom.root)).not.toContain('StaleMap');

  // Wave bars are focusable buttons updating the readout
  globalThis.fetch = vi.fn<typeof fetch>(async () => Response.json({
    map: 'TowerMap', mode: 'td', game: 'td', started: '2026-12-01T00:00:00Z',
    players: [], lanes: [], units: [], towers: [], humans: 1, bots: 0,
    waves: [{ wave: 1, enemies: 10, lives: 20 }, { wave: 2, enemies: 25, lives: 18 }],
  }));
  await renderHistory(dom.root, '#history/td-1');
  const waveBars = findNodes(dom.root, n => n.tagName === 'BUTTON' && n.attrs['aria-label']?.startsWith('Wave '));
  expect(waveBars).toHaveLength(2);
  waveBars[1].click();
  expect(dom.root.querySelector('.history-series-readout')?.textContent).toBe('Wave 2 · 18 lives · 25 enemies');
});

it('keeps public replays external, shows dated ratings and retains source on pagination', async () => {
  const dom = createFakeDom();
  const { renderHistory } = await import('../src/components/MatchHistory.js');
  globalThis.fetch = vi.fn<typeof fetch>(async () => Response.json({
    total: 21, played: 21, wins: 6, losses: 4, seconds: 3000, pageSize: 20,
    bar: {name:'Ace',playerId:42,ratings:{Duel:{origin:'replay',date:'2026-01-01',value:11}}},
    matches: [{ source:'bar',id:'abc',map:'Field',mode:'standard',game:'standard',
      started:'2026-01-01',result:'unknown',seconds:300,humans:2,bots:0 }],
  }));
  await renderHistory(dom.root, '#history?source=bar');
  const text = collectAllText(dom.root);
  expect(text).toContain('Ace · BAR #42');
  expect(text).toContain('Replay ·');
  expect(text).toContain('60%');
  expect(text).toContain('Undecided');
  expect(findNodes(dom.root,n=>n.attrs.href==='https://bar-rts.com/replays/abc')[0].attrs.rel).toContain('noreferrer');
  expect(findNodes(dom.root,n=>n.attrs.href?.includes('source=bar&page=1') === true)).toHaveLength(1);
});
