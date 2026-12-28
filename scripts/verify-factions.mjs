// npm run verify:factions [-- --picker|--roster|--sea|--air|--combat|--strategy]
// The Order of the Last Toll: --votive [--picker] [--sea], --both [--picker], or --balance.
// --both connects a second headless player in a separate private Recoil profile.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

import { MutatorService } from '../server/dist/src/mutators/mutatorService.js';
import { buildDeterministicZip } from '../server/dist/src/mutators/zipBuilder.js';
import { ModOptionsCatalogService } from '../server/dist/src/catalog/modOptionsParser.js';
import { resolveDefaultBarDataDir, resolveEngineDir } from '../server/dist/src/orchestrator/matchRunner.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const sandbox = path.join(root, '.test-sandbox');
fs.mkdirSync(sandbox, { recursive: true });
const dir = fs.mkdtempSync(path.join(sandbox, 'factions-'));
const barDataDir = resolveDefaultBarDataDir();
const { engineVersion, gameType } = new ModOptionsCatalogService({ barDataDir }).resolveDefaultGameAndEngine();
const engine = resolveEngineDir(barDataDir, engineVersion);
const picker = process.argv.includes('--picker');
const scenario = ['roster', 'sea', 'air', 'combat', 'strategy'].find(name => process.argv.includes('--' + name));
const both = process.argv.includes('--both');
const balance = process.argv.includes('--balance');
const votive = both || balance || process.argv.includes('--votive');
const sea = scenario === 'sea';
if ((votive && scenario && (!sea || both || balance)) || (balance && (both || picker)) || (!votive && picker && scenario)) {
  throw new Error('Select one faction test scenario. See usage in scripts/verify-factions.mjs');
}
const observerFile = balance ? 'verify-votive-balance.lua'
  : votive ? 'verify-votive.lua'
  : scenario ? 'verify-column-' + scenario + '.lua'
  : 'verify-factions.lua';
console.log(engineVersion, gameType, dir, observerFile, process.argv.slice(2).join(' '));

const archive = sea ? 'supreme_isthmus_v2.1.sd7' : 'full_metal_plate_1.7.sd7';
fs.mkdirSync(path.join(dir, 'maps'));
fs.copyFileSync(path.join(barDataDir, 'maps', archive), path.join(dir, 'maps', archive));
for (const name of ['packages', 'pool']) {
  fs.symlinkSync(path.join(barDataDir, name), path.join(dir, name), 'dir');
}
// BARb writes its own caches, so give the engine a private AI directory.
for (const name of ['AI', 'base', 'fonts', 'luaui.lua', 'cmdcolors.txt', 'ctrlpanel.txt']) {
  const src = path.join(engine, name);
  if (fs.existsSync(src)) fs.cpSync(src, path.join(dir, name), { recursive: true, dereference: true });
}

const service = new MutatorService({ cacheDir: dir, mutatorsDirs: [path.join(root, 'mutators')] });
const built = service.buildStandardMutatorForGameType({
  unitIds: [
    ...(!votive || both ? ['zzz_column_marshal'] : []),
    ...(votive ? ['zzz_votive_commander'] : []),
  ],
  baseGameType: gameType, roomId: 'factions', gameMode: 'standard',
});
const games = path.join(dir, 'games');
fs.mkdirSync(games);
fs.writeFileSync(path.join(games, built.spec.fileName), built.buffer);
const observer = buildDeterministicZip([
  {
    path: 'modinfo.lua',
    data: Buffer.from(`return {
      name="WR Factions Test", version="1", shortName="BYAR", game="Beyond All Reason",
      shortGame="BYAR", modtype=1, depend={"${built.spec.gameType}"}
    }`),
  },
  {
    path: 'luarules/gadgets/zzz_verify_factions.lua',
    data: fs.readFileSync(new URL(observerFile, import.meta.url)),
  },
]);
fs.writeFileSync(path.join(games, 'test.sdz'), observer);

const bot = scenario || votive ? 'ShortName=NullAI; Version=0.1;' : 'ShortName=BARb; Version=stable;';
const first = picker ? 'Cortex' : votive ? 'The Order of the Last Toll' : 'Dust Column';
const sides = scenario || balance ? [first, 'Cortex'] : [first, 'Armada', 'Cortex', 'Legion'];
if (both) sides.push('Dust Column');
const starts = [[512, 512], [3600, 512], [512, 3600], [3600, 3600], [2048, 3600]];
const teams = sides.map((side, i) => {
  const guest = both && i === sides.length - 1;
  const player = guest ? `[PLAYER1]{Name=Guest; Team=${i}; Spectator=0;}`
    : i ? `[AI${i - 1}]{Name=Bot${i}; ${bot} Team=${i}; Host=0;}` : '';
  const [x, z] = starts[sides.length === 2 && i ? 2 : i];
  return `
  [TEAM${i}]{TeamLeader=${guest ? 1 : 0}; AllyTeam=${i}; Side=${side}; StartPosX=${x}; StartPosZ=${z};}
  [ALLYTEAM${i}]{NumAllies=0;}
  ${player}`;
});
let port = 0;
if (both) {
  const socket = createSocket('udp4');
  socket.bind(0, '127.0.0.1');
  await once(socket, 'listening');
  port = socket.address().port;
  socket.close();
  await once(socket, 'close');
}
const script = `[GAME]{
  GameType=WR Factions Test 1;
  MapName=${sea ? 'Supreme Isthmus v2.1' : 'Full Metal Plate 1.7'};
  StartPosType=3;
  IsHost=1;
  HostIP=127.0.0.1;
  HostPort=${port};
  MyPlayerName=Player;
  [PLAYER0]{Name=Player; Team=0; Spectator=0;}
  [MODOPTIONS]{experimentallegionfaction=1;${both ? 'wr_verify_both=1;' : ''}}
  ${teams.join('\n')}
}`;
const scriptPath = path.join(dir, 'script.txt');
fs.writeFileSync(scriptPath, script);
const config = path.join(dir, 'springsettings.cfg');
fs.writeFileSync(config, 'LogFlush = 1\nSound = 0\n');
const profiles = [dir];
if (both) {
  const guest = fs.mkdtempSync(path.join(sandbox, 'factions-guest-'));
  fs.cpSync(dir, guest, { recursive: true, verbatimSymlinks: true });
  fs.writeFileSync(path.join(guest, 'script.txt'), `[GAME]{
    HostIP=127.0.0.1; HostPort=${port}; IsHost=0; MyPlayerName=Guest;
  }`);
  profiles.push(guest);
  console.log('Guest profile', guest);
}
const clients = profiles.map(cwd => spawn(path.join(engine, 'spring-headless'), [
  '--isolation-dir', cwd, '--write-dir', cwd, '--config', path.join(cwd, 'springsettings.cfg'), path.join(cwd, 'script.txt'),
], { cwd, stdio: 'ignore', timeout: 90000 }));
const errors = /(?:\bError\b.*zzz_(?:wr_factions|column|verify_factions|dust_|votive)|LuaRules.*Error in|WR_FACTIONS FAIL|Sync error for|(?:missing|failed to load|could not load|not found).*zzz_votive_|zzz_votive_.*(?:missing|not found))/i;
try {
  await Promise.all(clients.map(async (client, index) => {
    const [status] = await once(client, 'close');
    const log = path.join(profiles[index], 'infolog.txt');
    const output = fs.readFileSync(log, 'utf8');
    for (const line of output.split('\n')) {
      if ((!index && line.includes('WR_FACTIONS ')) || errors.test(line)) console.log(line);
    }
    if (balance && (output.match(/WR_FACTIONS .*dps\/100m=/g) ?? []).length !== 7) {
      throw new Error(`Missing combat results. See ${log}`);
    }
    const selection = votive ? 'Votive' : 'Marshal';
    if (status !== 0 || errors.test(output) || !output.includes('WR_FACTIONS PASS') ||
        (!index && picker && !output.includes('WR_FACTIONS select ' + selection))) {
      throw new Error(`Faction verification failed. See ${log}`);
    }
  }));
} finally {
  for (const client of clients) if (client.exitCode === null && !client.signalCode) client.kill();
}
