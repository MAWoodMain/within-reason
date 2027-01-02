import {
  formatWaterLavaBadgeLabel, hasActiveWaterLavaOverlay, parseWaterLavaDraftFromModOptions,
  resolveLavaTideSchedule, type MapTerrainMetadata,
  type BarMapCatalogEntry,
  type CustomAllyTeamConfig,
  type RoomState,
  type CustomLobbyConfig,
  type StartPosType,
} from '@within-reason/shared';

import './map-and-boxes.css';
import { MapPicker } from './MapPicker.js';
import { fetchMapTerrain, getCatalogHeightmapUrl, getCatalogMinimapUrl } from '../api.js';
import { WaterLavaPlannerModal, type WaterLavaPlannerModalProps } from './WaterLavaPlannerModal.js';
import { scavBriefing } from './ScavBriefing.js';
import { WaterLavaCanvasRenderer, extractHeightmapSampleGrid, type HeightmapSampleGrid } from './WaterLavaCanvasRenderer.js';
import {
  ALLY_BOX_COLORS,
  buildSyntheticStartBoxes,
  clampStartBoxRect,
  findBestStartboxSetIndex,
  formatRelativePlayedTime,
  isArmsRaceRoom,
  isGlasswakeRoom,
  isLastTollRoom,
  isRtdRoom,
  isMobaRoom,
  isSiegeRoom,
  isScavRoom,
  isTdRoom,
  normalizePolyPoints,
  scavStartLayout,
  startboxesSetToAllyTeams,
  type SyntheticBoxPreset,
} from '../customLobbyLogic.js';
import { clearChildren, el } from '../dom.js';
import {
  captureFocus,
  clampPopoverToViewport,
  restoreFocus,
} from '../features/lobby/focusGuard.js';
import { drawStartBoxes } from '../features/lobby/maps/drawStartBoxes.js';
import { attachStartBoxEditor, editStartBoxes, type StartBoxDrag } from '../features/lobby/maps/startBoxEditor.js';
import { mobaRiftCard } from '../features/lobby/maps/mobaRiftCard.js';
import { tdArenaCard } from '../features/lobby/maps/tdArenaCard.js';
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

export class MapAndBoxesPanel {
  private readonly root: HTMLElement;
  private readonly props: MapAndBoxesPanelProps;

  private readonly picker = new MapPicker();
  private browseButton: HTMLButtonElement | null = null;

  private latestState: RoomState | null = null;
  private latestToken = '';
  private latestCanEdit = false;

  private selectedEditTeamIdx = 0;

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

  private drag: StartBoxDrag | null = null;
  private deferredRenderArgs: { state: RoomState; token: string; canEdit: boolean } | null = null;
  private drawMode: 'rect' | 'lasso' = 'rect';
  private coordsEditorOpen = false;
  private isShiftHeld = false;
  private latestLocked = true;
  private shiftKeyDownHandler: ((e: KeyboardEvent) => void) | null = null;
  private shiftKeyUpHandler: ((e: KeyboardEvent) => void) | null = null;
  private shiftBlurHandler: (() => void) | null = null;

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
    this.picker.setCatalog(maps, options);
    if (this.latestState) {
      this.render(this.latestState, this.latestToken, this.latestCanEdit);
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
    this.picker.close();
    this.detachInfoListeners();
  }

  private setInfoOpen(open: boolean, restoreTrigger = false): void {
    const wasOpen = this.infoOpen;
    this.infoOpen = open;
    if (this.infoBtnEl) {
      this.infoBtnEl.setAttribute('aria-expanded', String(open));
      this.infoBtnEl.classList.toggle('is-open', open);
    }
    if (this.infoPopoverEl) {
      this.infoPopoverEl.hidden = !open;
      if (open) {
        clampPopoverToViewport(this.infoPopoverEl);
        if (!wasOpen) {
          this.infoPopoverEl.focus?.({ preventScroll: true });
        }
      }
    }
    if (open) {
      this.attachInfoListeners();
    } else {
      this.detachInfoListeners();
      if (wasOpen && restoreTrigger) {
        this.infoBtnEl?.focus?.({ preventScroll: true });
      }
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
        if (e.key === 'Escape' && this.infoOpen && !this.picker.isOpen) {
          e.preventDefault();
          this.setInfoOpen(false, true);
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
    const entry = this.picker.findCatalogEntry(custom.mapName);
    const preset = this.selectedLayout(custom);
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
    // Defer canvas DOM replacement while an interactive start-box drag is active
    // so incoming WebSocket state broadcasts never cancel pointer gestures.
    if (
      this.drag !== null &&
      this.minimapCanvas &&
      state.mode === 'custom' &&
      state.customLobby &&
      !isMobaRoom(state) &&
      !isTdRoom(state) &&
      !isRtdRoom(state) &&
      !isLastTollRoom(state)
    ) {
      this.deferredRenderArgs = { state, token, canEdit };
      this.latestState = state;
      this.latestToken = token;
      this.latestCanEdit = canEdit;
      this.drawCanvas();
      return;
    }
    this.deferredRenderArgs = null;

    const focusSnap = captureFocus(this.root);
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
      this.picker.close();
      this.setInfoOpen(false);
      this.infoWrapEl = null;
      this.infoBtnEl = null;
      this.infoPopoverEl = null;
      return;
    }

    if (isMobaRoom(state)) {
      this.picker.close();
      this.setInfoOpen(false);
      this.resizeObserver?.disconnect();
      this.minimapCanvas = null;
      this.root.replaceChildren(mobaRiftCard(state.customLobby, token));
      return;
    }

    if (isTdRoom(state) || isRtdRoom(state) || isLastTollRoom(state)) {
      this.picker.close();
      this.setInfoOpen(false);
      this.resizeObserver?.disconnect();
      this.minimapCanvas = null;
      if (isLastTollRoom(state)) {
        this.root.replaceChildren(lastTollBriefing(state.customLobby.modOptions.lt_mission));
      } else if (isRtdRoom(state)) {
        this.root.replaceChildren(rtdBriefing(state.customLobby.modOptions));
      } else {
        this.root.replaceChildren(tdArenaCard(
          state.customLobby, canEdit, isMatchStatusActive(state.matchStatus),
          id => this.props.onSetModOptions?.({ updates: { td_layout: id } }),
        ));
      }
      restoreFocus(this.root, focusSnap);
      return;
    }

    const custom = state.customLobby;
    const isSiege = isSiegeRoom(state);
    const glasswake = isGlasswakeRoom(state);
    const mapLocked = !canEdit || isMatchStatusActive(state.matchStatus);
    // Glasswake and Hell Raptors hosts can pick a map but can't move the start boxes.
    const locked = mapLocked || glasswake || isSiege;
    this.latestLocked = locked;
    if (mapLocked && this.picker.isOpen) this.picker.close();
    const catalogEntry = this.picker.findCatalogEntry(custom.mapName);
    const isScav = isScavRoom(state);
    const fixedStartMode = isScav || glasswake || isSiege;
    const showPlanner = !fixedStartMode && !isArmsRaceRoom(state);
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
    if (!showPlanner) {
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
      className: 'btn btn-secondary btn-sm',
      text: 'Browse Maps',
      attrs: {
        type: 'button',
        'data-focus-key': 'map-browse-btn',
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
    this.browseButton = browseBtn;
    browseBtn.addEventListener('click', () => {
      if (!mapLocked) {
        this.picker.open({
          currentMap: custom.mapName,
          title: glasswake ? 'Choose a land map with an open center' : 'Select Map',
          token,
          trigger: browseBtn,
          fallbackFocus: () => this.browseButton,
          onChoose: entry => this.selectMapEntry(entry),
        });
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
        'data-focus-key': 'map-meta-info-btn',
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
        tabindex: '-1',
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
      this.setInfoOpen(!this.infoOpen, true);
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
        !canEdit
          ? el('span', {
              className: 'meta-chip view-only-badge',
              text: 'View only · Host controls rules',
            })
          : null,
        fixedStartMode
          ? el('span', { className: 'field-label-inline', text: 'Choose starts in game' })
          : el('label', { className: 'startpos-field' },
              el('span', { className: 'field-label-inline', text: 'Start Pos' }),
              startPosSelect,
            ),
        showPlanner && this.plannerButton,
        canEdit ? browseBtn : null,
      ),
    );

    panel.append(header);

    // Body grid: Start Box Canvas + Controls
    const body = el('div', { className: 'custom-map-body' });

    const canvasCol = el('div', { className: 'startbox-canvas-col' });
    const canvasWrap = el('div', { className: 'startbox-canvas-wrap' });
    const dims = this.getMapDims();
    const mapAspect = Math.max(0.65, Math.min(2.2, dims.w / Math.max(1, dims.h)));
    const canvas = el('canvas', {
      className: `startbox-canvas ${!locked ? 'is-editable' : ''} ${!locked && (this.isShiftHeld || this.drawMode === 'lasso') ? 'is-lasso-ready' : ''}`,
      attrs: {
        role: 'img',
        'aria-label': `Start boxes on ${catalogEntry?.displayName || custom.mapName}`,
      },
    });
    canvas.style.aspectRatio = String(mapAspect);
    this.minimapCanvas = canvas;
    this.drag = null;
    if (!locked) {
      const flushDeferredRender = () => {
        const pending = this.deferredRenderArgs;
        this.deferredRenderArgs = null;
        if (pending) {
          this.render(pending.state, pending.token, pending.canEdit);
        }
      };
      attachStartBoxEditor(canvas, {
        dimensions: () => this.getMapDims(),
        onShift: () => this.updateShiftState(true),
        getMode: () => this.drawMode,
        preview: drag => {
          if (this.minimapCanvas !== canvas) return;
          this.drag = drag;
          this.drawCanvas();
          if (drag === null) {
            flushDeferredRender();
          }
        },
        commit: drag => {
          if (this.minimapCanvas !== canvas) return;
          this.drag = null;
          const activeCustom = this.latestState?.customLobby ?? custom;
          const teams = editStartBoxes(
            activeCustom.allyTeams,
            this.selectedEditTeamIdx,
            this.selectedLayout(activeCustom),
            drag,
          );
          if (!teams) {
            this.drawCanvas();
            flushDeferredRender();
            return;
          }
          this.deferredRenderArgs = null;
          this.props.onUpdateCustomConfig({
            allyTeams: teams, startBoxPresetIndex: null, startBoxesSetEncoded: null,
          });
        },
      });
    }
    canvasWrap.append(canvas);
    canvasCol.append(canvasWrap);
    if (showPlanner && this.overlayBar) canvasCol.append(this.overlayBar);
    if (!locked) {
      const drawModeGroup = el('div', {
        className: 'startbox-draw-mode-group',
        attrs: { role: 'group', 'aria-label': 'Start box draw mode' },
      });
      const modes: Array<{ id: 'rect' | 'lasso'; label: string }> = [
        { id: 'rect', label: 'Rectangle' },
        { id: 'lasso', label: 'Free-Draw' },
      ];
      for (const m of modes) {
        const active = this.drawMode === m.id;
        const btn = el('button', {
          className: `btn btn-xs ${active ? 'btn-secondary is-active-tool' : 'btn-ghost'} startbox-mode-btn`,
          text: m.label,
          attrs: {
            type: 'button',
            'aria-pressed': String(active),
            'data-draw-mode': m.id,
            'data-focus-key': `startbox-mode-${m.id}`,
          },
        });
        btn.addEventListener('click', () => {
          if (this.drawMode === m.id) return;
          this.drawMode = m.id;
          this.render(state, token, canEdit);
        });
        drawModeGroup.append(btn);
      }

      canvasCol.append(
        el(
          'div',
          { className: 'startbox-map-tools-row' },
          drawModeGroup,
          el(
            'p',
            { className: 'startbox-map-caption' },
            'Drag on map · Hold ',
            el('kbd', { text: 'Shift' }),
            ' for free-draw',
          ),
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

    if (this.infoOpen && this.infoPopoverEl) {
      clampPopoverToViewport(this.infoPopoverEl);
    }
    restoreFocus(this.root, focusSnap);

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
      const selectedTeam = custom.allyTeams[this.selectedEditTeamIdx];
      const selectedLabel = getTeamLabel(this.selectedEditTeamIdx, selectedTeam);
      teamSelectorBlock.append(
        el('p', {
          className: 'hint-note',
          text: `Click & drag on the map to draw the start box for ${selectedLabel}.`,
        }),
      );

      if (selectedTeam) {
        const coordsDetails = el('details', {
          className: 'startbox-coords-details',
          attrs: this.coordsEditorOpen ? { open: '' } : undefined,
        });
        coordsDetails.addEventListener('toggle', () => {
          this.coordsEditorOpen = coordsDetails.open;
        });
        coordsDetails.append(
          el('summary', {
            className: 'startbox-coords-summary',
            text: `Edit ${selectedLabel} coordinates (%)`,
          }),
        );
        const coordsForm = el('form', { className: 'startbox-coords-form' });
        const box = clampStartBoxRect(selectedTeam.startBox);
        const makeCoordInput = (
          key: 'left' | 'top' | 'right' | 'bottom',
          label: string,
          val: number,
        ) => {
          const id = `startbox-coord-${key}`;
          const input = el('input', {
            className: 'input input-xs startbox-coord-input',
            attrs: {
              id,
              name: key,
              type: 'number',
              min: '0',
              max: '100',
              step: '1',
              value: String(Math.round(val * 100)),
              'aria-label': `${selectedLabel} ${label} percent`,
            },
          });
          input.value = String(Math.round(val * 100));
          return {
            input,
            field: el(
              'label',
              { className: 'startbox-coord-field', attrs: { for: id } },
              el('span', { className: 'startbox-coord-label', text: label }),
              input,
            ),
          };
        };
        const leftCtrl = makeCoordInput('left', 'Left %', box.left);
        const topCtrl = makeCoordInput('top', 'Top %', box.top);
        const rightCtrl = makeCoordInput('right', 'Right %', box.right);
        const bottomCtrl = makeCoordInput('bottom', 'Bottom %', box.bottom);
        const applyBoxBtn = el('button', {
          className: 'btn btn-secondary btn-xs',
          text: 'Apply Box',
          attrs: { type: 'submit', 'data-focus-key': 'startbox-coords-apply' },
        });
        coordsForm.append(
          el(
            'div',
            { className: 'startbox-coords-grid' },
            leftCtrl.field,
            topCtrl.field,
            rightCtrl.field,
            bottomCtrl.field,
          ),
          applyBoxBtn,
        );
        coordsForm.addEventListener('submit', (e) => {
          e.preventDefault();
          const l = Number(leftCtrl.input.value) / 100;
          const t = Number(topCtrl.input.value) / 100;
          const r = Number(rightCtrl.input.value) / 100;
          const b = Number(bottomCtrl.input.value) / 100;
          if (![l, t, r, b].every(Number.isFinite)) return;
          const clamped = clampStartBoxRect({
            left: Math.min(l, r),
            top: Math.min(t, b),
            right: Math.max(l, r),
            bottom: Math.max(t, b),
          });
          const allyTeams: CustomAllyTeamConfig[] = custom.allyTeams.map(
            (tm, i) => {
              if (i !== this.selectedEditTeamIdx) return tm;
              const { startPoly: _drop, ...rest } = tm;
              return { ...rest, startBox: clamped };
            },
          );
          this.props.onUpdateCustomConfig({
            allyTeams,
            startBoxPresetIndex: null,
            startBoxesSetEncoded: null,
          });
        });
        coordsDetails.append(coordsForm);
        teamSelectorBlock.append(coordsDetails);
      }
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
            className: `btn btn-xs btn-secondary${isActive ? ' is-active-preset' : ''}`,
            text: label,
            attrs: {
              type: 'button',
              'aria-pressed': String(isActive),
              'data-focus-key': `map-layout-preset-${idx}`,
            },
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

  private getMapDims(): { w: number; h: number } {
    const custom = this.latestState?.customLobby;
    if (custom) {
      const entry = this.picker.findCatalogEntry(custom.mapName);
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

  private drawCanvas(): void {
    const state = this.latestState;
    if (!this.minimapCanvas || !state?.customLobby) return;
    const custom = state.customLobby;
    drawStartBoxes(this.minimapCanvas, {
      custom,
      siege: isSiegeRoom(state),
      selectedIndex: this.selectedEditTeamIdx,
      drag: this.drag,
      officialSet: this.selectedLayout(custom),
      dims: this.getMapDims(),
      imageFailed: this.minimapImageFailed,
      backdrop: (w, h) => this.waterBackdrop(w, h) ?? (this.minimapImageReady ? this.minimapImage : null),
    });
  }

  private selectedLayout(custom: CustomLobbyConfig) {
    if (custom.startBoxPresetIndex === null) return undefined;
    return this.picker.findCatalogEntry(custom.mapName)?.startboxesSets[custom.startBoxPresetIndex];
  }

  private selectMapEntry(entry: BarMapCatalogEntry | string): void {
    if (typeof entry === 'string') {
      this.props.onUpdateCustomConfig({
        mapName: entry,
        mapFileName: undefined,
        ...(isScavRoom(this.latestState)
          ? scavStartLayout()
          : isGlasswakeRoom(this.latestState) || isSiegeRoom(this.latestState)
            ? {}
            : { startBoxPresetIndex: null, startBoxesSetEncoded: null }),
      });
      return;
    }
    const scav = isScavRoom(this.latestState);
    if (scav || isGlasswakeRoom(this.latestState) || isSiegeRoom(this.latestState)) {
      this.props.onUpdateCustomConfig({
        mapName: entry.springName,
        mapFileName: entry.fileName || undefined,
        ...(scav ? scavStartLayout(entry) : {}),
      });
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
  }
}
