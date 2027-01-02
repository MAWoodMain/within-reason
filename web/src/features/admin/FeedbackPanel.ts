import type { FeedbackView, IssueDetail, DevelopmentIssue } from '@within-reason/shared';
import { el } from '../../dom.js';
import { buildStatCard } from './summary.js';
import { formatTimestamp } from './format.js';
import { buildErrorAlert, confirmActionModal } from './confirmModal.js';
import './feedback.css';

const text = (value: string) => el('span', { className: 'field-hint', text: value });
const strong = (value: string) => el('strong', { text: value });
const row = (...items: HTMLElement[]) => el('div', { className: 'ops-row' }, ...items);
const panel = (label: string, ...items: HTMLElement[]) =>
  el('section', { className: 'panel ra-stack' }, el('h3', { className: 'panel-title', text: label }), ...items);
const link = (label: string, path: string) => el('a', { text: label, attrs: { href: '/admin/' + path } });
const github = 'https://github.com/MAWoodMain/within-reason/issues/';
const external = (label: string, path: string) =>
  el('a', { text: label, attrs: { href: github + path, target: '_blank', rel: 'noopener noreferrer' } });

function button(
  label: string,
  run: (btn: HTMLButtonElement) => void,
  disabled = false,
  tone: 'secondary' | 'primary' | 'danger' = 'secondary',
) {
  const b = el('button', {
    className: `btn btn-${tone} btn-sm`,
    text: label,
    attrs: { type: 'button' },
  });
  b.disabled = disabled;
  b.addEventListener('click', () => run(b));
  return b;
}

const time = (at: number) => formatTimestamp(at);
const badge = (issue: DevelopmentIssue) =>
  el('strong', { className: 'feedback-state state-' + issue.state, text: issue.state });

export class FeedbackPanel {
  readonly root = el('div', { className: 'ra-stack diag feedback' });
  private body = el('div', { className: 'ra-stack' });
  private status = el('span', { className: 'field-hint', attrs: { role: 'status' } });
  private errorSlot = el('div', { className: 'ra-stack' });
  private abort = new AbortController();
  private polling = false;
  private mutating = false;

  constructor(private tab: string, private id?: string) {
    this.root.append(
      row(
        button('Refresh', (btn) => void this.poll(btn)),
        link('Issues', 'feedback'),
        link('Release comparison', 'regressions'),
        this.status,
      ),
      this.errorSlot,
      this.body,
    );
    void this.poll();
  }

  destroy() {
    this.abort.abort();
  }

  private async api(path: string, body?: object) {
    const res = await fetch('/api/v1/monitor/feedback' + path, {
      signal: this.abort.signal,
      cache: 'no-store',
      ...(body && {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
    if (!res.ok) {
      throw Error(
        res.status === 409
          ? 'State changed or publication reserved. Refresh before retrying.'
          : res.status === 403
            ? 'Check monitor permissions.'
            : res.status === 400
              ? 'Check the number ranges.'
              : res.status === 404
                ? 'Issue unavailable.'
                : 'Could not reach the feedback service.',
      );
    }
    return res.json();
  }

  private async fetchAndRender(saved = false) {
    const before =
      typeof window !== 'undefined' ? new URLSearchParams(window.location?.search ?? '').get('before') : null;
    const data = await this.api(this.id ? '/' + this.id : before && /^\d+$/.test(before) ? '?before=' + before : '');
    if (this.abort.signal.aborted) return;
    this.errorSlot.replaceChildren();
    this.body.replaceChildren();
    if (this.id) this.detail(data);
    else if (this.tab === 'regressions') this.comparison(data);
    else this.list(data);
    this.status.textContent = (saved ? 'Saved · ' : 'Updated ') + time(Date.now()) + (data.writable ? '' : ' · Read only');
  }

  private showError(e: unknown) {
    if (this.abort.signal.aborted) return;
    this.status.textContent = '';
    this.errorSlot.replaceChildren(
      buildErrorAlert(e instanceof Error ? e.message : 'Feedback unavailable.', () => void this.poll()),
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

  private async mutate(body: object, btn: HTMLButtonElement, busyLabel = 'Saving…') {
    if (this.mutating || this.abort.signal.aborted) return;
    this.mutating = true;
    const orig = btn.textContent ?? '';
    btn.disabled = true;
    btn.textContent = busyLabel;
    this.status.textContent = busyLabel;
    this.errorSlot.replaceChildren();
    try {
      await this.api('', body);
      await this.fetchAndRender(true);
    } catch (e) {
      this.showError(e);
    } finally {
      this.mutating = false;
      btn.disabled = false;
      btn.textContent = orig;
    }
  }

  private list(v: FeedbackView) {
    this.body.append(
      el(
        'div',
        { className: 'admin-live-stats-grid' },
        buildStatCard('Detection', v.policy.enabled ? 'Enabled' : 'Paused'),
        buildStatCard('Retained issues', String(v.total)),
        buildStatCard('Release', v.comparison?.current ?? 'Collecting'),
      ),
      panel(
        'Private review queue',
        text('Issues stay private until a reviewer submits a GitHub draft.'),
        ...v.issues.map((i) =>
          el(
            'article',
            { className: 'feedback-card' },
            row(link('#' + i.id + ' · ' + i.title, 'feedback/' + i.id), badge(i)),
            text(i.evidence),
            row(
              text(i.build ?? 'Unknown build'),
              text('Last observed ' + time(i.lastSeen)),
              text('Occurrences · ' + i.occurrences),
              ...(i.github ? [external('GitHub #' + i.github, String(i.github))] : []),
            ),
          ),
        ),
        ...(!v.issues.length ? [text('No issues on this page. Check the comparison and recent incidents.')] : []),
        row(
          link('Review incidents', 'incidents'),
          ...(v.issues.length === 100 ? [link('Older issues →', 'feedback?before=' + v.issues.at(-1)!.id)] : []),
        ),
      ),
    );
  }

  private comparison(v: FeedbackView) {
    const c = v.comparison;
    const p = v.policy;
    const comparison = panel(
      'Matched release windows',
      text(v.checked ? 'Last check · ' + time(v.checked) : 'Waiting for a sample'),
    );
    if (c) {
      comparison.append(
        row(strong(c.previous + ' → ' + c.current), text(c.busy + ' occupied · ' + c.running + ' running')),
        text('Baseline, then two five-minute windows. Both windows must reach the threshold.'),
        el('div', { className: 'feedback-values' }, ...['Metric', 'Baseline', 'First', 'Latest'].map(text)),
      );
      for (const key of ['cpu', 'memory', 'failures'] as const) {
        const values = c.metrics[key];
        const alert = values.slice(1).every((n) => n >= values[0] + p[key]);
        const metricLabel = { cpu: 'CPU', memory: 'Memory', failures: 'Probe failures' }[key];
        comparison.append(
          el(
            'div',
            { className: 'feedback-values' + (alert ? ' flagged' : '') },
            el(
              'span',
              { className: 'feedback-metric-cell' },
              strong(metricLabel),
              alert ? el('span', { className: 'ra-badge is-bad', text: 'Threshold exceeded' }) : null,
            ),
            ...values.map((n) => strong(n + '%')),
          ),
        );
      }
      comparison.append(
        el('div', { className: 'feedback-values' }, text('Samples'), ...c.counts.map((n) => text(String(n)))),
      );
    } else {
      comparison.append(text(v.reason));
    }
    const enabled = el('input', { attrs: { type: 'checkbox' } });
    enabled.checked = p.enabled;
    const bounds: Record<'cpu' | 'memory' | 'failures' | 'repeat', [number, number, string]> = {
      cpu: [1, 100, 'CPU increase'],
      memory: [1, 100, 'Memory increase'],
      failures: [1, 100, 'Probe failure increase'],
      repeat: [2, 20, 'Incidents in 24 hours'],
    };
    const inputs = (['cpu', 'memory', 'failures', 'repeat'] as const).map((key) => {
      const [min, max, labelText] = bounds[key];
      const input = el('input', {
        className: 'input',
        attrs: { type: 'number', min: String(min), max: String(max), step: '1', value: String(p[key]) },
      });
      return { key, min, max, labelText, input, label: el('label', {}, labelText, input) };
    });
    this.body.append(
      comparison,
      panel(
        'Detection thresholds',
        el('label', {}, enabled, ' Automatically create private issues'),
        text('Increases are in percentage points. Pausing skips new events and leaves operational alerts running.'),
        el('div', { className: 'feedback-fields' }, ...inputs.map((i) => i.label)),
        row(
          button(
            'Save thresholds',
            (btn) => {
              const policyValues: Record<string, number> = {};
              for (const item of inputs) {
                const val = Number(item.input.value);
                if (!Number.isInteger(val) || val < item.min || val > item.max) {
                  this.errorSlot.replaceChildren(
                    buildErrorAlert(`${item.labelText} must be a whole number between ${item.min} and ${item.max}.`),
                  );
                  item.input.focus?.();
                  return;
                }
                policyValues[item.key] = val;
              }
              void this.mutate(
                {
                  action: 'policy',
                  revision: v.revision,
                  policy: { enabled: enabled.checked, ...policyValues },
                },
                btn,
                'Saving…',
              );
            },
            !v.writable,
            'primary',
          ),
          text('Notification cursor · ' + v.cursor),
        ),
      ),
    );
  }

  private detail({ issue: i, draft, history, writable }: IssueDetail) {
    const change = (action: string, btn: HTMLButtonElement, fields = {}, busyLabel = 'Saving…') =>
      void this.mutate({ action, id: i.id, revision: i.revision, ...fields }, btn, busyLabel);
    this.body.append(
      panel(
        '#' + i.id + ' · ' + i.title,
        row(badge(i), text('First observed ' + time(i.firstSeen)), text('Latest ' + time(i.lastSeen))),
        strong(i.evidence),
        row(
          text('Build · ' + (i.build ?? 'unknown')),
          text('Occurrences · ' + i.occurrences),
          ...(i.incident ? [link('Incident #' + i.incident, 'incidents/' + i.incident)] : []),
        ),
        row(
          ...['open', 'tracking', 'resolved', 'dismissed']
            .filter((s) => s !== i.state)
            .map((s) => button('Mark ' + s, (btn) => change(s, btn), !writable || !!i.reserved)),
        ),
      ),
    );
    const review = panel(
      'GitHub publication',
      text('This repository is public. Check the draft and look for an existing issue before submitting.'),
      el('div', { className: 'feedback-preview' }, strong(draft.title), el('p', { text: draft.body })),
    );
    if (i.github) {
      review.append(external('View GitHub issue #' + i.github, String(i.github)));
    } else if (writable) {
      if (i.reserved) {
        review.append(
          text('Reserved ' + time(i.reserved) + '. Check GitHub before retrying.'),
          row(
            external('Review draft on GitHub ↗', 'new?' + new URLSearchParams(draft)),
            button(
              'Release reservation',
              async (btn) => {
                const ok = await confirmActionModal({
                  title: 'Release publication reservation',
                  message: 'Confirm that no public GitHub issue was created for this draft?',
                  confirmLabel: 'Release reservation',
                  danger: true,
                  trigger: btn,
                });
                if (ok) change('release', btn, {}, 'Releasing…');
              },
              false,
              'danger',
            ),
          ),
        );
      } else if (['open', 'tracking'].includes(i.state)) {
        review.append(
          row(
            button('Reserve for publication', (btn) => change('reserve', btn, {}, 'Reserving…')),
            text('Reserving this draft does not publish it.'),
          ),
        );
      }
      const number = el('input', {
        className: 'input',
        attrs: { type: 'number', min: '1', step: '1', placeholder: 'Issue number', 'aria-label': 'GitHub issue number' },
      });
      review.append(
        row(
          number,
          button('Link existing issue', (btn) => {
            const num = Number(number.value);
            if (!Number.isInteger(num) || num < 1) {
              this.errorSlot.replaceChildren(
                buildErrorAlert('Enter a valid positive GitHub issue number before linking.'),
              );
              number.focus?.();
              return;
            }
            change('link', btn, { number: num }, 'Linking…');
          }),
        ),
      );
    }
    this.body.append(
      review,
      panel('Activity', ...history.map((h) => row(text(time(h.at)), strong(h.action), text(h.actor)))),
    );
  }
}
