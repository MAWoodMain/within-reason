import { parseKeyValueLine, runHeadlessTdMatch, scanInfologErrors } from './match.mjs';

export function renderBalanceBotObserverLua(maxWaves, maxFrames, skyfairPlan) {
  return `local gadget = gadget

function gadget:GetInfo()
    return {
        name = "Within Reason TD Balance Bot Verifier",
        desc = "Automated smart TD player bot verifying escalating difficulty, mid-game survivability, and eventual endless defeat",
        author = "Within Reason",
        date = "2026",
        license = "GNU GPL, v2 or later",
        layer = 200,
        enabled = true,
    }
end

if not gadgetHandler:IsSyncedCode() then
    local speedSet = false
    function gadget:GameFrame(frame)
        if not speedSet and frame >= 1 then
            speedSet = true
            if Spring.SendCommands then
                Spring.SendCommands("setminspeed 200", "setmaxspeed 200")
            end
        end
    end
    return
end

local MAX_WAVES = ${maxWaves}
local MAX_FRAMES = ${maxFrames}

local done = false
local lastObservedWave = 0
local lastObservedState = "PREP"
local activeWavePlan = nil
local planStepIdx = 1

-- Curated high-value build plan on Serpentine central terraces (Islands 1, 2, 3)
-- Island 1 (rows 6-7, gz=5.0..7.0, cols 2..23) covers Leg 1 + Leg 2
-- Island 2 (rows 10-11, gz=9.0..11.0, cols 6..27) covers Leg 2 + Leg 3
-- Island 3 (rows 14-15, gz=13.0..15.0, cols 2..23) covers Leg 3 + Leg 4
local BUILD_PLAN = {
    -- Opening (600 M start -> Wave 1-2)
    { def = "zzz_td_twr_twin",    gx = 10.5, gz = 5.5, minWave = 0 },
    { def = "zzz_td_twr_hlt",     gx = 12.5, gz = 6.0, minWave = 0 },
    { def = "zzz_td_twr_twin",    gx = 14.5, gz = 5.5, minWave = 0 },
    -- Wave 2-3 Swarm prep
    { def = "zzz_td_twr_claw",    gx = 8.5,  gz = 5.5, minWave = 1 },
    { def = "zzz_td_twr_guard",   gx = 16.5, gz = 6.0, minWave = 2 },
    -- Wave 4-6 Fast + Armored prep
    { def = "zzz_td_twr_pb",      gx = 19.0, gz = 5.5, minWave = 3 },
    { def = "zzz_td_twr_hlt",     gx = 10.5, gz = 6.5, minWave = 4 },
    { def = "zzz_td_twr_sensor",  gx = 14.5, gz = 6.5, minWave = 5 }, -- True-sight covering Island 1 before Wave 7 Stealth!
    { def = "zzz_td_twr_vipe",    gx = 12.5, gz = 10.0, minWave = 5 },
    -- Wave 7-8 Stealth + Air prep
    { def = "zzz_td_twr_sensor",  gx = 14.5, gz = 10.0, minWave = 6 }, -- True-sight covering Island 2
    { def = "zzz_td_twr_flak",    gx = 16.5, gz = 10.0, minWave = 6 }, -- AA before Wave 8 Air!
    { def = "zzz_td_twr_cir",     gx = 19.0, gz = 10.0, minWave = 7 },
    { def = "zzz_td_twr_flak",    gx = 8.5,  gz = 6.5,  minWave = 7 },
    -- Wave 9-10 Boss 1 prep
    { def = "zzz_td_twr_pun",     gx = 21.0, gz = 6.0,  minWave = 8 },
    { def = "zzz_td_twr_vipe",    gx = 21.0, gz = 10.0, minWave = 8 },
    { def = "zzz_td_twr_anni",    gx = 10.5, gz = 10.0, minWave = 9 },
    -- Wave 11-15 Mid-game scaling (Swarm surge, Gunships, Shadow Raiders, Armored, Juggernaut Boss)
    { def = "zzz_td_twr_mercury", gx = 18.5, gz = 14.0, minWave = 10 },
    { def = "zzz_td_twr_flak",    gx = 12.5, gz = 14.0, minWave = 10 },
    { def = "zzz_td_twr_sensor",  gx = 14.5, gz = 14.0, minWave = 11 }, -- True-sight covering Island 3
    { def = "zzz_td_twr_doom",    gx = 16.5, gz = 14.0, minWave = 11 },
    { def = "zzz_td_twr_pun",     gx = 8.5,  gz = 10.0, minWave = 12 },
    { def = "zzz_td_twr_anni",    gx = 21.0, gz = 14.0, minWave = 12 },
    { def = "zzz_td_twr_doom",    gx = 6.5,  gz = 6.0,  minWave = 13 },
    { def = "zzz_td_twr_mercury", gx = 6.5,  gz = 14.0, minWave = 14 },
    -- Wave 16+ Endless late-game fortress
    { def = "zzz_td_twr_doom",    gx = 23.0, gz = 10.0, minWave = 15 },
    { def = "zzz_td_twr_anni",    gx = 10.5, gz = 14.0, minWave = 16 },
    { def = "zzz_td_twr_flak",    gx = 23.0, gz = 14.0, minWave = 16 },
    { def = "zzz_td_twr_doom",    gx = 4.5,  gz = 6.0,  minWave = 17 },
    { def = "zzz_td_twr_mercury", gx = 25.0, gz = 10.0, minWave = 18 },
    { def = "zzz_td_twr_doom",    gx = 4.5,  gz = 14.0, minWave = 19 },
    { def = "zzz_td_twr_anni",    gx = 14.5, gz = 18.5, minWave = 20 },
    { def = "zzz_td_twr_doom",    gx = 10.5, gz = 18.5, minWave = 21 },
    { def = "zzz_td_twr_mercury", gx = 18.5, gz = 18.5, minWave = 22 },
    { def = "zzz_td_twr_doom",    gx = 14.5, gz = 2.5,  minWave = 23 },
    { def = "zzz_td_twr_anni",    gx = 10.5, gz = 2.5,  minWave = 24 },
    { def = "zzz_td_twr_flak",    gx = 18.5, gz = 2.5,  minWave = 25 },
}

${skyfairPlan ? `BUILD_PLAN = {
${skyfairPlan.map(([name,x,z]) => `    { def = "zzz_skyfair_${name}", gx = ${x}, gz = ${z} },`).join('\n')}
}` : ''}

local UPGRADE_PRIORITY = {
    zzz_td_twr_doom = 10,
    zzz_td_twr_anni = 9,
    zzz_td_twr_mercury = 8,
    zzz_td_twr_flak = 7,
    zzz_td_twr_vipe = 6,
    zzz_td_twr_pun = 5,
    zzz_td_twr_guard = 4,
    zzz_td_twr_pb = 3,
    zzz_td_twr_hlt = 2,
    zzz_td_twr_twin = 1,
    zzz_skyfair_rivetpress = 9,
    zzz_skyfair_kitereel = 8,
    zzz_skyfair_confettimortar = 6,
    zzz_skyfair_spoolspinner = 5,
    zzz_skyfair_springneedle = 2,
}

local peakBodiesOverall = 0
local wavePeakBodies = 0
local waveStartFrame = 0

local function countTowers(td)
    local n = 0
    for uid in pairs(td.towers or {}) do
        if Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) then
            n = n + 1
        end
    end
    return n
end

local function emitWaveTelemetry(td, waveNum, plan, stateStr, curFrame)
    local pTeam = td.playerTeam or 0
    local metal = Spring.GetTeamResources(pTeam, "metal") or 0
    local lives = tonumber(Spring.GetGameRulesParam("td_lives") or 0)
    local kills = tonumber(Spring.GetGameRulesParam("td_stats_kills") or 0)
    local leaks = tonumber(Spring.GetGameRulesParam("td_stats_leaks") or 0)
    local totalHp = (plan and plan.totalHp) or 0
    local count = 0
    if plan and plan.entries then
        for i = 1, #plan.entries do
            count = count + (plan.entries[i].count or 0)
        end
    end
    local domainsStr = (plan and plan.domains and table.concat(plan.domains, ",")) or "standard"
    local durFrames = (curFrame and waveStartFrame > 0) and math.max(0, curFrame - waveStartFrame) or 0
    Spring.Echo(string.format(
        "TDV_WAVE: wave=%d domains=%s totalHp=%d count=%d lives=%d towers=%d metal=%.0f state=%s kills=%d leaks=%d peakBodies=%d durFrames=%d",
        waveNum, domainsStr, totalHp, count, lives, countTowers(td), metal, stateStr, kills, leaks, wavePeakBodies, durFrames
    ))
end

local function runSmartBotEconomy(td, curWave)
    local pTeam = td.playerTeam or 0
    local catalog = td.catalog
    if not catalog or not td.arena then return end

    -- 1. Build next planned towers when affordable (and try nearby offsets if snapped slot is busy)
    local builtCount = 0
    while planStepIdx <= #BUILD_PLAN and builtCount < 3 do
        local step = BUILD_PLAN[planStepIdx]
        local towerDef = catalog.towersByDef[step.def]
        if not towerDef then
            planStepIdx = planStepIdx + 1
        else
            local curMetal = Spring.GetTeamResources(pTeam, "metal") or 0
            if curMetal < (towerDef.cost or 100) then
                break
            end
            local placed = false
            for _, off in ipairs({ {0,0}, {0.5,0}, {-0.5,0}, {0,0.5}, {0,-0.5}, {1.0,0}, {-1.0,0} }) do
                local wx, wz = td.GridToWorld(step.gx + off[1], step.gz + off[2])
                local uid = td.BuildTower(step.def, wx, wz, 0)
                if uid then
                    placed = true
                    builtCount = builtCount + 1
                    break
                end
            end
            -- Advance even if slot couldn't fit so bot never deadlocks on a slot
            planStepIdx = planStepIdx + 1
            if not placed then
                break
            end
        end
    end

    -- 2. Once core build plan is ahead or completed, force-level top DPS/AA towers
    local shouldUpgrade = (planStepIdx > #BUILD_PLAN)
    if not shouldUpgrade then
        local nextStep = BUILD_PLAN[planStepIdx]
        if nextStep and curWave < (nextStep.minWave or 0) then
            shouldUpgrade = true
        end
    end

    if shouldUpgrade then
        for _ = 1, 2 do
            local curMetal = Spring.GetTeamResources(pTeam, "metal") or 0
            local bestUid = nil
            local bestScore = -1
            for uid, meta in pairs(td.towers or {}) do
                if Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) and not meta.isSensor then
                    local rank = meta.rank or 0
                    if rank < (catalog.maxRank or 10) then
                        local cost = catalog.getLevelUpCost(meta.defName, rank, meta.exp or 0)
                        if cost > 0 and curMetal >= cost then
                            local prio = UPGRADE_PRIORITY[meta.defName] or 1
                            local score = prio * 100 - rank * 12 + math.min(50, (meta.damageDealt or 0) / 5000)
                            if score > bestScore then
                                bestScore = score
                                bestUid = uid
                            end
                        end
                    end
                end
            end
            if bestUid then
                td.LevelUpTower(bestUid)
            else
                break
            end
        end
    end
end

local function runSmartBotAbilities(td, frame)
    local creeps = td.creeps
    if not creeps then return end

    local empReady = tonumber(Spring.GetGameRulesParam("td_emp_ready_frame") or 0)
    local junoReady = tonumber(Spring.GetGameRulesParam("td_juno_ready_frame") or 0)
    if frame < empReady and frame < junoReady then
        return
    end

    -- Collect active creep positions that are within tower firing range (kill-zone)
    local towerPos = {}
    for tUid, meta in pairs(td.towers or {}) do
        if not meta.isSensor and Spring.ValidUnitID(tUid) and not Spring.GetUnitIsDead(tUid) then
            towerPos[#towerPos + 1] = { x = meta.x, z = meta.z }
        end
    end
    if #towerPos == 0 then return end

    local function nearAnyTower(cx, cz)
        for i = 1, #towerPos do
            local dx = cx - towerPos[i].x
            local dz = cz - towerPos[i].z
            if (dx * dx + dz * dz) <= (600 * 600) then
                return true
            end
        end
        return false
    end

    local pts = {}
    local stealthPts = {}
    local bossPt = nil
    for uid, meta in pairs(creeps) do
        if Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) then
            local x, _, z = Spring.GetUnitPosition(uid)
            if x and z and nearAnyTower(x, z) then
                pts[#pts + 1] = { x = x, z = z, boss = meta.isBoss }
                if meta.isStealth then
                    stealthPts[#stealthPts + 1] = { x = x, z = z }
                end
                if meta.isBoss and not bossPt then
                    bossPt = { x = x, z = z }
                end
            end
        end
    end

    if #pts == 0 then return end

    -- Cast Juno on Stealth clusters, Bosses, or dense packs (>= 5)
    if frame >= junoReady then
        local target = nil
        if #stealthPts >= 2 then
            target = stealthPts[math.ceil(#stealthPts * 0.5)]
        elseif bossPt then
            target = bossPt
        elseif #pts >= 5 then
            target = pts[math.ceil(#pts * 0.5)]
        end
        if target then
            td.CastAbility("juno", target.x, target.z)
        end
    end

    -- Cast EMP on Bosses or dense packs (>= 4)
    if frame >= empReady then
        local target = bossPt
        if not target and #pts >= 4 then
            -- Find creep with most neighbors within 320 elmos
            local bestC = nil
            local bestN = 0
            local limit = math.min(#pts, 20)
            for i = 1, limit do
                local a = pts[i]
                local n = 0
                for j = 1, #pts do
                    local dx = pts[j].x - a.x
                    local dz = pts[j].z - a.z
                    if (dx * dx + dz * dz) <= (320 * 320) then
                        n = n + 1
                    end
                end
                if n > bestN then
                    bestN = n
                    bestC = a
                end
            end
            if bestN >= 4 then
                target = bestC
            end
        end
        if target then
            td.CastAbility("emp", target.x, target.z)
        end
    end
end

local function finishBalanceRun(td, frame, curWave, curState)
    if done then return end
    done = true
    local survived = (curState == "DEFEAT") and math.max(0, curWave - 1) or curWave
    local lives = tonumber(Spring.GetGameRulesParam("td_lives") or 0)
    local kills = tonumber(Spring.GetGameRulesParam("td_stats_kills") or 0)
    local leaks = tonumber(Spring.GetGameRulesParam("td_stats_leaks") or 0)
    local totalMetal = tonumber(Spring.GetGameRulesParam("td_stats_total_metal_earned") or 0)
    Spring.Echo(string.format(
        "TDV_BALANCE_SUMMARY maxWaveSurvived=%d defeatWave=%d state=%s lives=%d towers=%d kills=%d leaks=%d totalMetalEarned=%d peakBodies=%d frame=%d",
        survived,
        (curState == "DEFEAT") and curWave or 0,
        curState,
        lives,
        countTowers(td),
        kills,
        leaks,
        totalMetal,
        peakBodiesOverall,
        frame
    ))
    Spring.Echo("TDV_ALL_DONE frame=" .. tostring(frame))
    if Spring.Quit then
        Spring.Quit()
    end
end

function gadget:GameFrame(frame)
    if done or frame < 5 then return end
    local td = GG and GG.TD
    if not td or not td.arena then return end

    local curState = tostring(Spring.GetGameRulesParam("td_state") or "PREP")
    local curWave = tonumber(Spring.GetGameRulesParam("td_wave") or 0)

    -- Track peak simultaneous active creep bodies
    if (frame % 5) == 0 then
        local aliveNow = 0
        for uid in pairs(td.creeps or {}) do
            if Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) then
                aliveNow = aliveNow + 1
            end
        end
        if aliveNow > wavePeakBodies then wavePeakBodies = aliveNow end
        if aliveNow > peakBodiesOverall then peakBodiesOverall = aliveNow end
    end

    -- Track wave start
    if curState == "WAVE_ACTIVE" and curWave ~= lastObservedWave then
        lastObservedWave = curWave
        activeWavePlan = td.GetWavePlan and td.GetWavePlan(curWave) or nil
        wavePeakBodies = 0
        waveStartFrame = frame
    end

    -- Emit telemetry whenever a wave finishes (WAVE_ACTIVE -> PREP)
    if lastObservedState == "WAVE_ACTIVE" and curState == "PREP" and curWave > 0 then
        emitWaveTelemetry(td, curWave, activeWavePlan, "CLEARED", frame)
        if curWave >= MAX_WAVES then
            for uid, meta in pairs(td.towers or {}) do
                Spring.Echo("TDV_DAMAGE", meta.defName, meta.damageDealt, meta.kills, meta.investedMetal)
            end
            finishBalanceRun(td, frame, curWave, curState)
            return
        end
    end

    if curState == "VICTORY" then
        emitWaveTelemetry(td, curWave, activeWavePlan, curState, frame)
        for uid, meta in pairs(td.towers) do
            Spring.Echo("TDV_DAMAGE", meta.defName, meta.damageDealt, meta.kills, meta.investedMetal)
        end
        finishBalanceRun(td, frame, curWave, curState)
        return
    end

    -- Emit telemetry and exit immediately on DEFEAT
    if curState == "DEFEAT" then
        if lastObservedState ~= "DEFEAT" and curWave > 0 then
            emitWaveTelemetry(td, curWave, activeWavePlan, "DEFEAT", frame)
        end
        for uid, meta in pairs(td.towers or {}) do
            Spring.Echo("TDV_DAMAGE", meta.defName, meta.damageDealt, meta.kills, meta.investedMetal)
        end
        finishBalanceRun(td, frame, curWave, curState)
        return
    end

    lastObservedState = curState

    -- Run bot economy every 15 frames and abilities every 30 frames
    if (frame % 15) == 0 then
        runSmartBotEconomy(td, curWave)
    end
    if curState == "WAVE_ACTIVE" and (frame % 30) == 0 then
        runSmartBotAbilities(td, frame)
    end

    if frame >= MAX_FRAMES then
        for uid, meta in pairs(td.creeps or {}) do
            local x, y, z = Spring.GetUnitPosition(uid)
            local hp, mhp, para = Spring.GetUnitHealth(uid)
            local mt = Spring.GetUnitMoveTypeData and Spring.GetUnitMoveTypeData(uid) or {}
            local q = Spring.GetUnitCommandCount and Spring.GetUnitCommandCount(uid) or -1
            Spring.Echo(string.format(
                "TDV_STUCK_CREEP uid=%d def=%s pos=%.0f,%.0f hp=%.0f/%.0f para=%.0f maxSpd=%.1f wantedSpd=%.1f wp=%d q=%d",
                uid, tostring(meta.defName), x or 0, z or 0, hp or 0, mhp or 0, para or 0,
                tonumber(mt.maxSpeed) or -1, tonumber(mt.maxWantedSpeed) or -1, meta.wpIndex or -1, q
            ))
        end
        finishBalanceRun(td, frame, curWave, curState)
    end
end
`;
}

export async function runBalanceEndlessScenario(env, { maxWaves, maxFrames }) {
  const res = await runHeadlessTdMatch({
    scenarioId: 'td-balance-endless',
    label: 'Escalating-Difficulty Endless Survival Playtest (Smart Bot)',
    observerFileName: 'zzz_verify_td_balance.lua',
    observerLua: renderBalanceBotObserverLua(maxWaves, maxFrames),
    modOptions: {
      td_layout: 'serpentine',
      td_difficulty: 'normal',
      td_wave_preset: 'endless',
      td_prep_mode: 'auto',
      td_start_metal: '600',
      td_lives: '20',
      td_domains: 'standard,swarm,fast,armored,stealth,air,boss',
    },
    timeoutMs: 300_000,
    env,
  });

  const lines = res.infolog.split(/\r?\n/);
  const waves = [];
  let summary = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (line.includes('TDV_WAVE: ')) {
      const kv = parseKeyValueLine(line, 'TDV_WAVE: ');
      if (kv) {
        waves.push({
          wave: Number(kv.wave),
          domains: kv.domains ?? '',
          totalHp: Number(kv.totalHp),
          count: Number(kv.count),
          lives: Number(kv.lives),
          towers: Number(kv.towers),
          metal: Number(kv.metal),
          state: kv.state ?? '',
          kills: Number(kv.kills),
          leaks: Number(kv.leaks),
        });
      }
    } else if (line.includes('TDV_BALANCE_SUMMARY ')) {
      summary = parseKeyValueLine(line, 'TDV_BALANCE_SUMMARY ');
    }
  }

  const failures = [];
  if (res.spawnError) failures.push(`Failed to spawn spring-headless: ${res.spawnError.message}`);
  if (res.timedOut) failures.push('Timed out waiting for endless playtest to finish');
  if (!res.infolog.includes('TDV_ALL_DONE')) failures.push('Did not reach TDV_ALL_DONE');

  const errorLines = scanInfologErrors(res.infolog);
  if (errorLines.length > 0) {
    failures.push(`Found ${errorLines.length} Lua/engine error line(s) in infolog.txt`);
  }

  // Print per-wave table
  console.log('  Wave | Domains                   |   Total HP | Cnt | Lives | Twrs | Metal | Result');
  console.log('  -----+---------------------------+------------+-----+-------+------+-------+--------');
  for (const w of waves) {
    console.log(
      `  ${String(w.wave).padStart(4)} | ${w.domains.padEnd(25)} | ${String(w.totalHp).padStart(10)} | ${String(w.count).padStart(3)} | ${String(w.lives).padStart(5)} | ${String(w.towers).padStart(4)} | ${String(w.metal).padStart(5)} | ${w.state}`,
    );
  }

  if (!summary) {
    failures.push('Missing TDV_BALANCE_SUMMARY');
  } else {
    const maxSurvived = Number(summary.maxWaveSurvived);
    const defeatWave = Number(summary.defeatWave);
    const finalState = summary.state;

    // Assertion 1: Difficulty escalates strongly across rounds
    const w1 = waves.find((w) => w.wave === 1);
    const w10 = waves.find((w) => w.wave === 10);
    const wLast = waves[waves.length - 1];
    if (!w1 || !w10) {
      failures.push(`Missing wave 1 or wave 10 telemetry (recorded ${waves.length} waves)`);
    } else {
      if (!(w10.totalHp > w1.totalHp * 5)) {
        failures.push(
          `Expected Wave 10 totalHp (${w10.totalHp}) > 5x Wave 1 totalHp (${w1.totalHp})`,
        );
      }
      if (wLast && wLast.wave > 12 && !(wLast.totalHp > w10.totalHp * 2)) {
        failures.push(
          `Expected late Wave ${wLast.wave} totalHp (${wLast.totalHp}) > 2x Wave 10 totalHp (${w10.totalHp})`,
        );
      }
    }

    // Assertion 2: Smart defense survives early & mid rounds (clears Wave 10+)
    if (!(maxSurvived >= 10)) {
      failures.push(
        `Smart defense died too early: maxWaveSurvived=${maxSurvived} (expected >= 10, clearing Stealth, Air, and Boss 1)`,
      );
    }

    // Assertion 3: Escalating rounds ultimately break through to DEFEAT
    if (finalState !== 'DEFEAT' || Number(summary.lives) !== 0 || !(defeatWave >= 11)) {
      failures.push(
        `Expected smart defense to eventually reach DEFEAT (lives=0), got state=${finalState} lives=${summary.lives} defeatWave=${defeatWave} maxWaveSurvived=${maxSurvived}`,
      );
    }

    console.log(
      `  Summary: survived=${maxSurvived} defeatWave=${defeatWave} state=${finalState} lives=${summary.lives} towers=${summary.towers} kills=${summary.kills} leaks=${summary.leaks} totalMetal=${summary.totalMetalEarned}M @frame ${summary.frame}`,
    );
  }

  if (failures.length > 0) {
    console.error(`  FAIL [td-balance-endless] (${res.elapsedSec}s):`);
    for (const f of failures) console.error(`    - ${f}`);
    for (const e of errorLines.slice(0, 12)) console.error(`    [infolog] ${e}`);
    return {
      id: 'td-balance-endless',
      ok: false,
      elapsedSec: res.elapsedSec,
      failures,
      errorLines,
      waves,
      summary,
    };
  }

  console.log(`  PASS [td-balance-endless] (${res.elapsedSec}s)`);
  return {
    id: 'td-balance-endless',
    ok: true,
    elapsedSec: res.elapsedSec,
    failures: [],
    errorLines: [],
    waves,
    summary,
  };
}
