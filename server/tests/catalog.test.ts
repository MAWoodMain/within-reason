import { once } from 'node:events';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { createServerApp } from '../src/index.js';
import { parseUnitTable } from '../src/catalog/modOptionsParser.js';

import {
  DEFAULT_LOBBY_MAPS_URL,
  DEFAULT_TEISERVER_MAPS_URL,
  detectInstalledEngineVersion,
  listBarbProfilesFromSdp,
  MapCatalogService,
  MapStatsStore,
  ModOptionsCatalogService,
  parseLuaAiList,
  parseLuaLavaConfig, trimBarMapVersion,
  parseLuaModOptions,
  PresetStore,
  readFileFromSdp,
  resolveLatestBarRapidVersion,
} from '../src/catalog/index.js';

it('extracts static atlas stats and sparse build menus without evaluating Lua calls', () => {
  expect(parseUnitTable(`
    -- The engine skips the unavailable second build option.
    return { factory = { energycost = 0, metalcost = 2 * 30,
      buildoptions = { [1] = 'scout', [3] = 'tank' }, extra = VFS.Include('file.lua') } }
  `)).toEqual({ factory: { energycost: 0, metalcost: 60, buildoptions: { 1: 'scout', 3: 'tank' } } });
  expect(parseUnitTable('return VFS.Include("dynamic.lua")')).toBeNull();
});

const REAL_BAR_DATA_DIR = path.join(os.homedir(), '.var/app/info.beyondallreason.bar/data');
const HAS_REAL_BAR_DATA = fs.existsSync(
  path.join(
    REAL_BAR_DATA_DIR,
    'rapid',
    'repos-cdn.beyondallreason.dev',
    'byar',
    'versions.gz',
  ),
);

const tempDirs: string[] = [];

function makeTempDir(prefix = 'bar-catalog-test-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

function buildSyntheticSdpEnv(options: {
  gameType: string;
  md5: string;
  files: Record<string, string>;
}): string {
  const root = makeTempDir('bar-sdp-');
  const rapidDir = path.join(root, 'rapid', 'repos-cdn.beyondallreason.dev', 'byar');
  const packagesDir = path.join(root, 'packages');
  fs.mkdirSync(rapidDir, { recursive: true });
  fs.mkdirSync(packagesDir, { recursive: true });

  const versionsCsv = `byar:test,${options.md5},,${options.gameType}\n`;
  fs.writeFileSync(
    path.join(rapidDir, 'versions.gz'),
    zlib.gzipSync(Buffer.from(versionsCsv, 'utf8')),
  );

  // Write pool files and build SDP binary manifest
  const manifestChunks: Buffer[] = [];
  const cryptoMod = require('node:crypto') as typeof import('node:crypto');
  for (const [fileName, content] of Object.entries(options.files)) {
    const contentBuf = Buffer.from(content, 'utf8');
    const fileMd5 = cryptoMod.createHash('md5').update(contentBuf).digest();
    const fileMd5Hex = fileMd5.toString('hex');

    const poolSubdir = path.join(root, 'pool', fileMd5Hex.slice(0, 2));
    fs.mkdirSync(poolSubdir, { recursive: true });
    fs.writeFileSync(
      path.join(poolSubdir, `${fileMd5Hex.slice(2)}.gz`),
      zlib.gzipSync(contentBuf),
    );

    const nameBuf = Buffer.from(fileName, 'utf8');
    const entryBuf = Buffer.alloc(1 + nameBuf.length + 16 + 4 + 4);
    entryBuf[0] = nameBuf.length;
    nameBuf.copy(entryBuf, 1);
    fileMd5.copy(entryBuf, 1 + nameBuf.length);
    entryBuf.writeUInt32BE(0, 1 + nameBuf.length + 16);
    entryBuf.writeUInt32BE(contentBuf.length, 1 + nameBuf.length + 16 + 4);
    manifestChunks.push(entryBuf);
  }

  fs.writeFileSync(
    path.join(packagesDir, `${options.md5}.sdp`),
    zlib.gzipSync(Buffer.concat(manifestChunks)),
  );

  return root;
}

it('serves indexed atlas media to signed-in players, with gzip, audio ranges and private caching', async () => {
  const root = buildSyntheticSdpEnv({
    gameType: 'Beyond All Reason test-12345',
    md5: 'a'.repeat(32),
    files: {
      'objects3d/units/Box.s3o': 'model',
      'unittextures/arm_color.dds': 'texture',
      'unitpics/box.dds': 'thumbnail',
      'sounds/replies/box.wav': 'unit sound',
      'sounds/music/box.wav': 'unrelated',
      'unitpics/box.lua': 'code',
      'objects3d/../box.s3o': 'malformed',
      'private/box.dds': 'private',
    },
  });
  const app = createServerApp({
    hostSecret: 'test', barDataDir: root, assetCacheDir: root,
    archiveDir: path.join(root, 'archive'), metricsDbPath: ':memory:',
  });
  try {
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    const base = 'http://127.0.0.1:' + (app.server.address() as AddressInfo).port + '/api/atlas/';
    const get = (asset: string, headers: Record<string, string> = {}) =>
      fetch(base + asset, { headers: { 'x-host-secret': 'test', ...headers } });

    expect((await fetch(base + 'objects3d/units/box.s3o')).status).toBe(401);
    expect(await (await get('objects3d/units/box.s3o')).text()).toBe('model');
    const texture = await get('unittextures/arm_color.dds');
    expect(texture.headers.get('cache-control')).toBe('private, max-age=86400');
    expect(texture.headers.get('content-encoding')).toBe('gzip');
    expect(await texture.text()).toBe('texture');
    const picture = await get('unitpics/box.dds', { 'accept-encoding': 'identity' });
    expect(picture.headers.get('content-encoding')).toBeNull();
    expect(await picture.text()).toBe('thumbnail');
    const clip = await get('sounds/replies/box.wav', { range: 'bytes=1-3' });
    expect(clip.status).toBe(206);
    expect(clip.headers.get('content-type')).toBe('audio/wav');
    expect(clip.headers.get('content-range')).toBe('bytes 1-3/10');
    expect(await clip.text()).toBe('nit');
    expect((await get('sounds/replies/box.wav', { range: 'bytes=11-' })).status).toBe(416);
    for (const name of ['objects3d/units/missing.s3o', 'sounds/music/box.wav', 'unitpics/box.lua',
      'objects3d/..%2Fbox.s3o', 'private/box.dds']) {
      expect((await get(name)).status).toBe(404);
    }
  } finally {
    await app.close();
  }
});

describe('ModOptions Lua Parser & SDP Catalog', () => {
  it('parses synthetic ModOptions.lua with comments, escapes, multiline strings, concatenation, lock/unlock, and 1..29 loop', () => {
    const lua = `
      -- Line comment with fake { key = "ignored" }
      --[[
        Block comment { key = "also_ignored", type = "bool" }
      ]]
      --[=[ Nested [=] bracket comment ]=]
      local options = {
        {
          key = "options_main",
          name = "Main",
          desc = "Core settings",
          type = "section",
          weight = 7,
        },
        {
          key = "norushtimer",
          name = "No Rush Time" .. "\\255\\128\\128\\128" .. " [minutes]",
          desc = [[Line 1
Line 2 with \\"quotes\\"]],
          section = "options_main",
          type = "number",
          def = 0,
          min = -5.5,
          max = 60,
          step = 0.5,
        },
        {
          key = 'deathmode',
          name = 'Game End Mode',
          desc = 'Escaped \\'single\\' quote',
          section = 'options_main',
          type = 'list',
          def = 'com',
          items = {
            {
              key = 'com',
              name = 'Kill Commanders',
              desc = 'Default mode',
              lock = { 'dominion_config' },
            },
            {
              key = 'dominion',
              name = 'Dominion',
              desc = 'Capture territory',
              unlock = { 'dominion_config' },
            },
          },
        },
        {
          key = "coop",
          name = "Co-op",
          desc = "",
          section = "options_main",
          type = "bool",
          def = false,
          hidden = true,
        },
      }

      for i = 1, 29 do
        options[#options + 1] = {
          key = "tweakunits" .. i,
          name = "Tweak Units " .. i,
          desc = "Tweak",
          section = "options_extra",
          type = "string",
          def = "",
          hidden = true,
        }
      end

      for i = 1, 29 do
        options[#options + 1] = {
          key = "tweakdefs" .. i,
          name = "Tweak Defs " .. i,
          desc = "Tweak",
          section = "options_extra",
          type = "string",
          def = "",
          hidden = true,
        }
      end

      return options
    `;

    const parsed = parseLuaModOptions(lua);
    expect(parsed.sections).toEqual([
      {
        key: 'options_main',
        name: 'Main',
        desc: 'Core settings',
        weight: 7,
      },
    ]);

    const noRush = parsed.options.find((o) => o.key === 'norushtimer');
    expect(noRush).toMatchObject({
      key: 'norushtimer',
      name: 'No Rush Time [minutes]',
      type: 'number',
      min: -5.5,
      max: 60,
      step: 0.5,
      def: 0,
    });
    expect(noRush?.desc).toContain('Line 1\nLine 2');

    const deathmode = parsed.options.find((o) => o.key === 'deathmode');
    expect(deathmode?.items).toHaveLength(2);
    expect(deathmode?.items?.[0]).toMatchObject({
      key: 'com',
      lock: ['dominion_config'],
    });
    expect(deathmode?.items?.[1]).toMatchObject({
      key: 'dominion',
      unlock: ['dominion_config'],
    });

    const coop = parsed.options.find((o) => o.key === 'coop');
    expect(coop?.def).toBe(false);
    expect(coop?.hidden).toBe(true);

    expect(parsed.options.find((o) => o.key === 'tweakunits1')).toMatchObject({
      key: 'tweakunits1',
      section: 'options_extra',
      type: 'string',
      hidden: true,
    });
    expect(parsed.options.find((o) => o.key === 'tweakunits29')).toBeDefined();
    expect(parsed.options.find((o) => o.key === 'tweakdefs1')).toBeDefined();
    expect(parsed.options.find((o) => o.key === 'tweakdefs29')).toBeDefined();
  });

  it('sorts ModOptions sections in logical BAR order regardless of input order or weights', () => {
    const lua = `
      return {
        { key = "options_cheats", name = "Cheats", desc = "", type = "section", weight = 999 },
        { key = "scav_defense_options", name = "Scavengers", desc = "", type = "section", weight = 100 },
        { key = "options_experimental", name = "Experimental", desc = "", type = "section", weight = 1 },
        { key = "options_extra", name = "Extras", desc = "", type = "section", weight = 2 },
        { key = "modes", name = "GameModes", desc = "", type = "section", weight = 3 },
        { key = "raptor_defense_options", name = "Raptors", desc = "", type = "section", weight = 4 },
        { key = "options_main", name = "Main", desc = "", type = "section", weight = -50 },
      }
    `;
    const parsed = parseLuaModOptions(lua);
    expect(parsed.sections.map((s) => s.key)).toEqual([
      'options_main',
      'modes',
      'options_extra',
      'options_experimental',
      'raptor_defense_options',
      'scav_defense_options',
      'options_cheats',
    ]);
  });

  it('parses LuaAI.lua entries', () => {
    const luaAi = `
      return {
        { name = "SimpleAI", desc = "EasyAI" },
        { name = "RaptorsAI", desc = "Raptor Defence" },
        { name = "ScavengersAI", desc = "Infinite Games" },
      }
    `;
    const list = parseLuaAiList(luaAi);
    expect(list).toEqual([
      { shortName: 'SimpleAI', name: 'SimpleAI', desc: 'EasyAI', kind: 'lua' },
      { shortName: 'RaptorsAI', name: 'RaptorsAI', desc: 'Raptor Defence', kind: 'lua' },
      { shortName: 'ScavengersAI', name: 'ScavengersAI', desc: 'Infinite Games', kind: 'lua' },
    ]);
  });

  it('resolves rapid version, reads files from synthetic SDP, and detects newest engine', () => {
    const md5 = '0123456789abcdef0123456789abcdef';
    const rootDir = buildSyntheticSdpEnv({
      gameType: 'Beyond All Reason test-99999-abc1234',
      md5,
      files: {
        'ModOptions.lua': `local options = {
          { key = "options_main", name = "Main", desc = "", type = "section" },
          { key = "startmetal", name = "Starting Metal", desc = "Metal", section = "options_main", type = "number", def = 1000, min = 0, max = 10000, step = 100 },
        } return options`,
        'LuaRules/Configs/quick_start_build_defs.lua': 'return { commanderNonLabOptions = {} }',
        'LuaAI.lua': `return { { name = "RaptorsAI", desc = "Raptors" } }`,
        'luarules/configs/barb/stable/config/easy/behaviour.json': '{}',
        'luarules/configs/barb/stable/config/medium/behaviour.json': '{}',
        'luarules/configs/barb/stable/config/hard/behaviour.json': '{}',
        'luarules/configs/barb/stable/config/hard_aggressive/behaviour.json': '{}',
      },
    });
    fs.mkdirSync(path.join(rootDir, 'engine', 'recoil_2026.07.04'), { recursive: true });
    fs.mkdirSync(path.join(rootDir, 'engine', 'recoil_2026.09.03'), { recursive: true });

    expect(detectInstalledEngineVersion(rootDir)).toBe('2026.09.03');

    const resolved = resolveLatestBarRapidVersion([rootDir]);
    expect(resolved).toEqual({
      gameType: 'Beyond All Reason test-99999-abc1234',
      md5,
      rootDir,
    });

    expect(readFileFromSdp(rootDir, md5, 'modoptions.lua')).toContain('startmetal');
    expect(listBarbProfilesFromSdp(rootDir, md5)).toEqual([
      { key: 'easy', name: 'Easy' },
      { key: 'medium', name: 'Medium' },
      { key: 'hard', name: 'Hard' },
      { key: 'hard_aggressive', name: 'Hard (Aggressive)' },
    ]);

    const svc = new ModOptionsCatalogService({
      barDataDir: rootDir,
      assetCacheDir: makeTempDir('empty-cache-'),
    });
    expect(svc.readQuickStartConfig('Beyond All Reason test-99999-abc1234'))
      .toBe('return { commanderNonLabOptions = {} }');
    expect(svc.readQuickStartConfig('Beyond All Reason test-99998-missing')).toBeNull();
    const catalog = svc.getCatalog();
    expect(catalog.source).toBe('sdp');
    expect(catalog.engineVersion).toBe('2026.09.03');
    expect(catalog.gameType).toBe('Beyond All Reason test-99999-abc1234');
    expect(catalog.options.some((o) => o.key === 'startmetal')).toBe(true);
    expect(catalog.luaAIs[0]?.shortName).toBe('RaptorsAI');
    expect(catalog.skirmishAIs.find((a) => a.shortName === 'BARb')?.profiles).toHaveLength(4);
  });

  it('returns fallback catalog when no SDP is available', () => {
    const emptyDir = makeTempDir('no-bar-');
    const svc = new ModOptionsCatalogService({
      barDataDir: emptyDir,
      assetCacheDir: emptyDir,
      engineDir: emptyDir,
    });
    const catalog = svc.getCatalog();
    expect(catalog.source).toBe('fallback');
    expect(catalog.sections[0]?.key).toBe('options_main');
    expect(catalog.sections[catalog.sections.length - 1]?.key).toBe('options_cheats');
    expect(catalog.sections.map((s) => s.name)).toEqual([
      'Main',
      'GameModes',
      'Extras',
      'Experimental',
      'Raptors',
      'Scavengers',
      'Cheats',
    ]);
    const keys = catalog.options.map((o) => o.key);
    expect(keys).toEqual(
      expect.arrayContaining([
        'startmetal',
        'startenergy',
        'maxunits',
        'multiplier_resourceincome',
        'multiplier_buildpower',
        'deathmode',
        'experimentalextraunits',
        'experimentallegionfaction',
        'raptor_difficulty',
        'scav_difficulty',
        'norushtimer',
        'coop',
        'tweakdefs',
        'tweakunits',
      ]),
    );
    expect(catalog.luaAIs.map((a) => a.shortName)).toEqual(
      expect.arrayContaining(['RaptorsAI', 'ScavengersAI', 'SimpleAI']),
    );
    expect(catalog.skirmishAIs.find((a) => a.shortName === 'BARb')?.profiles).toHaveLength(4);
  });

  it.skipIf(!HAS_REAL_BAR_DATA)(
    'parses real BAR SDP ModOptions.lua (>100 options, all 10 sections, tweakdefs1..29) and LuaAI.lua read-only',
    () => {
      const svc = new ModOptionsCatalogService({
        barDataDir: REAL_BAR_DATA_DIR,
        assetCacheDir: makeTempDir('isolated-cache-'),
      });
      const { engineVersion, gameType } = svc.resolveDefaultGameAndEngine();
      expect(engineVersion).toMatch(/^\d{4}\.\d{2}\.\d{2}/);
      expect(gameType).toContain('Beyond All Reason');

      const catalog = svc.getCatalog();
      expect(catalog.source).toBe('sdp');
      expect(catalog.sections).toHaveLength(10);
      expect(catalog.options.length).toBeGreaterThan(100);

      const byKey = new Map(catalog.options.map((o) => [o.key, o]));
      expect(byKey.get('startmetal')).toBeDefined();
      expect(byKey.get('raptor_difficulty')?.items?.length).toBeGreaterThan(3);
      expect(byKey.get('deathmode')?.items?.some((i) => (i.lock?.length ?? 0) > 0)).toBe(true);
      expect(byKey.get('deathmode')?.items?.some((i) => (i.unlock?.length ?? 0) > 0)).toBe(true);
      for (let i = 1; i <= 29; i += 1) {
        expect(byKey.get(`tweakdefs${i}`)).toMatchObject({
          section: 'options_extra',
          type: 'string',
          hidden: true,
        });
        expect(byKey.get(`tweakunits${i}`)).toMatchObject({
          section: 'options_extra',
          type: 'string',
          hidden: true,
        });
      }

      expect(catalog.luaAIs.map((a) => a.shortName)).toEqual(
        expect.arrayContaining(['SimpleAI', 'ScavengersAI', 'RaptorsAI']),
      );
      const barb = catalog.skirmishAIs.find((a) => a.shortName === 'BARb');
      expect(barb?.profiles?.map((p) => p.key)).toEqual([
        'easy',
        'medium',
        'hard',
        'hard_aggressive',
      ]);
    },
  );
});

describe('MapCatalogService', () => {
  it('fetches lobby + teiserver maps, normalizes startboxesSet polys/rects, merges encoded startboxes, and appends local-only maps', async () => {
    const barDir = makeTempDir('bar-maps-');
    const cacheDir = makeTempDir('cache-maps-');
    fs.mkdirSync(path.join(barDir, 'maps'), { recursive: true });
    fs.writeFileSync(path.join(barDir, 'maps', 'supreme_isthmus_v2.1.sd7'), 'stub');
    fs.writeFileSync(path.join(barDir, 'maps', 'my_custom_local_map.sdz'), 'stub');

    const lobbyPayload = [
      {
        springName: 'Supreme Isthmus v2.1',
        displayName: 'Supreme Isthmus',
        filename: 'supreme_isthmus_v2.1.sd7',
        author: 'Beherith',
        description: 'Classic map',
        certified: true,
        mapWidth: 24,
        mapHeight: 24,
        playerCountMin: 2,
        playerCountMax: 16,
        mapLists: ['8v8'],
        images: { preview: 'https://example.invalid/isthmus.webp' },
        startboxesSet: [
          {
            maxPlayersPerStartbox: 8,
            startboxes: [
              { poly: [{ x: 0, y: 120 }, { x: 80, y: 200 }] },
              {
                poly: [
                  { x: 120, y: 0 },
                  { x: 200, y: 0 },
                  { x: 200, y: 80 },
                  { x: 120, y: 80 },
                ],
              },
            ],
          },
        ],
      },
    ];

    const teiserverPayload = {
      maps: [
        {
          springName: 'Supreme Isthmus v2.1',
          modoptions: {
            mapmetadata_startboxes_set: 'eJyrVjJSsqpWSg==',
          },
        },
      ],
    };

    let fetchCount = 0;
    const fetchImpl: typeof fetch = async (input) => {
      fetchCount += 1;
      const url = typeof input === 'string' ? input : input.toString();
      if (url === DEFAULT_LOBBY_MAPS_URL) {
        return new Response(JSON.stringify(lobbyPayload), { status: 200 });
      }
      if (url === DEFAULT_TEISERVER_MAPS_URL) {
        return new Response(JSON.stringify(teiserverPayload), { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    };

    let nowMs = 1_000;
    const svc = new MapCatalogService({
      fetchImpl,
      barDataDir: barDir,
      assetCacheDir: cacheDir,
      now: () => nowMs,
    });

    const first = await svc.getMaps();
    expect(first.source).toBe('remote');
    expect(first.maps).toHaveLength(2);

    const isthmus = first.maps[0];
    expect(isthmus.teiserverStartboxesEncoded).toBe('eJyrVjJSsqpWSg==');
    expect(isthmus.startboxesSets[0].startboxes[0].rect).toEqual({
      left: 0,
      top: 0.6,
      right: 0.4,
      bottom: 1,
    });
    expect(isthmus.startboxesSets[0].startboxes[1].rect).toEqual({
      left: 0.6,
      top: 0,
      right: 1,
      bottom: 0.4,
    });

    const localOnly = first.maps[1];
    expect(localOnly.isLocalOnly).toBe(true);
    expect(localOnly.fileName).toBe('my_custom_local_map.sdz');

    // Cached hit
    await svc.getMaps();
    expect(fetchCount).toBe(2);

    // findMap works by exact and case-insensitive springName/displayName/fileName
    expect((await svc.findMap('supreme isthmus'))?.springName).toBe('Supreme Isthmus v2.1');
    expect((await svc.findMap('my_custom_local_map.sdz'))?.isLocalOnly).toBe(true);
    expect(await svc.findMap('Does Not Exist')).toBeNull();
  });

  it('still succeeds with remote lobby maps if teiserver fetch fails, and falls back offline if lobby fetch fails', async () => {
    const emptyDir = makeTempDir('offline-maps-');
    const partialSvc = new MapCatalogService({
      barDataDir: emptyDir,
      assetCacheDir: emptyDir,
      fetchImpl: async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === DEFAULT_LOBBY_MAPS_URL) {
          return new Response(
            JSON.stringify([{ springName: 'AcidicQuarry 5.17', displayName: 'Acidic Quarry' }]),
            { status: 200 },
          );
        }
        throw new Error('teiserver down');
      },
    });
    const partialRes = await partialSvc.getMaps();
    expect(partialRes.source).toBe('remote');
    expect(partialRes.maps).toHaveLength(1);
    expect(partialRes.maps[0].teiserverStartboxesEncoded).toBeUndefined();

    const offlineSvc = new MapCatalogService({
      barDataDir: emptyDir,
      assetCacheDir: emptyDir,
      fetchImpl: async () => {
        throw new Error('network unreachable');
      },
    });
    const offlineRes = await offlineSvc.getMaps();
    expect(offlineRes.source).toBe('local');
    expect(offlineRes.maps.some((m) => m.springName === 'Supreme Isthmus v2.1')).toBe(true);
    expect(offlineRes.maps.some((m) => m.springName === 'All That Glitters v2.2.3')).toBe(true);
  });
});

describe('PresetStore', () => {
  it('lists built-ins, protects them from deletion/overwrite, and persists user presets atomically', () => {
    const dir = makeTempDir('presets-');
    const filePath = path.join(dir, 'nested', 'presets.json');
    const store = new PresetStore(filePath);

    const initial = store.list();
    expect(initial.map((p) => p.id)).toEqual([
      'builtin-standard',
      'builtin-high-eco',
      'builtin-raptors',
      'builtin-scavengers',
      'builtin-experimental',
    ]);
    expect(initial.every((p) => p.builtIn === true)).toBe(true);

    // Built-ins cannot be deleted
    expect(store.delete('builtin-standard')).toBe(false);
    expect(store.delete('does-not-exist')).toBe(false);

    // Create user preset
    const created = store.save({
      name: '  My Custom Match \n ',
      description: 'Fast build',
      mapName: 'Supreme Isthmus v2.1',
      modOptions: { multiplier_buildpower: '3', startmetal: '1500' },
      startBoxes: [{ left: 0, top: 0, right: 0.4, bottom: 1 }],
      bots: [{ allyTeamId: 1, aiShortName: 'BARb', aiKind: 'skirmish', faction: 'Cortex' }],
    });
    expect(created.builtIn).toBe(false);
    expect(created.name).toBe('My Custom Match');

    // Update existing user preset
    const updated = store.save({
      id: created.id,
      name: 'My Custom Match v2',
      modOptions: { multiplier_buildpower: '4' },
    });
    expect(updated.id).toBe(created.id);

    // Reload from disk in a fresh PresetStore instance
    const reloaded = new PresetStore(filePath);
    const listAfterReload = reloaded.list();
    expect(listAfterReload).toHaveLength(6);
    const loadedCustom = listAfterReload.find((p) => p.id === created.id);
    expect(loadedCustom?.name).toBe('My Custom Match v2');
    expect(loadedCustom?.modOptions).toEqual({ multiplier_buildpower: '4' });

    // Saving with a built-in id creates a new user preset instead of mutating built-in
    const cloned = reloaded.save({
      id: 'builtin-standard',
      name: 'Cloned Standard',
      modOptions: { startmetal: '5000' },
    });
    expect(cloned.id).not.toBe('builtin-standard');

    // Delete user presets
    expect(reloaded.delete(created.id)).toBe(true);
    expect(reloaded.delete(cloned.id)).toBe(true);
    expect(reloaded.list()).toHaveLength(5);
  });

  it('imports Chobby optionsPresets.json format with 0..200 start boxes, base64 tweakdefs, and Bots', () => {
    const dir = makeTempDir('chobby-import-');
    const store = new PresetStore(path.join(dir, 'presets.json'));

    const chobbyRaw: Record<string, unknown> = {
      'Hotstepper Challenge': {
        Map: 'Special Hotstepper 1.0',
        Modoptions: {
          tweakdefs13: 'LS0gQVJDSEFOR0VMIEFaQVpFTCB2NC4y',
          multiplier_resourceincome: '2',
        },
        'Start Boxes': [
          { top: '0', right: '200', left: '0', bottom: '200' },
          { top: 80, right: 120, left: 83, bottom: 117 },
        ],
        Bots: {
          'BARbarianAI(1)': {
            aiLib: 'BARb',
            allyNumber: 1,
            handicap: 10,
            side: 1,
          },
          'Raptors(1)': {
            aiLib: 'RaptorsAI',
            allyNumber: 2,
            handicap: 0,
            side: 0,
          },
        },
      },
      'Empty Bots Array Preset': {
        Map: 'Supreme Isthmus v2.1',
        Modoptions: { startmetal: '2500' },
        Bots: [],
      },
    };

    const imported = store.importChobbyPresets(chobbyRaw);
    expect(imported).toHaveLength(2);

    const hotstepper = imported.find((p) => p.name === 'Hotstepper Challenge');
    expect(hotstepper).toBeDefined();
    expect(hotstepper?.mapName).toBe('Special Hotstepper 1.0');
    expect(hotstepper?.modOptions.tweakdefs13).toBe('LS0gQVJDSEFOR0VMIEFaQVpFTCB2NC4y');
    expect(hotstepper?.startBoxes).toEqual([
      { left: 0, top: 0, right: 1, bottom: 1 },
      { left: 0.415, top: 0.4, right: 0.6, bottom: 0.585 },
    ]);
    expect(hotstepper?.bots).toEqual([
      {
        allyTeamId: 1,
        aiShortName: 'BARb',
        aiKind: 'skirmish',
        faction: 'Cortex',
        handicap: 10,
      },
      {
        allyTeamId: 2,
        aiShortName: 'RaptorsAI',
        aiKind: 'lua',
        faction: 'Armada',
      },
    ]);

    const emptyBots = imported.find((p) => p.name === 'Empty Bots Array Preset');
    expect(emptyBots?.bots).toBeUndefined();
    expect(store.list()).toHaveLength(7);
  });

  it('persists, reloads, and sanitizes tierStart and bots[].startBranch with 3-way null/undefined semantics', () => {
    const dir = makeTempDir('presets-tier-start-');
    const filePath = path.join(dir, 'presets.json');
    const store = new PresetStore(filePath);

    // Built-in presets leave tierStart undefined
    const builtIns = store.list();
    expect(builtIns.every((p) => p.tierStart === undefined && !('tierStart' in p))).toBe(true);

    // 1. Saving tierStart + bot startBranch persists and reloads verbatim
    const savedTier = store.save({
      name: 'T2 Vehicles Test',
      modOptions: { startmetal: '1000' },
      tierStart: { tier: 't2', ecoScale: 1.75 },
      bots: [
        {
          allyTeamId: 1,
          aiShortName: 'BARb',
          aiKind: 'skirmish',
          startBranch: 'vehicles',
        },
      ],
    });
    expect(savedTier.tierStart).toEqual({ tier: 't2', ecoScale: 1.75 });
    expect(savedTier.bots?.[0]?.startBranch).toBe('vehicles');

    // 2. Saving tierStart: null persists tierStart: null (distinct from undefined)
    const savedNull = store.save({
      name: 'Clear Tier Start',
      modOptions: {},
      tierStart: null,
    });
    expect(savedNull.tierStart).toBeNull();
    expect('tierStart' in savedNull).toBe(true);

    // 3. Out-of-range ecoScale clamps to [0.5, 3.0] and rounds to 2 decimals
    const savedClampedHigh = store.save({
      name: 'Clamped High',
      modOptions: {},
      tierStart: { tier: 't4', ecoScale: 5.0 },
    });
    expect(savedClampedHigh.tierStart).toEqual({ tier: 't4', ecoScale: 3.0 });

    const savedClampedLow = store.save({
      name: 'Clamped Low',
      modOptions: {},
      tierStart: { tier: 't3', ecoScale: 0.1 },
    });
    expect(savedClampedLow.tierStart).toEqual({ tier: 't3', ecoScale: 0.5 });

    // Reload from disk and verify persistence
    const reloaded = new PresetStore(filePath);
    const reloadedList = reloaded.list();
    const rTier = reloadedList.find((p) => p.id === savedTier.id);
    expect(rTier?.tierStart).toEqual({ tier: 't2', ecoScale: 1.75 });
    expect(rTier?.bots?.[0]?.startBranch).toBe('vehicles');

    const rNull = reloadedList.find((p) => p.id === savedNull.id);
    expect(rNull?.tierStart).toBeNull();
    expect(rNull ? 'tierStart' in rNull : false).toBe(true);

    const rHigh = reloadedList.find((p) => p.id === savedClampedHigh.id);
    expect(rHigh?.tierStart).toEqual({ tier: 't4', ecoScale: 3.0 });

    const rLow = reloadedList.find((p) => p.id === savedClampedLow.id);
    expect(rLow?.tierStart).toEqual({ tier: 't3', ecoScale: 0.5 });

    // Invalid tier, NaN ecoScale, and invalid startBranch on disk are stripped/ignored cleanly
    const rawOnDisk = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Array<Record<string, unknown>>;
    rawOnDisk.push(
      {
        id: 'corrupt-tier-preset',
        name: 'Corrupt Tier',
        builtIn: false,
        updatedAt: '2026-01-01T00:00:00.000Z',
        modOptions: {},
        tierStart: { tier: 't99', ecoScale: 1.5 },
        bots: [
          {
            allyTeamId: 1,
            aiShortName: 'BARb',
            aiKind: 'skirmish',
            startBranch: 'submarines',
          },
        ],
      },
      {
        id: 'out-of-range-disk-preset',
        name: 'Disk Clamp',
        builtIn: false,
        updatedAt: '2026-01-01T00:00:00.000Z',
        modOptions: {},
        tierStart: { tier: 't2', ecoScale: 99 },
      },
    );
    fs.writeFileSync(filePath, JSON.stringify(rawOnDisk, null, 2), 'utf8');

    const afterRaw = new PresetStore(filePath).list();
    const corrupt = afterRaw.find((p) => p.id === 'corrupt-tier-preset');
    expect(corrupt).toBeDefined();
    expect(corrupt?.tierStart).toBeUndefined();
    expect('tierStart' in corrupt!).toBe(false);
    expect(corrupt?.bots?.[0]?.startBranch).toBeUndefined();
    expect('startBranch' in corrupt!.bots![0]!).toBe(false);

    const diskClamped = afterRaw.find((p) => p.id === 'out-of-range-disk-preset');
    expect(diskClamped?.tierStart).toEqual({ tier: 't2', ecoScale: 3.0 });
  });
});

describe('MapStatsStore', () => {
  it('records map plays atomically, persists across reload, handles corrupt files, and normalizes keys case-insensitively', () => {
    const dir = makeTempDir('map-stats-');
    const filePath = path.join(dir, 'nested', 'map-stats.json');

    const store = new MapStatsStore(filePath);
    expect(store.getAll()).toEqual({});
    expect(store.getStat('Supreme Isthmus v2.1')).toBeNull();

    const t1 = new Date('2026-12-01T10:00:00.000Z');
    const t2 = new Date('2026-12-02T12:30:00.000Z');

    const first = store.recordPlay('Supreme Isthmus v2.1', t1);
    expect(first).toEqual({
      mapName: 'Supreme Isthmus v2.1',
      playCount: 1,
      lastPlayedAt: t1.toISOString(),
    });

    const second = store.recordPlay('  supreme isthmus v2.1  ', t2);
    expect(second).toEqual({
      mapName: 'supreme isthmus v2.1',
      playCount: 2,
      lastPlayedAt: t2.toISOString(),
    });

    store.recordPlay('All That Glitters v2.2', t1);

    // Case-insensitive lookup
    expect(store.getStat('SUPREME ISTHMUS V2.1')).toMatchObject({
      playCount: 2,
      lastPlayedAt: t2.toISOString(),
    });

    // Persisted across reload
    const reloaded = new MapStatsStore(filePath);
    expect(reloaded.getStat('supreme isthmus v2.1')).toMatchObject({
      playCount: 2,
      lastPlayedAt: t2.toISOString(),
    });
    expect(reloaded.getStat('All That Glitters v2.2')?.playCount).toBe(1);
    expect(Object.keys(reloaded.getAll())).toHaveLength(2);

    // Corrupt JSON handled gracefully
    const corruptPath = path.join(dir, 'corrupt.json');
    fs.writeFileSync(corruptPath, '{not valid json', 'utf8');
    const corruptStore = new MapStatsStore(corruptPath);
    expect(corruptStore.getAll()).toEqual({});
  });
});

describe('BAR lava map configs', () => {
  it('parses literal tables with arithmetic, defaults and explicit zero growth', () => {
    expect(trimBarMapVersion('All That Glitters v2.2.3')).toBe('All That Glitters');
    expect(trimBarMapVersion('Forge')).toBe('Forge');
    expect(parseLuaLavaConfig('local conf = {level=100, damage=130, tideRhythm={{90,7.5,5*60},{215,3,5}}} return conf'))
      .toEqual({ source: 'sdp', initialLevel: 100, initialGrow: 7.5, damagePerSecond: 130,
        tideRhythm: [{ targetLevel: 90, speed: 7.5, dwellSeconds: 300 },
          { targetLevel: 215, speed: 3, dwellSeconds: 5 }] });
    expect(parseLuaLavaConfig('return {grow=0}')).toMatchObject({ initialGrow: 0, initialLevel: 1, damagePerSecond: 100 });
    expect(parseLuaLavaConfig('invalid')).toBeNull();
  });

  it('prefers exact map versions before trying unversioned paths', () => {
    const root = buildSyntheticSdpEnv({ gameType: 'Beyond All Reason test-99999-abc1234',
      md5: '0123456789abcdef0123456789abcdef', files: {
        'common/configs/lavamaps/Hotstepper 5.lua': 'return {level=100}',
        'common/configs/lavamaps/hotstepper.lua': 'return {level=80}',
        'common/configs/lavamaps/acidicquarry.lua': 'return {level=42}',
      } });
    const svc = new ModOptionsCatalogService({ barDataDir: root, assetCacheDir: root });
    expect(svc.getMapDefaultLavaConfig('Hotstepper 5')?.initialLevel).toBe(100);
    expect(svc.getMapDefaultLavaConfig('AcidicQuarry 5.17')?.initialLevel).toBe(42);
    expect(svc.getMapDefaultLavaConfig('Forge')).toBeNull();
    expect(Object.fromEntries(svc.getCatalog().options.map(o => [o.key, o.def]))).toMatchObject({
      map_waterlevel: 0, map_waterislava: false, map_lavatiderhythm: 'default', map_lavatidemode: 'lavastartlow',
      map_lavahighlevel: 0, map_lavahighdwell: 60, map_lavalowlevel: 0, map_lavalowdwell: 300,
      map_tweaklava: '', disablemapdamage: false,
    });
  });
});
