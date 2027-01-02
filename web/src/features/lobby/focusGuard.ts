export interface FocusSnapshot {
  id?: string;
  focusKey?: string;
  name?: string;
  ariaLabel?: string;
  tagName?: string;
  selectionStart?: number | null;
  selectionEnd?: number | null;
}

function isDescendant(container: Node, target: Node | null): boolean {
  if (!target) return false;
  if (typeof container.contains === 'function') {
    return container.contains(target);
  }
  let cur: Node | null = target;
  while (cur) {
    if (cur === container) return true;
    cur = cur.parentNode;
  }
  return false;
}

function findMatchingNode(
  container: HTMLElement,
  predicate: (el: HTMLElement) => boolean,
): HTMLElement | null {
  const stack: HTMLElement[] = [];
  const children = container.children ?? [];
  for (let i = children.length - 1; i >= 0; i -= 1) {
    stack.push(children[i] as HTMLElement);
  }
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (predicate(node)) return node;
    const kids = node.children ?? [];
    for (let i = kids.length - 1; i >= 0; i -= 1) {
      stack.push(kids[i] as HTMLElement);
    }
  }
  return null;
}

function isElementDisabled(el: HTMLElement): boolean {
  if ('disabled' in el && Boolean((el as HTMLButtonElement).disabled)) {
    return true;
  }
  return el.getAttribute?.('disabled') !== null && el.getAttribute?.('disabled') !== undefined;
}

export function captureFocus(container: HTMLElement): FocusSnapshot | null {
  if (typeof document === 'undefined') return null;
  const active = document.activeElement as HTMLElement | null;
  if (!active || active === document.body || !isDescendant(container, active)) {
    return null;
  }

  const id = active.getAttribute?.('id') || active.id || undefined;
  const focusKey = active.getAttribute?.('data-focus-key') || undefined;
  const name = active.getAttribute?.('name') || undefined;
  const ariaLabel = active.getAttribute?.('aria-label') || undefined;
  const tagName = active.tagName;

  if (!id && !focusKey && !name && !ariaLabel) {
    return null;
  }

  const snapshot: FocusSnapshot = {
    ...(id ? { id } : {}),
    ...(focusKey ? { focusKey } : {}),
    ...(name ? { name } : {}),
    ...(ariaLabel ? { ariaLabel } : {}),
    tagName,
  };

  const input = active as HTMLInputElement;
  if (typeof input.selectionStart === 'number') {
    snapshot.selectionStart = input.selectionStart;
    snapshot.selectionEnd =
      typeof input.selectionEnd === 'number'
        ? input.selectionEnd
        : input.selectionStart;
  }

  return snapshot;
}

export function restoreFocus(
  container: HTMLElement,
  snapshot: FocusSnapshot | null,
): boolean {
  if (!snapshot) return false;

  let target: HTMLElement | null = null;
  if (snapshot.id) {
    target = findMatchingNode(
      container,
      (el) => (el.getAttribute?.('id') || el.id) === snapshot.id,
    );
  }
  if (!target && snapshot.focusKey) {
    target = findMatchingNode(
      container,
      (el) => el.getAttribute?.('data-focus-key') === snapshot.focusKey,
    );
  }
  if (!target && snapshot.name) {
    target = findMatchingNode(
      container,
      (el) =>
        el.getAttribute?.('name') === snapshot.name &&
        (!snapshot.tagName || el.tagName === snapshot.tagName),
    );
  }
  if (!target && snapshot.ariaLabel) {
    target = findMatchingNode(
      container,
      (el) =>
        el.getAttribute?.('aria-label') === snapshot.ariaLabel &&
        (!snapshot.tagName || el.tagName === snapshot.tagName),
    );
  }

  if (!target || isElementDisabled(target)) return false;

  target.focus?.({ preventScroll: true });
  if (
    snapshot.selectionStart !== undefined &&
    snapshot.selectionStart !== null &&
    typeof (target as HTMLInputElement).setSelectionRange === 'function'
  ) {
    try {
      (target as HTMLInputElement).setSelectionRange(
        snapshot.selectionStart,
        snapshot.selectionEnd ?? snapshot.selectionStart,
      );
    } catch {
      // Non-text inputs (number, range, checkbox, etc.) do not support selection ranges
    }
  }
  return true;
}

/**
 * Clamp an absolutely positioned popover horizontally inside the viewport
 * so narrow viewports never clip it past either screen edge.
 */
export function clampPopoverToViewport(
  popover: HTMLElement,
  marginPx = 12,
): void {
  if (
    typeof window === 'undefined' ||
    typeof popover.getBoundingClientRect !== 'function'
  ) {
    return;
  }
  const viewportWidth = window.innerWidth;
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) return;

  popover.style.transform = '';
  const rect = popover.getBoundingClientRect();
  if (rect.width <= 0) return;

  let shiftX = 0;
  if (rect.left < marginPx) {
    shiftX = marginPx - rect.left;
  } else if (rect.right > viewportWidth - marginPx) {
    shiftX = viewportWidth - marginPx - rect.right;
  }
  if (Math.abs(shiftX) >= 1) {
    popover.style.transform = `translateX(${Math.round(shiftX)}px)`;
  }
}
