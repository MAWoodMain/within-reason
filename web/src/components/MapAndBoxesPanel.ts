import {
  formatWaterLavaBadgeLabel, hasActiveWaterLavaOverlay, parseWaterLavaDraftFromModOptions,
  resolveLavaTideSchedule, type MapTerrainMetadata,
  TD_LAYOUTS,
  TD_MAP_NAME,
  type BarMapCatalogEntry,
  type CustomAllyTeamConfig,
  type RoomState,
  type StartBoxPoint,
  type StartPosType,
  type TdLayoutId,
} from '@within-reason/shared';

import '../custom-ux.css';
import { fetchMapTerrain, getCatalogHeightmapUrl, getCatalogMinimapUrl } from '../api.js';
import { WaterLavaPlannerModal, type WaterLavaPlannerModalProps } from './WaterLavaPlannerModal.js';
import { scavBriefing } from './ScavBriefing.js';
import { WaterLavaCanvasRenderer, extractHeightmapSampleGrid, type HeightmapSampleGrid } from './WaterLavaCanvasRenderer.js';
import {
  ALLY_BOX_COLORS,
  buildSyntheticStartBoxes,
  clampPointToMap,
  clampStartBoxRect,
  filterMapCatalog,
  findBestStartboxSetIndex,
  formatRelativePlayedTime,
  getTdLayoutInfo,
  isGlasswakeRoom,
  isLastTollRoom,
  isRtdRoom,
  isMobaRoom,
  isSiegeRoom,
  isScavRoom,
  isTdRoom,
  type MapFilterCategory,
  type MapSortMode,
  MOBA_MAP_NAME,
  normalizePolyPoints,
  normalizeStartBoxFromDrag,
  polygonBoundingRect,
  polygonCentroid,
  scavStartLayout,
  simplifyStartPolygon,
  sortMapCatalog,
  startboxesSetToAllyTeams,
  type SyntheticBoxPreset,
} from '../customLobbyLogic.js';
import { clearChildren, el } from '../dom.js';
import { computeMinimapViewport } from '../previewLogic.js';
import { isMatchStatusActive } from '../rosterLogic.js';
import { rtdBriefing } from './ReverseTdPanel.js';
import { lastTollBriefing } from './LastTollPanel.js';
import { glasswakeBriefing } from './GlasswakePanel.js';

export interface MapConfigUpdatePayload {
  title?: string;
  mapName?: string;
  mapFileName?: string;
  startPosType?: StartPosType;
  startBoxPresetIndex?: number | null;
  startBoxesSetEncoded?: string | null;
  allyTeams?: CustomAllyTeamConfig[];
}

export interface MapAndBoxesPanelProps {
  onUpdateCustomConfig: (patch: MapConfigUpdatePayload) => void;
  onSetModOptions?: (params: {
    updates: Record<string, string | null>;
    replaceAll?: boolean;
    presetName?: string | null;
  }) => void;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(56, 189, 248, ${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export class MapAndBoxesPanel {
  private readonly root: HTMLElement;
  private readonly props: MapAndBoxesPanelProps;

  private mapCatalog: BarMapCatalogEntry[] = [];
  private mapCatalogLoading = false;
  private mapCatalogError = '';

  private latestState: RoomState | null = null;
  private latestToken = '';
  private latestCanEdit = false;

  private selectedEditTeamIdx = 0;
  private modalOpen = false;
  private modalSearch = '';
  private modalCategory: MapFilterCategory = 'all';
  private modalSort: MapSortMode = 'popular';
  private modalVisibleLimit = 48;
  private customMapInput = '';

  private minimapCanvas: HTMLCanvasElement | null = null;
  private resizeObserver: ResizeObserver | null = null;

  private planner = new WaterLavaPlannerModal();
  private plannerButton?: HTMLButtonElement;
  private overlayBar?: HTMLElement;
  private overlayRenderer?: WaterLavaCanvasRenderer;
  private hideOverlay = false;
  private terrainKey = '';
  private terrainLoadSeq = 0;
  private terrainLoading = false;
  private terrain: MapTerrainMetadata | null = null;
  private heightStatus: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private heightmap: HTMLImageElement | null = null;
  private grid: HeightmapSampleGrid | null = null;

  private loadedMapKey = '';
  private minimapImage: HTMLImageElement | null = null;
  private minimapImageReady = false;
  private minimapImageFailed = false;

  private dragStart: { x: number; y: number } | null = null;
  private dragCurrent: { x: number; y: number } | null = null;
  private lassoPoints: StartBoxPoint[] | null = null;
  private isShiftHeld = false;
  private latestLocked = true;
  private shiftKeyDownHandler: ((e: KeyboardEvent) => void) | null = null;
  private shiftKeyUpHandler: ((e: KeyboardEvent) => void) | null = null;
  private shiftBlurHandler: (() => void) | null = null;
  private modalOverlayEl: HTMLElement | null = null;
  private modalKeyHandler: ((e: KeyboardEvent) => void) | null = null;

  private infoOpen = false;
  private infoWrapEl: HTMLElement | null = null;
  private infoBtnEl: HTMLButtonElement | null = null;
  private infoPopoverEl: HTMLElement | null = null;
  private infoOutsideHandler: ((e: MouseEvent) => void) | null = null;
  private infoKeyHandler: ((e: KeyboardEvent) => void) | null = null;

  constructor(root: HTMLElement, props: MapAndBoxesPanelProps) {
    this.root = root;
    this.props = props;
    this.attachShiftListeners();
  }

  private updateShiftState(held: boolean): void {
    if (this.isShiftHeld === held) return;
    this.isShiftHeld = held;
    if (this.minimapCanvas) {
      if (held && !this.latestLocked) {
        this.minimapCanvas.classList.add('is-lasso-ready');
      } else {
        this.minimapCanvas.classList.remove('is-lasso-ready');
      }
    }
  }

  private attachShiftListeners(): void {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
      return;
    }
    this.shiftKeyDownHandler = (e: KeyboardEvent) => {
      if (e.key === 'Shift' || e.shiftKey) {
        this.updateShiftState(true);
      }
    };
    this.shiftKeyUpHandler = (e: KeyboardEvent) => {
      if (e.key === 'Shift' || !e.shiftKey) {
        this.updateShiftState(false);
      }
    };
    this.shiftBlurHandler = () => {
      this.updateShiftState(false);
    };
    window.addEventListener('keydown', this.shiftKeyDownHandler);
    window.addEventListener('keyup', this.shiftKeyUpHandler);
    window.addEventListener('blur', this.shiftBlurHandler);
  }

  setMapCatalog(
    maps: BarMapCatalogEntry[],
    options?: { loading?: boolean; error?: string },
  ): void {
    this.mapCatalog = maps;
    this.mapCatalogLoading = Boolean(options?.loading);
    this.mapCatalogError = options?.error ?? '';
    if (this.latestState) {
      this.render(this.latestState, this.latestToken, this.latestCanEdit);
    }
    if (this.modalOpen && this.modalOverlayEl) {
      this.renderModalBody();
    }
  }

  destroy(): void {
    this.planner.close();
    this.resetTerrain();
    this.loadedMapKey = '';
    this.minimapCanvas = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      if (this.shiftKeyDownHandler) {
        window.removeEventListener('keydown', this.shiftKeyDownHandler);
        this.shiftKeyDownHandler = null;
      }
      if (this.shiftKeyUpHandler) {
        window.removeEventListener('keyup', this.shiftKeyUpHandler);
        this.shiftKeyUpHandler = null;
      }
      if (this.shiftBlurHandler) {
        window.removeEventListener('blur', this.shiftBlurHandler);
        this.shiftBlurHandler = null;
      }
    }
    this.closeModal();
    this.detachInfoListeners();
  }

  private setInfoOpen(open: boolean): void {
    this.infoOpen = open;
    if (this.infoBtnEl) {
      this.infoBtnEl.setAttribute('aria-expanded', String(open));
      this.infoBtnEl.classList.toggle('is-open', open);
    }
    if (this.infoPopoverEl) {
      this.infoPopoverEl.hidden = !open;
    }
    if (open) {
      this.attachInfoListeners();
    } else {
      this.detachInfoListeners();
    }
  }

  private attachInfoListeners(): void {
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') {
      return;
    }
    if (!this.infoOutsideHandler) {
      this.infoOutsideHandler = (e: MouseEvent) => {
        if (!this.infoOpen) return;
        if (
          this.infoWrapEl &&
          e.target instanceof Node &&
          this.infoWrapEl.contains(e.target)
        ) {
          return;
        }
        this.setInfoOpen(false);
      };
      document.addEventListener('click', this.infoOutsideHandler);
    }
    if (!this.infoKeyHandler) {
      this.infoKeyHandler = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && this.infoOpen && !this.modalOpen) {
          this.setInfoOpen(false);
        }
      };
      document.addEventListener('keydown', this.infoKeyHandler);
    }
  }

  private detachInfoListeners(): void {
    if (typeof document === 'undefined' || typeof document.removeEventListener !== 'function') {
      return;
    }
    if (this.infoOutsideHandler) {
      document.removeEventListener('click', this.infoOutsideHandler);
      this.infoOutsideHandler = null;
    }
    if (this.infoKeyHandler) {
      document.removeEventListener('keydown', this.infoKeyHandler);
      this.infoKeyHandler = null;
    }
  }

  private findCatalogEntry(mapName: string): BarMapCatalogEntry | undefined {
    const low = mapName.trim().toLowerCase();
    return this.mapCatalog.find(
      (m) =>
        m.springName.toLowerCase() === low ||
        m.displayName.toLowerCase() === low,
    );
  }

  private resetTerrain() {
    this.terrainLoadSeq++;
    this.terrainKey = '';
    this.terrain = null;
    this.heightmap = null;
    this.grid = null;
    this.heightStatus = 'idle';
    this.overlayRenderer?.destroy();
    this.overlayRenderer = undefined;
  }

  private ensureTerrain(mapName: string, token: string, gameType: string) {
    const key = JSON.stringify([mapName, token, gameType]);
    if (this.terrainKey === key) return;
    this.resetTerrain();
    this.terrainKey = key;
    this.terrainLoading = !!mapName;
    if (!mapName) return;
    const seq = this.terrainLoadSeq;
    fetchMapTerrain(mapName, token, gameType).catch(() => null).then(terrain => {
      if (seq !== this.terrainLoadSeq) return;
      this.terrain = terrain;
      this.terrainLoading = false;
      this.updatePlanner();
      this.drawCanvas();
    });
  }

  private loadHeightmap() {
    if (this.heightStatus !== 'idle' || !this.terrain?.hasHeightmap || this.terrain.voidWater) return;
    this.heightStatus = 'loading';
    const seq = this.terrainLoadSeq;
    const image = new Image();
    image.onload = () => {
      if (seq !== this.terrainLoadSeq) return;
      this.grid = extractHeightmapSampleGrid(image);
      this.heightmap = image;
      this.heightStatus = this.grid ? 'ready' : 'failed';
      this.updatePlanner();
      this.drawCanvas();
    };
    image.onerror = () => {
      if (seq !== this.terrainLoadSeq) return;
      this.heightStatus = 'failed';
      this.updatePlanner();
    };
    image.src = getCatalogHeightmapUrl(this.latestState!.customLobby!.mapName, this.latestToken);
  }

  private plannerContext(): WaterLavaPlannerModalProps {
    const custom = this.latestState!.customLobby!;
    const dims = this.getMapDims();
    const entry = this.findCatalogEntry(custom.mapName);
    const preset = custom.startBoxPresetIndex === null ? null : entry?.startboxesSets[custom.startBoxPresetIndex];
    const allyTeams = custom.allyTeams.map((team, i) => {
      const poly = team.startPoly && team.startPoly.length >= 3 ? team.startPoly : preset?.startboxes[i]?.poly;
      return poly?.length ? { ...team, startPoly: normalizePolyPoints(poly) } : team;
    });
    return {
      mapName: custom.mapName,
      mapDisplayName: entry?.displayName || custom.mapName,
      mapWidth: this.terrain?.widthElmos ?? dims.w, mapHeight: this.terrain?.heightElmos ?? dims.h,
      allyTeams, isFfa: !!custom.isFfa, modOptions: custom.modOptions,
      terrain: this.terrain, terrainLoading: this.terrainLoading, heightmapLoading: this.heightStatus === 'loading',
      minimapImage: this.minimapImageReady ? this.minimapImage : null,
      heightmapImage: this.heightmap, sampleGrid: this.grid,
      canEdit: !this.latestLocked && !!this.props.onSetModOptions,
      onApply: updates => {
        if (!this.latestLocked) this.props.onSetModOptions?.({ updates });
      },
      onClose: () => this.plannerButton?.focus(),
    };
  }

  private updatePlanner() {
    const custom = this.latestState?.customLobby;
    const button = this.plannerButton, bar = this.overlayBar;
    if (!custom || !button || !bar || !this.terrainKey) return;
    const label = formatWaterLavaBadgeLabel(custom.modOptions, this.terrain);
    button.replaceChildren(document.createTextNode('Water / Lava'));
    bar.hidden = !label;
    bar.replaceChildren();
    if (label) {
      this.loadHeightmap();
      button.append(el('span', { text: label }));
      const draft = parseWaterLavaDraftFromModOptions(custom.modOptions, this.terrain);
      button.classList.toggle('is-lava', draft.lava);
      const toggle = el('button', { text: (this.hideOverlay ? 'Show' : 'Hide') +
        (draft.lava ? ' lava overlay' : ' water overlay'), attrs: { type: 'button' } });
      toggle.addEventListener('click', () => {
        this.hideOverlay = !this.hideOverlay;
        this.updatePlanner();
        this.drawCanvas();
      });
      if (this.heightStatus === 'failed' || (this.terrain && !this.terrain.hasHeightmap)) {
        bar.append(el('span', { text: 'Terrain overlay unavailable' }));
      } else {
        bar.append(toggle);
      }
      if (draft.lava) {
        const schedule = resolveLavaTideSchedule(draft, this.terrain);
        if (!schedule.isStatic) {
          const levels = schedule.stages.map(stage => stage.targetLevel);
          bar.append(el('span', { text: 'Lava Tides · ' + Math.min(...levels) + '–' + Math.max(...levels)
            + ' elmos · Open Planner to scrub' }));
        }
      }
    }
    if (this.planner.isOpen()) {
      this.loadHeightmap();
      this.planner.updateContext(this.plannerContext());
    }
  }

  private waterBackdrop(width: number, height: number) {
    const opts = this.latestState?.customLobby?.modOptions;
    const t = this.terrain;
    if (!opts || this.hideOverlay || !this.grid || !this.heightmap || !t?.hasHeightmap ||
      !hasActiveWaterLavaOverlay(opts, t)) return null;
    const draft = parseWaterLavaDraftFromModOptions(opts, t);
    const renderer = this.overlayRenderer ??= new WaterLavaCanvasRenderer();
    renderer.setTextures(this.minimapImageReady ? this.minimapImage : null, this.heightmap, this.grid);
    return renderer.render(Math.round(width), Math.round(height), {
      minHeight: t.minHeight!, maxHeight: t.maxHeight!, waterLevel: draft.waterLevel,
      lavaActive: draft.lava, lavaLevel: resolveLavaTideSchedule(draft, t).initialLevel,
      overlayOpacity: 0.62, unitFilter: 'all', timeSec: 0,
    });
  }

  private ensureMinimapImage(
    mapName: string,
    _catalogEntry: BarMapCatalogEntry | undefined,
    token: string,
  ): void {
    const key = JSON.stringify([mapName, token]);
    if (this.loadedMapKey === key) return;

    this.loadedMapKey = key;
    this.minimapImageReady = false;
    this.minimapImageFailed = false;

    // Always draw from our same-origin authenticated proxy to avoid CORS/CSP issues on canvas.
    const minimapUrl = getCatalogMinimapUrl(mapName, token);

    const img = new Image();
    img.onload = () => {
      if (this.loadedMapKey !== key || this.minimapImage !== img) return;
      this.minimapImageReady = true;
      this.updatePlanner();
      this.minimapImageFailed = false;
      this.drawCanvas();
    };
    img.onerror = () => {
      if (this.loadedMapKey !== key || this.minimapImage !== img) return;
      this.minimapImageReady = false;
      this.minimapImageFailed = true;
      this.drawCanvas();
    };

    this.minimapImage = img;
    img.src = minimapUrl;
  }

  render(state: RoomState, token: string, canEdit: boolean): void {
    this.latestState = state;
    this.latestToken = token;
    this.latestCanEdit = canEdit;
    if (state.mode !== 'custom' || !state.customLobby || isMobaRoom(state) || isTdRoom(state) || isRtdRoom(state) || isLastTollRoom(state)) {
      this.planner.close();
      this.resetTerrain();
      this.loadedMapKey = '';
    }

    if (state.mode !== 'custom' || !state.customLobby) {
      clearChildren(this.root);
      this.closeModal();
      this.setInfoOpen(false);
      this.infoWrapEl = null;
      this.infoBtnEl = null;
      this.infoPopoverEl = null;
      return;
    }

    if (isMobaRoom(state)) {
      this.closeModal();
      this.setInfoOpen(false);
      this.resizeObserver?.disconnect();
      this.minimapCanvas = null;
      this.renderMobaRiftCard(state, token);
      return;
    }

    if (isTdRoom(state) || isRtdRoom(state) || isLastTollRoom(state)) {
      this.closeModal();
      this.setInfoOpen(false);
      this.resizeObserver?.disconnect();
      this.minimapCanvas = null;
      if (isLastTollRoom(state)) {
        this.root.replaceChildren(lastTollBriefing(state.customLobby.modOptions.lt_mission));
      } else if (isRtdRoom(state)) {
        this.root.replaceChildren(rtdBriefing(state.customLobby.modOptions));
      } else {
        this.renderTdArenaCard(state, canEdit);
      }
      return;
    }

    const custom = state.customLobby;
    const isSiege = isSiegeRoom(state);
    const glasswake = isGlasswakeRoom(state);
    const mapLocked = !canEdit || isMatchStatusActive(state.matchStatus);
    // Glasswake and Hell Raptors hosts can pick a map but can't move the start boxes.
    const locked = mapLocked || glasswake || isSiege;
    this.latestLocked = locked;
    if (mapLocked && this.modalOpen) this.closeModal();
    const catalogEntry = this.findCatalogEntry(custom.mapName);
    const isScav = isScavRoom(state);
    const fixedStartMode = isScav || glasswake || isSiege;
    const playedCount = catalogEntry?.playCount ?? 0;
    const playedRel = formatRelativePlayedTime(catalogEntry?.lastPlayedAt);
    const playedLabel =
      playedCount > 0
        ? playedRel
          ? `Played ${playedCount}× · ${playedRel}`
          : `Played ${playedCount}×`
        : '';

    if (this.selectedEditTeamIdx >= custom.allyTeams.length) {
      this.selectedEditTeamIdx = Math.max(0, custom.allyTeams.length - 1);
    }

    this.ensureMinimapImage(custom.mapName, catalogEntry, token);
    if (fixedStartMode) {
      this.planner.close();
      this.resetTerrain();
    } else {
      this.ensureTerrain(custom.mapName, token, custom.gameType);
      this.plannerButton = el('button', { className: 'map-wl-btn', attrs: { type: 'button', 'aria-haspopup': 'dialog' } });
      this.plannerButton.addEventListener('click', () => {
        this.loadHeightmap();
        this.planner.open(this.plannerContext());
      });
      this.overlayBar = el('div', { className: 'map-wl-overlay-bar' });
      this.updatePlanner();
    }

    clearChildren(this.root);
    this.resizeObserver?.disconnect();
    if (isScav) this.root.append(scavBriefing(custom.modOptions, locked));

    const panel = el('section', {
      className: 'panel custom-map-panel',
      attrs: { 'aria-labelledby': 'custom-map-heading' },
    });

    // Header: Map info + Browse Maps + StartPosType
    const browseBtn = el('button', {
      className: 'btn btn-primary btn-sm',
      text: 'Browse Maps',
      attrs: {
        type: 'button',
        ...(mapLocked
          ? {
              disabled: '',
              title: canEdit
                ? 'Stop match before changing map'
                : 'Only the host or an editor can change the map',
            }
          : {}),
      },
    });
    browseBtn.addEventListener('click', () => {
      if (!mapLocked) {
        this.openModal();
      }
    });

    const startPosSelect = el('select', {
      className: 'input input-sm startpos-select',
      attrs: {
        'aria-label': 'Start Position Type',
        ...(locked ? { disabled: '' } : {}),
      },
    });
    const startPosOptions: Array<{ value: StartPosType; label: string }> = [
      { value: 2, label: 'Choose in game' },
      { value: 0, label: 'Fixed positions' },
      { value: 1, label: 'Random positions' },
      { value: 3, label: 'Choose before game' },
    ];
    for (const opt of startPosOptions) {
      const o = el('option', {
        text: opt.label,
        attrs: { value: String(opt.value) },
      });
      if (custom.startPosType === opt.value) {
        o.selected = true;
      }
      startPosSelect.append(o);
    }
    startPosSelect.addEventListener('change', () => {
      const parsed = Number(startPosSelect.value) as StartPosType;
      this.props.onUpdateCustomConfig({ startPosType: parsed });
    });

    const metaSegments: HTMLElement[] = [];
    if (catalogEntry) {
      metaSegments.push(
        el('span', { text: `${catalogEntry.width}×${catalogEntry.height}` }),
      );
    }
    if (catalogEntry?.author) {
      metaSegments.push(el('span', { text: `By ${catalogEntry.author}` }));
    }
    if (catalogEntry?.certified) {
      metaSegments.push(
        el('span', { className: 'map-meta-certified', text: 'Certified' }),
      );
    }
    if (playedLabel) {
      metaSegments.push(
        el('span', { className: 'map-meta-popular', text: playedLabel }),
      );
    }
    if (custom.presetName) {
      metaSegments.push(
        el('span', {
          className: 'map-meta-preset',
          text: `Preset: ${custom.presetName}`,
        }),
      );
    }

    const infoBtn = el('button', {
      className: `map-meta-info-btn ${this.infoOpen ? 'is-open' : ''}`,
      text: 'ⓘ',
      attrs: {
        type: 'button',
        'aria-label': 'Technical match details',
        'aria-expanded': String(this.infoOpen),
        title: `${custom.mapName} · ${custom.gameType} · Engine ${custom.engineVersion}`,
      },
    });
    const makeInfoRow = (label: string, value: string): HTMLElement =>
      el('div', { className: 'map-meta-info-row' },
        el('span', { className: 'map-meta-info-key', text: label }),
        el('span', { className: 'map-meta-info-val', text: value }),
      );
    const infoPopover = el('div', {
      className: 'map-meta-info-popover',
      attrs: {
        role: 'region',
        'aria-label': 'Technical match details',
      },
    },
      makeInfoRow('Map ID', custom.mapName || '—'),
      makeInfoRow('Game', custom.gameType || '—'),
      makeInfoRow('Engine', custom.engineVersion || '—'),
    );
    infoPopover.hidden = !this.infoOpen;
    infoPopover.addEventListener('click', (e) => {
      e.stopPropagation();
    });
    infoBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setInfoOpen(!this.infoOpen);
    });

    const infoWrap = el('div', { className: 'map-meta-info-wrap' }, infoBtn, infoPopover);
    this.infoWrapEl = infoWrap;
    this.infoBtnEl = infoBtn;
    this.infoPopoverEl = infoPopover;

    const metaLine = el('div', { className: 'map-meta-line' });
    metaSegments.forEach((seg, idx) => {
      if (idx > 0) {
        metaLine.append(
          el('span', {
            className: 'map-meta-sep',
            text: '·',
            attrs: { 'aria-hidden': 'true' },
          }),
        );
      }
      metaLine.append(seg);
    });
    metaLine.append(infoWrap);

    const header = el('div', { className: 'custom-map-header' },
      el('div', { className: 'custom-map-title-block' },
        el('div', { className: 'custom-map-title-row' },
          el('h2', {
            className: 'panel-title',
            text: catalogEntry?.displayName || custom.mapName || 'Standard Match',
            attrs: { id: 'custom-map-heading' },
          }),
          custom.title
            ? el('span', {
                className: 'custom-room-title-badge',
                text: custom.title,
              })
            : null,
        ),
        metaLine,
      ),
      el('div', { className: 'custom-map-actions' },
        fixedStartMode
          ? el('span', { className: 'field-label-inline', text: 'Choose starts in game' })
          : el('label', { className: 'startpos-field' },
              el('span', { className: 'field-label-inline', text: 'Start Pos' }),
              startPosSelect,
            ),
        !fixedStartMode && this.plannerButton,
        canEdit ? browseBtn : null,
      ),
    );

    panel.append(header);

    // Body grid: Start Box Canvas + Controls
    const body = el('div', { className: 'custom-map-body' });

    const canvasCol = el('div', { className: 'startbox-canvas-col' });
    const canvasWrap = el('div', { className: 'startbox-canvas-wrap' });
    const canvas = el('canvas', {
      className: `startbox-canvas ${!locked ? 'is-editable' : ''} ${!locked && this.isShiftHeld ? 'is-lasso-ready' : ''}`,
      attrs: {
        role: 'img',
        'aria-label': `Start boxes on ${catalogEntry?.displayName || custom.mapName}`,
      },
    });
    this.minimapCanvas = canvas;
    this.attachCanvasHandlers(canvas, locked);
    canvasWrap.append(canvas);
    canvasCol.append(canvasWrap);
    if (!fixedStartMode && this.overlayBar) canvasCol.append(this.overlayBar);
    if (!locked) {
      canvasCol.append(
        el(
          'p',
          { className: 'startbox-map-caption' },
          'Drag to draw a box · Hold ',
          el('kbd', { text: 'Shift' }),
          ' to free-draw a custom shape',
        ),
      );
    }

    this.resizeObserver = new ResizeObserver(() => {
      this.drawCanvas();
    });
    this.resizeObserver.observe(canvasWrap);

    // Right-side Start Box Controls
    const controlsCol = el('div', { className: 'startbox-controls-col' });

    if (isSiege) {
      controlsCol.append(
        el('div', { className: 'startbox-section' },
          el('h3', { className: 'block-title', text: 'Defenders · West' }),
          el('p', { className: 'hint-note', text: 'Choose your starting position in the blue zone when the match begins.' }),
        ),
        el('div', { className: 'startbox-section' },
          el('h3', { className: 'block-title', text: 'Raptors · East' }),
          el('p', { className: 'hint-note', text: 'Choose a map with open land in the east for hives. Defeat every queen to win.' }),
        ),
      );
    } else {
      this.appendStartBoxControls(controlsCol, state, token, canEdit, locked, catalogEntry);
    }

    body.append(canvasCol, controlsCol);
    panel.append(body);
    this.root.append(panel);

    window.requestAnimationFrame(() => {
      this.drawCanvas();
    });
  }

  private appendStartBoxControls(
    controlsCol: HTMLElement,
    state: RoomState,
    token: string,
    canEdit: boolean,
    locked: boolean,
    catalogEntry: BarMapCatalogEntry | undefined,
  ): void {
    const custom = state.customLobby!;
    const isScav = isScavRoom(state);
    const isFfa = Boolean(custom.isFfa);
    const getTeamLabel = (idx: number, team?: CustomAllyTeamConfig): string =>
      isFfa ? `P${idx + 1}` : team?.name || `Team ${idx + 1}`;
    const teamSelectorBlock = el('div', { className: 'startbox-section' },
      el('h3', {
        className: 'block-title',
        text: locked
          ? isFfa
            ? 'FFA Start Boxes'
            : 'Team Start Boxes'
          : 'Draw / Edit Start Box',
      }),
    );

    const teamPills = el('div', { className: 'startbox-team-pills' });
    custom.allyTeams.forEach((team, idx) => {
      const color = ALLY_BOX_COLORS[idx % ALLY_BOX_COLORS.length];
      const isSelected = idx === this.selectedEditTeamIdx;
      const btn = el('button', {
        className: `startbox-team-pill ${isSelected ? 'is-active' : ''}`,
        attrs: {
          type: 'button',
          ...(locked ? { disabled: '' } : {}),
        },
      },
        el('span', {
          className: 'startbox-color-dot',
          attrs: { 'aria-hidden': 'true' },
        }),
        el('span', { text: getTeamLabel(idx, team) }),
        isFfa
          ? el('span', { className: 'startbox-ffa-badge', text: 'FFA' })
          : null,
      );
      const dot = btn.querySelector<HTMLElement>('.startbox-color-dot');
      if (dot) dot.style.backgroundColor = color;
      if (isSelected) {
        btn.style.borderColor = color;
      }
      btn.addEventListener('click', () => {
        this.selectedEditTeamIdx = idx;
        this.render(state, token, canEdit);
      });
      teamPills.append(btn);
    });
    teamSelectorBlock.append(teamPills);

    if (isScav) {
      teamSelectorBlock.append(el('p', {
        className: 'hint-note',
        text: custom.modOptions.scav_scavstart === 'avoid'
          ? 'Scavenger beacons can appear anywhere away from your units.'
          : 'Scavenger beacons start in the enemy box and spread across the map over time.',
      }));
    }

    if (!locked) {
      teamSelectorBlock.append(
        el('p', {
          className: 'hint-note',
          text: `Click & drag on the map to draw the start box for ${getTeamLabel(this.selectedEditTeamIdx, custom.allyTeams[this.selectedEditTeamIdx])}.`,
        }),
      );
    }
    controlsCol.append(isGlasswakeRoom(state) ? glasswakeBriefing() : teamSelectorBlock);

    if (!locked) {
      // Official Map Startbox Presets
      if (catalogEntry && catalogEntry.startboxesSets.length > 0) {
        const officialBlock = el('div', { className: 'startbox-section' },
          el('h3', {
            className: 'block-title',
            text: 'Official Map Layouts',
          }),
        );
        const strip = el('div', { className: 'startbox-preset-strip' });
        catalogEntry.startboxesSets.forEach((set, idx) => {
          if (isScav && set.startboxes.length !== 2) return;
          const isActive = custom.startBoxPresetIndex === idx;
          const label = set.maxPlayersPerStartbox
            ? `${set.startboxes.length}-Team (${set.maxPlayersPerStartbox}/box)`
            : `${set.startboxes.length}-Team`;
          const btn = el('button', {
            className: `btn btn-xs ${isActive ? 'btn-primary' : 'btn-secondary'}`,
            text: label,
            attrs: { type: 'button' },
          });
          btn.addEventListener('click', () => {
            if (isScav) {
              this.props.onUpdateCustomConfig(scavStartLayout(catalogEntry, idx));
              return;
            }
            const allyTeams = startboxesSetToAllyTeams(
              catalogEntry,
              idx,
              custom.allyTeams.length,
            );
            this.props.onUpdateCustomConfig({
              startBoxPresetIndex: idx,
              startBoxesSetEncoded:
                catalogEntry.teiserverStartboxesEncoded ?? null,
              allyTeams,
            });
          });
          strip.append(btn);
        });
        officialBlock.append(strip);
        if (strip.children.length) controlsCol.append(officialBlock);
      }

      // Synthetic Quick Presets
      const synthBlock = el('div', { className: 'startbox-section' },
        el('h3', { className: 'block-title', text: 'Quick Box Presets' }),
      );
      const synthStrip = el('div', { className: 'startbox-preset-strip' });
      const synthButtons: Array<{ id: SyntheticBoxPreset; label: string }> = [
        { id: 'n_vs_s', label: 'N vs S' },
        { id: 'e_vs_w', label: 'E vs W' },
        { id: 'nw_vs_se', label: 'NW vs SE' },
        { id: '4_corners', label: '4 Corners' },
      ];
      for (const preset of synthButtons) {
        if (isScav && preset.id === '4_corners') continue;
        const btn = el('button', {
          className: 'btn btn-secondary btn-xs',
          text: preset.label,
          attrs: { type: 'button' },
        });
        btn.addEventListener('click', () => {
          const rects = buildSyntheticStartBoxes(
            preset.id,
            custom.allyTeams.length,
          );
          const allyTeams: CustomAllyTeamConfig[] = custom.allyTeams.map(
            (team, idx) => {
              const { startPoly: _drop, ...rest } = team;
              return {
                ...rest,
                startBox: rects[idx] ?? clampStartBoxRect(team.startBox),
              };
            },
          );
          this.props.onUpdateCustomConfig({
            startBoxPresetIndex: null,
            startBoxesSetEncoded: null,
            allyTeams,
          });
        });
        synthStrip.append(btn);
      }
      synthBlock.append(synthStrip);
      controlsCol.append(synthBlock);
    }
  }

  private createSvgEl<K extends keyof SVGElementTagNameMap>(
    tag: K,
    attrs?: Record<string, string>,
    text?: string,
  ): SVGElementTagNameMap[K] {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        node.setAttribute(k, v);
      }
    }
    if (text !== undefined) {
      node.textContent = text;
    }
    return node;
  }

  private buildMobaFallbackTerrainSvg(): SVGSVGElement {
    const svg = this.createSvgEl('svg', {
      viewBox: '0 0 200 200',
      class: 'moba-rift-fallback-svg',
      'aria-hidden': 'true',
      focusable: 'false',
    });
    const defs = this.createSvgEl('defs');
    const bgGrad = this.createSvgEl('linearGradient', {
      id: 'moba-rift-terrain-grad',
      x1: '0%',
      y1: '100%',
      x2: '100%',
      y2: '0%',
    });
    bgGrad.append(
      this.createSvgEl('stop', { offset: '0%', 'stop-color': '#0b1e29' }),
      this.createSvgEl('stop', { offset: '45%', 'stop-color': '#0d221c' }),
      this.createSvgEl('stop', { offset: '55%', 'stop-color': '#10261f' }),
      this.createSvgEl('stop', { offset: '100%', 'stop-color': '#26131a' }),
    );
    defs.append(bgGrad);
    svg.append(defs);

    svg.append(
      this.createSvgEl('rect', {
        x: '0',
        y: '0',
        width: '200',
        height: '200',
        fill: 'url(#moba-rift-terrain-grad)',
      }),
    );

    // Subtle jungle quadrant pads
    const junglePatches = [
      'M26,118 Q54,84 86,114 Q62,144 36,138 Z',
      'M84,166 Q116,132 146,162 Q122,186 90,180 Z',
      'M114,86 Q146,56 174,82 Q152,116 122,108 Z',
      'M54,38 Q84,14 116,38 Q88,68 60,60 Z',
    ];
    for (const d of junglePatches) {
      svg.append(
        this.createSvgEl('path', {
          d,
          fill: 'rgba(16, 185, 129, 0.09)',
          stroke: 'rgba(52, 211, 153, 0.14)',
          'stroke-width': '1',
        }),
      );
    }

    // Diagonal river cutting NW to SE
    svg.append(
      this.createSvgEl('path', {
        d: 'M14,14 Q60,56 100,100 Q140,144 186,186',
        fill: 'none',
        stroke: 'rgba(38, 120, 168, 0.42)',
        'stroke-width': '16',
        'stroke-linecap': 'round',
      }),
    );

    return svg;
  }

  private buildMobaTacticalOverlaySvg(): SVGSVGElement {
    const svg = this.createSvgEl('svg', {
      viewBox: '0 0 200 200',
      class: 'moba-rift-overlay-svg',
      'aria-hidden': 'true',
      focusable: 'false',
    });

    const defs = this.createSvgEl('defs');

    const blueGlow = this.createSvgEl('radialGradient', {
      id: 'moba-blue-zone',
      cx: '14%',
      cy: '86%',
      r: '34%',
    });
    blueGlow.append(
      this.createSvgEl('stop', {
        offset: '0%',
        'stop-color': '#2b86ff',
        'stop-opacity': '0.52',
      }),
      this.createSvgEl('stop', {
        offset: '100%',
        'stop-color': '#2b86ff',
        'stop-opacity': '0',
      }),
    );

    const redGlow = this.createSvgEl('radialGradient', {
      id: 'moba-red-zone',
      cx: '86%',
      cy: '14%',
      r: '34%',
    });
    redGlow.append(
      this.createSvgEl('stop', {
        offset: '0%',
        'stop-color': '#ef4444',
        'stop-opacity': '0.52',
      }),
      this.createSvgEl('stop', {
        offset: '100%',
        'stop-color': '#ef4444',
        'stop-opacity': '0',
      }),
    );

    defs.append(blueGlow, redGlow);
    svg.append(defs);

    // Corner team glow zones
    svg.append(
      this.createSvgEl('rect', {
        x: '0',
        y: '0',
        width: '200',
        height: '200',
        fill: 'url(#moba-blue-zone)',
      }),
      this.createSvgEl('rect', {
        x: '0',
        y: '0',
        width: '200',
        height: '200',
        fill: 'url(#moba-red-zone)',
      }),
    );

    // 3 Lane paths
    const lanePaths = [
      'M26,168 L22,26 L168,22', // Top lane
      'M30,170 L170,30', // Mid lane
      'M32,174 L174,178 L178,32', // Bot lane
    ];
    for (const d of lanePaths) {
      svg.append(
        this.createSvgEl('path', {
          d,
          fill: 'none',
          stroke: 'rgba(7, 10, 15, 0.58)',
          'stroke-width': '7',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
        this.createSvgEl('path', {
          d,
          fill: 'none',
          stroke: 'rgba(226, 232, 240, 0.62)',
          'stroke-width': '2',
          'stroke-dasharray': '5 4',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
      );
    }

    // Crisp lane arrows (Top, Mid, Bot)
    const arrows = [
      'M22,94 L17,102 L27,102 Z',
      'M98,23 L90,18 L90,28 Z',
      'M104,96 L94,98 L102,106 Z',
      'M104,176 L96,171 L96,181 Z',
      'M176,102 L171,110 L181,110 Z',
    ];
    for (const d of arrows) {
      svg.append(
        this.createSvgEl('path', {
          d,
          fill: 'rgba(255, 255, 255, 0.78)',
        }),
      );
    }

    // Baron Pit (NW river)
    svg.append(
      this.createSvgEl('circle', {
        cx: '64',
        cy: '64',
        r: '13',
        fill: 'rgba(88, 28, 135, 0.85)',
        stroke: '#c084fc',
        'stroke-width': '2',
      }),
      this.createSvgEl(
        'text',
        {
          x: '64',
          y: '67.5',
          'text-anchor': 'middle',
          fill: '#f3e8ff',
          'font-size': '6.5',
          'font-weight': '700',
          'font-family': 'JetBrains Mono, monospace',
        },
        'BARON',
      ),
    );

    // Dragon Pit (SE river)
    svg.append(
      this.createSvgEl('circle', {
        cx: '136',
        cy: '136',
        r: '13',
        fill: 'rgba(120, 53, 15, 0.88)',
        stroke: '#fbbf24',
        'stroke-width': '2',
      }),
      this.createSvgEl(
        'text',
        {
          x: '136',
          y: '139.5',
          'text-anchor': 'middle',
          fill: '#fef3c7',
          'font-size': '6.5',
          'font-weight': '700',
          'font-family': 'JetBrains Mono, monospace',
        },
        'DRAKE',
      ),
    );

    // Blue Nexus Diamond (SW)
    svg.append(
      this.createSvgEl('polygon', {
        points: '28,158 42,172 28,186 14,172',
        fill: '#2b86ff',
        stroke: '#dbeafe',
        'stroke-width': '2',
      }),
      this.createSvgEl(
        'text',
        {
          x: '28',
          y: '152',
          'text-anchor': 'middle',
          fill: '#bfdbfe',
          'font-size': '7',
          'font-weight': '700',
          'font-family': 'Rajdhani, sans-serif',
        },
        'BLUE',
      ),
    );

    // Red Nexus Diamond (NE)
    svg.append(
      this.createSvgEl('polygon', {
        points: '172,14 186,28 172,42 158,28',
        fill: '#ef4444',
        stroke: '#fee2e2',
        'stroke-width': '2',
      }),
      this.createSvgEl(
        'text',
        {
          x: '172',
          y: '52',
          'text-anchor': 'middle',
          fill: '#fecaca',
          'font-size': '7',
          'font-weight': '700',
          'font-family': 'Rajdhani, sans-serif',
        },
        'RED',
      ),
    );

    return svg;
  }

  private renderMobaRiftCard(state: RoomState, token: string): void {
    const custom = state.customLobby!;
    const mapName = custom.mapName || MOBA_MAP_NAME;
    clearChildren(this.root);

    const card = el('article', {
      className: 'panel moba-rift-card',
      attrs: { 'aria-labelledby': 'moba-rift-heading' },
    });

    const header = el(
      'header',
      { className: 'moba-rift-header' },
      el(
        'div',
        { className: 'moba-rift-title-group' },
        el('h2', {
          className: 'panel-title moba-rift-title',
          text: `Summoner's Rift (${mapName})`,
          attrs: { id: 'moba-rift-heading' },
        }),
        custom.title
          ? el('span', {
              className: 'custom-room-title-badge',
              text: custom.title,
            })
          : null,
      ),
      el('span', {
        className: 'moba-rift-badge',
        text: 'MOBA MODE • 2 TEAMS • UP TO 5v5',
      }),
    );

    const mapWrap = el('div', { className: 'moba-rift-map-wrap' });
    const fallbackTerrain = this.buildMobaFallbackTerrainSvg();
    const minimapImg = el('img', {
      className: 'moba-rift-minimap-img',
      attrs: {
        src: getCatalogMinimapUrl(mapName, token),
        alt: `${mapName} tactical map`,
        loading: 'eager',
      },
    });
    minimapImg.addEventListener('error', () => {
      minimapImg.style.display = 'none';
    });
    const overlaySvg = this.buildMobaTacticalOverlaySvg();
    mapWrap.append(fallbackTerrain, minimapImg, overlaySvg);

    const legendItem = (label: string, toneClass: string): HTMLElement =>
      el(
        'span',
        { className: `moba-legend-pill ${toneClass}` },
        el('span', {
          className: 'moba-legend-dot',
          attrs: { 'aria-hidden': 'true' },
        }),
        el('span', { text: label }),
      );

    const legend = el(
      'div',
      {
        className: 'moba-rift-legend',
        attrs: { 'aria-label': 'Tactical map legend' },
      },
      legendItem('Blue Side (SW)', 'is-blue'),
      legendItem('Red Side (NE)', 'is-red'),
      legendItem('3 Lanes + 22 Turrets', 'is-lanes'),
      legendItem('12 Jungle Camps + Drake & Baron', 'is-jungle'),
    );

    const statsGrid = el(
      'dl',
      { className: 'moba-rift-stats' },
      el(
        'div',
        { className: 'moba-rift-stat' },
        el('dt', { text: 'Format' }),
        el('dd', { text: '2 Sides · Max 5v5' }),
      ),
      el(
        'div',
        { className: 'moba-rift-stat' },
        el('dt', { text: 'Objectives' }),
        el('dd', { text: '6 Inhibitors · Drake · Baron' }),
      ),
      el(
        'div',
        { className: 'moba-rift-stat' },
        el('dt', { text: 'Respawn' }),
        el('dd', { text: 'Base Fountain' }),
      ),
      el(
        'div',
        { className: 'moba-rift-stat' },
        el('dt', { text: 'Map Lock' }),
        el('dd', { text: mapName }),
      ),
    );

    const note = el('p', {
      className: 'moba-rift-note',
      text: 'Lane minions & structures run on hidden allied factions. Destroy the enemy Nexus to win.',
    });

    const body = el(
      'div',
      { className: 'moba-rift-body' },
      mapWrap,
      el('div', { className: 'moba-rift-info' }, legend, statsGrid, note),
    );

    card.append(header, body);
    this.root.append(card);
  }

  private buildTdArenaPreviewSvg(layoutId: TdLayoutId): SVGSVGElement {
    const svg = this.createSvgEl('svg', {
      viewBox: '0 0 280 200',
      class: 'td-arena-svg',
      role: 'img',
      'aria-label': `${getTdLayoutInfo(layoutId).name} Tower Defense track preview`,
      'data-td-layout': layoutId,
    });

    const defs = this.createSvgEl('defs');
    const gridPattern = this.createSvgEl('pattern', {
      id: 'td-pad-grid',
      width: '10',
      height: '10',
      patternUnits: 'userSpaceOnUse',
    });
    gridPattern.append(
      this.createSvgEl('path', {
        d: 'M 10 0 L 0 0 0 10',
        fill: 'none',
        stroke: 'rgba(45, 212, 191, 0.09)',
        'stroke-width': '0.6',
      }),
    );
    defs.append(gridPattern);
    svg.append(defs);

    // Build terrace base (28x20 grid, 10 units per tile)
    svg.append(
      this.createSvgEl('rect', {
        x: '0',
        y: '0',
        width: '280',
        height: '200',
        fill: '#0f1c28',
      }),
      this.createSvgEl('rect', {
        x: '0',
        y: '0',
        width: '280',
        height: '200',
        fill: 'url(#td-pad-grid)',
      }),
    );

    const trackPaths: string[] = [];
    const wallRects: Array<{ x: number; y: number; w: number; h: number }> = [];
    const spawns: Array<{ x: number; y: number }> = [];
    let exit = { x: 256, y: 170 };

    if (layoutId === 'whaletail_pier') {
      trackPaths.push('M15,160 H80 V100 H40 V40 H120 V160 H160 V40 H240 V100 H200 V160 H265');
      spawns.push({ x: 15, y: 160 });
      exit = { x: 265, y: 160 };
    } else if (layoutId === 'serpentine') {
      trackPaths.push('M22,28 L244,28 L244,76 L36,76 L36,124 L244,124 L244,172 L26,172');
      wallRects.push(
        { x: 10, y: 46, w: 205, h: 12 },
        { x: 65, y: 94, w: 205, h: 12 },
        { x: 10, y: 142, w: 205, h: 12 },
      );
      spawns.push({ x: 22, y: 28 });
      exit = { x: 26, y: 172 };
    } else if (layoutId === 'spiral') {
      trackPaths.push(
        'M24,24 L256,24 L256,176 L24,176 L24,68 L212,68 L212,132 L80,132 L80,100 L146,100',
      );
      wallRects.push(
        { x: 46, y: 42, w: 188, h: 10 },
        { x: 230, y: 42, w: 10, h: 112 },
        { x: 46, y: 150, w: 188, h: 10 },
        { x: 46, y: 86, w: 14, h: 64 },
      );
      spawns.push({ x: 24, y: 24 });
      exit = { x: 146, y: 100 };
    } else if (layoutId === 'dual_merge') {
      trackPaths.push(
        'M24,30 L242,30 L242,100 L24,100',
        'M24,170 L242,170 L242,100',
      );
      wallRects.push(
        { x: 26, y: 54, w: 192, h: 12 },
        { x: 26, y: 134, w: 192, h: 12 },
      );
      spawns.push({ x: 24, y: 30 }, { x: 24, y: 170 });
      exit = { x: 24, y: 100 };
    } else {
      // u_bend
      trackPaths.push('M24,28 L252,28 L252,172 L24,172');
      wallRects.push(
        { x: 20, y: 50, w: 204, h: 12 },
        { x: 20, y: 138, w: 204, h: 12 },
        { x: 212, y: 50, w: 12, h: 100 },
      );
      spawns.push({ x: 24, y: 28 });
      exit = { x: 24, y: 172 };
    }

    // Track outer lip + recessed channel + dashed path
    for (const d of trackPaths) {
      svg.append(
        this.createSvgEl('path', {
          d,
          fill: 'none',
          stroke: 'rgba(45, 212, 191, 0.28)',
          'stroke-width': '24',
          'stroke-linecap': 'square',
          'stroke-linejoin': 'miter',
        }),
        this.createSvgEl('path', {
          d,
          fill: 'none',
          stroke: '#060a10',
          'stroke-width': '20',
          'stroke-linecap': 'square',
          'stroke-linejoin': 'miter',
        }),
        this.createSvgEl('path', {
          d,
          fill: 'none',
          stroke: 'rgba(148, 163, 184, 0.5)',
          'stroke-width': '1.6',
          'stroke-dasharray': '5 5',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
      );
    }

    // Non-projectile-blocking divider walls
    for (const w of wallRects) {
      svg.append(
        this.createSvgEl('rect', {
          x: String(w.x),
          y: String(w.y),
          width: String(w.w),
          height: String(w.h),
          rx: '2',
          fill: '#283649',
          stroke: '#64748b',
          'stroke-width': '1',
        }),
      );
    }

    // Spawn portal(s)
    for (const sp of spawns) {
      svg.append(
        this.createSvgEl('circle', {
          cx: String(sp.x),
          cy: String(sp.y),
          r: '10',
          fill: 'rgba(16, 185, 129, 0.26)',
          stroke: '#10b981',
          'stroke-width': '2',
        }),
        this.createSvgEl(
          'text',
          {
            x: String(sp.x),
            y: String(sp.y + 2.5),
            'text-anchor': 'middle',
            fill: '#a7f3d0',
            'font-size': '6.2',
            'font-weight': '700',
            'font-family': 'JetBrains Mono, monospace',
          },
          'IN',
        ),
      );
    }

    // Exit core
    svg.append(
      this.createSvgEl('circle', {
        cx: String(exit.x),
        cy: String(exit.y),
        r: '11',
        fill: 'rgba(239, 68, 68, 0.26)',
        stroke: '#ef4444',
        'stroke-width': '2',
      }),
      this.createSvgEl(
        'text',
        {
          x: String(exit.x),
          y: String(exit.y + 2.5),
          'text-anchor': 'middle',
          fill: '#fecaca',
          'font-size': '5.8',
          'font-weight': '700',
          'font-family': 'JetBrains Mono, monospace',
        },
        'CORE',
      ),
    );

    return svg;
  }

  private renderTdArenaCard(state: RoomState, canEdit: boolean): void {
    const custom = state.customLobby!;
    const mapName = custom.mapName || TD_MAP_NAME;
    const locked = !canEdit || isMatchStatusActive(state.matchStatus);
    const activeLayout = getTdLayoutInfo(custom.modOptions.td_layout);
    const versus = custom.modOptions.td_variant === 'versus';

    clearChildren(this.root);

    const card = el('article', {
      className: 'panel td-arena-card',
      attrs: { 'aria-labelledby': 'td-arena-heading' },
    });

    const header = el(
      'header',
      { className: 'td-arena-header' },
      el(
        'div',
        { className: 'td-arena-title-group' },
        el('h2', {
          className: 'panel-title td-arena-title',
          text: `Tower Defense Arena (${activeLayout.name})`,
          attrs: { id: 'td-arena-heading' },
        }),
        custom.title
          ? el('span', {
              className: 'custom-room-title-badge',
              text: custom.title,
            })
          : null,
      ),
      el('span', {
        className: 'td-arena-badge',
        text: `TD MODE • ${versus ? 'VERSUS' : 'CO-OP'} • ${mapName}`,
      }),
    );

    if (versus) {
      card.append(header, el('p', { className: 'td-layout-desc', text: activeLayout.description }));
      this.root.append(card);
      return;
    }

    const previewWrap = el(
      'div',
      { className: 'td-arena-preview-wrap' },
      this.buildTdArenaPreviewSvg(activeLayout.id),
    );

    const presetsWrap = el('div', { className: 'td-layout-section' },
      el('span', { className: 'block-title', text: 'Arena Track Layout' }),
    );
    const presetRow = el('div', {
      className: 'td-layout-presets',
      attrs: { role: 'group', 'aria-label': 'Arena Layout Presets' },
    });

    for (const layout of TD_LAYOUTS) {
      const isSelected = layout.id === activeLayout.id;
      const btn = el('button', {
        className: `td-layout-btn ${isSelected ? 'is-selected' : ''}`.trim(),
        text: layout.name,
        attrs: {
          type: 'button',
          'data-td-layout': layout.id,
          'aria-pressed': String(isSelected),
          title: layout.description,
          ...(locked
            ? {
                disabled: '',
                ...(canEdit
                  ? { title: 'Stop match before changing layout' }
                  : { title: 'Only the host or an editor can change the arena layout' }),
              }
            : {}),
        },
      });
      btn.addEventListener('click', () => {
        if (locked || layout.id === activeLayout.id) return;
        this.props.onSetModOptions?.({
          updates: { td_layout: layout.id },
        });
      });
      presetRow.append(btn);
    }
    presetsWrap.append(
      presetRow,
      el('p', { className: 'td-layout-desc', text: activeLayout.description }),
    );

    const legendItem = (label: string, toneClass: string): HTMLElement =>
      el(
        'span',
        { className: `td-legend-pill ${toneClass}` },
        el('span', {
          className: 'td-legend-dot',
          attrs: { 'aria-hidden': 'true' },
        }),
        el('span', { text: label }),
      );

    const legend = el(
      'div',
      {
        className: 'td-arena-legend',
        attrs: { 'aria-label': 'Arena map legend' },
      },
      legendItem('Recessed Track', 'is-track'),
      legendItem('Build Terraces (+24h)', 'is-pad'),
      legendItem('Divider Walls', 'is-wall'),
      legendItem('Spawn → Exit Core', 'is-portal'),
    );

    const statsGrid = el(
      'dl',
      { className: 'td-arena-stats' },
      el(
        'div',
        { className: 'td-arena-stat' },
        el('dt', { text: 'Arena Grid' }),
        el('dd', { text: '28 × 20 tiles (4480×3200)' }),
      ),
      el(
        'div',
        { className: 'td-arena-stat' },
        el('dt', { text: 'Map Lock' }),
        el('dd', { text: mapName }),
      ),
      el(
        'div',
        { className: 'td-arena-stat' },
        el('dt', { text: 'Co-op Pool' }),
        el('dd', { text: 'Shared Team 0 Metal' }),
      ),
      el(
        'div',
        { className: 'td-arena-stat' },
        el('dt', { text: 'Abilities' }),
        el('dd', { text: 'EMP Strike & Juno Pulse' }),
      ),
    );

    const body = el(
      'div',
      { className: 'td-arena-body' },
      previewWrap,
      el(
        'div',
        { className: 'td-arena-info' },
        presetsWrap,
        legend,
        statsGrid,
      ),
    );

    card.append(header, body);
    this.root.append(card);
  }

  private getMapDims(): { w: number; h: number } {
    const custom = this.latestState?.customLobby;
    if (custom) {
      const entry = this.findCatalogEntry(custom.mapName);
      if (entry && entry.width > 0 && entry.height > 0) {
        return { w: entry.width, h: entry.height };
      }
    }
    if (
      this.minimapImageReady &&
      this.minimapImage &&
      this.minimapImage.naturalWidth > 0 &&
      this.minimapImage.naturalHeight > 0
    ) {
      return {
        w: this.minimapImage.naturalWidth,
        h: this.minimapImage.naturalHeight,
      };
    }
    return { w: 16, h: 16 };
  }

  private attachCanvasHandlers(
    canvas: HTMLCanvasElement,
    locked: boolean,
  ): void {
    if (locked) return;

    const toNorm = (
      clientX: number,
      clientY: number,
    ): StartBoxPoint | null => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const dims = this.getMapDims();
      const vp = computeMinimapViewport(dims.w, dims.h, rect.width, rect.height);
      if (vp.drawW <= 0 || vp.drawH <= 0) return null;
      const localX = clientX - rect.left;
      const localY = clientY - rect.top;
      return clampPointToMap(
        (localX - vp.offsetX) / vp.drawW,
        (localY - vp.offsetY) / vp.drawH,
      );
    };

    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const norm = toNorm(e.clientX, e.clientY);
      if (!norm) return;
      canvas.setPointerCapture(e.pointerId);
      if (e.shiftKey) {
        this.updateShiftState(true);
        this.lassoPoints = [norm];
        this.dragStart = null;
        this.dragCurrent = null;
      } else {
        this.lassoPoints = null;
        this.dragStart = norm;
        this.dragCurrent = norm;
      }
      this.drawCanvas();
    });

    canvas.addEventListener('pointermove', (e) => {
      if (this.lassoPoints) {
        const norm = toNorm(e.clientX, e.clientY);
        if (!norm) return;
        const last = this.lassoPoints[this.lassoPoints.length - 1];
        const dist = Math.hypot(norm.x - last.x, norm.y - last.y);
        const onEdge = (p: StartBoxPoint) =>
          p.x === 0 || p.x === 1 || p.y === 0 || p.y === 1;
        const isCorner =
          (norm.x === 0 || norm.x === 1) && (norm.y === 0 || norm.y === 1);
        const edgeTransition = onEdge(norm) !== onEdge(last) || isCorner;
        if (dist >= 0.01 || (edgeTransition && dist > 0.001)) {
          this.lassoPoints.push(norm);
          this.drawCanvas();
        }
        return;
      }
      if (!this.dragStart) return;
      const norm = toNorm(e.clientX, e.clientY);
      if (!norm) return;
      this.dragCurrent = norm;
      this.drawCanvas();
    });

    const finishDrag = (commit: boolean) => {
      if (this.lassoPoints) {
        const raw = this.lassoPoints;
        this.lassoPoints = null;
        if (!commit || !this.latestState?.customLobby) {
          this.drawCanvas();
          return;
        }
        const simplified = simplifyStartPolygon(raw, 0.012, 32);
        if (simplified.length >= 3) {
          let minX = Infinity;
          let minY = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          for (const pt of simplified) {
            if (pt.x < minX) minX = pt.x;
            if (pt.y < minY) minY = pt.y;
            if (pt.x > maxX) maxX = pt.x;
            if (pt.y > maxY) maxY = pt.y;
          }
          if (maxX - minX >= 0.03 && maxY - minY >= 0.03) {
            const custom = this.latestState.customLobby;
            const bbox = polygonBoundingRect(simplified, 0.05);
            const catalogEntry = this.findCatalogEntry(custom.mapName);
            const officialSet =
              custom.startBoxPresetIndex !== null &&
              catalogEntry?.startboxesSets[custom.startBoxPresetIndex]
                ? catalogEntry.startboxesSets[custom.startBoxPresetIndex]
                : null;

            const nextTeams = custom.allyTeams.map((team, idx) => {
              if (idx === this.selectedEditTeamIdx) {
                return {
                  ...team,
                  startBox: bbox,
                  startPoly: simplified,
                };
              }
              if (
                (!team.startPoly || team.startPoly.length < 3) &&
                officialSet?.startboxes[idx]?.poly &&
                officialSet.startboxes[idx].poly.length >= 3
              ) {
                return {
                  ...team,
                  startPoly: normalizePolyPoints(
                    officialSet.startboxes[idx].poly,
                  ),
                };
              }
              return team;
            });

            this.props.onUpdateCustomConfig({
              allyTeams: nextTeams,
              startBoxPresetIndex: null,
              startBoxesSetEncoded: null,
            });
            return;
          }
        }
        this.drawCanvas();
        return;
      }

      if (!this.dragStart || !this.dragCurrent || !this.latestState?.customLobby) {
        this.dragStart = null;
        this.dragCurrent = null;
        return;
      }
      const start = this.dragStart;
      const end = this.dragCurrent;
      this.dragStart = null;
      this.dragCurrent = null;

      if (!commit) {
        this.drawCanvas();
        return;
      }

      const custom = this.latestState.customLobby;
      const newBox = normalizeStartBoxFromDrag(
        start.x,
        start.y,
        end.x,
        end.y,
        0.05,
      );
      const catalogEntry = this.findCatalogEntry(custom.mapName);
      const officialSet =
        custom.startBoxPresetIndex !== null &&
        catalogEntry?.startboxesSets[custom.startBoxPresetIndex]
          ? catalogEntry.startboxesSets[custom.startBoxPresetIndex]
          : null;
      const nextTeams = custom.allyTeams.map((team, idx) => {
        if (idx === this.selectedEditTeamIdx) {
          const { startPoly: _drop, ...rest } = team;
          return { ...rest, startBox: newBox };
        }
        const officialBox = officialSet?.startboxes[idx];
        if (officialBox && (!team.startPoly || team.startPoly.length < 3)) {
          const preservedRect = clampStartBoxRect(officialBox.rect);
          if (officialBox.poly && officialBox.poly.length >= 3) {
            return {
              ...team,
              startBox: preservedRect,
              startPoly: normalizePolyPoints(officialBox.poly),
            };
          }
          return {
            ...team,
            startBox: preservedRect,
          };
        }
        return team;
      });

      this.props.onUpdateCustomConfig({
        allyTeams: nextTeams,
        startBoxPresetIndex: null,
        startBoxesSetEncoded: null,
      });
    };

    canvas.addEventListener('pointerup', () => finishDrag(true));
    canvas.addEventListener('pointercancel', () => finishDrag(false));
  }

  private drawCanvas(): void {
    const canvas = this.minimapCanvas;
    const state = this.latestState;
    if (!canvas || !state?.customLobby) return;

    const custom = state.customLobby;
    const parent = canvas.parentElement;
    const cssWidth = Math.max(240, parent?.clientWidth ?? canvas.clientWidth ?? 360);
    const cssHeight = 310;
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    if (
      canvas.width !== Math.round(cssWidth * dpr) ||
      canvas.height !== Math.round(cssHeight * dpr)
    ) {
      canvas.width = Math.round(cssWidth * dpr);
      canvas.height = Math.round(cssHeight * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssWidth, cssHeight);
    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    const dims = this.getMapDims();
    const vp = computeMinimapViewport(dims.w, dims.h, cssWidth, cssHeight);

    const backdrop = this.waterBackdrop(vp.drawW * dpr, vp.drawH * dpr)
      ?? (this.minimapImageReady ? this.minimapImage : null);
    if (backdrop) {
      ctx.drawImage(
        backdrop,
        vp.offsetX,
        vp.offsetY,
        vp.drawW,
        vp.drawH,
      );
      ctx.fillStyle = 'rgba(7, 10, 15, 0.2)';
      ctx.fillRect(vp.offsetX, vp.offsetY, vp.drawW, vp.drawH);
    } else {
      ctx.fillStyle = '#0e131b';
      ctx.fillRect(vp.offsetX, vp.offsetY, vp.drawW, vp.drawH);
      ctx.strokeStyle = 'rgba(148, 175, 214, 0.12)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 8; i += 1) {
        const gx = vp.offsetX + (vp.drawW * i) / 8;
        const gy = vp.offsetY + (vp.drawH * i) / 8;
        ctx.beginPath();
        ctx.moveTo(gx, vp.offsetY);
        ctx.lineTo(gx, vp.offsetY + vp.drawH);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(vp.offsetX, gy);
        ctx.lineTo(vp.offsetX + vp.drawW, gy);
        ctx.stroke();
      }
      if (this.minimapImageFailed) {
        ctx.fillStyle = '#9fb0cc';
        ctx.font = '12px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          `Map preview unavailable (${custom.mapName})`,
          vp.offsetX + vp.drawW / 2,
          vp.offsetY + vp.drawH / 2,
        );
      }
    }

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(vp.offsetX, vp.offsetY, vp.drawW, vp.drawH);

    const catalogEntry = this.findCatalogEntry(custom.mapName);
    const officialSet =
      custom.startBoxPresetIndex !== null &&
      catalogEntry?.startboxesSets[custom.startBoxPresetIndex]
        ? catalogEntry.startboxesSets[custom.startBoxPresetIndex]
        : null;

    const isFfa = Boolean(custom.isFfa);
    const ffaBadge = isFfa ? 'FFA' : undefined;

    // The Raptor opponent is added at launch and has no player slots.
    const previewTeams: CustomAllyTeamConfig[] = isSiegeRoom(state)
      ? [...custom.allyTeams, {
          allyTeamId: 1, name: 'Raptors',
          startBox: { left: 0.75, top: 0, right: 1, bottom: 1 },
        }]
      : custom.allyTeams;
    previewTeams.forEach((team, idx) => {
      const color = ALLY_BOX_COLORS[idx % ALLY_BOX_COLORS.length];
      const boxLabel = isFfa ? `P${idx + 1}` : team.name || `Team ${idx + 1}`;
      const isLassoingThis =
        Boolean(this.lassoPoints && this.lassoPoints.length > 0) &&
        idx === this.selectedEditTeamIdx;
      const isDraggingThis =
        Boolean(this.dragStart && this.dragCurrent) &&
        idx === this.selectedEditTeamIdx;

      const officialBox =
        !isDraggingThis && !isLassoingThis && officialSet
          ? officialSet.startboxes[idx]
          : undefined;

      if (isLassoingThis && this.lassoPoints) {
        const pts = this.lassoPoints;
        const firstPx = vp.offsetX + pts[0].x * vp.drawW;
        const firstPy = vp.offsetY + pts[0].y * vp.drawH;

        if (pts.length >= 2) {
          ctx.beginPath();
          pts.forEach((pt, pIdx) => {
            const px = vp.offsetX + pt.x * vp.drawW;
            const py = vp.offsetY + pt.y * vp.drawH;
            if (pIdx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          if (pts.length >= 3) {
            ctx.closePath();
            ctx.fillStyle = hexToRgba(color, 0.28);
            ctx.fill();
          }

          // Solid stroke along drawn path
          ctx.beginPath();
          pts.forEach((pt, pIdx) => {
            const px = vp.offsetX + pt.x * vp.drawW;
            const py = vp.offsetY + pt.y * vp.drawH;
            if (pIdx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.strokeStyle = color;
          ctx.lineWidth = 2.5;
          ctx.stroke();

          // Dashed closing segment back to start point
          const last = pts[pts.length - 1];
          const lastPx = vp.offsetX + last.x * vp.drawW;
          const lastPy = vp.offsetY + last.y * vp.drawH;
          ctx.save();
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(lastPx, lastPy);
          ctx.lineTo(firstPx, firstPy);
          ctx.strokeStyle = hexToRgba(color, 0.85);
          ctx.lineWidth = 1.75;
          ctx.stroke();
          ctx.restore();
        }

        // Crisp start-point dot
        ctx.beginPath();
        ctx.arc(firstPx, firstPy, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = '#090d14';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        if (pts.length >= 3) {
          const c = polygonCentroid(pts);
          this.drawBoxLabel(
            ctx,
            boxLabel,
            vp.offsetX + c.x * vp.drawW,
            vp.offsetY + c.y * vp.drawH,
            color,
            ffaBadge,
          );
        }
      } else if (
        !isDraggingThis &&
        team.startPoly &&
        team.startPoly.length >= 3
      ) {
        const poly = normalizePolyPoints(team.startPoly);
        ctx.beginPath();
        poly.forEach((pt, pIdx) => {
          const px = vp.offsetX + pt.x * vp.drawW;
          const py = vp.offsetY + pt.y * vp.drawH;
          if (pIdx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.closePath();
        ctx.fillStyle = hexToRgba(color, 0.24);
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = idx === this.selectedEditTeamIdx ? 2.5 : 1.75;
        ctx.stroke();

        const c = polygonCentroid(poly);
        this.drawBoxLabel(
          ctx,
          boxLabel,
          vp.offsetX + c.x * vp.drawW,
          vp.offsetY + c.y * vp.drawH,
          color,
          ffaBadge,
        );
      } else if (officialBox && officialBox.poly.length >= 3) {
        const poly = normalizePolyPoints(officialBox.poly);
        ctx.beginPath();
        poly.forEach((pt, pIdx) => {
          const px = vp.offsetX + pt.x * vp.drawW;
          const py = vp.offsetY + pt.y * vp.drawH;
          if (pIdx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.closePath();
        ctx.fillStyle = hexToRgba(color, 0.24);
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = idx === this.selectedEditTeamIdx ? 2.5 : 1.75;
        ctx.stroke();

        const c = polygonCentroid(poly);
        this.drawBoxLabel(
          ctx,
          boxLabel,
          vp.offsetX + c.x * vp.drawW,
          vp.offsetY + c.y * vp.drawH,
          color,
          ffaBadge,
        );
      } else {
        const box = isDraggingThis
          ? normalizeStartBoxFromDrag(
              this.dragStart!.x,
              this.dragStart!.y,
              this.dragCurrent!.x,
              this.dragCurrent!.y,
              0.05,
            )
          : team.startBox;

        const rx = vp.offsetX + box.left * vp.drawW;
        const ry = vp.offsetY + box.top * vp.drawH;
        const rw = Math.max(4, (box.right - box.left) * vp.drawW);
        const rh = Math.max(4, (box.bottom - box.top) * vp.drawH);

        ctx.fillStyle = hexToRgba(color, isDraggingThis ? 0.34 : 0.24);
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeStyle = color;
        ctx.lineWidth = idx === this.selectedEditTeamIdx ? 2.5 : 1.75;
        ctx.strokeRect(rx, ry, rw, rh);

        this.drawBoxLabel(
          ctx,
          boxLabel,
          rx + rw / 2,
          ry + rh / 2,
          color,
          ffaBadge,
        );
      }
    });

    ctx.restore();
  }

  private drawBoxLabel(
    ctx: CanvasRenderingContext2D,
    label: string,
    cx: number,
    cy: number,
    color: string,
    badge?: string,
  ): void {
    ctx.font = '700 12px Rajdhani, Inter, system-ui, sans-serif';
    const textW = ctx.measureText(label).width;
    const padX = 7;
    let badgeW = 0;
    const badgePadX = 4;
    const badgeGap = 5;
    if (badge) {
      ctx.font = '700 10px Rajdhani, Inter, system-ui, sans-serif';
      badgeW = ctx.measureText(badge).width + badgePadX * 2;
    }

    const boxW =
      textW + padX * 2 + (badge ? badgeGap + badgeW : 0);
    const boxH = 20;
    const left = cx - boxW / 2;
    const top = cy - boxH / 2;

    ctx.fillStyle = 'rgba(7, 10, 15, 0.86)';
    ctx.fillRect(left, top, boxW, boxH);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.strokeRect(left, top, boxW, boxH);

    ctx.font = '700 12px Rajdhani, Inter, system-ui, sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, left + padX, cy + 0.5);

    if (badge) {
      const bx = left + padX + textW + badgeGap;
      const by = top + 3;
      const bh = boxH - 6;
      ctx.fillStyle = 'rgba(242, 169, 0, 0.24)';
      ctx.fillRect(bx, by, badgeW, bh);
      ctx.strokeStyle = 'rgba(242, 169, 0, 0.8)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, badgeW, bh);
      ctx.font = '700 10px Rajdhani, Inter, system-ui, sans-serif';
      ctx.fillStyle = '#fde68a';
      ctx.textAlign = 'center';
      ctx.fillText(badge, bx + badgeW / 2, cy + 0.5);
    }
  }

  private openModal(): void {
    if (this.modalOpen) return;
    this.modalOpen = true;
    this.modalVisibleLimit = 48;
    this.customMapInput = this.latestState?.customLobby?.mapName ?? '';

    const overlay = el('div', {
      className: 'map-picker-backdrop',
      attrs: {
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': 'map-picker-modal-title',
      },
    });
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        this.closeModal();
      }
    });

    this.modalKeyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.closeModal();
      }
    };
    document.addEventListener('keydown', this.modalKeyHandler);

    this.modalOverlayEl = overlay;
    document.body.append(overlay);
    this.renderModalBody();
    document.getElementById('map-picker-search')?.focus();
  }

  private closeModal(): void {
    this.modalOpen = false;
    if (this.modalKeyHandler) {
      document.removeEventListener('keydown', this.modalKeyHandler);
      this.modalKeyHandler = null;
    }
    if (this.modalOverlayEl) {
      this.modalOverlayEl.remove();
      this.modalOverlayEl = null;
    }
  }

  private selectMapEntry(entry: BarMapCatalogEntry): void {
    const scav = isScavRoom(this.latestState);
    if (scav || isGlasswakeRoom(this.latestState) || isSiegeRoom(this.latestState)) {
      this.props.onUpdateCustomConfig({
        mapName: entry.springName,
        mapFileName: entry.fileName || undefined,
        ...(scav ? scavStartLayout(entry) : {}),
      });
      this.closeModal();
      return;
    }
    const count = this.latestState?.customLobby?.allyTeams.length ?? 2;
    const presetIdx = findBestStartboxSetIndex(entry, count);
    const allyTeams =
      presetIdx !== null
        ? startboxesSetToAllyTeams(entry, presetIdx, count)
        : undefined;

    this.props.onUpdateCustomConfig({
      mapName: entry.springName,
      mapFileName: entry.fileName || undefined,
      startBoxPresetIndex: presetIdx,
      startBoxesSetEncoded: entry.teiserverStartboxesEncoded ?? null,
      ...(allyTeams ? { allyTeams } : {}),
    });
    this.closeModal();
  }

  private renderModalBody(): void {
    const overlay = this.modalOverlayEl;
    if (!overlay) return;
    clearChildren(overlay);

    const closeBtn = el('button', {
      className: 'btn btn-ghost btn-sm',
      text: 'Close',
      attrs: { type: 'button' },
    });
    closeBtn.addEventListener('click', () => this.closeModal());

    const searchInput = el('input', {
      className: 'input',
      attrs: {
        id: 'map-picker-search',
        type: 'search',
        placeholder: 'Search map name, author, or tag (e.g. isthmus, 1v1, metal)…',
      },
    });
    searchInput.value = this.modalSearch;

    const gridContainer = el('div', { className: 'map-picker-grid' });
    const countLabel = el('span', { className: 'field-hint' });

    const renderGrid = () => {
      clearChildren(gridContainer);
      if (this.mapCatalogLoading && this.mapCatalog.length === 0) {
        countLabel.textContent = 'Loading catalog…';
        gridContainer.append(
          el('p', {
            className: 'empty-note',
            text: 'Loading BAR map catalog…',
          }),
        );
        return;
      }

      if (this.mapCatalogError && this.mapCatalog.length === 0) {
        countLabel.textContent = 'Catalog unavailable';
        gridContainer.append(
          el('p', {
            className: 'field-error',
            text: `Failed to load map catalog: ${this.mapCatalogError}`,
          }),
        );
        return;
      }

      const filtered = sortMapCatalog(
        filterMapCatalog(
          this.mapCatalog,
          this.modalSearch,
          this.modalCategory,
        ),
        this.modalSort,
      );
      countLabel.textContent = `${filtered.length} map${filtered.length === 1 ? '' : 's'}`;

      if (filtered.length === 0) {
        gridContainer.append(
          el('p', {
            className: 'empty-note',
            text: 'No maps matched your search. You can still enter any custom map name above.',
          }),
        );
        return;
      }

      const currentMapLow =
        this.latestState?.customLobby?.mapName.toLowerCase() ?? '';
      const visibleEntries = filtered.slice(0, this.modalVisibleLimit);

      for (const entry of visibleEntries) {
        const isCurrent = entry.springName.toLowerCase() === currentMapLow;
        const fallbackThumbSrc = getCatalogMinimapUrl(
          entry.springName,
          this.latestToken,
        );
        const thumbSrc = entry.previewUrl || fallbackThumbSrc;

        const img = el('img', {
          className: 'map-card-thumb',
          attrs: {
            src: thumbSrc,
            alt: entry.displayName,
            loading: 'lazy',
          },
        });
        let triedFallback = thumbSrc === fallbackThumbSrc;
        img.addEventListener('error', () => {
          if (!triedFallback) {
            triedFallback = true;
            img.src = fallbackThumbSrc;
            return;
          }
          img.style.visibility = 'hidden';
        });

        const plays = entry.playCount ?? 0;
        const relPlayed = formatRelativePlayedTime(entry.lastPlayedAt);
        const playedStripText =
          plays > 0
            ? relPlayed
              ? `Played ${plays}× · ${relPlayed}`
              : `Played ${plays}×`
            : '';

        const card = el(
          'button',
          {
            className: `map-card ${isCurrent ? 'is-selected' : ''}`,
            attrs: { type: 'button' },
          },
          el('div', { className: 'map-card-thumb-wrap' },
            img,
            entry.certified
              ? el('span', { className: 'map-card-badge', text: 'Certified' })
              : null,
          ),
          el('div', { className: 'map-card-body' },
            el('strong', { className: 'map-card-title', text: entry.displayName }),
            el('span', {
              className: 'map-card-meta',
              text: `${entry.width}×${entry.height} · ${entry.playerCountMin}–${entry.playerCountMax}p`,
            }),
            entry.author
              ? el('span', { className: 'map-card-author', text: entry.author })
              : null,
            playedStripText
              ? el('span', { className: 'map-card-stats', text: playedStripText })
              : null,
          ),
        );
        card.addEventListener('click', () => {
          this.selectMapEntry(entry);
        });
        gridContainer.append(card);
      }

      if (filtered.length > this.modalVisibleLimit) {
        const remaining = filtered.length - this.modalVisibleLimit;
        const loadMoreBtn = el('button', {
          className: 'btn btn-secondary btn-sm map-picker-load-more',
          text: `Show More (${remaining} remaining)`,
          attrs: { type: 'button' },
        });
        loadMoreBtn.addEventListener('click', () => {
          this.modalVisibleLimit += 48;
          renderGrid();
        });
        gridContainer.append(
          el('div', { className: 'map-picker-load-more-wrap' }, loadMoreBtn),
        );
      }
    };

    searchInput.addEventListener('input', () => {
      this.modalSearch = searchInput.value;
      this.modalVisibleLimit = 48;
      renderGrid();
    });

    const filterRow = el('div', { className: 'map-picker-filters' });
    const categories: Array<{ id: MapFilterCategory; label: string }> = [
      { id: 'all', label: 'All' },
      { id: 'certified', label: 'Certified' },
      { id: '1v1', label: '1v1' },
      { id: 'team', label: 'Team / 8v8' },
      { id: 'ffa', label: 'FFA' },
    ];
    for (const cat of categories) {
      const pill = el('button', {
        className: `preview-filter-chip ${this.modalCategory === cat.id ? 'is-active' : ''}`,
        text: cat.label,
        attrs: { type: 'button' },
      });
      pill.addEventListener('click', () => {
        this.modalCategory = cat.id;
        this.modalVisibleLimit = 48;
        for (const child of filterRow.querySelectorAll('button')) {
          child.classList.remove('is-active');
        }
        pill.classList.add('is-active');
        renderGrid();
      });
      filterRow.append(pill);
    }

    const sortSelect = el('select', {
      className: 'input input-sm map-picker-sort',
      attrs: { 'aria-label': 'Sort maps' },
    });
    const sortOptions: Array<{ id: MapSortMode; label: string }> = [
      { id: 'popular', label: 'Sort: Popular' },
      { id: 'recent', label: 'Sort: Recently Played' },
      { id: 'name', label: 'Sort: A–Z' },
      { id: 'size', label: 'Sort: Size' },
    ];
    for (const s of sortOptions) {
      const opt = el('option', {
        text: s.label,
        attrs: { value: s.id },
      });
      if (this.modalSort === s.id) {
        opt.selected = true;
      }
      sortSelect.append(opt);
    }
    sortSelect.addEventListener('change', () => {
      this.modalSort = sortSelect.value as MapSortMode;
      this.modalVisibleLimit = 48;
      renderGrid();
    });

    // Custom / arbitrary map name entry
    const customForm = el('form', { className: 'map-picker-custom-form' });
    const customInput = el('input', {
      className: 'input input-sm',
      attrs: {
        type: 'text',
        placeholder: 'Or type exact Spring map name…',
        'aria-label': 'Custom map name',
      },
    });
    customInput.value = this.customMapInput;
    customInput.addEventListener('input', () => {
      this.customMapInput = customInput.value;
    });
    const customApplyBtn = el('button', {
      className: 'btn btn-secondary btn-sm',
      text: 'Use Map Name',
      attrs: { type: 'submit' },
    });
    customForm.append(customInput, customApplyBtn);
    customForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = customInput.value.trim();
      if (!val) return;
      const catalogMatch = this.findCatalogEntry(val);
      if (catalogMatch) {
        this.selectMapEntry(catalogMatch);
        return;
      }
      this.props.onUpdateCustomConfig({
        mapName: val,
        mapFileName: undefined,
        ...(isScavRoom(this.latestState)
          ? scavStartLayout()
          : isGlasswakeRoom(this.latestState) || isSiegeRoom(this.latestState)
            ? {}
            : { startBoxPresetIndex: null, startBoxesSetEncoded: null }),
      });
      this.closeModal();
    });

    const modal = el('div', { className: 'panel map-picker-modal' },
      el('div', { className: 'map-picker-header' },
        el('h2', {
          className: 'panel-title',
          text: isGlasswakeRoom(this.latestState) ? 'Choose a land map with an open center' : 'Select Map',
          attrs: { id: 'map-picker-modal-title' },
        }),
        countLabel,
        closeBtn,
      ),
      el('div', { className: 'map-picker-toolbar' },
        searchInput,
        filterRow,
        sortSelect,
      ),
      customForm,
      gridContainer,
    );

    renderGrid();
    overlay.append(modal);
  }
}
