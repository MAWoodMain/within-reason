import { SCAV_DEFAULT_MOD_OPTIONS, type BarMapCatalogEntry } from '@within-reason/shared';
import { ApiError, fetchMapCatalog, getCatalogMinimapUrl, type CreateCustomRoomParams } from '../../api.js';
import { scavStartLayout } from '../../customLobbyLogic.js';
import { renderScavPresets } from '../../components/ScavConfigurator.js';
import { el } from '../../dom.js';
import { lobbyCover } from '../../components/LobbyCover.js';
import { gameModeNames } from '../../gameModes.js';
import type { HostContext } from './hostForms.js';
import '../../scav-creation.css';

export class ScavHost {
  private scavOptions = { ...SCAV_DEFAULT_MOD_OPTIONS };
  private scavMaps?: Promise<BarMapCatalogEntry[]>;
  private scavMap?: BarMapCatalogEntry;

  params(): CreateCustomRoomParams | undefined {
    const map = this.scavMap;
    if (!map) return;
    const layout = scavStartLayout(map);
    return {
      gameMode: 'scav',
      title: gameModeNames.scav,
      mapName: map.springName,
      mapFileName: map.fileName,
      startPosType: 2,
      modOptions: this.scavOptions,
      startBoxPresetIndex: layout.startBoxPresetIndex,
      allyTeams: layout.allyTeams,
    };
  }

  append(form: HTMLFormElement, { submit, isBusy, dropHostAuth }: HostContext): void {
    const banner = lobbyCover({
      art: 'scavenger-siege',
      kicker: 'Survival  /  Solo or co-op',
      title: gameModeNames.scav,
      description: 'Hold off waves of Scavengers and destroy their bosses. Start alone or invite friends to defend together.',
    });
    const mapSelect = el('select', {
      className: 'input',
      attrs: { id: 'scav-map', name: 'mapName', 'aria-describedby': 'scav-map-hint' },
    });
    const minimap = el('img', { attrs: { alt: '', width: '72', height: '72' } });
    minimap.hidden = true;
    minimap.addEventListener('load', () => { minimap.hidden = false; });
    minimap.addEventListener('error', () => { minimap.hidden = true; });
    const hint = el('span', {
      className: 'field-hint',
      attrs: { id: 'scav-map-hint', role: 'status' },
    });
    const retry = el('button', {
      className: 'btn btn-secondary btn-sm',
      text: 'Retry',
      attrs: { type: 'button' },
    });
    const mapField = el('div', { className: 'scav-map-field' },
      minimap,
      el('div', { className: 'field' },
        el('label', { className: 'field-label', text: 'Map', attrs: { for: 'scav-map' } }),
        mapSelect,
        hint,
      ),
      retry,
    );
    const presets = renderScavPresets(this.scavOptions, isBusy(), (updates) => {
      this.scavOptions = { ...this.scavOptions, ...updates };
    });
    form.append(banner, mapField, el('div', { className: 'field' },
      el('span', { className: 'field-label', text: 'Siege preset' }), presets,
    ));

    const loadMaps = async () => {
      submit.disabled = mapSelect.disabled = retry.hidden = true;
      mapSelect.replaceChildren(el('option', { text: 'Loading maps…' }));
      hint.textContent = '';
      try {
        this.scavMaps ??= fetchMapCatalog().then(({ maps }) => {
          const names = new Intl.Collator(undefined, { numeric: true });
          return maps.sort((a, b) => names.compare(a.springName, b.springName));
        });
        const maps = await this.scavMaps;
        if (!maps.length) throw new Error('No maps are available.');
        if (form.isConnected === false) return;
        mapSelect.replaceChildren(...maps.map((map) =>
          el('option', { text: map.springName, attrs: { value: map.springName } }),
        ));
        const choose = (map: BarMapCatalogEntry) => {
          this.scavMap = map;
          mapSelect.value = map.springName;
          minimap.src = getCatalogMinimapUrl(map.springName);
          const size = map.width && map.height ? `${map.width} × ${map.height} · ` : '';
          hint.textContent = `${size}You can adjust the map and siege settings in the lobby.`;
        };
        mapSelect.addEventListener('change', () => {
          const map = maps.find((entry) => entry.springName === mapSelect.value);
          if (map) choose(map);
        });
        const preferred = maps.filter((entry) => /^All That Glitters\b/i.test(entry.springName));
        choose(this.scavMap ?? preferred.at(-1) ?? maps[0]);
        submit.disabled = mapSelect.disabled = false;
      } catch (err) {
        this.scavMaps = undefined;
        if (form.isConnected === false) return;
        if (err instanceof ApiError && err.status === 401) {
          dropHostAuth(err.message);
          return;
        }
        mapSelect.replaceChildren(el('option', { text: 'Maps unavailable' }));
        hint.textContent = err instanceof Error ? err.message : 'Could not load the map catalog.';
        retry.hidden = false;
      }
    };
    retry.addEventListener('click', loadMaps);
    void loadMaps();
  }
}
