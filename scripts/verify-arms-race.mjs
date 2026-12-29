// npm run verify:arms-race [-- pvp|coop]
// Two synchronized Recoil clients on loopback, each with its own private profile.
// Only the external observer knows this is a test. The mode archive is unmodified.
import { spawn } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ARMS_RACE_MODE_PACK_ID } from '@within-reason/shared';
import { ModOptionsCatalogService } from '../server/dist/src/catalog/modOptionsParser.js';
import { MutatorService } from '../server/dist/src/mutators/mutatorService.js';
import { buildDeterministicZip } from '../server/dist/src/mutators/zipBuilder.js';
import { resolveDefaultBarDataDir, resolveEngineDir } from '../server/dist/src/orchestrator/matchRunner.js';
import { resolveAssetCacheDir } from './verify/assets.mjs';

const scenarios = ['pvp', 'coop'];
const selected = process.argv.slice(2);
if (selected.length && (selected.length !== 1 || !scenarios.includes(selected[0]))) {
  throw new Error('Expected pvp or coop. Omit to run both.');
}
const root = fileURLToPath(new URL('../', import.meta.url));
const sandbox = path.join(root, '.test-sandbox');
fs.mkdirSync(sandbox, { recursive: true });
const work = fs.mkdtempSync(path.join(sandbox, 'arms-race-'));
const barDataDir = path.resolve(resolveDefaultBarDataDir());
const { engineVersion, gameType } = new ModOptionsCatalogService({ barDataDir }).resolveDefaultGameAndEngine();
const engine = resolveEngineDir(barDataDir, engineVersion);
const map = 'comet_catcher_remake_1.8.sd7';
const source = [barDataDir, resolveAssetCacheDir()].map(dir => path.resolve(dir, 'maps', map)).find(file => fs.existsSync(file));
if (!source) throw new Error('Install Comet Catcher Remake 1.8 first.');
const service = new MutatorService({ cacheDir: work, mutatorsDirs: [path.join(root, 'mutators')] });
const pack = service.buildModeArchiveForGameType(ARMS_RACE_MODE_PACK_ID, gameType, 'verify', [], 'armsrace');
const observer = buildDeterministicZip([
  {
    path: 'modinfo.lua',
    data: Buffer.from(`return {
      name="WR Arms Race Test", version="1", shortName="BYAR", game="Beyond All Reason",
      shortGame="BYAR", modtype=1, depend={"${pack.spec.gameType}"}
    }`),
  },
  {
    path: 'luarules/gadgets/zzz_verify_arms_race.lua',
    data: fs.readFileSync(new URL('verify-arms-race.lua', import.meta.url)),
  },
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

function hostScript(scenario, port) {
  // Keep the co-op fixture alive until its shield check even if BARb kills a commander.
  const coop = scenario === 'coop';
  return `[GAME]{
    GameType=WR Arms Race Test 1;
    MapName=Comet Catcher Remake 1.8;
    StartPosType=3; FixedRNGSeed=157;
    IsHost=1; HostIP=127.0.0.1; HostPort=${port}; MyPlayerName=Player0;
    [PLAYER0]{Name=Player0; Team=0; Spectator=0;}
    [PLAYER1]{Name=Player1; Team=1; Spectator=0;}
    [TEAM0]{TeamLeader=0; AllyTeam=0; Side=Armada; StartPosX=1024; StartPosZ=2048;}
    [TEAM1]{TeamLeader=1; AllyTeam=${coop ? 0 : 1}; Side=Cortex; StartPosX=${coop ? 1024 : 6656}; StartPosZ=5376;}
    ${coop ? `[TEAM2]{TeamLeader=0; AllyTeam=1; Side=Cortex; StartPosX=6656; StartPosZ=4096;}
    [AI0]{Name=Opponent; ShortName=BARb; Version=stable; Team=2; Host=0;}` : ''}
    [ALLYTEAM0]{NumAllies=0; StartRectLeft=0; StartRectRight=0.25; StartRectTop=0; StartRectBottom=1;}
    [ALLYTEAM1]{NumAllies=0; StartRectLeft=0.75; StartRectRight=1; StartRectTop=0; StartRectBottom=1;}
    [MODOPTIONS]{
      deathmode=${coop ? 'neverend' : 'com'}; draft_mode=disabled; quick_start=disabled;
      wr_armsrace=1; experimentallegionfaction=1; wr_verify=${scenario};
    }
  }`;
}

function prepare(dir, script) {
  fs.mkdirSync(dir);
  for (const name of ['packages', 'pool']) {
    fs.symlinkSync(path.join(barDataDir, name), path.join(dir, name), 'dir');
  }
  for (const name of ['AI', 'base', 'fonts', 'luaui.lua', 'cmdcolors.txt', 'ctrlpanel.txt']) {
    const src = path.join(engine, name);
    if (fs.existsSync(src)) fs.cpSync(src, path.join(dir, name), { recursive: true, dereference: true });
  }
  fs.mkdirSync(path.join(dir, 'maps'));
  fs.copyFileSync(source, path.join(dir, 'maps', map));
  fs.mkdirSync(path.join(dir, 'games'));
  fs.writeFileSync(path.join(dir, 'games', pack.spec.fileName), pack.buffer);
  fs.writeFileSync(path.join(dir, 'games', 'test.sdz'), observer);
  fs.writeFileSync(path.join(dir, 'script.txt'), script);
  fs.writeFileSync(path.join(dir, 'springsettings.cfg'), 'LogFlush = 1\nSound = 0\nRecordDemo = 0\n');
}

async function run(dir, scenario) {
  const child = spawn(path.join(engine, 'spring-headless'), [
    '--isolation-dir', dir, '--write-dir', dir, '--config', path.join(dir, 'springsettings.cfg'), path.join(dir, 'script.txt'),
  ], { cwd: dir, stdio: 'ignore', timeout: 180000, killSignal: 'SIGKILL' });
  const [status] = await once(child, 'close');
  const log = path.join(dir, 'infolog.txt');
  const output = fs.readFileSync(log, 'utf8');
  // Headless BAR also emits a stock gui_pip CreateShader error with no renderer.
  const errors = /Lua(?:Rules|UI).*Error in|Error in.*(?:arms_race|zzz_wr_)|Fatal:|Sync error for|stack traceback|AR_CHECK FAIL|(?:missing|failed to load|could not load|not found|error).*zzz_(?:verify_)?arms_race/i;
  for (const line of output.split('\n')) {
    if (line.includes('AR_CHECK ') || errors.test(line)) console.log(path.basename(dir), line);
  }
  if (status !== 0 || errors.test(output) || !output.includes('AR_CHECK PASS ' + scenario)) {
    throw new Error(`Arms Race ${scenario} verification failed. See ${log}`);
  }
}

for (const scenario of selected.length ? selected : scenarios) {
  const port = await unusedPort();
  const scripts = [hostScript(scenario, port), `[GAME]{HostIP=127.0.0.1; HostPort=${port}; IsHost=0; MyPlayerName=Player1;}`];
  const dirs = scripts.map((script, i) => {
    const dir = path.join(work, scenario + '-p' + i);
    prepare(dir, script);
    return dir;
  });
  const results = await Promise.allSettled(dirs.map(dir => run(dir, scenario)));
  for (const result of results) if (result.status === 'rejected') throw result.reason;
}
