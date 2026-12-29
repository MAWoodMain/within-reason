import { TD_LAYOUTS, TD_MAP_NAME, type CustomLobbyConfig, type TdLayoutId } from '@within-reason/shared';
import { getTdLayoutInfo } from '../../../customLobbyLogic.js';
import { el } from '../../../dom.js';
import { createSvgEl } from './svg.js';

function buildTdArenaPreviewSvg(layoutId: TdLayoutId): SVGSVGElement {
  const svg = createSvgEl('svg', {
    viewBox: '0 0 280 200',
    class: 'td-arena-svg',
    role: 'img',
    'aria-label': `${getTdLayoutInfo(layoutId).name} Tower Defense track preview`,
    'data-td-layout': layoutId,
  });

  const defs = createSvgEl('defs');
  const gridPattern = createSvgEl('pattern', {
    id: 'td-pad-grid',
    width: '10',
    height: '10',
    patternUnits: 'userSpaceOnUse',
  });
  gridPattern.append(
    createSvgEl('path', {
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
    createSvgEl('rect', {
      x: '0',
      y: '0',
      width: '280',
      height: '200',
      fill: '#0f1c28',
    }),
    createSvgEl('rect', {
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
      createSvgEl('path', {
        d,
        fill: 'none',
        stroke: 'rgba(45, 212, 191, 0.28)',
        'stroke-width': '24',
        'stroke-linecap': 'square',
        'stroke-linejoin': 'miter',
      }),
      createSvgEl('path', {
        d,
        fill: 'none',
        stroke: '#060a10',
        'stroke-width': '20',
        'stroke-linecap': 'square',
        'stroke-linejoin': 'miter',
      }),
      createSvgEl('path', {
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
      createSvgEl('rect', {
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
      createSvgEl('circle', {
        cx: String(sp.x),
        cy: String(sp.y),
        r: '10',
        fill: 'rgba(16, 185, 129, 0.26)',
        stroke: '#10b981',
        'stroke-width': '2',
      }),
      createSvgEl(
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
    createSvgEl('circle', {
      cx: String(exit.x),
      cy: String(exit.y),
      r: '11',
      fill: 'rgba(239, 68, 68, 0.26)',
      stroke: '#ef4444',
      'stroke-width': '2',
    }),
    createSvgEl(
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

export function tdArenaCard(
  custom: CustomLobbyConfig,
  canEdit: boolean,
  activeMatch: boolean,
  chooseLayout: (id: TdLayoutId) => void,
): HTMLElement {
  const mapName = custom.mapName || TD_MAP_NAME;
  const locked = !canEdit || activeMatch;
  const activeLayout = getTdLayoutInfo(custom.modOptions.td_layout);
  const versus = custom.modOptions.td_variant === 'versus';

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
    return card;
  }

  const previewWrap = el(
    'div',
    { className: 'td-arena-preview-wrap' },
    buildTdArenaPreviewSvg(activeLayout.id),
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
      chooseLayout(layout.id);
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
  return card;
}
