import type {
  AiKind,
  BarAiCatalogEntry,
  BarMapCatalogEntry,
  FactionChoice,
  MatchStatus,
  PlayerLoadState,
  RoomMember,
  RoomState,
  StartBoxRect,
} from '@bar-resume/shared';

import {
  ALLY_BOX_COLORS,
  buildSyntheticStartBoxes,
  findBestStartboxSetIndex,
  nextTeamColor,
  startboxesSetToAllyTeams,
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
  }) => void;
  onKickMember?: (memberId: string) => void;
}

interface QuickBotPreset {
  id: string;
  label: string;
  aiShortName: string;
  aiKind: AiKind;
  aiOptions?: Record<string, string>;
}

const DEFAULT_BOT_PRESETS: QuickBotPreset[] = [
  {
    id: 'BARb:hard',
    label: 'BARb (Hard)',
    aiShortName: 'BARb',
    aiKind: 'skirmish',
    aiOptions: { profile: 'hard' },
  },
  {
    id: 'BARb:medium',
    label: 'BARb (Medium)',
    aiShortName: 'BARb',
    aiKind: 'skirmish',
    aiOptions: { profile: 'medium' },
  },
  {
    id: 'BARb:easy',
    label: 'BARb (Easy)',
    aiShortName: 'BARb',
    aiKind: 'skirmish',
    aiOptions: { profile: 'easy' },
  },
  {
    id: 'BARb:hard_aggressive',
    label: 'BARb (Hard Aggressive)',
    aiShortName: 'BARb',
    aiKind: 'skirmish',
    aiOptions: { profile: 'hard_aggressive' },
  },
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
];

const FACTIONS: FactionChoice[] = ['Armada', 'Cortex', 'Legion', 'Random'];

export class RosterBoard {
  private readonly root: HTMLElement;
  private readonly props: RosterBoardProps;

  private luaAIs: BarAiCatalogEntry[] = [];
  private skirmishAIs: BarAiCatalogEntry[] = [];
  private mapCatalog: BarMapCatalogEntry[] = [];

  private latestArgs: {
    state: RoomState;
    currentMemberId: string | null;
    isHost: boolean;
  } | null = null;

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
      );
    }
  }

  setMapCatalog(maps: BarMapCatalogEntry[]): void {
    this.mapCatalog = maps;
  }

  private getBotPresets(): QuickBotPreset[] {
    const seen = new Set(DEFAULT_BOT_PRESETS.map((p) => p.id));
    const list = [...DEFAULT_BOT_PRESETS];

    for (const ai of this.skirmishAIs) {
      if (ai.profiles && ai.profiles.length > 0) {
        for (const prof of ai.profiles) {
          const id = `${ai.shortName}:${prof.key}`;
          if (!seen.has(id)) {
            seen.add(id);
            list.push({
              id,
              label: `${ai.name || ai.shortName} (${prof.name})`,
              aiShortName: ai.shortName,
              aiKind: ai.kind,
              aiOptions: { profile: prof.key },
            });
          }
        }
      } else if (!seen.has(ai.shortName)) {
        seen.add(ai.shortName);
        list.push({
          id: ai.shortName,
          label: ai.name || ai.shortName,
          aiShortName: ai.shortName,
          aiKind: ai.kind,
        });
      }
    }

    for (const ai of this.luaAIs) {
      if (!seen.has(ai.shortName)) {
        seen.add(ai.shortName);
        list.push({
          id: ai.shortName,
          label: ai.name || ai.shortName,
          aiShortName: ai.shortName,
          aiKind: ai.kind,
        });
      }
    }

    return list;
  }

  render(
    state: RoomState,
    currentMemberId: string | null,
    isHost: boolean,
  ): void {
    this.latestArgs = { state, currentMemberId, isHost };
    clearChildren(this.root);

    if (state.mode === 'custom' && state.customLobby) {
      this.renderCustomLobby(state, currentMemberId, isHost);
      return;
    }

    this.renderResumeLobby(state, currentMemberId, isHost);
  }

  private renderResumeLobby(
    state: RoomState,
    currentMemberId: string | null,
    isHost: boolean,
  ): void {
    const activeMatch = isMatchStatusActive(state.matchStatus);
    const connectedPlayerNums = state.matchTelemetry?.connectedPlayerNums;
    const playerStates = state.matchTelemetry?.playerStates;
    const bulkModel = getBulkAiActionState(state.slots, isHost, activeMatch);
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
              currentMemberId,
              isHost,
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
            currentMemberId,
            isHost,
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

    this.root.append(section);
  }

  private renderCustomLobby(
    state: RoomState,
    currentMemberId: string | null,
    isHost: boolean,
  ): void {
    const custom = state.customLobby!;
    const activeMatch = isMatchStatusActive(state.matchStatus);
    const locked = !isHost || activeMatch;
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
    const botPresets = this.getBotPresets();

    const section = el('section', {
      className: 'panel roster-panel custom-roster-panel',
      attrs: { 'aria-labelledby': 'roster-heading' },
    });

    // Header Toolbar
    const toolbar = el('div', { className: 'custom-roster-toolbar' });

    if (isHost) {
      const teamCountSelect = el('select', {
        className: 'input input-sm team-count-select',
        attrs: {
          'aria-label': 'Team Count',
          ...(activeMatch ? { disabled: '' } : {}),
        },
      });
      const counts = [2, 3, 4, 5, 6, 8];
      if (!counts.includes(custom.allyTeams.length)) {
        counts.push(custom.allyTeams.length);
        counts.sort((a, b) => a - b);
      }
      for (const c of counts) {
        const opt = el('option', {
          text: c === 2 ? '2 Teams' : c >= 6 ? `${c} Teams / FFA` : `${c} Teams`,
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
          const teams = startboxesSetToAllyTeams(mapEntry, bestPresetIdx, nextCount);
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
        el('label', { className: 'startpos-field' },
          el('span', { className: 'field-label-inline', text: 'Teams' }),
          teamCountSelect,
        ),
        balanceBtn,
      );
    }

    const header = el('div', { className: 'roster-header' },
      el('h2', {
        className: 'panel-title',
        text: 'Teams & AI Roster',
        attrs: { id: 'roster-heading' },
      }),
      toolbar,
    );
    section.append(header);

    const grid = el('div', { className: 'ally-grid' });

    for (const allyTeam of custom.allyTeams) {
      const allyId = allyTeam.allyTeamId;
      const slots = grouped.allyTeams.get(allyId) ?? [];
      const teamColor = ALLY_BOX_COLORS[allyId % ALLY_BOX_COLORS.length];
      const factionClass =
        allyId === 0
          ? 'faction-armada'
          : allyId === 1
            ? 'faction-cortex'
            : 'faction-other';

      const col = el('div', {
        className: `ally-column ${factionClass}`,
        attrs: { 'aria-labelledby': `ally-heading-${allyId}` },
      });
      col.style.borderTopWidth = '2px';
      col.style.borderTopColor = teamColor;

      const isMyTeam = mySlot !== null && mySlot.allyTeamId === allyId;
      const colActions = el('div', { className: 'ally-col-actions' });

      if (currentMemberId !== null && !isMyTeam) {
        const joinTeamBtn = el('button', {
          className: 'btn btn-primary btn-xs',
          text: 'Join Team',
          attrs: {
            type: 'button',
            ...(activeMatch ? { disabled: '' } : {}),
          },
        });
        joinTeamBtn.addEventListener('click', () => {
          this.props.onMoveToTeam?.(allyId);
        });
        colActions.append(joinTeamBtn);
      }

      if (isHost) {
        const botSelect = el('select', {
          className: 'input input-xs add-bot-select',
          attrs: {
            'aria-label': `Add bot to ${allyTeam.name || `Team ${allyId + 1}`}`,
            ...(activeMatch ? { disabled: '' } : {}),
          },
        });
        botSelect.append(
          el('option', { text: '+ Add Bot…', attrs: { value: '' } }),
        );
        for (const preset of botPresets) {
          botSelect.append(
            el('option', { text: preset.label, attrs: { value: preset.id } }),
          );
        }
        botSelect.addEventListener('change', () => {
          const chosen = botPresets.find((p) => p.id === botSelect.value);
          botSelect.value = '';
          if (!chosen) return;
          this.props.onAddAiSlot?.({
            allyTeamId: allyId,
            aiShortName: chosen.aiShortName,
            aiKind: chosen.aiKind,
            aiOptions: chosen.aiOptions,
          });
        });
        colActions.append(botSelect);
      }

      col.append(
        el('div', { className: 'ally-column-header custom-ally-header' },
          el('div', { className: 'ally-title-wrap' },
            el('h3', {
              className: 'ally-title',
              text: allyTeam.name || `Team ${allyId + 1}`,
              attrs: { id: `ally-heading-${allyId}` },
            }),
            el('span', {
              className: 'ally-summary',
              text: `${slots.length} slot${slots.length === 1 ? '' : 's'}`,
            }),
          ),
          colActions,
        ),
      );

      if (slots.length === 0) {
        col.append(
          el('p', {
            className: 'empty-note',
            text: 'Empty team — click Join Team or + Add Bot.',
          }),
        );
      } else {
        const list = el('ul', { className: 'slot-list' });
        for (const slot of slots) {
          list.append(
            this.renderCustomSlotCard(
              slot,
              custom.allyTeams.length,
              membersById,
              botPresets,
              currentMemberId,
              isHost,
              activeMatch,
              locked,
              state.matchStatus,
              connectedPlayerNums,
              playerStates,
            ),
          );
        }
        col.append(list);
      }

      grid.append(col);
    }

    section.append(grid);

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

        const card = el('li', {
          className: `slot-card ${isSelf ? 'is-mine' : ''}`,
        },
          el('div', { className: 'slot-name-row' },
            el('span', {
              className: 'slot-original-name',
              text: slot.claimedByName ?? member?.displayName ?? slot.originalName,
            }),
            member?.isHost
              ? el('span', { className: 'role-tag', text: 'HOST' })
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

        if (isHost && slot.claimedByMemberId && !isSelf && !activeMatch) {
          const kickBtn = el('button', {
            className: 'btn btn-ghost btn-xs',
            text: 'Kick',
            attrs: { type: 'button' },
          });
          kickBtn.addEventListener('click', () => {
            this.props.onKickMember?.(slot.claimedByMemberId!);
          });
          card.append(el('div', { className: 'slot-controls' }, kickBtn));
        }

        specList.append(card);
      }
      specSection.append(specList);
    } else {
      specSection.append(
        el('p', {
          className: 'spectators-empty',
          text: 'No spectators yet.',
        }),
      );
    }

    section.append(specSection);
    this.root.append(section);
  }

  private renderCustomSlotCard(
    slot: RoomSlot,
    allyTeamCount: number,
    membersById: Map<string, RoomMember>,
    botPresets: QuickBotPreset[],
    currentMemberId: string | null,
    isHost: boolean,
    activeMatch: boolean,
    hostLocked: boolean,
    matchStatus: MatchStatus,
    connectedPlayerNums: readonly number[] | undefined,
    playerStates: Record<number, PlayerLoadState> | undefined,
  ): HTMLLIElement {
    const isSelf =
      currentMemberId !== null && slot.claimedByMemberId === currentMemberId;
    const isBot = slot.mode === 'ai';
    const isHuman = slot.mode === 'human';
    const canEditAppearance = !activeMatch && (isHost || isSelf);
    const member = slot.claimedByMemberId
      ? membersById.get(slot.claimedByMemberId) ?? null
      : null;

    const liveBadge = getInGameSlotStatus(
      slot,
      matchStatus,
      connectedPlayerNums,
      playerStates,
    );

    const cardClasses = ['slot-card', 'custom-slot-card'];
    if (isSelf) cardClasses.push('is-mine');
    else if (isHuman) cardClasses.push('is-claimed');
    else if (isBot) cardClasses.push('is-ai');

    const li = el('li', { className: cardClasses.join(' ') });

    // Color swatch button
    const swatchColor = teamColorToCss(slot.rgbColor, slot.teamId);
    const swatchBtn = el('button', {
      className: 'team-swatch-btn',
      attrs: {
        type: 'button',
        title: canEditAppearance
          ? 'Click to cycle team color'
          : 'Team color',
        'aria-label': `Change color for ${slot.claimedByName ?? slot.originalName}`,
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

    const displayName = isBot
      ? slot.aiDisplayName ||
        `${slot.aiShortName ?? 'BARb'}${slot.aiOptions?.profile ? ` (${slot.aiOptions.profile})` : ''}`
      : slot.claimedByName ?? member?.displayName ?? slot.originalName;

    const nameRow = el('div', { className: 'slot-name-row' },
      swatchBtn,
      el('span', { className: 'slot-original-name', text: displayName }),
      isBot ? el('span', { className: 'role-tag role-tag-bot', text: 'AI' }) : null,
      member?.isHost ? el('span', { className: 'role-tag', text: 'HOST' }) : null,
      isSelf ? el('span', { className: 'role-tag is-you', text: 'YOU' }) : null,
      liveBadge
        ? el('span', {
            className: `ingame-badge tone-${liveBadge.tone}`,
            text: liveBadge.label,
          })
        : isHuman && member
          ? el('span', {
              className: `ready-badge ${member.ready ? 'is-ready' : ''}`,
              text: member.ready ? 'Ready ✓' : 'Not Ready',
            })
          : null,
    );

    // Settings row: Faction + Handicap + (Bot AI Selector)
    const settingsRow = el('div', { className: 'custom-slot-settings' });

    const factionSelect = el('select', {
      className: 'input input-xs slot-faction-select',
      attrs: {
        'aria-label': `Faction for ${displayName}`,
        ...(canEditAppearance ? {} : { disabled: '' }),
      },
    });
    for (const f of FACTIONS) {
      const opt = el('option', { text: f, attrs: { value: f } });
      if ((slot.faction ?? 'Random') === f) opt.selected = true;
      factionSelect.append(opt);
    }
    factionSelect.addEventListener('change', () => {
      this.props.onUpdateSlotSettings?.({
        playerNum: slot.playerNum,
        faction: factionSelect.value as FactionChoice,
      });
    });

    const handicapSelect = el('select', {
      className: 'input input-xs slot-handicap-select',
      attrs: {
        'aria-label': `Handicap bonus for ${displayName}`,
        title: 'Resource Bonus %',
        ...(hostLocked ? { disabled: '' } : {}),
      },
    });
    for (let h = 0; h <= 100; h += 5) {
      const opt = el('option', {
        text: h === 0 ? 'Bonus: 0%' : `+${h}%`,
        attrs: { value: String(h) },
      });
      if ((slot.handicap ?? 0) === h) opt.selected = true;
      handicapSelect.append(opt);
    }
    handicapSelect.addEventListener('change', () => {
      this.props.onUpdateSlotSettings?.({
        playerNum: slot.playerNum,
        handicap: Number(handicapSelect.value),
      });
    });

    settingsRow.append(factionSelect, handicapSelect);

    if (isBot && !hostLocked) {
      const aiSelect = el('select', {
        className: 'input input-xs slot-ai-select',
        attrs: { 'aria-label': `AI profile for ${displayName}` },
      });
      const currentAiKey = slot.aiOptions?.profile
        ? `${slot.aiShortName ?? 'BARb'}:${slot.aiOptions.profile}`
        : slot.aiShortName ?? 'BARb';

      let matchedCurrent = false;
      for (const preset of botPresets) {
        const opt = el('option', {
          text: preset.label,
          attrs: { value: preset.id },
        });
        if (preset.id === currentAiKey) {
          opt.selected = true;
          matchedCurrent = true;
        }
        aiSelect.append(opt);
      }
      if (!matchedCurrent && slot.aiShortName) {
        const customOpt = el('option', {
          text: slot.aiShortName,
          attrs: { value: currentAiKey },
        });
        customOpt.selected = true;
        aiSelect.append(customOpt);
      }
      aiSelect.addEventListener('change', () => {
        const chosen = botPresets.find((p) => p.id === aiSelect.value);
        if (!chosen) return;
        this.props.onUpdateSlotSettings?.({
          playerNum: slot.playerNum,
          aiShortName: chosen.aiShortName,
          aiKind: chosen.aiKind,
          aiOptions: chosen.aiOptions ?? {},
        });
      });
      settingsRow.append(aiSelect);
    }

    // Host management row (Move team / Remove bot / Kick human)
    const actionsRow = el('div', { className: 'custom-slot-actions' });

    if (isHost && !activeMatch) {
      const moveSelect = el('select', {
        className: 'input input-xs slot-move-select',
        attrs: { 'aria-label': `Move ${displayName} to team` },
      });
      for (let t = 0; t < allyTeamCount; t += 1) {
        const opt = el('option', {
          text: `Team ${t + 1}`,
          attrs: { value: String(t) },
        });
        if (slot.allyTeamId === t) opt.selected = true;
        moveSelect.append(opt);
      }
      moveSelect.addEventListener('change', () => {
        const nextTeam = Number(moveSelect.value);
        if (Number.isFinite(nextTeam)) {
          this.props.onMoveToTeam?.(nextTeam, slot.playerNum);
        }
      });
      actionsRow.append(moveSelect);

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
        actionsRow.append(removeBtn);
      } else if (isHuman && slot.claimedByMemberId && !isSelf) {
        const kickBtn = el('button', {
          className: 'btn btn-ghost btn-xs slot-remove-btn',
          text: 'Kick',
          attrs: {
            type: 'button',
            'aria-label': `Kick ${displayName}`,
          },
        });
        kickBtn.addEventListener('click', () => {
          this.props.onKickMember?.(slot.claimedByMemberId!);
        });
        actionsRow.append(kickBtn);
      }
    }

    li.append(nameRow, settingsRow);
    if (actionsRow.children.length > 0) {
      li.append(actionsRow);
    }
    return li;
  }

  private renderSlotCard(
    slot: RoomSlot,
    targetFrame: number,
    teamColor: string,
    currentMemberId: string | null,
    isHost: boolean,
    activeMatch: boolean,
    matchStatus: MatchStatus,
    connectedPlayerNums: readonly number[] | undefined,
    playerStates: Record<number, PlayerLoadState> | undefined,
  ): HTMLLIElement {
    const activity = describePlayerActivity(slot, targetFrame);
    const actions = getSlotActionModel(
      slot,
      currentMemberId,
      isHost,
      activeMatch,
    );
    const inGameBadge = getInGameSlotStatus(
      slot,
      matchStatus,
      connectedPlayerNums,
      playerStates,
    );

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
        text: actions.isClaimedBySelf ? 'Unclaim' : 'Kick / Unclaim',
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
