import { describe, expect, it, vi } from 'vitest';
import type { CampaignMetrics } from '@within-reason/shared';
import { AdminMetrics, campaignMissionOrder } from '../src/components/AdminMetrics.js';
import {
  type FakeNode,
  collectText,
  createFakeDom,
  flushMicrotasks,
} from './fixtures/admin.js';

describe('admin campaign balance', () => {
  const solo: CampaignMetrics = {
    campaignId: 'lasttoll', mode: 'lasttoll', mission: '3', players: 1,
    plays: 8, victories: 3, defeats: 2, unfinished: 3, winRate: 0.6,
    medianDurationSec: 1125, commandersLost: 1, resigned: 1,
    builds: 250, losses: 107, unitSamples: 6, stageSamples: 4,
    stages: [
      { stage: 1, reached: 4, completed: 3, medianSeconds: 142 },
      { stage: 2, reached: 3, completed: 0, medianSeconds: null },
    ],
  };

  it('separates solo and co-op, unfinished runs, stage timing and reported unit coverage', async () => {
    createFakeDom();
    globalThis.fetch = vi.fn<typeof fetch>(async url => {
      if (String(url) === '/api/admin/metrics/overview?days=30') {
        return Response.json({ campaigns: [{
          ...solo, players: 2, plays: 1, victories: 0, defeats: 0, unfinished: 1,
          winRate: null, medianDurationSec: null, unitSamples: 0, stageSamples: 0,
          commandersLost: 0, resigned: 0, builds: 0, losses: 0,
        }, solo] });
      }
      if (String(url) === '/api/admin/metrics/overview?days=7') {
        return Response.json({ campaigns: [] });
      }
      throw Error('Unexpected request');
    });
    const view = new AdminMetrics('campaigns', vi.fn(), vi.fn());
    await flushMicrotasks();
    const root = view.root as unknown as FakeNode;
    const text = collectText(root);
    expect(text).toContain('The Forty-First Answer');
    expect(text).toContain('3 · Below the line Solo 8 3 2 3 60% 18:45');
    expect(text).toContain('3 · Below the line Co-op · 2 1 0 0 1 — —');
    expect(text).toContain('Solo 1 4 3 75% 2:22');
    expect(text).toContain('Solo 2 3 0 0% —');
    expect(text).toContain('Solo 1 1 250 107 6 / 8 4 / 8');
    expect(text).toContain('Co-op · 2 0 0 — — 0 / 1 0 / 1');

    const period = root.querySelector('[aria-label="Period"]')!;
    period.value = '7';
    period.dispatch('change');
    await flushMicrotasks();
    expect(collectText(root)).toContain('No campaign runs for this period.');
    expect(root.querySelector('table')).toBeNull();
  });

  it('preserves other stories and labels missing stage data', async () => {
    createFakeDom();
    globalThis.fetch = vi.fn(async () => Response.json({
      campaigns: [{ ...solo, campaignId: 'another-story', mode: 'another-story',
        mission: 'arrival', stages: [], stageSamples: 0 }],
    }));
    const view = new AdminMetrics('campaigns', vi.fn(), vi.fn());
    await flushMicrotasks();
    const text = collectText(view.root as unknown as FakeNode);
    expect(text).toContain('another-story');
    expect(text).toContain('arrival Solo');
    expect(text).toContain('No stage telemetry for this period.');
    expect(text).not.toContain('Last Toll');
  });

  it('keeps declared chapter order, with older unknown chapters last', () => {
    const rows = [
      { ...solo, mission: 'arrival' },
      { ...solo, mission: 'retired' },
      { ...solo, mission: 'zeta', players: 2 },
      { ...solo, mission: 'zeta' },
    ];
    rows.sort(campaignMissionOrder(['zeta', 'arrival']));
    expect(rows.map(r => [r.mission, r.players])).toEqual([
      ['zeta', 1], ['zeta', 2], ['arrival', 1], ['retired', 1],
    ]);
  });

  it('requests campaign versions without including unrelated mode packs', async () => {
    createFakeDom();
    const versions = [
      { mode: 'lasttoll', version: 'lasttoll-v2' },
      { mode: 'td', version: 'td-v1' },
    ];
    globalThis.fetch = vi.fn(async () => Response.json({ versions, campaigns: [] }));
    const view = new AdminMetrics('campaigns', vi.fn(), vi.fn());
    await flushMicrotasks();
    const root = view.root as unknown as FakeNode;
    const pack = () => root.querySelector('[aria-label="Pack version"]')!;
    expect(collectText(pack())).toBe('All versions lasttoll-v2');
    pack().value = 'lasttoll-v2';
    pack().dispatch('change');
    await flushMicrotasks();
    expect(pack().value).toBe('lasttoll-v2');
    expect(globalThis.fetch).toHaveBeenLastCalledWith(
      '/api/admin/metrics/overview?days=30&packVersion=lasttoll-v2',
      { credentials: 'same-origin' },
    );
    pack().value = '';
    pack().dispatch('change');
    await flushMicrotasks();
    expect(globalThis.fetch).toHaveBeenLastCalledWith(
      '/api/admin/metrics/overview?days=30', { credentials: 'same-origin' },
    );
  });
});
