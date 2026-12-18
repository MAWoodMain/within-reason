import type { RoomState } from '@bar-resume/shared';

import { clearChildren, el } from '../dom.js';
import {
  buildTeamColorMap,
  describePlayerActivity,
  getSlotActionModel,
  groupSlotsByAllyTeam,
  isMatchStatusActive,
  type RoomSlot,
} from '../rosterLogic.js';

export interface RosterBoardProps {
  onClaimSlot: (playerNum: number) => void;
  onUnclaimSlot: (playerNum: number) => void;
  onSetSlotMode: (playerNum: number, mode: 'ai' | 'unclaimed') => void;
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
    const teamColors = buildTeamColorMap(state.replay.teams);
    const grouped = groupSlotsByAllyTeam(state.slots);

    const section = el('section', {
      className: 'panel roster-panel',
      attrs: { 'aria-labelledby': 'roster-heading' },
    });

    const header = el('div', { className: 'roster-header' },
      el('div', {},
        el('h2', {
          className: 'panel-title',
          text: 'Player & AI Slot Mapping',
          attrs: { id: 'roster-heading' },
        }),
        el('p', {
          className: 'panel-subtitle',
          text: isHost
            ? `Claim a slot to play, or assign unclaimed seats to BARb AI (sharded ≤ ${state.maxAIsPerWorker}/worker per AllyTeam) or leave as /take.`
            : 'Claim an open player or spectator slot to take over that seat when the match launches.',
        }),
      ),
    );

    section.append(header);

    const grid = el('div', { className: 'ally-grid' });
    const allyEntries = [...grouped.allyTeams.entries()];

    if (allyEntries.length === 0) {
      grid.append(
        el('p', {
          className: 'empty-note',
          text: 'No combat team slots found in this replay.',
        }),
      );
    } else {
      for (const [allyTeamId, slots] of allyEntries) {
        const col = el('div', {
          className: 'ally-column',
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
              text: `${claimedCount} Human · ${aiCount} AI · ${slots.length} Total`,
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
            ),
          );
        }
        col.append(list);
        grid.append(col);
      }
    }

    section.append(grid);

    if (grouped.spectators.length > 0) {
      const specSection = el('div', { className: 'spectators-block' },
        el('h3', {
          className: 'spectators-title',
          text: `Original Spectators (${grouped.spectators.length})`,
        }),
      );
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
          ),
        );
      }
      specSection.append(specList);
      section.append(specSection);
    }

    this.root.append(section);
  }

  private renderSlotCard(
    slot: RoomSlot,
    targetFrame: number,
    teamColor: string,
    currentMemberId: string | null,
    isHost: boolean,
    activeMatch: boolean,
  ): HTMLLIElement {
    const activity = describePlayerActivity(slot, targetFrame);
    const actions = getSlotActionModel(
      slot,
      currentMemberId,
      isHost,
      activeMatch,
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
