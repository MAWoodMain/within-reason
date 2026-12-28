import {
  CUSTOM_GAME_MODES,
  TD_DIFFICULTIES,
  TD_LAYOUTS,
  TD_WAVE_PRESETS,
  type MetricCount,
  type MetricMatch,
} from '@within-reason/shared';
import {
  fetchAdminMetricsOverview,
  fetchAdminMetricsPlayers,
  fetchAdminMetricsPlayerDetail,
  fetchAdminTdLeaderboard,
} from '../api.js';
import { el } from '../dom.js';
import { formatDurationShort as duration } from './PostGameInterview.js';

type Cell = string | number | HTMLElement | null;
type Choice = { id: string; name: string };
const modeName = (mode: string) => mode === 'scav' ? 'Scavenger Siege' : mode;
function button(
  text: string,
  fn: () => void,
  style = 'btn btn-secondary btn-sm',
) {
  const b = el('button', { text, className: style, attrs: { type: 'button' } });
  b.addEventListener('click', fn);
  return b;
}
function table(head: string[], rows: Cell[][]) {
  if (!rows.length)
    return el('p', {
      className: 'field-hint',
      text: 'No records match these filters.',
    });
  return el(
    'div',
    { className: 'admin-table-wrap' },
    el(
      'table',
      { className: 'admin-matches-table' },
      el('thead', {}, el('tr', {}, ...head.map((text) => el('th', { text })))),
      el(
        'tbody',
        {},
        ...rows.map((row) =>
          el(
            'tr',
            {},
            ...row.map((v) =>
              el('td', {}, typeof v === 'number' ? String(v) : (v ?? '—')),
            ),
          ),
        ),
      ),
    ),
  );
}
const date = (v: string) => new Date(v).toLocaleString();
const summary = (items: MetricCount[]) =>
  items.map((i) => i.name + ' (' + i.count + ')').join(', ') || '—';
const pageSize = 25;

export class AdminMetrics {
  readonly root = el('section', { className: 'panel admin-metrics' });
  private seq = 0;
  private q = new URLSearchParams({ limit: String(pageSize) });
  private offset = 0;
  private player = '';
  private historyOffset = 0;
  private versionChosen = false;
  constructor(
    private td: boolean,
    private openArchive: (id: string) => void,
    private openPlayer: (name: string) => void,
    name = '',
  ) {
    this.player = name;
    void this.refresh();
  }
  private select(
    label: string,
    key: string,
    choices: readonly Choice[],
    placeholder = 'Any',
  ) {
    const input = el('select', {
      className: 'input',
      attrs: { 'aria-label': label },
    });
    for (const c of [
      ...(placeholder ? [{ id: '', name: placeholder }] : []),
      ...choices,
    ]) {
      input.append(el('option', { attrs: { value: c.id }, text: c.name }));
    }
    input.value = this.q.get(key) ?? (placeholder ? '' : choices[0].id);
    input.addEventListener('change', () => {
      if (input.value) this.q.set(key, input.value);
      else this.q.delete(key);
      this.offset = 0;
      void this.refresh();
    });
    return el('label', {}, label, input);
  }
  private pages(total: number) {
    const offset = this.player ? this.historyOffset : this.offset;
    const move = (n: number) => {
      if (this.player) this.historyOffset += n;
      else this.offset += n;
      void this.refresh();
    };
    const prev = button('Previous', () => move(-pageSize));
    const next = button('Next', () => move(pageSize));
    prev.disabled = !offset;
    next.disabled = offset + pageSize >= total;
    return el(
      'div',
      { className: 'admin-filter-bar' },
      prev,
      'Page ' + (offset / pageSize + 1),
      next,
    );
  }
  private archive(m: MetricMatch) {
    return m.hasArchive
      ? button('Open match', () => this.openArchive(m.matchId))
      : 'Expired';
  }
  private async refresh() {
    const seq = ++this.seq;
    this.root.replaceChildren(el('p', { text: 'Loading records…' }));
    try {
      const content = this.player
        ? await this.detail()
        : this.td
          ? await this.board()
          : await this.list();
      if (seq === this.seq) this.root.replaceChildren(...content);
    } catch (e) {
      if (seq === this.seq)
        this.root.replaceChildren(
          el('p', {
            text: e instanceof Error ? e.message : 'Could not load records.',
          }),
          button('Retry', () => void this.refresh()),
        );
    }
  }
  private async list() {
    this.q.set('offset', String(this.offset));
    const [o, data] = await Promise.all([
      fetchAdminMetricsOverview(),
      fetchAdminMetricsPlayers(this.q),
    ]);
    const search = el('input', {
      className: 'input',
      attrs: {
        type: 'search',
        placeholder: 'Player name',
        'aria-label': 'Player name',
      },
    });
    search.value = this.q.get('search') ?? '';
    const apply = () => {
      this.q.set('search', search.value.trim());
      this.offset = 0;
      void this.refresh();
    };
    search.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') apply();
    });
    const filters = el(
      'div',
      { className: 'admin-filter-bar' },
      search,
      button('Search', apply),
      this.select(
        'Mode',
        'mode',
        [...CUSTOM_GAME_MODES, 'resume'].map((id) => ({
          id,
          name: modeName(id).toUpperCase(),
        })),
      ),
      this.select(
        'Period',
        'days',
        [7, 30, 90, 365].map((n) => ({ id: String(n), name: n + ' days' })),
        'All time',
      ),
      this.select(
        'Sort by',
        'sort',
        [
          { id: 'matches', name: 'Matches' },
          { id: 'lastSeen', name: 'Last seen' },
          { id: 'playtime', name: 'Playtime' },
          { id: 'wins', name: 'Wins' },
        ],
        '',
      ),
    );
    const kpis = el(
      'div',
      { className: 'metrics-kpis' },
      ...[
        [o.totalPlayers, 'Players'],
        [o.active7, 'Active · 7 days'],
        [o.active30, 'Active · 30 days'],
        [o.totalHours, 'Player hours · 30 days'],
      ].map(([n, label]) =>
        el('div', {}, el('strong', { text: String(n) }), String(label)),
      ),
    );
    return [
      kpis,
      el('p', {
        className: 'field-hint',
        text:
          'Matches in the last 30 days · ' +
          (o.modes
            .map((m) => modeName(m.mode).toUpperCase() + ' ' + m.matches)
            .join(' · ') || 'None'),
      }),
      filters,
      table(
        [
          'Player',
          'Played',
          'Watched',
          'W / L / D',
          'Playtime',
          'Modes',
          'Favorite map',
          'Last seen',
        ],
        data.players.map((p) => [
          button(
            p.displayName,
            () => {
              this.player = p.playerKey;
              this.historyOffset = 0;
              void this.refresh();
            },
            'btn btn-ghost btn-sm metric-player',
          ),
          p.matchesPlayed,
          p.matchesSpectated,
          [p.wins, p.losses, p.draws].join(' / '),
          duration(p.totalDurationSec),
          Object.entries(p.modeBreakdown)
            .map(([k, v]) => modeName(k) + ' ' + v)
            .join(', '),
          p.favoriteMap,
          date(p.lastSeenAt),
        ]),
      ),
      this.pages(data.total),
    ];
  }
  private async detail() {
    const q = new URLSearchParams({
      offset: String(this.historyOffset),
      limit: String(pageSize),
    });
    const d = await fetchAdminMetricsPlayerDetail(this.player, q);
    const p = d.player;
    return [
      el(
        'div',
        { className: 'admin-filter-bar' },
        button('← Players', () => {
          this.player = '';
          void this.refresh();
        }),
        el('h3', { text: p.displayName }),
      ),
      el('p', {
        text: `${p.matchesPlayed} played · ${p.matchesSpectated} watched · ${duration(p.totalDurationSec)} played · ${p.lobbiesHosted} hosted · ${p.reportsSubmitted} reports · ${p.interviewsSubmitted} interviews`,
      }),
      table(
        ['Mode', 'Played', 'Wins', 'Losses', 'Mode stats'],
        d.modes.map((m) => [
          modeName(m.mode),
          m.played,
          m.wins,
          m.losses,
          m.mode === 'td'
            ? 'Best wave ' +
              (m.bestWave ?? '—') +
              ' · ' +
              summary(d.difficulties)
            : m.mode === 'glasswake'
              ? 'Best wave ' + (m.bestWave ?? '—')
            : m.mode === 'moba'
              ? 'Avg K/D/A ' +
                [m.kills, m.deaths, m.assists].map((n) => n ?? '—').join('/') +
                ' · ' +
                summary(d.champions) +
                ' · ' +
                summary(d.lanes)
              : m.mode === 'standard'
                ? m.pvp + ' PvP · ' + m.vsAi + ' vs AI'
                : m.mode === 'scav' ? m.vsAi + ' vs AI' : '—',
        ]),
      ),
      ...[
        ['Top maps', d.maps],
        ['Teammates', d.teammates],
        ['Opponents', d.opponents],
      ].map(([label, values]) =>
        el(
          'div',
          {},
          el('strong', { text: label + ' · ' }),
          summary(values as MetricCount[]),
        ),
      ),
      el('h4', { text: 'Recent matches' }),
      table(
        [
          'Date',
          'Mode',
          'Map & settings',
          'Result',
          'Team / opponents',
          'Duration',
          'Archive',
        ],
        d.matches.map((m) => [
          date(m.startedAt),
          [modeName(m.mode), m.modePackVersion, m.backfilled ? 'Imported' : '']
            .filter(Boolean)
            .join(' · '),
          [m.mapName, m.settings].filter(Boolean).join(' · '),
          m.result,
          (m.teammates.join(', ') || '—') +
            ' / ' +
            (m.opponents.join(', ') || '—'),
          duration(m.durationSec),
          this.archive(m),
        ]),
      ),
      this.pages(d.total),
      el('h4', { text: 'Recent activity' }),
      table(
        ['Date', 'Activity', 'Details'],
        d.events.map((e) => [
          date(e.createdAt),
          e.eventType.replaceAll('_', ' '),
          Object.entries(e.metadata)
            .map(([k, v]) => k + ' ' + v)
            .join(' · '),
        ]),
      ),
    ];
  }
  private async board() {
    const q = new URLSearchParams(this.q);
    q.set('offset', String(this.offset));
    q.set('standardRulesOnly', this.q.get('standardRulesOnly') ?? 'true');
    const size = q.get('size');
    q.delete('size');
    if (size) {
      q.set('minHumans', size);
      if (size !== '3') q.set('maxHumans', size);
    }
    let data = await fetchAdminTdLeaderboard(q);
    if (!this.versionChosen) {
      this.versionChosen = true;
      const version =
        data.packVersions.find((v) => v !== 'legacy-unknown') ??
        data.packVersions[0];
      if (version) {
        this.q.set('packVersion', version);
        q.set('packVersion', version);
        data = await fetchAdminTdLeaderboard(q);
      }
    }
    const modified = el('input', { attrs: { type: 'checkbox' } });
    modified.checked = q.get('standardRulesOnly') === 'false';
    modified.addEventListener('change', () => {
      this.q.set('standardRulesOnly', String(!modified.checked));
      this.offset = 0;
      void this.refresh();
    });
    const filters = el(
      'div',
      { className: 'admin-filter-bar' },
      this.select(
        'Version era',
        'packVersion',
        data.packVersions.map((id) => ({ id, name: id })),
        'All versions',
      ),
      this.select('Difficulty', 'difficulty', TD_DIFFICULTIES),
      this.select('Layout', 'layout', [
        ...TD_LAYOUTS,
        { id: 'versus', name: 'Versus' },
      ]),
      this.select('Wave preset', 'wavePreset', TD_WAVE_PRESETS),
      this.select('Creep pack', 'creepPack', [
        { id: 'builtin', name: 'Built-in' },
        { id: 'skyfair', name: 'Skyfair' },
      ]),
      this.select('Squad', 'size', [
        { id: '1', name: 'Solo' },
        { id: '2', name: '2P' },
        { id: '3', name: '3P+' },
      ]),
      el(
        'label',
        { className: 'admin-filter-toggle' },
        modified,
        'Include modified rules',
      ),
    );
    return [
      filters,
      table(
        [
          'Rank',
          'Squad',
          'Wave',
          'Outcome / lives',
          'Duration',
          'Settings',
          'Version',
          'Date',
          'Archive',
        ],
        data.runs.map((r, i) => [
          this.offset + i + 1,
          el(
            'div',
            {},
            ...r.players.map((name) =>
              button(
                name,
                () => this.openPlayer(name),
                'btn btn-ghost btn-sm metric-player',
              ),
            ),
          ),
          r.waveReached,
          (r.outcomeResult === 'unknown'
            ? r.outcomeStatus
            : (r.outcomeResult ?? r.outcomeStatus)) +
            ' / ' +
            (r.livesRemaining ?? '—'),
          duration(r.durationSec),
          el(
            'div',
            {},
            [r.tdDifficulty, r.tdLayout, r.tdWavePreset, r.tdCreepPack].join(
              ' · ',
            ),
            !r.tdStandardRules &&
              el('div', {
                className: 'metrics-modified',
                text: 'Modified Rules',
                attrs: { title: r.tdRuleModifiers.join(', ') },
              }),
          ),
          r.modePackVersion,
          date(r.startedAt),
          this.archive(r),
        ]),
      ),
      this.pages(
        this.offset +
          data.runs.length +
          (data.runs.length === pageSize ? 1 : 0),
      ),
    ];
  }
}
