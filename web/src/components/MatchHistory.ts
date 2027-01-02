import { LAST_TOLL_MAPS, SIEGE_PRESETS, type HistoryMatch, type MatchHistory, type MatchSummary } from '@within-reason/shared';
import { el } from '../dom.js';
import { gameModeNames } from '../gameModes.js';
import { formatDurationShort as clock } from './PostGameInterview.js';
import '../history.css';

const modes = { '': 'All games', ...gameModeNames, resume: 'Resumed' };
const outcomes: Record<string,string> = {
  win: 'Victory', loss: 'Defeat', draw: 'Draw', spectator: 'Watched', abandoned: 'Left early',
};
const date = (m: HistoryMatch) => new Date(m.started).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const link = (text: string, href: string, className = '') => el('a', { text, className, attrs: { href } });
const label = (text: string) => el('span', { className: 'history-label', text });
const value = (n: number | null) => n == null ? '—' : n.toLocaleString();
const result = (m: HistoryMatch) => outcomes[m.result] ??
  (m.status === 'stopped' ? 'Stopped' : m.status === 'error' ? 'Interrupted' : 'Finished');
function modeName(m: HistoryMatch) {
  if (m.game === 'lasttoll') {
    const index = LAST_TOLL_MAPS.findIndex(map => map.name === m.map);
    return index < 0 ? modes[m.mode] : modes[m.mode] + ' · Mission ' + (index + 1);
  }
  const difficulty = m.game === 'siege'
    ? SIEGE_PRESETS.find(preset => preset.id === m.difficulty)?.name ?? m.difficulty
    : m.difficulty;
  return [modes[m.mode], difficulty].filter(Boolean).join(' · ');
}
const count = (m: HistoryMatch) => [
  m.humans + (m.humans === 1 ? ' player' : ' players'),
  m.game === 'glasswake' || m.game === 'rtd' || m.game === 'lasttoll' ? null : m.bots && m.bots + ' AI',
].filter(Boolean).join(' + ');

function stats(rows: [string, string | number][]) {
  return el('div', { className: 'history-stats' }, ...rows.map(([name,n]) =>
    el('div', {}, label(name), el('strong', { text: n.toLocaleString() }))));
}

function profile(bar: NonNullable<MatchHistory['bar']>) {
  const title = bar.playerId ? bar.name + ' · BAR #' + bar.playerId : bar.name;
  const message = bar.issue === 'missing' ? 'No unique public BAR account found. Check the username in Account.'
    : bar.issue === 'offline' ? 'BAR is unavailable. Showing any cached matches.'
    : bar.issue === 'partial' ? 'Some matches or ratings were unavailable.' : '';
  const pools = ['Duel', 'Small Team', 'Large Team', 'FFA'] as const;
  return el('section', { className: 'history-bar' },
    el('h2', { text: title }),
    el('small', { text: ['Unverified BAR account', bar.synced && 'Synced ' + new Date(bar.synced).toLocaleString(),
      bar.truncated && 'Latest 1,000 public matches'].filter(Boolean).join(' · ') }),
    message && el('p', { text: message }),
    !!bar.playerId && el('div', { className: 'history-stats' }, ...pools.map(pool => {
      const rating = bar.ratings[pool];
      return el('div', {}, label(pool === 'Duel' ? 'Duel · 1v1' : pool),
        el('strong', { text: rating ? rating.value.toFixed(2) : '—' }),
        el('small', { text: rating ? (rating.origin === 'replay' ? 'Replay' : 'Leaderboard') +
          ' · ' + new Date(rating.date).toLocaleDateString() : 'No public rating' }));
    })),
    !!bar.playerId && el('small', { text: 'Replay values show skill before that match. They may differ from current ratings.' }));
}

function rate(wins: number, games: number) {
  return games ? Math.round(100 * wins / games) + '%' : '—';
}

function list(data: MatchHistory, mode: string, page: number, query: string) {
  const source = new URLSearchParams(query).get('source') ?? 'all';
  const url = (p: number, filter = mode, origin = source) =>
    '#history?' + new URLSearchParams({ mode: filter, ...(origin !== 'all' && { source: origin }), ...(p && {page: String(p)}) });
  const sources = el('nav', { className: 'history-tabs', attrs: { 'aria-label': 'Match source' } });
  for (const [key,title] of Object.entries({ all: 'Combined', wr: 'Within Reason', bar: 'Beyond All Reason' })) {
    const tab = link(title, url(0, '', key));
    if (source === key) tab.setAttribute('aria-current', 'page');
    sources.append(tab);
  }
  const tabs = el('nav', { className: 'history-tabs', attrs: { 'aria-label': 'Filter by game mode' } });
  for (const [key,title] of Object.entries(modes)) {
    const tab = link(title, url(0,key));
    if (key === mode) tab.setAttribute('aria-current', 'page');
    tabs.append(tab);
  }
  const rows = data.matches.map(m => {
    const bar = m.source === 'bar';
    const row = link('', bar ? 'https://bar-rts.com/replays/' + encodeURIComponent(m.id) : '#history/' + encodeURIComponent(m.id) + query, 'history-row ' + m.result);
    if (bar) {
      row.setAttribute('target', '_blank');
      row.setAttribute('rel', 'noopener noreferrer');
    }
    row.append(el('strong', { text: bar && m.result === 'unknown' ? 'Undecided' : result(m) }),
      el('div', {}, el('b', { text: m.map }), el('small', { text: date(m) })),
      el('div', {}, bar ? 'BAR · ' + (m.pool ?? (m.bots ? 'With bots' : 'Teams')) : modeName(m),
        el('small', { text: (bar ? '' : 'Within Reason · ') + count(m) })),
      el('span', { text: m.wave != null ? 'Wave ' + m.wave : m.blue != null && m.red != null ? m.blue + ' – ' + m.red : '' }),
      el('time', { text: clock(m.seconds) }),
      el('b', { text: bar ? '↗' : '›', attrs: { 'aria-hidden': 'true' } }));
    if (bar) row.append(el('span', { className: 'visually-hidden', text: 'Opens external BAR replay in a new tab' }));
    return row;
  });
  return el('div', {}, el('h1', { text: 'Match history' }),
    data.bar && profile(data.bar), (data.bar || source !== 'all') && sources, source !== 'bar' && tabs,
    data.total > 0 && stats([['Played', data.played], ['Victories', data.wins], ['Defeats', data.losses],
      ['Watched', data.total - data.played], ['Time played', clock(data.seconds)], ['Win rate', rate(data.wins, data.wins + data.losses)]]),
    data.played > 0 && el('p', { className: 'history-trend', text: [
      data.favourite && 'Most played · ' + data.favourite,
      ...((data.trend ?? []).filter(t => t.games).map((t,i) =>
        (i ? 'Previous ' : 'Last ') + t.games + ' decided · ' + rate(t.wins, t.games))),
    ].filter(Boolean).join('   |   ') }),
    el('h2', { text: data.total === 1 ? '1 match' : data.total.toLocaleString() + ' matches' }),
    ...rows, !rows.length && el('p', { text: source === 'bar' ? 'No public BAR matches to show.' : 'No matches here yet. Games you join while signed in appear after they end. An admin can help verify and link older games.' }),
    el('nav', { className: 'history-pages', attrs: { 'aria-label': 'Match history pages' } }, page > 0 && link('← Newer', url(page - 1)),
      data.total > data.pageSize && 'Page ' + (page + 1) + ' of ' + Math.ceil(data.total / data.pageSize),
      (page + 1) * data.pageSize < data.total && link('Older →', url(page + 1))));
}

type Bar = [string, number | null];
function bars(title: string, rows: Bar[], format: (n: number) => string = value) {
  const entries = rows.filter((r): r is [string, number] => r[1] != null);
  if (!entries.length) return null;
  const max = Math.max(1, ...entries.map(r => r[1]));
  return el('section', { className: 'history-chart' }, el('h2', { text: title }),
    ...entries.map(([name,n]) => {
      const bar = el('i');
      bar.style.width = Math.max(0, n / max * 100) + '%';
      return el('div', {}, el('span', { text: name }), el('div', {}, bar), el('b', { text: format(n) }));
    }));
}

type Column = string | { title: string; format: (n: number) => string };
type Cell = string | number | null;
const names = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function table(title: string, headers: Column[], rows: Cell[][]) {
  if (!rows.length) return null;
  const body = el('tbody');
  const entries = rows.map(row => ({
    row,
    node: el('tr', {}, ...row.map((v, i) => {
      const header = headers[i];
      const text = typeof v === 'string' ? v :
        v != null && typeof header !== 'string' ? header.format(v) : value(v);
      return el('td', { text });
    })),
  }));
  body.append(...entries.map(entry => entry.node));
  let active: HTMLTableCellElement | undefined;
  const columns = headers.map((header, i) => {
    const button = el('button', {
      text: typeof header === 'string' ? header : header.title,
      attrs: { type: 'button' },
    }, el('span', { attrs: { 'aria-hidden': 'true' } }));
    const th = el('th', { attrs: { scope: 'col' } }, button);
    button.addEventListener('click', () => {
      const descending = active === th
        ? th.getAttribute('aria-sort') === 'ascending'
        : rows.some(row => typeof row[i] === 'number');
      active?.removeAttribute('aria-sort');
      active = th;
      th.setAttribute('aria-sort', descending ? 'descending' : 'ascending');
      entries.sort((a, b) => {
        const x = a.row[i], y = b.row[i];
        if (x == null || y == null) return Number(x == null) - Number(y == null);
        const diff = typeof x === 'number' && typeof y === 'number'
          ? x - y : names.compare(String(x), String(y));
        return descending ? -diff : diff;
      });
      body.replaceChildren(...entries.map(entry => entry.node));
    });
    return th;
  });
  return el('div', { className: 'history-table' }, el('table', {},
    el('caption', { text: title }), el('thead', {}, el('tr', {}, ...columns)), body));
}

function summary(m: MatchSummary) {
  const active = m.players.filter(p => !p.spectator);
  const watched = m.players.filter(p => p.spectator);
  const facts: [string,string | number][] = [['Result', result(m)], ['Duration', clock(m.seconds)], ['Roster', count(m)]];
  if (m.armsRaceEra != null) facts.push(['Final era', m.armsRaceEra]);
  if (m.wave != null) facts.push(['Wave', m.wave]);
  if (m.glasswake) {
    const { swarmKills, commanders, crownHealthPercent } = m.glasswake;
    facts.push(['Swarm kills', swarmKills], ['Commanders left', commanders]);
    if (crownHealthPercent != null) facts.push(['Crown health', crownHealthPercent + '%']);
  }
  if (m.lives != null) facts.push(['Lives left', m.lives]);
  if (m.blue != null && m.red != null) facts.push(['Blue vs red kills', m.blue + ' – ' + m.red]);
  if (m.game !== 'siege' && m.customUnits != null) facts.push(['Custom units started', m.customUnits]);
  const charts = el('div', { className: 'history-charts' });
  const team = (id: number) => active.filter(p => p.team === id).map(p => p.name).join(' + ') || 'Team ' + (id + 1);
  const tower = (type: string) => type.replace(/^zzz_(td_)?/, '').replaceAll('_', ' ');
  const perTower = (n: number) => Math.round(n).toLocaleString();
  const perMetal = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const elapsed = (at: string) => Math.max(0, (Date.parse(at) - Date.parse(m.started)) / 1000);
  const plots = [
    m.glasswake && bars('Team support choices', [['Supplies', m.glasswake.supplies], ['Repairs', m.glasswake.repairs]]),
    bars('Enemy units destroyed', m.units.map(u => [team(u.team), u.kills])),
    bars('Units finished', m.units.map(u => [team(u.team), u.finished])),
    bars('Units lost', m.units.map(u => [team(u.team), u.lost])),
    bars('Tower damage', m.towers.map(t => [tower(t.type), t.damage])),
    bars('Tower kills', m.towers.map(t => [tower(t.type), t.kills])),
    bars('DMG / Tower / Wave', m.towers.map(t => [tower(t.type), t.damagePerTowerWave]), perTower),
    bars('DMG / Metal / Wave', m.towers.map(t => [tower(t.type), t.damagePerMetalWave]), perMetal),
    bars('Kills by lane', m.lanes.map(l => ['Lane ' + l.lane, l.kills])),
    bars('Champion kills', active.map(p => [p.name, p.kills])),
    bars('Champion gold', active.map(p => [p.name, p.gold])),
  ];
  if ((m.game === 'standard' || m.game === 'armsrace' || m.game === 'siege' || m.game === 'scav') && !m.units.length) {
    const sides = [...new Set(active.map(p => p.side).filter(id => id != null))];
    plots.push(bars('Players and AI by alliance', sides.map(id => ['Alliance ' + (id + 1), active.filter(p => p.side === id).length])),
      bars('Time to defeat', active.map(p => [p.name, p.defeated ? elapsed(p.defeated) : null]), clock));
  }
  const visuals = document.createDocumentFragment();
  if (m.waves.length) {
    const series = el('div', { className: 'history-series' });
    const readout = el('p', {
      className: 'history-series-readout',
      text: 'Select, hover, or focus a wave bar to inspect.',
      attrs: { role: 'status' },
    });
    const lives = m.waves.some(w => w.lives != null);
    const max = Math.max(1, ...m.waves.map(w => (lives ? w.lives : w.enemies) ?? 0));
    let selectedBar: HTMLButtonElement | undefined;
    for (const w of m.waves) {
      const n = lives ? w.lives : w.enemies;
      const detail = ['Wave ' + w.wave, lives && value(w.lives) + ' lives', value(w.enemies) + ' enemies'].filter(Boolean).join(' · ');
      const bar = el('button', { attrs: { type: 'button', title: detail, 'aria-label': detail } });
      bar.style.height = Math.max(0, (n ?? 0) / max * 100) + '%';
      const inspect = () => {
        selectedBar?.classList.remove('is-selected');
        selectedBar = bar;
        bar.classList.add('is-selected');
        readout.textContent = detail;
      };
      bar.addEventListener('mouseenter', inspect);
      bar.addEventListener('focus', inspect);
      bar.addEventListener('click', inspect);
      series.append(bar);
    }
    visuals.append(el('section', { className: 'history-chart' },
      el('h2', { text: lives ? 'Lives after each wave' : 'Enemies per wave' }), series, readout,
      el('footer', {}, 'Wave ' + m.waves[0].wave, el('span', { text: 'Peak ' + max }), 'Wave ' + m.waves.at(-1)!.wave)));
  }
  for (const plot of plots) if (plot) charts.append(plot);
  if (charts.childElementCount) visuals.append(charts);
  const moba = m.game === 'moba';
  return el('div', {}, label(modeName(m) + '  /  ' + date(m)), el('h1', { text: m.map }), stats(facts), visuals,
    table('Scoreboard', ['Player', 'Alliance', 'Result', 'Faction', ...(moba ? ['Champion','Lane','Level','Kills','Deaths','Assists','Gold'] : [{ title: 'Defeated', format: clock }, { title: 'Left', format: clock }])],
      active.map(p => [p.name + (p.mine ? ' (you)' : p.ai ? ' (AI)' : ''), p.side == null ? null : p.side + 1,
        outcomes[p.result] ?? null,
        m.game === 'lasttoll' ? (p.ai ? 'Cortex' : 'The Order of the Last Toll')
          : m.game === 'glasswake' && p.ai ? 'Swarm' : p.faction, ...(moba ? [p.champion, p.lane, p.level,
          p.kills, p.deaths, p.assists, p.gold] :
          [p.defeated ? elapsed(p.defeated) : null, p.left ? elapsed(p.left) : null])])),
    watched.length > 0 && el('p', { text: 'Spectators · ' + watched.map(p => p.name + (p.mine ? ' (you)' : '')).join(', ') }),
    table('Lane results', ['Lane','Place','Kills','Leaks'], m.lanes.map(l => [l.lane,l.place,l.kills,l.leaks])),
    table('Tower breakdown', ['Tower', 'Built', 'Kills', 'Damage',
      { title: 'DMG / Tower / Wave', format: perTower }, { title: 'DMG / Metal / Wave', format: perMetal }],
      m.towers.map(t => [tower(t.type), t.built, t.kills, t.damage, t.damagePerTowerWave, t.damagePerMetalWave])),
    m.towers.length > 0 && el('p', { text: 'Rates count only the part of each wave a tower was active. Metal includes upgrades. A dash means the rate was unavailable.' }),
    m.waves.length > 0 && el('details', {}, el('summary', { text: 'View wave details' }),
      m.game === 'glasswake'
        ? table('Waves', ['Wave','Enemies'], m.waves.map(w => [w.wave,w.enemies]))
        : table('Waves', ['Wave','Enemies','Lives left'], m.waves.map(w => [w.wave,w.enemies,w.lives]))));
}

let historySequence = 0;
let historyAbort: AbortController | undefined;

export async function renderHistory(host: HTMLElement, hash: string) {
  const sequence = ++historySequence;
  historyAbort?.abort();
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
  historyAbort = controller;

  const [path, raw = ''] = hash.split('?');
  const id = path.slice('#history/'.length);
  const params = new URLSearchParams(raw);
  const mode = params.get('mode') ?? '';
  const page = Math.max(0, Math.floor(Number(params.get('page') ?? 0) || 0));
  const source = params.get('source');
  const query = '?' + new URLSearchParams({ mode, page: String(page), ...(source && {source}) });
  const status = el('p', { className: 'history-status', text: 'Loading match history…', attrs: { role: 'status' } });
  const body = el('div');
  host.replaceChildren(id ? link('← Match history', '#history' + query) : link('← Lobby browser', '/'), status, body);
  window.scrollTo?.(0, 0);
  try {
    const url = '/api/history' + (id ? '/' + encodeURIComponent(decodeURIComponent(id)) : query);
    const response = await fetch(url, controller ? { signal: controller.signal } : undefined);
    if (sequence !== historySequence) return;
    if (response.status === 404) {
      status.textContent = 'This match is unavailable for your account.';
      return;
    }
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (sequence !== historySequence) return;
    if (id) {
      status.textContent = 'Showing match summary for ' + data.map + '.';
      status.className = 'visually-hidden';
      body.replaceChildren(summary(data));
    } else {
      const historyData = data as MatchHistory;
      status.textContent = historyData.total === 0
        ? 'No matches found.'
        : 'Showing ' + historyData.matches.length + ' of ' + historyData.total.toLocaleString() + (historyData.total === 1 ? ' match' : ' matches');
      body.replaceChildren(list(historyData, mode, page, query));
    }
  } catch {
    if (sequence !== historySequence) return;
    status.textContent = 'Could not load match history. Check your connection or sign in again.';
    const retry = el('button', { className: 'btn btn-secondary', text: 'Retry', attrs: { type: 'button' } });
    retry.onclick = () => void renderHistory(host, hash);
    body.replaceChildren(retry);
  }
}
