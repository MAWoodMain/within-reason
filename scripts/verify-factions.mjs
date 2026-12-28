// npm run verify:factions [-- --picker|--roster|--sea|--air|--combat|--strategy]
// Run one human and the three stock BARb opponents in a private Recoil profile.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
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
const observerFile = scenario ? 'verify-column-' + scenario + '.lua' : 'verify-factions.lua';
console.log(engineVersion, gameType, dir, scenario ?? (picker ? 'pregame picker' : 'lobby selection'));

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

const service = new MutatorService({ cacheDir: dir, mutatorsDirs: [path.join(root, 'mutators')] });
const built = service.buildStandardMutatorForGameType({
  unitIds: ['zzz_column_marshal'], baseGameType: gameType, roomId: 'factions', gameMode: 'standard',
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

const bot = scenario ? 'ShortName=NullAI; Version=0.1;' : 'ShortName=BARb; Version=stable;';
const sides = scenario ? ['Dust Column', 'Cortex'] : [picker ? 'Cortex' : 'Dust Column', 'Armada', 'Cortex', 'Legion'];
const teams = sides.map((side, i) => {
  const ai = i ? `[AI${i - 1}]{Name=Bot${i}; ${bot} Team=${i}; Host=0;}` : '';
  return `
  [TEAM${i}]{TeamLeader=0; AllyTeam=${i}; Side=${side}; StartPosX=${!scenario && i % 2 ? 3600 : 512}; StartPosZ=${i >= 2 || (scenario && i) ? 3600 : 512};}
  [ALLYTEAM${i}]{NumAllies=0;}
  ${ai}`;
});
const script = `[GAME]{
  GameType=WR Factions Test 1;
  MapName=${scenario === 'sea' ? 'Supreme Isthmus v2.1' : 'Full Metal Plate 1.7'};
  StartPosType=3;
  IsHost=1;
  HostIP=127.0.0.1;
  HostPort=0;
  MyPlayerName=Player;
  [PLAYER0]{Name=Player; Team=0; Spectator=0;}
  [MODOPTIONS]{experimentallegionfaction=1;}
  ${teams.join('\n')}
}`;
const scriptPath = path.join(dir, 'script.txt');
fs.writeFileSync(scriptPath, script);
const config = path.join(dir, 'springsettings.cfg');
fs.writeFileSync(config, 'LogFlush = 1\nSound = 0\n');
const result = spawnSync(path.join(engine, 'spring-headless'), [
  '--isolation-dir', dir, '--write-dir', dir, '--config', config, scriptPath,
], { cwd: dir, encoding: 'utf8', timeout: 90000, maxBuffer: 16 << 20 });
if (result.error) throw result.error;
const output = fs.readFileSync(path.join(dir, 'infolog.txt'), 'utf8');
const errors = /(?:\bError\b.*zzz_(?:wr_factions|column|verify_factions|dust_)|LuaRules.*Error in|WR_FACTIONS FAIL)/i;
for (const line of output.split('\n')) {
  if (line.includes('WR_FACTIONS ') || errors.test(line)) console.log(line);
}
if (result.status !== 0 || errors.test(output) || !output.includes('WR_FACTIONS PASS') ||
    (picker && !output.includes('WR_FACTIONS select Marshal'))) {
  throw new Error(`Faction verification failed. See ${path.join(dir, 'infolog.txt')}`);
}
