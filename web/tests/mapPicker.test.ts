import { afterEach, expect, it, vi } from 'vitest';
import { MapPicker } from '../src/components/MapPicker.js';
import { openModal } from '../src/modal.js';
import { collectAllText, createFakeDom, findNodes } from './fakeDom.js';

const originalDocument = globalThis.document;
const originalWindow = globalThis.window;

afterEach(() => {
  globalThis.document = originalDocument;
  globalThis.window = originalWindow;
});

it('refreshes delayed map results without replacing the search or custom input', () => {
  const { body } = createFakeDom();
  const picker = new MapPicker();
  const trigger = document.createElement('button');
  const replacement = document.createElement('button');
  replacement.focus = vi.fn();
  const onChoose = vi.fn();
  picker.setCatalog([], { loading: true });
  picker.open({
    token: '', currentMap: 'Isthmus', title: 'Choose map',
    trigger, fallbackFocus: () => replacement, onChoose,
  });
  const search = () => findNodes(body, n => n.attrs.id === 'map-picker-search')[0];
  const custom = () => findNodes(body, n => n.attrs['aria-label'] === 'Custom map name')[0];
  const input = search();
  const exact = custom();
  input.value = 'val';
  input.selectionStart = 1;
  input.dispatch('input');
  exact.value = ' Custom Beach ';
  expect(collectAllText(body)).toContain('Loading BAR map catalog');
  Object.defineProperty(trigger, 'isConnected', { value: false });
  picker.setCatalog([{
    springName: 'Valley v2', displayName: 'Valley', fileName: 'valley.sd7',
    author: '', description: '', certified: false, width: 16, height: 16,
    playerCountMin: 2, playerCountMax: 16, mapLists: [], previewUrl: null,
    startboxesSets: [],
  }]);
  expect(collectAllText(body)).toContain('Valley');
  expect(search()).toBe(input);
  expect(search().selectionStart).toBe(1);
  expect(custom()).toBe(exact);
  body.querySelector('.map-picker-custom-form')!.dispatch('submit');
  expect(onChoose).toHaveBeenCalledWith('Custom Beach');
  expect(replacement.focus).toHaveBeenCalledOnce();
  expect(picker.isOpen).toBe(false);
  expect(body.children).toHaveLength(0);
});

it('delegates focus containment to the native dialog and respects blocking cancellation', () => {
  const { body, dispatchDocumentKey } = createFakeDom();
  const dialog = document.createElement('dialog');
  dialog.showModal = vi.fn();
  dialog.close = vi.fn();
  const onCancel = vi.fn();
  let blocking = true;
  const dispose = openModal(dialog, { onCancel, blocking: () => blocking });
  expect(dialog.showModal).toHaveBeenCalledOnce();
  const native = body.children[0];
  const preventDefault = vi.fn();
  native.dispatch('cancel', { preventDefault });
  expect(preventDefault).toHaveBeenCalledOnce();
  native.click();
  expect(onCancel).not.toHaveBeenCalled();
  blocking = false;
  dispatchDocumentKey('Escape');
  expect(onCancel).not.toHaveBeenCalled();
  native.dispatch('cancel');
  expect(onCancel).toHaveBeenCalledOnce();
  dispose();
  dispose();
  expect(dialog.close).toHaveBeenCalledOnce();
  expect(body.children).toHaveLength(0);
});
