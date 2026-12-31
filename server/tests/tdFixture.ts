import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { runLuaScript } from './luaFixture.js';

export const tdVfs = `
  VFS = { Include = function(file)
    return dofile("mutators/tower-defense/" .. file)
  end }
`;

// Cross the Lua/JS boundary with the actual config values. Fixtures return
// plain tables with string keys or non-empty, dense, 1-based arrays.
export function readTdTable<T>(script: string): T {
  const input = tdVfs + String.raw`
    local function json(value)
      if type(value) == "string" then
        return '"' .. value:gsub('[%c"\\]', function(c)
          return string.format("\\u%04x", string.byte(c))
        end) .. '"'
      end
      if type(value) ~= "table" then
        assert(type(value) == "number" or type(value) == "boolean")
        return tostring(value)
      end
      local parts = {}
      if #value > 0 then
        for i, item in ipairs(value) do parts[i] = json(item) end
        return "[" .. table.concat(parts, ",") .. "]"
      end
      for key, item in pairs(value) do
        assert(type(key) == "string")
        parts[#parts+1] = json(key) .. ":" .. json(item)
      end
      return "{" .. table.concat(parts, ",") .. "}"
    end
    local function read()
      ${script}
    end
    print(json(read()))
  `;
  const stdout = execFileSync('python3', ['-c', [
    'import ctypes as C, ctypes.util, sys',
    'script = sys.stdin.read()',
    ...runLuaScript,
  ].join('\n')], { cwd: path.resolve(import.meta.dirname, '../..'), input, encoding: 'utf8' });
  return JSON.parse(stdout);
}

// Drive the shipped gadget through its real queue, kill callbacks and rewards.
// Manual prep excludes the early-send bonus. Fast-forward between batches.
export const tdWaves = tdVfs + `
  local rules, leak = {}, false
  local frame, metal, created, hp = 0, 0, 0, 0
  gadget, gadgetHandler, UnitDefNames = {}, { IsSyncedCode = function() return true end }, {}
  Spring = {
    GetModOptions = function() return {td_mode="1", td_prep_mode="manual"} end,
    GetGameFrame = function() return frame end,
    SetGameRulesParam = function(key, value) rules[key] = value end,
    GetTeamResources = function() return metal end,
    ValidUnitID = function(id) return leak and GG.TD.creeps[id] ~= nil end,
    GetUnitPosition = function(id)
      if not leak then return nil end
      local exit = GG.TD.arena.lanes[GG.TD.creeps[id].laneId].exit
      return exit.x, 0, exit.z
    end,
    CreateUnit = function() created = created + 1 return created end,
    SetUnitMaxHealth = function(_, value) hp = hp + value end,
    AddTeamResource = function(_, resource, amount)
      assert(resource == "metal")
      metal = metal + amount
    end,
  }
  local catMod = VFS.Include("luarules/configs/zzz_td_catalog.lua")
  local layouts = VFS.Include("luarules/configs/zzz_td_layouts.lua")
  local td = {
    arena = layouts.buildLayoutInstance(layouts.serpentine, 0, 0),
    GetTowerTelemetrySummary = function() return {} end,
    BeginTowerWave = function() end, FinishTowerWave = function() end,
  }
  GG = { TD = td }
  if scenario then
    local include = VFS.Include
    VFS.ZIP = "zip"
    VFS.FileExists = function(file, mode)
      return file == "luarules/configs/verify-td-scenario.lua" and mode == VFS.ZIP
    end
    VFS.Include = function(file, env, mode)
      if VFS.FileExists(file, mode) then return scenario end
      return include(file)
    end
  end
  VFS.Include("luarules/gadgets/zzz_td_waves.lua")
  local function start(catalog)
    td.catalog = catalog
    for id in pairs(catalog.creepsByDef) do UnitDefNames[id] = {id=id} end
    gadget:Initialize()
    gadget:GameStart()
    metal = catalog.difficulty.startMetal
  end
  local function clear(wave)
    local plan = td.GetWavePlan(wave)
    local before = metal
    hp = 0
    assert(td.SendWaveNow())
    for batch = 1, 12 do
      frame = frame + 10000
      gadget:GameFrame(frame)
      if td.GetState() == "PREP" then
        assert(hp == plan.totalHp, "spawned HP differs from wave preview")
        assert(metal - before > plan.bountyTotal, "missing clear reward")
        return
      end
      for id in pairs(td.creeps) do gadget:UnitDestroyed(id) end
    end
    error("wave failed to clear")
  end
`;
