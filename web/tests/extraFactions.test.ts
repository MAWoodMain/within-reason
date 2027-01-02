import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RoomState } from '@within-reason/shared';
import { ModOptionsPanel } from '../src/components/ModOptionsPanel.js';
import { collectAllText, createFakeDom, findNodes } from './fakeDom.js';

const dust = 'zzz_column_marshal';
const order = 'zzz_votive_commander';
const pelagic = 'zzz_pelagic_commander';
const union = 'zzz_union_foreman';
const shared = 'zzz_dust_rebel';
const originalWindow = globalThis.window;
const originalDocument = globalThis.document;

afterEach(() => {
  vi.useRealTimers();
  globalThis.window = originalWindow;
  globalThis.document = originalDocument;
});

function setup(gameMode: 'standard' | 'siege' | 'glasswake' | 'scav' = 'standard', tier = false) {
  vi.useFakeTimers();
  const { root, body } = createFakeDom();
  const update = vi.fn();
  const panel = new ModOptionsPanel(root, {
    onSetModOptions: () => {}, onUpdateCustomConfig: update,
  });
  panel.setCustomUnitsCatalog([dust, order, pelagic, union, shared].map(id => ({
    id, name: id, kind: 'unit', description: id, modes: ['standard', 'siege', 'glasswake', 'scav'],
  })));
  function render(enabledCustomUnits: string[], canEdit = true, roomId = 'room') {
    const state: RoomState = {
      mode: 'custom', roomId, title: 'Test', createdAt: '', hasPasscode: false,
      replay: null, targetFrame: 0, maxAIsPerWorker: 24, slots: [], members: [], matchStatus: 'IDLE',
      customLobby: {
        title: 'Test', engineVersion: '2026', gameType: 'BAR', mapName: 'Test',
        startPosType: 2, allyTeams: [], startBoxPresetIndex: null, modOptions: {},
        mapOptions: {}, enabledCustomUnits, gameMode,
        ...(tier ? { tierStart: { tier: 't2', ecoScale: 1 } as const } : {}),
      },
    };
    panel.render(state, canEdit);
  }
  const button = (id: string) =>
    findNodes(root, n => n.getAttribute('id') === 'extra-faction-' + id)[0];
  return { panel, root, body, render, button, update };
}

describe('Extra faction switches', () => {
  it.each(['standard', 'scav', 'siege', 'glasswake'] as const)('supports edits and delayed confirmations in %s', mode => {
    const withTier = mode === 'standard' || mode === 'scav';
    const { root, render, button, update, panel } = setup(mode, withTier);
    render([]);
    button(dust).click();
    button(order).click();
    button(pelagic).click();
    button(union).click();
    expect(update).toHaveBeenLastCalledWith({ enabledCustomUnits: [dust, order, pelagic, union] });
    render([dust]);
    expect(button(order).getAttribute('aria-pressed')).toBe('true');
    expect(button(pelagic).getAttribute('aria-pressed')).toBe('true');
    expect(button(union).getAttribute('aria-pressed')).toBe('true');
    panel.rollbackPendingUnits();
    expect(button(pelagic).getAttribute('aria-pressed')).toBe('false');
    expect(button(order).getAttribute('aria-pressed')).toBe('false');
    expect(button(union).getAttribute('aria-pressed')).toBe('false');
    expect(button(dust).getAttribute('aria-pressed')).toBe('true');
    if (!withTier) expect(findNodes(root, n => n.className.includes('cu-manage-btn'))).toHaveLength(0);
    render([dust], false);
    expect(button(dust).getAttribute('disabled')).toBe('');
  });

  it('shows each change immediately and preserves the latest choice through intermediate echoes', () => {
    const { root, render, button, update } = setup();
    render([shared]);
    expect(findNodes(root, n => n.className.includes('extra-factions-hint'))).toHaveLength(0);
    expect(button(dust).getAttribute('data-state')).toBe('Off');
    button(dust).click();
    expect(button(dust).getAttribute('aria-pressed')).toBe('true');
    expect(button(dust).getAttribute('data-state')).toBe('On');
    expect(collectAllText(root)).toContain('Saving…');
    button(order).click();
    button(union).click();
    button(dust).click();
    expect(update.mock.calls.map(([patch]) => patch.enabledCustomUnits)).toEqual([
      [shared, dust], [shared, dust, order], [shared, dust, order, union], [shared, order, union],
    ]);
    for (const ids of [[shared], [dust, shared], [order, shared, dust], [dust, shared, union, order]]) {
      render(ids);
      expect(button(dust).getAttribute('aria-pressed')).toBe('false');
      expect(button(order).getAttribute('aria-pressed')).toBe('true');
      expect(button(union).getAttribute('aria-pressed')).toBe('true');
      expect(collectAllText(root)).toContain('Saving…');
    }
    render([shared, union, order]);
    expect(collectAllText(root)).not.toContain('Saving…');
    expect(vi.getTimerCount()).toBe(0);
    render([]);
    expect(button(order).getAttribute('data-state')).toBe('Off');
  });

  it('keeps a rapid reversal across a catalog refresh and both room echoes', () => {
    const { panel, root, render, button } = setup();
    render([]);
    button(pelagic).click();
    button(pelagic).click();
    panel.setPresets([]);
    render([pelagic]);
    expect(button(pelagic).getAttribute('data-state')).toBe('Off');
    expect(collectAllText(root)).toContain('Saving…');
    render([]);
    expect(collectAllText(root)).not.toContain('Saving…');
  });

  it('retains pending factions and shared-unit edits when switching between the two controls', () => {
    const { root, body, render, button, update } = setup();
    render([shared]);
    button(dust).click();
    findNodes(root, n => n.className.includes('cu-manage-btn'))[0].click();
    findNodes(body, n => n.className.includes('cu-clear-all-btn'))[0].click();
    findNodes(body, n => n.className.includes('cu-clear-all-confirm-btn'))[0].click();
    expect(update).toHaveBeenLastCalledWith({ enabledCustomUnits: [dust] });
    findNodes(body, n => n.className.includes('cu-modal-done-btn'))[0].click();
    button(order).click();
    expect(update).toHaveBeenLastCalledWith({ enabledCustomUnits: [dust, order] });
  });

  it('rolls back on rejection, timeout, loss of edit access or leaving the room', () => {
    const { panel, root, render, button, update } = setup();
    render([order]);
    button(dust).click();
    panel.rollbackPendingUnits();
    expect(button(dust).getAttribute('data-state')).toBe('Off');
    expect(button(order).getAttribute('data-state')).toBe('On');
    button(order).click();
    vi.runAllTimers();
    expect(button(order).getAttribute('data-state')).toBe('On');
    button(dust).click();
    render([order], false);
    expect(button(dust).getAttribute('disabled')).toBe('');
    expect(button(dust).getAttribute('data-state')).toBe('Off');
    button(dust).click();
    expect(update).toHaveBeenCalledTimes(3);
    render([order]);
    button(dust).click();
    render([order], true, 'different-room');
    expect(button(dust).getAttribute('data-state')).toBe('Off');
    expect(collectAllText(root)).not.toContain('Saving…');
    button(dust).click();
    panel.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });
});
