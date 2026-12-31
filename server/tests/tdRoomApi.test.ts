import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';

import {
  type BarMapCatalogEntry,
  type LaunchPayload,
  type RoomState,
  type ServerWsMessage,
  PIER_MAP, SKYFAIR_OPTIONS, SKYFAIR_UNITS,
  TD_BUILTIN_CREEPS,
  TD_BUILTIN_TOWERS,
  TD_DEFAULT_MOD_OPTIONS,
  TD_MAP_FILE_NAME,
  TD_MAP_NAME,
  TD_MODE_PACK_ID,
} from '@within-reason/shared';

import {
  MapCatalogService,
  ModOptionsCatalogService,
  PresetStore,
} from '../src/catalog/index.js';
import {
  createServerApp,
  type MatchController,
  type MatchControllerContext,
  type ServerApp,
} from '../src/index.js';
import { MutatorService } from '../src/mutators/index.js';
import { generateCustomStartScript } from '../src/orchestrator/scriptGenerator.js';
import { RoomError, RoomManager } from '../src/rooms/roomManager.js';
import { buildTdTweakDefs } from '../src/rooms/tdTweakDefs.js';

const HOST_SECRET = 'td-test-host-secret';

function isLuacInstalled(): boolean {
  try {
    execFileSync('luac', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

interface WsHelper {
  ws: WebSocket;
  messages: ServerWsMessage[];
  waitForMessage: (
    predicate: (m: ServerWsMessage) => boolean,
    timeoutMs?: number,
  ) => Promise<ServerWsMessage>;
  waitNextMessage: (
    predicate: (m: ServerWsMessage) => boolean,
    timeoutMs?: number,
  ) => Promise<ServerWsMessage>;
}

async function connectWs(url: string): Promise<WsHelper> {
  const ws = new WebSocket(url);
  const messages: ServerWsMessage[] = [];
  const listeners: Array<(m: ServerWsMessage) => void> = [];

  ws.on('message', (raw) => {
    const parsed = JSON.parse(raw.toString('utf8')) as ServerWsMessage;
    messages.push(parsed);
    for (const fn of [...listeners]) {
      fn(parsed);
    }
  });

  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', (err) => reject(err));
  });

  const waitForMessage = (
    predicate: (m: ServerWsMessage) => boolean,
    timeoutMs = 3000,
  ): Promise<ServerWsMessage> => {
    const existing = messages.find(predicate);
    if (existing) {
      return Promise.resolve(existing);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = listeners.indexOf(onMsg);
        if (idx !== -1) listeners.splice(idx, 1);
        reject(new Error('Timed out waiting for WS message'));
      }, timeoutMs);
      const onMsg = (m: ServerWsMessage) => {
        if (predicate(m)) {
          clearTimeout(timer);
          const idx = listeners.indexOf(onMsg);
          if (idx !== -1) listeners.splice(idx, 1);
          resolve(m);
        }
      };
      listeners.push(onMsg);
    });
  };

  const waitNextMessage = (
    predicate: (m: ServerWsMessage) => boolean,
    timeoutMs = 3000,
  ): Promise<ServerWsMessage> => {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = listeners.indexOf(onMsg);
        if (idx !== -1) listeners.splice(idx, 1);
        reject(new Error('Timed out waiting for next WS message'));
      }, timeoutMs);
      const onMsg = (m: ServerWsMessage) => {
        if (predicate(m)) {
          clearTimeout(timer);
          const idx = listeners.indexOf(onMsg);
          if (idx !== -1) listeners.splice(idx, 1);
          resolve(m);
        }
      };
      listeners.push(onMsg);
    });
  };

  return { ws, messages, waitForMessage, waitNextMessage };
}

describe('Tower Defense (TD) Server Mode, Co-op Launch Plan & tweakdefs9', () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  async function startTdTestApp(opts?: {
    mutatorService?: MutatorService;
    matchController?: MatchController;
  }) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-td-test-'));
    cleanups.push(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    const sampleMaps: BarMapCatalogEntry[] = [
      {
        springName: TD_MAP_NAME,
        displayName: 'Full Metal Plate',
        fileName: TD_MAP_FILE_NAME,
        author: 'BAR',
        description: 'Flat metal arena',
        certified: true,
        width: 12,
        height: 12,
        playerCountMin: 1,
        playerCountMax: 8,
        mapLists: [],
        previewUrl: null,
        startboxesSets: [],
      },
    ];

    const mapCatalogService = new MapCatalogService({
      barDataDir: tmpDir,
      assetCacheDir: tmpDir,
      fetchImpl: async () =>
        new Response(JSON.stringify(sampleMaps), { status: 200 }),
    });
    const modOptionsCatalogService = new ModOptionsCatalogService({
      barDataDir: tmpDir,
      assetCacheDir: tmpDir,
    });
    const presetStore = new PresetStore(path.join(tmpDir, 'presets.json'));

    const appObj: ServerApp = createServerApp({
      hostSecret: HOST_SECRET,
      barDataDir: tmpDir,
      assetCacheDir: tmpDir,
      mapCatalogService,
      modOptionsCatalogService,
      presetStore,
      ...(opts?.mutatorService ? { mutatorService: opts.mutatorService } : {}),
      authRateLimiterOptions: { failDelayMs: 0 },
      matchController: opts?.matchController ?? {
        async startMatch() {},
        async stopMatch() {},
      },
    });
    cleanups.push(() => appObj.close());

    await new Promise<void>((resolve) => {
      appObj.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = appObj.server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const wsBaseUrl = `ws://127.0.0.1:${addr.port}`;
    return { ...appObj, baseUrl, wsBaseUrl, tmpDir };
  }

  it('composes Skyfair and distributes the pinned map only to current room members', async () => {
    const { baseUrl, roomManager } = await startTdTestApp();
    const res = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-host-secret': HOST_SECRET },
      body: JSON.stringify({ mode: 'custom', gameMode: 'td', passcode: 'pier', modOptions: SKYFAIR_OPTIONS }),
    });
    expect(res.status).toBe(201);
    const { roomId, hostToken, state } = await res.json() as { roomId: string; hostToken: string; state: RoomState };
    expect(state.customLobby!.enabledCustomUnits!.sort()).toEqual([...SKYFAIR_UNITS].sort());
    roomManager.beginMatchAttempt(roomId, 8452, 'test-td-skyfair');
    roomManager.updateMatchStatus(roomId, 'WAITING_FOR_CLIENTS');
    const launch = `${baseUrl}/api/rooms/${roomId}/launch?token=${encodeURIComponent(hostToken)}`;
    expect((await fetch(launch, { headers: { 'x-within-reason-launcher-version': '0.3.0' } })).status).toBe(426);
    const payload = await (await fetch(launch)).json() as LaunchPayload;
    expect(payload.managedMap).toMatchObject(PIER_MAP);
    const url = baseUrl + payload.managedMap!.downloadUrl;
    expect((await fetch(url)).status).toBe(401);
    const data = await (await fetch(url + '?token=' + encodeURIComponent(hostToken))).arrayBuffer();
    expect(crypto.createHash('sha256').update(Buffer.from(data)).digest('hex')).toBe(PIER_MAP.sha256);
  });

  it('auto-includes split descendants for partial Skyfair custom selections on room create and WS update_custom_config', async () => {
    const { baseUrl, wsBaseUrl } = await startTdTestApp();
    const res = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-host-secret': HOST_SECRET },
      body: JSON.stringify({
        mode: 'custom',
        gameMode: 'td',
        passcode: 'partial-whale',
        enabledCustomUnits: ['zzz_skyfair_grandwhale'],
        modOptions: { td_creep_pack: 'all' },
      }),
    });
    expect(res.status).toBe(201);
    const { roomId, hostToken, state } = (await res.json()) as {
      roomId: string;
      hostToken: string;
      state: RoomState;
    };
    expect(state.customLobby!.enabledCustomUnits!.sort()).toEqual([
      'zzz_skyfair_clamp',
      'zzz_skyfair_grandwhale',
      'zzz_skyfair_pip',
    ]);

    const ws = await connectWs(
      `${wsBaseUrl}/ws?room=${encodeURIComponent(roomId)}&token=${encodeURIComponent(hostToken)}`,
    );
    cleanups.push(() => {
      ws.ws.close();
    });
    await ws.waitForMessage((m) => m.type === 'room_state');

    const updatedPromise = ws.waitNextMessage((m) => m.type === 'room_state');
    ws.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: ['zzz_skyfair_carousel'],
      }),
    );
    const updated = (await updatedPromise) as {
      type: 'room_state';
      state: RoomState;
    };
    expect(updated.state.customLobby!.enabledCustomUnits!.sort()).toEqual([
      'zzz_skyfair_carousel',
      'zzz_skyfair_pip',
      'zzz_skyfair_twinpod',
    ]);
  });

  it('generates valid Lua tweakdefs9 cloning all built-in TD towers and creeps safely', () => {
    const lua = buildTdTweakDefs();
    expect(lua).toContain('copyTable');
    expect(lua).toContain('UnitDefs[');

    for (const tower of TD_BUILTIN_TOWERS) {
      expect(lua).toContain(tower.id);
      expect(lua).toContain(tower.sourceUnitDef);
    }
    for (const creep of TD_BUILTIN_CREEPS) {
      expect(lua).toContain(creep.id);
      expect(lua).toContain(creep.sourceUnitDef);
    }

    expect(lua).toContain('energypershot = 0');
    expect(lua).not.toContain('wd.energycost');
    expect(lua).toContain('ud.energycost = 0');
    expect(lua).toContain('energyuse = 0');
    expect(lua).toContain('energyupkeep = 0');
    expect(lua).toContain('buildtime = 1');
    expect(lua).toContain('maxslope = 36');
    expect(lua).toContain('reclaimable = false');
    expect(lua).toContain('canselfd = false');
    expect(lua).toContain('td_role = "tower"');
    expect(lua).toContain('radardistance = 650');
    expect(lua).toContain('td_detector_radius = "650"');
    expect(lua).toContain('damagemodifier = 1');
    expect(lua).toContain('1600');

    expect(lua).not.toContain('ud.weapons = {}');
    expect(lua).not.toContain('ud.weapondefs = {}');
    expect(lua).toContain('w.onlytargetcategory = "NOTARGET"');
    expect(lua).toContain('w.badtargetcategory = "ALL"');
    expect(lua).toContain('wd.damage = { default = 0 }');
    expect(lua).toContain('ud.nochasecategory = "ALL"');
    expect(lua).toContain('string.find(lowKey, "footstep", 1, true)');
    expect(lua).toContain('ud.customparams.armordef = "vtol"');
    expect(lua).toContain('wd.damage.default = wd.damage.vtol');
    expect(lua).toContain('"zzz_td_crp_dragon"');
    expect(lua).toContain('isAir = true');
    expect(lua).toContain('"zzz_td_twr_vipe", { name = "Scorpion", description = "Precision heavy laser battery built to crack armored tanks.", category = "heavy", cost = 680, dmgMult = 1.9, reloadMult = 0.65, isPopup = true }');
    expect(lua).toContain('"zzz_td_twr_anni", { name = "Pulsar", description = "Long-range tachyon accelerator delivering devastating single-target bursts.", category = "heavy", cost = 1550, dmgMult = 1.4, reloadMult = 0.45 }');
    expect(lua).toContain('"zzz_td_twr_doom", { name = "Bulwark", description = "Tri-beam doomsday fortress shredding bosses and heavy columns.", category = "heavy", cost = 2200, dmgMult = 1.95, reloadMult = 0.52, minWeaponRange = 800 }');
    expect(lua).toContain('"zzz_td_twr_flak", { name = "Arbalest Flak", description = "Rapid-fire AoE flak cannon shredding clustered air squadrons.", category = "anti_air", cost = 480, dmgMult = 1.3, reloadMult = 1 }');
    expect(lua).toContain('"zzz_td_twr_cir", { name = "Chainsaw", description = "High-rate-of-fire AA missile battery for fast air intercept.", category = "anti_air", cost = 340, dmgMult = 0.96, reloadMult = 1 }');
    expect(lua).toContain('"zzz_td_twr_mercury", { name = "Mercury AA", description = "Long-range heavy SAM launcher tuned to 1600 elmo arena coverage.", category = "anti_air", cost = 950, rangeOverride = 1600, dmgMult = 2, reloadMult = 0.62 }');
    expect(lua).toContain('corpse = ""');
    expect(lua).toContain('explodeas = "small_unitex"');
    expect(lua).toContain('selfdestructas = "small_unitex"');
    expect(lua).toContain('turninplace = true');
    expect(lua).toContain('td_role = "creep"');
    expect(lua).toContain('mincloakdistance = 0');
    expect(lua).toContain('stealth = true');
    expect(lua).toContain('initcloaked = true');

    if (isLuacInstalled()) {
      expect(() =>
        execFileSync('luac', ['-p', '-'], {
          input: lua,
          stdio: ['pipe', 'ignore', 'pipe'],
          encoding: 'utf8',
        }),
      ).not.toThrow();
    }
  });

  it('creates TD room via REST with locked map/startbox/options, enforces TD_LOCKED rejections, and scopes custom-units?mode=td', async () => {
    const tmpMutRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-td-mut-'));
    cleanups.push(() => {
      fs.rmSync(tmpMutRoot, { recursive: true, force: true });
    });

    const modeDir = path.join(tmpMutRoot, TD_MODE_PACK_ID);
    const modeGadgetDir = path.join(modeDir, 'luarules', 'gadgets');
    fs.mkdirSync(modeGadgetDir, { recursive: true });
    fs.writeFileSync(
      path.join(modeDir, 'pack.json'),
      JSON.stringify({
        id: TD_MODE_PACK_ID,
        name: 'Tower Defense',
        shortName: 'TD',
        version: '0.1.0',
        mutator: 'TowerDefense',
        description: 'TD mode pack for testing',
        kind: 'mode',
        units: [],
      }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(modeGadgetDir, 'td_test.lua'),
      '-- td gadget stub\n',
      'utf8',
    );

    const extraDir = path.join(tmpMutRoot, 'td-extra-pack');
    fs.mkdirSync(path.join(extraDir, 'units'), { recursive: true });
    fs.writeFileSync(
      path.join(extraDir, 'pack.json'),
      JSON.stringify({
        id: 'td-extra-pack',
        name: 'TD Extra Units',
        shortName: 'TDX',
        version: '0.1.0',
        mutator: 'TdExtra',
        description: 'Test TD and standard units',
        kind: 'units',
        units: [
          {
            id: 'zzz_td_extra_tower',
            name: 'TD Extra Tower',
            kind: 'building',
            description: 'Custom TD tower',
            modes: ['td'],
            td: {
              role: 'tower',
              category: 'heavy',
              cost: 500,
              counters: ['armored'],
            },
            files: ['units/zzz_td_extra_tower.lua'],
          },
          {
            id: 'zzz_std_only_tank',
            name: 'Standard Only Tank',
            kind: 'unit',
            description: 'Standard mode only unit',
            modes: ['standard'],
            files: ['units/zzz_std_only_tank.lua'],
          },
        ],
      }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(extraDir, 'units', 'zzz_td_extra_tower.lua'),
      'return { zzz_td_extra_tower = { name = "TD Extra Tower", metalcost = 500 } }\n',
      'utf8',
    );
    fs.writeFileSync(
      path.join(extraDir, 'units', 'zzz_std_only_tank.lua'),
      'return { zzz_std_only_tank = { name = "Standard Only Tank" } }\n',
      'utf8',
    );

    const mutatorService = new MutatorService({
      mutatorsDirs: [tmpMutRoot],
      cacheDir: path.join(tmpMutRoot, 'cache'),
    });

    const startedContexts: MatchControllerContext[] = [];
    const { baseUrl, wsBaseUrl, roomManager } = await startTdTestApp({
      mutatorService,
      matchController: {
        async startMatch(ctx) {
          startedContexts.push(ctx);
          ctx.emitStatus('WAITING_FOR_CLIENTS', 'Ready');
        },
        async stopMatch() {},
      },
    });

    // GET /api/catalog/custom-units?mode=td returns HTTP 200 and only td-scoped units
    const tdUnitsRes = await fetch(`${baseUrl}/api/catalog/custom-units?mode=td`, {
      headers: { 'x-host-secret': HOST_SECRET },
    });
    expect(tdUnitsRes.status).toBe(200);
    const tdUnitsBody = (await tdUnitsRes.json()) as {
      units: Array<{ id: string }>;
    };
    expect(tdUnitsBody.units.map((u) => u.id)).toEqual(['zzz_td_extra_tower']);

    // Reject TD creation with Tier Start
    const badTierStartRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        gameMode: 'td',
        passcode: 'td-pass',
        tierStart: { tier: 't2', ecoScale: 1.0 },
      }),
    });
    expect(badTierStartRes.status).toBe(400);
    expect(((await badTierStartRes.json()) as { error: string }).error).toBe(
      'TD_LOCKED',
    );

    // Reject TD creation with non-TD unit
    const badUnitRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        gameMode: 'td',
        passcode: 'td-pass',
        enabledCustomUnits: ['zzz_std_only_tank'],
      }),
    });
    expect(badUnitRes.status).toBe(400);

    // Create TD room via POST /api/rooms
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        gameMode: 'td',
        passcode: 'td-pass',
        hostName: 'DefenderOne',
        mapName: 'Wrong Map Ignored',
        isFfa: true,
        startPosType: 2,
        modOptions: {
          td_difficulty: 'hard',
          deathmode: 'com',
          td_mode: '0',
          globallos: '0',
        },
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
      memberId: string;
      state: RoomState;
    };

    const lobby = created.state.customLobby!;
    expect(lobby.gameMode).toBe('td');
    expect(lobby.title).toBe('Tower Defense (Co-op)');
    expect(lobby.mapName).toBe(TD_MAP_NAME);
    expect(lobby.mapFileName).toBe(TD_MAP_FILE_NAME);
    expect(lobby.startPosType).toBe(0);
    expect(lobby.isFfa).toBe(false);
    expect(lobby.allyTeams).toEqual([
      {
        allyTeamId: 0,
        name: 'Defenders (Co-op)',
        startBox: { left: 0.2, top: 0.2, right: 0.8, bottom: 0.8 },
      },
    ]);
    expect(lobby.modOptions).toEqual({
      ...TD_DEFAULT_MOD_OPTIONS,
      td_difficulty: 'hard',
      deathmode: 'neverend',
      td_mode: '1',
      globallos: '1',
    });
    expect(lobby.mutators).toHaveLength(1);
    expect(lobby.mutators![0].id).toBe(TD_MODE_PACK_ID);

    // Download mode .sdz and verify SHA-256
    const dlRes = await fetch(
      `${baseUrl}${lobby.mutators![0].downloadUrl}?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(dlRes.status).toBe(200);
    const sdzBuf = Buffer.from(await dlRes.arrayBuffer());
    expect(crypto.createHash('sha256').update(sdzBuf).digest('hex')).toBe(
      lobby.mutators![0].sha256,
    );

    // /launch payload includes tower-defense mutator while match is active
    roomManager.beginMatchAttempt(created.roomId, 8452, 'test-td-launch');
    roomManager.updateMatchStatus(created.roomId, 'WAITING_FOR_CLIENTS');
    const launchRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/launch?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(launchRes.status).toBe(200);
    const launchBody = (await launchRes.json()) as LaunchPayload;
    expect(launchBody.mutators?.[0]?.id).toBe(TD_MODE_PACK_ID);
    expect(launchBody.mapName).toBe(TD_MAP_NAME);
    roomManager.updateMatchStatus(created.roomId, 'IDLE');
    roomManager.clearMatchAttempt(created.roomId, 'test-td-launch');

    // WS TD_LOCKED checks
    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${encodeURIComponent(created.roomId)}&token=${encodeURIComponent(created.hostToken)}`,
    );
    cleanups.push(() => hostWs.ws.close());
    await hostWs.waitForMessage((m) => m.type === 'room_state');

    const errMap = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'TD_LOCKED',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        mapName: 'Supreme Isthmus v2.1',
      }),
    );
    await errMap;

    const errFfa = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'TD_LOCKED',
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'update_custom_config', isFfa: true }),
    );
    await errFfa;

    const errTier = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'TD_LOCKED',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        tierStart: { tier: 't2', ecoScale: 1.0 },
      }),
    );
    await errTier;

    const errTeamCount = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'TD_LOCKED',
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'set_ally_team_count', count: 2 }),
    );
    await errTeamCount;

    const errAddAi = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'TD_LOCKED',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'add_ai_slot',
        allyTeamId: 0,
        aiShortName: 'BARb',
      }),
    );
    await errAddAi;

    const errMoveTeam = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'TD_LOCKED',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'move_to_team',
        allyTeamId: 1,
      }),
    );
    await errMoveTeam;

    // set_mod_options with replaceAll keeps deathmode=neverend, td_mode=1, globallos=1
    const modOptsRes = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.modOptions.td_layout === 'spiral',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'set_mod_options',
        replaceAll: true,
        updates: {
          td_layout: 'spiral',
          deathmode: null,
          td_mode: '0',
          globallos: '0',
        },
      }),
    );
    const modOptsMsg = await modOptsRes;
    if (modOptsMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(modOptsMsg.state.customLobby?.modOptions).toEqual({
      td_layout: 'spiral',
      td_variant: 'coop',
      td_sabotage: '0',
      td_director: 'off',
      deathmode: 'neverend',
      td_mode: '1',
      globallos: '1',
    });

    // Enable extra TD custom unit -> composes tower-defense-plus-<hash>
    const plusUpdated = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        Boolean(
          m.state.customLobby?.mutators?.[0]?.id.startsWith(
            `${TD_MODE_PACK_ID}-plus-`,
          ),
        ),
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: ['zzz_td_extra_tower'],
      }),
    );
    const plusMsg = await plusUpdated;
    if (plusMsg.type !== 'room_state') throw new Error('expected room_state');
    const plusSpec = plusMsg.state.customLobby!.mutators![0];
    const plusDl = await fetch(
      `${baseUrl}${plusSpec.downloadUrl}?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(plusDl.status).toBe(200);

    // Join second co-op human player & start match
    const joinRes = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        passcode: 'td-pass',
        displayName: 'DefenderTwo',
      }),
    });
    expect(joinRes.status).toBe(200);

    const startRes = hostWs.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    hostWs.ws.send(JSON.stringify({ type: 'start_match' }));
    await startRes;

    expect(startedContexts).toHaveLength(1);
    expect(startedContexts[0].customMutatorArchives).toHaveLength(1);
    expect(startedContexts[0].customMutatorArchives![0].fileName).toBe(
      plusSpec.fileName,
    );
    const si = startedContexts[0].customScriptInput!;
    expect(si.players.filter((p) => !p.spectator)).toHaveLength(2);
    expect(si.players.every((p) => p.teamId === 0)).toBe(true);
    expect(si.teams).toHaveLength(2);
    expect(si.ais).toHaveLength(1);
    expect(si.ais[0].name).toBe('TD_Creeps');
  });

  function createVersusLobby(rm: RoomManager, options: Record<string, string> = {}) {
    return rm.createCustomRoom({
      passcode: '',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: TD_MAP_NAME,
      gameMode: 'td',
      hostName: 'Alice',
      modOptions: { td_variant: 'versus', ...options },
    });
  }

  it('creates and starts a Versus room through REST and WebSocket', async () => {
    const starts: MatchControllerContext[] = [];
    const { baseUrl, wsBaseUrl, roomManager } = await startTdTestApp({
      matchController: {
        async startMatch(context) { starts.push(context); },
        async stopMatch() {},
      },
    });
    const response = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-host-secret': HOST_SECRET },
      body: JSON.stringify({
        mode: 'custom', gameMode: 'td', passcode: '',
        modOptions: { td_variant: 'versus', td_sabotage: '1', td_tower_evolutions: '0' },
      }),
    });
    expect(response.status).toBe(201);
    const { roomId, hostToken, state } = await response.json() as {
      roomId: string; hostToken: string; state: RoomState;
    };
    expect(state.customLobby).toMatchObject({ mapName: TD_MAP_NAME, mapFileName: TD_MAP_FILE_NAME });
    const second = roomManager.joinRoom(roomId, '', 'Second defender');
    const defender = await connectWs(`${wsBaseUrl}/ws?room=${encodeURIComponent(roomId)}&token=${encodeURIComponent(second.joinToken)}`);
    cleanups.push(() => defender.ws.close());
    await defender.waitForMessage((message) => message.type === 'room_state');
    const connection = await connectWs(`${wsBaseUrl}/ws?room=${encodeURIComponent(roomId)}&token=${encodeURIComponent(hostToken)}`);
    cleanups.push(() => connection.ws.close());
    await connection.waitForMessage((message) => message.type === 'room_state');
    const started = connection.waitNextMessage((message) => message.type === 'match_status' && message.status === 'WAITING_FOR_CLIENTS');
    connection.ws.send(JSON.stringify({ type: 'start_match' }));
    await started;
    expect(starts).toHaveLength(1);
    expect(starts[0].customScriptInput?.modOptions).toMatchObject({
      td_variant: 'versus', td_sabotage: '1', td_prep_seconds: '8', td_team_lanes: '0:1,1:2',
      td_tower_evolutions: '0',
    });
    expect(starts[0].customMutatorArchives).toHaveLength(1);
  });

  it.each(Array.from({ length: 15 }, (_, i) => i + 2))('launches %i Versus defenders in stable seat order with an interleaved spectator', (count) => {
    const rm = new RoomManager();
    cleanups.push(() => rm.dispose());
    const { roomId, state } = createVersusLobby(rm, { td_team_lanes: '1:4' });
    rm.setMemberConnected(roomId, state.members[0].memberId, true);
    expect(state.customLobby!.modOptions).not.toHaveProperty('td_team_lanes');
    rm.joinRoom(roomId, '', 'Spectator', { asSpectator: true });
    for (let i = 1; i < count; i += 1) {
      const joined = rm.joinRoom(roomId, '', `Defender ${i}`);
      rm.setMemberConnected(roomId, joined.memberId, true);
      rm.setMemberConnected(roomId, joined.memberId, false);
      rm.setMemberConnected(roomId, joined.memberId, true);
      expect(joined.joinedAsSpectator).toBe(false);
    }
    const plan = rm.buildCustomLaunchPlan(roomId);
    const input = plan.customScriptInput;
    const defenders = input.players.filter((player) => !player.spectator);
    expect(defenders.map((player) => player.playerNum)).toEqual([0, ...Array.from({ length: count - 1 }, (_, i) => i + 2)]);
    expect(defenders.map((player) => player.teamId)).toEqual(Array.from({ length: count }, (_, i) => i));
    expect(input.teams.map((team) => team.allyTeamId)).toEqual([...Array(count).fill(0), 1]);
    expect(input.ais).toEqual([expect.objectContaining({ name: 'TD_Creeps', shortName: 'NullAI', teamId: count })]);
    expect(input.modOptions).toMatchObject({
      deathmode: 'neverend',
      td_layout: 'versus',
      td_wave_preset: 'endless',
      td_prep_mode: 'timed',
      td_creep_team: String(count),
      maxunits: '5000',
      td_sabotage: '0',
      td_tower_evolutions: '1',
      td_team_lanes: Array.from({ length: count }, (_, i) => `${i}:${i + 1}`).join(','),
    });
    expect(generateCustomStartScript({ hostPort: plan.hostPort, ...input })).toContain(
      `td_team_lanes=${input.modOptions.td_team_lanes};`,
    );
    expect(rm.listRooms()[0].tdVariant).toBe('versus');
  });

  it('enforces Versus options, capacity and host-only sabotage across lobby edits and launch', () => {
    const rm = new RoomManager();
    cleanups.push(() => rm.dispose());
    const { roomId, memberId } = createVersusLobby(rm);
    expect(() => rm.buildCustomLaunchPlan(roomId)).toThrow('requires 2–16 active players');
    expect(() => rm.setModOptions(roomId, memberId, { td_prep_mode: 'manual' })).toThrow(RoomError);
    expect(() => rm.setModOptions(roomId, memberId, { td_tower_evolutions: '2' })).toThrow('Tower evolutions');
    expect(() => rm.setModOptions(roomId, memberId, { td_wave_preset: 'quick_15' })).toThrow(RoomError);
    expect(() => rm.setModOptions(roomId, memberId, { td_layout: 'whaletail_pier' })).toThrow(RoomError);
    expect(() => rm.updateCustomConfig(roomId, memberId, { mapName: PIER_MAP.name })).toThrow(RoomError);
    expect(() => rm.updateSlotSettings(roomId, memberId, { handicap: 10 })).toThrow(RoomError);
    expect(() => rm.addAiSlot(roomId, memberId, { allyTeamId: 0, aiShortName: 'BARb' })).toThrow(RoomError);

    const editor = rm.joinRoom(roomId, '', 'Editor');
    rm.grantEditAccess(roomId, memberId, editor.memberId);
    expect(() => rm.setModOptions(roomId, editor.memberId, { td_sabotage: '1' })).toThrow('Only the host');
    rm.setModOptions(roomId, memberId, { td_sabotage: '1', td_team_lanes: '0:4,1:3' });
    expect(() => rm.setModOptions(roomId, editor.memberId, { td_variant: 'coop' })).toThrow('Only the host');
    const third = rm.joinRoom(roomId, '', 'Third');
    const fourth = rm.joinRoom(roomId, '', 'Fourth');
    for (const id of [memberId, editor.memberId, third.memberId, fourth.memberId]) {
      rm.setMemberConnected(roomId, id, true);
    }
    rm.setMemberConnected(roomId, third.memberId, false);
    expect(() => rm.buildCustomLaunchPlan(roomId)).toThrow('must be connected');
    rm.setMemberConnected(roomId, third.memberId, true);
    for (let i = 5; i <= 16; i++) {
      const defender = rm.joinRoom(roomId, '', `Defender ${i}`);
      rm.setMemberConnected(roomId, defender.memberId, true);
    }
    const overflow = rm.joinRoom(roomId, '', 'Overflow');
    expect(overflow.joinedAsSpectator).toBe(true);
    expect(() => rm.moveToTeam(roomId, overflow.memberId, 0)).toThrow('All 16 Versus lanes are occupied');
    expect(rm.buildCustomLaunchPlan(roomId).customScriptInput.modOptions).toMatchObject({
      td_team_lanes: Array.from({ length: 16 }, (_, i) => `${i}:${i + 1}`).join(','), td_sabotage: '1',
    });
    rm.updateMatchStatus(roomId, 'WAITING_FOR_CLIENTS');
    expect(() => rm.setModOptions(roomId, memberId, { td_sabotage: '0' })).toThrow(RoomError);
    expect(() => rm.moveToTeam(roomId, overflow.memberId, 0)).toThrow(RoomError);
    rm.leaveRoom(roomId, overflow.memberId);
    rm.kickMember(roomId, memberId, editor.memberId);
    const late = rm.joinRoom(roomId, '', 'Late viewer');
    expect(late.joinedAsSpectator).toBe(true);
    expect(late.liveSpectatorAuth?.playerNum).toBe(17);
    expect(late.state.members.find((member) => member.memberId === fourth.memberId)?.claimedPlayerNum).toBe(3);
  });

  it('limits director opt-in to the host and removes it on Versus launch', () => {
    const rm = new RoomManager();
    cleanups.push(() => rm.dispose());
    const {roomId,memberId} = createVersusLobby(rm, {td_variant:'coop'});
    const editor = rm.joinRoom(roomId, '', 'Editor');
    rm.grantEditAccess(roomId,memberId,editor.memberId);
    expect(() => rm.setModOptions(roomId,editor.memberId,{td_director:'adaptive'})).toThrow('Only the host');
    rm.setModOptions(roomId,memberId,{td_director:'adaptive'});
    expect(rm.buildCustomLaunchPlan(roomId).customScriptInput.modOptions.td_director).toBe('adaptive');
    rm.setModOptions(roomId,memberId,{td_variant:'versus'});
    expect(rm.getRoomState(roomId).customLobby?.modOptions.td_director).toBe('off');
  });

  it('leaves a 17-player Co-op lobby intact when a Versus switch is rejected', () => {
    const rm = new RoomManager();
    cleanups.push(() => rm.dispose());
    const { roomId, memberId } = createVersusLobby(rm, { td_variant: 'coop', td_sabotage: '1' });
    for (let i = 1; i < 17; i += 1) rm.joinRoom(roomId, '', `Defender ${i}`);
    const before = rm.getRoomState(roomId);
    expect(() => rm.setModOptions(roomId, memberId, { td_variant: 'versus' })).toThrow('requires 2–16 active players');
    expect(rm.getRoomState(roomId)).toEqual(before);
    const launch = rm.buildCustomLaunchPlan(roomId).customScriptInput;
    expect(launch.modOptions.td_sabotage).toBe('0');
    expect(launch.modOptions).not.toHaveProperty('td_team_lanes');
    expect(launch.players.every((player) => player.teamId === 0)).toBe(true);
  });

  it('shares teamId=0 across co-op humans, injects NullAI TD_Creeps on teamId=1, and handles spectator-only fallback worker', () => {
    const rm = new RoomManager();
    const created = rm.createCustomRoom({
      passcode: 'coop-td',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: 'ignored',
      gameMode: 'td',
      hostName: 'Alice',
    });

    const p2 = rm.joinRoom(created.roomId, 'coop-td', 'Bob');
    expect(p2.joinedAsSpectator).toBe(false);

    // initialBots rejected in TD mode
    expect(() =>
      rm.createCustomRoom({
        passcode: 'bot-td',
        engineVersion: '2026.09.03',
        gameType: 'Beyond All Reason test-1',
        mapName: 'ignored',
        gameMode: 'td',
        initialBots: [{ allyTeamId: 0, aiShortName: 'BARb' }],
      }),
    ).toThrowError(RoomError);

    const plan = rm.buildCustomLaunchPlan(created.roomId);
    expect(plan.customWorkers).toHaveLength(0);
    expect(plan.customHumanPlayerNums).toEqual([0, 1]);

    const si = plan.customScriptInput;
    expect(si.players).toHaveLength(2);
    expect(si.players[0]).toMatchObject({
      playerNum: 0,
      spectator: false,
      teamId: 0,
    });
    expect(si.players[1]).toMatchObject({
      playerNum: 1,
      spectator: false,
      teamId: 0,
    });

    expect(si.allyTeams).toHaveLength(2);
    expect(si.allyTeams[0].allyTeamId).toBe(0);
    expect(si.allyTeams[1].allyTeamId).toBe(1);

    expect(si.teams).toEqual([
      expect.objectContaining({
        teamId: 0,
        allyTeamId: 0,
        teamLeader: 0,
      }),
      expect.objectContaining({
        teamId: 1,
        allyTeamId: 1,
        teamLeader: 0,
        side: 'Cortex',
      }),
    ]);

    expect(si.ais).toEqual([
      {
        aiIndex: 0,
        name: 'TD_Creeps',
        shortName: 'NullAI',
        hostPlayerNum: 0,
        teamId: 1,
      },
    ]);

    expect(si.modOptions.td_player_team).toBe('0');
    expect(si.modOptions.td_creep_team).toBe('1');
    expect(si.modOptions.deathmode).toBe('neverend');
    expect(si.modOptions.td_mode).toBe('1');
    expect(si.modOptions.globallos).toBe('1');
    expect(typeof si.modOptions.tweakdefs9).toBe('string');
    expect(si.modOptions.tweakdefs9.length).toBeGreaterThan(100);
    const decodedLua = Buffer.from(si.modOptions.tweakdefs9, 'base64').toString(
      'utf8',
    );
    expect(decodedLua).toBe(buildTdTweakDefs());

    const scriptTxt = generateCustomStartScript({
      hostPort: plan.hostPort,
      ...si,
    });
    expect(scriptTxt).toContain('NumTeams=2;');
    expect(scriptTxt).toContain('NumAllyTeams=2;');
    expect(scriptTxt).toContain('td_player_team=0;');
    expect(scriptTxt).toContain('td_creep_team=1;');

    // Does not overwrite custom tweakdefs9 if explicitly set
    const customRm = new RoomManager();
    const customTd = customRm.createCustomRoom({
      passcode: 'custom-tweak',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: 'ignored',
      gameMode: 'td',
      modOptions: { tweakdefs9: 'Y3VzdG9t' },
    });
    const customPlan = customRm.buildCustomLaunchPlan(customTd.roomId);
    expect(customPlan.customScriptInput.modOptions.tweakdefs9).toBe('Y3VzdG9t');

    // Spectator-only headless fallback: spawns worker + NullAI on team 0 + NullAI on team 1
    const headlessRm = new RoomManager();
    const headless = headlessRm.createCustomRoom({
      passcode: 'headless-td',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: 'ignored',
      gameMode: 'td',
    });
    headlessRm.claimSpectator(headless.roomId, headless.memberId);
    const headlessPlan = headlessRm.buildCustomLaunchPlan(headless.roomId);
    expect(headlessPlan.customWorkers).toHaveLength(1);
    const workerPnum = headlessPlan.customWorkers[0].playerNum;
    expect(headlessPlan.customScriptInput.teams).toHaveLength(2);
    expect(headlessPlan.customScriptInput.teams[0]).toMatchObject({
      teamId: 0,
      allyTeamId: 0,
      teamLeader: workerPnum,
    });
    expect(headlessPlan.customScriptInput.teams[1]).toMatchObject({
      teamId: 1,
      allyTeamId: 1,
      teamLeader: workerPnum,
      side: 'Cortex',
    });
    expect(headlessPlan.customScriptInput.ais).toHaveLength(2);
    expect(headlessPlan.customScriptInput.ais[0]).toMatchObject({
      shortName: 'NullAI',
      hostPlayerNum: workerPnum,
      teamId: 0,
    });
    expect(headlessPlan.customScriptInput.ais[1]).toMatchObject({
      name: 'TD_Creeps',
      shortName: 'NullAI',
      hostPlayerNum: workerPnum,
      teamId: 1,
    });
    expect(() =>
      generateCustomStartScript({
        hostPort: headlessPlan.hostPort,
        ...headlessPlan.customScriptInput,
      }),
    ).not.toThrow();
  });
});
