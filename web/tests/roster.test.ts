import { describe, expect, it } from 'vitest';

import type { SlotAssignment } from '@bar-resume/shared';

import {
  buildCliFallbackCommand,
  buildInviteUrl,
  buildLaunchUri,
  describePlayerActivity,
  extractInviteRoomId,
  filterLocalReplays,
  formatFramesAsTime,
  formatLaunchButtonLabel,
  formatMatchStatusLabel,
  formatReplayDate,
  formatReplayFileSize,
  getSlotActionModel,
  groupSlotsByAllyTeam,
  isLaunchEnabled,
  parseTimeToFrames,
  shouldInvalidateLaunchPreview,
  shouldSyncTimelineInput,
  teamColorToCss,
} from '../src/rosterLogic.js';

function makeSlot(overrides: Partial<SlotAssignment> = {}): SlotAssignment {
  return {
    playerNum: 0,
    originalName: 'Commander0',
    teamId: 0,
    allyTeamId: 0,
    originalStatus: 'active',
    lastCommandFrame: 8900,
    mode: 'unclaimed',
    claimedByMemberId: null,
    claimedByName: null,
    ...overrides,
  };
}

describe('rosterLogic time formatting and parsing', () => {
  it('formats simulation frames at 30 fps as MM:SS', () => {
    expect(formatFramesAsTime(0)).toBe('00:00');
    expect(formatFramesAsTime(1800)).toBe('01:00');
    expect(formatFramesAsTime(9000)).toBe('05:00');
    expect(formatFramesAsTime(27000)).toBe('15:00');
    expect(formatFramesAsTime(9045)).toBe('05:01');
    expect(formatFramesAsTime(-100)).toBe('00:00');
    expect(formatFramesAsTime(Number.NaN)).toBe('00:00');
  });

  it('parses MM:SS and HH:MM:SS into clamped simulation frames (30 fps)', () => {
    expect(parseTimeToFrames('05:00', 30000)).toBe(9000);
    expect(parseTimeToFrames('1:30', 30000)).toBe(2700);
    expect(parseTimeToFrames('00:00', 30000)).toBe(1);
    expect(parseTimeToFrames('99:00', 30000)).toBe(29999);
    expect(parseTimeToFrames('01:00:00', 200000)).toBe(108000);

    expect(() => parseTimeToFrames('', 30000)).toThrow();
    expect(() => parseTimeToFrames('abc', 30000)).toThrow();
    expect(() => parseTimeToFrames('05:75', 30000)).toThrow();
    expect(() => parseTimeToFrames('-1:00', 30000)).toThrow();
  });
});

describe('describePlayerActivity', () => {
  it('flags resigned, disconnected, and spectator slots clearly', () => {
    const resigned = describePlayerActivity(
      makeSlot({ originalStatus: 'resigned', lastCommandFrame: 2400 }),
      9000,
    );
    expect(resigned.badge).toBe('Resigned');
    expect(resigned.tone).toBe('muted');

    const disconnected = describePlayerActivity(
      makeSlot({ originalStatus: 'disconnected', lastCommandFrame: 5400 }),
      9000,
    );
    expect(disconnected.badge).toBe('Disconnected');
    expect(disconnected.tone).toBe('warn');
    expect(disconnected.detail).toContain('03:00');

    const spectator = describePlayerActivity(
      makeSlot({
        originalStatus: 'spectator',
        allyTeamId: null,
        mode: 'spectator',
        lastCommandFrame: null,
      }),
      9000,
    );
    expect(spectator.badge).toBe('Spectator');
    expect(spectator.tone).toBe('muted');
  });

  it('flags stale active players with "No input for Xm" warning badge', () => {
    const active = describePlayerActivity(
      makeSlot({ originalStatus: 'active', lastCommandFrame: 8500 }),
      9000,
    );
    expect(active.badge).toBe('Active');
    expect(active.tone).toBe('active');
    expect(active.detail).toContain('04:43');

    const stale = describePlayerActivity(
      makeSlot({ originalStatus: 'active', lastCommandFrame: 3600 }),
      9000,
    );
    expect(stale.badge).toBe('No input for 3m');
    expect(stale.tone).toBe('warn');
    expect(stale.detail).toContain('02:00');

    const neverCmdLate = describePlayerActivity(
      makeSlot({ originalStatus: 'active', lastCommandFrame: null }),
      5400,
    );
    expect(neverCmdLate.badge).toBe('No input for 3m');
    expect(neverCmdLate.tone).toBe('warn');

    const neverCmdEarly = describePlayerActivity(
      makeSlot({ originalStatus: 'active', lastCommandFrame: null }),
      600,
    );
    expect(neverCmdEarly.badge).toBe('Active');
    expect(neverCmdEarly.tone).toBe('active');
  });
});

describe('groupSlotsByAllyTeam and slot action state', () => {
  it('groups combat slots by allyTeamId ascending and separates spectators', () => {
    const slots: SlotAssignment[] = [
      makeSlot({ playerNum: 3, teamId: 3, allyTeamId: 1 }),
      makeSlot({
        playerNum: 4,
        teamId: 0,
        allyTeamId: null,
        originalStatus: 'spectator',
        mode: 'spectator',
      }),
      makeSlot({ playerNum: 1, teamId: 1, allyTeamId: 0 }),
      makeSlot({
        playerNum: 2,
        teamId: 2,
        allyTeamId: 1,
        originalStatus: 'resigned',
      }),
      makeSlot({ playerNum: 0, teamId: 0, allyTeamId: 0 }),
    ];

    const grouped = groupSlotsByAllyTeam(slots);
    expect([...grouped.allyTeams.keys()]).toEqual([0, 1]);
    expect(grouped.allyTeams.get(0)?.map((s) => s.playerNum)).toEqual([0, 1]);
    expect(grouped.allyTeams.get(1)?.map((s) => s.playerNum)).toEqual([2, 3]);
    expect(grouped.spectators.map((s) => s.playerNum)).toEqual([4]);
  });

  it('computes claim/unclaim and AI vs /take toggle permissions accurately', () => {
    const unclaimed = makeSlot({ playerNum: 0, mode: 'unclaimed' });
    expect(getSlotActionModel(unclaimed, 'm1', false, false)).toMatchObject({
      canClaim: true,
      canUnclaim: false,
      canToggleAi: false,
      aiToggleState: 'take',
    });

    const hostUnclaimed = getSlotActionModel(unclaimed, 'host', true, false);
    expect(hostUnclaimed).toMatchObject({
      canClaim: true,
      canUnclaim: false,
      canToggleAi: true,
      aiToggleState: 'take',
    });

    const aiSlot = makeSlot({
      playerNum: 1,
      mode: 'ai',
      aiShortName: 'BARb',
    });
    expect(getSlotActionModel(aiSlot, 'host', true, false)).toMatchObject({
      canClaim: true,
      canUnclaim: false,
      canToggleAi: true,
      aiToggleState: 'ai',
    });

    const claimedSelf = makeSlot({
      playerNum: 2,
      mode: 'human',
      claimedByMemberId: 'm1',
      claimedByName: 'Alice',
    });
    expect(getSlotActionModel(claimedSelf, 'm1', false, false)).toMatchObject({
      canClaim: false,
      canUnclaim: true,
      isClaimedBySelf: true,
    });

    const claimedOther = makeSlot({
      playerNum: 2,
      mode: 'human',
      claimedByMemberId: 'm2',
      claimedByName: 'Bob',
    });
    expect(getSlotActionModel(claimedOther, 'm1', false, false)).toMatchObject({
      canClaim: false,
      canUnclaim: false,
      canToggleAi: false,
    });
    expect(getSlotActionModel(claimedOther, 'host', true, false)).toMatchObject({
      canClaim: false,
      canUnclaim: true,
      canToggleAi: true,
    });

    const resigned = makeSlot({ playerNum: 3, originalStatus: 'resigned' });
    expect(getSlotActionModel(resigned, 'host', true, false)).toMatchObject({
      canClaim: false,
      canUnclaim: false,
      canToggleAi: false,
    });

    const spec = makeSlot({
      playerNum: 4,
      allyTeamId: null,
      originalStatus: 'spectator',
      mode: 'spectator',
    });
    expect(getSlotActionModel(spec, 'host', true, false)).toMatchObject({
      canClaim: true,
      canUnclaim: false,
      canToggleAi: false,
    });

    expect(getSlotActionModel(unclaimed, 'host', true, true)).toMatchObject({
      canClaim: false,
      canUnclaim: false,
      canToggleAi: false,
    });
  });
});

describe('launch URI, CLI fallback, invite links, status labels, and colors', () => {
  it('generates exact bar-resume://join URI and CLI fallback command', () => {
    const uri = buildLaunchUri(
      'http://192.168.1.50:3000',
      'room-abc123',
      'tok_xyz+1',
    );
    expect(uri).toBe(
      'bar-resume://join?server=http%3A%2F%2F192.168.1.50%3A3000&room=room-abc123&token=tok_xyz%2B1',
    );
    expect(buildCliFallbackCommand(uri)).toBe(
      `bar-resume-launcher join "${uri}"`,
    );
  });

  it('extracts invite roomId from /room/<id> and /rooms/<id> paths and builds invite URLs', () => {
    expect(extractInviteRoomId('/room/abc123')).toBe('abc123');
    expect(extractInviteRoomId('/rooms/abc123/')).toBe('abc123');
    expect(extractInviteRoomId('/')).toBeNull();
    expect(extractInviteRoomId('/other/abc123')).toBeNull();

    expect(buildInviteUrl('https://resume.example.com/', 'abc123')).toBe(
      'https://resume.example.com/room/abc123',
    );
  });

  it('formats match statuses and team RGB colors cleanly', () => {
    expect(formatMatchStatusLabel('IDLE')).toEqual({
      label: 'Waiting',
      tone: 'idle',
    });
    expect(formatMatchStatusLabel('REPLAYING_DEMO')).toEqual({
      label: 'Catching Up',
      tone: 'progress',
    });
    expect(formatMatchStatusLabel('SYNC_BARRIER')).toEqual({
      label: 'Syncing',
      tone: 'progress',
    });
    expect(formatMatchStatusLabel('LIVE')).toEqual({
      label: 'LIVE',
      tone: 'live',
    });

    expect(teamColorToCss([1, 0.5, 0], 0)).toBe('rgb(255, 128, 0)');
    expect(teamColorToCss(null, 2)).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('enables Launch BAR only once matchStatus indicates spring-dedicated is listening', () => {
    expect(isLaunchEnabled('IDLE')).toBe(false);
    expect(isLaunchEnabled('STOPPED')).toBe(false);
    expect(isLaunchEnabled('ERROR')).toBe(false);

    expect(isLaunchEnabled('WAITING_FOR_CLIENTS')).toBe(true);
    expect(isLaunchEnabled('REPLAYING_DEMO')).toBe(true);
    expect(isLaunchEnabled('SYNC_BARRIER')).toBe(true);
    expect(isLaunchEnabled('LIVE')).toBe(true);
  });

  it('formats Launch BAR vs Launch / Rejoin BAR button label depending on matchStatus', () => {
    expect(formatLaunchButtonLabel('IDLE', 'Alice')).toBe('Launch BAR as Alice');
    expect(formatLaunchButtonLabel('WAITING_FOR_CLIENTS', 'Alice')).toBe(
      'Launch BAR as Alice',
    );
    expect(formatLaunchButtonLabel('REPLAYING_DEMO', 'Alice')).toBe(
      'Launch BAR as Alice',
    );
    expect(formatLaunchButtonLabel('SYNC_BARRIER', 'Alice')).toBe(
      'Launch BAR as Alice',
    );
    expect(formatLaunchButtonLabel('LIVE', 'Alice')).toBe(
      'Launch / Rejoin BAR as Alice',
    );
  });

  it('invalidates launch preview when claimedPlayerNum changes or is unclaimed', () => {
    expect(shouldInvalidateLaunchPreview(undefined, null)).toBe(false);
    expect(shouldInvalidateLaunchPreview(undefined, 0)).toBe(false);
    expect(shouldInvalidateLaunchPreview(0, 0)).toBe(false);
    expect(shouldInvalidateLaunchPreview(null, null)).toBe(false);

    expect(shouldInvalidateLaunchPreview(0, 1)).toBe(true);
    expect(shouldInvalidateLaunchPreview(0, null)).toBe(true);
    expect(shouldInvalidateLaunchPreview(null, 2)).toBe(true);
  });

  it('avoids clobbering focused timeline input unless targetFrame actually changed', () => {
    // Unfocused -> always sync
    expect(
      shouldSyncTimelineInput({
        isFocused: false,
        nextTargetFrame: 9000,
        lastTargetFrame: 9000,
      }),
    ).toBe(true);

    // Focused with unchanged targetFrame (e.g. another player clicked Ready) -> do not clobber
    expect(
      shouldSyncTimelineInput({
        isFocused: true,
        nextTargetFrame: 9000,
        lastTargetFrame: 9000,
      }),
    ).toBe(false);

    // Focused when targetFrame actually changed -> sync to new frame
    expect(
      shouldSyncTimelineInput({
        isFocused: true,
        nextTargetFrame: 10800,
        lastTargetFrame: 9000,
      }),
    ).toBe(true);

    // Focused on initial render (lastTargetFrame === null) -> do not overwrite
    expect(
      shouldSyncTimelineInput({
        isFocused: true,
        nextTargetFrame: 9000,
        lastTargetFrame: null,
      }),
    ).toBe(false);
  });

  it('formats local replay file sizes/dates and filters replays by multi-term query', () => {
    expect(formatReplayFileSize(0)).toBe('0 KB');
    expect(formatReplayFileSize(512 * 1024)).toBe('512 KB');
    expect(formatReplayFileSize(3 * 1024 * 1024)).toBe('3.00 MB');

    const dec17 = new Date(2026, 11, 17, 21, 32).getTime();
    expect(formatReplayDate(dec17)).toBe('2026-12-17 21:32');

    const entries = [
      {
        fileName: '2026-12-17_21-32-57-555_Kings Assault v1.3_2026.09.03.sdfz',
        sizeBytes: 3_240_194,
        mtimeMs: dec17,
      },
      {
        fileName: '2026-12-06_15-06-28-111_Supreme Isthmus v2.1_2026.09.03.sdfz',
        sizeBytes: 5_682_025,
        mtimeMs: new Date(2026, 11, 6, 15, 6).getTime(),
      },
    ];

    expect(filterLocalReplays(entries, '')).toHaveLength(2);
    expect(filterLocalReplays(entries, 'kings 2026-12-17')).toEqual([entries[0]]);
    expect(filterLocalReplays(entries, 'supreme v2.1')).toEqual([entries[1]]);
    expect(filterLocalReplays(entries, 'nonexistent')).toEqual([]);
  });
});
