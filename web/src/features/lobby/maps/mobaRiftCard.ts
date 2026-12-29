import type { CustomLobbyConfig } from '@within-reason/shared';
import { getCatalogMinimapUrl } from '../../../api.js';
import { MOBA_MAP_NAME } from '../../../customLobbyLogic.js';
import { el } from '../../../dom.js';
import { createSvgEl } from './svg.js';

function buildMobaFallbackTerrainSvg(): SVGSVGElement {
  const svg = createSvgEl('svg', {
    viewBox: '0 0 200 200',
    class: 'moba-rift-fallback-svg',
    'aria-hidden': 'true',
    focusable: 'false',
  });
  const defs = createSvgEl('defs');
  const bgGrad = createSvgEl('linearGradient', {
    id: 'moba-rift-terrain-grad',
    x1: '0%',
    y1: '100%',
    x2: '100%',
    y2: '0%',
  });
  bgGrad.append(
    createSvgEl('stop', { offset: '0%', 'stop-color': '#0b1e29' }),
    createSvgEl('stop', { offset: '45%', 'stop-color': '#0d221c' }),
    createSvgEl('stop', { offset: '55%', 'stop-color': '#10261f' }),
    createSvgEl('stop', { offset: '100%', 'stop-color': '#26131a' }),
  );
  defs.append(bgGrad);
  svg.append(defs);

  svg.append(
    createSvgEl('rect', {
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
      createSvgEl('path', {
        d,
        fill: 'rgba(16, 185, 129, 0.09)',
        stroke: 'rgba(52, 211, 153, 0.14)',
        'stroke-width': '1',
      }),
    );
  }

  // Diagonal river cutting NW to SE
  svg.append(
    createSvgEl('path', {
      d: 'M14,14 Q60,56 100,100 Q140,144 186,186',
      fill: 'none',
      stroke: 'rgba(38, 120, 168, 0.42)',
      'stroke-width': '16',
      'stroke-linecap': 'round',
    }),
  );

  return svg;
}

function buildMobaTacticalOverlaySvg(): SVGSVGElement {
  const svg = createSvgEl('svg', {
    viewBox: '0 0 200 200',
    class: 'moba-rift-overlay-svg',
    'aria-hidden': 'true',
    focusable: 'false',
  });

  const defs = createSvgEl('defs');

  const blueGlow = createSvgEl('radialGradient', {
    id: 'moba-blue-zone',
    cx: '14%',
    cy: '86%',
    r: '34%',
  });
  blueGlow.append(
    createSvgEl('stop', {
      offset: '0%',
      'stop-color': '#2b86ff',
      'stop-opacity': '0.52',
    }),
    createSvgEl('stop', {
      offset: '100%',
      'stop-color': '#2b86ff',
      'stop-opacity': '0',
    }),
  );

  const redGlow = createSvgEl('radialGradient', {
    id: 'moba-red-zone',
    cx: '86%',
    cy: '14%',
    r: '34%',
  });
  redGlow.append(
    createSvgEl('stop', {
      offset: '0%',
      'stop-color': '#ef4444',
      'stop-opacity': '0.52',
    }),
    createSvgEl('stop', {
      offset: '100%',
      'stop-color': '#ef4444',
      'stop-opacity': '0',
    }),
  );

  defs.append(blueGlow, redGlow);
  svg.append(defs);

  // Corner team glow zones
  svg.append(
    createSvgEl('rect', {
      x: '0',
      y: '0',
      width: '200',
      height: '200',
      fill: 'url(#moba-blue-zone)',
    }),
    createSvgEl('rect', {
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
      createSvgEl('path', {
        d,
        fill: 'none',
        stroke: 'rgba(7, 10, 15, 0.58)',
        'stroke-width': '7',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
      createSvgEl('path', {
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
      createSvgEl('path', {
        d,
        fill: 'rgba(255, 255, 255, 0.78)',
      }),
    );
  }

  // Baron Pit (NW river)
  svg.append(
    createSvgEl('circle', {
      cx: '64',
      cy: '64',
      r: '13',
      fill: 'rgba(88, 28, 135, 0.85)',
      stroke: '#c084fc',
      'stroke-width': '2',
    }),
    createSvgEl(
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
    createSvgEl('circle', {
      cx: '136',
      cy: '136',
      r: '13',
      fill: 'rgba(120, 53, 15, 0.88)',
      stroke: '#fbbf24',
      'stroke-width': '2',
    }),
    createSvgEl(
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
    createSvgEl('polygon', {
      points: '28,158 42,172 28,186 14,172',
      fill: '#2b86ff',
      stroke: '#dbeafe',
      'stroke-width': '2',
    }),
    createSvgEl(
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
    createSvgEl('polygon', {
      points: '172,14 186,28 172,42 158,28',
      fill: '#ef4444',
      stroke: '#fee2e2',
      'stroke-width': '2',
    }),
    createSvgEl(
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

export function mobaRiftCard(custom: CustomLobbyConfig, token: string): HTMLElement {
  const mapName = custom.mapName || MOBA_MAP_NAME;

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
  const fallbackTerrain = buildMobaFallbackTerrainSvg();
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
  const overlaySvg = buildMobaTacticalOverlaySvg();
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
  return card;
}
