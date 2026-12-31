import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  LastCompletedMatchSummary,
  RoomState,
} from '@within-reason/shared';

import type { ParsedReplay } from '../src/analyzer/sdfzParser.js';
import {
  DEFAULT_HOST_DISCONNECT_GRACE_MS,
  DEFAULT_LOBBY_IDLE_TIMEOUT_MS,
  DEFAULT_ROOM_ACCESS_MAX_AGE_MS,
  RoomError,
  RoomManager,
} from '../src/rooms/roomManager.js';

function makeParsedReplay(options?: {
  mapName?: string;
  totalFrames?: number;
}): ParsedReplay {
  const mapName = options?.mapName ?? 'Supreme Isthmus v2.1';
  const totalFrames = options?.totalFrames ?? 600;
  return {
    summary: {
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-32279-1d0dc3b',
      mapName,
      gameId: 'abc123def456',
      unixTime: 1700000000,
      startPosType: 2,
      totalFrames,
      durationSeconds: totalFrames / 30,
      headerGameTimeSec: totalFrames / 30,
      wallclockTimeSec: totalFrames / 30,
      maxPlayerNumSeen: 2,
      players: [
        {
          playerNum: 0,
          name: 'OrigAlpha',
          teamId: 0,
          allyTeamId: 0,
          spectator: false,
        },
        {
          playerNum: 1,
          name: 'OrigBeta',
          teamId: 1,
          allyTeamId: 1,
          spectator: false,
        },
        {
          playerNum: 2,
          name: 'OrigSpec',
          teamId: 0,
          allyTeamId: null,
          spectator: true,
        },
      ],
      teams: [
        {
          teamId: 0,
          allyTeamId: 0,
          teamLeader: 0,
          rgbColor: [0.1, 0.4, 0.9],
        },
        {
          teamId: 1,
          allyTeamId: 1,
          teamLeader: 1,
          rgbColor: [0.9, 0.2, 0.2],
        },
      ],
      allyTeams: [{ allyTeamId: 0 }, { allyTeamId: 1 }],
    },
    events: [],
    commandFramesByPlayer: new Map([
      [0, [10, 100]],
      [1, [10, 100]],
    ]),
    preview: {
      startPositions: [],
      activityBuckets: [],
      timelineEvents: [],
      commandSamples: [],
      derivedWidthElmos: 8192,
      derivedHeightElmos: 8192,
    },
  };
}

function makeCustomRoomOptions(
  overrides: Partial<Parameters<RoomManager['createCustomRoom']>[0]> = {},
) {
  return {
    engineVersion: '2026.09.03',
    gameType: 'Beyond All Reason test-32279-1d0dc3b',
    mapName: 'Red Comet Remake 1.8',
    hostName: 'Alice',
    ...overrides,
  };
}

function makeCompletedSummary(
  roomId: string,
  matchId: string,
): LastCompletedMatchSummary {
  return {
    matchId,
    roomId,
    gameMode: 'standard',
    mapName: 'Red Comet Remake 1.8',
    durationSec: 300,
    endedAt: '2026-12-20T12:05:00.000Z',
    interviewExpiresAt: '2026-12-20T12:20:00.000Z',
    outcomeSummary: 'Team 1 Victory',
    reports: [
      {
        reportId: 'rep-1',
        reportSeq: 1,
        category: 'balance',
        note: 'Early push felt fast',
        playerName: 'Alice',
        approxGameSec: 120,
      },
    ],
  };
}

describe('RoomManager multi-lobby support', () => {
  const managers: RoomManager[] = [];

  function track(rm: RoomManager): RoomManager {
    managers.push(rm);
    return rm;
  }

  afterEach(() => {
    while (managers.length > 0) {
      managers.pop()!.dispose();
    }
    vi.useRealTimers();
  });

  describe('1. Multi-room registry & optional passcodes', () => {
    it('creates rooms A and B simultaneously with identical display names and never rejects when another room is active', () => {
      const rm = track(new RoomManager());

      const roomA = rm.createCustomRoom(
        makeCustomRoomOptions({
          title: 'Room Alpha',
          hostName: 'Alice',
          passcode: '',
        }),
      );
      rm.beginMatchAttempt(roomA.roomId, 8452, 'attempt-a');
      rm.updateMatchStatus(roomA.roomId, 'LIVE', 'Match live');

      const roomB = rm.createCustomRoom(
        makeCustomRoomOptions({
          title: 'Room Beta',
          hostName: 'Alice',
          passcode: 'secret-b',
        }),
      );

      expect(rm.hasRoom(roomA.roomId)).toBe(true);
      expect(rm.hasRoom(roomB.roomId)).toBe(true);
      expect(rm.listRoomIds()).toEqual([roomA.roomId, roomB.roomId]);

      // Room A has no passcode: joins cleanly with ''
      expect(roomA.state.hasPasscode).toBe(false);
      expect(roomA.state.title).toBe('Room Alpha');
      const joinA = rm.joinRoom(roomA.roomId, '', 'Bob');
      expect(joinA.memberId).toBeTruthy();

      // Room B has passcode: rejects empty and wrong passcode, accepts correct passcode
      expect(roomB.state.hasPasscode).toBe(true);
      expect(roomB.state.title).toBe('Room Beta');
      expect(() => rm.joinRoom(roomB.roomId, '', 'Bob')).toThrowError(RoomError);
      expect(() => rm.joinRoom(roomB.roomId, 'wrong', 'Bob')).toThrowError(
        RoomError,
      );
      const joinB = rm.joinRoom(roomB.roomId, 'secret-b', 'Bob');
      expect(joinB.memberId).toBeTruthy();

      // Identical display names in separate rooms stay unsuffixed
      expect(
        rm
          .getRoomState(roomA.roomId)
          .members.find((m) => m.memberId === joinA.memberId)?.displayName,
      ).toBe('Bob');
      expect(
        rm
          .getRoomState(roomB.roomId)
          .members.find((m) => m.memberId === joinB.memberId)?.displayName,
      ).toBe('Bob');

      // Also supports replay rooms with optional passcode, custom title, and tracks replay memory
      const buf1 = Buffer.alloc(4096, 1);
      const buf2 = Buffer.alloc(2048, 2);
      const replayRoom1 = rm.createRoom({
        parsedReplay: makeParsedReplay({ mapName: 'Comet Catcher Redux' }),
        demoBuffer: buf1,
        title: '   ',
      });
      const replayRoom2 = rm.createRoom({
        parsedReplay: makeParsedReplay({ mapName: 'All That Glitters' }),
        demoBuffer: buf2,
        passcode: 'rep-pass',
        title: 'Friday Night Resume',
      });

      expect(replayRoom1.state.hasPasscode).toBe(false);
      expect(replayRoom1.state.title).toBe('Replay: Comet Catcher Redux');
      expect(replayRoom2.state.hasPasscode).toBe(true);
      expect(replayRoom2.state.title).toBe('Friday Night Resume');
      expect(rm.getReplayMemoryBytes()).toBe(4096 + 2048);

      rm.deleteRoom(replayRoom1.roomId);
      expect(rm.hasRoom(replayRoom1.roomId)).toBe(false);
      expect(rm.getReplayMemoryBytes()).toBe(2048);
    });
  });

  describe('2. Public room summary allowlist & admin snapshots', () => {
    it('excludes AI and spectators from humanPlayerCount and leaks no tokens, passcodes, roster, or chat', () => {
      const rm = track(new RoomManager());
      const created = rm.createCustomRoom(
        makeCustomRoomOptions({
          title: 'Public 4v4',
          hostName: 'Captain',
          passcode: 'super-secret-pass',
        }),
      );
      rm.setMemberConnected(created.roomId, created.memberId, true);

      const p2 = rm.joinRoom(created.roomId, 'super-secret-pass', 'Wingman');
      rm.setMemberConnected(created.roomId, p2.memberId, true);

      const spec = rm.joinRoom(
        created.roomId,
        'super-secret-pass',
        'Observer',
        { asSpectator: true },
      );
      rm.setMemberConnected(created.roomId, spec.memberId, true);

      rm.addAiSlot(created.roomId, created.memberId, {
        allyTeamId: 1,
        aiShortName: 'BARb',
      });
      rm.addChatMessage(created.roomId, created.memberId, 'Private chat text');

      const summaries = rm.listRooms();
      expect(summaries).toHaveLength(1);
      const summary = summaries[0];
      expect(summary).toEqual({
        roomId: created.roomId,
        title: 'Public 4v4',
        mode: 'custom',
        gameMode: 'standard',
        mapName: 'Red Comet Remake 1.8',
        hostName: 'Captain',
        humanPlayerCount: 2, // Captain + Wingman; excludes Observer (spectator) and BARb (AI)
        hasPasscode: true,
        matchStatus: 'IDLE',
        status: 'waiting',
        canSpectate: true,
        createdAt: created.state.createdAt,
      });

      const serialized = JSON.stringify(summary);
      expect(serialized).not.toContain('super-secret-pass');
      expect(serialized).not.toContain(created.hostToken);
      expect(serialized).not.toContain(p2.joinToken);
      expect(serialized).not.toContain('Wingman');
      expect(serialized).not.toContain('Observer');
      expect(serialized).not.toContain('Private chat text');
      expect(Object.keys(summary).sort()).toEqual([
        'canSpectate',
        'createdAt',
        'gameMode',
        'hasPasscode',
        'hostName',
        'humanPlayerCount',
        'mapName',
        'matchStatus',
        'mode',
        'roomId',
        'status',
        'title',
      ]);

      const snapshots = rm.getAdminRoomSnapshots();
      expect(snapshots).toHaveLength(1);
      expect(snapshots[0]).toMatchObject({
        roomId: created.roomId,
        title: 'Public 4v4',
        mode: 'custom',
        gameMode: 'standard',
        mapName: 'Red Comet Remake 1.8',
        hostName: 'Captain',
        humanPlayerCount: 2,
        connectedCount: 3,
        hasPasscode: true,
        matchStatus: 'IDLE',
        assignedPort: null,
        idleSince: null,
      });
    });
  });

  describe('3. Role matrix (Host, Editor, Player, Spectator)', () => {
    it('enforces editor permissions in custom lobbies and immediately blocks edits after revoke', () => {
      const rm = track(new RoomManager());
      const created = rm.createCustomRoom(
        makeCustomRoomOptions({ hostName: 'HostOne', passcode: '' }),
      );
      const editorJoin = rm.joinRoom(created.roomId, '', 'Ed');
      const playerJoin = rm.joinRoom(created.roomId, '', 'Pete');
      const specJoin = rm.joinRoom(created.roomId, '', 'SpecSam', {
        asSpectator: true,
      });

      expect(rm.getMemberRole(created.roomId, created.memberId)).toEqual({
        isHost: true,
        isEditor: false,
      });
      expect(rm.getMemberRole(created.roomId, editorJoin.memberId)).toEqual({
        isHost: false,
        isEditor: false,
      });

      // Plain player cannot edit custom lobby settings
      expect(() =>
        rm.updateCustomConfig(created.roomId, playerJoin.memberId, {
          mapName: 'DSD',
        }),
      ).toThrowError(RoomError);
      expect(() =>
        rm.setModOptions(created.roomId, playerJoin.memberId, {
          startmetal: '2000',
        }),
      ).toThrowError(RoomError);
      expect(() =>
        rm.addAiSlot(created.roomId, playerJoin.memberId, {
          allyTeamId: 1,
          aiShortName: 'BARb',
        }),
      ).toThrowError(RoomError);

      // Only host can grant edit access
      expect(() =>
        rm.grantEditAccess(
          created.roomId,
          playerJoin.memberId,
          editorJoin.memberId,
        ),
      ).toThrowError(RoomError);

      // Host grants edit access to both a player and a spectator
      const grantedState = rm.grantEditAccess(
        created.roomId,
        created.memberId,
        editorJoin.memberId,
      );
      expect(
        grantedState.members.find((m) => m.memberId === editorJoin.memberId)
          ?.isEditor,
      ).toBe(true);
      expect(rm.getMemberRole(created.roomId, editorJoin.memberId)).toEqual({
        isHost: false,
        isEditor: true,
      });

      const specGranted = rm.grantEditAccess(
        created.roomId,
        created.memberId,
        specJoin.memberId,
      );
      expect(
        specGranted.members.find((m) => m.memberId === specJoin.memberId)
          ?.isEditor,
      ).toBe(true);

      // Editor CAN edit map, boxes, ally teams, mod options, bots, balance, and move other players
      rm.updateCustomConfig(created.roomId, editorJoin.memberId, {
        mapName: 'Supreme Isthmus v2.1',
        allyTeams: [
          {
            allyTeamId: 0,
            name: 'West',
            startBox: { left: 0, top: 0, right: 0.3, bottom: 1 },
          },
          {
            allyTeamId: 1,
            name: 'East',
            startBox: { left: 0.7, top: 0, right: 1, bottom: 1 },
          },
        ],
      });
      rm.setModOptions(created.roomId, editorJoin.memberId, {
        startmetal: '3000',
      });
      rm.setAllyTeamCount(created.roomId, editorJoin.memberId, 3);
      const afterBot = rm.addAiSlot(created.roomId, editorJoin.memberId, {
        allyTeamId: 2,
        aiShortName: 'BARb',
      });
      const botSlot = afterBot.slots.find((s) => s.mode === 'ai')!;
      rm.updateSlotSettings(created.roomId, editorJoin.memberId, {
        playerNum: botSlot.playerNum,
        handicap: 25,
        aiOptions: { profile: 'hard' },
      });
      const peteSlot = rm
        .getRoomState(created.roomId)
        .slots.find((s) => s.claimedByMemberId === playerJoin.memberId)!;
      rm.moveToTeam(created.roomId, editorJoin.memberId, 2, peteSlot.playerNum);
      rm.balanceTeams(created.roomId, editorJoin.memberId);
      const currentBot = rm
        .getRoomState(created.roomId)
        .slots.find((s) => s.mode === 'ai')!;
      rm.removeSlot(created.roomId, editorJoin.memberId, currentBot.playerNum);

      // Editor CANNOT kick or grant/revoke edit access
      expect(() =>
        rm.kickMember(created.roomId, editorJoin.memberId, playerJoin.memberId),
      ).toThrowError(RoomError);
      expect(() =>
        rm.grantEditAccess(
          created.roomId,
          editorJoin.memberId,
          playerJoin.memberId,
        ),
      ).toThrowError(RoomError);
      expect(() =>
        rm.revokeEditAccess(
          created.roomId,
          editorJoin.memberId,
          specJoin.memberId,
        ),
      ).toThrowError(RoomError);

      // Revoking edit access immediately blocks subsequent edits
      rm.revokeEditAccess(
        created.roomId,
        created.memberId,
        editorJoin.memberId,
      );
      expect(rm.getMemberRole(created.roomId, editorJoin.memberId)).toEqual({
        isHost: false,
        isEditor: false,
      });
      expect(() =>
        rm.updateCustomConfig(created.roomId, editorJoin.memberId, {
          mapName: 'Blocked Map',
        }),
      ).toThrowError(RoomError);
      expect(() =>
        rm.setModOptions(created.roomId, editorJoin.memberId, {
          startmetal: '500',
        }),
      ).toThrowError(RoomError);
    });

    it('allows an unseated editor in a replay-resume room to change targetFrame, replace replay, and configure AI slots', () => {
      const rm = track(new RoomManager());
      const created = rm.createRoom({
        parsedReplay: makeParsedReplay({ totalFrames: 600 }),
        demoBuffer: Buffer.from('demo-1'),
        hostName: 'ReplayHost',
      });
      const unseated = rm.joinRoom(created.roomId, '', 'UnseatedEd');
      expect(
        rm
          .getRoomState(created.roomId)
          .members.find((m) => m.memberId === unseated.memberId)
          ?.claimedPlayerNum,
      ).toBeNull();

      // Plain unseated member cannot edit targetFrame or AI
      expect(() =>
        rm.setTimestamp(created.roomId, unseated.memberId, 150),
      ).toThrowError(RoomError);
      expect(() =>
        rm.setSlotMode(created.roomId, unseated.memberId, 0, 'ai'),
      ).toThrowError(RoomError);

      // Grant edit access to unseated member
      rm.grantEditAccess(created.roomId, created.memberId, unseated.memberId);
      const afterTs = rm.setTimestamp(created.roomId, unseated.memberId, 150);
      expect(afterTs.targetFrame).toBe(150);

      rm.setSlotMode(created.roomId, unseated.memberId, 0, 'ai', 'BARb');
      rm.setAllUnclaimedMode(created.roomId, unseated.memberId, 'ai', 'BARb');
      const afterReplace = rm.replaceReplay(created.roomId, {
        parsedReplay: makeParsedReplay({
          mapName: 'New Replay Map',
          totalFrames: 900,
        }),
        demoBuffer: Buffer.from('demo-2'),
        targetFrame: 300,
        actorMemberId: unseated.memberId,
      });
      expect(afterReplace.targetFrame).toBe(300);

      // Revoke and verify blocked
      rm.revokeEditAccess(created.roomId, created.memberId, unseated.memberId);
      expect(() =>
        rm.setTimestamp(created.roomId, unseated.memberId, 200),
      ).toThrowError(RoomError);
      expect(() =>
        rm.replaceReplay(created.roomId, {
          parsedReplay: makeParsedReplay(),
          demoBuffer: Buffer.from('demo-3'),
          actorMemberId: unseated.memberId,
        }),
      ).toThrowError(RoomError);
    });
  });

  describe('4. Host migration (leaveRoom, grace window, priority, tie-breaks, empty awaiting-host)', () => {
    it('promotes immediately on deliberate host leaveRoom and removes slot', () => {
      const rm = track(new RoomManager());
      const created = rm.createCustomRoom(
        makeCustomRoomOptions({ hostName: 'HostA' }),
      );
      rm.setMemberConnected(created.roomId, created.memberId, true);

      const bob = rm.joinRoom(created.roomId, '', 'Bob');
      rm.setMemberConnected(created.roomId, bob.memberId, true);

      const res = rm.leaveRoom(created.roomId, created.memberId);
      expect(res.hostChanged).toBe(true);
      expect(res.newHostMemberId).toBe(bob.memberId);
      expect(
        res.state.members.find((m) => m.memberId === created.memberId),
      ).toBeUndefined();
      expect(
        res.state.members.find((m) => m.memberId === bob.memberId)?.isHost,
      ).toBe(true);
      expect(res.state.slots).toHaveLength(1);
      expect(res.state.slots[0].claimedByMemberId).toBe(bob.memberId);
      expect(rm.authenticateMember(created.roomId, created.hostToken)).toBeNull();
    });

    it('cancels grace migration if host reconnects at 59s, and promotes Editor > Player > Spectator at 60s', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-20T12:00:00.000Z'));

      const stateChanges: Array<{ roomId: string; state: RoomState }> = [];
      const rm = track(
        new RoomManager({
          hostDisconnectGraceMs: DEFAULT_HOST_DISCONNECT_GRACE_MS,
          onRoomStateChanged: (roomId, state) => {
            stateChanges.push({ roomId, state });
          },
        }),
      );

      const created = rm.createCustomRoom(
        makeCustomRoomOptions({ hostName: 'OrigHost' }),
      );
      rm.setMemberConnected(created.roomId, created.memberId, true);

      // Connect spectator earliest, then player, then editor latest
      vi.advanceTimersByTime(1000);
      const spec = rm.joinRoom(created.roomId, '', 'EarlySpec', {
        asSpectator: true,
      });
      rm.setMemberConnected(created.roomId, spec.memberId, true);

      vi.advanceTimersByTime(1000);
      const player = rm.joinRoom(created.roomId, '', 'MidPlayer');
      rm.setMemberConnected(created.roomId, player.memberId, true);

      vi.advanceTimersByTime(1000);
      const editor = rm.joinRoom(created.roomId, '', 'LateEditor');
      rm.setMemberConnected(created.roomId, editor.memberId, true);
      rm.grantEditAccess(created.roomId, created.memberId, editor.memberId);

      // Host disconnects -> reconnects at 59s -> stays host
      rm.setMemberConnected(created.roomId, created.memberId, false);
      vi.advanceTimersByTime(59_000);
      expect(rm.getMemberRole(created.roomId, created.memberId)?.isHost).toBe(
        true,
      );
      rm.setMemberConnected(created.roomId, created.memberId, true);
      vi.advanceTimersByTime(10_000);
      expect(rm.getMemberRole(created.roomId, created.memberId)?.isHost).toBe(
        true,
      );
      expect(stateChanges).toHaveLength(0);

      // Host disconnects again -> grace expires at 60s -> Editor beats Player & Spectator
      rm.setMemberConnected(created.roomId, created.memberId, false);
      vi.advanceTimersByTime(60_000);

      expect(stateChanges).toHaveLength(1);
      expect(rm.getMemberRole(created.roomId, editor.memberId)).toEqual({
        isHost: true,
        isEditor: false,
      });
      expect(rm.getMemberRole(created.roomId, created.memberId)).toEqual({
        isHost: false,
        isEditor: false,
      });

      // Former host reconnects after migration -> returns as regular non-host, non-editor member
      rm.setMemberConnected(created.roomId, created.memberId, true);
      expect(rm.getMemberRole(created.roomId, created.memberId)).toEqual({
        isHost: false,
        isEditor: false,
      });
      expect(rm.listRooms()[0].hostName).toBe('LateEditor');
    });

    it('tie-breaks same-tier candidates by earliest connectedSince, then lexicographical memberId, and handles unseated members & spectators', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-20T13:00:00.000Z'));

      const rm = track(new RoomManager());
      const created = rm.createRoom({
        parsedReplay: makeParsedReplay(),
        demoBuffer: Buffer.from('demo'),
        hostName: 'Host0',
      });
      rm.setMemberConnected(created.roomId, created.memberId, true);

      // Two unseated members and one seated player; also test exact same connectedSince tie-break
      const p1 = rm.joinRoom(created.roomId, '', 'PlayerA');
      const p2 = rm.joinRoom(created.roomId, '', 'PlayerB');
      const unseated = rm.joinRoom(created.roomId, '', 'UnseatedU');
      const spec = rm.joinRoom(created.roomId, '', 'SpecS', {
        asSpectator: true,
      });

      rm.claimSlot(created.roomId, p1.memberId, 0);
      rm.claimSlot(created.roomId, p2.memberId, 1);

      // Unseated & spec connect earlier than players, yet Players outrank Spectator/Unseated
      vi.advanceTimersByTime(1000);
      rm.setMemberConnected(created.roomId, unseated.memberId, true);
      rm.setMemberConnected(created.roomId, spec.memberId, true);

      // Both players connect at the exact same timestamp -> smaller memberId wins
      vi.advanceTimersByTime(1000);
      rm.setMemberConnected(created.roomId, p1.memberId, true);
      rm.setMemberConnected(created.roomId, p2.memberId, true);
      const expectedFirstPlayer =
        p1.memberId < p2.memberId ? p1.memberId : p2.memberId;
      const otherPlayer =
        expectedFirstPlayer === p1.memberId ? p2.memberId : p1.memberId;

      rm.setMemberConnected(created.roomId, created.memberId, false);
      vi.advanceTimersByTime(60_000);
      expect(rm.getMemberRole(created.roomId, expectedFirstPlayer)?.isHost).toBe(
        true,
      );

      // Now grant edit access to unseated member -> unseated Editor beats remaining seated Player!
      rm.grantEditAccess(created.roomId, expectedFirstPlayer, unseated.memberId);
      const leaveRes = rm.leaveRoom(created.roomId, expectedFirstPlayer);
      expect(leaveRes.hostChanged).toBe(true);
      expect(leaveRes.newHostMemberId).toBe(unseated.memberId);

      // Now both unseated host and otherPlayer leave -> only Spectator remains -> Spectator becomes host!
      rm.leaveRoom(created.roomId, otherPlayer);
      const specRes = rm.leaveRoom(created.roomId, unseated.memberId);
      expect(specRes.hostChanged).toBe(true);
      expect(specRes.newHostMemberId).toBe(spec.memberId);
    });

    it('marks awaiting-host when room is empty at grace expiry and promotes next connecting member', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-20T14:00:00.000Z'));

      const rm = track(new RoomManager());
      const created = rm.createCustomRoom(
        makeCustomRoomOptions({ hostName: 'SoloHost' }),
      );
      rm.setMemberConnected(created.roomId, created.memberId, true);

      // Host disconnects while room is empty -> grace expires -> no host yet
      rm.setMemberConnected(created.roomId, created.memberId, false);
      vi.advanceTimersByTime(60_000);
      expect(rm.getMemberRole(created.roomId, created.memberId)).toEqual({
        isHost: false,
        isEditor: false,
      });

      // New member joins and connects -> immediately promoted to host
      const newcomer = rm.joinRoom(created.roomId, '', 'Newcomer');
      const nextState = rm.setMemberConnected(
        created.roomId,
        newcomer.memberId,
        true,
      );
      expect(nextState).not.toBeNull();
      expect(rm.getMemberRole(created.roomId, newcomer.memberId)).toEqual({
        isHost: true,
        isEditor: false,
      });
    });
  });

  it('cancels the AFK warning on launch and gives a stopped lobby a fresh 30 minutes', () => {
    vi.useFakeTimers();
    const onAfkWarning = vi.fn();
    const rm = track(new RoomManager({ onAfkWarning }));
    const { roomId, memberId } = rm.createCustomRoom(makeCustomRoomOptions());
    rm.setMemberConnected(roomId, memberId, true);
    vi.advanceTimersByTime(25 * 60_000);
    expect(onAfkWarning).toHaveBeenCalledWith(roomId, 300_000);
    rm.beginMatchAttempt(roomId, 8452, 'attempt');
    expect(onAfkWarning).toHaveBeenLastCalledWith(roomId, null);
    vi.advanceTimersByTime(31 * 60_000);
    rm.updateMatchStatus(roomId, 'LIVE');
    vi.advanceTimersByTime(31 * 60_000);
    expect(onAfkWarning).toHaveBeenCalledTimes(2);
    rm.clearMatchAttempt(roomId, 'attempt');
    rm.updateMatchStatus(roomId, 'STOPPED');
    vi.advanceTimersByTime(24 * 60_000);
    rm.updateMatchStatus(roomId, 'STOPPED');
    vi.advanceTimersByTime(60_000);
    expect(onAfkWarning).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(5 * 60_000);
    expect(rm.hasRoom(roomId)).toBe(false);
  });

  describe('5. Empty inactive room idle cleanup (15m)', () => {
    it('keeps existing idle deadlines and uses live settings on the next disconnect', () => {
      vi.useFakeTimers();
      const rm = track(new RoomManager({ lobbyIdleTimeoutMs: 900_000 }));
      const room = rm.createCustomRoom(makeCustomRoomOptions({ title: 'Live settings' }));
      const disconnect = () => {
        rm.setMemberConnected(room.roomId, room.memberId, true);
        rm.setMemberConnected(room.roomId, room.memberId, false);
      };
      disconnect();
      rm.setLobbyTimeouts(60_000, 10_000);
      vi.advanceTimersByTime(60_000);
      expect(rm.hasRoom(room.roomId)).toBe(true);
      disconnect();
      vi.advanceTimersByTime(60_000);
      expect(rm.hasRoom(room.roomId)).toBe(false);
    });

    it('expires empty IDLE/STOPPED room after 15m, cancels on reconnect, and never expires while active', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-20T15:00:00.000Z'));

      const expired: Array<{ roomId: string; reason: string }> = [];
      const rm = track(
        new RoomManager({
          lobbyIdleTimeoutMs: DEFAULT_LOBBY_IDLE_TIMEOUT_MS,
          onRoomExpired: (roomId, reason) => {
            expired.push({ roomId, reason });
          },
        }),
      );

      // Room 1: IDLE -> disconnects -> reconnects at 14m59s (cancels) -> disconnects -> expires at 15m
      const r1 = rm.createCustomRoom(makeCustomRoomOptions({ title: 'IdleOne' }));
      rm.setMemberConnected(r1.roomId, r1.memberId, true);
      rm.setMemberConnected(r1.roomId, r1.memberId, false);

      expect(rm.getAdminRoomSnapshots()[0].idleSince).not.toBeNull();

      vi.advanceTimersByTime(14 * 60_000 + 59_000);
      expect(expired).toHaveLength(0);
      expect(rm.hasRoom(r1.roomId)).toBe(true);

      // Reconnect cancels idle timer
      rm.setMemberConnected(r1.roomId, r1.memberId, true);
      expect(rm.getAdminRoomSnapshots()[0].idleSince).toBeNull();
      vi.advanceTimersByTime(10 * 60_000);
      expect(expired).toHaveLength(0);

      // Disconnect again -> expires after full 15m
      rm.setMemberConnected(r1.roomId, r1.memberId, false);
      vi.advanceTimersByTime(15 * 60_000);
      expect(expired).toHaveLength(1);
      expect(expired[0].roomId).toBe(r1.roomId);
      expect(rm.hasRoom(r1.roomId)).toBe(false);

      // Room 2: Active match (WAITING_FOR_CLIENTS -> LIVE) NEVER expires while empty
      const r2 = rm.createCustomRoom(makeCustomRoomOptions({ title: 'ActiveTwo' }));
      rm.setMemberConnected(r2.roomId, r2.memberId, true);
      rm.beginMatchAttempt(r2.roomId, 8452, 'att-2');
      rm.updateMatchStatus(r2.roomId, 'WAITING_FOR_CLIENTS');
      rm.setMemberConnected(r2.roomId, r2.memberId, false);

      vi.advanceTimersByTime(30 * 60_000);
      expect(rm.hasRoom(r2.roomId)).toBe(true);
      expect(expired).toHaveLength(1);

      rm.updateMatchStatus(r2.roomId, 'LIVE');
      vi.advanceTimersByTime(30 * 60_000);
      expect(rm.hasRoom(r2.roomId)).toBe(true);
      expect(expired).toHaveLength(1);

      // Once STOPPED while empty -> expires after 15m
      rm.updateMatchStatus(r2.roomId, 'STOPPED');
      rm.clearMatchAttempt(r2.roomId, 'att-2');
      vi.advanceTimersByTime(15 * 60_000);
      expect(rm.hasRoom(r2.roomId)).toBe(false);
      expect(expired).toHaveLength(2);
      expect(expired[1].roomId).toBe(r2.roomId);
    });
  });

  describe('6. 24-hour non-renewing member access deadline', () => {
    it('authenticates at 23h59m without renewing expiresAt and returns null at 24h00m01s', () => {
      let nowMs = Date.parse('2026-12-20T00:00:00.000Z');
      const rm = track(
        new RoomManager({
          now: () => nowMs,
          roomAccessMaxAgeMs: DEFAULT_ROOM_ACCESS_MAX_AGE_MS,
        }),
      );

      const created = rm.createCustomRoom(makeCustomRoomOptions());
      rm.setMemberConnected(created.roomId, created.memberId, true);
      const expectedExpiresAt = nowMs + DEFAULT_ROOM_ACCESS_MAX_AGE_MS;

      // At 23h59m: valid, expiresAt unchanged
      nowMs += 23 * 60 * 60_000 + 59 * 60_000;
      const authBefore = rm.authenticateMember(created.roomId, created.hostToken);
      expect(authBefore).not.toBeNull();
      expect(authBefore!.expiresAt).toBe(expectedExpiresAt);
      expect(authBefore!.isHost).toBe(true);
      expect(authBefore!.isEditor).toBe(false);

      // Reconnecting/auth activity must not extend expiresAt
      rm.setMemberConnected(created.roomId, created.memberId, false);
      rm.setMemberConnected(created.roomId, created.memberId, true);

      // At 24h00m01s: expired -> null
      nowMs += 61_000;
      expect(rm.authenticateMember(created.roomId, created.hostToken)).toBeNull();
    });
  });

  describe('7. beginMatchAttempt / clearMatchAttempt / getLaunchPayload gating', () => {
    it('rejects getLaunchPayload with 409 MATCH_NOT_ACTIVE while IDLE/STOPPED, returns bound port while active, and ignores stale clearMatchAttempt', () => {
      const rm = track(new RoomManager());
      const created = rm.createCustomRoom(
        makeCustomRoomOptions({ hostPort: 8452 }),
      );

      // While IDLE -> 409 MATCH_NOT_ACTIVE
      try {
        rm.getLaunchPayload(created.roomId, created.hostToken, '203.0.113.10');
        expect.unreachable('should have thrown MATCH_NOT_ACTIVE');
      } catch (err) {
        expect(err).toBeInstanceOf(RoomError);
        expect((err as RoomError).statusCode).toBe(409);
        expect((err as RoomError).code).toBe('MATCH_NOT_ACTIVE');
      }

      // Active match status without bound port -> still 409 MATCH_NOT_ACTIVE
      rm.updateMatchStatus(created.roomId, 'WAITING_FOR_CLIENTS');
      expect(() =>
        rm.getLaunchPayload(created.roomId, created.hostToken, '203.0.113.10'),
      ).toThrowError(RoomError);

      // Bind attempt 1 on port 8455 -> launch returns 8455
      const boundState = rm.beginMatchAttempt(created.roomId, 8455, 'attempt-1');
      expect(boundState.activeHostPort).toBe(8455);
      const payload1 = rm.getLaunchPayload(
        created.roomId,
        created.hostToken,
        '203.0.113.10',
      );
      expect(payload1.hostPort).toBe(8455);

      // Start attempt 2 on port 8457; stale clearMatchAttempt('attempt-1') MUST be ignored
      rm.beginMatchAttempt(created.roomId, 8457, 'attempt-2');
      rm.clearMatchAttempt(created.roomId, 'attempt-1');
      expect(rm.getRoomState(created.roomId).activeHostPort).toBe(8457);
      expect(
        rm.getLaunchPayload(created.roomId, created.hostToken, '203.0.113.10')
          .hostPort,
      ).toBe(8457);

      // Transition to STOPPED -> rejects with 409 even before clearMatchAttempt
      rm.updateMatchStatus(created.roomId, 'STOPPED');
      expect(() =>
        rm.getLaunchPayload(created.roomId, created.hostToken, '203.0.113.10'),
      ).toThrowError(RoomError);

      // Matching clearMatchAttempt('attempt-2') clears activeHostPort
      rm.clearMatchAttempt(created.roomId, 'attempt-2');
      expect(rm.getRoomState(created.roomId).activeHostPort).toBeNull();
    });
  });

  describe('8. Room-scoped setLastCompletedMatch & updateCompletedMatchReportNote', () => {
    it('targets only the named room and leaves other rooms untouched', () => {
      const rm = track(new RoomManager());
      const roomA = rm.createCustomRoom(makeCustomRoomOptions({ title: 'A' }));
      const roomB = rm.createCustomRoom(makeCustomRoomOptions({ title: 'B' }));

      const summaryA = makeCompletedSummary(roomA.roomId, 'match-a');
      const summaryB = makeCompletedSummary(roomB.roomId, 'match-b');

      const updatedA = rm.setLastCompletedMatch(roomA.roomId, summaryA);
      expect(updatedA?.lastCompletedMatch?.matchId).toBe('match-a');
      expect(rm.getRoomState(roomB.roomId).lastCompletedMatch).toBeUndefined();

      // Wrong roomId returns null
      expect(rm.setLastCompletedMatch(roomB.roomId, summaryA)).toBeNull();

      const updatedB = rm.setLastCompletedMatch(roomB.roomId, summaryB);
      expect(updatedB?.lastCompletedMatch?.matchId).toBe('match-b');

      // Annotate report in room A only
      const annotatedA = rm.updateCompletedMatchReportNote(
        roomA.roomId,
        'match-a',
        'rep-1',
        'Confirmed in A only',
      );
      expect(annotatedA?.lastCompletedMatch?.reports[0].postGameNote).toBe(
        'Confirmed in A only',
      );
      expect(
        rm.getRoomState(roomB.roomId).lastCompletedMatch?.reports[0]
          .postGameNote,
      ).toBeUndefined();

      // Wrong roomId for match-a returns null
      expect(
        rm.updateCompletedMatchReportNote(
          roomB.roomId,
          'match-a',
          'rep-1',
          'Should not apply',
        ),
      ).toBeNull();
    });
  });
});
