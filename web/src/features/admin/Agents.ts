import { capabilities, type AgentInfo, type AgentEvent, type PlayerAccount, type Scope } from '@within-reason/shared';
import { accountRequest } from '../../api.js';
import { el } from '../../dom.js';
import './agents.css';

const hint = (text: string) => el('p', { className: 'field-hint', text });
const heading = (text: string) => el('h3', { className: 'panel-title', text });
const date = (time: number) => new Date(time).toLocaleString();
const row = (...nodes: HTMLElement[]) => el('div', { className: 'ops-row' }, ...nodes);
const panel = (...nodes: HTMLElement[]) => el('section', { className: 'panel agent-panel' }, ...nodes);
function button(text: string, run: () => void, primary = false) {
  const node = el('button', { text, className: 'btn btn-sm ' + (primary ? 'btn-primary' : 'btn-secondary'), attrs: { type: 'button' } });
  node.onclick = run;
  return node;
}
function grants(allowed: Scope[], selected?: Scope[]) {
  const root = el('div', { className: 'ops-grid' });
  const entries = capabilities.filter(([key]) => allowed.includes(key)).map(([key, text, role, initial]) => {
    const input = el('input', { attrs: { type: 'checkbox' } });
    input.checked = selected ? selected.includes(key) : initial;
    root.append(el('label', {}, input, el('span', {}, text, el('small', { text: role + ' · ' + key }))));
    return { input, key };
  });
  return { root, read: () => entries.filter(e => e.input.checked).map(e => e.key) };
}

export class Agents {
  readonly root = el('div', { className: 'agent-stack' });
  private status = el('p', { className: 'field-hint', attrs: { role: 'status' } });
  private devices = el('div', { className: 'agent-stack' });
  private endpoint: string;
  constructor(private page: string, user?: PlayerAccount) {
    this.endpoint = user ? 'cli' : 'admin/agents';
    if (user) this.pair(user);
    else this.root.append(panel(row(heading(page === 'audit' ? 'Agent activity' : page === 'permissions' ? 'Active permissions' : 'Linked installations'),
      button('Refresh', () => void this.load())), page === 'agents'
      ? el('div', {}, hint('Run wr auth login on your device. Each installation requires approval from its own account.'),
        el('a', { text: 'Connect a CLI with my account →', attrs: { href: '/cli' } }))
      : hint(page === 'audit' ? 'Newest first · Includes denied commands from known installations.' :
        'Only approved permissions are available. Clear all permissions to pause access. Additional grants require a new login.')));
    this.root.append(this.status, this.devices);
    void this.load();
  }
  private error(error: unknown) {
    this.status.textContent = error instanceof Error ? error.message : 'Unable to complete request.';
  }
  private pair(user: PlayerAccount) {
    const code = el('input', { className: 'input', attrs: { placeholder: 'ABCD-EFGH', maxlength: '9',
      required: '', autocomplete: 'off', 'aria-label': 'CLI code', autocapitalize: 'characters' } });
    const area = el('div', { className: 'agent-stack' });
    const submit = el('button', { className: 'btn btn-primary btn-sm', text: 'Review request', attrs: { type: 'submit' } });
    const form = el('form', { className: 'ra-actions' }, code, submit);
    area.append(form);
    this.root.append(panel(row(heading('Connect a CLI'), el('a', { text: 'Return to lobby', attrs: { href: '/' } })),
      el('strong', { text: 'Signed in as ' + user.name + ' · ' + user.email }),
      hint('Run wr auth login and enter the code shown on your own terminal. Never approve a code sent by someone else.'), area),
      heading('Your installations'));
    form.onsubmit = async event => {
      event.preventDefault();
      submit.disabled = true;
      this.status.textContent = '';
      const value = code.value.trim();
      try {
        const request = await accountRequest<{ name: string; owner: string; allowed: Scope[] }>('cli', { action: 'inspect', code: value });
        if (request.owner !== user.id) throw Error('Account changed. Reload this page.');
        const choices = grants(request.allowed);
        const days = el('select', { className: 'input', attrs: { 'aria-label': 'Access duration' } },
          ...[30, 7, 1].map(n => el('option', { attrs: { value: String(n) }, text: n === 1 ? '1 day' : n + ' days' })));
        const decide = async (action: 'approve' | 'deny') => {
          const scopes = choices.read();
          if (action === 'approve' && !scopes.length) { this.status.textContent = 'Select at least one permission.'; return; }
          area.inert = true;
          try {
            await accountRequest('cli', { action, owner: user.id, code: value, scopes, days: Number(days.value) });
            area.replaceChildren(el('strong', { text: action === 'approve' ? 'Approved. Return to your terminal.' : 'Request denied.' }),
              button('Connect another device', () => { code.value = ''; area.replaceChildren(form); }));
            await this.load();
          } catch (error) { this.error(error); } finally { area.inert = false; }
        };
        area.replaceChildren(row(el('strong', { text: request.name + ' · ' + value.toUpperCase() }), days),
          hint('Review each permission. Signing out everywhere also disconnects the CLI.'), choices.root,
          row(button('Deny', () => void decide('deny')), button('Approve installation', () => void decide('approve'), true)));
      } catch (error) { this.error(error); } finally { submit.disabled = false; }
    };
  }
  private async load(before?: number) {
    this.status.textContent = '';
    try {
      if (this.page === 'audit') {
        const { events } = await accountRequest<{ events: (AgentEvent & { seq: number })[] }>('admin/audit' + (before ? '?before=' + before : ''));
        const list = panel(heading('Command history'));
        for (const e of events) list.append(el('div', { className: 'agent-event' },
          row(el('strong', { text: e.action }), el('span', { className: e.result >= 400 ? 'account-error' : 'field-hint',
            text: e.result + ' · ' + date(e.at) })), hint('Agent ' + (e.agent || '—') + ' · Actor ' + e.actor), e.detail && hint(e.detail)));
        if (!events.length) list.append(hint('No events recorded.'));
        if (events.length === 100) list.append(button('Older events', () => void this.load(events.at(-1)!.seq)));
        this.devices.replaceChildren(list);
        return;
      }
      const { agents } = await accountRequest<{ agents: AgentInfo[] }>(this.endpoint);
      this.devices.replaceChildren(...agents.map(agent => this.card(agent)));
      if (!agents.length) this.devices.append(panel(hint('No linked installations.')));
    } catch (error) { this.error(error); }
  }
  private card(agent: AgentInfo) {
    const edit = this.page === 'permissions';
    const choices = grants(agent.approved, agent.scopes);
    const card = panel(row(heading(agent.name), hint(agent.scopes.length + ' permissions · Expires ' + date(agent.expires))),
      hint('Agent ' + agent.id + (this.endpoint === 'cli' ? '' : ' · Owner ' + agent.owner)),
      hint(agent.lastUsed ? 'Last used ' + date(agent.lastUsed) : 'Awaiting first use'));
    const update = async (action: string) => {
      if (action === 'revoke' && !confirm('Disconnect ' + agent.name + '? A new browser approval will be required.')) return;
      card.inert = true;
      try {
        await accountRequest(this.endpoint, { action, id: agent.id, revision: agent.revision, scopes: choices.read() });
        await this.load();
        this.status.textContent = action === 'revoke' ? 'Installation revoked.' : 'Permissions saved.';
      } catch (error) { this.error(error); } finally { card.inert = false; }
    };
    if (edit) card.append(choices.root, row(button('Save permissions', () => void update('permissions'), true)));
    else card.append(row(hint(agent.scopes.join(' · ') || 'Paused'), button('Revoke', () => void update('revoke'))));
    return card;
  }
}
