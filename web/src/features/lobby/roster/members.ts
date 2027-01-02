import { type RoomMember } from '@within-reason/shared';
import { el } from '../../../dom.js';
import { getInGameSlotStatus } from '../../../rosterLogic.js';
import { type RosterBoardProps, type RosterView } from './rosterView.js';

export function makeEditAccessButton(props: RosterBoardProps, member: RoomMember): HTMLButtonElement {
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
      props.onRevokeEditAccess?.(member.memberId);
    } else {
      props.onGrantEditAccess?.(member.memberId);
    }
  });
  return btn;
}

export function renderUnseatedMembersBlock(view: RosterView): HTMLElement | null {
  const { state, currentMemberId, isHost, activeMatch, props } = view;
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
      controls.append(makeEditAccessButton(props, member));
      if (!activeMatch && props.onKickMember) {
        if (view.popovers) {
          controls.append(
            view.popovers.renderKickControl(member.memberId, member.displayName),
          );
        } else {
          const kickBtn = el('button', {
            className: 'btn btn-ghost btn-xs slot-kick-btn',
            text: 'Kick',
            attrs: {
              type: 'button',
              'aria-label': `Kick ${member.displayName}`,
            },
          });
          kickBtn.addEventListener('click', () => {
            props.onKickMember?.(member.memberId);
          });
          controls.append(kickBtn);
        }
      }
      card.append(controls);
    }

    list.append(card);
  }

  block.append(list);
  return block;
}

export function renderSpectators(view: RosterView): HTMLElement {
  const {
    state, currentMemberId, grouped, isHost, activeMatch, props,
    membersById, connectedPlayerNums, playerStates,
  } = view;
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
        props.onJoinSpectator();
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
          specControls.append(makeEditAccessButton(props, member));
        }
        if (!activeMatch) {
          const kickDisplayName =
            slot.claimedByName ?? member?.displayName ?? slot.originalName;
          if (view.popovers) {
            specControls.append(
              view.popovers.renderKickControl(
                slot.claimedByMemberId,
                kickDisplayName,
              ),
            );
          } else {
            const kickBtn = el('button', {
              className: 'btn btn-ghost btn-xs slot-kick-btn',
              text: 'Kick',
              attrs: {
                type: 'button',
                'aria-label': `Kick ${kickDisplayName}`,
              },
            });
            kickBtn.addEventListener('click', () => {
              props.onKickMember?.(slot.claimedByMemberId!);
            });
            specControls.append(kickBtn);
          }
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

  return specSection;
}
