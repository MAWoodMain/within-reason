import { spawn } from 'node:child_process';
import dgram from 'node:dgram';
import { parseAutohostPacket } from '../../../server/dist/src/orchestrator/autohostUdp.js';
import { parseDirector } from '../../../server/dist/src/games/director.js';
import fs from 'node:fs';
import path from 'node:path';
import { linkReadOnlyTree, linkReadOnlyDataDir } from '../assets.mjs';
import {
  MutatorService, buildDeterministicZip, buildTdTweakDefs, repoRoot,
  PIER_MAP, SKYFAIR_UNITS, TD_MODE_PACK_ID,
} from './runtime.mjs';

export function parseKeyValueLine(line, prefix) {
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

export function scanInfologErrors(infolog) {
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
export async function runHeadlessTdMatch({
  verifyDirector = false,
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

  const host = verifyDirector ? dgram.createSocket('udp4') : null;
  let sendPause, directorSeen = false, voteSeen = false;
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
      verifyDirector ? '        Spectator=0; Team=0;' : '        Spectator=1;',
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

    if (host) {
      await new Promise((resolve, reject) => {
        host.once('error', reject);
        host.bind(0, '127.0.0.1', resolve);
      });
      host.on('message', (packet, peer) => {
        const event = parseAutohostPacket(packet);
        if (event?.type === 'GAME_LUAMSG') {
          const sample = parseDirector(event.data,'adaptive');
          if (sample?.pressure?.easy === 1) voteSeen = true;
          if (voteSeen && sample && !sample.paused) {
            host.send('/luarules wrd '+sample.revision+' '+sample.wave+' '+sample.frame+' pause', peer.port, '127.0.0.1');
          }
          if (!sample?.paused) return;
          directorSeen = true;
          clearInterval(sendPause);
        }
        if (!sendPause) sendPause = setInterval(() => {
          host.send('/forcestart', peer.port, '127.0.0.1');
        }, 500);
      });
    }
    const scriptPath = path.join(runDir, 'verify_script.txt');
    fs.writeFileSync(scriptPath, scriptTxt, 'utf8');
    // The observer can go quiet after TDV_ALL_DONE. Flush info-level messages
    // immediately so the poller sees completion even without another log write.
    fs.writeFileSync(
      path.join(runDir, 'springsettings.cfg'),
      'LogFlushLevel = 0\nSound = 0\n' + (host ? 'AutohostPort = '+host.address().port+'\n' : ''),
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

    return { directorSeen, voteSeen, runDir, elapsedSec, timedOut, spawnError, infolog, composedZipPaths };
  } finally {
    clearInterval(sendPause);
    host?.close();
    if (!keepSandbox) {
      fs.rmSync(runDir, { recursive: true, force: true });
    }
  }
}
