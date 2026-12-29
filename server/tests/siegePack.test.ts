import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CUSTOM_FACTIONS, SIEGE_MODE_PACK_ID, TIER_START_CUSTOM_T3_UNITS, TIER_START_REQUIRED_T4_UNITS,
  type LaunchPayload, type RoomState,
} from '@within-reason/shared';

import { createServerApp } from '../src/index.js';
import { MutatorService } from '../src/mutators/index.js';

const gameType = 'Beyond All Reason test-1';

describe('Hell Raptors mode pack', () => {
  let cacheDir: string;
  beforeEach(() => {
    cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-siege-test-'));
  });
  afterEach(() => {
    fs.rmSync(cacheDir, { recursive: true, force: true });
  });

  it('builds identical archives across rooms with T3 and T4 economy, HUD and telemetry', () => {
    const build = (room: string) => new MutatorService({ cacheDir: path.join(cacheDir, room) })
      .buildModeArchiveForGameType(SIEGE_MODE_PACK_ID, gameType, room, [], 'siege');
    const first = build('a');
    const second = build('b');
    expect(first.buffer.equals(second.buffer)).toBe(true);
    expect(first.spec.downloadUrl).not.toBe(second.spec.downloadUrl);
    const files = execFileSync('unzip', ['-Z1', first.archivePath], { encoding: 'utf8' }).split('\n');
    expect(files).toEqual(expect.arrayContaining([
      'luarules/gadgets/zzz_siege_economy.lua',
      'luarules/gadgets/zzz_siege_waves.lua',
      'luaui/widgets/gui_siege_hud.lua',
      'luarules/gadgets/zzz_wr_telemetry.lua',
      'luaui/widgets/gui_wr_bug_report.lua',
    ]));
    expect(files.filter(file => file.startsWith('units/')).sort()).toEqual(
      [...TIER_START_CUSTOM_T3_UNITS, ...TIER_START_REQUIRED_T4_UNITS].map(id => `units/${id}.lua`).sort(),
    );
    expect(files).toContain('luarules/gadgets/zzz_mutator_buildoptions.lua');
    expect(files).not.toContain('pack.json');
    expect(files).not.toContain('luarules/gadgets/zzz_tier_start.lua');
    const rebuilt = new MutatorService({ cacheDir }).buildPackForGameType(SIEGE_MODE_PACK_ID, gameType, 'c');
    expect(rebuilt.spec.id).toBe(SIEGE_MODE_PACK_ID);
    expect(rebuilt.spec.sha256).toBe(first.spec.sha256);
    const info = execFileSync('unzip', ['-p', first.archivePath, 'modinfo.lua'], { encoding: 'utf8' });
    expect(info).toContain(gameType);
    expect(info).toContain('shortName = "BYAR"');
  });

  it('rejects extra units and prevents loading siege as a standard mutator', () => {
    const service = new MutatorService({ cacheDir });
    expect(() => service.buildModeArchiveForGameType(
      SIEGE_MODE_PACK_ID, gameType, 'room', ['zzz_skyfair_clamp'],
    )).toThrow(/not enabled/);
    expect(() => service.buildPackForGameType(
      SIEGE_MODE_PACK_ID, gameType, 'room', 'standard',
    )).toThrow(/requires Hell Raptors/);
  });

  // Packaging and downloading the full Dust Column roster can exceed 5s on CI.
  it('stamps the room and launch payload with the same authenticated archive', async () => {
    const hostSecret = 'test-siege-host';
    const app = createServerApp({
      hostSecret,
      barDataDir: cacheDir,
      assetCacheDir: cacheDir,
      matchController: { async startMatch() {}, async stopMatch() {} },
    });
    try {
      await new Promise<void>(resolve => app.server.listen(0, '127.0.0.1', resolve));
      const { port } = app.server.address() as { port: number };
      const base = `http://127.0.0.1:${port}`;
      const headers = { 'content-type': 'application/json', 'x-host-secret': hostSecret };
      const catalog = await fetch(`${base}/api/catalog/custom-units?mode=siege`, { headers });
      const { units } = await catalog.json() as { units: { id: string }[] };
      expect(units.map(u => u.id)).toEqual(CUSTOM_FACTIONS.map(f => f.commander).sort());
      const create = (enabledCustomUnits?: string[]) => fetch(`${base}/api/rooms/custom`, {
        method: 'POST', headers,
        body: JSON.stringify({
          gameMode: 'siege', gameType, mapName: 'Test Valley', enabledCustomUnits,
          modOptions: { siege_queens: '8' },
        }),
      });
      expect((await create(['zzz_skyfair_clamp'])).status).toBe(400);
      const response = await create(['zzz_column_marshal']);
      expect(response.status).toBe(201);
      const { roomId, hostToken, state } = await response.json() as {
        roomId: string; hostToken: string; state: RoomState;
      };
      expect(state.customLobby).toMatchObject({
        gameMode: 'siege', mapName: 'Test Valley', modOptions: { siege_queens: '8' },
        enabledCustomUnits: ['zzz_column_marshal'],
        mutators: [{ id: expect.stringMatching('^' + SIEGE_MODE_PACK_ID + '-plus-') }],
      });
      app.roomManager.beginMatchAttempt(roomId, 8452, 'test-siege');
      app.roomManager.updateMatchStatus(roomId, 'WAITING_FOR_CLIENTS');
      const token = `?token=${encodeURIComponent(hostToken)}`;
      const launch = await fetch(`${base}/api/rooms/${roomId}/launch${token}`);
      const payload = await launch.json() as LaunchPayload;
      expect(payload.mutators).toEqual(state.customLobby!.mutators);
      const [archive] = payload.mutators!;
      const url = base + archive.downloadUrl;
      expect((await fetch(url)).status).toBe(401);
      const data = await (await fetch(url + token)).arrayBuffer();
      expect(createHash('sha256').update(Buffer.from(data)).digest('hex')).toBe(archive.sha256);
    } finally {
      await app.close();
    }
  }, 15_000);
});
