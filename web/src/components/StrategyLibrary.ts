import { strategyDensity } from './StrategyDensity.js';
import type { KnownStrategy, StrategyGame, StrategyMap, StrategyPage, StrategySeat } from '@within-reason/shared';
import { el } from '../dom.js';
import './strategy-library.css';
import { attachBattlefield } from './StrategyBattlefield.js';

const limit = 8;
type Filters = { map?: string; strategy?: string; q?: string; offset?: number };

function route(filters: Filters) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, String(value));
  return '#strategies' + (params.size ? '?' + params : '');
}

function link(text: string, filters: Filters, className = '') {
  return el('a', { className, text, attrs: { href: route(filters) } });
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api/strategy-library/' + path, signal ? { signal } : undefined);
  if (!response.ok) throw new Error('Library unavailable');
  return response.json();
}

const faction = (name: string) => name === 'arm' ? 'Armada' : name === 'cor' ? 'Cortex' : name === 'leg' ? 'Legion' : name;
const source = (id: string) => id.startsWith('auto-') ? 'Detected pattern' : 'Strategy interpretation';
const label = (text: string) => el('small', { text });
const games = (n: number) => n + (n === 1 ? ' game' : ' games');
const clock = (value: number | null) => value == null ? '—' :
  Math.floor(value / 60) + ':' + String(Math.floor(value % 60)).padStart(2, '0');

function seat(player: StrategySeat) {
  const ratingMeta = player.rating == null
    ? el('small', { text: 'Unrated' })
    : el('small', {},
      el('abbr', {
        text: 'OpenSkill',
        attrs: { title: 'Estimated player skill rating (higher means stronger)' },
      }),
      ' ' + player.rating.toFixed(1),
      ...(player.uncertainty == null ? [] : [
        ' · ',
        el('abbr', {
          text: 'σ',
          attrs: { title: 'Rating uncertainty (lower means more confident)' },
        }),
        ' ' + player.uncertainty.toFixed(1),
      ]));
  return el('section', { className: 'sl-seat' },
    el('h4', { text: faction(player.faction) + ' · Seat ' + player.seat + (player.won == null ? '' : player.won ? ' · Victory' : ' · Defeat') }),
    ratingMeta,
    el('dl', {}, ...[
      ['Factory', player.factory ? player.factory + ' · ' + clock(player.factorySeconds) : '—'],
      ['First armed unit', clock(player.armedSeconds)], ['First damage dealt', clock(player.damageSeconds)],
      ['Extractors at 3:00', String(player.extractors180 ?? '—')], ['Metal/s at 3:00', player.metal180?.toFixed(1) ?? '—'],
    ].flatMap(([name, text]) => [el('dt', { text: name }), el('dd', { text })])),
    label('Opening completions'),
    el('ol', {}, ...player.opening.map(item => el('li', {}, el('time', { text: clock(item.seconds) }), item.unit))),
  );
}

function game(summary: StrategyGame) {
  const map = el('section', { className: 'sl-battlefield' });
  const winner = summary.players.find(p => p.won);
  const tagNames = [...new Set(summary.strategies.map(s => s.name))];
  const details = el('details', { className: 'sl-game' },
    el('summary', {},
      el('strong', { text: summary.players.map(p => faction(p.faction)).join(' vs ') }),
      winner && el('span', { className: 'sl-summary-winner', text: faction(winner.faction) + ' win' }),
      el('span', { text: summary.map }),
      el('time', { text: clock(summary.duration) }),
      tagNames.length > 0 && el('span', { className: 'sl-summary-tags', text: tagNames.join(' · ') }),
    ),
    el('div', { className: 'sl-info' },
      label(summary.id + ' · ' + summary.build + ' · Observed through ' + clock(summary.observed) + ' · — means unknown'),
      ...summary.players.map(p => {
        const tags = summary.strategies.filter(s => s.seat === p.seat);
        return el('div', { className: 'sl-tags' },
          el('b', { text: faction(p.faction) + ' · Seat ' + p.seat }),
          ...(tags.length ? tags.map(s => link(s.name, { strategy: s.id, map: summary.map })) : [label('Unclassified')]));
      }),
      map,
      el('div', { className: 'sl-players' }, ...summary.players.map(seat)),
    ));
  attachBattlefield(details, map, summary);
  return details;
}

function overview(strategy: KnownStrategy) {
  return el('article', { className: 'sl-profile' },
    label(source(strategy.id) + ' · Revision ' + strategy.revision),
    el('h2', { text: strategy.name }),
    el('p', { text: strategy.description }),
    el('div', { className: 'sl-tags' }, ...strategy.tags.map(tag => link(tag, { q: tag }))),
    strategy.steps.length > 0 && el('ol', {}, ...strategy.steps.map(text => el('li', { text }))),
    strategy.maps.length > 0 && el('div', { className: 'sl-tags' }, label('Linked games by map'),
      ...strategy.maps.map(m => link(m.map + ' · ' + m.games + '/' + m.total, { strategy: strategy.id, map: m.map }))),
  );
}

function search(q: string, map: string) {
  const input = el('input', { attrs: { type: 'search', placeholder: 'Search strategies', 'aria-label': 'Search strategies', maxlength: '80' } });
  input.value = q;
  const form = el('form', { attrs: { role: 'search' } }, input,
    el('button', { className: 'btn btn-secondary', text: 'Search', attrs: { type: 'submit' } }),
    q && link('Clear', { map }));
  form.addEventListener('submit', event => {
    event.preventDefault();
    window.location.hash = route({ map, q: input.value.trim() });
  });
  return form;
}

function pager(total: number, offset: number, filters: Filters) {
  if (!offset && total <= limit) return null;
  return el('nav', { className: 'sl-pages', attrs: { 'aria-label': 'Results pages' } },
    offset > 0 && link('← Previous', { ...filters, offset: Math.max(0, offset - limit) }),
    label('Page ' + (1 + Math.floor(offset / limit)) + ' of ' + Math.max(1, Math.ceil(total / limit))),
    offset + limit < total && link('Next →', { ...filters, offset: offset + limit }));
}

function prevalence(map: StrategyMap) {
  return el('section', { className: 'sl-profile' },
    label(games(map.games) + ' · ' + map.strategies.length + (map.strategies.length === 1 ? ' linked strategy' : ' linked strategies')),
    el('h2', { text: map.map }),
    el('p', { text: 'Counts show games linked to each strategy. A game can have multiple labels. Labels do not prove player intent.' }),
    ...[...map.strategies].sort((a, b) => b.games - a.games || a.name.localeCompare(b.name)).map(s => {
      const row = link('', { map: map.map, strategy: s.id }, 'sl-bar');
      const bar = el('span');
      bar.style.width = (map.games ? 100 * s.games / map.games : 0) + '%';
      row.append(el('strong', { text: s.name }), el('span', { className: 'sl-track' }, bar),
        el('b', { text: s.games + ' / ' + map.games }));
      return row;
    }));
}

let librarySequence = 0;
let libraryAbort: AbortController | undefined;

export async function renderStrategyLibrary(host: HTMLElement, hash: string) {
  const sequence = ++librarySequence;
  libraryAbort?.abort();
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
  libraryAbort = controller;
  const signal = controller?.signal;

  const params = new URLSearchParams(hash.split('?')[1]);
  const map = params.get('map') ?? '';
  const strategy = params.get('strategy') ?? '';
  const q = strategy ? '' : params.get('q') ?? '';
  const offset = Math.max(0, Math.floor(Number(params.get('offset')) || 0));
  const query = new URLSearchParams({ offset: String(offset), limit: String(limit) });
  if (map) query.set('map', map);
  if (strategy) query.set('strategy', strategy);
  if (q) query.set('q', q);
  const showGames = !!strategy || (!!map && !q);
  const status = el('p', { className: 'sl-status', text: 'Loading…', attrs: { role: 'status' } });
  const results = el('div', { className: 'sl-results' });
  host.replaceChildren(el('a', { text: '← Lobbies', attrs: { href: '/' } }),
    el('header', {}, el('div', {}, label('Public replay analysis'), el('h1', { text: 'Strategy library' })),
      search(q, map)), status, results);
  try {
    const [maps, selected, summaries, strategies] = await Promise.all([
      get<StrategyMap[]>('maps', signal),
      strategy ? get<KnownStrategy>('strategies/' + encodeURIComponent(strategy), signal) : null,
      showGames ? get<StrategyPage<StrategyGame>>('games?' + query, signal) : null,
      showGames ? null : get<StrategyPage<KnownStrategy>>('strategies?' + query, signal),
    ]);
    if (sequence !== librarySequence) return;
    const current = maps.find(m => m.map === map);
    const nav = el('nav', { className: 'sl-map-list', attrs: { 'aria-label': 'Browse maps' } });
    for (const m of [{ map: '', games: maps.reduce((n, row) => n + row.games, 0) }, ...maps]) {
      const item = link(m.map || 'All strategies', { map: m.map, q });
      if (m.map === map) item.setAttribute('aria-current', 'page');
      item.append(label(games(m.games)));
      nav.append(item);
    }
    const density = current && showGames ? strategyDensity(current.map, strategy || undefined) : null;
    if (density) density.setAttribute('open', '');
    const content = el('div', { className: 'sl-content' },
      (selected || q) && link(map ? '← All games on this map' : '← All strategies', { map }),
      selected && overview(selected),
      current && !q && !selected && prevalence(current),
      density,
    );
    if (strategies) {
      status.textContent = strategies.total === 0
        ? 'No matching strategies.'
        : 'Showing ' + strategies.items.length + ' of ' + strategies.total + (strategies.total === 1 ? ' strategy' : ' strategies');
      content.append(el('h2', { text: q ? 'Search results' + (map ? ' · ' + map : '') : 'All strategies' }),
        el('p', { text: 'Select a map to compare common strategies and inspect game summaries.' }));
      for (const s of strategies.items) {
        const card = link('', { map, strategy: s.id }, 'sl-card');
        card.append(label(source(s.id) + ' · ' + games(s.maps.reduce((n, m) => n + m.games, 0)) + ' · ' + s.maps.length + (s.maps.length === 1 ? ' map' : ' maps')),
          el('h3', { text: s.name }), el('p', { text: s.description }),
          label(s.tags.join(' · ')));
        content.append(card);
      }
      if (!strategies.total) content.append(el('p', { text: q ? 'No strategies match this search.' : 'No strategies have been published yet.' }));
    }
    if (summaries) {
      status.textContent = summaries.total === 0
        ? 'No matching games.'
        : 'Showing ' + summaries.items.length + ' of ' + summaries.total + (summaries.total === 1 ? ' game' : ' games');
      content.append(el('h2', { text: (strategy ? 'Linked games' : 'Game summaries') + ' · ' + summaries.total }),
        ...summaries.items.map(game));
      if (!summaries.total) content.append(el('p', { text: 'No matching games yet.' }));
    }
    results.replaceChildren(nav, content);
    if (nav.scrollWidth > nav.clientWidth) {
      const active = nav.querySelector<HTMLElement>('[aria-current]');
      if (active) nav.scrollLeft = active.offsetLeft - nav.offsetLeft;
    }
    const pages = pager((strategies ?? summaries!).total, offset, { map, strategy, q });
    if (pages) content.append(pages);
  } catch {
    if (sequence !== librarySequence) return;
    status.textContent = 'Could not load this selection.';
    const retry = el('button', { className: 'btn btn-secondary', text: 'Retry', attrs: { type: 'button' } });
    retry.addEventListener('click', () => void renderStrategyLibrary(host, hash));
    results.replaceChildren(el('div', {}, retry, el('span', { text: ' ' }), link('All strategies', {})));
  }
}
