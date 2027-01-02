import {
  buildSyntheticStartBoxes,
  findBestStartboxSetIndex,
  MOBA_MAX_PLAYERS_PER_SIDE,
  startboxesSetToAllyTeams,
} from '../../../customLobbyLogic.js';
import { el } from '../../../dom.js';
import { type CustomRosterView } from './rosterView.js';

export function rosterHeader(view: CustomRosterView): HTMLElement {
  const {
    props, custom, isRtd, isSiege, isLastToll, isGlasswake, isScav, isTd, isTdVersus,
    isMoba, isFfa, canEdit, activeMatch, getMapCatalog, popovers,
  } = view;
  const toolbar = el('div', { className: 'custom-roster-toolbar' });

  function balanceButton(): HTMLButtonElement {
    const button = el('button', {
      className: 'btn btn-secondary btn-sm',
      text: 'Balance Teams',
      attrs: {
        type: 'button',
        ...(activeMatch ? { disabled: '' } : {}),
      },
    });
    button.addEventListener('click', () => props.onBalanceTeams?.());
    return button;
  }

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
      toolbar.append(balanceButton());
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
        popovers.reset();
        props.onSetFfa?.(false);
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
        popovers.reset();
        props.onSetFfa?.(true);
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
        const mapEntry = getMapCatalog().find(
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
          props.onSetAllyTeamCount?.(nextCount, {
            startBoxes: teams.slice(0, nextCount).map((t) => t.startBox),
            startBoxPresetIndex: bestPresetIdx,
            startBoxesSetEncoded: mapEntry.teiserverStartboxesEncoded ?? null,
          });
        } else {
          props.onSetAllyTeamCount?.(nextCount, {
            startBoxes: buildSyntheticStartBoxes(
              nextCount >= 3 ? '4_corners' : 'e_vs_w',
              nextCount,
            ),
            startBoxPresetIndex: null,
            startBoxesSetEncoded: null,
          });
        }
      });

      toolbar.append(
        el(
          'label',
          { className: 'startpos-field' },
          el('span', { className: 'field-label-inline', text: 'Teams' }),
          teamCountSelect,
        ),
        balanceButton(),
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

  if (canEdit && !isFfa && (custom.gameMode ?? 'standard') === 'standard' && custom.allyTeams.length === 2) {
    const button = el('button', {
      className: 'btn btn-secondary btn-sm', text: 'Balance by skill',
      attrs: { type: 'button', title: 'Use recent Standard results and provisional BAR ratings. Unknown players start neutral.' },
    });
    button.disabled = activeMatch;
    button.addEventListener('click', () => props.onBalanceTeams?.(true));
    toolbar.append(button);
  }

  const header = el(
    'div',
    { className: 'roster-header' },
    el('h2', {
      className: 'panel-title',
      text: isLastToll ? 'Campaign roster' : isRtd ? 'Assault roster' : isSiege ? 'Defender roster' : isGlasswake ? 'Glasswake' : isScav
        ? 'Siege roster'
        : isTd
          ? isTdVersus
            ? 'Versus Defenders'
            : 'Defenders (Co-op • Shared Metal)'
          : isMoba
            ? "Summoner's Rift Teams"
            : isFfa
              ? 'Free-For-All Roster'
              : 'Teams & AI Roster',
      attrs: { id: 'roster-heading' },
    }),
    toolbar,
  );
  return header;
}
