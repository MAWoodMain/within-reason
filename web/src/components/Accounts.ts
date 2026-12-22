import { desktopDownloadPanel } from '../desktop.js';
import type { PlayerAccount } from '@within-reason/shared';
import { accountRequest } from '../api.js';
import { el } from '../dom.js';

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

export function renderSignIn(root: HTMLElement, invited: boolean) {
  let email = '';
  let challenge = '';
  let registration = '';
  const panel = el('section', { className: 'panel account-panel' });
  const desktop = desktopDownloadPanel('welcome');
  const wrapper = el('div', { className: 'account-page' }, panel);
  root.replaceChildren(wrapper);

  function render() {
    const enteringName = !!registration;
    const enteringCode = !!challenge && !registration;
    const offer = desktop && !challenge;
    wrapper.className = offer ? 'account-page with-desktop' : 'account-page';
    if (offer) wrapper.replaceChildren(desktop, panel);
    else wrapper.replaceChildren(panel);
    const title = enteringName ? 'Choose your player name' : enteringCode ? 'Check your email' : 'Sign in or sign up';
    const hint = enteringName
      ? 'Your name is visible to other players. It can be the same as someone else’s.'
      : enteringCode
        ? 'Enter the six-digit code sent to ' + email + '. It expires in 10 minutes.'
        : 'We’ll email you a one-time code. New players choose a name after verifying their email.';
    const label = enteringName ? 'Player name' : enteringCode ? 'Verification code' : 'Email address';
    const input = el('input', {
      className: 'input' + (enteringCode ? ' account-code' : ''),
      attrs: {
        id: 'account-field', required: '', 'aria-describedby': 'account-help',
        ...(enteringName ? { type: 'text', autocomplete: 'nickname', maxlength: '32', placeholder: 'Commander' }
          : enteringCode ? { type: 'text', autocomplete: 'one-time-code', inputmode: 'numeric', pattern: '[0-9]{6}', maxlength: '6', placeholder: '000000' }
          : { type: 'email', autocomplete: 'email', maxlength: '254', placeholder: 'you@example.com' }),
      },
    });
    if (!challenge) input.value = email;
    const submit = el('button', {
      className: offer ? 'btn btn-secondary' : 'btn btn-primary',
      text: enteringName ? 'Create account' : enteringCode ? 'Verify code' : 'Send code',
      attrs: { type: 'submit' },
    });
    const error = el('div', { className: 'account-error', attrs: { role: 'alert' } });
    const form = el('form', { className: 'stack-form' },
      el('span', { className: 'account-eyebrow', text: invited ? 'Lobby invitation' : offer ? 'Continue in browser' : 'Player account' }),
      el('h1', { text: title }),
      el('p', { className: 'field-hint', text: hint, attrs: { id: 'account-help' } }),
      el('div', { className: 'field' }, el('label', { className: 'field-label', text: label, attrs: { for: input.id } }), input),
      error, submit,
    );
    if (challenge) {
      const back = el('button', { className: 'btn btn-ghost btn-sm', text: 'Start over', attrs: { type: 'button' } });
      back.onclick = () => { challenge = registration = ''; render(); };
      if (enteringCode) {
        const resend = el('button', { className: 'btn btn-secondary btn-sm', text: 'Send another code', attrs: { type: 'button' } });
        resend.onclick = () => void run(true);
        form.append(el('p', { className: 'field-hint', text: 'Check spam or request another code after one minute.' }), resend);
      }
      form.append(back);
    }
    async function run(resend: boolean) {
      if (submit.disabled) return;
      const value = input.value.trim();
      if (!challenge) email = value;
      const controls = form.querySelectorAll('button, input');
      controls.forEach(c => c.setAttribute('disabled', ''));
      error.textContent = '';
      try {
        if (!challenge || resend) {
          const result = await accountRequest<{ challenge: string }>('account/code', { email });
          challenge = result.challenge;
          render();
          return;
        }
        if (enteringCode) {
          const result = await accountRequest<{ registration?: string }>('account/verify', { challenge, code: value });
          if (result.registration) {
            registration = result.registration;
            render();
            return;
          }
        } else {
          await accountRequest('account/register', { registration, name: value });
        }
        window.location.reload();
      } catch (err) {
        error.textContent = message(err);
        controls.forEach(c => c.removeAttribute('disabled'));
        input.focus();
      }
    }
    form.onsubmit = event => { event.preventDefault(); void run(false); };
    panel.replaceChildren(form);
    if (!offer || invited) input.focus({ preventScroll: true });
  }
  render();
}

export function accountControls(user: PlayerAccount) {
  const panel = el('details', { className: 'account-details' });
  const error = el('span', { className: 'account-error', attrs: { role: 'alert' } });
  const body = el('div', { className: 'account-options' },
    el('strong', { text: user.email }),
    el('span', { className: 'field-hint', text: 'Player ID ' + user.id }),
    el('span', { className: 'field-hint', text: 'You stay signed in for 30 days after login.' }),
    el('span', { text: user.can_host ? 'Hosting enabled' : 'Ask an admin for hosting access.' }),
  );
  for (const everywhere of [false, true]) {
    const button = el('button', { className: 'btn btn-secondary btn-sm', text: everywhere ? 'Sign out everywhere' : 'Sign out' });
    button.onclick = async () => {
      button.disabled = true;
      try {
        await accountRequest('account/logout', { everywhere });
        try { window.sessionStorage.removeItem('within-reason:room-tokens'); } catch { /* Storage disabled */ }
        window.location.replace('/');
      } catch (err) {
        error.textContent = message(err);
        button.disabled = false;
      }
    };
    body.append(button);
  }
  panel.append(el('summary', { className: 'btn btn-secondary btn-xs', text: 'Account' }), body);
  body.append(error);
  return panel;
}

export class AccountAdmin {
  readonly root = el('section', { className: 'panel account-directory' });
  constructor() { void this.load(); }

  private async load() {
    const search = el('input', { className: 'input', attrs: {
      type: 'search', placeholder: 'Find by name, email or player ID', 'aria-label': 'Find accounts',
    } });
    const list = el('div', { className: 'account-list', text: 'Loading accounts…' });
    const refresh = el('button', { className: 'btn btn-secondary btn-sm', text: 'Refresh' });
    refresh.onclick = () => void this.load();
    this.root.replaceChildren(
      el('h3', { className: 'panel-title', text: 'Account permissions' }),
      el('p', { className: 'field-hint', text: 'Names can repeat. Check the email or player ID before granting access. Hosting and admin access are independent.' }),
      el('div', { className: 'account-search' }, search, refresh), list,
    );
    try {
      const { accounts } = await accountRequest<{ accounts: PlayerAccount[] }>('admin/accounts');
      const update = () => {
        const query = search.value.toLowerCase().trim();
        const matches = accounts.filter(user =>
          [user.email, user.name, user.id].some(value => value.toLowerCase().includes(query)));
        list.replaceChildren(...matches.map(user => this.row(user)));
        if (!matches.length) list.textContent = accounts.length ? 'No matching accounts.' : 'No players have signed up yet.';
      };
      search.oninput = update;
      update();
    } catch (err) { list.textContent = message(err); }
  }

  private row(user: PlayerAccount) {
    const row = el('div', { className: 'account-row' },
      el('div', { className: 'account-identity' },
        el('strong', { text: user.name }), el('span', { text: user.email }),
        el('code', { className: 'field-hint', text: user.id })));
    const status = el('span', { attrs: { role: 'status' } });
    const save = el('button', { className: 'btn btn-primary btn-sm', text: 'Save' });
    save.disabled = true;
    function permission(key: 'can_host' | 'admin', label: string) {
      const field = el('input', { attrs: { type: 'checkbox', 'aria-label': label + ' for ' + user.email } });
      field.checked = user[key];
      field.onchange = () => {
        status.textContent = '';
        save.disabled = host.checked === user.can_host && admin.checked === user.admin;
      };
      row.append(el('label', {}, field, label));
      return field;
    }
    const host = permission('can_host', 'Can host');
    const admin = permission('admin', 'Admin');
    save.onclick = async () => {
      if (admin.checked !== user.admin && !window.confirm(
        (admin.checked ? 'Grant admin access to ' : 'Remove admin access from ') + user.email + '?',
      )) return;
      save.disabled = host.disabled = admin.disabled = true;
      try {
        const result = await accountRequest<{ account: PlayerAccount }>('admin/accounts/' + user.id,
          { can_host: host.checked, admin: admin.checked }, 'PATCH');
        Object.assign(user, result.account);
        status.textContent = 'Saved';
      } catch (err) {
        save.disabled = false;
        status.textContent = message(err);
      } finally { host.disabled = admin.disabled = false; }
    };
    row.append(save, status);
    return row;
  }
}
