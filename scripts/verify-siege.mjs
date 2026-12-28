// npm run verify:siege — solo Hell Raptors against the locally installed BAR game.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { SIEGE_MODE_PACK_ID, siegeModOptions } from '@within-reason/shared';
import { ModOptionsCatalogService } from '../server/dist/src/catalog/modOptionsParser.js';
import { MutatorService } from '../server/dist/src/mutators/mutatorService.js';
import { buildDeterministicZip } from '../server/dist/src/mutators/zipBuilder.js';
import { resolveDefaultBarDataDir, resolveEngineDir } from '../server/dist/src/orchestrator/matchRunner.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const barDataDir = resolveDefaultBarDataDir();
const { engineVersion, gameType } = new ModOptionsCatalogService({ barDataDir }).resolveDefaultGameAndEngine();
const engine = resolveEngineDir(barDataDir, engineVersion);
const sandbox = path.join(root, '.test-sandbox');
fs.mkdirSync(sandbox, { recursive: true });
const dir = fs.mkdtempSync(path.join(sandbox, 'siege-'));
console.log(engineVersion, gameType, dir);

const map = 'full_metal_plate_1.7.sd7';
fs.mkdirSync(path.join(dir, 'maps'));
fs.copyFileSync(path.join(barDataDir, 'maps', map), path.join(dir, 'maps', map));
for (const name of ['packages', 'pool']) {
  fs.symlinkSync(path.join(barDataDir, name), path.join(dir, name), 'dir');
}
for (const name of ['base', 'fonts', 'luaui.lua', 'cmdcolors.txt', 'ctrlpanel.txt']) {
  const src = path.join(engine, name);
  if (fs.existsSync(src)) fs.cpSync(src, path.join(dir, name), { recursive: true, dereference: true });
}

const service = new MutatorService({ cacheDir: dir, mutatorsDirs: [path.join(root, 'mutators')] });
const built = service.buildModeArchiveForGameType(SIEGE_MODE_PACK_ID, gameType, 'verify-siege', [], 'siege');
const games = path.join(dir, 'games');
fs.mkdirSync(games);
fs.writeFileSync(path.join(games, built.spec.fileName), built.buffer);

// The observer lives in its own disposable archive above the actual mode pack.
const observer = `
function gadget:GetInfo()
    return {name = "Siege verifier", layer = 10000, enabled = true}
end

if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if frame == 3030 then Spring.SendLuaRulesMsg("siege:repair") end
        if frame == 6100 then Spring.SendLuaRulesMsg("siege:supply") end
        if frame == 6600 then Spring.SendCommands("quitforce") end
    end
    return
end

local get = Spring.GetGameRulesParam
local function check(ok, message)
    if not ok then
        gadgetHandler:RemoveGadget(gadget)
        error("WR_SIEGE FAIL " .. message)
    end
    Spring.Echo("WR_SIEGE ok " .. message)
end

local commander, damaged
function gadget:GameFrame(frame)
    -- Keep the undefended commander alive after the repair test.
    if frame > 3150 and frame % 15 == 0 then
        local _, maxHP = Spring.GetUnitHealth(commander)
        Spring.SetUnitHealth(commander, maxHP)
    end
    if frame == 30 then
        commander = Spring.GetTeamUnitsByDefs(0, UnitDefNames.armcom.id)[1]
        check(commander and Spring.GetTeamLuaAI(1) == "RaptorsAI", "Armada vs RaptorsAI")
        check(Spring.GetTeamResources(0, "metal") >= 10000
            and Spring.GetTeamResources(0, "energy") >= 10000, "starting resources")
        check(math.abs(get("raptorGracePeriod") - 60) < 1, "native one-minute grace")
        check(get("siege_next_wave") == "swarm", "swarm scheduled")
    elseif frame == 3000 then
        local hives = Spring.GetTeamUnitsByDefs(1, UnitDefNames.raptor_hive.id)
        check(#hives > 0 and Spring.GetUnitPosition(hives[1]) > Game.mapSizeX / 2, "native hives in the east")
        check(get("siege_bonus") == 5, "evolving income")
        check(Spring.GetTeamRulesParam(0, "siege_charge") == 100, "support ready")
        damaged = Spring.GetUnitHealth(commander) * 0.5
        Spring.SetUnitHealth(commander, damaged)
    elseif frame == 3150 then
        check(Spring.GetTeamRulesParam(0, "siege_charge") < 10
            and Spring.GetUnitHealth(commander) > damaged * 1.1, "repair spent charge and healed commander")
    elseif frame == 3500 then
        check(get("siege_wave_count") == 1, "first swarm launched")
        local attacking
        for _, id in ipairs(Spring.GetTeamUnits(1)) do
            if Spring.GetUnitRulesParam(id, "siege_wave") == 1 and Spring.GetUnitCommandCount(id) > 0 then
                attacking = id
                break
            end
        end
        check(attacking, "swarm attack order")
        local def = UnitDefs[Spring.GetUnitDefID(attacking)]
        check(def.name == "raptor_allterrain_swarmer_basic_t2_v1", "swarm composition")
        local _, maxHP = Spring.GetUnitHealth(attacking)
        check(math.abs(maxHP - def.health * 2) < 1, "double Raptor HP")
    elseif frame == 6070 then
        check(Spring.GetTeamRulesParam(0, "siege_charge") == 100, "support recharged")
        Spring.SetTeamResource(0, "m", 0)
        Spring.SetTeamResource(0, "e", 0)
    elseif frame == 6200 then
        check(Spring.GetTeamRulesParam(0, "siege_charge") < 10
            and Spring.GetTeamResources(0, "metal") >= 500
            and Spring.GetTeamResources(0, "energy") >= 5000, "supply drop")
        -- Stock BAR releases queens early when only one hive survives.
        local hives = Spring.GetTeamUnitsByDefs(1, UnitDefNames.raptor_hive.id)
        for i = 2, #hives do Spring.DestroyUnit(hives[i], false, true) end
    elseif frame == 6400 then
        local def = UnitDefNames.raptor_queen_epic
        local queens = Spring.GetTeamUnitsByDefs(1, def.id)
        check(#queens == 2, "two Epic queens")
        local _, maxHP = Spring.GetUnitHealth(queens[1])
        check(math.abs(maxHP - def.health * 1.5) < 1, "independent queen HP")
        for _, id in ipairs(queens) do Spring.DestroyUnit(id, false, true) end
    elseif frame == 6500 then
        check(get("siege_queens_killed") == 2 and select(3, Spring.GetTeamInfo(1, false)),
            "killing the last queen defeated RaptorsAI")
        Spring.Echo("WR_SIEGE PASS")
    end
end
`;
fs.writeFileSync(path.join(games, 'observer.sdz'), buildDeterministicZip([
  {
    path: 'modinfo.lua',
    data: Buffer.from(`return {
      name="WR Siege Test", version="1", shortName="BYAR", game="Beyond All Reason",
      shortGame="BYAR", modtype=1, depend={"${built.spec.gameType}"}
    }`),
  },
  { path: 'luarules/gadgets/zzz_verify_siege.lua', data: Buffer.from(observer) },
]));

const options = siegeModOptions({
  siege_grace: '1', siege_hp: '2', siege_economy: 'evolving', siege_waves: 'swarm', siege_support: '1',
  siege_queens: '2', siege_queen_hp: '1.5',
});
// Pin the start positions so headless never waits for a mouse click.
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
  [TEAM0]{TeamLeader=0; AllyTeam=0; Side=Armada; StartPosX=512; StartPosZ=2048;}
  [TEAM1]{TeamLeader=0; AllyTeam=1; Side=Cortex; StartPosX=3584; StartPosZ=2048;}
  [ALLYTEAM0]{NumAllies=0; StartRectLeft=0; StartRectRight=0.25; StartRectTop=0; StartRectBottom=1;}
  [ALLYTEAM1]{NumAllies=0; StartRectLeft=0.75; StartRectRight=1; StartRectTop=0; StartRectBottom=1;}
  [AI0]{Name=Hell Raptors; ShortName=RaptorsAI; Team=1; Host=0;}
  [MODOPTIONS]{${Object.entries(options).map(([key, value]) => `${key}=${value};`).join('\n')}}
}`;
const scriptPath = path.join(dir, 'script.txt');
const config = path.join(dir, 'springsettings.cfg');
fs.writeFileSync(scriptPath, script);
fs.writeFileSync(config, 'LogFlush = 1\nSound = 0\n');
const child = spawn(path.join(engine, 'spring-headless'), [
  '--isolation-dir', dir, '--write-dir', dir, '--config', config, scriptPath,
], { cwd: dir, stdio: 'ignore', timeout: 90000 });
const [status] = await once(child, 'close');
const log = path.join(dir, 'infolog.txt');
const output = fs.readFileSync(log, 'utf8');
const errors = /WR_SIEGE FAIL|LuaRules.*Error in|\bError\b.*(?:siege|raptor)|stack traceback|Fatal:/i;
for (const line of output.split('\n')) {
  if (line.includes('WR_SIEGE ') || errors.test(line)) console.log(line);
}
if (status !== 0 || errors.test(output) || !output.includes('WR_SIEGE PASS')) {
  throw new Error(`Hell Raptors verification failed. See ${log}`);
}
