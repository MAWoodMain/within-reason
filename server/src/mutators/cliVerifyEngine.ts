import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { BarMutatorUnitSummary } from '@within-reason/shared';

import { ModOptionsCatalogService } from '../catalog/modOptionsParser.js';
import {
  findRepoRoot,
  resolveDefaultBarDataDir,
  resolveEngineDir,
} from '../orchestrator/matchRunner.js';
import { MutatorService } from './mutatorService.js';
import { inspectUnitDefLua } from './unitValidator.js';
import { buildDeterministicZip } from './zipBuilder.js';

function resolveAssetCacheDir(): string {
  return (
    process.env.WITHIN_REASON_CACHE_DIR?.trim() ||
    process.env.BAR_RESUME_CACHE_DIR?.trim() ||
    path.join(os.homedir(), '.within-reason', 'data')
  );
}

function findInstalledMapName(barDataDir: string, assetCacheDir: string): string | null {
  const preferredMaps: Array<{ fileHint: RegExp; springName: string }> = [
    { fileHint: /^all_that_glitters_v2\.2\.sd[7z]$/i, springName: 'All That Glitters v2.2' },
    { fileHint: /^supreme_isthmus_v2\.1\.sd[7z]$/i, springName: 'Supreme Isthmus v2.1' },
    { fileHint: /^red_comet_remake_1\.8\.sd[7z]$/i, springName: 'Red Comet Remake 1.8' },
    { fileHint: /^rifted_v2\.sd[7z]$/i, springName: 'Rifted_V2' },
  ];

  const mapDirs = [
    path.join(barDataDir, 'maps'),
    path.join(assetCacheDir, 'maps'),
  ].filter((d) => fs.existsSync(d));

  const files: string[] = [];
  for (const dir of mapDirs) {
    try {
      for (const entry of fs.readdirSync(dir)) {
        if (/\.(sd7|sdz)$/i.test(entry)) {
          files.push(entry);
        }
      }
    } catch {
      // ignore unreadable dir
    }
  }

  for (const pref of preferredMaps) {
    if (files.some((f) => pref.fileHint.test(f))) {
      return pref.springName;
    }
  }

  // Try reading maps/cache or fallback to first filename normalized
  if (files.length > 0) {
    const first = files.sort()[0];
    return first.replace(/\.(sd7|sdz)$/i, '').replace(/_/g, ' ');
  }
  return null;
}

function getExpectedDefaultBuilders(unit: BarMutatorUnitSummary): string[] {
  if (!unit.builders || Object.keys(unit.builders).length === 0) {
    return [];
  }
  const activeGroups = new Set<string>();
  let hasBuilderOpt = false;

  for (const opt of unit.options ?? []) {
    if (opt.type === 'bool' && opt.effect?.kind === 'builder_group') {
      hasBuilderOpt = true;
      if (opt.default) {
        activeGroups.add(opt.effect.group);
      }
    } else if (
      opt.type === 'list' &&
      opt.items.some((it) => it.builderGroups !== undefined)
    ) {
      hasBuilderOpt = true;
      const defItem = opt.items.find((it) => it.key === opt.default);
      for (const g of defItem?.builderGroups ?? []) {
        activeGroups.add(g);
      }
    }
  }

  if (!hasBuilderOpt) {
    for (const grp of Object.keys(unit.builders)) {
      activeGroups.add(grp);
    }
  }

  const builders: string[] = [];
  const seen = new Set<string>();
  for (const grp of [...activeGroups].sort()) {
    for (const b of unit.builders[grp] ?? []) {
      if (!seen.has(b)) {
        seen.add(b);
        builders.push(b);
      }
    }
  }
  return builders;
}

interface SmokeVerifyTarget {
  id: string;
  expectedBuilders: string[];
}

function renderSmokeTestGadgetLua(targets: SmokeVerifyTarget[]): string {
  const targetEntries = targets
    .map((t) => {
      const buildersLua = t.expectedBuilders.map((b) => `"${b}"`).join(', ');
      return `    { id = "${t.id}", builders = { ${buildersLua} } },`;
    })
    .join('\n');
  const targetLabel = targets.map((t) => t.id).join(', ');
  return `local gadget = gadget

function gadget:GetInfo()
    return {
        name = "Within Reason Custom Unit Smoke Verifier",
        desc = "Temporary headless smoke verifier for ${targetLabel}",
        author = "Within Reason",
        date = "2026.12.19",
        license = "GNU GPL, v2 or later",
        layer = 100,
        enabled = true,
    }
end

if not gadgetHandler:IsSyncedCode() then
    return
end

local TARGETS = {
${targetEntries}
}
local checked = false
local done = false

function gadget:Initialize()
    for _, t in ipairs(TARGETS) do
        local ud = UnitDefNames[t.id]
        if not ud then
            Spring.Echo("VERIFY_UNITDEF_MISSING " .. t.id)
        else
            Spring.Echo(string.format(
                "VERIFY_UNITDEF_OK %s id=%d health=%s metal=%s",
                t.id,
                ud.id,
                tostring(ud.health),
                tostring(ud.metalCost)
            ))
        end
    end
end

function gadget:GameFrame(frame)
    if frame == 5 and not checked then
        checked = true

        local sx, sy, sz = Spring.GetTeamStartPosition(0)
        local cx = (sx and sx > 0) and sx or (Game.mapSizeX * 0.5)
        local cz = (sz and sz > 0) and sz or (Game.mapSizeZ * 0.5)

        local spawnedBuilders = {}
        local builderCount = 0

        for idx, t in ipairs(TARGETS) do
            local ud = UnitDefNames[t.id]
            if not ud then
                Spring.Echo("VERIFY_FAIL missing_unitdef " .. t.id)
            else
                -- 1. Spawn custom unit/building in a spaced grid near team 0 start pos
                local col = (idx - 1) % 4
                local row = math.floor((idx - 1) / 4)
                local rawX = cx + (col - 1.5) * 160
                local rawZ = cz + (row + 1) * 160
                local spawnX = math.max(128, math.min(Game.mapSizeX - 128, rawX))
                local spawnZ = math.max(128, math.min(Game.mapSizeZ - 128, rawZ))
                local spawnedId = Spring.CreateUnit(
                    t.id,
                    spawnX,
                    Spring.GetGroundHeight(spawnX, spawnZ),
                    spawnZ,
                    0,
                    0
                )
                if spawnedId then
                    Spring.Echo("VERIFY_SPAWN_OK " .. t.id .. " uid=" .. tostring(spawnedId))
                else
                    Spring.Echo("VERIFY_SPAWN_FAIL " .. t.id)
                end

                -- 2. Verify build option on first expected builder (reuse spawned builders)
                if #t.builders == 0 then
                    Spring.Echo("VERIFY_BUILDOPTS_OK " .. t.id .. " none_declared")
                else
                    local firstBuilder = t.builders[1]
                    local bDef = UnitDefNames[firstBuilder]
                    if not bDef then
                        Spring.Echo("VERIFY_BUILDOPTS_FAIL " .. t.id .. " unknown_builder=" .. firstBuilder)
                    else
                        local bUid = spawnedBuilders[firstBuilder]
                        if not bUid then
                            builderCount = builderCount + 1
                            local bX = math.max(128, math.min(Game.mapSizeX - 128, cx + (builderCount - 2) * 112))
                            local bZ = math.max(128, math.min(Game.mapSizeZ - 128, cz - 160))
                            bUid = Spring.CreateUnit(
                                firstBuilder,
                                bX,
                                Spring.GetGroundHeight(bX, bZ),
                                bZ,
                                0,
                                0
                            )
                            spawnedBuilders[firstBuilder] = bUid or false
                        end
                        if not bUid then
                            Spring.Echo("VERIFY_BUILDOPTS_FAIL " .. t.id .. " spawn_builder=" .. firstBuilder)
                        else
                            local cmdDesc = Spring.FindUnitCmdDesc(bUid, -ud.id)
                            if cmdDesc then
                                Spring.Echo("VERIFY_BUILDOPTS_OK " .. t.id .. " builder=" .. firstBuilder .. " cmd=" .. tostring(cmdDesc))
                            else
                                Spring.Echo("VERIFY_BUILDOPTS_FAIL " .. t.id .. " missing_cmd_on=" .. firstBuilder)
                            end
                        end
                    end
                end
            end
        end
    end

    if frame >= 30 and not done then
        done = true
        Spring.Echo("VERIFY_ALL_DONE")
        if Spring.Quit then
            Spring.Quit()
        end
    end
end
`;
}

export async function runVerifyUnitEngineCli(argv: string[]): Promise<number> {
  const unitIds: string[] = [];
  const seenIds = new Set<string>();
  let requireEngine = false;
  let customMapName: string | undefined;
  let keepSandbox = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: npm run verify:unit -- <unit_id> [<unit_id> ...] [--map "<Spring Map Name>"] [--require-engine] [--keep-sandbox]',
          '',
          'Runs a fast, isolated headless Recoil smoke test in .test-sandbox/ for one or more standalone custom units:',
          '  1. Runs manifest/asset/collision static validation first',
          '  2. Builds the exact server-composed .sdz containing all listed <unit_id>s together',
          '  3. Boots stock spring-headless with --isolation-dir inside .test-sandbox/ (BAR install stays read-only)',
          '  4. Verifies UnitDefNames[<unit_id>], barcu_<id>_health_mult scaling, GG.DynamicBuildOptions registration, unit spawning, and zero Lua/model errors',
        ].join('\n'),
      );
      return 0;
    }
    if (arg === '--require-engine') {
      requireEngine = true;
      continue;
    }
    if (arg === '--keep-sandbox') {
      keepSandbox = true;
      continue;
    }
    if (arg === '--map') {
      customMapName = argv[i + 1];
      i += 1;
      continue;
    }
    if (arg && !arg.startsWith('-')) {
      const trimmed = arg.trim();
      if (trimmed && !seenIds.has(trimmed)) {
        seenIds.add(trimmed);
        unitIds.push(trimmed);
      }
    }
  }

  if (unitIds.length === 0) {
    console.error(
      'Error: Please provide at least one custom unit ID (e.g. `npm run verify:unit -- zzz_test_prism_tank`).',
    );
    return 1;
  }

  const targetSummaryLabel =
    unitIds.length === 1 ? `"${unitIds[0]}"` : `${unitIds.length} units (${unitIds.join(', ')})`;

  const repoRoot = findRepoRoot();
  const repoMutatorsDir = path.join(repoRoot, 'mutators');
  const barDataDir = resolveDefaultBarDataDir();
  const assetCacheDir = resolveAssetCacheDir();

  // 1. Static validation first
  const tmpValCache = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-verify-val-'));
  const unitSummaries: BarMutatorUnitSummary[] = [];
  try {
    const svc = new MutatorService({
      mutatorsDirs: [repoMutatorsDir],
      cacheDir: tmpValCache,
      quietDiagnostics: true,
    });
    const val = svc.validateAll(unitIds);
    if (!val.ok) {
      console.error(`Static validation failed for ${targetSummaryLabel}:`);
      for (const d of val.diagnostics) {
        console.error(`  ${d.severity.toUpperCase()} [${d.code}] ${d.sourcePath}: ${d.message}`);
      }
      return 1;
    }
    const byId = new Map(svc.listUnits().map((u) => [u.id, u]));
    for (const id of unitIds) {
      const summary = byId.get(id);
      if (!summary) {
        console.error(`Custom unit "${id}" not found in catalog.`);
        return 1;
      }
      unitSummaries.push(summary);
    }
  } finally {
    fs.rmSync(tmpValCache, { recursive: true, force: true });
  }

  // 2. Check local BAR + spring-headless availability
  const modCatalog = new ModOptionsCatalogService({
    barDataDir,
    assetCacheDir,
  });
  const { engineVersion, gameType } = modCatalog.resolveDefaultGameAndEngine();
  const engineDir = resolveEngineDir(barDataDir, engineVersion);
  const headlessBin = path.join(engineDir, 'spring-headless');

  if (
    !fs.existsSync(barDataDir) ||
    !fs.existsSync(headlessBin) ||
    !gameType ||
    gameType === 'byar:test'
  ) {
    const msg =
      `Local BAR installation or spring-headless not found (barDataDir="${barDataDir}", headless="${headlessBin}", gameType="${gameType}"). ` +
      'Static validation passed; install BAR locally to run the live headless Recoil engine smoke test.';
    if (requireEngine) {
      console.error(`ERROR: ${msg}`);
      return 1;
    }
    console.log(`SKIP: ${msg}`);
    return 0;
  }

  const mapName = customMapName ?? findInstalledMapName(barDataDir, assetCacheDir);
  if (!mapName) {
    const msg = 'No installed BAR map (.sd7/.sdz) found in local BAR maps/ directory.';
    if (requireEngine) {
      console.error(`ERROR: ${msg}`);
      return 1;
    }
    console.log(`SKIP: ${msg}`);
    return 0;
  }

  // 3. Build isolated .test-sandbox workspace
  const sandboxRoot = path.join(repoRoot, '.test-sandbox');
  fs.mkdirSync(sandboxRoot, { recursive: true });
  const runSlug =
    unitIds.length === 1 ? unitIds[0] : `${unitIds[0]}_plus_${unitIds.length - 1}`;
  const runDir = path.join(sandboxRoot, `verify-unit-${runSlug}-${Date.now()}`);
  fs.mkdirSync(path.join(runDir, 'games'), { recursive: true });

  try {
    const mutatorSvc = new MutatorService({
      mutatorsDirs: [repoMutatorsDir],
      cacheDir: path.join(runDir, 'mutator-cache'),
      quietDiagnostics: true,
    });
    const built = mutatorSvc.buildComposedUnitsForGameType(
      unitIds,
      gameType,
      'verify-unit',
    );

    // Symlink read-only BAR assets into isolated runDir
    for (const dirName of ['maps', 'packages', 'pool', 'rapid']) {
      const src = path.join(barDataDir, dirName);
      if (fs.existsSync(src)) {
        fs.symlinkSync(src, path.join(runDir, dirName), 'dir');
      }
      const cacheSrc = path.join(assetCacheDir, dirName);
      if (
        path.resolve(cacheSrc) !== path.resolve(src) &&
        fs.existsSync(cacheSrc)
      ) {
        const dst = path.join(runDir, dirName);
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

    // Mount engine runtime files read-only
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
          path.join(runDir, name),
          stat.isDirectory() ? 'dir' : 'file',
        );
      }
    }

    // Copy archive cache read-only so first scan is fast
    const barCacheDir = path.join(barDataDir, 'cache');
    if (fs.existsSync(barCacheDir)) {
      const runCacheDir = path.join(runDir, 'cache');
      fs.mkdirSync(runCacheDir, { recursive: true });
      for (const entry of fs.readdirSync(barCacheDir)) {
        const src = path.join(barCacheDir, entry);
        if (fs.statSync(src).isFile()) {
          fs.copyFileSync(src, path.join(runCacheDir, entry));
        }
      }
    }

    // Copy the exact server-composed .sdz + tiny smoke-test overlay .sdz
    fs.copyFileSync(
      built.archivePath,
      path.join(runDir, 'games', built.spec.fileName),
    );

    const targets: SmokeVerifyTarget[] = unitSummaries.map((summary) => ({
      id: summary.id,
      expectedBuilders: getExpectedDefaultBuilders(summary),
    }));
    const smokeGameName = `Within Reason Smoke Verify ${runSlug}`;
    const smokeGameVersion = 'smoke-v1';
    const smokeGameType = `${smokeGameName} ${smokeGameVersion}`;
    const smokeModInfo = [
      'return {',
      `    name = "${smokeGameName}",`,
      `    version = "${smokeGameVersion}",`,
      '    shortName = "WRSMK",',
      '    mutator = "SmokeVerify",',
      '    game = "Beyond All Reason",',
      '    shortGame = "BYAR",',
      '    modtype = 1,',
      '    depend = {',
      `        "${built.spec.gameType}",`,
      '    },',
      '}',
      '',
    ].join('\n');

    const smokeZip = buildDeterministicZip([
      { path: 'modinfo.lua', data: Buffer.from(smokeModInfo, 'utf8') },
      {
        path: 'luarules/gadgets/zzz_verify_unit_smoke.lua',
        data: Buffer.from(renderSmokeTestGadgetLua(targets), 'utf8'),
      },
    ]);
    fs.writeFileSync(
      path.join(runDir, 'games', `zzz_smoke_verify_${runSlug}.sdz`),
      smokeZip,
    );

    // Optional health_mult option test for every unit that declares one
    const expectedScaledHealthById = new Map<string, number>();
    const modOptionLines: string[] = [];
    for (const summary of unitSummaries) {
      const hasHealthMult = (summary.options ?? []).some(
        (o) => o.key === 'health_mult' && o.type === 'number',
      );
      if (!hasHealthMult) continue;
      modOptionLines.push(`        barcu_${summary.id}_health_mult=1.5;`);
      const unitDefLuaPath = path.join(
        repoMutatorsDir,
        'units',
        summary.id,
        'units',
        `${summary.id}.lua`,
      );
      const baseHealth = fs.existsSync(unitDefLuaPath)
        ? inspectUnitDefLua(
            summary.id,
            summary.kind,
            fs.readFileSync(unitDefLuaPath, 'utf8'),
          ).health
        : undefined;
      if (baseHealth !== undefined) {
        expectedScaledHealthById.set(
          summary.id,
          Math.max(1, Math.floor(baseHealth * 1.5 + 0.5)),
        );
      }
    }

    const scriptTxt = [
      '[GAME]',
      '{',
      `    GameType=${smokeGameType};`,
      `    Mapname=${mapName};`,
      '    StartPosType=0;',
      '    IsHost=1;',
      '    HostIP=127.0.0.1;',
      '    HostPort=0;',
      '    MyPlayerName=UnitVerifier;',
      '    NoHelperAIs=0;',
      '    [MODOPTIONS]',
      '    {',
      '        startmetal=1000;',
      '        startenergy=1000;',
      ...modOptionLines,
      '    }',
      '    [PLAYER0]',
      '    {',
      '        Name=UnitVerifier;',
      '        Spectator=0;',
      '        Team=0;',
      '    }',
      '    [TEAM0]',
      '    {',
      '        TeamLeader=0;',
      '        AllyTeam=0;',
      '        Side=Armada;',
      '        RGBColor=0.2 0.6 1.0;',
      '    }',
      '    [TEAM1]',
      '    {',
      '        TeamLeader=0;',
      '        AllyTeam=1;',
      '        Side=Cortex;',
      '        RGBColor=1.0 0.2 0.2;',
      '    }',
      '    [AI0]',
      '    {',
      '        Name=NullBot;',
      '        ShortName=NullAI;',
      '        Team=1;',
      '        Host=0;',
      '    }',
      '    [ALLYTEAM0]',
      '    {',
      '        NumAllies=0;',
      '        StartRectLeft=0.05;',
      '        StartRectTop=0.05;',
      '        StartRectRight=0.35;',
      '        StartRectBottom=0.95;',
      '    }',
      '    [ALLYTEAM1]',
      '    {',
      '        NumAllies=0;',
      '        StartRectLeft=0.65;',
      '        StartRectTop=0.05;',
      '        StartRectRight=0.95;',
      '        StartRectBottom=0.95;',
      '    }',
      '}',
      '',
    ].join('\n');

    const scriptPath = path.join(runDir, 'verify_script.txt');
    fs.writeFileSync(scriptPath, scriptTxt, 'utf8');
    fs.writeFileSync(
      path.join(runDir, 'springsettings.cfg'),
      'LogFlush = 1\nSound = 0\n',
      'utf8',
    );

    console.log(
      `Running isolated headless Recoil smoke test for ${targetSummaryLabel} on "${mapName}" (${gameType})...`,
    );

    const infologPath = path.join(runDir, 'infolog.txt');
    const child = spawn(
      headlessBin,
      [
        '--isolation-dir',
        runDir,
        '--write-dir',
        runDir,
        '--config',
        path.join(runDir, 'springsettings.cfg'),
        scriptPath,
      ],
      {
        cwd: runDir,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    let combinedStd = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      combinedStd += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      combinedStd += chunk.toString('utf8');
    });

    const timeoutMs = 45_000 + Math.min(30_000, unitIds.length * 2_000);
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearInterval(poll);
        clearTimeout(timer);
        resolve();
      };

      const poll = setInterval(() => {
        const logText = fs.existsSync(infologPath)
          ? fs.readFileSync(infologPath, 'utf8')
          : combinedStd;
        if (logText.includes('VERIFY_ALL_DONE')) {
          child.kill('SIGTERM');
          setTimeout(() => {
            if (child.exitCode === null) child.kill('SIGKILL');
            finish();
          }, 300);
        }
      }, 250);

      const timer = setTimeout(() => {
        child.kill('SIGTERM');
        setTimeout(() => {
          if (child.exitCode === null) child.kill('SIGKILL');
          finish();
        }, 500);
      }, timeoutMs);

      child.once('exit', finish);
    });

    const infolog = fs.existsSync(infologPath)
      ? fs.readFileSync(infologPath, 'utf8')
      : combinedStd;

    const failures: string[] = [];
    for (const id of unitIds) {
      if (!infolog.includes(`VERIFY_UNITDEF_OK ${id}`)) {
        failures.push(`[${id}] UnitDef did not load in UnitDefNames`);
      }
      const expectedScaled = expectedScaledHealthById.get(id);
      if (expectedScaled !== undefined) {
        const m = infolog.match(
          new RegExp(`VERIFY_UNITDEF_OK\\s+${id}\\s+id=\\d+\\s+health=([\\d.]+)`),
        );
        const observedHealth = m ? Number(m[1]) : undefined;
        if (
          observedHealth === undefined ||
          Math.abs(observedHealth - expectedScaled) > 1
        ) {
          failures.push(
            `[${id}] barcu_${id}_health_mult=1.5 scaling mismatch: expected health=${expectedScaled}, observed health=${observedHealth}`,
          );
        }
      }
      if (!infolog.includes(`VERIFY_SPAWN_OK ${id}`)) {
        failures.push(`[${id}] Unit failed to spawn via Spring.CreateUnit`);
      }
      if (!infolog.includes(`VERIFY_BUILDOPTS_OK ${id} `)) {
        failures.push(
          `[${id}] Builder build option did not register via GG.DynamicBuildOptions`,
        );
      }
    }

    const errorLines = infolog
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((line) => {
        if (!line) return false;
        const mentionsTarget =
          unitIds.some((id) => line.includes(id)) ||
          line.includes('zzz_mutator_buildoptions') ||
          line.includes('zzz_verify_unit_smoke') ||
          (line.includes('game_energy_conversion') && /CallCOBScript|LUA_ERRRUN/i.test(line));
        const isError =
          /(\[Error\]|Error in |Failed to load|syntax error|stack traceback|Could not load|could not open.*\.s3o|Invalid model|attempt to |bad argument|LUA_ERRRUN)/i.test(
            line,
          );
        return mentionsTarget && isError;
      });

    for (const markerLine of infolog
      .split(/\r?\n/)
      .filter((l) => l.includes('VERIFY_'))) {
      console.log(`  ${markerLine.trim()}`);
    }

    if (failures.length > 0 || errorLines.length > 0) {
      console.error(`\nEngine smoke verification FAILED for ${targetSummaryLabel}:`);
      for (const f of failures) {
        console.error(`  - ${f}`);
      }
      if (errorLines.length > 0) {
        console.error('  - Engine error lines:');
        for (const el of errorLines.slice(0, 15)) {
          console.error(`      ${el}`);
        }
      }
      if (keepSandbox) {
        console.error(`  Sandbox kept at: ${runDir}`);
      }
      return 1;
    }

    console.log(`\nEngine smoke verification PASSED for ${targetSummaryLabel}!`);
    return 0;
  } finally {
    if (!keepSandbox) {
      fs.rmSync(runDir, { recursive: true, force: true });
    }
  }
}
