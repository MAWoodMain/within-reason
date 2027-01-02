import { type MatchInterviewSubmission, type MatchTelemetrySnapshot } from '@within-reason/shared';
import { el } from '../../dom.js';
import { formatDurationShort } from '../../components/PostGameInterview.js';
import { formatDifficultyLabel, formatTowerName } from './format.js';

export function buildTelemetrySection(
  telemetry: MatchTelemetrySnapshot | null,
): HTMLElement {
  const wrap = el('div', { className: 'admin-detail-block' });
  wrap.append(
    el('h4', { className: 'admin-sub-heading', text: 'Balance Telemetry' }),
  );

  if (!telemetry) {
    wrap.append(
      el('p', {
        className: 'field-hint',
        text: 'No structured telemetry recorded for this match.',
      }),
    );
    return wrap;
  }

  if (telemetry.gameMode === 'glasswake') {
    const stats = telemetry.glasswake;
    wrap.append(
      el('p', { text: [
        'Wave ' + (telemetry.waveReached ?? '—'),
        'Swarm kills ' + (stats?.swarmKills ?? '—'),
        'Commanders left ' + (stats?.commanders ?? '—'),
        'Supplies ' + (stats?.supplies ?? '—'),
        'Repairs ' + (stats?.repairs ?? '—'),
        stats?.crownHealthPercent != null && 'Crown health ' + stats.crownHealthPercent + '%',
      ].filter(Boolean).join(' · ') }),
    );
    if (telemetry.waves?.length) {
      wrap.append(
        el(
          'div',
          { className: 'admin-table-wrap' },
          el(
            'table',
            { className: 'admin-telemetry-table' },
            el('caption', { className: 'visually-hidden', text: 'Glasswake waves' }),
            el(
              'thead',
              {},
              el(
                'tr',
                {},
                el('th', { text: 'Wave', attrs: { scope: 'col' } }),
                el('th', { text: 'Enemies', attrs: { scope: 'col' } }),
              ),
            ),
            el(
              'tbody',
              {},
              ...telemetry.waves.map((w) =>
                el(
                  'tr',
                  {},
                  el('td', { text: String(w.wave) }),
                  el('td', { text: String(w.count ?? '—') }),
                ),
              ),
            ),
          ),
        ),
      );
    }
    return wrap;
  }

  if (telemetry.gameMode === 'td') {
    if (telemetry.waves && telemetry.waves.length > 0) {
      const tbody = el('tbody');
      for (const w of telemetry.waves) {
        const leaksText = w.leakedByDef
          ? Object.entries(w.leakedByDef)
              .map(([def, count]) => `${def}:${count}`)
              .join(', ') || '0'
          : '0';
        tbody.append(
          el(
            'tr',
            undefined,
            el('td', { className: 'admin-mono', text: String(w.wave) }),
            el('td', { text: (w.domains ?? []).join(', ') || '—' }),
            el('td', { className: 'admin-mono', text: String(w.count ?? '—') }),
            el('td', {
              className: 'admin-mono',
              text: String(w.totalHp ?? '—'),
            }),
            el('td', {
              className: 'admin-mono',
              text: `${w.livesBefore ?? '—'} → ${w.livesAfter ?? '—'}`,
            }),
            el('td', { className: 'admin-mono', text: leaksText }),
            el('td', {
              className: 'admin-mono',
              text:
                w.durationSec !== undefined
                  ? `${w.durationSec.toFixed(1)}s`
                  : '—',
            }),
            el('td', {
              className: 'admin-mono',
              text: String(w.metalTotal ?? '—'),
            }),
          ),
        );
      }
      wrap.append(
        el('h5', { className: 'admin-table-caption', text: 'TD Waves' }),
        el(
          'div',
          { className: 'admin-table-wrap' },
          el(
            'table',
            { className: 'admin-telemetry-table admin-td-waves-table' },
            el('caption', { className: 'visually-hidden', text: 'TD waves' }),
            el(
              'thead',
              undefined,
              el(
                'tr',
                undefined,
                el('th', { text: 'Wave', attrs: { scope: 'col' } }),
                el('th', { text: 'Domains', attrs: { scope: 'col' } }),
                el('th', { text: 'Count', attrs: { scope: 'col' } }),
                el('th', { text: 'Total HP', attrs: { scope: 'col' } }),
                el('th', { text: 'Lives', attrs: { scope: 'col' } }),
                el('th', { text: 'Leaks', attrs: { scope: 'col' } }),
                el('th', { text: 'Duration', attrs: { scope: 'col' } }),
                el('th', { text: 'Metal', attrs: { scope: 'col' } }),
              ),
            ),
            tbody,
          ),
        ),
      );
    }

    const towerEntries = Object.entries(telemetry.towers ?? {}).sort(
      ([, a], [, b]) => b.totalDamage - a.totalDamage,
    );
    const totalDamage = towerEntries.reduce((sum, [, t]) => sum + t.totalDamage, 0);
    if (towerEntries.length > 0) {
      const tbody = el('tbody');
      for (const [towerId, stats] of towerEntries) {
        const damageShare =
          totalDamage > 0
            ? `${((100 * stats.totalDamage) / totalDamage).toFixed(1)}%`
            : '—';
        tbody.append(
          el(
            'tr',
            undefined,
            el('td', { text: formatTowerName(towerId) }),
            el('td', { className: 'admin-mono', text: String(stats.built) }),
            el('td', { className: 'admin-mono', text: String(stats.sold) }),
            el('td', { className: 'admin-mono', text: String(stats.maxRank) }),
            el('td', {
              className: 'admin-mono',
              text: String(stats.totalKills),
            }),
            el('td', {
              className: 'admin-mono',
              text: String(Math.round(stats.totalDamage)),
            }),
            el('td', {
              className: 'admin-mono',
              text: String(stats.totalMetalInvested),
            }),
            el('td', { className: 'admin-mono', text: damageShare }),
            el('td', {
              className: 'admin-mono',
              text: stats.towerWaves ? (stats.totalDamage / stats.towerWaves).toFixed(0) : '—',
            }),
            el('td', {
              className: 'admin-mono',
              text: stats.metalWaves ? (stats.totalDamage / stats.metalWaves).toFixed(2) : '—',
            }),
          ),
        );
      }
      wrap.append(
        el('h5', {
          className: 'admin-table-caption',
          text: telemetry.variant === 'versus' ? 'TD Towers (all lanes combined)' : 'TD Towers',
        }),
        el('p', {
          text: 'Wave averages count the fraction of each wave a tower was in play. Metal includes upgrades from purchase onward. Older matches lack timing data.',
        }),
        el(
          'div',
          { className: 'admin-table-wrap' },
          el(
            'table',
            { className: 'admin-telemetry-table admin-td-towers-table' },
            el('caption', { className: 'visually-hidden', text: 'TD towers' }),
            el(
              'thead',
              undefined,
              el(
                'tr',
                undefined,
                el('th', { text: 'Tower', attrs: { scope: 'col' } }),
                el('th', { text: 'Built', attrs: { scope: 'col' } }),
                el('th', { text: 'Sold', attrs: { scope: 'col' } }),
                el('th', { text: 'Max Rank', attrs: { scope: 'col' } }),
                el('th', { text: 'Kills', attrs: { scope: 'col' } }),
                el('th', { text: 'Damage', attrs: { scope: 'col' } }),
                el('th', { text: 'Metal', attrs: { scope: 'col' } }),
                el('th', { text: 'Damage share', attrs: { scope: 'col' } }),
                el('th', { text: 'Dmg / tower / wave', attrs: { scope: 'col' } }),
                el('th', { text: 'Dmg / metal / wave', attrs: { scope: 'col' } }),
              ),
            ),
            tbody,
          ),
        ),
      );
    }
    return wrap;
  }

  if (telemetry.gameMode === 'moba') {
    wrap.append(
      el(
        'div',
        { className: 'admin-moba-summary admin-mono' },
        `Blue Kills: ${telemetry.blueKills ?? 0} · Red Kills: ${telemetry.redKills ?? 0}`,
      ),
    );

    if (telemetry.turretFallTimes && telemetry.turretFallTimes.length > 0) {
      const list = el('ul', { className: 'admin-turret-falls admin-mono' });
      for (const fall of telemetry.turretFallTimes) {
        list.append(
          el('li', {
            text: `${fall.side ?? 'Side ?'} · ${fall.lane ?? 'Lane ?'} T${fall.tier ?? '?'} @ ${formatDurationShort(fall.timeSec)}`,
          }),
        );
      }
      wrap.append(
        el('h5', {
          className: 'admin-table-caption',
          text: 'Turret Fall Times',
        }),
        list,
      );
    }

    if (telemetry.champions && telemetry.champions.length > 0) {
      const tbody = el('tbody');
      for (const champ of telemetry.champions) {
        tbody.append(
          el(
            'tr',
            undefined,
            el('td', { text: champ.defName }),
            el('td', { className: 'admin-mono', text: String(champ.team) }),
            el('td', { text: champ.lane ?? '—' }),
            el('td', {
              className: 'admin-mono',
              text: String(champ.level ?? '—'),
            }),
            el('td', {
              className: 'admin-mono',
              text: `${champ.kills ?? 0}/${champ.deaths ?? 0}/${champ.assists ?? 0}`,
            }),
            el('td', {
              className: 'admin-mono',
              text: String(champ.gold ?? '—'),
            }),
          ),
        );
      }
      wrap.append(
        el('h5', { className: 'admin-table-caption', text: 'Champions' }),
        el(
          'div',
          { className: 'admin-table-wrap' },
          el(
            'table',
            { className: 'admin-telemetry-table admin-moba-champions-table' },
            el('caption', { className: 'visually-hidden', text: 'MOBA champions' }),
            el(
              'thead',
              undefined,
              el(
                'tr',
                undefined,
                el('th', { text: 'Champion', attrs: { scope: 'col' } }),
                el('th', { text: 'Team', attrs: { scope: 'col' } }),
                el('th', { text: 'Lane', attrs: { scope: 'col' } }),
                el('th', { text: 'Level', attrs: { scope: 'col' } }),
                el('th', { text: 'K/D/A', attrs: { scope: 'col' } }),
                el('th', { text: 'Gold', attrs: { scope: 'col' } }),
              ),
            ),
            tbody,
          ),
        ),
      );
    }
    return wrap;
  }

  if (telemetry.gameMode === 'siege') {
    const siege = telemetry.extra?.siege;
    const stat = (key: string, suffix = '') => {
      const n = siege && typeof siege === 'object' ? (siege as Record<string, unknown>)[key] : null;
      return typeof n === 'number' && Number.isFinite(n) ? n + suffix : '—';
    };
    wrap.append(
      el('div', { className: 'admin-siege-summary admin-mono' },
        el('div', { text: `Raptor anger: ${stat('anger', '%')}` }),
        el('div', { text: `Bonus waves: ${stat('waves')}` }),
        el('div', { text: `Queens killed: ${stat('queensKilled')}` }),
        el('div', { text: `Income bonus: ${stat('bonus', '%')}` }),
      ),
    );
    return wrap;
  }

  if (telemetry.gameMode === 'armsrace') {
    wrap.append(el('p', { text: `Final era ${telemetry.armsRaceEra ?? '—'} · Teams ${telemetry.teamCount ?? '—'}` }));
    return wrap;
  }

  // Standard and Scavenger Siege share unit telemetry.
  const enabledList = (telemetry.customUnitsEnabled ?? []).join(', ') || 'None';
  wrap.append(
    el(
      'div',
      { className: 'admin-standard-summary' },
      el('div', {
        text: `Team Count: ${telemetry.teamCount ?? '—'}`,
      }),
      el('div', {
        text: `Custom Units Enabled: ${enabledList}`,
      }),
      el('div', {
        text: `Custom Units Built: ${telemetry.customUnitsBuiltCount ?? 0}`,
      }),
    ),
  );
  return wrap;
}

export function buildInterviewsSection(
  interviews: MatchInterviewSubmission[],
): HTMLElement {
  const wrap = el('div', { className: 'admin-detail-block' });
  wrap.append(
    el('h4', {
      className: 'admin-sub-heading',
      text: `Player Interviews (${interviews.length})`,
    }),
  );

  if (interviews.length === 0) {
    wrap.append(
      el('p', {
        className: 'field-hint',
        text: 'No post-game interviews submitted for this match.',
      }),
    );
    return wrap;
  }

  const grid = el('div', { className: 'admin-interview-cards' });
  for (const iv of interviews) {
    const card = el(
      'div',
      { className: 'admin-interview-card' },
      el(
        'div',
        { className: 'admin-interview-card-header' },
        el('strong', { text: iv.playerName }),
        el('span', {
          className: 'admin-mono',
          text:
            iv.funRating !== undefined
              ? `★ ${iv.funRating}/5 · ${formatDifficultyLabel(iv.difficulty)}`
              : formatDifficultyLabel(iv.difficulty),
        }),
      ),
    );
    if (iv.weakPicks && iv.weakPicks.length > 0) {
      card.append(
        el('div', {
          className: 'admin-interview-line',
          text: `Too weak: ${iv.weakPicks.map(formatTowerName).join(', ')}`,
        }),
      );
    }
    if (iv.strongPicks && iv.strongPicks.length > 0) {
      card.append(
        el('div', {
          className: 'admin-interview-line',
          text: `Too strong: ${iv.strongPicks.map(formatTowerName).join(', ')}`,
        }),
      );
    }
    if (typeof iv.unfairWave === 'number') {
      card.append(
        el('div', {
          className: 'admin-interview-line',
          text: `Unfair wave: #${iv.unfairWave}`,
        }),
      );
    }
    if (iv.tags && iv.tags.length > 0) {
      card.append(
        el('div', {
          className: 'admin-interview-line',
          text: `Tags: ${iv.tags.join(', ')}`,
        }),
      );
    }
    if (iv.freeText) {
      card.append(
        el('p', { className: 'admin-interview-notes', text: iv.freeText }),
      );
    }
    grid.append(card);
  }

  wrap.append(grid);
  return wrap;
}
