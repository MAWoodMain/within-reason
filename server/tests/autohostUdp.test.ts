import dgram from 'node:dgram';

import { afterEach, describe, expect, it } from 'vitest';

import {
  AUTOHOST_EVENT_OPCODES,
  type AutohostEvent,
  AutohostUdpServer,
  parseAutohostPacket,
} from '../src/orchestrator/autohostUdp.js';

function makeGameLuaMsgPacket(opts: {
  playerNum: number;
  script: number;
  mode: number;
  data: string | Buffer;
  netMsgId?: number;
  netMsgSizeOverride?: number;
}): Buffer {
  const payload =
    typeof opts.data === 'string' ? Buffer.from(opts.data, 'utf8') : opts.data;
  const netMsgSize = opts.netMsgSizeOverride ?? 7 + payload.length;
  const buf = Buffer.alloc(8 + payload.length);
  buf.writeUInt8(AUTOHOST_EVENT_OPCODES.GAME_LUAMSG, 0);
  buf.writeUInt8(opts.netMsgId ?? 50, 1); // NETMSG_LUAMSG = 50
  buf.writeUInt16LE(netMsgSize, 2);
  buf.writeUInt8(opts.playerNum, 4);
  buf.writeUInt16LE(opts.script, 5);
  buf.writeUInt8(opts.mode, 7);
  payload.copy(buf, 8);
  return buf;
}

const serversToClose: AutohostUdpServer[] = [];
const socketsToClose: dgram.Socket[] = [];

afterEach(async () => {
  while (serversToClose.length > 0) {
    await serversToClose.pop()!.close();
  }
  while (socketsToClose.length > 0) {
    const sock = socketsToClose.pop()!;
    await new Promise<void>((resolve) => {
      try {
        sock.close(() => resolve());
      } catch {
        resolve();
      }
    });
  }
});

describe('parseAutohostPacket GAME_LUAMSG', () => {
  it('exposes GAME_LUAMSG opcode 20', () => {
    expect(AUTOHOST_EVENT_OPCODES.GAME_LUAMSG).toBe(20);
  });

  it('decodes empirical Recoil spring-dedicated GAME_LUAMSG wire packets', () => {
    // Captured verbatim from recoil_2026.09.03 spring-dedicated UDP socket:
    // LuaUI widget Spring.SendLuaRulesMsg('WR_REPORT:{"test":"luaui"}')
    const luauiHex =
      '143221000064000057525f5245504f52543a7b2274657374223a226c75617569227d';
    expect(parseAutohostPacket(Buffer.from(luauiHex, 'hex'))).toEqual({
      type: 'GAME_LUAMSG',
      playerNum: 0,
      script: 100,
      mode: 0,
      data: 'WR_REPORT:{"test":"luaui"}',
    });

    // Unsynced LuaRules gadget Spring.SendLuaRulesMsg('WR_TELEMETRY:{"test":"unsynced"}')
    const unsyncedHex =
      '143227000064000057525f54454c454d455452593a7b2274657374223a22756e73796e636564227d';
    expect(parseAutohostPacket(Buffer.from(unsyncedHex, 'hex'))).toEqual({
      type: 'GAME_LUAMSG',
      playerNum: 0,
      script: 100,
      mode: 0,
      data: 'WR_TELEMETRY:{"test":"unsynced"}',
    });
  });

  it('decodes valid GAME_LUAMSG payloads with custom playerNum, script, mode, and UTF-8 JSON', () => {
    const jsonPayload =
      'WR_REPORT:{"category":"bug","note":"pathing broken near cliff ✓ — テスト"}';
    const pkt = makeGameLuaMsgPacket({
      playerNum: 3,
      script: 2000,
      mode: 2,
      data: jsonPayload,
    });

    expect(parseAutohostPacket(pkt)).toEqual({
      type: 'GAME_LUAMSG',
      playerNum: 3,
      script: 2000,
      mode: 2,
      data: jsonPayload,
    });
  });

  it('decodes an empty GAME_LUAMSG payload (8-byte minimum header)', () => {
    const pkt = makeGameLuaMsgPacket({
      playerNum: 1,
      script: 100,
      mode: 0,
      data: '',
    });
    expect(pkt.length).toBe(8);

    expect(parseAutohostPacket(pkt)).toEqual({
      type: 'GAME_LUAMSG',
      playerNum: 1,
      script: 100,
      mode: 0,
      data: '',
    });
  });

  it('returns null for truncated GAME_LUAMSG packets without throwing', () => {
    for (let len = 1; len < 8; len++) {
      const truncated = Buffer.alloc(len);
      truncated.writeUInt8(AUTOHOST_EVENT_OPCODES.GAME_LUAMSG, 0);
      expect(parseAutohostPacket(truncated)).toBeNull();
    }
  });

  it('returns null when netMsgId is not NETMSG_LUAMSG (50)', () => {
    for (const badNetMsgId of [0, 49, 51, 255]) {
      const pkt = makeGameLuaMsgPacket({
        playerNum: 0,
        script: 100,
        mode: 0,
        data: 'WR_REPORT:{"test":"bad_id"}',
        netMsgId: badNetMsgId,
      });
      expect(parseAutohostPacket(pkt)).toBeNull();
    }
  });

  it('returns null when netMsgSize is less than the 7-byte NETMSG_LUAMSG header', () => {
    for (let badSize = 0; badSize < 7; badSize++) {
      const pkt = makeGameLuaMsgPacket({
        playerNum: 0,
        script: 100,
        mode: 0,
        data: 'WR_REPORT:{"test":"bad_size"}',
        netMsgSizeOverride: badSize,
      });
      expect(parseAutohostPacket(pkt)).toBeNull();
    }
  });

  it('respects netMsgSize bounds and safely clamps oversized sizes', () => {
    const pktWithTrailing = Buffer.concat([
      makeGameLuaMsgPacket({
        playerNum: 2,
        script: 100,
        mode: 1,
        data: 'hello',
      }),
      Buffer.from('IGNORED', 'utf8'),
    ]);
    expect(parseAutohostPacket(pktWithTrailing)).toEqual({
      type: 'GAME_LUAMSG',
      playerNum: 2,
      script: 100,
      mode: 1,
      data: 'hello',
    });

    const pktOversized = makeGameLuaMsgPacket({
      playerNum: 2,
      script: 100,
      mode: 1,
      data: 'ok',
      netMsgSizeOverride: 9999,
    });
    expect(parseAutohostPacket(pktOversized)).toEqual({
      type: 'GAME_LUAMSG',
      playerNum: 2,
      script: 100,
      mode: 1,
      data: 'ok',
    });
  });
});

describe('AutohostUdpServer GAME_LUAMSG emission', () => {
  it('emits parsed GAME_LUAMSG events received over loopback UDP', async () => {
    const server = new AutohostUdpServer();
    serversToClose.push(server);
    const port = await server.start();

    const received: AutohostEvent[] = [];
    const gotEvent = new Promise<AutohostEvent>((resolve) => {
      server.on('event', (ev) => {
        received.push(ev);
        if (ev.type === 'GAME_LUAMSG') {
          resolve(ev);
        }
      });
    });

    const sender = dgram.createSocket('udp4');
    socketsToClose.push(sender);

    const payload = 'WR_TELEMETRY:{"gameMode":"td","waveReached":12}';
    const packet = makeGameLuaMsgPacket({
      playerNum: 0,
      script: 100,
      mode: 0,
      data: payload,
    });

    await new Promise<void>((resolve, reject) => {
      sender.send(packet, port, '127.0.0.1', (err) => {
        if (err) reject(err);
        else resolve();
      });
    });

    const ev = await gotEvent;
    expect(ev).toEqual({
      type: 'GAME_LUAMSG',
      playerNum: 0,
      script: 100,
      mode: 0,
      data: payload,
    });
    expect(received).toHaveLength(1);
    expect(server.hasRemoteEndpoint()).toBe(true);
  });
});
