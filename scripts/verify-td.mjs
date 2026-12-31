#!/usr/bin/env node
/**
 * Isolated headless Recoil verification & balance playtest harness for Tower Defense mode.
 *
 * Runs real `spring-headless` matches strictly inside `.test-sandbox/td-verify/`
 * (leaving local BAR data directories 100% read-only) covering:
 *   1. `td-mechanics`: Frame-1 terrain sculpting, walls, build validation, combat/XP/force-level/evolve/sell,
 *      strict true-sight stealth isolation (LLT vs Juno/Sensor), EMP Strike, prep-mode toggle,
 *      leak & defeat transition, and zero Lua/engine errors in `infolog.txt`.
 *   2. `td-balance-endless`: Automated smart TD defense bot playing `endless` (`normal`, `auto` prep)
 *      to verify strong difficulty escalation, Wave 10+ survivability, and eventual defeat.
 *   3. `td-ui-audit`: Exhaustive audit of every stock BYAR `.sdp` widget against
 *      `gui_td_clean_mode.lua` plus stock audio gadget audit against `zzz_td_silence_bar_audio.lua`.
 *
 * Usage:
 *   npm run verify:td
 *   npm run verify:td -- td-mechanics
 *   npm run verify:td -- td-balance-endless --keep-sandbox
 *   npm run verify:td -- td-ui-audit
 */

import fs from 'node:fs';
import path from 'node:path';
import { resolveAssetCacheDir, detectNullAiVersion } from './verify/assets.mjs';
import {
  repoRoot, ModOptionsCatalogService, resolveDefaultBarDataDir, resolveEngineDir,
  PIER_MAP, TD_MAP_FILE_NAME, TD_MAP_NAME, TD_VERSUS_MAX_PLAYERS,
} from './verify/td/runtime.mjs';
import { parseScenarios } from './verify/td/scenarios.mjs';
import { runBalanceEndlessScenario } from './verify/td/balance.mjs';
import { runEvolutionScenario } from './verify/td/evolutions.mjs';
import { runMechanicsScenario } from './verify/td/mechanics.mjs';
import { runSkyfair, runSkyfairSplitsScenario, runSkyfairNoAaScenario, runSkyfairLongScenario } from './verify/td/skyfair.mjs';
import { runStrategy } from './verify/td/strategy.mjs';
import { runUiAuditScenario } from './verify/td/uiAudit.mjs';
import { runVersusScenario } from './verify/td/versus.mjs';

function findMapInstalled(barDataDir, assetCacheDir) {
  const dirs = [path.join(barDataDir, 'maps'), path.join(assetCacheDir, 'maps')].filter((d) =>
    fs.existsSync(d),
  );
  for (const dir of dirs) {
    try {
      for (const entry of fs.readdirSync(dir)) {
        if (entry.toLowerCase() === TD_MAP_FILE_NAME.toLowerCase()) {
          return TD_MAP_NAME;
        }
      }
    } catch {
      // ignore
    }
  }
  return null;
}

async function main() {
  const options = parseScenarios(process.argv.slice(2), TD_VERSUS_MAX_PLAYERS);
  if (!options) return;
  const { selected, versusIds, keepSandbox, requireEngine, maxWaves, maxFrames, trial } = options;

  const barDataDir = resolveDefaultBarDataDir();
  const assetCacheDir = resolveAssetCacheDir();
  const modCatalog = new ModOptionsCatalogService({ barDataDir, assetCacheDir });
  const { engineVersion, gameType } = modCatalog.resolveDefaultGameAndEngine();
  const engineDir = resolveEngineDir(barDataDir, engineVersion);
  const headlessBin = path.join(engineDir, 'spring-headless');

  if (!fs.existsSync(barDataDir) || !fs.existsSync(headlessBin) || !gameType || gameType === 'byar:test') {
    const msg =
      `Local BAR installation or spring-headless not found (barDataDir="${barDataDir}", headless="${headlessBin}", gameType="${gameType}"). ` +
      'Install BAR locally to run headless Tower Defense verification.';
    if (requireEngine) {
      console.error(`ERROR: ${msg}`);
      process.exit(1);
    }
    console.log(`SKIP: ${msg}`);
    process.exit(0);
  }

  const skyfairOnly = selected.every((id) => id === 'td-evolutions' || id.startsWith('td-skyfair') ||
    (id === 'td-strategy' && trial.strategy.startsWith('sky')));
  const mapName = skyfairOnly
    ? PIER_MAP.name
    : findMapInstalled(barDataDir, assetCacheDir);
  if (!mapName) {
    const msg = `Required TD map "${TD_MAP_NAME}" (${TD_MAP_FILE_NAME}) not found in local BAR maps/.`;
    if (requireEngine) {
      console.error(`ERROR: ${msg}`);
      process.exit(1);
    }
    console.log(`SKIP: ${msg}`);
    process.exit(0);
  }

  const sandboxBaseDir = path.join(repoRoot, '.test-sandbox', 'td-verify');
  fs.mkdirSync(sandboxBaseDir, { recursive: true });

  const env = {
    barDataDir,
    assetCacheDir,
    engineDir,
    headlessBin,
    gameType,
    mapName,
    sandboxBaseDir,
    keepSandbox,
    nullAiVersion: detectNullAiVersion(engineDir),
  };

  console.log(`Tower Defense Headless Verification (${selected.length} scenario(s))`);
  console.log(`  Engine: ${engineVersion} | GameType: ${gameType} | Map: ${mapName}`);

  const results = [];
  for (const id of selected) {
    if (id === 'td-strategy') {
      results.push(await runStrategy(env, trial));
    } else if (id === 'td-versus-load') {
      results.push(await runVersusScenario(env, TD_VERSUS_MAX_PLAYERS, true));
    } else if (versusIds.includes(id)) {
      results.push(await runVersusScenario(env, Number(id.split('-').at(-1))));
    } else if (id === 'td-evolutions') {
      results.push(await runEvolutionScenario(env));
    } else if (id === 'td-mechanics') {
      results.push(await runMechanicsScenario(env));
    } else if (id === 'td-balance-endless') {
      results.push(await runBalanceEndlessScenario(env, { maxWaves, maxFrames }));
    } else if (id === 'td-skyfair-mortar') {
      results.push(await runSkyfair(env, 'mortar'));
    } else if (id === 'td-skyfair-press') {
      results.push(await runSkyfair(env, 'press'));
    } else if (id === 'td-skyfair-splits') {
      results.push(await runSkyfairSplitsScenario(env));
    } else if (id === 'td-skyfair-no-aa') {
      results.push(await runSkyfairNoAaScenario(env));
    } else if (id === 'td-skyfair-standard30') {
      results.push(await runSkyfairLongScenario(env, 'standard_30', 30, 180000));
    } else if (id === 'td-skyfair-endless') {
      results.push(await runSkyfairLongScenario(env, 'endless', maxWaves, 220000));
    } else if (id === 'td-ui-audit') {
      results.push(runUiAuditScenario(env));
    }
  }

  const failed = results.filter((r) => !r.ok);
  console.log('\n=== TD Verification Summary ===');
  for (const r of results) {
    console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.id}${r.elapsedSec ? ` (${r.elapsedSec}s)` : ''}`);
  }
  if (failed.length > 0) {
    console.error(`\n${failed.length}/${results.length} scenario(s) failed.`);
    process.exit(1);
  }
  console.log(`\nAll ${results.length}/${results.length} Tower Defense verification scenario(s) passed!`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
