import type { PrivacyDocument, PrivacyStatus, PrivacyVersion } from '@within-reason/shared';
import { accountRequest } from '../api.js';
import { el } from '../dom.js';
import { openModal } from '../modal.js';

let privacyDialogSeq = 0;

const message = (err: unknown) => err instanceof Error ? err.message : 'Please try again.';
const date = (time: number) => new Date(time).toLocaleString();

function button(text: string, primary = false) {
  return el('button', { className: primary ? 'btn btn-primary' : 'btn btn-secondary btn-sm', text, attrs: { type: 'button' } });
}

// The editor and player views share this intentionally small Markdown subset.
// All untrusted content becomes text nodes. No HTML, scripts, images or embeds.
export function renderMarkdown(markdown: string) {
  const article = el('article', { className: 'privacy-document policy-content' });
  let list: HTMLUListElement | undefined;
  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^(#{1,3}) /.exec(line);
    const bullet = /^[-*] /.test(line);
    if (!bullet) list = undefined;
    if (!line.trim()) continue;
    if (bullet && !list) article.append(list = el('ul'));
    const node = el(bullet ? 'li' : heading ? (['h1','h2','h3'] as const)[heading[1].length - 1] : 'p');
    (list ?? article).append(node);
    const text = line.slice(heading?.[0].length ?? (bullet ? 2 : 0));
    const inline = /\*\*([^*]+)\*\*|\[([^\[\]]+)\]\(((?:https:\/\/|mailto:)[^\s()]+)\)/gi;
    let offset = 0;
    for (const match of text.matchAll(inline)) {
      node.append(text.slice(offset, match.index));
      if (match[1]) node.append(el('strong', { text: match[1] }));
      else node.append(el('a', { text: match[2], attrs: {
        href: match[3], target: '_blank', rel: 'noopener noreferrer',
      } }));
      offset = match.index! + match[0].length;
    }
    node.append(text.slice(offset));
  }
  return article;
}

function metadata(policy: PrivacyVersion) {
  return el('div', { className: 'privacy-meta policy-status' },
    el('strong', { text: 'Version ' + policy.version + (policy.material ? ' · Material change' : '') }),
    el('span', { text: 'Effective ' + date(policy.effectiveAt) }),
    policy.adultsOnly && el('strong', { text: 'This service is for players aged 18 and over.' }),
    el('p', { text: policy.summary }),
  );
}

async function loadDocument(section: HTMLElement, policy: PrivacyVersion) {
  section.textContent = 'Loading policy…';
  try {
    const doc = await accountRequest<PrivacyDocument>('privacy/' + policy.version);
    section.replaceChildren(renderMarkdown(doc.markdown));
  } catch (err) {
    const retry = button('Retry');
    retry.onclick = () => void loadDocument(section, policy);
    section.replaceChildren(message(err), retry);
  }
}

export function privacyLink(policy: PrivacyVersion, label = 'Privacy & Data Policy') {
  const link = el('a', { text: label, className: 'privacy-link', attrs: { href: '/privacy' } });
  link.onclick = event => {
    event.preventDefault();
    const titleId = `privacy-dialog-title-${policy.version}-${++privacyDialogSeq}`;
    const body = el('div');
    const close = button('Close');
    const dialog = el('dialog', { className: 'panel privacy-dialog', attrs: { 'aria-labelledby': titleId } },
      el('div', { className: 'policy-toolbar' },
        el('h2', { text: label, attrs: { id: titleId } }), close), metadata(policy), body);
    const dispose = openModal(dialog, {
      panelOnly: true,
      trigger: link,
      onCancel: () => dispose(),
    });
    close.onclick = () => dispose();
    void loadDocument(body, policy);
  };
  return link;
}

export async function publicPrivacy(root: HTMLElement) {
  const pageTitle = 'Privacy & Data Policy';
  document.title = `${pageTitle} · Within Reason`;
  const panel = el('main', {
    className: 'panel policy-page',
    attrs: { id: 'main-content', tabindex: '-1' },
  },
    el('header', { className: 'policy-head' },
      el('a', { className: 'policy-home', attrs: { href: '/' } },
        el('img', { attrs: { src: '/icon-192.png', width: '34', height: '34', alt: '' } }),
        el('span', {}, 'Within ', el('span', { className: 'brand-title-accent', text: 'Reason' }))),
      el('nav', { attrs: { 'aria-label': 'Policies' } },
        el('a', { text: 'Privacy & data', attrs: { href: '/privacy', 'aria-current': 'page' } }),
        el('a', { text: 'Code signing', attrs: { href: '/code-signing.html' } }))),
    el('h1', { text: pageTitle }));
  root.replaceChildren(panel);
  try {
    const status = await accountRequest<PrivacyStatus>('privacy');
    if (!status.current && !status.upcoming) panel.append('No policy has been published.');
    for (const policy of [status.current, status.upcoming]) {
      if (!policy) continue;
      const body = el('div');
      panel.append(metadata(policy), body);
      void loadDocument(body, policy);
    }
  } catch (err) { panel.append(message(err)); }
}

export function watchPrivacy(
  initial: PrivacyStatus, controls: () => HTMLElement, inGame: () => boolean,
  header: HTMLElement,
) {
  let dialog: HTMLDialogElement | undefined;
  let disposeDialog: ((restoreFocus?: boolean) => void) | undefined;
  let shown = 0;
  let stopped = false;
  let busy = false;
  const closeDialog = () => {
    disposeDialog?.(false);
    disposeDialog = undefined;
    dialog = undefined;
  };
  const show = (status: PrivacyStatus) => {
    if (stopped) return;
    if (status.accountId !== initial.accountId) {
      window.location.reload();
      return;
    }
    const policy = status.current;
    const key = [policy?.version, status.upcoming?.version].join('/');
    if (header.dataset.version !== key) {
      header.replaceChildren();
      if (policy) header.append(privacyLink(policy, 'Privacy'));
      if (status.upcoming) header.append(privacyLink(status.upcoming, 'Upcoming policy'));
      header.dataset.version = key;
    }
    if (!policy || !status.required || inGame()) {
      closeDialog();
      return;
    }
    if (dialog && shown === policy.version &&
        Boolean(dialog.querySelector('.privacy-age')) === Boolean(policy.adultsOnly && !status.adultConfirmed)) return;
    closeDialog();
    shown = policy.version;
    const accept = button('Acknowledge and continue', true);
    const error = el('span', { className: 'account-error', attrs: { role: 'alert' } });
    const needAdult = policy.adultsOnly && !status.adultConfirmed;
    const adult = el('input', { attrs: { type: 'checkbox' } });
    if (needAdult) {
      accept.disabled = true;
      adult.onchange = () => { accept.disabled = !adult.checked; };
    }
    const modal = el('dialog', { className: 'panel privacy-dialog', attrs: { 'aria-labelledby': 'policy-title' } },
      el('h2', { text: 'Review our Privacy & Data Policy', attrs: { id: 'policy-title' } }),
      metadata(policy), privacyLink(policy, 'Read the full policy'),
      el('p', { text: 'By continuing, you acknowledge that this policy has been provided to you.' }),
      needAdult && el('label', { className: 'privacy-age' }, adult, ' I confirm I am 18 or older'),
      error, accept, controls());
    accept.onclick = async () => {
      accept.disabled = true;
      try {
        await accountRequest('account/privacy', {
          accountId: status.accountId, version: policy.version, digest: policy.digest,
          ...(needAdult && adult.checked ? { adultConfirmed: true } : {}),
        });
        if (dialog === modal) closeDialog();
      } catch (err) {
        error.textContent = message(err);
        accept.disabled = !!needAdult && !adult.checked;
        void refresh();
      }
    };
    dialog = modal;
    disposeDialog = openModal(modal, {
      panelOnly: true,
      blocking: () => true,
      onCancel: () => {},
    });
  };
  const refresh = async () => {
    if (busy || stopped || document.hidden || inGame()) return;
    busy = true;
    try { show(await accountRequest<PrivacyStatus>('privacy')); }
    catch { /* Retry on focus or the next interval. Writes remain gated on the server. */ }
    finally { busy = false; }
  };
  show(initial);
  const timer = window.setInterval(refresh, 15000);
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', refresh);
  return () => {
    stopped = true;
    header.replaceChildren();
    delete header.dataset.version;
    closeDialog();
    window.clearInterval(timer);
    window.removeEventListener('focus', refresh);
    document.removeEventListener('visibilitychange', refresh);
  };
}

type History = PrivacyStatus & { accounts: number; versions: (PrivacyVersion & { receipts: number })[] };

export class PrivacyAdmin {
  readonly root = el('section', { className: 'panel account-directory' });
  constructor() { void this.load(); }

  private async load() {
    this.root.textContent = 'Loading policies…';
    try {
      const history = await accountRequest<History>('admin/privacy');
      this.editor(history);
    } catch (err) { this.root.textContent = message(err); }
  }

  private editor(history: History) {
    const upload = el('input', { attrs: { type: 'file', accept: '.md,.txt,text/markdown,text/plain' } });
    const source = el('textarea', { className: 'input', attrs: { rows: '10', required: '', placeholder: '# Privacy & Data Policy' } });
    const summary = el('textarea', { className: 'input', attrs: { rows: '3', required: '', maxlength: '1000' } });
    const adultsOnly = el('input', { attrs: { type: 'checkbox' } });
    const material = el('input', { attrs: { type: 'checkbox' } });
    const effective = el('input', { className: 'input', attrs: { type: 'datetime-local' } });
    const publish = button('Publish policy', true);
    const preview = el('div');
    const error = el('span', { className: 'account-error', attrs: { role: 'alert' } });
    function update() {
      preview.replaceChildren(renderMarkdown(source.value));
      publish.disabled = !source.value.trim() || !summary.value.trim();
    }
    upload.onchange = async () => {
      const file = upload.files?.[0];
      if (!file) return;
      try {
        if (file.size > 131072) throw new Error('Choose a file up to 128 KiB.');
        source.value = await file.text();
        error.textContent = '';
        update();
      } catch (err) { error.textContent = message(err); }
    };
    source.oninput = () => update();
    summary.oninput = () => { publish.disabled = !source.value.trim() || !summary.value.trim(); };
    publish.onclick = async () => {
      const effectiveAt = effective.value ? new Date(effective.value).getTime() : undefined;
      if (!effective.validity.valid || (effectiveAt !== undefined && !Number.isFinite(effectiveAt))) {
        error.textContent = 'Check the effective date.';
        return;
      }
      const when = effectiveAt ? 'effective ' + date(effectiveAt) : 'effective immediately';
      if (!confirm('Publish this policy publicly now, ' + when + '? All accounts will need to acknowledge it when effective.' +
          (history.upcoming ? ' Immediate publication supersedes the scheduled policy.' : ''))) return;
      publish.disabled = true;
      try {
        await accountRequest('admin/privacy', {
          latest: history.versions[0]?.version ?? 0, summary: summary.value, markdown: source.value,
          material: material.checked, adultsOnly: adultsOnly.checked, effectiveAt,
        });
        await this.load();
      } catch (err) {
        error.textContent = message(err);
        update();
      }
    };
    adultsOnly.checked = !!history.current?.adultsOnly;
    const refresh = button('Refresh history');
    const discard = () => !source.value && !summary.value || confirm('Discard the unsaved policy draft?');
    refresh.onclick = () => { if (discard()) void this.load(); };
    this.root.replaceChildren(
      el('h3', { className: 'panel-title', text: 'Privacy & Data Policy' }),
      el('p', { text: 'Upload Markdown or paste it below. Use headings (# through ###), dash lists, **bold** and HTTPS or mailto links. All published versions are public and permanent.' }),
      el('label', {}, 'Upload a file (128 KiB maximum) ', upload),
      el('label', {}, 'Policy text', source),
      el('label', {}, 'What changed?', summary),
      el('label', {}, adultsOnly, ' Require players to confirm they are 18 or older. Existing confirmations carry over. No date of birth is requested.'),
      el('label', {}, material, ' Material change · Notify affected people before changing how you use their data. This service does not email updates.'),
      el('label', {}, 'Effective date (local time, blank for immediate publication)', effective),
      el('h3', { text: 'Preview' }), preview, error, publish,
      el('h3', { text: 'Publication history · ' + history.accounts + ' accounts' }), refresh,
    );
    update();
    if (!history.versions.length) this.root.append('No document published. Acknowledgements are off.');
    for (const policy of history.versions) {
      const restore = button('Load as new version');
      restore.onclick = async () => {
        if (!discard()) return;
        try {
          const doc = await accountRequest<PrivacyDocument>('privacy/' + policy.version);
          source.value = doc.markdown;
          summary.value = 'Restore version ' + policy.version;
          material.checked = policy.material;
          adultsOnly.checked = !!policy.adultsOnly;
          effective.value = '';
          update();
          source.focus();
        } catch (err) { error.textContent = message(err); }
      };
      const state = policy.version === history.current?.version ? 'Current' :
        policy.version === history.upcoming?.version ? 'Scheduled' : 'Superseded';
      this.root.append(el('div', { className: 'account-row' },
        metadata(policy),
        el('span', { text: state + ' · Published ' + date(policy.publishedAt) + ' · ' + policy.receipts + (policy.receipts === 1 ? ' acknowledgement' : ' acknowledgements') }),
        privacyLink(policy, 'Read version ' + policy.version), restore));
    }
  }
}
