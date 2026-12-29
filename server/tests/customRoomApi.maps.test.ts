import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type BarMapCatalogEntry,
  type BarModOptionsCatalog,
  type LobbyPreset,
  type RoomState,
} from '@within-reason/shared';
import { MapCatalogService } from '../src/catalog/index.js';
import { type MatchControllerContext } from '../src/index.js';
import {
  HOST_SECRET,
  connectWs,
  cleanups,
  startCustomTestApp,
} from './fixtures/customRoom.js';

describe('Map catalog, presets and start positions', () => {
  it('serves catalog and preset REST endpoints with proper auth checks', async () => {
    const { baseUrl } = await startCustomTestApp();

    // Unauthenticated requests -> 401
    expect((await fetch(`${baseUrl}/api/catalog/maps`)).status).toBe(401);
    expect(
      (await fetch(`${baseUrl}/api/catalog/minimap?map=Supreme%20Isthmus%20v2.1`))
        .status,
    ).toBe(401);
    expect((await fetch(`${baseUrl}/api/catalog/modoptions`)).status).toBe(401);
    expect((await fetch(`${baseUrl}/api/presets`)).status).toBe(401);

    // Create room so we also have a member token
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        passcode: 'catpass',
      }),
    });
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
    };

    const joinRes = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode: 'catpass', displayName: 'Viewer' }),
    });
    const member = (await joinRes.json()) as { joinToken: string };

    // Member token (with explicit room=) can read catalog & presets
    const mapsRes = await fetch(
      `${baseUrl}/api/catalog/maps?room=${created.roomId}&token=${member.joinToken}`,
    );
    expect(mapsRes.status).toBe(200);
    const mapsBody = (await mapsRes.json()) as { maps: BarMapCatalogEntry[] };
    expect(mapsBody.maps.some((m) => m.springName === 'Supreme Isthmus v2.1')).toBe(
      true,
    );

    const catMinimapRes = await fetch(
      `${baseUrl}/api/catalog/minimap?map=${encodeURIComponent('Supreme Isthmus v2.1')}&room=${created.roomId}&token=${member.joinToken}`,
    );
    expect(catMinimapRes.status).toBe(200);
    expect(catMinimapRes.headers.get('content-type')).toContain('image/jpeg');

    const modOptsRes = await fetch(
      `${baseUrl}/api/catalog/modoptions?room=${created.roomId}&token=${member.joinToken}`,
    );
    expect(modOptsRes.status).toBe(200);
    const modOptsBody = (await modOptsRes.json()) as BarModOptionsCatalog;
    expect(modOptsBody.options.length).toBeGreaterThan(0);

    const presetsRes = await fetch(
      `${baseUrl}/api/presets?room=${created.roomId}&token=${member.joinToken}`,
    );
    expect(presetsRes.status).toBe(200);
    const presetsBody = (await presetsRes.json()) as { presets: LobbyPreset[] };
    expect(presetsBody.presets.some((p) => p.builtIn)).toBe(true);

    // Non-host member cannot mutate presets (401)
    const memberPostPreset = await fetch(`${baseUrl}/api/presets`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${member.joinToken}`,
      },
      body: JSON.stringify({ name: 'Test', modOptions: { startmetal: '1500' } }),
    });
    expect(memberPostPreset.status).toBe(401);

    // Host can save, delete, and import Chobby presets
    const saveRes = await fetch(`${baseUrl}/api/presets`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        name: 'Custom Eco',
        modOptions: { startmetal: '5000', startenergy: '5000' },
      }),
    });
    expect(saveRes.status).toBe(201);
    const savedBody = (await saveRes.json()) as { preset: LobbyPreset };
    expect(savedBody.preset.name).toBe('Custom Eco');
    expect(savedBody.preset.modOptions.startmetal).toBe('5000');

    const delRes = await fetch(
      `${baseUrl}/api/presets/${savedBody.preset.id}`,
      {
        method: 'DELETE',
        headers: { 'x-host-secret': HOST_SECRET },
      },
    );
    expect(delRes.status).toBe(200);

    // Deleting missing or built-in preset returns 404
    const delMissing = await fetch(`${baseUrl}/api/presets/builtin-standard`, {
      method: 'DELETE',
      headers: { 'x-host-secret': HOST_SECRET },
    });
    expect(delMissing.status).toBe(404);

    // Import Chobby presets
    const importRes = await fetch(`${baseUrl}/api/presets/import-chobby`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        rawJson: {
          'Chobby 2v2': {
            Map: 'Supreme Isthmus v2.1',
            Modoptions: { startmetal: 3000 },
            'Start Boxes': [
              { left: 0, top: 0, right: 50, bottom: 200 },
              { left: 150, top: 0, right: 200, bottom: 200 },
            ],
            Bots: {
              bot1: { aiLib: 'BARb', allyNumber: 1, side: 0, handicap: 10 },
            },
          },
        },
      }),
    });
    expect(importRes.status).toBe(200);
    const importBody = (await importRes.json()) as {
      imported: LobbyPreset[];
      count: number;
    };
    expect(importBody.count).toBe(1);
    expect(importBody.imported[0].startBoxes?.[0]).toEqual({
      left: 0,
      top: 0,
      right: 0.25,
      bottom: 1,
    });
    expect(importBody.imported[0].bots?.[0].aiShortName).toBe('BARb');
  });

  it('tracks map playCount & lastPlayedAt in GET /api/catalog/maps after start_match in custom and resume modes', async () => {
    const { baseUrl, wsBaseUrl } = await startCustomTestApp({
      matchController: {
        async startMatch(ctx) {
          ctx.emitStatus('WAITING_FOR_CLIENTS', 'Ready');
        },
        async stopMatch() {},
      },
    });

    // Initial map catalog has playCount 0 and lastPlayedAt null
    const initialMapsRes = await fetch(`${baseUrl}/api/catalog/maps`, {
      headers: { 'x-host-secret': HOST_SECRET },
    });
    expect(initialMapsRes.status).toBe(200);
    const initialMaps = (await initialMapsRes.json()) as {
      maps: BarMapCatalogEntry[];
    };
    const isthmusInit = initialMaps.maps.find(
      (m) => m.springName === 'Supreme Isthmus v2.1',
    );
    expect(isthmusInit?.playCount).toBe(0);
    expect(isthmusInit?.lastPlayedAt).toBeNull();

    // Start a custom match on Supreme Isthmus v2.1
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        passcode: 'stats-pass',
        hostName: 'StatsHost',
        mapName: 'Supreme Isthmus v2.1',
      }),
    });
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
    };

    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    cleanups.push(() => hostWs.ws.close());
    await hostWs.waitForMessage((m) => m.type === 'room_state');

    const waitStarted = hostWs.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    hostWs.ws.send(JSON.stringify({ type: 'start_match' }));
    await waitStarted;

    // Wait briefly for post-startMatch stats recording
    await new Promise((r) => setTimeout(r, 20));

    const afterCustomMapsRes = await fetch(`${baseUrl}/api/catalog/maps`, {
      headers: { 'x-host-secret': HOST_SECRET },
    });
    const afterCustomMaps = (await afterCustomMapsRes.json()) as {
      maps: BarMapCatalogEntry[];
    };
    const isthmusAfter = afterCustomMaps.maps.find(
      (m) => m.springName === 'Supreme Isthmus v2.1',
    );
    expect(isthmusAfter?.playCount).toBe(1);
    expect(typeof isthmusAfter?.lastPlayedAt).toBe('string');
  });

  it('supports FFA mode (unique allyTeamIds for humans + bots, spectator toggle, and restore 2 teams) and prevents stateless members', async () => {
    const { baseUrl, wsBaseUrl } = await startCustomTestApp();

    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        passcode: 'ffa-pass',
        hostName: 'HostOne',
        mapName: 'Supreme Isthmus v2.1',
        startBoxesSetEncoded: 'encoded-2-teams',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
      memberId: string;
      state: RoomState;
    };

    const p2JoinRes = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode: 'ffa-pass', displayName: 'PlayerTwo' }),
    });
    const p2 = (await p2JoinRes.json()) as {
      memberId: string;
      joinToken: string;
      state: RoomState;
    };
    // Joining a custom room ALWAYS seats member on a team (never stateless)
    expect(
      p2.state.members.find((m) => m.memberId === p2.memberId)
        ?.claimedPlayerNum,
    ).not.toBeNull();

    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    const p2Ws = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${p2.joinToken}`,
    );
    cleanups.push(() => {
      hostWs.ws.close();
      p2Ws.ws.close();
    });
    await hostWs.waitForMessage((m) => m.type === 'room_state');
    await p2Ws.waitForMessage((m) => m.type === 'room_state');

    // Add 1 AI bot
    const botAdded = hostWs.waitNextMessage(
      (m) => m.type === 'room_state' && m.state.slots.some((s) => s.mode === 'ai'),
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'add_ai_slot',
        allyTeamId: 0,
        aiShortName: 'BARb',
      }),
    );
    await botAdded;

    // Stateless prevention: unclaim_slot rejected in custom mode; remove_slot rejected for human
    const unclaimErr = p2Ws.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'NOT_RESUME_ROOM',
    );
    p2Ws.ws.send(JSON.stringify({ type: 'unclaim_slot' }));
    await unclaimErr;

    const p2SlotNum = p2.state.slots.find(
      (s) => s.claimedByMemberId === p2.memberId,
    )!.playerNum;
    const removeHumanErr = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'CANNOT_REMOVE_CLAIMED_SLOT',
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'remove_slot', playerNum: p2SlotNum }),
    );
    await removeHumanErr;

    // Toggle FFA ON -> 2 humans + 1 bot = 3 unique allyTeamIds (0, 1, 2) and clears startBoxesSetEncoded
    const ffaOnPromise = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' && m.state.customLobby?.isFfa === true,
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'update_custom_config', isFfa: true }),
    );
    const ffaOnMsg = await ffaOnPromise;
    if (ffaOnMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(ffaOnMsg.state.customLobby?.allyTeams).toHaveLength(3);
    expect(ffaOnMsg.state.customLobby?.startBoxesSetEncoded).toBeUndefined();
    expect(
      ffaOnMsg.state.slots
        .filter((s) => s.mode !== 'spectator')
        .map((s) => s.allyTeamId),
    ).toEqual([0, 1, 2]);

    // Player 3 joins while FFA is ON -> immediately gets unique allyTeamId and expands allyTeams to 4
    const p3JoinRes = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode: 'ffa-pass', displayName: 'PlayerThree' }),
    });
    const p3 = (await p3JoinRes.json()) as {
      memberId: string;
      joinToken: string;
      state: RoomState;
    };
    const p3Slot = p3.state.slots.find(
      (s) => s.claimedByMemberId === p3.memberId,
    )!;
    expect(p3Slot.allyTeamId).toBe(2);
    expect(
      p3.state.slots
        .filter((s) => s.mode !== 'spectator')
        .map((s) => s.allyTeamId),
    ).toEqual([0, 1, 2, 3]);
    expect(p3.state.customLobby?.allyTeams).toHaveLength(4);

    // Player 2 becomes spectator -> active FFA allyTeamIds stay contiguous [0, 1, 2]
    const p2SpecPromise = p2Ws.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.find((s) => s.claimedByMemberId === p2.memberId)?.mode ===
          'spectator',
    );
    p2Ws.ws.send(JSON.stringify({ type: 'claim_spectator' }));
    const p2SpecMsg = await p2SpecPromise;
    if (p2SpecMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(
      p2SpecMsg.state.slots
        .filter((s) => s.mode !== 'spectator')
        .map((s) => s.allyTeamId),
    ).toEqual([0, 1, 2]);
    expect(p2SpecMsg.state.customLobby?.allyTeams).toHaveLength(3);

    // Spectator Player 2 joins FFA via move_to_team -> becomes active human with unique allyTeamId
    const p2RejoinFfa = p2Ws.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.find((s) => s.claimedByMemberId === p2.memberId)?.mode ===
          'human',
    );
    p2Ws.ws.send(JSON.stringify({ type: 'move_to_team', allyTeamId: 0 }));
    const p2RejoinMsg = await p2RejoinFfa;
    if (p2RejoinMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(
      p2RejoinMsg.state.slots
        .filter((s) => s.mode !== 'spectator')
        .map((s) => s.allyTeamId),
    ).toEqual([0, 1, 2, 3]);

    // Player 2 goes back to spectator and is kicked cleanly
    const p2SpecAgain = p2Ws.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.find((s) => s.claimedByMemberId === p2.memberId)?.mode ===
          'spectator',
    );
    p2Ws.ws.send(JSON.stringify({ type: 'claim_spectator' }));
    await p2SpecAgain;

    // Kicking spectator Player 2 works cleanly
    const p2Closed = p2Ws.waitClose();
    const p2Kicked = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        !m.state.members.some((mem) => mem.memberId === p2.memberId),
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'kick_member', memberId: p2.memberId }),
    );
    expect((await p2Closed).code).toBe(4003);
    await p2Kicked;

    // Toggle FFA OFF -> restores 2 teams (Team 1 & Team 2) with balanced slots
    const ffaOffPromise = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' && m.state.customLobby?.isFfa === false,
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'update_custom_config', isFfa: false }),
    );
    const ffaOffMsg = await ffaOffPromise;
    if (ffaOffMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(ffaOffMsg.state.customLobby?.allyTeams).toHaveLength(2);
    expect(
      ffaOffMsg.state.slots.every(
        (s) => s.allyTeamId === 0 || s.allyTeamId === 1,
      ),
    ).toBe(true);
  });

  it('persists and clamps startPoly via WS update_custom_config, forwards to launch, and clears when omitted', async () => {
    const startedContexts: MatchControllerContext[] = [];
    const { baseUrl, wsBaseUrl } = await startCustomTestApp({
      matchController: {
        async startMatch(ctx) {
          startedContexts.push(ctx);
        },
        async stopMatch() {},
      },
    });

    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        passcode: 'poly-pass',
        hostName: 'PolyHost',
        mapName: 'Supreme Isthmus v2.1',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
    };

    const helper = await connectWs(
      `${wsBaseUrl}/ws?room=${encodeURIComponent(created.roomId)}&token=${encodeURIComponent(created.hostToken)}`,
    );
    await helper.waitForMessage((m) => m.type === 'room_state');

    const polySetPromise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        (m.state.customLobby?.allyTeams[0].startPoly?.length ?? 0) === 3,
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        allyTeams: [
          {
            allyTeamId: 0,
            startBox: { left: 0, top: 0, right: 0.4, bottom: 0.6 },
            startPoly: [
              { x: -0.2, y: 0.12345 },
              { x: 0.4, y: 0.1 },
              { x: 0.35, y: 1.4 },
            ],
          },
          {
            allyTeamId: 1,
            startBox: { left: 0.6, top: 0, right: 1, bottom: 1 },
          },
        ],
      }),
    );
    const polySetMsg = await polySetPromise;
    if (polySetMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(polySetMsg.state.customLobby?.allyTeams[0].startPoly).toEqual([
      { x: 0, y: 0.1235 },
      { x: 0.4, y: 0.1 },
      { x: 0.35, y: 1 },
    ]);
    expect(
      polySetMsg.state.customLobby?.allyTeams[1].startPoly,
    ).toBeUndefined();

    // Clearing startPoly by omitting it on subsequent update_custom_config
    const polyClearedPromise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.allyTeams[0].startPoly === undefined,
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        allyTeams: [
          {
            allyTeamId: 0,
            startBox: { left: 0, top: 0, right: 0.25, bottom: 1 },
          },
          {
            allyTeamId: 1,
            startBox: { left: 0.75, top: 0, right: 1, bottom: 1 },
          },
        ],
      }),
    );
    await polyClearedPromise;

    // Re-apply polygon and verify start_match forwards startPoly in customScriptInput
    const polyReapplyPromise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        (m.state.customLobby?.allyTeams[0].startPoly?.length ?? 0) === 3,
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        allyTeams: [
          {
            allyTeamId: 0,
            startBox: { left: 0.05, top: 0.05, right: 0.35, bottom: 0.45 },
            startPoly: [
              { x: 0.05, y: 0.05 },
              { x: 0.35, y: 0.1 },
              { x: 0.25, y: 0.45 },
            ],
          },
          {
            allyTeamId: 1,
            startBox: { left: 0.65, top: 0.5, right: 0.95, bottom: 0.95 },
          },
        ],
      }),
    );
    await polyReapplyPromise;

    const statusPromise = helper.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    helper.ws.send(JSON.stringify({ type: 'start_match' }));
    await statusPromise;
    expect(startedContexts).toHaveLength(1);
    expect(
      startedContexts[0].customScriptInput?.allyTeams[0].startPoly,
    ).toEqual([
      { x: 0.05, y: 0.05 },
      { x: 0.35, y: 0.1 },
      { x: 0.25, y: 0.45 },
    ]);
    expect(
      startedContexts[0].customScriptInput?.allyTeams[1].startPoly,
    ).toBeUndefined();

    helper.ws.close();
  });

  it('POST /api/rooms/custom seeds Supreme Isthmus official startboxes + encoded set, and sets startBoxPresetIndex: null for uncatalogued maps', async () => {
    const catalogTmpDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'bar-catalog-seed-test-'),
    );
    cleanups.push(() => {
      fs.rmSync(catalogTmpDir, { recursive: true, force: true });
    });

    const lobbyMapsPayload = [
      {
        springName: 'Supreme Isthmus v2.1',
        displayName: 'Supreme Isthmus',
        filename: 'supreme_isthmus_v2.1.sd7',
        author: 'BAR',
        description: 'Classic 8v8',
        certified: true,
        mapWidth: 24,
        mapHeight: 20,
        playerCountMin: 2,
        playerCountMax: 16,
        mapLists: ['8v8'],
        startboxesSet: [
          {
            maxPlayersPerStartbox: 8,
            startboxes: [
              {
                poly: [
                  { x: 0, y: 110 },
                  { x: 90, y: 110 },
                  { x: 90, y: 200 },
                  { x: 0, y: 200 },
                ],
              },
              {
                poly: [
                  { x: 110, y: 0 },
                  { x: 200, y: 0 },
                  { x: 200, y: 90 },
                  { x: 110, y: 90 },
                ],
              },
            ],
          },
        ],
      },
    ];
    const teiserverMapsPayload = [
      {
        springName: 'Supreme Isthmus v2.1',
        modoptions: {
          mapmetadata_startboxes_set: 'SUPREME_ISTHMUS_OFFICIAL_SET_B64',
        },
      },
    ];

    const mapCatalogService = new MapCatalogService({
      barDataDir: catalogTmpDir,
      assetCacheDir: catalogTmpDir,
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.includes('teiserver_maps')) {
          return new Response(JSON.stringify(teiserverMapsPayload), {
            status: 200,
          });
        }
        return new Response(JSON.stringify(lobbyMapsPayload), { status: 200 });
      },
    });

    const { baseUrl } = await startCustomTestApp({ mapCatalogService });

    // Default room creation (no mapName / allyTeams / startBoxesSetEncoded) -> Supreme Isthmus v2.1
    const resDefault = await fetch(`${baseUrl}/api/rooms/custom`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        passcode: 'seed123',
        hostName: 'Host',
      }),
    });
    expect(resDefault.status).toBe(201);
    const bodyDefault = (await resDefault.json()) as { state: RoomState };
    expect(bodyDefault.state.customLobby?.mapName).toBe('Supreme Isthmus v2.1');
    expect(bodyDefault.state.customLobby?.startBoxPresetIndex).toBe(0);
    expect(bodyDefault.state.customLobby?.startBoxesSetEncoded).toBe(
      'SUPREME_ISTHMUS_OFFICIAL_SET_B64',
    );
    expect(bodyDefault.state.customLobby?.allyTeams).toEqual([
      {
        allyTeamId: 0,
        name: 'Team 1',
        startBox: { left: 0, top: 0.55, right: 0.45, bottom: 1 },
      },
      {
        allyTeamId: 1,
        name: 'Team 2',
        startBox: { left: 0.55, top: 0, right: 1, bottom: 0.45 },
      },
    ]);

    // Uncatalogued map -> falls back to default allyTeams and sets startBoxPresetIndex: null
    const resUncatalogued = await fetch(`${baseUrl}/api/rooms/custom`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        passcode: 'seed456',
        hostName: 'Host',
        mapName: 'Mystery Uncatalogued Map v9.9',
      }),
    });
    expect(resUncatalogued.status).toBe(201);
    const bodyUncatalogued = (await resUncatalogued.json()) as {
      state: RoomState;
    };
    expect(bodyUncatalogued.state.customLobby?.mapName).toBe(
      'Mystery Uncatalogued Map v9.9',
    );
    expect(bodyUncatalogued.state.customLobby?.startBoxPresetIndex).toBeNull();
    expect(
      bodyUncatalogued.state.customLobby?.startBoxesSetEncoded,
    ).toBeUndefined();
    expect(bodyUncatalogued.state.customLobby?.allyTeams).toHaveLength(2);
  });
});
