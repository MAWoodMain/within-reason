import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { LAST_TOLL_MAPS } from '@within-reason/shared';
import {
  AUTOHOST_EVENT_OPCODES, AutohostUdpServer, parseAutohostPacket, type AutohostEvent,
} from '../src/orchestrator/autohostUdp.js';
import { MatchRunner } from '../src/orchestrator/matchRunner.js';
import { RoomManager } from '../src/rooms/roomManager.js';

afterEach(() => vi.restoreAllMocks());

async function launch(mode: 'lasttoll' | 'standard' = 'lasttoll') {
  // Exercise real launch-plan numbering. After a spectator swap the two
  // defending players have player numbers 1 and 2 but team IDs 0 and 1.
  const rooms = new RoomManager();
  const { roomId, memberId } = rooms.createCustomRoom({
    gameMode: 'lasttoll', engineVersion: '2026.09.03',
    gameType: 'Beyond All Reason test-1', mapName: LAST_TOLL_MAPS[0].name,
  });
  const first = rooms.joinRoom(roomId, '', 'Mara');
  const second = rooms.joinRoom(roomId, '', 'Nel');
  rooms.claimSpectator(roomId, memberId);
  rooms.moveToTeam(roomId, second.memberId, 0);
  rooms.setMemberConnected(roomId, first.memberId, true);
  rooms.setMemberConnected(roomId, second.memberId, true);
  const plan = rooms.buildCustomLaunchPlan(roomId);
  rooms.dispose();

  const sandbox = resolve('.test-sandbox');
  mkdirSync(sandbox, { recursive: true });
  const root = mkdtempSync(join(sandbox, 'campaign-runner-'));
  const runner = new MatchRunner({
    tempBaseDir: root, barDataDir: root, assetCacheDir: root,
    dedicatedBin: process.execPath, engineDir: root,
  });
  const external = runner as unknown as {
    ensureAssets(): Promise<void>;
    spawnDedicatedAndWaitReady(): Promise<void>;
  };
  vi.spyOn(external, 'ensureAssets').mockResolvedValue();
  vi.spyOn(external, 'spawnDedicatedAndWaitReady').mockResolvedValue();
  let host!: AutohostUdpServer;
  vi.spyOn(AutohostUdpServer.prototype, 'start').mockImplementation(async function (this: AutohostUdpServer) {
    host = this;
    return 12345;
  });
  const onVictory = vi.fn<(playerNums: number[]) => void>();
  await runner.start({
    ...plan, roomId, mode: 'custom', gameMode: mode, engineVersion: '2026.09.03',
    onCampaignVictory: onVictory,
  });
  const send = (event: AutohostEvent) => host.emit('event', event);
  send({ type: 'SERVER_STARTED' });
  return {
    runner, send, onVictory,
    joined: (playerNum: number, name = 'Player' + playerNum) => send({ type: 'PLAYER_JOINED', playerNum, name }),
    live: () => send({ type: 'SERVER_STARTPLAYING', gameId: 'fixture', demoName: 'fixture.sdfz' }),
    over: (winningAllyTeams = [0]) => send(parseAutohostPacket(Buffer.from([
      AUTOHOST_EVENT_OPCODES.SERVER_GAMEOVER, 3 + winningAllyTeams.length, 255, ...winningAllyTeams,
    ]))!),
    close: async () => {
      await runner.stop();
      rmSync(root, { recursive: true, force: true });
    },
  };
}

it('credits the connected human defenders once before the next room refresh, without an archive', async () => {
  const match = await launch();
  try {
    match.joined(0);
    match.joined(1);
    match.joined(2);
    match.live();
    match.send({ type: 'PLAYER_LEFT', playerNum: 2, reason: 0 });
    match.joined(2);
    match.runner.addLiveSpectator('Visitor', 'test', 3);
    match.joined(4, 'Visitor');
    match.send({ type: 'PLAYER_DEFEATED', playerNum: 1 });
    const refresh = vi.fn();
    match.runner.once('telemetry', refresh);
    match.over();
    match.over();
    expect(match.onVictory).toHaveBeenCalledTimes(1);
    expect(match.onVictory).toHaveBeenCalledWith([1, 2]);
    expect(match.onVictory.mock.invocationCallOrder[0]).toBeLessThan(refresh.mock.invocationCallOrder[0]);
  } finally {
    await match.close();
  }
});

it.each(['left', 'failed', 'never joined'])('excludes a second commander who %s', async reason => {
  const match = await launch();
  try {
    match.joined(1);
    if (reason !== 'never joined') match.joined(2);
    if (reason === 'failed') match.send({ type: 'PLAYER_READY', playerNum: 2, state: 3 });
    match.live();
    if (reason === 'left') match.send({ type: 'PLAYER_LEFT', playerNum: 2, reason: 0 });
    // Late ready/telemetry messages cannot substitute for an actual join.
    match.send({ type: 'PLAYER_READY', playerNum: 2, state: 1 });
    match.over();
    expect(match.onVictory).toHaveBeenCalledWith([1]);
  } finally {
    await match.close();
  }
});

it.each(['before live', 'defeat', 'draw', 'mixed result', 'standard', 'spectators only'])(
  'does not grant progress for %s or a contradictory late result',
  async reason => {
    const match = await launch(reason === 'standard' ? 'standard' : 'lasttoll');
    try {
      match.joined(reason === 'spectators only' ? 0 : 1);
      if (reason !== 'before live') match.live();
      match.send({ type: 'GAME_LUAMSG', playerNum: 1, script: 100, mode: 0,
        data: 'WR_TELEMETRY:{"outcome":"victory","winner":0}' });
      expect(match.onVictory).not.toHaveBeenCalled();
      match.over(reason === 'defeat' ? [1] : reason === 'draw' ? [] : reason === 'mixed result' ? [0, 1] : [0]);
      match.joined(1);
      match.over();
      expect(match.onVictory).not.toHaveBeenCalled();
    } finally {
      await match.close();
    }
  },
);
