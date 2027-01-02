import type { BarMapCatalogEntry } from '@within-reason/shared';
import { getCatalogMinimapUrl } from '../api.js';
import {
  filterMapCatalog,
  formatRelativePlayedTime,
  sortMapCatalog,
  type MapFilterCategory,
  type MapSortMode,
} from '../customLobbyLogic.js';
import { clearChildren, el } from '../dom.js';
import { openModal } from '../modal.js';
import './map-picker.css';

interface MapPickerOptions {
  currentMap: string;
  title: string;
  token: string;
  trigger: HTMLElement;
  fallbackFocus: () => HTMLElement | null;
  onChoose: (map: BarMapCatalogEntry | string) => void;
}

export class MapPicker {
  private mapCatalog: BarMapCatalogEntry[] = [];
  private mapCatalogLoading = false;
  private mapCatalogError = '';
  private search = '';
  private category: MapFilterCategory = 'all';
  private sort: MapSortMode = 'popular';
  private dispose?: ReturnType<typeof openModal>;
  private refreshGrid?: () => void;

  get isOpen() { return Boolean(this.dispose); }

  setCatalog(maps: BarMapCatalogEntry[], options?: { loading?: boolean; error?: string }) {
    this.mapCatalog = maps;
    this.mapCatalogLoading = Boolean(options?.loading);
    this.mapCatalogError = options?.error ?? '';
    // Keep the input nodes, focus and selection intact while results arrive.
    this.refreshGrid?.();
  }

  findCatalogEntry(mapName: string): BarMapCatalogEntry | undefined {
    const low = mapName.trim().toLowerCase();
    return this.mapCatalog.find(
      (m) =>
        m.springName.toLowerCase() === low ||
        m.displayName.toLowerCase() === low,
    );
  }

  close() {
    this.dispose?.();
    this.dispose = undefined;
    this.refreshGrid = undefined;
  }

  open(options: MapPickerOptions) {
    if (this.isOpen) return;
    let visibleLimit = 48;
    const overlay = el('dialog', {
      className: 'map-picker-backdrop',
      attrs: {
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': 'map-picker-modal-title',
      },
    });
    const closeBtn = el('button', {
      className: 'btn btn-ghost btn-sm',
      text: 'Close',
      attrs: { type: 'button' },
    });
    closeBtn.addEventListener('click', () => this.close());

    const searchInput = el('input', {
      className: 'input',
      attrs: {
        id: 'map-picker-search',
        'aria-label': 'Search maps',
        type: 'search',
        placeholder: 'Search map name, author, or tag (e.g. isthmus, 1v1, metal)…',
      },
    });
    searchInput.value = this.search;

    const gridContainer = el('div', { className: 'map-picker-grid' });
    const countLabel = el('span', {
      className: 'field-hint',
      attrs: { role: 'status' },
    });

    // Custom / arbitrary map name entry (collapsible, auto-opened when 0 search matches)
    const customDetails = el('details', { className: 'map-picker-custom-details' });
    customDetails.append(
      el('summary', {
        className: 'map-picker-custom-summary',
        text: 'Use an exact Spring map name',
      }),
    );
    const customForm = el('form', { className: 'map-picker-custom-form' });
    const customInput = el('input', {
      className: 'input input-sm',
      attrs: {
        type: 'text',
        placeholder: 'Or type exact Spring map name…',
        'aria-label': 'Custom map name',
      },
    });
    customInput.value = options.currentMap;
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
      this.close();
      options.onChoose(this.findCatalogEntry(val) ?? val);
    });
    customDetails.append(customForm);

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
          this.search,
          this.category,
        ),
        this.sort,
      );
      countLabel.textContent = `${filtered.length} map${filtered.length === 1 ? '' : 's'}`;

      if (filtered.length === 0) {
        if (this.search.trim().length > 0) {
          customDetails.open = true;
        }
        gridContainer.append(
          el('p', {
            className: 'empty-note',
            text: 'No maps matched your search. You can still enter any custom map name above.',
          }),
        );
        return;
      }

      const currentMapLow =
        options.currentMap.toLowerCase();
      const visibleEntries = filtered.slice(0, visibleLimit);

      for (const entry of visibleEntries) {
        const isCurrent = entry.springName.toLowerCase() === currentMapLow;
        const fallbackThumbSrc = getCatalogMinimapUrl(
          entry.springName,
          options.token,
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
            attrs: { type: 'button', 'aria-pressed': String(isCurrent) },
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
          this.close();
          options.onChoose(entry);
        });
        gridContainer.append(card);
      }

      if (filtered.length > visibleLimit) {
        const remaining = filtered.length - visibleLimit;
        const loadMoreBtn = el('button', {
          className: 'btn btn-secondary btn-sm map-picker-load-more',
          text: `Show More (${remaining} remaining)`,
          attrs: { type: 'button' },
        });
        loadMoreBtn.addEventListener('click', () => {
          visibleLimit += 48;
          renderGrid();
        });
        gridContainer.append(
          el('div', { className: 'map-picker-load-more-wrap' }, loadMoreBtn),
        );
      }
    };

    searchInput.addEventListener('input', () => {
      this.search = searchInput.value;
      visibleLimit = 48;
      renderGrid();
    });

    const filterRow = el('div', {
      className: 'map-picker-filters',
      attrs: { role: 'group', 'aria-label': 'Filter maps by category' },
    });
    const categories: Array<{ id: MapFilterCategory; label: string }> = [
      { id: 'all', label: 'All' },
      { id: 'certified', label: 'Certified' },
      { id: '1v1', label: '1v1' },
      { id: 'team', label: 'Team / 8v8' },
      { id: 'ffa', label: 'FFA' },
    ];
    for (const cat of categories) {
      const isSelected = this.category === cat.id;
      const pill = el('button', {
        className: `preview-filter-chip ${isSelected ? 'is-active' : ''}`,
        text: cat.label,
        attrs: { type: 'button', 'aria-pressed': String(isSelected) },
      });
      pill.addEventListener('click', () => {
        this.category = cat.id;
        visibleLimit = 48;
        for (const child of filterRow.querySelectorAll('button')) {
          child.classList.remove('is-active');
          child.setAttribute('aria-pressed', 'false');
        }
        pill.classList.add('is-active');
        pill.setAttribute('aria-pressed', 'true');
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
      if (this.sort === s.id) {
        opt.selected = true;
      }
      sortSelect.append(opt);
    }
    sortSelect.addEventListener('change', () => {
      this.sort = sortSelect.value as MapSortMode;
      visibleLimit = 48;
      renderGrid();
    });

    const modal = el('div', { className: 'panel map-picker-modal' },
      el('div', { className: 'map-picker-header' },
        el('h2', {
          className: 'panel-title',
          text: options.title,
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
      customDetails,
      gridContainer,
    );

    this.refreshGrid = renderGrid;
    renderGrid();
    overlay.append(modal);
    this.dispose = openModal(overlay, {
      trigger: options.trigger,
      fallbackFocus: options.fallbackFocus,
      onCancel: () => this.close(),
    });
    searchInput.focus();
  }
}
