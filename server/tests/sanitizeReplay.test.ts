import { deflateSync, gzipSync, gunzipSync, inflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { sanitizeReplay, maskReplayForLocalPlayback } from '../src/analyzer/sanitizeReplay.js';

function fixture(extra: Buffer[] = [], gameType = 'Hell Raptors siege-v1', options: string[] = []) {
  const script = Buffer.from([
    '[game]', '{', `gametype=${gameType};`, 'hostip=secret;', 'server_match_id=secret;', '[player0]', '{',
    'name=Zephyr;', 'accountid=secret;', 'password=private-password;', 'skill=private-rating;',
    'countrycode=private-region;', 'team=0;', '}', '[modoptions]', '{', ...options,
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
  expect(script.toString()).toContain('gametype=Hell Raptors siege-v1;');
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

it('masks Scavenger Siege recordings with and without custom units and rejects arbitrary labels', async () => {
  for (const game of ['Scavenger Siege scav-v1', 'Scavenger Siege + Custom (012345abcdef) scav-v1']) {
    const masked = gunzipSync(await maskReplayForLocalPlayback(fixture([], game)));
    expect(masked.includes(`gametype=${game};`)).toBe(true);
    expect(masked.includes('Zephyr')).toBe(false);
  }
  await expect(sanitizeReplay(fixture([], 'Scavenger Siege + Custom (Zephyr) scav-v1'))).rejects.toThrow();
});

it('accepts only versioned Reverse Tower Defense pack labels when masking replays', async () => {
  const game = 'Reverse Tower Defense rtd-v1';
  for (const mask of [sanitizeReplay, maskReplayForLocalPlayback]) {
    const masked = gunzipSync(await mask(fixture([], game)));
    expect(masked.includes(`gametype=${game};`)).toBe(true);
    expect(masked.includes('Zephyr')).toBe(false);
    await expect(mask(fixture([], game + ' Zephyr'))).rejects.toThrow();
  }
});

it('masks versioned Arms Race replays and preserves the mode and Legion flags', async () => {
  const game = 'Arms Race armsrace-v1';
  for (const mask of [sanitizeReplay, maskReplayForLocalPlayback]) {
    const masked = gunzipSync(await mask(fixture([], game, ['wr_armsrace=1;', 'experimentallegionfaction=1;'])));
    expect(masked.includes('wr_armsrace=1;')).toBe(true);
    expect(masked.includes('experimentallegionfaction=1;')).toBe(true);
    expect(masked.includes('Zephyr')).toBe(false);
    await expect(mask(fixture([], game + ' Zephyr'))).rejects.toThrow();
  }
  const invalid = gunzipSync(await sanitizeReplay(fixture([], game, [
    'wr_armsrace=secret;', 'experimentallegionfaction=secret;',
  ])));
  expect(invalid.includes('wr_armsrace=')).toBe(false);
  expect(invalid.includes('experimentallegionfaction=')).toBe(false);
});

it('keeps the fixed campaign label and only supported mission settings in redacted recordings', async () => {
  const game = 'The Forty-First Answer lasttoll-v1';
  const options = ['lt_enabled=1;', 'lt_mission=7;', 'lt_enemy_team=2;'];
  for (const mask of [sanitizeReplay, maskReplayForLocalPlayback]) {
    const masked = gunzipSync(await mask(fixture([], game, options)));
    expect(masked.includes(`gametype=${game};`)).toBe(true);
    for (const option of options) expect(masked.includes(option)).toBe(true);
    await expect(mask(fixture([], game + ' Zephyr'))).rejects.toThrow();
  }
  const invalid = gunzipSync(await sanitizeReplay(fixture([], game, ['lt_mission=Zephyr;', 'lt_enemy_team=19;'])));
  expect(invalid.includes('lt_mission=')).toBe(false);
  expect(invalid.includes('lt_enemy_team=')).toBe(false);
});

it('rejects unknown packets, malformed game-over teams and unknown trailer content', async () => {
  await expect(sanitizeReplay(fixture([], 'Hell Raptors siege-v1 secret'))).rejects.toThrow();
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
    for (const privateValue of ['Zephyr','Breeze','WR_REPORT','WR_TELEMETRY','hostip','accountid','private-password','private-rating','private-region']) {
      expect(data.includes(privateValue)).toBe(false);
    }
  }
  for (const marker of ['mock-game-rule','tweakdefs=secret;', 'date_year=2026;']) {
    expect(strict.includes(marker)).toBe(false);
    expect(local.includes(marker)).toBe(true);
  }
  await expect(maskReplayForLocalPlayback(fixture([Buffer.from([50,4,0,1])]))).rejects.toThrow();
});

import fs from 'node:fs/promises';
import path from 'node:path';
import { MatchArchiveService } from '../src/archive/matchArchiveService.js';

it('masks completed and active archives once and protects unsupported originals until repaired', async () => {
  const base = path.resolve('.test-sandbox');
  await fs.mkdir(base, { recursive: true });
  const root = await fs.mkdtemp(path.join(base, 'mask-'));
  try {
    const archiveDir = path.join(root, 'archive');
    const archive = new MatchArchiveService({ archiveDir });
    const demoPath = path.join(root, 'fixture.sdfz');
    const source = fixture();
    const outcome = { status: 'completed' as const, winner: 'Zephyr', detail: 'Zephyr' };
    for (const matchId of ['complete', 'active', 'manual']) {
      await archive.startMatchSession({
        matchId, roomId: 'r', roomMode: 'custom', gameMode: 'td', mapName: 'SpeedMetal',
        engineVersion: '2026.09.03', gameType: 'Tower Defense td-v1',
        players: [{ name: 'Zephyr', isSpectator: false }], rawScript: 'Name=Zephyr;',
      });
      await archive.saveTelemetry(matchId, {
        gameMode: 'td', updatedAt: new Date().toISOString(),
        extra: { player: 'Zephyr' }, waveReached: 11,
      });
      if (matchId === 'active') continue;
      await fs.writeFile(demoPath, matchId === 'manual' ? Buffer.from('unsupported') : source);
      await archive.finalizeMatch(matchId, { demoPath, outcome });
    }
    const queue = archive.queueAccountMasks(['complete','active','manual']);
    expect(archive.maskStatus('complete')).toBe('pending');
    await queue;
    expect(archive.maskStatus('active')).toBe('pending');
    expect(archive.maskStatus('manual')).toBe('blocked');
    expect(await archive.getMatchFilePath('manual','replay')).toBeNull();
    expect(await archive.getMatchDetail('manual')).toBeNull();
    expect(await archive.buildMatchBundleZip('manual')).toBeNull();
    expect(await archive.deleteMatch('manual')).toBe(false);
    expect((await archive.listMatches()).matches.map(m => m.matchId)).toEqual(['complete']);
    const failed = path.join(archiveDir, 'manual','match.sdfz');
    expect(await fs.readFile(failed,'utf8')).toBe('unsupported');
    await fs.writeFile(demoPath, source);
    await archive.finalizeMatch('active',{ demoPath, outcome });
    expect(archive.maskStatus('active')).toBeUndefined();
    for (const id of ['active','complete']) {
      const detail = await archive.getMatchDetail(id);
      expect(detail?.telemetry?.waveReached).toBe(11);
      expect(JSON.stringify(detail)).not.toContain('Zephyr');
      const file = (await archive.getMatchFilePath(id,'replay'))!;
      const before = await fs.readFile(file);
      expect(gunzipSync(before).includes('Zephyr')).toBe(false);
      await archive.queueAccountMasks([id]);
      expect(await fs.readFile(file)).toEqual(before);
      await expect(archive.finalizeMatch(id,{ demoPath, outcome })).rejects.toThrow();
    }
    const retry = new MatchArchiveService({ archiveDir });
    expect(retry.recoverAccountMasks([]).has('manual')).toBe(true);
    await retry.waitForArchiveWrites();
    expect(retry.maskStatus('manual')).toBe('blocked');
    await fs.writeFile(failed, source);
    const repaired = new MatchArchiveService({ archiveDir });
    repaired.recoverAccountMasks([]);
    await repaired.waitForArchiveWrites();
    expect(repaired.maskStatus('manual')).toBeUndefined();
    expect(gunzipSync(await fs.readFile(failed)).includes('Zephyr')).toBe(false);
  } finally { await fs.rm(root,{recursive:true,force:true}); }
});
