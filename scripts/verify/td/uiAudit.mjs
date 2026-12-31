import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { repoRoot } from './runtime.mjs';

function parseSdpManifest(barDataDir, md5) {
  const sdpPath = path.join(barDataDir, 'packages', `${md5.toLowerCase()}.sdp`);
  if (!fs.existsSync(sdpPath)) return null;
  const buf = zlib.gunzipSync(fs.readFileSync(sdpPath));
  const entries = [];
  let offset = 0;
  while (offset < buf.length) {
    const nameLen = buf[offset++];
    if (offset + nameLen + 24 > buf.length) break;
    const name = buf.subarray(offset, offset + nameLen).toString('utf8');
    const fileMd5 = buf.subarray(offset + nameLen, offset + nameLen + 16).toString('hex');
    offset += nameLen + 24;
    entries.push({ name, fileMd5 });
  }
  return entries;
}

function readPoolFileUtf8(barDataDir, fileMd5) {
  const p = path.join(barDataDir, 'pool', fileMd5.slice(0, 2), `${fileMd5.slice(2)}.gz`);
  if (!fs.existsSync(p)) return null;
  try {
    return zlib.gunzipSync(fs.readFileSync(p)).toString('utf8');
  } catch {
    return null;
  }
}

function resolveByarTestMd5(barDataDir) {
  const vgz = path.join(barDataDir, 'rapid', 'repos-cdn.beyondallreason.dev', 'byar', 'versions.gz');
  if (!fs.existsSync(vgz)) return null;
  const lines = zlib.gunzipSync(fs.readFileSync(vgz)).toString('utf8').split(/\r?\n/);
  for (const line of lines) {
    const parts = line.split(',');
    if (parts[0] === 'byar:test' && parts[1]) {
      return { md5: parts[1], gameType: parts[3] ?? 'byar:test' };
    }
  }
  return null;
}

function extractLuaSetKeys(luaSource, tableName) {
  const re = new RegExp(`local\\s+${tableName}\\s*=\\s*\\{([\\s\\S]*?)\\n\\}`);
  const m = luaSource.match(re);
  if (!m) return null;
  const keys = new Set();
  for (const km of m[1].matchAll(/\["([^"]+)"\]\s*=\s*true/g)) {
    keys.add(km[1].toLowerCase());
  }
  return keys;
}

function extractExactLuaSetKeys(luaSource, tableName) {
  const re = new RegExp(`local\\s+${tableName}\\s*=\\s*\\{([\\s\\S]*?)\\n\\}`);
  const m = luaSource.match(re);
  if (!m) return null;
  const keys = new Set();
  for (const km of m[1].matchAll(/\["([^"]+)"\]\s*=\s*true/g)) {
    keys.add(km[1]);
  }
  return keys;
}

export function runUiAuditScenario(env) {
  console.log('\n=== [td-ui-audit] Exhaustive Real BYAR Widget & Audio Gadget Audit ===');
  const failures = [];

  const cleanModePath = path.join(
    repoRoot,
    'mutators',
    'tower-defense',
    'luaui',
    'widgets',
    'gui_td_clean_mode.lua',
  );
  const silenceAudioPath = path.join(
    repoRoot,
    'mutators',
    'tower-defense',
    'luarules',
    'gadgets',
    'zzz_td_silence_bar_audio.lua',
  );
  const cleanLua = fs.readFileSync(cleanModePath, 'utf8');
  const silenceLua = fs.readFileSync(silenceAudioPath, 'utf8');

  const blocked = extractLuaSetKeys(cleanLua, 'EXPLICITLY_BLOCKED_FILES');
  const allowed = extractLuaSetKeys(cleanLua, 'ALLOWED_STOCK_FILES');
  const blockedAudioGadgets = extractExactLuaSetKeys(silenceLua, 'BLOCKED_GADGET_NAMES');

  if (!blocked || !allowed) {
    failures.push('Could not parse EXPLICITLY_BLOCKED_FILES or ALLOWED_STOCK_FILES from gui_td_clean_mode.lua');
    return { id: 'td-ui-audit', ok: false, failures };
  }

  // Verify strict fromZip check occurs BEFORE isTdOwnedWidget and EXPLICITLY_BLOCKED_FILES
  const fnStart = cleanLua.indexOf('local function isAllowedWidget');
  const fnBody = fnStart >= 0 ? cleanLua.slice(fnStart, fnStart + 1400) : '';
  const idxFromZip = fnBody.indexOf('if fromZip == false then');
  const idxTdOwned = fnBody.indexOf('if isTdOwnedWidget(');
  const idxExplicitBlock = fnBody.indexOf('EXPLICITLY_BLOCKED_FILES[base]');
  if (!(idxFromZip > 0 && idxTdOwned > idxFromZip && idxExplicitBlock > idxTdOwned)) {
    failures.push('gui_td_clean_mode.lua does not enforce fromZip==false -> isTdOwnedWidget -> EXPLICITLY_BLOCKED_FILES order');
  }
  if (cleanLua.includes('DisableWidget') || cleanLua.includes('SaveConfigData')) {
    failures.push('gui_td_clean_mode.lua must never call DisableWidget or SaveConfigData');
  }

  // Check zero overlap between blocked and allowed
  for (const key of blocked) {
    if (allowed.has(key)) {
      failures.push(`Overlap between EXPLICITLY_BLOCKED_FILES and ALLOWED_STOCK_FILES: ${key}`);
    }
  }
  if (!allowed.has('gui_rank_icons_gl4.lua')) {
    failures.push('gui_rank_icons_gl4.lua must be in ALLOWED_STOCK_FILES');
  }
  if (!cleanLua.includes('"gui_wr_bug_report.lua"')) {
    failures.push('gui_wr_bug_report.lua must be explicitly allowlisted in gui_td_clean_mode.lua');
  }

  // Verify all TD widgets in mutators/tower-defense/luaui/widgets/ are kept
  const tdWidgetDir = path.join(repoRoot, 'mutators', 'tower-defense', 'luaui', 'widgets');
  const tdWidgets = fs
    .readdirSync(tdWidgetDir)
    .filter((f) => f.endsWith('.lua'))
    .sort();
  for (const wf of tdWidgets) {
    const low = wf.toLowerCase();
    const isTdOwned =
      low.startsWith('gui_td_') ||
      low.startsWith('gfx_td_') ||
      low.startsWith('snd_td_') ||
      low.startsWith('zzz_td_');
    if (!isTdOwned) {
      failures.push(`TD widget "${wf}" does not match TD-owned prefix rule`);
    }
  }

  // Inspect real BYAR .sdp widgets
  const byarMeta = resolveByarTestMd5(env.barDataDir);
  if (!byarMeta) {
    failures.push('Could not locate byar:test rapid versions.gz in local BAR data dir');
    return { id: 'td-ui-audit', ok: false, failures };
  }
  const sdpEntries = parseSdpManifest(env.barDataDir, byarMeta.md5);
  if (!sdpEntries) {
    failures.push(`Could not parse BYAR .sdp manifest (${byarMeta.md5}.sdp)`);
    return { id: 'td-ui-audit', ok: false, failures };
  }

  const stockWidgets = sdpEntries
    .filter((e) => {
      const low = e.name.toLowerCase();
      return low.startsWith('luaui/widgets/') && low.endsWith('.lua') && !low.slice(14).includes('/');
    })
    .map((e) => ({ file: path.basename(e.name.toLowerCase()), fileMd5: e.fileMd5 }))
    .sort((a, b) => a.file.localeCompare(b.file));

  const keptStock = [];
  const suppressedStock = [];
  const keptDrawScreen = [];

  for (const w of stockWidgets) {
    const f = w.file;
    const isKept =
      !blocked.has(f) &&
      (allowed.has(f) || f.startsWith('camera_') || f.startsWith('gfx_') || f.startsWith('api_'));
    if (isKept) {
      keptStock.push(f);
      const src = readPoolFileUtf8(env.barDataDir, w.fileMd5);
      if (src && /function\s+widget:DrawScreen\b/.test(src)) {
        keptDrawScreen.push(f);
      }
    } else {
      suppressedStock.push(f);
    }
  }

  // Assert ZERO forbidden stray RTS UI widgets survive
  const forbiddenPatterns = [
    /top_bar/i,
    /spectator_hud/i,
    /ecostats/i,
    /converter_usage/i,
    /reclaiminfo/i,
    /buildmenu/i,
    /gridmenu/i,
    /ordermenu/i,
    /buildbar/i,
    /pregame/i,
    /factionpicker/i,
    /idle_?builder/i,
    /advplayerslist/i,
    /gui_teamstats/i,
    /awards/i,
    /statspanel/i,
    /vote_interface/i,
    /replaybuttons/i,
    /commanderhurt/i,
    /unit_stats/i,
    /snd_notifications/i,
    /snd_unit_finished/i,
    /snd_command_sounds/i,
    /death_messages/i,
    /gui_messages/i,
    /gui_tooltip/i,
    /gui_info/i,
    /gui_gameinfo/i,
    /gui_mapinfo/i,
    /gui_savegame/i,
    /camera_player_tv/i,
    /showbuilderqueue/i,
    /norush_timer/i,
    /commander_wrecks/i,
  ];

  for (const f of keptStock) {
    for (const pat of forbiddenPatterns) {
      if (pat.test(f)) {
        failures.push(`Forbidden stray stock widget survived clean mode: ${f} (matched ${pat})`);
      }
    }
  }

  // Assert every kept stock widget with DrawScreen() is an approved shader/UX/range helper
  const APPROVED_DRAW_SCREEN_STOCK = new Set([
    'gfx_airjets_gl4.lua',
    'gfx_deferred_rendering_gl4.lua',
    'gfx_distortion_gl4.lua',
    'gfx_guishader.lua',
    'gfx_unit_stencil_gl4.lua',
    'gfx_volumetric_clouds.lua',
    'gui_attackrange_gl4.lua',
    'gui_cache_icons.lua',
    'gui_chat.lua',
    'gui_defenserange_gl4.lua',
    'gui_minimap.lua',
    'gui_options.lua',
    'gui_pausescreen.lua',
    'gui_rejoinprogress.lua',
    'gui_selectionbox.lua',
    'snd_volume_osd.lua',
    'widget_selector.lua',
  ]);
  for (const f of keptDrawScreen) {
    if (!APPROVED_DRAW_SCREEN_STOCK.has(f)) {
      failures.push(`Unapproved DrawScreen() stock widget kept: ${f}`);
    }
  }

  // Verify gui_rank_icons_gl4.lua actually exists in stock BYAR and is kept
  if (!keptStock.includes('gui_rank_icons_gl4.lua')) {
    failures.push('gui_rank_icons_gl4.lua was NOT in the kept stock BYAR widget list');
  }

  // Audit zzz_td_silence_bar_audio.lua against real stock BYAR gadgets
  const stockGadgets = sdpEntries.filter((e) => {
    const low = e.name.toLowerCase();
    return low.startsWith('luarules/gadgets/') && low.endsWith('.lua') && !low.slice(17).includes('/');
  });
  const stockGadgetNames = new Set();
  for (const g of stockGadgets) {
    const src = readPoolFileUtf8(env.barDataDir, g.fileMd5);
    if (!src) continue;
    const nm = src.match(/name\s*=\s*["']([^"']+)["']/);
    if (nm) stockGadgetNames.add(nm[1]);
  }
  const matchedAudioGadgets = [];
  for (const name of blockedAudioGadgets ?? []) {
    if (stockGadgetNames.has(name)) {
      matchedAudioGadgets.push(name);
    }
  }
  if (matchedAudioGadgets.length === 0) {
    failures.push('None of zzz_td_silence_bar_audio.lua BLOCKED_GADGET_NAMES matched stock BYAR gadgets');
  }

  console.log(`  BYAR Package: ${byarMeta.gameType} (${byarMeta.md5})`);
  console.log(
    `  Stock Widgets: ${stockWidgets.length} total | ${keptStock.length} kept | ${suppressedStock.length} suppressed`,
  );
  console.log(`  TD Widgets Kept (${tdWidgets.length}): ${tdWidgets.join(', ')}`);
  console.log(`  Stock DrawScreen() Kept (${keptDrawScreen.length}): ${keptDrawScreen.join(', ')}`);
  console.log(`  Silenced Audio Gadgets Matched (${matchedAudioGadgets.length}): ${matchedAudioGadgets.join(', ')}`);
  console.log(`  Full Kept Stock Widgets (${keptStock.length}):`);
  for (const f of keptStock) {
    console.log(`    - ${f}`);
  }

  if (failures.length > 0) {
    console.error('  FAIL [td-ui-audit]:');
    for (const f of failures) console.error(`    - ${f}`);
    return { id: 'td-ui-audit', ok: false, failures, keptStock, suppressedStock, tdWidgets, keptDrawScreen };
  }

  console.log('  PASS [td-ui-audit]');
  return {
    id: 'td-ui-audit',
    ok: true,
    failures: [],
    totalStock: stockWidgets.length,
    keptStock,
    suppressedStock,
    tdWidgets,
    keptDrawScreen,
    matchedAudioGadgets,
  };
}
