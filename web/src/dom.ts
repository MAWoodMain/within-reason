export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options?: {
    className?: string;
    text?: string;
    attrs?: Record<string, string>;
  },
  ...children: Array<Node | string | null | undefined | false>
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (options?.className) {
    node.className = options.className;
  }
  if (options?.text !== undefined) {
    node.textContent = options.text;
  }
  if (options?.attrs) {
    for (const [k, v] of Object.entries(options.attrs)) {
      node.setAttribute(k, v);
    }
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string') {
      node.appendChild(document.createTextNode(child));
    } else {
      node.appendChild(child);
    }
  }
  return node;
}

export function clearChildren(parent: HTMLElement): void {
  parent.replaceChildren();
}

let lastCopyFeedbackMessage = '';
const copyTimers = new WeakMap<HTMLButtonElement, number>();

function legacyCopy(text: string): boolean {
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

export async function copyTextWithFeedback(
  text: string,
  button: HTMLButtonElement,
  statusEl: HTMLElement,
): Promise<boolean> {
  if (!text) return false;
  let ok = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      ok = true;
    } else {
      ok = legacyCopy(text);
    }
  } catch {
    ok = legacyCopy(text);
  }

  const prevTimer = copyTimers.get(button);
  if (prevTimer !== undefined) {
    window.clearTimeout(prevTimer);
  }
  button.removeAttribute('data-copied');
  button.removeAttribute('data-failed');

  let message = ok ? 'Copied' : 'Copy failed';
  if (message === lastCopyFeedbackMessage) {
    message += '\u00A0';
  }
  lastCopyFeedbackMessage = message;

  statusEl.textContent = '';
  void button.offsetWidth;
  button.setAttribute(ok ? 'data-copied' : 'data-failed', '');
  window.requestAnimationFrame(() => {
    statusEl.textContent = message;
  });

  copyTimers.set(
    button,
    window.setTimeout(() => {
      button.removeAttribute('data-copied');
      button.removeAttribute('data-failed');
      statusEl.textContent = '';
    }, 2000),
  );
  return ok;
}

export function makeCopyButton(
  textToCopy: string,
  ariaLabel: string,
): HTMLElement {
  const wrap = el('span', { className: 'copy-wrap' });
  const btn = el('button', {
    className: 'btn btn-secondary btn-sm copy-btn',
    text: 'Copy',
    attrs: {
      type: 'button',
      'aria-label': ariaLabel,
    },
  });
  const status = el('span', {
    className: 'copy-tip',
    attrs: { role: 'status' },
  });
  btn.addEventListener('click', () => {
    void copyTextWithFeedback(textToCopy, btn, status);
  });
  wrap.append(btn, status);
  return wrap;
}
