import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { campaignOrders } from '../src/archive/campaignOrders.js';

const script = '[game]{gametype=The Forty-First Answer lasttoll-v2;mapname=The Switchback 1.0;[modoptions]{lt_enabled=1;lt_mission=2;}}';

function demo(packets: Buffer[], text = script) {
  const h = Buffer.alloc(352);
  h.write('spring demofile');
  h.write('2026.09.03', 24);
  h.writeUInt32LE(5, 16);
  h.writeUInt32LE(352, 20);
  const stream = Buffer.concat(packets.map(p => {
    const c = Buffer.alloc(8);
    c.writeUInt32LE(p.length, 4);
    return Buffer.concat([c, p]);
  }));
  h.writeUInt32LE(Buffer.byteLength(text), 304);
  h.writeUInt32LE(stream.length, 308);
  return gzipSync(Buffer.concat([h, Buffer.from(text), stream]));
}

function single(op: number, id: number, params: number[] = []) {
  const first = op === 11 ? 17 : op === 76 ? 25 : 21;
  const p = Buffer.alloc(first + 4 * params.length);
  p[0] = op;
  p.writeUInt16LE(p.length, 1);
  p[3] = op === 11 ? 12 : 16;
  p.writeInt32LE(id, op === 11 ? 4 : 8);
  p.writeUInt32LE(params.length, op === 11 ? 13 : 17);
  params.forEach((x, i) => p.writeFloatLE(x, first + 4 * i));
  return p;
}

function batch(count: number) {
  const p = Buffer.alloc(17);
  p[0] = 15;
  p.writeUInt16LE(17, 1);
  p.writeInt32LE(-52, 6);
  p.writeUInt16LE(count, 15);
  return p;
}

it('projects build intents from direct, AI, tracked, inserted and batched orders without a statistics footer', async () => {
  const mixed = Buffer.alloc(43);
  mixed[0] = 15;
  mixed.writeUInt16LE(mixed.length, 1);
  mixed[10] = 255;
  mixed.writeUInt16LE(65535, 11);
  mixed.writeUInt16LE(2, 15);
  mixed.writeInt32LE(-7, 17);
  mixed.writeInt32LE(1, 24);
  mixed.writeUInt16LE(3, 29);
  mixed.writeFloatLE(-82, 35);
  const input = demo([
    Buffer.from([2]), single(11, -21, [23, 42, 56]), single(11, 10),
    Buffer.from([1, 30, 0, 0, 0]), single(14, 1, [0, -64, 0]), single(76, -12),
    batch(2), mixed, single(11, -65536), single(14, 1, [0, -2.5, 0]),
  ]);
  expect(await campaignOrders(input, 2)).toEqual({
    frames: 31, skipped: 2,
    orders: [[0, 1, 21], [30, 2, 64], [30, 2, 12], [30, 3, 52], [30, 3, 52], [30, 3, 7], [30, 3, 82]],
  });
});

it('rejects other modes, maps and missions', async () => {
  for (const text of [
    script.replace('The Forty-First Answer', 'Other'), script.replace('The Switchback', 'Other'),
    script.replace('lt_enabled=1', 'lt_enabled=0'), script.replace('lt_mission=2', 'lt_mission=1'),
  ]) {
    await expect(campaignOrders(demo([single(11, -1)], text), 2)).rejects.toThrow();
  }
});

it('bounds command lengths, expanded order counts and input sizes', async () => {
  const corrupt = single(11, -1);
  corrupt.writeUInt32LE(1, 13);
  await expect(campaignOrders(demo([corrupt]), 2)).rejects.toThrow();
  await expect(campaignOrders(demo([batch(65535), batch(65535)]), 2)).rejects.toThrow();
  await expect(campaignOrders(Buffer.alloc(16 * 1024 * 1024 + 1), 2)).rejects.toThrow();
});
