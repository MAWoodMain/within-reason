#!/usr/bin/env node
// Offline operator tool. Never write into a source archive or replace a file.
import { open, readFile, stat } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { maskReplayForLocalPlayback, sanitizeReplay } from '../server/dist/src/analyzer/sanitizeReplay.js';
import { parseSdfzBuffer } from '../server/dist/src/analyzer/sdfzParser.js';
import { tacticalReplay } from '../server/dist/src/archive/diagnostics.js';

export async function redactReplay(kind, source, target) {
  const playback = kind === '--local-playback';
  const binary = playback || kind === '--experimental-demo';
  const extension = playback ? '.private.sdfz' : binary ? '.redacted.sdfz' : '.tactics.json';
  if ((!binary && kind !== '--tactics') || !source?.endsWith('.sdfz') ||
      !target?.endsWith(extension)) {
    throw Error('Invalid input or output type');
  }
  const info = await stat(source);
  if (!info.isFile() || info.size > 64 * 1024 * 1024) throw Error('Unsupported replay');
  const input = await readFile(source);
  let data;
  if (binary) {
    data = playback ? await maskReplayForLocalPlayback(input) : await sanitizeReplay(input);
    const preview = await parseSdfzBuffer(data);
    if (preview.preview.timelineEvents.some(event => event.type === 'chat' || event.type === 'ping') ||
        preview.summary.players.some(player => !/^Pilot_[0-9]+$/.test(player.name))) {
      throw Error('Unexpected player or message');
    }
  } else {
    data = JSON.stringify(await tacticalReplay(input)) + '\n';
  }
  const file = await open(target, 'wx', 0o600);
  try {
    await file.writeFile(data);
  } finally { await file.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const usage = 'Use --tactics input.sdfz output.tactics.json, --local-playback input.sdfz output.private.sdfz or --experimental-demo input.sdfz output.redacted.sdfz';
  if (process.argv[2] === '--help') console.log(usage);
  else {
    try {
      if (process.argv.length !== 5) throw Error();
      await redactReplay(...process.argv.slice(2));
      console.log('Private derivative created. Keep it local. The original is unchanged.');
      if (process.argv[2] === '--local-playback') {
        console.warn('Treat this file as personal data. Game dates, Lua and settings may contain identifying details.');
      } else if (process.argv[2] === '--experimental-demo') {
        console.warn('Experimental only. Removing game messages can change simulation outcomes.');
      }
    } catch {
      console.error('Export failed. Check file support, permissions and that the destination is new. ' + usage);
      process.exitCode = 1;
    }
  }
}
