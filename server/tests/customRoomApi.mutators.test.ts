import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type LobbyPreset,
  type RoomState,
} from '@within-reason/shared';
import { type MatchControllerContext } from '../src/index.js';
import { MutatorService } from '../src/mutators/index.js';
import {
  HOST_SECRET,
  connectWs,
  cleanups,
  startCustomTestApp,
} from './fixtures/customRoom.js';

describe('Custom lobby mutators', () => {
  it('lists mutators catalog, enables mutator via WS, serves authenticated .sdz with matching SHA-256, and forwards customMutatorArchives on start_match', async () => {
    const startedContexts: MatchControllerContext[] = [];
    const { baseUrl, wsBaseUrl } = await startCustomTestApp({
      matchController: {
        async startMatch(ctx) {
          startedContexts.push(ctx);
        },
        async stopMatch() {},
      },
    });

    // Unauthenticated catalog checks fail 401
    const unauthMut = await fetch(`${baseUrl}/api/catalog/mutators`);
    expect(unauthMut.status).toBe(401);
    const unauthCustomUnits = await fetch(`${baseUrl}/api/catalog/custom-units`);
    expect(unauthCustomUnits.status).toBe(401);

    // Authenticated catalog exposes standalone custom units (and mode filtering)
    const catRes = await fetch(`${baseUrl}/api/catalog/mutators`, {
      headers: { 'x-host-secret': HOST_SECRET },
    });
    expect(catRes.status).toBe(200);
    const catBody = (await catRes.json()) as {
      units: Array<{ id: string; modes?: string[] }>;
      mutators: Array<{ id: string; kind?: string; units: Array<{ id: string }> }>;
    };
    expect(catBody.units.length).toBeGreaterThanOrEqual(4);
    expect(catBody.units.map((u) => u.id)).toContain('zzz_test_arc_spire');
    expect(catBody.units.map((u) => u.id)).toContain('zzz_test_prism_tank');

    const stdUnitsRes = await fetch(
      `${baseUrl}/api/catalog/custom-units?mode=standard`,
      { headers: { 'x-host-secret': HOST_SECRET } },
    );
    expect(stdUnitsRes.status).toBe(200);
    const stdUnitsBody = (await stdUnitsRes.json()) as {
      units: Array<{ id: string }>;
    };
    expect(stdUnitsBody.units.map((u) => u.id)).toContain('zzz_test_prism_tank');
    expect(stdUnitsBody.units.map((u) => u.id)).toContain('zzz_test_arc_spire');

    const mobaUnitsRes = await fetch(
      `${baseUrl}/api/catalog/custom-units?mode=moba`,
      { headers: { 'x-host-secret': HOST_SECRET } },
    );
    expect(mobaUnitsRes.status).toBe(200);
    const mobaUnitsBody = (await mobaUnitsRes.json()) as {
      units: Array<{ id: string }>;
    };
    expect(mobaUnitsBody.units.map((u) => u.id)).toContain('zzz_test_arc_spire');
    expect(mobaUnitsBody.units.map((u) => u.id)).not.toContain('zzz_test_prism_tank');

    const badModeRes = await fetch(
      `${baseUrl}/api/catalog/custom-units?mode=bogus`,
      { headers: { 'x-host-secret': HOST_SECRET } },
    );
    expect(badModeRes.status).toBe(400);

    // Create custom room
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        passcode: 'mut-pass',
        hostName: 'HostOne',
        mapName: 'AcidicQuarry 5.17',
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

    // Enable standalone custom units via update_custom_config.enabledCustomUnits
    const updatedPromise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        (m.state.customLobby?.mutators?.length ?? 0) === 1,
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: ['zzz_test_arc_spire', 'zzz_test_prism_tank'],
      }),
    );
    const updatedMsg = await updatedPromise;
    if (updatedMsg.type !== 'room_state') throw new Error('expected room_state');
    const mutSpec = updatedMsg.state.customLobby!.mutators![0];
    expect(mutSpec.id).toMatch(/^custom-units-[0-9a-f]{12}$/);
    expect(mutSpec.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(mutSpec.downloadUrl).toBe(
      `/api/rooms/${created.roomId}/mutators/${mutSpec.id}.sdz`,
    );

    // Unauthenticated download returns 401
    const unauthDl = await fetch(`${baseUrl}${mutSpec.downloadUrl}`);
    expect(unauthDl.status).toBe(401);

    // Authenticated download returns exact bytes matching sha256
    const dlRes = await fetch(
      `${baseUrl}${mutSpec.downloadUrl}?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(dlRes.status).toBe(200);
    const sdzBuf = Buffer.from(await dlRes.arrayBuffer());
    expect(sdzBuf.subarray(0, 2).toString('ascii')).toBe('PK');
    const crypto = await import('node:crypto');
    const gotSha = crypto.createHash('sha256').update(sdzBuf).digest('hex');
    expect(gotSha).toBe(mutSpec.sha256);

    // start_match forwards customMutatorArchives to matchController
    const statusPromise = helper.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    helper.ws.send(JSON.stringify({ type: 'start_match' }));
    await statusPromise;
    expect(startedContexts.length).toBe(1);
    expect(startedContexts[0].customMutatorArchives).toHaveLength(1);
    expect(startedContexts[0].customMutatorArchives![0].fileName).toBe(
      mutSpec.fileName,
    );
    expect(startedContexts[0].customMutatorArchives![0].gameType).toBe(
      mutSpec.gameType,
    );

    // LaunchPayload includes mutators[] while match is active
    const launchRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/launch?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(launchRes.status).toBe(200);
    const launchBody = (await launchRes.json()) as {
      mutators?: Array<{ id: string; sha256: string }>;
    };
    expect(launchBody.mutators?.[0]?.id).toBe(mutSpec.id);
    expect(launchBody.mutators?.[0]?.sha256).toBe(mutSpec.sha256);

    const stoppedPromise = helper.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'STOPPED',
    );
    helper.ws.send(JSON.stringify({ type: 'stop_match' }));
    await stoppedPromise;
    helper.ws.close();

    // MOBA room rejects standard-only custom unit on create and WS update, allows moba-tagged unit
    const badMobaCreate = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        gameMode: 'moba',
        passcode: 'moba-pass',
        hostName: 'MobaHost',
        enabledCustomUnits: ['zzz_test_prism_tank'],
      }),
    });
    expect(badMobaCreate.status).toBe(400);

    const okMobaCreate = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        gameMode: 'moba',
        passcode: 'moba-pass',
        hostName: 'MobaHost',
        enabledCustomUnits: ['zzz_test_arc_spire'],
      }),
    });
    expect(okMobaCreate.status).toBe(201);
    const mobaCreated = (await okMobaCreate.json()) as {
      roomId: string;
      hostToken: string;
    };
    const mobaWs = await connectWs(
      `${wsBaseUrl}/ws?room=${encodeURIComponent(mobaCreated.roomId)}&token=${encodeURIComponent(mobaCreated.hostToken)}`,
    );
    await mobaWs.waitForMessage((m) => m.type === 'room_state');
    const wsErrPromise = mobaWs.waitNextMessage((m) => m.type === 'error');
    mobaWs.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: ['zzz_test_prism_tank'],
      }),
    );
    const wsErr = await wsErrPromise;
    expect(wsErr.type).toBe('error');
    if (wsErr.type === 'error') {
      expect(wsErr.code).toBe('INVALID_MUTATOR');
      expect(wsErr.message).toMatch(/not enabled for game mode "moba"/i);
    }
    mobaWs.ws.close();
  });

  it('supports granular enabledCustomUnits via WS update_custom_config, serves composed .sdz, and persists in POST /api/presets', async () => {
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
        passcode: 'units-pass',
        hostName: 'UnitsHost',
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

    const updatedPromise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        (m.state.customLobby?.enabledCustomUnits?.length ?? 0) === 2,
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: [
          ' zzz_test_arc_spire ',
          'zzz_test_prism_tank',
          'zzz_test_arc_spire',
        ],
      }),
    );
    const updatedMsg = await updatedPromise;
    if (updatedMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(updatedMsg.state.customLobby?.enabledCustomUnits).toEqual([
      'zzz_test_arc_spire',
      'zzz_test_prism_tank',
    ]);
    expect(updatedMsg.state.customLobby?.mutators).toHaveLength(1);
    const mutSpec = updatedMsg.state.customLobby!.mutators![0];
    expect(mutSpec.id.startsWith('custom-units-')).toBe(true);
    expect(mutSpec.downloadUrl).toBe(
      `/api/rooms/${created.roomId}/mutators/${mutSpec.id}.sdz`,
    );

    const dlRes = await fetch(
      `${baseUrl}${mutSpec.downloadUrl}?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(dlRes.status).toBe(200);
    const sdzBuf = Buffer.from(await dlRes.arrayBuffer());
    expect(sdzBuf.subarray(0, 2).toString('ascii')).toBe('PK');
    const crypto = await import('node:crypto');
    const gotSha = crypto.createHash('sha256').update(sdzBuf).digest('hex');
    expect(gotSha).toBe(mutSpec.sha256);

    const saveRes = await fetch(`${baseUrl}/api/presets`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        name: 'Granular Units Preset',
        modOptions: { startmetal: '1500' },
        enabledCustomUnits: ['zzz_test_arc_spire', 'zzz_test_prism_tank'],
      }),
    });
    expect(saveRes.status).toBe(201);
    const savedBody = (await saveRes.json()) as { preset: LobbyPreset };
    expect(savedBody.preset.enabledCustomUnits).toEqual([
      'zzz_test_arc_spire',
      'zzz_test_prism_tank',
    ]);

    const statusPromise = helper.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    helper.ws.send(JSON.stringify({ type: 'start_match' }));
    await statusPromise;
    expect(startedContexts).toHaveLength(1);
    expect(startedContexts[0].customMutatorArchives).toHaveLength(1);
    expect(startedContexts[0].customMutatorArchives![0].fileName).toBe(
      mutSpec.fileName,
    );
    expect(startedContexts[0].customMutatorArchives![0].gameType).toBe(
      mutSpec.gameType,
    );

    const stoppedPromise = helper.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'STOPPED',
    );
    helper.ws.send(JSON.stringify({ type: 'stop_match' }));
    await stoppedPromise;
    helper.ws.close();
  });

  it('keeps legacy mutatorIds pack archives intact across gameType re-stamps and start_match', async () => {
    const tmpMutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-legacy-pack-'));
    cleanups.push(() => {
      fs.rmSync(tmpMutDir, { recursive: true, force: true });
    });
    const packDir = path.join(tmpMutDir, 'legacy_pack');
    fs.mkdirSync(path.join(packDir, 'units'), { recursive: true });
    fs.writeFileSync(
      path.join(packDir, 'pack.json'),
      JSON.stringify({
        id: 'legacy_pack',
        name: 'Legacy Pack',
        shortName: 'LGP',
        version: 'v1',
        mutator: 'LegacyPack',
        description: 'Legacy test pack',
        units: [
          {
            id: 'zzz_legacy_bot',
            name: 'Legacy Bot',
            kind: 'unit',
            description: 'Test bot',
          },
        ],
      }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(packDir, 'units', 'zzz_legacy_bot.lua'),
      'return { zzz_legacy_bot = { name = "Legacy Bot", health = 100 } }\n',
      'utf8',
    );

    const legacySvc = new MutatorService({
      mutatorsDirs: [tmpMutDir],
      cacheDir: tmpMutDir,
      quietDiagnostics: true,
    });
    const startedContexts: MatchControllerContext[] = [];
    const { baseUrl, wsBaseUrl } = await startCustomTestApp({
      mutatorService: legacySvc,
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
        passcode: 'legacy-pass',
        hostName: 'LegacyHost',
        mapName: 'Supreme Isthmus v2.1',
        mutatorIds: ['legacy_pack'],
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
      state: RoomState;
    };
    const initialSpec = created.state.customLobby!.mutators![0];
    expect(initialSpec.id).toBe('legacy_pack');

    const helper = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    cleanups.push(() => helper.ws.close());
    await helper.waitForMessage((m) => m.type === 'room_state');

    const restampedPromise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.gameType === 'Beyond All Reason test-999',
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        gameType: 'Beyond All Reason test-999',
      }),
    );
    const restampedMsg = await restampedPromise;
    if (restampedMsg.type !== 'room_state') throw new Error('expected room_state');
    const restampedSpec = restampedMsg.state.customLobby!.mutators![0];
    expect(restampedSpec.id).toBe('legacy_pack');
    expect(restampedSpec.sha256).not.toBe(initialSpec.sha256);

    const waitMatch = helper.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    helper.ws.send(JSON.stringify({ type: 'start_match' }));
    await waitMatch;
    expect(startedContexts).toHaveLength(1);
    expect(startedContexts[0].customMutatorArchives).toHaveLength(1);
    expect(startedContexts[0].customMutatorArchives![0].fileName).toBe(
      restampedSpec.fileName,
    );
    expect(startedContexts[0].customMutatorArchives![0].gameType).toBe(
      restampedSpec.gameType,
    );
  });
});
