import { deflateSync, gzipSync, gunzipSync, inflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { sanitizeReplay, maskReplayForLocalPlayback } from '../src/analyzer/sanitizeReplay.js';

function fixture(extra: Buffer[] = []) {
  const script = Buffer.from([
    '[game]', '{', 'hostip=secret;', 'server_match_id=secret;', '[player0]', '{',
    'name=Zephyr;', 'accountid=secret;', 'team=0;', '}', '[modoptions]', '{',
    'tweakdefs=secret;', 'date_year=2026;', 'draft_mode=secret;', 'secret=1;', '}', '}',
  ].join('\n'));
  const compressed = deflateSync(script);
  const setup = Buffer.concat([Buffer.from([52,0,0,0,0]),compressed,Buffer.alloc(132)]);
  setup.writeUInt16LE(setup.length,1);
  setup.writeUInt16LE(compressed.length,3);
  const packets = [
    setup, Buffer.from([6,10,0,...Buffer.from('Zephyr\0')]),
    Buffer.from([75,13,0,1,1,0,...Buffer.from('Breeze\0')]),
    ...[7,32,35,49,54,61].map(op => Buffer.concat([Buffer.from([op]),Buffer.from('secret')])),
    Buffer.from([2]), ...extra, Buffer.from([30,4,0,0]),
  ];
  const stream = Buffer.concat(packets.map(pkt => {
    const chunk = Buffer.alloc(8);
    chunk.writeUInt32LE(pkt.length,4);
    return Buffer.concat([chunk,pkt]);
  }));
  const header = Buffer.alloc(352);
  header.write('spring demofile\0');
  header.write('2026.09.03',24);
  header.write('secret',280);
  for (const [offset,value] of [[16,5],[20,352],[304,script.length],[308,stream.length],
    [328,20],[332,1],[336,4],[340,80],[348,1]]) header.writeUInt32LE(value,offset);
  return gzipSync(Buffer.concat([header,script,stream,Buffer.alloc(5)]));
}

it('rewrites both scripts, aliases late joins, removes opaque messages and preserves frames', async () => {
  const raw = gunzipSync(await sanitizeReplay(fixture()));
  const script = raw.subarray(352,352 + raw.readUInt32LE(304));
  const offset = 352 + script.length + 8;
  const compressed = raw.subarray(offset + 5,offset + 5 + raw.readUInt16LE(offset+3));
  expect(inflateSync(compressed)).toEqual(script);
  expect(script.toString()).toContain('name=Pilot_0;');
  expect(raw.includes('Pilot_1')).toBe(true);
  for (const value of ['secret','Zephyr','Breeze']) expect(raw.includes(value)).toBe(false);
  let pos = offset - 8;
  const codes = [];
  while (pos < raw.length - 5) {
    codes.push(raw[pos+8]);
    pos += raw.readUInt32LE(pos+4)+8;
  }
  expect(codes).toEqual([52,6,75,2,30]);
});

it('rejects unknown packets, malformed game-over teams and unknown trailer content', async () => {
  await expect(sanitizeReplay(fixture([Buffer.from([245])]))).rejects.toThrow();
  await expect(sanitizeReplay(fixture([Buffer.from([30,4,0,6])]))).rejects.toThrow();
  await expect(sanitizeReplay(gzipSync(Buffer.concat([gunzipSync(fixture()),Buffer.from('leak')])))).rejects.toThrow();
});

it('keeps rules and unnamed Lua only in the private local playback mode', async () => {
  const packets = ['Zephyr','Breeze','WR_REPORT:feedback','WR_TELEMETRY:detail','mock-game-rule'].map(value => {
    const packet = Buffer.concat([Buffer.from([50,0,0,0,100,0,0]),Buffer.from(value)]);
    packet.writeUInt16LE(packet.length,1);
    return packet;
  });
  const input = fixture(packets);
  const strict = gunzipSync(await sanitizeReplay(input));
  const local = gunzipSync(await maskReplayForLocalPlayback(input));
  for (const data of [strict, local]) {
    for (const privateValue of ['Zephyr','Breeze','WR_REPORT','WR_TELEMETRY','hostip','accountid']) {
      expect(data.includes(privateValue)).toBe(false);
    }
  }
  for (const marker of ['mock-game-rule','tweakdefs=secret;', 'date_year=2026;']) {
    expect(strict.includes(marker)).toBe(false);
    expect(local.includes(marker)).toBe(true);
  }
  await expect(maskReplayForLocalPlayback(fixture([Buffer.from([50,4,0,1])]))).rejects.toThrow();
});
