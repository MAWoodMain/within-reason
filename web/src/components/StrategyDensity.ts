import type { StrategyDensity } from '@within-reason/shared';
import { el } from '../dom.js';
import './strategy-density.css';

const labels = { hits: 'Combat', extractors: 'Extractors', buildings: 'All structures' };
type Layer = keyof typeof labels;
const clock = (s: number) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
function sectorOf(x: number, z: number, grid: number): 'NW' | 'NE' | 'SW' | 'SE' {
  const half = grid / 2;
  return ((z < half ? 'N' : 'S') + (x < half ? 'W' : 'E')) as 'NW' | 'NE' | 'SW' | 'SE';
}

function heatColor(strength: number): string {
  if (strength <= 0.5) {
    return `color-mix(in oklab, var(--sd-low), var(--sd-mid) ${Math.round(strength * 200)}%)`;
  }
  return `color-mix(in oklab, var(--sd-mid), var(--sd-high) ${Math.round((strength - 0.5) * 200)}%)`;
}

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
  const overlay = el('div', { className: 'sd-overlay', attrs: { role: 'group', 'aria-label': 'Map activity grid' } });
  overlay.style.gridTemplateColumns = overlay.style.gridTemplateRows = 'repeat(' + grid + ', 1fr)';
  overlay.style.setProperty?.('--grid-size', String(grid));
  if (!overlay.style.setProperty) (overlay.style as unknown as Record<string, string>)['--grid-size'] = String(grid);
  const board = el('div', { className: 'sd-board' }, terrain, overlay);
  board.style.aspectRatio = data.width + ' / ' + data.height;
  const slider = el('input', { attrs: { type: 'range', min: '0', max: String(windows.length - 1),
    step: '1', value: String(initial), 'aria-label': 'Minute of play' } });
  const period = el('strong');
  // Use one scale across time for each layer so rare events remain visible
  // and the same game count keeps its color while scrubbing.
  const legendMin = el('small', { text: '1 game' });
  const legendBar = el('span');
  const peakLabel = el('small');
  const caption = el('p', { attrs: { 'aria-live': 'polite' } });
  const counter = el('small');
  const inspectReadout = el('p', {
    className: 'sd-inspect',
    text: 'Select, hover, or focus a grid cell to inspect.',
    attrs: { role: 'status' },
  });
  const sectorSummary = el('p', { className: 'sd-sectors' });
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
    if (maximum <= 1) {
      legendMin.textContent = '1 game';
      legendBar.classList.add('is-single');
      peakLabel.hidden = true;
      peakLabel.textContent = '';
    } else {
      legendMin.textContent = '1 game';
      legendBar.classList.remove('is-single');
      peakLabel.hidden = false;
      peakLabel.textContent = maximum + ' games';
    }
    const event = layer === 'hits' ? 'Damage locations' :
      layer === 'extractors' ? 'Completed extractors' : 'Completed structures including extractors';
    caption.textContent = !w.games ? 'No games observed through this minute.' :
      !cells.length ? 'No ' + event.toLowerCase() + ' this minute.' :
      event + ' · Busiest cell in ' + peak + ' of ' + w.games + (w.games === 1 ? ' game.' : ' games.');

    const sectorCounts = { NW: 0, NE: 0, SW: 0, SE: 0 };
    for (const [x, z, count] of cells) {
      sectorCounts[sectorOf(x, z, grid)] += count;
    }
    const activeSectors = (Object.entries(sectorCounts) as Array<[string, number]>)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => `${name} ${count}`);
    sectorSummary.textContent = activeSectors.length
      ? 'Sectors (' + labels[layer].toLowerCase() + '): ' + activeSectors.join(' · ')
      : 'Sectors: no activity in this minute.';
    inspectReadout.textContent = cells.length
      ? 'Select, hover, or focus a grid cell to inspect.'
      : 'No active cells to inspect in this minute.';

    let selectedCell: HTMLButtonElement | undefined;
    overlay.replaceChildren(...cells.map(([x, z, count]) => {
      const sector = sectorOf(x, z, grid);
      const summary = `${sector} (${x + 1}, ${z + 1}) · ${count} of ${w.games} ${w.games === 1 ? 'game' : 'games'}`;
      const cell = el('button', {
        className: 'sd-cell',
        attrs: { type: 'button', title: count + ' / ' + w.games + ' games', 'aria-label': summary },
      });
      cell.style.gridColumn = String(x + 1);
      cell.style.gridRow = String(z + 1);
      const strength = maximum === 1 ? 1 : (count - 1) / (maximum - 1);
      cell.style.backgroundColor = heatColor(strength);
      cell.style.opacity = String(.44 + .56 * Math.sqrt(strength));
      const inspect = () => {
        selectedCell?.classList.remove('is-selected');
        selectedCell = cell;
        cell.classList.add('is-selected');
        inspectReadout.textContent = summary;
      };
      cell.addEventListener('mouseenter', inspect);
      cell.addEventListener('focus', inspect);
      cell.addEventListener('click', inspect);
      return cell;
    }));
  }
  slider.addEventListener('input', draw);
  draw();
  return el('div', { className: 'sd-layout' },
    el('div', {}, board, inspectReadout, sectorSummary, fallback),
    el('div', { className: 'sd-controls' },
      el('div', { className: 'sd-layers', attrs: { role: 'group', 'aria-label': 'Map layer' } },
        ...controls.map(c => c.button)),
      el('div', { className: 'sd-time' }, period, counter), slider,
      el('div', { className: 'sd-legend' }, legendMin, legendBar, peakLabel),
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
