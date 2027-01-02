import type { LobbyChatMessage } from '@within-reason/shared';

import { clearChildren, el } from '../dom.js';

export interface LobbyChatProps {
  onSendChat: (text: string) => void;
}

function formatChatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function buildChatBubbleSvg(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');

  const path = document.createElementNS(ns, 'path');
  path.setAttribute(
    'd',
    'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z',
  );
  svg.append(path);
  return svg;
}

function buildCloseSvg(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');

  const l1 = document.createElementNS(ns, 'line');
  l1.setAttribute('x1', '18');
  l1.setAttribute('y1', '6');
  l1.setAttribute('x2', '6');
  l1.setAttribute('y2', '18');

  const l2 = document.createElementNS(ns, 'line');
  l2.setAttribute('x1', '6');
  l2.setAttribute('y1', '6');
  l2.setAttribute('x2', '18');
  l2.setAttribute('y2', '18');

  svg.append(l1, l2);
  return svg;
}

export class LobbyChat {
  private readonly root: HTMLElement;
  private readonly props: LobbyChatProps;

  private isOpen = false;
  private unreadCount = 0;
  private hasInitializedHistory = false;

  private popoverEl: HTMLElement | null = null;
  private listEl: HTMLUListElement | null = null;
  private countEl: HTMLElement | null = null;
  private inputEl: HTMLInputElement | null = null;
  private fabBtn: HTMLButtonElement | null = null;
  private fabIconEl: HTMLElement | null = null;
  private fabLabelEl: HTMLElement | null = null;
  private unreadBadgeEl: HTMLElement | null = null;
  private liveStatusEl: HTMLElement | null = null;
  private newMessagesBtn: HTMLButtonElement | null = null;
  private renderedIds = new Set<string>();
  private renderedOrder: string[] = [];

  private readonly handleWindowKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this.isOpen) {
      if (typeof document !== 'undefined' && document.querySelector?.('dialog[open]')) {
        return;
      }
      e.preventDefault();
      this.setOpen(false);
      this.fabBtn?.focus();
    }
  };

  constructor(root: HTMLElement, props: LobbyChatProps) {
    this.root = root;
    this.props = props;
    window.addEventListener('keydown', this.handleWindowKeyDown);
  }

  private isNearBottom(): boolean {
    if (!this.listEl) return true;
    const { scrollHeight, scrollTop, clientHeight } = this.listEl;
    if (scrollHeight <= clientHeight) return true;
    return scrollHeight - scrollTop - clientHeight <= 48;
  }

  private scrollToBottom(): void {
    if (this.listEl) {
      this.listEl.scrollTop = this.listEl.scrollHeight;
    }
    if (this.newMessagesBtn) {
      this.newMessagesBtn.hidden = true;
    }
  }

  private ensureBuilt(): void {
    if (this.listEl && this.inputEl && this.popoverEl && this.fabBtn) return;

    clearChildren(this.root);
    this.renderedIds.clear();
    this.renderedOrder = [];

    this.countEl = el('span', { className: 'ready-counter chat-count-chip', text: '0' });

    const closeBtn = el('button', {
      className: 'btn btn-ghost btn-xs chat-close-btn',
      text: '×',
      attrs: {
        type: 'button',
        'aria-label': 'Close lobby chat',
        title: 'Minimize chat (Esc)',
      },
    });
    closeBtn.addEventListener('click', () => {
      this.setOpen(false);
      this.fabBtn?.focus();
    });

    this.listEl = el('ul', {
      className: 'chat-message-list',
      attrs: { role: 'log', 'aria-live': 'polite', 'aria-label': 'Lobby chat' },
    });
    this.listEl.addEventListener('scroll', () => {
      if (this.isNearBottom() && this.newMessagesBtn) {
        this.newMessagesBtn.hidden = true;
      }
    });

    const newMessagesBtn = el('button', {
      className: 'btn btn-secondary btn-xs chat-new-messages-btn',
      text: 'New messages ↓',
      attrs: { type: 'button' },
    });
    newMessagesBtn.hidden = true;
    newMessagesBtn.addEventListener('click', () => {
      this.scrollToBottom();
    });
    this.newMessagesBtn = newMessagesBtn;

    const form = el('form', { className: 'chat-input-form' });
    const input = el('input', {
      className: 'input input-sm chat-input',
      attrs: {
        type: 'text',
        maxlength: '500',
        placeholder: 'Send a message to lobby…',
        'aria-label': 'Lobby chat message',
      },
    });
    input.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter' && (e.isComposing || e.keyCode === 229)) {
        e.preventDefault();
      }
    });
    this.inputEl = input;

    const sendBtn = el('button', {
      className: 'btn btn-primary btn-sm',
      text: 'Send',
      attrs: { type: 'submit' },
    });

    form.append(input, sendBtn);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      this.props.onSendChat(text);
    });

    const header = el('div', { className: 'chat-popover-header' },
      el('div', { className: 'chat-popover-title-group' },
        el('h2', {
          className: 'panel-title',
          text: 'Lobby Chat',
          attrs: { id: 'lobby-chat-heading' },
        }),
        this.countEl,
      ),
      closeBtn,
    );

    const listWrap = el(
      'div',
      { className: 'chat-list-wrap' },
      this.listEl,
      newMessagesBtn,
    );

    this.popoverEl = el('section', {
      className: 'panel chat-popover',
      attrs: {
        id: 'lobby-chat-popover',
        'aria-labelledby': 'lobby-chat-heading',
        'aria-hidden': 'true',
      },
    },
      header,
      listWrap,
      form,
    );
    this.popoverEl.inert = !this.isOpen;

    this.fabIconEl = el('span', { className: 'chat-fab-icon' });
    this.fabLabelEl = el('span', { className: 'chat-fab-label', text: 'Chat' });
    this.unreadBadgeEl = el('span', {
      className: 'chat-unread-badge',
      text: '0',
      attrs: { 'aria-hidden': 'true' },
    });
    this.unreadBadgeEl.hidden = true;

    this.liveStatusEl = el('div', {
      className: 'visually-hidden chat-live-status',
      attrs: { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' },
    });

    this.fabBtn = el('button', {
      className: 'chat-fab',
      attrs: {
        type: 'button',
        'aria-expanded': 'false',
        'aria-controls': 'lobby-chat-popover',
        'aria-label': 'Open lobby chat',
      },
    },
      this.fabIconEl,
      this.fabLabelEl,
      this.unreadBadgeEl,
    );
    this.fabBtn.addEventListener('click', () => {
      this.setOpen(!this.isOpen);
    });

    this.root.append(this.popoverEl, this.liveStatusEl, this.fabBtn);
    this.syncOpenUi();
  }

  private setOpen(open: boolean): void {
    this.ensureBuilt();
    this.isOpen = open;
    if (open) {
      this.unreadCount = 0;
    }
    this.syncOpenUi();

    if (open) {
      this.scrollToBottom();
      window.requestAnimationFrame(() => {
        this.scrollToBottom();
        this.inputEl?.focus({ preventScroll: true });
      });
    }
  }

  private syncOpenUi(): void {
    if (this.popoverEl) {
      this.popoverEl.classList.toggle('is-open', this.isOpen);
      this.popoverEl.setAttribute('aria-hidden', String(!this.isOpen));
      this.popoverEl.inert = !this.isOpen;
    }

    const showUnread = !this.isOpen && this.unreadCount > 0;

    if (this.fabBtn) {
      this.fabBtn.classList.toggle('is-open', this.isOpen);
      this.fabBtn.setAttribute('aria-expanded', String(this.isOpen));
      this.fabBtn.setAttribute(
        'aria-label',
        this.isOpen
          ? 'Close lobby chat'
          : showUnread
            ? `Open lobby chat (${this.unreadCount} unread message${this.unreadCount === 1 ? '' : 's'})`
            : 'Open lobby chat',
      );
    }

    if (this.fabIconEl) {
      clearChildren(this.fabIconEl);
      this.fabIconEl.append(this.isOpen ? buildCloseSvg() : buildChatBubbleSvg());
    }

    if (this.fabLabelEl) {
      this.fabLabelEl.textContent = this.isOpen ? 'Close' : 'Chat';
    }

    if (this.unreadBadgeEl) {
      this.unreadBadgeEl.hidden = !showUnread;
      if (showUnread) {
        const display = this.unreadCount > 99 ? '99+' : String(this.unreadCount);
        this.unreadBadgeEl.textContent = display;
      }
    }

    if (this.liveStatusEl) {
      this.liveStatusEl.textContent = showUnread
        ? `${this.unreadCount} unread lobby chat message${this.unreadCount === 1 ? '' : 's'}`
        : '';
    }
  }

  render(messages: LobbyChatMessage[]): void {
    this.ensureBuilt();
    if (!this.listEl) return;

    if (messages.length === 0) {
      if (this.renderedIds.size > 0 || this.listEl.children.length === 0) {
        clearChildren(this.listEl);
        this.renderedIds.clear();
        this.renderedOrder = [];
        this.listEl.append(
          el('li', {
            className: 'chat-empty',
            text: 'No messages yet.',
          }),
        );
      }
      if (this.countEl) this.countEl.textContent = '0';
      if (this.newMessagesBtn) this.newMessagesBtn.hidden = true;
      this.hasInitializedHistory = true;
      return;
    }

    const wasNearBottom = this.isNearBottom();
    const prevIds = new Set(this.renderedOrder);

    // Only do a full sync when previously rendered IDs are no longer a prefix of `messages`.
    const needsFullSync =
      this.renderedOrder.length > 0 &&
      (messages.length < this.renderedOrder.length ||
        this.renderedOrder.some((id, idx) => messages[idx]?.id !== id));

    if (needsFullSync) {
      clearChildren(this.listEl);
      this.renderedIds.clear();
      this.renderedOrder = [];
    } else if (this.renderedIds.size === 0) {
      clearChildren(this.listEl);
    }

    let appendedCount = 0;
    let trulyNewCount = 0;
    for (const msg of messages) {
      if (!this.renderedIds.has(msg.id)) {
        this.listEl.append(this.buildMessageRow(msg));
        this.renderedIds.add(msg.id);
        this.renderedOrder.push(msg.id);
        appendedCount += 1;
        if (!prevIds.has(msg.id)) {
          trulyNewCount += 1;
        }
      }
    }

    if (this.countEl) {
      this.countEl.textContent = String(messages.length);
    }

    if (this.hasInitializedHistory && trulyNewCount > 0 && !this.isOpen) {
      this.unreadCount += trulyNewCount;
      this.syncOpenUi();
    }
    this.hasInitializedHistory = true;

    if (appendedCount > 0) {
      if (!this.isOpen || wasNearBottom) {
        this.scrollToBottom();
      } else if (trulyNewCount > 0 && this.newMessagesBtn) {
        this.newMessagesBtn.hidden = false;
      }
    }
  }

  appendMessage(msg: LobbyChatMessage): void {
    this.ensureBuilt();
    if (!this.listEl) return;
    if (this.renderedIds.has(msg.id)) return;

    const wasNearBottom = this.isNearBottom();

    if (this.renderedIds.size === 0) {
      clearChildren(this.listEl);
    }

    this.listEl.append(this.buildMessageRow(msg));
    this.renderedIds.add(msg.id);
    this.renderedOrder.push(msg.id);
    this.hasInitializedHistory = true;

    if (this.countEl) {
      this.countEl.textContent = String(this.renderedIds.size);
    }

    if (!this.isOpen) {
      this.unreadCount += 1;
      this.syncOpenUi();
    } else if (wasNearBottom) {
      this.scrollToBottom();
    } else if (this.newMessagesBtn) {
      this.newMessagesBtn.hidden = false;
    }
  }

  destroy(): void {
    window.removeEventListener('keydown', this.handleWindowKeyDown);
    clearChildren(this.root);
    this.popoverEl = null;
    this.listEl = null;
    this.countEl = null;
    this.inputEl = null;
    this.fabBtn = null;
    this.fabIconEl = null;
    this.fabLabelEl = null;
    this.unreadBadgeEl = null;
    this.liveStatusEl = null;
    this.newMessagesBtn = null;
    this.renderedIds.clear();
    this.renderedOrder = [];
  }

  private buildMessageRow(msg: LobbyChatMessage): HTMLLIElement {
    const timeStr = formatChatTimestamp(msg.timestamp);
    return el('li', { className: 'chat-message-row' },
      el('div', { className: 'chat-message-meta' },
        timeStr
          ? el('span', { className: 'chat-time', text: timeStr })
          : null,
        el('span', { className: 'chat-sender', text: msg.senderName }),
        msg.isHost
          ? el('span', { className: 'role-tag', text: 'HOST' })
          : null,
      ),
      el('p', { className: 'chat-text', text: msg.text }),
    );
  }
}
