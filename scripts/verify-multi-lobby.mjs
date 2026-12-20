#!/usr/bin/env node
/**
 * Isolated Headless Recoil Multi-Lobby Concurrent Verification & Acceptance Harness.
 *
 * Runs real `spring-dedicated` + `spring-headless` + `createServerApp` strictly inside
 * `.test-sandbox/multi-lobby-verify/` (leaving local BAR data dirs 100% untouched):
 *   1. Boots `createServerApp` backed by real `createMatchRunnerController` on high
 *      ephemeral-safe UDP ports (defaulting to a free contiguous block >= 18452).
 *   2. Launches concurrent matches across distinct pool ports mixing Standard, MOBA,
 *      Tower Defense (and Replay Resume when a patched spring-dedicated + .sdfz fixture
 *      are available locally).
 *   3. Verifies `GET /api/rooms`, `GET /api/capacity`, `SERVER_POOL_FULL` overflow
 *      protection, distinct `hostPort`s in `GET /api/rooms/:id/launch`, `GET /api/admin/rooms`,
 *      live mid-match spectator joins reaching the exact target match on its assigned port,
 *      and per-room isolated demos, telemetry, bug reports, and post-game interviews.
 *   4. Stops all matches cleanly, confirms every port reservation returns exactly once
 *      (`inUse: 0, available: maxGameServers`), closes the server, and confirms zero stray
 *      `spring-dedicated` / `spring-headless` processes remain from the test run.
 *
 * Usage:
 *   npm run verify:multi-lobby
 *   npm run verify:multi-lobby -- --keep-sandbox --require-engine
 */

import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import WebSocket from 'ws';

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
const { MutatorService } = await import(
  pathToFileURL(path.join(serverDistRoot, 'mutators', 'mutatorService.js')).href
);
const { ModOptionsCatalogService } = await import(
  pathToFileURL(path.join(serverDistRoot, 'catalog', 'modOptionsParser.js')).href
);
const { parseSdfzBuffer } = await import(
  pathToFileURL(path.join(serverDistRoot, 'analyzer', 'sdfzParser.js')).href
);
const {
  resolveDefaultBarDataDir,
  resolveEngineDir,
} = await import(
  pathToFileURL(path.join(serverDistRoot, 'orchestrator', 'matchRunner.js')).href
);

function assert(cond, msg) {
  if (!cond) {
    throw new Error(msg);
  }
}

function resolveAmbientAssetCacheDir() {
  return (
    process.env.WITHIN_REASON_CACHE_DIR?.trim() ||
    process.env.BAR_RESUME_CACHE_DIR?.trim() ||
    path.join(os.homedir(), '.within-reason', 'data')
  );
}

function resolveGitCommonRepoRoot() {
  try {
    const commonDir = execFileSync('git', ['rev-parse', '--git-common-dir'], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (!commonDir) return null;
    const absCommon = path.resolve(repoRoot, commonDir);
    if (path.basename(absCommon) === '.git') {
      return path.dirname(absCommon);
    }
  } catch {
    // not a git worktree or git unavailable
  }
  return null;
}

function resolveDedicatedBinary(engineDir) {
  const gitCommonRoot = resolveGitCommonRepoRoot();
  const candidates = [
    process.env.BAR_DEDICATED_BIN?.trim(),
    path.join(repoRoot, 'engine-patch', 'build', 'spring-dedicated'),
    gitCommonRoot
      ? path.join(gitCommonRoot, 'engine-patch', 'build', 'spring-dedicated')
      : null,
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

function supportsResumeDemoFlag(dedicatedBin) {
  try {
    const out = execFileSync(dedicatedBin, ['--help'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 5_000,
    });
    return /-resume-demo\b/.test(out);
  } catch (err) {
    const combined = `${err?.stdout ?? ''}\n${err?.stderr ?? ''}`;
    return /-resume-demo\b/.test(combined);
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

function listInstalledMapFiles(barDataDir, ambientCacheDir) {
  const found = new Map();
  for (const dir of [path.join(barDataDir, 'maps'), path.join(ambientCacheDir, 'maps')]) {
    if (!fs.existsSync(dir)) continue;
    try {
      for (const entry of fs.readdirSync(dir)) {
        if (/\.(sd7|sdz)$/i.test(entry) && !found.has(entry.toLowerCase())) {
          found.set(entry.toLowerCase(), { fileName: entry, fullPath: path.join(dir, entry), dir });
        }
      }
    } catch {
      // ignore unreadable dir
    }
  }
  return found;
}

function pickStandardMap(mapFiles) {
  const preferred = [
    { file: 'all_that_glitters_v2.2.3.sd7', springName: 'All That Glitters v2.2.3' },
    { file: 'comet_catcher_remake_1.8.sd7', springName: 'Comet Catcher Remake 1.8' },
    { file: 'delta_siege_dry_v5.7.1.sd7', springName: 'Delta Siege Dry v5.7.1' },
    { file: 'full_metal_plate_1.7.sd7', springName: 'Full Metal Plate 1.7' },
  ];
  for (const cand of preferred) {
    const hit = mapFiles.get(cand.file);
    if (hit) {
      return { springName: cand.springName, ...hit };
    }
  }
  for (const hit of mapFiles.values()) {
    if (/^rifted_v2\./i.test(hit.fileName)) continue;
    return {
      springName: hit.fileName.replace(/\.(sd7|sdz)$/i, '').replace(/_/g, ' '),
      ...hit,
    };
  }
  return null;
}

async function findReplayFixture(engineVersion) {
  const searchDirs = [
    path.join(repoRoot, '.test-sandbox', 'fixtures'),
    path.join(repoRoot, 'server', 'tests', 'fixtures'),
    path.join(repoRoot, 'tests', 'fixtures'),
  ];
  for (const dir of searchDirs) {
    if (!fs.existsSync(dir)) continue;
    let entries;
    try {
      entries = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.sdfz')).sort();
    } catch {
      continue;
    }
    for (const file of entries) {
      const fullPath = path.join(dir, file);
      try {
        const buffer = fs.readFileSync(fullPath);
        const parsed = await parseSdfzBuffer(buffer);
        if (parsed.summary.engineVersion === engineVersion && parsed.summary.players.length > 0) {
          return { filePath: fullPath, fileName: file, buffer, parsed };
        }
      } catch {
        // skip incompatible or corrupt fixture
      }
    }
  }
  return null;
}

async function tryBindUdpPort(port) {
  const sock = dgram.createSocket('udp4');
  return new Promise((resolve) => {
    sock.once('error', () => {
      try {
        sock.close();
      } catch {
        // ignore
      }
      resolve(null);
    });
    sock.bind(port, '127.0.0.1', () => {
      resolve(sock);
    });
  });
}

async function allocateContiguousUdpPorts(count, startPort = 18452) {
  for (let base = startPort; base + count <= 60000; base += count) {
    const sockets = [];
    let ok = true;
    for (let i = 0; i < count; i += 1) {
      const sock = await tryBindUdpPort(base + i);
      if (!sock) {
        ok = false;
        break;
      }
      sockets.push(sock);
    }
    await Promise.all(
      sockets.map(
        (s) =>
          new Promise((res) => {
            try {
              s.close(() => res());
            } catch {
              res();
            }
          }),
      ),
    );
    if (ok) {
      return base;
    }
  }
  throw new Error(`Unable to find ${count} contiguous free UDP ports starting at ${startPort}`);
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

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages = [];
    let latestState = null;
    const waiters = [];

    ws.on('message', (raw) => {
      const parsed = JSON.parse(raw.toString('utf8'));
      messages.push(parsed);
      if (parsed.type === 'room_state' && parsed.state) {
        latestState = parsed.state;
      }
      for (let i = waiters.length - 1; i >= 0; i -= 1) {
        if (waiters[i].pred(parsed, latestState)) {
          const w = waiters.splice(i, 1)[0];
          clearTimeout(w.timer);
          w.resolve(parsed);
        }
      }
    });

    const waitFor = (pred, timeoutMs = 45_000, label = 'WS message') => {
      const existing = messages.find((m) => pred(m, latestState));
      if (existing) {
        return Promise.resolve(existing);
      }
      return new Promise((res, rej) => {
        const timer = setTimeout(() => {
          const idx = waiters.findIndex((w) => w.resolve === res);
          if (idx !== -1) waiters.splice(idx, 1);
          rej(
            new Error(
              `Timed out after ${timeoutMs}ms waiting for ${label} (lastStatus=${latestState?.matchStatus ?? 'none'}, matchError=${latestState?.matchError ?? 'none'})`,
            ),
          );
        }, timeoutMs);
        waiters.push({ pred, resolve: res, timer });
      });
    };

    const waitNext = (pred, timeoutMs = 45_000, label = 'next WS message') =>
      new Promise((res, rej) => {
        const timer = setTimeout(() => {
          const idx = waiters.findIndex((w) => w.resolve === res);
          if (idx !== -1) waiters.splice(idx, 1);
          rej(
            new Error(
              `Timed out after ${timeoutMs}ms waiting for ${label} (lastStatus=${latestState?.matchStatus ?? 'none'}, matchError=${latestState?.matchError ?? 'none'})`,
            ),
          );
        }, timeoutMs);
        waiters.push({ pred, resolve: res, timer });
      });

    ws.once('open', () =>
      resolve({
        ws,
        messages,
        getLatestState: () => latestState,
        waitFor,
        waitNext,
      }),
    );
    ws.once('error', reject);
  });
}

function buildSandboxMutatorsDir(repoMutatorsDir, targetDir) {
  fs.mkdirSync(targetDir, { recursive: true });
  for (const entry of fs.readdirSync(repoMutatorsDir, { withFileTypes: true })) {
    if (entry.name === 'features') continue;
    fs.symlinkSync(
      path.join(repoMutatorsDir, entry.name),
      path.join(targetDir, entry.name),
      entry.isDirectory() ? 'dir' : 'file',
    );
  }
  const srcFeatures = path.join(repoMutatorsDir, 'features');
  const dstFeatures = path.join(targetDir, 'features');
  fs.mkdirSync(dstFeatures, { recursive: true });
  for (const entry of fs.readdirSync(srcFeatures, { withFileTypes: true })) {
    const srcPath = path.join(srcFeatures, entry.name);
    const dstPath = path.join(dstFeatures, entry.name);
    if (entry.name === 'telemetry') {
      fs.cpSync(srcPath, dstPath, { recursive: true });
      const probeDir = path.join(dstPath, 'luaui', 'widgets');
      fs.mkdirSync(probeDir, { recursive: true });
      fs.writeFileSync(
        path.join(probeDir, 'gui_wr_multi_lobby_probe.lua'),
        buildProbeWidgetLua(),
        'utf8',
      );
    } else {
      fs.symlinkSync(srcPath, dstPath, entry.isDirectory() ? 'dir' : 'file');
    }
  }
}

function buildProbeWidgetLua() {
  return `function widget:GetInfo()
    return {
        name = "Within Reason Multi-Lobby Probe",
        desc = "Isolated sandbox multi-lobby E2E probe emitting room-tagged chat, WR_REPORT, and WR_TELEMETRY",
        author = "Within Reason",
        date = "2026",
        license = "GNU GPL, v2 or later",
        layer = 1150,
        enabled = true,
    }
end

local HOST_TO_ROOM = {
    StdHost = { tag = "std", mode = "standard" },
    MobaHost = { tag = "moba", mode = "moba" },
    TdHost = { tag = "td", mode = "td" },
}

local TAG = nil
local MODE = nil
local speedSet = false
local sentChat = false
local sentReport = false
local sentTelemetry = false
local loggedReady = false

function widget:Initialize()
    local myId = Spring.GetMyPlayerID and Spring.GetMyPlayerID()
    local myName = (myId ~= nil and Spring.GetPlayerInfo) and select(1, Spring.GetPlayerInfo(myId, false)) or ""
    local cfg = HOST_TO_ROOM[myName]
    if not cfg then
        widgetHandler:RemoveWidget(self)
        return
    end
    TAG = cfg.tag
    MODE = cfg.mode
    Spring.Echo("[MULTI_LOBBY_PROBE] INIT room=" .. TAG .. " player=" .. tostring(myName))
end

function widget:GameFrame(frame)
    if not TAG then
        return
    end

    if not speedSet and frame >= 1 then
        speedSet = true
        if Spring.SendCommands then
            Spring.SendCommands("setminspeed 8", "setmaxspeed 8")
        end
    end

    if not sentChat and frame >= 20 then
        sentChat = true
        if Spring.SendCommands then
            Spring.SendCommands("say !bug room=" .. TAG .. " chat-report")
        end
    end

    if not sentReport and frame >= 30 then
        sentReport = true
        if WG and WG.WR_BugReport and type(WG.WR_BugReport.triggerSelfTest) == "function" then
            WG.WR_BugReport.triggerSelfTest({
                sampleError = "Error: multi-lobby simulated error room=" .. TAG,
                category = "balance",
                note = "widget-report room=" .. TAG,
                submit = true,
            })
        else
            Spring.Echo("[MULTI_LOBBY_PROBE] WARN WG.WR_BugReport missing room=" .. TAG)
        end
    end

    if not sentTelemetry and frame >= 40 then
        sentTelemetry = true
        if Spring.SendLuaRulesMsg then
            local dur = math.floor(frame / 30)
            local payload = string.format(
                'WR_TELEMETRY:{"gameMode":"%s","gameFrame":%d,"durationSec":%d,"outcome":"multi_lobby_probe_%s","teamCount":2,"customUnitsEnabled":[],"customUnitsBuiltCount":0}',
                MODE,
                frame,
                dur,
                TAG
            )
            Spring.SendLuaRulesMsg(payload)
        end
    end

    if not loggedReady and frame >= 55 then
        loggedReady = true
        Spring.Echo("[MULTI_LOBBY_PROBE] READY room=" .. TAG .. " frame=" .. tostring(frame))
    end
end
`;
}

async function spawnHeadlessClient({
  label,
  clientDir,
  barDataDir,
  sandboxCacheDir,
  engineDir,
  headlessBin,
  baseUrl,
  memberToken,
  launchPayload,
  probeWidgetLua,
}) {
  fs.mkdirSync(path.join(clientDir, 'games'), { recursive: true });
  fs.mkdirSync(path.join(clientDir, 'cache', 'paths'), { recursive: true });

  // Mount read-only BAR data dirs (never writing into barDataDir)
  for (const dirName of ['maps', 'packages', 'pool', 'rapid']) {
    const barSrc = path.join(barDataDir, dirName);
    const cacheSrc = path.join(sandboxCacheDir, dirName);
    const dst = path.join(clientDir, dirName);
    if (dirName === 'maps' && fs.existsSync(cacheSrc)) {
      fs.mkdirSync(dst, { recursive: true });
      for (const srcRoot of [barSrc, cacheSrc]) {
        if (!fs.existsSync(srcRoot)) continue;
        for (const entry of fs.readdirSync(srcRoot)) {
          const target = path.join(dst, entry);
          if (!fs.existsSync(target)) {
            fs.symlinkSync(path.join(srcRoot, entry), target);
          }
        }
      }
    } else if (fs.existsSync(barSrc)) {
      fs.symlinkSync(barSrc, dst, 'dir');
    }
  }

  for (const name of ['AI', 'base', 'fonts', 'luaui.lua', 'cmdcolors.txt', 'ctrlpanel.txt']) {
    const src = path.join(engineDir, name);
    if (fs.existsSync(src)) {
      const stat = fs.statSync(src);
      fs.symlinkSync(src, path.join(clientDir, name), stat.isDirectory() ? 'dir' : 'file');
    }
  }

  // Copy-seed ArchiveCache*.lua into the isolated client cache so startup is fast
  const barCacheDir = path.join(barDataDir, 'cache');
  if (fs.existsSync(barCacheDir)) {
    for (const entry of fs.readdirSync(barCacheDir)) {
      if (/^ArchiveCache.*\.lua$/i.test(entry)) {
        fs.copyFileSync(
          path.join(barCacheDir, entry),
          path.join(clientDir, 'cache', entry),
        );
      }
    }
  }

  // Download required mutators via authenticated HTTP endpoint
  const mutators = Array.isArray(launchPayload.mutators) ? launchPayload.mutators : [];
  for (const mut of mutators) {
    const dlUrl = `${baseUrl}${mut.downloadUrl}${mut.downloadUrl.includes('?') ? '&' : '?'}token=${encodeURIComponent(memberToken)}`;
    const dlRes = await fetch(dlUrl);
    assert(
      dlRes.status === 200,
      `[${label}] Failed to download mutator ${mut.fileName} (${dlUrl}): HTTP ${dlRes.status}`,
    );
    const buf = Buffer.from(await dlRes.arrayBuffer());
    assert(buf.length > 0, `[${label}] Downloaded empty mutator ${mut.fileName}`);
    fs.writeFileSync(path.join(clientDir, 'games', mut.fileName), buf);
  }

  if (probeWidgetLua) {
    const widgetDir = path.join(clientDir, 'LuaUI', 'Widgets');
    fs.mkdirSync(widgetDir, { recursive: true });
    fs.writeFileSync(
      path.join(widgetDir, 'gui_wr_multi_lobby_probe.lua'),
      probeWidgetLua,
      'utf8',
    );
  }

  fs.writeFileSync(
    path.join(clientDir, 'springsettings.cfg'),
    [
      'LogFlush = 1',
      'VSync = 0',
      'RecordDemo = 0',
      'LuaUI = 1',
      'InitialNetworkTimeout = 120',
      'NetworkTimeout = 120',
      'ReconnectTimeout = 120',
      '',
    ].join('\n'),
    'utf8',
  );

  const scriptPath = path.join(clientDir, 'script.txt');
  fs.writeFileSync(
    scriptPath,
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

  const logs = [];
  const proc = spawn(
    headlessBin,
    ['--isolation-dir', clientDir, '--write-dir', clientDir, '--nocolor', scriptPath],
    {
      cwd: clientDir,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  const onData = (chunk) => {
    for (const rawLine of chunk.toString('utf8').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (line) {
        logs.push(line);
        if (logs.length > 300) {
          logs.shift();
        }
      }
    }
  };
  proc.stdout?.on('data', onData);
  proc.stderr?.on('data', onData);

  return {
    label,
    clientDir,
    proc,
    pid: proc.pid,
    logs,
    readCombinedLogs() {
      let infolog = '';
      try {
        infolog = fs.readFileSync(path.join(clientDir, 'infolog.txt'), 'utf8');
      } catch {
        // ignore if not written yet
      }
      return `${logs.join('\n')}\n${infolog}`;
    },
  };
}

async function terminateProcess(proc, graceMs = 2_500) {
  if (!proc || proc.pid === undefined || proc.exitCode !== null || proc.signalCode !== null) {
    return;
  }
  const pid = proc.pid;
  await new Promise((resolve) => {
    let settled = false;
    let killTimer = null;
    let hardTimer = null;
    const done = () => {
      if (settled) return;
      settled = true;
      if (killTimer) clearTimeout(killTimer);
      if (hardTimer) clearTimeout(hardTimer);
      resolve();
    };
    proc.once('exit', done);
    killTimer = setTimeout(() => {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        done();
        return;
      }
      hardTimer = setTimeout(done, 1_500);
    }, graceMs);
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      done();
    }
  });
}

function isPidAlive(pid) {
  if (!pid || !Number.isInteger(pid)) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code !== 'ESRCH';
  }
}

function findStraySandboxProcesses(sandboxDir) {
  const stray = [];
  if (process.platform !== 'linux' || !fs.existsSync('/proc')) {
    return stray;
  }
  const normSandbox = path.resolve(sandboxDir);
  for (const entry of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(entry)) continue;
    const pid = Number(entry);
    if (pid === process.pid) continue;
    try {
      const raw = fs.readFileSync(`/proc/${pid}/cmdline`);
      if (!raw || raw.length === 0) continue;
      const cmdline = raw.toString('utf8').replace(/\0+/g, ' ').trim();
      if (
        cmdline.includes(normSandbox) &&
        /(spring-dedicated|spring-headless)/i.test(cmdline)
      ) {
        stray.push({ pid, cmdline });
      }
    } catch {
      // process exited or unreadable
    }
  }
  return stray;
}

async function waitForCondition(fn, timeoutMs, intervalMs, label) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const val = await fn();
      if (val) return val;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(
    `Timed out after ${timeoutMs}ms waiting for ${label}${lastErr ? ` (last error: ${lastErr.message})` : ''}`,
  );
}

async function main() {
  const argv = process.argv.slice(2);
  let keepSandbox = false;
  let requireEngine = false;
  for (const arg of argv) {
    if (arg === '--keep-sandbox') keepSandbox = true;
    else if (arg === '--require-engine') requireEngine = true;
    else if (arg === '--help' || arg === '-h') {
      console.log('Usage: npm run verify:multi-lobby -- [--keep-sandbox] [--require-engine]');
      process.exit(0);
    }
  }

  const barDataDir = resolveDefaultBarDataDir();
  const ambientCacheDir = resolveAmbientAssetCacheDir();
  const modCatalog = new ModOptionsCatalogService({
    barDataDir,
    assetCacheDir: ambientCacheDir,
  });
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

  const installedMaps = listInstalledMapFiles(barDataDir, ambientCacheDir);
  const stdMap = pickStandardMap(installedMaps);
  const mobaMap = installedMaps.get('rifted_v2.sd7');
  const tdMap = installedMaps.get('full_metal_plate_1.7.sd7');

  if (!stdMap || !mobaMap || !tdMap) {
    const missing = [
      !stdMap ? 'standard map' : null,
      !mobaMap ? 'Rifted_V2 (rifted_v2.sd7)' : null,
      !tdMap ? 'Full Metal Plate 1.7 (full_metal_plate_1.7.sd7)' : null,
    ].filter(Boolean);
    const msg = `Missing installed local BAR map(s) for multi-lobby verification: ${missing.join(', ')}.`;
    if (requireEngine) {
      console.error(`ERROR: ${msg}`);
      process.exit(1);
    }
    console.log(`SKIP: ${msg}`);
    process.exit(0);
  }

  const hasResumeFlag = supportsResumeDemoFlag(dedicatedBin);
  const replayFixture = hasResumeFlag ? await findReplayFixture(engineVersion) : null;
  const includeResume = Boolean(hasResumeFlag && replayFixture);
  const maxGameServers = includeResume ? 4 : 3;

  const sandboxDir = path.join(
    repoRoot,
    '.test-sandbox',
    'multi-lobby-verify',
    `run-${Date.now()}`,
  );
  const archiveDir = path.join(sandboxDir, 'archive');
  const sandboxCacheDir = path.join(sandboxDir, 'cache');
  const mutatorCacheDir = path.join(sandboxDir, 'mutator-cache');
  const runnerTmpDir = path.join(sandboxDir, 'runner-tmp');
  const clientsDir = path.join(sandboxDir, 'clients');
  fs.mkdirSync(sandboxDir, { recursive: true });
  fs.mkdirSync(sandboxCacheDir, { recursive: true });

  // If any required map came from ambientCacheDir rather than barDataDir, expose it
  // read-only via symlink inside sandboxCacheDir/maps so we never write to ambient dirs.
  for (const mapHit of [stdMap, mobaMap, tdMap]) {
    if (path.resolve(mapHit.dir) !== path.resolve(path.join(barDataDir, 'maps'))) {
      const dstMaps = path.join(sandboxCacheDir, 'maps');
      fs.mkdirSync(dstMaps, { recursive: true });
      const linkPath = path.join(dstMaps, mapHit.fileName);
      if (!fs.existsSync(linkPath)) {
        fs.symlinkSync(mapHit.fullPath, linkPath, 'file');
      }
    }
  }

  const hostSecret = crypto.randomBytes(24).toString('hex');
  const adminToken = crypto.randomBytes(24).toString('hex');
  const adminHeaders = { Authorization: `Bearer ${adminToken}` };

  let serverApp = null;
  const openSockets = [];
  const spawnedClients = [];
  let serverClosed = false;

  try {
    const startMs = Date.now();
    const basePort = await allocateContiguousUdpPorts(maxGameServers, 18452);
    const nullAiVersion = detectNullAiVersion(engineDir);

    const sandboxMutatorsDir = path.join(sandboxDir, 'mutators');
    buildSandboxMutatorsDir(path.join(repoRoot, 'mutators'), sandboxMutatorsDir);

    const mutatorService = new MutatorService({
      mutatorsDirs: [sandboxMutatorsDir],
      cacheDir: mutatorCacheDir,
      quietDiagnostics: true,
    });

    serverApp = createServerApp({
      hostSecret,
      adminToken,
      hostPort: basePort,
      maxGameServers,
      hostIp: '127.0.0.1',
      barDataDir,
      assetCacheDir: sandboxCacheDir,
      engineDir,
      archiveDir,
      mutatorService,
      authRateLimiterOptions: {
        failDelayMs: 0,
        globalLockoutSteps: [],
        perIpLockoutSteps: [],
      },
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
    const wsBaseUrl = `ws://127.0.0.1:${httpPort}`;

    console.log('=== Isolated Headless Recoil Multi-Lobby Concurrent Verification ===');
    console.log(
      `  Engine:   ${engineVersion} | GameType: ${gameType} | Dedicated: ${path.basename(dedicatedBin)} (resume=${includeResume ? 'yes' : 'no'})`,
    );
    console.log(
      `  Server:   ${baseUrl} | UDP Pool: ${basePort}..${basePort + maxGameServers - 1} (maxGameServers=${maxGameServers})`,
    );
    console.log(`  Sandbox:  ${sandboxDir}`);

    // Initial capacity must be completely free
    const capInit = await (await fetch(`${baseUrl}/api/capacity`)).json();
    assert(
      capInit.total === maxGameServers &&
        capInit.inUse === 0 &&
        capInit.available === maxGameServers &&
        capInit.basePort === basePort &&
        capInit.maxPort === basePort + maxGameServers - 1,
      `Unexpected initial /api/capacity: ${JSON.stringify(capInit)}`,
    );

    // ------------------------------------------------------------------
    // 1. Create concurrent rooms across Standard, MOBA, TD (+ Resume)
    // ------------------------------------------------------------------
    const rooms = [];

    const createCustomRoom = async ({ tag, title, passcode, hostName, gameMode, mapName, extraBody }) => {
      const res = await fetch(`${baseUrl}/api/rooms/custom`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-host-secret': hostSecret,
        },
        body: JSON.stringify({
          title,
          passcode,
          hostName,
          gameMode,
          ...(mapName ? { mapName } : {}),
          ...(extraBody ?? {}),
        }),
      });
      assert(res.status === 201, `Create ${tag} room failed: HTTP ${res.status} ${await res.clone().text()}`);
      const created = await res.json();
      const wsConn = await connectWs(
        `${wsBaseUrl}/ws?room=${encodeURIComponent(created.roomId)}&token=${encodeURIComponent(created.hostToken)}`,
      );
      openSockets.push(wsConn.ws);
      await wsConn.waitFor((m) => m.type === 'room_state', 10_000, `${tag} initial room_state`);
      return {
        tag,
        roomMode: 'custom',
        expectedGameMode: gameMode,
        title,
        passcode,
        hostName,
        roomId: created.roomId,
        hostToken: created.hostToken,
        memberId: created.memberId,
        wsConn,
        assignedPort: null,
        launchPayload: null,
        humanClient: null,
        spectator: null,
        matchId: null,
      };
    };

    rooms.push(
      await createCustomRoom({
        tag: 'std',
        title: 'Multi-Lobby Standard',
        passcode: 'pass-std-secret',
        hostName: 'StdHost',
        gameMode: 'standard',
        mapName: stdMap.springName,
        extraBody: {
          startPosType: 0,
          bots: [
            {
              allyTeamId: 1,
              aiShortName: 'NullAI',
              aiVersion: nullAiVersion,
              aiKind: 'skirmish',
            },
          ],
        },
      }),
    );

    rooms.push(
      await createCustomRoom({
        tag: 'moba',
        title: 'Multi-Lobby MOBA',
        passcode: 'pass-moba-secret',
        hostName: 'MobaHost',
        gameMode: 'moba',
        mapName: 'Rifted_V2',
        extraBody: {
          bots: [
            {
              allyTeamId: 1,
              aiShortName: 'NullAI',
              aiVersion: nullAiVersion,
              aiKind: 'lua',
              lane: 'mid',
            },
          ],
        },
      }),
    );

    rooms.push(
      await createCustomRoom({
        tag: 'td',
        title: 'Multi-Lobby TD',
        passcode: 'pass-td-secret',
        hostName: 'TdHost',
        gameMode: 'td',
      }),
    );

    if (includeResume) {
      const form = new FormData();
      form.set(
        'replay',
        new Blob([new Uint8Array(replayFixture.buffer)], { type: 'application/gzip' }),
        replayFixture.fileName,
      );
      form.set('title', 'Multi-Lobby Resume');
      form.set('passcode', 'pass-resume-secret');
      form.set('hostName', 'ResumeHost');
      form.set('targetFrame', '300');

      const res = await fetch(`${baseUrl}/api/rooms`, {
        method: 'POST',
        headers: { 'x-host-secret': hostSecret },
        body: form,
      });
      assert(res.status === 201, `Create resume room failed: HTTP ${res.status} ${await res.clone().text()}`);
      const created = await res.json();
      const wsConn = await connectWs(
        `${wsBaseUrl}/ws?room=${encodeURIComponent(created.roomId)}&token=${encodeURIComponent(created.hostToken)}`,
      );
      openSockets.push(wsConn.ws);
      await wsConn.waitFor((m) => m.type === 'room_state', 10_000, 'resume initial room_state');

      const claimWait = wsConn.waitNext(
        (m) =>
          m.type === 'room_state' &&
          m.state.slots.some((s) => s.playerNum === 0 && s.claimedByMemberId === created.memberId),
        10_000,
        'resume claim_slot',
      );
      wsConn.ws.send(JSON.stringify({ type: 'claim_slot', playerNum: 0 }));
      await claimWait;

      rooms.push({
        tag: 'resume',
        roomMode: 'resume',
        expectedGameMode: 'standard',
        title: 'Multi-Lobby Resume',
        passcode: 'pass-resume-secret',
        hostName: 'ResumeHost',
        roomId: created.roomId,
        hostToken: created.hostToken,
        memberId: created.memberId,
        wsConn,
        assignedPort: null,
        launchPayload: null,
        humanClient: null,
        spectator: null,
        matchId: null,
      });
    }

    // ------------------------------------------------------------------
    // 2. Start every match concurrently & verify rising capacity + distinct ports
    // ------------------------------------------------------------------
    const assignedPorts = new Set();
    for (let i = 0; i < rooms.length; i += 1) {
      const room = rooms[i];
      const waitingPromise = room.wsConn.waitNext(
        (m) =>
          (m.type === 'match_status' &&
            (m.status === 'WAITING_FOR_CLIENTS' || m.status === 'ERROR')) ||
          m.type === 'error',
        60_000,
        `${room.tag} WAITING_FOR_CLIENTS`,
      );
      room.wsConn.ws.send(JSON.stringify({ type: 'start_match' }));
      const msg = await waitingPromise;
      assert(
        msg.type === 'match_status' && msg.status === 'WAITING_FOR_CLIENTS',
        `Room ${room.tag} failed to enter WAITING_FOR_CLIENTS: ${JSON.stringify(msg)}`,
      );

      const cap = await (await fetch(`${baseUrl}/api/capacity`)).json();
      assert(
        cap.inUse === i + 1 && cap.available === maxGameServers - (i + 1),
        `Expected capacity inUse=${i + 1} after starting ${room.tag}, got ${JSON.stringify(cap)}`,
      );

      const launchRes = await fetch(
        `${baseUrl}/api/rooms/${encodeURIComponent(room.roomId)}/launch?token=${encodeURIComponent(room.hostToken)}`,
      );
      assert(launchRes.status === 200, `GET /launch for ${room.tag} failed: HTTP ${launchRes.status}`);
      const launch = await launchRes.json();
      assert(
        launch.hostIp === '127.0.0.1' &&
          Number.isInteger(launch.hostPort) &&
          launch.hostPort >= basePort &&
          launch.hostPort <= basePort + maxGameServers - 1,
        `Unexpected launch host/port for ${room.tag}: ${JSON.stringify(launch)}`,
      );
      assert(
        !assignedPorts.has(launch.hostPort),
        `Duplicate UDP port ${launch.hostPort} assigned to ${room.tag}!`,
      );
      assignedPorts.add(launch.hostPort);
      room.assignedPort = launch.hostPort;
      room.launchPayload = launch;
      console.log(
        `  Started:  [${room.tag}] roomId=${room.roomId} mode=${room.roomMode}/${room.expectedGameMode} udpPort=${room.assignedPort} capacity=${cap.inUse}/${cap.total}`,
      );
    }

    assert(
      assignedPorts.size === rooms.length,
      `Expected ${rooms.length} distinct UDP ports, got ${assignedPorts.size}`,
    );

    // ------------------------------------------------------------------
    // 3. Verify SERVER_POOL_FULL rejection when pool is exhausted
    // ------------------------------------------------------------------
    const overflow = await createCustomRoom({
      tag: 'overflow',
      title: 'Multi-Lobby Overflow',
      passcode: '',
      hostName: 'OverflowHost',
      gameMode: 'standard',
      mapName: stdMap.springName,
    });
    const overflowErrPromise = overflow.wsConn.waitNext(
      (m) => m.type === 'error' || m.type === 'match_status',
      10_000,
      'overflow SERVER_POOL_FULL',
    );
    overflow.wsConn.ws.send(JSON.stringify({ type: 'start_match' }));
    const overflowMsg = await overflowErrPromise;
    assert(
      overflowMsg.type === 'error' && overflowMsg.code === 'SERVER_POOL_FULL',
      `Expected SERVER_POOL_FULL for overflow room, got ${JSON.stringify(overflowMsg)}`,
    );
    const delOverflow = await fetch(`${baseUrl}/api/rooms/${encodeURIComponent(overflow.roomId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${overflow.hostToken}` },
    });
    assert(delOverflow.status === 200, `Failed to close overflow room: HTTP ${delOverflow.status}`);
    overflow.wsConn.ws.close();

    // ------------------------------------------------------------------
    // 4. Connect real isolated spring-headless human clients to all custom rooms
    // ------------------------------------------------------------------
    const customRooms = rooms.filter((r) => r.roomMode === 'custom');
    for (const room of customRooms) {
      const clientDir = path.join(clientsDir, `${room.tag}-human`);
      const client = await spawnHeadlessClient({
        label: `${room.tag}-human`,
        clientDir,
        barDataDir,
        sandboxCacheDir,
        engineDir,
        headlessBin,
        baseUrl,
        memberToken: room.hostToken,
        launchPayload: room.launchPayload,
        probeWidgetLua: null,
      });
      room.humanClient = client;
      spawnedClients.push(client);
    }

    // Wait for ALL custom matches to reach LIVE concurrently!
    await Promise.all(
      customRooms.map(async (room) => {
        await room.wsConn.waitFor(
          (m, state) =>
            (m.type === 'match_status' && (m.status === 'LIVE' || m.status === 'ERROR')) ||
            state?.matchStatus === 'LIVE' ||
            state?.matchStatus === 'ERROR',
          90_000,
          `${room.tag} LIVE`,
        );
        const st = room.wsConn.getLatestState();
        assert(
          st?.matchStatus === 'LIVE',
          `Room ${room.tag} did not stay LIVE (status=${st?.matchStatus}, error=${st?.matchError ?? 'none'})`,
        );
        console.log(`  Live:     [${room.tag}] reached LIVE on UDP port ${room.assignedPort}`);
      }),
    );

    // ------------------------------------------------------------------
    // 5. Verify GET /api/rooms & GET /api/admin/rooms while all matches run concurrently
    // ------------------------------------------------------------------
    const publicRoomsRes = await fetch(`${baseUrl}/api/rooms`);
    assert(publicRoomsRes.status === 200, `GET /api/rooms failed: HTTP ${publicRoomsRes.status}`);
    const publicRoomsRaw = await publicRoomsRes.text();
    for (const room of rooms) {
      assert(!publicRoomsRaw.includes(room.passcode), `GET /api/rooms leaked passcode for ${room.tag}!`);
      assert(!publicRoomsRaw.includes(room.hostToken), `GET /api/rooms leaked hostToken for ${room.tag}!`);
    }
    const publicRoomsData = JSON.parse(publicRoomsRaw);
    assert(
      publicRoomsData.rooms.length === rooms.length,
      `Expected ${rooms.length} public rooms, got ${publicRoomsData.rooms.length}`,
    );
    assert(
      publicRoomsData.capacity.inUse === maxGameServers &&
        publicRoomsData.capacity.available === 0,
      `Unexpected public rooms capacity: ${JSON.stringify(publicRoomsData.capacity)}`,
    );

    const adminRoomsRes = await fetch(`${baseUrl}/api/admin/rooms`, { headers: adminHeaders });
    assert(adminRoomsRes.status === 200, `GET /api/admin/rooms failed: HTTP ${adminRoomsRes.status}`);
    const adminRoomsData = await adminRoomsRes.json();
    assert(
      adminRoomsData.rooms.length === rooms.length &&
        adminRoomsData.capacity.inUse === maxGameServers &&
        adminRoomsData.capacity.available === 0,
      `Unexpected /api/admin/rooms summary: ${JSON.stringify(adminRoomsData.capacity)}`,
    );
    const adminPorts = new Set();
    for (const room of rooms) {
      const entry = adminRoomsData.rooms.find((r) => r.roomId === room.roomId);
      assert(entry, `Missing room ${room.roomId} (${room.tag}) in /api/admin/rooms`);
      assert(
        entry.assignedPort === room.assignedPort,
        `Port mismatch in /api/admin/rooms for ${room.tag}: got ${entry.assignedPort}, expected ${room.assignedPort}`,
      );
      assert(
        entry.processCount >= 1,
        `Expected processCount >= 1 for ${room.tag}, got ${entry.processCount}`,
      );
      if (room.tag === 'std') {
        assert(
          entry.processCount >= 2,
          `Expected std room (with NullAI skirmish worker) to report processCount >= 2, got ${entry.processCount}`,
        );
      }
      assert(entry.matchStartedAt !== null, `Expected non-null matchStartedAt for ${room.tag}`);
      adminPorts.add(entry.assignedPort);
    }
    assert(adminPorts.size === rooms.length, 'Expected distinct ports in /api/admin/rooms');
    console.log(
      `  AdminAPI: verified ${adminRoomsData.rooms.length} active rooms with distinct ports [${[...adminPorts].sort((a, b) => a - b).join(', ')}]`,
    );

    // ------------------------------------------------------------------
    // 6. Live Spectator Join on TWO distinct active rooms (Standard & TD)
    // ------------------------------------------------------------------
    const spectatorTargets = customRooms.filter((r) => r.tag === 'std' || r.tag === 'td');
    for (const room of spectatorTargets) {
      const specName = `Spec_${room.tag}`;
      const joinRes = await fetch(
        `${baseUrl}/api/rooms/${encodeURIComponent(room.roomId)}/join`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            passcode: room.passcode,
            displayName: specName,
            asSpectator: true,
          }),
        },
      );
      assert(
        joinRes.status === 200,
        `Live spectator join to ${room.tag} failed: HTTP ${joinRes.status} ${await joinRes.clone().text()}`,
      );
      const joined = await joinRes.json();
      assert(joined.joinedAsSpectator === true, `Expected joinedAsSpectator=true for ${specName}`);

      const specSlot = joined.state.slots.find((s) => s.claimedByMemberId === joined.memberId);
      assert(specSlot && specSlot.mode === 'spectator', `Missing spectator slot for ${specName}`);

      const specLaunchRes = await fetch(
        `${baseUrl}/api/rooms/${encodeURIComponent(room.roomId)}/launch?token=${encodeURIComponent(joined.joinToken)}`,
      );
      assert(specLaunchRes.status === 200, `Spectator /launch for ${room.tag} failed: HTTP ${specLaunchRes.status}`);
      const specLaunch = await specLaunchRes.json();
      assert(
        specLaunch.hostPort === room.assignedPort,
        `Spectator /launch returned port ${specLaunch.hostPort}, expected room ${room.tag} port ${room.assignedPort}`,
      );
      assert(
        specLaunch.myPlayerName === specName,
        `Expected spectator launch myPlayerName="${specName}", got "${specLaunch.myPlayerName}"`,
      );

      const specClient = await spawnHeadlessClient({
        label: `${room.tag}-spec`,
        clientDir: path.join(clientsDir, `${room.tag}-spec`),
        barDataDir,
        sandboxCacheDir,
        engineDir,
        headlessBin,
        baseUrl,
        memberToken: joined.joinToken,
        launchPayload: specLaunch,
        probeWidgetLua: null,
      });
      spawnedClients.push(specClient);
      room.spectator = {
        name: specName,
        playerNum: specSlot.playerNum,
        token: joined.joinToken,
        password: specLaunch.myPasswd,
        client: specClient,
      };
    }

    // Confirm each live spectator actually connected to its own dedicated server!
    await Promise.all(
      spectatorTargets.map(async (room) => {
        await waitForCondition(
          async () => {
            const res = await fetch(
              `${baseUrl}/api/rooms/${encodeURIComponent(room.roomId)}?token=${encodeURIComponent(room.hostToken)}`,
            );
            if (res.status !== 200) return false;
            const { state } = await res.json();
            const connected = state.matchTelemetry?.connectedPlayerNums ?? [];
            return connected.includes(room.spectator.playerNum);
          },
          45_000,
          300,
          `live spectator ${room.spectator.name} (playerNum=${room.spectator.playerNum}) to connect to ${room.tag} on port ${room.assignedPort}`,
        );
        console.log(
          `  Spectate: [${room.tag}] live spectator ${room.spectator.name} connected on UDP port ${room.assignedPort} (playerNum=${room.spectator.playerNum})`,
        );
      }),
    );

    // ------------------------------------------------------------------
    // 7. Wait for all custom rooms' probe widgets to finish emitting reports & telemetry
    // ------------------------------------------------------------------
    await Promise.all(
      customRooms.map(async (room) => {
        const marker = `[MULTI_LOBBY_PROBE] READY room=${room.tag} `;
        try {
          await waitForCondition(
            () => {
              if (room.humanClient.proc.exitCode !== null) {
                throw new Error(
                  `${room.tag}-human exited early with code ${room.humanClient.proc.exitCode}: ${room.humanClient.logs.slice(-10).join(' | ')}`,
                );
              }
              return room.humanClient.readCombinedLogs().includes(marker);
            },
            60_000,
            250,
            `${room.tag} probe widget READY marker`,
          );
        } catch (err) {
          const diag = room.humanClient
            .readCombinedLogs()
            .split(/\r?\n/)
            .filter((l) => /MULTI_LOBBY_PROBE|TD_UI_AUDIT|Bug Reporter|Removed widget|GameFrame|Error/i.test(l))
            .slice(-25);
          throw new Error(
            `${err instanceof Error ? err.message : String(err)}\n  [${room.tag}-human diag]:\n    ${diag.join('\n    ')}`,
          );
        }
        console.log(`  Probed:   [${room.tag}] emitted !bug chat, WR_REPORT, and WR_TELEMETRY`);
      }),
    );

    // Brief settle so any in-flight Autohost UDP datagrams flush before stopping
    await new Promise((r) => setTimeout(r, 1_500));

    // ------------------------------------------------------------------
    // 8. Stop all matches cleanly & verify port pool returns to 0/N
    // ------------------------------------------------------------------
    await Promise.all(spawnedClients.map((c) => terminateProcess(c.proc, 2_500)));

    await Promise.all(
      rooms.map(async (room) => {
        const stoppedPromise = room.wsConn.waitFor(
          (_m, state) => state?.matchStatus === 'STOPPED',
          30_000,
          `${room.tag} STOPPED`,
        );
        room.wsConn.ws.send(JSON.stringify({ type: 'stop_match' }));
        await stoppedPromise;
      }),
    );

    // Wait briefly for cleanup_complete callbacks to finish releasing all port reservations
    const capAfterStop = await waitForCondition(
      async () => {
        const cap = await (await fetch(`${baseUrl}/api/capacity`)).json();
        return cap.inUse === 0 && cap.available === maxGameServers ? cap : null;
      },
      15_000,
      150,
      `capacity to return to inUse=0, available=${maxGameServers}`,
    );
    assert(
      serverApp.serverPool.listReservations().length === 0,
      'Expected serverPool.listReservations() to be empty after stopping all matches',
    );
    console.log(
      `  Stopped:  all ${rooms.length} matches stopped cleanly | capacity=${capAfterStop.inUse}/${capAfterStop.total} (available=${capAfterStop.available})`,
    );

    // Resolve each room's archived matchId from GET /api/admin/matches
    const listRes = await fetch(`${baseUrl}/api/admin/matches?limit=50`, { headers: adminHeaders });
    assert(listRes.status === 200, `GET /api/admin/matches failed: HTTP ${listRes.status}`);
    const listBody = await listRes.json();
    assert(
      listBody.matches.length === rooms.length,
      `Expected ${rooms.length} archived matches, got ${listBody.matches.length}`,
    );
    for (const room of rooms) {
      const matchesForRoom = listBody.matches.filter((m) => m.roomId === room.roomId);
      assert(
        matchesForRoom.length === 1,
        `Expected exactly 1 archived match for room ${room.roomId} (${room.tag}), found ${matchesForRoom.length}`,
      );
      room.matchId = matchesForRoom[0].matchId;
    }

    const uniqueMatchIds = new Set(rooms.map((r) => r.matchId));
    assert(
      uniqueMatchIds.size === rooms.length,
      `Expected ${rooms.length} distinct archived matchIds, got ${uniqueMatchIds.size}`,
    );

    // ------------------------------------------------------------------
    // 9. Post-game interviews & cross-room isolation
    // ------------------------------------------------------------------
    for (const room of rooms) {
      const ivRes = await fetch(
        `${baseUrl}/api/rooms/${encodeURIComponent(room.roomId)}/matches/${encodeURIComponent(room.matchId)}/interview?token=${encodeURIComponent(room.hostToken)}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            funRating: 5,
            difficulty: 'just_right',
            tags: [`verify_${room.tag}`],
            freeText: `Multi-lobby interview for room=${room.tag}`,
          }),
        },
      );
      assert(
        ivRes.status === 200,
        `Interview submission for ${room.tag} failed: HTTP ${ivRes.status} ${await ivRes.clone().text()}`,
      );
    }

    // Negative check: Room 0 host CANNOT submit an interview against Room 1's matchId
    const crossIvRes = await fetch(
      `${baseUrl}/api/rooms/${encodeURIComponent(rooms[0].roomId)}/matches/${encodeURIComponent(rooms[1].matchId)}/interview?token=${encodeURIComponent(rooms[0].hostToken)}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ funRating: 1, freeText: 'cross-room bleed attempt' }),
      },
    );
    assert(
      crossIvRes.status === 403,
      `Expected 403 for cross-room interview submission, got HTTP ${crossIvRes.status}`,
    );

    // ------------------------------------------------------------------
    // 10. Verify archived demos, telemetry, reports, interviews, & bundles per room
    // ------------------------------------------------------------------

    const allTags = rooms.map((r) => r.tag);

    for (const room of rooms) {
      const otherTags = allTags.filter((t) => t !== room.tag);
      const detailRes = await fetch(
        `${baseUrl}/api/admin/matches/${encodeURIComponent(room.matchId)}`,
        { headers: adminHeaders },
      );
      assert(detailRes.status === 200, `GET match detail for ${room.tag} failed: HTTP ${detailRes.status}`);
      const detail = await detailRes.json();

      assert(
        detail.meta.roomId === room.roomId,
        `Archive roomId mismatch for ${room.tag}: got ${detail.meta.roomId}, expected ${room.roomId}`,
      );
      assert(
        detail.meta.roomMode === room.roomMode,
        `Archive roomMode mismatch for ${room.tag}: got ${detail.meta.roomMode}, expected ${room.roomMode}`,
      );
      assert(
        detail.meta.gameMode === room.expectedGameMode,
        `Archive gameMode mismatch for ${room.tag}: got ${detail.meta.gameMode}, expected ${room.expectedGameMode}`,
      );
      assert(detail.meta.hasInfolog === true, `Expected hasInfolog=true for ${room.tag}`);

      // Interview isolation
      assert(
        detail.interviews.length === 1 &&
          detail.interviews[0].freeText === `Multi-lobby interview for room=${room.tag}`,
        `Unexpected interviews for ${room.tag}: ${JSON.stringify(detail.interviews)}`,
      );
      for (const other of otherTags) {
        assert(
          !JSON.stringify(detail.interviews).includes(`room=${other}`),
          `Cross-room interview bleed detected in ${room.tag} (found room=${other})!`,
        );
      }

      const zipRes = await fetch(
        `${baseUrl}/api/admin/matches/${encodeURIComponent(room.matchId)}/bundle.zip`,
        { headers: adminHeaders },
      );
      assert(zipRes.status === 200, `GET bundle.zip for ${room.tag} failed: HTTP ${zipRes.status}`);
      const zipEntries = parseZipEntries(Buffer.from(await zipRes.arrayBuffer()));
      assert(zipEntries.has('meta.json'), `[${room.tag}] bundle.zip missing meta.json`);
      assert(zipEntries.has('interviews.jsonl'), `[${room.tag}] bundle.zip missing interviews.jsonl`);
      assert(
        zipEntries.get('interviews.jsonl').toString('utf8').includes(`room=${room.tag}`),
        `[${room.tag}] bundle.zip interviews.jsonl missing room=${room.tag}`,
      );
      assert(zipEntries.has('dedicated-infolog.txt'), `[${room.tag}] bundle.zip missing dedicated-infolog.txt`);

      if (room.roomMode === 'custom') {
        assert(detail.meta.hasReplay === true, `[${room.tag}] expected hasReplay=true`);
        assert(detail.meta.hasTelemetry === true, `[${room.tag}] expected hasTelemetry=true`);
        assert(detail.meta.hasScript === true, `[${room.tag}] expected hasScript=true`);
        assert(
          detail.reports.length >= 2,
          `[${room.tag}] expected >= 2 reports (chat + ui), got ${detail.reports.length}`,
        );

        const chatRep = detail.reports.find(
          (r) => r.source === 'chat' && r.category === 'bug' && r.note.includes(`room=${room.tag}`),
        );
        const uiRep = detail.reports.find(
          (r) => r.source === 'ui' && r.category === 'balance' && r.note.includes(`room=${room.tag}`),
        );
        assert(chatRep, `[${room.tag}] missing room-specific !bug chat report: ${JSON.stringify(detail.reports)}`);
        assert(uiRep, `[${room.tag}] missing room-specific WR_REPORT ui report: ${JSON.stringify(detail.reports)}`);

        const reportsJsonStr = JSON.stringify(detail.reports);
        for (const other of otherTags) {
          assert(
            !reportsJsonStr.includes(`room=${other}`),
            `Cross-room report bleed detected in ${room.tag} (found room=${other})!`,
          );
        }

        assert(
          detail.telemetry !== null &&
            detail.telemetry.gameMode === room.expectedGameMode &&
            detail.telemetry.outcome === `multi_lobby_probe_${room.tag}`,
          `[${room.tag}] telemetry mismatch or bleed: ${JSON.stringify(detail.telemetry)}`,
        );

        assert(zipEntries.has('match.sdfz'), `[${room.tag}] bundle.zip missing match.sdfz`);
        const replayBuf = zipEntries.get('match.sdfz');
        if (replayBuf.length > 0) {
          assert(
            replayBuf.length > 32 && replayBuf[0] === 0x1f && replayBuf[1] === 0x8b,
            `[${room.tag}] match.sdfz is missing gzip magic bytes (len=${replayBuf.length})`,
          );
          const replayHeader = zlib
            .gunzipSync(replayBuf, { finishFlush: zlib.constants.Z_SYNC_FLUSH })
            .subarray(0, 15)
            .toString('utf8');
          assert(
            replayHeader.startsWith('spring demofile'),
            `[${room.tag}] invalid match.sdfz gzip header: ${JSON.stringify(replayHeader)}`,
          );
        }

        assert(zipEntries.has('script-sanitized.txt'), `[${room.tag}] bundle.zip missing script-sanitized.txt`);
        const sanitizedScript = zipEntries.get('script-sanitized.txt').toString('utf8');
        assert(
          sanitizedScript.includes('[REDACTED]'),
          `[${room.tag}] script-sanitized.txt missing [REDACTED]`,
        );
        assert(
          sanitizedScript.includes(`HostPort=${room.assignedPort};`),
          `[${room.tag}] script-sanitized.txt missing expected HostPort=${room.assignedPort};`,
        );
        assert(
          sanitizedScript.includes(`MapName=${room.launchPayload.mapName};`),
          `[${room.tag}] script-sanitized.txt missing expected MapName=${room.launchPayload.mapName};`,
        );
        assert(
          !sanitizedScript.includes(room.launchPayload.myPasswd),
          `[${room.tag}] script-sanitized.txt leaked raw player password!`,
        );
        if (room.spectator) {
          assert(
            !sanitizedScript.includes(room.spectator.password),
            `[${room.tag}] script-sanitized.txt leaked raw spectator password!`,
          );
        }
      }

      console.log(
        `  Archive:  [${room.tag}] matchId=${room.matchId} roomId=${room.roomId} replay=${detail.meta.hasReplay} reports=${detail.reports.length} telemetry=${detail.telemetry?.outcome ?? 'n/a'} interviews=${detail.interviews.length}`,
      );
    }

    // ------------------------------------------------------------------
    // 11. Close serverApp & verify zero stray child processes remain
    // ------------------------------------------------------------------
    for (const ws of openSockets) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
    openSockets.length = 0;

    await serverApp.close();
    serverClosed = true;

    assert(
      serverApp.serverPool.getCapacity().inUse === 0 &&
        serverApp.serverPool.listReservations().length === 0,
      'Port pool not empty after serverApp.close()',
    );

    // Wait briefly for OS process reaping, then verify 0 stray processes
    await new Promise((r) => setTimeout(r, 500));

    const aliveTracked = spawnedClients.filter((c) => isPidAlive(c.pid));
    assert(
      aliveTracked.length === 0,
      `Lingering client process(es) after teardown: ${aliveTracked.map((c) => `${c.label}:${c.pid}`).join(', ')}`,
    );

    const straySandboxProcs = findStraySandboxProcesses(sandboxDir);
    assert(
      straySandboxProcs.length === 0,
      `Found ${straySandboxProcs.length} stray Recoil process(es) referencing sandbox: ${JSON.stringify(straySandboxProcs)}`,
    );

    const elapsedSec = ((Date.now() - startMs) / 1000).toFixed(1);
    console.log(
      `  Cleanup:  0 stray processes | pool=${serverApp.serverPool.getCapacity().inUse}/${serverApp.serverPool.getCapacity().total}`,
    );
    console.log(`PASS [verify-multi-lobby] (${rooms.length} concurrent matches, ${elapsedSec}s)`);
  } finally {
    for (const ws of openSockets) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
    await Promise.all(spawnedClients.map((c) => terminateProcess(c.proc, 2_000).catch(() => {})));
    if (serverApp && !serverClosed) {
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
  console.error(
    `FAIL [verify-multi-lobby]: ${err instanceof Error ? err.stack ?? err.message : String(err)}`,
  );
  process.exit(1);
});
