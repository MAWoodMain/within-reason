import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import {
  TD_BUILTIN_CREEPS,
  TD_BUILTIN_TOWERS,
  TD_DIFFICULTIES,
  TD_DOMAINS,
  TD_LAYOUTS,
  TD_MODE_PACK_ID,
  TD_WAVE_PRESETS,
  TD_VERSUS_MAX_PLAYERS,
} from '@within-reason/shared';

import { readTdTable, tdVfs, tdWaves } from './tdFixture.js';
import { runLuaFixture } from './luaFixture.js';
import { MutatorService } from '../src/mutators/index.js';
import { buildTdTweakDefs } from '../src/rooms/tdTweakDefs.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const MUTATORS_DIR = path.join(REPO_ROOT, 'mutators');
const TD_PACK_DIR = path.join(MUTATORS_DIR, TD_MODE_PACK_ID);

function collectLuaFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (cur: string) => {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith('.lua')) {
        out.push(full);
      }
    }
  };
  walk(dir);
  return out.sort();
}

interface ParsedWaypoint {
  gx: number;
  gz: number;
}

interface ParsedLane {
  id: string;
  spawn: ParsedWaypoint;
  exit: ParsedWaypoint;
  waypoints: ParsedWaypoint[];
}

interface ParsedLayout {
  id: string;
  gridRows: string[];
  lanes: Record<string, ParsedLane>;
}

describe('Tower Defense (TD) Mode Pack Foundation', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()!();
    }
  });

  it('discovers tower-defense mode pack without checked-in modinfo.lua and builds a valid .sdz archive', () => {
    expect(
      fs.existsSync(path.join(TD_PACK_DIR, 'modinfo.lua')),
    ).toBe(false);
    expect(
      fs.existsSync(path.join(TD_PACK_DIR, 'pack.json')),
    ).toBe(true);

    const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-td-pack-cache-'));
    cleanups.push(() => {
      fs.rmSync(cacheDir, { recursive: true, force: true });
    });

    const svc = new MutatorService({
      mutatorsDirs: [MUTATORS_DIR],
      cacheDir,
    });

    expect(svc.hasModePack('tower-defense')).toBe(true);

    // Internal wall unit must not leak into standard or td custom-unit picker lists
    expect(svc.listUnits('standard').some((u) => u.id === 'zzz_td_wall')).toBe(
      false,
    );
    expect(svc.listUnits('td').some((u) => u.id === 'zzz_td_wall')).toBe(false);

    const built = svc.buildModeArchiveForGameType(
      'tower-defense',
      'Beyond All Reason test-1',
      'room-td',
      undefined,
      'td',
    );
    expect(fs.existsSync(built.archivePath)).toBe(true);

    execFileSync('unzip', ['-t', built.archivePath], { stdio: 'pipe' });

    const pyOut = execFileSync(
      'python3',
      [
        '-c',
        'import json, sys, zipfile; zf=zipfile.ZipFile(sys.argv[1]); print(json.dumps({n: zf.read(n).decode("utf-8") for n in zf.namelist() if n.endswith(".lua")}))',
        built.archivePath,
      ],
      { encoding: 'utf8' },
    );
    const entries = JSON.parse(pyOut) as Record<string, string>;

    expect(entries['pack.json']).toBeUndefined();
    expect(entries['modinfo.lua']).toBeDefined();
    expect(entries['modinfo.lua']).toContain('Beyond All Reason test-1');
    expect(entries['modinfo.lua']).toContain('WithinReasonTowerDefense');

    expect(entries['units/zzz_td_wall.lua']).toBeDefined();
    expect(entries['luarules/configs/zzz_td_layouts.lua']).toBeDefined();
    expect(entries['luarules/configs/zzz_td_catalog.lua']).toBeDefined();
    expect(entries['luarules/configs/zzz_td_builtin.lua']).toBeDefined();
    expect(entries['luarules/configs/zzz_td_ranks.lua']).toBeDefined();
    for (const module of ['blueprints', 'plan', 'preview']) {
      expect(entries[`luarules/configs/zzz_td_wave_${module}.lua`]).toBeDefined();
    }
    expect(entries['luarules/configs/verify-td-scenario.lua']).toBeUndefined();
    expect(entries['luaui/include/td_json.lua']).toBeDefined();
    for (const panel of ['paint', 'results', 'status', 'towers', 'waves']) {
      expect(entries['luaui/include/td_hud/' + panel + '.lua']).toBeDefined();
    }
    expect(entries['luarules/configs/zzz_td_progression.lua']).toBeDefined();
    expect(entries['luarules/gadgets/zzz_td_arena.lua']).toBeDefined();
    expect(entries['luarules/gadgets/zzz_td_core.lua']).toBeDefined();
    expect(entries['luarules/gadgets/zzz_td_waves.lua']).toBeDefined();
    expect(entries['luarules/gadgets/zzz_td_abilities.lua']).toBeDefined();
    expect(
      entries['luarules/gadgets/zzz_td_silence_bar_audio.lua'],
    ).toBeDefined();
    expect(entries['luaui/widgets/gui_td_clean_mode.lua']).toBeDefined();
    expect(entries['luaui/widgets/gui_td_builder.lua']).toBeDefined();
    expect(entries['luaui/widgets/gui_td_hud.lua']).toBeDefined();
    expect(entries['luaui/widgets/gui_wr_bug_report.lua']).toBeDefined();
    expect(entries['luarules/gadgets/zzz_wr_telemetry.lua']).toBeDefined();

    const wallLua = entries['units/zzz_td_wall.lua'];
    expect(wallLua).toContain('Units/ARMFORT.s3o');
    expect(wallLua).toContain('Units/ARMFORT.cob');
    expect(wallLua).toContain('footprintx = 4');
    expect(wallLua).toContain('footprintz = 4');
    expect(wallLua).toContain('yardmap = "ffff ffff ffff ffff"');
    expect(wallLua).toContain('td_role = "wall"');

    const arenaLua = entries['luarules/gadgets/zzz_td_arena.lua'];
    expect(arenaLua).toContain('Spring.SetHeightMapFunc');
    expect(arenaLua).toContain('Spring.SetUnitBlocking(uid, true, false, false)');
    expect(arenaLua).toContain('GG.TD.ValidateBuildPos');
    expect(arenaLua).toContain('td_arena_grid_rle');
    expect(arenaLua).toContain('td_arena_lanes_json');

    const coreLua = entries['luarules/gadgets/zzz_td_core.lua'];
    expect(coreLua).toContain('td_mode');
    expect(coreLua).toContain('td_catalog_json');
    expect(coreLua).toContain('td_build:');
    expect(coreLua).toContain('td_levelup:');
    expect(coreLua).toContain('td_sell:');
    expect(coreLua).toContain('td.BuildTower = buildTower');
    expect(coreLua).toContain('td.LevelUpTower = levelUpTower');
    expect(coreLua).toContain('td.SellTower = sellTower');
    expect(coreLua).toContain('Spring.SetGlobalLos');
    expect(coreLua).toContain('UnitPreDamaged');
    expect(coreLua).toContain('td_rank');
    expect(coreLua).toContain('td_dmg_mult');
    expect(coreLua).toContain('td_levelup_cost');
    expect(coreLua).toContain('td_sell_refund');
    expect(coreLua).toContain('td_damage_dealt');
    expect(coreLua).toContain('SetUnitCloak');
    expect(coreLua).toContain('SetUnitStealth');

    const abilitiesLua = entries['luarules/gadgets/zzz_td_abilities.lua'];
    expect(abilitiesLua).toContain('td_mode');
    expect(abilitiesLua).toContain('td_ability:');
    expect(abilitiesLua).toContain('td.CastAbility = castAbility');
    expect(abilitiesLua).toContain('td_emp_ready_frame');
    expect(abilitiesLua).toContain('td_emp_cooldown_frames');
    expect(abilitiesLua).toContain('td_emp_radius');
    expect(abilitiesLua).toContain('td_juno_ready_frame');
    expect(abilitiesLua).toContain('td_juno_cooldown_frames');
    expect(abilitiesLua).toContain('td_juno_radius');
    expect(abilitiesLua).toContain('SetGroundMoveTypeData');
    expect(abilitiesLua).toContain('SetAirMoveTypeData');
    expect(abilitiesLua).toContain('td_slowed_until');
    expect(abilitiesLua).toContain('td_revealed_until');

    const audioLua = entries['luarules/gadgets/zzz_td_silence_bar_audio.lua'];
    expect(audioLua).toContain('td_mode');
    expect(audioLua).toContain('"Notifications"');
    expect(audioLua).toContain('"Notifications Broadcaster"');
    expect(audioLua).toContain('"Music API for Gadgets"');
    expect(audioLua).toContain('"Battle Volume Controller"');

    const cleanLua = entries['luaui/widgets/gui_td_clean_mode.lua'];
    expect(cleanLua).toContain('td_mode');
    expect(cleanLua).toContain('TD_UI_AUDIT:kept=');

    const builderLua = entries['luaui/widgets/gui_td_builder.lua'];
    expect(builderLua).toContain('td_mode');
    expect(builderLua).toContain('td_arena_grid');
    expect(builderLua).toContain('td_arena_lanes_json');
    expect(builderLua).toContain('WG.TDBuilder');
    expect(builderLua).toContain('td_build:');
    expect(builderLua).toContain('td_ability:');
    expect(builderLua).toContain('SetCameraState');

    const hudLua = entries['luaui/widgets/gui_td_hud.lua'];
    expect(hudLua).toContain('td_mode');
    expect(hudLua).toContain('td_catalog_json');
    expect(hudLua).toContain('td_send_now');
    expect(hudLua).toContain('td_prep_mode:');
    expect(hudLua).toContain('td_levelup:');
    expect(hudLua).toContain('td_sell:');
    expect(hudLua).toContain('td_last_event');
    expect(entries['luaui/include/td_hud/results.lua']).toContain('"VICTORY"');
    expect(entries['luaui/include/td_hud/results.lua']).toContain('"DEFEAT"');
    expect(hudLua).toContain('setspeed ');
    expect(hudLua).toContain('QuitForce');
    expect(entries['luaui/include/td_hud/results.lua']).toContain('MATCH MENU');
    expect(entries['luaui/include/td_hud/results.lua']).toContain('Quit Match');
    expect(hudLua).toContain('WG.TDHud');

    runLuaFixture(tdVfs + `
      Spring, gl, GL = {}, {}, {}
      gadgetHandler = { IsSyncedCode = function() return true end }
      local function gadgetLayer(name)
        gadget = {}
        VFS.Include("luarules/gadgets/zzz_td_" .. name .. ".lua")
        return gadget:GetInfo().layer
      end
      local function widgetLayer(name)
        widget = {}
        VFS.Include("luaui/widgets/gui_td_" .. name .. ".lua")
        return widget:GetInfo().layer
      end
      local core = gadgetLayer("core")
      assert(gadgetLayer("arena") < core)
      assert(core < gadgetLayer("waves") and core < gadgetLayer("abilities"))
      local builder = widgetLayer("builder")
      assert(widgetLayer("hud") < builder and builder < widgetLayer("clean_mode"))
    `);
  });

  it('passes Lua syntax validation on all files in mutators/tower-defense/', () => {
    const luaFiles = collectLuaFiles(TD_PACK_DIR);
    expect(luaFiles.some(file => file.endsWith('snd_td_skyfair.lua'))).toBe(true);

    // Compile without running initialization logic or depending on a separate luac binary.
    runLuaFixture(luaFiles.map(file => 'assert(loadfile(' + JSON.stringify(file) + '))').join('\n'));
  });

  it('matches every built-in Lua record to the shared catalog by ID', () => {
    const actual = readTdTable<{
      towers: typeof TD_BUILTIN_TOWERS;
      creeps: typeof TD_BUILTIN_CREEPS;
      difficulties: Record<string, unknown>;
      presets: Record<string, unknown>;
      domains: string[];
    }>(`
      local cat = VFS.Include("luarules/configs/zzz_td_catalog.lua")
      return {
        towers = cat.BUILTIN_TOWERS, creeps = cat.BUILTIN_CREEPS,
        difficulties = cat.DIFFICULTIES, presets = cat.WAVE_PRESETS,
        domains = cat.ALL_DOMAINS,
      }
    `);
    function byId(rows: readonly { id: string }[]) {
      const result = Object.fromEntries(rows.map(row => [row.id, row]));
      expect(Object.keys(result)).toHaveLength(rows.length);
      return result;
    }
    expect(byId(actual.towers)).toEqual(byId(TD_BUILTIN_TOWERS));
    expect(byId(actual.creeps)).toEqual(byId(TD_BUILTIN_CREEPS));
    expect(actual.difficulties).toEqual(byId(TD_DIFFICULTIES));
    expect(actual.presets).toEqual(byId(TD_WAVE_PRESETS));
    expect(actual.domains).toEqual(TD_DOMAINS.map(d => d.id));
    // Order also controls the build dock and deterministic pools.
    expect(actual.towers.map(t => t.id)).toEqual(TD_BUILTIN_TOWERS.map(t => t.id));
    expect(actual.creeps.map(c => c.id)).toEqual(TD_BUILTIN_CREEPS.map(c => c.id));
  });

  it('packs centered, identical Versus lanes without building spare tracks', () => {
    runLuaFixture(`
      local layouts = dofile("mutators/tower-defense/luarules/configs/zzz_td_layouts.lua")
      assert(layouts.VERSUS_MAX_PLAYERS == ${TD_VERSUS_MAX_PLAYERS})
      local template = layouts.versusPreset(2).gridRows
      for n = 2, layouts.VERSUS_MAX_PLAYERS do
        local preset = layouts.versusPreset(n)
        local grid = layouts.buildLayoutInstance(preset, 0, 0)
        assert(#grid.lanes == n)
        local width, height = #preset.gridRows[1], #preset.gridRows
        assert(math.max(width, height)*layouts.TILE_SIZE + 64 <= 12288)
        for i, row in ipairs(preset.gridRows) do
          local a, body, b = row:match("^(%.*)([PWSTE]+)(%.*)$")
          assert(a == b and #row == width)
          assert(body == template[(i-1)%10+1]:sub(1,14):rep(#body/14))
        end
        local _, cells = grid.gridString:gsub("[PWSTE]", "")
        assert(cells == 140*n)
        for id, lane in ipairs(grid.lanes) do
          assert(lane.ownerTeamId == id-1 and #lane.waypoints == 6)
          local b = lane.bounds
          assert(grid.codes[b.top+2][b.left+2] == "S" and grid.codes[b.top+9][b.left+13] == "E")
        end
      end
    `);
  });

  it('routes sabotage messages to double-digit lanes', () => {
    runLuaFixture(tdVfs + `
      local sent = {}
      gadget, gadgetHandler = {}, { IsSyncedCode = function() return true end }
      Spring = {
        GetModOptions = function() return {td_mode="1", td_variant="versus"} end,
        GetGameFrame = function() return 10 end,
      }
      GG = {TD = {
        versus = true, catalog = { enabledDomains={}, creepList={} }, lanes = {},
        PlayerLane = function(id) assert(id == 2) return 3 end,
        SendSabotage = function(sender, target, group) sent = {sender, target, group} end,
      }}
      dofile("mutators/tower-defense/luarules/gadgets/zzz_td_waves.lua")
      gadget:Initialize()
      gadget:RecvLuaMsg("td_sabotage:16:raid", 2)
      assert(sent[1] == 3 and sent[2] == 16 and sent[3] == "raid")
    `);
  });

  it('validates production co-op layouts and lane waypoint geometry', () => {
    const layouts = readTdTable<Record<string, ParsedLayout>>(`
      local config = VFS.Include("luarules/configs/zzz_td_layouts.lua")
      local result = {}
      for id, preset in pairs(config.presets) do
        local layout = config.buildLayoutInstance(preset, 0, 0)
        assert(layout.gridString == table.concat(preset.gridRows))
        result[id] = { id = layout.id, gridRows = preset.gridRows, lanes = layout.lanes }
      end
      return result
    `);
    expect(Object.keys(layouts).sort()).toEqual(TD_LAYOUTS.map(l => l.id).sort());

    const isTrack = (ch: string) => ch === 'T' || ch === 'S' || ch === 'E';

    for (const layoutInfo of TD_LAYOUTS) {
      const layout = layouts[layoutInfo.id];
      expect(layout).toBeDefined();
      expect(layout.gridRows).toHaveLength(20);
      for (const row of layout.gridRows) {
        expect(row).toMatch(/^[TPWSE]{28}$/);
      }

      const grid = layout.gridRows.map((r) => r.split(''));
      const cellAt = (c: number, r: number) => grid[r]?.[c] ?? null;

      // 1. Perimeter is WALL
      for (let c = 0; c < 28; c += 1) {
        expect(grid[0][c]).toBe('W');
        expect(grid[19][c]).toBe('W');
      }
      for (let r = 0; r < 20; r += 1) {
        expect(grid[r][0]).toBe('W');
        expect(grid[r][27]).toBe('W');
      }

      // 2. Presence of S, E, P, T
      let spawnCount = 0;
      let exitCount = 0;
      let padCount = 0;
      let trackCount = 0;

      for (let r = 0; r < 20; r += 1) {
        for (let c = 0; c < 28; c += 1) {
          const ch = grid[r][c];
          if (ch === 'S') spawnCount += 1;
          else if (ch === 'E') exitCount += 1;
          else if (ch === 'P') padCount += 1;
          else if (ch === 'T') trackCount += 1;
        }
      }

      expect(spawnCount).toBeGreaterThanOrEqual(2);
      expect(exitCount).toBeGreaterThanOrEqual(2);
      expect(padCount).toBeGreaterThanOrEqual(120);
      expect(trackCount).toBeGreaterThanOrEqual(40);

      // 3. Every T/S/E tile belongs to at least one 2x2 T/S/E block (2-tile width everywhere)
      //    Every P tile belongs to at least one 2x2 P block (>= 2x2 build terraces everywhere)
      const in2x2 = (
        c: number,
        r: number,
        pred: (ch: string) => boolean,
      ): boolean => {
        for (const dc of [-1, 0]) {
          for (const dr of [-1, 0]) {
            const c0 = c + dc;
            const r0 = r + dr;
            if (c0 < 0 || c0 + 1 >= 28 || r0 < 0 || r0 + 1 >= 20) continue;
            if (
              pred(grid[r0][c0]) &&
              pred(grid[r0][c0 + 1]) &&
              pred(grid[r0 + 1][c0]) &&
              pred(grid[r0 + 1][c0 + 1])
            ) {
              return true;
            }
          }
        }
        return false;
      };

      for (let r = 0; r < 20; r += 1) {
        for (let c = 0; c < 28; c += 1) {
          const ch = grid[r][c];
          if (isTrack(ch)) {
            expect(
              in2x2(c, r, isTrack),
              `${layout.id} (${c + 1},${r + 1}) track cell is narrower than 2x2`,
            ).toBe(true);
          }
          if (ch === 'P') {
            expect(
              in2x2(c, r, (x) => x === 'P'),
              `${layout.id} (${c + 1},${r + 1}) pad cell is narrower than 2x2`,
            ).toBe(true);
          }
          // 4. WALL never sits orthogonally between a BUILD_PAD and a TRACK/SPAWN/EXIT
          if (ch === 'W') {
            const n = cellAt(c, r - 1);
            const s = cellAt(c, r + 1);
            const w = cellAt(c - 1, r);
            const e = cellAt(c + 1, r);
            const blocksNS =
              (n === 'P' && s !== null && isTrack(s)) ||
              (s === 'P' && n !== null && isTrack(n));
            const blocksEW =
              (w === 'P' && e !== null && isTrack(e)) ||
              (e === 'P' && w !== null && isTrack(w));
            expect(
              blocksNS || blocksEW,
              `${layout.id} WALL at (${c + 1},${r + 1}) sits between BUILD_PAD and TRACK`,
            ).toBe(false);
          }
        }
      }

      // 5. All lane waypoints and segments stay strictly inside T/S/E with lateral clearance
      const laneList = Object.values(layout.lanes);
      expect(laneList.length).toBeGreaterThanOrEqual(1);
      if (layout.id === 'dual_merge') {
        expect(laneList).toHaveLength(2);
        expect(layout.lanes.north.spawn.gz).not.toBe(
          layout.lanes.south.spawn.gz,
        );
      }

      const checkTrackAtPoint = (gx: number, gz: number, label: string) => {
        // Sample slight +/- offsets around centerline so seams between 2 track rows/cols verify both sides
        for (const ox of [-0.35, 0.35]) {
          for (const oz of [-0.35, 0.35]) {
            const c = Math.floor(gx + ox);
            const r = Math.floor(gz + oz);
            const ch = cellAt(c, r);
            expect(
              ch !== null && isTrack(ch),
              `${layout.id} ${label} (${gx},${gz}) sample (${c + 1},${r + 1})="${ch}" is not TRACK`,
            ).toBe(true);
          }
        }
      };

      for (const lane of laneList) {
        expect(lane.waypoints.length).toBeGreaterThanOrEqual(2);
        expect(lane.waypoints[0]).toEqual(lane.spawn);
        expect(lane.waypoints[lane.waypoints.length - 1]).toEqual(lane.exit);

        const spawnCol = Math.floor(lane.spawn.gx);
        const spawnRow = Math.floor(lane.spawn.gz);
        expect(cellAt(spawnCol, spawnRow)).toBe('S');

        const exitCol = Math.floor(lane.exit.gx);
        const exitRow = Math.floor(lane.exit.gz);
        expect(cellAt(exitCol, exitRow)).toBe('E');

        for (let i = 0; i < lane.waypoints.length - 1; i += 1) {
          const a = lane.waypoints[i];
          const b = lane.waypoints[i + 1];
          const dx = b.gx - a.gx;
          const dz = b.gz - a.gz;
          expect(dx === 0 || dz === 0).toBe(true);
          const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) * 4));
          for (let s = 0; s <= steps; s += 1) {
            const t = s / steps;
            checkTrackAtPoint(
              a.gx + dx * t,
              a.gz + dz * t,
              `${lane.id}[${i}->${i + 1}]`,
            );
          }
        }
      }
    }
  });

  it('audits gui_td_clean_mode.lua for strict zero-stray-UI suppression, rank chevron preservation, and session-only safety', () => {
    const cleanLua = fs.readFileSync(
      path.join(TD_PACK_DIR, 'luaui/widgets/gui_td_clean_mode.lua'),
      'utf8',
    );

    const policy = readTdTable<{ blocked: Record<string, boolean>; allowed: Record<string, boolean> }>(`
      widget, Spring = {}, {}
      ${cleanLua}
      return { blocked = EXPLICITLY_BLOCKED_FILES, allowed = ALLOWED_STOCK_FILES }
    `);
    const blocked = new Set(Object.keys(policy.blocked).filter(key => policy.blocked[key]));
    const allowed = new Set(Object.keys(policy.allowed).filter(key => policy.allowed[key]));

    // Every high-risk stray BAR HUD/economy/build/spectator widget must be explicitly blocked & never allowed
    const highRiskStrayWidgets = [
      'gui_spectator_hud.lua',
      'gui_top_bar.lua',
      'gui_ecostats.lua',
      'gui_buildmenu.lua',
      'gui_gridmenu.lua',
      'gui_ordermenu.lua',
      'gui_pregameui.lua',
      'gui_factionpicker.lua',
      'gui_idle_builders.lua',
      'gui_advplayerslist.lua',
      'gui_awards.lua',
      'gui_teamstats.lua',
      'gui_tooltip.lua',
    ];
    for (const widgetFile of highRiskStrayWidgets) {
      expect(
        blocked.has(widgetFile),
        `${widgetFile} must be in EXPLICITLY_BLOCKED_FILES`,
      ).toBe(true);
      expect(
        allowed.has(widgetFile),
        `${widgetFile} must NOT be in ALLOWED_STOCK_FILES`,
      ).toBe(false);
    }

    // Zero overlap between blocked and allowed tables
    for (const f of blocked) {
      expect(
        allowed.has(f),
        `${f} appears in both EXPLICITLY_BLOCKED_FILES and ALLOWED_STOCK_FILES`,
      ).toBe(false);
    }

    // Preserve BAR native tower rank chevrons & essential gameplay overlays
    expect(allowed.has('gui_rank_icons_gl4.lua')).toBe(true);
    expect(allowed.has('gui_healthbars_gl4.lua')).toBe(true);
    expect(allowed.has('gui_attackrange_gl4.lua')).toBe(true);
    expect(allowed.has('gui_chat.lua')).toBe(true);
    expect(allowed.has('gui_minimap.lua')).toBe(true);

    // Must check EXPLICITLY_BLOCKED_FILES before ALLOWED_STOCK_FILES and never blindly bypass hidden=true widgets
    const blockedCheckIdx = cleanLua.indexOf('EXPLICITLY_BLOCKED_FILES[base]');
    const allowedCheckIdx = cleanLua.indexOf('ALLOWED_STOCK_FILES[base]');
    expect(blockedCheckIdx).toBeGreaterThan(0);
    expect(allowedCheckIdx).toBeGreaterThan(blockedCheckIdx);
    expect(cleanLua).not.toMatch(/if\s*\(?[^)]*\.hidden/);

    // Session-only safety: uses RemoveWidget, NEVER DisableWidget or SaveConfigData
    expect(cleanLua).toContain('widgetHandler.RemoveWidget');
    expect(cleanLua).not.toMatch(/\bDisableWidget\b/);
    expect(cleanLua).not.toMatch(/\bSaveConfigData\b/);

    // Emits structured audit log for verification and allowlists universal WR widgets (bug reporter, shape fallbacks, etc.)
    expect(cleanLua).toContain('TD_UI_AUDIT:kept=');
    expect(cleanLua).toContain('stringSub(base, 1, 7) == "gui_wr_"');
    expect(cleanLua).toContain('gui_wr_bug_report.lua');
    expect(cleanLua).toContain('within reason bug reporter');
  });

  it('publishes the playable wave to the HUD and honors prep commands through victory', () => {
    runLuaFixture(tdWaves + `
      local decode = VFS.Include("luaui/include/td_json.lua")
      local catalog = catMod.build({})
      catalog.wavePreset = {waves=1}
      start(catalog)
      assert(rules.td_state == "PREP" and rules.td_wave == 0 and rules.td_total_waves == 1)
      assert(rules.td_lives == catalog.difficulty.lives and rules.td_max_lives == rules.td_lives)
      assert(rules.td_creeps_alive == 0 and rules.td_prep_mode == "manual")
      local preview = assert(decode(rules.td_next_wave_json))
      local plan = td.GetWavePlan(1)
      assert(preview.wave == 1 and preview.title == plan.title)
      assert(preview.totalHp == plan.totalHp and preview.bountyTotal == plan.bountyTotal)
      assert(#preview.entries == 1 and preview.entries[1].defName == plan.entries[1].defName)
      assert(td.SetPrepMode("auto") and rules.td_prep_remaining_frames > 0)
      gadget:RecvLuaMsg("td_prep_mode:manual", 0)
      assert(rules.td_prep_mode == "manual" and rules.td_prep_remaining_frames == 0)
      gadget:RecvLuaMsg("td_send_now", 0)
      assert(rules.td_state == "WAVE_ACTIVE" and rules.td_wave == 1)
      assert(rules.td_creeps_alive == preview.entries[1].count)
      assert(next(decode(rules.td_next_wave_json)) == nil)
      frame = 10000
      gadget:GameFrame(frame)
      assert(hp == preview.totalHp)
      for id in pairs(td.creeps) do gadget:UnitDestroyed(id) end
      gadget:GameFrame(frame + 1)
      assert(rules.td_state == "VICTORY")
    `);
  });

  it('ends a wave in defeat when a creep leaks the last life', () => {
    runLuaFixture(tdWaves + `
      local catalog = catMod.build({})
      catalog.difficulty.lives = 1
      start(catalog)
      leak = true
      assert(td.SendWaveNow())
      for tick = 1, 30 do gadget:GameFrame(tick) end
      assert(rules.td_lives == 0 and rules.td_state == "DEFEAT")
    `);
  });

  it('starts the load scenario at its requested wave and advances normally', () => {
    runLuaFixture('local scenario = {firstWave=46}\n' + tdWaves + `
      local decode = VFS.Include("luaui/include/td_json.lua")
      local catalog = catMod.build({})
      catalog.wavePreset = {waves=0}
      start(catalog)
      assert(decode(rules.td_next_wave_json).wave == 46)
      clear(46)
      assert(rules.td_wave == 46 and decode(rules.td_next_wave_json).wave == 47)
      assert(td.SendWaveNow() and rules.td_wave == 47)
    `);
  });

  it('caps both preview and spawned split families at eight generations', () => {
    runLuaFixture(tdWaves + `
      for _, depth in ipairs({8, 9}) do
        local catalog = catMod.build({})
        local defs = catalog.creepsByDef
        for i = 0, depth do
          defs["c"..i] = {
            id = "c"..i, name = "C"..i, baseHp = 100, baseBounty = 5, tier = 1,
            splitInto = i < depth and { unitId = "c"..(i+1), count = 1 } or nil,
          }
        end
        catalog.creepsByDomain.standard = {defs.c0}
        start(catalog)
        local plan = td.GetWavePlan(1)
        local decode = VFS.Include("luaui/include/td_json.lua")
        local preview = assert(decode(rules.td_next_wave_json))
        assert(preview.entries[1].children == plan.entries[1].children)
        assert(preview.totalHp == plan.totalHp and preview.bountyTotal == plan.bountyTotal)
        local count = plan.entries[1].count
        assert(plan.totalHp == 900 * count and plan.bountyTotal == 45 * count)
        local before = created
        clear(1)
        assert(created - before == 9 * count)
        assert(metal - catalog.difficulty.startMetal == 45 * count + 68)
      end
    `);
  });

  it('cycles through 10x and resets directly from the co-op HUD without exposing speed in Versus', () => {
    const before = `
      widget, GL = {}, {}
      gl = setmetatable({}, { __index = function() return function() end end })
      local speed = 1
      Spring = {
        GetGameRulesParam = function() return nil end,
        GetGameSpeed = function() return speed, speed, false end,
        SendCommands = function(cmd) speed = assert(tonumber(cmd:match("^setspeed (%d+)$"))) end,
      }
    `;
    const after = `
      S.tdActive, S.versus, S.vsy = true, false, 1080
      local function click(r, button)
        assert(widget:MousePress((r[1]+r[3])/2, (r[2]+r[4])/2, button or 1))
      end
      for _,width in ipairs({1024, 1280, 1920}) do
        S.vsx = width
        status.drawTopBar(0,0,1,600)
        assert(R.sendBtn[1] < R.sendBtn[3] and R.prepBtn[3] < R.resetSpeedBtn[1])
        assert(R.resetSpeedBtn[3] < R.speedBtn[1] and R.speedBtn[3] < R.quitBtn[1])
        for _,target in ipairs({2,3,5,10,1}) do click(R.speedBtn) assert(speed == target) end
        speed = 5
        assert(widget:KeyPress(102, {}, false) and speed == 10)
        click(R.speedBtn,3)
        assert(speed == 5)
        for _,n in ipairs({2,3,5,10}) do speed = n click(R.resetSpeedBtn) assert(speed == 1) end
      end
      S.versus = true
      status.drawTopBar(0,0,1,600)
      assert(not R.speedBtn and not R.resetSpeedBtn)
    `;
    const hud = fs.readFileSync(path.join(TD_PACK_DIR, 'luaui/widgets/gui_td_hud.lua'), 'utf8');
    runLuaFixture([tdVfs, before, hud, after].join('\n'));
  });

  it('shows Versus lane progress and focuses only surviving players', () => {
    const before = `
      widget, GL = {}, {}
      local labels, focused = {}, nil
      WG = { TDBuilder = { focusLane = function(id) focused = id end } }
      gl = setmetatable({
        GetTextWidth = function(txt) return #txt * 0.6 end,
        Text = function(txt) labels[tostring(txt)] = true end,
        BeginEnd = function(_, fn, ...) fn(...) end,
      }, { __index = function() return function() end end })
      local rules = {
        td_state="WAVE_ACTIVE", td_wave=3, td_max_lives=15, td_lane_count=4, td_sabotage=1,
        td_lane_1_lives=15, td_lane_1_name="Matt", td_lane_1_waves_survived=3,
        td_lane_2_lives=1, td_lane_2_enemies=1, td_lane_3_lives=6, td_lane_3_enemies=12,
        td_lane_4_lives=0, td_lane_4_placement=4,
      }
      Spring = { GetGameRulesParam = function(key) return rules[key] end }
    `;
    const after = `
      S.tdActive, S.versus, S.localLane = true, true, 1
      for _, size in ipairs({{800,600}, {1920,1080}, {2560,1440}}) do
        widget:ViewResize(size[1], size[2])
        R.panels, labels, focused = {}, {}, nil
        status.drawTopBar(0,0,S.scale,600)
        status.drawVersusStandings(0,0,S.scale)
        assert(R.standings[3] < R.topBar[1] or R.standings[4] < R.topBar[2])
        assert(labels["PLAYER LANES"] and labels["3 remaining"] and labels["Matt (You)"])
        assert(labels.Clear and labels["1 enemy"] and labels["12 enemies"] and labels["Out · #4"])
        assert(status.lifeColor(1) == paint.C.red and status.lifeColor(6) == paint.C.amber and status.lifeColor(15) == paint.C.emerald)
        assert(#R.laneBtns == 3 and R.laneBtns[3][5] == 3)
        local row = R.laneBtns[2]
        widget:MousePress((row[1]+row[3])/2, (row[2]+row[4])/2, 1)
        assert(focused == 2)
      end
      labels, rules.td_state, rules.td_lane_2_incoming = {}, "PREP", 2
      status.drawVersusStandings(0,0,S.scale)
      assert(labels.Prep and labels["+2 incoming"] and not labels.Clear and R.sabotageBtn)
      rules.td_lane_count = 16
      for id = 4, 16 do rules["td_lane_" .. id .. "_lives"] = 15 end
      for _, size in ipairs({{800,600}, {1280,720}, {1920,1080}}) do
        widget:ViewResize(size[1], size[2])
        rules.td_state, R.gameOverModal, focused = "PREP", nil, nil
        status.drawVersusStandings(0,0,S.scale)
        assert(R.standings[2] > 180*S.scale and #R.laneBtns == 16)
        local last = R.laneBtns[16]
        assert(last[2] > R.sabotageBtn[4])
        widget:MousePress((last[1]+last[3])/2, (last[2]+last[4])/2, 1)
        assert(focused == 16)
        rules.td_state, rules.td_winner_lane = "VICTORY", 16
        results.drawGameOverModal(0,0,S.scale)
        assert(R.gameOverModal[2] > 0 and R.gameOverModal[4] < size[2])
      end
    `;
    const hud = fs.readFileSync(path.join(TD_PACK_DIR, 'luaui/widgets/gui_td_hud.lua'), 'utf8');
    runLuaFixture([tdVfs, before, hud, after].join('\n'));
  });

  it('prioritizes eligible creeps by HP, route progress or tower distance and protects versus lanes', () => {
    const before = `
      gadget, gadgetHandler, GG = {}, { IsSyncedCode = function() return true end }, {}
      Spring = {
        GetPlayerInfo = function() return "player", true, false, 0 end,
        ValidUnitID = function() return true end,
        SetUnitRulesParam = function() end,
        GetUnitPosition = function(id) return id == 1 and 10 or 90, 0, 0 end,
        GetUnitHealth = function(id) return id == 1 and 30 or 5, id == 1 and 100 or 5 end,
      }
    `;
    const after = `
      active, gameStarted = true, true
      local td = getTD()
      td.arena = { lanes = {{ waypoints = {{x=0,z=0},{x=100,z=0},{x=100,z=100}} }} }
      td.creeps = {{laneId=1,wpIndex=2},{laneId=1,wpIndex=2}}
      towers[3], towers[4] = {x=0,z=0,laneId=1}, {x=0,z=0,laneId=2}
      for mode, winner in pairs({health=2, mosthealth=1, first=2, last=1, closest=1, furthest=2}) do
        gadget:RecvLuaMsg("td_target:" .. mode .. ":3,4", 0)
        assert(towers[4].targetMode == mode)
        local ok, a = gadget:AllowWeaponTarget(3,1)
        local allowed, b = gadget:AllowWeaponTarget(3,2)
        assert(ok and allowed and (winner == 1 and a < b or winner == 2 and b < a), mode)
      end
      gadget:RecvLuaMsg("td_target:auto:3", 0)
      local ok, priority = gadget:AllowWeaponTarget(3,1)
      assert(ok and priority == nil)
      td.versus, td.PlayerLane, td.lanes = true, function() return 1 end, {{lives=1},{lives=1}}
      gadget:RecvLuaMsg("td_target:first:3,4", 0)
      gadget:RecvLuaMsg("td_target:invalid:3", 0)
      assert(towers[3].targetMode == "auto" and not gadget:AllowWeaponTarget(4,1))
      td.creeps[1].isStealth = true
      assert(not gadget:AllowWeaponTarget(3,1))
    `;
    const core = fs.readFileSync(path.join(TD_PACK_DIR, 'luarules/gadgets/zzz_td_core.lua'), 'utf8');
    runLuaFixture([tdVfs, before, core, after].join('\n'));
  });

  it('weights tower time and upgrade costs by the active fraction of each wave', () => {
    const core = fs.readFileSync(path.join(TD_PACK_DIR, 'luarules/gadgets/zzz_td_core.lua'), 'utf8');
    const before = `
      gadget, gadgetHandler = {}, { IsSyncedCode = function() return true end }
      Spring = { SetUnitRulesParam = function() end }
    `;
    const after = `
      towers[1] = {defName="a", investedMetal=100, accountedFrame=10}
      beginTowerWave(100)
      accrueTowerFrames(towers[1],150)
      towers[1].investedMetal = 200
      towers[2] = {defName="a", investedMetal=100, accountedFrame=125}
      accrueTowerFrames(towers[2],175)
      towers[2] = nil
      finishTowerWave(200)
      local stats = getTowerTelemetrySummary().a
      assert(stats.towerWaves == 1.5 and stats.metalWaves == 200)
      beginTowerWave(500)
      finishTowerWave(520)
      stats = getTowerTelemetrySummary().a
      assert(stats.towerWaves == 2.5 and stats.metalWaves == 400)
    `;
    runLuaFixture([tdVfs, before, core, after].join('\n'));
  });

  it('checks sale confirmations, mixed threats and the reopenable wave recap', () => {
    const before = `
      widget, GL = {}, {}
      local commands, labels, selected = {}, {}, {8, 4, 2}
      gl = setmetatable({ GetTextWidth = function(txt) return #txt * 0.5 end, Text = function(txt) labels[tostring(txt)] = true end },
        { __index = function() return function() end end })
      local rules = { td_state = "PREP", td_wave = 32, td_recap =
        '{"seconds":305,"metal":42,"leaks":"Manta x2","totalDamage":9000,"leaders":[["test",3,77,3600,4.5,1800]]}' }
      Spring = {
        GetGameRulesParam = function(key) return rules[key] end,
        GetSelectedUnits = function() return selected end,
        GetUnitTeam = function(id) return id == 4 and 1 or 0 end,
        ValidUnitID = function() return true end,
        GetUnitIsDead = function() return false end,
        GetUnitRulesParam = function(id,key)
          if key == "td_tower_id" then return "test" end
          if key == "td_sell_refund" then return 150 end
          if key == "td_target_mode" then return rules.td_target_mode end
        end,
        SendLuaRulesMsg = function(msg) commands[#commands+1] = msg end,
      }
    `;
    const after = `
      S.tdActive, S.versus = true, false
      S.catalogById.test = {name="Test tower"}
      assert(triggerSellSelected() and #commands == 0)
      S.elapsed = 5
      assert(triggerSellSelected() and #commands == 0)
      widget:SelectionChanged()
      assert(triggerSellSelected() and #commands == 0)
      assert(triggerSellSelected() and commands[1] == "td_sell_many:300:2,8")
      towers.drawTacticalAndInspector(0,0,S.scale,0,{})
      assert(labels["Target: Auto"])
      assert(widget:MousePress(R.targetBtn[3]-1,R.targetBtn[2]+1,1))
      assert(commands[2] == "td_target:health:2,8")
      rules.td_target_mode = "health"
      towers.drawTacticalAndInspector(0,0,S.scale,0,{})
      assert(widget:MousePress(R.targetBtn[3]-1,R.targetBtn[2]+1,1))
      assert(commands[3] == "td_target:mosthealth:2,8")
      rules.td_target_mode = "mosthealth"
      towers.drawTacticalAndInspector(0,0,S.scale,0,{})
      assert(labels["Target: Most health"])
      selected = {2}
      assert(triggerSellSelected() and commands[4] == "td_sell:2")
      assert(#waves.waveWarnings({"air","stealth","boss"}) == 3)
      rules.td_state = "DEFEAT"
      results.drawGameOverModal(0,0,1)
      assert(labels["SHARE"] and labels["40.0%"] and labels["800"] and labels["2.00"])
      assert(labels["Test tower"] and labels["5:05"] and labels["Wave 32 leaks    Manta x2"])
      assert(widget:MousePress(R.dismissBtn[1]+1,R.dismissBtn[2]+1,1))
      results.drawGameOverModal(0,0,1)
      status.drawTopBar(0,0,1,0)
      assert(S.modalDismissed and labels["VIEW RESULTS"])
      assert(widget:MousePress(R.sendBtn[1]+1,R.sendBtn[2]+1,1))
      assert(not S.modalDismissed)
    `;
    const hud = fs.readFileSync(path.join(TD_PACK_DIR, 'luaui/widgets/gui_td_hud.lua'), 'utf8');
    runLuaFixture([tdVfs, before, hud, after].join('\n'));
  });

  it('keeps the Skyfair mortar on a short arc with unchanged ground splash and no air damage', () => {
    const mortar = fs.readFileSync(path.join(MUTATORS_DIR, 'units/zzz_skyfair_confettimortar/units/zzz_skyfair_confettimortar.lua'), 'utf8');
    for (const field of ['hightrajectory = 0', 'gravityaffected = true', 'weaponvelocity = 450', 'areaofeffect = 166',
      'default = 440', 'vtol = 0', 'onlytargetcategory = "SURFACE"']) {
      expect(mortar).toContain(field);
    }
  });

  it('uses the same Kite Reel damage for both damage entries and keeps air-only targeting', () => {
    const kite = fs.readFileSync(path.join(MUTATORS_DIR, 'units/zzz_skyfair_kitereel/units/zzz_skyfair_kitereel.lua'), 'utf8');
    expect(kite).toMatch(/default = 264,\s+vtol = 264,/);
    expect(kite).toContain('onlytargetcategory = "VTOL"');
  });

  it('keeps Sky Lance a long-range single-target anti-air option', () => {
    const lance = fs.readFileSync(path.join(MUTATORS_DIR, 'units/zzz_skyfair_skylance/units/zzz_skyfair_skylance.lua'), 'utf8');
    expect(lance).toContain('onlytargetcategory = "VTOL"');
    expect(lance).toContain('range = 1240');
    expect(lance).toMatch(/default = 3300,\s+vtol = 3300,/);
  });

  it('isolates tuning experiments, guards inputs and retains timed TD orders only', () => {
    const script = `
      import assert from 'node:assert/strict';
      import fs from 'node:fs';
      import zlib from 'node:zlib';
      import { experiment } from './scripts/td-experiment.mjs';
      const run = (strategy, variant, extra = {}) =>
        experiment('.', { strategy, variant, policy: 'none', limit: 45, ...extra });
      const overlay = (trial, name) => trial.extraZipEntries
        .find(e => e.path.endsWith(name + '.lua'))?.data.toString();
      const ref = run('mixed', 'base');
      assert.equal(ref.fixedSeed, 1729);
      assert.ok(overlay(ref,'zzz_td_catalog').includes('classicBalance = nil,'));
      assert.equal(overlay(run('mixed','current'),'zzz_td_catalog'), undefined);
      assert.ok(overlay(run('mixed','horde13'),'zzz_td_catalog').includes('lateGrowth = 1.13, midBounty = 1, earlyXp = 1'));
      assert.ok(overlay(run('sky','spinner'),'zzz_skyfair_spoolspinner').includes('range = 285'));
      assert.ok(overlay(run('sky','reach'),'zzz_skyfair_spoolspinner').includes('range = 350'));
      assert.throws(() => run('mixed', 'emp25'));
      assert.throws(() => run('mixed', 'flat'));
      assert.throws(() => run('../mixed', 'base'));
      assert.throws(() => run('sky', 'base', { limit: NaN }));
      for (const variant of ['pb15','pb20']) {
        const trial = run('heavy', variant);
        assert.equal(overlay(ref,'zzz_td_waves'),overlay(trial,'zzz_td_waves'));
        assert.ok(overlay(trial,'zzz_td_core').includes('mult * 1.' + variant.slice(2)));
      }
      for (const variant of ['hp14','hp15','boss11','boss12']) {
        const trial = run('central', variant);
        assert.equal(overlay(ref,'zzz_td_core'),overlay(trial,'zzz_td_core'));
        assert.notEqual(overlay(ref,'zzz_td_wave_plan'),overlay(trial,'zzz_td_wave_plan'));
      }
      for (const variant of ['juno','emp25','emp30']) {
        const trial = run('mixed', variant, {policy:'fixed'});
        assert.ok(overlay(trial,'zzz_td_abilities').includes('> 30 and '));
      }
      const flat = run('sky', 'flat');
      const high = run('sky', 'base');
      assert.equal(overlay(flat,'zzz_skyfair_kitereel'),overlay(high,'zzz_skyfair_kitereel'));
      assert.equal(overlay(flat,'zzz_skyfair_confettimortar'),
        overlay(high,'zzz_skyfair_confettimortar').replace('hightrajectory = 1','hightrajectory = 0'));
      const chunk = (...bytes) => {
        const header = Buffer.alloc(8);
        header.writeUInt32LE(bytes.length,4);
        return Buffer.concat([header,Buffer.from(bytes)]);
      };
      const lua = msg => chunk(50,0,0,0,0,0,0,...Buffer.from(msg));
      const stream = Buffer.concat([chunk(8,42,0,0,0),chunk(2),chunk(1,2,0,0,0),
        lua('td_build:zzz_td_twr_pb:150.0:250.0:0'),lua('unrelated_text')]);
      const header = Buffer.alloc(352);
      header.write('spring demofile');
      header.writeUInt32LE(5,16);
      header.writeUInt32LE(352,20);
      header.writeUInt32LE(stream.length,308);
      const replay = process.argv[1];
      fs.writeFileSync(replay,zlib.gzipSync(Buffer.concat([header,stream])));
      const trial = run('mixed','base',{replay});
      assert.equal(trial.fixedSeed,42);
      assert.ok(trial.observerLua.includes('{2,"td_build:zzz_td_twr_pb:150.0:250.0:0"}'));
      assert.ok(!trial.observerLua.includes('unrelated_text'));
    `;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-trial-'));
    try {
      execFileSync('node', ['--input-type=module', '-e', script, path.join(dir, 'fixture.sdfz')], { cwd: REPO_ROOT });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('expands verify-td scenario groups to unique individual scenarios without duplicates', () => {
    const runList = (args: string[]) =>
      execFileSync(
        'node',
        [path.join(REPO_ROOT, 'scripts', 'verify-td.mjs'), '--list-scenarios', ...args],
        { encoding: 'utf8' },
      )
        .trim()
        .split(/\r?\n/)
        .filter(Boolean);

    expect(runList(['td-strategy', '--strategy', 'mixed', '--variant', 'pb15'])).toEqual(['td-strategy']);
    const skyfairAll = runList(['skyfair-all']);
    expect(skyfairAll).toEqual([
      'td-skyfair-mortar',
      'td-skyfair-press',
      'td-skyfair-splits',
      'td-skyfair-no-aa',
      'td-skyfair-standard30',
      'td-skyfair-endless',
    ]);
    expect(new Set(skyfairAll).size).toBe(skyfairAll.length);

    expect(runList(['skyfair', 'skyfair-splits', 'skyfair-no-aa'])).toEqual([
      'td-skyfair-mortar',
      'td-skyfair-press',
      'td-skyfair-splits',
      'td-skyfair-no-aa',
    ]);

    expect(runList([])).toEqual([
      'td-mechanics',
      'td-balance-endless',
      'td-ui-audit',
      'td-skyfair-mortar',
      'td-skyfair-press',
      'td-skyfair-splits',
      'td-skyfair-no-aa',
      ...Array.from({ length: 15 }, (_, i) => `td-versus-${i + 2}`),
    ]);
  });

  it('keeps late-wave horde counts while bounding W15-W30 cumulative metal, HP curve, and Endless W42 air', () => {
    runLuaFixture(tdWaves + `
      local normal = catMod.build({td_difficulty="normal"})
      normal.wavePreset = {waves=0}
      start(normal)
      local buildWavePlan = td.GetWavePlan
      -- Standalone Lua uses doubles. The strategy observer checks Recoil single precision.
      assert(buildWavePlan(1).countMult == 1.0, "W1 countMult")
      assert(buildWavePlan(9).countMult == 1.0, "W9 countMult")
      assert(buildWavePlan(20).countMult >= 1.8, "W20 countMult should be >= 1.8")
      assert(buildWavePlan(25).countMult >= 2.3, "W25 countMult should be >= 2.3")
      assert(buildWavePlan(30).countMult >= 2.9, "W30 countMult should be >= 2.9")
      assert(buildWavePlan(1).bountyMult == 1.0, "W1 bountyMult")
      assert(buildWavePlan(10).bountyMult >= 1.40 and buildWavePlan(10).bountyMult <= 1.50, "W10 bountyMult")
      assert(buildWavePlan(20).bountyMult >= 1.70 and buildWavePlan(20).bountyMult <= 1.90, "W20 bountyMult")
      assert(buildWavePlan(30).bountyMult >= 1.95 and buildWavePlan(30).bountyMult <= 2.25, "W30 bountyMult")
      local function checkWave(w, bodies, hp)
        local p, n = buildWavePlan(w), 0
        for _, entry in ipairs(p.entries) do n = n + entry.count end
        assert(n == bodies and p.totalHp == hp, "W" .. w .. " baseline changed " .. n .. "/" .. p.totalHp)
      end
      checkWave(30, 48, 16687110)
      checkWave(38, 71, 66017483)
      checkWave(40, 75, 131237062)
      local standard = td.catalog
      assert(not standard.classicBalance)
      local old40 = buildWavePlan(40)
      local old19, old20, old30 = buildWavePlan(19), buildWavePlan(20), buildWavePlan(30)
      for _, opts in ipairs({{td_variant="versus"}, {td_difficulty="hard"}, {td_difficulty="insane"}, {td_creep_pack="all"}, {td_domains="standard"}, {td_enabled_towers="zzz_td_twr_llt"}}) do
        opts.td_wave_preset = "endless"
        assert(not catMod.build(opts).classicBalance)
      end
      td.catalog = catMod.build({td_wave_preset="endless"})
      assert(td.catalog.classicBalance.earlyXp == 1.25)
      assert(buildWavePlan(19).bountyTotal == old19.bountyTotal)
      assert(buildWavePlan(20).bountyTotal < old20.bountyTotal and buildWavePlan(30).bountyTotal < old30.bountyTotal)
      checkWave(30, 48, 16687110)
      local new40 = buildWavePlan(40)
      assert(new40.totalHp < old40.totalHp and math.abs(new40.bountyTotal / old40.bountyTotal - 1) < 0.01)
      assert(new40.entries[1].count == 14 and new40.entries[2].count == 8 and new40.entries[3].count == 58)
      td.catalog = standard
      -- Simulate 42 waves of the standard curve without ending at wave 30.
      local hpByWave, metalByWave = {}, {}
      for currentWave = 1, 42 do
        clear(currentWave)
        hpByWave[currentWave] = hp
        metalByWave[currentWave] = metal
      end
      assert(metalByWave[15] >= 11500 and metalByWave[15] <= 15500, "W15 cumMetal out of range: " .. metalByWave[15])
      assert(metalByWave[20] >= 23000 and metalByWave[20] <= 31000, "W20 cumMetal out of range: " .. metalByWave[20])
      assert(metalByWave[25] >= 41000 and metalByWave[25] <= 53000, "W25 cumMetal out of range: " .. metalByWave[25])
      assert(metalByWave[30] >= 68000 and metalByWave[30] <= 86000, "W30 cumMetal out of range: " .. metalByWave[30])
      assert(hpByWave[20] >= 950000 and hpByWave[20] <= 1300000, "W20 HP out of range: " .. hpByWave[20])
      assert(hpByWave[25] >= 2700000 and hpByWave[25] <= 3800000, "W25 HP out of range: " .. hpByWave[25])
      assert(hpByWave[30] >= 13500000 and hpByWave[30] <= 19000000, "W30 HP out of range: " .. hpByWave[30])
      assert(hpByWave[42] < hpByWave[41] * 2.0, "W42 air cliff too steep vs W41: " .. hpByWave[42] .. " vs " .. hpByWave[41])
    `);
  });

  it('omits invalid wd.energycost in buildTdTweakDefs and applies rebalanced tower tuning & categories', () => {
    const lua = buildTdTweakDefs();
    expect(lua).not.toContain('wd.energycost');
    expect(lua).toContain('wd.energypershot = 0');
    expect(lua).toContain('wd.stockpile = false');
    expect(lua).toContain('minWeaponRange = 800');

    expect(lua).toContain('"zzz_td_twr_hlt", { name = "Heavy Laser", description = "Twin heavy laser tower with strong mid-range DPS.", category = "basic", cost = 260, dmgMult = 1.85, reloadMult = 0.72 }');
    expect(lua).toContain('"zzz_td_twr_guard", { name = "Gauntlet Plasma", description = "Twin plasma battery shelling wide AoE salvos over walls.", category = "splash", cost = 480, dmgMult = 2.2, reloadMult = 0.65 }');
    expect(lua).toContain('"zzz_td_twr_pun", { name = "Agitator Plasma", description = "Heavy plasma artillery pounding dense armored packs.", category = "splash", cost = 620, dmgMult = 2.5, reloadMult = 0.6 }');
    expect(lua).toContain('"zzz_td_twr_pb", { name = "Pit Bull", description = "Compact gauss cannon firing high-velocity armor-piercing rounds.", category = "heavy", cost = 420, dmgMult = 1.6, reloadMult = 0.75, isPopup = true }');
    expect(lua).toContain('"zzz_td_twr_doom", { name = "Bulwark", description = "Tri-beam doomsday fortress shredding bosses and heavy columns.", category = "heavy", cost = 2200, dmgMult = 1.95, reloadMult = 0.52, minWeaponRange = 800 }');
    expect(lua).toContain('"zzz_td_twr_cir", { name = "Chainsaw", description = "High-rate-of-fire AA missile battery for fast air intercept.", category = "anti_air", cost = 340, dmgMult = 0.96, reloadMult = 1 }');
    expect(lua).toContain('"zzz_td_twr_mercury", { name = "Mercury AA", description = "Long-range heavy SAM launcher tuned to 1600 elmo arena coverage.", category = "anti_air", cost = 950, rangeOverride = 1600, dmgMult = 2, reloadMult = 0.62 }');

    const pitBull = TD_BUILTIN_TOWERS.find((t) => t.id === 'zzz_td_twr_pb');
    expect(pitBull?.category).toBe('heavy');
  });

  it('tracks organic combat XP, air crash kill attribution, minimap slave mode, and runtime GIT_SHA', () => {
    const coreLua = fs.readFileSync(
      path.join(TD_PACK_DIR, 'luarules/gadgets/zzz_td_core.lua'),
      'utf8',
    );
    expect(coreLua).toContain('CREEP_TIER_XP');
    expect(coreLua).toContain('pendingXp');
    expect(coreLua).toContain('creepLastAttacker');
    expect(coreLua).toContain('td.ConsumeCreepLastAttacker = consumeCreepLastAttacker');

    const tdCleanLua = fs.readFileSync(
      path.join(TD_PACK_DIR, 'luaui/widgets/gui_td_clean_mode.lua'),
      'utf8',
    );
    expect(tdCleanLua).toContain('glSlaveMiniMap');
    expect(tdCleanLua).toContain('keptMinimap');

    const mobaCleanLua = fs.readFileSync(
      path.join(MUTATORS_DIR, 'moba-rift/luaui/widgets/gui_moba_clean_mode.lua'),
      'utf8',
    );
    expect(mobaCleanLua).toContain('glSlaveMiniMap');
    expect(mobaCleanLua).toContain('keptMinimap');

    const dockerfile = fs.readFileSync(path.join(REPO_ROOT, 'Dockerfile'), 'utf8');
    const runtimeStageIdx = dockerfile.indexOf('AS runtime');
    expect(runtimeStageIdx).toBeGreaterThan(0);
    const runtimeStage = dockerfile.slice(runtimeStageIdx);
    expect(runtimeStage).toContain('ARG GIT_SHA=');
    expect(runtimeStage).toContain('ENV GIT_SHA=${GIT_SHA}');
  });
});
