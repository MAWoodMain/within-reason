import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  type LobbyPreset,
  type RoomState,
  TIER_START_RECOMMENDED_T4_UNITS,
  TIER_START_REQUIRED_T4_UNITS,
} from '@within-reason/shared';
import { type MatchControllerContext } from '../src/index.js';
import { MOBA_MAP_NAME, RoomError, RoomManager } from '../src/rooms/roomManager.js';
import {
  HOST_SECRET,
  connectWs,
  cleanups,
  startCustomTestApp,
} from './fixtures/customRoom.js';

describe('Tier Start settings and launch', () => {
  it('supports standalone Tier Start mutator composition, clear, T4 unit gating, and selective T4->T3 auto-downgrade', async () => {
    const startedContexts: MatchControllerContext[] = [];
    const { baseUrl, wsBaseUrl } = await startCustomTestApp({
      matchController: {
        async startMatch(ctx) {
          startedContexts.push(ctx);
          ctx.emitStatus('WAITING_FOR_CLIENTS', 'Waiting for clients', 0, 0);
        },
        async stopMatch() {},
      },
    });

    const createRes = await fetch(`${baseUrl}/api/rooms/custom`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        passcode: 'tier-pass',
        hostName: 'TierHost',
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
    cleanups.push(() => helper.ws.close());
    await helper.waitForMessage((m) => m.type === 'room_state');

    // 1. Standalone Tier Start (zero custom units) builds custom-std-* archive & serves it
    const t2Promise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.tierStart?.tier === 't2',
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        tierStart: { tier: 't2', ecoScale: 1.5 },
      }),
    );
    const t2Msg = await t2Promise;
    if (t2Msg.type !== 'room_state') throw new Error('expected room_state');
    expect(t2Msg.state.customLobby?.tierStart).toEqual({
      tier: 't2',
      ecoScale: 1.5,
    });
    expect(t2Msg.state.customLobby?.mutators).toHaveLength(1);
    const t2Spec = t2Msg.state.customLobby!.mutators![0];
    expect(t2Spec.id).toMatch(/^custom-std-[0-9a-f]{12}$/);

    const dlRes = await fetch(
      `${baseUrl}${t2Spec.downloadUrl}?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(dlRes.status).toBe(200);
    const sdzBuf = Buffer.from(await dlRes.arrayBuffer());
    const crypto = await import('node:crypto');
    expect(crypto.createHash('sha256').update(sdzBuf).digest('hex')).toBe(
      t2Spec.sha256,
    );
    const t2Entries = JSON.parse(
      execFileSync(
        'python3',
        [
          '-c',
          'import io, json, sys, zipfile; zf=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); print(json.dumps(sorted(zf.namelist())))',
        ],
        { input: sdzBuf, encoding: 'utf8' },
      ),
    ) as string[];
    expect(t2Entries).toContain('luarules/gadgets/zzz_tier_start.lua');

    // start_match mounts the standalone custom-std-* archive
    const waitMatch = helper.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    helper.ws.send(JSON.stringify({ type: 'start_match' }));
    await waitMatch;
    expect(startedContexts).toHaveLength(1);
    expect(startedContexts[0].customMutatorArchives).toHaveLength(1);
    expect(startedContexts[0].customMutatorArchives![0].fileName).toBe(
      t2Spec.fileName,
    );

    const stopPromise = helper.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'STOPPED',
    );
    helper.ws.send(JSON.stringify({ type: 'stop_match' }));
    await stopPromise;

    // 2. Clearing tierStart: null falls back cleanly to the lightweight default telemetry mutator (without tier-start or custom units)
    const clearPromise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.tierStart === undefined,
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        tierStart: null,
      }),
    );
    const clearMsg = await clearPromise;
    if (clearMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(clearMsg.state.customLobby?.enabledCustomUnits).toBeUndefined();
    expect(clearMsg.state.customLobby?.mutators).toHaveLength(1);
    const vanillaSpec = clearMsg.state.customLobby!.mutators![0];
    expect(vanillaSpec.id).toMatch(/^custom-std-[0-9a-f]{12}$/);
    expect(vanillaSpec.id).not.toBe(t2Spec.id);
    const vanillaDl = await fetch(
      `${baseUrl}${vanillaSpec.downloadUrl}?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(vanillaDl.status).toBe(200);
    const vanillaBuf = Buffer.from(await vanillaDl.arrayBuffer());
    expect(vanillaBuf.byteLength).toBeLessThan(32 * 1024);
    const vanillaEntries = JSON.parse(
      execFileSync(
        'python3',
        [
          '-c',
          'import io, json, sys, zipfile; zf=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); print(json.dumps(sorted(zf.namelist())))',
        ],
        { input: vanillaBuf, encoding: 'utf8' },
      ),
    ) as string[];
    expect(vanillaEntries).toEqual([
      'luarules/gadgets/zzz_wr_draft.lua',
      'luarules/gadgets/zzz_wr_telemetry.lua',
      'luaui/widgets/gui_wr_bug_report.lua',
      'luaui/widgets/gui_wr_custom_unit_shape_fallback.lua',
      'modinfo.lua',
    ]);

    // 3. Setting T4 without the 4 required T4 units fails with TIER_START_MISSING_T4_UNITS
    const missingT4Err = helper.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'TIER_START_MISSING_T4_UNITS',
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        tierStart: { tier: 't4', ecoScale: 1 },
      }),
    );
    await missingT4Err;

    // 4. Simultaneous enabledCustomUnits + T4 tierStart succeeds and merges both into .sdz
    const t4Promise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.tierStart?.tier === 't4',
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: [...TIER_START_RECOMMENDED_T4_UNITS],
        tierStart: { tier: 't4', ecoScale: 1.25 },
      }),
    );
    const t4Msg = await t4Promise;
    if (t4Msg.type !== 'room_state') throw new Error('expected room_state');
    const t4Spec = t4Msg.state.customLobby!.mutators![0];
    expect(t4Spec.id).toMatch(/^custom-std-[0-9a-f]{12}$/);
    const t4Dl = await fetch(
      `${baseUrl}${t4Spec.downloadUrl}?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(t4Dl.status).toBe(200);
    const t4Entries = JSON.parse(
      execFileSync(
        'python3',
        [
          '-c',
          'import io, json, sys, zipfile; zf=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); print(json.dumps(sorted(zf.namelist())))',
        ],
        { input: Buffer.from(await t4Dl.arrayBuffer()), encoding: 'utf8' },
      ),
    ) as string[];
    expect(t4Entries).toContain('luarules/gadgets/zzz_tier_start.lua');
    expect(t4Entries).toContain('units/zzz_eco_t4_singularity_reactor.lua');
    expect(t4Entries).toContain('units/zzz_eco_t3_metal_extractor.lua');

    // 5. Dropping zzz_eco_t3_metal_extractor alone keeps tier === 't4'
    const dropT3MexPromise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.enabledCustomUnits?.length === 4,
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: [...TIER_START_REQUIRED_T4_UNITS],
      }),
    );
    const dropT3MexMsg = await dropT3MexPromise;
    if (dropT3MexMsg.type !== 'room_state') {
      throw new Error('expected room_state');
    }
    expect(dropT3MexMsg.state.customLobby?.tierStart).toEqual({
      tier: 't4',
      ecoScale: 1.25,
    });

    // 6. Dropping zzz_eco_t4_quantum_vault auto-downgrades T4 -> T3
    const dropT4UnitPromise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.tierStart?.tier === 't3',
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: TIER_START_REQUIRED_T4_UNITS.filter(
          (id) => id !== 'zzz_eco_t4_quantum_vault',
        ),
      }),
    );
    const dropT4UnitMsg = await dropT4UnitPromise;
    if (dropT4UnitMsg.type !== 'room_state') {
      throw new Error('expected room_state');
    }
    expect(dropT4UnitMsg.state.customLobby?.tierStart).toEqual({
      tier: 't3',
      ecoScale: 1.25,
    });
    expect(dropT4UnitMsg.state.customLobby?.mutators).toHaveLength(1);
    expect(dropT4UnitMsg.state.customLobby!.mutators![0].id).toMatch(
      /^custom-std-[0-9a-f]{12}$/,
    );

    // 7. Re-enable T4, then send enabledCustomUnits: [] -> auto-downgrades T4 -> T3 AND keeps custom-std-* mounted
    const reEnableT4 = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.tierStart?.tier === 't4',
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: [...TIER_START_REQUIRED_T4_UNITS],
        tierStart: { tier: 't4', ecoScale: 1.5 },
      }),
    );
    await reEnableT4;

    const clearUnitsOnT4 = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.tierStart?.tier === 't3',
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: [],
      }),
    );
    const clearedOnT4Msg = await clearUnitsOnT4;
    if (clearedOnT4Msg.type !== 'room_state') {
      throw new Error('expected room_state');
    }
    expect(clearedOnT4Msg.state.customLobby?.enabledCustomUnits).toBeUndefined();
    expect(clearedOnT4Msg.state.customLobby?.mutators).toHaveLength(1);
    expect(clearedOnT4Msg.state.customLobby!.mutators![0].id).toMatch(
      /^custom-std-[0-9a-f]{12}$/,
    );

    // 8. Clearing tierStart: null while custom units remain enabled transitions custom-std-* -> custom-units-*
    const withUnitAndTier = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.tierStart?.tier === 't2' &&
        m.state.customLobby?.enabledCustomUnits?.includes('zzz_test_arc_spire') ===
          true,
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: ['zzz_test_arc_spire'],
        tierStart: { tier: 't2', ecoScale: 1.0 },
      }),
    );
    const withUnitMsg = await withUnitAndTier;
    if (withUnitMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(withUnitMsg.state.customLobby!.mutators![0].id).toMatch(
      /^custom-std-[0-9a-f]{12}$/,
    );

    const clearTierKeepUnits = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.tierStart === undefined &&
        m.state.customLobby?.mutators?.[0]?.id.startsWith('custom-units-') ===
          true,
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        tierStart: null,
      }),
    );
    const unitsOnlyMsg = await clearTierKeepUnits;
    if (unitsOnlyMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(unitsOnlyMsg.state.customLobby?.enabledCustomUnits).toEqual([
      'zzz_test_arc_spire',
    ]);
    const unitsOnlySpec = unitsOnlyMsg.state.customLobby!.mutators![0];
    expect(unitsOnlySpec.id).toMatch(/^custom-units-[0-9a-f]{12}$/);
    const unitsOnlyDl = await fetch(
      `${baseUrl}${unitsOnlySpec.downloadUrl}?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(unitsOnlyDl.status).toBe(200);
    const unitsOnlyEntries = JSON.parse(
      execFileSync(
        'python3',
        [
          '-c',
          'import io, json, sys, zipfile; zf=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); print(json.dumps(sorted(zf.namelist())))',
        ],
        { input: Buffer.from(await unitsOnlyDl.arrayBuffer()), encoding: 'utf8' },
      ),
    ) as string[];
    expect(unitsOnlyEntries).toContain('units/zzz_test_arc_spire.lua');
    expect(unitsOnlyEntries).not.toContain('luarules/gadgets/zzz_tier_start.lua');
  });

  it('enforces startBranch permissions, T3/T4 sea guard, auto-coercion, and POST /api/presets tierStart persistence', async () => {
    const { baseUrl, wsBaseUrl } = await startCustomTestApp();

    const createRes = await fetch(`${baseUrl}/api/rooms/custom`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        passcode: 'branch-pass',
        hostName: 'BranchHost',
        mapName: 'Supreme Isthmus v2.1',
        tierStart: { tier: 't2', ecoScale: 1.0 },
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
      memberId: string;
      state: RoomState;
    };
    expect(created.state.customLobby?.tierStart).toEqual({
      tier: 't2',
      ecoScale: 1.0,
    });
    expect(created.state.customLobby?.mutators?.[0]?.id).toMatch(
      /^custom-std-[0-9a-f]{12}$/,
    );

    const joinRes = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        passcode: 'branch-pass',
        displayName: 'GuestPlayer',
      }),
    });
    expect(joinRes.status).toBe(200);
    const joined = (await joinRes.json()) as {
      memberId: string;
      joinToken: string;
      state: RoomState;
    };
    const guestSlotNum = joined.state.slots.find(
      (s) => s.claimedByMemberId === joined.memberId,
    )!.playerNum;

    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    const guestWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${joined.joinToken}`,
    );
    cleanups.push(() => hostWs.ws.close());
    cleanups.push(() => guestWs.ws.close());
    await hostWs.waitForMessage((m) => m.type === 'room_state');
    await guestWs.waitForMessage((m) => m.type === 'room_state');

    // Host adds a bot with startBranch: 'sea' at T2
    const botAdded = hostWs.waitNextMessage(
      (m) => m.type === 'room_state' && m.state.slots.length === 3,
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'add_ai_slot',
        allyTeamId: 1,
        aiShortName: 'BARb',
        startBranch: 'sea',
      }),
    );
    const botAddedMsg = await botAdded;
    if (botAddedMsg.type !== 'room_state') throw new Error('expected room_state');
    const botSlot = botAddedMsg.state.slots.find((s) => s.mode === 'ai')!;
    expect(botSlot.startBranch).toBe('sea');

    // Guest sets their own slot's startBranch to 'sea' at T2
    const guestUpdated = guestWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.find((s) => s.playerNum === guestSlotNum)?.startBranch ===
          'sea',
    );
    guestWs.ws.send(
      JSON.stringify({
        type: 'update_slot_settings',
        playerNum: guestSlotNum,
        startBranch: 'sea',
      }),
    );
    await guestUpdated;

    // Non-host guest cannot edit host's slot or bot's slot startBranch
    const errHostSlot = guestWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'FORBIDDEN',
    );
    guestWs.ws.send(
      JSON.stringify({
        type: 'update_slot_settings',
        playerNum: 0,
        startBranch: 'bots',
      }),
    );
    await errHostSlot;

    const errBotSlot = guestWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'FORBIDDEN',
    );
    guestWs.ws.send(
      JSON.stringify({
        type: 'update_slot_settings',
        playerNum: botSlot.playerNum,
        startBranch: 'air',
      }),
    );
    await errBotSlot;

    // Host switches T2 -> T3: 'sea' slots auto-coerce to 'auto'
    const coerced = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.tierStart?.tier === 't3',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        tierStart: { tier: 't3', ecoScale: 1.5 },
      }),
    );
    const coercedMsg = await coerced;
    if (coercedMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(
      coercedMsg.state.slots.find((s) => s.playerNum === guestSlotNum)
        ?.startBranch,
    ).toBe('auto');
    expect(
      coercedMsg.state.slots.find((s) => s.mode === 'ai')?.startBranch,
    ).toBe('auto');

    // Setting 'sea' at T3 fails for both update_slot_settings and add_ai_slot
    const seaReject1 = guestWs.waitNextMessage((m) => m.type === 'error');
    guestWs.ws.send(
      JSON.stringify({
        type: 'update_slot_settings',
        playerNum: guestSlotNum,
        startBranch: 'sea',
      }),
    );
    await seaReject1;

    const seaReject2 = hostWs.waitNextMessage((m) => m.type === 'error');
    hostWs.ws.send(
      JSON.stringify({
        type: 'add_ai_slot',
        allyTeamId: 1,
        aiShortName: 'BARb',
        startBranch: 'sea',
      }),
    );
    await seaReject2;

    // POST /api/presets forwards tierStart (including null vs object) and bots[].startBranch
    const saveRes = await fetch(`${baseUrl}/api/presets`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        name: 'Tier Start Preset',
        modOptions: { startmetal: '1000' },
        tierStart: { tier: 't3', ecoScale: 1.5 },
        bots: [{ allyTeamId: 1, aiShortName: 'BARb', startBranch: 'air' }],
      }),
    });
    expect(saveRes.status).toBe(201);
    const savedBody = (await saveRes.json()) as { preset: LobbyPreset };
    expect(savedBody.preset.tierStart).toEqual({ tier: 't3', ecoScale: 1.5 });
    expect(savedBody.preset.bots?.[0]?.startBranch).toBe('air');

    const saveNullRes = await fetch(`${baseUrl}/api/presets`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        name: 'Tier Start Null Preset',
        modOptions: { startmetal: '1000' },
        tierStart: null,
      }),
    });
    expect(saveNullRes.status).toBe(201);
    const savedNullBody = (await saveNullRes.json()) as { preset: LobbyPreset };
    expect(savedNullBody.preset.tierStart).toBeNull();
  });

  it('serializes Tier Start modOptions, disables quick_start non-destructively, and rejects Tier Start in MOBA mode', async () => {
    const rm = new RoomManager();
    const created = rm.createCustomRoom({
      passcode: 'ts-script',
      hostName: 'Host',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: 'Supreme Isthmus v2.1',
      modOptions: { quick_start: 'enabled', startmetal: '1000' },
      tierStart: { tier: 't3', ecoScale: 1.75 },
      initialBots: [
        { allyTeamId: 1, aiShortName: 'BARb', startBranch: 'vehicles' },
        { allyTeamId: 1, aiShortName: 'BARb' },
      ],
    });
    rm.updateSlotSettings(created.roomId, created.memberId, {
      startBranch: 'air',
    });

    const plan = rm.buildCustomLaunchPlan(created.roomId);
    expect(plan.customScriptInput.modOptions.zzz_tier_start_tier).toBe('t3');
    expect(plan.customScriptInput.modOptions.zzz_tier_start_eco_scale).toBe(
      '1.75',
    );
    expect(plan.customScriptInput.modOptions.zzz_tier_start_team_branches).toBe(
      '0:air,1:vehicles,2:auto',
    );
    expect(plan.customScriptInput.modOptions.quick_start).toBe('disabled');

    // Stored customLobby.modOptions.quick_start was NOT mutated
    expect(rm.getRoomState(created.roomId).customLobby?.modOptions.quick_start).toBe(
      'enabled',
    );

    // Clearing tierStart restores quick_start: 'enabled' and removes zzz_tier_start_*
    rm.updateCustomConfig(created.roomId, created.memberId, {
      tierStart: null,
    });
    const planAfterClear = rm.buildCustomLaunchPlan(created.roomId);
    expect(planAfterClear.customScriptInput.modOptions.quick_start).toBe(
      'enabled',
    );
    expect(
      planAfterClear.customScriptInput.modOptions.zzz_tier_start_tier,
    ).toBeUndefined();
    expect(
      planAfterClear.customScriptInput.modOptions.zzz_tier_start_eco_scale,
    ).toBeUndefined();
    expect(
      planAfterClear.customScriptInput.modOptions.zzz_tier_start_team_branches,
    ).toBeUndefined();

    // MOBA mode rejects tierStart on createCustomRoom and updateCustomConfig
    expect(() =>
      rm.createCustomRoom({
        passcode: 'moba-ts',
        engineVersion: '2026.09.03',
        gameType: 'Beyond All Reason test-1',
        mapName: MOBA_MAP_NAME,
        gameMode: 'moba',
        tierStart: { tier: 't2', ecoScale: 1 },
      }),
    ).toThrowError(RoomError);

    const moba = rm.createCustomRoom({
      passcode: 'moba-ts-2',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: MOBA_MAP_NAME,
      gameMode: 'moba',
    });
    expect(() =>
      rm.updateCustomConfig(moba.roomId, moba.memberId, {
        tierStart: { tier: 't2', ecoScale: 1 },
      }),
    ).toThrowError(RoomError);
  });
});
