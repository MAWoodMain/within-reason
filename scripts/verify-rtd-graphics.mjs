// Run after building the server, with a display available. Only the observer
// archive receives the test widget. Exercise real button input and the bridge.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { RTD_MAP_NAME, RTD_MODE_PACK_ID } from '@within-reason/shared';
import { modeSandbox } from './siege-sandbox.mjs';

const observer = `
function gadget:GetInfo() return {name="RTD graphics smoke", layer=10000, enabled=true} end
if gadgetHandler:IsSyncedCode() then return end
function gadget:GameFrame(f)
    if f == 1 then Spring.SendCommands("setmaxspeed 3", "setminspeed 3") end
    if f == 2400 then Spring.SendCommands("quitforce") end
end
`;
const screenshot = `
function widget:GetInfo()
    return {name="RTD screenshots", layer=100000, enabled=true, handler=true}
end

local function click(x)
    local hud = assert(widgetHandler:FindWidget("Reverse TD • Operations"))
    local w, h = Spring.GetViewGeometry()
    local scale = WG.RTDPlannerWidth() / 452
    local top = h - 98 * math.max(0.75, math.min(1.45, h / 720))
    assert(hud:MousePress(w - (452 - x) * scale, top - 723 * scale, 1))
end

-- Recoil captures a previously presented frame. Wait for three full draws
-- of each phase, including with accelerated simulation and double buffering.
local stage, after, rendered = 1, 245, 0
function widget:DrawScreen()
    local s = WG.WR_RTD
    if not s then return end
    if (stage == 2 and s.players[1].budget < s.players[1].initial)
        or (stage == 4 and s.phase == "fight" and s.battle.tick >= 116)
        or (stage == 5 and s.phase == "result") then
        rendered = rendered + 1
    end
end
local function capture()
    if rendered < 3 then return false end
    Spring.SendCommands("screenshot png")
    rendered = 0
    return true
end
function widget:Update()
    local frame = Spring.GetGameFrame()
    if frame < after then return end
    if WG.chat then WG.chat.setHide(true) end
    assert(widgetHandler:FindWidget("Reverse TD battlefield"))
    local s = assert(WG.WR_RTD, "No RTD state")
    if stage == 1 then
        assert(s.phase == "plan")
        click(180) -- Auto-fill
    elseif stage == 2 then
        assert(s.players[1].budget < s.players[1].initial, "Auto-fill did not spend credits")
        if not capture() then return end
    elseif stage == 3 then
        click(330) -- Ready
    elseif stage == 4 then
        assert(s.phase == "fight", "Ready did not launch wave")
        if s.battle.tick < 116 then return end
        assert(#s.battle.units > 0)
        if not capture() then return end
    elseif stage == 5 then
        if s.phase == "fight" then return end
        assert(s.phase == "result")
        if not capture() then return end
    else
        Spring.Echo("RTD_GRAPHICS PASS")
        Spring.SendCommands("quitforce")
        return
    end
    stage, after = stage + 1, frame + 35
end
`;
const { dir, engine } = modeSandbox({
  mode: 'rtd', pack: RTD_MODE_PACK_ID, testGame: 'WR RTD Test', label: 'rtd-graphics', graphics: true,
  observer, files: [{ path: 'luaui/widgets/gui_screenshot.lua', data: Buffer.from(screenshot) }],
});
const script = path.join(dir, 'script.txt');
const config = path.join(dir, 'springsettings.cfg');
fs.writeFileSync(script, `[GAME]{
  GameType=WR RTD Test 1;
  MapName=${RTD_MAP_NAME};
  StartPosType=0;
  FixedRNGSeed=4703;
  IsHost=1;
  HostIP=127.0.0.1;
  HostPort=0;
  MyPlayerName=Player;
  [PLAYER0]{Name=Player; Team=0; Spectator=0;}
  [TEAM0]{TeamLeader=0; AllyTeam=0; Side=Armada;}
  [TEAM1]{TeamLeader=0; AllyTeam=1; Side=Cortex;}
  [ALLYTEAM0]{NumAllies=0;}
  [ALLYTEAM1]{NumAllies=0;}
  [AI0]{Name=Defender; ShortName=NullAI; Version=0.1; Team=1; Host=0;}
  [MODOPTIONS]{
    deathmode=neverend;
    globallos=1;
    draft_mode=disabled;
    quick_start=disabled;
    rtd_style=coop;
    rtd_length=6;
    rtd_difficulty=normal;
    rtd_mode=1;
    rtd_enemy_team=1;
  }
}`);
fs.writeFileSync(config, `LogFlush = 1
Sound = 1
snd_volmaster = 0
snd_volmusic = 0
music = 0
Fullscreen = 0
WindowState = 0
WindowBorderless = 1
XResolutionWindowed = 1280
YResolutionWindowed = 720
Shadows = 0
ThreadPoolSize = 2
VSyncGame = 0
`);
const child = spawn(path.join(engine, 'spring'), [
  '--isolation-dir', dir, '--write-dir', dir, '--config', config, '--window', script,
], {
  cwd: dir,
  env: { ...process.env, SDL_AUDIODRIVER: 'dummy', ALSOFT_DRIVERS: 'null' },
  stdio: 'ignore', timeout: 240000, killSignal: 'SIGKILL',
});
const [status, signal] = await once(child, 'close');
const log = path.join(dir, 'infolog.txt');
const output = fs.readFileSync(log, 'utf8');
const errors = /Lua(?:UI|Rules).*Error in|stack traceback|Fatal:|\bError\b.*(?:rtd|reverse.td)/i;
for (const line of output.split('\n')) {
  if (line.includes('RTD_GRAPHICS ') || errors.test(line)) console.log(line);
}
if (status !== 0 || errors.test(output) || !output.includes('RTD_GRAPHICS PASS')) {
  throw new Error(`Reverse TD graphics failed (${signal ?? status}). See ${log}`);
}
const directory = path.join(dir, 'screenshots');
const files = fs.readdirSync(directory).filter(file => file.endsWith('.png')).sort();
if (files.length !== 3) throw new Error('Expected planner, assault and report screenshots');
for (const file of files) console.log(path.join(directory, file));
