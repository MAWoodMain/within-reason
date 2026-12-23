import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { createServerApp } from '../src/index.js';

afterEach(() => { vi.unstubAllEnvs(); });

it.each([undefined, 'true'])('serves full desktop downloads and byte ranges before sign-in, keeping launcher and account gates (launcher visibility %s)', async setting => {
  vi.stubEnv('WITHIN_REASON_SHOW_LIGHTWEIGHT_LAUNCHER', setting);
  mkdirSync('.test-sandbox', {recursive:true});
  const dir = mkdtempSync(path.resolve('.test-sandbox', 'downloads-'));
  const web = path.join(dir, 'web');
  mkdirSync(path.join(web, 'desktop'), {recursive:true});
  writeFileSync(path.join(web, 'index.html'), 'lobby');
  writeFileSync(path.join(web, 'desktop', 'update.json'), '{"signature":"test"}');
  const files = ['Within-Reason-0.2.0-beta.1-win-x64.exe', 'Within-Reason-0.2.0-beta.1-linux-x86_64.AppImage'];
  for (const file of files) writeFileSync(path.join(web, 'desktop', file), 'installer');
  const app = createServerApp({
    hostSecret: 'test', staticDir: web, assetCacheDir: dir, metricsDbPath: ':memory:',
    archiveDir: path.join(dir,'archive'), accounts: {file:path.join(dir,'accounts.sqlite'),send:async () => {}},
  });
  try {
    app.server.listen(0,'127.0.0.1');
    await once(app.server,'listening');
    const base = 'http://127.0.0.1:' + (app.server.address() as AddressInfo).port;
    const feed = await fetch(base+'/desktop/update.json');
    expect(feed.headers.get('cache-control')).toBe('no-store');
    expect(feed.headers.get('content-type')).toContain('application/json');
    expect(await feed.json()).toEqual({signature:'test'});
    for (const file of files) {
      const response = await fetch(base+'/desktop/'+file);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-disposition')?.replaceAll('"', '')).toBe('attachment; filename=' + file);
      expect(await response.text()).toBe('installer');
      const partial = await fetch(base+'/desktop/'+file,{headers:{Range:'bytes=2-4'}});
      expect(partial.status).toBe(206);
      expect(await partial.text()).toBe('sta');
    }
    expect((await fetch(base+'/desktop/missing.exe')).status).toBe(404);
    expect((await fetch(base+'/downloads/within-reason-launcher-linux-amd64')).status).toBe(401);
    expect(await (await fetch(base+'/api/auth/status')).json()).toMatchObject({authenticated:false,downloadsUnlocked:false,showLightweightLauncher:setting === 'true'});
  } finally {
    await app.close();
    rmSync(dir, {recursive:true,force:true});
  }
});
