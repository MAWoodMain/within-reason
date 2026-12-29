#!/usr/bin/env node
/**
 * Isolated headless Recoil verification & balance playtest harness for Tower Defense mode.
 *
 * Runs real `spring-headless` matches strictly inside `.test-sandbox/td-verify/`
 * (leaving local BAR data directories 100% read-only) covering:
 *   1. `td-mechanics`: Frame-1 terrain sculpting, walls, build validation, combat/XP/force-level/evolve/sell,
 *      strict true-sight stealth isolation (LLT vs Juno/Sensor), EMP Strike, prep-mode toggle,
 *      leak & defeat transition, and zero Lua/engine errors in `infolog.txt`.
 *   2. `td-balance-endless`: Automated smart TD defense bot playing `endless` (`normal`, `auto` prep)
 *      to verify strong difficulty escalation, Wave 10+ survivability, and eventual defeat.
 *   3. `td-ui-audit`: Exhaustive audit of every stock BYAR `.sdp` widget against
 *      `gui_td_clean_mode.lua` plus stock audio gadget audit against `zzz_td_silence_bar_audio.lua`.
 *
 * Usage:
 *   npm run verify:td
 *   npm run verify:td -- td-mechanics
 *   npm run verify:td -- td-balance-endless --keep-sandbox
 *   npm run verify:td -- td-ui-audit
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const serverDistRoot = path.join(repoRoot, 'server', 'dist', 'src');
const sharedDistTd = path.join(repoRoot, 'shared', 'dist', 'tdCatalog.js');

if (!fs.existsSync(path.join(serverDistRoot, 'mutators', 'mutatorService.js'))) {
  console.error(
    'Server build output not found. Run `npm run build` (or `tsc -b shared server`) first.',
  );
  process.exit(1);
}

const { MutatorService } = await import(
  pathToFileURL(path.join(serverDistRoot, 'mutators', 'mutatorService.js')).href
);
const { buildDeterministicZip } = await import(
  pathToFileURL(path.join(serverDistRoot, 'mutators', 'zipBuilder.js')).href
);
const { ModOptionsCatalogService } = await import(
  pathToFileURL(path.join(serverDistRoot, 'catalog', 'modOptionsParser.js')).href
);
const { resolveDefaultBarDataDir, resolveEngineDir } = await import(
  pathToFileURL(path.join(serverDistRoot, 'orchestrator', 'matchRunner.js')).href
);
const { buildTdTweakDefs } = await import(
  pathToFileURL(path.join(serverDistRoot, 'rooms', 'tdTweakDefs.js')).href
);
const { PIER_MAP, SKYFAIR_OPTIONS, SKYFAIR_UNITS, SKYFAIR_TOWERS, TD_MAP_NAME, TD_MAP_FILE_NAME, TD_MODE_PACK_ID, TD_BUILTIN_TOWERS, TD_BUILTIN_CREEPS, TD_VERSUS_MAX_PLAYERS, TD_VERSUS_MAX_UNITS } =
  await import(pathToFileURL(sharedDistTd).href);

function resolveAssetCacheDir() {
  return (
    process.env.WITHIN_REASON_CACHE_DIR?.trim() ||
    process.env.BAR_RESUME_CACHE_DIR?.trim() ||
    path.join(os.homedir(), '.within-reason', 'data')
  );
}

function findMapInstalled(barDataDir, assetCacheDir) {
  const dirs = [path.join(barDataDir, 'maps'), path.join(assetCacheDir, 'maps')].filter((d) =>
    fs.existsSync(d),
  );
  for (const dir of dirs) {
    try {
      for (const entry of fs.readdirSync(dir)) {
        if (entry.toLowerCase() === TD_MAP_FILE_NAME.toLowerCase()) {
          return TD_MAP_NAME;
        }
      }
    } catch {
      // ignore
    }
  }
  return null;
}

/**
 * Recursively mirror a directory tree using real directories and file-only symlinks.
 * Guarantees Recoil/AI writes stay strictly inside `.test-sandbox/`.
 */
function linkReadOnlyTree(srcDir, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      linkReadOnlyTree(srcPath, dstPath);
    } else if (!fs.existsSync(dstPath)) {
      fs.symlinkSync(srcPath, dstPath, 'file');
    }
  }
}

function linkReadOnlyDataDir(barDataDir, assetCacheDir, runDir, dirName) {
  const src = path.join(barDataDir, dirName);
  const cacheSrc = path.join(assetCacheDir, dirName);
  const dst = path.join(runDir, dirName);

  const hasSrc = fs.existsSync(src);
  const hasDistinctCache =
    path.resolve(cacheSrc) !== path.resolve(src) && fs.existsSync(cacheSrc);

  if (!hasSrc && !hasDistinctCache) {
    return;
  }

  if (hasSrc && !hasDistinctCache) {
    fs.symlinkSync(src, dst, 'dir');
    return;
  }

  fs.mkdirSync(dst, { recursive: true });
  if (hasSrc) {
    for (const entry of fs.readdirSync(src)) {
      fs.symlinkSync(path.join(src, entry), path.join(dst, entry));
    }
  }
  if (hasDistinctCache) {
    for (const entry of fs.readdirSync(cacheSrc)) {
      const target = path.join(dst, entry);
      if (!fs.existsSync(target)) {
        fs.symlinkSync(path.join(cacheSrc, entry), target);
      }
    }
  }
}

function detectNullAiVersion(engineDir) {
  const dir = path.join(engineDir, 'AI', 'Skirmish', 'NullAI');
  if (!fs.existsSync(dir)) return '0.1';
  const versions = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  return versions[0] ?? '0.1';
}

function parseKeyValueLine(line, prefix) {
  const idx = line.indexOf(prefix);
  if (idx === -1) return null;
  const rest = line.slice(idx + prefix.length).trim();
  const out = {};
  for (const token of rest.split(/\s+/)) {
    const eq = token.indexOf('=');
    if (eq === -1) continue;
    out[token.slice(0, eq)] = token.slice(eq + 1);
  }
  return out;
}

function listZipEntryPaths(zipBuffer) {
  const EOCD_SIG = 0x06054b50;
  const CENTRAL_DIR_HEADER_SIG = 0x02014b50;
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBuffer.length - 65557);
  for (let i = zipBuffer.length - 22; i >= minOffset; i -= 1) {
    if (zipBuffer.readUInt32LE(i) === EOCD_SIG) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP buffer: EOCD signature not found');
  }
  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = zipBuffer.readUInt32LE(eocdOffset + 16);
  const paths = [];
  let cursor = centralDirOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > zipBuffer.length || zipBuffer.readUInt32LE(cursor) !== CENTRAL_DIR_HEADER_SIG) {
      throw new Error(`Invalid ZIP central directory header at offset ${cursor}`);
    }
    const nameLen = zipBuffer.readUInt16LE(cursor + 28);
    const extraLen = zipBuffer.readUInt16LE(cursor + 30);
    const commentLen = zipBuffer.readUInt16LE(cursor + 32);
    const name = zipBuffer.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    paths.push(name);
    cursor += 46 + nameLen + extraLen + commentLen;
  }
  return paths;
}

function scanInfologErrors(infolog) {
  const lines = infolog.split(/\r?\n/);
  const errors = [];
  const fatalRe =
    /(Error in |stack traceback|attempt to |syntax error|Failed to load|Could not load|could not open.*\.s3o|Invalid model|LUA_ERRRUN|bad argument)/i;
  const cobFatalRe = /(COBThread::ShowError|DETONATE_WEAPON)/i;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (cobFatalRe.test(line)) {
      errors.push(line);
      continue;
    }
    const mentionsTd =
      line.includes('zzz_td_') || /skyfair|whaletail/i.test(line) ||
      line.includes('gui_td_') ||
      line.includes('gui_minimap.lua') ||
      line.includes('zzz_verify_td_') ||
      line.includes('gui_wr_bug_report') ||
      line.includes('zzz_wr_telemetry') ||
      line.includes('Within Reason Bug Reporter') ||
      line.includes('Within Reason Passive Telemetry') ||
      line.includes('TD Arena') ||
      line.includes('TD Core') ||
      line.includes('TD Waves') ||
      line.includes('TD Active Abilities') ||
      line.includes('tweakdefs9');
    if (mentionsTd && fatalRe.test(line)) {
      errors.push(line);
    }
  }
  return errors;
}

/**
 * Shared sandbox runner for headless Recoil TD scenarios.
 */
async function runHeadlessTdMatch({
  scenarioId,
  label,
  observerFileName,
  observerLua,
  extraZipEntries = [],
  fixedSeed,
  modOptions,
  timeoutMs,
  env,
}) {
  const {
    barDataDir,
    assetCacheDir,
    engineDir,
    headlessBin,
    gameType,
    mapName,
    sandboxBaseDir,
    keepSandbox,
    nullAiVersion,
  } = env;

  const runDir = path.join(sandboxBaseDir, `${scenarioId}-${Date.now()}`);
  fs.mkdirSync(path.join(runDir, 'games'), { recursive: true });

  try {
    const mutatorSvc = new MutatorService({
      mutatorsDirs: [path.join(repoRoot, 'mutators')],
      cacheDir: path.join(runDir, 'mutator-cache'),
      quietDiagnostics: true,
    });

    const pier = mapName === PIER_MAP.name;
    const built = mutatorSvc.buildModeArchiveForGameType(
      TD_MODE_PACK_ID, gameType, `verify-${scenarioId}`, pier ? SKYFAIR_UNITS : [], 'td',
    );
    const composedZipPaths = listZipEntryPaths(built.buffer);

    // Mount read-only BAR asset dirs
    for (const dirName of ['maps', 'packages', 'pool', 'rapid']) {
      if (dirName === 'maps' && pier) {
        fs.mkdirSync(path.join(runDir, 'maps'));
        fs.copyFileSync(path.join(repoRoot, 'maps', 'whaletail-pier', PIER_MAP.fileName),
          path.join(runDir, 'maps', PIER_MAP.fileName));
        continue;
      }
      linkReadOnlyDataDir(barDataDir, assetCacheDir, runDir, dirName);
    }

    // Mirror engine AI/ read-only with real directories so nothing writes to local BAR install
    const engineAiDir = path.join(engineDir, 'AI');
    if (fs.existsSync(engineAiDir)) {
      linkReadOnlyTree(engineAiDir, path.join(runDir, 'AI'));
    }
    for (const name of ['base', 'fonts', 'luaui.lua', 'cmdcolors.txt', 'ctrlpanel.txt']) {
      const src = path.join(engineDir, name);
      if (fs.existsSync(src)) {
        const stat = fs.statSync(src);
        fs.symlinkSync(src, path.join(runDir, name), stat.isDirectory() ? 'dir' : 'file');
      }
    }

    // Copy archive cache read-only for fast archive scanning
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

    // Copy composed TD mode .sdz + ephemeral observer overlay .sdz
    fs.copyFileSync(built.archivePath, path.join(runDir, 'games', built.spec.fileName));

    const obsGameName = `Within Reason TD Verify ${scenarioId}`;
    const obsGameVersion = 'verify-v1';
    const obsGameType = `${obsGameName} ${obsGameVersion}`;
    const obsModInfo = [
      'return {',
      `    name = "${obsGameName}",`,
      `    version = "${obsGameVersion}",`,
      '    shortName = "BYAR",',
      '    mutator = "TDVerify",',
      '    game = "Beyond All Reason",',
      '    shortGame = "BYAR",',
      '    modtype = 1,',
      '    depend = {',
      `        "${built.spec.gameType}",`,
      '    },',
      '}',
      '',
    ].join('\n');

    const observerZip = buildDeterministicZip([
      { path: 'modinfo.lua', data: Buffer.from(obsModInfo, 'utf8') },
      {
        path: `luarules/gadgets/${observerFileName}`,
        data: Buffer.from(observerLua, 'utf8'),
      },
      ...extraZipEntries,
    ]);
    fs.writeFileSync(path.join(runDir, 'games', `zzz_td_observer_${scenarioId}.sdz`), observerZip);

    const tweakdefs9B64 = Buffer.from(buildTdTweakDefs(), 'utf8').toString('base64');
    const mergedModOpts = {
      deathmode: 'neverend',
      globallos: '1',
      td_mode: '1',
      td_player_team: '0',
      td_creep_team: '1',
      tweakdefs9: tweakdefs9B64,
      ...modOptions,
    };
    const modOptLines = Object.entries(mergedModOpts).map(([k, v]) => `        ${k}=${v};`);

    const defenders = Number(mergedModOpts.td_creep_team);
    const teamSections = [];
    for (let id = 0; id <= defenders; id++) {
      const creep = id === defenders;
      teamSections.push(
        `    [TEAM${id}]`,
        '    {',
        '        TeamLeader=0;',
        `        AllyTeam=${creep ? 1 : 0};`,
        `        Side=${creep ? 'Cortex' : 'Armada'};`,
        `        RGBColor=${creep ? '0.95 0.22 0.24' : '0.2 0.65 1.0'};`,
        '    }',
        `    [AI${id}]`,
        '    {',
        `        Name=${creep ? 'TD_Creeps' : 'TD_Defenders' + id};`,
        '        ShortName=NullAI;',
        `        Version=${nullAiVersion};`,
        `        Team=${id};`,
        '        Host=0;',
        '    }',
      );
    }

    const scriptTxt = [
      '[GAME]',
      '{',
      `    GameType=${obsGameType};`,
      `    Mapname=${mapName};`,
      '    StartPosType=0;',
      ...(fixedSeed ? [`    FixedRNGSeed=${fixedSeed};`] : []),
      '    IsHost=1;',
      '    HostIP=127.0.0.1;',
      '    HostPort=0;',
      '    MyPlayerName=TDVerifier;',
      '    NoHelperAIs=0;',
      '    [MODOPTIONS]',
      '    {',
      ...modOptLines,
      '    }',
      '    [PLAYER0]',
      '    {',
      '        Name=TDVerifier;',
      '        Spectator=1;',
      '    }',
      ...teamSections,
      '    [ALLYTEAM0]',
      '    {',
      '        NumAllies=0;',
      '        StartRectLeft=0.05;',
      '        StartRectTop=0.05;',
      '        StartRectRight=0.45;',
      '        StartRectBottom=0.95;',
      '    }',
      '    [ALLYTEAM1]',
      '    {',
      '        NumAllies=0;',
      '        StartRectLeft=0.55;',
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

    console.log(`\n=== [${scenarioId}] ${label} ===`);
    console.log(`  Map: "${mapName}" | GameType: "${gameType}"`);

    const startMs = Date.now();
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
    child.stdout?.on('data', (chunk) => {
      combinedStd += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk) => {
      combinedStd += chunk.toString('utf8');
    });

    let timedOut = false;
    let spawnError = null;

    await new Promise((resolve) => {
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
        if (logText.includes('TDV_ALL_DONE')) {
          clearInterval(poll);
          child.kill('SIGTERM');
          setTimeout(() => {
            if (child.exitCode === null) child.kill('SIGKILL');
            finish();
          }, 350);
        }
      }, 300);

      const timer = setTimeout(() => {
        timedOut = true;
        clearInterval(poll);
        child.kill('SIGTERM');
        setTimeout(() => {
          if (child.exitCode === null) child.kill('SIGKILL');
          finish();
        }, 500);
      }, timeoutMs);

      child.once('error', (err) => {
        spawnError = err;
        finish();
      });
      child.once('exit', finish);
    });

    const elapsedSec = ((Date.now() - startMs) / 1000).toFixed(1);
    const infolog = fs.existsSync(infologPath)
      ? fs.readFileSync(infologPath, 'utf8')
      : combinedStd;

    return { runDir, elapsedSec, timedOut, spawnError, infolog, composedZipPaths };
  } finally {
    if (!keepSandbox) {
      fs.rmSync(runDir, { recursive: true, force: true });
    }
  }
}

// ---------------------------------------------------------------------------
// Scenario 1: td-mechanics (Observer Lua + Assertions)
// ---------------------------------------------------------------------------

// Run the same purchase and refund checks for Classic combat, Classic support
// and Skyfair support. A real hit tests the synced damage path independently
// of the multiplier the HUD receives.
const evolutionObserverLua = `
local function checkEvolution(uid, target)
    local td = GG.TD
    local function param(key) return Spring.GetUnitRulesParam(uid, key) end
    local function metal() return Spring.GetTeamResources(td.playerTeam, "metal") end
    local function effect()
        if not target then return param("td_detector_radius") end
        local hp = Spring.GetUnitHealth(target)
        Spring.AddUnitDamage(target, 10, 0, uid)
        return hp - Spring.GetUnitHealth(target)
    end

    local id = param("td_tower_id")
    local before = metal()
    local cost = param("td_evolve_cost")
    local gated = not td.EvolveTower(uid) and metal() == before
    local initial = effect()
    for rank = param("td_rank") + 1, 10 do
        if not td.LevelUpTower(uid) then break end
    end
    local maxed = effect()
    local atMax = param("td_rank") == 10 and param("td_levelup_cost") == 0
    local spent = param("td_invested_metal")
    local balance = metal()
    local ok, name, paid, evolvedUid = td.EvolveTower(uid)
    uid = evolvedUid or uid
    local evolved = effect()
    local once = not td.EvolveTower(uid) and param("td_evolved") == 1 and param("td_evolve_cost") == 0
    local charged = paid == cost and cost > 0 and math.abs(balance - metal() - cost) < 0.1
        and param("td_invested_metal") == spent + cost
        and param("td_sell_refund") == math.floor((spent + cost) * 0.75 + 0.5)
    Spring.Echo(string.format(
        "TDV_EVOLUTION tower=%s gated=%s atMax=%s ok=%s once=%s charged=%s initial=%.2f maxed=%.2f evolved=%.2f",
        id, tostring(gated), tostring(atMax), tostring(ok), tostring(once), tostring(charged), initial, maxed, evolved
    ))
    return uid
end
`;

function verifyEvolution(lines, tower, failures) {
  const line = lines.find(raw => raw.includes(`TDV_EVOLUTION tower=${tower} `));
  const result = line && parseKeyValueLine(line, 'TDV_EVOLUTION ');
  if (!result || ['gated', 'atMax', 'ok', 'once', 'charged'].some(key => result[key] !== 'true') ||
      !(Number(result.evolved) > Number(result.maxed) && Number(result.maxed) > Number(result.initial)) ||
      (tower === 'zzz_td_twr_llt' && Number(result.maxed) <= 20)) {
    failures.push(`Evolution check failed for ${tower}: ${line ?? 'missing'}`);
  } else {
    console.log(`  Evolve:  ${tower} ${result.initial} -> ${result.maxed} -> ${result.evolved}`);
  }
}

function renderMechanicsObserverLua() {
  const allExpectedIds = [
    ...TD_BUILTIN_TOWERS.map((t) => t.id),
    ...TD_BUILTIN_CREEPS.map((c) => c.id),
    'zzz_td_wall',
  ];
  const expectedLuaList = allExpectedIds.map((id) => `"${id}"`).join(', ');

  return `local gadget = gadget

function gadget:GetInfo()
    return {
        name = "Within Reason TD Mechanics Verifier",
        desc = "Ephemeral headless verifier exercising all core Tower Defense mechanics",
        author = "Within Reason",
        date = "2026",
        license = "GNU GPL, v2 or later",
        layer = 200,
        enabled = true,
    }
end

if not gadgetHandler:IsSyncedCode() then
    local speedSet = false
    function gadget:GameFrame(frame)
        if not speedSet and frame >= 1 then
            speedSet = true
            if Spring.SendCommands then
                Spring.SendCommands("setminspeed 100", "setmaxspeed 100")
            end
        end
    end
    return
end

local EXPECTED_DEFS = { ${expectedLuaList} }

${evolutionObserverLua}

local stage = "INIT"
local stageStartFrame = 0
local done = false

-- Cross-stage state
local placedTowers = {}
local lltUid = nil
local sensorBuildUid = nil
local maxCreepTravel = 0
local wave1SpawnPos = {}
local stealthUid1 = nil
local stealthUid2 = nil
local stealthLltUid = nil
local stealthPreJunoSpeed = 0
local cloakedNearLlt = false
local revealedParamNearLlt = -1
local junoOk = false
local cloakedAfterJuno = true
local speedAfterJuno = 0
local ghostCloakedBeforeSensor = false
local empCreeps = {}
local juggUid = nil
local titanUid = nil
local juggStart = nil
local titanStart = nil
local aaDragonUid = nil
local aaTwinUid = nil
local aaFlakUid = nil
local aaCirUid = nil
local twinHits, twinMaxHit, twinTotalDmg = 0, 0, 0
local flakHits, flakMaxHit, flakTotalDmg = 0, 0, 0
local cirHits, cirMaxHit, cirTotalDmg = 0, 0, 0
local defeatObservedFrame = nil

function gadget:RecvLuaMsg(msg, playerID)
    if type(msg) ~= "string" then
        return
    end
    if string.sub(msg, 1, 10) == "WR_REPORT:" then
        Spring.Echo("TDV_WR_REPORT_BYTES=" .. tostring(#msg))
        Spring.Echo("TDV_WR_REPORT_JSON:" .. string.sub(msg, 11))
    elseif string.sub(msg, 1, 13) == "WR_TELEMETRY:" then
        Spring.Echo("TDV_WR_TELEMETRY_BYTES=" .. tostring(#msg))
        Spring.Echo("TDV_WR_TELEMETRY_JSON:" .. string.sub(msg, 14))
    end
end

function gadget:UnitDamaged(unitID, unitDefID, unitTeam, damage, paralyzer, weaponDefID, projectileID, attackerID)
    if not aaDragonUid or unitID ~= aaDragonUid or not damage or damage <= 0 or not attackerID then
        return
    end
    if aaTwinUid and attackerID == aaTwinUid then
        twinHits = twinHits + 1
        twinTotalDmg = twinTotalDmg + damage
        if damage > twinMaxHit then twinMaxHit = damage end
    elseif aaFlakUid and attackerID == aaFlakUid then
        flakHits = flakHits + 1
        flakTotalDmg = flakTotalDmg + damage
        if damage > flakMaxHit then flakMaxHit = damage end
    elseif aaCirUid and attackerID == aaCirUid then
        cirHits = cirHits + 1
        cirTotalDmg = cirTotalDmg + damage
        if damage > cirMaxHit then cirMaxHit = damage end
    end
end

local function finishRun(frame, reason)
    if done then return end
    done = true
    Spring.Echo("TDV_ALL_DONE frame=" .. tostring(frame) .. " reason=" .. tostring(reason or "ok"))
    if Spring.Quit then
        Spring.Quit()
    end
end

local function clearAllPlayerTowers()
    local td = GG and GG.TD
    if not td then return end
    local units = Spring.GetTeamUnits(td.playerTeam or 0) or {}
    for i = 1, #units do
        local u = units[i]
        if Spring.ValidUnitID(u) and not Spring.GetUnitIsDead(u) then
            if td.towers and td.towers[u] and td.SellTower then
                td.SellTower(u)
            else
                Spring.DestroyUnit(u, false, true)
            end
        end
    end
end

local function clearAllCreeps()
    local td = GG and GG.TD
    local cTeam = (td and td.creepTeam) or 1
    local units = Spring.GetTeamUnits(cTeam) or {}
    for i = 1, #units do
        local u = units[i]
        if Spring.ValidUnitID(u) and not Spring.GetUnitIsDead(u) then
            if td and td.creeps and td.creeps[u] then
                td.creeps[u].leaked = true
            end
            Spring.DestroyUnit(u, false, true)
        end
    end
end

local function readGroundMaxSpeed(uid)
    if Spring.GetUnitMoveTypeData then
        local ok, d = pcall(Spring.GetUnitMoveTypeData, uid)
        if ok and type(d) == "table" and tonumber(d.maxSpeed) then
            return tonumber(d.maxSpeed)
        end
    end
    return -1
end

local function runArenaCheck()
    local td = GG and GG.TD
    local arena = td and td.arena
    if not arena then
        Spring.Echo("TDV_ARENA ok=false reason=no_arena")
        return
    end

    local missing = {}
    for i = 1, #EXPECTED_DEFS do
        if not UnitDefNames[EXPECTED_DEFS[i]] then
            missing[#missing + 1] = EXPECTED_DEFS[i]
        end
    end

    -- Verify TRACK height == baseH and BUILD_PAD interior height == baseH + 24 (flat)
    local maxTrackErr = 0
    local maxPadErr = 0
    local trackSamples = 0
    local padSamples = 0
    for row = 1, arena.rows do
        for col = 1, arena.cols do
            local ch = arena.codes[row][col]
            local wx, wz = td.GridToWorld(col - 0.5, row - 0.5)
            if ch == "T" then
                local h = Spring.GetGroundHeight(wx, wz)
                local err = math.abs(h - arena.baseH)
                if err > maxTrackErr then maxTrackErr = err end
                trackSamples = trackSamples + 1
            elseif ch == "P" then
                for _, off in ipairs({ {0,0}, {-32,-32}, {32,-32}, {-32,32}, {32,32} }) do
                    local h = Spring.GetGroundHeight(wx + off[1], wz + off[2])
                    local err = math.abs(h - arena.padH)
                    if err > maxPadErr then maxPadErr = err end
                    padSamples = padSamples + 1
                end
            end
        end
    end

    local wallCount = #(arena.wallUnitIDs or {})
    local wallInvuln = false
    if wallCount > 0 then
        local wUid = arena.wallUnitIDs[1]
        local hpBefore = Spring.GetUnitHealth(wUid)
        Spring.AddUnitDamage(wUid, 5000)
        local hpAfter = Spring.GetUnitHealth(wUid)
        wallInvuln = (hpBefore ~= nil and hpAfter ~= nil and hpAfter >= hpBefore and not Spring.GetUnitIsDead(wUid))
    end

    local pTeam = td.playerTeam or 0
    local startUnits = #(Spring.GetTeamUnits(pTeam) or {})
    local mCur, mStor = Spring.GetTeamResources(pTeam, "metal")
    local eCur, eStor = Spring.GetTeamResources(pTeam, "energy")

    Spring.Echo(string.format(
        "TDV_ARENA ok=true padDelta=%.2f maxTrackErr=%.4f maxPadErr=%.4f trackSamples=%d padSamples=%d wallCount=%d wallInvuln=%s team0StartUnits=%d mCur=%.1f mStor=%.1f eCur=%.1f eStor=%.1f missingDefs=%d missingList=%s",
        arena.padH - arena.baseH,
        maxTrackErr,
        maxPadErr,
        trackSamples,
        padSamples,
        wallCount,
        tostring(wallInvuln),
        startUnits,
        mCur or 0,
        mStor or 0,
        eCur or 0,
        eStor or 0,
        #missing,
        table.concat(missing, ",")
    ))
end

local function runBuildCheck()
    local td = GG and GG.TD
    local function tryBuild(defName, gx, gz)
        local wx, wz = td.GridToWorld(gx, gz)
        local uid, reason = td.BuildTower(defName, wx, wz, 0)
        return uid, reason
    end

    -- Valid BUILD_PAD placements on Serpentine Island 1 (rows 6..7, cols 2..23)
    local uLlt, rLlt = tryBuild("zzz_td_twr_llt", 6.5, 5.5)
    local uAnni, rAnni = tryBuild("zzz_td_twr_anni", 10.5, 6.0)
    local uDoom, rDoom = tryBuild("zzz_td_twr_doom", 14.5, 6.0)
    local uFlak, rFlak = tryBuild("zzz_td_twr_flak", 18.5, 6.0)
    -- Sensor far away (rows 18..19) and then removed before Stage 4
    local uSensor, rSensor = tryBuild("zzz_td_twr_sensor", 22.5, 18.5)

    -- Invalid placements: TRACK (col 10, row 4 -> gx=9.5, gz=3.5) and WALL (col 1, row 1 -> gx=0.5, gz=0.5)
    local uTrack, rTrack = tryBuild("zzz_td_twr_llt", 9.5, 3.5)
    local uWall, rWall = tryBuild("zzz_td_twr_llt", 0.5, 0.5)

    lltUid = uLlt
    sensorBuildUid = uSensor
    placedTowers = { uLlt, uAnni, uDoom, uFlak }

    Spring.Echo(string.format(
        "TDV_BUILD lltOk=%s lltReason=%s anniOk=%s anniReason=%s doomOk=%s doomReason=%s flakOk=%s flakReason=%s sensorOk=%s sensorReason=%s trackRejected=%s trackReason=%s wallRejected=%s wallReason=%s",
        tostring(uLlt ~= nil), tostring(rLlt),
        tostring(uAnni ~= nil), tostring(rAnni),
        tostring(uDoom ~= nil), tostring(rDoom),
        tostring(uFlak ~= nil), tostring(rFlak),
        tostring(uSensor ~= nil), tostring(rSensor),
        tostring(uTrack == nil), tostring(rTrack),
        tostring(uWall == nil), tostring(rWall)
    ))

    -- Remove sensor right away so Stage 4 stealth test starts with zero sensors
    if sensorBuildUid and Spring.ValidUnitID(sensorBuildUid) then
        sensorBuildUid = checkEvolution(sensorBuildUid)
        td.SellTower(sensorBuildUid)
        sensorBuildUid = nil
    end
end

function gadget:GameFrame(frame)
    if done then return end
    local td = GG and GG.TD
    if not td then return end

    if stage == "INIT" and frame >= 10 then
        runArenaCheck()
        stage = "BUILD"
        stageStartFrame = frame
        return
    end

    if stage == "BUILD" and frame >= 20 then
        runBuildCheck()
        -- Launch Wave 1 manually (prep_mode = manual)
        local ok = td.SendWaveNow()
        Spring.Echo("TDV_WAVE1_LAUNCH ok=" .. tostring(ok) .. " state=" .. tostring(Spring.GetGameRulesParam("td_state")))
        stage = "COMBAT_WAIT"
        stageStartFrame = frame
        return
    end

    if stage == "COMBAT_WAIT" then
        -- Track creep travel distance to verify creeps march cleanly
        local cTeam = td.creepTeam or 1
        local cUnits = Spring.GetTeamUnits(cTeam) or {}
        for i = 1, #cUnits do
            local u = cUnits[i]
            local x, _, z = Spring.GetUnitPosition(u)
            if x and z then
                local sp = wave1SpawnPos[u]
                if not sp then
                    wave1SpawnPos[u] = { x = x, z = z }
                else
                    local d = math.sqrt((x - sp.x) ^ 2 + (z - sp.z) ^ 2)
                    if d > maxCreepTravel then
                        maxCreepTravel = d
                    end
                end
            end
        end

        local curState = tostring(Spring.GetGameRulesParam("td_state") or "")
        local curWave = tonumber(Spring.GetGameRulesParam("td_wave") or 0)
        local alive = tonumber(Spring.GetGameRulesParam("td_creeps_alive") or 0)

        if (curState == "PREP" and curWave == 1 and alive == 0 and frame > stageStartFrame + 30) or (frame > stageStartFrame + 3600) then
            local arena = td.arena
            local feats = Spring.GetFeaturesInRectangle(arena.originX, arena.originZ, arena.originX + arena.width, arena.originZ + arena.height) or {}
            local kills = tonumber(Spring.GetGameRulesParam("td_stats_kills") or 0)
            local leaks = tonumber(Spring.GetGameRulesParam("td_stats_leaks") or 0)

            -- Force-Level and Sell check on lltUid
            local pTeam = td.playerTeam or 0
            local rankBefore = tonumber(Spring.GetUnitRulesParam(lltUid, "td_rank") or 0)
            local dmgMultBefore = tonumber(Spring.GetUnitRulesParam(lltUid, "td_dmg_mult") or 1.0)
            local metalBeforeLvl = Spring.GetTeamResources(pTeam, "metal") or 0

            local lvlOk, newRank, lvlCost = td.LevelUpTower(lltUid)
            local metalAfterLvl = Spring.GetTeamResources(pTeam, "metal") or 0
            local rankAfter = tonumber(Spring.GetUnitRulesParam(lltUid, "td_rank") or 0)
            local dmgMultAfter = tonumber(Spring.GetUnitRulesParam(lltUid, "td_dmg_mult") or 1.0)

            local x, z = td.GridToWorld(5.5, 4.0)
            td.spawningTdUnit = true
            local target = Spring.CreateUnit(UnitDefNames.zzz_td_crp_pawn.id, x, Spring.GetGroundHeight(x, z), z, 1, td.creepTeam, false)
            td.spawningTdUnit = false
            if target then
                Spring.SetUnitMaxHealth(target, 5000)
                Spring.SetUnitHealth(target, 5000)
                lltUid = checkEvolution(lltUid, target)
                Spring.DestroyUnit(target, false, true)
            end
            local investedAfter = tonumber(Spring.GetUnitRulesParam(lltUid, "td_invested_metal") or 0)

            local metalBeforeSell = Spring.GetTeamResources(pTeam, "metal") or 0
            local sellOk, sellRefund = td.SellTower(lltUid)
            local metalAfterSell = Spring.GetTeamResources(pTeam, "metal") or 0
            local expectedRefund = math.floor(investedAfter * 0.75 + 0.5)
            local lltStillValid = (Spring.ValidUnitID(lltUid) and not Spring.GetUnitIsDead(lltUid))

            Spring.Echo(string.format(
                "TDV_COMBAT_XP kills=%d leaks=%d features=%d maxCreepTravel=%.1f lvlOk=%s rankBefore=%d rankAfter=%d dmgMultBefore=%.2f dmgMultAfter=%.2f lvlCost=%d metalDeducted=%.1f sellOk=%s sellRefund=%d expectedRefund=%d metalAdded=%.1f lltRemoved=%s",
                kills, leaks, #feats, maxCreepTravel,
                tostring(lvlOk), rankBefore, rankAfter, dmgMultBefore, dmgMultAfter,
                tonumber(lvlCost) or 0, metalBeforeLvl - metalAfterLvl,
                tostring(sellOk), tonumber(sellRefund) or 0, expectedRefund,
                metalAfterSell - metalBeforeSell, tostring(not lltStillValid)
            ))

            -- Prepare Stage 4: clear all towers, place ONLY one track-side LLT, spawn a Stealth Gremlin
            clearAllPlayerTowers()
            local wxLlt, wzLlt = td.GridToWorld(6.5, 5.5)
            stealthLltUid = td.BuildTower("zzz_td_twr_llt", wxLlt, wzLlt, 0)

            local sx, sz = td.GridToWorld(5.5, 4.0)
            local sy = Spring.GetGroundHeight(sx, sz)
            local ud = UnitDefNames["zzz_td_crp_gremlin"]
            td.spawningTdUnit = true
            stealthUid1 = Spring.CreateUnit(ud.id, sx, sy, sz, 1, td.creepTeam or 1, false)
            td.spawningTdUnit = false
            if stealthUid1 then
                Spring.SetUnitMaxHealth(stealthUid1, 5000)
                Spring.SetUnitHealth(stealthUid1, 5000)
                td.RegisterStealthCreep(stealthUid1)
                local tx, tz = td.GridToWorld(24.0, 4.0)
                Spring.GiveOrderToUnit(stealthUid1, CMD.MOVE, { tx, Spring.GetGroundHeight(tx, tz), tz }, 0)
            end
            stage = "STEALTH_CHECK_LLT"
            stageStartFrame = frame
            return
        end
        return
    end

    if stage == "STEALTH_CHECK_LLT" and frame >= stageStartFrame + 25 then
        if stealthUid1 and Spring.ValidUnitID(stealthUid1) and not Spring.GetUnitIsDead(stealthUid1) then
            cloakedNearLlt = Spring.GetUnitIsCloaked(stealthUid1) == true
            revealedParamNearLlt = tonumber(Spring.GetUnitRulesParam(stealthUid1, "td_stealth_revealed") or -1)
            stealthPreJunoSpeed = readGroundMaxSpeed(stealthUid1)
            local cx, _, cz = Spring.GetUnitPosition(stealthUid1)
            local ok = td.CastAbility("juno", cx, cz)
            junoOk = (ok == true)
        end
        stage = "STEALTH_CHECK_JUNO"
        stageStartFrame = frame
        return
    end

    if stage == "STEALTH_CHECK_JUNO" and frame >= stageStartFrame + 20 then
        if stealthUid1 and Spring.ValidUnitID(stealthUid1) and not Spring.GetUnitIsDead(stealthUid1) then
            cloakedAfterJuno = Spring.GetUnitIsCloaked(stealthUid1) == true
            speedAfterJuno = readGroundMaxSpeed(stealthUid1)
            Spring.DestroyUnit(stealthUid1, false, true)
        end
        stealthUid1 = nil

        -- Test Sensor Beacon true-sight independently on a fresh Ghost stealth creep
        local sx, sz = td.GridToWorld(8.5, 4.0)
        local sy = Spring.GetGroundHeight(sx, sz)
        local ud = UnitDefNames["zzz_td_crp_ghost"]
        td.spawningTdUnit = true
        stealthUid2 = Spring.CreateUnit(ud.id, sx, sy, sz, 1, td.creepTeam or 1, false)
        td.spawningTdUnit = false
        if stealthUid2 then
            Spring.SetUnitMaxHealth(stealthUid2, 5000)
            Spring.SetUnitHealth(stealthUid2, 5000)
            td.RegisterStealthCreep(stealthUid2)
        end
        stage = "STEALTH_CHECK_SENSOR_PRE"
        stageStartFrame = frame
        return
    end

    if stage == "STEALTH_CHECK_SENSOR_PRE" and frame >= stageStartFrame + 15 then
        if stealthUid2 and Spring.ValidUnitID(stealthUid2) then
            ghostCloakedBeforeSensor = Spring.GetUnitIsCloaked(stealthUid2) == true
        end
        local bx, bz = td.GridToWorld(8.5, 5.5)
        td.BuildTower("zzz_td_twr_sensor", bx, bz, 0)
        stage = "STEALTH_CHECK_SENSOR_POST"
        stageStartFrame = frame
        return
    end

    if stage == "STEALTH_CHECK_SENSOR_POST" and frame >= stageStartFrame + 25 then
        local ghostCloakedAfterSensor = true
        if stealthUid2 and Spring.ValidUnitID(stealthUid2) then
            ghostCloakedAfterSensor = Spring.GetUnitIsCloaked(stealthUid2) == true
            Spring.DestroyUnit(stealthUid2, false, true)
        end
        stealthUid2 = nil

        Spring.Echo(string.format(
            "TDV_STEALTH cloakedNearLlt=%s revealedParamNearLlt=%d junoOk=%s cloakedAfterJuno=%s speedBeforeJuno=%.2f speedAfterJuno=%.2f ghostCloakedBeforeSensor=%s ghostCloakedAfterSensor=%s",
            tostring(cloakedNearLlt),
            revealedParamNearLlt,
            tostring(junoOk),
            tostring(cloakedAfterJuno),
            stealthPreJunoSpeed,
            speedAfterJuno,
            tostring(ghostCloakedBeforeSensor),
            tostring(ghostCloakedAfterSensor)
        ))

        -- Prepare Stage 5: EMP Strike test
        clearAllPlayerTowers()
        empCreeps = {}
        local ud = UnitDefNames["zzz_td_crp_stout"]
        for i = 1, 3 do
            local ex, ez = td.GridToWorld(10.0 + (i - 2) * 0.3, 4.0)
            local ey = Spring.GetGroundHeight(ex, ez)
            td.spawningTdUnit = true
            local u = Spring.CreateUnit(ud.id, ex, ey, ez, 1, td.creepTeam or 1, false)
            td.spawningTdUnit = false
            if u then
                empCreeps[#empCreeps + 1] = u
            end
        end
        stage = "EMP_TEST"
        stageStartFrame = frame
        return
    end

    if stage == "EMP_TEST" and frame >= stageStartFrame + 5 then
        local ex, ez = td.GridToWorld(10.0, 4.0)
        local readyBefore = tonumber(Spring.GetGameRulesParam("td_emp_ready_frame") or 0)
        local ok, affected = td.CastAbility("emp", ex, ez)
        local readyAfter = tonumber(Spring.GetGameRulesParam("td_emp_ready_frame") or 0)
        local maxPara = 0
        local refMaxHp = 0
        for i = 1, #empCreeps do
            local u = empCreeps[i]
            if Spring.ValidUnitID(u) then
                local _, mhp, para = Spring.GetUnitHealth(u)
                if (para or 0) > maxPara then
                    maxPara = para or 0
                    refMaxHp = mhp or 0
                end
                Spring.DestroyUnit(u, false, true)
            end
        end
        empCreeps = {}

        Spring.Echo(string.format(
            "TDV_EMP ok=%s affected=%d paraDmg=%.1f maxHp=%.1f readyBefore=%d readyAfter=%d frame=%d",
            tostring(ok), tonumber(affected) or 0, maxPara, refMaxHp, readyBefore, readyAfter, frame
        ))

        -- Stage 5b: Walking Juggernaut + Titan COB script test (verifies ZERO COBThread::ShowError / DETONATE_WEAPON)
        clearAllPlayerTowers()
        clearAllCreeps()
        local jx, jz = td.GridToWorld(5.5, 4.0)
        local jy = Spring.GetGroundHeight(jx, jz)
        local jUd = UnitDefNames["zzz_td_crp_juggernaut"]
        if jUd then
            td.spawningTdUnit = true
            juggUid = Spring.CreateUnit(jUd.id, jx, jy, jz, 1, td.creepTeam or 1, false)
            td.spawningTdUnit = false
            if juggUid then
                Spring.SetUnitMaxHealth(juggUid, 50000)
                Spring.SetUnitHealth(juggUid, 50000)
                juggStart = { x = jx, z = jz }
                local tx, tz = td.GridToWorld(24.0, 4.0)
                Spring.GiveOrderToUnit(juggUid, CMD.MOVE, { tx, Spring.GetGroundHeight(tx, tz), tz }, 0)
            end
        end
        local tx0, tz0 = td.GridToWorld(8.5, 4.0)
        local ty0 = Spring.GetGroundHeight(tx0, tz0)
        local tUd = UnitDefNames["zzz_td_crp_titan"]
        if tUd then
            td.spawningTdUnit = true
            titanUid = Spring.CreateUnit(tUd.id, tx0, ty0, tz0, 1, td.creepTeam or 1, false)
            td.spawningTdUnit = false
            if titanUid then
                Spring.SetUnitMaxHealth(titanUid, 50000)
                Spring.SetUnitHealth(titanUid, 50000)
                titanStart = { x = tx0, z = tz0 }
                local tx, tz = td.GridToWorld(24.0, 4.0)
                Spring.GiveOrderToUnit(titanUid, CMD.MOVE, { tx, Spring.GetGroundHeight(tx, tz), tz }, 0)
            end
        end
        stage = "BOSS_WALK_COB"
        stageStartFrame = frame
        return
    end

    if stage == "BOSS_WALK_COB" and frame >= stageStartFrame + 95 then
        local juggDist = 0
        local titanDist = 0
        local juggOk = false
        local titanOk = false
        if juggUid and Spring.ValidUnitID(juggUid) and not Spring.GetUnitIsDead(juggUid) then
            local x, _, z = Spring.GetUnitPosition(juggUid)
            if x and z and juggStart then
                juggDist = math.sqrt((x - juggStart.x) ^ 2 + (z - juggStart.z) ^ 2)
                juggOk = true
            end
            Spring.DestroyUnit(juggUid, false, true)
        end
        juggUid = nil
        if titanUid and Spring.ValidUnitID(titanUid) and not Spring.GetUnitIsDead(titanUid) then
            local x, _, z = Spring.GetUnitPosition(titanUid)
            if x and z and titanStart then
                titanDist = math.sqrt((x - titanStart.x) ^ 2 + (z - titanStart.z) ^ 2)
                titanOk = true
            end
            Spring.DestroyUnit(titanUid, false, true)
        end
        titanUid = nil

        Spring.Echo(string.format(
            "TDV_BOSS_COB juggOk=%s titanOk=%s juggDist=%.1f titanDist=%.1f",
            tostring(juggOk), tostring(titanOk), juggDist, titanDist
        ))

        -- Stage 5c: AA vs Twin Guard damage against Flying Fortress (zzz_td_crp_dragon)
        clearAllPlayerTowers()
        clearAllCreeps()
        local twX, twZ = td.GridToWorld(12.5, 5.5)
        aaTwinUid = td.BuildTower("zzz_td_twr_twin", twX, twZ, 0)
        local dUd = UnitDefNames["zzz_td_crp_dragon"]
        if dUd then
            local dx, dz = td.GridToWorld(11.5, 4.0)
            local dy = Spring.GetGroundHeight(dx, dz)
            td.spawningTdUnit = true
            aaDragonUid = Spring.CreateUnit(dUd.id, dx, dy, dz, 1, td.creepTeam or 1, false)
            td.spawningTdUnit = false
            if aaDragonUid then
                Spring.SetUnitMaxHealth(aaDragonUid, 50000)
                Spring.SetUnitHealth(aaDragonUid, 50000)
                local mx, mz = td.GridToWorld(14.5, 4.0)
                Spring.GiveOrderToUnit(aaDragonUid, CMD.MOVE, { mx, Spring.GetGroundHeight(mx, mz), mz }, 0)
            end
        end
        stage = "AA_TEST_TWIN"
        stageStartFrame = frame
        return
    end

    if stage == "AA_TEST_TWIN" and ((twinHits >= 3 and frame >= stageStartFrame + 20) or frame >= stageStartFrame + 180) then
        if aaDragonUid and Spring.ValidUnitID(aaDragonUid) then
            Spring.DestroyUnit(aaDragonUid, false, true)
        end
        aaDragonUid = nil
        clearAllPlayerTowers()
        aaTwinUid = nil

        local fx, fz = td.GridToWorld(12.5, 6.0)
        aaFlakUid = td.BuildTower("zzz_td_twr_flak", fx, fz, 0)
        local dUd = UnitDefNames["zzz_td_crp_dragon"]
        if dUd then
            local dx, dz = td.GridToWorld(10.5, 4.0)
            local dy = Spring.GetGroundHeight(dx, dz)
            td.spawningTdUnit = true
            aaDragonUid = Spring.CreateUnit(dUd.id, dx, dy, dz, 1, td.creepTeam or 1, false)
            td.spawningTdUnit = false
            if aaDragonUid then
                Spring.SetUnitMaxHealth(aaDragonUid, 50000)
                Spring.SetUnitHealth(aaDragonUid, 50000)
                local mx, mz = td.GridToWorld(15.5, 4.0)
                Spring.GiveOrderToUnit(aaDragonUid, CMD.MOVE, { mx, Spring.GetGroundHeight(mx, mz), mz }, 0)
            end
        end
        stage = "AA_TEST_FLAK"
        stageStartFrame = frame
        return
    end

    if stage == "AA_TEST_FLAK" and ((flakHits >= 2 and frame >= stageStartFrame + 20) or frame >= stageStartFrame + 180) then
        if aaDragonUid and Spring.ValidUnitID(aaDragonUid) then
            Spring.DestroyUnit(aaDragonUid, false, true)
        end
        aaDragonUid = nil
        clearAllPlayerTowers()
        aaFlakUid = nil

        local cx, cz = td.GridToWorld(12.5, 6.0)
        aaCirUid = td.BuildTower("zzz_td_twr_cir", cx, cz, 0)
        local dUd = UnitDefNames["zzz_td_crp_dragon"]
        if dUd then
            local dx, dz = td.GridToWorld(10.5, 4.0)
            local dy = Spring.GetGroundHeight(dx, dz)
            td.spawningTdUnit = true
            aaDragonUid = Spring.CreateUnit(dUd.id, dx, dy, dz, 1, td.creepTeam or 1, false)
            td.spawningTdUnit = false
            if aaDragonUid then
                Spring.SetUnitMaxHealth(aaDragonUid, 50000)
                Spring.SetUnitHealth(aaDragonUid, 50000)
                local mx, mz = td.GridToWorld(15.5, 4.0)
                Spring.GiveOrderToUnit(aaDragonUid, CMD.MOVE, { mx, Spring.GetGroundHeight(mx, mz), mz }, 0)
            end
        end
        stage = "AA_TEST_CIR"
        stageStartFrame = frame
        return
    end

    if stage == "AA_TEST_CIR" and ((cirHits >= 2 and frame >= stageStartFrame + 20) or frame >= stageStartFrame + 180) then
        if aaDragonUid and Spring.ValidUnitID(aaDragonUid) then
            Spring.DestroyUnit(aaDragonUid, false, true)
        end
        aaDragonUid = nil
        clearAllPlayerTowers()
        aaCirUid = nil

        local dUd = UnitDefNames["zzz_td_crp_dragon"]
        local armordef = (dUd and dUd.customParams and dUd.customParams.armordef) or "none"
        Spring.Echo(string.format(
            "TDV_AA_VS_TWIN dragonArmordef=%s twinHits=%d twinMaxHit=%.1f twinAvgHit=%.1f flakHits=%d flakMaxHit=%.1f flakAvgHit=%.1f cirHits=%d cirMaxHit=%.1f cirAvgHit=%.1f",
            tostring(armordef),
            twinHits, twinMaxHit, (twinHits > 0 and (twinTotalDmg / twinHits) or 0),
            flakHits, flakMaxHit, (flakHits > 0 and (flakTotalDmg / flakHits) or 0),
            cirHits, cirMaxHit, (cirHits > 0 and (cirTotalDmg / cirHits) or 0)
        ))

        -- Stage 6: Prep-mode toggle test
        td.SetPrepMode("timed")
        local timedMode = tostring(Spring.GetGameRulesParam("td_prep_mode") or "")
        local timedFrames = tonumber(Spring.GetGameRulesParam("td_prep_remaining_frames") or 0)
        td.SetPrepMode("manual")
        local manualMode = tostring(Spring.GetGameRulesParam("td_prep_mode") or "")
        Spring.Echo(string.format("TDV_PREP_SET timedMode=%s timedFrames=%d manualMode=%s", timedMode, timedFrames, manualMode))
        stage = "PREP_HOLD_WAIT"
        stageStartFrame = frame
        return
    end

    if stage == "PREP_HOLD_WAIT" and frame >= stageStartFrame + 130 then
        local stateBeforeSend = tostring(Spring.GetGameRulesParam("td_state") or "")
        local waveBeforeSend = tonumber(Spring.GetGameRulesParam("td_wave") or 0)
        local sendOk = td.SendWaveNow()
        local stateAfterSend = tostring(Spring.GetGameRulesParam("td_state") or "")
        local waveAfterSend = tonumber(Spring.GetGameRulesParam("td_wave") or 0)

        Spring.Echo(string.format(
            "TDV_PREP_TOGGLE manualHeld=%s waveBeforeSend=%d sendOk=%s stateAfterSend=%s waveAfterSend=%d",
            tostring(stateBeforeSend == "PREP" and waveBeforeSend == 1),
            waveBeforeSend,
            tostring(sendOk),
            stateAfterSend,
            waveAfterSend
        ))

        -- Stage 7: Wait for uncontested Wave 2 (14 Pawns vs 8 lives) to leak and trigger DEFEAT
        stage = "LEAK_DEFEAT_WAIT"
        stageStartFrame = frame
        return
    end

    if stage == "LEAK_DEFEAT_WAIT" then
        local curState = tostring(Spring.GetGameRulesParam("td_state") or "")
        local lives = tonumber(Spring.GetGameRulesParam("td_lives") or -1)
        local leaks = tonumber(Spring.GetGameRulesParam("td_stats_leaks") or 0)
        local alive = tonumber(Spring.GetGameRulesParam("td_creeps_alive") or 0)
        if curState == "DEFEAT" then
            if not defeatObservedFrame then
                defeatObservedFrame = frame
            elseif frame >= defeatObservedFrame + 15 then
                Spring.Echo(string.format(
                    "TDV_LEAK_DEFEAT state=%s lives=%d leaks=%d creepsAlive=%d frame=%d",
                    curState, lives, leaks, alive, frame
                ))
                Spring.Echo("TDV_RECAP " .. tostring(Spring.GetGameRulesParam("td_recap")))
                finishRun(frame, "ok")
            end
        elseif frame > stageStartFrame + 14000 then
            Spring.Echo(string.format(
                "TDV_LEAK_DEFEAT state=%s lives=%d leaks=%d creepsAlive=%d frame=%d",
                curState, lives, leaks, alive, frame
            ))
            finishRun(frame, "leak_timeout")
        end
    end
end
`;
}

function renderTelemetryWidgetVerifierLua() {
  return `function widget:GetInfo()
    return {
        name = "TD Verify Telemetry Helper",
        desc = "Ephemeral LuaUI verifier exercising gui_wr_bug_report.lua inside TD Clean Mode",
        author = "Within Reason",
        date = "2026",
        license = "GNU GPL, v2 or later",
        layer = 900,
        handler = true,
        enabled = true,
    }
end

local ran = false

function widget:GameFrame(frame)
    if ran or frame < 35 then
        return
    end
    ran = true

    local bugWidget = nil
    if widgetHandler and type(widgetHandler.widgets) == "table" then
        for i = 1, #widgetHandler.widgets do
            local w = widgetHandler.widgets[i]
            if w and w.whInfo and w.whInfo.name == "Within Reason Bug Reporter" then
                bugWidget = w
                break
            end
        end
    end

    local survived = (bugWidget ~= nil)
    local hasWg = (WG ~= nil and WG.WR_BugReport ~= nil)
    local hasTestErr = false
    local errCount = 0
    local selfTestOk = false
    local payloadBytes = 0
    local reportCount = 0

    if bugWidget and type(bugWidget.AddConsoleLine) == "function" then
        bugWidget:AddConsoleLine("Error: COBThread test failure", 0)
    end

    if hasWg and type(WG.WR_BugReport.getRecentErrors) == "function" then
        local errs = WG.WR_BugReport.getRecentErrors() or {}
        errCount = #errs
        for i = 1, #errs do
            if errs[i] == "Error: COBThread test failure" then
                hasTestErr = true
                break
            end
        end
    end

    if hasWg and type(WG.WR_BugReport.triggerSelfTest) == "function" then
        local res = WG.WR_BugReport.triggerSelfTest({
            category = "bug",
            note = "td-verify telemetry check",
            submit = true,
        })
        if type(res) == "table" then
            selfTestOk = (res.ok == true)
            payloadBytes = tonumber(res.payloadBytes) or 0
            reportCount = tonumber(res.reportCount) or 0
        end
    end

    Spring.Echo(string.format(
        "TDV_WR_WIDGET_CHECK survived=%s hasWg=%s errCount=%d hasTestErr=%s selfTestOk=%s payloadBytes=%d reportCount=%d",
        tostring(survived),
        tostring(hasWg),
        errCount,
        tostring(hasTestErr),
        tostring(selfTestOk),
        payloadBytes,
        reportCount
    ))
end
`;
}

async function runMechanicsScenario(env) {
  const res = await runHeadlessTdMatch({
    scenarioId: 'td-mechanics',
    label: 'Headless Recoil Core TD Mechanics & Zero-Error Verification',
    observerFileName: 'zzz_verify_td_mechanics.lua',
    observerLua: renderMechanicsObserverLua(),
    extraZipEntries: [
      {
        path: 'luaui/widgets/gui_td_verify_telemetry.lua',
        data: Buffer.from(renderTelemetryWidgetVerifierLua(), 'utf8'),
      },
    ],
    modOptions: {
      td_layout: 'serpentine',
      td_difficulty: 'normal',
      td_wave_preset: 'standard_30',
      td_prep_mode: 'manual',
      td_start_metal: '10000',
      td_lives: '8',
      td_domains: 'standard,swarm,fast,armored,stealth,air,boss',
    },
    timeoutMs: 120_000,
    env,
  });

  const lines = res.infolog.split(/\r?\n/);
  const parsed = {
    arena: null,
    build: null,
    combat: null,
    stealth: null,
    emp: null,
    bossCob: null,
    aaVsTwin: null,
    prepSet: null,
    prepToggle: null,
    leakDefeat: null,
    wrWidget: null,
  };

  let liveUiAudit = null;
  const wrReportBytes = [];
  const wrReportJsons = [];
  const wrTelemetryBytes = [];
  const wrTelemetryJsons = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (line.includes('TDV_ARENA ')) parsed.arena = parseKeyValueLine(line, 'TDV_ARENA ');
    else if (line.includes('TDV_BUILD ')) parsed.build = parseKeyValueLine(line, 'TDV_BUILD ');
    else if (line.includes('TDV_COMBAT_XP ')) parsed.combat = parseKeyValueLine(line, 'TDV_COMBAT_XP ');
    else if (line.includes('TDV_STEALTH ')) parsed.stealth = parseKeyValueLine(line, 'TDV_STEALTH ');
    else if (line.includes('TDV_EMP ')) parsed.emp = parseKeyValueLine(line, 'TDV_EMP ');
    else if (line.includes('TDV_BOSS_COB ')) parsed.bossCob = parseKeyValueLine(line, 'TDV_BOSS_COB ');
    else if (line.includes('TDV_AA_VS_TWIN ')) parsed.aaVsTwin = parseKeyValueLine(line, 'TDV_AA_VS_TWIN ');
    else if (line.includes('TDV_PREP_SET ')) parsed.prepSet = parseKeyValueLine(line, 'TDV_PREP_SET ');
    else if (line.includes('TDV_PREP_TOGGLE ')) parsed.prepToggle = parseKeyValueLine(line, 'TDV_PREP_TOGGLE ');
    else if (line.includes('TDV_LEAK_DEFEAT ')) parsed.leakDefeat = parseKeyValueLine(line, 'TDV_LEAK_DEFEAT ');
    else if (line.includes('TDV_WR_WIDGET_CHECK ')) parsed.wrWidget = parseKeyValueLine(line, 'TDV_WR_WIDGET_CHECK ');
    else if (line.includes('TD_UI_AUDIT:')) liveUiAudit = line.slice(line.indexOf('TD_UI_AUDIT:'));
    else if (line.includes('TDV_WR_REPORT_BYTES=')) {
      const m = line.match(/TDV_WR_REPORT_BYTES=(\d+)/);
      if (m) wrReportBytes.push(Number(m[1]));
    } else if (line.includes('TDV_WR_REPORT_JSON:')) {
      wrReportJsons.push(line.slice(line.indexOf('TDV_WR_REPORT_JSON:') + 'TDV_WR_REPORT_JSON:'.length));
    } else if (line.includes('TDV_WR_TELEMETRY_BYTES=')) {
      const m = line.match(/TDV_WR_TELEMETRY_BYTES=(\d+)/);
      if (m) wrTelemetryBytes.push(Number(m[1]));
    } else if (line.includes('TDV_WR_TELEMETRY_JSON:')) {
      wrTelemetryJsons.push(line.slice(line.indexOf('TDV_WR_TELEMETRY_JSON:') + 'TDV_WR_TELEMETRY_JSON:'.length));
    }
  }

  const failures = [];
  if (res.spawnError) failures.push(`Failed to spawn spring-headless: ${res.spawnError.message}`);
  if (res.timedOut) failures.push('Timed out waiting for TDV_ALL_DONE');
  if (!res.infolog.includes('TDV_ALL_DONE')) failures.push('Did not reach TDV_ALL_DONE');
  const recapLine = res.infolog.split('\n').find(line => line.includes('TDV_RECAP '));
  try {
    const recap = JSON.parse(recapLine.split('TDV_RECAP ')[1]);
    if (!recap.leaks || !recap.leaders?.length || !(recap.seconds > 0) || !(recap.metal >= 0))
      failures.push('Missing final leaks, game time, bank or tower damage in recap');
  } catch {
    failures.push('Missing or invalid TD recap JSON');
  }

  const errorLines = scanInfologErrors(res.infolog);
  if (errorLines.length > 0) {
    failures.push(`Found ${errorLines.length} Lua/engine error line(s) in infolog.txt`);
  }

  // 1. Arena assertions
  if (!parsed.arena || parsed.arena.ok !== 'true') {
    failures.push('TDV_ARENA missing or failed');
  } else {
    const a = parsed.arena;
    if (Math.abs(Number(a.padDelta) - 24) > 0.05) failures.push(`Expected padDelta=24, got ${a.padDelta}`);
    if (Number(a.maxTrackErr) > 0.1) failures.push(`Track height not flat at baseH: maxTrackErr=${a.maxTrackErr}`);
    if (Number(a.maxPadErr) > 0.1) failures.push(`BUILD_PAD interior not flat at baseH+24: maxPadErr=${a.maxPadErr}`);
    if (!(Number(a.wallCount) > 0)) failures.push(`Expected wallCount > 0, got ${a.wallCount}`);
    if (a.wallInvuln !== 'true') failures.push('Arena walls were not invulnerable when damaged');
    if (Number(a.team0StartUnits) !== 0) failures.push(`Expected 0 starting units on team 0, got ${a.team0StartUnits}`);
    if (!(Number(a.mStor) >= 1_000_000)) failures.push(`Expected mStor >= 1000000, got ${a.mStor}`);
    if (!(Number(a.eCur) >= 1_000_000)) failures.push(`Expected eCur >= 1000000, got ${a.eCur}`);
    if (Number(a.missingDefs) !== 0) failures.push(`Missing TD UnitDefs: ${a.missingList}`);
  }

  // 2. Build validation assertions
  if (!parsed.build) {
    failures.push('TDV_BUILD missing');
  } else {
    const b = parsed.build;
    if (b.lltOk !== 'true') failures.push(`Build zzz_td_twr_llt failed: ${b.lltReason}`);
    if (b.anniOk !== 'true') failures.push(`Build zzz_td_twr_anni (4x4) failed: ${b.anniReason}`);
    if (b.doomOk !== 'true') failures.push(`Build zzz_td_twr_doom (4x4) failed: ${b.doomReason}`);
    if (b.flakOk !== 'true') failures.push(`Build zzz_td_twr_flak failed: ${b.flakReason}`);
    if (b.sensorOk !== 'true') failures.push(`Build zzz_td_twr_sensor failed: ${b.sensorReason}`);
    if (b.trackRejected !== 'true') failures.push(`Expected TRACK placement to be rejected, got reason=${b.trackReason}`);
    if (b.wallRejected !== 'true') failures.push(`Expected WALL placement to be rejected, got reason=${b.wallReason}`);
  }

  // 3. Combat, zero corpses, XP/force-level, evolution, sell refund
  verifyEvolution(lines, 'zzz_td_twr_llt', failures);
  verifyEvolution(lines, 'zzz_td_twr_sensor', failures);
  if (!parsed.combat) {
    failures.push('TDV_COMBAT_XP missing');
  } else {
    const c = parsed.combat;
    if (Number(c.kills) < 10) failures.push(`Expected Wave 1 kills >= 10, got ${c.kills}`);
    if (Number(c.leaks) !== 0) failures.push(`Expected 0 leaks on Wave 1, got ${c.leaks}`);
    if (Number(c.features) !== 0) failures.push(`Expected 0 corpses/features left in arena, got ${c.features}`);
    if (!(Number(c.maxCreepTravel) >= 120)) failures.push(`Creeps barely moved (maxCreepTravel=${c.maxCreepTravel})`);
    if (c.lvlOk !== 'true') failures.push('GG.TD.LevelUpTower failed');
    if (Number(c.rankAfter) !== Number(c.rankBefore) + 1) {
      failures.push(`Expected rank to advance from ${c.rankBefore} to ${Number(c.rankBefore) + 1}, got ${c.rankAfter}`);
    }
    if (!(Number(c.dmgMultAfter) > 1.0)) failures.push(`Expected td_dmg_mult > 1.0 after level-up, got ${c.dmgMultAfter}`);
    if (Math.abs(Number(c.metalDeducted) - Number(c.lvlCost)) > 1) {
      failures.push(`Level-up metal deduction mismatch: deducted=${c.metalDeducted}, cost=${c.lvlCost}`);
    }
    if (c.sellOk !== 'true') failures.push('GG.TD.SellTower failed');
    if (Number(c.sellRefund) !== Number(c.expectedRefund)) {
      failures.push(`Sell refund mismatch: got=${c.sellRefund}, expected=${c.expectedRefund}`);
    }
    if (Math.abs(Number(c.metalAdded) - Number(c.sellRefund)) > 1) {
      failures.push(`Sell metal added mismatch: added=${c.metalAdded}, refund=${c.sellRefund}`);
    }
    if (c.lltRemoved !== 'true') failures.push('Sold tower unit was not destroyed');
  }

  // 4. Strict true-sight stealth isolation
  if (!parsed.stealth) {
    failures.push('TDV_STEALTH missing');
  } else {
    const s = parsed.stealth;
    if (s.cloakedNearLlt !== 'true') {
      failures.push(`Stealth creep was accidentally decloaked by track-side LLT! (cloakedNearLlt=${s.cloakedNearLlt})`);
    }
    if (Number(s.revealedParamNearLlt) !== 0) {
      failures.push(`Expected td_stealth_revealed=0 near LLT, got ${s.revealedParamNearLlt}`);
    }
    if (s.junoOk !== 'true') failures.push('Juno Pulse cast failed');
    if (s.cloakedAfterJuno !== 'false') failures.push(`Juno Pulse failed to decloak Stealth creep (cloakedAfterJuno=${s.cloakedAfterJuno})`);
    if (!(Number(s.speedAfterJuno) > 0 && Number(s.speedAfterJuno) < Number(s.speedBeforeJuno) * 0.85)) {
      failures.push(`Juno Pulse failed to slow Stealth creep (before=${s.speedBeforeJuno}, after=${s.speedAfterJuno})`);
    }
    if (s.ghostCloakedBeforeSensor !== 'true') {
      failures.push(`Second Stealth creep (Ghost) not cloaked before Sensor Beacon (got ${s.ghostCloakedBeforeSensor})`);
    }
    if (s.ghostCloakedAfterSensor !== 'false') {
      failures.push(`Sensor Beacon failed to decloak Ghost within 650 elmos (got ${s.ghostCloakedAfterSensor})`);
    }
  }

  // 5. EMP Strike
  if (!parsed.emp) {
    failures.push('TDV_EMP missing');
  } else {
    const e = parsed.emp;
    if (e.ok !== 'true') failures.push('EMP Strike cast failed');
    if (Number(e.affected) < 3) failures.push(`Expected EMP to hit 3 creeps, hit ${e.affected}`);
    if (!(Number(e.paraDmg) >= Number(e.maxHp) && Number(e.maxHp) > 0)) {
      failures.push(`Expected EMP paralyzeDamage (${e.paraDmg}) >= maxHp (${e.maxHp}) to stun creep`);
    }
    if (!(Number(e.readyAfter) > Number(e.frame))) {
      failures.push(`Expected EMP cooldown updated (readyAfter=${e.readyAfter} > frame=${e.frame})`);
    }
  }

  // 5b. Boss COB script walk check (Juggernaut + Titan zero COBThread::ShowError / DETONATE_WEAPON)
  if (!parsed.bossCob) {
    failures.push('TDV_BOSS_COB missing');
  } else {
    const bc = parsed.bossCob;
    if (bc.juggOk !== 'true' || !(Number(bc.juggDist) >= 30)) {
      failures.push(`Juggernaut failed to walk cleanly: ${JSON.stringify(bc)}`);
    }
    if (bc.titanOk !== 'true' || !(Number(bc.titanDist) >= 30)) {
      failures.push(`Titan failed to walk cleanly: ${JSON.stringify(bc)}`);
    }
  }

  // 5c. AA vs Twin Guard damage against Flying Fortress (zzz_td_crp_dragon)
  if (!parsed.aaVsTwin) {
    failures.push('TDV_AA_VS_TWIN missing');
  } else {
    const aa = parsed.aaVsTwin;
    if (aa.dragonArmordef !== 'vtol') {
      failures.push(`Expected zzz_td_crp_dragon customParams.armordef=vtol, got ${aa.dragonArmordef}`);
    }
    if (!(Number(aa.twinHits) >= 1) || !(Number(aa.twinMaxHit) <= 25)) {
      failures.push(
        `Expected Twin Guard to deal tiny vtol damage (<= 25/hit) to Dragon, got hits=${aa.twinHits} maxHit=${aa.twinMaxHit}`,
      );
    }
    if (!(Number(aa.flakHits) >= 1) || !(Number(aa.flakMaxHit) >= 200)) {
      failures.push(
        `Expected Arbalest Flak to deal massive AA damage (>= 200/hit) to Dragon, got hits=${aa.flakHits} maxHit=${aa.flakMaxHit}`,
      );
    }
    if (!(Number(aa.cirHits) >= 1) || !(Number(aa.cirMaxHit) >= 200)) {
      failures.push(
        `Expected Chainsaw AA to deal massive AA damage (>= 200/hit) to Dragon, got hits=${aa.cirHits} maxHit=${aa.cirMaxHit}`,
      );
    }
  }

  // 6. Prep-mode toggle
  if (!parsed.prepSet || !parsed.prepToggle) {
    failures.push('TDV_PREP_TOGGLE missing');
  } else {
    if (parsed.prepSet.timedMode !== 'timed' || !(Number(parsed.prepSet.timedFrames) > 0)) {
      failures.push(`Timed prep mode switch failed: ${JSON.stringify(parsed.prepSet)}`);
    }
    if (parsed.prepToggle.manualHeld !== 'true') {
      failures.push('Manual prep mode failed to hold in PREP past normal timer');
    }
    if (parsed.prepToggle.sendOk !== 'true' || parsed.prepToggle.stateAfterSend !== 'WAVE_ACTIVE' || Number(parsed.prepToggle.waveAfterSend) !== 2) {
      failures.push(`SendWaveNow failed after manual hold: ${JSON.stringify(parsed.prepToggle)}`);
    }
  }

  // 7. Leak & Defeat
  if (!parsed.leakDefeat) {
    failures.push('TDV_LEAK_DEFEAT missing');
  } else {
    const ld = parsed.leakDefeat;
    if (ld.state !== 'DEFEAT') failures.push(`Expected td_state=DEFEAT after leak, got ${ld.state}`);
    if (Number(ld.lives) !== 0) failures.push(`Expected td_lives=0 on defeat, got ${ld.lives}`);
    if (Number(ld.leaks) < 8) failures.push(`Expected >= 8 leaks, got ${ld.leaks}`);
    if (Number(ld.creepsAlive) !== 0) failures.push(`Expected remaining creeps cleared on defeat, got ${ld.creepsAlive}`);
  }

  // 8. Live Recoil LuaUI clean mode audit check
  if (!liveUiAudit) {
    failures.push('Live TD_UI_AUDIT marker not emitted by gui_td_clean_mode.lua in infolog.txt');
  } else {
    const keptMatch = liveUiAudit.match(/kept=(\d+)/);
    const removedMatch = liveUiAudit.match(/removed=(\d+)/);
    const removedCount = removedMatch ? Number(removedMatch[1]) : 0;
    if (removedCount < 50) {
      failures.push(`Expected gui_td_clean_mode.lua to suppress >= 50 stray stock widgets live, got ${removedCount}`);
    }
    if (!liveUiAudit.includes('gui_rank_icons_gl4.lua') || !liveUiAudit.includes('gui_td_hud.lua')) {
      failures.push(`Live TD_UI_AUDIT missing gui_rank_icons_gl4.lua or gui_td_hud.lua: ${liveUiAudit}`);
    }
    if (!liveUiAudit.includes('gui_wr_bug_report.lua')) {
      failures.push(`Live TD_UI_AUDIT missing gui_wr_bug_report.lua (removed by gui_td_clean_mode.lua?): ${liveUiAudit}`);
    }
    console.log(`  LiveUI:  kept=${keptMatch?.[1] ?? '?'} removed=${removedCount} (gui_rank_icons_gl4 + gui_td_* + gui_wr_bug_report preserved)`);
  }

  // 9. Composed TD .sdz telemetry & bug report widget assertions
  const composedLower = new Set((res.composedZipPaths ?? []).map((p) => p.toLowerCase()));
  if (!composedLower.has('luaui/widgets/gui_wr_bug_report.lua')) {
    failures.push('Composed TD .sdz missing luaui/widgets/gui_wr_bug_report.lua');
  }
  if (!composedLower.has('luarules/gadgets/zzz_wr_telemetry.lua')) {
    failures.push('Composed TD .sdz missing luarules/gadgets/zzz_wr_telemetry.lua');
  }

  if (!parsed.wrWidget) {
    failures.push('TDV_WR_WIDGET_CHECK missing (gui_td_verify_telemetry.lua did not run)');
  } else {
    const w = parsed.wrWidget;
    if (w.survived !== 'true') failures.push('gui_wr_bug_report.lua did not survive in widgetHandler.widgets');
    if (w.hasWg !== 'true') failures.push('WG.WR_BugReport was not exposed');
    if (w.hasTestErr !== 'true') failures.push('AddConsoleLine did not capture "Error: COBThread test failure"');
    if (w.selfTestOk !== 'true') failures.push(`WG.WR_BugReport.triggerSelfTest failed (payloadBytes=${w.payloadBytes})`);
    if (Number(w.payloadBytes) <= 0 || Number(w.payloadBytes) > 4096) {
      failures.push(`Expected WR_REPORT payloadBytes in 1..4096, got ${w.payloadBytes}`);
    }
  }

  if (wrReportJsons.length === 0) {
    failures.push('No WR_REPORT: LuaMsg received by gadget:RecvLuaMsg');
  } else {
    if (!Number.isFinite(wrReportBytes[0]) || wrReportBytes[0] <= 0 || wrReportBytes[0] > 4096) {
      failures.push(`Expected WR_REPORT wire payload in 1..4096 bytes, got ${wrReportBytes[0]}`);
    }
    try {
      const reportObj = JSON.parse(wrReportJsons[0]);
      const errs = reportObj?.context?.recentErrors;
      if (!Array.isArray(errs) || !errs.includes('Error: COBThread test failure')) {
        failures.push(`WR_REPORT context.recentErrors missing simulated error: ${JSON.stringify(errs)}`);
      }
    } catch (err) {
      failures.push(`Failed to parse WR_REPORT JSON: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (wrTelemetryJsons.length === 0) {
    failures.push('No WR_TELEMETRY: LuaMsg received by gadget:RecvLuaMsg');
  } else {
    let parsedTelCount = 0;
    for (const rawTel of wrTelemetryJsons) {
      try {
        const tel = JSON.parse(rawTel);
        parsedTelCount += 1;
        if (tel.gameMode !== 'td') {
          failures.push(`Expected WR_TELEMETRY gameMode="td", got ${JSON.stringify(tel.gameMode)}`);
        }
        if (!Array.isArray(tel.waves) || tel.waves.length < 1) {
          failures.push(`Expected WR_TELEMETRY waves array length >= 1, got ${JSON.stringify(tel.waves)}`);
        }
        if (!tel.towers || typeof tel.towers !== 'object') {
          failures.push(`Expected WR_TELEMETRY towers object, got ${JSON.stringify(tel.towers)}`);
        }
        if (!tel.abilities || typeof tel.abilities !== 'object') {
          failures.push(`Expected WR_TELEMETRY abilities object, got ${JSON.stringify(tel.abilities)}`);
        }
      } catch (err) {
        failures.push(`Failed to parse WR_TELEMETRY JSON: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    console.log(
      `  Telem:   WR_REPORT=${wrReportBytes[0] ?? '?'}B (recentErrors captured) | WR_TELEMETRY=${parsedTelCount} payload(s) (latest ${wrTelemetryBytes[wrTelemetryBytes.length - 1] ?? '?'}B)`,
    );
  }

  // Print concise telemetry summary
  if (parsed.arena) {
    console.log(
      `  Arena:   padDelta=${parsed.arena.padDelta} maxTrackErr=${parsed.arena.maxTrackErr} maxPadErr=${parsed.arena.maxPadErr} walls=${parsed.arena.wallCount} (invuln=${parsed.arena.wallInvuln}) startUnits=${parsed.arena.team0StartUnits} missingDefs=${parsed.arena.missingDefs}`,
    );
  }
  if (parsed.build) {
    console.log(
      `  Build:   LLT=${parsed.build.lltOk} Anni4x4=${parsed.build.anniOk} Doom4x4=${parsed.build.doomOk} Flak=${parsed.build.flakOk} Sensor=${parsed.build.sensorOk} | Reject TRACK=${parsed.build.trackRejected} WALL=${parsed.build.wallRejected}`,
    );
  }
  if (parsed.combat) {
    console.log(
      `  Combat:  kills=${parsed.combat.kills} leaks=${parsed.combat.leaks} corpses=${parsed.combat.features} travel=${parsed.combat.maxCreepTravel} | rank ${parsed.combat.rankBefore}->${parsed.combat.rankAfter} (x${parsed.combat.dmgMultAfter}) | sell +${parsed.combat.sellRefund}M`,
    );
  }
  if (parsed.stealth) {
    console.log(
      `  Stealth: cloakedNearLLT=${parsed.stealth.cloakedNearLlt} | Juno decloaked=${parsed.stealth.cloakedAfterJuno === 'false'} speed ${parsed.stealth.speedBeforeJuno}->${parsed.stealth.speedAfterJuno} | Sensor decloaked=${parsed.stealth.ghostCloakedAfterSensor === 'false'}`,
    );
  }
  if (parsed.emp) {
    console.log(
      `  EMP:     affected=${parsed.emp.affected} paraDmg=${parsed.emp.paraDmg}/${parsed.emp.maxHp} readyFrame=${parsed.emp.readyAfter}`,
    );
  }
  if (parsed.bossCob) {
    console.log(
      `  BossCOB: juggDist=${parsed.bossCob.juggDist} titanDist=${parsed.bossCob.titanDist} (zero COBThread/DETONATE_WEAPON errors)`,
    );
  }
  if (parsed.aaVsTwin) {
    console.log(
      `  AA/Twin: dragon.armordef=${parsed.aaVsTwin.dragonArmordef} | Twin=${parsed.aaVsTwin.twinMaxHit}/hit (${parsed.aaVsTwin.twinHits} hits) | Flak=${parsed.aaVsTwin.flakMaxHit}/hit (${parsed.aaVsTwin.flakHits} hits) | Chainsaw=${parsed.aaVsTwin.cirMaxHit}/hit (${parsed.aaVsTwin.cirHits} hits)`,
    );
  }
  if (parsed.prepToggle) {
    console.log(
      `  Prep:    manualHeld=${parsed.prepToggle.manualHeld} sendNow->wave ${parsed.prepToggle.waveAfterSend} (${parsed.prepToggle.stateAfterSend})`,
    );
  }
  if (parsed.leakDefeat) {
    console.log(
      `  Leak:    state=${parsed.leakDefeat.state} lives=${parsed.leakDefeat.lives} leaks=${parsed.leakDefeat.leaks} @frame ${parsed.leakDefeat.frame}`,
    );
  }

  if (failures.length > 0) {
    console.error(`  FAIL [td-mechanics] (${res.elapsedSec}s):`);
    for (const f of failures) console.error(`    - ${f}`);
    for (const e of errorLines.slice(0, 12)) console.error(`    [infolog] ${e}`);
    return { id: 'td-mechanics', ok: false, elapsedSec: res.elapsedSec, failures, errorLines, parsed };
  }

  console.log(`  PASS [td-mechanics] (${res.elapsedSec}s)`);
  return { id: 'td-mechanics', ok: true, elapsedSec: res.elapsedSec, failures: [], errorLines: [], parsed };
}

// ---------------------------------------------------------------------------
// Scenario 2: td-balance-endless (Smart Automated Bot + Escalation Telemetry)
// ---------------------------------------------------------------------------

function renderBalanceBotObserverLua(maxWaves, maxFrames, skyfairPlan) {
  return `local gadget = gadget

function gadget:GetInfo()
    return {
        name = "Within Reason TD Balance Bot Verifier",
        desc = "Automated smart TD player bot verifying escalating difficulty, mid-game survivability, and eventual endless defeat",
        author = "Within Reason",
        date = "2026",
        license = "GNU GPL, v2 or later",
        layer = 200,
        enabled = true,
    }
end

if not gadgetHandler:IsSyncedCode() then
    local speedSet = false
    function gadget:GameFrame(frame)
        if not speedSet and frame >= 1 then
            speedSet = true
            if Spring.SendCommands then
                Spring.SendCommands("setminspeed 200", "setmaxspeed 200")
            end
        end
    end
    return
end

local MAX_WAVES = ${maxWaves}
local MAX_FRAMES = ${maxFrames}

local done = false
local lastObservedWave = 0
local lastObservedState = "PREP"
local activeWavePlan = nil
local planStepIdx = 1

-- Curated high-value build plan on Serpentine central terraces (Islands 1, 2, 3)
-- Island 1 (rows 6-7, gz=5.0..7.0, cols 2..23) covers Leg 1 + Leg 2
-- Island 2 (rows 10-11, gz=9.0..11.0, cols 6..27) covers Leg 2 + Leg 3
-- Island 3 (rows 14-15, gz=13.0..15.0, cols 2..23) covers Leg 3 + Leg 4
local BUILD_PLAN = {
    -- Opening (600 M start -> Wave 1-2)
    { def = "zzz_td_twr_twin",    gx = 10.5, gz = 5.5, minWave = 0 },
    { def = "zzz_td_twr_hlt",     gx = 12.5, gz = 6.0, minWave = 0 },
    { def = "zzz_td_twr_twin",    gx = 14.5, gz = 5.5, minWave = 0 },
    -- Wave 2-3 Swarm prep
    { def = "zzz_td_twr_claw",    gx = 8.5,  gz = 5.5, minWave = 1 },
    { def = "zzz_td_twr_guard",   gx = 16.5, gz = 6.0, minWave = 2 },
    -- Wave 4-6 Fast + Armored prep
    { def = "zzz_td_twr_pb",      gx = 19.0, gz = 5.5, minWave = 3 },
    { def = "zzz_td_twr_hlt",     gx = 10.5, gz = 6.5, minWave = 4 },
    { def = "zzz_td_twr_sensor",  gx = 14.5, gz = 6.5, minWave = 5 }, -- True-sight covering Island 1 before Wave 7 Stealth!
    { def = "zzz_td_twr_vipe",    gx = 12.5, gz = 10.0, minWave = 5 },
    -- Wave 7-8 Stealth + Air prep
    { def = "zzz_td_twr_sensor",  gx = 14.5, gz = 10.0, minWave = 6 }, -- True-sight covering Island 2
    { def = "zzz_td_twr_flak",    gx = 16.5, gz = 10.0, minWave = 6 }, -- AA before Wave 8 Air!
    { def = "zzz_td_twr_cir",     gx = 19.0, gz = 10.0, minWave = 7 },
    { def = "zzz_td_twr_flak",    gx = 8.5,  gz = 6.5,  minWave = 7 },
    -- Wave 9-10 Boss 1 prep
    { def = "zzz_td_twr_pun",     gx = 21.0, gz = 6.0,  minWave = 8 },
    { def = "zzz_td_twr_vipe",    gx = 21.0, gz = 10.0, minWave = 8 },
    { def = "zzz_td_twr_anni",    gx = 10.5, gz = 10.0, minWave = 9 },
    -- Wave 11-15 Mid-game scaling (Swarm surge, Gunships, Shadow Raiders, Armored, Juggernaut Boss)
    { def = "zzz_td_twr_mercury", gx = 18.5, gz = 14.0, minWave = 10 },
    { def = "zzz_td_twr_flak",    gx = 12.5, gz = 14.0, minWave = 10 },
    { def = "zzz_td_twr_sensor",  gx = 14.5, gz = 14.0, minWave = 11 }, -- True-sight covering Island 3
    { def = "zzz_td_twr_doom",    gx = 16.5, gz = 14.0, minWave = 11 },
    { def = "zzz_td_twr_pun",     gx = 8.5,  gz = 10.0, minWave = 12 },
    { def = "zzz_td_twr_anni",    gx = 21.0, gz = 14.0, minWave = 12 },
    { def = "zzz_td_twr_doom",    gx = 6.5,  gz = 6.0,  minWave = 13 },
    { def = "zzz_td_twr_mercury", gx = 6.5,  gz = 14.0, minWave = 14 },
    -- Wave 16+ Endless late-game fortress
    { def = "zzz_td_twr_doom",    gx = 23.0, gz = 10.0, minWave = 15 },
    { def = "zzz_td_twr_anni",    gx = 10.5, gz = 14.0, minWave = 16 },
    { def = "zzz_td_twr_flak",    gx = 23.0, gz = 14.0, minWave = 16 },
    { def = "zzz_td_twr_doom",    gx = 4.5,  gz = 6.0,  minWave = 17 },
    { def = "zzz_td_twr_mercury", gx = 25.0, gz = 10.0, minWave = 18 },
    { def = "zzz_td_twr_doom",    gx = 4.5,  gz = 14.0, minWave = 19 },
    { def = "zzz_td_twr_anni",    gx = 14.5, gz = 18.5, minWave = 20 },
    { def = "zzz_td_twr_doom",    gx = 10.5, gz = 18.5, minWave = 21 },
    { def = "zzz_td_twr_mercury", gx = 18.5, gz = 18.5, minWave = 22 },
    { def = "zzz_td_twr_doom",    gx = 14.5, gz = 2.5,  minWave = 23 },
    { def = "zzz_td_twr_anni",    gx = 10.5, gz = 2.5,  minWave = 24 },
    { def = "zzz_td_twr_flak",    gx = 18.5, gz = 2.5,  minWave = 25 },
}

${skyfairPlan ? `BUILD_PLAN = {
${skyfairPlan.map(([name,x,z]) => `    { def = "zzz_skyfair_${name}", gx = ${x}, gz = ${z} },`).join('\n')}
}` : ''}

local UPGRADE_PRIORITY = {
    zzz_td_twr_doom = 10,
    zzz_td_twr_anni = 9,
    zzz_td_twr_mercury = 8,
    zzz_td_twr_flak = 7,
    zzz_td_twr_vipe = 6,
    zzz_td_twr_pun = 5,
    zzz_td_twr_guard = 4,
    zzz_td_twr_pb = 3,
    zzz_td_twr_hlt = 2,
    zzz_td_twr_twin = 1,
    zzz_skyfair_rivetpress = 9,
    zzz_skyfair_kitereel = 8,
    zzz_skyfair_confettimortar = 6,
    zzz_skyfair_spoolspinner = 5,
    zzz_skyfair_springneedle = 2,
}

local peakBodiesOverall = 0
local wavePeakBodies = 0
local waveStartFrame = 0

local function countTowers(td)
    local n = 0
    for uid in pairs(td.towers or {}) do
        if Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) then
            n = n + 1
        end
    end
    return n
end

local function emitWaveTelemetry(td, waveNum, plan, stateStr, curFrame)
    local pTeam = td.playerTeam or 0
    local metal = Spring.GetTeamResources(pTeam, "metal") or 0
    local lives = tonumber(Spring.GetGameRulesParam("td_lives") or 0)
    local kills = tonumber(Spring.GetGameRulesParam("td_stats_kills") or 0)
    local leaks = tonumber(Spring.GetGameRulesParam("td_stats_leaks") or 0)
    local totalHp = (plan and plan.totalHp) or 0
    local count = 0
    if plan and plan.entries then
        for i = 1, #plan.entries do
            count = count + (plan.entries[i].count or 0)
        end
    end
    local domainsStr = (plan and plan.domains and table.concat(plan.domains, ",")) or "standard"
    local durFrames = (curFrame and waveStartFrame > 0) and math.max(0, curFrame - waveStartFrame) or 0
    Spring.Echo(string.format(
        "TDV_WAVE: wave=%d domains=%s totalHp=%d count=%d lives=%d towers=%d metal=%.0f state=%s kills=%d leaks=%d peakBodies=%d durFrames=%d",
        waveNum, domainsStr, totalHp, count, lives, countTowers(td), metal, stateStr, kills, leaks, wavePeakBodies, durFrames
    ))
end

local function runSmartBotEconomy(td, curWave)
    local pTeam = td.playerTeam or 0
    local catalog = td.catalog
    if not catalog or not td.arena then return end

    -- 1. Build next planned towers when affordable (and try nearby offsets if snapped slot is busy)
    local builtCount = 0
    while planStepIdx <= #BUILD_PLAN and builtCount < 3 do
        local step = BUILD_PLAN[planStepIdx]
        local towerDef = catalog.towersByDef[step.def]
        if not towerDef then
            planStepIdx = planStepIdx + 1
        else
            local curMetal = Spring.GetTeamResources(pTeam, "metal") or 0
            if curMetal < (towerDef.cost or 100) then
                break
            end
            local placed = false
            for _, off in ipairs({ {0,0}, {0.5,0}, {-0.5,0}, {0,0.5}, {0,-0.5}, {1.0,0}, {-1.0,0} }) do
                local wx, wz = td.GridToWorld(step.gx + off[1], step.gz + off[2])
                local uid = td.BuildTower(step.def, wx, wz, 0)
                if uid then
                    placed = true
                    builtCount = builtCount + 1
                    break
                end
            end
            -- Advance even if slot couldn't fit so bot never deadlocks on a slot
            planStepIdx = planStepIdx + 1
            if not placed then
                break
            end
        end
    end

    -- 2. Once core build plan is ahead or completed, force-level top DPS/AA towers
    local shouldUpgrade = (planStepIdx > #BUILD_PLAN)
    if not shouldUpgrade then
        local nextStep = BUILD_PLAN[planStepIdx]
        if nextStep and curWave < (nextStep.minWave or 0) then
            shouldUpgrade = true
        end
    end

    if shouldUpgrade then
        for _ = 1, 2 do
            local curMetal = Spring.GetTeamResources(pTeam, "metal") or 0
            local bestUid = nil
            local bestScore = -1
            for uid, meta in pairs(td.towers or {}) do
                if Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) and not meta.isSensor then
                    local rank = meta.rank or 0
                    if rank < (catalog.maxRank or 10) then
                        local cost = catalog.getLevelUpCost(meta.defName, rank, meta.exp or 0)
                        if cost > 0 and curMetal >= cost then
                            local prio = UPGRADE_PRIORITY[meta.defName] or 1
                            local score = prio * 100 - rank * 12 + math.min(50, (meta.damageDealt or 0) / 5000)
                            if score > bestScore then
                                bestScore = score
                                bestUid = uid
                            end
                        end
                    end
                end
            end
            if bestUid then
                td.LevelUpTower(bestUid)
            else
                break
            end
        end
    end
end

local function runSmartBotAbilities(td, frame)
    local creeps = td.creeps
    if not creeps then return end

    local empReady = tonumber(Spring.GetGameRulesParam("td_emp_ready_frame") or 0)
    local junoReady = tonumber(Spring.GetGameRulesParam("td_juno_ready_frame") or 0)
    if frame < empReady and frame < junoReady then
        return
    end

    -- Collect active creep positions that are within tower firing range (kill-zone)
    local towerPos = {}
    for tUid, meta in pairs(td.towers or {}) do
        if not meta.isSensor and Spring.ValidUnitID(tUid) and not Spring.GetUnitIsDead(tUid) then
            towerPos[#towerPos + 1] = { x = meta.x, z = meta.z }
        end
    end
    if #towerPos == 0 then return end

    local function nearAnyTower(cx, cz)
        for i = 1, #towerPos do
            local dx = cx - towerPos[i].x
            local dz = cz - towerPos[i].z
            if (dx * dx + dz * dz) <= (600 * 600) then
                return true
            end
        end
        return false
    end

    local pts = {}
    local stealthPts = {}
    local bossPt = nil
    for uid, meta in pairs(creeps) do
        if Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) then
            local x, _, z = Spring.GetUnitPosition(uid)
            if x and z and nearAnyTower(x, z) then
                pts[#pts + 1] = { x = x, z = z, boss = meta.isBoss }
                if meta.isStealth then
                    stealthPts[#stealthPts + 1] = { x = x, z = z }
                end
                if meta.isBoss and not bossPt then
                    bossPt = { x = x, z = z }
                end
            end
        end
    end

    if #pts == 0 then return end

    -- Cast Juno on Stealth clusters, Bosses, or dense packs (>= 5)
    if frame >= junoReady then
        local target = nil
        if #stealthPts >= 2 then
            target = stealthPts[math.ceil(#stealthPts * 0.5)]
        elseif bossPt then
            target = bossPt
        elseif #pts >= 5 then
            target = pts[math.ceil(#pts * 0.5)]
        end
        if target then
            td.CastAbility("juno", target.x, target.z)
        end
    end

    -- Cast EMP on Bosses or dense packs (>= 4)
    if frame >= empReady then
        local target = bossPt
        if not target and #pts >= 4 then
            -- Find creep with most neighbors within 320 elmos
            local bestC = nil
            local bestN = 0
            local limit = math.min(#pts, 20)
            for i = 1, limit do
                local a = pts[i]
                local n = 0
                for j = 1, #pts do
                    local dx = pts[j].x - a.x
                    local dz = pts[j].z - a.z
                    if (dx * dx + dz * dz) <= (320 * 320) then
                        n = n + 1
                    end
                end
                if n > bestN then
                    bestN = n
                    bestC = a
                end
            end
            if bestN >= 4 then
                target = bestC
            end
        end
        if target then
            td.CastAbility("emp", target.x, target.z)
        end
    end
end

local function finishBalanceRun(td, frame, curWave, curState)
    if done then return end
    done = true
    local survived = (curState == "DEFEAT") and math.max(0, curWave - 1) or curWave
    local lives = tonumber(Spring.GetGameRulesParam("td_lives") or 0)
    local kills = tonumber(Spring.GetGameRulesParam("td_stats_kills") or 0)
    local leaks = tonumber(Spring.GetGameRulesParam("td_stats_leaks") or 0)
    local totalMetal = tonumber(Spring.GetGameRulesParam("td_stats_total_metal_earned") or 0)
    Spring.Echo(string.format(
        "TDV_BALANCE_SUMMARY maxWaveSurvived=%d defeatWave=%d state=%s lives=%d towers=%d kills=%d leaks=%d totalMetalEarned=%d peakBodies=%d frame=%d",
        survived,
        (curState == "DEFEAT") and curWave or 0,
        curState,
        lives,
        countTowers(td),
        kills,
        leaks,
        totalMetal,
        peakBodiesOverall,
        frame
    ))
    Spring.Echo("TDV_ALL_DONE frame=" .. tostring(frame))
    if Spring.Quit then
        Spring.Quit()
    end
end

function gadget:GameFrame(frame)
    if done or frame < 5 then return end
    local td = GG and GG.TD
    if not td or not td.arena then return end

    local curState = tostring(Spring.GetGameRulesParam("td_state") or "PREP")
    local curWave = tonumber(Spring.GetGameRulesParam("td_wave") or 0)

    -- Track peak simultaneous active creep bodies
    if (frame % 5) == 0 then
        local aliveNow = 0
        for uid in pairs(td.creeps or {}) do
            if Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) then
                aliveNow = aliveNow + 1
            end
        end
        if aliveNow > wavePeakBodies then wavePeakBodies = aliveNow end
        if aliveNow > peakBodiesOverall then peakBodiesOverall = aliveNow end
    end

    -- Track wave start
    if curState == "WAVE_ACTIVE" and curWave ~= lastObservedWave then
        lastObservedWave = curWave
        activeWavePlan = td.GetWavePlan and td.GetWavePlan(curWave) or nil
        wavePeakBodies = 0
        waveStartFrame = frame
    end

    -- Emit telemetry whenever a wave finishes (WAVE_ACTIVE -> PREP)
    if lastObservedState == "WAVE_ACTIVE" and curState == "PREP" and curWave > 0 then
        emitWaveTelemetry(td, curWave, activeWavePlan, "CLEARED", frame)
        if curWave >= MAX_WAVES then
            for uid, meta in pairs(td.towers or {}) do
                Spring.Echo("TDV_DAMAGE", meta.defName, meta.damageDealt, meta.kills, meta.investedMetal)
            end
            finishBalanceRun(td, frame, curWave, curState)
            return
        end
    end

    if curState == "VICTORY" then
        emitWaveTelemetry(td, curWave, activeWavePlan, curState, frame)
        for uid, meta in pairs(td.towers) do
            Spring.Echo("TDV_DAMAGE", meta.defName, meta.damageDealt, meta.kills, meta.investedMetal)
        end
        finishBalanceRun(td, frame, curWave, curState)
        return
    end

    -- Emit telemetry and exit immediately on DEFEAT
    if curState == "DEFEAT" then
        if lastObservedState ~= "DEFEAT" and curWave > 0 then
            emitWaveTelemetry(td, curWave, activeWavePlan, "DEFEAT", frame)
        end
        for uid, meta in pairs(td.towers or {}) do
            Spring.Echo("TDV_DAMAGE", meta.defName, meta.damageDealt, meta.kills, meta.investedMetal)
        end
        finishBalanceRun(td, frame, curWave, curState)
        return
    end

    lastObservedState = curState

    -- Run bot economy every 15 frames and abilities every 30 frames
    if (frame % 15) == 0 then
        runSmartBotEconomy(td, curWave)
    end
    if curState == "WAVE_ACTIVE" and (frame % 30) == 0 then
        runSmartBotAbilities(td, frame)
    end

    if frame >= MAX_FRAMES then
        for uid, meta in pairs(td.creeps or {}) do
            local x, y, z = Spring.GetUnitPosition(uid)
            local hp, mhp, para = Spring.GetUnitHealth(uid)
            local mt = Spring.GetUnitMoveTypeData and Spring.GetUnitMoveTypeData(uid) or {}
            local q = Spring.GetUnitCommandCount and Spring.GetUnitCommandCount(uid) or -1
            Spring.Echo(string.format(
                "TDV_STUCK_CREEP uid=%d def=%s pos=%.0f,%.0f hp=%.0f/%.0f para=%.0f maxSpd=%.1f wantedSpd=%.1f wp=%d q=%d",
                uid, tostring(meta.defName), x or 0, z or 0, hp or 0, mhp or 0, para or 0,
                tonumber(mt.maxSpeed) or -1, tonumber(mt.maxWantedSpeed) or -1, meta.wpIndex or -1, q
            ))
        end
        finishBalanceRun(td, frame, curWave, curState)
    end
end
`;
}

const SKYFAIR_EXPANDED_PLAN = [
  ['springneedle', 6.5, 11.5], ['springneedle', 21.5, 11.5], ['confettimortar', 14, 13],
  ['lanternhouse', 6, 12.6], ['spoolspinner', 6.6, 14.6], ['rivetpress', 6.5, 13.5],
  ['kitereel', 6, 13], ['kitereel', 14, 12], ['confettimortar', 6, 11.5],
  ['rivetpress', 14, 14], ['lanternhouse', 14, 13.5], ['rivetpress', 14, 10],
  ['kitereel', 22, 13], ['kitereel', 6, 14], ['kitereel', 14, 8],
  ['lanternhouse', 22, 12], ['confettimortar', 22, 13.8], ['rivetpress', 22, 14.5],
  ['rivetpress', 14, 7], ['rivetpress', 6, 8], ['rivetpress', 10, 9],
  ['confettimortar', 10, 12], ['rivetpress', 18, 11], ['rivetpress', 14, 6],
  ['rivetpress', 6, 6], ['rivetpress', 6.5, 14], ['rivetpress', 14, 11],
  ['rivetpress', 22, 8], ['rivetpress', 21.5, 14.5], ['rivetpress', 14, 14.5],
  // Extended Standard 30 / Endless placements on islands & terrace
  ['kitereel', 14, 5], ['kitereel', 8, 6.5], ['kitereel', 20, 6.5],
  ['rivetpress', 8, 7.5], ['rivetpress', 9.5, 6.5], ['rivetpress', 18.5, 6.5],
  ['rivetpress', 20.5, 7.5], ['confettimortar', 18, 13], ['rivetpress', 10, 14],
  ['rivetpress', 18, 14], ['kitereel', 10, 11], ['kitereel', 18, 10],
  ['rivetpress', 6, 18], ['rivetpress', 14, 18], ['rivetpress', 22, 18],
  ['rivetpress', 10, 18], ['rivetpress', 18, 18], ['kitereel', 12, 18],
  ['kitereel', 16, 18], ['confettimortar', 8, 18], ['confettimortar', 20, 18],
];

function summarizeDamageLines(lines) {
  const totals = new Map();
  for (const line of lines) {
    const idx = line.indexOf('TDV_DAMAGE');
    if (idx === -1) continue;
    const parts = line
      .slice(idx + 'TDV_DAMAGE'.length)
      .replace(/^[\s,]+/, '')
      .split(',')
      .map((s) => s.trim());
    if (parts.length < 4) continue;
    const name = parts[0];
    const dmg = Number(parts[1]) || 0;
    const kills = Number(parts[2]) || 0;
    const invested = Number(parts[3]) || 0;
    const cur = totals.get(name) ?? { count: 0, dmg: 0, kills: 0, invested: 0 };
    cur.count += 1;
    cur.dmg += dmg;
    cur.kills += kills;
    cur.invested += invested;
    totals.set(name, cur);
  }
  return totals;
}

async function runSkyfair(env, opening) {
  const plan = [
    ...(opening === 'mortar'
      ? [['springneedle',6.5,11.5], ['springneedle',21.5,11.5], ['confettimortar',14,13]]
      : [['rivetpress',6,12], ['springneedle',14,13], ['springneedle',21.5,11.5]]),
    ['lanternhouse',6,12.6], ['spoolspinner',6.6,14.6], ['rivetpress',6.5,13.5],
    ['kitereel',6,13], ['kitereel',14,12], ['confettimortar',6,11.5],
    ['rivetpress',14,14], ['lanternhouse',14,13.5], ['rivetpress',14,10],
    ['kitereel',22,13], ['kitereel',6,14], ['kitereel',14,8],
    ['lanternhouse',22,12], ['confettimortar',22,13.8], ['rivetpress',22,14.5],
    ['rivetpress',14,7], ['rivetpress',6,8], ['rivetpress',10,9],
    ['confettimortar',10,12], ['rivetpress',18,11], ['rivetpress',14,6],
    ['rivetpress',6,6], ['rivetpress',6.5,14], ['rivetpress',14,11],
    ['rivetpress',22,8], ['rivetpress',21.5,14.5], ['rivetpress',14,14.5],
  ];
  const id = 'td-skyfair-' + opening;
  const res = await runHeadlessTdMatch({
    scenarioId: id, label: 'Skyfair Quick 15 with ' + opening + ' opening',
    observerFileName: 'zzz_verify_td_skyfair.lua',
    observerLua: renderBalanceBotObserverLua(15, 120000, plan),
    modOptions: { ...SKYFAIR_OPTIONS, td_prep_mode: 'auto' },
    timeoutMs: 180000, env: { ...env, mapName: PIER_MAP.name },
  });
  const lines = res.infolog.split(/\r?\n/);
  const errors = scanInfologErrors(res.infolog);
  const summary = lines.find(line => line.includes('TDV_BALANCE_SUMMARY'));
  console.log(lines.filter(line => line.includes('TDV_WAVE:') || line.includes('TDV_STUCK')).join('\n'));
  console.log(summary ?? 'No Skyfair summary', errors.slice(0, 10));
  const ok = !res.timedOut && errors.length === 0 && summary?.includes('state=VICTORY') &&
    lines.some(line => line.includes('TDV_WAVE: wave=5 ') && line.includes('leaks=0'));
  return { id, ok, elapsedSec: res.elapsedSec };
}

function renderSkyfairSplitsObserverLua() {
  return `function gadget:GetInfo()
    return {
        name = "TD Verify Skyfair Splits Observer",
        desc = "Verifies Lantern evolution, splitting leak zero-bounty/zero-children, Grand Whale 2 Clamps + 4 Pips, and final child delaying victory.",
        author = "Within Reason",
        date = "2026",
        license = "GNU GPL, v2 or later",
        layer = 200,
        enabled = true,
    }
end

if not gadgetHandler:IsSyncedCode() then
    local speedSet = false
    function gadget:GameFrame(frame)
        if not speedSet and frame >= 1 then
            speedSet = true
            if Spring.SendCommands then
                Spring.SendCommands("setminspeed 200", "setmaxspeed 200")
            end
        end
    end
    return
end

local stage = "INIT"
local done = false
local stageFrame = 0
${evolutionObserverLua}
local leakTargetUid = nil
local leakHoldUid = nil
local leakMetalBefore = 0
local leakLivesBefore = 0
local leakLeaksBefore = 0
local leakPipSpawns = 0
local trackLeakPips = false

local whaleWaveStarted = false
local whaleIsolated = false
local whaleKilled = false
local whaleClampsCreated = 0
local whaleClampsKilled = 0
local whaleClampPipsCreated = 0
local whalePipUids = {}
local lastPipUid = nil
local delayHoldFrames = 0
local delayStateStayedActive = true

local function finish(frame, status)
    if done then return end
    done = true
    Spring.Echo(string.format("TDV_ALL_DONE status=%s frame=%d", tostring(status), frame))
    if Spring.Quit then Spring.Quit() end
end

local function clearTowers(td)
    local ids = {}
    for uid in pairs(td.towers or {}) do ids[#ids + 1] = uid end
    for i = 1, #ids do
        if Spring.ValidUnitID(ids[i]) then
            Spring.DestroyUnit(ids[i], false, true)
        end
    end
end

local function defNameOf(udid)
    local ud = UnitDefs and UnitDefs[udid]
    return ud and ud.name or ""
end

function gadget:UnitCreated(unitID, unitDefID, unitTeam)
    local td = GG and GG.TD
    if not td or unitTeam ~= (td.creepTeam or 1) then return end
    local name = defNameOf(unitDefID)
    if trackLeakPips and name == "zzz_skyfair_pip" then
        leakPipSpawns = leakPipSpawns + 1
    end
    if whaleIsolated then
        if name == "zzz_skyfair_clamp" then
            whaleClampsCreated = whaleClampsCreated + 1
        elseif name == "zzz_skyfair_pip" then
            whaleClampPipsCreated = whaleClampPipsCreated + 1
            whalePipUids[#whalePipUids + 1] = unitID
        end
    end
end

function gadget:UnitDestroyed(unitID, unitDefID, unitTeam)
    local td = GG and GG.TD
    if not td or unitTeam ~= (td.creepTeam or 1) then return end
    local name = defNameOf(unitDefID)
    if whaleIsolated then
        if name == "zzz_skyfair_grandwhale" then
            whaleKilled = true
        elseif name == "zzz_skyfair_clamp" then
            whaleClampsKilled = whaleClampsKilled + 1
        end
    end
end

function gadget:GameFrame(frame)
    if done or frame < 10 then return end
    local td = GG and GG.TD
    if not td or not td.arena then return end
    local curState = tostring(Spring.GetGameRulesParam("td_state") or "PREP")
    local curWave = tonumber(Spring.GetGameRulesParam("td_wave") or 0)
    local pTeam = td.playerTeam or 0

    if stage == "INIT" then
        -- 1. Lantern House can rank up, evolve and recover 75% of its total investment.
        local lx, lz = td.GridToWorld(14, 13)
        local lanternUid = td.BuildTower("zzz_skyfair_lanternhouse", lx, lz, 0)
        if lanternUid then
            lanternUid = checkEvolution(lanternUid)
            local expected = Spring.GetUnitRulesParam(lanternUid, "td_sell_refund")
            local mBefore = Spring.GetTeamResources(pTeam, "metal") or 0
            td.SellTower(lanternUid)
            local mAfter = Spring.GetTeamResources(pTeam, "metal") or 0
            Spring.Echo(string.format("TDV_SKYFAIR_LANTERN expected=%d refund=%d", expected, math.floor(mAfter - mBefore + 0.5)))
        end
        stage = "FAST_TO_W5"
        stageFrame = frame
        return
    end

    -- Fast-clear waves 1..4 so we reach Wave 5 (Twinpods)
    if stage == "FAST_TO_W5" then
        if curState == "PREP" and curWave < 5 then
            td.SendWaveNow()
            return
        end
        if curState == "WAVE_ACTIVE" and curWave < 5 then
            for uid in pairs(td.creeps or {}) do
                if Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) then
                    Spring.DestroyUnit(uid, false, false)
                end
            end
            return
        end
        if curState == "WAVE_ACTIVE" and curWave == 5 then
            -- Wait until at least one Twinpod and one other creep exist, so leaking the Twinpod does not end Wave 5
            local twinUid = nil
            local twinMeta = nil
            local holdUid = nil
            for uid, meta in pairs(td.creeps or {}) do
                if Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) then
                    if not twinUid and meta.defName == "zzz_skyfair_twinpod" then
                        twinUid = uid
                        twinMeta = meta
                    elseif uid ~= twinUid and not holdUid then
                        holdUid = uid
                    end
                end
            end
            if twinUid and twinMeta and holdUid then
                leakTargetUid = twinUid
                leakHoldUid = holdUid
                stage = "WAIT_LEAK_START"
                stageFrame = frame
            end
        end
        return
    end

    if stage == "WAIT_LEAK_START" then
        -- Destroy every creep EXCEPT leakTargetUid and leakHoldUid until only those 2 remain in td.creeps and queue has dispatched
        local aliveTotal = tonumber(Spring.GetGameRulesParam("td_creeps_alive") or 0)
        for uid in pairs(td.creeps or {}) do
            if uid ~= leakTargetUid and uid ~= leakHoldUid and Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) then
                Spring.DestroyUnit(uid, false, false)
            end
        end
        -- Hold leakHoldUid at spawn and leakTargetUid 240 elmos from exit until only those 2 remain
        if leakHoldUid and Spring.ValidUnitID(leakHoldUid) then
            local hMeta = td.creeps and td.creeps[leakHoldUid]
            local hLane = hMeta and td.arena.lanes[hMeta.laneId]
            if hLane then
                Spring.SetUnitPosition(leakHoldUid, hLane.spawn.x, hLane.spawn.z)
            end
        end
        if aliveTotal > 2 and leakTargetUid and Spring.ValidUnitID(leakTargetUid) then
            local meta = td.creeps and td.creeps[leakTargetUid]
            local lane = meta and td.arena.lanes[meta.laneId]
            if lane then
                Spring.SetUnitPosition(leakTargetUid, lane.exit.x - 240, lane.exit.z)
            end
            return
        end
        -- Now ONLY leakTargetUid and leakHoldUid remain! Snapshot metal, lives, leaks and let leakTargetUid walk into the exit!
        if leakTargetUid and Spring.ValidUnitID(leakTargetUid) then
            leakMetalBefore = tonumber(Spring.GetGameRulesParam("td_stats_total_metal_earned") or 0)
            leakLivesBefore = tonumber(Spring.GetGameRulesParam("td_lives") or 0)
            leakLeaksBefore = tonumber(Spring.GetGameRulesParam("td_stats_leaks") or 0)
            leakPipSpawns = 0
            trackLeakPips = true
            local meta = td.creeps and td.creeps[leakTargetUid]
            local lane = meta and td.arena.lanes[meta.laneId]
            if lane then
                meta.wpIndex = #lane.waypoints
                Spring.SetUnitPosition(leakTargetUid, lane.exit.x - 165, lane.exit.z)
                local ey = Spring.GetGroundHeight(lane.exit.x, lane.exit.z)
                Spring.GiveOrderToUnit(leakTargetUid, CMD.MOVE, { lane.exit.x, ey, lane.exit.z }, 0)
            end
            stage = "WAIT_LEAK_DONE"
            stageFrame = frame
        end
        return
    end

    if stage == "WAIT_LEAK_DONE" then
        if leakHoldUid and Spring.ValidUnitID(leakHoldUid) then
            local hMeta = td.creeps and td.creeps[leakHoldUid]
            local hLane = hMeta and td.arena.lanes[hMeta.laneId]
            if hLane then
                Spring.SetUnitPosition(leakHoldUid, hLane.spawn.x, hLane.spawn.z)
            end
        end
        local leaksNow = tonumber(Spring.GetGameRulesParam("td_stats_leaks") or 0)
        if leaksNow > leakLeaksBefore and frame >= stageFrame + 20 then
            trackLeakPips = false
            local metalAfter = tonumber(Spring.GetGameRulesParam("td_stats_total_metal_earned") or 0)
            local livesAfter = tonumber(Spring.GetGameRulesParam("td_lives") or 0)
            Spring.Echo(string.format(
                "TDV_SKYFAIR_LEAK leaksDelta=%d livesDelta=%d metalDelta=%d pipSpawns=%d",
                leaksNow - leakLeaksBefore,
                leakLivesBefore - livesAfter,
                metalAfter - leakMetalBefore,
                leakPipSpawns
            ))
            if leakHoldUid and Spring.ValidUnitID(leakHoldUid) then
                Spring.DestroyUnit(leakHoldUid, false, false)
            end
            stage = "FAST_TO_W15"
            stageFrame = frame
        elseif frame > stageFrame + 600 then
            Spring.Echo("TDV_SKYFAIR_LEAK timeout=true")
            finish(frame, "leak_timeout")
        end
        return
    end

    -- Fast-clear waves 5..14 so we reach Wave 15 (Grand Whale + Manta + 8 Carousels)
    if stage == "FAST_TO_W15" then
        if curState == "PREP" and curWave < 15 then
            td.SendWaveNow()
            return
        end
        if curState == "WAVE_ACTIVE" and curWave < 15 then
            for uid in pairs(td.creeps or {}) do
                if Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) then
                    Spring.DestroyUnit(uid, false, false)
                end
            end
            return
        end
        if curState == "WAVE_ACTIVE" and curWave == 15 then
            whaleWaveStarted = true
            -- Clear all non-Grand-Whale Wave 15 creeps (Manta, Carousels, their Twinpods/Pips) until ONLY the Grand Whale remains
            local whaleUid = nil
            for uid, meta in pairs(td.creeps or {}) do
                if meta.defName == "zzz_skyfair_grandwhale" then
                    whaleUid = uid
                elseif Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) then
                    Spring.DestroyUnit(uid, false, false)
                end
            end
            local aliveTotal = tonumber(Spring.GetGameRulesParam("td_creeps_alive") or 0)
            if whaleUid and aliveTotal == 1 and frame >= stageFrame + 180 then
                whaleIsolated = true
                -- Kill the Grand Whale cleanly so it splits into 2 Clamps!
                Spring.DestroyUnit(whaleUid, false, false)
                stage = "WAIT_CLAMPS"
                stageFrame = frame
            end
        end
        return
    end

    if stage == "WAIT_CLAMPS" then
        if whaleClampsCreated >= 2 and frame >= stageFrame + 5 then
            -- Kill both Clamps cleanly so each splits into 2 Pips (4 Pips total)!
            local clampUids = {}
            for uid, meta in pairs(td.creeps or {}) do
                if meta.defName == "zzz_skyfair_clamp" and Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) then
                    clampUids[#clampUids + 1] = uid
                end
            end
            for i = 1, #clampUids do
                Spring.DestroyUnit(clampUids[i], false, false)
            end
            stage = "WAIT_PIPS"
            stageFrame = frame
        elseif frame > stageFrame + 120 then
            Spring.Echo(string.format("TDV_SKYFAIR_WHALE clamps=%d pips=%d timeout=clamps", whaleClampsCreated, whaleClampPipsCreated))
            finish(frame, "clamps_timeout")
        end
        return
    end

    if stage == "WAIT_PIPS" then
        if whaleClampPipsCreated >= 4 and frame >= stageFrame + 5 then
            -- Kill 3 of the 4 Pips, leaving the single final child Pip alive!
            local alivePips = {}
            for uid, meta in pairs(td.creeps or {}) do
                if meta.defName == "zzz_skyfair_pip" and Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) then
                    alivePips[#alivePips + 1] = uid
                end
            end
            for i = 1, #alivePips - 1 do
                Spring.DestroyUnit(alivePips[i], false, false)
            end
            lastPipUid = alivePips[#alivePips]
            delayHoldFrames = 0
            delayStateStayedActive = true
            stage = "HOLD_FINAL_CHILD"
            stageFrame = frame
        elseif frame > stageFrame + 120 then
            Spring.Echo(string.format("TDV_SKYFAIR_WHALE clamps=%d pips=%d timeout=pips", whaleClampsCreated, whaleClampPipsCreated))
            finish(frame, "pips_timeout")
        end
        return
    end

    if stage == "HOLD_FINAL_CHILD" then
        delayHoldFrames = delayHoldFrames + 1
        if curState ~= "WAVE_ACTIVE" then
            delayStateStayedActive = false
        end
        if delayHoldFrames >= 45 then
            -- Now kill the final child Pip and confirm VICTORY triggers immediately!
            if lastPipUid and Spring.ValidUnitID(lastPipUid) then
                Spring.DestroyUnit(lastPipUid, false, false)
            end
            stage = "WAIT_VICTORY"
            stageFrame = frame
        end
        return
    end

    if stage == "WAIT_VICTORY" then
        if curState == "VICTORY" or frame >= stageFrame + 30 then
            Spring.Echo(string.format(
                "TDV_SKYFAIR_WHALE whaleKilled=%s clampsCreated=%d clampsKilled=%d clampPipsCreated=%d finalChildHeldActive=%s finalState=%s",
                tostring(whaleKilled), whaleClampsCreated, whaleClampsKilled, whaleClampPipsCreated,
                tostring(delayStateStayedActive), curState
            ))
            finish(frame, curState == "VICTORY" and "ok" or "no_victory")
        end
    end
end
`;
}

async function runSkyfairSplitsScenario(env) {
  const id = 'td-skyfair-splits';
  const res = await runHeadlessTdMatch({
    scenarioId: id,
    label: 'Skyfair Lantern Evolution, Splitting Leaks & Grand Whale Final-Child Verification',
    observerFileName: 'zzz_verify_td_skyfair_splits.lua',
    observerLua: renderSkyfairSplitsObserverLua(),
    modOptions: {
      ...SKYFAIR_OPTIONS,
      td_prep_mode: 'manual',
      td_start_metal: '50000',
      td_lives: '20',
    },
    timeoutMs: 120000,
    env: { ...env, mapName: PIER_MAP.name },
  });

  const lines = res.infolog.split(/\r?\n/);
  const errors = scanInfologErrors(res.infolog);
  let lantern = null;
  let leak = null;
  let whale = null;
  for (const line of lines) {
    if (line.includes('TDV_SKYFAIR_LANTERN ')) lantern = parseKeyValueLine(line, 'TDV_SKYFAIR_LANTERN ');
    else if (line.includes('TDV_SKYFAIR_LEAK ')) leak = parseKeyValueLine(line, 'TDV_SKYFAIR_LEAK ');
    else if (line.includes('TDV_SKYFAIR_WHALE ')) whale = parseKeyValueLine(line, 'TDV_SKYFAIR_WHALE ');
  }

  const failures = [];
  if (res.timedOut) failures.push('Timed out');
  if (errors.length > 0) failures.push(`${errors.length} infolog error(s)`);
  verifyEvolution(lines, 'zzz_skyfair_lanternhouse', failures);
  if (!lantern || !(Number(lantern.refund) > 90) || lantern.refund !== lantern.expected) {
    failures.push(`Lantern check failed: ${JSON.stringify(lantern)}`);
  }
  if (
    !leak ||
    Number(leak.leaksDelta) !== 1 ||
    Number(leak.livesDelta) !== 2 ||
    Number(leak.metalDelta) !== 0 ||
    Number(leak.pipSpawns) !== 0
  ) {
    failures.push(`Splitting leak check failed: ${JSON.stringify(leak)}`);
  }
  if (
    !whale ||
    whale.whaleKilled !== 'true' ||
    Number(whale.clampsCreated) !== 2 ||
    Number(whale.clampsKilled) !== 2 ||
    Number(whale.clampPipsCreated) !== 4 ||
    whale.finalChildHeldActive !== 'true' ||
    whale.finalState !== 'VICTORY'
  ) {
    failures.push(`Grand Whale split / final-child check failed: ${JSON.stringify(whale)}`);
  }

  console.log('  Lantern:', lantern);
  console.log('  Leak:', leak);
  console.log('  Grand Whale:', whale);
  if (failures.length > 0) {
    console.error(`  FAIL [${id}]:`, failures, errors.slice(0, 6));
  } else {
    console.log(`  PASS [${id}] (${res.elapsedSec}s)`);
  }
  return { id, ok: failures.length === 0, elapsedSec: res.elapsedSec };
}

async function runSkyfairNoAaScenario(env) {
  const noAaPlan = SKYFAIR_EXPANDED_PLAN
    .slice(0, 30)
    .filter(([name]) => name !== 'kitereel');
  const id = 'td-skyfair-no-aa';
  const res = await runHeadlessTdMatch({
    scenarioId: id,
    label: 'Skyfair Quick 15 No-AA Control (verifies neglecting air defense costs lives)',
    observerFileName: 'zzz_verify_td_skyfair_noaa.lua',
    observerLua: renderBalanceBotObserverLua(15, 120000, noAaPlan),
    modOptions: { ...SKYFAIR_OPTIONS, td_prep_mode: 'auto' },
    timeoutMs: 180000,
    env: { ...env, mapName: PIER_MAP.name },
  });
  const lines = res.infolog.split(/\r?\n/);
  const errors = scanInfologErrors(res.infolog);
  const waveLines = lines.filter((l) => l.includes('TDV_WAVE: '));
  const summaryLine = lines.find((l) => l.includes('TDV_BALANCE_SUMMARY '));
  const summary = summaryLine ? parseKeyValueLine(summaryLine, 'TDV_BALANCE_SUMMARY ') : null;
  const w7 = waveLines.map((l) => parseKeyValueLine(l, 'TDV_WAVE: ')).find((w) => w && Number(w.wave) === 7);
  const w8 = waveLines.map((l) => parseKeyValueLine(l, 'TDV_WAVE: ')).find((w) => w && Number(w.wave) === 8);

  console.log(waveLines.join('\n'));
  console.log(summaryLine ?? 'No summary', errors.slice(0, 6));

  const failures = [];
  if (res.timedOut) failures.push('Timed out');
  if (errors.length > 0) failures.push(`${errors.length} infolog error(s)`);
  if (!w7 || Number(w7.leaks) !== 0) failures.push(`Expected 0 leaks through wave 7, got ${JSON.stringify(w7)}`);
  if (!w8 || Number(w8.leaks) <= 0 || Number(w8.lives) >= 20) {
    failures.push(`Expected wave 8 air leak without AA, got ${JSON.stringify(w8)}`);
  }
  if (!summary || Number(summary.leaks) <= 0 || Number(summary.lives) >= 20) {
    failures.push(`Expected no-AA control to lose lives, got ${JSON.stringify(summary)}`);
  }
  if (failures.length > 0) console.error(`  FAIL [${id}]:`, failures);
  return { id, ok: failures.length === 0, elapsedSec: res.elapsedSec };
}

async function runSkyfairLongScenario(env, presetId, maxWaves, maxFrames) {
  const id = presetId === 'standard_30' ? 'td-skyfair-standard30' : 'td-skyfair-endless';
  const res = await runHeadlessTdMatch({
    scenarioId: id,
    label: `Skyfair ${presetId} Stress Playtest on Whaletail Pier`,
    observerFileName: `zzz_verify_${id.replace(/-/g, '_')}.lua`,
    observerLua: renderBalanceBotObserverLua(maxWaves, maxFrames, SKYFAIR_EXPANDED_PLAN),
    modOptions: {
      ...SKYFAIR_OPTIONS,
      td_wave_preset: presetId,
      td_prep_mode: 'auto',
    },
    timeoutMs: 300000,
    env: { ...env, mapName: PIER_MAP.name },
  });
  const lines = res.infolog.split(/\r?\n/);
  const errors = scanInfologErrors(res.infolog);
  const stuck = lines.filter((l) => l.includes('TDV_STUCK'));
  const waveLines = lines.filter((l) => l.includes('TDV_WAVE: '));
  const summaryLine = lines.find((l) => l.includes('TDV_BALANCE_SUMMARY '));
  const summary = summaryLine ? parseKeyValueLine(summaryLine, 'TDV_BALANCE_SUMMARY ') : null;
  const dmgTotals = summarizeDamageLines(lines);

  console.log(waveLines.join('\n'));
  console.log(summaryLine ?? 'No summary', errors.slice(0, 6));
  for (const [name, s] of [...dmgTotals.entries()].sort()) {
    const dpm = s.invested > 0 ? (s.dmg / s.invested).toFixed(1) : '0.0';
    console.log(`    ${name.padEnd(26)} cnt=${String(s.count).padStart(2)} inv=${String(Math.round(s.invested)).padStart(6)}M dmg=${String(Math.round(s.dmg)).padStart(9)} kills=${String(s.kills).padStart(4)} dmg/M=${dpm}`);
  }

  const failures = [];
  if (res.timedOut) failures.push('Timed out');
  if (errors.length > 0) failures.push(`${errors.length} infolog error(s)`);
  if (stuck.length > 0) failures.push(`${stuck.length} stuck creep(s)`);
  if (!summary) {
    failures.push('Missing TDV_BALANCE_SUMMARY');
  } else if (presetId === 'endless') {
    if (Number(summary.maxWaveSurvived) < 15) {
      failures.push(`Expected Endless to survive >= 15 waves, got ${summary.maxWaveSurvived}`);
    }
    if (summary.state !== 'DEFEAT' || Number(summary.lives) !== 0) {
      failures.push(`Expected Endless to eventually reach DEFEAT, got state=${summary.state} lives=${summary.lives}`);
    }
  } else {
    if (Number(summary.maxWaveSurvived) < 15) {
      failures.push(`Expected Standard 30 to survive >= 15 waves, got ${summary.maxWaveSurvived}`);
    }
    if (summary.state !== 'VICTORY' && summary.state !== 'DEFEAT') {
      failures.push(`Expected Standard 30 to terminate cleanly in VICTORY or DEFEAT, got ${summary.state}`);
    }
  }
  if (failures.length > 0) console.error(`  FAIL [${id}]:`, failures);
  return { id, ok: failures.length === 0, elapsedSec: res.elapsedSec };
}

async function runBalanceEndlessScenario(env, { maxWaves, maxFrames }) {
  const res = await runHeadlessTdMatch({
    scenarioId: 'td-balance-endless',
    label: 'Escalating-Difficulty Endless Survival Playtest (Smart Bot)',
    observerFileName: 'zzz_verify_td_balance.lua',
    observerLua: renderBalanceBotObserverLua(maxWaves, maxFrames),
    modOptions: {
      td_layout: 'serpentine',
      td_difficulty: 'normal',
      td_wave_preset: 'endless',
      td_prep_mode: 'auto',
      td_start_metal: '600',
      td_lives: '20',
      td_domains: 'standard,swarm,fast,armored,stealth,air,boss',
    },
    timeoutMs: 300_000,
    env,
  });

  const lines = res.infolog.split(/\r?\n/);
  const waves = [];
  let summary = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (line.includes('TDV_WAVE: ')) {
      const kv = parseKeyValueLine(line, 'TDV_WAVE: ');
      if (kv) {
        waves.push({
          wave: Number(kv.wave),
          domains: kv.domains ?? '',
          totalHp: Number(kv.totalHp),
          count: Number(kv.count),
          lives: Number(kv.lives),
          towers: Number(kv.towers),
          metal: Number(kv.metal),
          state: kv.state ?? '',
          kills: Number(kv.kills),
          leaks: Number(kv.leaks),
        });
      }
    } else if (line.includes('TDV_BALANCE_SUMMARY ')) {
      summary = parseKeyValueLine(line, 'TDV_BALANCE_SUMMARY ');
    }
  }

  const failures = [];
  if (res.spawnError) failures.push(`Failed to spawn spring-headless: ${res.spawnError.message}`);
  if (res.timedOut) failures.push('Timed out waiting for endless playtest to finish');
  if (!res.infolog.includes('TDV_ALL_DONE')) failures.push('Did not reach TDV_ALL_DONE');

  const errorLines = scanInfologErrors(res.infolog);
  if (errorLines.length > 0) {
    failures.push(`Found ${errorLines.length} Lua/engine error line(s) in infolog.txt`);
  }

  // Print per-wave table
  console.log('  Wave | Domains                   |   Total HP | Cnt | Lives | Twrs | Metal | Result');
  console.log('  -----+---------------------------+------------+-----+-------+------+-------+--------');
  for (const w of waves) {
    console.log(
      `  ${String(w.wave).padStart(4)} | ${w.domains.padEnd(25)} | ${String(w.totalHp).padStart(10)} | ${String(w.count).padStart(3)} | ${String(w.lives).padStart(5)} | ${String(w.towers).padStart(4)} | ${String(w.metal).padStart(5)} | ${w.state}`,
    );
  }

  if (!summary) {
    failures.push('Missing TDV_BALANCE_SUMMARY');
  } else {
    const maxSurvived = Number(summary.maxWaveSurvived);
    const defeatWave = Number(summary.defeatWave);
    const finalState = summary.state;

    // Assertion 1: Difficulty escalates strongly across rounds
    const w1 = waves.find((w) => w.wave === 1);
    const w10 = waves.find((w) => w.wave === 10);
    const wLast = waves[waves.length - 1];
    if (!w1 || !w10) {
      failures.push(`Missing wave 1 or wave 10 telemetry (recorded ${waves.length} waves)`);
    } else {
      if (!(w10.totalHp > w1.totalHp * 5)) {
        failures.push(
          `Expected Wave 10 totalHp (${w10.totalHp}) > 5x Wave 1 totalHp (${w1.totalHp})`,
        );
      }
      if (wLast && wLast.wave > 12 && !(wLast.totalHp > w10.totalHp * 2)) {
        failures.push(
          `Expected late Wave ${wLast.wave} totalHp (${wLast.totalHp}) > 2x Wave 10 totalHp (${w10.totalHp})`,
        );
      }
    }

    // Assertion 2: Smart defense survives early & mid rounds (clears Wave 10+)
    if (!(maxSurvived >= 10)) {
      failures.push(
        `Smart defense died too early: maxWaveSurvived=${maxSurvived} (expected >= 10, clearing Stealth, Air, and Boss 1)`,
      );
    }

    // Assertion 3: Escalating rounds ultimately break through to DEFEAT
    if (finalState !== 'DEFEAT' || Number(summary.lives) !== 0 || !(defeatWave >= 11)) {
      failures.push(
        `Expected smart defense to eventually reach DEFEAT (lives=0), got state=${finalState} lives=${summary.lives} defeatWave=${defeatWave} maxWaveSurvived=${maxSurvived}`,
      );
    }

    console.log(
      `  Summary: survived=${maxSurvived} defeatWave=${defeatWave} state=${finalState} lives=${summary.lives} towers=${summary.towers} kills=${summary.kills} leaks=${summary.leaks} totalMetal=${summary.totalMetalEarned}M @frame ${summary.frame}`,
    );
  }

  if (failures.length > 0) {
    console.error(`  FAIL [td-balance-endless] (${res.elapsedSec}s):`);
    for (const f of failures) console.error(`    - ${f}`);
    for (const e of errorLines.slice(0, 12)) console.error(`    [infolog] ${e}`);
    return {
      id: 'td-balance-endless',
      ok: false,
      elapsedSec: res.elapsedSec,
      failures,
      errorLines,
      waves,
      summary,
    };
  }

  console.log(`  PASS [td-balance-endless] (${res.elapsedSec}s)`);
  return {
    id: 'td-balance-endless',
    ok: true,
    elapsedSec: res.elapsedSec,
    failures: [],
    errorLines: [],
    waves,
    summary,
  };
}

// ---------------------------------------------------------------------------
// Scenario 3: td-ui-audit (Exhaustive Real BYAR .sdp Widget & Audio Audit)
// ---------------------------------------------------------------------------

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

function runUiAuditScenario(env) {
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

// ---------------------------------------------------------------------------
// Main CLI Entrypoint
// ---------------------------------------------------------------------------

async function runEvolutionScenario(env) {
  const id = 'td-evolutions';
  const towers = [...TD_BUILTIN_TOWERS.map(t => t.id), ...SKYFAIR_TOWERS];
  const result = await runHeadlessTdMatch({
    scenarioId: id,
    label: 'Classic and Skyfair evolution rigs, targeting and sales',
    observerFileName: 'zzz_verify_td_evolutions.lua',
    observerLua: fs.readFileSync(path.join(__dirname, 'verify-td-evolutions.lua'), 'utf8'),
    modOptions: {
      ...SKYFAIR_OPTIONS, td_enabled_towers: towers.join(','),
      td_start_metal: '500000', td_prep_mode: 'manual',
    },
    timeoutMs: 120000,
    env: { ...env, mapName: PIER_MAP.name },
  });
  const errors = scanInfologErrors(result.infolog);
  const checks = result.infolog.match(/TDV_MODEL .*/g) ?? [];
  const status = result.infolog.match(/TDV_EVOLUTIONS .*/)?.[0];
  for (const check of checks) console.log('  ' + check);
  console.log('  ' + (status ?? result.spawnError ?? 'Observer did not finish'));
  if (errors.length) console.error(errors.slice(0, 5));
  const ok = !result.timedOut && !errors.length && status === 'TDV_EVOLUTIONS PASS'
    && towers.every(id => checks.some(line => line.startsWith('TDV_MODEL ' + id + ' ')));
  return { id, ok, elapsedSec: result.elapsedSec };
}

async function runVersusScenario(env, count, loadTest = false) {
  const id = loadTest ? 'td-versus-load' : `td-versus-${count}`;
  // Substitute player identity lookups only in the test overlay. The verifier
  // remains a real spectator and never gets a production command bypass.
  const config = 'luarules/configs/zzz_td_versus.lua';
  const identities = `local Spring = setmetatable({
    GetPlayerList = function(team) return {11 + team} end,
    GetPlayerInfo = function(id)
      if id >= 11 and id < 11 + ${count} then return "Player" .. id, true, false, id - 11 end
      return Spring.GetPlayerInfo(id, false)
    end,
  }, {__index=Spring})
`;
  // Skip straight to a dense Endless wave in the observer archive only.
  const waves = 'luarules/gadgets/zzz_td_waves.lua';
  const overrides = loadTest ? [{
    path: waves,
    data: Buffer.from(fs.readFileSync(path.join(repoRoot, 'mutators/tower-defense', waves), 'utf8')
      .replace('local nextNum = currentWave + 1', 'local nextNum = 46')),
  }] : [];
  const result = await runHeadlessTdMatch({
    scenarioId: id,
    label: loadTest ? `Wave 46 with ${count} defenders` : `${count} independent defenders, ${count === 2 ? 'default settings' : 'sabotage enabled'}`,
    observerFileName: 'zzz_verify_td_versus.lua',
    observerLua: fs.readFileSync(path.join(__dirname, 'verify-td-versus.lua'), 'utf8'),
    extraZipEntries: [...overrides, {
      path: 'luarules/configs/verify-td-builder.lua',
      data: fs.readFileSync(path.join(__dirname, 'verify-td-builder.lua')),
    }, {
      path: config,
      data: Buffer.from(identities + fs.readFileSync(path.join(repoRoot, 'mutators/tower-defense', config), 'utf8')),
    }],
    modOptions: {
      td_layout: 'versus', td_variant: 'versus', td_wave_preset: 'endless',
      td_prep_mode: 'timed', td_lives: '4', td_start_metal: '2000',
      td_creep_team: String(count),
      maxunits: TD_VERSUS_MAX_UNITS,
      ...(loadTest ? { td_lives: '10000', td_verify_load: '1' } : {}),
      ...(count === 3 ? { td_tower_evolutions: '0' } : {}),
      td_team_lanes: Array.from({ length: count }, (_, i) => `${i}:${i + 1}`).join(','),
      ...(count === 2 ? {} : { td_sabotage: '1' }),
    },
    timeoutMs: loadTest ? 600000 : 60000,
    env,
  });
  const errors = scanInfologErrors(result.infolog);
  const status = result.infolog.match(/TDV_VERSUS .*/)?.[0];
  console.log('  ' + (status ?? result.spawnError ?? 'Observer did not finish'));
  if (errors.length) console.error(errors.slice(0, 5));
  const ok = !result.timedOut && !errors.length && !!status?.startsWith('TDV_VERSUS PASS');
  return { id, ok, elapsedSec: result.elapsedSec };
}

async function runStrategy(env, opts) {
  const { experiment } = await import('./td-experiment.mjs');
  const sky = opts.strategy.startsWith('sky');
  if (!['standard_30','endless'].includes(opts.preset) || !['normal','hard','insane'].includes(opts.difficulty))
    throw Error('Invalid trial preset or difficulty');
  if (!sky && (opts.preset !== 'endless' || opts.difficulty !== 'normal') && !['base','current'].includes(opts.variant))
    throw Error('Classic tuning trials require Normal Endless');
  const id = 'td-strategy-' + opts.strategy + '-' + opts.variant;
  const result = await runHeadlessTdMatch({
    scenarioId: id, label: id, observerFileName: 'zzz_verify_td_strategy.lua',
    ...experiment(repoRoot, opts),
    modOptions: {
      ...(sky ? SKYFAIR_OPTIONS : { td_layout: 'serpentine', td_creep_pack: 'builtin' }),
      td_wave_preset: opts.preset, td_difficulty: opts.difficulty, td_start_metal: '600',
      ...(opts.allPacks ? {td_creep_pack: 'all'} : {}),
      td_lives: '20', td_prep_mode: 'timed', td_prep_seconds: '20',
    },
    timeoutMs: 1200000, env: { ...env, mapName: sky ? PIER_MAP.name : env.mapName },
  });
  const errors = scanInfologErrors(result.infolog);
  for (const line of result.infolog.split('\n')) if (line.includes('TRIAL_')) console.log(line);
  if (errors.length) console.error(errors.slice(0, 5));
  if (result.timedOut) console.error('Inconclusive: timeout');
  const ok = !result.timedOut && !errors.length && result.infolog.includes('TRIAL_DONE ');
  return { id, ok, elapsedSec: result.elapsedSec };
}

async function main() {
  const argv = process.argv.slice(2);
  let keepSandbox = false;
  let requireEngine = false;
  let listScenarios = false;
  let maxWaves = 50;
  let maxFrames = 95_000;
  const trial = { strategy: 'mixed', variant: 'base', limit: 45, policy: 'none', preset: 'endless', difficulty: 'normal' };
  const rawFilters = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: npm run verify:td -- [scenario ...] [options]',
          '',
          'Scenarios:',
          '  td-strategy        Opt-in controlled trial (see docs/TD_BALANCE_PLAN.md)',
          '  td-versus-load     Stress one late Endless wave at full Versus capacity',
          '  td-versus          Two to sixteen isolated lanes, elimination and sabotage [alias: versus]',
          '  td-evolutions      Evolve, fire and sell all 21 tower models [alias: evolutions]',
          '  td-mechanics        Core TD mechanics in real spring-headless [alias: mechanics]',
          '  td-balance-endless  Smart bot endless survival balance playtest [alias: balance, endless]',
          '  td-skyfair         Whaletail Pier and both Skyfair openings [alias: skyfair]',
          '  td-ui-audit         Exhaustive real BYAR .sdp widget & audio audit [alias: ui, audit]',
          '',
          'Options:',
          '  --strategy <name>   entrance, late, central, spread, heavy, mixed, sale or sky',
          '  --variant <name>    Isolated strategy experiment (default: base)',
          '  --preset <name>     endless (default) or standard_30 for td-strategy',
          '  --difficulty <name> normal (default), hard or insane for td-strategy',
          '  --all-packs         Include Classic creeps in a Skyfair strategy trial',
          '  --policy <name>     Ability policy for Classic trials (none, fixed, ready)',
          '  --replay <path>     Approximate TD orders from a local Recoil v5 demo',
          '  --max-waves <N>     Safety wave cap for endless balance run (default: 50)',
          '  --max-frames <N>    Safety frame cap for endless balance run (default: 60000)',
          '  --keep-sandbox      Keep .test-sandbox/td-verify/<run> dirs after run',
          '  --require-engine    Exit 1 instead of 0 when local BAR is not installed',
        ].join('\n'),
      );
      process.exit(0);
    }
    if (arg === '--keep-sandbox') {
      keepSandbox = true;
      continue;
    }
    if (arg === '--require-engine') {
      requireEngine = true;
      continue;
    }
    if (arg === '--list-scenarios') {
      listScenarios = true;
      continue;
    }
    if (arg === '--all-packs') {
      trial.allPacks = true;
      continue;
    }
    if (['--strategy', '--variant', '--replay', '--policy', '--preset', '--difficulty'].includes(arg)) {
      if (!argv[i+1] || argv[i+1].startsWith('-')) throw Error('Missing value for ' + arg);
      trial[arg.slice(2)] = argv[++i];
      continue;
    }
    if (arg === '--max-waves') {
      trial.limit = Number(argv[i + 1]);
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n >= 10) maxWaves = Math.floor(n);
      continue;
    }
    if (arg === '--max-frames') {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n >= 3000) maxFrames = Math.floor(n);
      continue;
    }
    if (arg && !arg.startsWith('-')) {
      rawFilters.push(arg.trim().toLowerCase());
    }
  }

  const aliasMap = {
    skyfair: 'td-skyfair',
    'skyfair-mortar': 'td-skyfair-mortar',
    'skyfair-press': 'td-skyfair-press',
    'skyfair-splits': 'td-skyfair-splits',
    'skyfair-no-aa': 'td-skyfair-no-aa',
    'skyfair-30': 'td-skyfair-standard30',
    'skyfair-standard30': 'td-skyfair-standard30',
    'skyfair-endless': 'td-skyfair-endless',
    'skyfair-all': 'td-skyfair-all',
    versus: 'td-versus',
    mechanics: 'td-mechanics',
    evolutions: 'td-evolutions',
    balance: 'td-balance-endless',
    endless: 'td-balance-endless',
    ui: 'td-ui-audit',
    audit: 'td-ui-audit',
  };

  const skyfairCoreIds = [
    'td-skyfair-mortar',
    'td-skyfair-press',
    'td-skyfair-splits',
    'td-skyfair-no-aa',
  ];
  const versusIds = Array.from({ length: TD_VERSUS_MAX_PLAYERS - 1 }, (_, i) => `td-versus-${i + 2}`);
  const groupExpansions = {
    'td-versus': versusIds,
    'td-skyfair': skyfairCoreIds,
    'td-skyfair-all': [
      ...skyfairCoreIds,
      'td-skyfair-standard30',
      'td-skyfair-endless',
    ],
  };
  const individualIds = new Set([
    'td-strategy',
    'td-evolutions',
    'td-versus-load',
    ...versusIds,
    'td-mechanics',
    'td-balance-endless',
    'td-ui-audit',
    ...skyfairCoreIds,
    'td-skyfair-standard30',
    'td-skyfair-endless',
  ]);
  const defaultIds = ['td-mechanics', 'td-balance-endless', 'td-ui-audit', ...skyfairCoreIds, ...versusIds];

  let selected = defaultIds;
  if (rawFilters.length > 0) {
    const expanded = [];
    for (const raw of rawFilters) {
      const mapped = aliasMap[raw] ?? raw;
      if (groupExpansions[mapped]) {
        expanded.push(...groupExpansions[mapped]);
      } else if (individualIds.has(mapped)) {
        expanded.push(mapped);
      }
    }
    selected = [...new Set(expanded)];
    if (selected.length === 0) {
      console.error(`No matching scenarios for: ${rawFilters.join(', ')}`);
      process.exit(1);
    }
  }

  if (trial.allPacks && !trial.strategy.startsWith('sky')) throw Error('--all-packs requires a Skyfair strategy');
  if (listScenarios) {
    for (const id of selected) {
      console.log(id);
    }
    process.exit(0);
  }

  const barDataDir = resolveDefaultBarDataDir();
  const assetCacheDir = resolveAssetCacheDir();
  const modCatalog = new ModOptionsCatalogService({ barDataDir, assetCacheDir });
  const { engineVersion, gameType } = modCatalog.resolveDefaultGameAndEngine();
  const engineDir = resolveEngineDir(barDataDir, engineVersion);
  const headlessBin = path.join(engineDir, 'spring-headless');

  if (!fs.existsSync(barDataDir) || !fs.existsSync(headlessBin) || !gameType || gameType === 'byar:test') {
    const msg =
      `Local BAR installation or spring-headless not found (barDataDir="${barDataDir}", headless="${headlessBin}", gameType="${gameType}"). ` +
      'Install BAR locally to run headless Tower Defense verification.';
    if (requireEngine) {
      console.error(`ERROR: ${msg}`);
      process.exit(1);
    }
    console.log(`SKIP: ${msg}`);
    process.exit(0);
  }

  const skyfairOnly = selected.every((id) => id === 'td-evolutions' || id.startsWith('td-skyfair') ||
    (id === 'td-strategy' && trial.strategy.startsWith('sky')));
  const mapName = skyfairOnly
    ? PIER_MAP.name
    : findMapInstalled(barDataDir, assetCacheDir);
  if (!mapName) {
    const msg = `Required TD map "${TD_MAP_NAME}" (${TD_MAP_FILE_NAME}) not found in local BAR maps/.`;
    if (requireEngine) {
      console.error(`ERROR: ${msg}`);
      process.exit(1);
    }
    console.log(`SKIP: ${msg}`);
    process.exit(0);
  }

  const sandboxBaseDir = path.join(repoRoot, '.test-sandbox', 'td-verify');
  fs.mkdirSync(sandboxBaseDir, { recursive: true });

  const env = {
    barDataDir,
    assetCacheDir,
    engineDir,
    headlessBin,
    gameType,
    mapName,
    sandboxBaseDir,
    keepSandbox,
    nullAiVersion: detectNullAiVersion(engineDir),
  };

  console.log(`Tower Defense Headless Verification (${selected.length} scenario(s))`);
  console.log(`  Engine: ${engineVersion} | GameType: ${gameType} | Map: ${mapName}`);

  const results = [];
  for (const id of selected) {
    if (id === 'td-strategy') {
      results.push(await runStrategy(env, trial));
    } else if (id === 'td-versus-load') {
      results.push(await runVersusScenario(env, TD_VERSUS_MAX_PLAYERS, true));
    } else if (versusIds.includes(id)) {
      results.push(await runVersusScenario(env, Number(id.split('-').at(-1))));
    } else if (id === 'td-evolutions') {
      results.push(await runEvolutionScenario(env));
    } else if (id === 'td-mechanics') {
      results.push(await runMechanicsScenario(env));
    } else if (id === 'td-balance-endless') {
      results.push(await runBalanceEndlessScenario(env, { maxWaves, maxFrames }));
    } else if (id === 'td-skyfair-mortar') {
      results.push(await runSkyfair(env, 'mortar'));
    } else if (id === 'td-skyfair-press') {
      results.push(await runSkyfair(env, 'press'));
    } else if (id === 'td-skyfair-splits') {
      results.push(await runSkyfairSplitsScenario(env));
    } else if (id === 'td-skyfair-no-aa') {
      results.push(await runSkyfairNoAaScenario(env));
    } else if (id === 'td-skyfair-standard30') {
      results.push(await runSkyfairLongScenario(env, 'standard_30', 30, 180000));
    } else if (id === 'td-skyfair-endless') {
      results.push(await runSkyfairLongScenario(env, 'endless', maxWaves, 220000));
    } else if (id === 'td-ui-audit') {
      results.push(runUiAuditScenario(env));
    }
  }

  const failed = results.filter((r) => !r.ok);
  console.log('\n=== TD Verification Summary ===');
  for (const r of results) {
    console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.id}${r.elapsedSec ? ` (${r.elapsedSec}s)` : ''}`);
  }
  if (failed.length > 0) {
    console.error(`\n${failed.length}/${results.length} scenario(s) failed.`);
    process.exit(1);
  }
  console.log(`\nAll ${results.length}/${results.length} Tower Defense verification scenario(s) passed!`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
