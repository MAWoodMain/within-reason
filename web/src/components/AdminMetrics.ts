import {
  CAMPAIGNS,
  CUSTOM_GAME_MODES,
  TD_DIFFICULTIES,
  TD_LAYOUTS,
  TD_WAVE_PRESETS,
  type CampaignMetrics,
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
import { shortModeName } from '../gameModes.js';
import { formatDurationShort as duration } from './PostGameInterview.js';
import { formatTimestamp } from '../features/admin/format.js';
import { buildErrorAlert } from '../features/admin/confirmModal.js';

type Cell = string | number | HTMLElement | null;
type Choice = { id: string; name: string };

function button(
  text: string,
  fn: () => void,
  style = 'btn btn-secondary btn-sm',
) {
  const b = el('button', { text, className: style, attrs: { type: 'button' } });
  b.addEventListener('click', fn);
  return b;
}

function table(head: string[], rows: Cell[][], caption: string) {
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
      el('caption', { className: 'visually-hidden', text: caption }),
      el(
        'thead',
        {},
        el(
          'tr',
          {},
          ...head.map((text) => el('th', { text, attrs: { scope: 'col' } })),
        ),
      ),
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

const date = (v: string) => formatTimestamp(v);
const summary = (items: MetricCount[]) =>
  items.map((i) => i.name + ' (' + i.count + ')').join(', ') || '—';
const pageSize = 25;

function rate(value: number | null) {
  if (value == null) return null;
  const label = Number((100 * value).toFixed(1)) + '%';
  return el(
    'div',
    { className: 'metrics-rate' },
    el('progress', { attrs: { value: String(value), max: '1', 'aria-hidden': 'true' } }),
    label,
  );
}

export function campaignMissionOrder(missions: readonly string[]) {
  const order = new Map(missions.map((id, index) => [id, index]));
  return (a: CampaignMetrics, b: CampaignMetrics) =>
    (order.get(a.mission) ?? order.size) - (order.get(b.mission) ?? order.size)
    || a.mission.localeCompare(b.mission, undefined, { numeric: true })
    || a.players - b.players;
}

function campaignBalance(rows: CampaignMetrics[]) {
  const { campaignId, mode } = rows[0];
  const definition = CAMPAIGNS.find(story => story.id === campaignId);
  rows.sort(campaignMissionOrder(definition?.missions ?? []));
  const title = definition?.title ?? (campaignId === mode
    ? shortModeName(mode)
    : shortModeName(mode) + ' · ' + campaignId);
  const missionName = (row: CampaignMetrics) => {
    const index = definition?.missions.indexOf(row.mission) ?? -1;
    const label = definition?.missionTitles[index];
    return label ? row.mission + ' · ' + label : row.mission;
  };
  const crew = (r: CampaignMetrics) =>
    r.players === 1 ? 'Solo' : 'Co-op · ' + r.players;
  const time = (seconds: number | null) => seconds == null ? null : duration(seconds);
  const stages = rows.filter(r => r.stageSamples > 0).flatMap(r => r.stages.map(stage => [
    missionName(r), crew(r), stage.stage, stage.reached, stage.completed,
    rate(stage.reached ? stage.completed / stage.reached : null),
    time(stage.medianSeconds),
  ]));
  return el(
    'section',
    { className: 'metrics-campaign' },
    el('h3', { text: title }),
    table(
      ['Mission', 'Crew', 'Runs', 'Wins', 'Defeats', 'Unfinished', 'Win rate', 'Median time'],
      rows.map(r => [
        missionName(r), crew(r), r.plays, r.victories, r.defeats, r.unfinished,
        rate(r.winRate), time(r.medianDurationSec),
      ]),
      `${title} mission summary`,
    ),
    el(
      'details',
      {},
      el('summary', { text: 'Stage completion and timing' }),
      el('p', {
        className: 'field-hint',
        text: 'Completion uses runs that reached the stage. Median time uses completed stages only. Missing telemetry can reduce either count.',
      }),
      stages.length
        ? table(
            ['Mission', 'Crew', 'Stage', 'Reached', 'Completed', 'Completion', 'Median time'],
            stages,
            `${title} stage completion and timing`,
          )
        : el('p', { text: 'No stage telemetry for this period.' }),
    ),
    el(
      'details',
      {},
      el('summary', { text: 'Defeat reasons, unit totals and telemetry coverage' }),
      el('p', {
        className: 'field-hint',
        text: 'Clients report reasons for confirmed defeats. Team unit totals include scripted units. Coverage counts show how many runs supplied each kind of telemetry.',
      }),
      table(
        ['Mission', 'Crew', 'Defeats by commander loss', 'Resignations', 'Built', 'Units lost', 'Unit coverage', 'Stage coverage'],
        rows.map(r => [
          missionName(r), crew(r), r.commandersLost, r.resigned,
          r.unitSamples ? r.builds : null, r.unitSamples ? r.losses : null,
          r.unitSamples + ' / ' + r.plays, r.stageSamples + ' / ' + r.plays,
        ]),
        `${title} defeat reasons and telemetry coverage`,
      ),
    ),
  );
}

function syncSelectOptions(
  select: HTMLSelectElement,
  choices: readonly Choice[],
  placeholder: string,
  currentValue: string,
) {
  const fullChoices = [
    ...(placeholder ? [{ id: '', name: placeholder }] : []),
    ...choices,
  ];
  const nextKey = fullChoices.map((c) => `${c.id}\0${c.name}`).join('\n');
  if (select.getAttribute('data-options-key') !== nextKey) {
    select.replaceChildren(
      ...fullChoices.map((c) =>
        el('option', { attrs: { value: c.id }, text: c.name }),
      ),
    );
    select.setAttribute('data-options-key', nextKey);
  }
  select.value = currentValue;
}

export class AdminMetrics {
  readonly root = el('section', { className: 'panel admin-metrics' });
  private readonly summarySlot = el('div', { className: 'admin-metrics-summary' });
  private readonly filterSlot = el('div', { className: 'admin-metrics-filters' });
  private readonly resultsSlot = el('div', { className: 'admin-metrics-results' });
  private seq = 0;
  private q = new URLSearchParams({ limit: String(pageSize) });
  private offset = 0;
  private player = '';
  private historyOffset = 0;
  private versionChosen = false;
  private packVersionSelect?: HTMLSelectElement;

  constructor(
    private view: 'players' | 'td' | 'campaigns',
    private openArchive: (id: string) => void,
    private openPlayer: (name: string) => void,
    name = '',
  ) {
    this.player = name;
    if (view === 'campaigns') this.q.set('days', '30');
    this.root.append(this.summarySlot, this.filterSlot, this.resultsSlot);
    this.mountFilters();
    void this.refresh();
  }

  private select(
    label: string,
    key: string,
    choices: readonly Choice[],
    placeholder = 'Any',
  ): { wrapper: HTMLElement; input: HTMLSelectElement } {
    const input = el('select', {
      className: 'input',
      attrs: { 'aria-label': label },
    });
    const initial = this.q.get(key) ?? (placeholder ? '' : choices[0]?.id ?? '');
    syncSelectOptions(input, choices, placeholder, initial);
    input.addEventListener('change', () => {
      if (input.value) this.q.set(key, input.value);
      else this.q.delete(key);
      this.offset = 0;
      void this.refresh();
    });
    return { wrapper: el('label', {}, label, input), input };
  }

  private mountFilters(): void {
    this.filterSlot.replaceChildren();
    this.packVersionSelect = undefined;
    if (this.player) {
      this.filterSlot.hidden = true;
      return;
    }
    this.filterSlot.hidden = false;

    if (this.view === 'campaigns') {
      const periods = [7, 30, 90, 365].map((n) => ({
        id: String(n),
        name: n + ' days',
      }));
      const periodControl = this.select('Period', 'days', periods, '');
      const packControl = this.select('Pack version', 'packVersion', [], 'All versions');
      this.packVersionSelect = packControl.input;
      this.filterSlot.append(
        el(
          'div',
          { className: 'admin-filter-bar' },
          el('h2', { text: 'Campaign balance' }),
          periodControl.wrapper,
          packControl.wrapper,
        ),
        el('p', {
          className: 'field-hint',
          text: 'Each mission attempt counts once. Win rate and median time use only confirmed wins and defeats. A dash means no measurement.',
        }),
      );
      return;
    }

    if (this.view === 'td') {
      const packControl = this.select('Version era', 'packVersion', [], 'All versions');
      this.packVersionSelect = packControl.input;
      const modified = el('input', { attrs: { type: 'checkbox' } });
      modified.checked = (this.q.get('standardRulesOnly') ?? 'true') === 'false';
      modified.addEventListener('change', () => {
        this.q.set('standardRulesOnly', String(!modified.checked));
        this.offset = 0;
        void this.refresh();
      });
      this.filterSlot.append(
        el(
          'div',
          { className: 'admin-filter-bar' },
          packControl.wrapper,
          this.select('Difficulty', 'difficulty', TD_DIFFICULTIES).wrapper,
          this.select('Layout', 'layout', [
            ...TD_LAYOUTS,
            { id: 'versus', name: 'Versus' },
          ]).wrapper,
          this.select('Wave preset', 'wavePreset', TD_WAVE_PRESETS).wrapper,
          this.select('Creep pack', 'creepPack', [
            { id: 'builtin', name: 'Built-in' },
            { id: 'skyfair', name: 'Skyfair' },
          ]).wrapper,
          this.select('Squad', 'size', [
            { id: '1', name: 'Solo' },
            { id: '2', name: '2P' },
            { id: '3', name: '3P+' },
          ]).wrapper,
          el(
            'label',
            { className: 'admin-filter-toggle' },
            modified,
            'Include modified rules',
          ),
        ),
      );
      return;
    }

    // Players view filters stay persistently mounted across refreshes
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
    this.filterSlot.append(
      el(
        'div',
        { className: 'admin-filter-bar' },
        search,
        button('Search', apply),
        this.select(
          'Mode',
          'mode',
          [...CUSTOM_GAME_MODES, 'resume'].map((id) => ({
            id,
            name: shortModeName(id),
          })),
        ).wrapper,
        this.select(
          'Period',
          'days',
          [7, 30, 90, 365].map((n) => ({ id: String(n), name: n + ' days' })),
          'All time',
        ).wrapper,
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
        ).wrapper,
      ),
    );
  }

  private pages(total: number, shownCount: number, exactTotal = true) {
    const offset = this.player ? this.historyOffset : this.offset;
    const move = (n: number) => {
      if (this.player) this.historyOffset = Math.max(0, this.historyOffset + n);
      else this.offset = Math.max(0, this.offset + n);
      void this.refresh();
    };
    const prev = button('Previous', () => move(-pageSize));
    const next = button('Next', () => move(pageSize));
    prev.disabled = !offset;
    next.disabled = offset + pageSize >= total;
    const pageNum = Math.floor(offset / pageSize) + 1;
    const totalPages = exactTotal ? Math.max(1, Math.ceil(total / pageSize)) : null;
    const start = shownCount > 0 ? offset + 1 : 0;
    const end = offset + shownCount;
    const countLabel = exactTotal
      ? shownCount > 0
        ? `Showing ${start}–${end} of ${total} · Page ${pageNum} of ${totalPages}`
        : `0 records · Page ${pageNum}`
      : shownCount > 0
        ? `Showing ${start}–${end} · Page ${pageNum}`
        : `Page ${pageNum}`;
    return el(
      'div',
      { className: 'admin-pagination' },
      prev,
      el('span', { className: 'field-hint admin-mono', text: countLabel }),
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
    this.resultsSlot.replaceChildren(
      el('p', { className: 'field-hint', text: 'Loading records…' }),
    );
    try {
      const content = this.player
        ? await this.detail()
        : this.view === 'campaigns'
          ? await this.campaigns()
          : this.view === 'td'
            ? await this.board()
            : await this.list();
      if (seq === this.seq) this.resultsSlot.replaceChildren(...content);
    } catch (e) {
      if (seq === this.seq) {
        this.resultsSlot.replaceChildren(
          buildErrorAlert(
            e instanceof Error ? e.message : 'Could not load records.',
            () => void this.refresh(),
          ),
        );
      }
    }
  }

  private async campaigns() {
    const selected = this.q.get('packVersion');
    const overview = await fetchAdminMetricsOverview(Number(this.q.get('days')), selected);
    const versions = new Set((overview.versions ?? [])
      .filter(pack => CAMPAIGNS.some(story => story.mode === pack.mode))
      .map(pack => pack.version));
    if (selected) versions.add(selected);
    const choices = [...versions]
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
      .map(id => ({ id, name: id }));
    if (this.packVersionSelect) {
      syncSelectOptions(this.packVersionSelect, choices, 'All versions', selected ?? '');
    }
    const groups = new Map<string, CampaignMetrics[]>();
    for (const row of overview.campaigns ?? []) {
      const group = groups.get(row.campaignId) ?? [];
      group.push(row);
      groups.set(row.campaignId, group);
    }
    return groups.size
      ? Array.from(groups.values(), campaignBalance)
      : [el('p', { text: 'No campaign runs for this period.' })];
  }

  private async list() {
    this.q.set('offset', String(this.offset));
    const [o, data] = await Promise.all([
      fetchAdminMetricsOverview(),
      fetchAdminMetricsPlayers(this.q),
    ]);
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
    this.summarySlot.replaceChildren(
      kpis,
      el('p', {
        className: 'field-hint',
        text:
          'Matches in the last 30 days · ' +
          (o.modes
            .map((m) => shortModeName(m.mode) + ' ' + m.matches)
            .join(' · ') || 'None'),
      }),
    );
    return [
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
              this.openPlayer(p.playerKey);
            },
            'btn btn-ghost btn-sm metric-player',
          ),
          p.matchesPlayed,
          p.matchesSpectated,
          [p.wins, p.losses, p.draws].join(' / '),
          duration(p.totalDurationSec),
          Object.entries(p.modeBreakdown)
            .map(([k, v]) => shortModeName(k) + ' ' + v)
            .join(', '),
          p.favoriteMap,
          date(p.lastSeenAt),
        ]),
        'Player metrics',
      ),
      this.pages(data.total, data.players.length, true),
    ];
  }

  private async detail() {
    this.summarySlot.replaceChildren();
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
          this.openPlayer('');
        }),
        el('h3', { text: p.displayName }),
      ),
      el('p', {
        text: `${p.matchesPlayed} played · ${p.matchesSpectated} watched · ${duration(p.totalDurationSec)} played · ${p.lobbiesHosted} hosted · ${p.reportsSubmitted} reports · ${p.interviewsSubmitted} interviews`,
      }),
      table(
        ['Mode', 'Played', 'Wins', 'Losses', 'Mode stats'],
        d.modes.map((m) => [
          shortModeName(m.mode),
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
              : m.mode === 'standard' || m.mode === 'armsrace'
                ? m.pvp + ' PvP · ' + m.vsAi + ' vs AI'
                : m.mode === 'scav' ? m.vsAi + ' vs AI' : '—',
        ]),
        `${p.displayName} mode breakdown`,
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
          [shortModeName(m.mode), m.modePackVersion, m.backfilled ? 'Imported' : '']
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
        `${p.displayName} recent matches`,
      ),
      this.pages(d.total, d.matches.length, true),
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
        `${p.displayName} recent activity`,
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
    if (this.packVersionSelect) {
      syncSelectOptions(
        this.packVersionSelect,
        data.packVersions.map((id) => ({ id, name: id })),
        'All versions',
        this.q.get('packVersion') ?? '',
      );
    }
    return [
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
              (r.tdRuleModifiers.length > 0
                ? el(
                    'details',
                    { className: 'metrics-modified' },
                    el('summary', {
                      text: `Modified Rules (${r.tdRuleModifiers.length})`,
                    }),
                    el(
                      'ul',
                      { className: 'metrics-modified-list' },
                      ...r.tdRuleModifiers.map((mod) => el('li', { text: mod })),
                    ),
                  )
                : el('div', {
                    className: 'metrics-modified',
                    text: 'Modified Rules',
                  })),
          ),
          r.modePackVersion,
          date(r.startedAt),
          this.archive(r),
        ]),
        'Tower Defense leaderboard',
      ),
      this.pages(
        this.offset +
          data.runs.length +
          (data.runs.length === pageSize ? 1 : 0),
        data.runs.length,
        false,
      ),
    ];
  }
}
