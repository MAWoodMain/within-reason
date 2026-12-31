import fs from 'node:fs';
import path from 'node:path';
import { parseKeyValueLine, runHeadlessTdMatch, scanInfologErrors } from './match.mjs';
import {
  scriptsDir, PIER_MAP, SKYFAIR_OPTIONS, SKYFAIR_TOWERS, TD_BUILTIN_TOWERS,
} from './runtime.mjs';

// Run the same purchase and refund checks for Classic combat, Classic support
// and Skyfair support. A real hit tests the synced damage path independently
// of the multiplier the HUD receives.
export const evolutionObserverLua = `
local function checkEvolution(uid, target)
    local td = GG.TD
    local function param(key) return Spring.GetUnitRulesParam(uid, key) end
    local function metal() return Spring.GetTeamResources(td.playerTeam, "metal") end
    local function effect()
        if not target then return param("td_detector_radius") end
        local hp = Spring.GetUnitHealth(target)
        Spring.AddUnitDamage(target, 10, 0, uid)
        return hp - Spring.GetUnitHealth(target)
    end

    local id = param("td_tower_id")
    local before = metal()
    local cost = param("td_evolve_cost")
    local gated = not td.EvolveTower(uid) and metal() == before
    local initial = effect()
    for rank = param("td_rank") + 1, 10 do
        if not td.LevelUpTower(uid) then break end
    end
    local maxed = effect()
    local atMax = param("td_rank") == 10 and param("td_levelup_cost") == 0
    local spent = param("td_invested_metal")
    local balance = metal()
    local ok, name, paid, evolvedUid = td.EvolveTower(uid)
    uid = evolvedUid or uid
    local evolved = effect()
    local once = not td.EvolveTower(uid) and param("td_evolved") == 1 and param("td_evolve_cost") == 0
    local charged = paid == cost and cost > 0 and math.abs(balance - metal() - cost) < 0.1
        and param("td_invested_metal") == spent + cost
        and param("td_sell_refund") == math.floor((spent + cost) * 0.75 + 0.5)
    Spring.Echo(string.format(
        "TDV_EVOLUTION tower=%s gated=%s atMax=%s ok=%s once=%s charged=%s initial=%.2f maxed=%.2f evolved=%.2f",
        id, tostring(gated), tostring(atMax), tostring(ok), tostring(once), tostring(charged), initial, maxed, evolved
    ))
    return uid
end
`;

export function verifyEvolution(lines, tower, failures) {
  const line = lines.find(raw => raw.includes(`TDV_EVOLUTION tower=${tower} `));
  const result = line && parseKeyValueLine(line, 'TDV_EVOLUTION ');
  if (!result || ['gated', 'atMax', 'ok', 'once', 'charged'].some(key => result[key] !== 'true') ||
      !(Number(result.evolved) > Number(result.maxed) && Number(result.maxed) > Number(result.initial)) ||
      (tower === 'zzz_td_twr_llt' && Number(result.maxed) <= 20)) {
    failures.push(`Evolution check failed for ${tower}: ${line ?? 'missing'}`);
  } else {
    console.log(`  Evolve:  ${tower} ${result.initial} -> ${result.maxed} -> ${result.evolved}`);
  }
}

export async function runEvolutionScenario(env) {
  const id = 'td-evolutions';
  const towers = [...TD_BUILTIN_TOWERS.map(t => t.id), ...SKYFAIR_TOWERS];
  const result = await runHeadlessTdMatch({
    scenarioId: id,
    label: 'Classic and Skyfair evolution rigs, targeting and sales',
    observerFileName: 'zzz_verify_td_evolutions.lua',
    observerLua: fs.readFileSync(path.join(scriptsDir, 'verify-td-evolutions.lua'), 'utf8'),
    modOptions: {
      ...SKYFAIR_OPTIONS, td_enabled_towers: towers.join(','),
      td_start_metal: '500000', td_prep_mode: 'manual',
    },
    timeoutMs: 120000,
    env: { ...env, mapName: PIER_MAP.name },
  });
  const errors = scanInfologErrors(result.infolog);
  const checks = result.infolog.match(/TDV_MODEL .*/g) ?? [];
  const status = result.infolog.match(/TDV_EVOLUTIONS .*/)?.[0];
  for (const check of checks) console.log('  ' + check);
  console.log('  ' + (status ?? result.spawnError ?? 'Observer did not finish'));
  if (errors.length) console.error(errors.slice(0, 5));
  const ok = !result.timedOut && !errors.length && status === 'TDV_EVOLUTIONS PASS'
    && towers.every(id => checks.some(line => line.startsWith('TDV_MODEL ' + id + ' ')));
  return { id, ok, elapsedSec: result.elapsedSec };
}
