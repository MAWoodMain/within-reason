import type { MatchStatus, PlayerLoadState, RoomState } from '@bar-resume/shared';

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
} from '../rosterLogic.js';

export interface RosterBoardProps {
  onClaimSlot: (playerNum: number) => void;
  onJoinSpectator: () => void;
  onUnclaimSlot: (playerNum: number) => void;
  onSetSlotMode: (playerNum: number, mode: 'ai' | 'unclaimed') => void;
  onSetAllUnclaimedMode: (mode: 'ai' | 'unclaimed') => void;
}

export class RosterBoard {
  private readonly root: HTMLElement;
  private readonly props: RosterBoardProps;

  constructor(root: HTMLElement, props: RosterBoardProps) {
    this.root = root;
    this.props = props;
  }

  render(
    state: RoomState,
    currentMemberId: string | null,
    isHost: boolean,
  ): void {
    clearChildren(this.root);

    const activeMatch = isMatchStatusActive(state.matchStatus);
    const connectedPlayerNums = state.matchTelemetry?.connectedPlayerNums;
    const playerStates = state.matchTelemetry?.playerStates;
    const bulkModel = getBulkAiActionState(state.slots, isHost, activeMatch);
    const teamColors = buildTeamColorMap(state.replay.teams);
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
        const factionClass = allyTeamId === 0 ? 'faction-armada' : allyTeamId === 1 ? 'faction-cortex' : 'faction-other';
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
