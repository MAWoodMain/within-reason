import type { StrategyGame, StrategyTimeline } from '@within-reason/shared';
import { el } from '../dom.js';
import './strategy-battlefield.css';

type Side = StrategyTimeline['players'][number];
type Position = { x: number; z: number };
type Layer = 'Buildings' | 'Mobiles' | 'Trails' | 'Combat';
const colors = ['#53ddff', '#ff8974', '#a7f370', '#f6c85f', '#d29bff', '#ff8cd9'];
const trailDashes = ['', '6 4', '2 3', '8 3 2 3'];
const outlineStrokes = ['#07101c', '#f8fafc', '#07101c', '#f8fafc'];
const clock = (seconds: number) => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
function sectorOf(x: number, z: number, width: number, height: number): 'NW' | 'NE' | 'SW' | 'SE' {
  const ns = z < height / 2 ? 'N' : 'S';
  const ew = x < width / 2 ? 'W' : 'E';
  return (ns + ew) as 'NW' | 'NE' | 'SW' | 'SE';
}
function svg(tag: string, attributes: Record<string, string | number>, title?: string) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  if (title) {
    node.setAttribute('data-inspect', title);
    const hint = svg('title', {});
    hint.textContent = title;
    node.append(hint);
  }
  return node;
}

// Use the most recent snapshot only. Never connect a route across an absent unit or a missing sample.
export function battlefieldFrame(side: Side, t: number) {
  const samples = side.samples.filter(s => s.seconds <= t && t - s.seconds < 35);
  const last = samples.at(-1);
  const current = last && t - last.seconds < 5 ? last : null;
  const paths: Position[][] = [];
  let previous = new Map<number, Position[]>();
  let time = -Infinity;
  for (const sample of samples) {
    if (sample.seconds - time !== 5) previous.clear();
    const next = new Map<number, Position[]>();
    function add(id: number, pos: Position) {
      const path = previous.get(id) ?? [];
      if (!path.length) paths.push(path);
      path.push(pos);
      next.set(id, path);
    }
    if (sample.commander) add(-1, sample.commander);
    for (const unit of sample.mobiles) add(unit.id, unit);
    previous = next;
    time = sample.seconds;
  }
  return {
    paths: paths.filter(path => path.length > 1),
    current,
    buildings: side.buildings.filter(b => b.seconds <= t && (b.lost == null || b.lost > t)),
    hits: side.hits.filter(h => h.seconds <= t && t - h.seconds < 30),
  };
}

function mount(host: HTMLElement, game: StrategyGame, data: StrategyTimeline, base: string) {
  const { width, height, observed } = data;
  const scale = Math.max(width, height) / 620;
  const terrain = el('img', { attrs: { alt: '' } });
  const status = el('small', { text: 'Loading terrain…' });
  terrain.addEventListener('load', () => { status.textContent = ''; });
  terrain.addEventListener('error', () => {
    terrain.hidden = true;
    status.textContent = 'Terrain unavailable · Showing map coordinates';
  });
  terrain.src = base + '/minimap';
  const overlay = svg('svg', { viewBox: '0 0 ' + width + ' ' + height, role: 'img',
    'aria-label': 'Observed unit positions and recent combat on ' + data.map });
  const board = el('div', { className: 'bf-board' }, terrain, overlay);
  board.style.aspectRatio = width + ' / ' + height;
  const readout = el('span', { className: 'bf-readout' });
  const slider = el('input', { attrs: { type: 'range', min: '0', max: String(observed), step: '1', 'aria-label': 'Simulation time' } });
  const stepBack = el('button', {
    className: 'btn btn-secondary btn-xs',
    text: '-5s',
    attrs: { type: 'button', 'aria-label': 'Step back 5 seconds' },
  });
  const play = el('button', {
    className: 'btn btn-primary btn-xs bf-play-btn',
    text: 'Play 10×',
    attrs: { type: 'button', 'aria-pressed': 'false' },
  });
  const stepForward = el('button', {
    className: 'btn btn-secondary btn-xs',
    text: '+5s',
    attrs: { type: 'button', 'aria-label': 'Step forward 5 seconds' },
  });
  const inspectReadout = el('p', {
    className: 'bf-inspect',
    text: 'Select any unit, building, or hit on the map to inspect.',
    attrs: { role: 'status' },
  });
  const sectorSummary = el('p', { className: 'bf-sectors' });
  const controls = el('div', { className: 'bf-layers', attrs: { role: 'group', 'aria-label': 'Battlefield layers' } });
  const enabled = new Set<Layer>(['Buildings', 'Mobiles', 'Trails', 'Combat']);
  for (const layer of enabled) {
    const toggle = el('input', { attrs: { type: 'checkbox' } });
    toggle.checked = true;
    toggle.addEventListener('change', () => {
      if (toggle.checked) enabled.add(layer);
      else enabled.delete(layer);
      draw();
    });
    controls.append(el('label', {}, toggle, layer));
  }

  overlay.addEventListener('click', (event) => {
    const target = event.target as Element | null;
    const inspected = target?.getAttribute?.('data-inspect')
      ?? target?.closest?.('[data-inspect]')?.getAttribute?.('data-inspect');
    if (inspected) inspectReadout.textContent = inspected;
  });

  const sides = data.players.map((side, index) => {
    const player = game.players.find(p => p.seat === side.seat)!;
    const color = colors[index % colors.length];
    const dash = trailDashes[index % trailDashes.length];
    const stroke = outlineStrokes[index % outlineStrokes.length];
    const counts = el('small');
    const faction = player.faction === 'arm' ? 'Armada' : player.faction === 'cor' ? 'Cortex' :
      player.faction === 'leg' ? 'Legion' : player.faction;
    const sideLabel = faction + ' · Seat ' + side.seat;
    const card = el('section', { className: 'bf-side' },
      el('strong', { text: sideLabel }), counts);
    card.style.borderColor = color;
    card.style.color = color;
    const milestones = [
      { name: 'Factory', t: player.factorySeconds },
      { name: 'First armed unit', t: player.armedSeconds },
      { name: 'First damage', t: player.damageSeconds },
    ];
    for (const { name, t } of milestones) {
      if (t == null || t > observed) continue;
      const jump = el('button', { attrs: { type: 'button', title: 'Jump to ' + name.toLowerCase() } },
        name, el('time', { text: clock(t) }));
      jump.addEventListener('click', () => { stop(); seek(Math.ceil(t)); });
      card.append(jump);
    }
    return { side, color, dash, stroke, sideLabel, counts, card };
  });

  let timer: number | undefined;
  let t = Math.min(180, observed);
  function stop() {
    if (timer !== undefined) window.clearInterval(timer);
    timer = undefined;
    play.textContent = 'Play 10×';
    play.setAttribute('aria-pressed', 'false');
  }
  function seek(seconds: number) {
    t = Math.max(0, Math.min(observed, seconds));
    slider.value = String(t);
    slider.setAttribute('aria-valuetext', clock(t));
    readout.textContent = clock(t) + ' / ' + clock(observed);
    draw();
  }
  function draw() {
    const trails = svg('g', { fill: 'none', 'stroke-width': 2 * scale, opacity: .8 });
    const units = svg('g', { 'stroke-width': 1.6 * scale });
    const combat = svg('g', { fill: 'none', 'stroke-width': 2 * scale });
    const sectorCounts = { NW: 0, NE: 0, SW: 0, SE: 0 };
    for (const { side, color, dash, stroke, sideLabel, counts } of sides) {
      const { paths, current, buildings, hits } = battlefieldFrame(side, t);
      const extractors = buildings.filter(b => b.role === 'economy.extractor').length;
      counts.textContent = extractors + (extractors === 1 ? ' extractor · ' : ' extractors · ') +
        (current ? current.mobiles.length : '—') + (current?.mobiles.length === 1 ? ' mobile' : ' mobiles');
      if (enabled.has('Trails')) {
        const dashArray = dash ? dash.split(' ').map(v => Number(v) * scale).join(' ') : '';
        for (const path of paths) {
          trails.append(svg('polyline', {
            points: path.map(p => p.x + ',' + p.z).join(' '),
            stroke: color,
            ...(dashArray ? { 'stroke-dasharray': dashArray } : {}),
          }));
        }
      }
      if (enabled.has('Buildings')) {
        for (const b of buildings) {
          sectorCounts[sectorOf(b.x, b.z, width, height)]++;
          const r = scale * (b.role.startsWith('factory.') ? 9 : b.role === 'economy.extractor' ? 6 : 4);
          const transform = b.role === 'economy.extractor' ? 'rotate(45 ' + b.x + ' ' + b.z + ')' : '';
          units.append(svg('rect', { x: b.x - r, y: b.z - r, width: r * 2, height: r * 2, transform, fill: color, stroke },
            sideLabel + ' · ' + b.unit + ' · completed ' + clock(b.seconds)));
        }
      }
      if (enabled.has('Mobiles') && current) {
        for (const m of current.mobiles) {
          sectorCounts[sectorOf(m.x, m.z, width, height)]++;
          units.append(svg('circle', { cx: m.x, cy: m.z, r: 4.5 * scale, fill: color, stroke },
            sideLabel + ' · ' + m.unit + ' · ' + clock(current.seconds)));
        }
        const c = current.commander;
        if (c) {
          sectorCounts[sectorOf(c.x, c.z, width, height)]++;
          units.append(svg('path', { transform: 'translate(' + c.x + ' ' + c.z + ') scale(' + scale + ')',
            d: 'M0 -11 L10 9 L0 5 L-10 9 Z', fill: color, stroke: '#fff', 'stroke-width': 1 },
            sideLabel + ' · Commander · ' + clock(current.seconds)));
        }
      }
      if (enabled.has('Combat')) {
        const combatDash = dash ? dash.split(' ').map(v => Number(v) * scale).join(' ') : '';
        for (const h of hits) {
          sectorCounts[sectorOf(h.x, h.z, width, height)]++;
          combat.append(svg('circle', {
            cx: h.x, cy: h.z, r: (7 + Math.min(17, Math.sqrt(h.amount))) * scale,
            stroke: color, opacity: 1 - .8 * (t - h.seconds) / 30,
            ...(combatDash ? { 'stroke-dasharray': combatDash } : {}),
          }, sideLabel + ' · ' + clock(h.seconds) + ' · ' + Math.round(h.amount) + ' damage to ' + h.target));
        }
      }
    }
    const activeSectors = (Object.entries(sectorCounts) as Array<[string, number]>)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => `${name} ${count}`);
    sectorSummary.textContent = activeSectors.length
      ? 'Sectors at ' + clock(t) + ': ' + activeSectors.join(' · ')
      : 'Sectors at ' + clock(t) + ': no visible markers.';
    overlay.replaceChildren(trails, units, combat);
  }
  slider.addEventListener('input', () => { stop(); seek(Number(slider.value)); });
  stepBack.addEventListener('click', () => { stop(); seek(t - 5); });
  stepForward.addEventListener('click', () => { stop(); seek(t + 5); });
  play.addEventListener('click', () => {
    if (timer !== undefined) return stop();
    if (t >= observed) seek(0);
    play.textContent = 'Pause';
    play.setAttribute('aria-pressed', 'true');
    timer = window.setInterval(() => {
      if (!host.isConnected) return stop();
      seek(t + 1);
      if (t >= observed) stop();
    }, 100);
  });
  host.replaceChildren(el('div', { className: 'bf-head' }, el('h3', { text: 'Battlefield' }), controls),
    el('div', { className: 'bf-layout' },
      el('div', {}, board, el('div', { className: 'bf-time' }, stepBack, play, stepForward, slider, readout), inspectReadout, sectorSummary, status),
      el('div', { className: 'bf-rail' }, ...sides.map(s => s.card),
        el('div', { className: 'bf-key' }, '■ Factory (large) · ◆ Extractor · ▪ Building · ● Mobile · ▲ Commander · ○ Combat damage'),
        el('small', { text: 'Trails join 5-second samples. Rings mark damage at the target, colored by attacker. Both show the last 30 seconds. A continuous front line cannot be inferred from these samples.' }))));
  seek(t);
  return stop;
}

export function attachBattlefield(details: HTMLDetailsElement, host: HTMLElement, summary: StrategyGame) {
  let pause: (() => void) | undefined;
  let loading = false;
  const base = '/api/strategy-library/games/' + encodeURIComponent(summary.id);
  async function load() {
    if (!details.open) return pause?.();
    if (loading || pause) return;
    loading = true;
    host.textContent = 'Loading battlefield…';
    try {
      const result = await fetch(base + '/timeline');
      if (!result.ok) throw new Error();
      pause = mount(host, summary, await result.json(), base);
    } catch {
      const retry = el('button', { className: 'btn btn-secondary btn-xs', text: 'Retry map' });
      retry.addEventListener('click', load);
      host.replaceChildren(el('p', { text: 'Battlefield data unavailable.' }), retry);
    } finally {
      loading = false;
    }
  }
  details.addEventListener('toggle', load);
}
