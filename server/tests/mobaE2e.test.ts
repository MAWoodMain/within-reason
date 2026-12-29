import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { ModOptionsCatalogService } from '../src/catalog/modOptionsParser.js';
import { MutatorService } from '../src/mutators/mutatorService.js';
import {
  MatchRunner,
  type MatchStateEvent,
  resolveDefaultBarDataDir,
  resolveEngineDir,
} from '../src/orchestrator/matchRunner.js';
import {
  MOBA_MAP_NAME,
  MOBA_MODE_PACK_ID,
  RoomManager,
} from '../src/rooms/roomManager.js';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

const EXPECTED_CHAMPIONS = [
  'marksman', 'juggernaut', 'mage', 'support', 'reaper', 'tempest', 'marshal',
].map((id) => 'zzz_moba_com_' + id);

const EXPECTED_MOBA_UNITS = [
  ...EXPECTED_CHAMPIONS,
  'zzz_moba_baron',
  'zzz_moba_blue_buff',
  'zzz_moba_drake',
  'zzz_moba_fountain',
  'zzz_moba_gromp',
  'zzz_moba_herald',
  'zzz_moba_herald_ram',
  'zzz_moba_inhibitor',
  'zzz_moba_krug_big',
  'zzz_moba_krug_med',
  'zzz_moba_krug_small',
  'zzz_moba_minion_cannon',
  'zzz_moba_minion_caster',
  'zzz_moba_minion_melee',
  'zzz_moba_minion_super',
  'zzz_moba_nexus',
  'zzz_moba_raptor_big',
  'zzz_moba_raptor_small',
  'zzz_moba_red_buff',
  'zzz_moba_scuttle',
  'zzz_moba_scuttle_shrine',
  'zzz_moba_turret_nexus',
  'zzz_moba_turret_t1',
  'zzz_moba_turret_t2',
  'zzz_moba_turret_t3',
  'zzz_moba_ward',
  'zzz_moba_wolf_big',
  'zzz_moba_wolf_small',
] as const;

const EXPECTED_MOBA_LUA_FILES = [
  'luarules/configs/moba_rift_layout.lua',
  'luarules/configs/moba_champions_and_items.lua',
  'luarules/gadgets/zzz_moba_core.lua',
  'luarules/gadgets/zzz_moba_respawn.lua',
  'luarules/gadgets/zzz_moba_waves.lua',
  'luarules/gadgets/zzz_moba_jungle.lua',
  'luarules/gadgets/zzz_moba_leveling.lua',
  'luarules/gadgets/zzz_moba_champions.lua',
  'luarules/gadgets/zzz_moba_shop.lua',
  'luarules/gadgets/zzz_moba_bot_ai.lua',
  'luaui/widgets/gui_moba_hud.lua',
  'luaui/widgets/gui_moba_banners.lua',
  'luaui/widgets/gui_moba_minimap.lua',
  'luaui/widgets/gfx_moba_fountain.lua',
  'luaui/widgets/gui_moba_actionbar.lua',
  'luaui/widgets/gui_moba_shop.lua',
  'luaui/include/moba_item_icon.lua',
  'luaui/widgets/snd_moba_audio.lua',
  'luaui/widgets/gui_chat.lua',
  'luaui/widgets/gui_advplayerslist.lua',
  'luaui/widgets/gui_advplayerslist_unittotals.lua',
] as const;

function pickFreeUdpPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const sock = dgram.createSocket('udp4');
    sock.once('error', reject);
    sock.bind(0, '127.0.0.1', () => {
      const addr = sock.address();
      const port = addr.port;
      sock.close(() => resolve(port));
    });
  });
}

function listZipEntries(zipPath: string): Set<string> {
  execFileSync('unzip', ['-t', zipPath], { stdio: 'pipe' });
  const raw = execFileSync('unzip', ['-Z1', zipPath], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Set(
    raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean),
  );
}

function findRepoRoot(): string {
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, 'mutators', MOBA_MODE_PACK_ID))) {
    return cwd;
  }
  return path.resolve(import.meta.dirname, '../..');
}

function resolveAssetCacheDir(): string {
  return (
    process.env.WITHIN_REASON_CACHE_DIR?.trim() ||
    process.env.BAR_RESUME_CACHE_DIR?.trim() ||
    path.join(os.homedir(), '.within-reason', 'data')
  );
}

function readOptionalFile(filePath: string): string {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return '';
  }
}

function collectMobaErrorLines(text: string): string[] {
  const errorTokenRe =
    /(\[Error\]|Failed to load:|Error in Initialize|Error in GameFrame|Error in UnitCreated|Error in UnitDestroyed|Error in UnitDamaged|Error in DrawScreen|Error in Update|Error in Shutdown|Error in Widget|Error in Gadget|bad argument|attempt to index|attempt to call|attempt to perform|syntax error|stack traceback|Could not load|Missing UnitDef|Failed to create unit|Failed to load moba_rift_layout|LuaRules::RunCallIn.*error|LuaUI::RunCallIn.*error|\[string ".*moba.*"\]|really low power|SetWatchAllowTarget|AllowWeaponTarget.*didn't register|ERROR:.*s3o|could not open.*s3o|Invalid model)/i;
  const mobaTargetRe = /(moba|zzz_moba|gui_advplayerslist|moba_rift_layout)/i;

  const lines = text.split(/\r?\n/);
  const matches: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    // Ignore benign informational lines about loading our archive or widgets
    if (errorTokenRe.test(line) && mobaTargetRe.test(line)) {
      matches.push(line);
      continue;
    }
    // Also capture immediate context line when Lua logs a generic error header
    // followed by a moba file path on the next 1-3 lines.
    // Asset warnings are single-line messages. A subsequent MOBA checkpoint
    // or kill banner is unrelated to the sound loader.
    if (errorTokenRe.test(line) && !line.includes('[LoadSoundFile]')) {
      // The next widget or gadget load starts a separate log event. In
      // headless matches a stock shader failure can precede the shop load.
      const context = [];
      for (const next of lines.slice(i + 1, i + 4)) {
        if (/Loading (?:widget|gadget) from /i.test(next)) break;
        context.push(next);
      }
      const lookahead = context.join(' ');
      if (mobaTargetRe.test(lookahead)) {
        matches.push(`${line} || ${lookahead.trim()}`);
      }
    }
  }
  return [...new Set(matches)];
}

describe('MOBA Rift mutator archive and live headless E2E', () => {
  it('separates stock widget errors from shop loads but catches shop tracebacks', () => {
    const stock = [
      'Error in Initialize(): [string "luaui/Widgets/gui_pip/gui_pip.lua"]:10020: attempt to call field CreateShader',
      'Removed widget: Picture-in-Picture Minimap',
      'Loading widget from mod: MOBA Fountain Item Shop <gui_moba_shop.lua>',
    ].join('\n');
    expect(collectMobaErrorLines(stock)).toEqual([]);
    const trace = 'Error in DrawScreen()\nstack traceback:\n  luaui/widgets/gui_moba_shop.lua:82';
    expect(collectMobaErrorLines(trace)).toContainEqual(expect.stringContaining('gui_moba_shop.lua:82'));
  });

  it('discovers real moba-rift mode pack and builds valid standalone & composed .sdz archives', () => {
    const repoRoot = findRepoRoot();
    const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-moba-mutator-'));
    cleanups.push(() => fs.rmSync(tmpCache, { recursive: true, force: true }));

    const svc = new MutatorService({
      mutatorsDirs: [path.join(repoRoot, 'mutators')],
      cacheDir: tmpCache,
    });

    expect(svc.hasModePack(MOBA_MODE_PACK_ID)).toBe(true);

    const baseGameType = 'Beyond All Reason test-e2e';
    const modeArchive = svc.buildModeArchiveForGameType(
      MOBA_MODE_PACK_ID,
      baseGameType,
      'moba-unit-test',
    );
    expect(modeArchive.spec.id).toBe(MOBA_MODE_PACK_ID);
    expect(fs.existsSync(modeArchive.archivePath)).toBe(true);

    const modeEntries = listZipEntries(modeArchive.archivePath);
    expect(modeEntries.has('modinfo.lua')).toBe(true);
    expect(modeEntries.has('language/en/zzz_moba.json')).toBe(true);
    expect(modeEntries.has('luaui/images/moba/items.png')).toBe(true);
    const mobaOggEntries = [...modeEntries].filter(
      (e) => e.startsWith('sounds/moba/') && e.endsWith('.ogg'),
    );
    expect(mobaOggEntries.length, 'expected all 34 MOBA audio .ogg tracks').toBe(34);

    for (const luaPath of EXPECTED_MOBA_LUA_FILES) {
      expect(modeEntries.has(luaPath), `missing ${luaPath} in moba-rift.sdz`).toBe(
        true,
      );
    }
    for (const unitId of EXPECTED_MOBA_UNITS) {
      for (const rel of [
        `units/${unitId}.lua`,
        `objects3d/${unitId}.s3o`,
        `scripts/${unitId}.lua`,
        `unittextures/${unitId}_1.png`,
        `unittextures/${unitId}_2.png`,
        `unitpics/${unitId}.dds`,
      ]) {
        expect(modeEntries.has(rel), `missing ${rel} in moba-rift.sdz`).toBe(
          true,
        );
      }
    }

    expect(() =>
      svc.buildModeArchiveForGameType(
        MOBA_MODE_PACK_ID,
        baseGameType,
        'moba-unit-test-rejected',
        ['zzz_test_prism_tank'],
        'moba',
      ),
    ).toThrow(/not enabled for game mode "moba"/i);

    const composedArchive = svc.buildModeArchiveForGameType(
      MOBA_MODE_PACK_ID,
      baseGameType,
      'moba-unit-test-composed',
      ['zzz_test_arc_spire'],
      'moba',
    );
    expect(composedArchive.spec.id).toMatch(/^moba-rift-plus-[0-9a-f]{12}$/);
    const composedEntries = listZipEntries(composedArchive.archivePath);
    expect(composedEntries.has('modinfo.lua')).toBe(true);
    expect(composedEntries.has('language/en/zzz_moba.json')).toBe(true);
    expect(composedEntries.has('luaui/images/moba/items.png')).toBe(true);
    expect(
      composedEntries.has('language/en/zzz_within_reason_custom_units.json'),
    ).toBe(true);
    expect(composedEntries.has('units/zzz_test_arc_spire.lua')).toBe(true);
    expect(composedEntries.has('objects3d/zzz_test_arc_spire.s3o')).toBe(true);
    expect(composedEntries.has('scripts/zzz_test_arc_spire.lua')).toBe(true);
    expect(
      composedEntries.has('luarules/gadgets/zzz_mutator_buildoptions.lua'),
    ).toBe(true);
    for (const luaPath of EXPECTED_MOBA_LUA_FILES) {
      expect(
        composedEntries.has(luaPath),
        `missing ${luaPath} in composed .sdz`,
      ).toBe(true);
    }
    for (const unitId of EXPECTED_MOBA_UNITS) {
      expect(composedEntries.has(`units/${unitId}.lua`)).toBe(true);
    }

    // All MOBA commander unitdefs must disable death explosions so fights aren't ruined or cratered
    const unitsDir = path.join(repoRoot, 'mutators', MOBA_MODE_PACK_ID, 'units');
    const commanderUnitFiles = fs
      .readdirSync(unitsDir)
      .filter((f) => /^zzz_moba_com_.*\.lua$/.test(f));
    const expectedFiles = EXPECTED_CHAMPIONS.flatMap((id) =>
      Array.from({ length: 10 }, (_, i) => id + (i ? 'lvl' + (i + 1) : '') + '.lua'),
    );
    expect(commanderUnitFiles.sort()).toEqual(expectedFiles.sort());
    for (const file of commanderUnitFiles) {
      expect(modeEntries.has('units/' + file), file).toBe(true);
      expect(composedEntries.has('units/' + file), file).toBe(true);
      const content = fs.readFileSync(path.join(unitsDir, file), 'utf8');
      expect(content, `${file} should disable explodeas`).toContain(
        'explodeas = ""',
      );
      expect(content, `${file} should disable selfdestructas`).toContain(
        'selfdestructas = ""',
      );
      expect(content, `${file} must not use commanderExplosion`).not.toContain(
        'commanderExplosion',
      );
    }

    // MOBA room tweakdefs must also strip commander death explosions for any stock/custom commander
    const rm = new RoomManager();
    const room = rm.createCustomRoom({
      passcode: 'test-pass',
      hostName: 'Host',
      hostPort: 8452,
      gameMode: 'moba',
      engineVersion: '2026',
      gameType: 'Beyond All Reason',
      mapName: MOBA_MAP_NAME,
    });
    const launchCfg = rm.buildCustomLaunchPlan(room.roomId);
    const tweakB64 = launchCfg.customScriptInput.modOptions?.tweakdefs9 ?? '';
    const tweakLua = Buffer.from(
      tweakB64.replace(/-/g, '+').replace(/_/g, '/'),
      'base64',
    ).toString('utf8');
    expect(tweakLua).toContain('ud.explodeas = ""');
    expect(tweakLua).toContain('ud.selfdestructas = ""');
    expect(tweakLua).toContain('wdef.craterboost = 0');
    expect(tweakLua).toContain('wdef.cratermult = 0');

    // Regression guards: valid CEG names, modern command count API, i18n command keys,
    // universal gui_wr_* clean-mode allowlist, and no maxHealth/UnitExperience thrash.
    const mobaDir = path.join(repoRoot, 'mutators', MOBA_MODE_PACK_ID);
    const championsLua = fs.readFileSync(
      path.join(mobaDir, 'luarules/gadgets/zzz_moba_champions.lua'),
      'utf8',
    );
    expect(championsLua).not.toContain('"energyshards"');
    expect(championsLua).toContain('"energyshards1"');
    expect(championsLua).not.toContain('GetUnitAttributeValue(comID, "maxHealth")');

    const wavesLua = fs.readFileSync(
      path.join(mobaDir, 'luarules/gadgets/zzz_moba_waves.lua'),
      'utf8',
    );
    expect(wavesLua).toContain('Spring.GetUnitCommandCount');

    const cleanModeLua = fs.readFileSync(
      path.join(mobaDir, 'luaui/widgets/gui_moba_clean_mode.lua'),
      'utf8',
    );
    expect(cleanModeLua).toContain('"gui_wr_"');

    const langJson = JSON.parse(
      fs.readFileSync(path.join(mobaDir, 'language/en/zzz_moba.json'), 'utf8'),
    ) as { commands?: Record<string, string> };
    expect(langJson.commands?.moba_cmd_34501).toBeTruthy();
    expect(langJson.commands?.moba_cmd_34502).toBeTruthy();
    expect(langJson.commands?.moba_cmd_34503).toBeTruthy();
  });

  it('runs a real live headless BAR MOBA match on Rifted_V2 with zero MOBA Lua errors', async () => {
    const repoRoot = findRepoRoot();
    const longRun = process.env.WR_MOBA_SYNC_TEST === '1';
    const dedicatedBin =
      process.env.BAR_DEDICATED_BIN ??
      path.join(repoRoot, 'engine-patch/build/spring-dedicated');
    const barDataDir = resolveDefaultBarDataDir();
    const assetCacheDir = resolveAssetCacheDir();
    const catalogSvc = new ModOptionsCatalogService({ barDataDir });
    const { engineVersion, gameType } = catalogSvc.resolveDefaultGameAndEngine();
    const engineDir = resolveEngineDir(barDataDir, engineVersion);
    const headlessBin = path.join(engineDir, 'spring-headless');

    if (
      !fs.existsSync(dedicatedBin) ||
      !fs.existsSync(headlessBin) ||
      gameType === 'byar:test'
    ) {
      if (longRun) throw new Error('MOBA sync test requires BAR assets and a dedicated and headless engine');
      // Skip gracefully when running in a minimal CI environment without Recoil/BAR assets
      return;
    }

    const sandbox = path.join(repoRoot, '.test-sandbox', 'moba');
    fs.mkdirSync(sandbox, { recursive: true });
    const tmpBase = fs.mkdtempSync(path.join(sandbox, 'bar-moba-live-e2e-'));
    cleanups.push(() => {
      fs.rmSync(tmpBase, { recursive: true, force: true });
    });

    const mutatorSvc = new MutatorService({
      mutatorsDirs: [path.join(repoRoot, 'mutators')],
      cacheDir: path.join(tmpBase, 'mutator-cache'),
    });

    const hostPort = await pickFreeUdpPort();
    const rm = new RoomManager();
    const created = rm.createCustomRoom({
      passcode: 'moba-e2e-pass',
      hostName: 'Moba Tester',
      hostPort,
      gameMode: 'moba',
      engineVersion,
      gameType,
      mapName: MOBA_MAP_NAME,
      modOptions: {
        moba_wave_interval: '30',
        moba_first_wave: '2',
      },
    });
    rm.addAiSlot(created.roomId, created.memberId, {
      allyTeamId: 1,
      aiShortName: 'BARb',
      aiVersion: 'stable',
      aiOptions: { profile: 'hard_aggressive' },
    });
    // Also add an allied zero-worker MOBA Bot (NullAI) on Blue Mid so E2E verifies
    // synced zzz_moba_bot_ai.lua moves the bot out of Fountain down Mid lane!
    rm.addAiSlot(created.roomId, created.memberId, {
      allyTeamId: 0,
      aiShortName: 'NullAI',
      aiKind: 'lua',
      lane: 'mid',
    });

    if (longRun) {
      for (const allyTeamId of [0, 0, 0, 1, 1, 1, 1]) {
        rm.addAiSlot(created.roomId, created.memberId, {
          allyTeamId, aiShortName: 'NullAI', aiKind: 'lua',
        });
      }
    }

    const built = mutatorSvc.buildModeArchiveForGameType(
      MOBA_MODE_PACK_ID,
      gameType,
      created.roomId,
    );

    rm.beginMatchAttempt(created.roomId, hostPort, 'moba-e2e');
    rm.updateMatchStatus(created.roomId, 'WAITING_FOR_CLIENTS');
    const launchPayload = rm.getLaunchPayload(
      created.roomId,
      created.hostToken,
      '127.0.0.1',
    );
    const plan = rm.buildCustomLaunchPlan(created.roomId);
    expect(plan.customScriptInput.mapName).toBe(MOBA_MAP_NAME);
    expect(plan.customScriptInput.modOptions.moba_mode).toBe('1');
    expect(plan.customScriptInput.modOptions.moba_wave_interval).toBe('30');
    expect(plan.customWorkers).toHaveLength(1);
    expect(plan.customHumanPlayerNums).toEqual([0]);

    const runner = new MatchRunner({
      barDataDir,
      assetCacheDir,
      engineDir,
      dedicatedBin,
      headlessBin,
      tempBaseDir: tmpBase,
      startupTimeoutMs: 60_000,
    });
    cleanups.push(async () => {
      await runner.stop();
    });

    const states: MatchStateEvent[] = [];
    runner.on('state', (ev: MatchStateEvent) => {
      states.push(ev);
    });

    await runner.start({
      roomId: created.roomId,
      mode: 'custom',
      engineVersion,
      gameType,
      mapName: MOBA_MAP_NAME,
      hostPort,
      customScriptInput: plan.customScriptInput,
      customWorkers: plan.customWorkers,
      customHumanPlayerNums: plan.customHumanPlayerNums,
      customMutatorArchives: [
        {
          fileName: built.spec.fileName,
          archivePath: built.archivePath,
          gameType: built.spec.gameType,
        },
      ],
    });

    expect(runner.getStatus()).toBe('WAITING_FOR_CLIENTS');

    // Prepare isolated stock spring-headless client simulating the human player
    const humanDir = path.join(tmpBase, 'human-client');
    fs.mkdirSync(path.join(humanDir, 'games'), { recursive: true });
    for (const dirName of ['maps', 'packages', 'pool', 'rapid']) {
      const src = path.join(barDataDir, dirName);
      if (fs.existsSync(src)) {
        fs.symlinkSync(src, path.join(humanDir, dirName), 'dir');
      }
      const cacheSrc = path.join(assetCacheDir, dirName);
      if (
        path.resolve(cacheSrc) !== path.resolve(src) &&
        fs.existsSync(cacheSrc)
      ) {
        const dst = path.join(humanDir, dirName);
        if (fs.existsSync(dst) && fs.lstatSync(dst).isSymbolicLink()) {
          fs.unlinkSync(dst);
          fs.mkdirSync(dst, { recursive: true });
          for (const entry of fs.readdirSync(src)) {
            fs.symlinkSync(path.join(src, entry), path.join(dst, entry));
          }
        } else if (!fs.existsSync(dst)) {
          fs.mkdirSync(dst, { recursive: true });
        }
        for (const entry of fs.readdirSync(cacheSrc)) {
          const target = path.join(dst, entry);
          if (!fs.existsSync(target)) {
            fs.symlinkSync(path.join(cacheSrc, entry), target);
          }
        }
      }
    }
    fs.copyFileSync(
      built.archivePath,
      path.join(humanDir, 'games', built.spec.fileName),
    );
    for (const name of [
      'AI',
      'base',
      'fonts',
      'luaui.lua',
      'cmdcolors.txt',
      'ctrlpanel.txt',
    ]) {
      const src = path.join(engineDir, name);
      if (fs.existsSync(src)) {
        const stat = fs.statSync(src);
        fs.symlinkSync(
          src,
          path.join(humanDir, name),
          stat.isDirectory() ? 'dir' : 'file',
        );
      }
    }
    const barCacheDir = path.join(barDataDir, 'cache');
    if (fs.existsSync(barCacheDir)) {
      const humanCacheDir = path.join(humanDir, 'cache');
      fs.mkdirSync(humanCacheDir, { recursive: true });
      for (const entry of fs.readdirSync(barCacheDir)) {
        if (/^ArchiveCache.*\.lua$/i.test(entry)) {
          fs.copyFileSync(
            path.join(barCacheDir, entry),
            path.join(humanCacheDir, entry),
          );
        }
      }
    }

    // Read-only probe widget to verify live frame count, MOBA structures, and loaded widgets.
    const probeDir = path.join(humanDir, 'LuaUI', 'Widgets');
    fs.mkdirSync(probeDir, { recursive: true });
    // Drop a rogue third-party local user widget to verify MOBA Clean Mode strips random plugins
    fs.writeFileSync(
      path.join(probeDir, 'rogue_user_plugin.lua'),
      [
        'function widget:GetInfo()',
        '  return {',
        '    name = "Rogue Clutter Plugin",',
        '    desc = "Simulates a random user-installed widget that should be disabled in MOBA mode",',
        '    author = "Test",',
        '    date = "2026",',
        '    license = "MIT",',
        '    layer = 0,',
        '    enabled = true,',
        '  }',
        'end',
      ].join('\n'),
      'utf8',
    );

    fs.writeFileSync(
      path.join(probeDir, 'zzz_moba_e2e_probe.lua'),
      [
        'function widget:GetInfo()',
        '  return {',
        '    name = "MOBA E2E Probe",',
        '    desc = "Read-only frame and unit count probe",',
        '    author = "Within Reason",',
        '    date = "2026-12-19",',
        '    license = "MIT",',
        '    layer = 9999,',
        '    enabled = true,',
        '  }',
        'end',
        'local reportedFrames = {}',
        'function widget:Initialize()',
        '  local checkLua = {',
        '    "luaui/widgets/gui_advplayerslist_unittotals.lua",',
        '    "luaui/widgets/gfx_moba_fountain.lua",',
        '    "luaui/widgets/gui_moba_clean_mode.lua",',
        '    "luaui/widgets/gui_moba_actionbar.lua",',
        '    "luaui/widgets/gui_moba_shop.lua",',
        '    "luaui/widgets/snd_moba_audio.lua",',
        '    "luaui/widgets/gui_chat.lua",',
        '    "luarules/gadgets/zzz_moba_leveling.lua",',
        '    "luarules/gadgets/zzz_moba_champions.lua",',
        '    "luarules/gadgets/zzz_moba_shop.lua",',
        '    "luarules/gadgets/zzz_moba_bot_ai.lua",',
        '    "luarules/gadgets/zzz_moba_silence_bar_audio.lua",',
        '    "luarules/configs/moba_rift_layout.lua",',
        '    "luarules/configs/moba_champions_and_items.lua",',
        '  }',
        `  local allUnits = { ${EXPECTED_MOBA_UNITS.map((id) => JSON.stringify(id)).join(', ')} }`,
        '  for _, u in ipairs(allUnits) do',
        '    local ud = UnitDefNames and UnitDefNames[u]',
        '    if not ud then',
        '      Spring.Echo("[MOBA_E2E_PROBE] [Error] Missing UnitDef: " .. u)',
        '    elseif not ud.power or ud.power < 1 then',
        '      Spring.Echo("[MOBA_E2E_PROBE] [Error] UnitDef low power: " .. u .. "=" .. tostring(ud.power))',
        '    end',
        '    local s3oPath = "objects3d/" .. u .. ".s3o"',
        '    if not VFS.FileExists(s3oPath) then',
        '      Spring.Echo("[MOBA_E2E_PROBE] [Error] Could not load model: " .. s3oPath)',
        '    end',
        '    checkLua[#checkLua+1] = "scripts/" .. u .. ".lua"',
        '  end',
        '  local compiledCount = 0',
        '  for _, rel in ipairs(checkLua) do',
        '    local src = VFS.LoadFile(rel)',
        '    if not src then',
        '      Spring.Echo("[MOBA_E2E_PROBE] [Error] Failed to load: " .. rel)',
        '    else',
        '      local fn, err = loadstring(src, rel)',
        '      if not fn then',
        '        Spring.Echo("[MOBA_E2E_PROBE] [Error] syntax error in " .. rel .. ": " .. tostring(err))',
        '      else',
        '        compiledCount = compiledCount + 1',
        '      end',
        '    end',
        '  end',
        '  local armcom = UnitDefNames and UnitDefNames["armcom"]',
        '  local comBuildDist = (armcom and armcom.buildDistance) or 0',
        '  if comBuildDist < 380 then',
        '    Spring.Echo("[MOBA_E2E_PROBE] [Error] armcom buildDistance too low: " .. tostring(comBuildDist))',
        '  end',
        '  local dgunOk = 0',
        '  if armcom and armcom.weapons and WeaponDefs then',
        '    for _, w in ipairs(armcom.weapons) do',
        '      local wd = w and w.weaponDef and WeaponDefs[w.weaponDef]',
        '      if wd and (wd.manualFire or tostring(wd.name or ""):lower():find("disintegrator")) then',
        '        local dmg = (wd.damages and wd.damages[0]) or 99999',
        '        local rel = tonumber(wd.reload) or 0',
        '        local noExp = wd.noExplode and true or false',
        '        if dmg < 1000 and rel >= 20 and not noExp then',
        '          dgunOk = 1',
        '        else',
        '          Spring.Echo(string.format("[MOBA_E2E_PROBE] [Error] armcom dgun not rebalanced: dmg=%s rel=%s noExplode=%s", tostring(dmg), tostring(rel), tostring(noExp)))',
        '        end',
        '      end',
        '    end',
        '  end',
        '  local audioOk = 0',
        '  local audioChecks = { "sounds/moba/vo_welcome.ogg", "sounds/moba/vo_first_blood.ogg", "sounds/moba/sfx_level_up.ogg", "sounds/moba/sfx_recall_start.ogg", "sounds/moba/sfx_dgun_fire.ogg" }',
        '  for _, ap in ipairs(audioChecks) do',
        '    if VFS.FileExists(ap) then audioOk = audioOk + 1 else Spring.Echo("[MOBA_E2E_PROBE] [Error] Missing audio: " .. ap) end',
        '  end',
        '  Spring.Echo(string.format("[MOBA_E2E_PROBE] vfs_checks_ok=%d/%d unitdefs=%d com_build_dist=%d dgun_rebalanced=%d audio_ok=%d/%d", compiledCount, #checkLua, #allUnits, math.floor(comBuildDist), dgunOk, audioOk, #audioChecks))',
        'end',
        'function widget:GameFrame(f)',
        ...(longRun ? [
          '  if f % 1000 == 0 then Spring.Echo("[MOBA_SYNC] frame=" .. f) end',
        ] : []),
        '  if f == 20 then',
        '    Spring.SendLuaRulesMsg("moba_pick_class:marksman")',
        '  elseif f == 40 then',
        '    Spring.SendLuaRulesMsg("moba_cast_q")',
        '  elseif f == 55 then',
        '    Spring.SendLuaRulesMsg("moba_cast_recall")',
        '  end',
        '  if f == 120 then',
        '    local inFtn = tonumber(Spring.GetTeamRulesParam(0, "moba_in_fountain") or -1)',
        '    local cdQ = tonumber(Spring.GetTeamRulesParam(0, "moba_cd_q_frame") or 0)',
        '    local recEnd = tonumber(Spring.GetTeamRulesParam(0, "moba_recall_end_frame") or 0)',
        '    local cls = tostring(Spring.GetTeamRulesParam(0, "moba_class") or "")',
        '    local comDef = "none"',
        '    for _, uid in ipairs(Spring.GetTeamUnits(0) or {}) do',
        '      local udid = Spring.GetUnitDefID(uid)',
        '      local ud = udid and UnitDefs[udid]',
        '      if ud and ud.customParams and ud.customParams.iscommander then comDef = ud.name; break end',
        '    end',
        '    Spring.Echo(string.format("[MOBA_E2E_PROBE] mechanics f=120 class=%s com_def=%s in_fountain=%d cd_q_ok=%d recall_active=%d", cls, comDef, inFtn, (cdQ > 120) and 1 or 0, (recEnd > 120) and 1 or 0))',
        '    local rogueActive = 0',
        '    local noisyStock = 0',
        '    local blockedCheck = { ["Top Bar"] = true, ["Notifications"] = true, ["Command Sounds"] = true, ["AdvPlayersList Music Player New"] = true, ["Ecostats"] = true }',
        '    if widgetHandler and type(widgetHandler.widgets) == "table" then',
        '      for _, w in ipairs(widgetHandler.widgets) do',
        '        local nm = w and w.whInfo and w.whInfo.name',
        '        if nm == "Rogue Clutter Plugin" then rogueActive = 1 end',
        '        if nm and blockedCheck[nm] then noisyStock = noisyStock + 1 end',
        '      end',
        '    end',
        '    local vm = Spring.GetConfigInt("snd_volmusic", -1)',
        '    local vr = Spring.GetConfigInt("snd_volunitreply", -1)',
        '    local vb = Spring.GetConfigInt("snd_volbattle", -1)',
        '    local vu = Spring.GetConfigInt("snd_volui", -1)',
        '    Spring.Echo(string.format("[MOBA_E2E_PROBE] sandbox rogue_active=%d noisy_stock=%d vol_music=%d vol_reply=%d vol_battle=%d vol_ui=%d", rogueActive, noisyStock, vm, vr, vb, vu))',
        '  end',
        '  if (f == 1 or f == 30 or f == 90 or f == 150 or f == 210) and not reportedFrames[f] then',
        '    reportedFrames[f] = true',
        '    local counts = {}',
        '    local others = {}',
        '    local botMoveDist = 0',
        '    local allUnits = Spring.GetAllUnits() or {}',
        '    for _, uid in ipairs(allUnits) do',
        '      local udid = Spring.GetUnitDefID(uid)',
        '      local ud = udid and UnitDefs[udid]',
        '      local team = Spring.GetUnitTeam(uid)',
        '      if team == 2 and ud and ud.customParams and ud.customParams.iscommander then',
        '        local bx, _, bz = Spring.GetUnitPosition(uid)',
        '        if bx and bz then',
        '          local dx = bx - (0.044 * 8192)',
        '          local dz = bz - (0.956 * 8192)',
        '          botMoveDist = math.floor(math.sqrt(dx * dx + dz * dz))',
        '        end',
        '      end',
        '      if ud and ud.name and ud.name:find("^zzz_moba_") then',
        '        counts[ud.name] = (counts[ud.name] or 0) + 1',
        '      else',
        '        local label = (ud and ud.name or "?") .. "@t" .. tostring(team)',
        '        others[#others+1] = label',
        '      end',
        '    end',
        '    local parts = {}',
        '    for k, v in pairs(counts) do parts[#parts+1] = k .. "=" .. v end',
        '    table.sort(parts)',
        '    table.sort(others)',
        '    Spring.Echo(string.format("[MOBA_E2E_PROBE] frame=%d totalUnits=%d botDistFromFtn=%d moba=%s other=%s", f, #allUnits, botMoveDist, table.concat(parts, ","), table.concat(others, ",")))',
        '  end',
        'end',
        '',
      ].join('\n'),
      'utf8',
    );

    fs.writeFileSync(
      path.join(humanDir, 'springsettings.cfg'),
      'LogFlush = 1\nVSync = 0\nRecordDemo = 0\nLuaUI = 1\nInitialNetworkTimeout = 120\nNetworkTimeout = 120\n',
      'utf8',
    );
    const humanScript = path.join(humanDir, 'script.txt');
    fs.writeFileSync(
      humanScript,
      [
        '[GAME]',
        '{',
        `  HostIP=${launchPayload.hostIp};`,
        `  HostPort=${launchPayload.hostPort};`,
        '  IsHost=0;',
        `  MyPlayerName=${launchPayload.myPlayerName};`,
        `  MyPasswd=${launchPayload.myPasswd};`,
        '}',
        '',
      ].join('\n'),
      'utf8',
    );

    const humanLogs: string[] = [];
    const humanProc: ChildProcess = spawn(
      headlessBin,
      ['--isolation-dir', humanDir, '--write-dir', humanDir, '--nocolor', humanScript],
      { cwd: humanDir, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const collectHumanLog = (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').split(/\r?\n/)) {
        const t = line.trim();
        if (t) {
          humanLogs.push(t);
          if (longRun && t.includes('[MOBA_SYNC]')) console.log(t);
        }
      }
    };
    humanProc.stdout?.on('data', collectHumanLog);
    humanProc.stderr?.on('data', collectHumanLog);
    cleanups.push(() => {
      if (humanProc.exitCode === null && humanProc.signalCode === null) {
        humanProc.kill('SIGKILL');
      }
    });

    // Dump full logs helper so failures/timeouts always preserve infolog.txt
    const dumpDiagLogs = () => {
      const workDir = runner.getWorkDir();
      const diagDir = fs.mkdtempSync(path.join(sandbox, 'moba-e2e-logs-'));
      fs.writeFileSync(
        path.join(diagDir, 'server_infolog.txt'),
        workDir ? readOptionalFile(path.join(workDir, 'server', 'infolog.txt')) : '',
      );
      fs.writeFileSync(
        path.join(diagDir, 'worker_infolog.txt'),
        workDir ? readOptionalFile(path.join(workDir, 'worker-0', 'infolog.txt')) : '',
      );
      fs.writeFileSync(
        path.join(diagDir, 'human_infolog.txt'),
        readOptionalFile(path.join(humanDir, 'infolog.txt')),
      );
      fs.writeFileSync(
        path.join(diagDir, 'server_stdout.txt'),
        runner.getRecentLogs().join('\n'),
      );
      fs.writeFileSync(path.join(diagDir, 'human_stdout.txt'), humanLogs.join('\n'));
    };

    // With MOBA StartPosType=0, the match must auto-start cleanly once human + AI
    // worker finish loading — WITHOUT calling runner.forceStart() or waiting 120s!
    await new Promise<void>((resolve, reject) => {
      const deadline = setTimeout(() => {
        dumpDiagLogs();
        reject(
          new Error(
            `Timed out waiting for MOBA auto-start LIVE (StartPosType=0). Status=${runner.getStatus()} Workers=${runner.getWorkerCount()} PlayerStates=${JSON.stringify(runner.getTelemetry().playerStates)} Connected=${JSON.stringify(runner.getTelemetry().connectedPlayerNums)} ServerLogs=${JSON.stringify(runner.getTelemetry().recentLogs.slice(-25))} HumanExit=${String(humanProc.exitCode)} HumanTail=${JSON.stringify(humanLogs.slice(-25))}`,
          ),
        );
      }, 45_000);
      const check = () => {
        if (runner.getStatus() === 'LIVE') {
          clearTimeout(deadline);
          resolve();
        } else if (runner.getStatus() === 'ERROR') {
          dumpDiagLogs();
          clearTimeout(deadline);
          reject(
            new Error(
              `MOBA match errored: ${runner.getTelemetry().recentLogs.slice(-20).join(' | ')}`,
            ),
          );
        } else {
          setTimeout(check, 100);
        }
      };
      check();
    });

    // Both archived desyncs began between frames 15,600 and 16,400.
    const goal = longRun ? /\[MOBA_SYNC\] frame=18000\b/ : /\[MOBA_E2E_PROBE\] frame=210\b/;
    await new Promise<void>((resolve, reject) => {
      let accelerated = false;
      let poll: NodeJS.Timeout;
      const deadline = setTimeout(() => {
        clearTimeout(poll);
        dumpDiagLogs();
        reject(new Error(`MOBA probe did not reach ${longRun ? 18000 : 210} frames`));
      }, longRun ? 720_000 : 30_000);
      const check = () => {
        const combined =
          humanLogs.join('\n') +
          '\n' +
          readOptionalFile(path.join(humanDir, 'infolog.txt'));
        if (longRun && !accelerated && /\[MOBA_E2E_PROBE\] frame=210\b/.test(combined)) {
          // Only the autohost can change speed on a dedicated server.
          runner['autohostUdp']?.sendCommand('/setmaxspeed 20');
          runner['autohostUdp']?.sendCommand('/setminspeed 20');
          accelerated = true;
        }
        if (goal.test(combined)) {
          clearTimeout(deadline);
          resolve();
          return;
        }
        if (humanProc.exitCode !== null) {
          clearTimeout(deadline);
          reject(
            new Error(
              `Human spring-headless exited early (code=${humanProc.exitCode}). Tail=${JSON.stringify(humanLogs.slice(-25))}`,
            ),
          );
          return;
        }
        poll = setTimeout(check, 200);
      };
      check();
    });

    const workDir = runner.getWorkDir()!;
    const serverInfolog = readOptionalFile(
      path.join(workDir, 'server', 'infolog.txt'),
    );
    const workerInfolog = readOptionalFile(
      path.join(workDir, 'worker-0', 'infolog.txt'),
    );
    const humanInfolog = readOptionalFile(path.join(humanDir, 'infolog.txt'));
    const allServerLogs = runner.getRecentLogs().join('\n');
    const allHumanLogs = humanLogs.join('\n');

    const mismatches = [allServerLogs, allHumanLogs, serverInfolog, workerInfolog, humanInfolog]
      .flatMap((log) => log.match(/Desync detected|Sync error for [^\n]*? in frame \d+/gi) ?? []);
    if (mismatches.length) dumpDiagLogs();
    expect(mismatches).toEqual([]);
    const mobaErrorsServer = collectMobaErrorLines(
      `${allServerLogs}\n${serverInfolog}`,
    );
    const mobaErrorsWorker = collectMobaErrorLines(workerInfolog);
    const mobaErrorsHuman = collectMobaErrorLines(
      `${allHumanLogs}\n${humanInfolog}`,
    );

    const probeLines = `${allHumanLogs}\n${humanInfolog}`
      .split(/\r?\n/)
      .filter(
        (l) =>
          l.includes('[MOBA_E2E_PROBE]') ||
          l.includes('[MOBA Core]') ||
          l.includes('[MOBA Waves]') ||
          l.includes('[MOBA Jungle]') ||
          l.includes('[MOBA Respawn]') ||
          l.includes('Register') && l.includes('zzz_moba'),
      );

    // Log a concise summary for diagnostic visibility
    console.log(
      '[MOBA E2E] probe/MOBA lines:\n' +
        [...new Set(probeLines)].slice(0, 60).join('\n'),
    );
    // Also surface any non-fatal MOBA warnings/errors from infolog
    const extraWarnLines = `${allServerLogs}\n${serverInfolog}\n${workerInfolog}\n${allHumanLogs}\n${humanInfolog}`
      .split(/\r?\n/)
      .filter(
        (l) =>
          !l.includes('IsPathOnSpinningDisk') &&
          !l.includes('AS::ScanArchive') &&
          /warning|error/i.test(l) &&
          /moba|zzz_moba|advplayerslist|registered_callins|AllowWeaponTarget/i.test(l),
      )
      .slice(0, 40);
    if (extraWarnLines.length > 0) {
      console.log('[MOBA E2E] warning/error lines:\n' + [...new Set(extraWarnLines)].join('\n'));
    }
    if (
      mobaErrorsServer.length > 0 ||
      mobaErrorsWorker.length > 0 ||
      mobaErrorsHuman.length > 0
    ) {
      console.log(
        '[MOBA E2E] errors found:',
        JSON.stringify(
          {
            server: mobaErrorsServer,
            worker: mobaErrorsWorker,
            human: mobaErrorsHuman,
          },
          null,
          2,
        ),
      );
    }

    // Write full logs to scratch only if errors occur so we can debug thoroughly
    if (
      mobaErrorsServer.length > 0 ||
      mobaErrorsWorker.length > 0 ||
      mobaErrorsHuman.length > 0 ||
      !/\[MOBA_E2E_PROBE\] frame=(150|180)\b/.test(
        `${allHumanLogs}\n${humanInfolog}`,
      )
    ) {
      dumpDiagLogs();
    }

    expect(runner.getStatus()).toBe('LIVE');
    expect(runner.getWorkerCount()).toBe(1);
    expect(runner.getTelemetry().connectedPlayerNums).toContain(0);
    expect(
      humanLogs.some((l) => l.includes('being removed from team')),
    ).toBe(false);
    expect(
      /\[MOBA_E2E_PROBE\] frame=210\b/.test(
        `${allHumanLogs}\n${humanInfolog}`,
      ),
      'Expected simulation to reach frame >= 210',
    ).toBe(true);
    expect(
      /\[MOBA_E2E_PROBE\] frame=150\b.*zzz_moba_minion_melee=/.test(
        `${allHumanLogs}\n${humanInfolog}`,
      ),
      'Expected lane minion wave to have spawned by frame 150',
    ).toBe(true);
    expect(
      /\[MOBA_E2E_PROBE\] vfs_checks_ok=49\/49 unitdefs=35 com_build_dist=380 dgun_rebalanced=1 audio_ok=5\/5\b/.test(
        `${allHumanLogs}\n${humanInfolog}`,
      ),
      'Expected all 35 base UnitDefs/S3O/LUS scripts (incl. 7 class Champions) + layout/champions/shop/bot_ai/audio/clean_mode/widgets + armcom buildDistance>=380 + rebalanced D-Gun + audio files to validate cleanly from VFS',
    ).toBe(true);
    const sandboxMatch = `${allHumanLogs}\n${humanInfolog}`.match(
      /\[MOBA_E2E_PROBE\] sandbox rogue_active=(\d+) noisy_stock=(\d+) vol_music=(\d+) vol_reply=(\d+) vol_battle=(\d+) vol_ui=(\d+)/,
    );
    expect(sandboxMatch, 'Expected MOBA sandbox & audio telemetry line').not.toBeNull();
    expect(Number(sandboxMatch![1]), 'Rogue local user plugin must be stripped').toBe(0);
    expect(Number(sandboxMatch![2]), 'Noisy stock BAR UI/audio widgets must be stripped').toBe(0);
    expect(Number(sandboxMatch![3]), 'BAR music volume must be muted (0)').toBe(0);
    expect(Number(sandboxMatch![4]), 'BAR unit reply volume must be muted (0)').toBe(0);
    expect(Number(sandboxMatch![5]), 'BAR battle volume must be heavily attenuated (<= 15)').toBeLessThanOrEqual(15);
    expect(Number(sandboxMatch![6]), 'UI channel (MOBA announcer & SFX) must stay audible').toBeGreaterThanOrEqual(50);
    expect(
      /\[MOBA_E2E_PROBE\] mechanics f=120 class=marksman com_def=zzz_moba_com_marksman in_fountain=1 cd_q_ok=1 recall_active=1\b/.test(
        `${allHumanLogs}\n${humanInfolog}`,
      ),
      'Expected live engine verification of Class pick -> morph to zzz_moba_com_marksman, Fountain shop detection (in_fountain=1), Q cast cooldown (cd_q_ok=1), and Recall staying active 65 frames later (recall_active=1)',
    ).toBe(true);
    const botDistMatch = `${allHumanLogs}\n${humanInfolog}`.match(
      /\[MOBA_E2E_PROBE\] frame=210\b[^\n]*botDistFromFtn=(\d+)/,
    );
    expect(
      Number(botDistMatch?.[1] ?? 0),
      'Expected synced MOBA Bot AI to leave Fountain and march down Mid lane (> 350 elmos from Fountain by frame 210)',
    ).toBeGreaterThan(350);
    expect(mobaErrorsServer, 'Server MOBA Lua errors').toEqual([]);
    expect(mobaErrorsWorker, 'Worker MOBA Lua errors').toEqual([]);
    expect(mobaErrorsHuman, 'Human client MOBA Lua errors').toEqual([]);

    await runner.stop();
    expect(runner.getStatus()).toBe('STOPPED');
  }, process.env.WR_MOBA_SYNC_TEST === '1' ? 810_000 : 120_000);
});
