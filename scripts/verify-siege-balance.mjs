// node scripts/verify-siege-balance.mjs [preset] [2|4] [seed] [standard|advanced]
// One local client controls all allied teams via the sandbox-only Lua strategy.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { SIEGE_PRESETS, siegeModOptions } from '@within-reason/shared';
import { siegeSandbox, startBoxes } from './siege-sandbox.mjs';

const [preset = 'normal', count = '2', seed = '4703', strategy = 'standard'] = process.argv.slice(2);
const teams = Number(count);
if (!SIEGE_PRESETS.some(p => p.id === preset) || ![2, 4].includes(teams) ||
    !/^[1-9]\d{0,8}$/.test(seed) || !['standard', 'advanced'].includes(strategy) || process.argv.length > 6) {
  throw new Error(`Usage: node scripts/verify-siege-balance.mjs [${SIEGE_PRESETS.map(p => p.id).join('|')}] [2|4] [seed] [standard|advanced]`);
}
// The observer lives in its own disposable archive above the actual mode pack.
const { dir, engine } = siegeSandbox({
  label: `siege-balance-${preset}-${teams}-${seed}-${strategy}`,
  observer: fs.readFileSync(new URL('verify-siege-balance.lua', import.meta.url)),
  files: [
    { path: 'luarules/configs/siege-defenders.lua', data: fs.readFileSync(new URL('siege-defenders.lua', import.meta.url)) },
    { path: 'luarules/configs/siege-strategy.lua', data: Buffer.from(`return "${strategy}"`) },
  ],
});

const options = siegeModOptions({ siege_preset: preset });
// Fixed positions can reset the engine's ally rectangles. Send BAR the same boxes as the server.
options.mapmetadata_startbox_override = startBoxes;
const allies = Array.from({ length: teams }, (_, i) =>
  `[TEAM${i}]{TeamLeader=0; AllyTeam=0; Side=Armada; StartPosX=1280; StartPosZ=${(i + 0.5) * 12288 / teams};}`
);
// Pin the start positions so headless never waits for a mouse click.
const script = `[GAME]{
  GameType=WR Siege Test 1;
  MapName=Full Metal Plate 1.7;
  StartPosType=3;
  FixedRNGSeed=${seed};
  IsHost=1;
  HostIP=127.0.0.1;
  HostPort=0;
  MyPlayerName=Player;
  [PLAYER0]{Name=Player; Team=0; Spectator=0;}
  ${allies.join('\n  ')}
  [TEAM${teams}]{TeamLeader=0; AllyTeam=1; Side=Cortex; StartPosX=11000; StartPosZ=6144;}
  [ALLYTEAM0]{NumAllies=0; StartRectLeft=0; StartRectRight=0.25; StartRectTop=0; StartRectBottom=1;}
  [ALLYTEAM1]{NumAllies=0; StartRectLeft=0.75; StartRectRight=1; StartRectTop=0; StartRectBottom=1;}
  [AI0]{Name=Hell Raptors; ShortName=RaptorsAI; Team=${teams}; Host=0;}
  [MODOPTIONS]{${Object.entries(options).map(([key, value]) => `${key}=${value};`).join('\n')}}
}`;
const scriptPath = path.join(dir, 'script.txt');
const config = path.join(dir, 'springsettings.cfg');
fs.writeFileSync(scriptPath, script);
fs.writeFileSync(config, 'LogFlush = 1\nSound = 0\n');
const child = spawn(path.join(engine, 'spring-headless'), [
  '--isolation-dir', dir, '--write-dir', dir, '--config', config, scriptPath,
], { cwd: dir, stdio: 'ignore', timeout: 30 * 60 * 1000, killSignal: 'SIGKILL' });
const [status, signal] = await once(child, 'close');
const log = path.join(dir, 'infolog.txt');
const output = fs.readFileSync(log, 'utf8');
const errors = /WR_BALANCE FAIL|LuaRules.*Error in|\bError\b.*(?:siege|raptor)|stack traceback|Fatal:/i;
const rows = output.split('\n').filter(line => line.includes('WR_BALANCE ') || errors.test(line));
fs.writeFileSync(path.join(dir, 'summary.txt'), rows.join('\n') + '\n');
for (const row of rows) console.log(row);
if (status !== 0 || errors.test(output) || !/WR_BALANCE (WIN|LOSS|DRAW) /.test(output)) {
  throw new Error(`Hell Raptors balance run failed (${signal ?? status}). See ${log}`);
}
