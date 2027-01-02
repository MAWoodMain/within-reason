import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  normalizeSiegeOptions,
  SIEGE_LIMITS,
  SIEGE_PRESETS,
  SIEGE_WAVES,
  type RoomState,
} from '@within-reason/shared';

import { MapAndBoxesPanel } from '../src/components/MapAndBoxesPanel.js';
import { ModOptionsPanel } from '../src/components/ModOptionsPanel.js';
import { RosterBoard } from '../src/components/RosterBoard.js';
import { renderSiegeOptions } from '../src/components/SiegeOptions.js';
import { getMatchStartReadiness } from '../src/rosterLogic.js';
import { collectAllText, createFakeDom, findNodes } from './fakeDom.js';

const originalDocument = globalThis.document;
const originalWindow = globalThis.window;

afterEach(() => {
  globalThis.document = originalDocument;
  globalThis.window = originalWindow;
  vi.unstubAllGlobals();
});

function siegeRoom(options: Record<string, string> = {}): RoomState {
  return {
    roomId: 'siege-room',
    title: 'Hell Raptors',
    mode: 'custom',
    createdAt: '2026-12-20T00:00:00.000Z',
    hasPasscode: false,
    replay: null,
    targetFrame: 0,
    maxAIsPerWorker: 24,
    matchStatus: 'IDLE',
    customLobby: {
      title: 'Hell Raptors',
      engineVersion: '2026',
      gameType: 'Beyond All Reason',
      gameMode: 'siege',
      mapName: 'Isthmus',
      startPosType: 2,
      isFfa: false,
      allyTeams: [{
        allyTeamId: 0,
        name: 'Defenders',
        startBox: { left: 0, top: 0, right: 0.25, bottom: 1 },
      }],
      startBoxPresetIndex: null,
      modOptions: normalizeSiegeOptions(options),
      mapOptions: {},
    },
    members: [
      { memberId: 'host', displayName: 'Host', isHost: true, isEditor: false, ready: true, connected: true, claimedPlayerNum: 0 },
      { memberId: 'watch', displayName: 'Watcher', isHost: false, isEditor: false, ready: false, connected: true, claimedPlayerNum: 1 },
    ],
    slots: [
      {
        playerNum: 0, originalName: 'Host', teamId: 0, allyTeamId: 0, originalStatus: 'active',
        lastCommandFrame: null, mode: 'human', claimedByMemberId: 'host', claimedByName: 'Host',
      },
      {
        playerNum: 1, originalName: 'Watcher', teamId: 1, allyTeamId: null, originalStatus: 'spectator',
        lastCommandFrame: null, mode: 'spectator', claimedByMemberId: 'watch', claimedByName: 'Watcher',
      },
    ],
  };
}

function control(root: HTMLElement, key: string) {
  return findNodes(root, (n) => n.attrs['data-siege-option'] === key)[0];
}

describe('Hell Raptors settings', () => {
  it('applies each full preset and resets custom values to the selected preset', () => {
    createFakeDom();
    const onChange = vi.fn();
    const form = renderSiegeOptions({ siege_queens: '7', siege_income: '4' }, onChange);
    for (const preset of SIEGE_PRESETS) {
      const button = findNodes(form, (n) => n.attrs['data-siege-preset'] === preset.id)[0];
      expect(button.attrs.type).toBe('button');
      button.click();
      expect(onChange).toHaveBeenLastCalledWith(preset.options);
      const queens = control(form, 'siege_queens');
      queens.value = '7';
      queens.dispatch('change');
      expect(onChange).toHaveBeenLastCalledWith({ ...preset.options, siege_queens: '7' });
      findNodes(form, (n) => n.classList.contains('siege-reset'))[0].click();
      expect(onChange).toHaveBeenLastCalledWith(preset.options);
    }
  });

  it('honors numeric limits and keeps unrelated settings when editing successive fields', () => {
    createFakeDom();
    const onChange = vi.fn();
    const form = renderSiegeOptions({ siege_waves: 'air' }, onChange);
    for (const [key, limits] of Object.entries(SIEGE_LIMITS)) {
      const { attrs } = control(form, key);
      expect(attrs).toMatchObject({
        min: String(limits.min), max: String(limits.max), step: String(limits.step),
      });
    }
    const queens = control(form, 'siege_queens');
    expect(queens.value).toBe('12');
    queens.value = '37';
    queens.dispatch('change');
    const economy = control(form, 'siege_economy');
    economy.value = 'evolving';
    economy.dispatch('change');
    const nukes = control(form, 'siege_nukes');
    nukes.checked = true;
    nukes.dispatch('change');
    const support = control(form, 'siege_support');
    support.checked = false;
    support.dispatch('change');
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({
      siege_queens: '37', siege_waves: 'air', siege_economy: 'evolving',
      siege_nukes: '1', siege_support: '0',
    }));
  });

  it('offers conversion only with either income setting and shows the restriction in the summary', () => {
    createFakeDom();
    const onChange = vi.fn();
    const form = renderSiegeOptions({}, onChange);
    expect(collectAllText(form)).toContain('T3 and T4 economy buildings');
    const conversion = control(form, 'siege_conversion_only');
    expect(conversion.checked).toBe(false);
    conversion.checked = true;
    conversion.dispatch('change');
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({
      siege_economy: 'classic', siege_conversion_only: '1',
    }));
    const economy = control(form, 'siege_economy');
    economy.value = 'evolving';
    economy.dispatch('change');
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({
      siege_economy: 'evolving', siege_conversion_only: '1',
    }));
    const summary = findNodes(form, (n) => n.tagName === 'SUMMARY')[0];
    expect(collectAllText(summary)).toContain('No extractors');
    findNodes(form, (n) => n.classList.contains('siege-reset'))[0].click();
    expect(conversion.checked).toBe(false);
    expect(collectAllText(summary)).not.toContain('No extractors');
  });

  it('allows disabling the last bonus wave and enabling a different one', () => {
    createFakeDom();
    const onChange = vi.fn();
    const form = renderSiegeOptions({ siege_waves: 'air' }, onChange);
    const wave = (id: string) => findNodes(form, (n) => n.attrs['data-siege-wave'] === id)[0];
    for (const { id } of SIEGE_WAVES) expect(wave(id).checked).toBe(id === 'air');
    wave('air').checked = false;
    wave('air').dispatch('change');
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ siege_waves: 'none' }));
    wave('bombers').checked = true;
    wave('bombers').dispatch('change');
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ siege_waves: 'bombers' }));
  });
});

describe('Hell Raptors lobby', () => {
  it('lets editors change siege rules and locks the panel for viewers and live matches', () => {
    const { root } = createFakeDom();
    const onSetModOptions = vi.fn();
    const panel = new ModOptionsPanel(root, { onSetModOptions, onUpdateCustomConfig: vi.fn() });
    const room = siegeRoom({ siege_queens: '9' });
    panel.render(room, true, false);
    expect(collectAllText(root)).toContain('Hell Raptors');
    for (const name of ['tier-start-bar', 'cu-manage-btn', 'modoptions-tabs']) {
      expect(root.querySelector('.' + name)).toBeNull();
    }
    findNodes(root, (n) => n.attrs['data-siege-preset'] === 'hard')[0].click();
    expect(onSetModOptions).toHaveBeenCalledWith({
      updates: normalizeSiegeOptions({ siege_preset: 'hard' }),
    });
    const queens = control(root, 'siege_queens');
    panel.render(siegeRoom({ siege_preset: 'hard' }), true, false);
    expect(control(root, 'siege_queens')).toBe(queens);
    queens.value = '14';
    queens.dispatch('change');
    expect(onSetModOptions).toHaveBeenLastCalledWith({ updates: { siege_queens: '14' } });
    panel.render(siegeRoom({ siege_queens: '14' }), true, false);
    expect(control(root, 'siege_queens').value).toBe('14');
    for (const canEdit of [false, true]) {
      panel.render(canEdit ? { ...room, matchStatus: 'LIVE' } : room, canEdit, canEdit);
      expect(control(root, 'siege_queens').value).toBe('9');
      expect(root.querySelector('.siege-reset')).toBeNull();
      expect(collectAllText(root)).toContain('Read only');
      const presets = findNodes(root, (n) => !!n.attrs['data-siege-preset']);
      expect(presets).toHaveLength(SIEGE_PRESETS.length);
      for (const preset of presets) expect(preset.attrs.disabled).toBeDefined();
      for (const input of findNodes(root, (n) => ['INPUT', 'SELECT'].includes(n.tagName))) {
        expect(input.attrs.disabled).toBeDefined();
      }
      expect(findNodes(root, (n) => n.tagName === 'H3' && n.classList.contains('siege-title')).length).toBeGreaterThanOrEqual(3);
      expect(control(root, 'siege_economy').attrs['aria-describedby']).toBe('siege-economy-help');
    }
    panel.destroy();
  });

  it('keeps one human team and lets a spectator join it', () => {
    const { root } = createFakeDom();
    const onMoveToTeam = vi.fn();
    const board = new RosterBoard(root, {
      onClaimSlot: vi.fn(), onJoinSpectator: vi.fn(), onUnclaimSlot: vi.fn(),
      onSetSlotMode: vi.fn(), onSetAllUnclaimedMode: vi.fn(), onMoveToTeam,
      onSetAllyTeamCount: vi.fn(), onSetFfa: vi.fn(), onBalanceTeams: vi.fn(),
      onAddAiSlot: vi.fn(), onUpdateSlotSettings: vi.fn(),
    });
    const room = siegeRoom();
    board.render(room, 'host', true);
    expect(findNodes(root, (n) => n.classList.contains('ally-column'))).toHaveLength(1);
    expect(collectAllText(root)).not.toMatch(/FFA|Balance Teams|Add Bot/);
    for (const name of ['team-count-select', 'add-bot-trigger', 'bonus-popover-wrap', 'moba-lane-select']) {
      expect(root.querySelector('.' + name)).toBeNull();
    }
    board.render(room, 'watch', false);
    findNodes(root, (n) => n.tagName === 'BUTTON' && collectAllText(n).includes('Join Defenders'))[0].click();
    expect(onMoveToTeam.mock.calls[0][0]).toBe(0);
  });

  it('can start with a single ready defender, but spectators alone cannot start', () => {
    const room = siegeRoom();
    const readiness = () => getMatchStartReadiness(room, 'host', true);
    expect(readiness()).toMatchObject({ canStart: true, readyPlayerCount: 1, aiSlotCount: 0 });
    room.members[0].ready = false;
    expect(readiness().canStart).toBe(false);
    room.slots[0].mode = 'spectator';
    expect(readiness()).toMatchObject({ canStart: false, hasParticipants: false });
  });

  it('waits for a ready defender to reconnect but allows an offline spectator', () => {
    const room = siegeRoom();
    room.members[1].connected = false;
    expect(getMatchStartReadiness(room, 'host', true).canStart).toBe(true);
    room.slots[1] = { ...room.slots[1], mode: 'human', originalStatus: 'active', allyTeamId: 0 };
    room.members[1].ready = true;
    expect(getMatchStartReadiness(room, 'host', true)).toMatchObject({
      canStart: false, allPlayersReady: false,
      startDisabledReason: 'All Hell Raptors defenders must be connected to start',
    });
    room.members[1].connected = true;
    expect(getMatchStartReadiness(room, 'host', true).canStart).toBe(true);
  });

  it('changes maps without importing start boxes or enabling standard setup tools', () => {
    const { root, body } = createFakeDom();
    vi.stubGlobal('Image', class {});
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    window.requestAnimationFrame = () => 0;
    document.getElementById = () => null;
    const onUpdateCustomConfig = vi.fn();
    const panel = new MapAndBoxesPanel(root, { onUpdateCustomConfig });
    panel.setMapCatalog([{
      springName: 'Valley v2', displayName: 'Valley', fileName: 'valley.sd7',
      author: '', description: '', certified: false, width: 16, height: 16,
      playerCountMin: 2, playerCountMax: 16, mapLists: [], previewUrl: null,
      startboxesSets: [], teiserverStartboxesEncoded: 'official-layout',
    }]);
    const room = siegeRoom();
    panel.render(room, 'tok', true);
    expect(collectAllText(root)).toContain('Defenders · West');
    expect(collectAllText(root)).toContain('Raptors · East');
    for (const name of ['startpos-select', 'map-wl-btn', 'is-editable']) {
      expect(root.querySelector('.' + name)).toBeNull();
    }
    const browse = () => findNodes(root, (n) => n.textContent === 'Browse Maps')[0];
    browse().click();
    findNodes(body, (n) => n.classList.contains('map-card'))[0].click();
    expect(onUpdateCustomConfig).toHaveBeenCalledWith({ mapName: 'Valley v2', mapFileName: 'valley.sd7' });
    browse().click();
    const custom = findNodes(body, (n) => n.attrs['aria-label'] === 'Custom map name')[0];
    custom.value = 'Other Coast';
    custom.dispatch('input');
    findNodes(body, (n) => n.tagName === 'FORM')[0].dispatch('submit');
    expect(onUpdateCustomConfig).toHaveBeenLastCalledWith({ mapName: 'Other Coast', mapFileName: undefined });
    browse().click();
    panel.render({ ...room, matchStatus: 'LIVE' }, 'tok', true);
    expect(browse().attrs.disabled).toBeDefined();
    expect(body.querySelector('.map-picker-modal')).toBeNull();
    panel.render(room, 'tok', false);
    expect(browse()).toBeUndefined();
    panel.destroy();
  });
});
