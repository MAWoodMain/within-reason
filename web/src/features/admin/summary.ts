import { type AdminAnalyticsSummary, type MatchArchiveStorageStats } from '@within-reason/shared';
import { fetchAdminVersion } from '../../api.js';
import { el } from '../../dom.js';
import { formatBytes, formatTimestamp } from './format.js';

export function deploymentPanel(): HTMLElement {
  const status = el('strong', { attrs: { role: 'status' } });
  const details = el('span', { className: 'field-hint' });
  const button = el('button', {
    className: 'btn btn-secondary btn-sm admin-version-check',
    text: 'Check version',
    attrs: { type: 'button', title: 'Results are cached for 65 seconds' },
  });
  async function check(): Promise<void> {
    button.disabled = true;
    status.className = '';
    status.textContent = 'Checking deployment…';
    details.textContent = '';
    try {
      const { deployed, master, checkedAt } = await fetchAdminVersion();
      if (!deployed || !master) {
        status.textContent = 'Version unknown';
      } else {
        const current = deployed === master;
        status.textContent = current ? 'Up to date' : 'Differs from master';
        status.className = current ? 'version-current' : 'version-different';
      }
      details.textContent = [
        'Deployed ' + (deployed?.slice(0, 10) ?? 'unknown'),
        'master ' + (master?.slice(0, 10) ?? 'unavailable'),
        'Checked ' + formatTimestamp(checkedAt),
      ].join(' · ');
    } catch {
      status.textContent = 'Version check unavailable';
    } finally {
      button.disabled = false;
    }
  }
  button.addEventListener('click', () => void check());
  void check();
  return el('div', { className: 'admin-version' }, status, details, button);
}

export function buildStorageBar(stats: MatchArchiveStorageStats): HTMLElement {
  const pct = Math.min(100, Math.max(0, stats.usageRatio * 100));
  const fill = el('div', {
    className: `admin-storage-fill${stats.pinnedWarning ? ' is-warning' : ''}`,
  });
  fill.style.width = `${pct.toFixed(1)}%`;

  const summaryText = `${formatBytes(stats.usedBytes)} / ${formatBytes(stats.maxBytes)} used (${stats.matchCount} matches, ${stats.pinnedCount} pinned)`;

  const panel = el(
    'section',
    { className: 'panel admin-storage-panel' },
    el(
      'div',
      { className: 'admin-storage-header' },
      el('span', { className: 'field-label', text: 'Archive Storage Budget' }),
      el('span', { className: 'admin-storage-summary', text: summaryText }),
    ),
    el(
      'div',
      {
        className: 'admin-storage-track',
        attrs: {
          role: 'progressbar',
          'aria-label': 'Archive storage budget',
          'aria-valuenow': String(Math.round(pct)),
          'aria-valuemin': '0',
          'aria-valuemax': '100',
          'aria-valuetext': summaryText,
        },
      },
      fill,
    ),
  );

  if (stats.pinnedWarning) {
    panel.append(
      el('div', {
        className: 'alert-banner is-warning admin-pinned-warning',
        text: 'Warning: Pinned matches exceed 80% of the archive budget. Unpin older matches so FIFO eviction can reclaim space.',
        attrs: { role: 'alert' },
      }),
    );
  }

  return panel;
}

export function buildAnalyticsStrip(analytics: AdminAnalyticsSummary): HTMLElement {
  const totalReports = Object.values(
    analytics.reportCategoryCounts ?? {},
  ).reduce((sum, count) => sum + (Number.isFinite(count) ? count : 0), 0);

  const cards: HTMLElement[] = [
    buildStatCard(
      `Matches (${analytics.days}d)`,
      String(analytics.matchCount),
    ),
    buildStatCard(
      'Avg Fun Rating',
      analytics.avgFunRating !== null
        ? `★ ${analytics.avgFunRating.toFixed(1)} (${analytics.interviewCount})`
        : `— (${analytics.interviewCount})`,
    ),
    buildStatCard('Reports', String(totalReports)),
    buildStatCard(
      'Error Matches',
      String(analytics.matchesWithErrors),
      analytics.matchesWithErrors > 0 ? 'is-danger' : '',
    ),
  ];

  if (analytics.glasswake) {
    const { avgWaveReached, victoryRate } = analytics.glasswake;
    cards.push(
      buildStatCard('Glasswake Avg Wave', avgWaveReached?.toFixed(1) ?? '—'),
      buildStatCard('Glasswake Win Rate', Math.round(victoryRate * 100) + '%'),
    );
  }

  if (analytics.td) {
    cards.push(
      buildStatCard(
        'TD Avg Wave',
        analytics.td.avgWaveReached !== null
          ? analytics.td.avgWaveReached.toFixed(1)
          : '—',
      ),
    );
    if (analytics.td.victoryRate !== null) {
      cards.push(
        buildStatCard(
          'TD Win Rate',
          `${Math.round(analytics.td.victoryRate * 100)}%`,
        ),
      );
    }
    if (analytics.td.topLeakedCreeps.length > 0) {
      const topLeaks = analytics.td.topLeakedCreeps
        .slice(0, 3)
        .map((c) => `${c.defName} (${c.count})`)
        .join(', ');
      cards.push(buildStatCard('Top Leaked Creeps', topLeaks));
    }
  }

  return el(
    'section',
    {
      className: 'panel admin-analytics-strip',
      attrs: { 'aria-label': 'Balance & Telemetry Summary' },
    },
    ...cards,
  );
}

export function buildStatCard(
  label: string,
  value: string,
  toneClass = '',
): HTMLElement {
  return el(
    'div',
    { className: `admin-stat-card ${toneClass}`.trim() },
    el('div', { className: 'admin-stat-label', text: label }),
    el('div', { className: 'admin-stat-value' + (value === 'healthy' ? ' is-healthy' : ''), text: value }),
  );
}
