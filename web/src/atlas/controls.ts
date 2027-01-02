import { el } from '../dom.js';
import type { factions } from './catalog.js';

const icons = {
  back: 'M20 12H4m7-7-7 7 7 7',
  compare: 'M3 5h7v14H3zM14 5h7v14h-7z',
  reset: 'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  spin: 'M8 9l4-4-4-4M12 5C6 5 2 8 2 12s4 7 10 7 10-3 10-7c0-2-2-4-5-5',
  expand: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  close: 'M5 5l14 14M19 5 5 19',
  search: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0zm-2 6 6 6',
  cube: 'M12 1 2 6.5v11L12 23l10-5.5v-11zm0 22V12L2 6.5M12 12l10-5.5',
  book: 'M12 6C10 4 5 3 2 4v15c4-1 7 0 10 2 3-2 6-3 10-2V4c-3-1-8 0-10 2v15',
};
export function icon(key: keyof typeof icons | (typeof factions)[number]) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const path = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  if (typeof key === 'string') {
    path.setAttribute('d', icons[key]);
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.7');
    path.setAttribute('stroke-linejoin', 'round');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('fill', 'none');
  } else {
    path.setAttribute('d', key.mark);
    path.setAttribute('fill', 'currentColor');
    path.setAttribute('fill-rule', 'evenodd');
    svg.style.color = key.color;
  }
  svg.append(path);
  return svg;
}
function hasVisibleText(node: Node): boolean {
  const elem = node as Element & { children?: ArrayLike<Node>; tagName?: string };
  if (elem.tagName?.toLowerCase() === 'svg') return false;
  if (elem.getAttribute?.('aria-hidden') === 'true') return false;
  if (node.nodeType === 3 || elem.tagName === '#TEXT') return Boolean(node.textContent?.trim());
  if (node.textContent?.trim()) return true;
  const kids = elem.childNodes?.length ? elem.childNodes : elem.children;
  if (!kids) return false;
  for (let i = 0; i < kids.length; i++) {
    if (hasVisibleText(kids[i])) return true;
  }
  return false;
}

export function button(label: string, action: () => void, ...children: Node[]) {
  const btn = el('button', { attrs: { type: 'button' } }, ...children);
  if (!children.length) {
    btn.textContent = label;
  } else if (!children.some(hasVisibleText)) {
    btn.setAttribute('aria-label', label);
    btn.title = label;
  }
  btn.onclick = action;
  return btn;
}

export function enableLightDismiss(dialog: HTMLDialogElement) {
  dialog.setAttribute('closedby', 'any');
  if (typeof HTMLDialogElement === 'undefined' || !('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) dialog.close();
    });
  }
}

export const box = (className: string, ...children: (Node | string | false | undefined)[]) =>
  el('div', { className }, ...children);
export const tag = (text: string) => el('span', { className: 'fg-tag', text });
