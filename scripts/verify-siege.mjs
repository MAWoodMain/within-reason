// npm run verify:siege [-- --multiplayer] — local BAR solo or two clients vs RaptorsAI.
import { spawn } from 'node:child_process';
import dgram from 'node:dgram';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { CUSTOM_FACTIONS, siegeModOptions } from '@within-reason/shared';
import { siegeSandbox, startBoxes } from './siege-sandbox.mjs';

const coop = process.argv.includes('--multiplayer');
const conversionOnly = process.argv.includes('--conversion-only');
// The observer lives in its own disposable archive above the actual mode pack.
const observer = coop ? fs.readFileSync(new URL('verify-siege-coop.lua', import.meta.url), 'utf8') : `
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

local function checkEconomy()
    local conversion = Spring.GetModOptions().siege_conversion_only == "1"
    local function menu(builder, unit, expected)
        local target = UnitDefNames[unit]
        local offered = GG.DynamicBuildOptions.HasBuildOption(target.id, UnitDefNames[builder].id, 0)
        check((not not offered) == expected, builder .. " offers " .. unit .. " = " .. tostring(expected))
        if not expected then check(target.customParams.modoption_blocked, "BAR blocks " .. unit) end
    end
    menu("armcom", "armmex", not conversion)
    menu("armack", "armmoho", not conversion)
    menu("armck", "armmakr", true)
    menu("armshltx", "zzz_eco_t3_constructor", true)
    for _, builder in ipairs({ "armack", "corack", "zzz_eco_t3_constructor" }) do
        menu(builder, "zzz_eco_t3_metal_extractor", not conversion)
        menu(builder, "zzz_eco_t3_energy_converter", true)
        menu(builder, "zzz_eco_t4_matter_synthesizer", true)
    end
    if conversion then
        menu("zzz_column_engineer", "zzz_column_base_moho", false)
        menu("zzz_column_engineer", "zzz_eco_t3_metal_extractor", false)
        menu("zzz_column_foundry", "zzz_eco_t3_constructor", true)
        for _, builder in ipairs({ "zzz_column_engineer", "zzz_union_ack", "zzz_pelagic_architect", "zzz_votive_prelate" }) do
            menu(builder, "zzz_eco_t3_fusion_reactor", true)
            menu(builder, "zzz_eco_t4_matter_synthesizer", true)
        end
    end
end

local commander, damaged
function gadget:GameFrame(frame)
    -- Keep the undefended commander alive after the repair test.
    if frame > 3150 and frame % 15 == 0 then
        local _, maxHP = Spring.GetUnitHealth(commander)
        Spring.SetUnitHealth(commander, maxHP)
    end
    if frame == 30 then
        checkEconomy()
        commander = Spring.GetTeamUnitsByDefs(0, UnitDefNames.armcom.id)[1]
        check(commander and Spring.GetTeamLuaAI(1) == "RaptorsAI", "Armada vs RaptorsAI")
        check(Spring.GetTeamResources(0, "metal") >= 10000
            and Spring.GetTeamResources(0, "energy") >= 10000, "starting resources")
        check(math.abs(get("raptorGracePeriod") - 60) < 1, "native one-minute grace")
        check(get("siege_next_wave") == "swarm", "swarm scheduled")
        local flak = WeaponDefs[UnitDefNames.armflak.weapons[1].weaponDef]
        local gunship = UnitDefNames.raptor_air_gunship_basic_t2_v1
        local bomber = UnitDefNames.raptor_air_bomber_acid_t2_v1
        check(flak.damages[gunship.armorType] > 1
            and flak.damages[gunship.armorType] == flak.damages[bomber.armorType], "flak vs both air waves")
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
const { dir, engine } = siegeSandbox({
  observer,
  units: conversionOnly ? CUSTOM_FACTIONS.map(faction => faction.commander) : [],
});

// Keep this mechanics test at single spawns so the undefended commander
// survives the supply check. The balance verifier uses the actual presets.
const options = siegeModOptions({
  siege_spawn: '1',
  siege_grace: '1', siege_hp: '2', siege_economy: 'evolving', siege_waves: 'swarm', siege_support: '1',
  siege_queens: '2', siege_queen_hp: '1.5', siege_conversion_only: conversionOnly ? '1' : '0',
});
// BAR ignores the script rectangles when starting at fixed positions. Match the lobby's override.
options.mapmetadata_startbox_override = startBoxes;
let port = 0;
if (coop) {
  // Only the server can set the speed range in a dedicated match.
  options.minspeed = '10';
  options.maxspeed = '10';
  const socket = dgram.createSocket('udp4');
  socket.bind(0, '127.0.0.1');
  await once(socket, 'listening');
  port = socket.address().port;
  socket.close();
}
const enemy = coop ? 2 : 1;
// Pin the start positions so headless never waits for a mouse click.
const script = `[GAME]{
  GameType=WR Siege Test 1;
  MapName=Full Metal Plate 1.7;
  StartPosType=3;
  FixedRNGSeed=4703;
  IsHost=1;
  HostIP=127.0.0.1;
  HostPort=${port};
  ${coop ? `[PLAYER1]{Name=Partner; Team=1; Spectator=0;}
  [TEAM1]{TeamLeader=1; AllyTeam=0; Side=Cortex; StartPosX=1536; StartPosZ=8192;}` : 'MyPlayerName=Player;'}
  [PLAYER0]{Name=Player; Team=0; Spectator=0;}
  [TEAM0]{TeamLeader=0; AllyTeam=0; Side=Armada; StartPosX=1536; StartPosZ=${coop ? 4096 : 6144};}
  [TEAM${enemy}]{TeamLeader=0; AllyTeam=1; Side=Cortex; StartPosX=10752; StartPosZ=6144;}
  [ALLYTEAM0]{NumAllies=0; StartRectLeft=0; StartRectRight=0.25; StartRectTop=0; StartRectBottom=1;}
  [ALLYTEAM1]{NumAllies=0; StartRectLeft=0.75; StartRectRight=1; StartRectTop=0; StartRectBottom=1;}
  [AI0]{Name=Hell Raptors; ShortName=RaptorsAI; Team=${enemy}; Host=0;}
  [MODOPTIONS]{${Object.entries(options).map(([key, value]) => `${key}=${value};`).join('\n')}}
}`;
const match = new AbortController();
async function run(cwd, startScript, dedicated = false) {
  const scriptPath = path.join(cwd, 'script.txt');
  const config = path.join(cwd, 'springsettings.cfg');
  fs.writeFileSync(scriptPath, startScript);
  fs.writeFileSync(config, 'LogFlushLevel = 0\nInitialNetworkTimeout = 90\nSound = 0\n');
  // Dedicated only accepts --isolation-dir and uses it as the write directory.
  const child = spawn(path.join(engine, dedicated ? 'spring-dedicated' : 'spring-headless'), [
    '--isolation-dir', cwd, ...(dedicated ? [] : ['--write-dir', cwd]), '--config', config, scriptPath,
  ], { cwd, stdio: 'ignore', timeout: coop ? 240000 : 90000, signal: match.signal });
  const [status, signal] = await once(child, 'close');
  const log = path.join(cwd, 'infolog.txt');
  const output = fs.readFileSync(log, 'utf8');
  const errors = /WR_SIEGE FAIL|LuaRules.*Error in|\bError\b.*(?:siege|raptor)|stack traceback|Fatal:|sync error|desync detected|DESYNC WARNING.*does not match/i;
  for (const line of output.split('\n')) {
    if (line.includes('WR_SIEGE ') || errors.test(line)) console.log(line);
  }
  if (status !== 0 || errors.test(output) || (!dedicated && !output.includes('WR_SIEGE PASS'))) {
    throw new Error(`Hell Raptors verification failed (${signal ?? 'exit ' + status}). See ${log}`);
  }
  return output;
}

if (!coop) {
  await run(dir, script);
} else {
  const clients = ['Player', 'Partner'].map(name => {
    const cwd = path.join(dir, name);
    fs.mkdirSync(cwd);
    for (const item of ['games', 'maps', 'base', 'fonts', 'packages', 'pool', 'luaui.lua', 'cmdcolors.txt', 'ctrlpanel.txt']) {
      const src = path.join(dir, item);
      if (fs.existsSync(src)) fs.symlinkSync(src, path.join(cwd, item));
    }
    return { cwd, script: `[GAME]{IsHost=0; HostIP=127.0.0.1; HostPort=${port}; MyPlayerName=${name};}` };
  });
  const [, left, right] = await Promise.all([
    run(dir, script, true),
    ...clients.map(client => run(client.cwd, client.script)),
  ]).finally(() => match.abort());
  if (!left.includes('WR_SIEGE local=0 team=0') || !right.includes('WR_SIEGE local=1 team=1')
      || left.match(/WR_SIEGE PASS.*/)[0] !== right.match(/WR_SIEGE PASS.*/)[0]) {
    throw new Error(`Client state mismatch. See ${dir}`);
  }
  console.log('PASS [Hell Raptors two-client co-op] Both clients agreed on the swarm and defender state.');
}
