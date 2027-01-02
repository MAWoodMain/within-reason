import { missionLock } from '../../../campaign.js';
import {
  campaignForMode,
  type AiKind,
  type BarMapCatalogEntry,
  type FactionChoice,
  type MobaLaneRole,
  type RoomState,
  type StartBoxRect,
  type TierStartBranch,
  GAME_MODES,
} from '@within-reason/shared';
import {
  isGlasswakeRoom,
  isLastTollRoom,
  isRtdRoom,
  isMobaRoom,
  isScavRoom,
  isSiegeRoom,
  isTdRoom,
} from '../../../customLobbyLogic.js';
import { groupSlotsByAllyTeam, isMatchStatusActive } from '../../../rosterLogic.js';
import { type RosterPopovers } from './RosterPopovers.js';

export interface RosterBoardProps {
  onClaimSlot: (playerNum: number) => void;
  onJoinSpectator: () => void;
  onUnclaimSlot: (playerNum: number) => void;
  onSetSlotMode: (playerNum: number, mode: 'ai' | 'unclaimed') => void;
  onSetAllUnclaimedMode: (mode: 'ai' | 'unclaimed') => void;
  onSetAllyTeamCount?: (
    count: number,
    options?: {
      startBoxes?: StartBoxRect[];
      startBoxPresetIndex?: number | null;
      startBoxesSetEncoded?: string | null;
    },
  ) => void;
  onSetFfa?: (isFfa: boolean) => void;
  onBalanceTeams?: (skill?: boolean) => void;
  onMoveToTeam?: (allyTeamId: number, playerNum?: number) => void;
  onAddAiSlot?: (params: {
    allyTeamId: number;
    aiShortName: string;
    aiVersion?: string;
    aiKind?: AiKind;
    aiOptions?: Record<string, string>;
    faction?: FactionChoice;
    handicap?: number;
    startBranch?: TierStartBranch;
  }) => void;
  onRemoveSlot?: (playerNum: number) => void;
  onUpdateSlotSettings?: (params: {
    playerNum?: number;
    faction?: FactionChoice;
    rgbColor?: [number, number, number];
    handicap?: number;
    aiShortName?: string;
    aiVersion?: string;
    aiKind?: AiKind;
    aiOptions?: Record<string, string>;
    lane?: MobaLaneRole | null;
    startBranch?: TierStartBranch | null;
  }) => void;
  onKickMember?: (memberId: string) => void;
  onGrantEditAccess?: (memberId: string) => void;
  onRevokeEditAccess?: (memberId: string) => void;
}

export interface DragState {
  playerNum: number | null;
  fromAllyTeamId: number | null;
}

export function rosterView(
  state: RoomState,
  currentMemberId: string | null,
  isHost: boolean,
  isEditor: boolean,
  props: RosterBoardProps,
  popovers?: RosterPopovers,
) {
  const activeMatch = isMatchStatusActive(state.matchStatus);
  const canEdit = isHost || isEditor;
  return {
    state, currentMemberId, isHost, canEdit, activeMatch, props, popovers,
    locked: !canEdit || activeMatch,
    grouped: groupSlotsByAllyTeam(state.slots),
    membersById: new Map(state.members.map(m => [m.memberId, m])),
    connectedPlayerNums: state.matchTelemetry?.connectedPlayerNums,
    playerStates: state.matchTelemetry?.playerStates,
  };
}

export type RosterView = ReturnType<typeof rosterView>;

export function customRosterView(
  view: RosterView,
  popovers: RosterPopovers,
  drag: DragState,
  root: HTMLElement,
  getMapCatalog: () => readonly BarMapCatalogEntry[],
) {
  const { state, currentMemberId, membersById } = view;
  const custom = state.customLobby!;
  const isMoba = isMobaRoom(state);
  const isTd = isTdRoom(state);
  const isGlasswake = isGlasswakeRoom(state);
  const isScav = isScavRoom(state);
  const isSiege = isSiegeRoom(state);
  const isRtd = isRtdRoom(state);
  const isLastToll = isLastTollRoom(state);
  const campaign = campaignForMode(custom.gameMode);
  const lock = campaign && missionLock(campaign, custom.modOptions[campaign.missionOption], state.campaignCompleted);
  const mode = GAME_MODES[custom.gameMode ?? 'standard'];
  const singleRoster = isLastToll || isTd || isScav || isGlasswake || isSiege || isRtd;
  // Standard matches use the in-game faction picker during deployment.
  const factions: FactionChoice[] = isGlasswake ? ['Armada', 'Cortex', 'Random'] : [];
  const isTdVersus = isTd && custom.modOptions.td_variant === 'versus';
  const isFfa = !isMoba && !singleRoster && custom.isFfa === true;
  const tierStartTier = mode.tierStartLockedBy ? null : custom.tierStart?.tier ?? null;
  const me = currentMemberId ? membersById.get(currentMemberId) ?? null : null;
  const mySlot =
    me && me.claimedPlayerNum !== null
      ? state.slots.find((s) => s.playerNum === me.claimedPlayerNum) ?? null
      : null;
  return {
    ...view, custom, popovers, drag, root, getMapCatalog, mySlot,
    isMoba, isTd, isGlasswake, isScav, isSiege, isRtd, isLastToll,
    singleRoster, factions, isTdVersus, isFfa, tierStartTier, lock,
    allowsAi: mode.allowsAi,
    hideBonus: isTd || isSiege || isRtd || isLastToll,
  };
}

export type CustomRosterView = ReturnType<typeof customRosterView>;
