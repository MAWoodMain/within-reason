import { capabilities, type AgentInfo, type AgentEvent, type PlayerAccount, type Scope } from '@within-reason/shared';
import { el } from '../../dom.js';
import { formatTimestamp } from './format.js';
import { buildErrorAlert, confirmActionModal } from './confirmModal.js';
import './agents.css';

const hint = (text: string) => el('p', { className: 'field-hint', text });
const heading = (text: string) => el('h3', { className: 'panel-title', text });
const date = (time: number) => formatTimestamp(time);
const row = (...nodes: HTMLElement[]) => el('div', { className: 'ops-row' }, ...nodes);
const panel = (...nodes: HTMLElement[]) => el('section', { className: 'panel agent-panel' }, ...nodes);

function button(
  text: string,
  run: (btn: HTMLButtonElement) => void,
  tone: 'secondary' | 'primary' | 'danger' = 'secondary',
  ariaLabel?: string,
) {
  const node = el('button', {
    text,
    className: `btn btn-sm btn-${tone}`,
    attrs: { type: 'button', ...(ariaLabel ? { 'aria-label': ariaLabel } : {}) },
  });
  node.addEventListener('click', () => run(node));
  return node;
}

function grants(allowed: Scope[], selected?: Scope[]) {
  const root = el('div', { className: 'ops-grid' });
  const entries = capabilities
    .filter(([key]) => allowed.includes(key))
    .map(([key, text, role, initial]) => {
      const input = el('input', { attrs: { type: 'checkbox' } });
      input.checked = selected ? selected.includes(key) : initial;
      root.append(el('label', {}, input, el('span', {}, text, el('small', { text: role + ' · ' + key }))));
      return { input, key };
    });
  return { root, read: () => entries.filter((e) => e.input.checked).map((e) => e.key) };
}

export class Agents {
  readonly root = el('div', { className: 'agent-stack' });
  private status = el('p', { className: 'field-hint', attrs: { role: 'status' } });
  private errorSlot = el('div', { className: 'agent-stack' });
  private devices = el('div', { className: 'agent-stack' });
  private abort = new AbortController();
  private endpoint: string;
  private loading = false;

  constructor(private page: string, user?: PlayerAccount) {
    this.endpoint = user ? 'cli' : 'admin/agents';
    if (user) {
      this.pair(user);
    } else {
      this.root.append(
        panel(
          row(
            heading(
              page === 'audit'
                ? 'Agent activity'
                : page === 'permissions'
                  ? 'Active permissions'
                  : 'Linked installations',
            ),
            button('Refresh', (btn) => void this.load(undefined, btn)),
          ),
          page === 'agents'
            ? el(
                'div',
                {},
                hint('Run wr auth login on your device. Each installation requires approval from its own account.'),
                el('a', { text: 'Connect a CLI with my account →', attrs: { href: '/cli' } }),
              )
            : hint(
                page === 'audit'
                  ? 'Newest first · Includes denied commands from known installations.'
                  : 'Only approved permissions are available. Clear all permissions to pause access. Additional grants require a new login.',
              ),
        ),
      );
    }
    this.root.append(this.status, this.errorSlot, this.devices);
    void this.load();
  }

  destroy() {
    this.abort.abort();
  }

  private async request<T>(path: string, body?: object): Promise<T> {
    const response = await fetch('/api/' + path, {
      method: body ? 'POST' : 'GET',
      credentials: 'same-origin',
      signal: this.abort.signal,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const textBody = await response.text();
    let parsed: Record<string, unknown> = {};
    if (textBody) {
      try {
        parsed = JSON.parse(textBody) as Record<string, unknown>;
      } catch {
        // Ignore non-JSON bodies
      }
    }
    if (!response.ok) {
      throw Error(
        typeof parsed.message === 'string'
          ? parsed.message
          : typeof parsed.error === 'string'
            ? parsed.error
            : `Request failed (${response.status})`,
      );
    }
    return parsed as T;
  }

  private error(error: unknown, retry?: () => void) {
    if (this.abort.signal.aborted) return;
    this.status.textContent = '';
    this.errorSlot.replaceChildren(
      buildErrorAlert(error instanceof Error ? error.message : 'Unable to complete request.', retry),
    );
  }

  private pair(user: PlayerAccount) {
    const code = el('input', {
      className: 'input',
      attrs: {
        placeholder: 'ABCD-EFGH',
        maxlength: '9',
        required: '',
        autocomplete: 'off',
        'aria-label': 'CLI code',
        autocapitalize: 'characters',
      },
    });
    const area = el('div', { className: 'agent-stack' });
    const submit = el('button', {
      className: 'btn btn-primary btn-sm',
      text: 'Review request',
      attrs: { type: 'submit' },
    });
    const form = el('form', { className: 'ra-actions' }, code, submit);
    area.append(form);
    this.root.append(
      panel(
        row(heading('Connect a CLI'), el('a', { text: 'Return to lobby', attrs: { href: '/' } })),
        el('strong', { text: 'Signed in as ' + user.name + ' · ' + user.email }),
        hint('Run wr auth login and enter the code shown on your own terminal. Never approve a code sent by someone else.'),
        area,
      ),
      heading('Your installations'),
    );
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      submit.disabled = true;
      submit.textContent = 'Checking…';
      this.status.textContent = '';
      this.errorSlot.replaceChildren();
      const value = code.value.trim();
      try {
        const request = await this.request<{ name: string; owner: string; allowed: Scope[] }>('cli', {
          action: 'inspect',
          code: value,
        });
        if (this.abort.signal.aborted) return;
        if (request.owner !== user.id) throw Error('Account changed. Reload this page.');
        const choices = grants(request.allowed);
        const days = el(
          'select',
          { className: 'input', attrs: { 'aria-label': 'Access duration' } },
          ...[30, 7, 1].map((n) => el('option', { attrs: { value: String(n) }, text: n === 1 ? '1 day' : n + ' days' })),
        );
        const decide = async (action: 'approve' | 'deny', btn: HTMLButtonElement) => {
          const scopes = choices.read();
          if (action === 'approve' && !scopes.length) {
            this.errorSlot.replaceChildren(buildErrorAlert('Select at least one permission.'));
            return;
          }
          const orig = btn.textContent ?? '';
          btn.disabled = true;
          btn.textContent = action === 'approve' ? 'Approving…' : 'Denying…';
          area.inert = true;
          try {
            await this.request('cli', { action, owner: user.id, code: value, scopes, days: Number(days.value) });
            if (this.abort.signal.aborted) return;
            area.replaceChildren(
              el('strong', { text: action === 'approve' ? 'Approved. Return to your terminal.' : 'Request denied.' }),
              button('Connect another device', () => {
                code.value = '';
                area.replaceChildren(form);
              }),
            );
            await this.load();
          } catch (error) {
            this.error(error);
          } finally {
            area.inert = false;
            btn.disabled = false;
            btn.textContent = orig;
          }
        };
        area.replaceChildren(
          row(el('strong', { text: request.name + ' · ' + value.toUpperCase() }), days),
          hint('Review each permission. Signing out everywhere also disconnects the CLI.'),
          choices.root,
          row(
            button('Deny', (btn) => void decide('deny', btn), 'danger'),
            button('Approve installation', (btn) => void decide('approve', btn), 'primary'),
          ),
        );
      } catch (error) {
        this.error(error);
      } finally {
        submit.disabled = false;
        submit.textContent = 'Review request';
      }
    });
  }

  private async load(before?: number, btn?: HTMLButtonElement) {
    if (this.loading || this.abort.signal.aborted) return;
    this.loading = true;
    const orig = btn?.textContent ?? '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Refreshing…';
    }
    this.status.textContent = 'Loading…';
    this.errorSlot.replaceChildren();
    try {
      if (this.page === 'audit') {
        const { events } = await this.request<{ events: (AgentEvent & { seq: number })[] }>(
          'admin/audit' + (before ? '?before=' + before : ''),
        );
        if (this.abort.signal.aborted) return;
        const list = panel(heading('Command history'));
        for (const e of events) {
          list.append(
            el(
              'div',
              { className: 'agent-event' },
              row(
                el('strong', { text: e.action }),
                el('span', { className: e.result >= 400 ? 'account-error' : 'field-hint', text: e.result + ' · ' + date(e.at) }),
              ),
              hint('Agent ' + (e.agent || '—') + ' · Actor ' + e.actor),
              e.detail && hint(e.detail),
            ),
          );
        }
        if (!events.length) list.append(hint('No events recorded.'));
        if (events.length === 100) {
          list.append(button('Older events', (moreBtn) => void this.load(events.at(-1)!.seq, moreBtn)));
        }
        this.devices.replaceChildren(list);
        this.status.textContent = '';
        return;
      }
      const { agents } = await this.request<{ agents: AgentInfo[] }>(this.endpoint);
      if (this.abort.signal.aborted) return;
      this.devices.replaceChildren(...agents.map((agent) => this.card(agent)));
      if (!agents.length) this.devices.append(panel(hint('No linked installations.')));
      this.status.textContent = '';
    } catch (error) {
      this.error(error, () => void this.load(before));
    } finally {
      this.loading = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = orig;
      }
    }
  }

  private card(agent: AgentInfo) {
    const edit = this.page === 'permissions';
    const choices = grants(agent.approved, agent.scopes);
    const card = panel(
      row(heading(agent.name), hint(agent.scopes.length + ' permissions · Expires ' + date(agent.expires))),
      hint('Agent ' + agent.id + (this.endpoint === 'cli' ? '' : ' · Owner ' + agent.owner)),
      hint(agent.lastUsed ? 'Last used ' + date(agent.lastUsed) : 'Awaiting first use'),
    );
    const update = async (action: string, btn: HTMLButtonElement) => {
      if (action === 'revoke') {
        const ok = await confirmActionModal({
          title: `Revoke ${agent.name}`,
          message: `Disconnect ${agent.name}? A new browser approval will be required to reconnect.`,
          confirmLabel: 'Revoke installation',
          danger: true,
          trigger: btn,
        });
        if (!ok) return;
      }
      const orig = btn.textContent ?? '';
      btn.disabled = true;
      btn.textContent = action === 'revoke' ? 'Revoking…' : 'Saving…';
      card.inert = true;
      this.errorSlot.replaceChildren();
      try {
        await this.request(this.endpoint, {
          action,
          id: agent.id,
          revision: agent.revision,
          scopes: choices.read(),
        });
        if (this.abort.signal.aborted) return;
        await this.load();
        this.status.textContent = action === 'revoke' ? 'Installation revoked.' : 'Permissions saved.';
      } catch (error) {
        this.error(error);
      } finally {
        card.inert = false;
        btn.disabled = false;
        btn.textContent = orig;
      }
    };
    if (edit) {
      card.append(
        choices.root,
        row(button('Save permissions', (btn) => void update('permissions', btn), 'primary', `Save permissions for ${agent.name}`)),
      );
    } else {
      card.append(
        row(
          hint(agent.scopes.join(' · ') || 'Paused'),
          button('Revoke', (btn) => void update('revoke', btn), 'danger', `Revoke ${agent.name}`),
        ),
      );
    }
    return card;
  }
}
