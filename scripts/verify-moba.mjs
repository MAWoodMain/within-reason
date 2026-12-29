// npm run verify:moba [-- reaper tempest ...] after npm run build.
// npm run verify:moba -- --match 0 runs a full 5v5. Odd indices swap the sides.
// By default run each champion as the local human so that class selection follows the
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
// Two lineups per fixture, in top/jungle/mid/bot/support order.
const fixtures = [
  ['juggernaut reaper mage marksman support', 'marshal juggernaut tempest marksman support'],
  ['reaper marshal tempest marksman support', 'juggernaut reaper mage marksman marshal'],
  ['marshal reaper mage tempest support', 'juggernaut marshal tempest marksman support'],
  ['juggernaut marshal mage marksman support', 'reaper juggernaut tempest marksman marshal'],
];
const match = process.argv[2] === '--match';
const index = Number(process.argv[3] ?? '0');
if (match && (!Number.isInteger(index) || index < 0 || index >= fixtures.length * 2 || process.argv.length > 4)) {
  throw new Error('Expected --match with one fixture index from 0 to ' + (fixtures.length * 2 - 1));
}
const draft = match ? fixtures[Math.floor(index / 2)].slice() : [];
if (match && index % 2) draft.reverse();
const picks = draft.flatMap(lineup => lineup.split(' '));
const selected = match ? [] : process.argv.slice(2);
if (!classes.length || [...selected, ...picks].some(id => !classes.includes(id))) {
  throw new Error('Expected champion IDs from ' + classes.join(', '));
}

const sandbox = path.join(root, '.test-sandbox', 'moba');
fs.mkdirSync(sandbox, { recursive: true });
const dir = fs.mkdtempSync(path.join(sandbox, match ? 'draft-' + index + '-' : 'champions-'));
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
// Shadow only the pick in the test archive. Match rules, bot decisions, economy
// and combat all run normally. Check the actual lineup in the log below.
const overrides = [];
if (match) {
  const file = 'luarules/gadgets/zzz_moba_champions.lua';
  const source = fs.readFileSync(path.join(root, 'mutators', MOBA_MODE_PACK_ID, file), 'utf8');
  const picker = 'local classId = order[(idx % #order) + 1]';
  if (!source.includes(picker)) throw new Error('Update the test archive draft override');
  const roster = picks.map(id => JSON.stringify(id)).join(', ');
  overrides.push({ path: file, data: Buffer.from(source.replace(picker, `local classId = ({${roster}})[tid + 1]`)) });
}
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
    data: fs.readFileSync(new URL(match ? 'verify-moba-match.lua' : 'verify-moba.lua', import.meta.url)),
  },
  ...overrides,
]));

const rm = new RoomManager();
const room = rm.createCustomRoom({
  passcode: 'verify-moba', hostName: 'Player', hostPort: 8452, gameMode: 'moba',
  engineVersion, gameType, mapName: MOBA_MAP_NAME,
});
for (const allyTeamId of match ? [0, 0, 0, 0, 1, 1, 1, 1, 1] : [1]) {
  rm.addAiSlot(room.roomId, room.memberId, { allyTeamId, aiShortName: 'NullAI', aiKind: 'lua' });
}
const { customScriptInput: input } = rm.buildCustomLaunchPlan(room.roomId);
const config = path.join(dir, 'springsettings.cfg');
fs.writeFileSync(config, 'LogFlush = 1\nSound = 0\nRecordDemo = 0\n');
const lanes = ['top', 'jungle', 'mid', 'bot', 'support'];
const roles = picks.map((_, t) => t + ':' + lanes[t % 5]).join(',');
for (const id of match ? ['match'] : selected.length ? selected : classes) {
  const script = path.join(dir, 'script.txt');
  let start = generateCustomStartScript({
    ...input, hostPort: 8452, gameType: 'WR MOBA Test 1',
    modOptions: { ...input.modOptions, ...(match ? { moba_team_lanes: roles } : { wr_champion: id }) },
  });
  if (match) {
    // Replace the local host with a tenth bot and observe as a spectator.
    start = start.replace('Spectator=0;', 'Spectator=1;')
      .replace('[AI0]', '[AI11] { Name=BlueTop; ShortName=NullAI; Host=0; Team=0; }\n    [AI0]');
  }
  fs.writeFileSync(script, start.replace('HostPort=8452;', 'HostPort=0;\n    MyPlayerName=Player;')
    .replace('OnlyLocal=0;', 'OnlyLocal=1;'));
  const child = spawn(path.join(engine, 'spring-headless'), [
    '--isolation-dir', dir, '--write-dir', dir, '--config', config, script,
  ], { cwd: dir, stdio: 'ignore', timeout: match ? 1200000 : 90000 });
  const [status] = await once(child, 'close');
  const log = path.join(dir, id + '.log');
  fs.renameSync(path.join(dir, 'infolog.txt'), log);
  const output = fs.readFileSync(log, 'utf8');
  const errors = /LuaRules::RunCallInTraceback|LuaRules.*Error in|stack traceback|Sync error for|(?:missing|failed to load|could not load|not found|error).*zzz_moba_|zzz_moba_.*(?:missing|not found|error)/i;
  for (const line of output.split('\n')) {
    if (line.includes(match ? 'RIFT5 ' : 'MOBA_CHECK ') || errors.test(line)) console.log(line);
  }
  const complete = match
    ? /RIFT5 winner [0-9]+ [01]\b/.test(output) &&
      picks.every((pick, t) => output.includes(`RIFT5 stats 90 ${t} ${pick} `))
    : output.includes('MOBA_CHECK PASS ' + id);
  if (status !== 0 || errors.test(output) || !complete) {
    console.error(`MOBA ${id} verification failed. See ${log}`);
    process.exitCode = 1;
  }
}
