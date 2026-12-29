import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeSiegeOptions } from '@within-reason/shared';
import { renderSiegeOptions } from '../src/components/SiegeOptions.js';
import { collectAllText, createFakeDom, findNodes } from './fakeDom.js';

const originalWindow = globalThis.window;
const originalDocument = globalThis.document;

afterEach(() => {
  globalThis.window = originalWindow;
  globalThis.document = originalDocument;
});

function editor(options: Record<string, string> = {}) {
  const change = vi.fn();
  const panel = renderSiegeOptions(options, change);
  const control = (name: string) => findNodes(panel, node => node.classList.contains('siege-' + name))[0];
  return { panel, change, save: control('save'), load: control('load'), slot: control('slot') };
}

describe('Local Hell Raptors setups', () => {
  it('restores individual slots across sessions and normalizes values before sending', () => {
    createFakeDom();
    const storage = new Map<string, string>();
    Object.assign(window, { localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    } });
    const options = {
      siege_preset: 'hard', siege_queens: '6', siege_waves: 'air', siege_conversion_only: '1', tweakdefs: 'ignored',
    };
    const first = editor(options);
    expect(first.load.attrs.disabled).toBeDefined();
    first.save.click();
    expect(first.change).not.toHaveBeenCalled();
    expect(first.save.textContent).toBe('Overwrite');
    const key = [...storage.keys()][0];
    expect(JSON.parse(storage.get(key)!)).toEqual(normalizeSiegeOptions(options));
    const second = editor();
    second.slot.value = '2';
    second.slot.dispatch('change');
    second.save.click();
    expect(storage.size).toBe(2);
    second.slot.value = '1';
    second.slot.dispatch('change');
    second.load.click();
    expect(second.change).toHaveBeenLastCalledWith(normalizeSiegeOptions(options));
    expect(findNodes(second.panel, n => n.attrs['data-siege-option'] === 'siege_conversion_only')[0].checked).toBe(true);
    storage.set(key, JSON.stringify({ ...options, siege_queens: '500' }));
    second.load.click();
    expect(second.change).toHaveBeenLastCalledWith(normalizeSiegeOptions({ ...options, siege_queens: '100' }));
    storage.set(key, '{invalid');
    second.load.click();
    expect(second.change).toHaveBeenCalledTimes(2);
    expect(collectAllText(second.panel)).toContain('Slot unavailable');
  });

  it('keeps the controls usable when storage is blocked', () => {
    createFakeDom();
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } });
    const { panel, change, save } = editor();
    save.click();
    expect(collectAllText(panel)).toContain('Could not save');
    findNodes(panel, node => node.attrs['data-siege-preset'] === 'hard')[0].click();
    expect(change).toHaveBeenCalledWith(normalizeSiegeOptions({ siege_preset: 'hard' }));
  });
});
