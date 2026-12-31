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
  expect(globalThis.fetch).toHaveBeenCalledWith('/api/history?mode=siege&page=0');
  const tab = findNodes(dom.root, n => n.attrs.href === '#history?mode=siege')[0];
  expect(tab.textContent).toBe('Hell Raptors');
  expect(tab.attrs['aria-current']).toBe('page');
  const row = findNodes(dom.root, n => n.attrs.href === '#history/siege-1?mode=siege&page=0')[0];
  expect(collectAllText(row)).toContain('Hell Raptors · Evolving');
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

it('requires explicit selection and confirmation before linking a historical player slot', async () => {
  createFakeDom();
  const { historyReview } = await import('../src/components/HistoryReview.js');
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  window.confirm = confirm;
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
  button('Find past games').onclick!(new Event('click') as PointerEvent);
  await flushMicrotasks();
  const apply = button('Link selected');
  expect(apply.disabled).toBe(true);
  const slot = findNodes(panel, n => n.attrs.type === 'checkbox')[1] as unknown as HTMLInputElement;
  slot.checked = true;
  slot.onchange!(new Event('change'));
  expect(apply.disabled).toBe(false);
  await apply.onclick!(new Event('click') as PointerEvent);
  expect(writes).toEqual([]);
  await apply.onclick!(new Event('click') as PointerEvent);
  expect(writes).toEqual([[{ participant: 2, match: 'past' }]]);
  expect(collectAllText(panel)).toContain('Linked 1');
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
