// npm run verify:last-toll [-- [1..9] [--coop] [--defeat]]
// npm run verify:last-toll -- 2 --delay-arsenal    # Observe solo patrols for 210s
// npm run verify:last-toll -- [1|2] --graphics [--audio] # 1600x900 window
// Run the packaged missions with an external observer. Co-op uses two real
// Recoil clients. Keep matches sequential and each player's writes isolated.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  LAST_TOLL_COMMANDER_ID, LAST_TOLL_MAPS, LAST_TOLL_MODE_PACK_ID, LAST_TOLL_STARTS,
} from '@within-reason/shared';
import { ModOptionsCatalogService } from '../server/dist/src/catalog/modOptionsParser.js';
import { MutatorService } from '../server/dist/src/mutators/mutatorService.js';
import { buildDeterministicZip } from '../server/dist/src/mutators/zipBuilder.js';
import { resolveDefaultBarDataDir, resolveEngineDir } from '../server/dist/src/orchestrator/matchRunner.js';

const args = process.argv.slice(2);
const graphics = args.includes('--graphics');
const audio = args.includes('--audio');
const delayed = args.includes('--delay-arsenal');
const selection = args.find(arg => /^[1-9]$/.test(arg)) ?? (graphics ? '1' : undefined);
const allowed = graphics ? [selection, '--graphics', '--audio'] : delayed ? ['2', '--delay-arsenal'] : [selection, '--coop', '--defeat'];
if (new Set(args).size !== args.length || args.some(arg => !allowed.includes(arg)) || (delayed && selection !== '2') || (graphics && !['1', '2'].includes(selection))) {
  throw new Error('Usage: node scripts/verify-last-toll.mjs [1..9] [--coop] [--defeat] | 2 --delay-arsenal | [1|2] --graphics [--audio]');
}
const missions = selection ? [Number(selection)] : LAST_TOLL_MAPS.map((_, i) => i + 1);
const root = fileURLToPath(new URL('../', import.meta.url));
const sandbox = path.join(root, '.test-sandbox');
fs.mkdirSync(sandbox, { recursive: true });
const work = fs.mkdtempSync(path.join(sandbox, 'last-toll-'));
const barDataDir = path.resolve(resolveDefaultBarDataDir());
const { engineVersion, gameType } = new ModOptionsCatalogService({ barDataDir }).resolveDefaultGameAndEngine();
const engine = resolveEngineDir(barDataDir, engineVersion);
const service = new MutatorService({ cacheDir: work, mutatorsDirs: [path.join(root, 'mutators')] });
const pack = service.buildModeArchiveForGameType(LAST_TOLL_MODE_PACK_ID, gameType, 'verify', [LAST_TOLL_COMMANDER_ID], 'lasttoll');
const observer = buildDeterministicZip([
  {
    path: 'modinfo.lua',
    data: Buffer.from(`return {
      name="WR Last Toll Test", version="1", shortName="BYAR", game="Beyond All Reason",
      shortGame="BYAR", modtype=1, depend={"${pack.spec.gameType}"}
    }`),
  },
  {
    path: 'luarules/gadgets/zzz_verify_last_toll.lua',
    data: fs.readFileSync(new URL('verify-last-toll.lua', import.meta.url)),
  },
  ...(graphics ? [{
    path: 'luaui/widgets/gui_lt_screenshots.lua',
    data: fs.readFileSync(new URL('verify-last-toll-graphics.lua', import.meta.url)),
  }] : []),
]);
console.log(engineVersion, gameType, work);

async function unusedPort() {
  const socket = createSocket('udp4');
  socket.bind(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  socket.close();
  await once(socket, 'close');
  return port;
}

function hostScript(mission, players, defeat, port) {
  const starts = LAST_TOLL_STARTS[mission - 1];
  const teams = starts.flatMap(({ x, z }, i) => {
    if (players === 1 && i === 1) return [];
    return i === 2 ? [
      `[TEAM${players}]{TeamLeader=0; AllyTeam=1; Side=Cortex; StartPosX=${x}; StartPosZ=${z};}`,
      `[AI0]{Name=The Assessor; ShortName=NullAI; Version=0.1; Team=${players}; Host=0;}`,
    ] : [
      `[PLAYER${i}]{Name=Player${i}; Team=${i}; Spectator=0;}`,
      `[TEAM${i}]{TeamLeader=${i}; AllyTeam=0; Side=The Order of the Last Toll; StartPosX=${x}; StartPosZ=${z};}`,
    ];
  });
  return `[GAME]{
    GameType=WR Last Toll Test 1;
    MapName=${LAST_TOLL_MAPS[mission - 1].name};
    StartPosType=3; FixedRNGSeed=617;
    IsHost=1; HostIP=127.0.0.1; HostPort=${port}; MyPlayerName=Player0;
    ${teams.join('\n    ')}
    [ALLYTEAM0]{NumAllies=0;}
    [ALLYTEAM1]{NumAllies=0;}
    [MODOPTIONS]{
      deathmode=neverend; draft_mode=disabled; quick_start=disabled;
      lt_enabled=1; lt_mission=${mission}; lt_enemy_team=${players};
      wr_verify=${defeat ? 'defeat' : 'victory'};
      ${graphics ? 'wr_lt_graphics=1;' : ''}
      ${audio ? 'wr_lt_audio=1;' : ''}
      ${delayed ? 'wr_lt_delay_arsenal=1;' : ''}
    }
  }`;
}

function prepare(dir, mission, script) {
  fs.mkdirSync(dir);
  // Only the static rapid archive inputs are shared with the local installation.
  for (const name of ['packages', 'pool']) {
    fs.symlinkSync(path.join(barDataDir, name), path.join(dir, name), 'dir');
  }
  for (const name of ['AI', 'base', 'fonts', 'luaui.lua', 'cmdcolors.txt', 'ctrlpanel.txt']) {
    const src = path.join(engine, name);
    if (fs.existsSync(src)) fs.cpSync(src, path.join(dir, name), { recursive: true, dereference: true });
  }
  const { fileName, sizeBytes, sha256 } = LAST_TOLL_MAPS[mission - 1];
  const map = fs.readFileSync(path.join(root, 'maps', 'last-toll', fileName));
  if (map.length !== sizeBytes || createHash('sha256').update(map).digest('hex') !== sha256) {
    throw new Error(`Stale campaign map or catalog entry for ${fileName}. Regenerate the catalog and rebuild shared.`);
  }
  fs.mkdirSync(path.join(dir, 'maps'));
  fs.writeFileSync(path.join(dir, 'maps', fileName), map);
  fs.mkdirSync(path.join(dir, 'games'));
  fs.writeFileSync(path.join(dir, 'games', pack.spec.fileName), pack.buffer);
  fs.writeFileSync(path.join(dir, 'games', 'test.sdz'), observer);
  fs.writeFileSync(path.join(dir, 'script.txt'), script);
  const video = graphics ? `Fullscreen = 0
WindowState = 0
WindowBorderless = 1
XResolutionWindowed = 1600
YResolutionWindowed = 900
CamMode = 1
VSyncGame = 0
` : '';
  const sound = audio ? 'Sound = 1\nsnd_unitsound = 1\n' : 'Sound = 0\n';
  fs.writeFileSync(path.join(dir, 'springsettings.cfg'), 'LogFlush = 1\n' + sound + video);
}

async function run(dir, expected) {
  const child = spawn(path.join(engine, graphics ? 'spring' : 'spring-headless'), [
    ...(graphics ? ['--window'] : []),
    '--isolation-dir', dir, '--write-dir', dir, '--config', path.join(dir, 'springsettings.cfg'), path.join(dir, 'script.txt'),
  ], {
    cwd: dir, stdio: 'ignore', killSignal: 'SIGKILL',
    env: audio ? { ...process.env, SDL_AUDIODRIVER: 'dummy', ALSOFT_DRIVERS: 'null' } : process.env,
    // An unfocused graphics client can throttle to real time, even at 4x.
    timeout: graphics ? 300000 : 150000,
  });
  const [status] = await once(child, 'close');
  const log = path.join(dir, 'infolog.txt');
  const output = fs.readFileSync(log, 'utf8');
  const errors = /LuaRules.*Error in|Fatal:|Sync error for|LT_CHECK FAIL|(?:missing|failed to load|could not load|not found|error).*zzz_(?:lt_|votive_|verify_last_toll)|zzz_(?:lt_|votive_|verify_last_toll).*(?:missing|not found|error)/i;
  for (const line of output.split('\n')) {
    if (line.includes('LT_CHECK ') || errors.test(line)) console.log(path.basename(dir), line);
  }
  if (status !== 0 || errors.test(output) || !output.includes('LT_CHECK PASS ' + expected)) {
    throw new Error(`Last Toll ${expected} verification failed. See ${log}`);
  }
  if (delayed && !output.includes('LT_CHECK patrol check PASS')) {
    throw new Error(`Missing delayed Arsenal patrol check. See ${log}`);
  }
  if (graphics) {
    if (audio && !output.includes('LT_CHECK AUDIO PASS')) {
      throw new Error(`Missing successful campaign voice or effects playback. See ${log}`);
    }
    const folder = path.join(dir, 'screenshots');
    const files = fs.readdirSync(folder).filter(name => name.endsWith('.png')).sort();
    const shots = Array.from(output.matchAll(/LT_CHECK shot (\w+)/g), match => match[1]);
    const returnShot = output.indexOf('LT_CHECK shot return');
    const returnClick = output.indexOf('LT_CHECK return clicked');
    if (returnShot < output.indexOf('LT_CHECK PASS ' + expected) || returnClick < returnShot) {
      throw new Error(`Recoil exited without exercising the post-game return button. See ${log}`);
    }
    if (files.length !== shots.length || !output.includes('LT_CHECK HUD PASS') || /LuaUI.*Error in|stack traceback/i.test(output)) {
      throw new Error(`Missing captures or failed UI checks. See ${log}`);
    }
    for (const [i, name] of files.entries()) {
      const file = path.join(folder, name);
      const png = fs.readFileSync(file);
      if (png.toString('ascii', 12, 16) !== 'IHDR' || png.readUInt32BE(16) !== 1600 || png.readUInt32BE(20) !== 900) {
        throw new Error(`Expected a 1600x900 screenshot at ${file}`);
      }
      console.log(shots[i], file);
    }
  }
}

async function verify(mission, coop, defeat) {
  const players = coop ? 2 : 1;
  const expected = [mission, players, defeat ? 'defeat' : 'victory'].join('-');
  const port = coop ? await unusedPort() : 0;
  const scripts = [hostScript(mission, players, defeat, port)];
  if (coop) scripts.push(`[GAME]{HostIP=127.0.0.1; HostPort=${port}; IsHost=0; MyPlayerName=Player1;}`);
  const dirs = scripts.map((script, i) => {
    const dir = path.join(work, expected + '-p' + i);
    prepare(dir, mission, script);
    return dir;
  });
  const results = await Promise.allSettled(dirs.map(dir => run(dir, expected)));
  for (const result of results) if (result.status === 'rejected') throw result.reason;
}

for (const mission of missions) await verify(mission, args.includes('--coop'), args.includes('--defeat'));
if (!args.length) {
  await verify(1, true, false);
  await verify(1, true, true);
}
