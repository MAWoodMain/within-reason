// npm run verify:factions [-- --scenario]  (see the Dust Column README)
// Use one isolated profile per player, plus stock BARb or NullAI opponents.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

import { CUSTOM_FACTIONS } from '@within-reason/shared';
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
const multiple = process.argv.includes('--multiple');
const picker = process.argv.includes('--picker');
const scenarios = ['roster', 'sea', 'air', 'combat', 'strategy', 'duels', 'focus', 'opening', 'solar', 'grid'];
const scenario = scenarios.find(name => process.argv[2] === '--' + name);
if (process.argv.length > 3 || (process.argv.length === 3 && !scenario && !picker && !multiple)) {
  throw new Error('Choose one scenario: --picker, --multiple, --' + scenarios.join(', --'));
}
const graphical = scenario === 'grid';
const observer = { focus: 'duels', solar: 'opening' }[scenario] ?? scenario;
const observerFile = observer ? 'verify-column-' + observer + '.lua' : 'verify-factions.lua';
console.log(engineVersion, gameType, dir, scenario ?? (multiple ? 'two extra factions' : picker ? 'pregame picker' : 'lobby selection'));

const archive = scenario === 'sea' ? 'supreme_isthmus_v2.1.sd7' : 'full_metal_plate_1.7.sd7';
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

const mutatorsDirs = [path.join(root, 'mutators')];
const unitIds = ['zzz_column_marshal'];
if (multiple) {
  // Exercise two registrations in this process only. The fixture never enters the real catalog.
  const commander = 'zzz_fixture_commander';
  const fixture = path.join(dir, 'fixture');
  const pack = path.join(fixture, 'units', commander);
  fs.mkdirSync(path.join(pack, 'units'), { recursive: true });
  fs.writeFileSync(path.join(pack, 'unit.json'), JSON.stringify({
    id: commander, name: 'Test faction', description: 'Temporary commander for the multi-side test',
    kind: 'unit', category: 'experimental', group: 'Factions', modes: ['standard'],
  }));
  fs.writeFileSync(path.join(pack, 'units', commander + '.lua'), `local unit = VFS.Include("units/corcom.lua").corcom
unit.customparams.wr_faction = "Fixture"
return { zzz_fixture_commander = unit }
`);
  CUSTOM_FACTIONS.push({ name: 'Fixture', commander, group: null });
  unitIds.unshift(commander);
  mutatorsDirs.push(fixture);
}
const service = new MutatorService({ cacheDir: dir, mutatorsDirs });
const built = service.buildStandardMutatorForGameType({
  unitIds, baseGameType: gameType, roomId: 'factions', gameMode: 'standard',
});
const games = path.join(dir, 'games');
fs.mkdirSync(games);
fs.writeFileSync(path.join(games, built.spec.fileName), built.buffer);
const testArchive = buildDeterministicZip([
  ...(multiple ? [{
    path: 'luarules/configs/zzz_verify_picker.lua',
    data: fs.readFileSync(new URL('verify-faction-picker.lua', import.meta.url)),
  }] : []),
  {
    path: 'modinfo.lua',
    data: Buffer.from(`return {
      name="WR Factions Test", version="1", shortName="BYAR", game="Beyond All Reason",
      shortGame="BYAR", modtype=1, depend={"${built.spec.gameType}"}
    }`),
  },
  {
    path: graphical ? 'luaui/widgets/zzz_verify_grid.lua' : 'luarules/gadgets/zzz_verify_factions.lua',
    data: Buffer.from(`local scenario = "${scenario ?? 'start'}"\n` +
      fs.readFileSync(new URL(observerFile, import.meta.url), 'utf8')),
  },
]);
fs.writeFileSync(path.join(games, 'test.sdz'), testArchive);

const bot = scenario ? 'ShortName=NullAI; Version=0.1;' : 'ShortName=BARb; Version=stable;';
const sides = scenario ? ['Dust Column', 'Cortex'] : [picker || multiple ? 'Cortex' : 'Dust Column', 'Armada', 'Cortex', 'Legion'];
if (multiple) sides.push('Fixture');
const teams = sides.map((side, i) => {
  const x = i === 4 ? 2048 : !scenario && i % 2 ? 3600 : 512;
  const z = i === 4 ? 2048 : (i >= 2 || (scenario && i)) ? 3600 : 512;
  const ai = i && side !== 'Fixture' ? `[AI${i - 1}]{Name=Bot${i}; ${bot} Team=${i}; Host=0;}` : '';
  return `
  [TEAM${i}]{TeamLeader=${i === 4 ? 1 : 0}; AllyTeam=${i}; Side=${side}; StartPosX=${x}; StartPosZ=${z};}
  [ALLYTEAM${i}]{NumAllies=0;}
  ${ai}`;
});
let port = 0;
if (multiple) {
  const socket = createSocket('udp4');
  socket.bind(0, '127.0.0.1');
  await once(socket, 'listening');
  port = socket.address().port;
  socket.close();
  await once(socket, 'close');
}
const script = `[GAME]{
  GameType=WR Factions Test 1;
  MapName=${scenario === 'sea' ? 'Supreme Isthmus v2.1' : 'Full Metal Plate 1.7'};
  StartPosType=3;
  ${observer === 'duels' ? 'FixedRNGSeed=1;' : ''}
  IsHost=1;
  HostIP=127.0.0.1;
  HostPort=${port};
  MyPlayerName=Player;
  [PLAYER0]{Name=Player; Team=0; Spectator=0;}
  ${multiple ? '[PLAYER1]{Name=Second; Team=4; Spectator=0;}' : ''}
  [MODOPTIONS]{experimentallegionfaction=1;}
  ${teams.join('\n')}
}`;
async function run(profile, game) {
  const scriptPath = path.join(profile, 'script.txt');
  const config = path.join(profile, 'springsettings.cfg');
  fs.writeFileSync(scriptPath, game);
  fs.writeFileSync(config, 'LogFlush = 1\nSound = 0\n');
  if (graphical) fs.appendFileSync(config, [
    'Fullscreen = 0', 'WindowBorderless = 0', 'WindowState = 0',
    'XResolutionWindowed = 1600', 'YResolutionWindowed = 900', '',
  ].join('\n'));
  const child = spawn(path.join(engine, graphical ? 'spring' : 'spring-headless'), [
    '--isolation-dir', profile, '--write-dir', profile, '--config', config, scriptPath,
  ], { cwd: profile, stdio: 'ignore', timeout: graphical ? 180000 : 90000 });
  const [status] = await once(child, 'close');
  const log = path.join(profile, 'infolog.txt');
  const output = fs.readFileSync(log, 'utf8');
  const errors = /(?:\bError\b.*(?:zzz_(?:wr_factions|column|verify_grid|verify_factions|dust_)|gui_factionpicker)|LuaRules.*Error in|WR_FACTIONS FAIL|Sync error for)/i;
  for (const line of output.split('\n')) {
    if (line.includes('WR_FACTIONS ') || errors.test(line)) console.log(line);
  }
  if (graphical) {
    const shots = path.join(profile, 'screenshots');
    const files = fs.existsSync(shots) ? fs.readdirSync(shots).filter(file =>
      /\.png$/i.test(file) && fs.statSync(path.join(shots, file)).size > 0) : [];
    console.log('Screenshots', files.map(file => path.join(shots, file)));
    if (files.length < 4) throw new Error('Missing grid screenshots. See ' + log);
  }
  if (status !== 0 || errors.test(output) || !output.includes('WR_FACTIONS PASS') ||
      (multiple && !output.includes('WR_FACTIONS spawn fixture zzz_fixture_commander')) ||
      (multiple && !output.includes('WR_FACTIONS clicked ' + (profile === dir ? 'Dust Column' : 'Fixture'))) ||
      (picker && !output.includes('WR_FACTIONS select Marshal'))) {
    throw new Error(`Faction verification failed. See ${log}`);
  }
}

const profiles = [[dir, script]];
if (multiple) {
  const guest = fs.mkdtempSync(path.join(sandbox, 'second-'));
  console.log('Second client', guest);
  for (const name of ['packages', 'pool', 'maps', 'games']) {
    fs.symlinkSync(path.join(dir, name), path.join(guest, name), 'dir');
  }
  for (const name of ['AI', 'base', 'fonts', 'luaui.lua', 'cmdcolors.txt', 'ctrlpanel.txt']) {
    const src = path.join(dir, name);
    if (fs.existsSync(src)) fs.cpSync(src, path.join(guest, name), { recursive: true });
  }
  profiles.push([guest, `[GAME]{HostIP=127.0.0.1; HostPort=${port}; IsHost=0; MyPlayerName=Second;}`]);
}
const runs = await Promise.allSettled(profiles.map(args => run(...args)));
for (const response of runs) if (response.status === 'rejected') throw response.reason;
