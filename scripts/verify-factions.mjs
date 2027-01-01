// npm run verify:factions [-- --picker|--multiple|--roster|--sea|--air|--combat|--strategy|--duels|--focus|--opening|--solar|--grid|--classic|--ballistics|--mixed|--coast]
// The Order of the Last Toll: --votive [--picker] [--sea], --votive --fleet|--air|--strategy|--combat|--roster|--psions,
// --both [--picker], --quick-start, --quick-sea, --quick-combined, --quick-preview, --quick-discount or --balance.
// Two-client deployment: --starts=siege|glasswake|scav|t2|t3|t4|sea|coast.
// Comparative trials: --matchups, --openings, --pushes, --dogfights, --raids or --broadsides.
// Air trials: --interceptors or --escort. Full matches: --campaign [--reverse] [--ajax] [--late] or --barb.
// Pelagic production and abilities: --pelagic. Combat: --pelagic-air, --pelagic-naval or --pelagic-coast [--seed=N].
// Append --pelagic to a deployment, Quick Start, grid or classic check to select The Harbourmaster.
// Union production: --union [--picker|--classic|--grid]. Combat: --union --special [--sea].
// Append --union to --starts or --quick-* for a Union / Dust pairing.
// All-pairs combat: --normal-arena [--counters] [--union] [--pelagic] [--seed=N].
// Ground matches: --normal-campaign <home> <away> (dust, order, union, pelagic, armada, cortex, legion) [--reverse] [--late] [--flank] [--comet] [--opening=scouts|raiders [--peace]] [--seed=N].
// Ravaged Remake: --normal-campaign <defender> <attacker> --flea [--calibrated [--one-technical] [--routes [--outer|--shared-centre]]] [--reverse] [--peace] [--adaptive] [--no-tower] [--knowledge=unfamiliar|informed|experienced] [--seed=N].
// Use one isolated profile per player, plus stock BARb or NullAI opponents.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { once } from 'node:events';
import { valleyScenario, validateCalibration, validateOpening } from './simulation/matchups.mjs';
import { fileURLToPath } from 'node:url';

import {
  CUSTOM_FACTIONS, GLASSWAKE_MODE_PACK_ID, SCAV_MODE_PACK_ID, SIEGE_MODE_PACK_ID,
  SCAV_DEFAULT_MOD_OPTIONS, siegeModOptions, TIER_START_RECOMMENDED_T4_UNITS,
} from '@within-reason/shared';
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
const deployment = process.argv[2]?.match(/^--starts=(siege|glasswake|scav|t2|t3|t4|sea|coast)$/)?.[1];
const modePack = { siege: SIEGE_MODE_PACK_ID, glasswake: GLASSWAKE_MODE_PACK_ID, scav: SCAV_MODE_PACK_ID }[deployment];
const tier = { t2: 't2', sea: 't2', coast: 't2', t3: 't3', t4: 't4', scav: 't3' }[deployment];
const multiple = process.argv.includes('--multiple');
const preview = process.argv.includes('--quick-preview');
const discount = process.argv.includes('--quick-discount');
const combined = process.argv.includes('--quick-combined');
const quickSea = process.argv.includes('--quick-sea');
const quickStart = quickSea || combined || discount || process.argv.includes('--quick-start');
const picker = !!deployment || quickStart || process.argv.includes('--picker');
const columnOnly = ['duels', 'focus', 'opening', 'solar', 'grid', 'classic', 'ballistics', 'mixed', 'coast'];
const scenario = [...columnOnly, 'roster', 'sea', 'air', 'combat', 'strategy', 'fleet', 'psions'].find(name => process.argv.includes('--' + name));
const args = process.argv.slice(2);
const arena = args[0] === '--normal-arena';
const normal = args[0] === '--normal-campaign';
const opening = args.find(arg => arg.startsWith('--opening='))?.slice('--opening='.length);
const pelagic = args.includes('--pelagic');
const mechanics = pelagic && args.length === 1;
const naval = ['--pelagic-naval', '--pelagic-coast'].includes(args[0]);
const airTrial = args[0] === '--pelagic-air';
const union = args.includes('--union');
const special = args.includes('--special');
const menus = scenario === 'grid' || scenario === 'classic';
const production = union && !special && !deployment && !quickStart && !preview && !normal && !arena && !menus;
const factions = {union: 'The Union of Independent Appliances', pelagic: 'The Pelagic Assembly', dust: 'Dust Column', order: 'The Order of the Last Toll', armada: 'Armada', cortex: 'Cortex', legion: 'Legion'};
const [home, away] = normal ? args.splice(1, 2) : [];
validateOpening(opening, { away, comet: args.includes('--comet'), late: args.includes('--late'), flank: args.includes('--flank') });
const flea = normal && args.includes('--flea');
const valley = valleyScenario(home, away, args);
const { calibrated, oneTechnical } = valley ? { calibrated: true, oneTechnical: false } : validateCalibration({ home, away, flea, args });
const knowledge = args.find(arg => arg.startsWith('--knowledge='))?.slice('--knowledge='.length);
if (knowledge !== undefined && (!flea || home !== 'armada' || away !== 'dust' ||
    !['unfamiliar', 'informed', 'experienced'].includes(knowledge))) {
  throw new Error('Knowledge trials use --normal-campaign armada dust --flea with a supported familiarity level.');
}
const mirror = calibrated && away === 'cortex';
if (flea && ((!mirror && !['armada', 'dust'].includes(away)) || (!knowledge && !['dust', 'cortex'].includes(home)) ||
    opening || ['--comet', '--late', '--flank'].some(arg => args.includes(arg)))) {
  throw new Error('Flea trials require Cortex or Dust defending against Armada or Dust on Ravaged Remake.');
}
const seed = normal || arena || naval ? args.find(arg => arg.startsWith('--seed='))?.slice(7) ?? '1' : undefined;
if (normal && (!Object.hasOwn(factions, home) || (home === away && !mirror) || !Object.hasOwn(factions, away) ||
    !/^[1-9]\d{0,8}$/.test(seed))) throw new Error('Invalid ground match sides or seed');
if ((arena || naval) && !/^[1-9]\d{0,8}$/.test(seed)) throw new Error('Invalid arena seed');
const trial = ['pelagic-coast', 'pelagic-naval', 'pelagic-air', 'normal-arena', 'normal-campaign', 'quick-start', 'quick-sea', 'quick-combined', 'quick-preview', 'quick-discount', 'matchups', 'openings', 'pushes', 'dogfights', 'raids', 'broadsides', 'interceptors', 'escort', 'campaign', 'barb'].find(name => args.includes('--' + name));
const pushes = trial === 'pushes';
const both = !!deployment || quickStart || process.argv.includes('--both') || trial === 'openings' || pushes;
const balance = process.argv.includes('--balance');
const votive = !!trial || both || balance || process.argv.includes('--votive');
const sea = naval || mechanics || deployment === 'sea' || deployment === 'coast' || quickSea || trial === 'broadsides' || scenario === 'sea' || scenario === 'fleet' || scenario === 'coast';
const campaign = trial === 'campaign';
const match = normal || campaign || trial === 'barb';
const flags = special && union ? ['--union', '--special', '--sea']
  : production ? ['--union', '--picker']
  : deployment ? ['--starts=' + deployment]
  : naval ? [args[0], '--seed=' + seed]
  : arena ? ['--normal-arena', '--seed=' + seed]
  : normal ? ['--normal-campaign', '--reverse', '--comet', '--late', '--flank', '--seed=' + seed]
  : campaign ? ['--campaign', '--reverse', '--ajax', '--late']
  : trial ? ['--' + trial]
  : ['--multiple', '--picker', '--both', '--balance', '--votive', ...(scenario ? ['--' + scenario] : [])];
if (arena && !union && !pelagic) flags.push('--counters');
if (knowledge) flags.push('--knowledge=' + knowledge);
if (valley) flags.push('--death-valley', '--screen');
if (flea) flags.push('--flea', '--calibrated', '--one-technical', '--routes', '--outer', '--shared-centre', '--peace', '--adaptive', '--no-tower');
if (normal && opening) flags.push('--opening=' + opening, '--peace');
if (mechanics) flags.push('--pelagic');
if (deployment || quickStart || preview || arena || menus) flags.push('--pelagic', '--union');
if (union && pelagic && !arena) throw new Error('Select one starting faction');
if (args.some(arg => !flags.includes(arg)) || new Set(args).size !== args.length ||
    (votive && columnOnly.includes(scenario)) || (multiple && args.length !== 1) || ((both || balance) && args.includes('--votive')) ||
    (scenario && (both || balance)) || (balance && (both || picker)) || (!votive && ['fleet', 'psions'].includes(scenario)) ||
    (picker && scenario && !(votive && scenario === 'sea'))) {
  throw new Error('Select one faction test scenario. See usage in scripts/verify-factions.mjs');
}
const classic = scenario === 'classic';
const graphical = preview || menus;
const observer = { focus: 'duels', solar: 'opening', classic: 'grid' }[scenario] ?? scenario;
const observerFile = mechanics ? 'verify-pelagic.lua'
  : naval ? `verify-${trial}.lua`
  : airTrial ? 'verify-votive-dogfights.lua'
  : production ? 'verify-union.lua'
  : special ? 'verify-union-special.lua'
  : deployment ? 'verify-faction-starts.lua'
  : preview ? 'verify-faction-quick-preview.lua'
  : quickStart ? 'verify-faction-quick-start.lua'
  : arena && args.includes('--counters') ? 'verify-counters.lua'
  : arena ? 'verify-votive-matchups.lua'
  : flea ? 'verify-flea.lua'
  : normal ? 'normal-campaign.lua'
  : pushes ? 'verify-votive-openings.lua'
  : trial === 'interceptors' ? 'verify-votive-dogfights.lua'
  : trial ? `verify-votive-${trial}.lua`
  : balance ? 'verify-votive-balance.lua'
  : votive && scenario && scenario !== 'sea' ? 'verify-votive-' + scenario + '.lua'
  : votive ? 'verify-votive.lua'
  : observer ? 'verify-column-' + observer + '.lua'
  : 'verify-factions.lua';
console.log(engineVersion, gameType, dir, observerFile, process.argv.slice(2).join(' '));

const comet = normal && args.includes('--comet');
const archive = valley ? 'death_valley_v1.0.1.sd7' : flea ? 'ravaged_remake_v1.2.sd7' : comet ? 'comet_catcher_remake_1.8.sd7' : sea ? 'supreme_isthmus_v2.1.sd7' : 'full_metal_plate_1.7.sd7';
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
const allPacks = classic || quickStart || preview || naval || airTrial || special || (arena && union) || home === 'pelagic' || away === 'pelagic' || (pelagic && !mechanics);
const unitIds = allPacks ? CUSTOM_FACTIONS.map(f => f.commander) : [];
if (!allPacks) {
  if (mechanics) unitIds.push('zzz_pelagic_commander');
  else {
    if (votive && !(deployment && union)) unitIds.push('zzz_votive_commander');
    if (!production && (!votive || both || normal || (trial && !match))) unitIds.push('zzz_column_marshal');
    if (union || home === 'union' || away === 'union') unitIds.push('zzz_union_foreman');
  }
}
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
if (tier === 't4') unitIds.push(...TIER_START_RECOMMENDED_T4_UNITS);
const built = modePack ? service.buildModeArchiveForGameType(modePack, gameType, 'factions', unitIds, deployment)
  : service.buildStandardMutatorForGameType({
    featureIds: tier ? ['tier-start'] : [],
    unitIds, baseGameType: gameType, roomId: 'factions', gameMode: 'standard',
  });
if (normal) console.log('Campaign pack', built.spec.fileName);
if (arena) console.log('Arena pack', built.spec.fileName);
const games = path.join(dir, 'games');
fs.mkdirSync(games);
fs.writeFileSync(path.join(games, built.spec.fileName), built.buffer);
function campaignConfig() {
  // Both optional strings have been checked against a fixed vocabulary.
  const fields = [
    `home="${home}"`, `away="${away}"`, `comet=${comet}`,
    ...['flank', 'late', 'peace', 'adaptive', 'outer'].map(key => `${key}=${args.includes('--' + key)}`),
    `sharedCentre=${args.includes('--shared-centre')}`, `calibrated=${calibrated}`, `oneTechnical=${oneTechnical}`,
    `noTower=${args.includes('--no-tower')}`,
  ];
  fields.push(`routes=${valley || args.includes('--routes')}`);
  if (valley) fields.push('valley=true', `screen=${args.includes('--screen')}`);
  if (opening) fields.push(`opening="${opening}"`);
  if (knowledge) fields.push(`knowledge="${knowledge}"`);
  return Buffer.from(`return {${fields.join(',')}}`);
}

const testArchive = buildDeterministicZip([
  ...(preview ? [{
    path: 'luarules/gadgets/zzz_verify_position.lua',
    data: Buffer.from(`function gadget:GetInfo() return {name="Test start position", layer=500, enabled=true} end
if gadgetHandler:IsSyncedCode() then
    function gadget:Initialize()
        Spring.SetTeamStartPosition(0, 1400, Spring.GetGroundHeight(1400, 1400), 1400)
    end
end`),
  }] : []),
  ...(pushes ? [{
    path: 'luarules/configs/zzz_verify_pushes.lua',
    data: fs.readFileSync(new URL('verify-column-pushes.lua', import.meta.url)),
  }] : []),
  ...(trial === 'interceptors' ? [{
    path: 'luarules/configs/zzz_verify_interceptors.lua', data: Buffer.from('return true'),
  }] : []),
  ...(normal ? [{
    path: 'luarules/configs/zzz_normal_campaign.lua',
    data: campaignConfig(),
  }] : []),
  ...(campaign ? [{
    path: 'luarules/configs/zzz_verify_campaign.lua', data: Buffer.from(`return {ajax=${args.includes('--ajax')},late=${args.includes('--late')}}`),
  }] : []),
  ...(multiple || (both && picker) ? [{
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
    data: Buffer.from(`local scenario = "${deployment ?? scenario ?? trial ?? (special ? 'special' : 'start')}"\n` +
      `local pelagic = ${pelagic}\n` +
      `local union = ${union}\n` +
      (trial === 'matchups' || arena ? `local arenaSeed = ${arena ? seed : 'nil'}\n` : '') +
      fs.readFileSync(new URL(observerFile, import.meta.url), 'utf8')),
  },
]);
fs.writeFileSync(path.join(games, 'test.sdz'), testArchive);

const bot = (mechanics || scenario || votive || union) && trial !== 'barb' ? 'ShortName=NullAI; Version=0.1;' : 'ShortName=BARb; Version=stable;';
const pickedFaction = pelagic ? factions.pelagic : union ? factions.union : factions.order;
const first = quickStart || preview ? 'Armada'
  : picker || multiple ? 'Cortex'
  : mechanics || production || special || (menus && (pelagic || union)) ? pickedFaction
  : votive ? factions.order : factions.dust;
const sides = normal ? [factions[home], factions[away]] : mechanics || scenario || special || balance || (trial && !both) ? [first, match ? 'Legion' : 'Cortex'] : [first, 'Armada', 'Cortex', 'Legion'];
if (both) sides.push(quickStart ? 'Armada' : 'Dust Column');
const starts = [[512, 512], [3600, 512], [512, 3600], [3600, 3600], [2048, 3600]];
if (multiple) sides.push('Fixture');
const twoPlayers = multiple || both;
const matchStarts = valley ? [[3488,656],[2656,6512]] : flea ? [[816,4416], [4304,704]] : comet ? [[1040,2608], [7152,3536]] : normal && !args.includes('--late') ? [[4096, 6144], [8192, 6144]] : [[2048, 6144], [10240, 6144]];
if (args.includes('--reverse')) matchStarts.reverse();
const teams = sides.map((side, i) => {
  const [x, z] = match ? matchStarts[i] : starts[sides.length === 2 && i ? 2 : i];
  const ai = i && i !== 4 ? `[AI${i - 1}]{Name=Bot${i}; ${bot} Team=${i}; Host=0;}` : '';
  return `
  [TEAM${i}]{TeamLeader=${i === 4 ? 1 : 0}; AllyTeam=${i}; Side=${side}; StartPosX=${x}; StartPosZ=${z};}
  [ALLYTEAM${i}]{NumAllies=0;}
  ${ai}`;
});
let port = 0;
if (twoPlayers) {
  const socket = createSocket('udp4');
  socket.bind(0, '127.0.0.1');
  await once(socket, 'listening');
  port = socket.address().port;
  socket.close();
  await once(socket, 'close');
}
const quickMode = discount ? 'factory_discount_only' : combined ? 'factory_discount'
  : quickStart || preview ? 'enabled' : null;
// Same team and AI layout as the cooperative lobbies, with fixed starts to avoid mouse input.
function deploymentScript() {
  const options = deployment === 'siege' ? siegeModOptions({})
    : deployment === 'glasswake' ? { gw_enabled: 1, gw_enemy_team: 2, gw_difficulty: 'surge', gw_waves: 6,
      deathmode: 'neverend', draft_mode: 'disabled', quick_start: 'disabled' }
    : deployment === 'scav' ? { ...SCAV_DEFAULT_MOD_OPTIONS } : {};
  if (tier) {
    const branches = { t2: '0:bots,1:vehicles', t3: '0:air,1:air', sea: '0:sea,1:sea', coast: '0:sea,1:sea',
      scav: '0:vehicles,1:bots', t4: '0:vehicles,1:bots' };
    Object.assign(options, { quick_start: 'disabled', zzz_tier_start_tier: tier,
      zzz_tier_start_eco_scale: 1, zzz_tier_start_team_branches: branches[deployment] });
  }
  const ai = { siege: 'RaptorsAI', scav: 'ScavengersAI' }[deployment] ?? 'NullAI';
  const x = deployment === 'glasswake' ? 6144 : 1536;
  return `[GAME]{
    GameType=WR Factions Test 1;
    MapName=${sea ? 'Supreme Isthmus v2.1' : 'Full Metal Plate 1.7'};
    StartPosType=3; FixedRNGSeed=1; IsHost=1; HostIP=127.0.0.1; HostPort=${port}; MyPlayerName=Player;
    [PLAYER0]{Name=Player; Team=0; Spectator=0;}
    [PLAYER1]{Name=Second; Team=1; Spectator=0;}
    [TEAM0]{TeamLeader=0; AllyTeam=0; Side=Armada; StartPosX=${x}; StartPosZ=4096;}
    [TEAM1]{TeamLeader=1; AllyTeam=0; Side=Cortex; StartPosX=${x}; StartPosZ=8192;}
    [TEAM2]{TeamLeader=0; AllyTeam=1; Side=Cortex; StartPosX=10752; StartPosZ=6144;}
    [AI0]{Name=Enemy; ShortName=${ai}; Team=2; Host=0;}
    [ALLYTEAM0]{NumAllies=0; StartRectLeft=0; StartRectTop=0; StartRectRight=0.3; StartRectBottom=1;}
    [ALLYTEAM1]{NumAllies=0; StartRectLeft=0.7; StartRectTop=0; StartRectRight=1; StartRectBottom=1;}
    [MODOPTIONS]{${Object.entries(options).map(([k,v]) => k + '=' + v + ';').join('\n')}}
  }`;
}
// The rendered menu check goes straight from White Goods to a Tow Truck.
// Supply the energy up front so the test can inspect the constructor menu.
const menuResources = menus && union ? 'startenergy=6000;startenergystorage=6000;' : '';
const script = deployment ? deploymentScript() : `[GAME]{
  GameType=WR Factions Test 1;
  MapName=${valley ? 'Death Valley v1.0.1' : flea ? 'Ravaged Remake v1.2' : comet ? 'Comet Catcher Remake 1.8' : sea ? 'Supreme Isthmus v2.1' : 'Full Metal Plate 1.7'};
  StartPosType=${preview ? 2 : 3};
  ${normal || arena || naval ? 'FixedRNGSeed=' + seed + ';' : mechanics || airTrial || quickStart || pushes || ['duels', 'ballistics', 'mixed', 'coast'].includes(observer) ? 'FixedRNGSeed=1;' : ''}
  IsHost=1;
  HostIP=127.0.0.1;
  HostPort=${port};
  MyPlayerName=Player;
  [PLAYER0]{Name=Player; Team=0; Spectator=0;}
  ${twoPlayers ? '[PLAYER1]{Name=Second; Team=4; Spectator=0;}' : ''}
  [MODOPTIONS]{experimentallegionfaction=1;${menuResources}${quickMode ? 'quick_start=' + quickMode + ';quick_start_amount=normal;' : ''}${match ? 'deathmode=com;fixedallies=1;' : ''}${both ? 'wr_verify_both=1;' : ''}}
  ${teams.join('\n')}
}`;
async function run(profile, game) {
  const scriptPath = path.join(profile, 'script.txt');
  const config = path.join(profile, 'springsettings.cfg');
  fs.writeFileSync(scriptPath, game);
  fs.writeFileSync(config, 'LogFlush = 1\nSound = 0\n');
  if (classic) {
    const ui = path.join(profile, 'LuaUI', 'Config');
    fs.mkdirSync(ui, { recursive: true });
    fs.writeFileSync(path.join(ui, 'BYAR.lua'),
      'return { data = {}, order = { ["Grid menu"] = 0, ["Build menu"] = 127 }, replaced = {} }');
  }
  if (graphical) fs.appendFileSync(config, [
    'Fullscreen = 0', 'WindowBorderless = 0', 'WindowState = 0',
    'XResolutionWindowed = 1600', 'YResolutionWindowed = 900', '',
  ].join('\n'));
  const child = spawn(path.join(engine, graphical ? 'spring' : 'spring-headless'), [
    '--isolation-dir', profile, '--write-dir', profile, '--config', config, scriptPath,
  ], { cwd: profile, stdio: 'ignore', timeout: arena ? 900000 : naval ? 600000 : match ? 360000 : graphical || trial || special || columnOnly.includes(scenario) ? 240000 : balance ? 145000 : 90000 });
  const [status] = await once(child, 'close');
  const log = path.join(profile, 'infolog.txt');
  // Sound=0 reports impact samples as unavailable (also for stock explosions).
  // Ignore only this warning for a weapon clip present in the composed archive.
  const output = fs.readFileSync(log, 'utf8').replace(
    /Warning: \[LoadSoundFile\] could not load sound "(zzz_union_\w+_fire)" from \{Unit,Weapon\}Def/g,
    (warning, name) => built.buffer.includes(`sounds/weapons/${name}.wav`) ? '' : warning,
  );
  const errors = /(?:\bError\b.*(?:zzz_(?:wr_faction|wr_buildmenu|column|verify_grid|verify_factions|dust_|votive|pelagic|union)|gui_factionpicker|gui_quick_start|game_quick_start)|LuaRules.*Error in|WR_FACTIONS FAIL|Sync error for|(?:missing|failed to load|could not load|not found).*zzz_(?:votive|pelagic|union)_|zzz_(?:votive|pelagic|union)_.*(?:missing|not found))/i;
  for (const line of output.split('\n')) {
    if (line.includes('WR_FACTIONS ') || (deployment && line.includes('[zzz_tier_start]')) || errors.test(line)) console.log(line);
  }
  if (graphical) {
    const shots = path.join(profile, 'screenshots');
    const files = fs.existsSync(shots) ? fs.readdirSync(shots).filter(file =>
      /\.png$/i.test(file) && fs.statSync(path.join(shots, file)).size > 0) : [];
    console.log('Screenshots', files.map(file => path.join(shots, file)));
    if (files.length < (preview ? CUSTOM_FACTIONS.length + 2 : 4)) throw new Error('Missing grid screenshots. See ' + log);
  }
  const click = multiple ? (profile === dir ? 'Dust Column' : 'Fixture')
    : both && picker ? (profile === dir ? pickedFaction : factions.dust) : null;
  if (balance && (output.match(/WR_FACTIONS .*dps\/100m=/g) ?? []).length !== 7) {
    throw new Error(`Missing combat results. See ${log}`);
  }
  if (status !== 0 || errors.test(output) || !output.includes('WR_FACTIONS PASS') ||
      (multiple && !output.includes('WR_FACTIONS spawn fixture zzz_fixture_commander')) ||
      (click && !output.includes('WR_FACTIONS clicked ' + click)) ||
      (picker && !both && !output.includes('WR_FACTIONS select ' + (production ? 'Foreman' : votive ? 'Votive' : 'Marshal')))) {
    throw new Error(`Faction verification failed. See ${log}`);
  }
}

const profiles = [[dir, script]];
if (twoPlayers) {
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
// A full Death Valley sweep would otherwise retain 9 GiB of identical private map copies.
if (valley) fs.unlinkSync(path.join(dir, 'maps', archive));
