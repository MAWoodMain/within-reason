// npm run verify:rtd [-- solo|versus|endless]
// One Recoil host drives the production mode archive. Additional seats are
// NullAI placeholders whose plans come from the disposable observer gadget.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { RTD_MAP_NAME, RTD_MODE_PACK_ID } from '@within-reason/shared';
import { modeSandbox } from './siege-sandbox.mjs';

const cases = {
  solo: { players: 1, difficulty: 'easy' },
  versus: { players: 2, difficulty: 'normal' },
  endless: { players: 4, difficulty: 'hard' },
};
const [selected, ...extra] = process.argv.slice(2);
if (extra.length || (selected !== undefined && !Object.hasOwn(cases, selected))) {
  throw new Error('Expected solo, versus or endless. Omit to run all three.');
}

for (const scenario of selected ? [selected] : Object.keys(cases)) {
  const { players, difficulty } = cases[scenario];
  const versus = scenario === 'versus';
  const { dir, engine } = modeSandbox({
    mode: 'rtd', pack: RTD_MODE_PACK_ID, testGame: 'WR RTD Test', label: 'rtd-' + scenario, ai: true,
    observer: fs.readFileSync(new URL('verify-rtd.lua', import.meta.url)),
  });
  const teams = [];
  for (let team = 0; team <= players; team++) {
    const ally = versus ? team : Number(team === players);
    teams.push(`[TEAM${team}]{TeamLeader=0; AllyTeam=${ally}; Side=Armada;}`);
    if (team > 0) teams.push(`[AI${team - 1}]{Name=Seat${team}; ShortName=NullAI; Version=0.1; Team=${team}; Host=0;}`);
    if (versus || team === 0 || team === players) teams.push(`[ALLYTEAM${ally}]{NumAllies=0;}`);
  }
  const script = path.join(dir, 'script.txt');
  const config = path.join(dir, 'springsettings.cfg');
  fs.writeFileSync(config, 'LogFlush = 1\nSound = 0\n');
  fs.writeFileSync(script, `[GAME]{
    GameType=WR RTD Test 1;
    MapName=${RTD_MAP_NAME};
    StartPosType=0;
    IsHost=1;
    HostIP=127.0.0.1;
    HostPort=0;
    MyPlayerName=Player;
    FixedRNGSeed=314;
    [PLAYER0]{Name=Player; Team=0; Spectator=0;}
    ${teams.join('\n    ')}
    [MODOPTIONS]{
      deathmode=neverend;
      globallos=1;
      draft_mode=disabled;
      quick_start=disabled;
      rtd_mode=1;
      rtd_enemy_team=${players};
      rtd_style=${versus ? 'versus' : 'coop'};
      rtd_difficulty=${difficulty};
      rtd_length=${scenario === 'endless' ? 'endless' : '6'};
      wr_verify=${scenario};
    }
  }`);

  const child = spawn(path.join(engine, 'spring-headless'), [
    '--isolation-dir', dir, '--write-dir', dir, '--config', config, script,
  ], { cwd: dir, stdio: 'ignore', timeout: 240000, killSignal: 'SIGKILL' });
  const [status, signal] = await once(child, 'close');
  const log = path.join(dir, 'infolog.txt');
  const output = fs.readFileSync(log, 'utf8');
  const errors = /Lua(?:UI|Rules).*Error in|stack traceback|Fatal:|sync error|desync detected|\bError\b.*(?:rtd|reverse.td)/i;
  for (const line of output.split('\n')) {
    if (line.includes('RTD_CHECK ') || errors.test(line)) console.log(line);
  }
  if (status !== 0 || errors.test(output) || !output.includes('RTD_CHECK PASS ' + scenario)) {
    throw new Error(`Reverse TD ${scenario} failed (${signal ?? status}). See ${log}`);
  }
}
