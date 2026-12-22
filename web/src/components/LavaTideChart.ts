import { evaluateLavaLevelAtTime, type LavaTideTimeline } from '@within-reason/shared';
import { el } from '../dom.js';

export function plannerButton(text: string, click: () => void, selected?: boolean, disabled = false) {
  const button = el('button', { text, attrs: { type: 'button' } });
  if (selected !== undefined) button.setAttribute('aria-pressed', String(selected));
  if (disabled) button.setAttribute('disabled', '');
  button.addEventListener('click', click);
  return button;
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

function clock(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}

export class LavaTideChart {
  readonly root = el('section', { className: 'wl-tide' });
  private frame = 0;
  private speed = 10;
  private play = plannerButton('Play', () => this.frame ? this.pause() : this.start());
  private status = el('output');
  private cursor = svg('line', { y1: 0, y2: 90, class: 'wl-playhead' });
  private range = el('input', { attrs: { type: 'range', 'aria-label': 'Tide time', min: '0', step: 'any' } });
  private time = 0;
  private timeline!: LavaTideTimeline;
  private low = 0;
  private high = 0;

  constructor(private onScrub: (seconds: number) => void) {
    this.range.addEventListener('input', () => this.seek(Number(this.range.value)));
    const speeds = el('div', { className: 'wl-row' });
    const choices = [1, 10, 30].map(speed => plannerButton(speed + '×', () => {
      this.speed = speed;
      choices.forEach(button => button.setAttribute('aria-pressed', String(button.textContent === speed + '×')));
    }, speed === this.speed));
    speeds.append(...choices);
    this.root.append(el('div', { className: 'wl-row' }, el('strong', { text: 'Lava tide' }),
      this.status, this.play, speeds));
  }

  private graph = el('div', { className: 'wl-graph' });
  private jumps = el('div', { className: 'wl-row' });

  setTimeline(timeline: LavaTideTimeline, references: number[], time: number) {
    this.pause();
    this.timeline = timeline;
    const { durationSec, keyframes } = timeline;
    this.range.max = String(durationSec);
    const levels = keyframes.map(f => f.level);
    this.low = Math.min(...levels);
    this.high = Math.max(...levels);
    const x = (t: number) => 1000 * t / durationSec;
    const y = (level: number) => 82 - 74 * (level - this.low) / Math.max(1, this.high - this.low);
    const chart = svg('svg', { viewBox: '0 0 1000 90', preserveAspectRatio: 'none', role: 'img',
      'aria-label': 'Lava elevation over time, ' + this.low + ' to ' + this.high + ' elmos' });
    const points = keyframes.map(f => x(f.timeSec) + ',' + y(f.level)).join(' ');
    chart.append(svg('polygon', { points: '0,90 ' + points + ' 1000,90', fill: '#fa713a33' }));
    for (const level of references) {
      if (level >= this.low && level <= this.high)
        chart.append(svg('line', { x1: 0, x2: 1000, y1: y(level), y2: y(level),
          stroke: '#97aec4', 'stroke-dasharray': '5 5' }));
    }
    chart.append(svg('polyline', { points, fill: 'none', stroke: '#ff995e', 'stroke-width': 2 }), this.cursor);
    const scrub = (event: PointerEvent) => {
      const rect = chart.getBoundingClientRect();
      this.seek(durationSec * (event.clientX - rect.left) / rect.width);
    };
    chart.addEventListener('pointerdown', e => { chart.setPointerCapture(e.pointerId); scrub(e); });
    chart.addEventListener('pointermove', e => { if (chart.hasPointerCapture(e.pointerId)) scrub(e); });
    this.graph.replaceChildren(el('div', { className: 'wl-axis' },
      el('span', { text: this.high.toFixed(0) }), el('span', { text: this.low.toFixed(0) })), chart);
    this.jumps.replaceChildren(el('span', { text: 'Jump to' }));
    const seen = new Set<number>();
    for (const f of keyframes) {
      if (f.rate || seen.has(f.level)) continue;
      seen.add(f.level);
      const label = f.timeSec === 0 ? 'Start' : f.level === this.low ? 'Low' : f.level === this.high ? 'High' : 'Stage ' + (f.stageIndex + 1);
      this.jumps.append(plannerButton(label + ' (' + f.level + ')', () => this.seek(f.timeSec)));
    }
    if (!this.graph.parentNode) this.root.append(this.graph, this.range, this.jumps);
    this.seek(time);
  }

  private seek(time: number) {
    const duration = this.timeline.durationSec;
    this.time = Math.max(0, Math.min(duration, time));
    this.range.value = String(this.time);
    const x = String(1000 * this.time / duration);
    this.cursor.setAttribute('x1', x);
    this.cursor.setAttribute('x2', x);
    const { phase, rate, level } = evaluateLavaLevelAtTime(this.timeline, this.time);
    const label = phase === 'hold' ? (level === this.high ? 'Holding high' : level === this.low ? 'Holding low' : 'Holding')
      : (rate > 0 ? 'Rising +' : 'Falling ') + rate + '/s';
    this.status.textContent = clock(this.time) + ' / ' + clock(duration) + '  ·  ' + level.toFixed(1) + ' elmos  ·  ' + label;
    this.onScrub(this.time);
  }

  private start() {
    let last = performance.now();
    const tick = (now: number) => {
      this.seek((this.time + (now - last) * this.speed / 1000) % this.timeline.durationSec);
      last = now;
      this.frame = requestAnimationFrame(tick);
    };
    this.play.textContent = 'Pause';
    this.frame = requestAnimationFrame(tick);
  }

  pause() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.play.textContent = 'Play';
  }
}
