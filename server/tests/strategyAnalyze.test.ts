import { describe, expect, it } from 'vitest';
import { analyzePadl, AnalysisError } from '../src/strategy/analyze.js';

import { fixture } from './fixtures/strategy.js';

async function read(rows: Record<string, unknown>[]) {
  async function* lines() {
    for (const r of rows) yield JSON.stringify(r);
  }
  const games = [];
  for await (const game of analyzePadl(lines())) games.push(game);
  return games;
}

describe('screened duel analyzer', () => {
  it('derives deterministic summaries and bounded evidence without forwarding identifiers', async () => {
    const rows = fixture();
    const [game] = await read([...rows, rows[0]]);
    expect(await read(rows)).toEqual([game]);
    expect(game.players[0]).toMatchObject({ factory: 'armlab', factorySeconds: 1.5, rating: 33, armedSeconds: 2,
      damageSeconds: 4, extractors180: 5, metal180: 12 });
    expect(game.players[1].rating).toBeNull();
    expect(game.detail.players).toMatchObject([
      { builds: [{ id: 1 }, { id: 2, builder: 'armlab', builderId: 1 }],
        crossings: [{ frame: 225, lane: 'inner' }], firstEconomicHitSeconds: 4 },
      { playerKey: null, orders: [{ frame: 100, targetId: 2 }], sensors: [{ frame: 90 }, { frame: 91, contact: 2 }] },
    ]);
    expect((game.detail.players as { sensors: unknown[] }[])[1].sensors[0]).toEqual({ frame: 90, event: 'RADAR_ENTER' });
    expect(JSON.stringify(game)).not.toMatch(/12345\.1|34567\.1|P007|demo|redact-me/);
  });

  it('keeps unknown samples censored and isolates entities across matches', async () => {
    const short = fixture().filter(r => Number(r.frame) < 5400);
    short[0].observed_until = 5400;
    const [first, second] = await read([...short, ...fixture().map(r => ({ ...r, match_key: 'other' }))]);
    expect(first.players[0].extractors180).toBeNull();
    expect(second.players[0].extractors180).toBe(5);
    expect(first.id).not.toBe(second.id);
  });

  it('requires exact reviewed dimensions on additional maps and keeps Ravaged routes local', async () => {
    const rows = fixture();
    rows[0].map = 'Gasbag Grabens 1.1.1';
    await expect(read(rows)).rejects.toThrow(AnalysisError);
    rows[0].dimensions = [9216, 6144];
    const [game] = await read(rows);
    expect(game.detail.players).toMatchObject([{ crossings: [] }, { crossings: [] }]);
  });

  it('rejects unreviewed settings, malformed streams and coverage gaps', async () => {
    for (const patch of [{ ranked: false }, { options: { multiplier_income: '2' } },
      { split: 'other' }, { map: 'redact-me' }, { missing_intervals: [[0,1]] }, { repeat_equal: false }]) {
      const rows = fixture();
      Object.assign(rows[0], patch);
      await expect(read(rows)).rejects.toThrow(AnalysisError);
    }
    const rows = fixture();
    await expect(read(rows.slice(0, -1))).rejects.toThrow(AnalysisError);
    await expect(read([...rows, { ...rows[0], ranked: false }])).rejects.toThrow(AnalysisError);
    await expect(read([...rows, { ...rows[1], seq: 999 }])).rejects.toThrow(AnalysisError);
    await expect(read([])).rejects.toThrow(AnalysisError);
    Object.assign(rows[5], { unit_def: 'redact-me' });
    await expect(read(rows)).rejects.toThrow(AnalysisError);
  });
});
