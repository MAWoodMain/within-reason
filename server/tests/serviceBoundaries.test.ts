import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import { expect, it } from 'vitest';
import { MatchArchiveService } from '../src/archive/matchArchiveService.js';
import { serveReplay } from '../src/services/replay.js';
import { archiveClient, invoke } from '../src/services/replayClient.js';
import { InvalidReplayError } from '../src/analyzer/sdfzParser.js';

it('publishes only through the replay owner and recovers staging after downtime', async () => {
  fs.mkdirSync('.test-sandbox', { recursive: true });
  const root = fs.mkdtempSync('.test-sandbox/replay-');
  const socket = path.resolve(root, 'rpc', 'a.sock');
  const config = { archiveDir: path.resolve(root, 'archive') };
  const start = () => serveReplay(socket, new MatchArchiveService(config));
  const client = archiveClient(socket, config);
  const writer = new MatchArchiveService({ archiveDir: path.join(config.archiveDir, '.workers', 'attempt1') });
  let server = await start();
  try {
    await expect(start()).rejects.toThrow();
    await expect(invoke(socket, 'parse', [Buffer.from('bad'), 1024])).rejects.toBeInstanceOf(InvalidReplayError);
    expect((await invoke(socket, 'health', [])).value).toBe('ready');
    const closed = once(server, 'close');
    server.close();
    await closed;
    await writer.startMatchSession({ matchId: 'demo1', roomId: 'abc', roomMode: 'custom', gameMode: 'td',
      mapName: 'Example', players: [], gameType: 'Test', engineVersion: '2026' });
    await expect(client.publishWorkerArchive('attempt1')).rejects.toThrow();
    await client.queueAccountMasks(['demo1']);
    expect(client.maskStatus('demo1')).toBe('pending');
    server = await start();
    await client.publishWorkerArchive('attempt1');
    await client.publishWorkerArchive('attempt1');
    expect(client.maskStatus('demo1')).toBeUndefined();
    expect((await client.getMatchDetail('demo1'))?.meta.identitiesMasked).toBe(true);
    expect((await client.listMatches()).matches).toHaveLength(1);
    expect(fs.existsSync(writer.archiveDir)).toBe(false);
  } finally {
    if (server.listening) {
      const closed = once(server, 'close');
      server.close();
      await closed;
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
});
