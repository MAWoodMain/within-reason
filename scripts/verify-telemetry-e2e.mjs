#!/usr/bin/env node
/**
 * Live End-to-End Verification for Match Telemetry, Bug Reporting & Archive Bundle API.
 *
 * Runs real `spring-dedicated` + `spring-headless` + `createServerApp` strictly inside
 * `.test-sandbox/verify-telemetry-e2e-<timestamp>/` (leaving local BAR data dirs 100% untouched):
 *   1. Boots `createServerApp` on an ephemeral localhost port with temp archiveDir + adminToken.
 *   2. Builds the auto-injected `telemetry` mutator via `MutatorService` + tiny E2E driver overlay.
 *   3. Runs a live `MatchRunner` custom match with `spring-dedicated` + `spring-headless`:
 *      - Emits `!bug` chat command (PLAYER_CHAT -> `reports.jsonl`)
 *      - Emits `WR_REPORT:` LuaMsg from `gui_wr_bug_report.lua` (GAME_LUAMSG -> `reports.jsonl`)
 *      - Emits `WR_TELEMETRY:` LuaMsg from `zzz_wr_telemetry.lua` (GAME_LUAMSG -> `telemetry.json`)
 *      - Triggers `Spring.GameOver({ 0 })` and clean quit -> `.sdfz` + `dedicated-infolog.txt`
 *        + `script-sanitized.txt` (passwords `[REDACTED]`) + `meta.json` archived.
 *   4. Fetches `/api/admin/matches`, `/api/admin/matches/:id`, and `/api/admin/matches/:id/bundle.zip`
 *      using ONLY `Authorization: Bearer <token>` (zero cookies!) and verifies every artifact.
 *
 * Usage:
 *   npm run verify:telemetry
 *   npm run verify:telemetry -- --keep-sandbox --require-engine
 */

import crypto from 'node:crypto';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const serverDistRoot = path.join(repoRoot, 'server', 'dist', 'src');

if (!fs.existsSync(path.join(serverDistRoot, 'index.js'))) {
  console.error(
    'Server build output not found. Run `npm run build` (or `tsc -b shared server`) first.',
  );
  process.exit(1);
}

const { createServerApp } = await import(
  pathToFileURL(path.join(serverDistRoot, 'index.js')).href
);
const { MutatorService, TELEMETRY_FEATURE_ID } = await import(
  pathToFileURL(path.join(serverDistRoot, 'mutators', 'mutatorService.js')).href
);
const { buildDeterministicZip } = await import(
  pathToFileURL(path.join(serverDistRoot, 'mutators', 'zipBuilder.js')).href
);
const { ModOptionsCatalogService } = await import(
  pathToFileURL(path.join(serverDistRoot, 'catalog', 'modOptionsParser.js')).href
);
const {
  MatchRunner,
  resolveDefaultBarDataDir,
  resolveEngineDir,
} = await import(
  pathToFileURL(path.join(serverDistRoot, 'orchestrator', 'matchRunner.js')).href
);

function resolveAssetCacheDir() {
  return (
    process.env.WITHIN_REASON_CACHE_DIR?.trim() ||
    process.env.BAR_RESUME_CACHE_DIR?.trim() ||
    path.join(os.homedir(), '.within-reason', 'data')
  );
}

function resolveDedicatedBinary(engineDir) {
  const candidates = [
    process.env.BAR_DEDICATED_BIN?.trim(),
    path.join(repoRoot, 'engine-patch', 'build', 'spring-dedicated'),
    path.join(engineDir, 'spring-dedicated'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (fs.existsSync(resolved)) {
      return resolved;
    }
  }
  return candidates[0] ? path.resolve(candidates[0]) : '';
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

function findInstalledMap(barDataDir, assetCacheDir) {
  const mapDirs = [
    path.join(barDataDir, 'maps'),
    path.join(assetCacheDir, 'maps'),
  ].filter((d) => fs.existsSync(d));

  const files = [];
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

  const preferred = [
    { fileHint: /^full_metal_plate_1\.7\.sd[7z]$/i, springName: 'Full Metal Plate 1.7' },
    { fileHint: /^all_that_glitters_v2\.2\.3\.sd[7z]$/i, springName: 'All That Glitters v2.2.3' },
    { fileHint: /^comet_catcher_remake_1\.8\.sd[7z]$/i, springName: 'Comet Catcher Remake 1.8' },
    { fileHint: /^delta_siege_dry_v5\.7\.1\.sd[7z]$/i, springName: 'Delta Siege Dry v5.7.1' },
    { fileHint: /^rifted_v2\.sd[7z]$/i, springName: 'Rifted_V2' },
  ];
  for (const cand of preferred) {
    if (files.some((f) => cand.fileHint.test(f))) {
      return cand.springName;
    }
  }
  if (files.length > 0) {
    const first = files.sort()[0];
    return first.replace(/\.(sd7|sdz)$/i, '').replace(/_/g, ' ');
  }
  return null;
}

async function allocateFreeUdpPort() {
  const socket = dgram.createSocket('udp4');
  return new Promise((resolve, reject) => {
    socket.once('error', (err) => {
      try {
        socket.close();
      } catch {
        // ignore
      }
      reject(err);
    });
    socket.bind(0, '127.0.0.1', () => {
      const addr = socket.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      socket.close(() => {
        if (port > 0) resolve(port);
        else reject(new Error('Failed to allocate ephemeral UDP port'));
      });
    });
  });
}

function parseZipEntries(zipBuffer) {
  const LOCAL_FILE_HEADER_SIG = 0x04034b50;
  const CENTRAL_DIR_HEADER_SIG = 0x02014b50;
  const EOCD_SIG = 0x06054b50;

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
  const entries = new Map();
  let cursor = centralDirOffset;

  for (let i = 0; i < totalEntries; i += 1) {
    if (
      cursor + 46 > zipBuffer.length ||
      zipBuffer.readUInt32LE(cursor) !== CENTRAL_DIR_HEADER_SIG
    ) {
      throw new Error(`Invalid ZIP central directory header at offset ${cursor}`);
    }
    const method = zipBuffer.readUInt16LE(cursor + 10);
    const compressedSize = zipBuffer.readUInt32LE(cursor + 20);
    const uncompressedSize = zipBuffer.readUInt32LE(cursor + 24);
    const nameLen = zipBuffer.readUInt16LE(cursor + 28);
    const extraLen = zipBuffer.readUInt16LE(cursor + 30);
    const commentLen = zipBuffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(cursor + 42);
    const name = zipBuffer.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    if (
      localHeaderOffset + 30 > zipBuffer.length ||
      zipBuffer.readUInt32LE(localHeaderOffset) !== LOCAL_FILE_HEADER_SIG
    ) {
      throw new Error(`Invalid local file header for "${name}"`);
    }
    const localNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawPayload = zipBuffer.subarray(dataStart, dataStart + compressedSize);

    let data;
    if (method === 0) {
      data = rawPayload;
    } else if (method === 8) {
      data = zlib.inflateRawSync(rawPayload);
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for "${name}"`);
    }

    if (data.length !== uncompressedSize) {
      throw new Error(
        `ZIP size mismatch for "${name}": got ${data.length}, expected ${uncompressedSize}`,
      );
    }
    entries.set(name, data);
  }

  return entries;
}

function buildDriverWidgetLua() {
  return `function widget:GetInfo()
    return {
        name = "Within Reason Telemetry E2E Driver Widget",
        desc = "Ephemeral sandbox E2E driver triggering !bug chat and WR_REPORT submission",
        author = "Within Reason",
        date = "2026",
        license = "GNU GPL, v2 or later",
        layer = 1100,
        enabled = true,
    }
end

local sentChat = false
local sentReport = false
local sentQuit = false

function widget:GameFrame(frame)
    if not sentChat and frame >= 25 then
        sentChat = true
        if Spring.SendCommands then
            Spring.SendCommands("say !bug e2e chat test")
        end
    end

    if not sentReport and frame >= 35 then
        sentReport = true
        if WG and WG.WR_BugReport and type(WG.WR_BugReport.triggerSelfTest) == "function" then
            WG.WR_BugReport.triggerSelfTest({
                sampleError = "Error: E2E test simulated error",
                category = "balance",
                note = "e2e widget ping",
                submit = true,
            })
        end
    end

    if not sentQuit and frame >= 120 then
        sentQuit = true
        if Spring.SendCommands then
            Spring.SendCommands("quitforce")
        end
    end
end
`;
}

function buildDriverGadgetLua() {
  return `function gadget:GetInfo()
    return {
        name = "Within Reason Telemetry E2E Driver Gadget",
        desc = "Ephemeral sandbox E2E driver triggering WR_TELEMETRY, GameOver, and clean quit",
        author = "Within Reason",
        date = "2026",
        license = "GNU GPL, v2 or later",
        layer = 200,
        enabled = true,
    }
end

if gadgetHandler:IsSyncedCode() then
    local emittedTelemetry = false
    local triggeredGameOver = false

    function gadget:GameFrame(frame)
        if not emittedTelemetry and frame >= 45 then
            emittedTelemetry = true
            if GG and GG.WR_EmitTelemetry then
                local arr = GG.WR_JsonArray and GG.WR_JsonArray({}) or {}
                GG.WR_EmitTelemetry({
                    gameMode = "standard",
                    gameFrame = frame,
                    durationSec = math.floor(frame / 30),
                    outcome = "e2e_midmatch",
                    teamCount = 2,
                    customUnitsEnabled = arr,
                    customUnitsBuiltCount = 0,
                })
            end
        end

        if not triggeredGameOver and frame >= 75 then
            triggeredGameOver = true
            if Spring.GameOver then
                Spring.GameOver({ 0 })
            end
        end
    end
else
    local speedSet = false
    local quitSent = false

    function gadget:GameFrame(frame)
        if not speedSet and frame >= 1 then
            speedSet = true
            if Spring.SendCommands then
                Spring.SendCommands("setminspeed 20", "setmaxspeed 20")
            end
        end

        if not quitSent and frame >= 110 then
            quitSent = true
            if Spring.Quit then
                Spring.Quit()
            end
        end
    end
end
`;
}

function assert(cond, msg) {
  if (!cond) {
    throw new Error(msg);
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const coop = argv.includes('--td-coop');
  const preset = argv.includes('--endless') ? 'endless' : 'standard_30';
  let keepSandbox = false;
  let requireEngine = false;
  for (const arg of argv) {
    if (arg === '--keep-sandbox') keepSandbox = true;
    else if (arg === '--require-engine') requireEngine = true;
    else if (arg === '--help' || arg === '-h') {
      console.log('Usage: npm run verify:telemetry -- [--td-coop [--endless]] [--keep-sandbox] [--require-engine]');
      process.exit(0);
    }
  }

  const barDataDir = resolveDefaultBarDataDir();
  const assetCacheDir = resolveAssetCacheDir();
  const modCatalog = new ModOptionsCatalogService({ barDataDir, assetCacheDir });
  const { engineVersion, gameType } = modCatalog.resolveDefaultGameAndEngine();
  const engineDir = resolveEngineDir(barDataDir, engineVersion);
  const headlessBin = path.join(engineDir, 'spring-headless');
  const dedicatedBin = resolveDedicatedBinary(engineDir);

  if (
    !fs.existsSync(barDataDir) ||
    !fs.existsSync(headlessBin) ||
    !fs.existsSync(dedicatedBin) ||
    !gameType ||
    gameType === 'byar:test'
  ) {
    const msg =
      `Local BAR / Recoil binaries not found (barDataDir="${barDataDir}", headless="${headlessBin}", dedicated="${dedicatedBin}", gameType="${gameType}").`;
    if (requireEngine) {
      console.error(`ERROR: ${msg}`);
      process.exit(1);
    }
    console.log(`SKIP: ${msg}`);
    process.exit(0);
  }

  const mapName = findInstalledMap(barDataDir, assetCacheDir);
  if (!mapName) {
    const msg = 'No installed BAR map (.sd7/.sdz) found for E2E telemetry verification.';
    if (requireEngine) {
      console.error(`ERROR: ${msg}`);
      process.exit(1);
    }
    console.log(`SKIP: ${msg}`);
    process.exit(0);
  }

  const sandboxDir = path.join(
    repoRoot,
    '.test-sandbox',
    `verify-telemetry-e2e-${Date.now()}`,
  );
  const archiveDir = path.join(sandboxDir, 'archive');
  const sandboxCacheDir = path.join(sandboxDir, 'cache');
  const mutatorCacheDir = path.join(sandboxDir, 'mutator-cache');
  const runnerTmpDir = path.join(sandboxDir, 'runner-tmp');
  fs.mkdirSync(sandboxDir, { recursive: true });

  const playerSecret = 'e2e_secret_password_123';
  const adminToken = crypto.randomBytes(24).toString('hex');
  const hostSecret = crypto.randomBytes(24).toString('hex');

  let serverApp = null;
  let runner = null;
  let matchTimeout = null;

  try {
    const startMs = Date.now();
    const hostPort = await allocateFreeUdpPort();
    const nullAiVersion = detectNullAiVersion(engineDir);

    serverApp = createServerApp({
      hostSecret,
      adminToken,
      hostPort,
      hostIp: '127.0.0.1',
      barDataDir,
      assetCacheDir: sandboxCacheDir,
      engineDir,
      archiveDir,
      matchRunnerOptions: {
        barDataDir,
        assetCacheDir: sandboxCacheDir,
        engineDir,
        dedicatedBin,
        headlessBin,
        tempBaseDir: runnerTmpDir,
        startupTimeoutMs: 60_000,
        stopGraceMs: 4_000,
      },
    });

    await new Promise((resolve, reject) => {
      serverApp.server.once('error', reject);
      serverApp.server.listen(0, '127.0.0.1', resolve);
    });
    const addr = serverApp.server.address();
    const httpPort = typeof addr === 'object' && addr ? addr.port : 0;
    assert(httpPort > 0, 'Failed to bind ephemeral HTTP server port');
    const baseUrl = `http://127.0.0.1:${httpPort}`;

    console.log('=== Live Telemetry & Bug Reporting E2E Verification ===');
    console.log(`  Engine: ${engineVersion} | GameType: ${gameType} | Map: ${mapName}`);
    console.log(`  HTTP:   ${baseUrl} | UDP hostPort: ${hostPort}`);

    const mutatorSvc = new MutatorService({
      mutatorsDirs: [path.join(repoRoot, 'mutators')],
      cacheDir: mutatorCacheDir,
      quietDiagnostics: true,
    });
    const baseTelemetryMutator = coop
      ? mutatorSvc.buildModeArchiveForGameType('tower-defense', gameType, 'e2e-td', [], 'td')
      : mutatorSvc.buildStandardMutatorForGameType({
      featureIds: [TELEMETRY_FEATURE_ID],
      baseGameType: gameType,
      roomId: 'e2e-telemetry',
      gameMode: 'standard',
    });

    const driverGameName = 'Within Reason Telemetry E2E Driver';
    const driverGameVersion = 'e2e-v1';
    const driverGameType = `${driverGameName} ${driverGameVersion}`;
    const driverModInfo = [
      'return {',
      `    name = "${driverGameName}",`,
      `    version = "${driverGameVersion}",`,
      '    shortName = "BYAR",',
      '    mutator = "TelemetryE2E",',
      '    game = "Beyond All Reason",',
      '    shortGame = "BYAR",',
      '    modtype = 1,',
      '    depend = {',
      `        "${baseTelemetryMutator.spec.gameType}",`,
      '    },',
      '}',
      '',
    ].join('\n');

    const driverZip = buildDeterministicZip([
      { path: 'modinfo.lua', data: Buffer.from(driverModInfo, 'utf8') },
      ...(coop ? [] : [{
        path: 'luaui/widgets/gui_wr_e2e_driver.lua',
        data: Buffer.from(buildDriverWidgetLua(), 'utf8'),
      }]),
      {
        path: 'luarules/gadgets/zzz_wr_e2e_driver.lua',
        data: coop ? fs.readFileSync(path.join(__dirname, 'verify-td-coop.lua')) : Buffer.from(buildDriverGadgetLua(), 'utf8'),
      },
    ]);
    const driverArchivePath = path.join(sandboxDir, 'zzz_e2e_telemetry_driver.sdz');
    fs.writeFileSync(driverArchivePath, driverZip);

    runner = new MatchRunner({
      barDataDir,
      assetCacheDir: sandboxCacheDir,
      engineDir,
      dedicatedBin,
      headlessBin,
      tempBaseDir: runnerTmpDir,
      startupTimeoutMs: 60_000,
      stopGraceMs: 4_000,
      matchArchiveService: serverApp.matchArchiveService,
    });

    let archivedSummary = null;
    const stateHistory = [];
    const matchFinished = new Promise((resolve, reject) => {
      matchTimeout = setTimeout(() => {
        matchTimeout = null;
        const tel = runner.getTelemetry();
        reject(
          new Error(
            `Timed out after 90s waiting for live match completion (states=${stateHistory.join('->')}, recentLogs=${tel.recentLogs.slice(-8).join(' | ')})`,
          ),
        );
      }, 90_000);

      runner.on('state', (ev) => {
        stateHistory.push(ev.status);
        console.log(`  State:   ${ev.status}${ev.detail ? ` (${ev.detail})` : ''}`);
        if (ev.status === 'STOPPED') {
          if (matchTimeout) {
            clearTimeout(matchTimeout);
            matchTimeout = null;
          }
          resolve();
        } else if (ev.status === 'ERROR') {
          if (matchTimeout) {
            clearTimeout(matchTimeout);
            matchTimeout = null;
          }
          reject(new Error(`MatchRunner entered ERROR state: ${ev.matchError ?? ev.detail ?? 'unknown'}`));
        }
      });
    });
    matchFinished.catch(() => {});

    const second = {playerNum: 1, name: 'E2E_Partner', password: crypto.randomBytes(12).toString('hex')};
    const modOptions = coop ? {
      deathmode: 'neverend', globallos: '1', td_mode: '1', td_variant: 'coop',
      td_layout: 'serpentine', td_player_team: '0', td_creep_team: '1',
      td_start_metal: '600', td_prep_mode: 'manual', td_wave_preset: preset,
      tweakdefs9: Buffer.from((await import(pathToFileURL(path.join(serverDistRoot, 'rooms/tdTweakDefs.js')).href)).buildTdTweakDefs()).toString('base64'),
    } : {deathmode: 'com'};
    await runner.start({
      roomId: 'e2e-telemetry-room',
      mode: 'custom',
      engineVersion,
      mapName,
      gameType,
      hostPort,
      customHumanPlayerNums: coop ? [0, 1] : [0],
      deferCustomWorkersUntilHumanJoins: false,
      customMutatorArchives: [
        {
          fileName: baseTelemetryMutator.spec.fileName,
          archivePath: baseTelemetryMutator.archivePath,
          gameType: baseTelemetryMutator.spec.gameType,
        },
        {
          fileName: 'zzz_e2e_telemetry_driver.sdz',
          archivePath: driverArchivePath,
          gameType: driverGameType,
        },
      ],
      customWorkers: [
        ...(coop ? [{workerIndex: 1, ...second}] : []),
        {
          workerIndex: 0,
          playerNum: 0,
          name: 'E2E_Player',
          password: playerSecret,
        },
      ],
      customScriptInput: {
        mapName,
        gameType,
        startPosType: 0,
        players: [
          ...(coop ? [{...second, spectator:false, teamId:0}] : []),
          {
            playerNum: 0,
            name: 'E2E_Player',
            password: playerSecret,
            spectator: false,
            teamId: 0,
          },
        ],
        teams: [
          {
            teamId: 0,
            allyTeamId: 0,
            teamLeader: 0,
            rgbColor: [0.2, 0.65, 1.0],
            side: 'Armada',
            handicap: 0,
          },
          {
            teamId: 1,
            allyTeamId: 1,
            teamLeader: 0,
            rgbColor: [0.95, 0.22, 0.24],
            side: 'Cortex',
            handicap: 0,
          },
        ],
        allyTeams: [
          {
            allyTeamId: 0,
            startBox: { left: 0.05, top: 0.05, right: 0.45, bottom: 0.95 },
          },
          {
            allyTeamId: 1,
            startBox: { left: 0.55, top: 0.05, right: 0.95, bottom: 0.95 },
          },
        ],
        ais: [
          {
            aiIndex: 0,
            name: 'E2E_Bot',
            shortName: 'NullAI',
            version: nullAiVersion,
            hostPlayerNum: 0,
            teamId: 1,
          },
        ],
        modOptions,
      },
      archiveMetadata: {
        roomId: 'e2e-telemetry-room',
        roomMode: 'custom',
        gameMode: coop ? 'td' : 'standard',
        mapName,
        engineVersion,
        gameType: driverGameType,
        mutatorArchiveId: baseTelemetryMutator.spec.id,
        mutatorSha256: baseTelemetryMutator.spec.sha256,
        players: [
          ...(coop ? [{name:second.name,teamId:0,allyTeamId:0,isSpectator:false,isAi:false,faction:'Armada'}] : []),
          { name: 'E2E_Player', teamId: 0, allyTeamId: 0, isSpectator: false, isAi: false, faction: 'Armada' },
          { name: 'E2E_Bot', teamId: 1, allyTeamId: 1, isSpectator: false, isAi: true, aiShortName: 'NullAI', faction: 'Cortex' },
        ],
        modOptions,
      },
      onMatchArchived: (summary) => {
        archivedSummary = summary;
      },
    });

    await matchFinished;

    // 1. Verify Bearer-only auth enforcement (401 without token)
    const unauthRes = await fetch(`${baseUrl}/api/admin/matches`);
    assert(unauthRes.status === 401, `Expected 401 without Bearer token, got ${unauthRes.status}`);

    const authHeaders = { Authorization: `Bearer ${adminToken}` };

    // 2. GET /api/admin/matches (Bearer only, zero cookies!)
    const listRes = await fetch(`${baseUrl}/api/admin/matches`, { headers: authHeaders });
    assert(listRes.status === 200, `Expected 200 from GET /api/admin/matches, got ${listRes.status}`);
    const listBody = await listRes.json();
    assert(Array.isArray(listBody.matches) && listBody.matches.length >= 1, 'Expected >= 1 archived match');

    const meta = listBody.matches[0];
    if (coop) {
      const replay = await fetch(baseUrl + '/api/admin/matches/' + encodeURIComponent(meta.matchId) + '/replay', {headers:authHeaders});
      assert(replay.ok, 'Two-client replay unavailable');
      const text = zlib.gunzipSync(Buffer.from(await replay.arrayBuffer())).toString('latin1');
      assert(stateHistory.includes('LIVE'), 'Two clients did not reach LIVE');
      for (const id of [0, 1]) {
        for (const metal of [160, 490]) {
          const marker = 'TD_COOP_CHECK ' + id + ' built=2 wave=1 metal=' + metal + ';';
          assert(text.includes(marker), 'Shared team check failed: ' + text.match(/TD_COOP_CHECK [^;]{0,50};/g));
        }
      }
      console.log('PASS [TD two-client ' + preset + ']');
      return;
    }
    assert(meta.reportCount >= 2, `Expected reportCount >= 2, got ${meta.reportCount}`);
    assert(meta.hasReplay === true, `Expected hasReplay === true, got ${meta.hasReplay}`);
    assert(meta.hasTelemetry === true, `Expected hasTelemetry === true, got ${meta.hasTelemetry}`);
    assert(meta.hasInfolog === true, `Expected hasInfolog === true, got ${meta.hasInfolog}`);
    assert(meta.hasScript === true, `Expected hasScript === true, got ${meta.hasScript}`);

    // 3. GET /api/admin/matches/:matchId
    const detailRes = await fetch(
      `${baseUrl}/api/admin/matches/${encodeURIComponent(meta.matchId)}`,
      { headers: authHeaders },
    );
    assert(detailRes.status === 200, `Expected 200 from match detail, got ${detailRes.status}`);
    const detail = await detailRes.json();

    const chatReport = detail.reports.find((r) => r.source === 'chat' && r.category === 'bug');
    const uiReport = detail.reports.find((r) => r.source === 'ui' && r.category === 'balance');
    assert(chatReport, `Missing !bug chat report in detail.reports: ${JSON.stringify(detail.reports)}`);
    assert(
      chatReport.note.includes('e2e chat test'),
      `Unexpected chat report note: ${JSON.stringify(chatReport.note)}`,
    );
    assert(uiReport, `Missing WR_REPORT ui report in detail.reports: ${JSON.stringify(detail.reports)}`);
    assert(
      uiReport.note.includes('e2e widget ping'),
      `Unexpected ui report note: ${JSON.stringify(uiReport.note)}`,
    );
    assert(
      Array.isArray(uiReport.context?.recentErrors) &&
        uiReport.context.recentErrors.includes('Error: E2E test simulated error'),
      `Missing simulated error in uiReport.context.recentErrors: ${JSON.stringify(uiReport.context)}`,
    );
    assert(detail.telemetry !== null, 'Expected non-null detail.telemetry');
    assert(
      detail.telemetry.gameMode === 'standard',
      `Expected telemetry.gameMode="standard", got ${JSON.stringify(detail.telemetry.gameMode)}`,
    );

    // 4. GET /api/admin/matches/:matchId/bundle.zip
    const zipRes = await fetch(
      `${baseUrl}/api/admin/matches/${encodeURIComponent(meta.matchId)}/bundle.zip`,
      { headers: authHeaders },
    );
    assert(zipRes.status === 200, `Expected 200 from bundle.zip, got ${zipRes.status}`);
    const contentType = zipRes.headers.get('content-type') ?? '';
    assert(contentType.includes('application/zip'), `Expected application/zip content-type, got "${contentType}"`);
    const zipBuf = Buffer.from(await zipRes.arrayBuffer());
    const zipEntries = parseZipEntries(zipBuf);

    const requiredBundleFiles = [
      'meta.json',
      'match.sdfz',
      'reports.jsonl',
      'telemetry.json',
      'dedicated-infolog.txt',
      'script-sanitized.txt',
    ];
    for (const file of requiredBundleFiles) {
      assert(zipEntries.has(file), `bundle.zip missing "${file}" (has: ${[...zipEntries.keys()].join(', ')})`);
    }

    const replayBuf = zipEntries.get('match.sdfz');
    assert(replayBuf.length > 0, 'match.sdfz in bundle.zip is empty');
    const replayHeader = zlib.gunzipSync(replayBuf).subarray(0, 15).toString('utf8');
    assert(
      replayHeader.startsWith('spring demofile'),
      `Invalid .sdfz gzip header in bundle.zip: ${JSON.stringify(replayHeader)}`,
    );

    const scriptSanitized = zipEntries.get('script-sanitized.txt').toString('utf8');
    assert(
      scriptSanitized.includes('[REDACTED]'),
      'script-sanitized.txt does not contain [REDACTED]',
    );
    assert(
      !scriptSanitized.includes(playerSecret),
      'script-sanitized.txt leaked raw player password!',
    );

    const infologText = zipEntries.get('dedicated-infolog.txt').toString('utf8');
    assert(infologText.length > 0, 'dedicated-infolog.txt is empty');

    const reportsJsonl = zipEntries.get('reports.jsonl').toString('utf8').trim().split('\n');
    assert(reportsJsonl.length >= 2, `Expected >= 2 lines in reports.jsonl, got ${reportsJsonl.length}`);

    const telemetryJson = JSON.parse(zipEntries.get('telemetry.json').toString('utf8'));
    assert(telemetryJson.gameMode === 'standard', 'telemetry.json gameMode mismatch');

    const elapsedSec = ((Date.now() - startMs) / 1000).toFixed(1);
    console.log(`  Match:   ${meta.matchId} (archivedSummary=${archivedSummary ? 'yes' : 'no'})`);
    console.log(`  Reports: ${detail.reports.length} (chat !bug + ui WR_REPORT with recentErrors)`);
    console.log(`  Telem:   gameMode=${telemetryJson.gameMode} gameFrame=${telemetryJson.gameFrame ?? '?'} winner=${telemetryJson.winner ?? 'n/a'}`);
    console.log(`  Bundle:  ${zipBuf.length}B zip | match.sdfz=${replayBuf.length}B | script-sanitized=[REDACTED]`);
    console.log(`PASS [verify-telemetry-e2e] (${elapsedSec}s)`);
  } finally {
    if (matchTimeout) {
      clearTimeout(matchTimeout);
      matchTimeout = null;
    }
    if (runner) {
      await runner.stop().catch(() => {});
    }
    if (serverApp) {
      await serverApp.close().catch(() => {});
    }
    if (!keepSandbox) {
      fs.rmSync(sandboxDir, { recursive: true, force: true });
    } else {
      console.log(`  Sandbox preserved at: ${sandboxDir}`);
    }
  }
}

main().catch((err) => {
  console.error(`FAIL [verify-telemetry-e2e]: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
  process.exit(1);
});
