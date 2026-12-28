// npm run verify:scav — run a short solo Siege through the native boss spawn.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeScavOptions, SCAV_MODE_PACK_ID } from '@within-reason/shared';
import { ModOptionsCatalogService } from '../server/dist/src/catalog/modOptionsParser.js';
import { MutatorService } from '../server/dist/src/mutators/mutatorService.js';
import { buildDeterministicZip } from '../server/dist/src/mutators/zipBuilder.js';
import { resolveDefaultBarDataDir, resolveEngineDir } from '../server/dist/src/orchestrator/matchRunner.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const sandbox = path.join(root, '.test-sandbox');
fs.mkdirSync(sandbox, { recursive: true });
const dir = fs.mkdtempSync(path.join(sandbox, 'scav-'));
const barDataDir = resolveDefaultBarDataDir();
const { engineVersion, gameType } = new ModOptionsCatalogService({ barDataDir }).resolveDefaultGameAndEngine();
const engine = resolveEngineDir(barDataDir, engineVersion);
console.log(engineVersion, gameType, dir);

// Mount only static BAR packages and assets. Keep all engine and AI state private.
for (const name of ['packages', 'pool']) {
  fs.symlinkSync(path.join(barDataDir, name), path.join(dir, name), 'dir');
}
for (const name of ['AI', 'base', 'fonts', 'luaui.lua', 'cmdcolors.txt', 'ctrlpanel.txt']) {
  const src = path.join(engine, name);
  if (fs.existsSync(src)) fs.cpSync(src, path.join(dir, name), { recursive: true, dereference: true });
}
const archive = 'full_metal_plate_1.7.sd7';
fs.mkdirSync(path.join(dir, 'maps'));
fs.copyFileSync(path.join(barDataDir, 'maps', archive), path.join(dir, 'maps', archive));

const service = new MutatorService({ cacheDir: dir, mutatorsDirs: [path.join(root, 'mutators')] });
const built = service.buildModeArchiveForGameType(SCAV_MODE_PACK_ID, gameType, 'siege-test', [], 'scav');
const games = path.join(dir, 'games');
fs.mkdirSync(games);
fs.writeFileSync(path.join(games, built.spec.fileName), built.buffer);

// A separate dependent archive keeps every test hook out of production.
const observer = `
function gadget:GetInfo()
    return { name = "Siege verifier", layer = 500, enabled = true }
end

local rule = Spring.GetGameRulesParam
if not gadgetHandler:IsSyncedCode() then
    local voted
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if not voted and (rule("siege_vote_end") or 0) > frame then
            voted = true
            Spring.SendLuaRulesMsg(("siege_vote:%d:2"):format(rule("siege_vote_id")))
        end
        if frame == 9000 then Spring.SendCommands("quitforce") end
    end
    return
end

-- Keep a single idle defender alive while stock BAR runs the invasion.
function gadget:UnitPreDamaged(id, def, team, damage)
    if team == 0 then return 0, 0 end
    return damage
end

local commander, repairFrame, repaired
local native, raiders = 0, {}
local launch, boss, birth

function gadget:UnitCreated(id, def, team)
    if team ~= 1 then return end
    local unit = UnitDefs[def]
    local frame = Spring.GetGameFrame()
    if unit.customParams.eaterboss then
        boss, birth = id, frame
    elseif frame == launch and unit.name == "armsh_scav" then
        raiders[#raiders + 1] = id
    elseif frame > 60 and (not launch or frame < launch) and unit.customParams.isscavenger
        and unit.speed > 0 and #unit.weapons > 0 then
        native = native + 1
    end
end

function gadget:GameFrame(frame)
    if frame == 20 then
        assert(Spring.GetTeamLuaAI(1) == "ScavengersAI" and rule("scavDifficulty") == 6, "native AI")
        assert(rule("scavGracePeriod") == 12 and rule("scavBossTime") == 252, "native timing")
        commander = assert(Spring.GetTeamUnitsByDefs(0, UnitDefNames.armcom.id)[1], "defender")
        Spring.GiveOrderToUnit(commander, CMD.FIRE_STATE, {0}, {})
        -- Credit real kill events to the defender without waiting for a particular random wave.
        local def = UnitDefNames.armfboy_scav
        for i = 1, 3 do
            local x, z = 2400 + i * 256, 3000
            local id = assert(Spring.CreateUnit(def.id, x, Spring.GetGroundHeight(x,z), z, 0, 1))
            local hp, maxHP = Spring.GetUnitHealth(id)
            assert(maxHP == 2 * def.health and hp == maxHP, "Scavenger HP")
            Spring.AddUnitDamage(id, 999999, 0, commander)
        end
        assert(rule("siege_salvage_points") == 30, "salvage credit")
        Spring.Echo("WR_SCAV enemy HP x2, salvage", rule("siege_salvage_points"))
    end
    if not repairFrame and (rule("siege_vote_end") or 0) > frame then
        repairFrame = rule("siege_vote_end")
    end
    if repairFrame and frame == repairFrame - 1 then
        local _, maxHP = Spring.GetUnitHealth(commander)
        Spring.SetUnitHealth(commander, maxHP * 0.5)
    elseif frame == repairFrame then
        local hp, maxHP = Spring.GetUnitHealth(commander)
        Spring.Echo("WR_SCAV salvage result", rule("siege_vote_result"), hp, maxHP)
        assert(rule("siege_vote_result") == 2 and hp >= maxHP * 0.75 - 1, "repair vote")
        repaired = true
    end
    if not launch and rule("siege_wave") == 1 then
        launch = rule("siege_wave_frame")
        assert(launch > frame, "missing strike warning")
    end
    if launch and frame == launch + 1 then
        assert(#raiders > 0 and rule("siege_wave_mask") == 1, "raider strike")
        assert(Spring.GetUnitCurrentCommand(raiders[1]) == CMD.FIGHT, "raid target")
        Spring.Echo("WR_SCAV raiders", #raiders, "native attackers", native)
    end
    -- XP gains below BAR's UnitExperience threshold can silently reset maximum HP.
    if birth and frame == birth + 30 then
        Spring.SetUnitExperience(boss, Spring.GetUnitExperience(boss) + 0.00001)
    end
    if frame == 8950 then
        assert(boss and rule("BossFightStarted") == 1, "native boss")
        local _, maxHP = Spring.GetUnitHealth(boss)
        local baseHP = UnitDefs[Spring.GetUnitDefID(boss)].health * (1 + 4 * GG.ScavBossMapSizeShare)
        assert(math.abs(maxHP - 3 * baseHP) < 5, "boss HP " .. maxHP .. " expected " .. 3 * baseHP)
        assert(repaired and native > 0 and #raiders > 0, "missing siege event")
        assert(rule("siege_wave_mask") == 15, "not all four strikes launched")
        Spring.Echo("WR_SCAV PASS boss HP", maxHP, "strike mask", rule("siege_wave_mask"))
    end
end
`;
fs.writeFileSync(path.join(games, 'test.sdz'), buildDeterministicZip([
  {
    path: 'modinfo.lua',
    data: Buffer.from(`return {
      name="WR Siege Test", version="1", shortName="BYAR", game="Beyond All Reason",
      shortGame="BYAR", modtype=1, depend={"${built.spec.gameType}"}
    }`),
  },
  { path: 'luarules/gadgets/zzz_verify_scav.lua', data: Buffer.from(observer) },
]));

const options = normalizeScavOptions({
  scav_difficulty: 'epic', scav_graceperiodmult: '0.1', scav_bosstimemult: '0.1',
  scav_scavstart: 'initialbox', scav_endless: '0', siege_hp: '2', siege_boss_hp: '3',
  siege_salvage: '1', siege_wave_raiders: '1',
});
const script = path.join(dir, 'script.txt');
fs.writeFileSync(script, `[GAME]{
  GameType=WR Siege Test 1;
  MapName=Full Metal Plate 1.7;
  StartPosType=3;
  IsHost=1;
  HostIP=127.0.0.1;
  HostPort=0;
  MyPlayerName=Defender;
  [PLAYER0]{Name=Defender; Team=0; Spectator=0;}
  [AI0]{Name=Scavengers; ShortName=ScavengersAI; Team=1; Host=0;}
  [TEAM0]{TeamLeader=0; AllyTeam=0; Side=Armada; StartPosX=2400; StartPosZ=850;}
  [TEAM1]{TeamLeader=0; AllyTeam=1; Side=Cortex; StartPosX=9650; StartPosZ=11400;}
  [ALLYTEAM0]{NumAllies=0; StartRectLeft=0; StartRectTop=0; StartRectRight=0.3; StartRectBottom=1;}
  [ALLYTEAM1]{NumAllies=0; StartRectLeft=0.7; StartRectTop=0; StartRectRight=1; StartRectBottom=1;}
  [MODOPTIONS]{${Object.entries(options).map(([k, v]) => `${k}=${v};`).join('\n')}}
}`);
const config = path.join(dir, 'springsettings.cfg');
fs.writeFileSync(config, 'LogFlush = 1\nSound = 0\n');
const child = spawn(path.join(engine, 'spring-headless'), [
  '--isolation-dir', dir, '--write-dir', dir, '--config', config, script,
], { cwd: dir, stdio: 'ignore', timeout: 120000 });
const [status] = await once(child, 'close');
const log = path.join(dir, 'infolog.txt');
const output = fs.readFileSync(log, 'utf8');
const errors = /(?:\bError\b.*(?:siege|zzz_verify_scav|LuaRules)|LuaRules.*Error in|Sync error for|Fatal:)/i;
const widget = /Loading widget from mod:.*<gui_siege\.lua>/;
for (const line of output.split('\n')) {
  if (line.includes('WR_SCAV ') || errors.test(line) || widget.test(line)) console.log(line);
}
if (status !== 0 || errors.test(output) || !widget.test(output) || !output.includes('WR_SCAV PASS')) {
  throw new Error(`Scavenger Siege verification failed. See ${log}`);
}
