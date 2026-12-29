import { type FakeNode, createFakeDom, findNodes, collectAllText } from './fakeDom.js';
import { describe, expect, it, vi } from 'vitest';
import { type BarMapCatalogEntry, type RoomState } from '@within-reason/shared';
import {
  MapAndBoxesPanel,
  type MapConfigUpdatePayload,
} from '../src/components/MapAndBoxesPanel.js';
import {
  buildSyntheticStartBoxes,
  clampPointToMap,
  clampStartBoxRect,
  filterMapCatalog,
  findBestStartboxSetIndex,
  formatRelativePlayedTime,
  nextTeamColor,
  normalizePolyPoints,
  normalizeStartBoxFromDrag,
  polygonBoundingRect,
  simplifyStartPolygon,
  sortMapCatalog,
} from '../src/customLobbyLogic.js';
import { makeRoleTestState } from './fixtures/customLobby.js';

describe('customLobbyLogic map filtering & startbox clamping', () => {
  const maps: BarMapCatalogEntry[] = [
    {
      springName: 'Supreme Isthmus v2.1',
      displayName: 'Supreme Isthmus',
      fileName: 'supreme_isthmus_v2.1.sd7',
      author: 'Beherith',
      description: 'Classic 8v8',
      certified: true,
      width: 24,
      height: 16,
      playerCountMin: 2,
      playerCountMax: 16,
      mapLists: ['team', '8v8'],
      previewUrl: null,
      startboxesSets: [
        {
          maxPlayersPerStartbox: 8,
          startboxes: [
            { poly: [], rect: { left: 0, top: 0, right: 0.3, bottom: 1 } },
            { poly: [], rect: { left: 0.7, top: 0, right: 1, bottom: 1 } },
          ],
        },
        {
          maxPlayersPerStartbox: 4,
          startboxes: [
            { poly: [], rect: { left: 0, top: 0, right: 0.3, bottom: 0.5 } },
            { poly: [], rect: { left: 0.7, top: 0, right: 1, bottom: 0.5 } },
            { poly: [], rect: { left: 0, top: 0.5, right: 0.3, bottom: 1 } },
            { poly: [], rect: { left: 0.7, top: 0.5, right: 1, bottom: 1 } },
          ],
        },
      ],
    },
    {
      springName: 'Comet Catcher Redux v3.1',
      displayName: 'Comet Catcher Redux',
      fileName: 'comet_catcher_v3.1.sd7',
      author: 'IceXuick',
      description: '1v1 duel',
      certified: true,
      width: 14,
      height: 14,
      playerCountMin: 2,
      playerCountMax: 2,
      mapLists: ['1v1'],
      previewUrl: null,
      startboxesSets: [],
    },
    {
      springName: 'Chaos Ring v1.0',
      displayName: 'Chaos Ring',
      fileName: 'chaos_ring_v1.0.sd7',
      author: 'Community',
      description: 'FFA arena',
      certified: false,
      width: 16,
      height: 16,
      playerCountMin: 3,
      playerCountMax: 8,
      mapLists: ['ffa'],
      previewUrl: null,
      startboxesSets: [],
    },
  ];

  it('filters map catalog by category and multi-term query', () => {
    expect(filterMapCatalog(maps, '', 'all')).toHaveLength(3);
    expect(filterMapCatalog(maps, '', 'certified')).toHaveLength(2);
    expect(filterMapCatalog(maps, '', '1v1').map((m) => m.springName)).toEqual([
      'Comet Catcher Redux v3.1',
    ]);
    expect(filterMapCatalog(maps, '', 'team').map((m) => m.springName)).toEqual([
      'Supreme Isthmus v2.1',
      'Chaos Ring v1.0',
    ]);
    expect(filterMapCatalog(maps, '', 'ffa').map((m) => m.springName)).toEqual([
      'Supreme Isthmus v2.1',
      'Chaos Ring v1.0',
    ]);
    expect(filterMapCatalog(maps, 'beherith isthmus', 'all')).toHaveLength(1);
  });

  it('clamps startbox rects to [0, 1] and enforces minimum 0.05 size', () => {
    expect(
      clampStartBoxRect({ left: -0.2, top: 0.99, right: 0.01, bottom: 1.4 }),
    ).toEqual({
      left: 0,
      top: 0.95,
      right: 0.05,
      bottom: 1,
    });

    expect(normalizeStartBoxFromDrag(0.8, 0.7, 0.2, 0.1)).toEqual({
      left: 0.2,
      top: 0.1,
      right: 0.8,
      bottom: 0.7,
    });

    // Zero-size click expands to minimum 0.05
    const pointBox = normalizeStartBoxFromDrag(0.5, 0.5, 0.5, 0.5);
    expect(pointBox.right - pointBox.left).toBeCloseTo(0.05, 5);
    expect(pointBox.bottom - pointBox.top).toBeCloseTo(0.05, 5);
  });

  it('builds synthetic start boxes and picks best official startbox set', () => {
    expect(buildSyntheticStartBoxes('n_vs_s', 2)).toEqual([
      { left: 0.02, top: 0.02, right: 0.98, bottom: 0.32 },
      { left: 0.02, top: 0.68, right: 0.98, bottom: 0.98 },
    ]);
    expect(buildSyntheticStartBoxes('4_corners', 4)).toHaveLength(4);

    expect(findBestStartboxSetIndex(maps[0], 2)).toBe(0);
    expect(findBestStartboxSetIndex(maps[0], 4)).toBe(1);
    expect(findBestStartboxSetIndex(maps[1], 2)).toBeNull();

    const cycled = nextTeamColor([0.22, 0.74, 0.97], 0);
    expect(cycled).toHaveLength(3);
    expect(cycled).not.toEqual([0.22, 0.74, 0.97]);
  });
});

describe('Map history, sorting and polygon selection', () => {
  it('formats relative played times cleanly', () => {
    const now = Date.parse('2026-12-18T12:00:00.000Z');
    expect(formatRelativePlayedTime(null, now)).toBe('');
    expect(formatRelativePlayedTime(undefined, now)).toBe('');
    expect(formatRelativePlayedTime('not-a-date', now)).toBe('');
    expect(formatRelativePlayedTime('2026-12-18T11:59:30.000Z', now)).toBe(
      'just now',
    );
    expect(formatRelativePlayedTime('2026-12-18T11:55:00.000Z', now)).toBe(
      '5m ago',
    );
    expect(formatRelativePlayedTime('2026-12-18T09:00:00.000Z', now)).toBe(
      '3h ago',
    );
    expect(formatRelativePlayedTime('2026-12-16T12:00:00.000Z', now)).toBe(
      '2d ago',
    );
    expect(formatRelativePlayedTime('2026-09-01T12:00:00.000Z', now)).toBe(
      'Sep 1, 2026',
    );
  });

  it('sorts maps by popular, recent, name, and size', () => {
    const baseEntry = {
      fileName: 'map.sd7',
      author: 'Author',
      description: '',
      playerCountMin: 2,
      playerCountMax: 16,
      mapLists: [],
      previewUrl: null,
      startboxesSets: [],
    };
    const entries: BarMapCatalogEntry[] = [
      {
        ...baseEntry,
        springName: 'Alpha Uncertified',
        displayName: 'Alpha',
        certified: false,
        width: 20,
        height: 20,
        playCount: 0,
        lastPlayedAt: null,
      },
      {
        ...baseEntry,
        springName: 'Zeta Certified',
        displayName: 'Zeta',
        certified: true,
        width: 12,
        height: 12,
        playCount: 0,
        lastPlayedAt: null,
      },
      {
        ...baseEntry,
        springName: 'Beta Popular',
        displayName: 'Beta',
        certified: false,
        width: 16,
        height: 16,
        playCount: 5,
        lastPlayedAt: '2026-12-18T10:00:00.000Z',
      },
      {
        ...baseEntry,
        springName: 'Gamma Recent',
        displayName: 'Gamma',
        certified: true,
        width: 24,
        height: 16,
        playCount: 2,
        lastPlayedAt: '2026-12-18T11:30:00.000Z',
      },
    ];

    expect(
      sortMapCatalog(entries, 'popular').map((m) => m.displayName),
    ).toEqual(['Beta', 'Gamma', 'Zeta', 'Alpha']);

    expect(
      sortMapCatalog(entries, 'recent').map((m) => m.displayName),
    ).toEqual(['Gamma', 'Beta', 'Alpha', 'Zeta']);

    expect(sortMapCatalog(entries, 'name').map((m) => m.displayName)).toEqual([
      'Alpha',
      'Beta',
      'Gamma',
      'Zeta',
    ]);

    expect(sortMapCatalog(entries, 'size').map((m) => m.displayName)).toEqual([
      'Alpha',
      'Gamma',
      'Beta',
      'Zeta',
    ]);
  });

  it('clamps points to [0, 1] rounded to 4 decimals and computes polygon bounding rects', () => {
    expect(clampPointToMap(-0.25, 1.333333)).toEqual({ x: 0, y: 1 });
    expect(clampPointToMap(0.123456, 0.987654)).toEqual({
      x: 0.1235,
      y: 0.9877,
    });
    expect(clampPointToMap(Number.NaN, Number.POSITIVE_INFINITY)).toEqual({
      x: 0,
      y: 0,
    });

    expect(
      polygonBoundingRect([
        { x: 0.1, y: 0.2 },
        { x: 0.6, y: 0.25 },
        { x: 0.4, y: 0.8 },
      ]),
    ).toEqual({
      left: 0.1,
      top: 0.2,
      right: 0.6,
      bottom: 0.8,
    });

    // Tiny polygon still enforces minSize
    const tiny = polygonBoundingRect(
      [
        { x: 0.5, y: 0.5 },
        { x: 0.51, y: 0.5 },
        { x: 0.505, y: 0.51 },
      ],
      0.05,
    );
    expect(tiny.right - tiny.left).toBeCloseTo(0.05, 4);
    expect(tiny.bottom - tiny.top).toBeCloseTo(0.05, 4);
  });

  it('simplifies free-drawn polygons with edge conformance and <= 32 vertex cap', () => {
    // Shape conforming to top-left corner and left edge with intermediate collinear edge points
    const edgeHugging = [
      { x: -0.05, y: 0.25 },
      { x: -0.02, y: 0.12 },
      { x: -0.03, y: -0.04 },
      { x: 0.15, y: -0.02 },
      { x: 0.3, y: 0.0 },
      { x: 0.28, y: 0.22 },
      { x: 0.14, y: 0.24 },
    ];
    const simplified = simplifyStartPolygon(edgeHugging, 0.012, 32);
    expect(simplified.length).toBeGreaterThanOrEqual(4);
    expect(simplified.length).toBeLessThanOrEqual(32);
    // All points strictly within [0, 1]
    for (const pt of simplified) {
      expect(pt.x).toBeGreaterThanOrEqual(0);
      expect(pt.x).toBeLessThanOrEqual(1);
      expect(pt.y).toBeGreaterThanOrEqual(0);
      expect(pt.y).toBeLessThanOrEqual(1);
    }
    // Map corner (0, 0) preserved crisply
    expect(simplified).toContainEqual({ x: 0, y: 0 });
    // Edge points (0, 0.25) and (0.3, 0) preserved, while collinear (0, 0.12) & (0.15, 0) dropped
    expect(simplified).toContainEqual({ x: 0, y: 0.25 });
    expect(simplified).toContainEqual({ x: 0.3, y: 0 });
    expect(simplified).not.toContainEqual({ x: 0, y: 0.12 });

    // Dense circle with 120 vertices gets capped <= 32 while keeping >= 3 vertices
    const denseCircle = Array.from({ length: 120 }, (_, i) => {
      const a = (i / 120) * Math.PI * 2;
      return {
        x: 0.5 + 0.3 * Math.cos(a),
        y: 0.5 + 0.3 * Math.sin(a),
      };
    });
    const capped = simplifyStartPolygon(denseCircle, 0.002, 32);
    expect(capped.length).toBeGreaterThanOrEqual(3);
    expect(capped.length).toBeLessThanOrEqual(32);
  });

  it('normalizes both 0..200 official BAR polygons and 0..1 custom polygons', () => {
    expect(
      normalizePolyPoints([
        { x: 0, y: 0 },
        { x: 60, y: 0 },
        { x: 60, y: 200 },
        { x: 0, y: 200 },
      ]),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 0.3, y: 0 },
      { x: 0.3, y: 1 },
      { x: 0, y: 1 },
    ]);

    expect(
      normalizePolyPoints([
        { x: 0.1, y: 0.2 },
        { x: 0.5, y: 0.2 },
        { x: 0.5, y: 0.8 },
      ]),
    ).toEqual([
      { x: 0.1, y: 0.2 },
      { x: 0.5, y: 0.2 },
      { x: 0.5, y: 0.8 },
    ]);
  });
});

describe('MapAndBoxesPanel startbox drag commit', () => {
  it('preserves untouched teams official polygon and rect when dragging a rectangular box on an official layout', () => {
    const originalImage = globalThis.Image;
    const originalResizeObserver = globalThis.ResizeObserver;
    try {
      const { root } = createFakeDom();
      (
        globalThis.window as unknown as {
          requestAnimationFrame: (cb: () => void) => number;
        }
      ).requestAnimationFrame = () => 0;
      globalThis.Image = class FakeImage {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        src = '';
        naturalWidth = 0;
        naturalHeight = 0;
      } as unknown as typeof Image;
      globalThis.ResizeObserver = class FakeResizeObserver {
        observe() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;

      const updates: MapConfigUpdatePayload[] = [];
      const panel = new MapAndBoxesPanel(root, {
        onUpdateCustomConfig: (patch) => updates.push(patch),
      });

      const catalogEntry: BarMapCatalogEntry = {
        springName: 'Supreme Isthmus v2.1',
        displayName: 'Supreme Isthmus',
        fileName: 'supreme_isthmus_v2.1.sd7',
        author: 'BAR',
        description: 'Classic 8v8',
        certified: true,
        width: 20,
        height: 20,
        playerCountMin: 2,
        playerCountMax: 16,
        mapLists: ['8v8'],
        previewUrl: null,
        teiserverStartboxesEncoded: 'OFFICIAL_SET_ENC',
        startboxesSets: [
          {
            maxPlayersPerStartbox: 8,
            startboxes: [
              {
                // Team 1 official SW polygon (0..200 scale)
                poly: [
                  { x: 0, y: 120 },
                  { x: 80, y: 120 },
                  { x: 60, y: 200 },
                  { x: 0, y: 200 },
                ],
                rect: { left: 0, top: 0.6, right: 0.4, bottom: 1 },
              },
              {
                // Team 2 official NE polygon (0..200 scale)
                poly: [
                  { x: 120, y: 0 },
                  { x: 200, y: 0 },
                  { x: 200, y: 80 },
                  { x: 140, y: 80 },
                ],
                rect: { left: 0.6, top: 0, right: 1, bottom: 0.4 },
              },
              {
                // Team 3 official 2-point rect (no polygon)
                poly: [
                  { x: 0, y: 0 },
                  { x: 50, y: 50 },
                ],
                rect: { left: 0, top: 0, right: 0.25, bottom: 0.25 },
              },
            ],
          },
        ],
      };

      const state: RoomState = {
        roomId: 'room-drag-official',
        title: 'Isthmus Test',
        mode: 'custom',
        createdAt: '2026-12-19T00:00:00Z',
        hasPasscode: true,
        replay: null,
        targetFrame: 0,
        maxAIsPerWorker: 24,
        matchStatus: 'IDLE',
        slots: [],
        members: [],
        customLobby: {
          title: 'Isthmus Test',
          engineVersion: '2026',
          gameType: 'Beyond All Reason',
          gameMode: 'standard',
          mapName: 'Supreme Isthmus v2.1',
          startPosType: 2,
          // Intentionally stale E vs W / default rects on Teams 2 and 3 to ensure officialSet is preserved
          allyTeams: [
            {
              allyTeamId: 0,
              name: 'Team 1',
              startBox: { left: 0, top: 0, right: 0.25, bottom: 1 },
            },
            {
              allyTeamId: 1,
              name: 'Team 2',
              startBox: { left: 0.75, top: 0, right: 1, bottom: 1 },
            },
            {
              allyTeamId: 2,
              name: 'Team 3',
              startBox: { left: 0.4, top: 0.4, right: 0.6, bottom: 0.6 },
            },
          ],
          startBoxPresetIndex: 0,
          startBoxesSetEncoded: 'OFFICIAL_SET_ENC',
          modOptions: {},
          mapOptions: {},
        },
      };

      panel.setMapCatalog([catalogEntry]);
      panel.render(state, 'tok', true);

      const canvas = findNodes(root, (n) => n.tagName === 'CANVAS')[0] as FakeNode & {
        getBoundingClientRect?: () => { left: number; top: number; width: number; height: number };
        setPointerCapture?: (id: number) => void;
        getContext?: () => null;
      };
      expect(canvas).toBeTruthy();

      // Square map (20x20) inside 200x200 canvas -> offsetX=0, offsetY=0, drawW=200, drawH=200
      canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 200 });
      canvas.setPointerCapture = () => {};
      canvas.getContext = () => null;

      // Normal drag (no Shift) for Team 1 (selectedEditTeamIdx=0): (20, 40) -> (80, 120) => left=0.1, top=0.2, right=0.4, bottom=0.6
      canvas.dispatch('pointerdown', { button: 0, clientX: 20, clientY: 40, pointerId: 1, shiftKey: false });
      canvas.dispatch('pointermove', { clientX: 80, clientY: 120, pointerId: 1, shiftKey: false });
      canvas.dispatch('pointerup', { clientX: 80, clientY: 120, pointerId: 1, shiftKey: false });

      expect(updates).toHaveLength(1);
      expect(updates[0].startBoxPresetIndex).toBeNull();
      expect(updates[0].startBoxesSetEncoded).toBeNull();
      expect(updates[0].allyTeams).toEqual([
        {
          allyTeamId: 0,
          name: 'Team 1',
          startBox: { left: 0.1, top: 0.2, right: 0.4, bottom: 0.6 },
        },
        {
          allyTeamId: 1,
          name: 'Team 2',
          startBox: { left: 0.6, top: 0, right: 1, bottom: 0.4 },
          startPoly: [
            { x: 0.6, y: 0 },
            { x: 1, y: 0 },
            { x: 1, y: 0.4 },
            { x: 0.7, y: 0.4 },
          ],
        },
        {
          allyTeamId: 2,
          name: 'Team 3',
          startBox: { left: 0, top: 0, right: 0.25, bottom: 0.25 },
        },
      ]);

      panel.destroy();
    } finally {
      globalThis.Image = originalImage;
      globalThis.ResizeObserver = originalResizeObserver;
    }
  });
});

describe('Map planner previews', () => {
  it('keeps planner previews local, ignores stale terrain and closes on mode changes', async () => {
    const { root, body } = createFakeDom();
    window.requestAnimationFrame = () => 0;
    vi.stubGlobal('Image', class {});
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const requests: Array<(response: Response) => void> = [];
    globalThis.fetch = () => new Promise(resolve => requests.push(resolve));
    const onSetModOptions = vi.fn();
    const panel = new MapAndBoxesPanel(root, { onUpdateCustomConfig() {}, onSetModOptions });
    try {
      const state = makeRoleTestState();
      const config = state.customLobby!;
      config.modOptions = { map_waterlevel: '45' };
      panel.render(state, 'token', false);
      expect(collectAllText(root)).toContain('Water +45');
      root.querySelector<HTMLButtonElement>('.map-wl-btn')!.click();
      expect(collectAllText(body)).toContain('Read-only');
      config.mapName = 'Second';
      panel.render(state, 'token', true);
      const terrain = (minHeight: number, maxHeight: number) => Response.json({
        minHeight, maxHeight, hasHeightmap: true, defaultLava: null,
      });
      requests[1](terrain(100, 800));
      await vi.waitFor(() => expect(collectAllText(body)).toContain('100 to 800'));
      requests[0](terrain(-148, 655));
      await new Promise(resolve => setTimeout(resolve, 5));
      expect(collectAllText(body)).toContain('100 to 800');
      const level = findNodes(body, n => n.attrs['aria-label'] === 'Water level')[0];
      level.value = '99';
      level.dispatch('input');
      expect(onSetModOptions).not.toHaveBeenCalled();
      findNodes(body, n => n.textContent === 'Apply to Lobby')[0].click();
      expect(onSetModOptions).toHaveBeenCalledWith({ updates: { map_waterlevel: '99' } });
      findNodes(root, n => n.textContent === 'Hide water overlay')[0].click();
      expect(collectAllText(root)).toContain('Show water overlay');
      root.querySelector<HTMLButtonElement>('.map-wl-btn')!.click();
      config.gameMode = 'td';
      panel.render(state, 'token', true);
      expect(collectAllText(body)).not.toContain('Planner');
      expect(root.querySelector('.map-wl-btn')).toBeNull();
      config.gameMode = 'moba';
      panel.render(state, 'token', true);
      expect(root.querySelector('.map-wl-btn')).toBeNull();
    } finally {
      panel.destroy();
      vi.unstubAllGlobals();
    }
  });
});
