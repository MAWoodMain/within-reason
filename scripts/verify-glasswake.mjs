// npm run verify:glasswake [-- victory|defeat|coop]
// Play the production pack at accelerated sim speed. A separate observer
// archive supplies stock defenses in the victory scenario and checks outcomes.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ModOptionsCatalogService } from '../server/dist/src/catalog/modOptionsParser.js';
import { MutatorService } from '../server/dist/src/mutators/mutatorService.js';
import { buildDeterministicZip } from '../server/dist/src/mutators/zipBuilder.js';
import { resolveDefaultBarDataDir, resolveEngineDir } from '../server/dist/src/orchestrator/matchRunner.js';

const scenarios = ['victory', 'defeat', 'coop'];
const selected = process.argv.slice(2);
if (selected.length && (selected.length !== 1 || !scenarios.includes(selected[0]))) {
  throw new Error('Expected victory, defeat or coop. Omit to run all three.');
}
const root = fileURLToPath(new URL('../', import.meta.url));
const barDataDir = path.resolve(resolveDefaultBarDataDir());
const { engineVersion, gameType } = new ModOptionsCatalogService({ barDataDir }).resolveDefaultGameAndEngine();
const engine = resolveEngineDir(barDataDir, engineVersion);
const sandbox = path.join(root, '.test-sandbox');
fs.mkdirSync(sandbox, { recursive: true });

for (const scenario of selected.length ? selected : scenarios) {
  const dir = fs.mkdtempSync(path.join(sandbox, 'glasswake-' + scenario + '-'));
  console.log(scenario, engineVersion, gameType, dir);
  // The installed rapid packages are read-only inputs. Caches, AI state,
  // settings and all match output go to the scenario's private profile.
  for (const name of ['packages', 'pool']) {
    fs.symlinkSync(path.join(barDataDir, name), path.join(dir, name), 'dir');
  }
  for (const name of ['AI', 'base', 'fonts', 'luaui.lua', 'cmdcolors.txt', 'ctrlpanel.txt']) {
    const src = path.join(engine, name);
    if (fs.existsSync(src)) fs.cpSync(src, path.join(dir, name), { recursive: true, dereference: true });
  }
  const map = 'comet_catcher_remake_1.8.sd7';
  fs.mkdirSync(path.join(dir, 'maps'));
  fs.copyFileSync(path.join(barDataDir, 'maps', map), path.join(dir, 'maps', map));

  const service = new MutatorService({ cacheDir: dir, mutatorsDirs: [path.join(root, 'mutators')] });
  const built = service.buildModeArchiveForGameType('glasswake', gameType, 'verify', [], 'glasswake');
  const games = path.join(dir, 'games');
  fs.mkdirSync(games);
  fs.writeFileSync(path.join(games, built.spec.fileName), built.buffer);
  const observer = buildDeterministicZip([
    {
      path: 'modinfo.lua',
      data: Buffer.from(`return {
        name="WR Glasswake Test", version="1", shortName="BYAR", game="Beyond All Reason",
        shortGame="BYAR", modtype=1, depend={"${built.spec.gameType}"}
      }`),
    },
    {
      path: 'luarules/gadgets/zzz_verify_glasswake.lua',
      data: fs.readFileSync(new URL('verify-glasswake.lua', import.meta.url)),
    },
  ]);
  fs.writeFileSync(path.join(games, 'test.sdz'), observer);

  const script = path.join(dir, 'script.txt');
  const config = path.join(dir, 'springsettings.cfg');
  // NullAI stands in for the second commander in the co-op scaling check.
  const enemy = scenario === 'coop' ? 2 : 1;
  const ally = scenario === 'coop' ? `
    [TEAM1]{TeamLeader=0; AllyTeam=0; Side=Cortex; StartPosX=3072; StartPosZ=4096;}
    [AI1]{Name=Ally; ShortName=NullAI; Version=0.1; Team=1; Host=0;}` : '';
  fs.writeFileSync(config, 'LogFlush = 1\nSound = 0\n');
  fs.writeFileSync(script, `[GAME]{
    GameType=WR Glasswake Test 1;
    MapName=Comet Catcher Remake 1.8;
    StartPosType=3;
    IsHost=1;
    HostIP=127.0.0.1;
    HostPort=0;
    MyPlayerName=Player;
    FixedRNGSeed=418;
    [PLAYER0]{Name=Player; Team=0; Spectator=0;}
    [TEAM0]{TeamLeader=0; AllyTeam=0; Side=Armada; StartPosX=4096; StartPosZ=4096;}
    [TEAM${enemy}]{TeamLeader=0; AllyTeam=1; Side=Cortex; StartPosX=512; StartPosZ=512;}
    [AI0]{Name=Glasswake; ShortName=NullAI; Version=0.1; Team=${enemy}; Host=0;}
    ${ally}
    [ALLYTEAM0]{NumAllies=0;}
    [ALLYTEAM1]{NumAllies=0;}
    [MODOPTIONS]{
      deathmode=neverend;
      draft_mode=disabled;
      quick_start=disabled;
      gw_enabled=1;
      gw_enemy_team=${enemy};
      gw_difficulty=surge;
      gw_waves=6;
      wr_verify=${scenario};
    }
  }`);

  const child = spawn(path.join(engine, 'spring-headless'), [
    '--isolation-dir', dir, '--write-dir', dir, '--config', config, script,
  ], { cwd: dir, stdio: 'ignore', timeout: 150000 });
  const [status] = await once(child, 'close');
  const log = path.join(dir, 'infolog.txt');
  const output = fs.readFileSync(log, 'utf8');
  const errors = /LuaRules.*Error in|stack traceback|Sync error for|(?:missing|failed to load|could not load|not found|error).*(?:zzz_gw_|glasswake)|(?:zzz_gw_|glasswake).*(?:missing|not found|error)/i;
  for (const line of output.split('\n')) {
    if (line.includes('GW_CHECK ') || errors.test(line)) console.log(line);
  }
  if (status !== 0 || errors.test(output) || !output.includes('GW_CHECK PASS ' + scenario)) {
    throw new Error(`Glasswake ${scenario} verification failed. See ${log}`);
  }
}
