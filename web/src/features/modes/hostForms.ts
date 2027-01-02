import {
  ARMS_RACE_MAX_PLAYERS,
  ARMS_RACE_MIN_PLAYERS,
  isHostableGameMode,
  normalizeSiegeOptions,
  RTD_MAP_NAME,
} from '@within-reason/shared';
import type { CreateCustomRoomParams } from '../../api.js';
import { renderSiegeOptions } from '../../components/SiegeOptions.js';
import { rtdDefaults, rtdObjective, rtdSettings } from '../../components/ReverseTdPanel.js';
import { el } from '../../dom.js';
import { lobbyCover } from '../../components/LobbyCover.js';
import { gameModeNames } from '../../gameModes.js';
import { GlasswakeHost } from './glasswakeHost.js';
import { LastTollHost } from './lastTollHost.js';
import { MobaHost } from './mobaHost.js';
import { ScavHost } from './scavHost.js';
import { TdHost } from './tdHost.js';

export type HostMode = keyof typeof HOST_HEADINGS;

export const HOST_HEADINGS = {
  custom: `Create ${gameModeNames.standard} Lobby`,
  armsrace: `Create ${gameModeNames.armsrace} Lobby`,
  moba: `Create ${gameModeNames.moba} Lobby`,
  td: `Create ${gameModeNames.td} Lobby`,
  rtd: `Create ${gameModeNames.rtd} Lobby`,
  siege: `Create ${gameModeNames.siege} Lobby`,
  glasswake: `Create ${gameModeNames.glasswake} Lobby`,
  scav: `Create ${gameModeNames.scav} Lobby`,
  lasttoll: `Create ${gameModeNames.lasttoll} Lobby`,
  resume: 'Create Resume Lobby',
};

const allTabs: Array<{ mode: Exclude<HostMode, 'resume'>; label: string; badge: string }> = [
  { mode: 'custom', label: gameModeNames.standard, badge: 'RTS' },
  { mode: 'armsrace', label: gameModeNames.armsrace, badge: 'PvP / Co-op' },
  { mode: 'moba', label: `${gameModeNames.moba} (Rift)`, badge: '5v5' },
  { mode: 'td', label: gameModeNames.td, badge: 'Co-op / VS' },
  { mode: 'rtd', label: gameModeNames.rtd, badge: 'Co-op / VS' },
  { mode: 'siege', label: gameModeNames.siege, badge: 'PvE' },
  { mode: 'glasswake', label: gameModeNames.glasswake, badge: 'PvE' },
  { mode: 'scav', label: gameModeNames.scav, badge: 'PvE' },
  { mode: 'lasttoll', label: gameModeNames.lasttoll, badge: 'Campaign' },
];

export const hostTabs = allTabs.filter(({ mode }) =>
  isHostableGameMode(mode === 'custom' ? 'standard' : mode),
);

export interface HostContext {
  submit: HTMLButtonElement;
  isBusy: () => boolean;
  refresh: (focusSelector: string) => void;
  dropHostAuth: (message: string) => void;
}

export interface HostForm {
  readonly button?: { label: string; pending: string; failure: string; className: string };
  append(container: HTMLElement, context: HostContext): void;
  params(): CreateCustomRoomParams | undefined;
}

// Keep selections across tab changes, scoped to one CreateRoomView.
export function createHostForms(progress?: Record<string, number>) {
  let siegeOptions = normalizeSiegeOptions({});
  const rtd = { ...rtdDefaults };
  return {
    custom: {
      params: () => ({}),
      append(form) {
        form.append(lobbyCover({
          art: 'standard',
          kicker: 'Real-time strategy',
          title: gameModeNames.standard,
          description: 'Choose a map, set up teams and fill open slots with bots. Build a base and lead your army into battle.',
        }));
      },
    },
    armsrace: {
      params: () => ({ gameMode: 'armsrace', title: gameModeNames.armsrace }),
      append(form) {
        form.append(lobbyCover({
          art: 'arms-race',
          kicker: `PvP or co-op · ${ARMS_RACE_MIN_PLAYERS}–${ARMS_RACE_MAX_PLAYERS} players`,
          title: gameModeNames.armsrace,
          description: 'Every five minutes, everyone unlocks new technology and picks a permanent bonus. Take out the enemy commanders before the superweapons arrive, or hold out for an all-out war.',
        }));
      },
    },
    siege: {
      params: () => ({ gameMode: 'siege', modOptions: siegeOptions }),
      append(form) {
        form.append(
          lobbyCover({
            art: 'hell-raptors',
            kicker: 'Survival  /  Solo or co-op',
            title: gameModeNames.siege,
            description: 'Fortify the west with 10,000 metal and 10,000 energy. Defeat every queen before the last commander falls. Change maps in the lobby.',
          }),
          renderSiegeOptions(siegeOptions, (options) => {
            siegeOptions = options;
          }),
        );
      },
    },
    rtd: {
      params: () => ({ gameMode: 'rtd', modOptions: { ...rtd } }),
      append(form) {
        const objective = el('p', {
          className: 'field-hint',
          attrs: { 'aria-live': 'polite' },
          text: rtdObjective(rtd),
        });
        form.append(
          lobbyCover({
            art: 'reverse-td-assault',
            kicker: RTD_MAP_NAME,
            title: 'You’re the wave',
            description: 'Buy attackers, pick formations and time your strikes. Destroy towers for credits and upgrade your army between rounds.',
          }),
          objective,
          rtdSettings(rtd, false, (key, value) => {
            rtd[key] = value;
            objective.textContent = rtdObjective(rtd);
          }),
        );
      },
    },
    moba: new MobaHost(),
    td: new TdHost(),
    glasswake: new GlasswakeHost(),
    scav: new ScavHost(),
    lasttoll: new LastTollHost(progress),
  } satisfies Record<Exclude<HostMode, 'resume'>, HostForm>;
}
