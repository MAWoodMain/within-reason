import { describe, expect, it, vi } from 'vitest';
import { CreateRoomView } from '../src/components/CreateRoom.js';
import { MapAndBoxesPanel } from '../src/components/MapAndBoxesPanel.js';
import { ModOptionsPanel } from '../src/components/ModOptionsPanel.js';
import { RosterBoard } from '../src/components/RosterBoard.js';
import { getMatchStartReadiness } from '../src/rosterLogic.js';
import { collectAllText, createFakeDom, findNodes, makeRoomState } from './fixtures/roomBrowser.js';

function lobby(count = 2) {
  const state = makeRoomState();
  state.customLobby!.gameMode = 'armsrace';
  state.customLobby!.allyTeams = [0, 1].map(id => ({
    allyTeamId: id, name: `Team ${id + 1}`,
    startBox: { left: id / 2, top: 0, right: (id + 1) / 2, bottom: 1 },
  }));
  const [host] = state.members;
  host.ready = true;
  host.claimedPlayerNum = 0;
  state.slots = Array.from({ length: count }, (_, i) => ({
    playerNum: i, teamId: i, allyTeamId: i % 2, originalName: i ? 'BARb' : host.displayName,
    originalStatus: 'active', lastCommandFrame: null,
    mode: i ? 'ai' : 'human', claimedByMemberId: i ? null : host.memberId,
    claimedByName: i ? null : host.displayName,
  }));
  return state;
}

describe('Arms Race lobby', () => {
  it('creates a dedicated room with no overrides to its starting conditions', async () => {
    const { root, rootNode } = createFakeDom();
    const state = lobby(1);
    const create = vi.fn<typeof fetch>(async () =>
      Response.json({ roomId: state.roomId, memberId: 'mem-1', hostToken: 'tok', state }));
    vi.stubGlobal('fetch', create);
    const onEnterRoom = vi.fn();
    new CreateRoomView(root, {
      initialHostAuthenticated: true, initialInviteRoomId: null, playerName: 'Alice', onEnterRoom,
    });
    rootNode.querySelector('[data-host-mode-tab="armsrace"]')!.click();
    expect(collectAllText(rootNode)).toContain('PvP or co-op · 2–16 players');
    expect(collectAllText(rootNode)).toContain('permanent bonus');
    findNodes(rootNode, n => n.tagName === 'FORM')[0].dispatch('submit');
    await vi.waitFor(() => expect(onEnterRoom).toHaveBeenCalledOnce());
    expect(JSON.parse(String(create.mock.calls[0][1]?.body))).toEqual({
      mode: 'custom', gameMode: 'armsrace', title: 'Arms Race', hostName: 'Alice', passcode: '',
    });
  });

  it('explains all six eras in place of settings and keeps map and deployment tools', () => {
    const { root, rootNode } = createFakeDom();
    const state = lobby();
    const options = new ModOptionsPanel(root, { onSetModOptions: vi.fn(), onUpdateCustomConfig: vi.fn() });
    options.render(state, true, true);
    expect(findNodes(rootNode, n => n.tagName === 'LI').map(collectAllText)).toEqual([
      '00:00 Infantry, scouts and basic vehicles', '05:00 Heavy armour and aircraft',
      '10:00 Advanced technology', '15:00 Experimental warfare',
      '20:00 Superweapons', '25:00 Unrestricted devastation',
    ]);
    expect(collectAllText(rootNode)).not.toMatch(/Tier Start|Custom Units|ModOptions/);
    options.destroy();

    vi.stubGlobal('Image', class {});
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    window.requestAnimationFrame = vi.fn();
    const map = new MapAndBoxesPanel(root, { onUpdateCustomConfig: vi.fn() });
    map.render(state, 'tok', true);
    expect(collectAllText(rootNode)).toContain('Browse Maps');
    expect(rootNode.querySelector('.startpos-select')).toBeTruthy();
    expect(rootNode.querySelector('.map-wl-btn')).toBeNull();
    expect(rootNode.querySelector('.startbox-canvas')?.classList.contains('is-editable')).toBe(true);
    map.destroy();
  });

  it('needs 2–16 active opponents and all human players ready', () => {
    const ready = (state: ReturnType<typeof lobby>) => getMatchStartReadiness(state, 'mem-1', true);
    expect(ready(lobby(1)).startDisabledReason).toContain('2–16');
    expect(ready(lobby(16)).canStart).toBe(true);
    expect(ready(lobby(17)).canStart).toBe(false);
    const state = lobby();
    expect(ready(state).canStart).toBe(true);
    state.slots[1].allyTeamId = 0;
    expect(ready(state).startDisabledReason).toContain('opposing team');
    state.slots[1] = { ...state.slots[1], allyTeamId: 1, mode: 'human', claimedByMemberId: 'guest' };
    state.members.push({ ...state.members[0], memberId: 'guest', claimedPlayerNum: 1, ready: false, isHost: false });
    expect(ready(state).canStart).toBe(false);
    state.members[1].ready = true;
    expect(ready(state).canStart).toBe(true);
    state.slots[1].mode = 'spectator';
    expect(ready(state).canStart).toBe(false);
  });

  it.each([false, true])('offers only BARb and caps bot batches across all teams (FFA %s)', isFfa => {
    const { root, rootNode } = createFakeDom();
    const add = vi.fn();
    const board = new RosterBoard(root, {
      onAddAiSlot: add, onClaimSlot: vi.fn(), onUnclaimSlot: vi.fn(), onJoinSpectator: vi.fn(),
      onSetSlotMode: vi.fn(), onSetAllUnclaimedMode: vi.fn(),
    });
    const state = lobby(15);
    state.customLobby!.isFfa = isFfa;
    board.render(state, 'mem-1', true);
    rootNode.querySelector('.add-bot-trigger')!.click();
    expect(collectAllText(rootNode)).not.toMatch(/RaptorsAI|SimpleAI|ScavengersAI/);
    findNodes(rootNode, n => n.textContent === '×4')[0].click();
    rootNode.querySelector('.add-bot-option-btn')!.click();
    expect(add).toHaveBeenCalledOnce();
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ aiShortName: 'BARb', aiKind: 'skirmish' }));
    state.slots.push(lobby(16).slots[15]);
    board.render(state, 'mem-1', true);
    for (const btn of rootNode.querySelectorAll('.add-bot-trigger')) expect(btn.attrs.disabled).toBeDefined();
    board.destroy();
  });
});
