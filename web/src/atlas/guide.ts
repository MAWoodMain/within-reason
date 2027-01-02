import { el } from '../dom.js';
import {
  byId,
  factionOf,
  factions,
  matches,
  number,
  related,
  roster,
  stats,
  statNote,
} from './catalog.js';
import { comparison } from './compare.js';
import { box, button, enableLightDismiss, icon, tag } from './controls.js';
import { factionLore, unitLore, type FactionLore } from './lore.js';
import { picture } from './pictures.js';
import { soundPlayer } from './sounds.js';
import type { AtlasUnit } from './types.js';
import { mountViewer } from './viewer.js';
import './guide.css';

const extraFactionHelp = 'Enable under Extra factions in Standard, Hell Raptors, Glasswake or Scavenger Siege. Standard and Scavenger Siege also support Tier Start.';
const availability: Record<string, string> = {
  'The Order of the Last Toll': extraFactionHelp,
  'Dust Column': extraFactionHelp,
  'The Pelagic Assembly': extraFactionHelp,
  'The Union of Independent Appliances': extraFactionHelp,
  Legion: 'Enable Legion in the lobby before choosing your side.',
  Independent: 'Look for these optional designs under Custom Units in the lobby.',
  Skyfair: 'Choose Play Skyfair in Co-op Tower Defense.',
};

function factionHistory(history: NonNullable<FactionLore['history']>) {
  const summary = el('summary', { text: 'Read ' + history.title });
  const reader = el('details', { className: 'fg-history' }, summary);
  reader.addEventListener('toggle', () => {
    const article = el('article', { attrs: { 'aria-label': history.title } });
    history.chapters.forEach(({ heading, paragraphs }, i) => {
      article.append(
        tag('Chapter ' + (i + 1)),
        el('h3', { text: heading }),
        ...paragraphs.map((text) => el('p', { text })),
      );
    });
    article.append(button('Close story', () => {
      reader.open = false;
      summary.focus();
    }));
    reader.append(article);
  }, { once: true });
  return reader;
}

function modelStage(unit: AtlasUnit) {
  const canvas = box('fg-canvas');
  const status = box('fg-status', 'Loading model…');
  status.setAttribute('role', 'status');
  const expanded = el('dialog', { className: 'fg-expanded', attrs: { 'aria-label': unit.name } });
  enableLightDismiss(expanded);
  const reset = button('Reset view', () => viewer?.reset(), icon('reset'));
  let rotating = false;
  const spin = button(
    'Auto-rotate',
    () => {
      rotating = !rotating;
      spin.setAttribute('aria-pressed', String(rotating));
      viewer?.rotate(rotating);
    },
    icon('spin'),
  );
  spin.setAttribute('aria-pressed', 'false');
  const coarse = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches);
  let interactive = !coarse;
  const interact = coarse
    ? button('Interact with 3D', () => {
        interactive = !interactive;
        if (interact) {
          interact.textContent = interactive ? 'Done with 3D' : 'Interact with 3D';
          interact.setAttribute('aria-pressed', String(interactive));
        }
        viewer?.setInteractive(interactive);
      })
    : null;
  if (interact) {
    interact.className = 'fg-interact-btn';
    interact.setAttribute('aria-pressed', 'false');
  }
  const expand = button(
    'Expand model',
    () => {
      if (expanded.open) expanded.close();
      else {
        expanded.append(stage);
        expanded.showModal();
        expand.replaceChildren(icon('close'));
        expand.title = 'Close expanded view';
        expand.setAttribute('aria-label', expand.title);
      }
    },
    icon('expand'),
  );
  const actions = box('fg-actions', interact ?? false, spin, reset, expand);
  const tools = box('fg-tools', box('fg-mode', icon('cube'), '3D model'), actions);
  const help = box('fg-help', 'Drag or arrow keys to rotate · Scroll, pinch or +/− to zoom · Home to reset');
  const stage = box('fg-stage', canvas, status, tools, help);
  const element = box('fg-frame', stage, expanded);
  expanded.onclose = () => {
    element.prepend(stage);
    expand.replaceChildren(icon('expand'));
    expand.title = 'Expand model';
    expand.setAttribute('aria-label', expand.title);
    if (element.isConnected) expand.focus();
  };
  function fallback() {
    status.replaceChildren(picture(unit), el('span', { text: '3D preview unavailable' }));
    tools.remove();
    help.remove();
  }
  const faction = factionOf(unit);
  const viewer =
    unit.model &&
    mountViewer(
      canvas,
      unit.model,
      faction.color,
      (state) => {
        if (state === 'error') fallback();
        else status.remove();
      },
      interactive,
    );
  if (!viewer) fallback();
  return {
    element,
    pause() {
      rotating = false;
      viewer?.rotate(false);
      spin.setAttribute('aria-pressed', 'false');
    },
    dispose() {
      viewer?.dispose();
      expanded.close();
    },
  };
}

function facts(unit: AtlasUnit) {
  const costs = box('fg-costs');
  const rows = el('dl', { className: 'fg-stats' });
  for (const [key, label] of stats) {
    const value = unit[key];
    if (value === undefined) continue;
    const formatted = number.format(value);
    if (['metal', 'energy', 'buildTime', 'tdCost', 'bounty', 'livesCost'].includes(key)) {
      costs.append(
        box('fg-cost fg-' + key, el('small', { text: label }), el('strong', { text: formatted })),
      );
    } else {
      rows.append(el('dt', { text: label }), el('dd', { text: formatted }));
    }
  }
  return box('fg-facts', costs, rows);
}

function unitType(unit: AtlasUnit) {
  return [unit.tier && 'T' + unit.tier, unit.kind].filter(Boolean).join(' · ');
}

export function openGuide(host: HTMLElement, id: string, panel?: { minimize(): void; close(): void }) {
  let selected = byId.get(id) ?? byId.get(factions[0].lead)!;
  let kind = 'all';
  let searchAllFactions = true;
  let disposeUnit = () => {};
  let pauseUnit = () => {};
  const detail = box('fg-detail');
  const compare = comparison(visit);
  const popout = new URLSearchParams(window.location.search).get('popout') === 'guide';
  const compareBtn = button('Compare', () => compare.open(selected), icon('compare'), el('span', { text: 'Compare' }));
  compareBtn.className = 'fg-compare-btn';
  const heading = box(
    'fg-heading',
    panel
      ? button(
          'Minimize field guide',
          () => {
            pauseUnit();
            panel.minimize();
          },
          el('span', { text: 'Minimize' }),
        )
      : popout
        ? button(
            'Close field guide',
            () => {
              window.close();
              if (!window.closed) {
                if (typeof window.location.assign === 'function') window.location.assign('/');
                else window.location.href = '/';
              }
            },
            icon('close'),
          )
        : el('a', { attrs: { href: '/' } }, icon('back'), 'Lobbies'),
    el('h1', { text: 'Field guide' }),
    compareBtn,
  );
  if (panel) heading.append(button('Close field guide', panel.close, icon('close')));
  const nav = el('nav', {
    className: 'fg-factions',
    attrs: { 'aria-label': 'Factions and collections' },
  });
  for (const faction of factions) {
    const tab = button(
      faction.name,
      () => selectFaction(faction),
      icon(faction),
      el('span', { text: faction.label }),
    );
    if (faction.name !== faction.label) tab.title = faction.name;
    tab.style.setProperty('--faction', faction.color);
    nav.append(tab);
  }
  const search = el('input', {
    attrs: { type: 'search', 'aria-label': 'Search all factions', placeholder: 'Search all factions' },
  });
  const scope = box('fg-scope');
  scope.setAttribute('role', 'group');
  scope.setAttribute('aria-label', 'Search scope');
  const scopeCurrent = button('This faction', () => {
    searchAllFactions = false;
    syncScope();
    renderList();
  });
  const scopeAll = button('All factions', () => {
    searchAllFactions = true;
    syncScope();
    renderList();
  });
  scope.append(scopeCurrent, scopeAll);
  function syncScope() {
    scopeCurrent.setAttribute('aria-pressed', String(!searchAllFactions));
    scopeAll.setAttribute('aria-pressed', String(searchAllFactions));
    const label = searchAllFactions ? 'Search all factions' : 'Search ' + factionOf(selected).label;
    search.placeholder = label;
    search.setAttribute('aria-label', label);
  }
  const filters = box('fg-filters');
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', 'Filter by entry type');
  const list = box('fg-list');
  const count = el('span', { attrs: { 'aria-live': 'polite' } });
  const tier = el(
    'select',
    { attrs: { 'aria-label': 'Technology tier' } },
    el('option', { text: 'All tiers', attrs: { value: '' } }),
  );
  for (const t of [...new Set(roster.map((u) => u.tier))].sort()) {
    if (t) tier.append(el('option', { text: 'Tier ' + t, attrs: { value: String(t) } }));
  }
  tier.onchange = renderList;
  const aside = el(
    'aside',
    { className: 'fg-roster' },
    box('fg-search', icon('search'), search),
    scope,
    filters,
    box('fg-index', count, tier),
    list,
  );
  const choices = ['all', 'unit', 'building'];
  for (const filter of choices) {
    filters.append(
      button(filter === 'all' ? 'All' : filter === 'unit' ? 'Units' : 'Buildings', () => {
        kind = filter;
        renderList();
      }),
    );
  }
  search.oninput = renderList;
  const contents = box('fg-contents', aside, detail);
  host.replaceChildren(heading, nav, contents, compare.dialog);
  function filteredRoster() {
    const query = search.value.trim();
    const useAll = Boolean(query && searchAllFactions);
    const shown = roster.filter(
      (u) =>
        (!tier.value || String(u.tier) === tier.value) &&
        (kind === 'all' || u.kind === kind) &&
        (useAll ? matches(u, query) : u.faction === selected.faction && (!query || matches(u, query))),
    );
    return { shown, useAll };
  }
  function renderList() {
    syncScope();
    const { shown, useAll } = filteredRoster();
    count.textContent =
      (useAll ? 'All factions' : factionOf(selected).label) +
      ' · ' +
      shown.length +
      ' ' +
      (shown.length === 1 ? 'entry' : 'entries');
    choices.forEach((choice, i) =>
      filters.children[i].setAttribute('aria-pressed', String(kind === choice)),
    );
    list.replaceChildren(
      ...shown.map((u) => {
        const info = useAll ? factionOf(u).label + ' · ' + unitType(u) : unitType(u);
        const btn = button(
          u.name,
          () => {
            select(u, 'push');
            if (detail.getBoundingClientRect().top < 0) host.scrollIntoView({ block: 'start' });
          },
          picture(u),
          box('fg-copy', el('strong', { text: u.name }), el('small', { text: info })),
        );
        btn.setAttribute('aria-current', String(selected === u));
        btn.dataset.id = u.id;
        return btn;
      }),
    );
    if (!shown.length)
      list.append(
        box(
          'fg-empty',
          'No matching entries.',
          button('Clear filters', () => {
            search.value = '';
            tier.value = '';
            kind = 'all';
            renderList();
          }),
        ),
      );
    list.scrollTop = 0;
    list.scrollLeft = 0;
  }

  function selectFaction(faction: (typeof factions)[number]) {
    const lead = byId.get(faction.lead)!;
    selected = lead;
    const { shown } = filteredRoster();
    const next = shown.includes(lead) ? lead : (shown[0] ?? lead);
    selected = next;
    renderList();
    select(next, 'push');
    const current = list.querySelector<HTMLElement>('[aria-current="true"]');
    if (current) {
      list.scrollTop = current.offsetTop;
      list.scrollLeft = current.offsetLeft;
    }
    host.scrollIntoView({ block: 'start' });
  }

  function visit(unit: AtlasUnit) {
    kind = 'all';
    search.value = '';
    tier.value = '';
    selected = unit;
    renderList();
    select(unit, 'push');
    const current = list.querySelector<HTMLElement>('[aria-current="true"]');
    if (current) {
      list.scrollTop = current.offsetTop;
      list.scrollLeft = current.offsetLeft;
    }
    host.scrollIntoView({ block: 'start' });
  }

  function select(unit: AtlasUnit, historyMode: 'push' | 'replace' | 'none' = 'push') {
    disposeUnit();
    selected = unit;
    if (!panel && historyMode !== 'none') {
      const nextHash = '#guide/' + unit.id;
      if (historyMode === 'push' && window.location.hash !== nextHash) {
        history.pushState(history.state, '', nextHash);
      } else {
        history.replaceState(history.state, '', nextHash);
      }
    }
    syncScope();
    const faction = factionOf(unit);
    host.style.setProperty('--faction', faction.color);
    factions.forEach((f, i) => nav.children[i].setAttribute('aria-pressed', String(f === faction)));
    list.querySelector('[aria-current="true"]')?.setAttribute('aria-current', 'false');
    list.querySelector('[data-id="' + unit.id + '"]')?.setAttribute('aria-current', 'true');
    const tab = nav.children[factions.indexOf(faction)] as HTMLElement;
    if (nav.scrollWidth > nav.clientWidth)
      nav.scrollLeft = tab.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2;
    const model = modelStage(unit);
    const audio = soundPlayer(unit);
    pauseUnit = () => {
      model.pause();
      audio.dispose();
    };
    disposeUnit = () => {
      model.dispose();
      audio.dispose();
    };
    const info = box(
      'fg-info',
      tag(unitType(unit)),
      el('h2', { text: unit.name, attrs: { 'aria-live': 'polite' } }),
      el('p', { text: unit.description }),
      facts(unit),
      audio.element,
    );
    const lore = factionLore[unit.faction];
    const notes = box(
      'fg-notes',
      box(
        'fg-entry',
        box('fg-caption', icon('book'), tag('Field notes')),
        el('p', { text: unitLore(unit) }),
      ),
      box(
        'fg-story',
        box('fg-caption', icon(faction), tag(unit.faction)),
        el('h3', { text: lore.motto }),
        el('p', { text: lore.story }),
        availability[unit.faction] &&
          el('p', { className: 'fg-availability', text: availability[unit.faction] }),
      ),
      lore.history && factionHistory(lore.history),
    );
    const { builds, builders } = related(unit);
    const links = box('fg-links');
    for (const [title, items] of [
      ['Built by', builders],
      ['Builds', builds],
    ] as const) {
      if (items.length)
        links.append(
          tag(title + ' · ' + items.length),
          box(
            'fg-tools-grid',
            ...items.map((u) =>
              button(u.name, () => visit(u), picture(u), el('span', { text: u.name })),
            ),
          ),
        );
    }
    detail.replaceChildren(
      box('fg-hero', model.element, info),
      notes,
      links,
      el('p', { className: 'fg-fine', text: statNote }),
    );
  }
  const onHistoryNav = () => {
    const hash = window.location.hash;
    if (!hash.startsWith('#guide/')) return;
    const rawId = hash.slice('#guide/'.length);
    let targetId = rawId;
    try {
      targetId = decodeURIComponent(rawId);
    } catch {
      // keep raw
    }
    const next = byId.get(targetId);
    if (!next || next === selected) return;
    const factionChanged = next.faction !== selected.faction;
    selected = next;
    if (factionChanged) renderList();
    select(next, 'none');
  };
  if (!panel) {
    window.addEventListener('popstate', onHistoryNav);
  }
  renderList();
  select(selected, 'replace');
  list.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  return () => {
    if (!panel) window.removeEventListener('popstate', onHistoryNav);
    disposeUnit();
    compare.dialog.close();
  };
}
