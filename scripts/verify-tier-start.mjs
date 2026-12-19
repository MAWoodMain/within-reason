#!/usr/bin/env node
/**
 * Isolated headless Recoil + BARb verification harness for Tier Start.
 *
 * Runs real `spring-headless` matches strictly inside `.test-sandbox/tier-start-verify/`
 * (leaving local BAR data directories 100% read-only) using `MutatorService.buildStandardMutatorForGameType`
 * plus an ephemeral observer Lua gadget to inspect spawned buildings, metal/energy income,
 * energy-stall safety, BARb factory production, and zero Lua errors in `infolog.txt`.
 *
 * Usage:
 *   npm run verify:tier-start
 *   npm run verify:tier-start -- t2 t3_custom t4
 *   npm run verify:tier-start -- --keep-sandbox --frames 1800
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const serverDistRoot = path.join(repoRoot, 'server', 'dist', 'src');
const sharedDistTypes = path.join(repoRoot, 'shared', 'dist', 'types.js');

if (!fs.existsSync(path.join(serverDistRoot, 'mutators', 'mutatorService.js'))) {
  console.error(
    'Server build output not found. Run `npm run build` (or `tsc -b shared server`) first.',
  );
  process.exit(1);
}

const { MutatorService, TIER_START_FEATURE_ID } = await import(
  pathToFileURL(path.join(serverDistRoot, 'mutators', 'mutatorService.js')).href
);
const { buildDeterministicZip } = await import(
  pathToFileURL(path.join(serverDistRoot, 'mutators', 'zipBuilder.js')).href
);
const { ModOptionsCatalogService } = await import(
  pathToFileURL(path.join(serverDistRoot, 'catalog', 'modOptionsParser.js')).href
);
const {
  resolveDefaultBarDataDir,
  resolveEngineDir,
} = await import(
  pathToFileURL(path.join(serverDistRoot, 'orchestrator', 'matchRunner.js')).href
);
const {
  TIER_START_CUSTOM_T3_UNITS,
  TIER_START_RECOMMENDED_T4_UNITS,
} = await import(pathToFileURL(sharedDistTypes).href);

function resolveAssetCacheDir() {
  return (
    process.env.WITHIN_REASON_CACHE_DIR?.trim() ||
    process.env.BAR_RESUME_CACHE_DIR?.trim() ||
    path.join(os.homedir(), '.within-reason', 'data')
  );
}

function listCachedMapFiles(barDataDir, assetCacheDir) {
  const mapDirs = [
    path.join(barDataDir, 'maps'),
    path.join(assetCacheDir, 'maps'),
  ].filter((d) => fs.existsSync(d));

  const files = [];
  for (const dir of mapDirs) {
    try {
      for (const entry of fs.readdirSync(dir)) {
        if (/\.(sd7|sdz)$/i.test(entry)) {
          files.push(entry);
        }
      }
    } catch {
      // ignore unreadable dir
    }
  }
  return files;
}

function findPreferredMap(files, candidates) {
  for (const cand of candidates) {
    if (files.some((f) => cand.fileHint.test(f))) {
      return cand.springName;
    }
  }
  return null;
}

function findInstalledLandMap(barDataDir, assetCacheDir) {
  const files = listCachedMapFiles(barDataDir, assetCacheDir);
  const preferred = findPreferredMap(files, [
    { fileHint: /^all_that_glitters_v2\.2\.3\.sd[7z]$/i, springName: 'All That Glitters v2.2.3' },
    { fileHint: /^all_that_glitters_v2\.2\.sd[7z]$/i, springName: 'All That Glitters v2.2' },
    { fileHint: /^comet_catcher_remake_1\.8\.sd[7z]$/i, springName: 'Comet Catcher Remake 1.8' },
    { fileHint: /^red_comet_remake_1\.8\.sd[7z]$/i, springName: 'Red Comet Remake 1.8' },
    { fileHint: /^delta_siege_dry_v5\.7\.1\.sd[7z]$/i, springName: 'Delta Siege Dry v5.7.1' },
    { fileHint: /^rifted_v2\.sd[7z]$/i, springName: 'Rifted_V2' },
  ]);
  if (preferred) return preferred;
  if (files.length > 0) {
    const first = files.sort()[0];
    return first.replace(/\.(sd7|sdz)$/i, '').replace(/_/g, ' ');
  }
  return null;
}

function findInstalledCoastalMap(barDataDir, assetCacheDir) {
  const files = listCachedMapFiles(barDataDir, assetCacheDir);
  return findPreferredMap(files, [
    { fileHint: /^supreme_isthmus_v2\.1\.sd[7z]$/i, springName: 'Supreme Isthmus v2.1' },
    { fileHint: /^supreme_isthmus_v1\.7\.sd[7z]$/i, springName: 'Supreme Isthmus v1.7' },
    { fileHint: /^supreme_crossing_2\.2\.1\.sd[7z]$/i, springName: 'Supreme Crossing 2.2.1' },
    { fileHint: /^shore_to_shore_v3\.sd[7z]$/i, springName: 'Shore to Shore v3' },
  ]);
}

/**
 * Recursively mirror a directory tree using real directories and file-only symlinks.
 * This guarantees BARb (or Spring) creating log/ or cache/ subdirectories inside
 * `<runDir>/AI/Skirmish/BARb/stable/` NEVER follows a symlink into the local BAR install.
 */
function linkReadOnlyTree(srcDir, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      linkReadOnlyTree(srcPath, dstPath);
    } else if (!fs.existsSync(dstPath)) {
      fs.symlinkSync(srcPath, dstPath, 'file');
    }
  }
}

function linkReadOnlyDataDir(barDataDir, assetCacheDir, runDir, dirName) {
  const src = path.join(barDataDir, dirName);
  const cacheSrc = path.join(assetCacheDir, dirName);
  const dst = path.join(runDir, dirName);

  const hasSrc = fs.existsSync(src);
  const hasDistinctCache =
    path.resolve(cacheSrc) !== path.resolve(src) && fs.existsSync(cacheSrc);

  if (!hasSrc && !hasDistinctCache) {
    return;
  }

  if (hasSrc && !hasDistinctCache) {
    fs.symlinkSync(src, dst, 'dir');
    return;
  }

  fs.mkdirSync(dst, { recursive: true });
  if (hasSrc) {
    for (const entry of fs.readdirSync(src)) {
      fs.symlinkSync(path.join(src, entry), path.join(dst, entry));
    }
  }
  if (hasDistinctCache) {
    for (const entry of fs.readdirSync(cacheSrc)) {
      const target = path.join(dst, entry);
      if (!fs.existsSync(target)) {
        fs.symlinkSync(path.join(cacheSrc, entry), target);
      }
    }
  }
}

function renderObserverGadgetLua(targetFrame, { auditConfigUnitDefs = false } = {}) {
  const auditFlag = auditConfigUnitDefs ? 'true' : 'false';
  return `local gadget = gadget

function gadget:GetInfo()
    return {
        name = "Within Reason Tier Start Verifier",
        desc = "Ephemeral headless verifier for Tier Start bases, economy, and BARb activity",
        author = "Within Reason",
        date = "2026.12.19",
        license = "GNU GPL, v2 or later",
        layer = 100,
        enabled = true,
    }
end

if not gadgetHandler:IsSyncedCode() then
    local speedSet = false
    function gadget:GameFrame(frame)
        if not speedSet and frame >= 1 then
            speedSet = true
            if Spring.SendCommands then
                Spring.SendCommands("setminspeed 20", "setmaxspeed 20")
            end
        end
    end
    return
end

local TARGET_FRAME = ${targetFrame}
local AUDIT_CONFIG_UNITDEFS = ${auditFlag}
local CHECKPOINT_FRAMES = { [90] = true, [300] = true, [900] = true, [TARGET_FRAME] = true }

local initialSnapshotDone = false
local mexCheckDone = false
local done = false
local initialUnitIds = {}
local initialMexByTeam = {}
local barbStats = {}

local function getTeamStats(teamID)
    local s = barbStats[teamID]
    if not s then
        s = {
            created = 0,
            finished = 0,
            factoryCreated = 0,
            factoryFinished = 0,
            samples = {},
            sampleSet = {},
        }
        barbStats[teamID] = s
    end
    return s
end

local function isFactoryUnit(unitID)
    if not unitID then
        return false
    end
    local udid = Spring.GetUnitDefID(unitID)
    local ud = udid and UnitDefs[udid]
    return ud and ud.isFactory == true
end

local function recordSample(s, name)
    if name and not s.sampleSet[name] and #s.samples < 8 then
        s.sampleSet[name] = true
        s.samples[#s.samples + 1] = name
    end
end

function gadget:UnitCreated(unitID, unitDefID, unitTeam, builderID)
    local frame = Spring.GetGameFrame()
    if frame <= 5 or initialUnitIds[unitID] then
        return
    end
    local gaia = Spring.GetGaiaTeamID and Spring.GetGaiaTeamID() or -1
    if unitTeam == gaia then
        return
    end
    local ud = UnitDefs[unitDefID]
    local name = ud and ud.name or tostring(unitDefID)
    local s = getTeamStats(unitTeam)
    s.created = s.created + 1
    if isFactoryUnit(builderID) then
        s.factoryCreated = s.factoryCreated + 1
        recordSample(s, "fac:" .. name)
    else
        recordSample(s, name)
    end
end

function gadget:UnitFinished(unitID, unitDefID, unitTeam)
    local frame = Spring.GetGameFrame()
    if frame <= 5 or initialUnitIds[unitID] then
        return
    end
    local gaia = Spring.GetGaiaTeamID and Spring.GetGaiaTeamID() or -1
    if unitTeam == gaia then
        return
    end
    local ud = UnitDefs[unitDefID]
    local name = ud and ud.name or tostring(unitDefID)
    local s = getTeamStats(unitTeam)
    s.finished = s.finished + 1
    -- Mobile units (canMove and not building) finished after frame 5 came from factories (or constructors)
    if ud and ud.canMove and not ud.isBuilding then
        s.factoryFinished = s.factoryFinished + 1
        recordSample(s, "done:" .. name)
    else
        recordSample(s, "built:" .. name)
    end
end

local function emitResourceSnapshot(frame)
    local gaia = Spring.GetGaiaTeamID and Spring.GetGaiaTeamID() or -1
    local teams = Spring.GetTeamList() or {}
    for i = 1, #teams do
        local tid = teams[i]
        if tid ~= gaia then
            local mCur, mStor, mPull, mInc, mExp = Spring.GetTeamResources(tid, "metal")
            local eCur, eStor, ePull, eInc, eExp = Spring.GetTeamResources(tid, "energy")
            local s = getTeamStats(tid)
            local units = Spring.GetTeamUnits(tid) or {}
            Spring.Echo(string.format(
                "TSV_ECO frame=%d team=%d units=%d mCur=%.1f mStor=%.1f mPull=%.2f mInc=%.2f mExp=%.2f eCur=%.1f eStor=%.1f ePull=%.2f eInc=%.2f eExp=%.2f",
                frame,
                tid,
                #units,
                mCur or 0, mStor or 0, mPull or 0, mInc or 0, mExp or 0,
                eCur or 0, eStor or 0, ePull or 0, eInc or 0, eExp or 0
            ))
            Spring.Echo(string.format(
                "TSV_BARB frame=%d team=%d created=%d finished=%d factoryCreated=%d factoryFinished=%d samples=%s",
                frame,
                tid,
                s.created,
                s.finished,
                s.factoryCreated,
                s.factoryFinished,
                table.concat(s.samples, ",")
            ))
        end
    end
end

local function auditTierStartConfigUnitDefs()
    if not AUDIT_CONFIG_UNITDEFS then
        return
    end
    local ok, cfg = pcall(VFS.Include, "luarules/configs/zzz_tier_start_config.lua")
    if not ok or type(cfg) ~= "table" then
        Spring.Echo("TSV_CONFIG_AUDIT checked=0 missingCount=1 missing=config_load_error")
        return
    end
    local missing = {}
    local seen = {}
    local function checkName(name)
        if type(name) ~= "string" or name == "" then
            return
        end
        if string.sub(name, 1, 4) == "zzz_" then
            return -- optional custom units checked separately
        end
        if seen[name] then
            return
        end
        seen[name] = true
        if not UnitDefNames[name] then
            missing[#missing + 1] = name
        end
    end
    local function walk(tbl)
        if type(tbl) ~= "table" then
            return
        end
        for k, v in pairs(tbl) do
            if type(v) == "string" then
                if k == "arm" or k == "cor" or k == "leg" or type(k) == "number" then
                    checkName(v)
                end
            elseif type(v) == "table" then
                walk(v)
            end
        end
    end
    walk(cfg.FACTORIES)
    walk(cfg.CONSTRUCTORS)
    for _, bp in pairs(cfg.ECONOMY or {}) do
        for _, roleKey in ipairs({ "mex", "power", "converter", "nano", "storage", "metalStorage", "energyStorage" }) do
            local list = bp[roleKey]
            if type(list) == "table" then
                for i = 1, #list do
                    walk(list[i].units)
                end
            end
        end
    end
    table.sort(missing)
    Spring.Echo(string.format(
        "TSV_CONFIG_AUDIT checked=%d missingCount=%d missing=%s",
        (function() local c = 0; for _ in pairs(seen) do c = c + 1 end; return c end)(),
        #missing,
        table.concat(missing, ",")
    ))
end

local function emitInitialSnapshot()
    auditTierStartConfigUnitDefs()
    local finder = GG and GG.resource_spot_finder
    local hasFinder = type(finder) == "table"
    local finderListCount = (hasFinder and type(finder.metalSpotsList) == "table") and #finder.metalSpotsList or -1
    local finderSpotsCount = (hasFinder and type(finder.metalSpots) == "table") and #finder.metalSpots or -1
    local ggSpotsCount = (GG and type(GG.metalSpots) == "table") and #GG.metalSpots or -1
    local isMetalMap = hasFinder and (finder.isMetalMap == true) or false
    Spring.Echo(string.format(
        "TSV_METAL_INFO hasFinder=%s isMetalMap=%s finderList=%d finderSpots=%d ggSpots=%d",
        tostring(hasFinder),
        tostring(isMetalMap),
        finderListCount,
        finderSpotsCount,
        ggSpotsCount
    ))

    local gaia = Spring.GetGaiaTeamID and Spring.GetGaiaTeamID() or -1
    local teams = Spring.GetTeamList() or {}
    for i = 1, #teams do
        local tid = teams[i]
        if tid ~= gaia then
            local units = Spring.GetTeamUnits(tid) or {}
            local counts = {}
            local names = {}
            local heightEntries = {}
            initialMexByTeam[tid] = {}
            for ui = 1, #units do
                local uid = units[ui]
                initialUnitIds[uid] = true
                local udid = Spring.GetUnitDefID(uid)
                local ud = udid and UnitDefs[udid]
                local name = ud and ud.name or ("def_" .. tostring(udid))
                if not counts[name] then
                    counts[name] = 0
                    names[#names + 1] = name
                end
                counts[name] = counts[name] + 1
                if ud and ((ud.extractsMetal and ud.extractsMetal > 0) or (ud.customParams and ud.customParams.metal_extractor)) then
                    local list = initialMexByTeam[tid]
                    list[#list + 1] = { uid = uid, name = name }
                end
                local x, y, z = Spring.GetUnitPosition(uid)
                local gy = (x and z) and Spring.GetGroundHeight(x, z) or 0
                local metalMake = 0
                if Spring.GetUnitResources then
                    local mm = Spring.GetUnitResources(uid)
                    metalMake = mm or 0
                end
                heightEntries[#heightEntries + 1] = string.format("%s:%.1f:%.2f", name, gy, metalMake)
            end
            table.sort(names)
            local pairsStr = {}
            for ni = 1, #names do
                local n = names[ni]
                pairsStr[#pairsStr + 1] = n .. ":" .. tostring(counts[n])
            end
            Spring.Echo(string.format(
                "TSV_INITIAL_UNITS team=%d total=%d counts=%s",
                tid,
                #units,
                table.concat(pairsStr, ",")
            ))
            Spring.Echo(string.format(
                "TSV_UNIT_META team=%d entries=%s",
                tid,
                table.concat(heightEntries, ",")
            ))
        end
    end
end

local function emitMexExtractionCheck(frame)
    local gaia = Spring.GetGaiaTeamID and Spring.GetGaiaTeamID() or -1
    local teams = Spring.GetTeamList() or {}
    for i = 1, #teams do
        local tid = teams[i]
        if tid ~= gaia then
            local mexes = initialMexByTeam[tid] or {}
            local active = 0
            local totalMake = 0
            local details = {}
            for mi = 1, #mexes do
                local m = mexes[mi]
                local mm = 0
                if Spring.ValidUnitID(m.uid) then
                    if Spring.GetUnitResources then
                        local rmm = Spring.GetUnitResources(m.uid)
                        mm = rmm or 0
                    end
                    if mm <= 0 and Spring.GetUnitMetalExtraction then
                        local ext = Spring.GetUnitMetalExtraction(m.uid)
                        if ext and ext > 0 then
                            mm = ext
                        end
                    end
                end
                if mm > 0 then
                    active = active + 1
                    totalMake = totalMake + mm
                end
                details[#details + 1] = string.format("%s:%.2f", m.name, mm)
            end
            Spring.Echo(string.format(
                "TSV_MEX_EXTRACT frame=%d team=%d active=%d total=%d totalMetalMake=%.2f details=%s",
                frame,
                tid,
                active,
                #mexes,
                totalMake,
                table.concat(details, ",")
            ))
        end
    end
end

function gadget:GameFrame(frame)
    if frame == 5 and not initialSnapshotDone then
        initialSnapshotDone = true
        emitInitialSnapshot()
    end

    if frame == 90 and not mexCheckDone then
        mexCheckDone = true
        emitMexExtractionCheck(frame)
    end

    if CHECKPOINT_FRAMES[frame] then
        emitResourceSnapshot(frame)
    end

    if frame >= TARGET_FRAME and not done then
        done = true
        Spring.Echo("TSV_ALL_DONE frame=" .. tostring(frame))
        if Spring.Quit then
            Spring.Quit()
        end
    end
end
`;
}

function parseKeyValueLine(line, prefix) {
  const idx = line.indexOf(prefix);
  if (idx === -1) return null;
  const rest = line.slice(idx + prefix.length).trim();
  const out = {};
  for (const token of rest.split(/\s+/)) {
    const eq = token.indexOf('=');
    if (eq === -1) continue;
    const key = token.slice(0, eq);
    const val = token.slice(eq + 1);
    out[key] = val;
  }
  return out;
}

function parseCountsMap(countsStr) {
  const map = {};
  if (!countsStr) return map;
  for (const item of countsStr.split(',')) {
    if (!item) continue;
    const colon = item.indexOf(':');
    if (colon === -1) continue;
    const name = item.slice(0, colon);
    const count = Number(item.slice(colon + 1));
    if (name && Number.isFinite(count)) {
      map[name] = count;
    }
  }
  return map;
}

function parseUnitMetaEntries(entriesStr) {
  const list = [];
  if (!entriesStr) return list;
  for (const item of entriesStr.split(',')) {
    if (!item) continue;
    const parts = item.split(':');
    if (parts.length >= 2) {
      list.push({
        name: parts[0],
        groundY: Number(parts[1]),
        metalMake: parts.length >= 3 ? Number(parts[2]) : 0,
      });
    }
  }
  return list;
}

function sumMatching(counts, names) {
  let total = 0;
  for (const n of names) {
    total += counts[n] ?? 0;
  }
  return total;
}

function buildScenarios(landMap, coastalMap) {
  const isCoastal = Boolean(coastalMap);
  return [
    {
      id: 't2',
      label: 'T2 Land 1.0x (BARb bots vs BARb vehicles)',
      mapName: landMap,
      tier: 't2',
      ecoScale: 1.0,
      teamBranches: '0:bots,1:vehicles',
      unitIds: [],
      sides: ['Armada', 'Cortex'],
      assertScenario(data, failures) {
        for (const [tid, expected] of [
          [0, { t1: 'armlab', t2: 'armalab', con: 'armack', mex: 'armmoho', pow: 'armfus', conv: 'armmmkr', nano: 'armnanotc', mStor: 'armmstor', eStor: 'armestor' }],
          [1, { t1: 'corvp', t2: 'coravp', con: 'coracv', mex: 'cormoho', pow: 'corfus', conv: 'cormmkr', nano: 'cornanotc', mStor: 'cormstor', eStor: 'corestor' }],
        ]) {
          const c = data.initialCounts[tid] ?? {};
          const sum = data.tierSummary[tid];
          if (!sum) failures.push(`Team ${tid}: missing [zzz_tier_start] summary log`);
          if ((c[expected.t1] ?? 0) < 1) failures.push(`Team ${tid}: missing T1 factory ${expected.t1}`);
          if ((c[expected.t2] ?? 0) < 1) failures.push(`Team ${tid}: missing T2 factory ${expected.t2}`);
          if ((c[expected.con] ?? 0) < 1) failures.push(`Team ${tid}: missing T2 constructor ${expected.con}`);
          if ((c[expected.mex] ?? 0) < 1) failures.push(`Team ${tid}: missing T2 mex ${expected.mex}`);
          if ((c[expected.pow] ?? 0) < 1) failures.push(`Team ${tid}: missing T2 fusion ${expected.pow}`);
          if ((c[expected.conv] ?? 0) < 1) failures.push(`Team ${tid}: missing T2 converter ${expected.conv}`);
          if ((c[expected.nano] ?? 0) < 1) failures.push(`Team ${tid}: missing nano ${expected.nano}`);
          if ((c[expected.mStor] ?? 0) < 1 || (c[expected.eStor] ?? 0) < 1) {
            failures.push(`Team ${tid}: missing M/E storage (${expected.mStor}/${expected.eStor})`);
          }
          assertEcoAndBarb(tid, data, failures, { requireBarb: true });
        }
      },
    },
    {
      id: 't2_2x',
      label: 'T2 Air/Bots 2.0x (ecoScale=2.0 scaling + no E-stall)',
      mapName: landMap,
      tier: 't2',
      ecoScale: 2.0,
      teamBranches: '0:air,1:bots',
      unitIds: [],
      sides: ['Armada', 'Cortex'],
      assertScenario(data, failures) {
        for (const [tid, expected] of [
          [0, { t1: 'armap', t2: 'armaap', con: 'armaca', mex: 'armmoho', pow: 'armfus', conv: 'armmmkr', nano: 'armnanotc', mStor: 'armmstor', eStor: 'armestor' }],
          [1, { t1: 'corlab', t2: 'coralab', con: 'corack', mex: 'cormoho', pow: 'corfus', conv: 'cormmkr', nano: 'cornanotc', mStor: 'cormstor', eStor: 'corestor' }],
        ]) {
          const c = data.initialCounts[tid] ?? {};
          if ((c[expected.t1] ?? 0) < 1) failures.push(`Team ${tid}: missing T1 factory ${expected.t1}`);
          if ((c[expected.t2] ?? 0) < 1) failures.push(`Team ${tid}: missing T2 factory ${expected.t2}`);
          if ((c[expected.con] ?? 0) < 1) failures.push(`Team ${tid}: missing T2 con ${expected.con}`);
          if ((c[expected.pow] ?? 0) !== 2) failures.push(`Team ${tid}: expected 2x fusion (${expected.pow}=2), got ${c[expected.pow] ?? 0}`);
          if ((c[expected.conv] ?? 0) !== 2) failures.push(`Team ${tid}: expected 2x converter (${expected.conv}=2), got ${c[expected.conv] ?? 0}`);
          if ((c[expected.nano] ?? 0) < 3) failures.push(`Team ${tid}: expected scaled nanos (${expected.nano}>=3), got ${c[expected.nano] ?? 0}`);
          if ((c[expected.mStor] ?? 0) !== 2 || (c[expected.eStor] ?? 0) !== 2) {
            failures.push(`Team ${tid}: expected 2x storage (2+2), got m=${c[expected.mStor] ?? 0} e=${c[expected.eStor] ?? 0}`);
          }
          if ((c[expected.mex] ?? 0) < 2) failures.push(`Team ${tid}: expected scaled mexes (>=2), got ${c[expected.mex] ?? 0}`);
          assertEcoAndBarb(tid, data, failures, { requireBarb: true });
        }
      },
    },
    {
      id: 't3_stock',
      label: 'T3 Stock 1.0x (no custom units: Gantry + AFUS + T2 conv + BARb)',
      mapName: landMap,
      tier: 't3',
      ecoScale: 1.0,
      teamBranches: '0:bots,1:vehicles',
      unitIds: [],
      sides: ['Armada', 'Cortex'],
      assertScenario(data, failures) {
        for (const [tid, expected] of [
          [0, { t1: 'armlab', t2: 'armalab', t3: 'armshltx', con: 'armack', mex: 'armmoho', pow: 'armafus', powCount: 2, conv: 'armmmkr', convMin: 4, nano: 'armnanotc', mStor: 'armmstor', eStor: 'armestor' }],
          [1, { t1: 'corvp', t2: 'coravp', t3: 'corgant', con: 'coracv', mex: 'cormoho', pow: 'corafus', powCount: 2, conv: 'cormmkr', convMin: 4, nano: 'cornanotc', mStor: 'cormstor', eStor: 'corestor' }],
        ]) {
          const c = data.initialCounts[tid] ?? {};
          if ((c[expected.t1] ?? 0) < 1) failures.push(`Team ${tid}: missing T1 factory ${expected.t1}`);
          if ((c[expected.t2] ?? 0) < 1) failures.push(`Team ${tid}: missing T2 factory ${expected.t2}`);
          if ((c[expected.t3] ?? 0) < 1) failures.push(`Team ${tid}: missing T3 gantry ${expected.t3}`);
          if ((c[expected.con] ?? 0) < 1) failures.push(`Team ${tid}: missing T2 con ${expected.con}`);
          if ((c[expected.pow] ?? 0) < expected.powCount) {
            failures.push(`Team ${tid}: expected >=${expected.powCount} ${expected.pow}, got ${c[expected.pow] ?? 0}`);
          }
          if ((c[expected.conv] ?? 0) < expected.convMin) {
            failures.push(`Team ${tid}: expected >=${expected.convMin} ${expected.conv}, got ${c[expected.conv] ?? 0}`);
          }
          if ((c[expected.mex] ?? 0) < 1) failures.push(`Team ${tid}: missing mex ${expected.mex}`);
          if ((c[expected.nano] ?? 0) < 1) failures.push(`Team ${tid}: missing stock nano ${expected.nano}`);
          if ((c[expected.mStor] ?? 0) < 1 || (c[expected.eStor] ?? 0) < 1) {
            failures.push(`Team ${tid}: missing stock M/E storage (${expected.mStor}/${expected.eStor})`);
          }
          assertEcoAndBarb(tid, data, failures, { requireBarb: true });
        }
      },
    },
    {
      id: 't3_custom',
      label: 'T3 Custom 1.0x (zzz_eco_t3_* suite + BARb)',
      mapName: landMap,
      tier: 't3',
      ecoScale: 1.0,
      teamBranches: '0:bots,1:vehicles',
      unitIds: [...TIER_START_CUSTOM_T3_UNITS],
      sides: ['Armada', 'Cortex'],
      assertScenario(data, failures) {
        for (const [tid, expected] of [
          [0, { t1: 'armlab', t2: 'armalab', t3: 'armshltx', con: 'armack' }],
          [1, { t1: 'corvp', t2: 'coravp', t3: 'corgant', con: 'coracv' }],
        ]) {
          const c = data.initialCounts[tid] ?? {};
          if ((c[expected.t1] ?? 0) < 1) failures.push(`Team ${tid}: missing T1 factory ${expected.t1}`);
          if ((c[expected.t2] ?? 0) < 1) failures.push(`Team ${tid}: missing T2 factory ${expected.t2}`);
          if ((c[expected.t3] ?? 0) < 1) failures.push(`Team ${tid}: missing T3 gantry ${expected.t3}`);
          if ((c[expected.con] ?? 0) < 1) failures.push(`Team ${tid}: missing T2 con ${expected.con}`);
          if ((c.zzz_eco_t3_fusion_reactor ?? 0) < 1) failures.push(`Team ${tid}: missing zzz_eco_t3_fusion_reactor`);
          if ((c.zzz_eco_t3_energy_converter ?? 0) < 2) {
            failures.push(`Team ${tid}: expected >=2 zzz_eco_t3_energy_converter, got ${c.zzz_eco_t3_energy_converter ?? 0}`);
          }
          if ((c.zzz_eco_t3_resource_vault ?? 0) < 1) failures.push(`Team ${tid}: missing zzz_eco_t3_resource_vault`);
          if ((c.zzz_eco_t3_nano_spire ?? 0) < 1) failures.push(`Team ${tid}: missing zzz_eco_t3_nano_spire`);
          if ((c.zzz_eco_t3_metal_extractor ?? 0) < 1) failures.push(`Team ${tid}: missing zzz_eco_t3_metal_extractor`);
          assertEcoAndBarb(tid, data, failures, { requireBarb: true });
        }
      },
    },
    {
      id: 't4_custom',
      label: 'T4 Custom 1.0x (zzz_eco_t4_* + Deep-Core Mexes + BARb)',
      mapName: landMap,
      tier: 't4',
      ecoScale: 1.0,
      teamBranches: '0:bots,1:vehicles',
      unitIds: [...TIER_START_RECOMMENDED_T4_UNITS],
      sides: ['Armada', 'Cortex'],
      assertScenario(data, failures) {
        for (const [tid, expected] of [
          [0, { t1: 'armlab', t2: 'armalab', t3: 'armshltx', con: 'armack' }],
          [1, { t1: 'corvp', t2: 'coravp', t3: 'corgant', con: 'coracv' }],
        ]) {
          const c = data.initialCounts[tid] ?? {};
          if ((c[expected.t1] ?? 0) < 1) failures.push(`Team ${tid}: missing T1 factory ${expected.t1}`);
          if ((c[expected.t2] ?? 0) < 1) failures.push(`Team ${tid}: missing T2 factory ${expected.t2}`);
          if ((c[expected.t3] ?? 0) < 1) failures.push(`Team ${tid}: missing T3 gantry ${expected.t3}`);
          if ((c[expected.con] ?? 0) < 1) failures.push(`Team ${tid}: missing T2 con ${expected.con}`);
          if ((c.zzz_eco_t4_singularity_reactor ?? 0) < 1) failures.push(`Team ${tid}: missing zzz_eco_t4_singularity_reactor`);
          if ((c.zzz_eco_t4_matter_synthesizer ?? 0) < 2) {
            failures.push(`Team ${tid}: expected >=2 zzz_eco_t4_matter_synthesizer, got ${c.zzz_eco_t4_matter_synthesizer ?? 0}`);
          }
          if ((c.zzz_eco_t4_quantum_vault ?? 0) < 1) failures.push(`Team ${tid}: missing zzz_eco_t4_quantum_vault`);
          if ((c.zzz_eco_t4_nano_array ?? 0) < 1) failures.push(`Team ${tid}: missing zzz_eco_t4_nano_array`);
          if ((c.zzz_eco_t3_metal_extractor ?? 0) < 1) failures.push(`Team ${tid}: missing zzz_eco_t3_metal_extractor`);
          assertEcoAndBarb(tid, data, failures, { requireBarb: true });
        }
      },
    },
    {
      id: 't2_coastal',
      label: isCoastal
        ? `T2 Coastal Sea (${coastalMap}: split water shipyards + land eco)`
        : `T2 Landlocked Sea Fallback (${landMap}: graceful sea->bots fallback)`,
      mapName: isCoastal ? coastalMap : landMap,
      tier: 't2',
      ecoScale: 1.0,
      teamBranches: '0:sea,1:sea',
      unitIds: [],
      sides: ['Armada', 'Cortex'],
      // On Supreme Isthmus v2.1 (12288x12288), explicit coastal start positions near beach
      // ensure commanders spawn on dry shore within 1400 elmos of deep ocean so coastal_sea activates.
      ...(isCoastal && coastalMap === 'Supreme Isthmus v2.1'
        ? {
            startPosType: 3,
            teamStartPositions: [
              { x: 1850, z: 9800 },
              { x: 10400, z: 2500 },
            ],
          }
        : {}),
      assertScenario(data, failures) {
        if (isCoastal) {
          for (const [tid, expected] of [
            [0, { t1: 'armsy', t2: 'armasy', con: 'armacsub', nano: 'armnanotcplat', landPow: 'armfus', waterPow: 'armuwfus', landMex: 'armmoho', waterMex: 'armuwmme' }],
            [1, { t1: 'corsy', t2: 'corasy', con: 'coracsub', nano: 'cornanotcplat', landPow: 'corfus', waterPow: 'coruwfus', landMex: 'cormoho', waterMex: 'coruwmme' }],
          ]) {
            const c = data.initialCounts[tid] ?? {};
            const sum = data.tierSummary[tid];
            const meta = data.unitMeta[tid] ?? [];
            if (!sum) {
              failures.push(`Team ${tid}: missing [zzz_tier_start] summary log`);
            } else if (sum.branch !== 'sea' || (sum.mode !== 'coastal_sea' && sum.mode !== 'water')) {
              failures.push(`Team ${tid}: expected sea (coastal_sea or water), got branch=${sum.branch} mode=${sum.mode} fallback=${sum.fallback}`);
            }
            if ((c[expected.t1] ?? 0) < 1) failures.push(`Team ${tid}: missing T1 shipyard ${expected.t1}`);
            if ((c[expected.t2] ?? 0) < 1) failures.push(`Team ${tid}: missing T2 shipyard ${expected.t2}`);
            if ((c[expected.con] ?? 0) < 1) failures.push(`Team ${tid}: missing T2 sea con ${expected.con}`);
            if ((c[expected.nano] ?? 0) < 1) failures.push(`Team ${tid}: missing floating nano ${expected.nano}`);
            if (sumMatching(c, [expected.landMex, expected.waterMex]) < 1) {
              failures.push(`Team ${tid}: missing coastal mex (${expected.landMex}/${expected.waterMex})`);
            }

            // Verify shipyards are actually in water (groundY < 0)
            const shipyards = meta.filter((m) => m.name === expected.t1 || m.name === expected.t2);
            for (const sy of shipyards) {
              if (!(sy.groundY < 0)) {
                failures.push(`Team ${tid}: shipyard ${sy.name} placed on dry land (groundY=${sy.groundY})`);
              }
            }

            // If coastal_sea, verify land fusion reactor is on dry land (groundY >= 0)
            if (sum?.mode === 'coastal_sea') {
              const landReactors = meta.filter((m) => m.name === expected.landPow);
              if (landReactors.length < 1) {
                failures.push(`Team ${tid}: coastal_sea missing land reactor ${expected.landPow}`);
              } else {
                for (const r of landReactors) {
                  if (r.groundY < 0) {
                    failures.push(`Team ${tid}: coastal_sea land reactor ${r.name} placed in water (groundY=${r.groundY})`);
                  }
                }
              }
            } else {
              if (sumMatching(c, [expected.landPow, expected.waterPow]) < 1) {
                failures.push(`Team ${tid}: missing power reactor`);
              }
            }

            assertEcoAndBarb(tid, data, failures, { requireBarb: true });
          }
        } else {
          // Graceful landlocked Sea -> Bots fallback
          for (const [tid, expected] of [
            [0, { t1: 'armlab', t2: 'armalab', con: 'armack' }],
            [1, { t1: 'corlab', t2: 'coralab', con: 'corack' }],
          ]) {
            const c = data.initialCounts[tid] ?? {};
            const sum = data.tierSummary[tid];
            if (!sum) {
              failures.push(`Team ${tid}: missing [zzz_tier_start] summary log`);
            } else if (sum.branch !== 'bots' || sum.fallback !== 'landlocked_sea_to_bots') {
              failures.push(`Team ${tid}: expected landlocked_sea_to_bots fallback, got branch=${sum.branch} fallback=${sum.fallback}`);
            }
            if ((c[expected.t1] ?? 0) < 1 || (c[expected.t2] ?? 0) < 1) {
              failures.push(`Team ${tid}: missing fallback bot labs (${expected.t1}/${expected.t2})`);
            }
            if ((c[expected.con] ?? 0) < 1) {
              failures.push(`Team ${tid}: missing fallback con ${expected.con}`);
            }
            assertEcoAndBarb(tid, data, failures, { requireBarb: true });
          }
          if (!data.infolog.includes('No usable water found for Sea start; switched to Bots on land.')) {
            failures.push('Missing landlocked Sea->Bots fallback notice in infolog');
          }
        }
      },
    },
    {
      id: 't2_landlocked',
      label: `T2 Landlocked Sea Fallback + Legion UnitDef Audit (${landMap})`,
      mapName: landMap,
      tier: 't2',
      ecoScale: 1.0,
      teamBranches: '0:sea,1:sea',
      unitIds: [],
      sides: ['Legion', 'Armada'],
      extraModOptions: {
        experimentallegionfaction: '1',
      },
      auditConfigUnitDefs: true,
      assertScenario(data, failures) {
        if (
          !data.configAudit ||
          data.configAudit.checked < 1 ||
          data.configAudit.missingCount > 0 ||
          data.configAudit.missing.length > 0
        ) {
          failures.push(
            !data.configAudit
              ? 'Missing TSV_CONFIG_AUDIT output for stock Armada/Cortex/Legion unit defs'
              : `zzz_tier_start_config.lua UnitDef audit failed (checked=${data.configAudit.checked}, missingCount=${data.configAudit.missingCount}, missing=${data.configAudit.missing.join(', ') || 'none'})`,
          );
        }
        for (const [tid, expected] of [
          [0, { faction: 'leg', t1: 'leglab', t2: 'legalab', con: 'legack', mex: 'legmoho', pow: 'legfus', conv: 'legadveconv', nano: 'legnanotc', mStor: 'legmstor', eStor: 'legestor' }],
          [1, { faction: 'arm', t1: 'armlab', t2: 'armalab', con: 'armack', mex: 'armmoho', pow: 'armfus', conv: 'armmmkr', nano: 'armnanotc', mStor: 'armmstor', eStor: 'armestor' }],
        ]) {
          const c = data.initialCounts[tid] ?? {};
          const sum = data.tierSummary[tid];
          if (!sum) {
            failures.push(`Team ${tid}: missing [zzz_tier_start] summary log`);
          } else {
            if (sum.faction !== expected.faction) {
              failures.push(`Team ${tid}: expected faction=${expected.faction}, got ${sum.faction}`);
            }
            if (sum.branch !== 'bots' || sum.fallback !== 'landlocked_sea_to_bots') {
              failures.push(`Team ${tid}: expected landlocked_sea_to_bots fallback, got branch=${sum.branch} fallback=${sum.fallback}`);
            }
          }
          if ((c[expected.t1] ?? 0) < 1) failures.push(`Team ${tid}: missing fallback T1 lab ${expected.t1}`);
          if ((c[expected.t2] ?? 0) < 1) failures.push(`Team ${tid}: missing fallback T2 lab ${expected.t2}`);
          if ((c[expected.con] ?? 0) < 1) failures.push(`Team ${tid}: missing fallback T2 con ${expected.con}`);
          if ((c[expected.mex] ?? 0) < 1) failures.push(`Team ${tid}: missing mex ${expected.mex}`);
          if ((c[expected.pow] ?? 0) < 1) failures.push(`Team ${tid}: missing power ${expected.pow}`);
          if ((c[expected.conv] ?? 0) < 1) failures.push(`Team ${tid}: missing converter ${expected.conv}`);
          if ((c[expected.nano] ?? 0) < 1) failures.push(`Team ${tid}: missing nano ${expected.nano}`);
          if ((c[expected.mStor] ?? 0) < 1 || (c[expected.eStor] ?? 0) < 1) {
            failures.push(`Team ${tid}: missing M/E storage (${expected.mStor}/${expected.eStor})`);
          }
          assertEcoAndBarb(tid, data, failures, { requireBarb: true });
        }
        if (!data.infolog.includes('No usable water found for Sea start; switched to Bots on land.')) {
          failures.push('Missing landlocked Sea->Bots fallback notice in infolog');
        }
      },
    },
  ];
}

function assertEcoAndBarb(tid, data, failures, { requireBarb }) {
  const eco90 = data.ecoByFrame[90]?.[tid];
  const ecoFinal = data.ecoByFrame[data.targetFrame]?.[tid];
  const barbFinal = data.barbByFrame[data.targetFrame]?.[tid];
  const sum = data.tierSummary[tid];

  const mexExt = data.mexExtract[tid];
  if (!mexExt || mexExt.total < 1) {
    failures.push(
      `Team ${tid}: missing or empty frame-90 mex extraction telemetry (mexExt=${mexExt ? `total=${mexExt.total}` : 'absent'})`,
    );
  } else if (mexExt.active < mexExt.total || !(mexExt.totalMetalMake > 0)) {
    failures.push(
      `Team ${tid}: only ${mexExt.active}/${mexExt.total} mexes actively extracting at frame 90 (totalMetalMake=${mexExt.totalMetalMake}, details=${mexExt.details})`,
    );
  }

  if (!eco90) {
    failures.push(`Team ${tid}: missing frame-90 economy telemetry`);
  } else {
    if (!(eco90.mInc > 0)) {
      failures.push(`Team ${tid}: frame 90 metalIncome=${eco90.mInc} (mexes not actively extracting!)`);
    }
    if (!(eco90.eInc > 0)) {
      failures.push(`Team ${tid}: frame 90 energyIncome=${eco90.eInc} (expected > 0)`);
    }
    // Check net positive base energy / no E-stall (with healthy energy reserve or eInc >= ePull)
    if (eco90.eCur <= 10 && eco90.ePull > eco90.eInc) {
      failures.push(
        `Team ${tid}: E-stall at frame 90 (eCur=${eco90.eCur}, eInc=${eco90.eInc}, ePull=${eco90.ePull})`,
      );
    }
  }

  if (!sum) {
    failures.push(`Team ${tid}: missing [zzz_tier_start] summary log (cannot verify 80% energy-stall invariant)`);
  } else {
    const eMake = Number(sum.energyMake ?? 0);
    const cDraw = Number(sum.convDraw ?? 0);
    if (!(eMake > 0)) {
      failures.push(`Team ${tid}: reported energyMake=${eMake} (expected > 0)`);
    }
    if (cDraw > eMake * 0.801) {
      failures.push(
        `Team ${tid}: converter draw ${cDraw} exceeds 80% of energyMake ${eMake}`,
      );
    }
  }

  if (!ecoFinal) {
    failures.push(`Team ${tid}: missing final frame (${data.targetFrame}) economy telemetry`);
  } else {
    if (!(ecoFinal.mInc > 0)) {
      failures.push(`Team ${tid}: final frame metalIncome=${ecoFinal.mInc} (expected > 0)`);
    }
    if (!(ecoFinal.eInc > 0)) {
      failures.push(`Team ${tid}: final frame energyIncome=${ecoFinal.eInc} (expected > 0)`);
    }
  }

  if (requireBarb) {
    if (!barbFinal) {
      failures.push(`Team ${tid}: missing BARb activity telemetry at frame ${data.targetFrame}`);
    } else if (barbFinal.factoryCreated < 1 && barbFinal.finished < 1) {
      failures.push(
        `Team ${tid}: BARb produced 0 factory units / 0 finished units by frame ${data.targetFrame} (created=${barbFinal.created})`,
      );
    }
  }
}

async function runScenario(scenario, env) {
  const {
    barDataDir,
    assetCacheDir,
    engineDir,
    headlessBin,
    gameType,
    sandboxBaseDir,
    targetFrame,
    keepSandbox,
    barbVersion,
  } = env;

  const runDir = path.join(sandboxBaseDir, `${scenario.id}-${Date.now()}`);
  fs.mkdirSync(path.join(runDir, 'games'), { recursive: true });

  try {
    const mutatorSvc = new MutatorService({
      mutatorsDirs: [path.join(repoRoot, 'mutators')],
      cacheDir: path.join(runDir, 'mutator-cache'),
      quietDiagnostics: true,
    });

    const built = mutatorSvc.buildStandardMutatorForGameType({
      unitIds: scenario.unitIds,
      featureIds: [TIER_START_FEATURE_ID],
      baseGameType: gameType,
      roomId: `verify-${scenario.id}`,
      gameMode: 'standard',
    });

    // Mount read-only BAR asset dirs
    for (const dirName of ['maps', 'packages', 'pool', 'rapid']) {
      linkReadOnlyDataDir(barDataDir, assetCacheDir, runDir, dirName);
    }

    // Mount engine runtime files read-only.
    // CRITICAL: mirror AI/ with real directories + leaf file symlinks so BARb logs/caches
    // stay 100% inside .test-sandbox/ and never write into barDataDir!
    const engineAiDir = path.join(engineDir, 'AI');
    if (fs.existsSync(engineAiDir)) {
      linkReadOnlyTree(engineAiDir, path.join(runDir, 'AI'));
    }
    for (const name of ['base', 'fonts', 'luaui.lua', 'cmdcolors.txt', 'ctrlpanel.txt']) {
      const src = path.join(engineDir, name);
      if (fs.existsSync(src)) {
        const stat = fs.statSync(src);
        fs.symlinkSync(src, path.join(runDir, name), stat.isDirectory() ? 'dir' : 'file');
      }
    }

    // Copy archive cache read-only so archive scanning is fast
    const barCacheDir = path.join(barDataDir, 'cache');
    if (fs.existsSync(barCacheDir)) {
      const runCacheDir = path.join(runDir, 'cache');
      fs.mkdirSync(runCacheDir, { recursive: true });
      for (const entry of fs.readdirSync(barCacheDir)) {
        const src = path.join(barCacheDir, entry);
        if (fs.statSync(src).isFile()) {
          fs.copyFileSync(src, path.join(runCacheDir, entry));
        }
      }
    }

    // Copy composed standard mutator + ephemeral observer overlay .sdz
    fs.copyFileSync(built.archivePath, path.join(runDir, 'games', built.spec.fileName));

    const obsGameName = `Within Reason TierStart Verify ${scenario.id}`;
    const obsGameVersion = 'verify-v1';
    const obsGameType = `${obsGameName} ${obsGameVersion}`;
    const obsModInfo = [
      'return {',
      `    name = "${obsGameName}",`,
      `    version = "${obsGameVersion}",`,
      '    shortName = "WRTSV",',
      '    mutator = "TierStartVerify",',
      '    game = "Beyond All Reason",',
      '    shortGame = "BYAR",',
      '    modtype = 1,',
      '    depend = {',
      `        "${built.spec.gameType}",`,
      '    },',
      '}',
      '',
    ].join('\n');

    const observerZip = buildDeterministicZip([
      { path: 'modinfo.lua', data: Buffer.from(obsModInfo, 'utf8') },
      {
        path: 'luarules/gadgets/zzz_verify_tier_start_observer.lua',
        data: Buffer.from(
          renderObserverGadgetLua(targetFrame, {
            auditConfigUnitDefs: scenario.auditConfigUnitDefs === true,
          }),
          'utf8',
        ),
      },
    ]);
    fs.writeFileSync(
      path.join(runDir, 'games', `zzz_tier_start_observer_${scenario.id}.sdz`),
      observerZip,
    );

    const startPosType = scenario.startPosType ?? 0;
    const team0PosLines = scenario.teamStartPositions?.[0]
      ? [
          `        StartPosX=${scenario.teamStartPositions[0].x};`,
          `        StartPosZ=${scenario.teamStartPositions[0].z};`,
        ]
      : [];
    const team1PosLines = scenario.teamStartPositions?.[1]
      ? [
          `        StartPosX=${scenario.teamStartPositions[1].x};`,
          `        StartPosZ=${scenario.teamStartPositions[1].z};`,
        ]
      : [];

    const extraModOptLines = Object.entries(scenario.extraModOptions ?? {}).map(
      ([k, v]) => `        ${k}=${v};`,
    );

    const scriptTxt = [
      '[GAME]',
      '{',
      `    GameType=${obsGameType};`,
      `    Mapname=${scenario.mapName};`,
      `    StartPosType=${startPosType};`,
      '    IsHost=1;',
      '    HostIP=127.0.0.1;',
      '    HostPort=0;',
      '    MyPlayerName=TierStartVerifier;',
      '    NoHelperAIs=0;',
      '    [MODOPTIONS]',
      '    {',
      '        startmetal=1000;',
      '        startenergy=1000;',
      `        zzz_tier_start_tier=${scenario.tier};`,
      `        zzz_tier_start_eco_scale=${scenario.ecoScale};`,
      `        zzz_tier_start_team_branches=${scenario.teamBranches};`,
      ...extraModOptLines,
      '    }',
      '    [PLAYER0]',
      '    {',
      '        Name=TierStartVerifier;',
      '        Spectator=1;',
      '    }',
      '    [TEAM0]',
      '    {',
      '        TeamLeader=0;',
      '        AllyTeam=0;',
      `        Side=${scenario.sides[0]};`,
      '        RGBColor=0.2 0.6 1.0;',
      ...team0PosLines,
      '    }',
      '    [TEAM1]',
      '    {',
      '        TeamLeader=0;',
      '        AllyTeam=1;',
      `        Side=${scenario.sides[1]};`,
      '        RGBColor=1.0 0.25 0.25;',
      ...team1PosLines,
      '    }',
      '    [AI0]',
      '    {',
      '        Name=BARb_0;',
      '        ShortName=BARb;',
      `        Version=${barbVersion};`,
      '        Team=0;',
      '        Host=0;',
      '    }',
      '    [AI1]',
      '    {',
      '        Name=BARb_1;',
      '        ShortName=BARb;',
      `        Version=${barbVersion};`,
      '        Team=1;',
      '        Host=0;',
      '    }',
      '    [ALLYTEAM0]',
      '    {',
      '        NumAllies=0;',
      '        StartRectLeft=0.05;',
      '        StartRectTop=0.05;',
      '        StartRectRight=0.35;',
      '        StartRectBottom=0.95;',
      '    }',
      '    [ALLYTEAM1]',
      '    {',
      '        NumAllies=0;',
      '        StartRectLeft=0.65;',
      '        StartRectTop=0.05;',
      '        StartRectRight=0.95;',
      '        StartRectBottom=0.95;',
      '    }',
      '}',
      '',
    ].join('\n');

    const scriptPath = path.join(runDir, 'verify_script.txt');
    fs.writeFileSync(scriptPath, scriptTxt, 'utf8');
    fs.writeFileSync(
      path.join(runDir, 'springsettings.cfg'),
      'LogFlush = 1\nSound = 0\n',
      'utf8',
    );

    console.log(`\n=== [${scenario.id}] ${scenario.label} ===`);
    console.log(`  Map: "${scenario.mapName}" | Frames: ${targetFrame} | Custom units: ${scenario.unitIds.length}`);

    const startMs = Date.now();
    const infologPath = path.join(runDir, 'infolog.txt');
    const child = spawn(
      headlessBin,
      [
        '--isolation-dir',
        runDir,
        '--write-dir',
        runDir,
        '--config',
        path.join(runDir, 'springsettings.cfg'),
        scriptPath,
      ],
      {
        cwd: runDir,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    let combinedStd = '';
    child.stdout?.on('data', (chunk) => {
      combinedStd += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk) => {
      combinedStd += chunk.toString('utf8');
    });

    const timeoutMs = 150_000;
    let timedOut = false;
    let spawnError = null;

    await new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearInterval(poll);
        clearTimeout(timer);
        resolve();
      };

      const poll = setInterval(() => {
        const logText = fs.existsSync(infologPath)
          ? fs.readFileSync(infologPath, 'utf8')
          : combinedStd;
        if (logText.includes('TSV_ALL_DONE')) {
          clearInterval(poll);
          child.kill('SIGTERM');
          setTimeout(() => {
            if (child.exitCode === null) child.kill('SIGKILL');
            finish();
          }, 350);
        }
      }, 300);

      const timer = setTimeout(() => {
        timedOut = true;
        clearInterval(poll);
        child.kill('SIGTERM');
        setTimeout(() => {
          if (child.exitCode === null) child.kill('SIGKILL');
          finish();
        }, 500);
      }, timeoutMs);

      child.once('error', (err) => {
        spawnError = err;
        finish();
      });
      child.once('exit', finish);
    });

    const elapsedSec = ((Date.now() - startMs) / 1000).toFixed(1);
    const infolog = fs.existsSync(infologPath)
      ? fs.readFileSync(infologPath, 'utf8')
      : combinedStd;

    // Parse structured telemetry from infolog
    const data = {
      targetFrame,
      infolog,
      metalInfo: null,
      configAudit: null,
      tierInit: null,
      tierSummary: {},
      initialCounts: {},
      unitMeta: {},
      mexExtract: {},
      ecoByFrame: {},
      barbByFrame: {},
    };

    const lines = infolog.split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      if (line.includes('[zzz_tier_start] init ')) {
        data.tierInit = parseKeyValueLine(line, '[zzz_tier_start] init ');
      } else if (line.includes('[zzz_tier_start] team=') && line.includes('factories=')) {
        const kv = parseKeyValueLine(line, '[zzz_tier_start] ');
        if (kv && kv.team !== undefined) {
          data.tierSummary[Number(kv.team)] = kv;
        }
      } else if (line.includes('TSV_METAL_INFO ')) {
        data.metalInfo = parseKeyValueLine(line, 'TSV_METAL_INFO ');
      } else if (line.includes('TSV_CONFIG_AUDIT ')) {
        const kv = parseKeyValueLine(line, 'TSV_CONFIG_AUDIT ');
        if (kv) {
          const missing = kv.missing ? kv.missing.split(',').filter(Boolean) : [];
          data.configAudit = {
            checked: Number(kv.checked ?? 0),
            missingCount:
              kv.missingCount !== undefined ? Number(kv.missingCount) : missing.length,
            missing,
          };
        }
      } else if (line.includes('TSV_INITIAL_UNITS ')) {
        const kv = parseKeyValueLine(line, 'TSV_INITIAL_UNITS ');
        if (kv && kv.team !== undefined) {
          data.initialCounts[Number(kv.team)] = parseCountsMap(kv.counts);
        }
      } else if (line.includes('TSV_UNIT_META ')) {
        const kv = parseKeyValueLine(line, 'TSV_UNIT_META ');
        if (kv && kv.team !== undefined) {
          data.unitMeta[Number(kv.team)] = parseUnitMetaEntries(kv.entries);
        }
      } else if (line.includes('TSV_MEX_EXTRACT ')) {
        const kv = parseKeyValueLine(line, 'TSV_MEX_EXTRACT ');
        if (kv && kv.team !== undefined) {
          data.mexExtract[Number(kv.team)] = {
            active: Number(kv.active),
            total: Number(kv.total),
            totalMetalMake: Number(kv.totalMetalMake),
            details: kv.details ?? '',
          };
        }
      } else if (line.includes('TSV_ECO ')) {
        const kv = parseKeyValueLine(line, 'TSV_ECO ');
        if (kv && kv.frame !== undefined && kv.team !== undefined) {
          const f = Number(kv.frame);
          const t = Number(kv.team);
          data.ecoByFrame[f] ??= {};
          data.ecoByFrame[f][t] = {
            units: Number(kv.units),
            mCur: Number(kv.mCur),
            mStor: Number(kv.mStor),
            mPull: Number(kv.mPull),
            mInc: Number(kv.mInc),
            mExp: Number(kv.mExp),
            eCur: Number(kv.eCur),
            eStor: Number(kv.eStor),
            ePull: Number(kv.ePull),
            eInc: Number(kv.eInc),
            eExp: Number(kv.eExp),
          };
        }
      } else if (line.includes('TSV_BARB ')) {
        const kv = parseKeyValueLine(line, 'TSV_BARB ');
        if (kv && kv.frame !== undefined && kv.team !== undefined) {
          const f = Number(kv.frame);
          const t = Number(kv.team);
          data.barbByFrame[f] ??= {};
          data.barbByFrame[f][t] = {
            created: Number(kv.created),
            finished: Number(kv.finished),
            factoryCreated: Number(kv.factoryCreated),
            factoryFinished: Number(kv.factoryFinished),
            samples: kv.samples ? kv.samples.split(',').filter(Boolean) : [],
          };
        }
      }
    }

    const failures = [];
    if (spawnError) {
      failures.push(`Failed to spawn spring-headless: ${spawnError.message ?? String(spawnError)}`);
    }
    if (timedOut) {
      failures.push(`Timed out after ${timeoutMs / 1000}s before reaching frame ${targetFrame}`);
    }
    if (!infolog.includes('TSV_ALL_DONE')) {
      failures.push(`Did not reach TSV_ALL_DONE (frame ${targetFrame})`);
    }

    // Check for Lua errors related to tier start, observer, custom units, or energy conversion
    const errorLines = lines
      .map((l) => l.trim())
      .filter((line) => {
        if (!line) return false;
        const mentionsOurs =
          line.includes('zzz_tier_start') ||
          line.includes('zzz_verify_tier_start_observer') ||
          line.includes('zzz_mutator_buildoptions') ||
          scenario.unitIds.some((id) => line.includes(id)) ||
          (line.includes('game_energy_conversion') && /CallCOBScript|LUA_ERRRUN/i.test(line));
        const isError =
          /(\[Error\]|ERROR:|Error in |Failed to load|syntax error|stack traceback|Could not load|could not open.*\.s3o|Invalid model|attempt to |bad argument|LUA_ERRRUN)/i.test(
            line,
          );
        return mentionsOurs && isError;
      });

    if (errorLines.length > 0) {
      failures.push(`Found ${errorLines.length} Lua/engine error line(s) in infolog.txt`);
    }

    scenario.assertScenario(data, failures);

    // Print concise scenario report
    if (data.tierInit) {
      console.log(
        `  Init: tier=${data.tierInit.tier} ecoScale=${data.tierInit.ecoScale} teams=${data.tierInit.teams} metalMap=${data.tierInit.metalMap} metalSpots=${data.tierInit.metalSpots} fallbackMetalMap=${data.tierInit.fallbackMetalMap}`,
      );
    }
    if (data.metalInfo) {
      console.log(
        `  MetalFinder: hasFinder=${data.metalInfo.hasFinder} isMetalMap=${data.metalInfo.isMetalMap} finderList=${data.metalInfo.finderList} finderSpots=${data.metalInfo.finderSpots} ggSpots=${data.metalInfo.ggSpots}`,
      );
    }
    if (data.configAudit) {
      console.log(
        `  ConfigAudit: checked=${data.configAudit.checked} stock UnitDefs, missing=${data.configAudit.missingCount}${data.configAudit.missing.length ? ` [${data.configAudit.missing.join(', ')}]` : ''}`,
      );
    }
    for (const tid of [0, 1]) {
      const s = data.tierSummary[tid];
      const e90 = data.ecoByFrame[90]?.[tid];
      const eFin = data.ecoByFrame[targetFrame]?.[tid];
      const bFin = data.barbByFrame[targetFrame]?.[tid];
      if (s) {
        console.log(
          `  Team ${tid} (${s.faction}/${s.branch}/${s.mode}, fb=${s.fallback}): fac=${s.factories} con=${s.constructors} mex=${s.mexes} pow=${s.power} conv=${s.converters} nano=${s.nanos} stor=${s.storage} eMake=${s.energyMake} cDraw=${s.convDraw}`,
        );
      }
      const counts = data.initialCounts[tid];
      if (counts) {
        const formatted = Object.entries(counts)
          .map(([k, v]) => `${k}x${v}`)
          .join(', ');
        console.log(`    Spawned: ${formatted}`);
      }
      const mexExt = data.mexExtract[tid];
      if (mexExt) {
        console.log(
          `    Mex@f90:   ${mexExt.active}/${mexExt.total} extracting (+${mexExt.totalMetalMake.toFixed(2)} M/s) [${mexExt.details}]`,
        );
      }
      if (e90) {
        console.log(
          `    Eco@f90:   M +${e90.mInc.toFixed(1)}/s (pull ${e90.mPull.toFixed(1)}, cur ${e90.mCur.toFixed(0)}/${e90.mStor.toFixed(0)}) | E +${e90.eInc.toFixed(0)}/s (pull ${e90.ePull.toFixed(0)}, cur ${e90.eCur.toFixed(0)}/${e90.eStor.toFixed(0)})`,
        );
      }
      if (eFin) {
        console.log(
          `    Eco@f${targetFrame}: M +${eFin.mInc.toFixed(1)}/s (pull ${eFin.mPull.toFixed(1)}, cur ${eFin.mCur.toFixed(0)}/${eFin.mStor.toFixed(0)}) | E +${eFin.eInc.toFixed(0)}/s (pull ${eFin.ePull.toFixed(0)}, cur ${eFin.eCur.toFixed(0)}/${eFin.eStor.toFixed(0)})`,
        );
      }
      if (bFin) {
        console.log(
          `    BARb@f${targetFrame}: created=${bFin.created} finished=${bFin.finished} facCreated=${bFin.factoryCreated} facFinished=${bFin.factoryFinished} [${bFin.samples.join(', ')}]`,
        );
      }
    }

    if (failures.length > 0) {
      console.error(`  FAIL [${scenario.id}] (${elapsedSec}s):`);
      for (const f of failures) {
        console.error(`    - ${f}`);
      }
      if (errorLines.length > 0) {
        console.error('    Error lines:');
        for (const el of errorLines.slice(0, 15)) {
          console.error(`      ${el}`);
        }
      }
      if (keepSandbox) {
        console.error(`    Sandbox kept at: ${runDir}`);
      }
      return { id: scenario.id, ok: false, elapsedSec, failures, errorLines, data };
    }

    console.log(`  PASS [${scenario.id}] (${elapsedSec}s)`);
    return { id: scenario.id, ok: true, elapsedSec, failures: [], errorLines: [], data };
  } finally {
    if (!keepSandbox) {
      fs.rmSync(runDir, { recursive: true, force: true });
    }
  }
}

async function main() {
  const argv = process.argv.slice(2);
  let keepSandbox = false;
  let requireEngine = false;
  let targetFrame = 1800;
  let customLandMap;
  let customCoastalMap;
  const rawFilters = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: npm run verify:tier-start -- [scenario ...] [options]',
          '',
          'Scenarios:',
          '  t2          T2 Land 1.0x (BARb bots vs vehicles)',
          '  t2_2x       T2 Air/Bots 2.0x (ecoScale=2.0 scaling + no E-stall)',
          '  t3_stock    T3 Stock 1.0x (Gantry + AFUS + T2 conv + BARb)',
          '  t3_custom   T3 Custom 1.0x (zzz_eco_t3_* suite + BARb)',
          '  t4_custom   T4 Custom 1.0x (zzz_eco_t4_* + Deep-Core Mexes + BARb) [alias: t4]',
          '  t2_coastal    T2 Coastal Sea on Supreme Isthmus (or landlocked fallback) [alias: coastal]',
          '  t2_landlocked T2 Landlocked Sea->Bots fallback + Legion & 78-UnitDef audit [alias: landlocked]',
          '',
          'Options:',
          '  --frames <N>         Simulation frames per match (default: 1800 = 60s)',
          '  --map "<Name>"       Override land map Spring name',
          '  --coastal-map "<N>"  Override coastal map Spring name',
          '  --keep-sandbox       Keep .test-sandbox/tier-start-verify/<run> dirs after run',
          '  --require-engine     Exit 1 instead of 0 when local BAR is not installed',
        ].join('\n'),
      );
      process.exit(0);
    }
    if (arg === '--keep-sandbox') {
      keepSandbox = true;
      continue;
    }
    if (arg === '--require-engine') {
      requireEngine = true;
      continue;
    }
    if (arg === '--frames') {
      const parsed = Number(argv[i + 1]);
      if (Number.isFinite(parsed) && parsed >= 120) {
        targetFrame = Math.floor(parsed);
      }
      i += 1;
      continue;
    }
    if (arg === '--map') {
      customLandMap = argv[i + 1];
      i += 1;
      continue;
    }
    if (arg === '--coastal-map') {
      customCoastalMap = argv[i + 1];
      i += 1;
      continue;
    }
    if (arg && !arg.startsWith('-')) {
      rawFilters.push(arg.trim().toLowerCase());
    }
  }

  const barDataDir = resolveDefaultBarDataDir();
  const assetCacheDir = resolveAssetCacheDir();
  const modCatalog = new ModOptionsCatalogService({ barDataDir, assetCacheDir });
  const { engineVersion, gameType } = modCatalog.resolveDefaultGameAndEngine();
  const engineDir = resolveEngineDir(barDataDir, engineVersion);
  const headlessBin = path.join(engineDir, 'spring-headless');

  if (
    !fs.existsSync(barDataDir) ||
    !fs.existsSync(headlessBin) ||
    !gameType ||
    gameType === 'byar:test'
  ) {
    const msg =
      `Local BAR installation or spring-headless not found (barDataDir="${barDataDir}", headless="${headlessBin}", gameType="${gameType}"). ` +
      'Install BAR locally to run headless Tier Start verification.';
    if (requireEngine) {
      console.error(`ERROR: ${msg}`);
      process.exit(1);
    }
    console.log(`SKIP: ${msg}`);
    process.exit(0);
  }

  const landMap = customLandMap ?? findInstalledLandMap(barDataDir, assetCacheDir);
  if (!landMap) {
    const msg = 'No installed BAR map (.sd7/.sdz) found in local BAR maps/ directory.';
    if (requireEngine) {
      console.error(`ERROR: ${msg}`);
      process.exit(1);
    }
    console.log(`SKIP: ${msg}`);
    process.exit(0);
  }

  const coastalMap = customCoastalMap ?? findInstalledCoastalMap(barDataDir, assetCacheDir);

  // Detect BARb version from engine AI dir (default 'stable')
  let barbVersion = 'stable';
  const barbDir = path.join(engineDir, 'AI', 'Skirmish', 'BARb');
  if (fs.existsSync(barbDir)) {
    const versions = fs
      .readdirSync(barbDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
    if (versions.includes('stable')) {
      barbVersion = 'stable';
    } else if (versions.length > 0) {
      barbVersion = versions[0];
    }
  }

  const allScenarios = buildScenarios(landMap, coastalMap);
  const aliasMap = {
    t3: 't3_custom',
    t4: 't4_custom',
    coastal: 't2_coastal',
    sea: 't2_coastal',
    landlocked: 't2_landlocked',
    legion: 't2_landlocked',
  };

  let selectedScenarios = allScenarios;
  if (rawFilters.length > 0) {
    const normalized = new Set(rawFilters.map((f) => aliasMap[f] ?? f));
    selectedScenarios = allScenarios.filter((s) => normalized.has(s.id));
    if (selectedScenarios.length === 0) {
      console.error(
        `No matching scenarios for filter(s): ${rawFilters.join(', ')}. Available: ${allScenarios.map((s) => s.id).join(', ')}`,
      );
      process.exit(1);
    }
  }

  const sandboxBaseDir = path.join(repoRoot, '.test-sandbox', 'tier-start-verify');
  fs.mkdirSync(sandboxBaseDir, { recursive: true });

  console.log(`Tier Start Headless Recoil + BARb Verifier`);
  console.log(`  Engine: ${engineVersion} (${headlessBin})`);
  console.log(`  Game:   ${gameType}`);
  console.log(`  BARb:   v${barbVersion}`);
  console.log(`  Land:   "${landMap}" | Coastal: ${coastalMap ? `"${coastalMap}"` : '(none cached -> landlocked fallback)'}`);
  console.log(`  Scenarios (${selectedScenarios.length}): ${selectedScenarios.map((s) => s.id).join(', ')}`);

  const results = [];
  for (const scenario of selectedScenarios) {
    const res = await runScenario(scenario, {
      barDataDir,
      assetCacheDir,
      engineDir,
      headlessBin,
      gameType,
      sandboxBaseDir,
      targetFrame,
      keepSandbox,
      barbVersion,
    });
    results.push(res);
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  console.log(`\n========================================`);
  console.log(`Tier Start Verification Summary: ${passed}/${results.length} PASSED, ${failed} FAILED`);
  for (const r of results) {
    console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.id.padEnd(12)} (${r.elapsedSec}s)`);
  }
  console.log(`========================================`);

  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
