import dgram from 'node:dgram';
import { EventEmitter } from 'node:events';

export const AUTOHOST_EVENT_OPCODES = {
  SERVER_STARTED: 0,
  SERVER_QUIT: 1,
  SERVER_STARTPLAYING: 2,
  SERVER_GAMEOVER: 3,
  SERVER_MESSAGE: 4,
  SERVER_WARNING: 5,
  PLAYER_JOINED: 10,
  PLAYER_LEFT: 11,
  PLAYER_READY: 12,
  PLAYER_CHAT: 13,
  PLAYER_DEFEATED: 14,
  GAME_LUAMSG: 20,
} as const;

export type AutohostPlayerLeftReason = 0 | 1 | 2;
export type AutohostPlayerReadyState = 0 | 1 | 2 | 3;

export type AutohostEvent =
  | { type: 'SERVER_STARTED' }
  | { type: 'SERVER_QUIT' }
  | { type: 'SERVER_STARTPLAYING'; gameId: string; demoName: string }
  | { type: 'SERVER_GAMEOVER'; playerNum: number; winningAllyTeams: number[] }
  | { type: 'SERVER_MESSAGE'; text: string }
  | { type: 'SERVER_WARNING'; text: string }
  | { type: 'PLAYER_JOINED'; playerNum: number; name: string }
  | { type: 'PLAYER_LEFT'; playerNum: number; reason: number }
  | { type: 'PLAYER_READY'; playerNum: number; state: number }
  | { type: 'PLAYER_CHAT'; playerNum: number; dest: number; text: string }
  | { type: 'PLAYER_DEFEATED'; playerNum: number }
  | {
      type: 'GAME_LUAMSG';
      playerNum: number;
      script: number;
      mode: number;
      data: string;
    };

function decodeCString(buf: Buffer): string {
  if (buf.length === 0) {
    return '';
  }
  const nullIdx = buf.indexOf(0);
  const slice = nullIdx === -1 ? buf : buf.subarray(0, nullIdx);
  return slice.toString('utf8');
}

/**
 * Decodes a single UDP packet emitted by Recoil's `AutohostInterface`.
 * Returns `null` for empty or unrecognized opcodes.
 */
export function parseAutohostPacket(msg: Buffer): AutohostEvent | null {
  if (msg.length === 0) {
    return null;
  }
  const opcode = msg.readUInt8(0);

  switch (opcode) {
    case AUTOHOST_EVENT_OPCODES.SERVER_STARTED:
      return { type: 'SERVER_STARTED' };

    case AUTOHOST_EVENT_OPCODES.SERVER_QUIT:
      return { type: 'SERVER_QUIT' };

    case AUTOHOST_EVENT_OPCODES.SERVER_STARTPLAYING: {
      if (msg.length < 21) {
        return { type: 'SERVER_STARTPLAYING', gameId: '', demoName: '' };
      }
      const msgSize = msg.readUInt32LE(1);
      const end =
        msgSize >= 21 ? Math.min(msg.length, msgSize) : msg.length;
      const gameId = msg.subarray(5, 21).toString('hex');
      const demoName = decodeCString(msg.subarray(21, end));
      return { type: 'SERVER_STARTPLAYING', gameId, demoName };
    }

    case AUTOHOST_EVENT_OPCODES.SERVER_GAMEOVER: {
      if (msg.length < 3) {
        return {
          type: 'SERVER_GAMEOVER',
          playerNum: msg.length >= 2 ? msg.readUInt8(1) : 0,
          winningAllyTeams: [],
        };
      }
      // Recoil's AutohostInterface::SendGameOver writes size before player.
      // Also accept the older player-first layout used by local tooling.
      const sizeFirst = msg.readUInt8(1) === msg.length;
      const playerNum = msg.readUInt8(sizeFirst ? 2 : 1);
      const msgSize = msg.readUInt8(sizeFirst ? 1 : 2);
      const end = msgSize >= 3 ? Math.min(msg.length, msgSize) : msg.length;
      const winningAllyTeams: number[] = [];
      for (let i = 3; i < end; i++) {
        winningAllyTeams.push(msg.readUInt8(i));
      }
      return { type: 'SERVER_GAMEOVER', playerNum, winningAllyTeams };
    }

    case AUTOHOST_EVENT_OPCODES.SERVER_MESSAGE:
      return { type: 'SERVER_MESSAGE', text: decodeCString(msg.subarray(1)) };

    case AUTOHOST_EVENT_OPCODES.SERVER_WARNING:
      return { type: 'SERVER_WARNING', text: decodeCString(msg.subarray(1)) };

    case AUTOHOST_EVENT_OPCODES.PLAYER_JOINED: {
      if (msg.length < 2) {
        return null;
      }
      return {
        type: 'PLAYER_JOINED',
        playerNum: msg.readUInt8(1),
        name: decodeCString(msg.subarray(2)),
      };
    }

    case AUTOHOST_EVENT_OPCODES.PLAYER_LEFT: {
      if (msg.length < 3) {
        return null;
      }
      return {
        type: 'PLAYER_LEFT',
        playerNum: msg.readUInt8(1),
        reason: msg.readUInt8(2),
      };
    }

    case AUTOHOST_EVENT_OPCODES.PLAYER_READY: {
      if (msg.length < 3) {
        return null;
      }
      return {
        type: 'PLAYER_READY',
        playerNum: msg.readUInt8(1),
        state: msg.readUInt8(2),
      };
    }

    case AUTOHOST_EVENT_OPCODES.PLAYER_CHAT: {
      if (msg.length < 3) {
        return null;
      }
      return {
        type: 'PLAYER_CHAT',
        playerNum: msg.readUInt8(1),
        dest: msg.readUInt8(2),
        text: decodeCString(msg.subarray(3)),
      };
    }

    case AUTOHOST_EVENT_OPCODES.PLAYER_DEFEATED: {
      if (msg.length < 2) {
        return null;
      }
      return {
        type: 'PLAYER_DEFEATED',
        playerNum: msg.readUInt8(1),
      };
    }

    case AUTOHOST_EVENT_OPCODES.GAME_LUAMSG: {
      // Recoil AutohostInterface::SendLuaMsg wraps the raw NETMSG_LUAMSG packet:
      //   [0]    u8    Autohost opcode (20)
      //   [1]    u8    NETMSG_LUAMSG (50)
      //   [2..3] u16LE netMsgSize (total NETMSG_LUAMSG bytes = 7 + payloadBytes)
      //   [4]    u8    playerNum
      //   [5..6] u16LE script (100 = SendLuaRulesMsg, 2000 = SendLuaUIMsg)
      //   [7]    u8    mode
      //   [8..]  utf8  payload (length-delimited, not NUL-terminated)
      if (msg.length < 8 || msg.readUInt8(1) !== 50) {
        return null;
      }
      const netMsgSize = msg.readUInt16LE(2);
      if (netMsgSize < 7) {
        return null;
      }
      const end = Math.min(msg.length, 1 + netMsgSize);
      return {
        type: 'GAME_LUAMSG',
        playerNum: msg.readUInt8(4),
        script: msg.readUInt16LE(5),
        mode: msg.readUInt8(7),
        data: msg.subarray(8, end).toString('utf8'),
      };
    }

    default:
      return null;
  }
}

export interface AutohostUdpServerEvents {
  event: [event: AutohostEvent];
  error: [error: Error];
}

/**
 * Pure Node `dgram` (UDP4) server implementing Recoil's `AutohostInterface`
 * protocol. Binds on `127.0.0.1:0`, parses incoming `spring-dedicated` events,
 * and remembers the dedicated server's remote endpoint to send back UTF-8
 * commands such as `/forcestart`, `/kill`, `/kick`, and `/say`.
 */
export class AutohostUdpServer extends EventEmitter {
  private socket: dgram.Socket | null = null;
  private boundPort: number | null = null;
  private remoteAddress: string | null = null;
  private remotePort: number | null = null;
  private closed = false;

  async start(): Promise<number> {
    if (this.socket) {
      if (this.boundPort !== null) {
        return this.boundPort;
      }
      throw new Error('AutohostUdpServer is already starting');
    }
    this.closed = false;

    const socket = dgram.createSocket('udp4');
    this.socket = socket;

    return new Promise<number>((resolve, reject) => {
      let settled = false;

      const onStartupError = (err: Error) => {
        if (!settled) {
          settled = true;
          this.socket = null;
          try {
            socket.close();
          } catch {
            // Ignore close failure on failed bind
          }
          reject(err);
        }
      };

      socket.once('error', onStartupError);

      socket.on('message', (msg, rinfo) => {
        if (this.remoteAddress === null || this.remotePort === null) {
          this.remoteAddress = rinfo.address;
          this.remotePort = rinfo.port;
        }
        const parsed = parseAutohostPacket(msg);
        if (parsed) {
          this.emit('event', parsed);
        }
      });

      socket.bind(0, '127.0.0.1', () => {
        if (settled) {
          return;
        }
        settled = true;
        socket.off('error', onStartupError);
        socket.on('error', (err) => {
          if (!this.closed) {
            this.emit('error', err);
          }
        });
        const addr = socket.address();
        this.boundPort = addr.port;
        resolve(addr.port);
      });
    });
  }

  getPort(): number | null {
    return this.boundPort;
  }

  hasRemoteEndpoint(): boolean {
    return this.remoteAddress !== null && this.remotePort !== null;
  }

  sendCommand(cmd: string): boolean {
    if (
      !this.socket ||
      this.closed ||
      this.remoteAddress === null ||
      this.remotePort === null
    ) {
      return false;
    }
    const payload = Buffer.from(cmd, 'utf8');
    this.socket.send(payload, this.remotePort, this.remoteAddress, (err) => {
      if (err && !this.closed) {
        this.emit('error', err);
      }
    });
    return true;
  }

  async close(): Promise<void> {
    this.closed = true;
    this.boundPort = null;
    this.remoteAddress = null;
    this.remotePort = null;

    const socket = this.socket;
    this.socket = null;
    if (!socket) {
      return;
    }

    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          resolve();
        }
      };
      socket.once('close', finish);
      try {
        socket.close();
      } catch {
        finish();
      }
    });
  }
}
