import {
  armsRaceRoster,
  campaignForMode,
  GAME_MODES,
  isMatchStatusActive,
  GLASSWAKE_MAX_PLAYERS,
  LAST_TOLL_MAX_PLAYERS,
  RTD_MAX_PLAYERS,
  TD_VERSUS_MIN_PLAYERS,
  TD_VERSUS_MAX_PLAYERS,
} from '@within-reason/shared';
import { isArmsRaceRoom, isGlasswakeRoom, isLastTollRoom, isRtdRoom } from './customLobbyLogic.js';

import type {
  MatchStatus,
  MatchSyncProgress,
  PlayerLoadState,
  ReplayTeamInfo,
  RoomMember,
  RoomState,
  SlotAssignment,
} from '@within-reason/shared';

export type RoomSlot = SlotAssignment;

export const SIMULATION_FPS = 30;
export const STALE_INPUT_THRESHOLD_FRAMES = SIMULATION_FPS * 60; // 1 minute

export interface PlayerActivityDescription {
  badge: string;
  tone: 'active' | 'warn' | 'muted';
  detail: string;
}

export interface GroupedSlots {
  allyTeams: Map<number, RoomSlot[]>;
  spectators: RoomSlot[];
}

export interface SlotActionModel {
  canClaim: boolean;
  canUnclaim: boolean;
  isClaimedBySelf: boolean;
  canToggleAi: boolean;
  aiToggleState: 'ai' | 'take';
  statusNote: string;
}

const FALLBACK_TEAM_PALETTE = [
  '#38bdf8',
  '#f97316',
  '#22c55e',
  '#eab308',
  '#a855f7',
  '#ec4899',
  '#14b8a6',
  '#ef4444',
];

export function formatFramesAsTime(frames: number): string {
  if (!Number.isFinite(frames) || frames <= 0) {
    return '00:00';
  }
  const totalSeconds = Math.floor(frames / SIMULATION_FPS);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function parseTimeToFrames(mmss: string, totalFrames: number): number {
  const trimmed = mmss.trim();
  if (!trimmed) {
    throw new Error('Timestamp cannot be empty');
  }

  const parts = trimmed.split(':');
  if (parts.length !== 2 && parts.length !== 3) {
    throw new Error('Expected MM:SS or HH:MM:SS timestamp');
  }

  let hours = 0;
  let minutes = 0;
  let seconds = 0;

  if (parts.length === 2) {
    if (!/^\d+$/.test(parts[0]) || !/^\d{1,2}$/.test(parts[1])) {
      throw new Error('Timestamp must contain numeric MM:SS values');
    }
    minutes = Number(parts[0]);
    seconds = Number(parts[1]);
  } else {
    if (
      !/^\d+$/.test(parts[0]) ||
      !/^\d{1,2}$/.test(parts[1]) ||
      !/^\d{1,2}$/.test(parts[2])
    ) {
      throw new Error('Timestamp must contain numeric HH:MM:SS values');
    }
    hours = Number(parts[0]);
    minutes = Number(parts[1]);
    seconds = Number(parts[2]);
    if (minutes >= 60) {
      throw new Error('Minutes must be between 00 and 59 in HH:MM:SS');
    }
  }

  if (seconds >= 60) {
    throw new Error('Seconds must be between 00 and 59');
  }

  const maxValidFrame = Math.max(1, Math.floor(totalFrames) - 1);
  const rawFrames = (hours * 3600 + minutes * 60 + seconds) * SIMULATION_FPS;
  return Math.min(Math.max(rawFrames, 1), maxValidFrame);
}

export function describePlayerActivity(
  slot: RoomSlot,
  targetFrame: number,
): PlayerActivityDescription {
  if (slot.originalStatus === 'spectator') {
    return {
      badge: 'Spectator',
      tone: 'muted',
      detail: 'Original match spectator',
    };
  }

  if (slot.originalStatus === 'resigned') {
    const lastSeen =
      slot.lastCommandFrame !== null
        ? `Last input at ${formatFramesAsTime(slot.lastCommandFrame)}`
        : 'No recorded input before resignation';
    return {
      badge: 'Resigned',
      tone: 'muted',
      detail: lastSeen,
    };
  }

  if (slot.originalStatus === 'disconnected') {
    const lastSeen =
      slot.lastCommandFrame !== null
        ? `Last input at ${formatFramesAsTime(slot.lastCommandFrame)}`
        : 'Disconnected before issuing commands';
    return {
      badge: 'Disconnected',
      tone: 'warn',
      detail: lastSeen,
    };
  }

  if (slot.lastCommandFrame === null) {
    if (targetFrame >= STALE_INPUT_THRESHOLD_FRAMES) {
      const idleMinutes = Math.max(
        1,
        Math.floor(targetFrame / STALE_INPUT_THRESHOLD_FRAMES),
      );
      return {
        badge: `No input for ${idleMinutes}m`,
        tone: 'warn',
        detail: `No commands recorded before ${formatFramesAsTime(targetFrame)}`,
      };
    }
    return {
      badge: 'Active',
      tone: 'active',
      detail: 'No commands recorded yet',
    };
  }

  const idleFrames = Math.max(0, targetFrame - slot.lastCommandFrame);
  if (idleFrames >= STALE_INPUT_THRESHOLD_FRAMES) {
    const idleMinutes = Math.floor(idleFrames / STALE_INPUT_THRESHOLD_FRAMES);
    return {
      badge: `No input for ${idleMinutes}m`,
      tone: 'warn',
      detail: `Last input at ${formatFramesAsTime(slot.lastCommandFrame)}`,
    };
  }

  return {
    badge: 'Active',
    tone: 'active',
    detail: `Last input at ${formatFramesAsTime(slot.lastCommandFrame)}`,
  };
}

export function groupSlotsByAllyTeam(slots: RoomSlot[]): GroupedSlots {
  const allyMap = new Map<number, RoomSlot[]>();
  const spectators: RoomSlot[] = [];

  for (const slot of slots) {
    if (
      slot.originalStatus === 'spectator' ||
      slot.mode === 'spectator' ||
      slot.allyTeamId === null
    ) {
      spectators.push(slot);
      continue;
    }

    let list = allyMap.get(slot.allyTeamId);
    if (!list) {
      list = [];
      allyMap.set(slot.allyTeamId, list);
    }
    list.push(slot);
  }

  const sortedAllyTeams = new Map<number, RoomSlot[]>();
  for (const allyId of [...allyMap.keys()].sort((a, b) => a - b)) {
    const group = allyMap.get(allyId)!;
    group.sort((a, b) => a.playerNum - b.playerNum);
    sortedAllyTeams.set(allyId, group);
  }

  spectators.sort((a, b) => a.playerNum - b.playerNum);

  return {
    allyTeams: sortedAllyTeams,
    spectators,
  };
}

export function getSlotActionModel(
  slot: RoomSlot,
  currentMemberId: string | null,
  canEdit: boolean,
  isMatchActive: boolean,
): SlotActionModel {
  const isClaimedBySelf =
    currentMemberId !== null && slot.claimedByMemberId === currentMemberId;
  const isClaimedByOther =
    slot.claimedByMemberId !== null && slot.claimedByMemberId !== currentMemberId;
  const aiToggleState: 'ai' | 'take' = slot.mode === 'ai' ? 'ai' : 'take';

  if (slot.originalStatus === 'resigned') {
    return {
      canClaim: false,
      canUnclaim: false,
      isClaimedBySelf: false,
      canToggleAi: false,
      aiToggleState: 'take',
      statusNote: 'Resigned slots cannot be claimed or assigned to AI',
    };
  }

  if (isMatchActive) {
    return {
      canClaim: false,
      canUnclaim: false,
      isClaimedBySelf,
      canToggleAi: false,
      aiToggleState,
      statusNote: 'Lobby locked while match is running',
    };
  }

  const isSpectator = slot.originalStatus === 'spectator' || slot.mode === 'spectator';
  const canClaim = !isClaimedBySelf && !isClaimedByOther;
  const canUnclaim = isClaimedBySelf || (canEdit && isClaimedByOther);
  const canToggleAi = canEdit && !isSpectator;

  let statusNote = 'Open (/take)';
  if (isClaimedBySelf) {
    statusNote = 'Claimed by you';
  } else if (isClaimedByOther) {
    statusNote = `Claimed by ${slot.claimedByName ?? 'another player'}`;
  } else if (slot.mode === 'ai') {
    statusNote = `AI: ${slot.aiShortName ?? 'BARb'}${slot.aiVersion ? ` (${slot.aiVersion})` : ''}`;
  } else if (isSpectator) {
    statusNote = 'Open Spectator Slot';
  }

  return {
    canClaim,
    canUnclaim,
    isClaimedBySelf,
    canToggleAi,
    aiToggleState,
    statusNote,
  };
}

export function buildLaunchUri(
  serverOrigin: string,
  roomId: string,
  joinToken: string,
): string {
  return (
    `within-reason://join?server=${encodeURIComponent(serverOrigin)}` +
    `&room=${encodeURIComponent(roomId)}` +
    `&token=${encodeURIComponent(joinToken)}`
  );
}

export function buildCliFallbackCommand(launchUri: string): string {
  return `within-reason-launcher join "${launchUri}"`;
}

export function extractInviteRoomId(pathname: string): string | null {
  const match = pathname.match(/^\/rooms?\/([^/?#]+)\/?$/);
  if (!match) {
    return null;
  }
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export function buildInviteUrl(origin: string, roomId: string): string {
  const normalized = origin.replace(/\/+$/, '');
  return `${normalized}/room/${encodeURIComponent(roomId)}`;
}

export { isMatchStatusActive };

export function isServerDownloadingAssets(
  matchStatus: MatchStatus,
  matchStatusDetail?: string | null,
): boolean {
  return (
    matchStatus === 'WAITING_FOR_CLIENTS' &&
    (matchStatusDetail ?? '').startsWith('Downloading missing')
  );
}

export function isLaunchEnabled(
  matchStatus: MatchStatus,
  matchStatusDetail?: string | null,
): boolean {
  if (!isMatchStatusActive(matchStatus)) {
    return false;
  }
  return !isServerDownloadingAssets(matchStatus, matchStatusDetail);
}

export function getLaunchDisabledReason(
  matchStatus: MatchStatus,
  matchStatusDetail?: string | null,
): string | null {
  if (isServerDownloadingAssets(matchStatus, matchStatusDetail)) {
    return 'Downloading map/game on server…';
  }
  if (!isMatchStatusActive(matchStatus)) {
    return 'Start the match first';
  }
  return null;
}

export function formatLaunchButtonLabel(
  matchStatus: MatchStatus,
  playerName: string,
  isSpectator = false,
): string {
  if (isSpectator) {
    const prefix =
      matchStatus === 'LIVE' ? 'Spectate Live BAR' : 'Spectate BAR';
    return `${prefix} as ${playerName}`;
  }
  const prefix = matchStatus === 'LIVE' ? 'Launch / Rejoin BAR' : 'Launch BAR';
  return `${prefix} as ${playerName}`;
}

export function shouldInvalidateLaunchPreview(
  prevClaimedPlayerNum: number | null | undefined,
  nextClaimedPlayerNum: number | null,
): boolean {
  return (
    prevClaimedPlayerNum !== undefined &&
    prevClaimedPlayerNum !== nextClaimedPlayerNum
  );
}

export function shouldSyncTimelineInput(params: {
  isFocused: boolean;
  nextTargetFrame: number;
  lastTargetFrame: number | null;
}): boolean {
  if (!params.isFocused) {
    return true;
  }
  return (
    params.lastTargetFrame !== null &&
    params.nextTargetFrame !== params.lastTargetFrame
  );
}

export function formatMatchStatusLabel(status: MatchStatus): {
  label: string;
  tone: 'idle' | 'progress' | 'live' | 'error';
} {
  switch (status) {
    case 'IDLE':
      return { label: 'Waiting', tone: 'idle' };
    case 'WAITING_FOR_CLIENTS':
      return { label: 'Waiting for Clients', tone: 'progress' };
    case 'REPLAYING_DEMO':
      return { label: 'Catching Up', tone: 'progress' };
    case 'SYNC_BARRIER':
      return { label: 'Syncing', tone: 'progress' };
    case 'LIVE':
      return { label: 'LIVE', tone: 'live' };
    case 'STOPPED':
      return { label: 'Stopped', tone: 'idle' };
    case 'ERROR':
      return { label: 'Error', tone: 'error' };
  }
}

export function teamColorToCss(
  rgb: [number, number, number] | null | undefined,
  teamId: number,
): string {
  if (!rgb || rgb.length < 3) {
    return FALLBACK_TEAM_PALETTE[Math.abs(teamId) % FALLBACK_TEAM_PALETTE.length];
  }
  const maxVal = Math.max(rgb[0], rgb[1], rgb[2]);
  const scale = maxVal <= 1.001 ? 255 : 1;
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n * scale)));
  return `rgb(${clamp(rgb[0])}, ${clamp(rgb[1])}, ${clamp(rgb[2])})`;
}

export function buildTeamColorMap(
  teams: ReplayTeamInfo[],
): Map<number, string> {
  const map = new Map<number, string>();
  for (const team of teams) {
    map.set(team.teamId, teamColorToCss(team.rgbColor, team.teamId));
  }
  return map;
}

export function formatReplayFileSize(sizeBytes: number): string {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return '0 KB';
  }
  if (sizeBytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
  }
  return `${(sizeBytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatReplayDate(mtimeMs: number): string {
  if (!Number.isFinite(mtimeMs) || mtimeMs <= 0) {
    return 'Unknown date';
  }
  const d = new Date(mtimeMs);
  if (Number.isNaN(d.getTime())) {
    return 'Unknown date';
  }
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hours = String(d.getHours()).padStart(2, '0');
  const mins = String(d.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day} ${hours}:${mins}`;
}

export interface BulkAiActionState {
  visible: boolean;
  canFillAi: boolean;
  canClearAi: boolean;
  eligibleUnclaimedCount: number;
  aiCount: number;
}

export interface InGameSlotBadge {
  label: string;
  tone: 'ingame' | 'loaded' | 'loading' | 'waiting' | 'disconnected';
}

export function getBulkAiActionState(
  slots: RoomSlot[],
  canEdit: boolean,
  isMatchActive: boolean,
): BulkAiActionState {
  if (!canEdit) {
    return {
      visible: false,
      canFillAi: false,
      canClearAi: false,
      eligibleUnclaimedCount: 0,
      aiCount: 0,
    };
  }

  const humanTeamIds = new Set<number>();
  for (const slot of slots) {
    if (slot.mode === 'human' && slot.claimedByMemberId !== null) {
      humanTeamIds.add(slot.teamId);
    }
  }

  let eligibleUnclaimedCount = 0;
  let aiCount = 0;
  for (const slot of slots) {
    if (
      slot.originalStatus !== 'resigned' &&
      slot.originalStatus !== 'spectator' &&
      slot.mode === 'unclaimed' &&
      slot.claimedByMemberId === null &&
      !humanTeamIds.has(slot.teamId)
    ) {
      eligibleUnclaimedCount += 1;
    } else if (slot.mode === 'ai') {
      aiCount += 1;
    }
  }

  return {
    visible: true,
    canFillAi: !isMatchActive && eligibleUnclaimedCount > 0,
    canClearAi: !isMatchActive && aiCount > 0,
    eligibleUnclaimedCount,
    aiCount,
  };
}

export function getInGameSlotStatus(
  slot: RoomSlot,
  matchStatus: MatchStatus,
  connectedPlayerNums: readonly number[] | undefined,
  playerStates?: Record<number, PlayerLoadState>,
): InGameSlotBadge | null {
  if (!isMatchStatusActive(matchStatus)) {
    return null;
  }
  if (
    slot.claimedByMemberId === null ||
    (slot.mode !== 'human' && slot.mode !== 'spectator')
  ) {
    return null;
  }

  const state = playerStates?.[slot.playerNum];
  if (state === 'loading') {
    return { label: 'Loading map…', tone: 'loading' };
  }
  if (state === 'loaded') {
    return { label: 'Loaded ✓', tone: 'loaded' };
  }
  if (state === 'catching_up') {
    return {
      label: matchStatus === 'SYNC_BARRIER' ? 'Syncing…' : 'Catching up…',
      tone: 'loading',
    };
  }
  if (state === 'synced') {
    return { label: 'Synced ✓', tone: 'loaded' };
  }
  if (state === 'ingame') {
    return { label: 'In-Game', tone: 'ingame' };
  }
  if (state === 'disconnected') {
    return { label: 'Disconnected', tone: 'disconnected' };
  }

  if (connectedPlayerNums?.includes(slot.playerNum)) {
    return { label: 'In-Game', tone: 'ingame' };
  }
  return { label: 'Waiting for BAR...', tone: 'waiting' };
}

export function isSpectatorSlot(
  slot: Pick<SlotAssignment, 'mode' | 'originalStatus'> | null | undefined,
): boolean {
  return Boolean(
    slot && (slot.mode === 'spectator' || slot.originalStatus === 'spectator'),
  );
}

export interface MatchStartReadiness {
  claimedMembers: RoomMember[];
  seatedPlayerMembers: RoomMember[];
  readyPlayerCount: number;
  aiSlotCount: number;
  hasParticipants: boolean;
  allPlayersReady: boolean;
  canStart: boolean;
  startDisabledReason: string;
}

export function getMatchStartReadiness(
  state: Pick<
    RoomState,
    'mode' | 'customLobby' | 'slots' | 'members' | 'matchStatus'
  >,
  currentMemberId: string | null,
  isHost: boolean,
): MatchStartReadiness {
  const slotsByPlayerNum = new Map<number, SlotAssignment>();
  for (const slot of state.slots) {
    slotsByPlayerNum.set(slot.playerNum, slot);
  }

  const claimedMembers = state.members.filter(
    (m) =>
      m.claimedPlayerNum !== null && slotsByPlayerNum.has(m.claimedPlayerNum),
  );
  const seatedPlayerMembers = claimedMembers.filter((m) => {
    const slot = slotsByPlayerNum.get(m.claimedPlayerNum!);
    return !isSpectatorSlot(slot);
  });
  const readyPlayerCount = seatedPlayerMembers.filter((m) => m.ready).length;
  const aiSlotCount = state.slots.filter((s) => s.mode === 'ai').length;
  const scav = state.mode === 'custom' && state.customLobby?.gameMode === 'scav';
  const versus = state.mode === 'custom' && state.customLobby?.gameMode === 'td' &&
    state.customLobby.modOptions.td_variant === 'versus';
  const armsRace = isArmsRaceRoom(state) ? armsRaceRoster(state.slots) : null;
  const glasswake = isGlasswakeRoom(state);
  const lastToll = isLastTollRoom(state);
  const rtd = isRtdRoom(state);
  const rtdMin = state.customLobby?.modOptions.rtd_style === 'versus' ? 2 : 1;
  const siege = state.mode === 'custom' && state.customLobby?.gameMode === 'siege';
  const requiresNonSpecParticipant =
    state.mode === 'custom' && state.customLobby?.gameMode !== 'td';
  // Automatic opponents never count towards human seating limits.
  const players = seatedPlayerMembers.length;
  let hasParticipants: boolean;
  if (armsRace) {
    hasParticipants = !armsRace.issue;
  } else if (rtd) {
    hasParticipants = !aiSlotCount && players >= rtdMin && players <= RTD_MAX_PLAYERS;
  } else if (lastToll) {
    hasParticipants = players > 0 && players <= LAST_TOLL_MAX_PLAYERS;
  } else if (glasswake) {
    hasParticipants = players > 0 && players <= GLASSWAKE_MAX_PLAYERS;
  } else if (versus) {
    hasParticipants = players >= TD_VERSUS_MIN_PLAYERS && players <= TD_VERSUS_MAX_PLAYERS;
  } else if (requiresNonSpecParticipant) {
    const mode = state.customLobby?.gameMode ?? 'standard';
    hasParticipants = players > 0 || (GAME_MODES[mode].allowsAi && aiSlotCount > 0);
  } else {
    hasParticipants = claimedMembers.length > 0 || aiSlotCount > 0;
  }

  const disconnectedPlayer = (versus || siege || lastToll || (rtd && players > 1)) &&
    seatedPlayerMembers.some((member) => !member.connected);
  const allPlayersReady = !disconnectedPlayer && readyPlayerCount === players;
  const activeMatch = isMatchStatusActive(state.matchStatus);
  const custom = state.customLobby;
  const campaign = campaignForMode(custom?.gameMode);
  const partyLocked = campaign && custom?.campaignUnlocked !== undefined &&
    !campaign.missions.slice(0, custom.campaignUnlocked).includes(custom.modOptions[campaign.missionOption]);
  const canStart = isHost && !activeMatch && !partyLocked && hasParticipants && allPlayersReady;

  const me =
    currentMemberId !== null
      ? state.members.find((m) => m.memberId === currentMemberId) ?? null
      : null;
  const meIsSeatedPlayer = Boolean(
    me &&
      me.claimedPlayerNum !== null &&
      slotsByPlayerNum.has(me.claimedPlayerNum) &&
      !isSpectatorSlot(slotsByPlayerNum.get(me.claimedPlayerNum)),
  );

  let startDisabledReason = '';
  if (isHost && !activeMatch && !canStart) {
    if (partyLocked) {
      startDisabledReason = 'Choose a mission unlocked by the host and every commander';
    } else if (!hasParticipants) {
      if (armsRace?.issue) startDisabledReason = armsRace.issue.message;
      else if (rtd) startDisabledReason = `Reverse Tower Defense requires ${rtdMin}–${RTD_MAX_PLAYERS} players`;
      else if (lastToll) startDisabledReason = `Last Toll requires 1–${LAST_TOLL_MAX_PLAYERS} players`;
      else if (glasswake) startDisabledReason = `Glasswake requires 1–${GLASSWAKE_MAX_PLAYERS} defenders`;
      else if (scav) startDisabledReason = 'Scavenger Siege needs at least one defender';
      else if (siege) startDisabledReason = 'Hell Raptors requires at least one defender';
      else if (versus) startDisabledReason = `Tower Defense Versus requires ${TD_VERSUS_MIN_PLAYERS}–${TD_VERSUS_MAX_PLAYERS} active players`;
      else startDisabledReason = 'Claim a slot or assign AI first';
    } else if (disconnectedPlayer) {
      startDisabledReason = rtd ? 'All Reverse Tower Defense players must be connected to start'
        : lastToll ? 'All Last Toll players must be connected to start'
        : siege ? 'All Hell Raptors defenders must be connected to start'
        : 'All Versus defenders must be connected to start';
    } else if (me && meIsSeatedPlayer && !me.ready) {
      startDisabledReason = 'Click Ready first';
    } else {
      startDisabledReason = `Waiting for ready (${readyPlayerCount}/${seatedPlayerMembers.length})`;
    }
  }

  return {
    claimedMembers,
    seatedPlayerMembers,
    readyPlayerCount,
    aiSlotCount,
    hasParticipants,
    allPlayersReady,
    canStart,
    startDisabledReason,
  };
}

export function formatSyncBarrierCaption(
  syncProgress: MatchSyncProgress,
): string {
  return `Syncing at ${formatFramesAsTime(syncProgress.frame)} — ${syncProgress.synced}/${syncProgress.total} clients ready`;
}
