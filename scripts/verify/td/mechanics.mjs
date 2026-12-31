import { parseKeyValueLine, runHeadlessTdMatch, scanInfologErrors } from './match.mjs';
import { verifyEvolution } from './evolutions.mjs';
import { renderMechanicsObserverLua, renderTelemetryWidgetVerifierLua } from './mechanicsObserver.mjs';

export async function runMechanicsScenario(env) {
  const res = await runHeadlessTdMatch({
    scenarioId: 'td-mechanics',
    label: 'Headless Recoil Core TD Mechanics & Zero-Error Verification',
    observerFileName: 'zzz_verify_td_mechanics.lua',
    observerLua: renderMechanicsObserverLua(),
    extraZipEntries: [
      {
        path: 'luaui/widgets/gui_td_verify_telemetry.lua',
        data: Buffer.from(renderTelemetryWidgetVerifierLua(), 'utf8'),
      },
    ],
    verifyDirector: true,
    modOptions: {
      td_director: 'adaptive',
      td_layout: 'serpentine',
      td_difficulty: 'normal',
      td_wave_preset: 'standard_30',
      td_prep_mode: 'manual',
      td_start_metal: '10000',
      td_lives: '8',
      td_domains: 'standard,swarm,fast,armored,stealth,air,boss',
    },
    timeoutMs: 120_000,
    env,
  });

  const lines = res.infolog.split(/\r?\n/);
  const parsed = {
    arena: null,
    build: null,
    combat: null,
    stealth: null,
    emp: null,
    bossCob: null,
    aaVsTwin: null,
    prepSet: null,
    prepToggle: null,
    leakDefeat: null,
    wrWidget: null,
  };

  let liveUiAudit = null;
  const wrReportBytes = [];
  const wrReportJsons = [];
  const wrTelemetryBytes = [];
  const wrTelemetryJsons = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (line.includes('TDV_ARENA ')) parsed.arena = parseKeyValueLine(line, 'TDV_ARENA ');
    else if (line.includes('TDV_BUILD ')) parsed.build = parseKeyValueLine(line, 'TDV_BUILD ');
    else if (line.includes('TDV_COMBAT_XP ')) parsed.combat = parseKeyValueLine(line, 'TDV_COMBAT_XP ');
    else if (line.includes('TDV_STEALTH ')) parsed.stealth = parseKeyValueLine(line, 'TDV_STEALTH ');
    else if (line.includes('TDV_EMP ')) parsed.emp = parseKeyValueLine(line, 'TDV_EMP ');
    else if (line.includes('TDV_BOSS_COB ')) parsed.bossCob = parseKeyValueLine(line, 'TDV_BOSS_COB ');
    else if (line.includes('TDV_AA_VS_TWIN ')) parsed.aaVsTwin = parseKeyValueLine(line, 'TDV_AA_VS_TWIN ');
    else if (line.includes('TDV_PREP_SET ')) parsed.prepSet = parseKeyValueLine(line, 'TDV_PREP_SET ');
    else if (line.includes('TDV_PREP_TOGGLE ')) parsed.prepToggle = parseKeyValueLine(line, 'TDV_PREP_TOGGLE ');
    else if (line.includes('TDV_LEAK_DEFEAT ')) parsed.leakDefeat = parseKeyValueLine(line, 'TDV_LEAK_DEFEAT ');
    else if (line.includes('TDV_WR_WIDGET_CHECK ')) parsed.wrWidget = parseKeyValueLine(line, 'TDV_WR_WIDGET_CHECK ');
    else if (line.includes('TD_UI_AUDIT:')) liveUiAudit = line.slice(line.indexOf('TD_UI_AUDIT:'));
    else if (line.includes('TDV_WR_REPORT_BYTES=')) {
      const m = line.match(/TDV_WR_REPORT_BYTES=(\d+)/);
      if (m) wrReportBytes.push(Number(m[1]));
    } else if (line.includes('TDV_WR_REPORT_JSON:')) {
      wrReportJsons.push(line.slice(line.indexOf('TDV_WR_REPORT_JSON:') + 'TDV_WR_REPORT_JSON:'.length));
    } else if (line.includes('TDV_WR_TELEMETRY_BYTES=')) {
      const m = line.match(/TDV_WR_TELEMETRY_BYTES=(\d+)/);
      if (m) wrTelemetryBytes.push(Number(m[1]));
    } else if (line.includes('TDV_WR_TELEMETRY_JSON:')) {
      wrTelemetryJsons.push(line.slice(line.indexOf('TDV_WR_TELEMETRY_JSON:') + 'TDV_WR_TELEMETRY_JSON:'.length));
    }
  }

  const failures = [];
  if (!res.voteSeen) failures.push('No player feedback through the HUD');
  if (!res.directorSeen) failures.push('No paused director report from HUD');
  if (!res.infolog.includes('TDV_DIRECTOR_PAUSED')) failures.push('No synced director pause from autohost');
  if (res.spawnError) failures.push(`Failed to spawn spring-headless: ${res.spawnError.message}`);
  if (res.timedOut) failures.push('Timed out waiting for TDV_ALL_DONE');
  if (!res.infolog.includes('TDV_ALL_DONE')) failures.push('Did not reach TDV_ALL_DONE');
  const recapLine = res.infolog.split('\n').find(line => line.includes('TDV_RECAP '));
  try {
    const recap = JSON.parse(recapLine.split('TDV_RECAP ')[1]);
    if (!recap.leaks || !recap.leaders?.length || !(recap.seconds > 0) || !(recap.metal >= 0))
      failures.push('Missing final leaks, game time, bank or tower damage in recap');
  } catch {
    failures.push('Missing or invalid TD recap JSON');
  }

  const errorLines = scanInfologErrors(res.infolog);
  if (errorLines.length > 0) {
    failures.push(`Found ${errorLines.length} Lua/engine error line(s) in infolog.txt`);
  }

  // 1. Arena assertions
  if (!parsed.arena || parsed.arena.ok !== 'true') {
    failures.push('TDV_ARENA missing or failed');
  } else {
    const a = parsed.arena;
    if (Math.abs(Number(a.padDelta) - 24) > 0.05) failures.push(`Expected padDelta=24, got ${a.padDelta}`);
    if (Number(a.maxTrackErr) > 0.1) failures.push(`Track height not flat at baseH: maxTrackErr=${a.maxTrackErr}`);
    if (Number(a.maxPadErr) > 0.1) failures.push(`BUILD_PAD interior not flat at baseH+24: maxPadErr=${a.maxPadErr}`);
    if (!(Number(a.wallCount) > 0)) failures.push(`Expected wallCount > 0, got ${a.wallCount}`);
    if (a.wallInvuln !== 'true') failures.push('Arena walls were not invulnerable when damaged');
    if (Number(a.team0StartUnits) !== 0) failures.push(`Expected 0 starting units on team 0, got ${a.team0StartUnits}`);
    if (!(Number(a.mStor) >= 1_000_000)) failures.push(`Expected mStor >= 1000000, got ${a.mStor}`);
    if (!(Number(a.eCur) >= 1_000_000)) failures.push(`Expected eCur >= 1000000, got ${a.eCur}`);
    if (Number(a.missingDefs) !== 0) failures.push(`Missing TD UnitDefs: ${a.missingList}`);
  }

  // 2. Build validation assertions
  if (!parsed.build) {
    failures.push('TDV_BUILD missing');
  } else {
    const b = parsed.build;
    if (b.lltOk !== 'true') failures.push(`Build zzz_td_twr_llt failed: ${b.lltReason}`);
    if (b.anniOk !== 'true') failures.push(`Build zzz_td_twr_anni (4x4) failed: ${b.anniReason}`);
    if (b.doomOk !== 'true') failures.push(`Build zzz_td_twr_doom (4x4) failed: ${b.doomReason}`);
    if (b.flakOk !== 'true') failures.push(`Build zzz_td_twr_flak failed: ${b.flakReason}`);
    if (b.sensorOk !== 'true') failures.push(`Build zzz_td_twr_sensor failed: ${b.sensorReason}`);
    if (b.trackRejected !== 'true') failures.push(`Expected TRACK placement to be rejected, got reason=${b.trackReason}`);
    if (b.wallRejected !== 'true') failures.push(`Expected WALL placement to be rejected, got reason=${b.wallReason}`);
  }

  // 3. Combat, zero corpses, XP/force-level, evolution, sell refund
  verifyEvolution(lines, 'zzz_td_twr_llt', failures);
  verifyEvolution(lines, 'zzz_td_twr_sensor', failures);
  if (!parsed.combat) {
    failures.push('TDV_COMBAT_XP missing');
  } else {
    const c = parsed.combat;
    if (Number(c.kills) < 10) failures.push(`Expected Wave 1 kills >= 10, got ${c.kills}`);
    if (Number(c.leaks) !== 0) failures.push(`Expected 0 leaks on Wave 1, got ${c.leaks}`);
    if (Number(c.features) !== 0) failures.push(`Expected 0 corpses/features left in arena, got ${c.features}`);
    if (!(Number(c.maxCreepTravel) >= 120)) failures.push(`Creeps barely moved (maxCreepTravel=${c.maxCreepTravel})`);
    if (c.lvlOk !== 'true') failures.push('GG.TD.LevelUpTower failed');
    if (Number(c.rankAfter) !== Number(c.rankBefore) + 1) {
      failures.push(`Expected rank to advance from ${c.rankBefore} to ${Number(c.rankBefore) + 1}, got ${c.rankAfter}`);
    }
    if (!(Number(c.dmgMultAfter) > 1.0)) failures.push(`Expected td_dmg_mult > 1.0 after level-up, got ${c.dmgMultAfter}`);
    if (Math.abs(Number(c.metalDeducted) - Number(c.lvlCost)) > 1) {
      failures.push(`Level-up metal deduction mismatch: deducted=${c.metalDeducted}, cost=${c.lvlCost}`);
    }
    if (c.sellOk !== 'true') failures.push('GG.TD.SellTower failed');
    if (Number(c.sellRefund) !== Number(c.expectedRefund)) {
      failures.push(`Sell refund mismatch: got=${c.sellRefund}, expected=${c.expectedRefund}`);
    }
    if (Math.abs(Number(c.metalAdded) - Number(c.sellRefund)) > 1) {
      failures.push(`Sell metal added mismatch: added=${c.metalAdded}, refund=${c.sellRefund}`);
    }
    if (c.lltRemoved !== 'true') failures.push('Sold tower unit was not destroyed');
  }

  // 4. Strict true-sight stealth isolation
  if (!parsed.stealth) {
    failures.push('TDV_STEALTH missing');
  } else {
    const s = parsed.stealth;
    if (s.cloakedNearLlt !== 'true') {
      failures.push(`Stealth creep was accidentally decloaked by track-side LLT! (cloakedNearLlt=${s.cloakedNearLlt})`);
    }
    if (Number(s.revealedParamNearLlt) !== 0) {
      failures.push(`Expected td_stealth_revealed=0 near LLT, got ${s.revealedParamNearLlt}`);
    }
    if (s.junoOk !== 'true') failures.push('Juno Pulse cast failed');
    if (s.cloakedAfterJuno !== 'false') failures.push(`Juno Pulse failed to decloak Stealth creep (cloakedAfterJuno=${s.cloakedAfterJuno})`);
    if (!(Number(s.speedAfterJuno) > 0 && Number(s.speedAfterJuno) < Number(s.speedBeforeJuno) * 0.85)) {
      failures.push(`Juno Pulse failed to slow Stealth creep (before=${s.speedBeforeJuno}, after=${s.speedAfterJuno})`);
    }
    if (s.ghostCloakedBeforeSensor !== 'true') {
      failures.push(`Second Stealth creep (Ghost) not cloaked before Sensor Beacon (got ${s.ghostCloakedBeforeSensor})`);
    }
    if (s.ghostCloakedAfterSensor !== 'false') {
      failures.push(`Sensor Beacon failed to decloak Ghost within 650 elmos (got ${s.ghostCloakedAfterSensor})`);
    }
  }

  // 5. EMP Strike
  if (!parsed.emp) {
    failures.push('TDV_EMP missing');
  } else {
    const e = parsed.emp;
    if (e.ok !== 'true') failures.push('EMP Strike cast failed');
    if (Number(e.affected) < 3) failures.push(`Expected EMP to hit 3 creeps, hit ${e.affected}`);
    if (!(Number(e.paraDmg) >= Number(e.maxHp) && Number(e.maxHp) > 0)) {
      failures.push(`Expected EMP paralyzeDamage (${e.paraDmg}) >= maxHp (${e.maxHp}) to stun creep`);
    }
    if (!(Number(e.readyAfter) > Number(e.frame))) {
      failures.push(`Expected EMP cooldown updated (readyAfter=${e.readyAfter} > frame=${e.frame})`);
    }
  }

  // 5b. Boss COB script walk check (Juggernaut + Titan zero COBThread::ShowError / DETONATE_WEAPON)
  if (!parsed.bossCob) {
    failures.push('TDV_BOSS_COB missing');
  } else {
    const bc = parsed.bossCob;
    if (bc.juggOk !== 'true' || !(Number(bc.juggDist) >= 30)) {
      failures.push(`Juggernaut failed to walk cleanly: ${JSON.stringify(bc)}`);
    }
    if (bc.titanOk !== 'true' || !(Number(bc.titanDist) >= 30)) {
      failures.push(`Titan failed to walk cleanly: ${JSON.stringify(bc)}`);
    }
  }

  // 5c. AA vs Twin Guard damage against Flying Fortress (zzz_td_crp_dragon)
  if (!parsed.aaVsTwin) {
    failures.push('TDV_AA_VS_TWIN missing');
  } else {
    const aa = parsed.aaVsTwin;
    if (aa.dragonArmordef !== 'vtol') {
      failures.push(`Expected zzz_td_crp_dragon customParams.armordef=vtol, got ${aa.dragonArmordef}`);
    }
    if (!(Number(aa.twinHits) >= 1) || !(Number(aa.twinMaxHit) <= 25)) {
      failures.push(
        `Expected Twin Guard to deal tiny vtol damage (<= 25/hit) to Dragon, got hits=${aa.twinHits} maxHit=${aa.twinMaxHit}`,
      );
    }
    if (!(Number(aa.flakHits) >= 1) || !(Number(aa.flakMaxHit) >= 200)) {
      failures.push(
        `Expected Arbalest Flak to deal massive AA damage (>= 200/hit) to Dragon, got hits=${aa.flakHits} maxHit=${aa.flakMaxHit}`,
      );
    }
    if (!(Number(aa.cirHits) >= 1) || !(Number(aa.cirMaxHit) >= 200)) {
      failures.push(
        `Expected Chainsaw AA to deal massive AA damage (>= 200/hit) to Dragon, got hits=${aa.cirHits} maxHit=${aa.cirMaxHit}`,
      );
    }
  }

  // 6. Prep-mode toggle
  if (!parsed.prepSet || !parsed.prepToggle) {
    failures.push('TDV_PREP_TOGGLE missing');
  } else {
    if (parsed.prepSet.timedMode !== 'timed' || !(Number(parsed.prepSet.timedFrames) > 0)) {
      failures.push(`Timed prep mode switch failed: ${JSON.stringify(parsed.prepSet)}`);
    }
    if (parsed.prepToggle.manualHeld !== 'true') {
      failures.push('Manual prep mode failed to hold in PREP past normal timer');
    }
    if (parsed.prepToggle.sendOk !== 'true' || parsed.prepToggle.stateAfterSend !== 'WAVE_ACTIVE' || Number(parsed.prepToggle.waveAfterSend) !== 2) {
      failures.push(`SendWaveNow failed after manual hold: ${JSON.stringify(parsed.prepToggle)}`);
    }
  }

  // 7. Leak & Defeat
  if (!parsed.leakDefeat) {
    failures.push('TDV_LEAK_DEFEAT missing');
  } else {
    const ld = parsed.leakDefeat;
    if (ld.state !== 'DEFEAT') failures.push(`Expected td_state=DEFEAT after leak, got ${ld.state}`);
    if (Number(ld.lives) !== 0) failures.push(`Expected td_lives=0 on defeat, got ${ld.lives}`);
    if (Number(ld.leaks) < 8) failures.push(`Expected >= 8 leaks, got ${ld.leaks}`);
    if (Number(ld.creepsAlive) !== 0) failures.push(`Expected remaining creeps cleared on defeat, got ${ld.creepsAlive}`);
  }

  // 8. Live Recoil LuaUI clean mode audit check
  if (!liveUiAudit) {
    failures.push('Live TD_UI_AUDIT marker not emitted by gui_td_clean_mode.lua in infolog.txt');
  } else {
    const keptMatch = liveUiAudit.match(/kept=(\d+)/);
    const removedMatch = liveUiAudit.match(/removed=(\d+)/);
    const removedCount = removedMatch ? Number(removedMatch[1]) : 0;
    if (removedCount < 50) {
      failures.push(`Expected gui_td_clean_mode.lua to suppress >= 50 stray stock widgets live, got ${removedCount}`);
    }
    if (!liveUiAudit.includes('gui_rank_icons_gl4.lua') || !liveUiAudit.includes('gui_td_hud.lua')) {
      failures.push(`Live TD_UI_AUDIT missing gui_rank_icons_gl4.lua or gui_td_hud.lua: ${liveUiAudit}`);
    }
    if (!liveUiAudit.includes('gui_wr_bug_report.lua')) {
      failures.push(`Live TD_UI_AUDIT missing gui_wr_bug_report.lua (removed by gui_td_clean_mode.lua?): ${liveUiAudit}`);
    }
    console.log(`  LiveUI:  kept=${keptMatch?.[1] ?? '?'} removed=${removedCount} (gui_rank_icons_gl4 + gui_td_* + gui_wr_bug_report preserved)`);
  }

  // 9. Composed TD .sdz telemetry & bug report widget assertions
  const composedLower = new Set((res.composedZipPaths ?? []).map((p) => p.toLowerCase()));
  if (!composedLower.has('luaui/widgets/gui_wr_bug_report.lua')) {
    failures.push('Composed TD .sdz missing luaui/widgets/gui_wr_bug_report.lua');
  }
  if (!composedLower.has('luarules/gadgets/zzz_wr_telemetry.lua')) {
    failures.push('Composed TD .sdz missing luarules/gadgets/zzz_wr_telemetry.lua');
  }

  if (!parsed.wrWidget) {
    failures.push('TDV_WR_WIDGET_CHECK missing (gui_td_verify_telemetry.lua did not run)');
  } else {
    const w = parsed.wrWidget;
    if (w.survived !== 'true') failures.push('gui_wr_bug_report.lua did not survive in widgetHandler.widgets');
    if (w.hasWg !== 'true') failures.push('WG.WR_BugReport was not exposed');
    if (w.hasTestErr !== 'true') failures.push('AddConsoleLine did not capture "Error: COBThread test failure"');
    if (w.selfTestOk !== 'true') failures.push(`WG.WR_BugReport.triggerSelfTest failed (payloadBytes=${w.payloadBytes})`);
    if (Number(w.payloadBytes) <= 0 || Number(w.payloadBytes) > 4096) {
      failures.push(`Expected WR_REPORT payloadBytes in 1..4096, got ${w.payloadBytes}`);
    }
  }

  if (wrReportJsons.length === 0) {
    failures.push('No WR_REPORT: LuaMsg received by gadget:RecvLuaMsg');
  } else {
    if (!Number.isFinite(wrReportBytes[0]) || wrReportBytes[0] <= 0 || wrReportBytes[0] > 4096) {
      failures.push(`Expected WR_REPORT wire payload in 1..4096 bytes, got ${wrReportBytes[0]}`);
    }
    try {
      const reportObj = JSON.parse(wrReportJsons[0]);
      const errs = reportObj?.context?.recentErrors;
      if (!Array.isArray(errs) || !errs.includes('Error: COBThread test failure')) {
        failures.push(`WR_REPORT context.recentErrors missing simulated error: ${JSON.stringify(errs)}`);
      }
    } catch (err) {
      failures.push(`Failed to parse WR_REPORT JSON: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (wrTelemetryJsons.length === 0) {
    failures.push('No WR_TELEMETRY: LuaMsg received by gadget:RecvLuaMsg');
  } else {
    let parsedTelCount = 0;
    for (const rawTel of wrTelemetryJsons) {
      try {
        const tel = JSON.parse(rawTel);
        parsedTelCount += 1;
        if (tel.gameMode !== 'td') {
          failures.push(`Expected WR_TELEMETRY gameMode="td", got ${JSON.stringify(tel.gameMode)}`);
        }
        if (!Array.isArray(tel.waves) || tel.waves.length < 1) {
          failures.push(`Expected WR_TELEMETRY waves array length >= 1, got ${JSON.stringify(tel.waves)}`);
        }
        if (!tel.towers || typeof tel.towers !== 'object') {
          failures.push(`Expected WR_TELEMETRY towers object, got ${JSON.stringify(tel.towers)}`);
        }
        if (!tel.abilities || typeof tel.abilities !== 'object') {
          failures.push(`Expected WR_TELEMETRY abilities object, got ${JSON.stringify(tel.abilities)}`);
        }
      } catch (err) {
        failures.push(`Failed to parse WR_TELEMETRY JSON: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    console.log(
      `  Telem:   WR_REPORT=${wrReportBytes[0] ?? '?'}B (recentErrors captured) | WR_TELEMETRY=${parsedTelCount} payload(s) (latest ${wrTelemetryBytes[wrTelemetryBytes.length - 1] ?? '?'}B)`,
    );
  }

  // Print concise telemetry summary
  if (parsed.arena) {
    console.log(
      `  Arena:   padDelta=${parsed.arena.padDelta} maxTrackErr=${parsed.arena.maxTrackErr} maxPadErr=${parsed.arena.maxPadErr} walls=${parsed.arena.wallCount} (invuln=${parsed.arena.wallInvuln}) startUnits=${parsed.arena.team0StartUnits} missingDefs=${parsed.arena.missingDefs}`,
    );
  }
  if (parsed.build) {
    console.log(
      `  Build:   LLT=${parsed.build.lltOk} Anni4x4=${parsed.build.anniOk} Doom4x4=${parsed.build.doomOk} Flak=${parsed.build.flakOk} Sensor=${parsed.build.sensorOk} | Reject TRACK=${parsed.build.trackRejected} WALL=${parsed.build.wallRejected}`,
    );
  }
  if (parsed.combat) {
    console.log(
      `  Combat:  kills=${parsed.combat.kills} leaks=${parsed.combat.leaks} corpses=${parsed.combat.features} travel=${parsed.combat.maxCreepTravel} | rank ${parsed.combat.rankBefore}->${parsed.combat.rankAfter} (x${parsed.combat.dmgMultAfter}) | sell +${parsed.combat.sellRefund}M`,
    );
  }
  if (parsed.stealth) {
    console.log(
      `  Stealth: cloakedNearLLT=${parsed.stealth.cloakedNearLlt} | Juno decloaked=${parsed.stealth.cloakedAfterJuno === 'false'} speed ${parsed.stealth.speedBeforeJuno}->${parsed.stealth.speedAfterJuno} | Sensor decloaked=${parsed.stealth.ghostCloakedAfterSensor === 'false'}`,
    );
  }
  if (parsed.emp) {
    console.log(
      `  EMP:     affected=${parsed.emp.affected} paraDmg=${parsed.emp.paraDmg}/${parsed.emp.maxHp} readyFrame=${parsed.emp.readyAfter}`,
    );
  }
  if (parsed.bossCob) {
    console.log(
      `  BossCOB: juggDist=${parsed.bossCob.juggDist} titanDist=${parsed.bossCob.titanDist} (zero COBThread/DETONATE_WEAPON errors)`,
    );
  }
  if (parsed.aaVsTwin) {
    console.log(
      `  AA/Twin: dragon.armordef=${parsed.aaVsTwin.dragonArmordef} | Twin=${parsed.aaVsTwin.twinMaxHit}/hit (${parsed.aaVsTwin.twinHits} hits) | Flak=${parsed.aaVsTwin.flakMaxHit}/hit (${parsed.aaVsTwin.flakHits} hits) | Chainsaw=${parsed.aaVsTwin.cirMaxHit}/hit (${parsed.aaVsTwin.cirHits} hits)`,
    );
  }
  if (parsed.prepToggle) {
    console.log(
      `  Prep:    manualHeld=${parsed.prepToggle.manualHeld} sendNow->wave ${parsed.prepToggle.waveAfterSend} (${parsed.prepToggle.stateAfterSend})`,
    );
  }
  if (parsed.leakDefeat) {
    console.log(
      `  Leak:    state=${parsed.leakDefeat.state} lives=${parsed.leakDefeat.lives} leaks=${parsed.leakDefeat.leaks} @frame ${parsed.leakDefeat.frame}`,
    );
  }

  if (failures.length > 0) {
    console.error(`  FAIL [td-mechanics] (${res.elapsedSec}s):`);
    for (const f of failures) console.error(`    - ${f}`);
    for (const e of errorLines.slice(0, 12)) console.error(`    [infolog] ${e}`);
    return { id: 'td-mechanics', ok: false, elapsedSec: res.elapsedSec, failures, errorLines, parsed };
  }

  console.log(`  PASS [td-mechanics] (${res.elapsedSec}s)`);
  return { id: 'td-mechanics', ok: true, elapsedSec: res.elapsedSec, failures: [], errorLines: [], parsed };
}
