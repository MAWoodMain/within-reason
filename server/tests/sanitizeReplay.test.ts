import { deflateSync, gzipSync, gunzipSync, inflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { censorCampaignReplay, sanitizeReplay, maskReplayForLocalPlayback } from '../src/analyzer/sanitizeReplay.js';

function fixture(extra: Buffer[] = [], gameType = 'Hell Raptors siege-v1', options: string[] = []) {
  const script = Buffer.from([
    '[game]', '{', `gametype=${gameType};`, 'hostip=secret;', 'server_match_id=secret;', '[player0]', '{',
    'name=Zephyr;', 'accountid=secret;', 'password=private-password;', 'skill=private-rating;',
    'countrycode=private-region;', 'team=0;', '}', '[modoptions]', '{', ...options,
    'tweakdefs=secret;', 'date_year=2026;', 'draft_mode=secret;', 'secret=1;', '}', '}',
  ].join('\n'));
  return recording(script, extra);
}

function recording(script: Buffer, extra: Buffer[], embedded = script) {
  const compressed = deflateSync(embedded);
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

const campaign = Buffer.from([
  '[game]', '{', 'gametype=The Forty-First Answer lasttoll-v2;', 'mapname=The Switchback 1.0;',
  'autohostip=secret;', 'startpostype=3;', 'fixedrngseed=617;',
  '[player0]', '{', 'name=Zephyr;', 'accountid=secret;', 'team=0;', 'spectator=0;', '}',
  '[team0]', '{', 'side=The Order of the Last Toll;', 'startposx=680;', 'startposz=3400;', '}',
  '[ai0]', '{', 'shortname=NullAI;', 'version=0.1;', 'team=1;', 'name=secret;', 'host=0;',
  '[options]', '{', 'private=secret;', '}', '}',
  '[modoptions]', '{', 'lt_enabled=1;', 'lt_mission=2;', 'lt_enemy_team=1;', 'deathmode=neverend;',
  'ranked_game=0;', 'tweakdefs=secret;', 'date_year=2026;', 'startmetal=123;', '}', '}',
].join('\n'));

function lua(text: string, target = 100, mode = 0) {
  const p = Buffer.concat([Buffer.from([50,0,0,0,target,0,mode]), Buffer.from(text, 'latin1')]);
  p.writeUInt16LE(p.length, 1);
  return p;
}

it('censors both campaign scripts, metadata, late joins, chat and all but exact gameplay LuaRules', async () => {
  const order = Buffer.alloc(29);
  order.set([11, 29, 0, 0, 10]);
  order.writeUInt32LE(3, 13);
  order.writeFloatLE(680, 17);
  order.writeFloatLE(3400, 25);
  const ai = Buffer.from('0e190000ffff280e0b870000ffffff7f000100000000000000', 'hex');
  const batch = Buffer.from('0f2f0000ff000000000028ffff0100280e0200280000000100005caf460a00000003000000484400fd934200805445', 'hex');
  const gameplay = [lua('lt:skip'), Buffer.from([1,0,0,0,0]), Buffer.from([12,6,0,0,1,0]),
    order, Buffer.from([2]), ai, batch, lua('lt:act:15:2')];
  const original = gunzipSync(recording(campaign, [
    Buffer.concat([Buffer.from([9]), Buffer.alloc(16, 99)]),
    Buffer.from([70,12,0,0,1,...Buffer.from('secret\0')]),
    lua('WR_REPORT:feedback'), lua('WR_TELEMETRY:detail'), lua('lt:ping:3:2'),
    lua('lt:skip\0'), lua('lt:skip\n'), lua('ìt:skip'), lua('lt:skip', 99), lua('lt:skip', 100, 1),
    lua('lt:act:1:3'), lua('lt:act:0:1'), lua('lt:act:1:1secret'), ...gameplay,
    ...[21,29,33,38,78].map(op => Buffer.from([op,...Buffer.from('secret')])),
  ]));
  original.writeUInt32LE(1, 320);
  original.writeUInt32LE(20, 324);
  const source = gzipSync(Buffer.concat([original.subarray(0,-4), Buffer.alloc(20,100), original.subarray(-4)]));
  const raw = gunzipSync(await censorCampaignReplay(source, 2));
  const start = 352 + raw.readUInt32LE(304);
  const script = raw.subarray(352, start);
  const packets: Buffer[] = [];
  for (let i = start; i < start + raw.readUInt32LE(308);) {
    const size = raw.readUInt32LE(i + 4);
    packets.push(raw.subarray(i + 8, i + 8 + size));
    i += size + 8;
  }
  expect(inflateSync(packets[0].subarray(5,-132))).toEqual(script);
  expect(raw.subarray(35,304)).toEqual(Buffer.alloc(269));
  expect(raw.subarray(-24,-4)).toEqual(Buffer.alloc(20));
  expect(packets[4]).toEqual(Buffer.from([9,...Buffer.alloc(16)]));
  expect(packets[5].subarray(5).toString()).toBe('AI_0\0');
  expect(packets.slice(6,-1)).toEqual(gameplay);
  for (const field of ['Pilot_0','Pilot_1','name=AI_0;', 'lt_mission=2;', 'deathmode=neverend;',
    'startposx=680;', 'fixedrngseed=617;', 'shortname=NullAI;']) expect(raw.includes(field)).toBe(true);
  for (const field of ['secret','Zephyr','Breeze','WR_','date_year','startmetal','tweakdefs']) expect(raw.includes(field)).toBe(false);
});

it('drops dedicated stats traffic, connection and debugging packets while preserving supported campaign orders', async () => {
  const privatePackets = [31,41,42,43,44,45,46,60,65,66,72].map(op =>
    Buffer.concat([Buffer.from([op]), Buffer.from('private-payload')]));
  const aiShare = Buffer.from([16,17,0,0,0,0,1,0,0,128,63,0,0,128,63,5,0]);
  const tracked = Buffer.alloc(29);
  tracked.set([76,29,0,0,0,0,1,0,40]);
  tracked.writeUInt32LE(1,17);
  tracked.writeUInt32LE(123,21);
  tracked.writeFloatLE(20,25);
  const orders = [Buffer.from([22,0]), Buffer.from([23,0,1,0,0,0,0]), Buffer.from([53,0,1,0]), aiShare, tracked];
  const raw = gunzipSync(await censorCampaignReplay(recording(campaign, [...orders,...privatePackets]), 2));
  expect(raw.includes('private-payload')).toBe(false);
  let pos = 352 + raw.readUInt32LE(304);
  const end = pos + raw.readUInt32LE(308);
  const packets = [];
  while (pos < end) {
    const size = raw.readUInt32LE(pos+4);
    packets.push(raw.subarray(pos+8,pos+8+size));
    pos += size + 8;
  }
  expect(packets.slice(4,-1)).toEqual(orders);
  for (const packet of orders) {
    await expect(censorCampaignReplay(recording(campaign, [packet.subarray(0,-1)]), 2)).rejects.toThrow();
    await expect(sanitizeReplay(recording(campaign, [packet]))).rejects.toThrow();
    await expect(maskReplayForLocalPlayback(recording(campaign, [packet]))).rejects.toThrow();
  }
  tracked.writeUInt32LE(4,17);
  await expect(censorCampaignReplay(recording(campaign, [tracked]), 2)).rejects.toThrow();
});

it('accepts a dedicated solo defeat with a single team statistics entry', async () => {
  const raw = gunzipSync(recording(campaign, []));
  for (const winner of [1, 2]) {
    raw[raw.length - 6] = winner; // last GAMEOVER byte
    raw[raw.length - 5] = winner; // first trailer byte
    const result = censorCampaignReplay(gzipSync(raw), 2);
    if (winner === 1) await expect(result).resolves.toBeDefined();
    else await expect(result).rejects.toMatchObject({phase:'statistics'});
  }
});

it('accepts reordered fields but rejects changes to the approved setup', async () => {
  const swapped = campaign.toString().replace(/(gametype=.*;)\n(mapname=.*;)/, '$2\n$1');
  expect(swapped).not.toEqual(campaign.toString());
  await expect(censorCampaignReplay(recording(campaign, [], Buffer.from(swapped)), 2)).resolves.toBeDefined();
  const changed = Buffer.from(swapped.replace('startposx=680;', 'startposx=700;'));
  await expect(censorCampaignReplay(recording(campaign, [], changed), 2)).rejects.toMatchObject({phase:'packet-52'});
});

it('requires matching shipped campaign metadata and supported AI in both scripts', async () => {
  for (const [from, to] of [
    ['The Switchback 1.0','Muster Yard 1.0'], ['The Forty-First Answer lasttoll-v2','Hell Raptors siege-v1'],
    ['lt_mission=2;', ''], ['lt_enabled=1;', 'lt_enabled=0;'], ['lt_enemy_team=1;', 'lt_enemy_team=2;'],
    ['lt_mission=2;', 'lt_mission=2;\nLT_MISSION=3;'], ['NullAI', 'secret'], ['version=0.1;', 'version=secret;'],
  ]) {
    const invalid = Buffer.from(campaign.toString().replace(from, to));
    await expect(censorCampaignReplay(recording(invalid, []), 2)).rejects.toThrow();
    await expect(censorCampaignReplay(recording(campaign, [], invalid), 2)).rejects.toThrow();
  }
  for (const mission of [0, 1, 2.5, 10, NaN]) {
    await expect(censorCampaignReplay(recording(campaign, []), mission)).rejects.toThrow();
  }
  await expect(censorCampaignReplay(recording(Buffer.from(campaign.toString().replace('lasttoll-v2', 'lasttoll-v1')), []), 2)).resolves.toBeDefined();
});

it('fails closed on oversized, unsupported and malformed campaign recordings', async () => {
  await expect(censorCampaignReplay(Buffer.alloc(16 * 1024 * 1024 + 1), 2)).rejects.toThrow(/unsafe/);
  for (const bytes of [[245], [50,4,0,0], [11,4,0,0], [12,5,0,0,1], [14,4,0,0], [15,4,0,0]]) {
    await expect(censorCampaignReplay(recording(campaign, [Buffer.from(bytes)]), 2)).rejects.toThrow();
  }
});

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

it('normalises only known dedicated version suffixes without changing private playback', async () => {
  const raw = gunzipSync(recording(campaign, []));
  for (const label of ['2026.09.03-11-g123abc4 HEAD', '2026.09.03-12-gabc23456 HEAD']) {
    raw.fill(0, 24, 280).write(label, 24);
    const data = gzipSync(raw);
    const clean = gunzipSync(await censorCampaignReplay(data, 2));
    expect(clean.toString('latin1', 24, 35)).toBe('2026.09.03\0');
    expect(clean.subarray(35,304).every(byte => byte === 0)).toBe(true);
    await expect(maskReplayForLocalPlayback(data)).rejects.toThrow();
  }
  for (const label of ['2026.09.03-12-g1234567 private', '2026.09.03-999-g1234567 HEAD', '2026.09.04']) {
    raw.fill(0,24,280).write(label,24);
    await expect(censorCampaignReplay(gzipSync(raw), 2)).rejects.toMatchObject({phase:'version'});
  }
  await expect(censorCampaignReplay(Buffer.alloc(0), 2)).rejects.toMatchObject({phase:'empty'});
});
