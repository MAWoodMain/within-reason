import { type FactionChoice, type MobaLaneRole, type TierStartBranch } from '@within-reason/shared';
import {
  isSeaBranchAllowed,
  MOBA_LANES,
  MOBA_MAX_PLAYERS_PER_SIDE,
  nextTeamColor,
  TIER_START_BRANCHES,
} from '../../../customLobbyLogic.js';
import { el } from '../../../dom.js';
import { getInGameSlotStatus, type RoomSlot, teamColorToCss } from '../../../rosterLogic.js';
import { type CustomRosterView } from './rosterView.js';
import { BARB_DIFFICULTIES, formatBotDisplayName } from './botOptions.js';
import { makeEditAccessButton } from './members.js';

export function renderCustomSlotCard(
  view: CustomRosterView,
  slot: RoomSlot,
  allyTeamCount: number,
  sideCounts?: Map<number, number>,
): HTMLLIElement {
  const {
    state: { matchStatus }, isFfa, isMoba, membersById, currentMemberId, isHost, canEdit,
    activeMatch, locked: editLocked, connectedPlayerNums, playerStates, tierStartTier,
    hideBonus, factions, isRtd, drag, root, props, popovers,
  } = view;
  const isSelf =
    currentMemberId !== null && slot.claimedByMemberId === currentMemberId;
  const isBot = slot.mode === 'ai';
  const isHuman = slot.mode === 'human';
  const canEditAppearance = !activeMatch && !isRtd && (canEdit || isSelf);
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
  const isBonusOpen = popovers.isBonusOpen(slot.playerNum) && !editLocked;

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
      drag.playerNum = slot.playerNum;
      drag.fromAllyTeamId = slot.allyTeamId;
      if (e.dataTransfer) {
        e.dataTransfer.setData('text/plain', String(slot.playerNum));
        e.dataTransfer.effectAllowed = 'move';
      }
      li.classList.add('is-dragging');
    });

    li.addEventListener('dragend', () => {
      drag.playerNum = null;
      drag.fromAllyTeamId = null;
      li.classList.remove('is-dragging');
      for (const col of root.querySelectorAll('.ally-column.is-drop-target')) {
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
    props.onUpdateSlotSettings?.({
      playerNum: slot.playerNum,
      rgbColor: nextRgb,
    });
  });

  const bonusControl = hideBonus
    ? null
    : popovers.renderBonusControl(slot, displayName, canEdit, editLocked);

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
        props.onUpdateSlotSettings?.({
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
        props.onUpdateSlotSettings?.({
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
        props.onUpdateSlotSettings?.({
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
        props.onUpdateSlotSettings?.({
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
          props.onMoveToTeam?.(currentAlly - 1, slot.playerNum);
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
          props.onMoveToTeam?.(currentAlly + 1, slot.playerNum);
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
        props.onRemoveSlot?.(slot.playerNum);
      });
      hostActions.append(removeBtn);
    }
  }

  if (isHost && isHuman && slot.claimedByMemberId && !isSelf && !member?.isHost) {
    if (member) {
      hostActions.append(makeEditAccessButton(props, member));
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
        props.onKickMember?.(slot.claimedByMemberId!);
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
