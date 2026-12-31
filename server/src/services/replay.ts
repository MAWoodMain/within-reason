import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { serialize, deserialize } from 'node:v8';
import { DEFAULT_MAX_DECOMPRESSED_BYTES, InvalidReplayError, parseSdfzBuffer } from '../analyzer/sdfzParser.js';
import { MatchArchiveService, resolveArchiveConfig } from '../archive/matchArchiveService.js';
import { DEFAULT_MAX_REPLAY_BYTES } from '../security/urlGuard.js';
import { lockSlot } from '../games/store.js';
import { methods, type Operation, type Reply } from './replayClient.js';

export async function serveReplay(socket: string, archive: MatchArchiveService) {
  const dir = path.dirname(socket);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (fs.statSync(dir).mode & 0o077) throw Error('Replay socket directory must be private');
  const { lock } = lockSlot(dir, 0, 1);
  archive.recoverAccountMasks([]);
  await archive.init();
  if (fs.existsSync(socket)) {
    if (!fs.lstatSync(socket).isSocket()) throw Error('Unexpected replay socket path');
    fs.unlinkSync(socket);
  }
  let active = 0;
  const server = http.createServer(async (req, res) => {
    const op = req.url?.slice(4) as Operation;
    if (req.method !== 'POST' || !req.url?.startsWith('/v1/') ||
        !['health', 'parse', ...methods].includes(op)) return res.writeHead(404).end();
    if (op === 'health') return res.end(serialize({ value: 'ready' }));
    if (active >= 4) return res.writeHead(503).end();
    active++;
    try {
      const chunks: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > DEFAULT_MAX_REPLAY_BYTES + 1024 * 1024) return res.writeHead(413).end();
        chunks.push(chunk);
      }
      const args = deserialize(Buffer.concat(chunks));
      if (!Array.isArray(args)) throw Error('Invalid arguments');
      const reply: Reply = { value: undefined };
      if (op === 'parse') {
        const [input, limit] = args;
        if (!Buffer.isBuffer(input) || !Number.isSafeInteger(limit) || limit <= 0) throw Error('Invalid replay');
        reply.value = await parseSdfzBuffer(input, Math.min(limit, DEFAULT_MAX_DECOMPRESSED_BYTES));
      } else {
        reply.value = await Reflect.apply(archive[op], archive, args);
        if (op === 'queueAccountMasks' || op === 'publishWorkerArchive') reply.masks = archive.maskSnapshot();
      }
      res.end(serialize(reply));
    } catch (error) {
      if (error instanceof InvalidReplayError) res.writeHead(400).end(serialize({ code: error.code, message: error.message }));
      else res.writeHead(503).end();
    } finally { active--; }
  });
  server.once('close', () => lock.close());
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(socket, resolve));
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const socket = process.env.WR_REPLAY_SOCKET;
  if (!socket) throw Error('Missing private replay socket');
  process.umask(0o077);
  const archive = new MatchArchiveService(resolveArchiveConfig({ dataDir: '/data' }));
  const server = await serveReplay(socket, archive);
  process.once('SIGTERM', () => server.close());
}
