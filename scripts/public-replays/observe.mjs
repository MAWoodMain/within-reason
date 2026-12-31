// Trusted operator only. This CLI launches installed Recoil, never a server request.
import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { crc32, gzipSync, gunzipSync } from 'node:zlib';
import { padl } from './padl.mjs';

const sandbox = fileURLToPath(new URL('../../.test-sandbox/', import.meta.url));
const defaults = JSON.parse(fs.readFileSync(new URL('./standard.json', import.meta.url)));
const startSuggestions = JSON.parse(fs.readFileSync(new URL('./startSuggestions.json', import.meta.url)));
const engine = '2026.09.03';
// Exact rapid packages from the reviewed study window and pilot.
const packages = new Map([
  ['32018-ad135b9', '0da56b6f113ffc0f020a35ba05e387e5'],
  ['32071-e1cbffe', '1fc9fa2b7dea1562a1d6839cdd92ef49'],
  ['32235-f9206a9', '2551e97f3b3a997433acc342ad707dc0'],
  ['32159-bd98fc0', '3b34b33c9fa1378918274e65f5d2786a'],
  ['32279-1d0dc3b', '7f73e4132643185b0fc9d98c44b5b45c'],
  ['32317-cc6cdd6', 'b7e5a4c260457fe1eabb4b17b2e67034'],
]);
const maps = JSON.parse(fs.readFileSync(new URL('../../server/src/strategy/duelMaps.json', import.meta.url)));

class Rejected extends Error {}
function requireThat(ok, message) {
  if (!ok) throw new Rejected(message);
}

// Support the exact line-oriented public startscript format. Reject ambiguous
// assignments rather than interpreting malformed sections differently from Recoil.
function parseScript(script) {
  const blocks = new Map();
  const stack = [];
  let pending;
  for (const raw of script.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (pending) {
      requireThat(line === '{', 'Invalid section');
      stack.push(pending);
      pending = null;
    } else if (line === '}') {
      requireThat(stack.pop(), 'Unbalanced script');
    } else if (/^\[\w+\]$/.test(line)) {
      const name = line.slice(1,-1).toLowerCase();
      requireThat(!blocks.has(name) && (stack.length === 0 ? !blocks.size && name === 'game' :
        stack.length === 1 && /^(?:player\d+|team[01]|allyteam[01]|hostoptions|modoptions|mapoptions|restrict)$/.test(name)),
      'Unsupported or repeated section');
      pending = Object.create(null);
      blocks.set(name,pending);
    } else {
      const field = /^(\w+)=([^;{}]*);$/.exec(line);
      const block = stack.at(-1);
      requireThat(block && field && !Object.hasOwn(block,field[1].toLowerCase()), 'Unsupported script field');
      block[field[1].toLowerCase()] = field[2];
    }
  }
  requireThat(!pending && !stack.length, 'Incomplete script');
  return blocks;
}

export function screen(raw, data, salt) {
  const version = /^Beyond All Reason test-(\d+-[0-9a-f]+)$/.exec(data.game_version)?.[1];
  requireThat(typeof data.game_version === 'string' && typeof data.date === 'string' && packages.has(version) && Object.hasOwn(maps, data.map) && data.engine === engine, 'Unreviewed game, map or engine revision');
  requireThat(data.is_public === true && data.is_ranked === true && data.has_deleted_player === false &&
    data.game_type === 'Duel' && Number.isFinite(data.game_duration) && data.game_duration >= 365 &&
    /^\d{4}-\d{2}-\d{2}$/.test(data.date) && data.players?.length === 2, 'Expected a public ranked duel with historical data');
  requireThat(raw.length >= 352 && raw.toString('ascii',0,16) === 'spring demofile\0' &&
    raw.readInt32LE(16) === 5 && raw.readInt32LE(20) === 352 &&
    raw.toString('utf8',24,280).split('\0')[0] === engine && raw.toString('hex',280,296) === data.replay_id,
  'Replay identity or engine mismatch');
  const size = raw.readInt32LE(304);
  requireThat(size > 0 && size < 1024*1024 && size+352 < raw.length, 'Invalid script length');
  const blocks = parseScript(raw.toString('utf8',352,352+size));
  const game = blocks.get('game');
  requireThat(game.gametype === data.game_version && game.mapname === data.map && game.numteams === '2' &&
    game.numallyteams === '2' && game.numrestrictions === '0' && !Object.keys(blocks.get('restrict') ?? {}).length &&
    Object.entries(blocks.get('mapoptions') ?? {}).every(([k,v]) => maps[data.map].options[k] === v) &&
    ['team0','team1'].every(k => Number(blocks.get(k)?.handicap) === 0), 'Team, map or gameplay override');
  const options = blocks.get('modoptions') ?? {};
  for (const key of new Set([...Object.keys(defaults), ...Object.keys(options)])) {
    const value = options[key];
    if (key === 'mapmetadata_startpos' && value &&
      createHash('sha256').update(value).digest('hex') === startSuggestions[data.map]) continue;
    // The five older packages do not define ci_test_run. Reject injected values.
    if (key === 'ci_test_run' && ['32018-ad135b9','32071-e1cbffe','32159-bd98fc0','32235-f9206a9','32279-1d0dc3b'].includes(version)) {
      requireThat(value === undefined, 'Unreviewed or changed mod option');
      continue;
    }
    if (['date_year','date_hour','date_day','date_month','mapmetadata_startboxes_set'].includes(key)) continue;
    if (['beta_tractorbeam','techsplit','techsplit_balance'].includes(key) && value === '0') continue;
    if (['allowpausegameplay','allowunitcontrolwidgets'].includes(key) && ['0','1'].includes(value)) continue;
    requireThat(value === defaults[key], 'Unreviewed or changed mod option');
  }
  const active = [...blocks].filter(([key, player]) => /^player\d+$/.test(key) && player.spectator === '0');
  requireThat(active.length === 2 && new Set(active.map(([,p]) => p.accountid)).size === 2, 'Invalid active seats');
  const players = [0,1].map(team => {
    const header = active.find(([,p]) => p.team === String(team))?.[1];
    const row = data.players.find(p => String(p.user_id) === header?.accountid);
    requireThat(row && /^\d+$/.test(header.accountid) && Number.isFinite(row.old_skill) &&
      Number.isFinite(row.old_uncertainty) && row.old_uncertainty >= 0 &&
      [true,false,null].includes(row.won), 'Missing historical seat join');
    const mu = row.old_skill, sigma = row.old_uncertainty;
    const rating = Math.max(0,mu-sigma);
    const displayed = Number(header.skill?.replace(/^\[|\]$/g,''));
    const lobby = Number.isFinite(displayed) ? displayed : null;
    return {
      player_key: 'P'+createHmac('sha256',salt).update(header.accountid).digest('hex').slice(0,16),
      focal: team === 0, mu, sigma, rating, lobby, lobby_sigma: Number.isFinite(+header.skilluncertainty) ? +header.skilluncertainty : null,
      delta: lobby === null ? null : +(lobby-rating).toFixed(2), source: 'BAR match_players pregame',
      won: row.won, provisional: null, percentile: null, reference: null,
    };
  });
  for (const p of players) p.gap = Math.abs(players[0].rating-players[1].rating);
  return {
    packageName: packages.get(version)+'.sdp', players,
    match: {
      match_key: 'R'+createHash('sha256').update(data.replay_id).digest('hex').slice(0,16),
      map: data.map, build: data.game_version, engine, date: data.date, duration_s: data.game_duration,
      settings_baseline: 'standard-'+version.split('-')[0],
      options: { allowpausegameplay: options.allowpausegameplay, allowunitcontrolwidgets: options.allowunitcontrolwidgets },
    },
  };
}

// Append the observer to a private rapid manifest. Only read installed blobs.
// Rapid's manifest format uses an MD5 content address followed by CRC and size.
function installObserver(data, run, packageName) {
  const code = fs.readFileSync(new URL('./observer.lua',import.meta.url));
  const hash = createHash('md5').update(code).digest();
  const name = Buffer.from('luarules/gadgets/zzz_public_duel.lua');
  const tail = Buffer.alloc(8);
  tail.writeUInt32BE(crc32(code),0);
  tail.writeUInt32BE(code.length,4);
  const manifest = gunzipSync(fs.readFileSync(path.join(data,'packages',packageName)));
  const updated = Buffer.concat([manifest,Buffer.from([name.length]),name,hash,tail]);
  fs.mkdirSync(path.join(run,'packages'));
  fs.writeFileSync(path.join(run,'packages',packageName),gzipSync(updated));
  const address = hash.toString('hex');
  const prefix = address.slice(0,2);
  fs.mkdirSync(path.join(run,'pool',prefix),{recursive:true});
  fs.writeFileSync(path.join(run,'pool',prefix,address.slice(2)+'.gz'),gzipSync(code));
  for (const shard of fs.readdirSync(path.join(data,'pool'))) {
    const source = path.join(data,'pool',shard);
    const target = path.join(run,'pool',shard);
    if (shard !== prefix) fs.symlinkSync(source,target,'dir');
    else for (const blob of fs.readdirSync(source)) {
      if (blob !== address.slice(2)+'.gz') fs.symlinkSync(path.join(source,blob), path.join(target,blob),'file');
    }
  }
}

// Report only fixed categories to the batch worker. Logs may contain player data.
export function checkPlayback(log) {
  const failures = [
    [/desync|sync error|out of sync/i, 'Playback desync', 20],
    [/LUA_ERRRUN/i, 'Playback Lua error', 21],
    [/fatal:/i, 'Playback fatal error', 22],
  ];
  for (const [pattern, message, exitCode] of failures) {
    if (pattern.test(log)) throw Object.assign(new Rejected(message), { exitCode });
  }
}

async function launch(run, duel, demo) {
  const { resolveDefaultBarDataDir, resolveEngineDir } = await import('../../server/dist/src/orchestrator/matchAssets.js');
  const data = resolveDefaultBarDataDir();
  const binary = resolveEngineDir(data,engine);
  installObserver(data,run,duel.packageName);
  const archive = duel.match.map.toLowerCase().replaceAll(' ','_')+'.sd7';
  fs.mkdirSync(path.join(run,'maps'));
  const cached = path.join(sandbox, 'public-maps', archive);
  const source = fs.existsSync(cached) ? cached : path.join(data, 'maps', archive);
  const copy = path.join(run, 'maps', archive);
  fs.copyFileSync(source, copy);
  const digest = createHash('sha256').update(fs.readFileSync(copy)).digest('hex');
  requireThat(digest === maps[duel.match.map].sha256, 'Unreviewed map archive');
  for (const name of ['AI','base','fonts','luaui.lua','cmdcolors.txt','ctrlpanel.txt']) {
    fs.cpSync(path.join(binary,name),path.join(run,name),{recursive:true,dereference:true});
  }
  fs.mkdirSync(path.join(run,'demos'));
  fs.writeFileSync(path.join(run,'demos','public.sdfz'),demo);
  fs.writeFileSync(path.join(run,'play.txt'),
    '[GAME]{HostIP=localhost;HostPort='+randomInt(20000,50000)+';IsHost=1;DemoFile=demos/public.sdfz;MyPlayerName=Observer;}');
  const play = spawnSync(path.join(binary,'spring-headless'),[
    '--isolation','--isolation-dir',run,'--write-dir',run,'play.txt',
  ],{cwd: run, timeout: 120000, killSignal: 'SIGKILL', maxBuffer: 64*1024*1024, encoding:'utf8',
    env: { PATH: process.env.PATH, HOME: run, TMPDIR: run, LANG:'C' }});
  requireThat(play.status === 0, 'Recoil failed or timed out. Check local assets, engine and loopback permissions');
  const log = fs.readFileSync(path.join(run,'infolog.txt'),'utf8');
  checkPlayback(log);
  const lines = [...log.matchAll(/^\[t=[^\]]+\]\[f=-?\d+\] WR_DUEL ([^\r\n]+)/gm)].map(m => m[1]);
  try {
    return padl(lines,duel);
  } catch {
    throw new Rejected('Incomplete or invalid observation. No PADL was written.');
  }
}

async function main([consent, input, meta, output, extra]) {
  requireThat(consent === '--trusted-public-duel' && input && meta && output && !extra,
    'Usage: node scripts/public-replays/observe.mjs --trusted-public-duel demo.sdfz metadata.json .test-sandbox/evidence.jsonl.gz');
  fs.mkdirSync(sandbox,{ recursive:true });
  const outputDir = fs.realpathSync(path.dirname(path.resolve(output)));
  const base = fs.realpathSync(sandbox);
  requireThat(output.endsWith('.jsonl.gz') && (outputDir === base || outputDir.startsWith(base+path.sep)),
    'Keep private evidence in an existing directory under .test-sandbox with a .jsonl.gz extension.');
  const keyPath = path.join(sandbox,'public-duel-pseudonyms.key');
  if (!fs.existsSync(keyPath)) fs.writeFileSync(keyPath,randomBytes(32),{mode:0o600,flag:'wx'});
  const salt = fs.readFileSync(keyPath);
  requireThat(salt.length === 32 && fs.statSync(input).size <= 50*1024*1024 && fs.statSync(meta).size <= 1024*1024,
    'Unexpected input size');
  const demo = fs.readFileSync(input);
  const duel = screen(gunzipSync(demo,{maxOutputLength:256*1024*1024}),JSON.parse(fs.readFileSync(meta)),salt);
  const run = fs.mkdtempSync(path.join(outputDir,'public-observer-'));
  try {
    const records = await launch(run,duel,demo);
    const compressed = gzipSync(records.map(r => JSON.stringify(r)).join('\n')+'\n');
    fs.writeFileSync(output,compressed,{mode:0o600,flag:'wx'});
    console.log('Observed 360 seconds and wrote %d PADL records.',records.length);
  } finally {
    fs.rmSync(run,{recursive:true,force:true});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(err => {
    console.error(err instanceof Rejected ? err.message : 'Could not read trusted inputs, assets or create new output.');
    process.exitCode = err instanceof Rejected ? err.exitCode ?? 1 : 1;
  });
}
