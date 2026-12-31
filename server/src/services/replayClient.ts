import http from 'node:http';
import { deserialize, serialize } from 'node:v8';
import { InvalidReplayError, parseSdfzBuffer, type ParsedReplay } from '../analyzer/sdfzParser.js';
import { MatchArchiveService } from '../archive/matchArchiveService.js';

// Private, same-host protocol. Never mount this socket into a game worker or
// expose it over TCP. Only these archive operations can cross the boundary.
export const methods = [
  'publishWorkerArchive', 'expireDiagnostics', 'listMatches', 'getMatchDetail',
  'getMatchFilePath', 'getStorageStats', 'buildMatchBundleZip', 'patchMatch',
  'deleteMatch', 'getAnalyticsSummary', 'upsertInterview', 'historyTelemetry',
  'getPlayerInterview', 'queueAccountMasks', 'waitForArchiveWrites',
] as const satisfies readonly (keyof MatchArchiveService)[];
export type Operation = typeof methods[number] | 'parse' | 'health';
export type Reply = { value: unknown; masks?: [string, 'pending' | 'blocked'][] };

export function invoke(socketPath: string, op: Operation, args: unknown[]): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const body = serialize(args);
    const request = http.request({ socketPath, path: '/v1/' + op, method: 'POST', agent: false,
      headers: { 'Content-Length': body.length }, signal: AbortSignal.timeout(90000) }, response => {
      const chunks: Buffer[] = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => {
        try {
          if (response.statusCode === 400) {
            const { code, message } = deserialize(Buffer.concat(chunks));
            return reject(new InvalidReplayError(code, message));
          }
          if (response.statusCode !== 200) throw Error('Replay service unavailable');
          resolve(deserialize(Buffer.concat(chunks)));
        } catch (error) { reject(error); }
      });
    });
    request.on('error', () => reject(Error('Replay service unavailable')));
    request.end(body);
  });
}

export async function parseReplay(input: Buffer, limit: number): Promise<ParsedReplay> {
  const socket = process.env.WR_REPLAY_SOCKET;
  return socket ? (await invoke(socket, 'parse', [input, limit])).value as ParsedReplay :
    parseSdfzBuffer(input, limit);
}

export function archiveClient(socket: string, config: ConstructorParameters<typeof MatchArchiveService>[0]) {
  const local = new MatchArchiveService(config);
  const unsent = new Set<string>();
  let masks = new Map<string, 'pending' | 'blocked'>();
  let queue = Promise.resolve();
  // Account deletion reserves the IDs synchronously. Flush these before every
  // subsequent read or publication, even after an interrupted RPC. The account
  // DB and on-disk markers recover intent after a restart of either process.
  function run(op: typeof methods[number], args: unknown[]) {
    const result = queue.then(async () => {
      if (unsent.size) {
        const ids = [...unsent];
        const reply = await invoke(socket, 'queueAccountMasks', [ids]);
        masks = new Map(reply.masks);
        for (const id of ids) unsent.delete(id);
      }
      if (op === 'queueAccountMasks') return;
      const reply = await invoke(socket, op, args);
      if (reply.masks) masks = new Map(reply.masks);
      return reply.value;
    });
    queue = result.then(() => {}, () => {});
    return result;
  }
  for (const op of methods) {
    Object.defineProperty(local, op, { value: (...args: unknown[]) => {
      if (op === 'queueAccountMasks') {
        for (const id of args[0] as string[]) unsent.add(id);
        return run(op, args).catch(() => console.warn('[Replay] Mask delivery pending'));
      }
      if (op === 'waitForArchiveWrites') return queue;
      return run(op, args);
    } });
  }
  local.maskStatus = id => unsent.has(id) ? 'pending' : masks.get(id);
  return local;
}
