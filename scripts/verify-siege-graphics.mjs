// node scripts/verify-siege-graphics.mjs [1920|1280]
// Real Recoil screenshots with a local player and a NullAI ally. The disposable
// observer builds both defensive lines and drives the shipped HUD's input handlers.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { siegeModOptions } from '@within-reason/shared';
import { siegeSandbox, startBoxes } from './siege-sandbox.mjs';

const width = Number(process.argv[2] ?? 1920);
if (![1280, 1920].includes(width) || process.argv.length > 3) {
  throw new Error('Usage: node scripts/verify-siege-graphics.mjs [1920|1280]');
}
const height = width * 9 / 16;
// The observer lives in its own disposable archive above the actual mode pack.
const observer = `
function gadget:GetInfo()
    return {name = "Siege verifier", layer = 10000, enabled = true}
end

if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setmaxspeed 10", "setminspeed 10") end
        if frame == 8200 then Spring.SendCommands("quitforce") end
    end
    return
end

function gadget:GameFrame(f)
    if f == 90 then
        for i = -3, 3 do
            local team = i < 0 and 0 or 1
            local z = 2048 + i * 192
            Spring.CreateUnit("armhlt", 768, 0, z, 1, team)
            Spring.CreateUnit("armllt", 960, 0, z + 64, 1, team)
            Spring.CreateUnit("armsolar", 256, 0, z, 1, team)
        end
    end
    if f == 4550 then Spring.SetTeamResource(0, "m", 0) end
end
`;
const { dir, engine } = siegeSandbox({
  graphics: true,
  observer,
  files: [{ path: 'luaui/widgets/gui_screenshot.lua', data: fs.readFileSync(new URL('verify-siege-graphics.lua', import.meta.url)) }],
});

const options = siegeModOptions({
  siege_preset: 'evolving', siege_grace: '1', siege_hp: '2', siege_waves: 'swarm',
  siege_queens: '2', siege_queen_hp: '1.5',
});
options.mapmetadata_startbox_override = startBoxes;
const script = `[GAME]{
  GameType=WR Siege Test 1;
  MapName=Full Metal Plate 1.7;
  StartPosType=3;
  FixedRNGSeed=4703;
  IsHost=1;
  HostIP=127.0.0.1;
  HostPort=0;
  MyPlayerName=Player;
  [PLAYER0]{Name=Player; Team=0; Spectator=0;}
  [TEAM0]{TeamLeader=0; AllyTeam=0; Side=Armada; StartPosX=512; StartPosZ=1648;}
  [TEAM1]{TeamLeader=0; AllyTeam=0; Side=Cortex; StartPosX=512; StartPosZ=2448;}
  [AI1]{Name=Ally; ShortName=NullAI; Version=0.1; Team=1; Host=0;}
  [TEAM2]{TeamLeader=0; AllyTeam=1; Side=Cortex; StartPosX=3584; StartPosZ=2048;}
  [ALLYTEAM0]{NumAllies=0; StartRectLeft=0; StartRectRight=0.25; StartRectTop=0; StartRectBottom=1;}
  [ALLYTEAM1]{NumAllies=0; StartRectLeft=0.75; StartRectRight=1; StartRectTop=0; StartRectBottom=1;}
  [AI0]{Name=Hell Raptors; ShortName=RaptorsAI; Team=2; Host=0;}
  [MODOPTIONS]{${Object.entries(options).map(([key, value]) => `${key}=${value};`).join('\n')}}
}`;
const scriptPath = path.join(dir, 'script.txt');
const config = path.join(dir, 'springsettings.cfg');
fs.writeFileSync(scriptPath, script);

fs.writeFileSync(config, `LogFlush = 1
Sound = 1
snd_volmaster = 0
snd_volmusic = 0
music = 0
Fullscreen = 0
WindowState = 0
WindowBorderless = 1
CamMode = 1
XResolutionWindowed = ${width}
YResolutionWindowed = ${height}
VSyncGame = 0
`);
const child = spawn(path.join(engine, 'spring'), [
  '--isolation-dir', dir, '--write-dir', dir, '--config', config, '--window', scriptPath,
], {
  cwd: dir,
  env: { ...process.env, SDL_AUDIODRIVER: 'dummy', ALSOFT_DRIVERS: 'null' },
  stdio: 'ignore',
  timeout: 150000,
  killSignal: 'SIGKILL',
});
const [status, signal] = await once(child, 'close');
const log = path.join(dir, 'infolog.txt');
const output = fs.readFileSync(log, 'utf8');
const errors = /Lua(?:UI|Rules).*Error in|\bError\b.*(?:siege|raptor)|stack traceback|Fatal:/i;
for (const line of output.split('\n')) {
  if (line.includes('WR_HUD ') || errors.test(line)) console.log(line);
}
if (status !== 0 || errors.test(output) || !output.includes('WR_HUD PASS')) {
  throw new Error(`HUD verification failed (${signal ?? status}). See ${log}`);
}

const directory = path.join(dir, 'screenshots');
const files = fs.readdirSync(directory).filter(file => file.endsWith('.png')).sort();
const captures = Array.from(output.matchAll(/WR_HUD capture (\w+)/g), match => match[1]);
if (files.length !== captures.length || !files.length) {
  throw new Error(`Expected ${captures.length} screenshots, found ${files.length}. See ${log}`);
}
for (const [index, name] of files.entries()) {
  const file = path.join(directory, name);
  const png = fs.readFileSync(file);
  if (png.toString('ascii', 12, 16) !== 'IHDR' || png.readUInt32BE(16) !== width || png.readUInt32BE(20) !== height) {
    throw new Error(`Expected a ${width}×${height} PNG. Check available display size and ${file}`);
  }
  console.log(captures[index], file);
}
