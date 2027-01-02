import type { DirectorAction, DirectorGame, DirectorRequest } from '@within-reason/shared';
import { el } from '../../dom.js';
import { buildStatCard } from './summary.js';
import { formatTimestamp } from './format.js';
import { buildErrorAlert } from './confirmModal.js';

const labels: Record<DirectorAction, string> = {
  pause: 'Pause tuning',
  resume: 'Resume tuning',
  manual: 'Switch to manual',
  adaptive: 'Switch to adaptive',
  voteeasy: 'Vote too easy',
  votetough: 'Vote too tough',
  easier: '−5%',
  harder: '+5%',
  ease10: '−10%',
  raise10: '+10%',
};

const hpDeltas: Partial<Record<DirectorAction, number>> = {
  easier: -5,
  harder: 5,
  ease10: -10,
  raise10: 10,
};

const clampHp = (value: number) => Math.max(70, Math.min(130, value));
const hint = (text: string) => el('span', { className: 'field-hint', text });
const row = (...children: HTMLElement[]) => el('div', { className: 'ops-row' }, ...children);

export class DirectorPanel {
  readonly root = el('div', { className: 'ra-stack diag' });
  private status = el('span', { className: 'field-hint', attrs: { role: 'status' } });
  private alertSlot = el('div', { className: 'ra-stack' });
  private body = el('div', { className: 'ra-stack' });
  private abort = new AbortController();
  private timer?: number;
  private polling = false;
  private mutating = false;
  private sent?: DirectorRequest;
  private lastGames: DirectorGame[] | null = null;

  constructor() {
    this.root.append(
      hint('Client reports refresh every 5 seconds. Changes affect future enemy health only. The next wave stays as previewed.'),
      this.status,
      this.alertSlot,
      this.body,
    );
    if (typeof window !== 'undefined' && typeof window.setInterval === 'function') {
      this.timer = window.setInterval(() => void this.poll(), 5000);
    }
    void this.poll();
  }

  destroy() {
    if (this.timer !== undefined && typeof window !== 'undefined') {
      window.clearInterval?.(this.timer);
    }
    this.abort.abort();
  }

  private async fetchGames(): Promise<DirectorGame[]> {
    const response = await fetch('/api/admin/director', {
      signal: this.abort.signal,
      cache: 'no-store',
    });
    if (!response.ok) throw Error('Live director unavailable. Check admin access.');
    const { games } = (await response.json()) as { games: DirectorGame[] };
    return games;
  }

  private renderGames(games: DirectorGame[]) {
    this.lastGames = games;
    this.alertSlot.replaceChildren();
    const sent = this.sent;
    const latest = games.find((g) => g.attempt === sent?.attempt);
    this.status.textContent =
      sent && latest
        ? latest.revision > sent.revision
          ? 'Game reported revision ' + latest.revision + ' · ' + latest.reason
          : 'Sent ' + labels[sent.action] + ' · waiting for a new revision'
        : '';
    if (!latest || latest.revision > (sent?.revision ?? 0)) this.sent = undefined;
    this.body.replaceChildren(...games.map((game) => this.card(game)));
    if (!games.length) {
      this.body.append(
        el(
          'section',
          { className: 'panel ra-stack' },
          el('strong', { text: 'No games reporting' }),
          hint('In a co-op Tower Defense lobby, choose Live director → Observe only, Manual tuning or Adaptive tuning before starting.'),
        ),
      );
    }
  }

  private showError(error: unknown, retry: () => void) {
    if (this.abort.signal.aborted) return;
    const message = error instanceof Error ? error.message : 'Live director unavailable.';
    const prefix = this.lastGames?.length ? 'Showing last known state — ' : '';
    this.status.textContent = '';
    this.alertSlot.replaceChildren(buildErrorAlert(prefix + message, retry));
  }

  private async poll() {
    if (this.polling || this.mutating || this.abort.signal.aborted) return;
    this.polling = true;
    try {
      const games = await this.fetchGames();
      if (this.abort.signal.aborted) return;
      this.renderGames(games);
    } catch (error) {
      this.showError(error, () => void this.poll());
    } finally {
      this.polling = false;
    }
  }

  private async sendAction(change: DirectorRequest, button: HTMLButtonElement) {
    if (this.mutating || this.abort.signal.aborted) return;
    const originalText = button.textContent ?? '';
    this.mutating = true;
    button.disabled = true;
    button.textContent = 'Sending…';
    this.alertSlot.replaceChildren();
    try {
      const sent = await fetch('/api/admin/director', {
        signal: this.abort.signal,
        cache: 'no-store',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(change),
      });
      if (!sent.ok) {
        throw Error(
          sent.status === 409
            ? 'Game changed. Check the latest report.'
            : 'Could not send request.',
        );
      }
      this.sent = change;
      const games = await this.fetchGames();
      if (this.abort.signal.aborted) return;
      this.renderGames(games);
    } catch (error) {
      this.showError(error, () => void this.poll());
    } finally {
      this.mutating = false;
      button.disabled = false;
      button.textContent = originalText;
    }
  }

  private card(game: DirectorGame) {
    const { attempt, wave, revision } = game;
    const seconds = Math.max(0, Math.floor((Date.now() - game.at) / 1000));
    const mode = game.stopped
      ? 'Stopped by player'
      : game.paused
        ? 'Paused'
        : game.automatic
          ? 'Adaptive'
          : game.mode === 'observe'
            ? 'Observe only'
            : 'Manual';
    const card = el(
      'section',
      { className: 'panel ra-stack' },
      row(
        el('h3', { className: 'panel-title', text: 'Co-op TD · ' + attempt.slice(0, 8) }),
        el('strong', { text: mode }),
        hint((seconds > 15 ? 'Stale · ' : '') + seconds + 's ago · revision ' + revision),
      ),
      row(
        buildStatCard(game.state === 'PREP' ? 'Waves cleared' : 'Wave', String(wave)),
        buildStatCard('Lives', game.lives + ' / ' + game.maxLives),
        buildStatCard('Enemies left', String(game.creeps)),
        buildStatCard('HP from wave ' + Math.max(1, game.effective), game.percent + '%'),
      ),
    );
    const pressure = game.pressure;
    if (pressure?.expected) {
      card.append(
        el('strong', { text: 'Wave ' + wave + ' pressure' }),
        row(
          buildStatCard('Time / expected', pressure.seconds + 's / ' + pressure.expected + 's'),
          buildStatCard('Furthest along route', pressure.furthest + '%'),
          buildStatCard('Peak DPS / needed', pressure.peakDps + ' / ' + pressure.requiredDps),
          buildStatCard('Opening metal', String(pressure.startingMetal)),
        ),
        hint(
          'Votes · ' +
            pressure.easy +
            ' too easy · ' +
            pressure.tough +
            ' too tough' +
            (pressure.operatorVoted
              ? ' · Operator vote recorded'
              : ' · Admins and agents share one vote per wave'),
        ),
      );
    }
    if (game.available.length) {
      card.append(
        hint('Target HP stays between 70% and 130%. Wait two waves or 120 game seconds between adjustments.'),
        row(
          ...game.available.map((action) => {
            const delta = hpDeltas[action];
            const targetHp = delta !== undefined ? clampHp(game.percent + delta) : null;
            const atLimit = targetHp !== null && targetHp === game.percent;
            const labelText =
              targetHp !== null
                ? `${labels[action]} → ${targetHp}%`
                : labels[action];
            const button = el('button', {
              className: 'btn btn-secondary btn-sm',
              text: labelText,
              attrs: {
                type: 'button',
                'aria-label':
                  targetHp !== null
                    ? `${labels[action]} to ${targetHp}% HP for game ${attempt.slice(0, 8)}`
                    : `${labels[action]} for game ${attempt.slice(0, 8)}`,
              },
            });
            button.disabled = atLimit;
            button.addEventListener('click', () => {
              void this.sendAction({ attempt, wave, revision, action }, button);
            });
            return button;
          }),
        ),
      );
    }
    const recent = game.history.filter(
      (s, i, a) => i === 0 || s.revision !== a[i - 1].revision || s.wave !== a[i - 1].wave,
    );
    card.append(
      el('strong', { text: 'Recent reports' }),
      ...recent.slice(-5).reverse().map((s) =>
        row(
          hint(formatTimestamp(s.at)),
          el('span', { text: 'Wave ' + s.wave + ' · ' + s.lives + ' lives' }),
          hint(
            'Target ' +
              s.percent +
              '% · ' +
              s.reason +
              (s.pressure?.expected
                ? ' · ' + s.pressure.seconds + 's · ' + s.pressure.furthest + '% along route'
                : ''),
          ),
        ),
      ),
    );
    return card;
  }
}
