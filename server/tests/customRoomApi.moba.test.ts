import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { type LaunchPayload, type RoomState } from '@within-reason/shared';
import { type MatchControllerContext } from '../src/index.js';
import { MutatorService } from '../src/mutators/index.js';
import { generateCustomStartScript } from '../src/orchestrator/scriptGenerator.js';
import {
  MOBA_DEFAULT_MOD_OPTIONS,
  MOBA_MAP_FILE_NAME,
  MOBA_MAP_NAME,
  MOBA_MODE_PACK_ID,
  RoomManager,
} from '../src/rooms/roomManager.js';
import {
  HOST_SECRET,
  connectWs,
  cleanups,
  startCustomTestApp,
} from './fixtures/customRoom.js';

describe('MOBA lobbies and start scripts', () => {
  it('creates MOBA room via POST /api/rooms/custom with locked map/teams/options, mounts moba-rift mode pack, enforces 5v5/lane rules, and injects NullAI lane teams', async () => {
    const tmpMutRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-moba-mut-'));
    cleanups.push(() => {
      fs.rmSync(tmpMutRoot, { recursive: true, force: true });
    });
    const modeDir = path.join(tmpMutRoot, MOBA_MODE_PACK_ID);
    const modeGadgetDir = path.join(modeDir, 'luarules', 'gadgets');
    fs.mkdirSync(modeGadgetDir, { recursive: true });
    fs.writeFileSync(
      path.join(modeDir, 'pack.json'),
      JSON.stringify({
        id: MOBA_MODE_PACK_ID,
        name: 'Summoners Rift MOBA',
        shortName: 'MOBA',
        version: '0.1.0',
        mutator: 'MobaRift',
        description: 'MOBA mode pack for testing',
        kind: 'mode',
        units: [],
      }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(modeGadgetDir, 'moba_test.lua'),
      '-- moba gadget stub\n',
      'utf8',
    );

    const extraDir = path.join(tmpMutRoot, 'extra-pack');
    fs.mkdirSync(path.join(extraDir, 'units'), { recursive: true });
    fs.writeFileSync(
      path.join(extraDir, 'pack.json'),
      JSON.stringify({
        id: 'extra-pack',
        name: 'Extra Units',
        shortName: 'EXT',
        version: '0.1.0',
        mutator: 'Extra',
        description: 'Extra unit pack',
        kind: 'units',
        units: [
          {
            id: 'zzz_moba_extra_unit',
            name: 'MOBA Extra Unit',
            kind: 'unit',
            description: 'Test extra unit',
            modes: ['standard', 'moba'],
            files: ['units/zzz_moba_extra_unit.lua'],
          },
        ],
      }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(extraDir, 'units', 'zzz_moba_extra_unit.lua'),
      'return { zzz_moba_extra_unit = { name = "MOBA Extra Unit" } }\n',
      'utf8',
    );

    const mutatorService = new MutatorService({
      mutatorsDirs: [tmpMutRoot],
      cacheDir: path.join(tmpMutRoot, 'cache'),
    });

    const startedContexts: MatchControllerContext[] = [];
    const { baseUrl, wsBaseUrl, roomManager } = await startCustomTestApp({
      mutatorService,
      matchController: {
        async startMatch(ctx) {
          startedContexts.push(ctx);
          ctx.emitStatus('WAITING_FOR_CLIENTS', 'Ready');
        },
        async stopMatch() {},
      },
    });

    // Reject invalid gameMode
    const badModeRes = await fetch(`${baseUrl}/api/rooms/custom`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        passcode: 'moba-pass',
        gameMode: 'invalid-mode',
      }),
    });
    expect(badModeRes.status).toBe(400);

    // Reject POST /api/rooms with MOBA bots exceeding 5 per side (host + 5 blue bots = 6)
    const tooManyBotsRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        gameMode: 'moba',
        passcode: 'moba-pass',
        bots: [
          { allyTeamId: 0, aiShortName: 'BARb', lane: 'top' },
          { allyTeamId: 0, aiShortName: 'BARb', lane: 'jungle' },
          { allyTeamId: 0, aiShortName: 'BARb', lane: 'mid' },
          { allyTeamId: 0, aiShortName: 'BARb', lane: 'bot' },
          { allyTeamId: 0, aiShortName: 'BARb', lane: 'support' },
        ],
      }),
    });
    expect(tooManyBotsRes.status).toBe(400);
    expect(((await tooManyBotsRes.json()) as { error: string }).error).toBe(
      'TEAM_FULL',
    );

    // Create MOBA room via POST /api/rooms with initial bots (4 blue + 5 red -> 5v5 with host)
    const seededRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        gameMode: 'moba',
        passcode: 'moba-pass',
        hostName: 'SeedHost',
        bots: [
          { allyTeamId: 0, aiShortName: 'BARb', lane: 'top' },
          { allyTeamId: 0, aiShortName: 'BARb', lane: 'jungle' },
          { allyTeamId: 0, aiShortName: 'BARb', lane: 'bot' },
          { allyTeamId: 0, aiShortName: 'BARb', lane: 'support' },
          { allyTeamId: 1, aiShortName: 'BARb', lane: 'top' },
          { allyTeamId: 1, aiShortName: 'BARb', lane: 'jungle' },
          { allyTeamId: 1, aiShortName: 'BARb', lane: 'mid' },
          { allyTeamId: 1, aiShortName: 'BARb', lane: 'bot' },
          { allyTeamId: 1, aiShortName: 'BARb', lane: 'support' },
        ],
      }),
    });
    expect(seededRes.status).toBe(201);
    const seeded = (await seededRes.json()) as { state: RoomState };
    expect(seeded.state.customLobby?.gameMode).toBe('moba');
    expect(seeded.state.slots).toHaveLength(10);
    expect(seeded.state.slots.filter((s) => s.allyTeamId === 0)).toHaveLength(5);
    expect(seeded.state.slots.filter((s) => s.allyTeamId === 1)).toHaveLength(5);
    expect(
      seeded.state.slots
        .filter((s) => s.mode === 'ai' && s.allyTeamId === 0)
        .map((s) => s.lane),
    ).toEqual(['top', 'jungle', 'bot', 'support']);

    // Create MOBA room via POST /api/rooms/custom
    const createRes = await fetch(`${baseUrl}/api/rooms/custom`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        passcode: 'moba-pass',
        hostName: 'MidHost',
        gameMode: 'moba',
        mapName: 'Wrong Map Ignored',
        isFfa: true,
        modOptions: { startmetal: '1200', deathmode: 'com' },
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
    expect(lobby.gameMode).toBe('moba');
    expect(lobby.title).toBe("Summoner's Rift MOBA");
    expect(lobby.mapName).toBe(MOBA_MAP_NAME);
    expect(lobby.mapFileName).toBe(MOBA_MAP_FILE_NAME);
    expect(lobby.isFfa).toBe(false);
    expect(lobby.startPosType).toBe(0);
    expect(lobby.allyTeams).toEqual([
      {
        allyTeamId: 0,
        name: 'Blue Side',
        startBox: { left: 0, top: 0.75, right: 0.25, bottom: 1 },
      },
      {
        allyTeamId: 1,
        name: 'Red Side',
        startBox: { left: 0.75, top: 0, right: 1, bottom: 0.25 },
      },
    ]);
    expect(lobby.modOptions).toEqual({
      ...MOBA_DEFAULT_MOD_OPTIONS,
      startmetal: '1200',
      deathmode: 'neverend',
      moba_mode: '1',
    });
    expect(created.state.slots[0].rgbColor).toEqual([0.18, 0.56, 0.98]);
    expect(lobby.mutators).toHaveLength(1);
    expect(lobby.mutators![0].id).toBe(MOBA_MODE_PACK_ID);

    // Download mode .sdz and verify SHA-256
    const dlRes = await fetch(
      `${baseUrl}${lobby.mutators![0].downloadUrl}?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(dlRes.status).toBe(200);
    const sdzBuf = Buffer.from(await dlRes.arrayBuffer());
    const crypto = await import('node:crypto');
    expect(crypto.createHash('sha256').update(sdzBuf).digest('hex')).toBe(
      lobby.mutators![0].sha256,
    );

    // /launch payload includes moba-rift mutator while match is active
    roomManager.beginMatchAttempt(created.roomId, 8452, 'test-moba-launch');
    roomManager.updateMatchStatus(created.roomId, 'WAITING_FOR_CLIENTS');
    const launchRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/launch?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(launchRes.status).toBe(200);
    const launchBody = (await launchRes.json()) as LaunchPayload;
    expect(launchBody.mutators?.[0]?.id).toBe(MOBA_MODE_PACK_ID);
    expect(launchBody.mapName).toBe(MOBA_MAP_NAME);
    roomManager.updateMatchStatus(created.roomId, 'IDLE');
    roomManager.clearMatchAttempt(created.roomId, 'test-moba-launch');

    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${encodeURIComponent(created.roomId)}&token=${encodeURIComponent(created.hostToken)}`,
    );
    cleanups.push(() => hostWs.ws.close());
    await hostWs.waitForMessage((m) => m.type === 'room_state');

    // Locked checks: mapName, isFfa, allyTeams length !== 2, set_ally_team_count
    const errMap = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'MOBA_LOCKED',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        mapName: 'Supreme Isthmus v2.1',
      }),
    );
    await errMap;

    const errFfa = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'MOBA_LOCKED',
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'update_custom_config', isFfa: true }),
    );
    await errFfa;

    const errTeams = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'MOBA_LOCKED',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        allyTeams: [
          { allyTeamId: 0, startBox: { left: 0, top: 0, right: 0.3, bottom: 1 } },
          { allyTeamId: 1, startBox: { left: 0.35, top: 0, right: 0.65, bottom: 1 } },
          { allyTeamId: 2, startBox: { left: 0.7, top: 0, right: 1, bottom: 1 } },
        ],
      }),
    );
    await errTeams;

    const errTeamCount = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'MOBA_LOCKED',
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'set_ally_team_count', count: 3 }),
    );
    await errTeamCount;

    // set_mod_options with replaceAll keeps deathmode=neverend and moba_mode=1
    const modOptsRes = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.modOptions.moba_wave_interval === '45',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'set_mod_options',
        replaceAll: true,
        updates: {
          moba_wave_interval: '45',
          deathmode: null,
          moba_mode: '0',
        },
      }),
    );
    const modOptsMsg = await modOptsRes;
    if (modOptsMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(modOptsMsg.state.customLobby?.modOptions).toEqual({
      moba_wave_interval: '45',
      deathmode: 'neverend',
      moba_mode: '1',
    });

    // Enable extra custom unit -> composes moba-rift-plus-<hash>, then clear -> stays moba-rift
    const plusUpdated = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        Boolean(
          m.state.customLobby?.mutators?.[0]?.id.startsWith(
            `${MOBA_MODE_PACK_ID}-plus-`,
          ),
        ),
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        title: 'Custom Rift Night',
        enabledCustomUnits: ['zzz_moba_extra_unit'],
        mapOptions: { wind: '10' },
        presetName: 'RiftNight',
      }),
    );
    const plusMsg = await plusUpdated;
    if (plusMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(plusMsg.state.customLobby?.title).toBe('Custom Rift Night');
    expect(plusMsg.state.customLobby?.presetName).toBe('RiftNight');
    expect(plusMsg.state.customLobby?.mapOptions).toEqual({ wind: '10' });
    const plusSpec = plusMsg.state.customLobby!.mutators![0];
    const plusDl = await fetch(
      `${baseUrl}${plusSpec.downloadUrl}?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(plusDl.status).toBe(200);
    const plusBuf = Buffer.from(await plusDl.arrayBuffer());
    expect(crypto.createHash('sha256').update(plusBuf).digest('hex')).toBe(
      plusSpec.sha256,
    );

    // Clearing enabledCustomUnits keeps moba-rift mounted!
    const clearUnits = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.mutators?.[0]?.id === MOBA_MODE_PACK_ID,
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: [],
      }),
    );
    await clearUnits;

    // Set and clear lane role on host slot, reject invalid lane
    const laneSet = hostWs.waitNextMessage(
      (m) => m.type === 'room_state' && m.state.slots[0].lane === 'mid',
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'update_slot_settings', lane: 'mid' }),
    );
    await laneSet;

    const laneCleared = hostWs.waitNextMessage(
      (m) => m.type === 'room_state' && m.state.slots[0].lane === undefined,
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'update_slot_settings', lane: null }),
    );
    await laneCleared;

    const badLane = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'INVALID_MESSAGE',
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'update_slot_settings', lane: 'roam' }),
    );
    await badLane;

    // Fill Blue side to 5 (host + 4 BARb bots with lanes), 5th bot rejected with TEAM_FULL
    for (const lane of ['top', 'jungle', 'bot', 'support'] as const) {
      const waitBot = hostWs.waitNextMessage(
        (m) =>
          m.type === 'room_state' &&
          m.state.slots.some((s) => s.mode === 'ai' && s.lane === lane),
      );
      hostWs.ws.send(
        JSON.stringify({
          type: 'add_ai_slot',
          allyTeamId: 0,
          aiShortName: 'BARb',
          lane,
        }),
      );
      await waitBot;
    }

    const blueFullErr = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'TEAM_FULL',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'add_ai_slot',
        allyTeamId: 0,
        aiShortName: 'BARb',
      }),
    );
    await blueFullErr;

    // Fill Red side to 5 BARb bots
    for (let i = 0; i < 5; i += 1) {
      const expectedCount = i + 1;
      const waitRed = hostWs.waitNextMessage(
        (m) =>
          m.type === 'room_state' &&
          m.state.slots.filter((s) => s.allyTeamId === 1).length ===
            expectedCount,
      );
      hostWs.ws.send(
        JSON.stringify({
          type: 'add_ai_slot',
          allyTeamId: 1,
          aiShortName: 'BARb',
        }),
      );
      await waitRed;
    }

    // 11th player attempting to join when both sides are 5/5 is automatically seated as a Spectator!
    const fullJoinRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/join`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ passcode: 'moba-pass', displayName: 'Extra' }),
      },
    );
    expect(fullJoinRes.status).toBe(200);
    const fullJoinBody = (await fullJoinRes.json()) as {
      memberId: string;
      joinToken: string;
      joinedAsSpectator: boolean;
      state: RoomState;
    };
    expect(fullJoinBody.joinedAsSpectator).toBe(true);
    const extraSlot = fullJoinBody.state.slots.find(
      (s) => s.claimedByMemberId === fullJoinBody.memberId,
    )!;
    expect(extraSlot.mode).toBe('spectator');
    expect(extraSlot.allyTeamId).toBeNull();
    // Moving that spectator onto a full team is still rejected with TEAM_FULL
    const extraWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${fullJoinBody.joinToken}`,
    );
    cleanups.push(() => extraWs.ws.close());
    const moveFullErr = extraWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'TEAM_FULL',
    );
    extraWs.ws.send(JSON.stringify({ type: 'move_to_team', allyTeamId: 0 }));
    await moveFullErr;
    // Mark Extra ready (or kick/leave) — let's mark Extra ready so start_match includes them as Spectator=1
    const extraReady = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.members.some((mb) => mb.memberId === fullJoinBody.memberId && mb.ready),
    );
    extraWs.ws.send(JSON.stringify({ type: 'set_ready', ready: true }));
    await extraReady;

    // start_match mounts moba-rift archive and injects hidden Blue_Lane & Red_Lane NullAI teams
    const waitingPromise = hostWs.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    hostWs.ws.send(JSON.stringify({ type: 'start_match' }));
    await waitingPromise;

    expect(startedContexts).toHaveLength(1);
    const ctx = startedContexts[0];
    expect(ctx.customMutatorArchives).toHaveLength(1);
    expect(ctx.customMutatorArchives![0].gameType).toBe(
      lobby.mutators![0].gameType,
    );
    expect(ctx.roomState.slots).toHaveLength(11); // 10 combat + 1 auto-seated spectator
    expect(
      ctx.roomState.slots.some(
        (s) => s.originalName === 'Blue_Lane' || s.originalName === 'Red_Lane',
      ),
    ).toBe(false);

    // 9 BARb bots fit on 1 worker (maxAIsPerWorker=24); NO extra worker for NullAI!
    expect(ctx.customWorkers).toHaveLength(1);
    const si = ctx.customScriptInput!;
    expect(si.players.some((p) => p.name === 'Extra' && p.spectator === true)).toBe(true);
    expect(si.modOptions.deathmode).toBe('neverend');
    expect(si.modOptions.moba_mode).toBe('1');
    const blueLaneAi = si.ais.find((a) => a.name === 'Blue_Lane')!;
    const redLaneAi = si.ais.find((a) => a.name === 'Red_Lane')!;
    expect(blueLaneAi.shortName).toBe('NullAI');
    expect(redLaneAi.shortName).toBe('NullAI');
    expect(blueLaneAi.hostPlayerNum).toBe(0); // first non-spectator human
    expect(redLaneAi.hostPlayerNum).toBe(0);
    expect(si.modOptions.moba_blue_lane_team).toBe(String(blueLaneAi.teamId));
    expect(si.modOptions.moba_red_lane_team).toBe(String(redLaneAi.teamId));
    const blueLaneTeam = si.teams.find((t) => t.teamId === blueLaneAi.teamId)!;
    const redLaneTeam = si.teams.find((t) => t.teamId === redLaneAi.teamId)!;
    expect(blueLaneTeam.allyTeamId).toBe(0);
    expect(redLaneTeam.allyTeamId).toBe(1);

    const scriptText = generateCustomStartScript({
      ...si,
      hostPort: ctx.hostPort!,
    });
    expect(scriptText).toContain('deathmode=neverend;');
    expect(scriptText).toContain(`moba_blue_lane_team=${blueLaneAi.teamId};`);
    expect(scriptText).toContain(`moba_red_lane_team=${redLaneAi.teamId};`);
    expect(scriptText).toContain('ShortName=NullAI;');
    expect(scriptText).toContain('Spectator=1;');
  });

  it('hosts MOBA NullAI lane teams on human when solo, on AI worker when AI-only, and spawns fallback worker when only LuaAI exists', () => {
    // 1. Solo human MOBA: 0 AI workers, human hosts NullAI
    const rmSolo = new RoomManager();
    const solo = rmSolo.createCustomRoom({
      passcode: 'solo',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: 'ignored',
      gameMode: 'moba',
    });
    const soloPlan = rmSolo.buildCustomLaunchPlan(solo.roomId);
    expect(soloPlan.customWorkers).toHaveLength(0);
    expect(soloPlan.customScriptInput.teams).toHaveLength(3); // host + 2 lane teams
    expect(soloPlan.customScriptInput.ais).toHaveLength(2);
    expect(soloPlan.customScriptInput.ais[0].hostPlayerNum).toBe(0);
    expect(soloPlan.customScriptInput.ais[1].hostPlayerNum).toBe(0);
    expect(soloPlan.customScriptInput.modOptions.moba_blue_lane_team).toBe('1');
    expect(soloPlan.customScriptInput.modOptions.moba_red_lane_team).toBe('2');

    // 2. AI-only MOBA (2 BARb bots, host spectating): worker hosts NullAI with no extra worker
    const rmAiOnly = new RoomManager();
    const aiOnly = rmAiOnly.createCustomRoom({
      passcode: 'aionly',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: 'ignored',
      gameMode: 'moba',
    });
    rmAiOnly.claimSpectator(aiOnly.roomId, aiOnly.memberId);
    rmAiOnly.addAiSlot(aiOnly.roomId, aiOnly.memberId, {
      allyTeamId: 0,
      aiShortName: 'BARb',
    });
    rmAiOnly.addAiSlot(aiOnly.roomId, aiOnly.memberId, {
      allyTeamId: 1,
      aiShortName: 'BARb',
    });
    const aiOnlyPlan = rmAiOnly.buildCustomLaunchPlan(aiOnly.roomId);
    expect(aiOnlyPlan.customWorkers).toHaveLength(1);
    const workerPnum = aiOnlyPlan.customWorkers[0].playerNum;
    expect(
      aiOnlyPlan.customScriptInput.ais.find((a) => a.name === 'Blue_Lane')
        ?.hostPlayerNum,
    ).toBe(workerPnum);
    expect(
      aiOnlyPlan.customScriptInput.ais.find((a) => a.name === 'Red_Lane')
        ?.hostPlayerNum,
    ).toBe(workerPnum);

    // 3. LuaAI-only + spectator: creates fallback worker for NullAI lane teams
    const rmFallback = new RoomManager();
    const fb = rmFallback.createCustomRoom({
      passcode: 'fb',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: 'ignored',
      gameMode: 'moba',
    });
    rmFallback.claimSpectator(fb.roomId, fb.memberId);
    rmFallback.addAiSlot(fb.roomId, fb.memberId, {
      allyTeamId: 1,
      aiShortName: 'RaptorsAI',
    });
    const fbPlan = rmFallback.buildCustomLaunchPlan(fb.roomId);
    expect(fbPlan.customWorkers).toHaveLength(1);
    expect(
      fbPlan.customScriptInput.ais.find((a) => a.name === 'Blue_Lane')
        ?.hostPlayerNum,
    ).toBe(fbPlan.customWorkers[0].playerNum);

    // moveToTeam enforces 5-per-side cap in MOBA mode
    const rmCap = new RoomManager();
    const capRoom = rmCap.createCustomRoom({
      passcode: 'cap',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: MOBA_MAP_NAME,
      gameMode: 'moba',
    });
    for (let i = 0; i < 4; i += 1) {
      rmCap.addAiSlot(capRoom.roomId, capRoom.memberId, {
        allyTeamId: 0,
        aiShortName: 'BARb',
      });
    }
    const redBotState = rmCap.addAiSlot(capRoom.roomId, capRoom.memberId, {
      allyTeamId: 1,
      aiShortName: 'BARb',
    });
    const redBot = redBotState.slots.find((s) => s.allyTeamId === 1)!;
    expect(() =>
      rmCap.moveToTeam(capRoom.roomId, capRoom.memberId, 0, redBot.playerNum),
    ).toThrow(/5 players per side/);
    // Moving a player to the same side they're already on succeeds (no-op)
    expect(() =>
      rmCap.moveToTeam(capRoom.roomId, capRoom.memberId, 0, 0),
    ).not.toThrow();
  });

  it('injects MOBA tweakdefs9 for Commander builddistance (380) and zzz_moba_ward without overriding custom tweakdefs9', () => {
    // 1. Standard MOBA mode appends zzz_moba_ward and raises builddistance to 380
    const rmStd = new RoomManager();
    const stdRoom = rmStd.createCustomRoom({
      passcode: 'std',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: MOBA_MAP_NAME,
      gameMode: 'moba',
    });
    const stdPlan = rmStd.buildCustomLaunchPlan(stdRoom.roomId);
    const stdEncoded = stdPlan.customScriptInput.modOptions.tweakdefs9;
    expect(stdEncoded).toBeTruthy();
    const stdLua = Buffer.from(stdEncoded, 'base64').toString('utf8');
    expect(stdLua).toContain('builddistance');
    expect(stdLua).toContain('380');
    expect(stdLua).toContain('zzz_moba_ward');
    expect(stdLua).toContain('ud.metalmake = 0');
    expect(stdLua).toContain('ud.metalstorage = 0');
    expect(stdLua).toContain('ud.health = math.floor((2200 + (lvl - 1) * 380 + (lvl - 1) * (lvl - 1) * 5) * hpMult)');
    expect(stdLua).toContain('ud.maxdamage = nil');
    expect(stdLua).toContain('ud.autoheal = 8 + (lvl - 1) * 2');
    expect(stdLua).toContain('local targetDps = 155 + (lvl - 1) * 35');
    expect(stdLua).toContain('local maxAutoRange = 310 + (lvl - 1) * 5');
    expect(stdLua).toContain('ud.customparams.evolution_target = nil');
    expect(stdLua).toContain('ud.customparams.evolution_condition = nil');
    expect(stdLua).toContain('ud.customparams.evolution_timer = nil');
    expect(stdLua).toContain('ud.customparams.evolution_power_threshold = nil');
    expect(stdLua).toContain('ud.customparams.effigy = nil');
    expect(stdLua).toContain('ud.energystorage = math.max(tonumber(ud.energystorage) or 0, 1000)');
    expect(stdLua).toContain('ud.energyupkeep = nil');
    expect(stdLua).toContain('ud.energymake = math.max(tonumber(ud.energymake) or 15, 20)');
    expect(stdLua).toContain('wdef.noexplode = false');
    expect(stdLua).toContain('wdef.areaofeffect = 72');
    expect(stdLua).toContain('wdef.edgeeffectiveness = 0.55');
    expect(stdLua).toContain('wdef.range = 350');
    expect(stdLua).toContain('wdef.reloadtime = 22.0');
    expect(stdLua).toContain('wdef.energypershot = 400');
    expect(stdLua).toContain('wdef.weaponvelocity = 540');
    expect(stdLua).toContain('wdef.craterboost = 0');
    expect(stdLua).toContain('wdef.cratermult = 0');
    expect(stdLua).toContain('wdef.damage[dk] = 650');
    expect(stdLua).toContain('wdef.damage.default = 650');
    expect(stdLua).toContain('wdef.damage.commanders = 650');
    expect(stdLua).toContain('empflashbang');
    expect(stdLua).toContain('botcannon');
    expect(stdLua).toContain('longgun');
    expect(stdLua).toContain('repulsor');
    expect(stdLua).toContain('wdef.paralyzer == true');
    expect(stdLua).toContain('wt == "shield"');
    expect(stdLua).toContain('wdef.range = 10');
    expect(stdLua).toContain('wdef.reloadtime = 999');
    expect(stdLua).toContain('wdef.damage[dk] = 0');
    expect(stdLua).not.toContain('ud.buildoptions = { "zzz_moba_ward" }');

    // 2. Hero-only MOBA mode replaces ud.buildoptions with only zzz_moba_ward
    const rmHero = new RoomManager();
    const heroRoom = rmHero.createCustomRoom({
      passcode: 'hero',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: MOBA_MAP_NAME,
      gameMode: 'moba',
      modOptions: {
        moba_commander_mode: 'hero_only',
      },
    });
    const heroPlan = rmHero.buildCustomLaunchPlan(heroRoom.roomId);
    const heroEncoded = heroPlan.customScriptInput.modOptions.tweakdefs9;
    expect(heroEncoded).toBeTruthy();
    const heroLua = Buffer.from(heroEncoded, 'base64').toString('utf8');
    expect(heroLua).toContain('builddistance');
    expect(heroLua).toContain('380');
    expect(heroLua).toContain('ud.metalmake = 0');
    expect(heroLua).toContain('ud.metalstorage = 0');
    expect(heroLua).toContain('ud.buildoptions = { "zzz_moba_ward" }');
    expect(heroLua).toContain('ud.customparams.evolution_target = nil');
    expect(heroLua).toContain('ud.customparams.effigy = nil');
    expect(heroLua).toContain('wdef.noexplode = false');
    expect(heroLua).toContain('wdef.areaofeffect = 72');
    expect(heroLua).toContain('wdef.reloadtime = 22.0');
    expect(heroLua).toContain('wdef.energypershot = 400');
    expect(heroLua).toContain('wdef.damage.default = 650');
    expect(heroLua).toContain('empflashbang');
    expect(heroLua).toContain('botcannon');
    expect(heroLua).toContain('longgun');
    expect(heroLua).toContain('ud.energystorage');
    expect(heroLua).toContain('ud.energymake');

    // 3. Explicit user tweakdefs9 is preserved untouched
    const rmOverride = new RoomManager();
    const overrideRoom = rmOverride.createCustomRoom({
      passcode: 'ovr',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: MOBA_MAP_NAME,
      gameMode: 'moba',
      modOptions: {
        tweakdefs9: 'LS0gY3VzdG9t',
      },
    });
    const overridePlan = rmOverride.buildCustomLaunchPlan(overrideRoom.roomId);
    expect(overridePlan.customScriptInput.modOptions.tweakdefs9).toBe(
      'LS0gY3VzdG9t',
    );
  });

  it('treats NullAI MOBA bots as zero-worker Lua-hosted teams and exports sorted modOptions.moba_team_lanes', () => {
    // 1. 3v3 MOBA with NullAI bots (inferred aiKind='lua' & explicit aiKind='lua'): 0 workers, instant start!
    const rm = new RoomManager();
    const created = rm.createCustomRoom({
      passcode: 'instant-moba',
      hostName: 'MidHost',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: MOBA_MAP_NAME,
      gameMode: 'moba',
      initialBots: [
        { allyTeamId: 0, aiShortName: 'NullAI', lane: 'top' }, // aiKind omitted -> inferred 'lua'
        { allyTeamId: 0, aiShortName: 'NullAI', aiKind: 'lua', lane: 'bot' },
        { allyTeamId: 1, aiShortName: 'NullAI', aiKind: 'lua', lane: 'top' },
        { allyTeamId: 1, aiShortName: 'NullAI', aiKind: 'lua', lane: 'mid' },
        { allyTeamId: 1, aiShortName: 'NullAI', aiKind: 'lua', lane: 'bot' },
      ],
    });

    // Verify inferred aiKind='lua' on first bot
    const inferredBot = created.state.slots.find((s) => s.mode === 'ai')!;
    expect(inferredBot.aiShortName).toBe('NullAI');
    expect(inferredBot.aiKind).toBe('lua');

    // Assign host lane to 'mid'
    rm.updateSlotSettings(created.roomId, created.memberId, { lane: 'mid' });

    const plan = rm.buildCustomLaunchPlan(created.roomId);
    expect(plan.customWorkers).toHaveLength(0);
    expect(plan.customHumanPlayerNums).toEqual([0]);

    // 1 human + 5 NullAI champion bots + 2 hidden lane teams = 8 teams
    expect(plan.customScriptInput.teams).toHaveLength(8);
    // 5 NullAI champion bots + 2 hidden lane AIs = 7 AIs, all hosted on human player 0
    expect(plan.customScriptInput.ais).toHaveLength(7);
    for (const ai of plan.customScriptInput.ais) {
      expect(ai.shortName).toBe('NullAI');
      expect(ai.hostPlayerNum).toBe(0);
    }

    // modOptions.moba_team_lanes maps every visible team's teamId:lane in sorted teamId order
    expect(plan.customScriptInput.modOptions.moba_team_lanes).toBe(
      '0:mid,1:top,2:bot,3:top,4:mid,5:bot',
    );
    expect(plan.customScriptInput.modOptions.moba_blue_lane_team).toBe('6');
    expect(plan.customScriptInput.modOptions.moba_red_lane_team).toBe('7');

    const scriptText = generateCustomStartScript({
      ...plan.customScriptInput,
      hostPort: plan.hostPort,
    });
    expect(scriptText).toContain(
      'moba_team_lanes=0:mid,1:top,2:bot,3:top,4:mid,5:bot;',
    );

    // 2. Mixed human + BARb skirmish + NullAI lua bots with some unassigned lanes
    const rmMixed = new RoomManager();
    const mixed = rmMixed.createCustomRoom({
      passcode: 'mixed-moba',
      hostName: 'CarryHost',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: MOBA_MAP_NAME,
      gameMode: 'moba',
    });
    rmMixed.updateSlotSettings(mixed.roomId, mixed.memberId, { lane: 'bot' });
    // Add NullAI (lua) first, then BARb (skirmish) second:
    // buildCustomLaunchPlan assigns teamIds: human=0, skirmish BARb=1, lua NullAI=2, unassigned NullAI=3
    rmMixed.addAiSlot(mixed.roomId, mixed.memberId, {
      allyTeamId: 0,
      aiShortName: 'NullAI',
      lane: 'support',
    });
    rmMixed.addAiSlot(mixed.roomId, mixed.memberId, {
      allyTeamId: 1,
      aiShortName: 'BARb',
      lane: 'jungle',
    });
    rmMixed.addAiSlot(mixed.roomId, mixed.memberId, {
      allyTeamId: 1,
      aiShortName: 'NullAI', // flex (no lane)
    });

    const mixedPlan = rmMixed.buildCustomLaunchPlan(mixed.roomId);
    // BARb still requires 1 skirmish worker; NullAI bots do not add extra workers
    expect(mixedPlan.customWorkers).toHaveLength(1);
    const barbAi = mixedPlan.customScriptInput.ais.find(
      (a) => a.shortName === 'BARb',
    )!;
    expect(barbAi.teamId).toBe(1);
    expect(barbAi.hostPlayerNum).toBe(mixedPlan.customWorkers[0].playerNum);
    expect(mixedPlan.customScriptInput.modOptions.moba_team_lanes).toBe(
      '0:bot,1:jungle,2:support',
    );

    // 3. When no teams have lanes assigned, moba_team_lanes is omitted
    const rmNoLane = new RoomManager();
    const noLane = rmNoLane.createCustomRoom({
      passcode: 'nolane',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: MOBA_MAP_NAME,
      gameMode: 'moba',
      initialBots: [{ allyTeamId: 1, aiShortName: 'NullAI' }],
    });
    const noLanePlan = rmNoLane.buildCustomLaunchPlan(noLane.roomId);
    expect(noLanePlan.customWorkers).toHaveLength(0);
    expect(noLanePlan.customScriptInput.modOptions.moba_team_lanes).toBeUndefined();
  });
});
