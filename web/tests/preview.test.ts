import { describe, expect, it } from 'vitest';

import type {
  ReplayCommandSample,
  ReplayTimelineEvent,
} from '@within-reason/shared';

import {
  computeMinimapViewport,
  filterTimelineEvents,
  frameFromChartPosition,
  getResignedPlayerNumsAtFrame,
  normalizeWorldCoord,
  sliceCommandsInWindow,
  sliceEventsAroundFrame,
} from '../src/previewLogic.js';

describe('previewLogic pure timeline & minimap helpers', () => {
  it('slices command samples within [targetFrame - windowFrames .. targetFrame] via binary search', () => {
    const samples: ReplayCommandSample[] = [
      [100, 0, 2, 1000, 1000],
      [650, 0, 0, 1200, 1300],
      [1000, 1, 1, 2000, 2000],
      [1500, 1, 0, 2200, 2100],
      [2000, 0, 1, 3000, 3000],
      [2001, 1, 2, 3100, 3100],
    ];

    // Window [650 .. 2000] (windowFrames = 1350)
    const win = sliceCommandsInWindow(samples, 2000, 1350);
    expect(win.map((s) => s[0])).toEqual([650, 1000, 1500, 2000]);

    // Early frame clamps lower bound to 0
    const early = sliceCommandsInWindow(samples, 700, 1350);
    expect(early.map((s) => s[0])).toEqual([100, 650]);

    // Empty / disabled window
    expect(sliceCommandsInWindow(samples, 2000, 0)).toEqual([]);
    expect(sliceCommandsInWindow([], 2000, 1350)).toEqual([]);
    expect(sliceCommandsInWindow(samples, 50, 1350)).toEqual([]);
  });

  it('slices events around targetFrame and filters/tracks resignations accurately', () => {
    const events: ReplayTimelineEvent[] = [
      {
        frame: 300,
        type: 'chat',
        playerNum: 0,
        playerName: 'Alice',
        allyTeamId: 0,
        text: 'gl hf',
        scope: 'all',
      },
      {
        frame: 2500,
        type: 'ping',
        playerNum: 1,
        playerName: 'Bob',
        allyTeamId: 1,
        text: 'Attack here',
        x: 4000,
        z: 3000,
      },
      {
        frame: 4000,
        type: 'disconnect',
        playerNum: 2,
        playerName: 'Carol',
        allyTeamId: 0,
        text: 'Disconnected',
      },
      {
        frame: 4200,
        type: 'resign',
        playerNum: 2,
        playerName: 'Carol',
        allyTeamId: 0,
        text: 'Resigned',
      },
      {
        frame: 5000,
        type: 'chat',
        playerNum: 1,
        playerName: 'Bob',
        allyTeamId: 1,
        text: 'gg',
        scope: 'all',
      },
    ];

    // Window around 4000: [2200 .. 4450]
    const around = sliceEventsAroundFrame(events, 4000, 1800, 450);
    expect(around.map((e) => e.frame)).toEqual([2500, 4000, 4200]);

    // Filter chips
    expect(filterTimelineEvents(events, 'all')).toHaveLength(5);
    expect(filterTimelineEvents(events, 'key').map((e) => e.type)).toEqual([
      'ping',
      'disconnect',
      'resign',
    ]);
    expect(filterTimelineEvents(events, 'chat').map((e) => e.text)).toEqual([
      'gl hf',
      'gg',
    ]);

    // Resign tracking strictly before targetFrame
    expect(getResignedPlayerNumsAtFrame(events, 4200).has(2)).toBe(false);
    expect(getResignedPlayerNumsAtFrame(events, 4201).has(2)).toBe(true);
  });

  it('normalizes world coordinates with aspect-preserving letterbox/pillarbox mapping', () => {
    // 20x16 map (10240 x 8192) inside square 400x400 canvas -> letterboxed vertically
    const vp = computeMinimapViewport(10240, 8192, 400, 400);
    expect(vp.drawW).toBeCloseTo(400, 5);
    expect(vp.drawH).toBeCloseTo(320, 5);
    expect(vp.offsetX).toBeCloseTo(0, 5);
    expect(vp.offsetY).toBeCloseTo(40, 5);

    const origin = normalizeWorldCoord(0, 0, 10240, 8192, 400, 400);
    expect(origin.x).toBeCloseTo(0, 5);
    expect(origin.y).toBeCloseTo(40, 5);

    const center = normalizeWorldCoord(5120, 4096, 10240, 8192, 400, 400);
    expect(center.x).toBeCloseTo(200, 5);
    expect(center.y).toBeCloseTo(200, 5);

    const farCorner = normalizeWorldCoord(10240, 8192, 10240, 8192, 400, 400);
    expect(farCorner.x).toBeCloseTo(400, 5);
    expect(farCorner.y).toBeCloseTo(360, 5);

    // Tall map (4096 x 8192) in wide 400x200 canvas -> pillarboxed horizontally
    const tallCenter = normalizeWorldCoord(2048, 4096, 4096, 8192, 400, 200);
    expect(tallCenter.x).toBeCloseTo(200, 5);
    expect(tallCenter.y).toBeCloseTo(100, 5);
    const tallOrigin = normalizeWorldCoord(0, 0, 4096, 8192, 400, 200);
    expect(tallOrigin.x).toBeCloseTo(150, 5);
    expect(tallOrigin.y).toBeCloseTo(0, 5);

    // Out-of-bounds coords clamp cleanly to viewport edges
    const clamped = normalizeWorldCoord(-500, 99999, 10240, 8192, 400, 400);
    expect(clamped.x).toBeCloseTo(0, 5);
    expect(clamped.y).toBeCloseTo(360, 5);
  });

  it('maps pointer X positions on activity chart to clamped frames', () => {
    expect(frameFromChartPosition(100, 100, 500, 60000)).toBe(1);
    expect(frameFromChartPosition(350, 100, 500, 60000)).toBe(30000);
    expect(frameFromChartPosition(600, 100, 500, 60000)).toBe(59999);
    expect(frameFromChartPosition(900, 100, 500, 60000)).toBe(59999);
    expect(frameFromChartPosition(0, 100, 500, 60000)).toBe(1);
  });
});
