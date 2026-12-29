import '../roster.css';
import { missionLock } from '../campaign.js';

import {
  campaignForMode,
  GLASSWAKE_MAX_PLAYERS,
  LAST_TOLL_MAX_PLAYERS,
  RTD_MAX_PLAYERS,
  TD_VERSUS_MAX_PLAYERS,
  type AiKind,
  type BarAiCatalogEntry,
  type BarMapCatalogEntry,
  type FactionChoice,
  type MatchStatus,
  type MobaLaneRole,
  type PlayerLoadState,
  type RoomMember,
  type RoomState,
  type StartBoxRect,
  type TierStartBranch,
  type TierStartTier,
} from '@within-reason/shared';

import {
  ALLY_BOX_COLORS,
  buildSyntheticStartBoxes,
  findBestStartboxSetIndex,
  isGlasswakeRoom,
  isLastTollRoom,
  isRtdRoom,
  isMobaRoom,
  isScavRoom,
  isSeaBranchAllowed,
  isSiegeRoom,
  isTdRoom,
  MOBA_LANES,
  MOBA_MAX_PLAYERS_PER_SIDE,
  nextTeamColor,
  startboxesSetToAllyTeams,
  TIER_START_BRANCHES,
} from '../customLobbyLogic.js';
import { clearChildren, el } from '../dom.js';
import {
  buildTeamColorMap,
  describePlayerActivity,
  getBulkAiActionState,
  getInGameSlotStatus,
  getSlotActionModel,
  groupSlotsByAllyTeam,
  isMatchStatusActive,
  type RoomSlot,
  teamColorToCss,
} from '../rosterLogic.js';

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
  onBalanceTeams?: () => void;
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

interface BotOptionSpec {
  id: string;
  label: string;
  aiShortName: string;
  aiKind: AiKind;
  aiOptions?: Record<string, string>;
}

const MOBA_BOT_OPTIONS: ReadonlyArray<BotOptionSpec> = [
  {
    id: 'NullAI',
    label: 'MOBA Bot (Instant)',
    aiShortName: 'NullAI',
    aiKind: 'lua',
  },
];

const BARB_DIFFICULTIES: ReadonlyArray<{
  key: string;
  label: string;
}> = [
  { key: 'easy', label: 'Easy' },
  { key: 'medium', label: 'Medium' },
  { key: 'hard', label: 'Hard' },
  { key: 'hard_aggressive', label: 'Hard Aggressive' },
];

const BARB_BOT_OPTIONS: ReadonlyArray<BotOptionSpec> = BARB_DIFFICULTIES.map(
  (d) => ({
    id: `BARb:${d.key}`,
    label: d.label,
    aiShortName: 'BARb',
    aiKind: 'skirmish',
    aiOptions: { profile: d.key },
  }),
);

const COOP_BOT_OPTIONS: ReadonlyArray<BotOptionSpec> = [
  {
    id: 'RaptorsAI',
    label: 'RaptorsAI',
    aiShortName: 'RaptorsAI',
    aiKind: 'lua',
  },
  {
    id: 'ScavengersAI',
    label: 'ScavengersAI',
    aiShortName: 'ScavengersAI',
    aiKind: 'lua',
  },
];

const SIMPLE_LUA_BOT_OPTIONS: ReadonlyArray<BotOptionSpec> = [
  {
    id: 'SimpleAI',
    label: 'SimpleAI',
    aiShortName: 'SimpleAI',
    aiKind: 'lua',
  },
  {
    id: 'SimpleDefenderAI',
    label: 'SimpleDefenderAI',
    aiShortName: 'SimpleDefenderAI',
    aiKind: 'lua',
  },
  {
    id: 'SimpleConstructorAI',
    label: 'SimpleConstructorAI',
    aiShortName: 'SimpleConstructorAI',
    aiKind: 'lua',
  },
];

const BONUS_PRESETS: ReadonlyArray<number> = [0, 10, 25, 50, 75, 100];
const ADD_BOT_QUANTITIES: ReadonlyArray<1 | 2 | 4> = [1, 2, 4];

function formatBotDisplayName(slot: RoomSlot, isMoba: boolean): string {
  const shortName = slot.aiShortName ?? 'BARb';
  if (isMoba && shortName.trim().toLowerCase() === 'nullai') {
    const raw = slot.aiDisplayName?.trim();
    if (raw) {
      const suffixMatch = /^nullai(?:[_\s-]+(\d+))?$/i.exec(raw);
      if (suffixMatch) {
        return suffixMatch[1] ? `MOBA Bot ${suffixMatch[1]}` : 'MOBA Bot';
      }
      return raw;
    }
    return 'MOBA Bot';
  }
  return (
    slot.aiDisplayName ||
    `${shortName}${slot.aiOptions?.profile ? ` (${slot.aiOptions.profile})` : ''}`
  );
}

export class RosterBoard {
  private readonly root: HTMLElement;
  private readonly props: RosterBoardProps;

  private luaAIs: BarAiCatalogEntry[] = [];
  private skirmishAIs: BarAiCatalogEntry[] = [];
  private mapCatalog: BarMapCatalogEntry[] = [];

  private openAddBotKey: string | null = null;
  private addBotQty: 1 | 2 | 4 = 1;
  private addBotFeedback: { key: string; text: string } | null = null;
  private openBonusSlot: number | null = null;

  private draggedPlayerNum: number | null = null;
  private draggedFromAllyTeamId: number | null = null;
  private docListenersAttached = false;

  private latestArgs: {
    state: RoomState;
    currentMemberId: string | null;
    isHost: boolean;
    isEditor: boolean;
  } | null = null;

  private readonly onDocClick = (e: MouseEvent): void => {
    const target = e.target as Element | null;
    if (
      target &&
      (target.closest('.add-bot-popover-wrap') ||
        target.closest('.bonus-popover-wrap'))
    ) {
      return;
    }
    this.closeAllPopovers();
  };

  private readonly onDocKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      this.closeAllPopovers();
    }
  };

  constructor(root: HTMLElement, props: RosterBoardProps) {
    this.root = root;
    this.props = props;
  }

  setAiCatalog(
    luaAIs: BarAiCatalogEntry[],
    skirmishAIs: BarAiCatalogEntry[],
  ): void {
    this.luaAIs = luaAIs;
    this.skirmishAIs = skirmishAIs;
    if (this.latestArgs) {
      this.render(
        this.latestArgs.state,
        this.latestArgs.currentMemberId,
        this.latestArgs.isHost,
        this.latestArgs.isEditor,
      );
    }
  }

  setMapCatalog(maps: BarMapCatalogEntry[]): void {
    this.mapCatalog = maps;
  }

  private syncDocListeners(): void {
    const needs = this.openAddBotKey !== null || this.openBonusSlot !== null;
    if (needs && !this.docListenersAttached) {
      document.addEventListener('click', this.onDocClick);
      document.addEventListener('keydown', this.onDocKeyDown);
      this.docListenersAttached = true;
    } else if (!needs && this.docListenersAttached) {
      document.removeEventListener('click', this.onDocClick);
      document.removeEventListener('keydown', this.onDocKeyDown);
      this.docListenersAttached = false;
    }
  }

  private closeAllPopovers(): void {
    if (this.openAddBotKey === null && this.openBonusSlot === null) {
      return;
    }
    this.openAddBotKey = null;
    this.addBotFeedback = null;
    this.openBonusSlot = null;
    this.syncDocListeners();
    this.reRender();
  }

  private reRender(): void {
    if (this.latestArgs) {
      this.render(
        this.latestArgs.state,
        this.latestArgs.currentMemberId,
        this.latestArgs.isHost,
        this.latestArgs.isEditor,
      );
    }
  }

  private getExtraBotOptions(isMoba = false): BotOptionSpec[] {
    const coreIds = new Set<string>([
      ...(isMoba ? MOBA_BOT_OPTIONS.map((b) => b.id) : []),
      ...BARB_BOT_OPTIONS.map((b) => b.id),
      ...COOP_BOT_OPTIONS.map((b) => b.id),
      ...SIMPLE_LUA_BOT_OPTIONS.map((b) => b.id),
    ]);
    const extras: BotOptionSpec[] = [];

    for (const ai of this.skirmishAIs) {
      if (ai.profiles && ai.profiles.length > 0) {
        for (const prof of ai.profiles) {
          const id = `${ai.shortName}:${prof.key}`;
          if (!coreIds.has(id)) {
            coreIds.add(id);
            extras.push({
              id,
              label: `${ai.name || ai.shortName} (${prof.name})`,
              aiShortName: ai.shortName,
              aiKind: ai.kind,
              aiOptions: { profile: prof.key },
            });
          }
        }
      } else if (!coreIds.has(ai.shortName)) {
        coreIds.add(ai.shortName);
        extras.push({
          id: ai.shortName,
          label: ai.name || ai.shortName,
          aiShortName: ai.shortName,
          aiKind: ai.kind,
        });
      }
    }

    for (const ai of this.luaAIs) {
      if (!coreIds.has(ai.shortName)) {
        coreIds.add(ai.shortName);
        extras.push({
          id: ai.shortName,
          label: ai.name || ai.shortName,
          aiShortName: ai.shortName,
          aiKind: ai.kind,
        });
      }
    }

    return extras;
  }

  render(
    state: RoomState,
    currentMemberId: string | null,
    isHost: boolean,
    isEditor = false,
  ): void {
    this.latestArgs = { state, currentMemberId, isHost, isEditor };
    clearChildren(this.root);

    if (state.mode === 'custom' && state.customLobby) {
      this.renderCustomLobby(state, currentMemberId, isHost, isEditor);
      return;
    }

    this.openAddBotKey = null;
    this.openBonusSlot = null;
    this.syncDocListeners();
    this.renderResumeLobby(state, currentMemberId, isHost, isEditor);
  }

  private makeEditAccessButton(member: RoomMember): HTMLButtonElement {
    const isEditor = Boolean(member.isEditor);
    const btn = el('button', {
      className: `btn btn-ghost btn-xs slot-editor-btn ${isEditor ? 'is-revoke' : 'is-grant'}`,
      text: isEditor ? 'Revoke edit access' : 'Grant edit access',
      attrs: {
        type: 'button',
        'aria-label': isEditor
          ? `Revoke edit access from ${member.displayName}`
          : `Grant edit access to ${member.displayName}`,
        'data-member-id': member.memberId,
        'data-editor-action': isEditor ? 'revoke' : 'grant',
      },
    });
    btn.addEventListener('click', () => {
      if (isEditor) {
        this.props.onRevokeEditAccess?.(member.memberId);
      } else {
        this.props.onGrantEditAccess?.(member.memberId);
      }
    });
    return btn;
  }

  private renderUnseatedMembersBlock(
    state: RoomState,
    currentMemberId: string | null,
    isHost: boolean,
    activeMatch: boolean,
  ): HTMLElement | null {
    const seatedMemberIds = new Set<string>();
    for (const slot of state.slots) {
      if (slot.claimedByMemberId) {
        seatedMemberIds.add(slot.claimedByMemberId);
      }
    }
    const unseated = state.members.filter(
      (m) => !seatedMemberIds.has(m.memberId),
    );
    if (unseated.length === 0) {
      return null;
    }

    const block = el(
      'div',
      { className: 'unseated-members-block' },
      el(
        'div',
        { className: 'spectators-header' },
        el('h3', {
          className: 'spectators-title',
          text: `Unseated Members (${unseated.length})`,
        }),
      ),
    );

    const list = el('ul', { className: 'slot-list slot-list-unseated' });
    for (const member of unseated) {
      const isSelf =
        currentMemberId !== null && member.memberId === currentMemberId;
      const card = el(
        'li',
        {
          className: `slot-card ${isSelf ? 'is-mine' : ''}`.trim(),
        },
        el(
          'div',
          { className: 'slot-name-row' },
          el('span', {
            className: 'slot-original-name',
            text: member.displayName,
          }),
          member.isHost
            ? el('span', { className: 'role-tag', text: 'HOST' })
            : null,
          !member.isHost && member.isEditor
            ? el('span', { className: 'role-tag is-editor', text: 'EDITOR' })
            : null,
          isSelf
            ? el('span', { className: 'role-tag is-you', text: 'YOU' })
            : null,
          !member.connected
            ? el('span', { className: 'role-tag is-offline', text: 'OFFLINE' })
            : null,
        ),
      );

      if (isHost && !member.isHost && !isSelf) {
        const controls = el('div', { className: 'slot-controls' });
        controls.append(this.makeEditAccessButton(member));
        if (!activeMatch && this.props.onKickMember) {
          const kickBtn = el('button', {
            className: 'btn btn-ghost btn-xs slot-kick-btn',
            text: 'Kick',
            attrs: {
              type: 'button',
              'aria-label': `Kick ${member.displayName}`,
            },
          });
          kickBtn.addEventListener('click', () => {
            this.props.onKickMember?.(member.memberId);
          });
          controls.append(kickBtn);
        }
        card.append(controls);
      }

      list.append(card);
    }

    block.append(list);
    return block;
  }

  private renderResumeLobby(
    state: RoomState,
    currentMemberId: string | null,
    isHost: boolean,
    isEditor: boolean,
  ): void {
    const canEdit = isHost || isEditor;
    const activeMatch = isMatchStatusActive(state.matchStatus);
    const connectedPlayerNums = state.matchTelemetry?.connectedPlayerNums;
    const playerStates = state.matchTelemetry?.playerStates;
    const membersById = new Map<string, RoomMember>(
      state.members.map((m) => [m.memberId, m]),
    );
    const bulkModel = getBulkAiActionState(state.slots, canEdit, activeMatch);
    const teamColors = buildTeamColorMap(state.replay?.teams ?? []);
    const grouped = groupSlotsByAllyTeam(state.slots);

    const section = el('section', {
      className: 'panel roster-panel',
      attrs: { 'aria-labelledby': 'roster-heading' },
    });

    let bulkToolbar: HTMLElement | null = null;
    if (bulkModel.visible) {
      const fillAiBtn = el('button', {
        className: 'btn btn-secondary btn-sm',
        text: 'Fill unclaimed with BARb AI',
        attrs: {
          type: 'button',
          ...(bulkModel.canFillAi
            ? {}
            : {
                disabled: '',
                title: activeMatch
                  ? 'Lobby locked while match is running'
                  : 'No eligible unclaimed player slots to fill',
              }),
        },
      });
      fillAiBtn.addEventListener('click', () => {
        this.props.onSetAllUnclaimedMode('ai');
      });

      const resetAiBtn = el('button', {
        className: 'btn btn-ghost btn-sm',
        text: 'Set all AI to /take',
        attrs: {
          type: 'button',
          ...(bulkModel.canClearAi
            ? {}
            : {
                disabled: '',
                title: activeMatch
                  ? 'Lobby locked while match is running'
                  : 'No AI slots currently assigned',
              }),
        },
      });
      resetAiBtn.addEventListener('click', () => {
        this.props.onSetAllUnclaimedMode('unclaimed');
      });

      bulkToolbar = el(
        'div',
        {
          className: 'roster-bulk-toolbar',
          attrs: { role: 'group', 'aria-label': 'Bulk AI slot actions' },
        },
        fillAiBtn,
        resetAiBtn,
      );
    }

    const header = el('div', { className: 'roster-header' },
      el('h2', {
        className: 'panel-title',
        text: 'Squad & Slot Mapping',
        attrs: { id: 'roster-heading' },
      }),
      bulkToolbar,
    );

    section.append(header);

    const grid = el('div', { className: 'ally-grid' });
    const allyEntries = [...grouped.allyTeams.entries()];

    if (allyEntries.length === 0) {
      grid.append(
        el('p', {
          className: 'empty-note',
          text: 'No combat team slots.',
        }),
      );
    } else {
      for (const [allyTeamId, slots] of allyEntries) {
        const factionClass =
          allyTeamId === 0
            ? 'faction-armada'
            : allyTeamId === 1
              ? 'faction-cortex'
              : 'faction-other';
        const col = el('div', {
          className: `ally-column ${factionClass}`,
          attrs: { 'aria-labelledby': `ally-heading-${allyTeamId}` },
        });

        const claimedCount = slots.filter((s) => s.mode === 'human').length;
        const aiCount = slots.filter((s) => s.mode === 'ai').length;

        col.append(
          el('div', { className: 'ally-column-header' },
            el('h3', {
              className: 'ally-title',
              text: `AllyTeam ${allyTeamId}`,
              attrs: { id: `ally-heading-${allyTeamId}` },
            }),
            el('span', {
              className: 'ally-summary',
              text: `${claimedCount} Human · ${aiCount} AI · ${slots.length}`,
            }),
          ),
        );

        const list = el('ul', { className: 'slot-list' });
        for (const slot of slots) {
          list.append(
            this.renderSlotCard(
              slot,
              state.targetFrame,
              teamColors.get(slot.teamId) ?? '#38bdf8',
              membersById,
              currentMemberId,
              isHost,
              canEdit,
              activeMatch,
              state.matchStatus,
              connectedPlayerNums,
              playerStates,
            ),
          );
        }
        col.append(list);
        grid.append(col);
      }
    }

    section.append(grid);

    const alreadySpectating =
      currentMemberId !== null &&
      grouped.spectators.some((s) => s.claimedByMemberId === currentMemberId);

    const specHeader = el(
      'div',
      { className: 'spectators-header' },
      el('h3', {
        className: 'spectators-title',
        text: `Spectators (${grouped.spectators.length})`,
      }),
    );

    if (currentMemberId !== null && !alreadySpectating) {
      const joinSpecBtn = el('button', {
        className: 'btn btn-secondary btn-xs',
        text: 'Join as Spectator',
        attrs: {
          type: 'button',
          ...(activeMatch
            ? { disabled: '', title: 'Stop the match before changing slots' }
            : {}),
        },
      });
      joinSpecBtn.addEventListener('click', () => {
        if (!activeMatch) {
          this.props.onJoinSpectator();
        }
      });
      specHeader.append(joinSpecBtn);
    }

    const specSection = el('div', { className: 'spectators-block' }, specHeader);

    if (grouped.spectators.length > 0) {
      const specList = el('ul', { className: 'slot-list slot-list-spectators' });
      for (const slot of grouped.spectators) {
        specList.append(
          this.renderSlotCard(
            slot,
            state.targetFrame,
            '#64748b',
            membersById,
            currentMemberId,
            isHost,
            canEdit,
            activeMatch,
            state.matchStatus,
            connectedPlayerNums,
            playerStates,
          ),
        );
      }
      specSection.append(specList);
    } else {
      specSection.append(
        el('p', {
          className: 'spectators-empty',
          text: 'No spectators yet — anyone can click Join as Spectator to watch this match.',
        }),
      );
    }

    section.append(specSection);

    const unseatedBlock = this.renderUnseatedMembersBlock(
      state,
      currentMemberId,
      isHost,
      activeMatch,
    );
    if (unseatedBlock) {
      section.append(unseatedBlock);
    }

    this.root.append(section);
  }

  private renderCustomLobby(
    state: RoomState,
    currentMemberId: string | null,
    isHost: boolean,
    isEditor: boolean,
  ): void {
    const canEdit = isHost || isEditor;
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
    const singleRoster = isLastToll || isTd || isScav || isGlasswake || isSiege || isRtd;
    // Standard matches use the in-game faction picker during deployment.
    const factions: FactionChoice[] = isGlasswake ? ['Armada', 'Cortex', 'Random'] : [];
    const isTdVersus = isTd && custom.modOptions.td_variant === 'versus';
    const isFfa = !isMoba && !singleRoster && custom.isFfa === true;
    const tierStartTier: TierStartTier | null =
      !isMoba && !isTd && !isRtd && !isLastToll && !isGlasswake && !isSiege ? (custom.tierStart?.tier ?? null) : null;
    const activeMatch = isMatchStatusActive(state.matchStatus);
    const locked = !canEdit || activeMatch;

    if (locked) {
      this.openAddBotKey = null;
      this.addBotFeedback = null;
      this.openBonusSlot = null;
    } else if (
      this.openBonusSlot !== null &&
      !state.slots.some((s) => s.playerNum === this.openBonusSlot)
    ) {
      this.openBonusSlot = null;
    }
    this.syncDocListeners();

    const connectedPlayerNums = state.matchTelemetry?.connectedPlayerNums;
    const playerStates = state.matchTelemetry?.playerStates;
    const membersById = new Map<string, RoomMember>(
      state.members.map((m) => [m.memberId, m]),
    );
    const me = currentMemberId ? membersById.get(currentMemberId) ?? null : null;
    const mySlot =
      me && me.claimedPlayerNum !== null
        ? state.slots.find((s) => s.playerNum === me.claimedPlayerNum) ?? null
        : null;

    const grouped = groupSlotsByAllyTeam(state.slots);

    const section = el('section', {
      className: 'panel roster-panel custom-roster-panel',
      attrs: { 'aria-labelledby': 'roster-heading' },
    });

    // Header Toolbar
    const toolbar = el('div', { className: 'custom-roster-toolbar' });

    if (isRtd) {
      toolbar.append(el('span', {
        className: 'format-badge',
        text: custom.modOptions.rtd_style === 'versus' ? 'Versus • Rotating defense' : 'Co-op • Shared lives',
      }));
    } else if (isSiege) {
      toolbar.append(el('span', {
        className: 'format-badge is-siege',
        text: 'Solo or co-op',
      }));
    } else if (isLastToll) {
      toolbar.append(el('span', {
        className: 'format-badge',
        text: 'Solo or co-op • Shared objectives',
      }));
    } else if (isGlasswake) {
      toolbar.append(el('span', {
        className: 'format-badge',
        text: 'Co-op • Individual armies',
      }));
    } else if (isScav) {
      toolbar.append(el('span', {
        className: 'format-badge is-scav',
        text: 'vs Scavengers AI',
        attrs: { title: 'The opposing team is assigned automatically' },
      }));
    } else if (isTd) {
      toolbar.append(
        el('span', {
          className: 'format-badge is-td',
          text: isTdVersus ? 'Versus • One Lane per Player' : 'Co-op • Shared Metal',
        }),
      );
    } else if (isMoba) {
      toolbar.append(
        el('span', {
          className: 'format-badge is-moba',
          text: `MOBA • Max ${MOBA_MAX_PLAYERS_PER_SIDE}v${MOBA_MAX_PLAYERS_PER_SIDE}`,
        }),
      );
      if (canEdit) {
        const balanceBtn = el('button', {
          className: 'btn btn-secondary btn-sm',
          text: 'Balance Teams',
          attrs: {
            type: 'button',
            ...(activeMatch ? { disabled: '' } : {}),
          },
        });
        balanceBtn.addEventListener('click', () => {
          this.props.onBalanceTeams?.();
        });
        toolbar.append(balanceBtn);
      }
    } else if (canEdit) {
      const formatGroup = el('div', {
        className: 'format-segmented-control',
        attrs: { role: 'group', 'aria-label': 'Game Format' },
      });

      const teamsFormatBtn = el('button', {
        className: `format-seg-btn ${!isFfa ? 'is-selected' : ''}`,
        text: 'Teams',
        attrs: {
          type: 'button',
          'aria-pressed': String(!isFfa),
          ...(activeMatch ? { disabled: '' } : {}),
        },
      });
      teamsFormatBtn.addEventListener('click', () => {
        if (isFfa && !activeMatch) {
          this.openAddBotKey = null;
          this.addBotFeedback = null;
          this.openBonusSlot = null;
          this.syncDocListeners();
          this.props.onSetFfa?.(false);
        }
      });

      const ffaFormatBtn = el('button', {
        className: `format-seg-btn ${isFfa ? 'is-selected' : ''}`,
        text: 'FFA',
        attrs: {
          type: 'button',
          'aria-pressed': String(isFfa),
          ...(activeMatch ? { disabled: '' } : {}),
        },
      });
      ffaFormatBtn.addEventListener('click', () => {
        if (!isFfa && !activeMatch) {
          this.openAddBotKey = null;
          this.addBotFeedback = null;
          this.openBonusSlot = null;
          this.syncDocListeners();
          this.props.onSetFfa?.(true);
        }
      });

      formatGroup.append(teamsFormatBtn, ffaFormatBtn);
      toolbar.append(formatGroup);

      if (!isFfa) {
        const teamCountSelect = el('select', {
          className: 'input input-sm team-count-select',
          attrs: {
            'aria-label': 'Team Count',
            ...(activeMatch ? { disabled: '' } : {}),
          },
        });
        const counts = [2, 3, 4, 5, 6, 7, 8];
        if (
          custom.allyTeams.length >= 2 &&
          !counts.includes(custom.allyTeams.length)
        ) {
          counts.push(custom.allyTeams.length);
          counts.sort((a, b) => a - b);
        }
        for (const c of counts) {
          const opt = el('option', {
            text: `${c} Teams`,
            attrs: { value: String(c) },
          });
          if (c === custom.allyTeams.length) opt.selected = true;
          teamCountSelect.append(opt);
        }
        teamCountSelect.addEventListener('change', () => {
          const nextCount = Number(teamCountSelect.value);
          if (!Number.isFinite(nextCount) || nextCount < 2) return;
          const mapEntry = this.mapCatalog.find(
            (m) => m.springName.toLowerCase() === custom.mapName.toLowerCase(),
          );
          const bestPresetIdx = mapEntry
            ? findBestStartboxSetIndex(mapEntry, nextCount)
            : null;
          if (
            mapEntry &&
            bestPresetIdx !== null &&
            mapEntry.startboxesSets[bestPresetIdx].startboxes.length >= nextCount
          ) {
            const teams = startboxesSetToAllyTeams(
              mapEntry,
              bestPresetIdx,
              nextCount,
            );
            this.props.onSetAllyTeamCount?.(nextCount, {
              startBoxes: teams.slice(0, nextCount).map((t) => t.startBox),
              startBoxPresetIndex: bestPresetIdx,
              startBoxesSetEncoded: mapEntry.teiserverStartboxesEncoded ?? null,
            });
          } else {
            this.props.onSetAllyTeamCount?.(nextCount, {
              startBoxes: buildSyntheticStartBoxes(
                nextCount >= 3 ? '4_corners' : 'e_vs_w',
                nextCount,
              ),
              startBoxPresetIndex: null,
              startBoxesSetEncoded: null,
            });
          }
        });

        const balanceBtn = el('button', {
          className: 'btn btn-secondary btn-sm',
          text: 'Balance Teams',
          attrs: {
            type: 'button',
            ...(activeMatch ? { disabled: '' } : {}),
          },
        });
        balanceBtn.addEventListener('click', () => {
          this.props.onBalanceTeams?.();
        });

        toolbar.append(
          el(
            'label',
            { className: 'startpos-field' },
            el('span', { className: 'field-label-inline', text: 'Teams' }),
            teamCountSelect,
          ),
          balanceBtn,
        );
      }
    } else {
      toolbar.append(
        el('span', {
          className: `format-badge ${isFfa ? 'is-ffa' : ''}`,
          text: isFfa ? 'Format: FFA' : 'Format: Teams',
        }),
      );
    }

    const header = el(
      'div',
      { className: 'roster-header' },
      el('h2', {
        className: 'panel-title',
        text: isLastToll ? 'Campaign roster' : isRtd ? 'Assault roster' : isSiege ? 'Defender roster' : isGlasswake ? 'Glasswake' : isScav
          ? 'Siege roster'
          : isTd
            ? 'Defenders (Co-op • Shared Metal)'
            : isMoba
              ? "Summoner's Rift Teams"
              : isFfa
                ? 'Free-For-All Roster'
                : 'Teams & AI Roster',
        attrs: { id: 'roster-heading' },
      }),
      toolbar,
    );
    section.append(header);
    if (lock) section.append(el('p', {
      className: 'campaign-lock-note', text: lock + ' Spectating does not advance your campaign.',
    }));

    if (isFfa) {
      const combatSlots = state.slots
        .filter((s) => s.mode !== 'spectator' && s.allyTeamId !== null)
        .sort((a, b) => a.playerNum - b.playerNum);
      const isCombatant =
        mySlot !== null &&
        mySlot.mode !== 'spectator' &&
        mySlot.allyTeamId !== null;

      const ffaPanel = el('div', {
        className: 'ffa-panel',
        attrs: { 'aria-labelledby': 'ffa-heading' },
      });

      const ffaActions = el('div', { className: 'ally-col-actions' });

      if (currentMemberId !== null && !isCombatant) {
        const joinFfaBtn = el('button', {
          className: 'btn btn-primary btn-xs',
          text: 'Join FFA',
          attrs: {
            type: 'button',
            ...(activeMatch ? { disabled: '' } : {}),
          },
        });
        joinFfaBtn.addEventListener('click', () => {
          this.props.onMoveToTeam?.(0);
        });
        ffaActions.append(joinFfaBtn);
      }

      if (canEdit) {
        const targetAllyId = custom.allyTeams[0]?.allyTeamId ?? 0;
        ffaActions.append(
          this.renderAddBotControl('ffa', targetAllyId, 'FFA', activeMatch),
        );
      }

      ffaPanel.append(
        el(
          'div',
          { className: 'ffa-panel-header' },
          el(
            'div',
            { className: 'ally-title-wrap' },
            el('h3', {
              className: 'ally-title ffa-title',
              text: 'Free-For-All Players & Bots',
              attrs: { id: 'ffa-heading' },
            }),
            el('span', {
              className: 'ally-summary',
              text: `${combatSlots.length} combatant${combatSlots.length === 1 ? '' : 's'}`,
            }),
          ),
          ffaActions,
        ),
      );

      if (combatSlots.length === 0) {
        ffaPanel.append(
          el('p', {
            className: 'empty-note',
            text: 'No combatants yet — click Join FFA or + Add Bot.',
          }),
        );
      } else {
        const list = el('ul', { className: 'slot-list ffa-slot-grid' });
        for (const slot of combatSlots) {
          list.append(
            this.renderCustomSlotCard(
              slot,
              custom.allyTeams.length,
              true,
              false,
              membersById,
              currentMemberId,
              isHost,
              canEdit,
              activeMatch,
              locked,
              state.matchStatus,
              connectedPlayerNums,
              playerStates,
              undefined,
              tierStartTier,
              false,
              factions,
            ),
          );
        }
        ffaPanel.append(list);
      }

      section.append(ffaPanel);
    } else {
      const grid = el('div', {
        className: `ally-grid ${isMoba ? 'is-moba-grid' : isTd || isSiege || isRtd || isLastToll ? 'is-defenders-grid' : isGlasswake ? 'is-gw-grid' : isScav ? 'is-scav-grid' : ''}`.trim(),
      });

      const teamsToRender = singleRoster
        ? [
            {
              allyTeamId: 0,
              name: isLastToll ? 'The Order of the Last Toll' : isRtd ? 'Players' : !isTd ? 'Defenders' : isTdVersus ? 'Versus Defenders' : 'Defenders (Co-op • Shared Metal)',
            },
          ]
        : isMoba
          ? [
              {
                allyTeamId: 0,
                name: 'Blue Side (SW)',
              },
              {
                allyTeamId: 1,
                name: 'Red Side (NE)',
              },
            ]
          : custom.allyTeams;

      const sideCounts = new Map<number, number>();
      for (const t of teamsToRender) {
        sideCounts.set(
          t.allyTeamId,
          (grouped.allyTeams.get(t.allyTeamId) ?? []).length,
        );
      }

      for (const allyTeam of teamsToRender) {
        const allyId = allyTeam.allyTeamId;
        const teamLabel = allyTeam.name || `Team ${allyId + 1}`;
        const slots = grouped.allyTeams.get(allyId) ?? [];
        const capacity = isMoba ? MOBA_MAX_PLAYERS_PER_SIDE
          : isTdVersus ? TD_VERSUS_MAX_PLAYERS
          : isLastToll ? LAST_TOLL_MAX_PLAYERS
          : isRtd ? RTD_MAX_PLAYERS
          : isGlasswake ? GLASSWAKE_MAX_PLAYERS : undefined;
        const isSideFull = capacity !== undefined && slots.length >= capacity;
        const remainingSlots = isMoba
          ? Math.max(0, MOBA_MAX_PLAYERS_PER_SIDE - slots.length)
          : undefined;
        const teamColor = isTd
          ? '#10b981'
          : isMoba
            ? allyId === 0
              ? '#2b86ff'
              : '#ef4444'
            : ALLY_BOX_COLORS[allyId % ALLY_BOX_COLORS.length];
        const factionClass = isTd
          ? 'td-defenders-col'
          : isMoba
            ? allyId === 0
              ? 'moba-side-blue'
              : 'moba-side-red'
            : allyId === 0
              ? 'faction-armada'
              : allyId === 1
                ? 'faction-cortex'
                : 'faction-other';

        const col = el('div', {
          className: `ally-column ${factionClass}`,
          attrs: {
            'aria-labelledby': `ally-heading-${allyId}`,
            'data-ally-team-id': String(allyId),
          },
        });
        col.style.borderTopWidth = '2px';
        col.style.borderTopColor = teamColor;

        if (canEdit && !activeMatch && !singleRoster) {
          col.addEventListener('dragover', (e) => {
            if (
              isSideFull ||
              (this.draggedPlayerNum === null &&
                !e.dataTransfer?.types.includes('text/plain'))
            ) {
              return;
            }
            e.preventDefault();
            if (e.dataTransfer) {
              e.dataTransfer.dropEffect = 'move';
            }
            if (this.draggedFromAllyTeamId !== allyId) {
              col.classList.add('is-drop-target');
            }
          });

          col.addEventListener('dragleave', (e) => {
            const related = e.relatedTarget as Node | null;
            if (!related || !col.contains(related)) {
              col.classList.remove('is-drop-target');
            }
          });

          col.addEventListener('drop', (e) => {
            e.preventDefault();
            col.classList.remove('is-drop-target');
            if (isSideFull) return;
            const raw = e.dataTransfer?.getData('text/plain');
            const parsed =
              raw !== undefined && raw !== '' && Number.isFinite(Number(raw))
                ? Number(raw)
                : this.draggedPlayerNum;
            const sourceAllyId = this.draggedFromAllyTeamId;
            this.draggedPlayerNum = null;
            this.draggedFromAllyTeamId = null;

            if (parsed === null || parsed === undefined || Number.isNaN(parsed)) {
              return;
            }
            const draggedSlot = state.slots.find((s) => s.playerNum === parsed);
            const currentAllyId = draggedSlot?.allyTeamId ?? sourceAllyId;
            if (currentAllyId !== allyId) {
              this.props.onMoveToTeam?.(allyId, parsed);
            }
          });
        }

        const isMyTeam = mySlot !== null && mySlot.allyTeamId === allyId;
        const colActions = el('div', { className: 'ally-col-actions' });

        if (currentMemberId !== null && !isMyTeam) {
          const joinTeamBtn = el('button', {
            className: 'btn btn-primary btn-xs',
            text: lock ? 'Mission locked' : isSideFull ? 'Full' : isLastToll ? 'Join the Order' : isRtd ? 'Join Assault' : isTdVersus ? 'Join a Lane' : singleRoster ? 'Join Defenders' : 'Join Team',
            attrs: {
              type: 'button',
              ...(activeMatch || isSideFull || lock
                ? {
                    disabled: '',
                    ...(isSideFull
                      ? {
                          title: `Team is full (${capacity} / ${capacity})`,
                        }
                      : {}),
                  }
                : {}),
            },
          });
          joinTeamBtn.addEventListener('click', () => {
            if (!activeMatch && !isSideFull && !lock) {
              this.props.onMoveToTeam?.(allyId);
            }
          });
          colActions.append(joinTeamBtn);
        }

        if (canEdit && !singleRoster) {
          colActions.append(
            this.renderAddBotControl(
              `team:${allyId}`,
              allyId,
              teamLabel,
              activeMatch,
              remainingSlots,
              isMoba,
            ),
          );
        }

        col.append(
          el(
            'div',
            { className: 'ally-column-header custom-ally-header' },
            el(
              'div',
              { className: 'ally-title-wrap' },
              el('h3', {
                className: 'ally-title',
                text: teamLabel,
                attrs: { id: `ally-heading-${allyId}` },
              }),
              el('span', {
                className: isMoba
                  ? `ally-summary moba-capacity-badge ${isSideFull ? 'is-full' : ''}`
                  : 'ally-summary',
                text: isMoba || isGlasswake || isRtd || isLastToll
                  ? `${slots.length} / ${capacity}`
                  : isTdVersus
                    ? `${slots.length} / ${TD_VERSUS_MAX_PLAYERS} lanes occupied`
                    : singleRoster
                    ? `${slots.length} defender${slots.length === 1 ? '' : 's'}`
                    : `${slots.length} slot${slots.length === 1 ? '' : 's'}`,
              }),
            ),
            colActions,
          ),
        );

        if (slots.length === 0) {
          col.append(
            el('p', {
              className: 'empty-note',
              text: isLastToll ? 'Choose Join the Order to take command.' : isRtd
                ? 'Choose Join Assault to take a seat.'
                : isTdVersus
                ? 'No active players yet. Select Join a Lane to defend.'
                : singleRoster
                ? 'No defenders yet — click Join Defenders to join the co-op team.'
                : 'Empty team — click Join Team or + Add Bot.',
            }),
          );
        } else {
          const list = el('ul', { className: 'slot-list' });
          for (const slot of slots) {
            list.append(
              this.renderCustomSlotCard(
                slot,
                teamsToRender.length,
                false,
                isMoba,
                membersById,
                currentMemberId,
                isHost,
                canEdit,
                activeMatch,
                locked,
                state.matchStatus,
                connectedPlayerNums,
                playerStates,
                sideCounts,
                tierStartTier,
                isTd || isSiege || isRtd || isLastToll,
                factions,
              ),
            );
          }
          col.append(list);
        }

        grid.append(col);
      }

      section.append(grid);
    }

    // Spectators block
    const alreadySpectating =
      currentMemberId !== null &&
      grouped.spectators.some((s) => s.claimedByMemberId === currentMemberId);

    const specHeader = el(
      'div',
      { className: 'spectators-header' },
      el('h3', {
        className: 'spectators-title',
        text: `Spectators (${grouped.spectators.length})`,
      }),
    );

    if (currentMemberId !== null && !alreadySpectating) {
      const joinSpecBtn = el('button', {
        className: 'btn btn-secondary btn-xs',
        text: 'Join Spectators',
        attrs: {
          type: 'button',
          ...(activeMatch ? { disabled: '' } : {}),
        },
      });
      joinSpecBtn.addEventListener('click', () => {
        if (!activeMatch) {
          this.props.onJoinSpectator();
        }
      });
      specHeader.append(joinSpecBtn);
    }

    const specSection = el('div', { className: 'spectators-block' }, specHeader);

    if (grouped.spectators.length > 0) {
      const specList = el('ul', { className: 'slot-list slot-list-spectators' });
      for (const slot of grouped.spectators) {
        const member = slot.claimedByMemberId
          ? membersById.get(slot.claimedByMemberId) ?? null
          : null;
        const isSelf =
          currentMemberId !== null && slot.claimedByMemberId === currentMemberId;
        const liveBadge = getInGameSlotStatus(
          slot,
          state.matchStatus,
          connectedPlayerNums,
          playerStates,
        );

        const card = el(
          'li',
          {
            className: `slot-card ${isSelf ? 'is-mine' : ''}`,
          },
          el(
            'div',
            { className: 'slot-name-row' },
            el('span', {
              className: 'slot-original-name',
              text:
                slot.claimedByName ?? member?.displayName ?? slot.originalName,
            }),
            member?.isHost
              ? el('span', { className: 'role-tag', text: 'HOST' })
              : null,
            !member?.isHost && member?.isEditor
              ? el('span', { className: 'role-tag is-editor', text: 'EDITOR' })
              : null,
            isSelf
              ? el('span', { className: 'role-tag is-you', text: 'YOU' })
              : null,
            liveBadge
              ? el('span', {
                  className: `ingame-badge tone-${liveBadge.tone}`,
                  text: liveBadge.label,
                })
              : null,
          ),
        );

        if (isHost && slot.claimedByMemberId && !isSelf && !member?.isHost) {
          const specControls = el('div', { className: 'slot-controls' });
          if (member) {
            specControls.append(this.makeEditAccessButton(member));
          }
          if (!activeMatch) {
            const kickBtn = el('button', {
              className: 'btn btn-ghost btn-xs slot-kick-btn',
              text: 'Kick',
              attrs: {
                type: 'button',
                'aria-label': `Kick ${slot.claimedByName ?? member?.displayName ?? slot.originalName}`,
              },
            });
            kickBtn.addEventListener('click', () => {
              this.props.onKickMember?.(slot.claimedByMemberId!);
            });
            specControls.append(kickBtn);
          }
          if (specControls.children.length > 0) {
            card.append(specControls);
          }
        }

        specList.append(card);
      }
      specSection.append(specList);
    } else {
      specSection.append(
        el('p', {
          className: 'spectators-empty',
          text: 'No spectators yet — click Join Spectators or join a full/live room to watch.',
        }),
      );
    }

    section.append(specSection);

    const unseatedBlock = this.renderUnseatedMembersBlock(
      state,
      currentMemberId,
      isHost,
      activeMatch,
    );
    if (unseatedBlock) {
      section.append(unseatedBlock);
    }

    this.root.append(section);
  }

  private renderAddBotControl(
    key: string,
    allyTeamId: number,
    targetLabel: string,
    activeMatch: boolean,
    maxRemainingSlots?: number,
    isMoba = false,
  ): HTMLElement {
    const isFull = maxRemainingSlots !== undefined && maxRemainingSlots <= 0;
    const isDisabled = activeMatch || isFull;
    const isOpen = this.openAddBotKey === key && !isDisabled;
    const wrap = el('div', { className: 'add-bot-popover-wrap' });

    const triggerBtn = el('button', {
      className: 'btn btn-secondary btn-xs add-bot-trigger',
      text: '+ Add Bot',
      attrs: {
        type: 'button',
        'aria-expanded': String(isOpen),
        'aria-haspopup': 'dialog',
        'aria-label': `Add bot to ${targetLabel}`,
        ...(isDisabled
          ? {
              disabled: '',
              ...(isFull
                ? {
                    title: `Maximum ${MOBA_MAX_PLAYERS_PER_SIDE} players/bots per side`,
                  }
                : {}),
            }
          : {}),
      },
    });
    triggerBtn.addEventListener('click', () => {
      if (isDisabled) return;
      this.openBonusSlot = null;
      if (this.openAddBotKey === key) {
        this.openAddBotKey = null;
        this.addBotFeedback = null;
      } else {
        this.openAddBotKey = key;
        this.addBotFeedback = null;
      }
      this.syncDocListeners();
      this.reRender();
    });

    wrap.append(triggerBtn);

    if (isOpen) {
      const popover = el('div', {
        className: 'add-bot-popover',
        attrs: {
          role: 'dialog',
          'aria-label': `Add Bot to ${targetLabel}`,
        },
      });

      // Top bar: Qty toggle + Done button
      const qtyToggle = el('div', {
        className: 'add-bot-qty-toggle',
        attrs: { role: 'group', 'aria-label': 'Bot quantity' },
      });
      const qtyButtons: HTMLButtonElement[] = [];

      for (const q of ADD_BOT_QUANTITIES) {
        const qBtn = el('button', {
          className: `add-bot-qty-btn ${this.addBotQty === q ? 'is-selected' : ''}`,
          text: `×${q}`,
          attrs: {
            type: 'button',
            'aria-pressed': String(this.addBotQty === q),
          },
        });
        qBtn.addEventListener('click', () => {
          this.addBotQty = q;
          for (const b of qtyButtons) {
            const selected = b === qBtn;
            b.classList.toggle('is-selected', selected);
            b.setAttribute('aria-pressed', String(selected));
          }
        });
        qtyButtons.push(qBtn);
        qtyToggle.append(qBtn);
      }

      const doneBtn = el('button', {
        className: 'btn btn-ghost btn-xs add-bot-done-btn',
        text: 'Done',
        attrs: { type: 'button' },
      });
      doneBtn.addEventListener('click', () => {
        this.openAddBotKey = null;
        this.addBotFeedback = null;
        this.syncDocListeners();
        this.reRender();
      });

      popover.append(
        el(
          'div',
          { className: 'add-bot-popover-top' },
          el(
            'div',
            { className: 'add-bot-qty-wrap' },
            el('span', { className: 'add-bot-qty-label', text: 'Qty' }),
            qtyToggle,
          ),
          doneBtn,
        ),
      );

      const feedbackEl = el('div', {
        className: 'add-bot-feedback',
        text:
          this.addBotFeedback && this.addBotFeedback.key === key
            ? this.addBotFeedback.text
            : '',
        attrs: { 'aria-live': 'polite' },
      });
      popover.append(feedbackEl);

      const addSection = (
        title: string,
        options: ReadonlyArray<BotOptionSpec>,
      ): void => {
        if (options.length === 0) return;
        const grid = el('div', { className: 'add-bot-grid' });
        for (const opt of options) {
          const btn = el('button', {
            className: 'add-bot-option-btn',
            text: opt.label,
            attrs: {
              type: 'button',
              title:
                opt.aiShortName === 'BARb'
                  ? `Add BARb (${opt.label})`
                  : `Add ${opt.label}`,
            },
          });
          btn.addEventListener('click', () => {
            const count =
              maxRemainingSlots !== undefined
                ? Math.min(this.addBotQty, maxRemainingSlots)
                : this.addBotQty;
            if (count <= 0) return;
            const summaryLabel =
              opt.aiShortName === 'BARb' ? `BARb (${opt.label})` : opt.label;
            const feedbackText = `Added ${count}× ${summaryLabel}`;
            this.addBotFeedback = { key, text: feedbackText };
            feedbackEl.textContent = feedbackText;
            for (let i = 0; i < count; i += 1) {
              this.props.onAddAiSlot?.({
                allyTeamId,
                aiShortName: opt.aiShortName,
                aiKind: opt.aiKind,
                ...(opt.aiOptions ? { aiOptions: opt.aiOptions } : {}),
              });
            }
          });
          grid.append(btn);
        }
        popover.append(
          el(
            'div',
            { className: 'add-bot-section' },
            el('div', { className: 'add-bot-section-title', text: title }),
            grid,
          ),
        );
      };

      if (isMoba) {
        addSection('MOBA Champion Bot', MOBA_BOT_OPTIONS);
      }
      addSection('BARb AI (Skirmish)', BARB_BOT_OPTIONS);
      addSection('Co-op / PvE AI', COOP_BOT_OPTIONS);
      addSection('Simple LuaAIs', SIMPLE_LUA_BOT_OPTIONS);

      const extras = this.getExtraBotOptions(isMoba);
      if (extras.length > 0) {
        addSection('Other Catalog AIs', extras);
      }

      wrap.append(popover);
    }

    return wrap;
  }

  private renderBonusControl(
    slot: RoomSlot,
    displayName: string,
    canEditRole: boolean,
    editLocked: boolean,
  ): HTMLElement | null {
    const handicap = Math.max(0, Math.min(100, slot.handicap ?? 0));
    const canEdit = canEditRole && !editLocked;

    if (handicap === 0 && !canEdit) {
      return null;
    }

    const wrap = el('div', { className: 'bonus-popover-wrap' });
    const isOpen = canEdit && this.openBonusSlot === slot.playerNum;

    if (!canEdit) {
      wrap.append(
        el('span', {
          className: 'bonus-pill',
          text: `+${handicap}%`,
          attrs: { title: `Resource Bonus: +${handicap}%` },
        }),
      );
      return wrap;
    }

    const triggerBtn =
      handicap > 0
        ? el('button', {
            className: 'bonus-pill',
            text: `+${handicap}%`,
            attrs: {
              type: 'button',
              'aria-expanded': String(isOpen),
              'aria-haspopup': 'dialog',
              'aria-label': `Adjust resource bonus for ${displayName} (currently +${handicap}%)`,
              title: 'Adjust Resource Bonus %',
            },
          })
        : el('button', {
            className: 'bonus-add-btn',
            text: '+ Bonus',
            attrs: {
              type: 'button',
              'aria-expanded': String(isOpen),
              'aria-haspopup': 'dialog',
              'aria-label': `Add resource bonus for ${displayName}`,
              title: 'Set Resource Bonus %',
            },
          });

    triggerBtn.addEventListener('click', () => {
      this.openAddBotKey = null;
      this.addBotFeedback = null;
      this.openBonusSlot = isOpen ? null : slot.playerNum;
      this.syncDocListeners();
      this.reRender();
    });

    wrap.append(triggerBtn);

    if (isOpen) {
      const popover = el('div', {
        className: 'bonus-popover',
        attrs: {
          role: 'dialog',
          'aria-label': `Resource Bonus for ${displayName}`,
        },
      });

      const readout = el('span', {
        className: 'bonus-readout',
        text: handicap > 0 ? `+${handicap}%` : '0%',
      });

      popover.append(
        el(
          'div',
          { className: 'bonus-popover-header' },
          el('span', {
            className: 'bonus-popover-title',
            text: 'Resource Bonus',
          }),
          readout,
        ),
      );

      const presetsRow = el('div', { className: 'bonus-presets' });
      const chipButtons: Array<{ val: number; btn: HTMLButtonElement }> = [];

      for (const preset of BONUS_PRESETS) {
        const chip = el('button', {
          className: `bonus-preset-chip ${handicap === preset ? 'is-active' : ''}`,
          text: preset === 0 ? '0%' : `+${preset}%`,
          attrs: {
            type: 'button',
            'aria-pressed': String(handicap === preset),
          },
        });
        chip.addEventListener('click', () => {
          this.props.onUpdateSlotSettings?.({
            playerNum: slot.playerNum,
            handicap: preset,
          });
        });
        chipButtons.push({ val: preset, btn: chip });
        presetsRow.append(chip);
      }

      popover.append(presetsRow);

      const minusBtn = el('button', {
        className: 'bonus-step-btn',
        text: '-5',
        attrs: {
          type: 'button',
          'aria-label': `Decrease bonus by 5% for ${displayName}`,
          ...(handicap <= 0 ? { disabled: '' } : {}),
        },
      });
      minusBtn.addEventListener('click', () => {
        const nextVal = Math.max(0, handicap - 5);
        this.props.onUpdateSlotSettings?.({
          playerNum: slot.playerNum,
          handicap: nextVal,
        });
      });

      const slider = el('input', {
        className: 'bonus-slider',
        attrs: {
          type: 'range',
          min: '0',
          max: '100',
          step: '5',
          value: String(handicap),
          'aria-label': `Resource bonus slider for ${displayName}`,
        },
      }) as HTMLInputElement;
      slider.value = String(handicap);

      slider.addEventListener('input', () => {
        const val = Number(slider.value);
        readout.textContent = val > 0 ? `+${val}%` : '0%';
        for (const item of chipButtons) {
          const active = item.val === val;
          item.btn.classList.toggle('is-active', active);
          item.btn.setAttribute('aria-pressed', String(active));
        }
      });

      slider.addEventListener('change', () => {
        const val = Number(slider.value);
        if (Number.isFinite(val)) {
          this.props.onUpdateSlotSettings?.({
            playerNum: slot.playerNum,
            handicap: Math.max(0, Math.min(100, val)),
          });
        }
      });

      const plusBtn = el('button', {
        className: 'bonus-step-btn',
        text: '+5',
        attrs: {
          type: 'button',
          'aria-label': `Increase bonus by 5% for ${displayName}`,
          ...(handicap >= 100 ? { disabled: '' } : {}),
        },
      });
      plusBtn.addEventListener('click', () => {
        const nextVal = Math.min(100, handicap + 5);
        this.props.onUpdateSlotSettings?.({
          playerNum: slot.playerNum,
          handicap: nextVal,
        });
      });

      popover.append(
        el('div', { className: 'bonus-slider-row' }, minusBtn, slider, plusBtn),
      );

      wrap.append(popover);
    }

    return wrap;
  }

  private renderCustomSlotCard(
    slot: RoomSlot,
    allyTeamCount: number,
    isFfa: boolean,
    isMoba: boolean,
    membersById: Map<string, RoomMember>,
    currentMemberId: string | null,
    isHost: boolean,
    canEdit: boolean,
    activeMatch: boolean,
    editLocked: boolean,
    matchStatus: MatchStatus,
    connectedPlayerNums: readonly number[] | undefined,
    playerStates: Record<number, PlayerLoadState> | undefined,
    sideCounts?: Map<number, number>,
    tierStartTier: TierStartTier | null = null,
    hideBonus = false,
    factions: readonly FactionChoice[] = [],
  ): HTMLLIElement {
    const isSelf =
      currentMemberId !== null && slot.claimedByMemberId === currentMemberId;
    const isBot = slot.mode === 'ai';
    const isHuman = slot.mode === 'human';
    const canEditAppearance = !activeMatch && !isRtdRoom(this.latestArgs?.state) && (canEdit || isSelf);
    const member = slot.claimedByMemberId
      ? membersById.get(slot.claimedByMemberId) ?? null
      : null;

    const liveBadge = getInGameSlotStatus(
      slot,
      matchStatus,
      connectedPlayerNums,
      playerStates,
    );

    const canDrag = canEdit && !activeMatch && !isFfa && allyTeamCount > 1;
    const isBonusOpen = this.openBonusSlot === slot.playerNum && !editLocked;

    const cardClasses = ['slot-card', 'custom-slot-card'];
    if (isSelf) cardClasses.push('is-mine');
    else if (isHuman) cardClasses.push('is-claimed');
    else if (isBot) cardClasses.push('is-ai');
    if (canDrag) cardClasses.push('is-draggable');

    const li = el('li', {
      className: cardClasses.join(' '),
      attrs: {
        'data-player-num': String(slot.playerNum),
        ...(canDrag && !isBonusOpen ? { draggable: 'true' } : {}),
      },
    });

    if (canDrag) {
      li.addEventListener('dragstart', (e) => {
        const target = e.target as Element | null;
        if (
          target &&
          target !== li &&
          (target.closest('.bonus-popover') ||
            target.closest('button, input, select'))
        ) {
          e.preventDefault();
          return;
        }
        this.draggedPlayerNum = slot.playerNum;
        this.draggedFromAllyTeamId = slot.allyTeamId;
        if (e.dataTransfer) {
          e.dataTransfer.setData('text/plain', String(slot.playerNum));
          e.dataTransfer.effectAllowed = 'move';
        }
        li.classList.add('is-dragging');
      });

      li.addEventListener('dragend', () => {
        this.draggedPlayerNum = null;
        this.draggedFromAllyTeamId = null;
        li.classList.remove('is-dragging');
        for (const col of this.root.querySelectorAll('.ally-column.is-drop-target')) {
          col.classList.remove('is-drop-target');
        }
      });
    }

    // Color swatch button
    const swatchColor = teamColorToCss(slot.rgbColor, slot.teamId);
    const displayName = isBot
      ? formatBotDisplayName(slot, isMoba)
      : slot.claimedByName ?? member?.displayName ?? slot.originalName;

    const swatchBtn = el('button', {
      className: 'team-swatch-btn',
      attrs: {
        type: 'button',
        title: canEditAppearance
          ? 'Click to cycle team color'
          : 'Team color',
        'aria-label': `Change color for ${displayName}`,
        ...(canEditAppearance ? {} : { disabled: '' }),
      },
    });
    swatchBtn.style.backgroundColor = swatchColor;
    swatchBtn.addEventListener('click', () => {
      if (!canEditAppearance) return;
      const nextRgb = nextTeamColor(slot.rgbColor, slot.teamId);
      this.props.onUpdateSlotSettings?.({
        playerNum: slot.playerNum,
        rgbColor: nextRgb,
      });
    });

    const bonusControl = hideBonus
      ? null
      : this.renderBonusControl(slot, displayName, canEdit, editLocked);

    const statusBadge = liveBadge
      ? el('span', {
          className: `ingame-badge tone-${liveBadge.tone}`,
          text: liveBadge.label,
        })
      : isHuman && member
        ? el('span', {
            className: `ready-badge ${member.ready ? 'is-ready' : ''}`,
            text: member.ready ? 'Ready ✓' : 'Not Ready',
          })
        : null;

    const headerRow = el(
      'div',
      { className: 'slot-name-row custom-slot-header' },
      canDrag
        ? el('span', {
            className: 'slot-drag-handle',
            text: '⋮⋮',
            attrs: { 'aria-hidden': 'true', title: 'Drag to another team' },
          })
        : null,
      swatchBtn,
      el('span', { className: 'slot-original-name', text: displayName }),
      el(
        'div',
        { className: 'custom-slot-badges' },
        isBot ? el('span', { className: 'role-tag role-tag-bot', text: 'AI' }) : null,
        member?.isHost ? el('span', { className: 'role-tag', text: 'HOST' }) : null,
        !member?.isHost && member?.isEditor
          ? el('span', { className: 'role-tag is-editor', text: 'EDITOR' })
          : null,
        isSelf ? el('span', { className: 'role-tag is-you', text: 'YOU' }) : null,
        bonusControl,
        statusBadge,
      ),
    );

    li.append(headerRow);

    // Controls / Management row (Lane role, BARb difficulty pills, move arrows, remove/kick)
    const controlsRow = el('div', { className: 'custom-slot-controls-row' });

    if (isMoba) {
      const canEditLane = !activeMatch && (canEdit || isSelf);
      const currentLane = slot.lane ?? '';
      const laneMeta = MOBA_LANES.find((l) => l.key === slot.lane);
      if (canEditLane) {
        const laneSelect = el('select', {
          className: 'input input-xs moba-lane-select',
          attrs: {
            'aria-label': `Lane role for ${displayName}`,
            'data-lane': currentLane || 'flex',
          },
        });
        const flexOpt = el('option', {
          text: 'Flex',
          attrs: { value: '' },
        });
        if (!currentLane) flexOpt.selected = true;
        laneSelect.append(flexOpt);

        for (const lane of MOBA_LANES) {
          const opt = el('option', {
            text: lane.short,
            attrs: { value: lane.key, title: lane.label },
          });
          if (slot.lane === lane.key) {
            opt.selected = true;
          }
          laneSelect.append(opt);
        }
        laneSelect.value = currentLane;
        laneSelect.addEventListener('change', () => {
          const val = laneSelect.value;
          laneSelect.setAttribute('data-lane', val || 'flex');
          this.props.onUpdateSlotSettings?.({
            playerNum: slot.playerNum,
            lane: (val || null) as MobaLaneRole | null,
          });
        });
        controlsRow.append(laneSelect);
      } else {
        controlsRow.append(
          el('span', {
            className: 'moba-lane-badge',
            text: laneMeta ? laneMeta.short : 'Flex',
            attrs: {
              'data-lane': currentLane || 'flex',
              title: laneMeta ? `${laneMeta.label} lane` : 'Flex lane',
            },
          }),
        );
      }
    }

    if (isHuman && factions.length) {
      const current = slot.faction ?? 'Armada';
      if (canEditAppearance) {
        const picker = el('select', {
          className: 'input input-xs faction-select',
          attrs: { 'aria-label': `Starting faction for ${displayName}` },
        });
        for (const name of factions) {
          const option = el('option', { text: name, attrs: { value: name } });
          option.selected = name === current;
          picker.append(option);
        }
        picker.addEventListener('change', () => {
          this.props.onUpdateSlotSettings?.({
            playerNum: slot.playerNum, faction: picker.value as FactionChoice,
          });
        });
        controlsRow.append(picker);
      } else {
        controlsRow.append(el('span', { className: 'meta-chip', text: current }));
      }
    }

    if (!isMoba && tierStartTier !== null && (isHuman || isBot)) {
      const canEditBranch = !activeMatch && (canEdit || isSelf);
      const seaAllowed = isSeaBranchAllowed(tierStartTier);
      const rawBranch: TierStartBranch = slot.startBranch ?? 'auto';
      const currentBranch: TierStartBranch =
        rawBranch === 'sea' && !seaAllowed ? 'auto' : rawBranch;
      const branchMeta =
        TIER_START_BRANCHES.find((b) => b.key === currentBranch) ??
        TIER_START_BRANCHES[0];

      if (canEditBranch) {
        const branchSelect = el('select', {
          className: 'input input-xs tier-start-branch-select',
          attrs: {
            'aria-label': `Starting type for ${displayName}`,
            'data-branch': currentBranch,
            title: 'Tier Start starting factory branch',
          },
        });
        for (const branch of TIER_START_BRANCHES) {
          const seaBlocked = branch.key === 'sea' && !seaAllowed;
          const opt = el('option', {
            text: branch.label,
            attrs: {
              value: branch.key,
              ...(seaBlocked
                ? {
                    disabled: '',
                    title:
                      'Sea start is T2-only until T3/T4 water buildings are added',
                  }
                : {}),
            },
          });
          if (branch.key === currentBranch) {
            opt.selected = true;
          }
          branchSelect.append(opt);
        }
        branchSelect.value = currentBranch;
        branchSelect.addEventListener('change', () => {
          const val = branchSelect.value as TierStartBranch;
          branchSelect.setAttribute('data-branch', val);
          this.props.onUpdateSlotSettings?.({
            playerNum: slot.playerNum,
            startBranch: val,
          });
        });
        controlsRow.append(branchSelect);
      } else {
        controlsRow.append(
          el('span', {
            className: 'tier-start-branch-badge',
            text: branchMeta.label,
            attrs: {
              'data-branch': currentBranch,
              title: `Starting type: ${branchMeta.label}`,
            },
          }),
        );
      }
    }

    if (isBot && !editLocked && (slot.aiShortName ?? 'BARb') === 'BARb') {
      const currentProfile = slot.aiOptions?.profile ?? 'hard';
      const pills = el('div', {
        className: 'bot-difficulty-pills',
        attrs: {
          role: 'group',
          'aria-label': `BARb difficulty for ${displayName}`,
        },
      });
      for (const diff of BARB_DIFFICULTIES) {
        const isCurrent = currentProfile === diff.key;
        const pillBtn = el('button', {
          className: `bot-diff-pill ${isCurrent ? 'is-active' : ''}`,
          text: diff.label,
          attrs: {
            type: 'button',
            'aria-pressed': String(isCurrent),
          },
        });
        pillBtn.addEventListener('click', () => {
          if (isCurrent) return;
          this.props.onUpdateSlotSettings?.({
            playerNum: slot.playerNum,
            aiShortName: 'BARb',
            aiKind: 'skirmish',
            aiOptions: { profile: diff.key },
          });
        });
        pills.append(pillBtn);
      }
      controlsRow.append(pills);
    }

    const hostActions = el('div', { className: 'custom-slot-host-actions' });

    if (canEdit && !activeMatch) {
      if (!isFfa && allyTeamCount > 1 && slot.allyTeamId !== null) {
        const currentAlly = slot.allyTeamId;
        const prevTargetFull =
          isMoba &&
          currentAlly > 0 &&
          (sideCounts?.get(currentAlly - 1) ?? 0) >= MOBA_MAX_PLAYERS_PER_SIDE;
        const nextTargetFull =
          isMoba &&
          currentAlly < allyTeamCount - 1 &&
          (sideCounts?.get(currentAlly + 1) ?? 0) >= MOBA_MAX_PLAYERS_PER_SIDE;
        const prevBtn = el('button', {
          className: 'slot-move-arrow',
          text: '←',
          attrs: {
            type: 'button',
            'aria-label': `Move ${displayName} to previous team`,
            title:
              currentAlly > 0
                ? prevTargetFull
                  ? `Side is full (${MOBA_MAX_PLAYERS_PER_SIDE} / ${MOBA_MAX_PLAYERS_PER_SIDE})`
                  : isMoba
                    ? 'Move to Blue Side (SW)'
                    : `Move to Team ${currentAlly}`
                : 'Already on first team',
            ...(currentAlly <= 0 || prevTargetFull ? { disabled: '' } : {}),
          },
        });
        prevBtn.addEventListener('click', () => {
          if (currentAlly > 0 && !prevTargetFull) {
            this.props.onMoveToTeam?.(currentAlly - 1, slot.playerNum);
          }
        });

        const nextBtn = el('button', {
          className: 'slot-move-arrow',
          text: '→',
          attrs: {
            type: 'button',
            'aria-label': `Move ${displayName} to next team`,
            title:
              currentAlly < allyTeamCount - 1
                ? nextTargetFull
                  ? `Side is full (${MOBA_MAX_PLAYERS_PER_SIDE} / ${MOBA_MAX_PLAYERS_PER_SIDE})`
                  : isMoba
                    ? 'Move to Red Side (NE)'
                    : `Move to Team ${currentAlly + 2}`
                : 'Already on last team',
            ...(currentAlly >= allyTeamCount - 1 || nextTargetFull
              ? { disabled: '' }
              : {}),
          },
        });
        nextBtn.addEventListener('click', () => {
          if (currentAlly < allyTeamCount - 1 && !nextTargetFull) {
            this.props.onMoveToTeam?.(currentAlly + 1, slot.playerNum);
          }
        });

        hostActions.append(
          el(
            'div',
            {
              className: 'slot-move-arrows',
              attrs: { role: 'group', 'aria-label': `Move ${displayName}` },
            },
            prevBtn,
            nextBtn,
          ),
        );
      }

      if (isBot) {
        const removeBtn = el('button', {
          className: 'btn btn-ghost btn-xs slot-remove-btn',
          text: '× Remove',
          attrs: {
            type: 'button',
            'aria-label': `Remove bot ${displayName}`,
          },
        });
        removeBtn.addEventListener('click', () => {
          this.props.onRemoveSlot?.(slot.playerNum);
        });
        hostActions.append(removeBtn);
      }
    }

    if (isHost && isHuman && slot.claimedByMemberId && !isSelf && !member?.isHost) {
      if (member) {
        hostActions.append(this.makeEditAccessButton(member));
      }
      if (!activeMatch) {
        const kickBtn = el('button', {
          className: 'btn btn-ghost btn-xs slot-kick-btn',
          text: 'Kick',
          attrs: {
            type: 'button',
            'aria-label': `Kick ${displayName}`,
          },
        });
        kickBtn.addEventListener('click', () => {
          this.props.onKickMember?.(slot.claimedByMemberId!);
        });
        hostActions.append(kickBtn);
      }
    }

    if (hostActions.children.length > 0) {
      controlsRow.append(hostActions);
    }

    if (controlsRow.children.length > 0) {
      li.append(controlsRow);
    }

    return li;
  }

  private renderSlotCard(
    slot: RoomSlot,
    targetFrame: number,
    teamColor: string,
    membersById: Map<string, RoomMember>,
    currentMemberId: string | null,
    isHost: boolean,
    canEdit: boolean,
    activeMatch: boolean,
    matchStatus: MatchStatus,
    connectedPlayerNums: readonly number[] | undefined,
    playerStates: Record<number, PlayerLoadState> | undefined,
  ): HTMLLIElement {
    const activity = describePlayerActivity(slot, targetFrame);
    const actions = getSlotActionModel(
      slot,
      currentMemberId,
      canEdit,
      activeMatch,
    );
    const inGameBadge = getInGameSlotStatus(
      slot,
      matchStatus,
      connectedPlayerNums,
      playerStates,
    );
    const member = slot.claimedByMemberId
      ? membersById.get(slot.claimedByMemberId) ?? null
      : null;

    const cardClasses = ['slot-card'];
    if (actions.isClaimedBySelf) cardClasses.push('is-mine');
    else if (slot.mode === 'human') cardClasses.push('is-claimed');
    else if (slot.mode === 'ai') cardClasses.push('is-ai');
    if (slot.originalStatus === 'resigned') cardClasses.push('is-resigned');

    const li = el('li', { className: cardClasses.join(' ') });

    const swatch = el('span', {
      className: 'team-swatch',
      attrs: { 'aria-hidden': 'true' },
    });
    swatch.style.backgroundColor = teamColor;

    const identity = el('div', { className: 'slot-identity' },
      el('div', { className: 'slot-name-row' },
        swatch,
        el('span', { className: 'slot-original-name', text: slot.originalName }),
        member?.isHost
          ? el('span', { className: 'role-tag', text: 'HOST' })
          : null,
        !member?.isHost && member?.isEditor
          ? el('span', { className: 'role-tag is-editor', text: 'EDITOR' })
          : null,
        el('span', {
          className: 'slot-ids',
          text:
            slot.originalStatus === 'spectator'
              ? `P${slot.playerNum}`
              : `Team ${slot.teamId} · P${slot.playerNum}`,
        }),
      ),
      el('div', { className: 'slot-status-row' },
        el('span', {
          className: `activity-badge tone-${activity.tone}`,
          text: activity.badge,
        }),
        el('span', { className: 'activity-detail', text: activity.detail }),
      ),
    );

    const assignmentLabel = el('div', { className: 'slot-assignment' },
      el('span', {
        className: `assignment-pill mode-${slot.mode}`,
        text: actions.statusNote,
      }),
      inGameBadge
        ? el('span', {
            className: `ingame-badge tone-${inGameBadge.tone}`,
            text: inGameBadge.label,
          })
        : null,
    );

    const controls = el('div', { className: 'slot-controls' });

    if (actions.canClaim) {
      const claimBtn = el('button', {
        className: 'btn btn-primary btn-sm',
        text: 'Claim Slot',
        attrs: {
          type: 'button',
          'aria-label': `Claim slot ${slot.originalName} (Team ${slot.teamId})`,
        },
      });
      claimBtn.addEventListener('click', () => {
        this.props.onClaimSlot(slot.playerNum);
      });
      controls.append(claimBtn);
    } else if (actions.canUnclaim) {
      const unclaimBtn = el('button', {
        className: 'btn btn-secondary btn-sm',
        text: actions.isClaimedBySelf ? 'Unclaim' : 'Unclaim Player',
        attrs: {
          type: 'button',
          'aria-label': actions.isClaimedBySelf
            ? `Unclaim ${slot.originalName}`
            : `Remove ${slot.claimedByName ?? 'player'} from ${slot.originalName}`,
        },
      });
      unclaimBtn.addEventListener('click', () => {
        this.props.onUnclaimSlot(slot.playerNum);
      });
      controls.append(unclaimBtn);
    }

    if (
      isHost &&
      member &&
      !member.isHost &&
      member.memberId !== currentMemberId
    ) {
      controls.append(this.makeEditAccessButton(member));
      if (!activeMatch && this.props.onKickMember) {
        const kickBtn = el('button', {
          className: 'btn btn-ghost btn-xs slot-kick-btn',
          text: 'Kick',
          attrs: {
            type: 'button',
            'aria-label': `Kick ${member.displayName}`,
          },
        });
        kickBtn.addEventListener('click', () => {
          this.props.onKickMember?.(member.memberId);
        });
        controls.append(kickBtn);
      }
    }

    if (actions.canToggleAi) {
      const toggleGroup = el('div', {
        className: 'mode-toggle',
        attrs: {
          role: 'group',
          'aria-label': `Empty slot mode for ${slot.originalName}`,
        },
      });

      const aiBtn = el('button', {
        className: `mode-btn ${actions.aiToggleState === 'ai' ? 'is-selected' : ''}`,
        text: 'BARb AI',
        attrs: {
          type: 'button',
          'aria-pressed': String(actions.aiToggleState === 'ai'),
        },
      });
      aiBtn.addEventListener('click', () => {
        if (actions.aiToggleState !== 'ai') {
          this.props.onSetSlotMode(slot.playerNum, 'ai');
        }
      });

      const takeBtn = el('button', {
        className: `mode-btn ${actions.aiToggleState === 'take' ? 'is-selected' : ''}`,
        text: '/take',
        attrs: {
          type: 'button',
          'aria-pressed': String(actions.aiToggleState === 'take'),
        },
      });
      takeBtn.addEventListener('click', () => {
        if (actions.aiToggleState !== 'take') {
          this.props.onSetSlotMode(slot.playerNum, 'unclaimed');
        }
      });

      toggleGroup.append(aiBtn, takeBtn);
      controls.append(toggleGroup);
    }

    li.append(identity, assignmentLabel, controls);
    return li;
  }
}
