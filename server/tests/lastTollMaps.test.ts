import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { LAST_TOLL_MAPS, PIER_MAP, type LaunchPayload } from '@within-reason/shared';
import { createServerApp } from '../src/index.js';
import { managedMapForMatch, mountManagedMap } from '../src/orchestrator/matchRunner.js';
import { connectWs } from './fixtures/customRoom.js';

it('mounts only the pinned archive for each campaign mission in its isolation directory', () => {
  const dir = mkdtempSync(join(tmpdir(), 'last-toll-mount-'));
  try {
    for (const [index, map] of LAST_TOLL_MAPS.entries()) {
      const mission = String(index + 1);
      expect(managedMapForMatch('lasttoll', map.name, mission)).toEqual(map);
      expect(managedMapForMatch('lasttoll', map.name, index === 0 ? '2' : '1')).toBeUndefined();
      expect(managedMapForMatch('standard', map.name, mission)).toBeUndefined();
      const isolated = join(dir, mission);
      mountManagedMap(isolated, map);
      expect(readdirSync(join(isolated, 'maps'))).toEqual([map.fileName]);
      const bytes = readFileSync(join(isolated, 'maps', map.fileName));
      expect(bytes.length).toBeGreaterThan(0);
      expect(bytes.length).toBeLessThanOrEqual(100 * 1024 * 1024);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(map.sha256);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('gates launch by client version and restricts downloads to the active map and room members', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'last-toll-download-'));
  const app = createServerApp({
    barDataDir: dir, assetCacheDir: dir, hostSecret: 'last-toll-map-test',
    matchController: { async startMatch() {}, async stopMatch() {} },
  });
  try {
    await new Promise<void>((resolve, reject) => {
      app.server.once('error', reject);
      app.server.listen(0, '127.0.0.1', resolve);
    });
    const { port } = app.server.address() as { port: number };
    const selected = LAST_TOLL_MAPS[3];
    const { roomId, hostToken } = app.roomManager.createCustomRoom({
      gameMode: 'lasttoll', mapName: selected.name, modOptions: { lt_mission: '4' },
      engineVersion: '2026.09.03', gameType: 'Beyond All Reason test-1',
    });
    app.roomManager.beginMatchAttempt(roomId, 8452, 'test-last-toll-map');
    app.roomManager.updateMatchStatus(roomId, 'WAITING_FOR_CLIENTS');
    const base = `http://127.0.0.1:${port}`;
    const headers = { authorization: `Bearer ${hostToken}` };
    const launch = (version: string) => fetch(`${base}/api/rooms/${roomId}/launch`, {
      headers: { ...headers, 'x-within-reason-launcher-version': version },
    });
    const lobby = await connectWs(`ws://127.0.0.1:${port}/ws?room=${roomId}&token=${hostToken}`);
    const rejected = await launch('0.4.0');
    expect(rejected.status).toBe(426);
    expect(await rejected.json()).toMatchObject({
      error: 'LAUNCHER_UPDATE_REQUIRED',
      minRecommendedVersion: '0.5.0',
      feature: 'The Forty-First Answer mission maps',
      mapName: selected.name,
      message: expect.stringContaining('Settings → Desktop → Updates'),
    });
    expect(await lobby.waitForMessage(msg => msg.type === 'launcher_handshake')).toMatchObject({
      blockedMap: selected.name, outdated: true, launcherVersion: '0.4.0', minRecommendedVersion: '0.5.0',
    });
    const response = await launch('0.5.0');
    expect(response.status).toBe(200);
    expect(await lobby.waitForMessage(msg => msg.type === 'launcher_handshake' && !msg.outdated))
      .not.toHaveProperty('blockedMap');
    lobby.ws.close();
    const payload = await response.json() as LaunchPayload;
    expect(payload.managedMap).toMatchObject(selected);
    const url = base + payload.managedMap!.downloadUrl;
    expect((await fetch(url)).status).toBe(401);
    for (const other of [PIER_MAP, LAST_TOLL_MAPS[0]]) {
      expect((await fetch(new URL(other.fileName, url), { headers })).status).toBe(404);
    }
    const download = await fetch(url, { headers });
    expect(download.status).toBe(200);
    expect(createHash('sha256').update(Buffer.from(await download.arrayBuffer())).digest('hex'))
      .toBe(selected.sha256);
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 15_000);
