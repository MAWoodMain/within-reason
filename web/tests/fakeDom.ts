export interface FakeNode {
  tagName: string;
  className: string;
  textContent: string;
  value: string;
  checked: boolean;
  selected: boolean;
  open: boolean;
  scrollTop: number;
  selectionStart: number | null;
  parentNode: FakeNode | null;
  style: Record<string, string>;
  attrs: Record<string, string>;
  children: FakeNode[];
  listeners: Record<string, Array<(event?: unknown) => void>>;
  classList: {
    add: (...tokens: string[]) => void;
    remove: (...tokens: string[]) => void;
    toggle: (token: string, force?: boolean) => boolean;
    contains: (token: string) => boolean;
  };
  getBoundingClientRect: () => { left: number; top: number; width: number; height: number };
  getContext: () => null;
  setAttribute(k: string, v: string): void;
  getAttribute(k: string): string | null;
  removeAttribute(k: string): void;
  append(...nodes: Array<FakeNode | string>): void;
  appendChild(node: FakeNode): FakeNode;
  replaceChildren(...nodes: FakeNode[]): void;
  remove(): void;
  querySelector(selector: string): FakeNode | null;
  focus(): void;
  setSelectionRange(start: number, end: number): void;
  addEventListener(type: string, cb: (event?: unknown) => void): void;
  click(): void;
  dispatch(type: string, event?: unknown): void;
}

export function createFakeDom(): {
  root: HTMLElement;
  body: FakeNode;
  dispatchDocumentKey: (key: string) => void;
} {
  function makeNode(tagName: string): FakeNode {
    const node: FakeNode = {
      tagName: tagName.toUpperCase(),
      className: '',
      textContent: '',
      value: '',
      checked: false,
      selected: false,
      open: false,
      scrollTop: 0,
      selectionStart: null,
      parentNode: null,
      style: {},
      attrs: {},
      children: [],
      listeners: {},
      classList: {
        add(...tokens: string[]) {
          const set = new Set(node.className.split(/\s+/).filter(Boolean));
          for (const t of tokens) set.add(t);
          node.className = Array.from(set).join(' ');
        },
        remove(...tokens: string[]) {
          const set = new Set(node.className.split(/\s+/).filter(Boolean));
          for (const t of tokens) set.delete(t);
          node.className = Array.from(set).join(' ');
        },
        toggle(token: string, force?: boolean) {
          const set = new Set(node.className.split(/\s+/).filter(Boolean));
          const shouldAdd = force !== undefined ? force : !set.has(token);
          if (shouldAdd) set.add(token);
          else set.delete(token);
          node.className = Array.from(set).join(' ');
          return shouldAdd;
        },
        contains(token: string) {
          return node.className.split(/\s+/).filter(Boolean).includes(token);
        },
      },
      getBoundingClientRect() {
        return { left: 0, top: 0, width: 400, height: 120 };
      },
      getContext() {
        return null;
      },
      setAttribute(k: string, v: string) {
        this.attrs[k] = v;
        if (k === 'open') this.open = true;
        if (k === 'checked') this.checked = true;
        if (k === 'value') this.value = v;
      },
      getAttribute(k: string) {
        return k in this.attrs ? this.attrs[k] : null;
      },
      removeAttribute(k: string) {
        delete this.attrs[k];
      },
      append(...nodes: Array<FakeNode | string>) {
        for (const n of nodes) {
          const child = typeof n === 'string' ? makeTextNode(n) : n;
          child.parentNode = this;
          this.children.push(child);
        }
      },
      appendChild(child: FakeNode) {
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      replaceChildren(...nodes: FakeNode[]) {
        for (const prev of this.children) {
          prev.parentNode = null;
        }
        this.children = [...nodes];
        for (const child of this.children) {
          child.parentNode = this;
        }
      },
      remove() {
        if (!this.parentNode) return;
        this.parentNode.children = this.parentNode.children.filter(
          (c) => c !== this,
        );
        this.parentNode = null;
      },
      querySelector(selector: string) {
        if (selector.startsWith('.')) {
          const cls = selector.slice(1);
          const matches = findNodes(this, (n) =>
            n.className.split(/\s+/).includes(cls),
          );
          return matches[0] ?? null;
        }
        return null;
      },
      focus() {},
      setSelectionRange() {},
      addEventListener(type: string, cb: (event?: unknown) => void) {
        if (!this.listeners[type]) this.listeners[type] = [];
        this.listeners[type].push(cb);
      },
      click() {
        if ('disabled' in this.attrs) return;
        for (const cb of this.listeners.click ?? []) {
          cb({ preventDefault() {}, target: this });
        }
      },
      dispatch(type: string, event?: unknown) {
        if ('disabled' in this.attrs) return;
        for (const cb of this.listeners[type] ?? []) {
          cb(event ?? { preventDefault() {}, target: this });
        }
      },
    };
    return node;
  }

  function makeTextNode(text: string): FakeNode {
    return {
      ...makeNode('#TEXT'),
      textContent: text,
    };
  }

  const body = makeNode('body');
  const docListeners: Record<string, Array<(event?: unknown) => void>> = {};

  globalThis.document = {
    body: body as unknown as HTMLElement,
    activeElement: null,
    createElementNS: (_ns: string, tag: string) => makeNode(tag),
    createElement: (tag: string) => makeNode(tag) as unknown as HTMLElement,
    createTextNode: (text: string) => makeTextNode(text) as unknown as Text,
    addEventListener: (type: string, cb: (event?: unknown) => void) => {
      if (!docListeners[type]) docListeners[type] = [];
      docListeners[type].push(cb);
    },
    removeEventListener: (type: string, cb: (event?: unknown) => void) => {
      if (!docListeners[type]) return;
      docListeners[type] = docListeners[type].filter((fn) => fn !== cb);
    },
  } as unknown as Document;

  globalThis.window = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  } as unknown as Window & typeof globalThis;

  return {
    root: makeNode('div') as unknown as HTMLElement,
    body,
    dispatchDocumentKey: (key: string) => {
      for (const cb of [...(docListeners.keydown ?? [])]) {
        cb({ key, preventDefault() {} });
      }
    },
  };
}

export function findNodes(
  node: unknown,
  predicate: (n: FakeNode) => boolean,
): FakeNode[] {
  const fake = node as FakeNode;
  const out: FakeNode[] = [];
  if (predicate(fake)) out.push(fake);
  for (const child of fake.children ?? []) {
    out.push(...findNodes(child, predicate));
  }
  return out;
}

export function collectAllText(node: unknown): string {
  const fake = node as FakeNode;
  const parts: string[] = [];
  if (fake.textContent) parts.push(fake.textContent);
  for (const child of fake.children ?? []) {
    const childText = collectAllText(child);
    if (childText) parts.push(childText);
  }
  return parts.join(' ');
}
