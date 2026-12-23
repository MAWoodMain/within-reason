import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { MatchArchiveMeta, MatchTelemetrySnapshot } from '@within-reason/shared';
import { maskReplayForLocalPlayback } from '../analyzer/sanitizeReplay.js';

type Write = (file: string, data: string | Buffer) => Promise<void>;
const digest = (value: Buffer) => createHash('sha256').update(value).digest('hex');

async function readRegular(file: string, limit: number) {
  const stat = await fs.lstat(file).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!stat) return null;
  if (!stat.isFile() || stat.size > limit) throw new Error('Unexpected archive file');
  return fs.readFile(file);
}

// Call under the archive write lock. Record the digest before the atomic replay
// replacement so a restart can distinguish an interrupted write from a retry.
export async function maskArchive(dir: string, meta: MatchArchiveMeta, write: Write) {
  if (!(await fs.lstat(dir)).isDirectory()) throw new Error('Unexpected archive path');
  const file = path.join(dir, 'match.sdfz');
  const replay = await readRegular(file, 256 * 1024 * 1024);
  if (!replay && meta.hasReplay) throw new Error('Missing archived recording');
  // Interrupted copies can be the last usable recording. Keep these blocked
  // for an operator rather than removing a potentially unique file.
  if ((await fs.readdir(dir)).some(name => name.startsWith('.match.sdfz.tmp.'))) {
    throw new Error('Incomplete replay copy');
  }
  if (replay) {
    const checkpoint = path.join(dir, '.masked-replay-sha256');
    if ((await readRegular(checkpoint, 64))?.toString() !== digest(replay)) {
      const masked = await maskReplayForLocalPlayback(replay);
      await write(checkpoint, digest(masked));
      await write(file, masked);
    }
  }

  // Logs and free text can refer to a participant indirectly. The review queue
  // deliberately holds no account identifiers. Mask the whole roster together.
  for (const name of ['dedicated-infolog.txt','script-sanitized.txt','reports.jsonl','interviews.jsonl']) {
    await fs.rm(path.join(dir, name), { force: true });
  }
  const telemetryPath = path.join(dir, 'telemetry.json');
  const telemetry = await readRegular(telemetryPath, 16 * 1024 * 1024);
  if (telemetry) {
    const snapshot: MatchTelemetrySnapshot = JSON.parse(telemetry.toString(), (key, value) =>
      /^(?:account_?id|user_?id|player_?id|session_?id|token|ip|email|password|name|player_?name)$/i.test(key)
        ? undefined : value);
    delete snapshot.extra;
    delete snapshot.outcome;
    if (typeof snapshot.winner === 'string') delete snapshot.winner;
    for (const [i, lane] of (snapshot.laneResults ?? []).entries()) {
      delete lane.playerId;
      lane.playerName = 'Lane_' + i;
    }
    await write(telemetryPath, JSON.stringify(snapshot));
  }

  const updated: MatchArchiveMeta = {
    ...meta, identitiesMasked: true, hasReplay: !!replay, hasTelemetry: !!telemetry,
    hasScript: false, hasInfolog: false, reportCount: 0, interviewCount: 0,
    clientErrorCount: 0, avgFunRating: null, modOptions: {}, outcome: { ...meta.outcome },
    players: meta.players.map((player, i) => ({
      name: 'Pilot_' + i, isSpectator: player.isSpectator,
      teamId: player.teamId, allyTeamId: player.allyTeamId, isAi: player.isAi,
      aiShortName: player.aiShortName, faction: player.faction,
    })),
  };
  delete updated.tags;
  delete updated.adminNotes;
  delete updated.outcome.detail;
  if (typeof updated.outcome.winner === 'string') delete updated.outcome.winner;
  return updated;
}
