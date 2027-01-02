import { createFakeDom, findNodes, collectAllText } from './fakeDom.js';
import { describe, expect, it, vi } from 'vitest';
import { type LobbyPreset } from '@within-reason/shared';
import {
  createCustomRoom,
  deletePreset,
  fetchMapCatalog,
  fetchModOptionsCatalog,
  fetchMutatorCatalog,
  fetchPresets,
  getCatalogMinimapUrl,
  importChobbyPresets,
  savePreset,
} from '../src/api.js';
import { CreateRoomView } from '../src/components/CreateRoom.js';
import { ModOptionsPanel } from '../src/components/ModOptionsPanel.js';
import { RosterBoard } from '../src/components/RosterBoard.js';
import { mockJsonFetch, makeCustomRoomState } from './fixtures/customLobby.js';

describe('custom lobby API client endpoints', () => {
  it('calls createCustomRoom, catalog, and presets endpoints with expected payloads', async () => {
    const createSpy = mockJsonFetch(201, {
      roomId: 'custom-1',
      hostToken: 'ht',
      memberId: 'm1',
      state: {},
    });
    await createCustomRoom({
      hostSecret: 'sec',
      passcode: 'bar123',
      hostName: 'HostOne',
      title: 'Thursday Night BAR',
      mapName: 'Supreme Isthmus v2.1',
      startPosType: 2,
    });
    expect(createSpy).toHaveBeenCalledWith('/api/rooms', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Host-Secret': 'sec',
      },
      body: JSON.stringify({
        mode: 'custom',
        passcode: 'bar123',
        hostName: 'HostOne',
        title: 'Thursday Night BAR',
        mapName: 'Supreme Isthmus v2.1',
        startPosType: 2,
      }),
    });

    const mapsSpy = mockJsonFetch(200, { maps: [], fetchedAt: 1, source: 'local' });
    await fetchMapCatalog();
    expect(mapsSpy).toHaveBeenCalledWith('/api/catalog/maps', {
      credentials: 'same-origin',
    });

    expect(getCatalogMinimapUrl('Supreme Isthmus v2.1', 'tok+1')).toBe(
      '/api/catalog/minimap?map=Supreme%20Isthmus%20v2.1&token=tok%2B1',
    );

    const modOptsSpy = mockJsonFetch(200, {
      gameType: 'Beyond All Reason',
      engineVersion: '2026',
      source: 'fallback',
      sections: [],
      options: [],
      luaAIs: [],
      skirmishAIs: [],
    });
    await fetchModOptionsCatalog('BAR test');
    expect(modOptsSpy).toHaveBeenCalledWith(
      '/api/catalog/modoptions?gameType=BAR%20test',
      { credentials: 'same-origin' },
    );

    const presetsSpy = mockJsonFetch(200, { presets: [] });
    expect(await fetchPresets()).toEqual([]);
    expect(presetsSpy).toHaveBeenCalledWith('/api/presets', {
      credentials: 'same-origin',
    });

    const saveSpy = mockJsonFetch(200, { preset: { id: 'p1', name: 'Test' } });
    await savePreset({ name: 'Test', modOptions: { startmetal: '1000' } });
    expect(saveSpy).toHaveBeenCalledWith('/api/presets', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test', modOptions: { startmetal: '1000' } }),
    });

    const delSpy = mockJsonFetch(200, { ok: true });
    await deletePreset('p1');
    expect(delSpy).toHaveBeenCalledWith('/api/presets/p1', {
      method: 'DELETE',
      credentials: 'same-origin',
    });

    const importSpy = mockJsonFetch(200, { imported: [], count: 0 });
    await importChobbyPresets({ Preset1: { startmetal: 500 } });
    expect(importSpy).toHaveBeenCalledWith('/api/presets/import-chobby', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawJson: { Preset1: { startmetal: 500 } } }),
    });

    const mutatorsPayload = {
      units: [
        {
          id: 'zzz_test_bot',
          name: 'Test Bot',
          kind: 'unit',
          description: 'Fast experimental bot',
          modes: ['standard'],
        },
      ],
      mutators: [],
    };
    const mutatorsSpy = mockJsonFetch(200, mutatorsPayload);
    expect(await fetchMutatorCatalog()).toEqual(mutatorsPayload);
    expect(mutatorsSpy).toHaveBeenCalledWith('/api/catalog/mutators', {
      credentials: 'same-origin',
    });
  });
});

describe('CreateRoomView Standard Lobby form', () => {
  it('labels tab as Standard, omits map selection controls, skips catalog fetch, and allows blank optional passcode', async () => {
    const { root } = createFakeDom();
    const fetchSpy = mockJsonFetch(201, {
      roomId: 'room-custom-1',
      hostToken: 'tok-host',
      memberId: 'mem-1',
      state: {
        roomId: 'room-custom-1',
        title: 'Thursday Night BAR',
        mode: 'custom',
        createdAt: '2026-01-01T00:00:00.000Z',
        hasPasscode: false,
        replay: null,
        targetFrame: 0,
        maxAIsPerWorker: 24,
        slots: [],
        members: [],
        matchStatus: 'IDLE',
        customLobby: {
          title: 'Thursday Night BAR',
          engineVersion: '2026',
          gameType: 'Beyond All Reason',
          mapName: 'Supreme Isthmus v2.1',
          startPosType: 2,
          allyTeams: [],
          startBoxPresetIndex: null,
          modOptions: {},
          mapOptions: {},
          mutators: [],
        },
      },
    });

    const entered: Array<{ roomId: string; mapName?: string }> = [];
    new CreateRoomView(root, {
      initialInviteRoomId: null,
      initialHostAuthenticated: true,
      playerName: 'Alex',
      onEnterRoom: (session, state) => {
        entered.push({
          roomId: session.roomId,
          mapName: state.customLobby?.mapName,
        });
      },
    });

    // No map catalog request on mount and no map selection controls rendered
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(
      findNodes(root, (n) => n.attrs.id === 'custom-map-name'),
    ).toHaveLength(0);
    expect(findNodes(root, (n) => n.tagName === 'SELECT')).toHaveLength(0);
    const text = collectAllText(root);
    expect(text).toContain('Standard');
    expect(text).not.toContain('Custom Game');
    expect(text).not.toContain('Starting Map');
    expect(text).not.toContain('Supreme Isthmus');

    // Fill title while leaving passcode blank (optional)
    const titleInput = findNodes(
      root,
      (n) => n.attrs.id === 'host-room-title',
    )[0];
    const passcodeInput = findNodes(
      root,
      (n) => n.attrs.id === 'host-passcode-input',
    )[0];
    expect(findNodes(root, (n) => n.attrs.name === 'hostName')).toHaveLength(0);
    const form = findNodes(root, (n) => n.tagName === 'FORM')[0];

    titleInput.value = 'Thursday Night BAR';
    titleInput.dispatch('input');
    passcodeInput.value = '';
    passcodeInput.dispatch('input');

    form.dispatch('submit');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('/api/rooms');
    const body = JSON.parse(String(init?.body));
    expect(body).toEqual({
      mode: 'custom',
      passcode: '',
      hostName: 'Alex',
      title: 'Thursday Night BAR',
    });
    expect(body).not.toHaveProperty('mapName');
    expect(entered).toEqual([
      { roomId: 'room-custom-1', mapName: 'Supreme Isthmus v2.1' },
    ]);
  });
});

describe('Presets and faction selection', () => {
  const preset: LobbyPreset = {
    id: 'p1', name: 'Match', updatedAt: '2026-12-19T00:00:00Z',
    modOptions: { startmetal: '1500' },
  };

  it('rejects an incompatible preset layout before sending any room edits', () => {
    const { root } = createFakeDom();
    const send = vi.fn();
    const panel = new ModOptionsPanel(root, {
      onSetModOptions: send, onApplyPreset: send, onUpdateCustomConfig: send,
    });
    const state = makeCustomRoomState();
    const box = { left: 0, top: 0, right: 1, bottom: 1 };
    state.customLobby!.allyTeams = [0, 1].map(allyTeamId => ({ allyTeamId, startBox: box }));
    panel.render(state, true);
    panel.setPresets([{ ...preset, startBoxes: Array(4).fill(box) }]);
    findNodes(root, n => n.textContent === 'Apply Preset')[0].click();
    expect(collectAllText(root)).toContain('4 start boxes');
    panel.setPresets([{ ...preset, bots: [{ allyTeamId: 2, aiKind: 'skirmish', aiShortName: 'BARb' }] }]);
    findNodes(root, n => n.textContent === 'Apply Preset')[0].click();
    expect(collectAllText(root)).toContain('team missing');
    expect(send).not.toHaveBeenCalled();
    panel.destroy();
  });

  it('only reports preset success after acknowledgement, and preserves new permissions', async () => {
    const { root } = createFakeDom();
    let resolve!: () => void;
    const pending = new Promise<void>(done => { resolve = done; });
    const apply = vi.fn().mockRejectedValueOnce(new Error('Room is locked')).mockReturnValue(pending);
    const panel = new ModOptionsPanel(root, { onSetModOptions: vi.fn(), onApplyPreset: apply });
    const state = makeCustomRoomState();
    panel.setPresets([{ ...preset, bots: [] }]);
    panel.render(state, true);
    findNodes(root, n => n.textContent === 'Apply Preset')[0].click();
    await Promise.resolve();
    expect(collectAllText(root)).toContain('Room is locked');
    expect(collectAllText(root)).not.toContain('Applied preset');
    findNodes(root, n => n.textContent === 'Apply Preset')[0].click();
    expect(apply).toHaveBeenCalledWith({ updates: preset.modOptions, presetName: preset.name });
    expect(collectAllText(root)).not.toContain('Applied preset');
    panel.render(state, false);
    resolve();
    await pending;
    expect(collectAllText(root)).toContain('Applied preset');
    expect(collectAllText(root)).not.toContain('Apply Preset');
    panel.destroy();
  });

  it('keeps the current role when saving a preset finishes after a live update', async () => {
    const { root } = createFakeDom();
    const panel = new ModOptionsPanel(root, { onSetModOptions: vi.fn() });
    const state = makeCustomRoomState();
    panel.render(state, true);
    mockJsonFetch(200, { preset });
    findNodes(root, n => n.textContent === 'Save Preset')[0].click();
    const form = findNodes(root, n => n.className.includes('preset-save-form'))[0];
    findNodes(form, n => n.tagName === 'INPUT')[0].value = preset.name;
    form.dispatch('submit');
    panel.render(state, false);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(collectAllText(root)).toContain('Saved preset');
    expect(collectAllText(root)).not.toContain('Save Preset');
    panel.destroy();
  });

  it('toggles extra factions independently of each other and shared units', () => {
    const { root, body } = createFakeDom();
    const update = vi.fn();
    const panel = new ModOptionsPanel(root, {
      onSetModOptions: () => {}, onUpdateCustomConfig: update,
    });
    panel.setCustomUnitsCatalog([
      { id: 'zzz_column_marshal', name: 'Dust Column faction', kind: 'unit', description: 'Faction' },
      { id: 'zzz_votive_commander', name: 'The Order of the Last Toll faction', kind: 'unit', description: 'Faction' },
      { id: 'zzz_pelagic_commander', name: 'The Pelagic Assembly faction', kind: 'unit', description: 'Faction' },
      { id: 'zzz_union_foreman', name: 'Union faction', kind: 'unit', description: 'Faction' },
      { id: 'zzz_dust_rebel', name: 'Rebel', kind: 'unit', description: 'Infantry' },
    ]);
    const state = makeCustomRoomState([], []);
    const button = (name: string) =>
      findNodes(root, n => n.tagName === 'BUTTON' && collectAllText(n) === name)[0];
    const both = ['zzz_column_marshal', 'zzz_votive_commander'];
    panel.render(state, true);
    button('Dust Column').click();
    expect(update).toHaveBeenLastCalledWith({ enabledCustomUnits: ['zzz_column_marshal'] });
    panel.render(makeCustomRoomState([], ['zzz_column_marshal']), true);
    button('The Order of the Last Toll').click();
    expect(update).toHaveBeenLastCalledWith({ enabledCustomUnits: both });
    panel.render(makeCustomRoomState([], both), true);
    expect(button('Dust Column').getAttribute('aria-pressed')).toBe('true');
    expect(button('The Order of the Last Toll').getAttribute('aria-pressed')).toBe('true');
    button('Dust Column').click();
    expect(update).toHaveBeenLastCalledWith({ enabledCustomUnits: ['zzz_votive_commander'] });
    panel.render(makeCustomRoomState([], ['zzz_votive_commander']), true);
    button('The Order of the Last Toll').click();
    expect(update).toHaveBeenLastCalledWith({ enabledCustomUnits: [] });

    const union = 'The Union of Independent Appliances';
    const withPelagic = [...both, 'zzz_pelagic_commander'];
    const all = [...withPelagic, 'zzz_union_foreman'];
    panel.render(makeCustomRoomState([], both), true);
    button('The Pelagic Assembly').click();
    expect(update).toHaveBeenLastCalledWith({ enabledCustomUnits: withPelagic });
    panel.render(makeCustomRoomState([], [...withPelagic, 'zzz_dust_rebel']), true);
    button(union).click();
    expect(update).toHaveBeenLastCalledWith({ enabledCustomUnits: [...withPelagic, 'zzz_dust_rebel', 'zzz_union_foreman'] });
    panel.render(makeCustomRoomState([], [...all, 'zzz_dust_rebel']), true);
    expect(button(union).getAttribute('aria-pressed')).toBe('true');
    expect(button('The Pelagic Assembly').getAttribute('aria-pressed')).toBe('true');
    findNodes(root, n => n.className.includes('cu-manage-btn'))[0].click();
    expect(collectAllText(body)).not.toContain('The Order of the Last Toll faction');
    expect(collectAllText(body)).not.toContain('The Pelagic Assembly faction');
    expect(collectAllText(body)).not.toContain('Union faction');
    findNodes(body, n => n.className.includes('cu-clear-all-btn'))[0].click();
    findNodes(body, n => n.className.includes('cu-clear-all-confirm-btn'))[0].click();
    expect(update).toHaveBeenLastCalledWith({ enabledCustomUnits: all });
    findNodes(body, n => n.className.includes('cu-modal-done-btn'))[0].click();

    state.customLobby!.tierStart = { tier: 't2', ecoScale: 1 };
    panel.render(state, true);
    button(union).click();
    button('The Pelagic Assembly').click();
    button('The Order of the Last Toll').click();
    button('Dust Column').click();
    expect(update).toHaveBeenLastCalledWith({ enabledCustomUnits: [...all].reverse() });
    button(union).click();
    expect(update).toHaveBeenLastCalledWith({ enabledCustomUnits: [...withPelagic].reverse() });
  });

  function makeFactionRoster(enabled: string[]) {
    const { root } = createFakeDom();
    const state = makeCustomRoomState([], enabled, { experimentallegionfaction: '1' });
    const choose = vi.fn();
    const board = new RosterBoard(root, {
      onClaimSlot: () => {}, onJoinSpectator: () => {}, onUnclaimSlot: () => {},
      onSetSlotMode: () => {}, onSetAllUnclaimedMode: () => {}, onUpdateSlotSettings: choose,
    });
    state.customLobby!.allyTeams = [{ allyTeamId: 0, name: 'Blue', startBox: { left: 0, top: 0, right: 1, bottom: 1 } }];
    state.slots = [{
      playerNum: 0, originalName: 'Guest', teamId: 0, allyTeamId: 0, originalStatus: 'active',
      lastCommandFrame: null, mode: 'human', claimedByMemberId: 'guest', claimedByName: 'Guest',
      faction: 'Cortex',
    }, {
      playerNum: 1, originalName: 'Bot', teamId: 1, allyTeamId: 0, originalStatus: 'active',
      lastCommandFrame: null, mode: 'ai', claimedByMemberId: null, claimedByName: null,
      aiShortName: 'BARb', faction: 'Armada',
    }];
    const pickers = () => findNodes(root, n => n.className.includes('faction-select'));
    return { root, state, board, pickers, choose };
  }

  it.each([
    { enabled: [] },
    { enabled: ['zzz_column_marshal'] },
    { enabled: ['zzz_votive_commander'] },
    { enabled: ['zzz_pelagic_commander'] },
    { enabled: ['zzz_union_foreman'] },
    { enabled: ['zzz_votive_commander', 'zzz_column_marshal'] },
    { enabled: ['zzz_votive_commander', 'zzz_column_marshal', 'zzz_pelagic_commander'] },
    { enabled: ['zzz_union_foreman', 'zzz_votive_commander', 'zzz_column_marshal'] },
    { enabled: ['zzz_union_foreman', 'zzz_votive_commander', 'zzz_column_marshal', 'zzz_pelagic_commander'] },
  ])('leaves standard faction selection to the game with $enabled', ({ enabled }) => {
    const { root, state, board, pickers } = makeFactionRoster(enabled);
    for (const isFfa of [false, true]) {
      state.customLobby!.isFfa = isFfa;
      board.render(state, 'guest', false);
      expect(collectAllText(root)).toContain('Guest');
      expect(pickers()).toHaveLength(0);
      board.render(state, 'host', true);
      expect(pickers()).toHaveLength(0);
      board.render(state, 'visitor', false);
      expect(collectAllText(root)).not.toContain('Cortex');
    }
  });

  it('keeps the Glasswake faction picker for human players only', () => {
    const { root, state, board, pickers, choose } = makeFactionRoster([]);
    state.customLobby!.gameMode = 'glasswake';
    board.render(state, 'host', true);
    expect(pickers()).toHaveLength(1);
    board.render(state, 'guest', false);
    const picker = pickers()[0];
    expect(picker.children.map(n => n.attrs.value)).toEqual(['Armada', 'Cortex', 'Random']);
    expect(picker.children.find(n => n.selected)?.value).toBe('Cortex');
    picker.value = 'Random';
    picker.dispatch('change');
    expect(choose).toHaveBeenLastCalledWith({ playerNum: 0, faction: 'Random' });
    board.render(state, 'visitor', false);
    expect(pickers()).toHaveLength(0);
    expect(collectAllText(root)).toContain('Cortex');
    board.render({ ...state, matchStatus: 'LIVE' }, 'guest', true);
    expect(pickers()).toHaveLength(0);
  });
});
