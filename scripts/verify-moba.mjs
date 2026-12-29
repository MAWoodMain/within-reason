// npm run verify:moba [-- reaper tempest ...] after npm run build.
// Run each champion as the local human so that class selection follows the
// normal UI message path. No patched dedicated server or worker is required.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ModOptionsCatalogService } from '../server/dist/src/catalog/modOptionsParser.js';
import { MutatorService } from '../server/dist/src/mutators/mutatorService.js';
import { buildDeterministicZip } from '../server/dist/src/mutators/zipBuilder.js';
import { resolveDefaultBarDataDir, resolveEngineDir } from '../server/dist/src/orchestrator/matchRunner.js';
import { generateCustomStartScript } from '../server/dist/src/orchestrator/scriptGenerator.js';
import { MOBA_MAP_NAME, MOBA_MODE_PACK_ID, RoomManager } from '../server/dist/src/rooms/roomManager.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const barDataDir = path.resolve(resolveDefaultBarDataDir());
const { engineVersion, gameType } = new ModOptionsCatalogService({ barDataDir }).resolveDefaultGameAndEngine();
const engine = resolveEngineDir(barDataDir, engineVersion);
const cache = process.env.WITHIN_REASON_CACHE_DIR || process.env.BAR_RESUME_CACHE_DIR ||
  path.join(os.homedir(), '.within-reason', 'data');
const map = 'rifted_v2.sd7';
const source = [barDataDir, cache].map(dir => path.resolve(dir, 'maps', map)).find(file => fs.existsSync(file));
if (!source) throw new Error('Install Rifted_V2 first');

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'mutators', MOBA_MODE_PACK_ID, 'pack.json')));
const classes = manifest.units.flatMap(({ id }) => id.match(/^zzz_moba_com_([a-z]+)$/)?.[1] ?? []);
const selected = process.argv.slice(2);
if (!classes.length || selected.some(id => !classes.includes(id))) {
  throw new Error('Expected champion IDs from ' + classes.join(', '));
}

const sandbox = path.join(root, '.test-sandbox', 'moba');
fs.mkdirSync(sandbox, { recursive: true });
const dir = fs.mkdtempSync(path.join(sandbox, 'champions-'));
console.log(engineVersion, gameType, dir);
for (const name of ['packages', 'pool']) {
  fs.symlinkSync(path.join(barDataDir, name), path.join(dir, name), 'dir');
}
for (const name of ['AI/Interfaces', 'AI/Skirmish/NullAI', 'base', 'fonts', 'luaui.lua', 'cmdcolors.txt', 'ctrlpanel.txt']) {
  const src = path.join(engine, name);
  if (fs.existsSync(src)) fs.cpSync(src, path.join(dir, name), { recursive: true, dereference: true });
}
fs.mkdirSync(path.join(dir, 'maps'));
fs.copyFileSync(source, path.join(dir, 'maps', map));

const service = new MutatorService({ cacheDir: dir, mutatorsDirs: [path.join(root, 'mutators')] });
const built = service.buildModeArchiveForGameType(MOBA_MODE_PACK_ID, gameType, 'verify');
const games = path.join(dir, 'games');
fs.mkdirSync(games);
fs.writeFileSync(path.join(games, built.spec.fileName), built.buffer);
fs.writeFileSync(path.join(games, 'test.sdz'), buildDeterministicZip([
  {
    path: 'modinfo.lua',
    data: Buffer.from(`return {
      name="WR MOBA Test", version="1", shortName="BYAR", game="Beyond All Reason",
      shortGame="BYAR", modtype=1, depend={"${built.spec.gameType}"}
    }`),
  },
  {
    path: 'luarules/gadgets/zzz_verify_moba.lua',
    data: fs.readFileSync(new URL('verify-moba.lua', import.meta.url)),
  },
]));

const rm = new RoomManager();
const room = rm.createCustomRoom({
  passcode: 'verify-moba', hostName: 'Player', hostPort: 8452, gameMode: 'moba',
  engineVersion, gameType, mapName: MOBA_MAP_NAME,
});
rm.addAiSlot(room.roomId, room.memberId, { allyTeamId: 1, aiShortName: 'NullAI', aiKind: 'lua' });
const { customScriptInput: input } = rm.buildCustomLaunchPlan(room.roomId);
const config = path.join(dir, 'springsettings.cfg');
fs.writeFileSync(config, 'LogFlush = 1\nSound = 0\nRecordDemo = 0\n');
for (const id of selected.length ? selected : classes) {
  const script = path.join(dir, 'script.txt');
  const start = generateCustomStartScript({
    ...input, hostPort: 8452, gameType: 'WR MOBA Test 1',
    modOptions: { ...input.modOptions, wr_champion: id },
  });
  fs.writeFileSync(script, start.replace('HostPort=8452;', 'HostPort=0;\n    MyPlayerName=Player;')
    .replace('OnlyLocal=0;', 'OnlyLocal=1;'));
  const child = spawn(path.join(engine, 'spring-headless'), [
    '--isolation-dir', dir, '--write-dir', dir, '--config', config, script,
  ], { cwd: dir, stdio: 'ignore', timeout: 90000 });
  const [status] = await once(child, 'close');
  const log = path.join(dir, id + '.log');
  fs.renameSync(path.join(dir, 'infolog.txt'), log);
  const output = fs.readFileSync(log, 'utf8');
  const errors = /LuaRules::RunCallInTraceback|LuaRules.*Error in|stack traceback|Sync error for|(?:missing|failed to load|could not load|not found|error).*zzz_moba_|zzz_moba_.*(?:missing|not found|error)/i;
  for (const line of output.split('\n')) {
    if (line.includes('MOBA_CHECK ') || errors.test(line)) console.log(line);
  }
  if (status !== 0 || errors.test(output) || !output.includes('MOBA_CHECK PASS ' + id)) {
    console.error(`MOBA ${id} verification failed. See ${log}`);
    process.exitCode = 1;
  }
}
