import { parseKeyValueLine, runHeadlessTdMatch, scanInfologErrors } from './match.mjs';
import { renderBalanceBotObserverLua } from './balance.mjs';
import { verifyEvolution, evolutionObserverLua } from './evolutions.mjs';
import { PIER_MAP, SKYFAIR_OPTIONS } from './runtime.mjs';

const SKYFAIR_EXPANDED_PLAN = [
  ['springneedle', 6.5, 11.5], ['springneedle', 21.5, 11.5], ['confettimortar', 14, 13],
  ['lanternhouse', 6, 12.6], ['spoolspinner', 6.6, 14.6], ['rivetpress', 6.5, 13.5],
  ['kitereel', 6, 13], ['kitereel', 14, 12], ['confettimortar', 6, 11.5],
  ['rivetpress', 14, 14], ['lanternhouse', 14, 13.5], ['rivetpress', 14, 10],
  ['kitereel', 22, 13], ['kitereel', 6, 14], ['kitereel', 14, 8],
  ['lanternhouse', 22, 12], ['confettimortar', 22, 13.8], ['rivetpress', 22, 14.5],
  ['rivetpress', 14, 7], ['rivetpress', 6, 8], ['rivetpress', 10, 9],
  ['confettimortar', 10, 12], ['rivetpress', 18, 11], ['rivetpress', 14, 6],
  ['rivetpress', 6, 6], ['rivetpress', 6.5, 14], ['rivetpress', 14, 11],
  ['rivetpress', 22, 8], ['rivetpress', 21.5, 14.5], ['rivetpress', 14, 14.5],
  // Extended Standard 30 / Endless placements on islands & terrace
  ['kitereel', 14, 5], ['kitereel', 8, 6.5], ['kitereel', 20, 6.5],
  ['rivetpress', 8, 7.5], ['rivetpress', 9.5, 6.5], ['rivetpress', 18.5, 6.5],
  ['rivetpress', 20.5, 7.5], ['confettimortar', 18, 13], ['rivetpress', 10, 14],
  ['rivetpress', 18, 14], ['kitereel', 10, 11], ['kitereel', 18, 10],
  ['rivetpress', 6, 18], ['rivetpress', 14, 18], ['rivetpress', 22, 18],
  ['rivetpress', 10, 18], ['rivetpress', 18, 18], ['kitereel', 12, 18],
  ['kitereel', 16, 18], ['confettimortar', 8, 18], ['confettimortar', 20, 18],
];

function summarizeDamageLines(lines) {
  const totals = new Map();
  for (const line of lines) {
    const idx = line.indexOf('TDV_DAMAGE');
    if (idx === -1) continue;
    const parts = line
      .slice(idx + 'TDV_DAMAGE'.length)
      .replace(/^[\s,]+/, '')
      .split(',')
      .map((s) => s.trim());
    if (parts.length < 4) continue;
    const name = parts[0];
    const dmg = Number(parts[1]) || 0;
    const kills = Number(parts[2]) || 0;
    const invested = Number(parts[3]) || 0;
    const cur = totals.get(name) ?? { count: 0, dmg: 0, kills: 0, invested: 0 };
    cur.count += 1;
    cur.dmg += dmg;
    cur.kills += kills;
    cur.invested += invested;
    totals.set(name, cur);
  }
  return totals;
}

export async function runSkyfair(env, opening) {
  const plan = [
    ...(opening === 'mortar'
      ? [['springneedle',6.5,11.5], ['springneedle',21.5,11.5], ['confettimortar',14,13]]
      : [['rivetpress',6,12], ['springneedle',14,13], ['springneedle',21.5,11.5]]),
    ['lanternhouse',6,12.6], ['spoolspinner',6.6,14.6], ['rivetpress',6.5,13.5],
    ['kitereel',6,13], ['kitereel',14,12], ['confettimortar',6,11.5],
    ['rivetpress',14,14], ['lanternhouse',14,13.5], ['rivetpress',14,10],
    ['kitereel',22,13], ['kitereel',6,14], ['kitereel',14,8],
    ['lanternhouse',22,12], ['confettimortar',22,13.8], ['rivetpress',22,14.5],
    ['rivetpress',14,7], ['rivetpress',6,8], ['rivetpress',10,9],
    ['confettimortar',10,12], ['rivetpress',18,11], ['rivetpress',14,6],
    ['rivetpress',6,6], ['rivetpress',6.5,14], ['rivetpress',14,11],
    ['rivetpress',22,8], ['rivetpress',21.5,14.5], ['rivetpress',14,14.5],
  ];
  const id = 'td-skyfair-' + opening;
  const res = await runHeadlessTdMatch({
    scenarioId: id, label: 'Skyfair Quick 15 with ' + opening + ' opening',
    observerFileName: 'zzz_verify_td_skyfair.lua',
    observerLua: renderBalanceBotObserverLua(15, 120000, plan),
    modOptions: { ...SKYFAIR_OPTIONS, td_prep_mode: 'auto' },
    timeoutMs: 180000, env: { ...env, mapName: PIER_MAP.name },
  });
  const lines = res.infolog.split(/\r?\n/);
  const errors = scanInfologErrors(res.infolog);
  const summary = lines.find(line => line.includes('TDV_BALANCE_SUMMARY'));
  console.log(lines.filter(line => line.includes('TDV_WAVE:') || line.includes('TDV_STUCK')).join('\n'));
  console.log(summary ?? 'No Skyfair summary', errors.slice(0, 10));
  const ok = !res.timedOut && errors.length === 0 && summary?.includes('state=VICTORY') &&
    lines.some(line => line.includes('TDV_WAVE: wave=5 ') && line.includes('leaks=0'));
  return { id, ok, elapsedSec: res.elapsedSec };
}

function renderSkyfairSplitsObserverLua() {
  return `function gadget:GetInfo()
    return {
        name = "TD Verify Skyfair Splits Observer",
        desc = "Verifies Lantern evolution, splitting leak zero-bounty/zero-children, Grand Whale 2 Clamps + 4 Pips, and final child delaying victory.",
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

local stage = "INIT"
local done = false
local stageFrame = 0
${evolutionObserverLua}
local leakTargetUid = nil
local leakHoldUid = nil
local leakMetalBefore = 0
local leakLivesBefore = 0
local leakLeaksBefore = 0
local leakPipSpawns = 0
local trackLeakPips = false

local whaleWaveStarted = false
local whaleIsolated = false
local whaleKilled = false
local whaleClampsCreated = 0
local whaleClampsKilled = 0
local whaleClampPipsCreated = 0
local whalePipUids = {}
local lastPipUid = nil
local delayHoldFrames = 0
local delayStateStayedActive = true

local function finish(frame, status)
    if done then return end
    done = true
    Spring.Echo(string.format("TDV_ALL_DONE status=%s frame=%d", tostring(status), frame))
    if Spring.Quit then Spring.Quit() end
end

local function clearTowers(td)
    local ids = {}
    for uid in pairs(td.towers or {}) do ids[#ids + 1] = uid end
    for i = 1, #ids do
        if Spring.ValidUnitID(ids[i]) then
            Spring.DestroyUnit(ids[i], false, true)
        end
    end
end

local function defNameOf(udid)
    local ud = UnitDefs and UnitDefs[udid]
    return ud and ud.name or ""
end

function gadget:UnitCreated(unitID, unitDefID, unitTeam)
    local td = GG and GG.TD
    if not td or unitTeam ~= (td.creepTeam or 1) then return end
    local name = defNameOf(unitDefID)
    if trackLeakPips and name == "zzz_skyfair_pip" then
        leakPipSpawns = leakPipSpawns + 1
    end
    if whaleIsolated then
        if name == "zzz_skyfair_clamp" then
            whaleClampsCreated = whaleClampsCreated + 1
        elseif name == "zzz_skyfair_pip" then
            whaleClampPipsCreated = whaleClampPipsCreated + 1
            whalePipUids[#whalePipUids + 1] = unitID
        end
    end
end

function gadget:UnitDestroyed(unitID, unitDefID, unitTeam)
    local td = GG and GG.TD
    if not td or unitTeam ~= (td.creepTeam or 1) then return end
    local name = defNameOf(unitDefID)
    if whaleIsolated then
        if name == "zzz_skyfair_grandwhale" then
            whaleKilled = true
        elseif name == "zzz_skyfair_clamp" then
            whaleClampsKilled = whaleClampsKilled + 1
        end
    end
end

function gadget:GameFrame(frame)
    if done or frame < 10 then return end
    local td = GG and GG.TD
    if not td or not td.arena then return end
    local curState = tostring(Spring.GetGameRulesParam("td_state") or "PREP")
    local curWave = tonumber(Spring.GetGameRulesParam("td_wave") or 0)
    local pTeam = td.playerTeam or 0

    if stage == "INIT" then
        -- 1. Lantern House can rank up, evolve and recover 75% of its total investment.
        local lx, lz = td.GridToWorld(14, 13)
        local lanternUid = td.BuildTower("zzz_skyfair_lanternhouse", lx, lz, 0)
        if lanternUid then
            lanternUid = checkEvolution(lanternUid)
            local expected = Spring.GetUnitRulesParam(lanternUid, "td_sell_refund")
            local mBefore = Spring.GetTeamResources(pTeam, "metal") or 0
            td.SellTower(lanternUid)
            local mAfter = Spring.GetTeamResources(pTeam, "metal") or 0
            Spring.Echo(string.format("TDV_SKYFAIR_LANTERN expected=%d refund=%d", expected, math.floor(mAfter - mBefore + 0.5)))
        end
        stage = "FAST_TO_W5"
        stageFrame = frame
        return
    end

    -- Fast-clear waves 1..4 so we reach Wave 5 (Twinpods)
    if stage == "FAST_TO_W5" then
        if curState == "PREP" and curWave < 5 then
            td.SendWaveNow()
            return
        end
        if curState == "WAVE_ACTIVE" and curWave < 5 then
            for uid in pairs(td.creeps or {}) do
                if Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) then
                    Spring.DestroyUnit(uid, false, false)
                end
            end
            return
        end
        if curState == "WAVE_ACTIVE" and curWave == 5 then
            -- Wait until at least one Twinpod and one other creep exist, so leaking the Twinpod does not end Wave 5
            local twinUid = nil
            local twinMeta = nil
            local holdUid = nil
            for uid, meta in pairs(td.creeps or {}) do
                if Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) then
                    if not twinUid and meta.defName == "zzz_skyfair_twinpod" then
                        twinUid = uid
                        twinMeta = meta
                    elseif uid ~= twinUid and not holdUid then
                        holdUid = uid
                    end
                end
            end
            if twinUid and twinMeta and holdUid then
                leakTargetUid = twinUid
                leakHoldUid = holdUid
                stage = "WAIT_LEAK_START"
                stageFrame = frame
            end
        end
        return
    end

    if stage == "WAIT_LEAK_START" then
        -- Destroy every creep EXCEPT leakTargetUid and leakHoldUid until only those 2 remain in td.creeps and queue has dispatched
        local aliveTotal = tonumber(Spring.GetGameRulesParam("td_creeps_alive") or 0)
        for uid in pairs(td.creeps or {}) do
            if uid ~= leakTargetUid and uid ~= leakHoldUid and Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) then
                Spring.DestroyUnit(uid, false, false)
            end
        end
        -- Hold leakHoldUid at spawn and leakTargetUid 240 elmos from exit until only those 2 remain
        if leakHoldUid and Spring.ValidUnitID(leakHoldUid) then
            local hMeta = td.creeps and td.creeps[leakHoldUid]
            local hLane = hMeta and td.arena.lanes[hMeta.laneId]
            if hLane then
                Spring.SetUnitPosition(leakHoldUid, hLane.spawn.x, hLane.spawn.z)
            end
        end
        if aliveTotal > 2 and leakTargetUid and Spring.ValidUnitID(leakTargetUid) then
            local meta = td.creeps and td.creeps[leakTargetUid]
            local lane = meta and td.arena.lanes[meta.laneId]
            if lane then
                Spring.SetUnitPosition(leakTargetUid, lane.exit.x - 240, lane.exit.z)
            end
            return
        end
        -- Now ONLY leakTargetUid and leakHoldUid remain! Snapshot metal, lives, leaks and let leakTargetUid walk into the exit!
        if leakTargetUid and Spring.ValidUnitID(leakTargetUid) then
            leakMetalBefore = tonumber(Spring.GetGameRulesParam("td_stats_total_metal_earned") or 0)
            leakLivesBefore = tonumber(Spring.GetGameRulesParam("td_lives") or 0)
            leakLeaksBefore = tonumber(Spring.GetGameRulesParam("td_stats_leaks") or 0)
            leakPipSpawns = 0
            trackLeakPips = true
            local meta = td.creeps and td.creeps[leakTargetUid]
            local lane = meta and td.arena.lanes[meta.laneId]
            if lane then
                meta.wpIndex = #lane.waypoints
                Spring.SetUnitPosition(leakTargetUid, lane.exit.x - 165, lane.exit.z)
                local ey = Spring.GetGroundHeight(lane.exit.x, lane.exit.z)
                Spring.GiveOrderToUnit(leakTargetUid, CMD.MOVE, { lane.exit.x, ey, lane.exit.z }, 0)
            end
            stage = "WAIT_LEAK_DONE"
            stageFrame = frame
        end
        return
    end

    if stage == "WAIT_LEAK_DONE" then
        if leakHoldUid and Spring.ValidUnitID(leakHoldUid) then
            local hMeta = td.creeps and td.creeps[leakHoldUid]
            local hLane = hMeta and td.arena.lanes[hMeta.laneId]
            if hLane then
                Spring.SetUnitPosition(leakHoldUid, hLane.spawn.x, hLane.spawn.z)
            end
        end
        local leaksNow = tonumber(Spring.GetGameRulesParam("td_stats_leaks") or 0)
        if leaksNow > leakLeaksBefore and frame >= stageFrame + 20 then
            trackLeakPips = false
            local metalAfter = tonumber(Spring.GetGameRulesParam("td_stats_total_metal_earned") or 0)
            local livesAfter = tonumber(Spring.GetGameRulesParam("td_lives") or 0)
            Spring.Echo(string.format(
                "TDV_SKYFAIR_LEAK leaksDelta=%d livesDelta=%d metalDelta=%d pipSpawns=%d",
                leaksNow - leakLeaksBefore,
                leakLivesBefore - livesAfter,
                metalAfter - leakMetalBefore,
                leakPipSpawns
            ))
            if leakHoldUid and Spring.ValidUnitID(leakHoldUid) then
                Spring.DestroyUnit(leakHoldUid, false, false)
            end
            stage = "FAST_TO_W15"
            stageFrame = frame
        elseif frame > stageFrame + 600 then
            Spring.Echo("TDV_SKYFAIR_LEAK timeout=true")
            finish(frame, "leak_timeout")
        end
        return
    end

    -- Fast-clear waves 5..14 so we reach Wave 15 (Grand Whale + Manta + 8 Carousels)
    if stage == "FAST_TO_W15" then
        if curState == "PREP" and curWave < 15 then
            td.SendWaveNow()
            return
        end
        if curState == "WAVE_ACTIVE" and curWave < 15 then
            for uid in pairs(td.creeps or {}) do
                if Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) then
                    Spring.DestroyUnit(uid, false, false)
                end
            end
            return
        end
        if curState == "WAVE_ACTIVE" and curWave == 15 then
            whaleWaveStarted = true
            -- Clear all non-Grand-Whale Wave 15 creeps (Manta, Carousels, their Twinpods/Pips) until ONLY the Grand Whale remains
            local whaleUid = nil
            for uid, meta in pairs(td.creeps or {}) do
                if meta.defName == "zzz_skyfair_grandwhale" then
                    whaleUid = uid
                elseif Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) then
                    Spring.DestroyUnit(uid, false, false)
                end
            end
            local aliveTotal = tonumber(Spring.GetGameRulesParam("td_creeps_alive") or 0)
            if whaleUid and aliveTotal == 1 and frame >= stageFrame + 180 then
                whaleIsolated = true
                -- Kill the Grand Whale cleanly so it splits into 2 Clamps!
                Spring.DestroyUnit(whaleUid, false, false)
                stage = "WAIT_CLAMPS"
                stageFrame = frame
            end
        end
        return
    end

    if stage == "WAIT_CLAMPS" then
        if whaleClampsCreated >= 2 and frame >= stageFrame + 5 then
            -- Kill both Clamps cleanly so each splits into 2 Pips (4 Pips total)!
            local clampUids = {}
            for uid, meta in pairs(td.creeps or {}) do
                if meta.defName == "zzz_skyfair_clamp" and Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) then
                    clampUids[#clampUids + 1] = uid
                end
            end
            for i = 1, #clampUids do
                Spring.DestroyUnit(clampUids[i], false, false)
            end
            stage = "WAIT_PIPS"
            stageFrame = frame
        elseif frame > stageFrame + 120 then
            Spring.Echo(string.format("TDV_SKYFAIR_WHALE clamps=%d pips=%d timeout=clamps", whaleClampsCreated, whaleClampPipsCreated))
            finish(frame, "clamps_timeout")
        end
        return
    end

    if stage == "WAIT_PIPS" then
        if whaleClampPipsCreated >= 4 and frame >= stageFrame + 5 then
            -- Kill 3 of the 4 Pips, leaving the single final child Pip alive!
            local alivePips = {}
            for uid, meta in pairs(td.creeps or {}) do
                if meta.defName == "zzz_skyfair_pip" and Spring.ValidUnitID(uid) and not Spring.GetUnitIsDead(uid) then
                    alivePips[#alivePips + 1] = uid
                end
            end
            for i = 1, #alivePips - 1 do
                Spring.DestroyUnit(alivePips[i], false, false)
            end
            lastPipUid = alivePips[#alivePips]
            delayHoldFrames = 0
            delayStateStayedActive = true
            stage = "HOLD_FINAL_CHILD"
            stageFrame = frame
        elseif frame > stageFrame + 120 then
            Spring.Echo(string.format("TDV_SKYFAIR_WHALE clamps=%d pips=%d timeout=pips", whaleClampsCreated, whaleClampPipsCreated))
            finish(frame, "pips_timeout")
        end
        return
    end

    if stage == "HOLD_FINAL_CHILD" then
        delayHoldFrames = delayHoldFrames + 1
        if curState ~= "WAVE_ACTIVE" then
            delayStateStayedActive = false
        end
        if delayHoldFrames >= 45 then
            -- Now kill the final child Pip and confirm VICTORY triggers immediately!
            if lastPipUid and Spring.ValidUnitID(lastPipUid) then
                Spring.DestroyUnit(lastPipUid, false, false)
            end
            stage = "WAIT_VICTORY"
            stageFrame = frame
        end
        return
    end

    if stage == "WAIT_VICTORY" then
        if curState == "VICTORY" or frame >= stageFrame + 30 then
            Spring.Echo(string.format(
                "TDV_SKYFAIR_WHALE whaleKilled=%s clampsCreated=%d clampsKilled=%d clampPipsCreated=%d finalChildHeldActive=%s finalState=%s",
                tostring(whaleKilled), whaleClampsCreated, whaleClampsKilled, whaleClampPipsCreated,
                tostring(delayStateStayedActive), curState
            ))
            finish(frame, curState == "VICTORY" and "ok" or "no_victory")
        end
    end
end
`;
}

export async function runSkyfairSplitsScenario(env) {
  const id = 'td-skyfair-splits';
  const res = await runHeadlessTdMatch({
    scenarioId: id,
    label: 'Skyfair Lantern Evolution, Splitting Leaks & Grand Whale Final-Child Verification',
    observerFileName: 'zzz_verify_td_skyfair_splits.lua',
    observerLua: renderSkyfairSplitsObserverLua(),
    modOptions: {
      ...SKYFAIR_OPTIONS,
      td_prep_mode: 'manual',
      td_start_metal: '50000',
      td_lives: '20',
    },
    timeoutMs: 120000,
    env: { ...env, mapName: PIER_MAP.name },
  });

  const lines = res.infolog.split(/\r?\n/);
  const errors = scanInfologErrors(res.infolog);
  let lantern = null;
  let leak = null;
  let whale = null;
  for (const line of lines) {
    if (line.includes('TDV_SKYFAIR_LANTERN ')) lantern = parseKeyValueLine(line, 'TDV_SKYFAIR_LANTERN ');
    else if (line.includes('TDV_SKYFAIR_LEAK ')) leak = parseKeyValueLine(line, 'TDV_SKYFAIR_LEAK ');
    else if (line.includes('TDV_SKYFAIR_WHALE ')) whale = parseKeyValueLine(line, 'TDV_SKYFAIR_WHALE ');
  }

  const failures = [];
  if (res.timedOut) failures.push('Timed out');
  if (errors.length > 0) failures.push(`${errors.length} infolog error(s)`);
  verifyEvolution(lines, 'zzz_skyfair_lanternhouse', failures);
  if (!lantern || !(Number(lantern.refund) > 90) || lantern.refund !== lantern.expected) {
    failures.push(`Lantern check failed: ${JSON.stringify(lantern)}`);
  }
  if (
    !leak ||
    Number(leak.leaksDelta) !== 1 ||
    Number(leak.livesDelta) !== 2 ||
    Number(leak.metalDelta) !== 0 ||
    Number(leak.pipSpawns) !== 0
  ) {
    failures.push(`Splitting leak check failed: ${JSON.stringify(leak)}`);
  }
  if (
    !whale ||
    whale.whaleKilled !== 'true' ||
    Number(whale.clampsCreated) !== 2 ||
    Number(whale.clampsKilled) !== 2 ||
    Number(whale.clampPipsCreated) !== 4 ||
    whale.finalChildHeldActive !== 'true' ||
    whale.finalState !== 'VICTORY'
  ) {
    failures.push(`Grand Whale split / final-child check failed: ${JSON.stringify(whale)}`);
  }

  console.log('  Lantern:', lantern);
  console.log('  Leak:', leak);
  console.log('  Grand Whale:', whale);
  if (failures.length > 0) {
    console.error(`  FAIL [${id}]:`, failures, errors.slice(0, 6));
  } else {
    console.log(`  PASS [${id}] (${res.elapsedSec}s)`);
  }
  return { id, ok: failures.length === 0, elapsedSec: res.elapsedSec };
}

export async function runSkyfairNoAaScenario(env) {
  const noAaPlan = SKYFAIR_EXPANDED_PLAN
    .slice(0, 30)
    .filter(([name]) => name !== 'kitereel');
  const id = 'td-skyfair-no-aa';
  const res = await runHeadlessTdMatch({
    scenarioId: id,
    label: 'Skyfair Quick 15 No-AA Control (verifies neglecting air defense costs lives)',
    observerFileName: 'zzz_verify_td_skyfair_noaa.lua',
    observerLua: renderBalanceBotObserverLua(15, 120000, noAaPlan),
    modOptions: { ...SKYFAIR_OPTIONS, td_prep_mode: 'auto' },
    timeoutMs: 180000,
    env: { ...env, mapName: PIER_MAP.name },
  });
  const lines = res.infolog.split(/\r?\n/);
  const errors = scanInfologErrors(res.infolog);
  const waveLines = lines.filter((l) => l.includes('TDV_WAVE: '));
  const summaryLine = lines.find((l) => l.includes('TDV_BALANCE_SUMMARY '));
  const summary = summaryLine ? parseKeyValueLine(summaryLine, 'TDV_BALANCE_SUMMARY ') : null;
  const w7 = waveLines.map((l) => parseKeyValueLine(l, 'TDV_WAVE: ')).find((w) => w && Number(w.wave) === 7);
  const w8 = waveLines.map((l) => parseKeyValueLine(l, 'TDV_WAVE: ')).find((w) => w && Number(w.wave) === 8);

  console.log(waveLines.join('\n'));
  console.log(summaryLine ?? 'No summary', errors.slice(0, 6));

  const failures = [];
  if (res.timedOut) failures.push('Timed out');
  if (errors.length > 0) failures.push(`${errors.length} infolog error(s)`);
  if (!w7 || Number(w7.leaks) !== 0) failures.push(`Expected 0 leaks through wave 7, got ${JSON.stringify(w7)}`);
  if (!w8 || Number(w8.leaks) <= 0 || Number(w8.lives) >= 20) {
    failures.push(`Expected wave 8 air leak without AA, got ${JSON.stringify(w8)}`);
  }
  if (!summary || Number(summary.leaks) <= 0 || Number(summary.lives) >= 20) {
    failures.push(`Expected no-AA control to lose lives, got ${JSON.stringify(summary)}`);
  }
  if (failures.length > 0) console.error(`  FAIL [${id}]:`, failures);
  return { id, ok: failures.length === 0, elapsedSec: res.elapsedSec };
}

export async function runSkyfairLongScenario(env, presetId, maxWaves, maxFrames) {
  const id = presetId === 'standard_30' ? 'td-skyfair-standard30' : 'td-skyfair-endless';
  const res = await runHeadlessTdMatch({
    scenarioId: id,
    label: `Skyfair ${presetId} Stress Playtest on Whaletail Pier`,
    observerFileName: `zzz_verify_${id.replace(/-/g, '_')}.lua`,
    observerLua: renderBalanceBotObserverLua(maxWaves, maxFrames, SKYFAIR_EXPANDED_PLAN),
    modOptions: {
      ...SKYFAIR_OPTIONS,
      td_wave_preset: presetId,
      td_prep_mode: 'auto',
    },
    timeoutMs: 300000,
    env: { ...env, mapName: PIER_MAP.name },
  });
  const lines = res.infolog.split(/\r?\n/);
  const errors = scanInfologErrors(res.infolog);
  const stuck = lines.filter((l) => l.includes('TDV_STUCK'));
  const waveLines = lines.filter((l) => l.includes('TDV_WAVE: '));
  const summaryLine = lines.find((l) => l.includes('TDV_BALANCE_SUMMARY '));
  const summary = summaryLine ? parseKeyValueLine(summaryLine, 'TDV_BALANCE_SUMMARY ') : null;
  const dmgTotals = summarizeDamageLines(lines);

  console.log(waveLines.join('\n'));
  console.log(summaryLine ?? 'No summary', errors.slice(0, 6));
  for (const [name, s] of [...dmgTotals.entries()].sort()) {
    const dpm = s.invested > 0 ? (s.dmg / s.invested).toFixed(1) : '0.0';
    console.log(`    ${name.padEnd(26)} cnt=${String(s.count).padStart(2)} inv=${String(Math.round(s.invested)).padStart(6)}M dmg=${String(Math.round(s.dmg)).padStart(9)} kills=${String(s.kills).padStart(4)} dmg/M=${dpm}`);
  }

  const failures = [];
  if (res.timedOut) failures.push('Timed out');
  if (errors.length > 0) failures.push(`${errors.length} infolog error(s)`);
  if (stuck.length > 0) failures.push(`${stuck.length} stuck creep(s)`);
  if (!summary) {
    failures.push('Missing TDV_BALANCE_SUMMARY');
  } else if (presetId === 'endless') {
    if (Number(summary.maxWaveSurvived) < 15) {
      failures.push(`Expected Endless to survive >= 15 waves, got ${summary.maxWaveSurvived}`);
    }
    if (summary.state !== 'DEFEAT' || Number(summary.lives) !== 0) {
      failures.push(`Expected Endless to eventually reach DEFEAT, got state=${summary.state} lives=${summary.lives}`);
    }
  } else {
    if (Number(summary.maxWaveSurvived) < 15) {
      failures.push(`Expected Standard 30 to survive >= 15 waves, got ${summary.maxWaveSurvived}`);
    }
    if (summary.state !== 'VICTORY' && summary.state !== 'DEFEAT') {
      failures.push(`Expected Standard 30 to terminate cleanly in VICTORY or DEFEAT, got ${summary.state}`);
    }
  }
  if (failures.length > 0) console.error(`  FAIL [${id}]:`, failures);
  return { id, ok: failures.length === 0, elapsedSec: res.elapsedSec };
}
