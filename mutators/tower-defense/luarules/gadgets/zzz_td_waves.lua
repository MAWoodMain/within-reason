function gadget:GetInfo()
	return {
		name = "TD Waves & Progression",
		desc = "Tower Defense wave generator, escalating survival balance, staggered waypoint navigation, splitInto child spawns, leak detection, and prep state machine.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = -20,
		enabled = true,
	}
end

local function isTdModeEnabled()
	local modOpts = (Spring.GetModOptions and Spring.GetModOptions()) or {}
	return tostring(modOpts.td_mode or "") == "1"
end

if not gadgetHandler:IsSyncedCode() then
	return false
end

--------------------------------------------------------------------------------
-- Localized APIs
--------------------------------------------------------------------------------
local spGetModOptions = Spring.GetModOptions
local spGetGameFrame = Spring.GetGameFrame
local spSetGameRulesParam = Spring.SetGameRulesParam
local spSetUnitRulesParam = Spring.SetUnitRulesParam
local spAddTeamResource = Spring.AddTeamResource
local spCreateUnit = Spring.CreateUnit
local spDestroyUnit = Spring.DestroyUnit
local spValidUnitID = Spring.ValidUnitID
local spGetUnitIsDead = Spring.GetUnitIsDead
local spGetUnitPosition = Spring.GetUnitPosition
local spGetUnitHealth = Spring.GetUnitHealth
local spSetUnitMaxHealth = Spring.SetUnitMaxHealth
local spSetUnitHealth = Spring.SetUnitHealth
local spGetGroundHeight = Spring.GetGroundHeight
local spGiveOrderToUnit = Spring.GiveOrderToUnit
local spGetUnitCommandCount = Spring.GetUnitCommandCount
local spGetCommandQueue = Spring.GetCommandQueue
local spGameOver = Spring.GameOver

local CMD_MOVE = CMD and CMD.MOVE
local CMD_MOVE_STATE = CMD and CMD.MOVE_STATE
local CMD_FIRE_STATE = CMD and CMD.FIRE_STATE

local mathFloor = math.floor
local mathMax = math.max
local mathMin = math.min
local mathAbs = math.abs
local stringMatch = string.match
local stringGsub = string.gsub
local stringFormat = string.format

--------------------------------------------------------------------------------
-- Constants
--------------------------------------------------------------------------------
local SIM_FPS = 30
local PUBLIC_PARAM = { public = true }
local NAV_BUCKET_COUNT = 15
local GROUND_ADVANCE_RADIUS = 140
local AIR_ADVANCE_RADIUS = 220
local GROUND_EXIT_RADIUS = 150
local AIR_EXIT_RADIUS = 200
local AUTO_PREP_FRAMES = 3 * SIM_FPS
local GAME_OVER_DELAY_FRAMES = 150
local MAX_SPLIT_DEPTH = 8

--------------------------------------------------------------------------------
-- State
--------------------------------------------------------------------------------
local active = false
local gameStarted = false
local state = "PREP" -- "PREP" | "WAVE_ACTIVE" | "VICTORY" | "DEFEAT"
local currentWave = 0
local totalWaves = 30 -- 0 = endless
local lives = 20
local maxLives = 20
local prepMode = "timed" -- "timed" | "manual" | "auto"
local prepSeconds = 20
local prepRemainingFrames = 20 * SIM_FPS
local waveAllDispatched = false

local gameOverAtFrame = nil
local gameOverWinnerAllyTeam = nil

local laneIds = {}
local creeps = {}         -- [unitID] = creepMeta
local activeCreepCount = 0
local spawnQueue = {}     -- array of pending creep spawn entries
local raidQueue = {}      -- extra spawns never alter the base schedule
local nextWavePlan = nil  -- pre-generated plan for currentWave + 1
local telemetryWaves = {}
local activeWaveTelemetry = nil

--------------------------------------------------------------------------------
-- Helpers
--------------------------------------------------------------------------------
local function getTD()
	GG = GG or {}
	GG.TD = GG.TD or {}
	return GG.TD
end

local function isUnitAlive(unitID)
	if not unitID or not spValidUnitID or not spValidUnitID(unitID) then
		return false
	end
	if spGetUnitIsDead and spGetUnitIsDead(unitID) then
		return false
	end
	return true
end

local function emitEvent(kind, msg)
	local td = getTD()
	if td.EmitEvent then
		td.EmitEvent(kind, msg)
	end
end

local function jsonEscape(str)
	local td = getTD()
	if td.JsonEscape then
		return td.JsonEscape(str)
	end
	local s = tostring(str or "")
	s = stringGsub(s, "\\", "\\\\")
	s = stringGsub(s, '"', '\\"')
	s = stringGsub(s, "\n", "\\n")
	s = stringGsub(s, "\r", "\\r")
	s = stringGsub(s, "\t", "\\t")
	return '"' .. s .. '"'
end

local function jsonNumber(n)
	local td = getTD()
	if td.JsonNumber then
		return td.JsonNumber(n)
	end
	local num = tonumber(n) or 0
	if num ~= num or num == math.huge or num == -math.huge then
		return "0"
	end
	if mathFloor(num) == num then
		return stringFormat("%d", num)
	end
	return stringFormat("%.4f", num)
end

local function jsonStringArray(arr)
	local parts = {}
	if type(arr) == "table" then
		for i = 1, #arr do
			parts[#parts + 1] = jsonEscape(arr[i])
		end
	end
	return "[" .. table.concat(parts, ",") .. "]"
end

local function hasDomain(domains, target)
	if type(domains) ~= "table" then
		return false
	end
	for i = 1, #domains do
		if domains[i] == target then
			return true
		end
	end
	return false
end

local function distSq2D(x1, z1, x2, z2)
	local dx = x2 - x1
	local dz = z2 - z1
	return dx * dx + dz * dz
end

local function facingFromDir(dx, dz)
	local absX = mathAbs(dx)
	local absZ = mathAbs(dz)
	if absX >= absZ then
		return (dx >= 0) and 1 or 3
	end
	return (dz >= 0) and 0 or 2
end

local function refreshLaneIds()
	laneIds = {}
	local arena = getTD().arena
	if arena and arena.lanes then
		for lid in pairs(arena.lanes) do
			local td = getTD()
			if not td.versus or (td.lanes and td.lanes[lid] and td.lanes[lid].lives > 0) then
				laneIds[#laneIds + 1] = lid
			end
		end
		table.sort(laneIds)
	end
end

local laneCountsDirty = false
local function updateCreepsAliveParam()
	laneCountsDirty = true
	if spSetGameRulesParam then
		spSetGameRulesParam("td_creeps_alive", activeCreepCount + #spawnQueue + #raidQueue, PUBLIC_PARAM)
	end
end

local function finalizeActiveWaveTelemetry(curFrame)
	if not activeWaveTelemetry or activeWaveTelemetry.recorded then
		return
	end
	activeWaveTelemetry.recorded = true
	local td = getTD()
	td.FinishTowerWave(curFrame)
	local startF = activeWaveTelemetry.startFrame or curFrame or 0
	local durSec = mathMax(0, mathFloor((((curFrame - startF) / SIM_FPS) * 10) + 0.5) / 10)
	local metalTotal = (td.GetTotalMetalEarned and td.GetTotalMetalEarned()) or 0
	local domains = activeWaveTelemetry.domains or {}
	if GG and GG.WR_JsonArray then
		domains = GG.WR_JsonArray(domains)
	end
	telemetryWaves[#telemetryWaves + 1] = {
		wave = activeWaveTelemetry.wave,
		domains = domains,
		totalHp = activeWaveTelemetry.totalHp or 0,
		count = activeWaveTelemetry.count or 0,
		livesBefore = activeWaveTelemetry.livesBefore or lives,
		livesAfter = lives,
		leakedByDef = activeWaveTelemetry.leakedByDef or {},
		durationSec = durSec,
		metalTotal = metalTotal,
	}
end

-- Freeze the recap before the engine cleans up towers, including sold ones.
local function publishRecap(td, frame)
	if td.versus or not spSetGameRulesParam then return end
	local rows, leaders, leaks = {}, {}, {}
	local totalDamage = 0
	for id, entry in pairs(td.GetTowerTelemetrySummary()) do
		if entry.totalDamage > 0 then
			totalDamage = totalDamage + entry.totalDamage
			entry.id = id
			rows[#rows+1] = entry
		end
	end
	table.sort(rows, function(a,b)
		if a.totalDamage == b.totalDamage then return a.id < b.id end
		return a.totalDamage > b.totalDamage
	end)
	for i = 1, mathMin(#rows, 4) do
		local e = rows[i]
		leaders[i] = table.concat({ '[', jsonEscape(e.id), ',', jsonNumber(e.built), ',',
			jsonNumber(e.totalKills), ',', jsonNumber(e.totalDamage), ',',
			jsonNumber(e.towerWaves), ',', jsonNumber(e.metalWaves), ']' })
	end
	local last = telemetryWaves[#telemetryWaves]
	for id,n in pairs(last and last.leakedByDef or {}) do
		local def = td.catalog.creepsByDef[id]
		leaks[#leaks+1] = (def and def.name or id) .. " x" .. n
	end
	table.sort(leaks)
	local metal = Spring.GetTeamResources(td.playerTeam or 0,"metal") or 0
	spSetGameRulesParam("td_recap", table.concat({ '{"seconds":', jsonNumber(mathFloor(frame/SIM_FPS)),
		',"metal":', jsonNumber(mathFloor(metal)), ',"leaks":', jsonEscape(table.concat(leaks, "   ")),
		',"totalDamage":', jsonNumber(totalDamage),
		',"leaders":[', table.concat(leaders, ","), ']}' }), PUBLIC_PARAM)
end

local function emitTdTelemetry(curFrame, outcomeStr)
	publishRecap(getTD(), curFrame)
	if not (GG and GG.WR_EmitTelemetry) then
		return
	end
	local td = getTD()
	local f = mathMax(0, mathFloor(tonumber(curFrame) or 0))
	local wavesPayload = (GG.WR_JsonArray and GG.WR_JsonArray(telemetryWaves)) or telemetryWaves
	local towersPayload = (td.GetTowerTelemetrySummary and td.GetTowerTelemetrySummary()) or {}
	local abilitiesPayload = (td.GetAbilityTelemetryCounts and td.GetAbilityTelemetryCounts()) or { empCasts = 0, junoCasts = 0 }
	local payload = {
		gameMode = "td",
		gameFrame = f,
		durationSec = mathFloor(f / SIM_FPS),
		outcome = outcomeStr,
		waveReached = currentWave,
		livesRemaining = lives,
		waves = wavesPayload,
		towers = towersPayload,
		abilities = abilitiesPayload,
	}
	if td.versus then
		payload.variant = "versus"
		payload.sabotage = td.sabotage
		payload.laneResults = td.Standings(td)
		payload.winnerLane = td.winnerLane
		local winner = td.lanes[td.winnerLane]
		if winner then payload.winner = winner.playerName end
	end
	GG.WR_EmitTelemetry(payload)
end

--------------------------------------------------------------------------------
-- Wave Generator & Escalating Survival Balance
--------------------------------------------------------------------------------
local function computeWaveHpMult(wave, diffHpMult, lateGrowth)
	local w = mathMax(1, mathFloor(wave))
	local mult
	if w <= 5 then
		mult = 1.14 ^ (w - 1)
	elseif w <= 10 then
		mult = (1.14 ^ 4) * (1.18 ^ (w - 5))
	elseif w <= 15 then
		mult = (1.14 ^ 4) * (1.18 ^ 5) * (1.14 ^ (w - 10))
	elseif w <= 25 then
		mult = (1.14 ^ 4) * (1.18 ^ 5) * (1.14 ^ 5) * (1.185 ^ (w - 15))
	elseif w <= 30 then
		mult = (1.14 ^ 4) * (1.18 ^ 5) * (1.14 ^ 5) * (1.185 ^ 10) * (1.09 ^ (w - 25))
	else
		-- Endless waves (31+): steady HP ramp combined with dense hordes eventually overwhelms fixed arenas
		mult = (1.14 ^ 4) * (1.18 ^ 5) * (1.14 ^ 5) * (1.185 ^ 10) * (1.09 ^ 5) * ((lateGrowth or 1.16) ^ (w - 30))
	end
	return mult * (diffHpMult or 1.0)
end

local function computeWaveCountMult(wave)
	local w = mathMax(1, mathFloor(wave))
	if w <= 9 then
		return 1.0
	elseif w <= 15 then
		-- Smooth ramp from 1.0x (W9) to ~1.36x (W15)
		return 1.0 + (w - 9) * 0.06
	elseif w <= 30 then
		-- Shift late-wave scaling into larger hordes: ~1.91x (W20), ~2.46x (W25), ~3.01x (W30)
		return 1.36 + (w - 15) * 0.11
	else
		return mathMin(4.5, 3.01 + (w - 30) * 0.14)
	end
end

local function computeWaveBountyMult(wave, diffBountyMult)
	local w = mathMax(1, mathFloor(wave))
	local mult
	if w <= 10 then
		-- Gentle early ramp: 1.00 (W1) -> 1.45 (W10)
		mult = 1.0 + (w - 1) * 0.05
	elseif w <= 20 then
		-- Decoupled from computeWaveCountMult so horde growth doesn't explode metal: 1.45 (W10) -> 1.75 (W20)
		mult = 1.45 + (w - 10) * 0.03
	elseif w <= 30 then
		-- 1.75 (W20) -> 2.00 (W30)
		mult = 1.75 + (w - 20) * 0.025
	else
		-- Endless waves (31+): gentle sub-linear cap
		mult = mathMin(2.60, 2.00 + (w - 30) * 0.02)
	end
	return mult * (diffBountyMult or 1.0)
end

local function computeWaveSpeedMult(wave)
	local w = mathMax(1, mathFloor(wave))
	if w <= 15 then
		return 1.0
	end
	return 1.0 + mathMin(0.65, (w - 15) * 0.025)
end

local function getSortedDomainPool(catalog, domain)
	if not catalog then
		return {}
	end
	local enabled = catalog.enabledDomains or {}
	local rawPool
	if enabled[domain] and catalog.creepsByDomain and catalog.creepsByDomain[domain] and #catalog.creepsByDomain[domain] > 0 then
		rawPool = catalog.creepsByDomain[domain]
	elseif catalog.creepsByDomain and catalog.creepsByDomain.standard and #catalog.creepsByDomain.standard > 0 then
		rawPool = catalog.creepsByDomain.standard
	else
		rawPool = catalog.creepList or {}
	end

	local pool = {}
	for i = 1, #rawPool do
		local c = rawPool[i]
		-- Only include creeps whose UnitDef actually exists (or all in offline tests)
		if not UnitDefNames or UnitDefNames[c.id] then
			-- Prevent higher-priority special domains (boss/air/stealth) from leaking into
			-- unrelated wave slots (e.g. Titan boss or Roughneck gunship spawning in Armored).
			local exclude = false
			if domain ~= "boss" and domain ~= "air" and hasDomain(c.domains, "boss") then
				exclude = true
			elseif domain ~= "air" and hasDomain(c.domains, "air") then
				exclude = true
			elseif domain ~= "stealth" and hasDomain(c.domains, "stealth") then
				exclude = true
			end
			if not exclude then
				pool[#pool + 1] = c
			end
		end
	end
	if #pool == 0 then
		for i = 1, #rawPool do
			local c = rawPool[i]
			if not UnitDefNames or UnitDefNames[c.id] then
				pool[#pool + 1] = c
			end
		end
	end
	if #pool == 0 then
		for i = 1, #rawPool do
			pool[#pool + 1] = rawPool[i]
		end
	end

	table.sort(pool, function(a, b)
		if (a.tier or 1) ~= (b.tier or 1) then
			return (a.tier or 1) < (b.tier or 1)
		end
		if (a.baseHp or 100) ~= (b.baseHp or 100) then
			return (a.baseHp or 100) < (b.baseHp or 100)
		end
		return tostring(a.id) < tostring(b.id)
	end)
	return pool
end

local function pickCreep(catalog, domain, preferredTier, waveNum)
	local pool = getSortedDomainPool(catalog, domain)
	if #pool == 0 then
		return nil
	end
	local best = pool[1]
	local bestDiff = mathAbs((best.tier or 1) - preferredTier)
	for i = 2, #pool do
		local c = pool[i]
		local d = mathAbs((c.tier or 1) - preferredTier)
		if d < bestDiff or (d == bestDiff and ((waveNum or 1) % 2 == 0)) then
			best = c
			bestDiff = d
		end
	end
	return best
end

local function isDomainEnabled(catalog, domain)
	return catalog and catalog.enabledDomains and catalog.enabledDomains[domain] == true
		and catalog.creepsByDomain and catalog.creepsByDomain[domain]
		and #catalog.creepsByDomain[domain] > 0
end

local function getWaveBlueprint(wave, catalog)
	local hasSwarm = isDomainEnabled(catalog, "swarm")
	local hasFast = isDomainEnabled(catalog, "fast")
	local hasArmored = isDomainEnabled(catalog, "armored")
	local hasStealth = isDomainEnabled(catalog, "stealth")
	local hasAir = isDomainEnabled(catalog, "air")
	local hasBoss = isDomainEnabled(catalog, "boss")

	if wave == 1 then
		return "Opening Vanguard", {
			{ domain = "standard", tier = 1, count = 10, stagger = 16 },
		}
	elseif wave == 2 then
		return "Infantry Push", {
			{ domain = "standard", tier = 1, count = 14, stagger = 14 },
		}
	elseif wave == 3 then
		if hasSwarm then
			return "Swarm Rush", {
				{ domain = "swarm", tier = 1, count = 24, stagger = 8 },
			}
		end
		return "Double Column", {
			{ domain = "standard", tier = 1, count = 18, stagger = 12 },
		}
	elseif wave == 4 then
		if hasFast then
			return "Fast Raiders", {
				{ domain = "fast", tier = 2, count = 12, stagger = 12 },
			}
		end
		return "Medium March", {
			{ domain = "standard", tier = 2, count = 12, stagger = 14 },
		}
	elseif wave == 5 then
		return "Mixed Battalion", {
			{ domain = "standard", tier = 2, count = 10, stagger = 14 },
			{ domain = "standard", tier = 1, count = 10, stagger = 10 },
		}
	elseif wave == 6 then
		if hasArmored then
			return "Armored Advance", {
				{ domain = "armored", tier = 3, count = 5, stagger = 24 },
				{ domain = "standard", tier = 2, count = 6, stagger = 14 },
			}
		end
		return "Heavy Infantry", {
			{ domain = "standard", tier = 3, count = 12, stagger = 14 },
		}
	elseif wave == 7 then
		if hasStealth then
			return "Stealth Infiltrators", {
				{ domain = "stealth", tier = 2, count = 10, stagger = 15 },
			}
		end
		return "Flanking Squad", {
			{ domain = hasFast and "fast" or "standard", tier = 2, count = 16, stagger = 11 },
		}
	elseif wave == 8 then
		if hasAir then
			return "Air Raid", {
				{ domain = "air", tier = 1, count = 10, stagger = 14 },
			}
		end
		return "Mechanized Push", {
			{ domain = "standard", tier = 3, count = 14, stagger = 13 },
		}
	elseif wave == 9 then
		return "Combined Offensive", {
			{ domain = "standard", tier = 3, count = 10, stagger = 13 },
			{ domain = hasFast and "fast" or "standard", tier = 2, count = 10, stagger = 10 },
		}
	elseif wave == 10 then
		if hasBoss then
			return "Boss: Titan Dreadnought", {
				{ domain = "boss", tier = 4, count = 1, stagger = 40 },
				{ domain = "standard", tier = 2, count = 8, stagger = 14 },
			}
		end
		return "Heavy Breakthrough", {
			{ domain = hasArmored and "armored" or "standard", tier = 4, count = 8, stagger = 18 },
		}
	elseif wave == 11 then
		return "Swarm Surge", {
			{ domain = hasSwarm and "swarm" or "standard", tier = 1, count = 36, stagger = 7 },
			{ domain = hasFast and "fast" or "standard", tier = 2, count = 10, stagger = 10 },
		}
	elseif wave == 12 then
		if hasAir then
			return "Gunship Squadron", {
				{ domain = "air", tier = 2, count = 10, stagger = 14 },
				{ domain = "air", tier = 3, count = 5, stagger = 18 },
			}
		end
		return "Tank Platoon", {
			{ domain = "standard", tier = 4, count = 12, stagger = 14 },
		}
	elseif wave == 13 then
		if hasStealth then
			return "Shadow Raiders", {
				{ domain = "stealth", tier = 3, count = 10, stagger = 13 },
				{ domain = "stealth", tier = 2, count = 8, stagger = 13 },
			}
		end
		return "Blitz Column", {
			{ domain = hasFast and "fast" or "standard", tier = 2, count = 20, stagger = 9 },
		}
	elseif wave == 14 then
		return "Armored Column", {
			{ domain = hasArmored and "armored" or "standard", tier = 3, count = 8, stagger = 18 },
			{ domain = hasArmored and "armored" or "standard", tier = 4, count = 5, stagger = 22 },
		}
	elseif wave == 15 then
		if hasBoss then
			local specs = {
				{ domain = "boss", tier = 5, count = 1, stagger = 45 },
			}
			if hasAir then
				specs[#specs + 1] = { domain = "air", tier = 4, count = 1, stagger = 35 }
			end
			specs[#specs + 1] = { domain = "standard", tier = 4, count = 8, stagger = 15 }
			return "Boss: Juggernaut Assault", specs
		end
		return "Elite Siege Line", {
			{ domain = hasArmored and "armored" or "standard", tier = 4, count = 12, stagger = 16 },
		}
	elseif wave <= 30 then
		local idx = wave - 15
		if wave == 20 then
			local specs = {
				{ domain = hasBoss and "boss" or "armored", tier = 4, count = 2, stagger = 45 },
			}
			if hasAir then
				specs[#specs + 1] = { domain = "air", tier = 4, count = 2, stagger = 35 }
			end
			specs[#specs + 1] = { domain = "standard", tier = 4, count = 10, stagger = 14 }
			return "Double Boss Onslaught", specs
		elseif wave == 25 then
			return "Dreadnought Vanguard", {
				{ domain = hasBoss and "boss" or "armored", tier = 5, count = 2, stagger = 48 },
				{ domain = hasArmored and "armored" or "standard", tier = 4, count = 10, stagger = 16 },
			}
		elseif wave == 30 then
			local specs = {
				{ domain = hasBoss and "boss" or "armored", tier = 5, count = 3, stagger = 45 },
			}
			if hasAir then
				specs[#specs + 1] = { domain = "air", tier = 4, count = 3, stagger = 35 }
			end
			specs[#specs + 1] = { domain = hasArmored and "armored" or "standard", tier = 4, count = 12, stagger = 15 }
			return "Final Boss Armada", specs
		elseif (idx % 5) == 1 then
			return "Stealth & Fast Rush", {
				{ domain = hasStealth and "stealth" or "standard", tier = 3, count = 12 + mathFloor(idx * 0.5), stagger = 11 },
				{ domain = hasFast and "fast" or "standard", tier = 2, count = 14 + mathFloor(idx * 0.5), stagger = 9 },
			}
		elseif (idx % 5) == 2 then
			return "Air & Armor Pincer", {
				{ domain = hasAir and "air" or "standard", tier = 3, count = 10 + mathFloor(idx * 0.4), stagger = 14 },
				{ domain = hasArmored and "armored" or "standard", tier = 4, count = 8 + mathFloor(idx * 0.4), stagger = 18 },
			}
		elseif (idx % 5) == 3 then
			return "Mega Swarm Siege", {
				{ domain = hasSwarm and "swarm" or "standard", tier = 1, count = mathMin(50, 38 + idx), stagger = 6 },
				{ domain = "standard", tier = 4, count = 12, stagger = 13 },
			}
		else
			return "Cloaked Heavy Strike", {
				{ domain = hasStealth and "stealth" or "standard", tier = 3, count = 14 + mathFloor(idx * 0.5), stagger = 11 },
				{ domain = hasArmored and "armored" or "standard", tier = 4, count = 9 + mathFloor(idx * 0.4), stagger = 17 },
			}
		end
	else
		-- Endless waves (31+): relentless scaling guaranteed to overwhelm fixed arenas
		local over = wave - 30
		local mod5 = wave % 5
		if mod5 == 0 then
			local bossCount = mathMin(8, 3 + mathFloor(over / 5))
			local specs = {
				{ domain = hasBoss and "boss" or "armored", tier = 5, count = bossCount, stagger = 38 },
			}
			if hasAir then
				specs[#specs + 1] = { domain = "air", tier = 4, count = mathMin(6, 2 + mathFloor(over / 6)), stagger = 30 }
			end
			specs[#specs + 1] = { domain = hasArmored and "armored" or "standard", tier = 4, count = 12, stagger = 14 }
			return "Endless Boss Wave " .. tostring(wave), specs
		elseif mod5 == 1 then
			return "Endless Phantom Blitz", {
				{ domain = hasStealth and "stealth" or "standard", tier = 3, count = mathMin(28, 18 + mathFloor(over * 0.4)), stagger = 9 },
				{ domain = hasFast and "fast" or "standard", tier = 2, count = mathMin(28, 18 + mathFloor(over * 0.4)), stagger = 8 },
			}
		elseif mod5 == 2 then
			return "Endless Sky Armada", {
				{ domain = hasAir and "air" or "standard", tier = 3, count = mathMin(16, 10 + mathFloor(over * 0.2)), stagger = 14 },
				{ domain = hasAir and "air" or "standard", tier = 4, count = mathMin(5, 2 + mathFloor(over / 6)), stagger = 28 },
			}
		elseif mod5 == 3 then
			return "Endless Iron Phalanx", {
				{ domain = hasBoss and "boss" or "armored", tier = 4, count = mathMin(4, 1 + mathFloor(over / 8)), stagger = 40 },
				{ domain = hasArmored and "armored" or "standard", tier = 4, count = mathMin(22, 14 + mathFloor(over * 0.3)), stagger = 14 },
			}
		else
			return "Endless All-Domain Surge", {
				{ domain = hasBoss and "boss" or "armored", tier = 4, count = mathMin(4, 1 + mathFloor(over / 8)), stagger = 38 },
				{ domain = hasStealth and "stealth" or "standard", tier = 3, count = 14, stagger = 10 },
				{ domain = hasAir and "air" or "standard", tier = 3, count = 12, stagger = 12 },
				{ domain = hasArmored and "armored" or "standard", tier = 4, count = 10, stagger = 15 },
			}
		end
	end
end

-- Preview a complete family at the same per-body rounding and depth cap used by UnitDestroyed.
local function familyPreview(catalog, root, hpMult, bountyMult)
	local hp, reward, copies, totalBodies = 0, 0, 1, 0
	local children, seen = {}, {}
	local def = root
	local depth = 0
	while def and not seen[def.id] do
		seen[def.id] = true
		totalBodies = totalBodies + copies
		hp = hp + copies * mathMax(20, mathFloor(def.baseHp * hpMult + 0.5))
		reward = reward + copies * mathMax(1, mathFloor(def.baseBounty * bountyMult + 0.5))
		if not def.splitInto or depth >= MAX_SPLIT_DEPTH then break end
		depth = depth + 1
		copies = copies * def.splitInto.count
		def = catalog.creepsByDef[def.splitInto.unitId]
		if def then children[#children + 1] = copies .. "x " .. def.name end
	end
	return hp, reward, table.concat(children, " > "), mathMax(1, totalBodies)
end

local function buildWavePlan(wave)
	local td = getTD()
	local catalog = td.catalog
	if not catalog then
		return nil
	end

	local diff = catalog.difficulty or { hpMult = 1.0, bountyMult = 1.0 }
	local balance = catalog.classicBalance
	local hpMult = computeWaveHpMult(wave, diff.hpMult, balance and balance.lateGrowth)
	local countMult = computeWaveCountMult(wave)
	local bountyMult = computeWaveBountyMult(wave, diff.bountyMult)
	if balance and wave >= 20 and wave <= 30 then
		bountyMult = bountyMult * balance.midBounty
	end
	local speedMult = computeWaveSpeedMult(wave)

	local title, specs = getWaveBlueprint(wave, catalog)
	local entries = {}
	local domainSet = {}
	local domainList = {}
	local totalHp = 0
	local bountyTotal, parentBounty = 0, 0

	for i = 1, #specs do
		local spec = specs[i]
		local creepDef = pickCreep(catalog, spec.domain, spec.tier, wave)
		if creepDef then
			local baseCount = mathMax(1, mathFloor(spec.count))
			local _, _, _, familyBodies = familyPreview(catalog, creepDef, hpMult, bountyMult)
			local isBossSpec = (spec.domain == "boss") or hasDomain(creepDef.domains, "boss")
			-- Bosses scale count more moderately; splitting packs dampen count growth to avoid body lag
			local effCountMult = countMult
			if isBossSpec then
				effCountMult = 1.0 + (countMult - 1.0) * 0.5
			end
			if familyBodies > 1 then
				effCountMult = 1.0 + (effCountMult - 1.0) / math.sqrt(familyBodies)
			end
			local maxBodiesCap = isBossSpec and 24 or 110
			local maxParentsForCap = mathMax(baseCount, mathFloor(maxBodiesCap / familyBodies))
			local count = mathMin(maxParentsForCap, mathMax(1, mathFloor(baseCount * effCountMult + 0.5)))

			-- Gradually trade health for ground units without multiplying the group's reward.
			local entryBountyMult = bountyMult
			if balance and wave > 30 and not isBossSpec and not hasDomain(creepDef.domains, "air") then
				local growth = mathMin(0.10, (wave - 30) * 0.01)
				local larger = mathMin(maxParentsForCap, mathFloor(count * (1 + growth) + 0.5))
				entryBountyMult = bountyMult * count / larger
				count = larger
			end

			-- Compensate damped splitting packs with a modest HP boost so total wave pressure stays consistent
			local entryHpMult = hpMult
			if familyBodies > 1 and effCountMult < countMult and countMult > 1.0 then
				local ratio = countMult / mathMax(1.0, count / baseCount)
				entryHpMult = hpMult * (ratio ^ 0.65)
			end

			local hp = mathMax(20, mathFloor((creepDef.baseHp or 100) * entryHpMult + 0.5))
			local bounty = mathMax(1, mathFloor((creepDef.baseBounty or 8) * entryBountyMult + 0.5))
			local domains = creepDef.domains or { "standard" }
			local familyHp, familyBounty, children = familyPreview(catalog, creepDef, entryHpMult, entryBountyMult)
			if i == 1 and catalog.creepPack == "skyfair" then
				title = creepDef.name .. (spec.domain == "boss" and " Parade" or " Run")
			end

			local baseStagger = spec.stagger or 14
			local scaledStagger = mathMax(4, mathFloor(baseStagger / (mathMax(1.0, count / baseCount) ^ 0.65) + 0.5))

			entries[#entries + 1] = {
				defName = creepDef.id,
				name = creepDef.name or creepDef.id,
				count = count,
				hp = hp,
				hpMult = entryHpMult,
				bountyMult = entryBountyMult,
				bounty = bounty,
				domains = domains,
				children = children,
				stagger = scaledStagger,
				creepDef = creepDef,
			}

			totalHp = totalHp + familyHp * count
			bountyTotal = bountyTotal + familyBounty * count
			parentBounty = parentBounty + bounty * count
			for j = 1, #domains do
				local d = domains[j]
				if not domainSet[d] then
					domainSet[d] = true
					domainList[#domainList + 1] = d
				end
			end
		end
	end

	return {
		wave = wave,
		title = title,
		domains = domainList,
		totalHp = totalHp,
		bountyTotal = bountyTotal,
		parentBounty = parentBounty,
		hpMult = hpMult,
		countMult = countMult,
		bountyMult = bountyMult,
		speedMult = speedMult,
		entries = entries,
	}
end

local function encodeWavePlanJson(plan)
	if not plan then
		return "{}"
	end
	local entryParts = {}
	for i = 1, #plan.entries do
		local e = plan.entries[i]
		entryParts[#entryParts + 1] = table.concat({
			"{",
			'"defName":', jsonEscape(e.defName), ",",
			'"name":', jsonEscape(e.name), ",",
			'"count":', jsonNumber(e.count), ",",
			'"hp":', jsonNumber(e.hp), ",",
			'"children":', jsonEscape(e.children or ""), ",",
			'"domains":', jsonStringArray(e.domains),
			"}",
		})
	end
	return table.concat({
		"{",
		'"wave":', jsonNumber(plan.wave), ",",
		'"title":', jsonEscape(plan.title), ",",
		'"domains":', jsonStringArray(plan.domains), ",",
		'"totalHp":', jsonNumber(plan.totalHp), ",",
		'"bountyTotal":', jsonNumber(plan.bountyTotal), ",",
		'"entries":[', table.concat(entryParts, ","), "]",
		"}",
	})
end

local function publishNextWavePreview(waveNum)
	if totalWaves > 0 and waveNum > totalWaves then
		nextWavePlan = nil
		if spSetGameRulesParam then
			spSetGameRulesParam("td_next_wave_json", "{}", PUBLIC_PARAM)
		end
		return
	end
	nextWavePlan = buildWavePlan(waveNum)
	if spSetGameRulesParam then
		spSetGameRulesParam("td_next_wave_json", encodeWavePlanJson(nextWavePlan), PUBLIC_PARAM)
	end
end

--------------------------------------------------------------------------------
-- Creep Spawning & Waypoint Navigation
--------------------------------------------------------------------------------
local function readEngineBaseSpeed(unitID, isAir, fallbackSpeed)
	if Spring.GetUnitMoveTypeData then
		local ok, data = pcall(Spring.GetUnitMoveTypeData, unitID)
		if ok and type(data) == "table" and tonumber(data.maxSpeed) and tonumber(data.maxSpeed) > 0 then
			return tonumber(data.maxSpeed)
		end
	end
	return fallbackSpeed or 70
end

local function applyEngineSpeed(unitID, isAir, targetSpeed)
	if not Spring.MoveCtrl or not targetSpeed or targetSpeed <= 0 then
		return
	end
	local mtName = nil
	if Spring.GetUnitMoveTypeData then
		local ok, data = pcall(Spring.GetUnitMoveTypeData, unitID)
		if ok and type(data) == "table" then
			mtName = data.name
		end
	end
	local payload = { maxSpeed = targetSpeed, maxWantedSpeed = targetSpeed }
	if mtName == "gunship" and Spring.MoveCtrl.SetGunshipMoveTypeData then
		pcall(Spring.MoveCtrl.SetGunshipMoveTypeData, unitID, payload)
	elseif (mtName == "air" or isAir) and Spring.MoveCtrl.SetAirMoveTypeData then
		pcall(Spring.MoveCtrl.SetAirMoveTypeData, unitID, payload)
	elseif Spring.MoveCtrl.SetGroundMoveTypeData then
		pcall(Spring.MoveCtrl.SetGroundMoveTypeData, unitID, payload)
	end
end

local function spawnCreepEntry(entry)
	local td = getTD()
	local arena = td.arena
	if not arena or not arena.lanes or td.gameOver then
		return nil
	end

	local defender = td.lanes and td.lanes[entry.laneId]
	if defender and defender.lives <= 0 then return nil end
	local lane = arena.lanes[entry.laneId]
	if not lane or not lane.waypoints or #lane.waypoints == 0 then
		return nil
	end

	local ud = UnitDefNames and UnitDefNames[entry.defName]
	if not ud or not ud.id then
		return nil
	end

	local isAir = ud.canFly == true
	local sx = entry.overrideX or lane.spawn.x
	local sz = entry.overrideZ or lane.spawn.z
	if entry.jitterX then
		sx = sx + entry.jitterX
	end
	if entry.jitterZ then
		sz = sz + entry.jitterZ
	end
	local sy = (spGetGroundHeight and spGetGroundHeight(sx, sz)) or arena.baseH or 0

	local wpIndex = entry.wpIndex or ((#lane.waypoints >= 2) and 2 or 1)
	if wpIndex > #lane.waypoints then
		wpIndex = #lane.waypoints
	end
	local targetWp = lane.waypoints[wpIndex]
	local facing = facingFromDir(targetWp.x - sx, targetWp.z - sz)

	local creepTeam = td.creepTeam or 1
	td.spawningTdUnit = true
	local unitID = spCreateUnit(ud.id, sx, sy, sz, facing, creepTeam, false)
	td.spawningTdUnit = false
	if not unitID then
		return nil
	end

	-- Apply scaled HP
	local scaledHp = mathMax(20, mathFloor((entry.hp or 100) + 0.5))
	if spSetUnitMaxHealth then
		spSetUnitMaxHealth(unitID, scaledHp)
	end
	if spSetUnitHealth then
		spSetUnitHealth(unitID, scaledHp)
	end

	-- Read exact native engine speed and apply wave speed scaling cleanly
	local nativeBase = readEngineBaseSpeed(unitID, isAir, (entry.creepDef and entry.creepDef.baseSpeed) or ud.speed or 70)
	local speedMult = entry.speedMult or 1.0
	local scaledSpeed = nativeBase * speedMult
	if speedMult > 1.001 then
		applyEngineSpeed(unitID, isAir, scaledSpeed)
	end

	-- Pacifist movement orders
	if spGiveOrderToUnit then
		if CMD_MOVE_STATE then
			spGiveOrderToUnit(unitID, CMD_MOVE_STATE, { 0 }, 0)
		end
		if CMD_FIRE_STATE then
			spGiveOrderToUnit(unitID, CMD_FIRE_STATE, { 0 }, 0)
		end
		if CMD_MOVE then
			local ty = (spGetGroundHeight and spGetGroundHeight(targetWp.x, targetWp.z)) or sy
			spGiveOrderToUnit(unitID, CMD_MOVE, { targetWp.x, ty, targetWp.z }, 0)
		end
	end

	local creepDef = entry.creepDef
	local domains = (creepDef and creepDef.domains) or { "standard" }
	local isStealth = hasDomain(domains, "stealth") or (ud.canCloak == true)
	local isBoss = hasDomain(domains, "boss")

	local meta = {
		unitID = unitID,
		defName = entry.defName,
		name = (creepDef and creepDef.name) or entry.defName,
		creepDef = creepDef,
		domains = domains,
		laneId = entry.laneId,
		senderId = entry.senderId,
		wpIndex = wpIndex,
		bounty = entry.bounty or (creepDef and creepDef.baseBounty) or 8,
		livesCost = (creepDef and creepDef.livesCost) or 1,
		hpMult = entry.hpMult or 1.0,
		bountyMult = entry.bountyMult or 1.0,
		speedMult = speedMult,
		baseSpeed = scaledSpeed,
		isAir = isAir,
		isStealth = isStealth,
		isBoss = isBoss,
		leaked = false,
		splitDepth = entry.splitDepth or 0,
		lastX = sx,
		lastZ = sz,
		-- Check mirrored spawns together, independent of engine unit IDs.
		navBucket = (defender and entry.frame or unitID) % NAV_BUCKET_COUNT,
		stallTicks = 0,
	}

	creeps[unitID] = meta
	if defender then
		defender.units[unitID] = true
		defender.activeCreeps = defender.activeCreeps + 1
		spSetUnitRulesParam(unitID, "td_lane", defender.id, PUBLIC_PARAM)
		if entry.senderId then spSetUnitRulesParam(unitID, "td_sabotage_sender", entry.senderId, PUBLIC_PARAM) end
	end
	activeCreepCount = activeCreepCount + 1

	if spSetUnitRulesParam then
		spSetUnitRulesParam(unitID, "td_creep_wave", currentWave, PUBLIC_PARAM)
		spSetUnitRulesParam(unitID, "td_creep_bounty", meta.bounty, PUBLIC_PARAM)
		spSetUnitRulesParam(unitID, "td_creep_boss", isBoss and 1 or 0, PUBLIC_PARAM)
	end

	if isStealth and td.RegisterStealthCreep then
		td.RegisterStealthCreep(unitID)
	end

	return unitID
end

local function triggerDefeat(curFrame)
	local td = getTD()
	if td.gameOver then
		return
	end
	state = "DEFEAT"
	td.gameOver = true
	prepRemainingFrames = 0
	spawnQueue = {}

	if spSetGameRulesParam then
		spSetGameRulesParam("td_state", state, PUBLIC_PARAM)
		spSetGameRulesParam("td_prep_remaining_frames", 0, PUBLIC_PARAM)
	end

	-- Silently clear remaining creeps so arena freezes cleanly
	local toDestroy = {}
	for uid, meta in pairs(creeps) do
		meta.leaked = true
		toDestroy[#toDestroy + 1] = uid
	end
	for i = 1, #toDestroy do
		if isUnitAlive(toDestroy[i]) and spDestroyUnit then
			spDestroyUnit(toDestroy[i], false, true)
		end
	end
	updateCreepsAliveParam()

	local survived = mathMax(0, currentWave - 1)
	emitEvent("defeat", "DEFEAT on Wave " .. tostring(currentWave) .. "! Survived " .. tostring(survived) .. " waves.")
	finalizeActiveWaveTelemetry(curFrame)
	emitTdTelemetry(curFrame, "defeat")
	gameOverAtFrame = curFrame + GAME_OVER_DELAY_FRAMES
	gameOverWinnerAllyTeam = td.creepAllyTeam or 1
end

local function triggerVictory(curFrame)
	local td = getTD()
	if td.gameOver then
		return
	end
	state = "VICTORY"
	td.gameOver = true
	prepRemainingFrames = 0
	spawnQueue = {}

	if spSetGameRulesParam then
		spSetGameRulesParam("td_state", state, PUBLIC_PARAM)
		spSetGameRulesParam("td_prep_remaining_frames", 0, PUBLIC_PARAM)
	end

	emitEvent("victory", "VICTORY! Cleared all " .. tostring(totalWaves) .. " waves!")
	finalizeActiveWaveTelemetry(curFrame)
	emitTdTelemetry(curFrame, "victory")
	gameOverAtFrame = curFrame + GAME_OVER_DELAY_FRAMES
	gameOverWinnerAllyTeam = td.playerAllyTeam or 0
end

local function handleCreepLeak(unitID, meta, curFrame)
	if meta.leaked then
		return
	end
	meta.leaked = true

	local td = getTD()
	local cost = mathMax(1, mathFloor(meta.livesCost or 1))
	local defender = td.lanes and td.lanes[meta.laneId]
	if defender then
		lives = lives - mathMin(cost, defender.lives)
		td.SetLives(defender, defender.lives - cost)
		defender.leaks = defender.leaks + 1
		if meta.senderId then defender.sabotageLeaks = defender.sabotageLeaks + 1 end
		td.SetLaneParam(defender, "leaks", defender.leaks)
	else
		lives = mathMax(0, lives - cost)
	end
	if not meta.senderId and activeWaveTelemetry and not activeWaveTelemetry.recorded then
		local defKey = tostring(meta.defName or "unknown")
		activeWaveTelemetry.leakedByDef[defKey] = (activeWaveTelemetry.leakedByDef[defKey] or 0) + 1
		activeWaveTelemetry.livesAfter = lives
	end
	if spSetGameRulesParam then
		spSetGameRulesParam("td_lives", lives, PUBLIC_PARAM)
	end
	if td.RecordStatsLeak then
		td.RecordStatsLeak()
	end

	if spDestroyUnit and isUnitAlive(unitID) then
		spDestroyUnit(unitID, false, true)
	end

	if defender then
		emitEvent("leak", defender.playerName .. " leaked " .. meta.name .. " (" .. defender.lives .. " lives left)")
		return
	end
	emitEvent("leak", meta.name .. " leaked! (-" .. tostring(cost) .. " lives, " .. tostring(lives) .. " left)")

	if lives <= 0 then
		triggerDefeat(curFrame)
	end
end

local function updateCreepNavigation(unitID, meta, curFrame)
	if not isUnitAlive(unitID) or meta.leaked then
		return
	end
	local arena = getTD().arena
	local lane = arena and arena.lanes and arena.lanes[meta.laneId]
	if not lane or not lane.waypoints then
		return
	end

	local x, _, z = spGetUnitPosition(unitID)
	if not x or not z then
		return
	end

	-- Leak check against lane exit
	local exitRadius = meta.isAir and AIR_EXIT_RADIUS or GROUND_EXIT_RADIUS
	if distSq2D(x, z, lane.exit.x, lane.exit.z) <= (exitRadius * exitRadius) then
		handleCreepLeak(unitID, meta, curFrame)
		return
	end

	-- Advance waypoint index when within advance radius
	local wps = lane.waypoints
	local wpIndex = meta.wpIndex or 1
	local advRadius = meta.isAir and AIR_ADVANCE_RADIUS or GROUND_ADVANCE_RADIUS
	local advSq = advRadius * advRadius
	local advanced = false

	while wpIndex < #wps do
		local wp = wps[wpIndex]
		if distSq2D(x, z, wp.x, wp.z) <= advSq then
			wpIndex = wpIndex + 1
			advanced = true
		else
			break
		end
	end
	meta.wpIndex = wpIndex

	-- Anti-stall check (ignore while paralyzed by EMP)
	local movedSq = distSq2D(x, z, meta.lastX or x, meta.lastZ or z)
	meta.lastX = x
	meta.lastZ = z

	local isParalyzed = false
	if spGetUnitHealth then
		local _, maxHp, paralyzeDmg = spGetUnitHealth(unitID)
		if maxHp and paralyzeDmg and paralyzeDmg >= maxHp then
			isParalyzed = true
		end
	end

	local stalled = false
	if not isParalyzed and movedSq < 64 then
		meta.stallTicks = (meta.stallTicks or 0) + 1
		meta.hardStallTicks = (meta.hardStallTicks or 0) + 1
		if meta.stallTicks >= 2 then
			stalled = true
			meta.stallTicks = 0
		end
		-- Recover from rare knockback-onto-cliff/wall traps after ~5s immobile while unparalyzed
		if not meta.isAir and meta.hardStallTicks >= 10 and Spring.SetUnitPosition then
			local wp = wps[wpIndex]
			if wp then
				local dx = wp.x - x
				local dz = wp.z - z
				local dist = math.sqrt(dx * dx + dz * dz)
				if dist > 1 then
					local step = mathMin(96, dist)
					Spring.SetUnitPosition(unitID, x + (dx / dist) * step, z + (dz / dist) * step)
				end
			end
			meta.hardStallTicks = 0
			stalled = true
		end
	else
		meta.stallTicks = 0
		meta.hardStallTicks = 0
	end

	local qLen = 0
	if spGetUnitCommandCount then
		qLen = spGetUnitCommandCount(unitID) or 0
	elseif spGetCommandQueue then
		qLen = spGetCommandQueue(unitID, 0) or 0
	end
	if type(qLen) ~= "number" then
		qLen = 0
	end

	if (advanced or stalled or qLen == 0) and spGiveOrderToUnit and CMD_MOVE then
		local wp = wps[wpIndex]
		local wy = (spGetGroundHeight and spGetGroundHeight(wp.x, wp.z)) or 0
		spGiveOrderToUnit(unitID, CMD_MOVE, { wp.x, wy, wp.z }, 0)
	end
end

--------------------------------------------------------------------------------
-- Wave Lifecycle & Prep State Machine
--------------------------------------------------------------------------------
-- Count scheduled enemies too, so a pause between spawns cannot look like a clear.
-- Recount at most once per frame even when several enemies die together.
local function updateLaneCounts(td)
	if not laneCountsDirty then return end
	laneCountsDirty = false
	for _, lane in ipairs(td.lanes) do lane.remaining = lane.activeCreeps end
	for _, queue in ipairs({spawnQueue, raidQueue}) do
		for i = 1, #queue do
			local lane = td.lanes[queue[i].laneId]
			lane.remaining = lane.remaining + 1
		end
	end
	for _, lane in ipairs(td.lanes) do
		if lane.remaining ~= lane.publishedRemaining then
			td.SetLaneParam(lane, "enemies", lane.remaining)
			lane.publishedRemaining = lane.remaining
		end
	end
end

local function startNextWave(curFrame)
	local td = getTD()
	if td.gameOver then
		return false
	end

	refreshLaneIds()
	if #laneIds == 0 then
		return false
	end

	local nextNum = currentWave + 1
	if totalWaves > 0 and nextNum > totalWaves then
		return false
	end

	local plan = nextWavePlan
	if not plan or plan.wave ~= nextNum then
		plan = buildWavePlan(nextNum)
	end
	if not plan or #plan.entries == 0 then
		return false
	end

	td.BeginTowerWave(curFrame)
	currentWave = nextNum
	state = "WAVE_ACTIVE"
	prepRemainingFrames = 0
	waveAllDispatched = false

	local copies = td.versus and #laneIds or 1
	local waveCreepCount = 0
	for i = 1, #plan.entries do
		waveCreepCount = waveCreepCount + (plan.entries[i].count or 0)
	end
	local domainsCopy = {}
	if type(plan.domains) == "table" then
		for i = 1, #plan.domains do
			domainsCopy[i] = plan.domains[i]
		end
	end
	activeWaveTelemetry = {
		wave = currentWave,
		domains = domainsCopy,
		totalHp = (plan.totalHp or 0) * copies,
		count = waveCreepCount * copies,
		livesBefore = lives,
		livesAfter = lives,
		leakedByDef = {},
		startFrame = curFrame,
		recorded = false,
	}

	-- Schedule staggered spawns across all arena lanes
	local laneCursor = 0
	local laneNextFrame = {}
	for i = 1, #laneIds do
		laneNextFrame[laneIds[i]] = curFrame + 2
	end

	for i = 1, #plan.entries do
		local entry = plan.entries[i]
		local stagger = mathMax(4, mathFloor(entry.stagger or 14))
		for cIdx = 1, entry.count do
			-- One rotation per base creep in Versus, one lane per creep in co-op.
			for copy = 1, copies do
				laneCursor = laneCursor + 1
				local lid = laneIds[((laneCursor - 1) % #laneIds) + 1]
				local spawnFrame = laneNextFrame[lid]
				laneNextFrame[lid] = spawnFrame + stagger
				spawnQueue[#spawnQueue + 1] = {
					frame = spawnFrame,
					laneId = lid,
					defName = entry.defName,
					hp = entry.hp,
					bounty = entry.bounty,
					hpMult = entry.hpMult or plan.hpMult,
					bountyMult = entry.bountyMult or plan.bountyMult,
					speedMult = plan.speedMult,
					creepDef = entry.creepDef,
					jitterX = ((cIdx % 3) - 1) * 14,
					jitterZ = ((cIdx % 2) == 0) and 8 or -8,
				}
			end
		end
	end
	if td.versus then td.ScheduleOrders(td, raidQueue, plan, curFrame) end

	if spSetGameRulesParam then
		spSetGameRulesParam("td_state", state, PUBLIC_PARAM)
		spSetGameRulesParam("td_wave", currentWave, PUBLIC_PARAM)
		spSetGameRulesParam("td_prep_remaining_frames", 0, PUBLIC_PARAM)
	end
	updateCreepsAliveParam()

	if td.versus then updateLaneCounts(td) end

	-- Immediately publish preview for the FOLLOWING wave so players can prepare counters
	publishNextWavePreview(currentWave + 1)

	emitEvent("wave_start", "Wave " .. tostring(currentWave) .. ": " .. plan.title)
	return true
end

local function waveClearBonus(td)
	local catalog = td.catalog
	local diffBounty = (catalog and catalog.difficulty and catalog.difficulty.bountyMult) or 1.0
	local baseClear
	if currentWave <= 10 then
		baseClear = 50 + currentWave * 18
	elseif currentWave <= 20 then
		baseClear = 230 + (currentWave - 10) * 12
	else
		baseClear = mathMin(650, 350 + (currentWave - 20) * 12)
	end
	local clearBonus = mathFloor(baseClear * diffBounty + 0.5)
	return clearBonus
end

local function rewardClearedLanes(td)
	for _, lane in ipairs(td.lanes) do
		if lane.lives > 0 and lane.wavesSurvived < currentWave and lane.remaining == 0 then
			local bonus = waveClearBonus(td)
			lane.wavesSurvived = currentWave
			td.SetLaneParam(lane, "waves_survived", currentWave)
			td.ChangeMetal(lane, bonus)
			td.AddMetalEarned(bonus)
		end
	end
end

local function enterPrepAfterWave(curFrame)
	local td = getTD()
	local clearBonus = waveClearBonus(td)
	if not td.versus and clearBonus > 0 and spAddTeamResource then
		spAddTeamResource(td.playerTeam or 0, "metal", clearBonus)
		if td.AddMetalEarned then
			td.AddMetalEarned(clearBonus)
		end
	end

	finalizeActiveWaveTelemetry(curFrame)

	if totalWaves > 0 and currentWave >= totalWaves then
		triggerVictory(curFrame)
		return
	end

	emitTdTelemetry(curFrame, nil)

	state = "PREP"
	if prepMode == "manual" then
		prepRemainingFrames = 0
	elseif prepMode == "auto" then
		prepRemainingFrames = AUTO_PREP_FRAMES
	else
		prepRemainingFrames = prepSeconds * SIM_FPS
	end

	if spSetGameRulesParam then
		spSetGameRulesParam("td_state", state, PUBLIC_PARAM)
		spSetGameRulesParam("td_prep_remaining_frames", prepRemainingFrames, PUBLIC_PARAM)
	end

	publishNextWavePreview(currentWave + 1)
	local reward = td.versus and "" or (" (+" .. tostring(clearBonus) .. " M)")
	emitEvent("wave_clear", "Wave " .. tostring(currentWave) .. " cleared!" .. reward)
end

local function sendWaveNow()
	local td = getTD()
	if td.versus or td.gameOver or state ~= "PREP" then
		return false, "not_in_prep"
	end

	local curFrame = (spGetGameFrame and spGetGameFrame()) or 0

	-- +5% early-send Metal bonus when sending early during Timed prep
	if prepMode == "timed" and prepRemainingFrames > SIM_FPS then
		local baseBounty = (nextWavePlan and nextWavePlan.parentBounty) or 200
		local earlyBonus = mathMax(10, mathFloor(baseBounty * 0.05 + 0.5))
		if spAddTeamResource then
			spAddTeamResource(td.playerTeam or 0, "metal", earlyBonus)
			if td.AddMetalEarned then
				td.AddMetalEarned(earlyBonus)
			end
		end
		emitEvent("early_bonus", "Early wave bonus: +" .. tostring(earlyBonus) .. " M")
	end

	local ok = startNextWave(curFrame)
	return ok, currentWave
end

local function setPrepMode(newMode)
	if getTD().versus then return false, "timed_only" end
	local m = tostring(newMode or "")
	if m ~= "timed" and m ~= "manual" and m ~= "auto" then
		return false, "invalid_prep_mode"
	end
	prepMode = m
	if spSetGameRulesParam then
		spSetGameRulesParam("td_prep_mode", prepMode, PUBLIC_PARAM)
	end

	if state == "PREP" then
		if prepMode == "manual" then
			prepRemainingFrames = 0
		elseif prepMode == "auto" then
			if prepRemainingFrames <= 0 or prepRemainingFrames > AUTO_PREP_FRAMES then
				prepRemainingFrames = AUTO_PREP_FRAMES
			end
		else
			if prepRemainingFrames <= 0 then
				prepRemainingFrames = prepSeconds * SIM_FPS
			end
		end
		if spSetGameRulesParam then
			spSetGameRulesParam("td_prep_remaining_frames", prepRemainingFrames, PUBLIC_PARAM)
		end
	end

	emitEvent("prep_mode", "Prep mode: " .. prepMode)
	return true
end

--------------------------------------------------------------------------------
-- Gadget Callins
--------------------------------------------------------------------------------
function gadget:Initialize()
	if not isTdModeEnabled() then
		gadgetHandler:RemoveGadget(self)
		return
	end

	active = true
	gameStarted = ((spGetGameFrame and spGetGameFrame()) or 0) > 0
	local modOpts = (spGetModOptions and spGetModOptions()) or {}
	local td = getTD()
	local catalog = td.catalog
	if not catalog then
		local catalogMod = VFS.Include("luarules/configs/zzz_td_catalog.lua")
		catalog = catalogMod.build(modOpts)
		td.catalog = catalog
	end

	if td.launchError then
		td.gameOver = true
		state = "DRAW"
		spSetGameRulesParam("td_state", state, PUBLIC_PARAM)
		gameOverAtFrame = GAME_OVER_DELAY_FRAMES
		return
	end
	totalWaves = (catalog.wavePreset and catalog.wavePreset.waves) or 30
	lives = mathMax(1, mathFloor(tonumber(modOpts.td_lives) or (catalog.difficulty and catalog.difficulty.lives) or 20))
	maxLives = lives
	if td.versus then
		totalWaves = 0
		lives = lives * #td.lanes
	end
	prepSeconds = mathMax(3, mathFloor(tonumber(modOpts.td_prep_seconds) or (td.versus and 8 or 20)))

	local rawPrepMode = td.versus and "timed" or tostring(modOpts.td_prep_mode or "timed")
	if rawPrepMode == "timed" or rawPrepMode == "manual" or rawPrepMode == "auto" then
		prepMode = rawPrepMode
	else
		prepMode = "timed"
	end

	if prepMode == "manual" then
		prepRemainingFrames = 0
	elseif prepMode == "auto" then
		prepRemainingFrames = AUTO_PREP_FRAMES
	else
		prepRemainingFrames = (td.versus and 20 or prepSeconds) * SIM_FPS
	end

	state = "PREP"
	currentWave = 0
	creeps = {}
	activeCreepCount = 0
	spawnQueue = {}
	telemetryWaves = {}
	activeWaveTelemetry = nil

	td.creeps = creeps
	td.SendWaveNow = sendWaveNow
	td.SetPrepMode = setPrepMode
	td.GetState = function()
		return state
	end
	td.GetWavePlan = buildWavePlan

	refreshLaneIds()

	if spSetGameRulesParam then
		spSetGameRulesParam("td_state", state, PUBLIC_PARAM)
		spSetGameRulesParam("td_wave", currentWave, PUBLIC_PARAM)
		spSetGameRulesParam("td_total_waves", totalWaves, PUBLIC_PARAM)
		spSetGameRulesParam("td_lives", lives, PUBLIC_PARAM)
		spSetGameRulesParam("td_max_lives", maxLives, PUBLIC_PARAM)
		spSetGameRulesParam("td_creeps_alive", 0, PUBLIC_PARAM)
		spSetGameRulesParam("td_prep_mode", prepMode, PUBLIC_PARAM)
		spSetGameRulesParam("td_prep_remaining_frames", prepRemainingFrames, PUBLIC_PARAM)
	end

	publishNextWavePreview(1)
end

function gadget:GameStart()
	if not active then
		return
	end
	gameStarted = true
	refreshLaneIds()
	publishNextWavePreview(1)
end

local function dispatch(queue, frame)
	local i, before = 1, #queue
	while i <= #queue do
		local item = queue[i]
		if item.frame <= frame then
			spawnCreepEntry(item)
			queue[i] = queue[#queue]
			queue[#queue] = nil
		else
			i = i + 1
		end
	end
	if before ~= #queue then updateCreepsAliveParam() end
end

local function clearLane(td, lane)
	td.CancelOrders(lane)
	for _, queue in ipairs({ spawnQueue, raidQueue }) do
		for i = #queue, 1, -1 do
			if queue[i].laneId == lane.id then
				queue[i] = queue[#queue]
				queue[#queue] = nil
			end
		end
	end
	local units = {}
	for uid in pairs(lane.units) do units[#units + 1] = uid end
	for _, uid in ipairs(units) do
		if isUnitAlive(uid) then spDestroyUnit(uid, false, true) end
	end
	updateCreepsAliveParam()
end

-- Collect the whole frame before assigning ranks. No awards, children or
-- additional leaks are generated when an eliminated lane is removed.
local drawDeadline
local function resolveEliminations(td, frame)
	local survivors, last, sum = 0, nil, 0
	for _, lane in ipairs(td.lanes) do
		if lane.lives > 0 then
			survivors = survivors + 1
			last = lane
			sum = sum + lane.lives
		end
	end
	if lives ~= sum then
		lives = sum
		spSetGameRulesParam("td_lives", lives, PUBLIC_PARAM)
	end
	for _, lane in ipairs(td.lanes) do
		if lane.lives == 0 and not lane.eliminatedFrame then
			lane.eliminatedFrame = frame
			td.SetLaneParam(lane, "eliminated_frame", frame)
			clearLane(td, lane)
		end
	end

	-- Native pathing and collisions can shift mirrored leaks by a few ticks.
	-- Remove defeated lanes immediately, but defer final places for one second.
	if survivors == 1 and state == "WAVE_ACTIVE" and activeCreepCount + #spawnQueue + #raidQueue > 0 then
		drawDeadline = drawDeadline or frame + SIM_FPS
		if frame < drawDeadline then return false end
	end
	for _, lane in ipairs(td.lanes) do
		if lane.eliminatedFrame and lane.placement == 0 then
			lane.placement = survivors + 1
			td.SetLaneParam(lane, "placement", lane.placement)
			emitEvent("eliminated", lane.playerName .. " finished in place " .. lane.placement)
		end
	end
	if survivors > 1 then return false end
	td.gameOver = true
	td.winnerLane = last and last.id or 0
	for uid in pairs(creeps) do
		if isUnitAlive(uid) then spGiveOrderToUnit(uid, CMD.STOP, {}, 0) end
	end
	if last then
		last.placement = 1
		td.SetLaneParam(last, "placement", 1)
		gameOverWinnerAllyTeam = td.playerAllyTeam
	end
	state = last and "VICTORY" or "DRAW"
	prepRemainingFrames = 0
	spawnQueue, raidQueue = {}, {}
	spSetGameRulesParam("td_winner_lane", td.winnerLane, PUBLIC_PARAM)
	spSetGameRulesParam("td_state", state, PUBLIC_PARAM)
	spSetGameRulesParam("td_prep_remaining_frames", 0, PUBLIC_PARAM)
	updateCreepsAliveParam()
	emitEvent("result", last and last.playerName .. " wins!" or "Draw! Final defenders tied for first.")
	finalizeActiveWaveTelemetry(frame)
	emitTdTelemetry(frame, last and "victory" or "draw")
	gameOverAtFrame = frame + GAME_OVER_DELAY_FRAMES
	return true
end

function gadget:GameFrame(frame)
	if not active then
		return
	end

	-- Trigger delayed official Recoil GameOver after Victory/Defeat grace window
	if gameOverAtFrame and frame >= gameOverAtFrame then
		local winner = gameOverWinnerAllyTeam
		gameOverAtFrame = nil
		if spGameOver then
			spGameOver(winner and { winner } or {})
		end
		return
	end

	if getTD().gameOver then
		return
	end

	local td = getTD()
	dispatch(spawnQueue, frame)
	dispatch(raidQueue, frame)
	if state == "WAVE_ACTIVE" then
		waveAllDispatched = #spawnQueue == 0 and #raidQueue == 0
	end

	-- Staggered 15-frame bucketed waypoint navigation & leak checks
	local bucket = frame % NAV_BUCKET_COUNT
	local navUnits = {}
	for unitID, meta in pairs(creeps) do
		if meta.navBucket == bucket then
			navUnits[#navUnits + 1] = unitID
		end
	end
	for i = 1, #navUnits do
		if getTD().gameOver then
			break
		end
		local unitID = navUnits[i]
		local meta = creeps[unitID]
		if meta then
			updateCreepNavigation(unitID, meta, frame)
		end
	end

	if td.versus then
		if state == "WAVE_ACTIVE" then
			updateLaneCounts(td)
			rewardClearedLanes(td)
		end
		if resolveEliminations(td, frame) then return end
	end

	-- State machine tick
	if state == "PREP" then
		if prepMode == "timed" or prepMode == "auto" then
			if frame >= 2 then
				if prepRemainingFrames > 0 then
					prepRemainingFrames = prepRemainingFrames - 1
					if (frame % 5) == 0 or prepRemainingFrames <= 0 then
						if spSetGameRulesParam then
							spSetGameRulesParam("td_prep_remaining_frames", prepRemainingFrames, PUBLIC_PARAM)
						end
					end
				end
				if prepRemainingFrames <= 0 then
					startNextWave(frame)
				end
			end
		end
	elseif state == "WAVE_ACTIVE" then
		if waveAllDispatched and activeCreepCount <= 0 and #spawnQueue == 0 and #raidQueue == 0 then
			enterPrepAfterWave(frame)
		end
	end
end

function gadget:UnitDestroyed(unitID, unitDefID, unitTeam, attackerID)
	if not active then
		return
	end
	local meta = creeps[unitID]
	if not meta then
		return
	end

	creeps[unitID] = nil
	activeCreepCount = mathMax(0, activeCreepCount - 1)

	local td = getTD()
	local lane = td.lanes and td.lanes[meta.laneId]
	if lane then
		lane.units[unitID] = nil
		lane.activeCreeps = lane.activeCreeps - 1
	end
	if not meta.leaked and not td.gameOver and (not lane or lane.lives > 0) then
		local bounty = mathMax(0, mathFloor(meta.bounty or 0))
		if lane then
			lane.kills = lane.kills + 1
			td.SetLaneParam(lane, "kills", lane.kills)
			if not meta.senderId then
				td.ChangeMetal(lane, bounty)
				td.AddMetalEarned(bounty)
			end
		elseif bounty > 0 and spAddTeamResource then
			spAddTeamResource(td.playerTeam or 0, "metal", bounty)
			if td.AddMetalEarned then
				td.AddMetalEarned(bounty)
			end
		end
		if td.RecordStatsKill then
			td.RecordStatsKill()
		end
		local lastAttacker = td.ConsumeCreepLastAttacker and td.ConsumeCreepLastAttacker(unitID) or nil
		local killerID = attackerID
		if not killerID or not (td.towers and td.towers[killerID]) then
			killerID = lastAttacker
		end
		if killerID and td.RecordCreepKill then
			td.RecordCreepKill(killerID, meta)
		end

		-- Support custom pack splitInto (e.g., Skyfair floats, BTD Bloons) deferred by 1 frame
		local creepDef = meta.creepDef
		local nextSplitDepth = (meta.splitDepth or 0) + 1
		if creepDef and creepDef.splitInto and creepDef.splitInto.unitId and nextSplitDepth <= MAX_SPLIT_DEPTH then
			local catalog = td.catalog
			local childId = creepDef.splitInto.unitId
			local childCount = mathMax(1, mathFloor(creepDef.splitInto.count or 1))
			local childDef = catalog and catalog.creepsByDef and catalog.creepsByDef[childId]
			if childDef and childId ~= meta.defName and (not UnitDefNames or UnitDefNames[childId]) then
				local px, pz
				if spGetUnitPosition then
					px, _, pz = spGetUnitPosition(unitID)
				end
				px = px or meta.lastX
				pz = pz or meta.lastZ
				local curFrame = (spGetGameFrame and spGetGameFrame()) or 0
				local childHp = mathMax(20, mathFloor((childDef.baseHp or 60) * (meta.hpMult or 1.0) + 0.5))
				local childBounty = mathMax(1, mathFloor((childDef.baseBounty or 4) * (meta.bountyMult or 1.0) + 0.5))
				for cIdx = 1, childCount do
					local angle = (cIdx / childCount) * math.pi * 2
					local queue = meta.senderId and raidQueue or spawnQueue
					queue[#queue + 1] = {
						frame = curFrame + 1,
						senderId = meta.senderId,
						laneId = meta.laneId,
						wpIndex = meta.wpIndex,
						defName = childDef.id,
						hp = childHp,
						bounty = meta.senderId and 0 or childBounty,
						hpMult = meta.hpMult,
						bountyMult = meta.bountyMult,
						speedMult = meta.speedMult,
						splitDepth = nextSplitDepth,
						creepDef = childDef,
						overrideX = px and (px + math.cos(angle) * 18) or nil,
						overrideZ = pz and (pz + math.sin(angle) * 18) or nil,
					}
				end
			end
		end
	end

	updateCreepsAliveParam()
end

function gadget:RecvLuaMsg(msg, playerID)
	if not active or type(msg) ~= "string" then
		return
	end
	local td = getTD()
	if td.IsAuthorizedPlayer and not td.IsAuthorizedPlayer(playerID) then
		return
	end

	if td.versus then
		if not gameStarted then return end
		local target, group = stringMatch(msg, "^td_sabotage:(%d+):([%w_]+)$")
		if target then td.SendSabotage(td.PlayerLane(playerID), tonumber(target), group) end
		return
	end
	if msg == "td_send_now" then
		local frame = (spGetGameFrame and spGetGameFrame()) or 0
		if not gameStarted and frame <= 0 then
			return
		end
		sendWaveNow()
		return
	end

	local mode = stringMatch(msg, "^td_prep_mode:([%w_]+)$")
	if mode then
		setPrepMode(mode)
		return
	end
end
