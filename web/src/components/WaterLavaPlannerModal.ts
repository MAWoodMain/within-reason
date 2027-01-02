import { openModal } from '../modal.js';
import './water-lava-planner.css';
import {
  buildWaterLavaModOptionUpdates, computeAreaStatsFromHistogram, prepareStartboxFloodSummaries,
  computeWaterLevelForFloodFraction, detectWaterLavaWarnings, evaluateLavaLevelAtTime,
  isLavaEffectivelyActive, isNativeLavaMap, isUnitClassPassableAtDepth,
  parseWaterLavaDraftFromModOptions, resolveLavaTideSchedule, simulateLavaTideTimeline,
  type CustomAllyTeamConfig, type LavaTideTimeline, type MapTerrainMetadata,
  type WaterLavaDraftState, type WaterUnitFilterId, WATER_LAVA_MODOPTION_KEYS,
} from '@within-reason/shared';
import { ALLY_BOX_COLORS, polygonCentroid } from '../customLobbyLogic.js';
import { el } from '../dom.js';
import { captureFocus, restoreFocus } from '../features/lobby/focusGuard.js';
import { computeMinimapViewport } from '../previewLogic.js';
import { LavaTideChart, plannerButton as button } from './LavaTideChart.js';
import { WaterLavaCanvasRenderer, sampleHeightAtNormalized, type HeightmapSampleGrid } from './WaterLavaCanvasRenderer.js';

export interface WaterLavaPlannerModalProps {
  mapName: string;
  mapDisplayName: string;
  mapWidth: number;
  mapHeight: number;
  allyTeams: CustomAllyTeamConfig[];
  isFfa: boolean;
  modOptions: Record<string, string>;
  terrain: MapTerrainMetadata | null;
  terrainLoading: boolean;
  heightmapLoading?: boolean;
  minimapImage: HTMLImageElement | null;
  heightmapImage: HTMLImageElement | null;
  sampleGrid: HeightmapSampleGrid | null;
  canEdit: boolean;
  onApply: (updates: Record<string, string | null>) => void;
  onClose: () => void;
}

const filters: Record<WaterUnitFilterId, string> = {
  all: 'All', bots_tanks: 'Bots / Tanks', ticks: 'Ticks', ships: 'Ships', subs: 'Subs', amphib_hover: 'Amphib / Hover',
};
const row = (...nodes: HTMLElement[]) => el('div', { className: 'wl-row' }, ...nodes);
const caption = (text: string) => el('span', { text, className: 'wl-caption' });
type NumericKey = 'waterLevel' | 'lowLevel' | 'highLevel' | 'lowDwell' | 'highDwell';

export class WaterLavaPlannerModal {
  private props!: WaterLavaPlannerModalProps;
  private dialog?: HTMLDialogElement;
  private disposeModal?: ReturnType<typeof openModal>;
  private draft!: WaterLavaDraftState;
  private renderer?: WaterLavaCanvasRenderer;
  private chart?: LavaTideChart;
  private timeline!: LavaTideTimeline;
  private controls!: HTMLElement;
  private warning!: HTMLElement;
  private stats!: HTMLElement;
  private readout!: HTMLElement;
  private map!: HTMLCanvasElement;
  private overlay!: HTMLCanvasElement;
  private observer?: ResizeObserver;
  private showBoxes = true;
  private filter: WaterUnitFilterId = 'all';
  private time = 0;
  private peak = 0;
  private floodAt?: ReturnType<typeof prepareStartboxFloodSummaries>;
  private clearTweakLava = false;
  private enableMapDeform = false;
  private cursor?: { x: number; y: number };
  private syncInputs: Array<() => void> = [];

  isOpen() { return !!this.dialog; }

  open(props: WaterLavaPlannerModalProps) {
    this.close();
    this.props = props;
    this.reset(props.modOptions);
    const dialog = this.dialog = el('dialog', { className: 'wl-modal',
      attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Water / Lava Planner' } });
    this.layout();
    this.disposeModal = openModal(dialog, { panelOnly: true, onCancel: () => this.close() });
    dialog.querySelector<HTMLElement>('.wl-modal-heading')?.focus?.({ preventScroll: true });
    this.paint();
  }

  close() {
    if (!this.dialog) return;
    this.chart?.pause();
    this.observer?.disconnect();
    this.renderer?.destroy();
    this.renderer = undefined;
    this.disposeModal?.();
    this.disposeModal = undefined;
    this.dialog = undefined;
    this.props.onClose();
  }

  updateContext(patch: Partial<WaterLavaPlannerModalProps>) {
    if (!this.dialog) return;
    const old = this.props;
    const next = this.props = { ...old, ...patch };
    if (old.mapName !== next.mapName) this.reset(next.modOptions);
    else {
      const changed = [...WATER_LAVA_MODOPTION_KEYS, 'disablemapdamage'].some(k => old.modOptions[k] !== next.modOptions[k]);
      if (changed || old.terrain !== next.terrain) {
        // Rebase untouched fields on incoming lobby settings, preserving local exploration.
        const previous = parseWaterLavaDraftFromModOptions(old.modOptions, old.terrain);
        const incoming = parseWaterLavaDraftFromModOptions(next.modOptions, next.terrain);
        for (const key of Object.keys(previous) as (keyof WaterLavaDraftState)[]) {
          if (this.draft[key] === previous[key]) Object.assign(this.draft, { [key]: incoming[key] });
        }
        if (next.terrain?.voidWater) this.draft.lava = false;
        if (isNativeLavaMap(next.terrain)) this.draft.lava = true;
      } else if (next.canEdit === old.canEdit && next.sampleGrid === old.sampleGrid &&
        next.terrainLoading === old.terrainLoading && next.heightmapLoading === old.heightmapLoading &&
        next.minimapImage === old.minimapImage &&
        next.mapWidth === old.mapWidth && next.mapHeight === old.mapHeight &&
        next.isFfa === old.isFfa && JSON.stringify(next.allyTeams) === JSON.stringify(old.allyTeams)) return;
    }
    this.layout();
    this.paint();
  }

  private reset(options: Record<string, string>) {
    this.draft = parseWaterLavaDraftFromModOptions(options, this.props.terrain);
    this.clearTweakLava = this.enableMapDeform = false;
    this.time = 0;
    this.filter = 'all';
    this.showBoxes = true;
    this.cursor = undefined;
  }

  private get lava() { return isLavaEffectivelyActive(this.draft, this.props.terrain); }
  private get min() { return this.props.terrain?.minHeight ?? 0; }
  private get max() { return this.props.terrain?.maxHeight ?? 0; }
  private get grid() { return this.props.terrain?.voidWater ? null : this.props.sampleGrid; }

  private apply() {
    const p = this.props;
    if (!p.canEdit || p.terrainLoading || !this.dialog) return;
    const updates = buildWaterLavaModOptionUpdates(this.draft, p.modOptions, p.terrain, {
      clearTweakLava: this.clearTweakLava, enableMapDeform: this.enableMapDeform,
    });
    if (Object.keys(updates).length) p.onApply(updates);
    this.close();
  }

  private layout() {
    const focusSnap = this.dialog ? captureFocus(this.dialog) : null;
    const p = this.props;
    const t = p.terrain;
    this.chart?.pause();
    this.observer?.disconnect();
    this.chart = new LavaTideChart(time => { this.time = time; this.paint(); });
    this.map = el('canvas', { attrs: { 'aria-label': 'Terrain preview' } });
    this.overlay = el('canvas', { attrs: { 'aria-hidden': 'true' } });
    this.readout = el('div', {
      className: 'wl-readout',
      attrs: { 'aria-live': 'polite' },
    });
    this.stats = el('div', {
      className: 'wl-stats',
      attrs: { 'aria-live': 'polite' },
    });
    this.controls = el('section', { className: 'wl-controls' });
    this.warning = el('div', {
      className: 'wl-warnings',
      attrs: { 'aria-live': 'polite' },
    });
    const close = button('×', () => this.close());
    close.setAttribute('aria-label', 'Close planner');
    close.setAttribute('data-focus-key', 'wl-close');
    const titleEl = el('h2', {
      className: 'wl-modal-heading',
      text: p.mapDisplayName,
      attrs: { tabindex: '-1' },
    });
    const heading = el('header', {}, el('div', {}, caption('Water / Lava Planner'), titleEl),
      t?.hasHeightmap ? caption(this.min + ' to ' + this.max + ' elmos') : null, close);
    const boxes = el('input', {
      attrs: { type: 'checkbox', 'data-focus-key': 'wl-show-boxes' },
    });
    boxes.checked = this.showBoxes;
    boxes.addEventListener('change', () => { this.showBoxes = boxes.checked; this.drawOverlay(); });
    const stage = el('div', { className: 'wl-stage' }, this.map, this.overlay);
    const inspectPoint = (e: PointerEvent) => {
      const r = this.overlay.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      this.cursor = {
        x: ((e.clientX - r.left) * this.overlay.width) / r.width,
        y: ((e.clientY - r.top) * this.overlay.height) / r.height,
      };
      this.drawOverlay();
    };
    this.overlay.addEventListener('pointerdown', inspectPoint);
    this.overlay.addEventListener('pointermove', inspectPoint);
    this.overlay.addEventListener('pointerleave', () => { this.cursor = undefined; this.drawOverlay(); });
    const left = el('section', { className: 'wl-preview' }, stage,
      row(this.readout, el('label', {}, boxes, ' Start boxes')), this.stats);
    if (p.terrainLoading || p.heightmapLoading) left.append(caption('Loading terrain…'));
    else if (!p.sampleGrid && !p.terrain?.voidWater) left.append(caption('Terrain heightmap unavailable for this map. You can still adjust settings.'));
    const reset = button('Reset to Map Default', () => {
      this.reset({});
      this.clearTweakLava = !!p.modOptions.map_tweaklava;
      this.layout();
    });
    reset.setAttribute('data-focus-key', 'wl-reset');
    const apply = button('Apply to Lobby', () => this.apply(), undefined, !p.canEdit || p.terrainLoading);
    apply.className = 'wl-apply';
    apply.setAttribute('data-focus-key', 'wl-apply');
    const cancel = button('Cancel', () => this.close());
    cancel.setAttribute('data-focus-key', 'wl-cancel');
    const footer = el('footer', {}, reset, !p.canEdit ? caption('Read-only · Explore without changing the lobby') : null,
      cancel, apply);
    this.dialog!.replaceChildren(heading, el('div', { className: 'wl-body' },
      el('div', { className: 'wl-grid' }, left, this.controls), this.chart.root, this.warning), footer);
    const grid = this.grid;
    this.floodAt = grid ? prepareStartboxFloodSummaries(grid.pixels, grid.width, grid.height,
      this.min, this.max, p.allyTeams, p.isFfa) : undefined;
    this.buildControls();
    if (this.dialog) restoreFocus(this.dialog, focusSnap);
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => this.paint());
      this.observer.observe(stage);
    }
  }

  private numeric(key: NumericKey, label: string) {
    const dwell = key.endsWith('Dwell');
    const water = key === 'waterLevel';
    const min = dwell ? 1 : water ? -10000 : 0;
    const max = dwell ? 30000 : 10000;
    const number = el('input', { attrs: { type: 'number', 'aria-label': label, min: String(min), max: String(max) } });
    const range = el('input', { attrs: { type: 'range', 'aria-label': label + ' slider' } });
    const sync = () => {
      const known = this.props.terrain?.hasHeightmap;
      range.min = String(water && known ? Math.max(min, Math.min(max - 1, Math.floor(this.min) - 50)) : min);
      range.max = String(known ? Math.max(Number(range.min) + 1, Math.min(max,
        water ? Math.ceil(this.max) + 50 : Math.max(200, Math.ceil(this.max - this.draft.waterLevel) + 50))) : max);
      range.value = String(this.draft[key]);
      if (document.activeElement !== number) number.value = String(this.draft[key]);
    };
    this.syncInputs.push(sync);
    for (const input of [number, range]) {
      input.addEventListener('input', () => {
        if (!input.value || !Number.isFinite(Number(input.value))) return;
        this.draft[key] = Math.max(min, Math.min(max, Math.round(Number(input.value))));
        this.refresh();
      });
    }
    number.addEventListener('change', () => { number.value = String(this.draft[key]); });
    return el('div', { className: 'wl-number' }, el('span', { text: label }), dwell ? null : range, number);
  }

  private buildControls() {
    const focusSnap = captureFocus(this.controls);
    const { terrain } = this.props;
    const d = this.draft;
    this.syncInputs = [];
    const keyedButton = (
      focusKey: string,
      label: string,
      onClick: () => void,
      pressed?: boolean,
      disabled?: boolean,
    ) => {
      const btn = button(label, onClick, pressed, disabled);
      btn.setAttribute('data-focus-key', focusKey);
      return btn;
    };
    const mode = (lava: boolean) => {
      d.lava = lava;
      this.time = 0;
      this.buildControls();
    };
    this.controls.replaceChildren(row(
      keyedButton('wl-mode-water', 'Water', () => mode(false), !this.lava, isNativeLavaMap(terrain)),
      keyedButton('wl-mode-lava', 'Lava', () => mode(true), this.lava, terrain?.voidWater),
    ));
    if (isNativeLavaMap(terrain)) this.controls.append(caption('Native lava map · Lava is always active'));
    this.controls.append(this.numeric('waterLevel', 'Water level'));
    const presets = row(keyedButton('wl-preset-0', 'Default (0)', () => { d.waterLevel = 0; this.refresh(); }));
    const grid = this.grid;
    if (grid) for (const pct of [25, 50, 75]) {
      presets.append(keyedButton(`wl-preset-${pct}`, pct + '% Flood', () => {
        d.waterLevel = computeWaterLevelForFloodFraction(grid.histogram, this.min, this.max, pct / 100);
        this.refresh();
      }));
    }
    this.controls.append(presets);
    if (this.lava) {
      const tides = row();
      for (const [value, label] of [['default', 'Map default'], ['enabled', 'Custom'], ['disabled', 'Disabled']] as const) {
        tides.append(keyedButton(`wl-tide-${value}`, label, () => { d.tides = value; this.time = 0; this.buildControls(); }, d.tides === value));
      }
      this.controls.append(caption('Lava tides'), tides);
      if (d.tides === 'enabled') {
        if (d.tweakLava.trim() && d.tweakLava.trim() !== '0') {
          this.controls.append(caption('Custom schedule · Read-only'), el('code', { text: d.tweakLava }),
            keyedButton('wl-clear-tweaklava', 'Switch to Standard High/Low', () => {
              d.tweakLava = '';
              this.clearTweakLava = true;
              this.buildControls();
            }));
        } else {
          const starts = row();
          for (const [value, label] of [['lavastartlow', 'Start low'], ['lavastarthigh', 'Start high']] as const)
            starts.append(keyedButton(`wl-start-${value}`, label, () => { d.startMode = value; this.time = 0; this.buildControls(); }, d.startMode === value));
          this.controls.append(starts, this.numeric('lowLevel', 'Low level'), this.numeric('highLevel', 'High level'),
            row(this.numeric('lowDwell', 'Low hold (s)'), this.numeric('highDwell', 'High hold (s)')));
        }
      }
      this.controls.append(caption('Orange marks lethal lava. Water level shifts the terrain beneath it.'));
    } else {
      const choices = row();
      for (const id of Object.keys(filters) as WaterUnitFilterId[])
        choices.append(keyedButton(`wl-filter-${id}`, filters[id], () => { this.filter = id; this.buildControls(); }, this.filter === id));
      this.controls.append(caption('Unit access by depth'), choices);
      const legend = el('div', { className: 'wl-legend' });
      const entries = this.filter === 'all' ? ['Dry land', '0–5 · Ticks', '5–8 · Land', '8–15 · Ships + land',
        '15–20 · Subs + land', 'Over 20 · Deep'] : ['Passable', 'Blocked', ...(this.filter === 'bots_tanks' ? ['Slower'] : [])];
      entries.forEach((text, i) => legend.append(el('span', { text, className: (this.filter === 'all' ? 'wl-band-' : 'wl-unit-') + i })));
      this.controls.append(legend, caption('Approximate depths in elmos. Slopes and obstacles can also restrict movement.'));
    }
    this.refresh();
    restoreFocus(this.controls, focusSnap);
  }

  private refresh() {
    this.syncInputs.forEach(sync => sync());
    const p = this.props;
    const schedule = resolveLavaTideSchedule(this.draft, p.terrain);
    this.timeline = simulateLavaTideTimeline(schedule);
    this.peak = Math.max(schedule.initialLevel, ...schedule.stages.map(stage => stage.targetLevel));
    const level = this.draft.waterLevel;
    const boxes = this.floodAt?.(level, this.lava ? this.peak : null) ?? [];
    const options = this.enableMapDeform ? { ...p.modOptions, disablemapdamage: '0' } : p.modOptions;
    this.warning.replaceChildren();
    if (this.lava && !this.timeline.isStatic && this.timeline.durationSec >= 3600)
      this.warning.append(caption('Timeline shows the first hour. Peak warnings cover the full schedule.'));
    for (const warning of detectWaterLavaWarnings(this.draft, options, p.terrain, boxes)) {
      const prefix = this.lava && warning.code === 'flood' ? 'Peak tide · ' : '';
      const notice = el('div', {
        className: 'wl-' + warning.severity,
        text: prefix + warning.message,
        attrs: { role: 'alert' },
      });
      if (warning.code === 'deformation' && p.canEdit && !p.terrain?.notDeformable) {
        notice.append(button('Enable Map Deformation', () => { this.enableMapDeform = true; this.refresh(); }));
      }
      this.warning.append(notice);
    }
    const chart = this.chart!;
    chart.root.hidden = !this.lava || this.timeline.isStatic;
    if (!chart.root.hidden) {
      chart.setTimeline(this.timeline, this.grid ? [this.min - level, this.max - level] : [], this.time);
    } else {
      chart.pause();
      this.time = 0;
      this.paint();
    }
  }

  private get viewport() {
    return computeMinimapViewport(this.props.mapWidth, this.props.mapHeight, this.map.width, this.map.height);
  }

  private paint() {
    if (!this.dialog) return;
    const p = this.props;
    const grid = this.grid;
    const water = this.draft.waterLevel;
    const lava = this.lava ? evaluateLavaLevelAtTime(this.timeline, this.time).level : null;
    if (grid) {
      const stats = computeAreaStatsFromHistogram(grid.histogram, this.min, this.max, water, lava);
      const pct = (n: number) => Math.round(n) + '%';
      this.stats.textContent = lava === null
        ? [pct(stats.dryPct) + ' dry', pct(stats.fordablePct) + ' fordable', pct(stats.shipNavigablePct) + ' ships',
          pct(stats.deepPct) + ' deep'].join('   ·   ')
        : [pct(stats.safePct) + ' safe', pct(stats.submergedPct) + ' lava',
          pct(computeAreaStatsFromHistogram(grid.histogram, this.min, this.max, water, this.peak).safePct)
          + ' safe at peak'].join('   ·   ');
    }
    const ctx = this.map.getContext('2d');
    if (!ctx) return;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(this.map.clientWidth * scale);
    const h = Math.round(this.map.clientHeight * scale);
    if (!w || !h) return;
    if (this.map.width !== w) this.map.width = this.overlay.width = w;
    if (this.map.height !== h) this.map.height = this.overlay.height = h;
    ctx.clearRect(0, 0, w, h);
    const vp = this.viewport;
    let source: CanvasImageSource | null = p.minimapImage;
    if (grid) {
      const renderer = this.renderer ??= new WaterLavaCanvasRenderer();
      renderer.setTextures(p.minimapImage, p.heightmapImage, grid);
      source = renderer.render(Math.round(vp.drawW), Math.round(vp.drawH), {
        minHeight: this.min, maxHeight: this.max, waterLevel: water, lavaActive: lava !== null,
        lavaLevel: lava ?? 0, unitFilter: this.filter, overlayOpacity: 1, timeSec: this.time,
      }) ?? source;
    }
    if (source) ctx.drawImage(source, vp.offsetX, vp.offsetY, vp.drawW, vp.drawH);
    this.drawOverlay();
  }

  private drawOverlay() {
    const ctx = this.overlay.getContext('2d');
    if (!ctx) return;
    const p = this.props;
    const { offsetX: x, offsetY: y, drawW: w, drawH: h } = this.viewport;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    ctx.clearRect(0, 0, this.overlay.width, this.overlay.height);
    if (this.showBoxes) p.allyTeams.forEach((team, i) => {
      const { left, right, top, bottom } = team.startBox;
      const points = team.startPoly && team.startPoly.length >= 3 ? team.startPoly : [
        { x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom },
      ];
      ctx.beginPath();
      points.forEach(pt => ctx.lineTo(x + pt.x * w, y + pt.y * h));
      ctx.closePath();
      const color = ALLY_BOX_COLORS[i % ALLY_BOX_COLORS.length];
      ctx.strokeStyle = '#071322';
      ctx.lineWidth = 4 * scale;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2 * scale;
      ctx.stroke();
      const center = polygonCentroid(points);
      const label = p.isFfa ? 'P' + (i + 1) : team.name || 'Team ' + (i + 1);
      ctx.font = 'bold ' + 12 * scale + 'px sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#071322';
      ctx.lineWidth = 4 * scale;
      ctx.strokeText(label, x + center.x * w, y + center.y * h);
      ctx.fillStyle = '#fff';
      ctx.fillText(label, x + center.x * w, y + center.y * h);
    });
    const lava = this.lava ? evaluateLavaLevelAtTime(this.timeline, this.time).level : null;
    this.readout.textContent = lava !== null ? 'Lava level ' + lava.toFixed(1) + ' elmos'
      : this.grid ? 'Hover to inspect terrain' : 'Water level ' + this.draft.waterLevel;
    if (!this.grid || !this.cursor) return;
    const u = (this.cursor.x - x) / w, v = (this.cursor.y - y) / h;
    if (u < 0 || v < 0 || u > 1 || v > 1) return;
    const height = sampleHeightAtNormalized(this.grid, u, v, this.min, this.max);
    const d = this.draft.waterLevel + (lava ?? 0) - height;
    const access = lava !== null ? (d > 0 ? 'Lethal' : 'Safe')
      : this.filter === 'all' ? (d <= 0 ? 'Dry' : d > 20 ? 'Deep' : d >= 8 ? 'Ford + ships' : 'Fordable')
      : isUnitClassPassableAtDepth(this.filter, d) ? 'Passable' : 'Blocked';
    this.readout.textContent = 'Elev ≈ ' + Math.round(height) + ' · Depth ' + Math.max(0, d).toFixed(1) + ' · ' + access;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = scale;
    ctx.beginPath();
    ctx.moveTo(this.cursor.x - 9 * scale, this.cursor.y);
    ctx.lineTo(this.cursor.x + 9 * scale, this.cursor.y);
    ctx.moveTo(this.cursor.x, this.cursor.y - 9 * scale);
    ctx.lineTo(this.cursor.x, this.cursor.y + 9 * scale);
    ctx.stroke();
  }
}
