import {
  armsRaceRoster,
  GLASSWAKE_MAX_PLAYERS,
  LAST_TOLL_MAX_PLAYERS,
  RTD_MAX_PLAYERS,
  TD_VERSUS_MAX_PLAYERS,
} from '@within-reason/shared';
import { ALLY_BOX_COLORS, MOBA_MAX_PLAYERS_PER_SIDE } from '../../../customLobbyLogic.js';
import { el } from '../../../dom.js';
import { type CustomRosterView } from './rosterView.js';
import { renderUnseatedMembersBlock, renderSpectators } from './members.js';
import { renderCustomSlotCard } from './customSlot.js';
import { rosterHeader } from './rosterHeader.js';

export function renderCustomLobby(view: CustomRosterView): HTMLElement {
  const {
    state, currentMemberId, props, custom, isMoba, isTd, isSiege, isGlasswake, isScav,
    isLastToll, isRtd, lock, singleRoster, isTdVersus, isFfa, activeMatch,
    canEdit, mySlot, grouped, popovers, drag, allowsAi,
  } = view;
  const remaining = custom.gameMode === 'armsrace' ? armsRaceRoster(state.slots).remaining : undefined;
  const cannotJoin = remaining === 0 && mySlot?.mode !== 'human';
  popovers.reconcile(view);
  const section = el('section', {
    className: 'panel roster-panel custom-roster-panel',
    attrs: { 'aria-labelledby': 'roster-heading' },
  });

  section.append(rosterHeader(view));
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
        className: 'btn btn-secondary btn-xs',
        text: cannotJoin ? 'Full' : 'Join FFA',
        attrs: {
          type: 'button',
          ...(activeMatch || cannotJoin ? { disabled: '' } : {}),
        },
      });
      joinFfaBtn.addEventListener('click', () => {
        if (!activeMatch && !cannotJoin) props.onMoveToTeam?.(0);
      });
      ffaActions.append(joinFfaBtn);
    }

    if (canEdit && allowsAi) {
      const targetAllyId = custom.allyTeams[0]?.allyTeamId ?? 0;
      ffaActions.append(
        popovers.renderAddBotControl('ffa', targetAllyId, 'FFA', activeMatch, remaining, custom.gameMode),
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
        list.append(renderCustomSlotCard(view, slot, custom.allyTeams.length));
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
        : remaining;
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
            (drag.playerNum === null &&
              !e.dataTransfer?.types.includes('text/plain'))
          ) {
            return;
          }
          e.preventDefault();
          if (e.dataTransfer) {
            e.dataTransfer.dropEffect = 'move';
          }
          if (drag.fromAllyTeamId !== allyId) {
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
              : drag.playerNum;
          const sourceAllyId = drag.fromAllyTeamId;
          drag.playerNum = null;
          drag.fromAllyTeamId = null;

          if (parsed === null || parsed === undefined || Number.isNaN(parsed)) {
            return;
          }
          const draggedSlot = state.slots.find((s) => s.playerNum === parsed);
          const currentAllyId = draggedSlot?.allyTeamId ?? sourceAllyId;
          if (currentAllyId !== allyId) {
            props.onMoveToTeam?.(allyId, parsed);
          }
        });
      }

      const isMyTeam = mySlot !== null && mySlot.allyTeamId === allyId;
      const colActions = el('div', { className: 'ally-col-actions' });

      if (currentMemberId !== null && !isMyTeam) {
        const joinTeamBtn = el('button', {
          className: 'btn btn-secondary btn-xs',
          text: lock ? 'Mission locked' : isSideFull || cannotJoin ? 'Full' : isLastToll ? 'Join the Order' : isRtd ? 'Join Assault' : isTdVersus ? 'Join a Lane' : singleRoster ? 'Join Defenders' : 'Join Team',
          attrs: {
            type: 'button',
            ...(activeMatch || isSideFull || cannotJoin || lock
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
          if (!activeMatch && !isSideFull && !cannotJoin && !lock) {
            props.onMoveToTeam?.(allyId);
          }
        });
        colActions.append(joinTeamBtn);
      }

      if (canEdit && allowsAi) {
        colActions.append(
          popovers.renderAddBotControl(
            `team:${allyId}`,
            allyId,
            teamLabel,
            activeMatch,
            remainingSlots,
            custom.gameMode,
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
            list.append(renderCustomSlotCard(view, slot, teamsToRender.length, sideCounts));
        }
        col.append(list);
      }

      grid.append(col);
    }

    section.append(grid);
  }

  section.append(renderSpectators(view));
  const unseated = renderUnseatedMembersBlock(view);
  if (unseated) section.append(unseated);
  return section;
}
