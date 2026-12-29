import type { BarModOptionsCatalog, RoomState } from '@within-reason/shared';
import { fetchMapCatalog, fetchModOptionsCatalog, fetchMutatorCatalog, fetchPresets } from '../../api.js';
import type { MapAndBoxesPanel } from '../../components/MapAndBoxesPanel.js';
import type { ModOptionsPanel } from '../../components/ModOptionsPanel.js';
import type { RosterBoard } from '../../components/RosterBoard.js';
import {
  filterUnitMutatorPacks, isArmsRaceRoom, isGlasswakeRoom, isLastTollRoom, isRtdRoom, isSiegeRoom,
} from '../../customLobbyLogic.js';

/** A workspace owns its catalogs. Requests from an old room cannot target new panels. */
export class RoomCatalogs {
  private disposed = false;
  private started = false;
  private gameType?: string;
  private selection = 0;
  private readonly options = new Map<string, Promise<BarModOptionsCatalog>>();

  constructor(
    private readonly maps: Pick<MapAndBoxesPanel, 'setMapCatalog'>,
    private readonly settings: Pick<ModOptionsPanel, 'setCatalog' | 'setMutatorCatalog' | 'setCustomUnitsCatalog' | 'setPresets'>,
    private readonly roster: Pick<RosterBoard, 'setMapCatalog' | 'setAiCatalog'>,
  ) {}

  update(state: RoomState): void {
    if (this.disposed || !state.customLobby || isRtdRoom(state) || isLastTollRoom(state)) return;
    const armsRace = isArmsRaceRoom(state);
    const builtIn = armsRace || isSiegeRoom(state) || isGlasswakeRoom(state);
    if (!this.started) {
      this.started = true;
      this.loadMaps();
      if (!armsRace) this.loadUnits();
      if (!builtIn) {
        fetchPresets().then(
          presets => { if (!this.disposed) this.settings.setPresets(presets); },
          () => { if (!this.disposed) this.settings.setPresets([]); },
        );
      }
    }
    const gameType = state.customLobby.gameType;
    if (builtIn || this.gameType === gameType) return;
    this.gameType = gameType;
    this.settings.setCatalog(null, { loading: true });
    this.roster.setAiCatalog([], []);
    this.loadOptions(gameType);
  }

  destroy(): void {
    this.disposed = true;
    this.options.clear();
  }

  private loadMaps(): void {
    this.maps.setMapCatalog([], { loading: true });
    fetchMapCatalog().then(({ maps }) => {
      if (this.disposed) return;
      const entries = Array.isArray(maps) ? maps : [];
      this.maps.setMapCatalog(entries);
      this.roster.setMapCatalog(entries);
    }, error => {
      if (!this.disposed) this.maps.setMapCatalog([], {
        error: error instanceof Error ? error.message : 'Failed to load maps',
      });
    });
  }

  private loadUnits(): void {
    fetchMutatorCatalog().then(({ mutators, units }) => {
      if (this.disposed) return;
      const packs = filterUnitMutatorPacks(Array.isArray(mutators) ? mutators : []);
      this.settings.setMutatorCatalog(packs);
      this.settings.setCustomUnitsCatalog(
        Array.isArray(units) && units.length ? units : packs.flatMap(pack => pack.units ?? []),
      );
    }, () => {
      // Leave the unit catalog unknown. An empty list would strip units from presets.
    });
  }

  private loadOptions(gameType: string): void {
    // Switching A → B → A while A is pending reuses the request, with only one render.
    const selection = ++this.selection;
    let request = this.options.get(gameType);
    if (!request) {
      request = fetchModOptionsCatalog(gameType || undefined);
      this.options.set(gameType, request);
    }

    request.then(catalog => {
      if (this.disposed || this.selection !== selection) return;
      this.settings.setCatalog(catalog);
      this.roster.setAiCatalog(catalog.luaAIs, catalog.skirmishAIs);
    }, error => {
      this.options.delete(gameType);
      if (this.disposed || this.selection !== selection) return;
      this.settings.setCatalog(null, {
        error: error instanceof Error ? error.message : 'Failed to load ModOptions',
      });
    });
  }
}
