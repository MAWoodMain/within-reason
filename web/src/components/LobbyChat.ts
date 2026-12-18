import type { LobbyChatMessage } from '@bar-resume/shared';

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

export class LobbyChat {
  private readonly root: HTMLElement;
  private readonly props: LobbyChatProps;

  private listEl: HTMLUListElement | null = null;
  private countEl: HTMLElement | null = null;
  private inputEl: HTMLInputElement | null = null;
  private renderedIds = new Set<string>();

  constructor(root: HTMLElement, props: LobbyChatProps) {
    this.root = root;
    this.props = props;
  }

  private ensureBuilt(): void {
    if (this.listEl && this.inputEl) return;

    clearChildren(this.root);
    this.renderedIds.clear();

    this.countEl = el('span', { className: 'ready-counter', text: '0' });
    this.listEl = el('ul', {
      className: 'chat-message-list',
      attrs: { role: 'log', 'aria-live': 'polite', 'aria-label': 'Lobby chat' },
    });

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

    const panel = el('section', {
      className: 'panel chat-panel',
      attrs: { 'aria-labelledby': 'lobby-chat-heading' },
    },
      el('div', { className: 'block-header' },
        el('h2', {
          className: 'panel-title',
          text: 'Lobby Chat',
          attrs: { id: 'lobby-chat-heading' },
        }),
        this.countEl,
      ),
      this.listEl,
      form,
    );

    this.root.append(panel);
  }

  render(messages: LobbyChatMessage[]): void {
    this.ensureBuilt();
    if (!this.listEl) return;

    if (messages.length === 0) {
      if (this.renderedIds.size > 0 || this.listEl.children.length === 0) {
        clearChildren(this.listEl);
        this.renderedIds.clear();
        this.listEl.append(
          el('li', {
            className: 'chat-empty',
            text: 'No messages yet.',
          }),
        );
      }
      if (this.countEl) this.countEl.textContent = '0';
      return;
    }

    // Check if current list matches prefix; if reset/replaced, rebuild list
    const needsFullSync =
      messages.length < this.renderedIds.size ||
      messages.some((m) => !this.renderedIds.has(m.id));

    if (needsFullSync && this.renderedIds.size > 0) {
      clearChildren(this.listEl);
      this.renderedIds.clear();
    } else if (this.renderedIds.size === 0) {
      clearChildren(this.listEl);
    }

    let appended = false;
    for (const msg of messages) {
      if (!this.renderedIds.has(msg.id)) {
        this.listEl.append(this.buildMessageRow(msg));
        this.renderedIds.add(msg.id);
        appended = true;
      }
    }

    if (this.countEl) {
      this.countEl.textContent = String(messages.length);
    }
    if (appended) {
      this.listEl.scrollTop = this.listEl.scrollHeight;
    }
  }

  appendMessage(msg: LobbyChatMessage): void {
    this.ensureBuilt();
    if (!this.listEl) return;
    if (this.renderedIds.has(msg.id)) return;

    if (this.renderedIds.size === 0) {
      clearChildren(this.listEl);
    }

    this.listEl.append(this.buildMessageRow(msg));
    this.renderedIds.add(msg.id);

    if (this.countEl) {
      this.countEl.textContent = String(this.renderedIds.size);
    }
    this.listEl.scrollTop = this.listEl.scrollHeight;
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
