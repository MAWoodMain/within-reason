import { describe, expect, it } from 'vitest';
import {
  type LaunchPayload,
  type LobbyChatMessage,
  type RoomState,
} from '@within-reason/shared';
import { type MatchControllerContext } from '../src/index.js';
import { generateCustomStartScript } from '../src/orchestrator/scriptGenerator.js';
import { RoomError, RoomManager } from '../src/rooms/roomManager.js';
import {
  HOST_SECRET,
  connectWs,
  buildMinimalSdfz,
  cleanups,
  startCustomTestApp,
} from './fixtures/customRoom.js';

describe('Custom lobby membership, permissions and chat', () => {
  it('creates custom room, auto-seats joining player on Team 2, enforces unique sanitized names, and serves launch/minimap/guards', async () => {
    const { baseUrl, roomManager } = await startCustomTestApp();

    // Create custom room
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        passcode: 'custom123',
        hostName: 'Host One',
        mapName: 'Supreme Isthmus v2.1',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
      memberId: string;
      state: RoomState;
    };
    expect(created.state.mode).toBe('custom');
    expect(created.state.replay).toBeNull();
    expect(created.state.customLobby?.mapName).toBe('Supreme Isthmus v2.1');
    expect(created.state.customLobby?.allyTeams).toHaveLength(2);
    expect(created.state.slots).toHaveLength(1);
    expect(created.state.slots[0].mode).toBe('human');
    expect(created.state.slots[0].allyTeamId).toBe(0);
    expect(created.state.slots[0].faction).toBe('Armada');
    expect(created.state.slots[0].rgbColor).toHaveLength(3);
    expect(created.state.chatMessages).toEqual([]);

    // Player 2 joins -> auto-seated on Team 2 (allyTeamId: 1)
    const join2Res = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        passcode: 'custom123',
        displayName: 'Bob Ross',
      }),
    });
    expect(join2Res.status).toBe(200);
    const p2 = (await join2Res.json()) as {
      memberId: string;
      joinToken: string;
      state: RoomState;
    };
    expect(p2.state.slots).toHaveLength(2);
    const p2Slot = p2.state.slots.find((s) => s.claimedByMemberId === p2.memberId)!;
    expect(p2Slot.allyTeamId).toBe(1);
    expect(p2Slot.playerNum).toBe(1);

    // Player 3 joins with colliding sanitized name ("Bob   Ross" -> "Bob_Ross" collision)
    const join3Res = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        passcode: 'custom123',
        displayName: 'Bob   Ross',
      }),
    });
    expect(join3Res.status).toBe(200);
    const p3 = (await join3Res.json()) as {
      memberId: string;
      joinToken: string;
      state: RoomState;
    };
    const p3Member = p3.state.members.find((m) => m.memberId === p3.memberId)!;
    expect(p3Member.displayName).toBe('Bob Ross_2');

    // Launch payload sanitizes spaces to underscores (while match is active)
    roomManager.beginMatchAttempt(created.roomId, 8452, 'test-launch-custom-1');
    roomManager.updateMatchStatus(created.roomId, 'WAITING_FOR_CLIENTS');
    const launchRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/launch?token=${p2.joinToken}`,
    );
    expect(launchRes.status).toBe(200);
    const launch = (await launchRes.json()) as LaunchPayload;
    expect(launch.myPlayerName).toBe('Bob_Ross');
    expect(launch.mapName).toBe('Supreme Isthmus v2.1');
    expect(launch.myPasswd.length).toBeGreaterThanOrEqual(16);
    roomManager.updateMatchStatus(created.roomId, 'IDLE');
    roomManager.clearMatchAttempt(created.roomId, 'test-launch-custom-1');

    // Preview returns 400 NOT_RESUME_ROOM
    const previewRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/preview?token=${created.hostToken}`,
    );
    expect(previewRes.status).toBe(400);
    const previewErr = (await previewRes.json()) as { code: string };
    expect(previewErr.code).toBe('NOT_RESUME_ROOM');

    // Minimap serves custom room's map minimap
    const minimapRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/minimap?token=${created.hostToken}`,
    );
    expect(minimapRes.status).toBe(200);
    expect(minimapRes.headers.get('content-type')).toContain('image/jpeg');
  });

  it('guards resume-only RoomManager methods on custom rooms with NOT_RESUME_ROOM', () => {
    const rm = new RoomManager();
    const created = rm.createCustomRoom({
      passcode: 'pass',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: 'Supreme Isthmus v2.1',
    });

    expect(() => rm.setTimestamp(created.roomId, created.memberId, 10)).toThrow(
      RoomError,
    );
    try {
      rm.buildResumeConfig(created.roomId);
      expect.fail('Expected NOT_RESUME_ROOM');
    } catch (err) {
      expect(err).toBeInstanceOf(RoomError);
      expect((err as RoomError).code).toBe('NOT_RESUME_ROOM');
      expect((err as RoomError).statusCode).toBe(400);
    }
    expect(() => rm.getDemoBuffer(created.roomId)).toThrow(/replay-resume/);
    expect(() => rm.getParsedReplay(created.roomId)).toThrow(/replay-resume/);
  });

  it('handles all custom WS actions, permissions, compact playerNums, chat, kick, and start_match CustomLaunchPlan', async () => {
    const capturedStarts: MatchControllerContext[] = [];
    const { baseUrl, wsBaseUrl } = await startCustomTestApp({
      maxAIsPerWorker: 2,
      matchController: {
        async startMatch(ctx) {
          capturedStarts.push(ctx);
          ctx.emitStatus('WAITING_FOR_CLIENTS', 'Ready');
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
        passcode: 'ws-pass',
        hostName: 'Host Alpha',
      }),
    });
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
      memberId: string;
      state: RoomState;
    };

    const joinRes = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode: 'ws-pass', displayName: 'Player Beta' }),
    });
    const p2 = (await joinRes.json()) as {
      memberId: string;
      joinToken: string;
      state: RoomState;
    };

    const join3Res = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode: 'ws-pass', displayName: 'KickMe' }),
    });
    const p3 = (await join3Res.json()) as {
      memberId: string;
      joinToken: string;
      state: RoomState;
    };

    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    const p2Ws = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${p2.joinToken}`,
    );
    const p3Ws = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${p3.joinToken}`,
    );
    cleanups.push(() => {
      hostWs.ws.close();
      p2Ws.ws.close();
      p3Ws.ws.close();
    });

    await hostWs.waitForMessage((m) => m.type === 'room_state');
    await p2Ws.waitForMessage((m) => m.type === 'room_state');
    await p3Ws.waitForMessage((m) => m.type === 'room_state');

    // 1. update_custom_config (non-host rejected, host succeeds + clamps boxes)
    const nonHostConfigErr = p2Ws.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'FORBIDDEN',
    );
    p2Ws.ws.send(
      JSON.stringify({ type: 'update_custom_config', title: 'Hijack' }),
    );
    await nonHostConfigErr;

    const configUpdated = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.mapName === 'All That Glitters v2.2',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        title: 'Pro 2v2',
        mapName: 'All That Glitters v2.2',
        startPosType: 2,
        allyTeams: [
          {
            allyTeamId: 0,
            name: 'North',
            startBox: { left: -0.5, top: 0, right: 0.3, bottom: 1.5 },
          },
          {
            allyTeamId: 1,
            name: 'South',
            startBox: { left: 0.7, top: 0, right: 1.2, bottom: 1 },
          },
        ],
        mapOptions: { waterlevel: '10' },
        presetName: 'MyPreset',
        startBoxesSetEncoded: null,
      }),
    );
    const configMsg = await configUpdated;
    if (configMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(configMsg.state.customLobby?.allyTeams[0].startBox).toEqual({
      left: 0,
      top: 0,
      right: 0.3,
      bottom: 1,
    });
    expect(configMsg.state.customLobby?.startBoxesSetEncoded).toBeUndefined();
    expect(configMsg.state.customLobby?.presetName).toBe('MyPreset');

    // 2. set_mod_options (merge + null delete + validation)
    const modOptsUpdated = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.modOptions.startmetal === '2000',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'set_mod_options',
        updates: { startmetal: '2000', multiplier_resourceincome: '2' },
        presetName: null,
      }),
    );
    const modOptsMsg = await modOptsUpdated;
    if (modOptsMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(modOptsMsg.state.customLobby?.presetName).toBeUndefined();

    const modOptsDeleted = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.modOptions.multiplier_resourceincome === undefined,
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'set_mod_options',
        updates: { multiplier_resourceincome: null },
      }),
    );
    await modOptsDeleted;

    const badModOpt = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'INVALID_MOD_OPTION',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'set_mod_options',
        updates: { 'bad-key!': '1' },
      }),
    );
    await badModOpt;

    // 3. set_ally_team_count (3 teams, then back to 2 reassigns slots)
    const threeTeams = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.allyTeams.length === 3,
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'set_ally_team_count', count: 3 }),
    );
    await threeTeams;

    const movedToTeam2 = p2Ws.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.find((s) => s.claimedByMemberId === p2.memberId)
          ?.allyTeamId === 2,
    );
    p2Ws.ws.send(JSON.stringify({ type: 'move_to_team', allyTeamId: 2 }));
    await movedToTeam2;

    const backToTwo = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.allyTeams.length === 2,
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'set_ally_team_count', count: 2 }),
    );
    const backToTwoMsg = await backToTwo;
    if (backToTwoMsg.type !== 'room_state') throw new Error('expected');
    const p2AfterShrink = backToTwoMsg.state.slots.find(
      (s) => s.claimedByMemberId === p2.memberId,
    )!;
    expect(p2AfterShrink.allyTeamId).toBe(0); // 2 % 2 === 0

    // 4. add_ai_slot: BARb (defaults aiVersion='stable', skirmish) + RaptorsAI (lua) + extra BARb to remove
    const barbAdded = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.some((s) => s.mode === 'ai' && s.aiShortName === 'BARb'),
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'add_ai_slot',
        allyTeamId: 1,
        aiShortName: 'BARb',
        aiOptions: { difficulty: 'hard' },
      }),
    );
    const barbState = await barbAdded;
    if (barbState.type !== 'room_state') throw new Error('expected');
    const barbSlot = barbState.state.slots.find((s) => s.aiShortName === 'BARb')!;
    expect(barbSlot.aiVersion).toBe('stable');
    expect(barbSlot.aiKind).toBe('skirmish');

    const raptorAdded = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.some((s) => s.aiShortName === 'RaptorsAI'),
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'add_ai_slot',
        allyTeamId: 1,
        aiShortName: 'RaptorsAI',
      }),
    );
    const raptorState = await raptorAdded;
    if (raptorState.type !== 'room_state') throw new Error('expected');
    const raptorSlot = raptorState.state.slots.find(
      (s) => s.aiShortName === 'RaptorsAI',
    )!;
    expect(raptorSlot.aiKind).toBe('lua');

    // Add a 2nd BARb then remove the 1st BARb -> playerNum & teamId stay compact 0..N-1
    const barb2Added = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.filter((s) => s.aiShortName === 'BARb').length === 2,
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'add_ai_slot',
        allyTeamId: 0,
        aiShortName: 'BARb',
      }),
    );
    await barb2Added;

    const removedAi = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.filter((s) => s.aiShortName === 'BARb').length === 1,
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'remove_slot', playerNum: barbSlot.playerNum }),
    );
    const afterRemove = await removedAi;
    if (afterRemove.type !== 'room_state') throw new Error('expected');
    expect(afterRemove.state.slots.map((s) => s.playerNum)).toEqual(
      afterRemove.state.slots.map((_, i) => i),
    );

    // 5. claim_spectator + move_to_team back
    const p2Spec = p2Ws.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.find((s) => s.claimedByMemberId === p2.memberId)?.mode ===
          'spectator',
    );
    p2Ws.ws.send(JSON.stringify({ type: 'claim_spectator' }));
    const p2SpecMsg = await p2Spec;
    if (p2SpecMsg.type !== 'room_state') throw new Error('expected');
    expect(
      p2SpecMsg.state.slots.find((s) => s.claimedByMemberId === p2.memberId)
        ?.allyTeamId,
    ).toBeNull();

    const p2Back = p2Ws.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.find((s) => s.claimedByMemberId === p2.memberId)?.mode ===
          'human',
    );
    p2Ws.ws.send(JSON.stringify({ type: 'move_to_team', allyTeamId: 1 }));
    await p2Back;

    // 6. update_slot_settings permission checks
    const p2FactionOk = p2Ws.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.find((s) => s.claimedByMemberId === p2.memberId)
          ?.faction === 'Cortex',
    );
    p2Ws.ws.send(
      JSON.stringify({
        type: 'update_slot_settings',
        faction: 'Cortex',
        rgbColor: [0.2, 0.8, 0.4],
      }),
    );
    await p2FactionOk;

    // Player 2 cannot set handicap on self
    const p2HandicapErr = p2Ws.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'FORBIDDEN',
    );
    p2Ws.ws.send(
      JSON.stringify({ type: 'update_slot_settings', handicap: 25 }),
    );
    await p2HandicapErr;

    // Player 2 cannot update another player's slot
    const p2OtherErr = p2Ws.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'FORBIDDEN',
    );
    p2Ws.ws.send(
      JSON.stringify({
        type: 'update_slot_settings',
        playerNum: 0,
        faction: 'Legion',
      }),
    );
    await p2OtherErr;

    // Host updates AI handicap (clamped) and options
    const aiSlotNow = afterRemove.state.slots.find(
      (s) => s.aiShortName === 'BARb',
    )!;
    const hostAiEdit = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.find((s) => s.playerNum === aiSlotNow.playerNum)
          ?.handicap === 100,
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'update_slot_settings',
        playerNum: aiSlotNow.playerNum,
        handicap: 150,
        aiVersion: 'dev',
      }),
    );
    const aiEditedMsg = await hostAiEdit;
    if (aiEditedMsg.type !== 'room_state') throw new Error('expected');
    expect(
      aiEditedMsg.state.slots.find((s) => s.playerNum === aiSlotNow.playerNum)
        ?.aiVersion,
    ).toBe('dev');

    // 7. kick_member -> closes WS 4003, removes slot, compacts playerNums
    const p3Closed = p3Ws.waitClose();
    const afterKick = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        !m.state.members.some((mem) => mem.memberId === p3.memberId),
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'kick_member', memberId: p3.memberId }),
    );
    const closeInfo = await p3Closed;
    expect(closeInfo.code).toBe(4003);
    const kickedState = await afterKick;
    if (kickedState.type !== 'room_state') throw new Error('expected');
    expect(kickedState.state.slots.map((s) => s.playerNum)).toEqual(
      kickedState.state.slots.map((_, i) => i),
    );

    // 8. balance_teams
    const balanced = hostWs.waitNextMessage((m) => m.type === 'room_state');
    hostWs.ws.send(JSON.stringify({ type: 'balance_teams' }));
    const balancedMsg = await balanced;
    if (balancedMsg.type !== 'room_state') throw new Error('expected');
    const humans = balancedMsg.state.slots.filter((s) => s.mode === 'human');
    expect(humans.map((h) => h.allyTeamId).sort()).toEqual([0, 1]);

    // 9. send_chat -> broadcasts chat_message to all room members
    const p2Chat = p2Ws.waitNextMessage((m) => m.type === 'chat_message');
    hostWs.ws.send(
      JSON.stringify({ type: 'send_chat', text: '  gl hf everyone!  ' }),
    );
    const chatEv = await p2Chat;
    expect(chatEv.type).toBe('chat_message');
    if (chatEv.type !== 'chat_message') throw new Error('expected');
    const chatMsg: LobbyChatMessage = chatEv.message;
    expect(chatMsg.text).toBe('gl hf everyone!');
    expect(chatMsg.senderName).toBe('Host Alpha');
    expect(chatMsg.isHost).toBe(true);

    // 10. start_match -> builds CustomLaunchPlan accurately & generates valid script.txt
    const matchWaiting = hostWs.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    hostWs.ws.send(JSON.stringify({ type: 'start_match' }));
    await matchWaiting;

    expect(capturedStarts).toHaveLength(1);
    const ctx = capturedStarts[0];
    expect(ctx.mode).toBe('custom');
    expect(ctx.customHumanPlayerNums).toEqual([0, 1]);
    expect(ctx.deferCustomWorkersUntilHumanJoins).toBe(true);
    // 1 skirmish AI (BARb) + 1 LuaAI (RaptorsAI) -> exactly 1 headless worker!
    expect(ctx.customWorkers).toHaveLength(1);
    expect(ctx.customWorkers![0].playerNum).toBe(2);
    expect(ctx.customWorkers![0].name).toBe('BAR_AI_Worker_0');

    const scriptInput = ctx.customScriptInput!;
    expect(scriptInput.players.map((p) => p.name)).toEqual([
      'Host_Alpha',
      'Player_Beta',
      'BAR_AI_Worker_0',
    ]);
    expect(scriptInput.ais).toHaveLength(2);
    const barbAiSpec = scriptInput.ais.find((a) => a.shortName === 'BARb')!;
    const raptorAiSpec = scriptInput.ais.find(
      (a) => a.shortName === 'RaptorsAI',
    )!;
    expect(barbAiSpec.hostPlayerNum).toBe(2); // worker
    expect(raptorAiSpec.hostPlayerNum).toBe(0); // first human, zero workers!

    // Launch payload matches script.txt player name verbatim
    const p2LaunchRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/launch?token=${p2.joinToken}`,
    );
    const p2Launch = (await p2LaunchRes.json()) as LaunchPayload;
    expect(p2Launch.myPlayerName).toBe('Player_Beta');

    // Script generates without throwing
    const scriptText = generateCustomStartScript({
      ...scriptInput,
      hostPort: ctx.hostPort!,
      autohostIp: '127.0.0.1',
      autohostPort: 9999,
    });
    expect(scriptText).toContain('Name=Player_Beta;');
    expect(scriptText).toContain('ShortName=RaptorsAI;');
  });

  it('supports send_chat and kick_member in resume rooms as well', async () => {
    const { baseUrl, wsBaseUrl } = await startCustomTestApp();
    const sdfz = buildMinimalSdfz();
    const form = new FormData();
    form.set(
      'replay',
      new Blob([new Uint8Array(sdfz)], { type: 'application/gzip' }),
      'test.sdfz',
    );
    form.set('passcode', 'respass');
    form.set('hostName', 'ResumeHost');

    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'x-host-secret': HOST_SECRET },
      body: form,
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
      state: RoomState;
    };
    expect(created.state.mode).toBe('resume');

    const joinRes = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode: 'respass', displayName: 'Joiner' }),
    });
    const joiner = (await joinRes.json()) as {
      memberId: string;
      joinToken: string;
    };

    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    const joinerWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${joiner.joinToken}`,
    );
    cleanups.push(() => {
      hostWs.ws.close();
      joinerWs.ws.close();
    });
    await hostWs.waitForMessage((m) => m.type === 'room_state');
    await joinerWs.waitForMessage((m) => m.type === 'room_state');

    const chatPromise = joinerWs.waitNextMessage((m) => m.type === 'chat_message');
    hostWs.ws.send(JSON.stringify({ type: 'send_chat', text: 'hello resume' }));
    const chat = await chatPromise;
    expect(chat.type === 'chat_message' && chat.message.text).toBe(
      'hello resume',
    );

    const closedPromise = joinerWs.waitClose();
    hostWs.ws.send(
      JSON.stringify({ type: 'kick_member', memberId: joiner.memberId }),
    );
    const closed = await closedPromise;
    expect(closed.code).toBe(4003);
  });

  it('waits for both sides of a Standard draft but excludes spectators and AI workers', () => {
    for (const [startPosType, draft, expected] of [
      [2, 'random', '0,2'], [2, 'fair', '0,2'], [2, 'disabled', undefined], [0, 'random', undefined],
    ] as const) {
      const rm = new RoomManager();
      const room = rm.createCustomRoom({
        passcode: 'draft', gameMode: 'standard', startPosType,
        engineVersion: '2026.09.03', gameType: 'BAR', mapName: 'Comet Catcher',
        modOptions: { draft_mode: draft },
      });
      rm.joinRoom(room.roomId, 'draft', 'Watcher', { asSpectator: true });
      rm.joinRoom(room.roomId, 'draft', 'Opponent');
      rm.addAiSlot(room.roomId, room.memberId, {
        allyTeamId: 0, aiShortName: 'BARb', aiVersion: 'stable',
      });
      const plan = rm.buildCustomLaunchPlan(room.roomId);
      expect(plan.customScriptInput.modOptions.zzz_wr_draft_players).toBe(expected);
    }
  });

  it('supports explicit asSpectator join in lobby and mid-game live spectator join via addLiveSpectator', async () => {
    const liveSpectators: Array<{
      roomId: string;
      name: string;
      password: string;
      slotPlayerNum?: number;
    }> = [];

    const { baseUrl, wsBaseUrl } = await startCustomTestApp({
      matchController: {
        async startMatch(ctx) {
          ctx.emitStatus('LIVE', 'Match is live', 100, 0);
        },
        async stopMatch() {},
        addLiveSpectator(roomId, name, password, slotPlayerNum) {
          liveSpectators.push({ roomId, name, password, slotPlayerNum });
        },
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
        passcode: 'spec-pass',
        hostName: 'HostPlayer',
        mapName: 'Supreme Isthmus v2.1',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
      memberId: string;
      state: RoomState;
    };

    // 1. Explicit asSpectator: true when player slots are still open
    const lobbySpecRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/join`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          passcode: 'spec-pass',
          displayName: 'Lobby Watcher',
          asSpectator: true,
        }),
      },
    );
    expect(lobbySpecRes.status).toBe(200);
    const lobbySpec = (await lobbySpecRes.json()) as {
      memberId: string;
      joinToken: string;
      joinedAsSpectator: boolean;
      state: RoomState;
    };
    expect(lobbySpec.joinedAsSpectator).toBe(true);
    const lobbySpecSlot = lobbySpec.state.slots.find(
      (s) => s.claimedByMemberId === lobbySpec.memberId,
    )!;
    expect(lobbySpecSlot.mode).toBe('spectator');
    expect(lobbySpecSlot.allyTeamId).toBeNull();
    expect(liveSpectators).toHaveLength(0);

    // Mark both host and lobby spectator ready and start match -> LIVE
    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    const specWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${lobbySpec.joinToken}`,
    );
    cleanups.push(() => hostWs.ws.close());
    cleanups.push(() => specWs.ws.close());
    const bothReady = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.members.every((mb) => mb.ready),
    );
    hostWs.ws.send(JSON.stringify({ type: 'set_ready', ready: true }));
    specWs.ws.send(JSON.stringify({ type: 'set_ready', ready: true }));
    await bothReady;

    const livePromise = hostWs.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'LIVE',
    );
    hostWs.ws.send(JSON.stringify({ type: 'start_match' }));
    await livePromise;

    // 2. Late joiner arrives while match is LIVE -> automatically seated as mid-game spectator + authorized via addLiveSpectator
    const lateSpecRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/join`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          passcode: 'spec-pass',
          displayName: 'Late Caster',
        }),
      },
    );
    expect(lateSpecRes.status).toBe(200);
    const lateSpec = (await lateSpecRes.json()) as {
      memberId: string;
      joinToken: string;
      joinedAsSpectator: boolean;
      state: RoomState;
    };
    expect(lateSpec.joinedAsSpectator).toBe(true);
    const lateSlot = lateSpec.state.slots.find(
      (s) => s.claimedByMemberId === lateSpec.memberId,
    )!;
    expect(lateSlot.mode).toBe('spectator');
    expect(lateSlot.allyTeamId).toBeNull();
    expect(lateSlot.playerNum).toBe(2); // did NOT compact existing 0 and 1!
    expect(lateSpec.state.slots.find((s) => s.claimedByMemberId === created.memberId)?.playerNum).toBe(0);
    expect(lateSpec.state.slots.find((s) => s.claimedByMemberId === lobbySpec.memberId)?.playerNum).toBe(1);

    expect(liveSpectators).toHaveLength(1);
    expect(liveSpectators[0].roomId).toBe(created.roomId);
    expect(liveSpectators[0].name).toBe('Late_Caster');
    expect(liveSpectators[0].slotPlayerNum).toBe(2);

    // Late spectator can immediately fetch a valid launch payload matching the authorized password!
    const launchRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/launch?token=${lateSpec.joinToken}`,
    );
    expect(launchRes.status).toBe(200);
    const launch = (await launchRes.json()) as LaunchPayload;
    expect(launch.myPlayerName).toBe('Late_Caster');
    expect(launch.myPasswd).toBe(liveSpectators[0].password);
  });
});
