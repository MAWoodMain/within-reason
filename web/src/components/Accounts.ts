import { historyReview } from './HistoryReview.js';
import { privacyLink } from './Privacy.js';
import { PLAYER_NAME_STORAGE_KEY, savePlayerName } from '../cookies.js';
import { desktopDownloadPanel } from '../desktop.js';
import type { BarProfile, PlayerAccount, PrivacyStatus } from '@within-reason/shared';
import { accountRequest, ApiError } from '../api.js';
import { el } from '../dom.js';

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

export function renderSignIn(root: HTMLElement, invited: boolean, privacy?: PrivacyStatus) {
  let email = '';
  let challenge = '';
  let registration = '';
  const panel = el('section', { className: 'panel account-panel' });
  const desktop = desktopDownloadPanel('welcome');
  const wrapper = el('div', { className: 'account-page' }, panel);
  root.replaceChildren(wrapper);

  function render(savedName = '') {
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
    if (enteringName) input.value = savedName;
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
    const current = privacy?.current;
    const adult = el('input', { attrs: { type: 'checkbox', required: '' } });
    const acknowledge = el('input', { attrs: { type: 'checkbox', required: '' } });
    if (current) {
      form.insertBefore(el('div', { className: 'account-policy' },
        current.adultsOnly && el('strong', { text: 'This service is for players aged 18 and over.' }),
        privacyLink(current)), error);
      if (enteringName) {
        form.insertBefore(el('label', {}, acknowledge,
          ' I acknowledge that I have been provided with the Privacy & Data Policy (version ' + current.version + ').'), error);
        submit.disabled = true;
        if (current.adultsOnly) {
          form.insertBefore(el('label', {}, adult, ' I confirm I am 18 or older'), error);
        }
        acknowledge.onchange = adult.onchange = () => {
          submit.disabled = !acknowledge.checked || (!!current.adultsOnly && !adult.checked);
        };
      }
    }
    if (privacy?.upcoming) {
      form.insertBefore(privacyLink(privacy.upcoming, 'Upcoming policy · ' + new Date(privacy.upcoming.effectiveAt).toLocaleDateString()), error);
    }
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
            privacy = await accountRequest<PrivacyStatus>('privacy').catch(() => privacy);
            render();
            return;
          }
        } else {
          await accountRequest('account/register', {
            registration, name: value,
            privacy: current && acknowledge.checked ? {
              version: current.version, digest: current.digest,
              ...(current.adultsOnly && adult.checked ? { adultConfirmed: true } : {}),
            } : undefined,
          });
        }
        window.location.reload();
      } catch (err) {
        if (enteringName && err instanceof ApiError && err.status === 409) {
          const latest = await accountRequest<PrivacyStatus>('privacy').catch(() => null);
          if (latest && latest.current?.version !== current?.version) {
            privacy = latest;
            render(value);
            return;
          }
        }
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

function confirmDeletion(user: PlayerAccount) {
  const dialog = el('dialog', { className: 'account-delete panel', attrs: { 'aria-labelledby': 'delete-title' } });
  const error = el('span', { className: 'account-error', attrs: { role: 'alert' } });
  const status = el('p', { className: 'field-hint', attrs: { role: 'status' } });
  const send = el('button', { className: 'btn btn-secondary', text: 'Send deletion code', attrs: { type: 'button' } });
  const cancel = el('button', { className: 'btn btn-secondary', text: 'Cancel', attrs: { type: 'button' } });
  const confirm = el('button', { className: 'btn btn-danger', text: 'Permanently delete account' });
  const input = el('input', { className: 'input account-code', attrs: {
    inputmode: 'numeric', pattern: '[0-9]{6}', maxlength: '6', required: '', autocomplete: 'off',
    'aria-label': 'Six-digit deletion code',
  } });
  const form = el('form', {}, input, confirm);
  form.hidden = true;
  dialog.append(
    el('h2', { text: 'Delete account?', attrs: { id: 'delete-title' } }),
    el('strong', { text: user.email }),
    el('p', { text: 'This permanently removes your account, email address and permissions from the account database and signs you out on every device. You cannot undo this.' }),
    el('p', { className: 'field-hint', text: 'Match results remain. Older statistics, replays, reports and logs may still identify you. Email delivery records expire separately.' }),
    status, form, error, el('div', { className: 'delete-actions' }, cancel, send),
  );
  let challenge = '';
  cancel.onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  dialog.oncancel = event => { if (cancel.disabled) event.preventDefault(); };
  send.onclick = async () => {
    error.textContent = '';
    send.disabled = confirm.disabled = true;
    try {
      const result = await accountRequest<{ challenge: string }>('account/delete/code', { accountId: user.id });
      challenge = result.challenge;
      status.textContent = 'Enter the six-digit code we emailed you. It expires in 10 minutes.';
      send.textContent = 'Resend code';
      form.hidden = false;
      input.value = '';
      input.focus();
    } catch (err) {
      error.textContent = message(err);
    } finally { send.disabled = confirm.disabled = false; }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (!challenge || confirm.disabled) return;
    send.disabled = confirm.disabled = cancel.disabled = true;
    error.textContent = '';
    try {
      await accountRequest('account', { challenge, code: input.value }, 'DELETE');
      try {
        savePlayerName('');
        window.localStorage.removeItem(PLAYER_NAME_STORAGE_KEY);
        window.sessionStorage.removeItem('within-reason:room-tokens');
      } catch { /* Storage disabled */ }
      window.location.replace('/');
    } catch (err) {
      error.textContent = message(err);
      send.disabled = confirm.disabled = cancel.disabled = false;
      input.select();
    }
  };
  document.body.append(dialog);
  dialog.showModal();
}

function barUsernameForm(user: PlayerAccount, discoverOnLoad: boolean) {
  const input = el('input', { className: 'input', attrs: {
    type: 'text', maxlength: '32', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false',
  } });
  input.value = user.barUsername ?? '';
  const save = el('button', { className: 'btn btn-secondary btn-sm', text: 'Save', attrs: { type: 'submit' } });
  const status = el('span', { className: 'field-hint', attrs: { role: 'status' } });
  const info = el('span', { className: 'field-hint' });
  async function discover() {
    const name = user.barUsername;
    info.textContent = name ? 'Looking up BAR profile…' : '';
    if (!name) return;
    try {
      const profile = await accountRequest<BarProfile | null>('account/bar-profile', { accountId: user.id });
      if (user.barUsername !== name) return;
      info.textContent = profile?.playerId ? profile.name + ' · BAR #' + profile.playerId + ' · '
        : profile?.issue === 'missing' ? 'No unique BAR account found.' : 'BAR lookup unavailable.';
      if (profile?.playerId) info.append(el('a', { text: 'View career', attrs: { href: '/#history' } }));
    } catch {
      if (user.barUsername === name) info.textContent = 'BAR lookup unavailable.';
    }
  }
  if (discoverOnLoad) void discover();
  const form = el('form', { className: 'bar-username' },
    el('label', { text: 'BAR username (optional)' }, input), save,
    el('span', { className: 'field-hint', text: 'Unverified. Syncs public matches and skill for balancing. Clear and save to remove.' }),
    status, info,
  );
  input.oninput = () => { status.textContent = ''; };
  form.onsubmit = async event => {
    event.preventDefault();
    if (save.disabled) return;
    save.disabled = input.disabled = true;
    status.textContent = 'Saving…';
    try {
      const { barUsername } = await accountRequest<{ barUsername: string }>('account/bar-username', {
        accountId: user.id, barUsername: input.value,
      });
      input.value = barUsername;
      if (barUsername) user.barUsername = barUsername;
      else delete user.barUsername;
      status.textContent = barUsername ? 'BAR username saved.' : 'BAR username removed.';
      void discover();
    } catch (err) {
      status.textContent = message(err);
    } finally {
      save.disabled = input.disabled = false;
    }
  };
  return form;
}

export function accountControls(user: PlayerAccount, manage = false) {
  const panel = el('details', { className: 'account-details' });
  const error = el('span', { className: 'account-error', attrs: { role: 'alert' } });
  const body = el('div', { className: 'account-options' },
    el('strong', { text: user.email }),
    barUsernameForm(user, !manage),
    el('a', { text: 'Manage CLI access', attrs: { href: '/cli' } }),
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
  panel.append(el('summary', { className: 'btn btn-secondary btn-xs', text: manage ? 'Manage account or sign out' : 'Account' }), body);
  const remove = el('button', { className: 'btn btn-danger btn-sm', text: 'Delete account…' });
  remove.onclick = () => {
    panel.open = false;
    confirmDeletion(user);
  };
  body.append(remove, error);
  return panel;
}

export class AccountAdmin {
  readonly root = el('section', { className: 'panel account-directory' });
  constructor() { void this.load(); }

  private async load() {
    const reviews = el('div', { className: 'account-list' });
    void this.loadReviews(reviews);
    const search = el('input', { className: 'input', attrs: {
      type: 'search', placeholder: 'Find by name, email or player ID', 'aria-label': 'Find accounts',
    } });
    const list = el('div', { className: 'account-list', text: 'Loading accounts…' });
    const refresh = el('button', { className: 'btn btn-secondary btn-sm', text: 'Refresh' });
    refresh.onclick = () => void this.load();
    this.root.replaceChildren(
      el('h3', { className: 'panel-title', text: 'Account permissions' }),
      el('p', { className: 'field-hint', text: 'Names can repeat. Check the email or player ID before granting access. Hosting and admin access are independent.' }),
      el('div', { className: 'account-search' }, search, refresh), reviews, list,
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

  private async loadReviews(container: HTMLElement) {
    try {
      const { reviews } = await accountRequest<{ reviews: { id: string; deletedAt: number; matches: string[]; blocked?: string[]; pending?: string[] }[] }>('admin/account-deletions');
      if (!reviews.length) return;
      container.append(el('h4', { text: 'Deleted accounts · review linked replays, reports and analysis copies' }));
      for (const review of reviews) {
        const done = el('button', { className: 'btn btn-secondary btn-sm', text: 'Mark reviewed' });
        const row = el('div', { className: 'account-row' },
          el('span', { text: new Date(review.deletedAt).toLocaleString() }),
          el('code', { text: review.matches.join(', ') }), done);
        if (review.pending?.length || review.blocked?.length) {
          done.disabled = true;
          if (review.pending?.length) row.append(el('span', { text: 'Awaiting match completion or replay masking. Refresh to check progress.' }));
          if (review.blocked?.length) row.append(el('span', { className: 'account-error',
            text: 'Replay masking failed. Downloads are blocked until the operator checks ' + review.blocked.join(', ') + ' and restarts the server.',
          }));
        }
        done.onclick = async () => {
          done.disabled = true;
          try {
            await accountRequest('admin/account-deletions/' + review.id, {}, 'DELETE');
            row.remove();
            if (container.childElementCount === 1) container.replaceChildren();
          } catch (err) { done.disabled = false; done.textContent = message(err); }
        };
        container.append(row);
      }
    } catch (err) { container.textContent = message(err); }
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
    row.append(save, status, historyReview(user));
    return row;
  }
}
