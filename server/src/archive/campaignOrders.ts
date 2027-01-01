import { matchesSetup, type ReplayScope } from '../analyzer/replayScope.js';
import { supportedCampaignEngine } from '../analyzer/campaignHeader.js';
import { LAST_TOLL_MAPS } from '@within-reason/shared';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';

const decompress = promisify(gunzip);
const limit = 16 * 1024 * 1024;
function check(value: unknown): asserts value {
  if (!value) throw Error('Unsupported campaign order stream');
}

// Check the canonical game and modoptions sections only. No script content,
// unit targets, chat or arbitrary parameters are part of the projection.
function verifyMission(script: string, mission: ReplayScope) {
  const fields = new Map<string, string>();
  const path: string[] = [];
  for (const token of script.matchAll(/([^{};]*)([{};])/gy)) {
    const text = token[1].trim();
    if (token[2] === '{') {
      check(/^\[\w+\]$/.test(text) && path.length < 8);
      path.push(text.toLowerCase());
    } else if (token[2] === '}') {
      check(!text && path.length);
      path.pop();
    } else {
      const field = /^(gametype|mapname|lt_enabled|lt_mission)\s*=\s*(.+)$/i.exec(text);
      if (!field) continue;
      const key = field[1].toLowerCase();
      check(!fields.has(key) && path.join('') === (key.startsWith('lt_') ? '[game][modoptions]' : '[game]'));
      fields.set(key, field[2].trim());
    }
  }
  if (typeof mission === 'object') {
    check(!path.length && matchesSetup(mission, fields.get('gametype'), fields.get('mapname')));
    return;
  }
  check(!path.length && /^The Forty-First Answer lasttoll-v[12]$/.test(fields.get('gametype') ?? '') &&
    fields.get('mapname') === LAST_TOLL_MAPS[mission - 1].name &&
    fields.get('lt_enabled') === '1' && fields.get('lt_mission') === String(mission));
}

// Construction intent, not completion. Demo frame numbers include the film.
// Stats after the command stream are optional on interrupted recordings.
export async function campaignOrders(input: Buffer, mission: ReplayScope) {
  check(input.length <= limit);
  if (typeof mission === 'number') check(Number.isInteger(mission) && mission >= 1 && mission <= LAST_TOLL_MAPS.length);
  const raw = await decompress(input, { maxOutputLength: 4 * limit });
  check(raw.length >= 352 && raw.toString('latin1', 0, 16) === 'spring demofile\0' &&
    raw.readUInt32LE(16) === 5 && raw.readUInt32LE(20) === 352 &&
    supportedCampaignEngine(raw));
  let pos = 352 + raw.readUInt32LE(304);
  const end = pos + raw.readUInt32LE(308);
  check(pos <= 352 + 256 * 1024 && pos < end && end <= raw.length);
  verifyMission(raw.toString('utf8', 352, pos), mission);

  const slots = new Map<number, number>();
  const orders: number[][] = [];
  let frame = -1, skipped = 0, commands = 0;
  function order(p: Buffer, id: number, offset: number, n: number) {
    check(++commands <= 1_000_000 && offset + n * 4 <= p.length);
    if (id === 1) { // CMD_INSERT = [queue position, command ID, options, ...]
      if (n < 3) { skipped++; return; }
      id = p.readFloatLE(offset + 4);
    }
    if (!Number.isInteger(id) || id < -65535) { skipped++; return; }
    if (id >= 0) return;
    check(orders.length < 100_000);
    if (!slots.has(p[3])) slots.set(p[3], slots.size + 1);
    orders.push([Math.max(0, frame), slots.get(p[3])!, -id]);
  }

  while (pos < end) {
    check(pos + 8 <= end);
    const len = raw.readUInt32LE(pos + 4);
    pos += 8;
    check(len > 0 && pos + len <= end);
    const p = raw.subarray(pos, pos + len);
    pos += len;
    const op = p[0];
    if (op === 1 || op === 2) {
      check(len === (op === 1 ? 5 : 1));
      frame = op === 1 ? p.readUInt32LE(1) : frame + 1;
      check(frame <= 30 * 86400);
      continue;
    }
    if (op !== 11 && op !== 14 && op !== 15 && op !== 76) continue;
    check(len >= 4 && p.readUInt16LE(1) === len);
    if (op !== 15) {
      const offset = op === 11 ? 17 : op === 76 ? 25 : 21;
      check(len >= offset);
      const n = p.readUInt32LE(op === 11 ? 13 : 17);
      check(offset + 4 * n === len);
      order(p, p.readInt32LE(op === 11 ? 4 : 8), offset, n);
      continue;
    }
    // AICOMMANDS uses sentinel values for fields repeated per order.
    check(len >= 17 && p[5] <= 1);
    const common = p.readInt32LE(6), params = p.readUInt16LE(11);
    let cursor = 15 + 2 * p.readUInt16LE(13);
    check(cursor + 2 <= len);
    const count = p.readUInt16LE(cursor);
    cursor += 2;
    for (let i = 0; i < count; i++) {
      let id = common, n = params;
      if (!common) { check(cursor + 4 <= len); id = p.readInt32LE(cursor); cursor += 4; }
      if (p[10] === 255) cursor++;
      if (params === 65535) { check(cursor + 2 <= len); n = p.readUInt16LE(cursor); cursor += 2; }
      order(p, id, cursor, n);
      cursor += 4 * n;
    }
    check(cursor === len);
  }
  return { frames: frame + 1, orders, skipped };
}
