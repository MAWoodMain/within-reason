function collectTabs(tablist: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [];
  const visit = (node: HTMLElement): void => {
    const children = node.children ?? [];
    for (let i = 0; i < children.length; i += 1) {
      const child = children[i] as HTMLElement;
      if (child.getAttribute?.('role') === 'tab') {
        out.push(child);
      } else {
        visit(child);
      }
    }
  };
  visit(tablist);
  return out;
}

function isTabDisabled(tab: HTMLElement): boolean {
  if ('disabled' in tab && Boolean((tab as HTMLButtonElement).disabled)) {
    return true;
  }
  return (
    tab.getAttribute?.('disabled') !== null &&
    tab.getAttribute?.('disabled') !== undefined
  );
}

export interface WireTablistOptions {
  /** Custom activation callback; if omitted, clicking the target tab is used. */
  onActivate?: (tab: HTMLElement, index: number) => void;
  /** Index to treat as tab-stoppable when no tab currently has aria-selected="true". */
  fallbackActiveIndex?: number;
}

/**
 * Applies WAI-ARIA roving tabindex and ArrowLeft/ArrowRight/Home/End keyboard
 * navigation across `[role="tab"]` descendants of `tablist`.
 */
export function wireTablistKeyboard(
  tablist: HTMLElement,
  options?: WireTablistOptions,
): void {
  const tabs = collectTabs(tablist);
  if (tabs.length === 0) return;

  let activeIdx = tabs.findIndex(
    (tab) => tab.getAttribute?.('aria-selected') === 'true',
  );
  if (activeIdx < 0) {
    activeIdx = Math.min(
      Math.max(0, options?.fallbackActiveIndex ?? 0),
      tabs.length - 1,
    );
  }

  tabs.forEach((tab, idx) => {
    tab.setAttribute('tabindex', idx === activeIdx ? '0' : '-1');
    tab.addEventListener('keydown', (e: KeyboardEvent) => {
      const len = tabs.length;
      if (len <= 1) return;

      const stepToEnabled = (startIdx: number, delta: 1 | -1): number | null => {
        for (let step = 0; step < len; step += 1) {
          const candidate = (startIdx + delta * step + len) % len;
          if (!isTabDisabled(tabs[candidate])) return candidate;
        }
        return null;
      };

      let nextIdx: number | null = null;
      if (e.key === 'ArrowRight') {
        nextIdx = stepToEnabled((idx + 1) % len, 1);
      } else if (e.key === 'ArrowLeft') {
        nextIdx = stepToEnabled((idx - 1 + len) % len, -1);
      } else if (e.key === 'Home') {
        nextIdx = stepToEnabled(0, 1);
      } else if (e.key === 'End') {
        nextIdx = stepToEnabled(len - 1, -1);
      }

      if (nextIdx === null || nextIdx === idx) return;
      e.preventDefault();

      tabs.forEach((t, i) => t.setAttribute('tabindex', i === nextIdx ? '0' : '-1'));
      const nextTab = tabs[nextIdx];
      nextTab.focus?.();
      if (options?.onActivate) {
        options.onActivate(nextTab, nextIdx);
      } else {
        nextTab.click();
      }
    });
  });
}
