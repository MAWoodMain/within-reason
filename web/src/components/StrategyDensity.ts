import type { StrategyDensity } from '@within-reason/shared';
import { el } from '../dom.js';
import './strategy-density.css';

const labels = { hits: 'Combat', extractors: 'Extractors', buildings: 'All structures' };
type Layer = keyof typeof labels;
const clock = (s: number) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');

function heatmap(data: StrategyDensity, filtered: boolean) {
  const { grid, windows } = data;
  if (!windows.some(w => w.games)) return el('p', { text: 'No complete minutes observed.' });
  let layer: Layer = windows.some(w => w.hits.length) ? 'hits' : 'extractors';
  // Start with the busiest observed minute rather than a blank combat map.
  const initial = windows.reduce((best, w, i) => w[layer].length > windows[best][layer].length ? i : best, 0);
  const terrain = el('img', { attrs: { alt: '', src:
    '/api/strategy-library/games/' + encodeURIComponent(data.gameId) + '/minimap' } });
  const fallback = el('small');
  terrain.addEventListener('error', () => {
    terrain.remove();
    fallback.textContent = 'Terrain unavailable · showing the coordinate grid';
  });
  const overlay = el('div', { className: 'sd-overlay', attrs: { 'aria-hidden': 'true' } });
  overlay.style.gridTemplateColumns = overlay.style.gridTemplateRows = 'repeat(' + grid + ', 1fr)';
  const board = el('div', { className: 'sd-board' }, terrain, overlay);
  board.style.aspectRatio = data.width + ' / ' + data.height;
  const slider = el('input', { attrs: { type: 'range', min: '0', max: String(windows.length - 1),
    step: '1', value: String(initial), 'aria-label': 'Minute of play' } });
  const period = el('strong');
  // Use one scale across time for each layer so rare events remain visible
  // and the same game count keeps its color while scrubbing.
  const peakLabel = el('small');
  const caption = el('p', { attrs: { 'aria-live': 'polite' } });
  const counter = el('small');
  const controls = (Object.keys(labels) as Layer[]).map(key => {
    const button = el('button', { text: labels[key], attrs: { type: 'button' } });
    button.addEventListener('click', () => { layer = key; draw(); });
    return { key, button };
  });
  function draw() {
    const w = windows[Number(slider.value)];
    const cells = w[layer];
    for (const { key, button } of controls) button.setAttribute('aria-pressed', String(key === layer));
    period.textContent = clock(w.start) + ' – ' + clock(w.end);
    slider.setAttribute('aria-valuetext', period.textContent);
    counter.textContent = w.games + (w.games === 1 ? ' observed game' : ' observed games');
    const peak = Math.max(0, ...cells.map(c => c[2]));
    const maximum = Math.max(1, ...windows.flatMap(window => window[layer].map(c => c[2])));
    peakLabel.textContent = maximum + (maximum === 1 ? ' game' : ' games');
    const event = layer === 'hits' ? 'Damage locations' :
      layer === 'extractors' ? 'Completed extractors' : 'Completed structures including extractors';
    caption.textContent = !w.games ? 'No games observed through this minute.' :
      !cells.length ? 'No ' + event.toLowerCase() + ' this minute.' :
      event + ' · Busiest cell in ' + peak + ' of ' + w.games + (w.games === 1 ? ' game.' : ' games.');
    overlay.replaceChildren(...cells.map(([x, z, count]) => {
      const cell = el('span', { attrs: { title: count + ' / ' + w.games + ' games' } });
      cell.style.gridColumn = String(x + 1);
      cell.style.gridRow = String(z + 1);
      const strength = maximum === 1 ? 1 : (count - 1) / (maximum - 1);
      cell.style.backgroundColor = 'color-mix(in srgb, var(--accent), var(--cortex) ' +
        Math.round(100 * (1 - strength)) + '%)';
      cell.style.opacity = String(.44 + .56 * Math.sqrt(strength));
      return cell;
    }));
  }
  slider.addEventListener('input', draw);
  draw();
  return el('div', { className: 'sd-layout' },
    el('div', {}, board, fallback),
    el('div', { className: 'sd-controls' },
      el('div', { className: 'sd-layers', attrs: { role: 'group', 'aria-label': 'Map layer' } },
        ...controls.map(c => c.button)),
      el('div', { className: 'sd-time' }, period, counter), slider,
      el('div', { className: 'sd-legend' }, el('small', { text: '1 game' }), el('span'), peakLabel),
      caption,
      el('small', { text: (filtered ? 'Only players linked to this strategy contribute. ' : 'Both sides contribute. ') +
        'Each game counts once per cell. Starts vary. Combat marks damage locations. Territory is unknown.' }),
    ));
}

export function strategyDensity(map: string, strategy?: string): HTMLElement {
  const body = el('div');
  const panel = el('details', { className: 'sl-density' },
    el('summary', {}, 'Map activity', el('small', { text: 'Combat and construction by minute' })), body);
  let started = false;
  async function load() {
    if (!panel.open || started) return;
    started = true;
    body.replaceChildren(el('p', { text: 'Loading map activity…' }));
    try {
      const query = new URLSearchParams({ map });
      if (strategy) query.set('strategy', strategy);
      const response = await fetch('/api/strategy-library/density?' + query);
      if (!response.ok) throw new Error();
      body.replaceChildren(heatmap(await response.json(), Boolean(strategy)));
    } catch {
      started = false;
      const retry = el('button', { className: 'btn btn-secondary', text: 'Retry', attrs: { type: 'button' } });
      retry.addEventListener('click', load);
      body.replaceChildren(el('p', { text: 'Map activity unavailable.' }), retry);
    }
  }
  panel.addEventListener('toggle', load);
  return panel;
}
