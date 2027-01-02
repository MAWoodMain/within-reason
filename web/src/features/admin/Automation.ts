import { approvalNoteLimit, automationRules, type AutomationState, type Rule } from '@within-reason/shared';
import { el } from '../../dom.js';
import { buildStatCard } from './summary.js';
import { formatTimestamp } from './format.js';
import { buildErrorAlert, confirmActionModal } from './confirmModal.js';
import './automation.css';

const hint = (text: string) => el('span', { className: 'field-hint', text });
const link = (text: string, page: string) => el('a', { text, attrs: { href: '/admin/' + page } });
const row = (...items: HTMLElement[]) => el('div', { className: 'ops-row' }, ...items);
const panel = (name: string, ...items: HTMLElement[]) =>
  el('section', { className: 'panel ra-stack' }, el('h3', { className: 'panel-title', text: name }), ...items);

function button(
  text: string,
  onClick: (btn: HTMLButtonElement) => void,
  disabled = false,
  tone: 'secondary' | 'primary' | 'danger' = 'secondary',
  ariaLabel?: string,
) {
  const node = el('button', {
    text,
    className: `btn btn-sm btn-${tone}`,
    attrs: { type: 'button', ...(ariaLabel ? { 'aria-label': ariaLabel } : {}) },
  });
  node.disabled = disabled;
  node.addEventListener('click', () => onClick(node));
  return node;
}

type State = AutomationState & { offline: boolean; principal: string };
type Report = {
  findings: string[];
  comparison: { releases: { build: string; cpu: number; memory: number; disk: number; samples: number }[] };
};
export const automationPages = ['automation', 'rules', 'history', 'approvals', 'integrations'];

export class AutomationPanel {
  readonly root = el('div', { className: 'ra-stack diag auto-panel' });
  private status = el('span', { attrs: { role: 'status' }, className: 'field-hint' });
  private errorSlot = el('div', { className: 'ra-stack' });
  private body = el('div', { className: 'ra-stack' });
  private abort = new AbortController();
  private polling = false;
  private mutating = false;
  private limit = 30;

  constructor(private tab: string) {
    this.root.append(
      row(button('Refresh', (btn) => void this.poll(btn)), this.status),
      this.errorSlot,
      this.body,
    );
    void this.poll();
  }

  destroy() {
    this.abort.abort();
  }

  private async api(path: string, body?: object) {
    const res = await fetch('/api/v1/monitor/' + path, {
      cache: 'no-store',
      signal: this.abort.signal,
      ...(body && {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
    if (!res.ok) {
      throw Error(
        res.status === 409
          ? 'State changed or request already pending. Refresh and review.'
          : res.status === 403
            ? 'Permission denied. Approval requires a different account.'
            : 'Automation unavailable. Check your administrator login.',
      );
    }
    return res.json();
  }

  private async fetchAndRender(saved = false) {
    const s: State = await this.api('automation');
    if (this.abort.signal.aborted) return;
    this.errorSlot.replaceChildren();
    this.render(s);
    this.status.textContent =
      (saved ? 'Saved · ' : 'Updated ') +
      formatTimestamp(Date.now()) +
      (s.offline ? ' · Offline access. Only emergency stop is available.' : '');
    if (this.tab === 'automation') {
      const r: Report = await this.api('diagnose');
      if (this.abort.signal.aborted) return;
      this.body.append(
        panel(
          'Diagnostic findings',
          ...(r.findings.length ? r.findings : ['No warnings detected.']).map(hint),
          row(link('Health probes', 'diagnostics'), link('Investigate incidents', 'incidents')),
        ),
        panel(
          'Release comparison',
          hint('Averages across retained samples. Game load can differ between releases.'),
          ...r.comparison.releases.map((v) =>
            row(
              el('code', { text: v.build }),
              hint(v.samples + ' samples'),
              hint('CPU ' + v.cpu + '%'),
              hint('Memory ' + v.memory + '%'),
              hint('Disk ' + v.disk + '%'),
            ),
          ),
        ),
      );
    }
  }

  private showError(e: unknown) {
    if (this.abort.signal.aborted) return;
    this.status.textContent = '';
    this.errorSlot.replaceChildren(
      buildErrorAlert(e instanceof Error ? e.message : 'Request failed', () => void this.poll()),
    );
  }

  private async poll(btn?: HTMLButtonElement) {
    if (this.polling || this.mutating || this.abort.signal.aborted) return;
    this.polling = true;
    const orig = btn?.textContent ?? '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Refreshing…';
    }
    this.status.textContent = 'Checking…';
    try {
      await this.fetchAndRender(false);
    } catch (e) {
      this.showError(e);
    } finally {
      this.polling = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = orig;
      }
    }
  }

  private async mutate(body: object, btn?: HTMLButtonElement, busyLabel = 'Working…') {
    if (this.mutating || this.abort.signal.aborted) return;
    this.mutating = true;
    const orig = btn?.textContent ?? '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = busyLabel;
    }
    this.status.textContent = busyLabel;
    this.errorSlot.replaceChildren();
    try {
      await this.api('automation', body);
      await this.fetchAndRender(true);
    } catch (e) {
      this.showError(e);
    } finally {
      this.mutating = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = orig;
      }
    }
  }

  private render(s: State) {
    const pending = s.proposals.filter((p) => p.state === 'pending');
    const change = (action: string, fields: object = {}, btn?: HTMLButtonElement, busyLabel?: string) =>
      void this.mutate({ action, revision: s.revision, ...fields }, btn, busyLabel);
    const blocked = s.offline || s.stopped;
    const toggle = (key: Rule) =>
      row(
        el('span', { text: automationRules[key] }),
        button(
          s.rules[key] ? 'Disable' : 'Enable',
          (btn) => change('rule', { rule: key, enabled: !s.rules[key] }, btn, 'Saving…'),
          s.offline,
          'secondary',
          `${s.rules[key] ? 'Disable' : 'Enable'} ${automationRules[key]}`,
        ),
        el('strong', { text: s.rules[key] ? 'Enabled' : 'Disabled', className: s.rules[key] ? 'diag-ok' : '' }),
      );
    this.body.replaceChildren();
    if (this.tab === 'automation') {
      this.body.append(
        el(
          'div',
          { className: 'admin-live-stats-grid' },
          buildStatCard('Controller policy', s.stopped ? 'Stopped' : 'Enabled', s.stopped ? 'is-danger' : ''),
          buildStatCard('Pending approvals', String(pending.length)),
          buildStatCard('Policy revision', String(s.revision)),
        ),
        panel(
          'Automation controls',
          hint('Stopping cancels pending requests and pauses new actions. Running games continue. A switch or recovery in progress can finish.'),
          row(
            s.stopped
              ? button(
                  'Resume automation',
                  async (btn) => {
                    const ok = await confirmActionModal({
                      title: 'Resume automation',
                      message: 'Resume automated controller actions?',
                      confirmLabel: 'Resume automation',
                      trigger: btn,
                    });
                    if (ok) change('resume', {}, btn, 'Resuming…');
                  },
                  s.offline,
                  'primary',
                )
              : button('Emergency stop', (btn) => change('stop', {}, btn, 'Stopping…'), false, 'danger'),
            link('Recovery rules', 'automation/rules'),
            link('Review approvals', 'approvals'),
            link('Action history', 'automation/history'),
          ),
        ),
      );
    } else if (this.tab === 'rules') {
      this.body.append(
        panel(
          'Automatic recovery',
          hint('Changes take effect on the next controller check. The emergency stop takes priority.'),
          ...Object.keys(automationRules)
            .filter((k) => k !== 'mcp')
            .map((k) => toggle(k as Rule)),
        ),
        panel(
          'Safety limits',
          hint('Occupied workers are protected. Service recovery also requires the recovery setting. Transactional rollback remains active during a failed switch.'),
          row(
            link('Worker limits', 'infrastructure'),
            link('Settings snapshots', 'backups'),
            link('Deployment approval', 'releases'),
          ),
        ),
      );
    } else if (this.tab === 'history') {
      this.body.append(
        panel(
          'Recent actions',
          hint('Newest first · ' + s.history.length + ' retained records'),
          ...s.history.slice(0, this.limit).map((h) =>
            el(
              'div',
              { className: 'diag-event' },
              hint(formatTimestamp(h.at)),
              el('strong', { text: h.action }),
              hint(h.actor),
              el('span', { text: h.result }),
            ),
          ),
          ...(s.history.length > this.limit
            ? [
                button('Show more', () => {
                  this.limit += 30;
                  this.render(s);
                }),
              ]
            : []),
        ),
      );
    } else if (this.tab === 'approvals') {
      const note = el('textarea', {
        className: 'input',
        attrs: {
          maxlength: String(approvalNoteLimit),
          rows: '2',
          placeholder: 'What should change, why, and how will it affect players?',
        },
      });
      const request = (operation: 'backup' | 'lobby', btn: HTMLButtonElement) =>
        change('request', { operation, note: note.value.trim() || undefined }, btn, 'Requesting…');
      this.body.append(
        el(
          'details',
          { className: 'panel approval-request' },
          el('summary', { text: 'Request maintenance' }),
          el(
            'div',
            { className: 'ra-stack' },
            hint('A different administrator must approve within 15 minutes. Review the target before approving.'),
            el('label', {}, 'Note for reviewer (optional)', note),
            row(
              button('Request verified backup', (btn) => request('backup', btn), blocked),
              button('Request lobby restart', (btn) => request('lobby', btn), blocked),
            ),
          ),
        ),
        panel(
          'Approval queue',
          hint(pending.length + ' pending'),
          ...s.proposals.map((p) =>
            el(
              'div',
              { className: 'ra-stack agent-event' },
              row(el('strong', { text: '#' + p.id + ' · ' + p.action }), hint(p.state), hint(p.actor)),
              el(
                'div',
                { className: 'approval-note' },
                el('strong', { text: 'Requester note' }),
                el('p', { text: p.note ?? 'No note provided.' }),
              ),
              ...(p.sha ? [el('code', { text: p.sha + ' · revision ' + p.revision })] : []),
              ...(p.state === 'pending'
                ? [
                    row(
                      hint('Expires ' + formatTimestamp(p.expires)),
                      button(
                        'Approve',
                        async (btn) => {
                          const detailParts = [
                            p.sha ? `Build ${p.sha} · revision ${p.revision}` : '',
                            'Requester note: ' + (p.note ?? 'No note provided.'),
                          ].filter(Boolean);
                          const ok = await confirmActionModal({
                            title: `Approve ${p.action} request #${p.id}`,
                            message: `Confirm approval of ${p.action} request #${p.id} requested by ${p.actor}.`,
                            details: detailParts.join('\n'),
                            confirmLabel: 'Approve request',
                            trigger: btn,
                          });
                          if (ok) change('approve', { id: p.id }, btn, 'Approving…');
                        },
                        blocked || p.owner === s.principal,
                        'primary',
                        `Approve #${p.id} ${p.action}`,
                      ),
                      button(
                        'Deny',
                        (btn) => change('deny', { id: p.id }, btn, 'Denying…'),
                        blocked,
                        'danger',
                        `Deny #${p.id} ${p.action}`,
                      ),
                    ),
                  ]
                : [hint(p.reviewer ?? '')]),
            ),
          ),
        ),
      );
    } else {
      this.body.append(
        panel(
          'Model Context Protocol',
          toggle('mcp'),
          hint('Connect a local client using standard input and output. The adapter uses the current CLI login and checks permissions on each call.'),
          el('code', { text: 'wr mcp' }),
          hint('The switch controls the bundled adapter. Revoke a device to remove its API access.'),
          row(
            link('Linked devices', 'agents'),
            link('Manage permissions', 'agents/permissions'),
            link('Review audit', 'audit'),
          ),
        ),
      );
    }
  }
}
