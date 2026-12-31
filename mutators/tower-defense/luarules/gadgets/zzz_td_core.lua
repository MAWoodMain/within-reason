function gadget:GetInfo()
	return {
		name = "TD Core",
		desc = "Tower Defense core economy, tower building/selling, BAR XP + rank damage scaling, force-leveling, and strict true-sight stealth tracking.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = -40,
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
local spGetTeamList = Spring.GetTeamList
local spGetTeamInfo = Spring.GetTeamInfo
local spGetTeamUnits = Spring.GetTeamUnits
local spGetTeamResources = Spring.GetTeamResources
local spSetTeamResource = Spring.SetTeamResource
local spUseTeamResource = Spring.UseTeamResource
local spAddTeamResource = Spring.AddTeamResource
local spGetPlayerInfo = Spring.GetPlayerInfo
local spGetPlayerList = Spring.GetPlayerList
local spSetGlobalLos = Spring.SetGlobalLos
local spGetGameRulesParam = Spring.GetGameRulesParam
local spSetGameRulesParam = Spring.SetGameRulesParam
local spSetUnitRulesParam = Spring.SetUnitRulesParam
local spCreateUnit = Spring.CreateUnit
local spDestroyUnit = Spring.DestroyUnit
local spValidUnitID = Spring.ValidUnitID
local spGetUnitIsDead = Spring.GetUnitIsDead
local spGetUnitDefID = Spring.GetUnitDefID
local spGetUnitTeam = Spring.GetUnitTeam
local spGetUnitPosition = Spring.GetUnitPosition
local spGetUnitHealth = Spring.GetUnitHealth
local spGetUnitExperience = Spring.GetUnitExperience
local spSetUnitExperience = Spring.SetUnitExperience
local spSetUnitHealth = Spring.SetUnitHealth
local spSetUnitBlocking = Spring.SetUnitBlocking
local spSetUnitCloak = Spring.SetUnitCloak
local spSetUnitStealth = Spring.SetUnitStealth
local spGiveOrderToUnit = Spring.GiveOrderToUnit
local spGetGroundHeight = Spring.GetGroundHeight
local spSpawnCEG = Spring.SpawnCEG
local spEcho = Spring.Echo

local CMD_SELFD = CMD and CMD.SELFD
local CMD_CLOAK = CMD and CMD.CLOAK

local mathFloor = math.floor
local mathMax = math.max
local mathMin = math.min
local mathAbs = math.abs
local stringMatch = string.match
local stringGsub = string.gsub
local stringFormat = string.format

--------------------------------------------------------------------------------
-- Constants & State
--------------------------------------------------------------------------------
local PUBLIC_PARAM = { public = true }
local RESOURCE_CAP = 1000000
local DEFAULT_DETECTOR_RADIUS = 650
local EXP_FLOAT_EPSILON = 0.0005
local CREEP_TIER_XP = {
	[1] = 0.010,
	[2] = 0.016,
	[3] = 0.026,
	[4] = 0.042,
	[5] = 0.068,
}
local BOSS_XP_MULT = 1.6
local KILL_XP_BONUS_RATIO = 0.20

local progression, evolutionsEnabled
local active = false
local gameStarted = false
local playerTeam = 0
local creepTeam = 1
local playerAllyTeam = 0
local creepAllyTeam = 1
local startMetal = 600

local projectileOwners = {} -- tower identity at launch, independent of unit ID reuse
local towers = {}       -- [unitID] = towerMeta
local sensorTowers = {} -- [unitID] = towerMeta (subset with stealth detection)
local evolvedSensors = {} -- only these provide a damage aura
local stealthCreeps = {} -- [unitID] = true
local junoRevealUntil = {} -- [unitID] = frame
local slowedCreeps = {} -- [unitID] = { untilFrame, baseSpeed, isAir }
local creepLastAttacker = {} -- [creepUnitID] = tower metadata (survives evolution before an air crash)
local pendingDestroy = {} -- deferred non-TD startup unit cleanup
local updateStealthCreeps -- forward declaration for immediate sensor reveal on build

local statsKills = 0
local statsLeaks = 0
local statsTowersBuilt = 0
local statsTotalMetalEarned = 0
local initialMetalSet = false
local frame1MetalApplied = false
local towerTelemetryStats = {}
local waveStartFrame

local function ensureTowerTelemetry(defName)
	local key = tostring(defName or "unknown")
	local entry = towerTelemetryStats[key]
	if not entry then
		entry = {
			built = 0,
			sold = 0,
			maxRank = 0,
			totalKills = 0,
			totalDamage = 0,
			totalMetalInvested = 0,
			towerWaves = 0, metalWaves = 0,
			towerFrames = 0, metalFrames = 0,
		}
		towerTelemetryStats[key] = entry
	end
	return entry
end

-- Integrate each tower's time and investment between changes. Only the
-- actual end of the wave tells us how many frames constitute one wave.
local function accrueTowerFrames(meta, frame)
	if not waveStartFrame then return end
	local elapsed = frame - mathMax(waveStartFrame, meta.accountedFrame or 0)
	local entry = ensureTowerTelemetry(meta.defName)
	entry.towerFrames = entry.towerFrames + elapsed
	entry.metalFrames = entry.metalFrames + elapsed * meta.investedMetal
	meta.accountedFrame = frame
end

local function beginTowerWave(frame)
	waveStartFrame = frame
	for uid, meta in pairs(towers) do
		spSetUnitRulesParam(uid, "td_wave_start_damage", meta.lastReportedDmg, PUBLIC_PARAM)
	end
end

local function finishTowerWave(frame)
	if not waveStartFrame then return end
	for _, meta in pairs(towers) do accrueTowerFrames(meta, frame) end
	local duration = mathMax(1, frame - waveStartFrame)
	for _, entry in pairs(towerTelemetryStats) do
		entry.towerWaves = entry.towerWaves + entry.towerFrames / duration
		entry.metalWaves = entry.metalWaves + entry.metalFrames / duration
		entry.towerFrames, entry.metalFrames = 0, 0
	end
	waveStartFrame = nil
end

local function getTowerTelemetrySummary()
	local out = {}
	for towerId, entry in pairs(towerTelemetryStats) do
		out[towerId] = {
			built = entry.built or 0,
			towerWaves = entry.towerWaves,
			metalWaves = entry.metalWaves,
			sold = entry.sold or 0,
			maxRank = entry.maxRank or 0,
			totalKills = entry.totalKills or 0,
			totalDamage = mathFloor((entry.totalDamage or 0) + 0.5),
			totalMetalInvested = mathFloor((entry.totalMetalInvested or 0) + 0.5),
		}
	end
	return out
end

--------------------------------------------------------------------------------
-- JSON Serialization Helpers (strict JSON, Lua 5.1 safe)
--------------------------------------------------------------------------------
local function jsonEscape(str)
	local s = tostring(str or "")
	s = stringGsub(s, "\\", "\\\\")
	s = stringGsub(s, '"', '\\"')
	s = stringGsub(s, "\n", "\\n")
	s = stringGsub(s, "\r", "\\r")
	s = stringGsub(s, "\t", "\\t")
	return '"' .. s .. '"'
end

local function jsonNumber(n)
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

local function computeTowerRange(tower)
	if tower.rangeOverride and tower.rangeOverride > 0 then
		return tower.rangeOverride
	end
	if tower.isSensor and tower.detectorRadius and tower.detectorRadius > 0 then
		return tower.detectorRadius
	end
	local ud = UnitDefNames and UnitDefNames[tower.id]
	if ud then
		local bestRange = 0
		if type(ud.weapons) == "table" and WeaponDefs then
			for i = 1, #ud.weapons do
				local w = ud.weapons[i]
				local wd = w and w.weaponDef and WeaponDefs[w.weaponDef]
				local r = wd and tonumber(wd.range)
				if r and r > bestRange then
					bestRange = r
				end
			end
		end
		if bestRange > 0 then
			return mathFloor(bestRange + 0.5)
		end
		if tonumber(ud.maxWeaponRange) and tonumber(ud.maxWeaponRange) > 0 then
			return mathFloor(tonumber(ud.maxWeaponRange) + 0.5)
		end
		if tonumber(ud.radarDistance) and tonumber(ud.radarDistance) > 0 then
			return mathFloor(tonumber(ud.radarDistance) + 0.5)
		end
		if tonumber(ud.sightDistance) and tonumber(ud.sightDistance) > 0 then
			return mathFloor(tonumber(ud.sightDistance) + 0.5)
		end
	end
	return 450
end

local function evolutionCost(tower)
	return evolutionsEnabled and mathMax(1, 2 * mathFloor(tower.cost)) or 0
end

local function encodeCatalogJson(catalog)
	local list = (catalog and catalog.towerList) or {}
	local items = {}
	for i = 1, #list do
		local t = list[i]
		local ud = UnitDefNames and UnitDefNames[t.id]
		local unitDefID = (ud and ud.id) or 0
		local fp = t.footprint or { 2, 2 }
		local range = computeTowerRange(t)
		local form = evolutionsEnabled and progression.evolutionFor(t)
		local entry = table.concat({
			"{",
			form and ('"evolutionName":' .. jsonEscape(form.name)
				.. ',"evolutionDescription":' .. jsonEscape(form.description)
				.. ',"evolveCost":' .. jsonNumber(evolutionCost(t)) .. ',') or "",
			'"id":', jsonEscape(t.id), ",",
			'"name":', jsonEscape(t.name or t.id), ",",
			'"category":', jsonEscape(t.category or "basic"), ",",
			'"cost":', jsonNumber(t.cost or 100), ",",
			'"footprint":[', jsonNumber(fp[1] or 2), ",", jsonNumber(fp[2] or 2), "],",
			'"range":', jsonNumber(range), ",",
			'"counters":', jsonStringArray(t.counters), ",",
			'"levelCostMult":', jsonNumber(t.levelCostMult or 0.65), ",",
			'"sellRefundRatio":', jsonNumber(t.sellRefundRatio or 0.75), ",",
			'"isSensor":', (t.isSensor and "true" or "false"), ",",
			'"detectorRadius":', jsonNumber(t.detectorRadius or 0), ",",
			'"description":', jsonEscape(t.description or ""), ",",
			'"unitDefID":', jsonNumber(unitDefID),
			"}",
		})
		items[#items + 1] = entry
	end
	return "[" .. table.concat(items, ",") .. "]"
end

--------------------------------------------------------------------------------
-- Shared Helpers
--------------------------------------------------------------------------------
local function getTD()
	GG = GG or {}
	GG.TD = GG.TD or {}
	return GG.TD
end

local function getCatalog()
	local td = getTD()
	if not td.catalog then
		local modOpts = (spGetModOptions and spGetModOptions()) or {}
		local catalogMod = VFS.Include("luarules/configs/zzz_td_catalog.lua")
		td.catalog = catalogMod.build(modOpts)
	end
	return td.catalog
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

local function isFiniteNumber(v)
	return type(v) == "number" and v == v and v ~= math.huge and v ~= -math.huge
end

local function isKnownTdUnitDef(ud)
	if not ud then
		return false
	end
	local role = ud.customParams and tostring(ud.customParams.td_role or "") or ""
	if role == "tower" or role == "creep" or role == "wall" then
		return true
	end
	local name = ud.name
	if name then
		local catalog = getCatalog()
		if catalog then
			if (catalog.allTowersByDef and catalog.allTowersByDef[name])
				or (catalog.towersByDef and catalog.towersByDef[name])
				or (catalog.creepsByDef and catalog.creepsByDef[name])
			then
				return true
			end
		end
	end
	return false
end

local function emitEvent(kind, msg, laneId)
	local frame = (spGetGameFrame and spGetGameFrame()) or 0
	local cleanKind = stringGsub(tostring(kind or "info"), ":", "_")
	local cleanMsg = tostring(msg or "")
	if spSetGameRulesParam then
		local key = laneId and ("td_lane_" .. laneId .. "_last_event") or "td_last_event"
		spSetGameRulesParam(key, tostring(frame) .. ":" .. cleanKind .. ":" .. cleanMsg, PUBLIC_PARAM)
	end
end

local function spawnSafeCeg(cegName, x, y, z)
	if spSpawnCEG and x and z then
		pcall(spSpawnCEG, cegName, x, y or 0, z)
	end
end

local function resolveTeams(modOpts)
	local gaiaTeamID = (Spring.GetGaiaTeamID and Spring.GetGaiaTeamID()) or -1
	local pTeam = tonumber(modOpts.td_player_team)
	if pTeam == nil then
		pTeam = 0
	end
	local cTeam = tonumber(modOpts.td_creep_team)
	if cTeam == nil and spGetTeamList then
		local teamList = spGetTeamList()
		if teamList then
			for i = 1, #teamList do
				local tid = teamList[i]
				if tid ~= pTeam and tid ~= gaiaTeamID then
					cTeam = tid
					break
				end
			end
		end
	end
	if cTeam == nil then
		cTeam = (pTeam == 0) and 1 or 0
	end

	playerTeam = pTeam
	creepTeam = cTeam

	if spGetTeamInfo then
		local _, _, _, _, _, pAlly = spGetTeamInfo(playerTeam, false)
		if pAlly ~= nil then
			playerAllyTeam = pAlly
		end
		local _, _, _, _, _, cAlly = spGetTeamInfo(creepTeam, false)
		if cAlly ~= nil then
			creepAllyTeam = cAlly
		end
	end
end

local function isAuthorizedPlayer(playerID)
	local td = getTD()
	if td.versus then return td.PlayerLane and td.PlayerLane(playerID) ~= nil end
	if playerID == nil or not spGetPlayerInfo then
		return false
	end
	local _, _, spectator, teamID = spGetPlayerInfo(playerID, false)
	if not spectator and teamID == playerTeam then
		return true
	end
	-- In headless observer/single-AI-team test setups, playerTeam is NullAI with zero human players
	if spectator and spGetTeamInfo then
		local _, _, _, isAI = spGetTeamInfo(playerTeam, false)
		if isAI then
			local hasHumanOnPlayerTeam = false
			if spGetPlayerList then
				local plist = spGetPlayerList(playerTeam, true)
				if plist then
					for i = 1, #plist do
						local _, _, pSpec = spGetPlayerInfo(plist[i], false)
						if not pSpec then
							hasHumanOnPlayerTeam = true
							break
						end
					end
				end
			end
			if not hasHumanOnPlayerTeam then
				return true
			end
		end
	end
	return false
end

local function refreshTeamEconomy(setInitial)
	if not spSetTeamResource then
		return
	end
	local td = getTD()
	if td.versus then
		for _, lane in ipairs(td.lanes or {}) do
			-- Engine sharing and stock income cannot change the TD ledger.
			spSetTeamResource(lane.team, "es", RESOURCE_CAP)
			spSetTeamResource(lane.team, "e", RESOURCE_CAP)
			spSetTeamResource(lane.team, "m", 0)
		end
		return
	end
	spSetTeamResource(playerTeam, "ms", RESOURCE_CAP)
	spSetTeamResource(playerTeam, "es", RESOURCE_CAP)
	spSetTeamResource(playerTeam, "e", RESOURCE_CAP)
	if setInitial and not initialMetalSet then
		initialMetalSet = true
		spSetTeamResource(playerTeam, "m", startMetal)
		statsTotalMetalEarned = startMetal
		if spSetGameRulesParam then
			spSetGameRulesParam("td_stats_total_metal_earned", statsTotalMetalEarned, PUBLIC_PARAM)
		end
	end
	if creepTeam ~= playerTeam then
		spSetTeamResource(creepTeam, "m", 0)
		spSetTeamResource(creepTeam, "e", 0)
	end
end

local function addMetalEarned(amount)
	local delta = mathFloor(tonumber(amount) or 0)
	if delta <= 0 then
		return
	end
	statsTotalMetalEarned = statsTotalMetalEarned + delta
	if spSetGameRulesParam then
		spSetGameRulesParam("td_stats_total_metal_earned", statsTotalMetalEarned, PUBLIC_PARAM)
	end
end

local function recordStatsKill()
	statsKills = statsKills + 1
	if spSetGameRulesParam then
		spSetGameRulesParam("td_stats_kills", statsKills, PUBLIC_PARAM)
	end
end

local function recordStatsLeak()
	statsLeaks = statsLeaks + 1
	if spSetGameRulesParam then
		spSetGameRulesParam("td_stats_leaks", statsLeaks, PUBLIC_PARAM)
	end
end

local function sweepStartupUnits()
	if not (spGetTeamUnits and spDestroyUnit) then
		return
	end
	local td = getTD()
	local creepsMap = td.creeps or {}
	local wallsMap = td.wallUnits or {}

	local teamsToSweep = { playerTeam }
	for _, lane in ipairs(td.lanes or {}) do
		if lane.team ~= playerTeam then teamsToSweep[#teamsToSweep + 1] = lane.team end
	end
	if creepTeam ~= playerTeam then
		teamsToSweep[#teamsToSweep + 1] = creepTeam
	end

	for tIdx = 1, #teamsToSweep do
		local tid = teamsToSweep[tIdx]
		local units = spGetTeamUnits(tid)
		if units then
			for i = 1, #units do
				local u = units[i]
				if isUnitAlive(u) and not towers[u] and not creepsMap[u] and not wallsMap[u] then
					local udID = spGetUnitDefID and spGetUnitDefID(u)
					local ud = udID and UnitDefs and UnitDefs[udID]
					if not isKnownTdUnitDef(ud) then
						spDestroyUnit(u, false, true)
					end
				end
			end
		end
	end
end

--------------------------------------------------------------------------------
-- Tower UnitRulesParams & XP Sync
--------------------------------------------------------------------------------
local function computeRankWithEpsilon(catalog, exp)
	local e = (tonumber(exp) or 0) + 0.0001
	return catalog.getRankForExp(e)
end

local function computeCreepXpWeight(creepMeta, unitDefID)
	local tier = 1
	local isBoss = false
	if type(creepMeta) == "table" then
		isBoss = creepMeta.isBoss == true
		if creepMeta.creepDef and creepMeta.creepDef.tier then
			tier = mathMax(1, mathMin(5, mathFloor(tonumber(creepMeta.creepDef.tier) or 1)))
		end
	elseif unitDefID and UnitDefs and UnitDefs[unitDefID] then
		local ud = UnitDefs[unitDefID]
		local cp = ud and ud.customParams
		if cp and cp.td_tier then
			tier = mathMax(1, mathMin(5, mathFloor(tonumber(cp.td_tier) or 1)))
		end
	end
	local baseXp = CREEP_TIER_XP[tier] or CREEP_TIER_XP[1]
	if isBoss then
		baseXp = baseXp * BOSS_XP_MULT
	end
	local curWave = tonumber(spGetGameRulesParam and spGetGameRulesParam("td_wave") or 1) or 1
	local waveMult = 1.0 + mathMin(0.60, mathMax(0, curWave - 1) * 0.02)
	return baseXp * waveMult
end

local function syncTowerUnitParams(unitID, meta)
	if not spSetUnitRulesParam or not meta or not isUnitAlive(unitID) then
		return
	end
	local catalog = getCatalog()
	local rank = mathMax(0, mathMin(catalog.maxRank or 10, meta.rank or 0))
	local nextRank = mathMin(rank + 1, catalog.maxRank)
	local evolution = meta.evolution
	local dmgMult = progression.damageByRank[rank] * (evolution and evolution.damage or 1)
	if meta.isSensor then
		meta.detectorRadius = progression.radius(meta.baseRadius, rank, evolution)
		spSetUnitRulesParam(unitID, "td_detector_radius", meta.detectorRadius, PUBLIC_PARAM)
		spSetUnitRulesParam(unitID, "td_next_detector_radius", progression.radius(meta.baseRadius, nextRank, evolution), PUBLIC_PARAM)
	end
	spSetUnitRulesParam(unitID, "td_next_dmg_mult", progression.damageByRank[nextRank], PUBLIC_PARAM)
	spSetUnitRulesParam(unitID, "td_evolved", evolution and 1 or 0, PUBLIC_PARAM)
	spSetUnitRulesParam(unitID, "td_evolve_cost", evolution and 0 or meta.evolveCost, PUBLIC_PARAM)
	local exp = meta.exp or 0
	local levelCost = catalog.getLevelUpCost(meta.defName, rank, exp)
	local sellRefund = catalog.getSellRefund(meta.defName, meta.investedMetal)
	local dmgRounded = mathFloor((meta.damageDealt or 0) + 0.5)

	spSetUnitRulesParam(unitID, "td_rank", rank, PUBLIC_PARAM)
	spSetUnitRulesParam(unitID, "td_dmg_mult", dmgMult, PUBLIC_PARAM)
	spSetUnitRulesParam(unitID, "td_invested_metal", mathFloor(meta.investedMetal or meta.cost or 0), PUBLIC_PARAM)
	spSetUnitRulesParam(unitID, "td_levelup_cost", levelCost, PUBLIC_PARAM)
	spSetUnitRulesParam(unitID, "td_sell_refund", sellRefund, PUBLIC_PARAM)
	spSetUnitRulesParam(unitID, "td_kills", meta.kills or 0, PUBLIC_PARAM)
	spSetUnitRulesParam(unitID, "td_damage_dealt", dmgRounded, PUBLIC_PARAM)
	spSetUnitRulesParam(unitID, "td_tower_id", meta.defName, PUBLIC_PARAM)
	meta.lastReportedDmg = dmgRounded
end

local function checkTowerOrganicXp(unitID, meta, catalog)
	if not isUnitAlive(unitID) then
		return
	end
	local engineExp = (spGetUnitExperience and spGetUnitExperience(unitID)) or 0
	local exp = mathMax(engineExp, meta.exp or 0)
	local pending = meta.pendingXp or 0
	if pending > 0 and not meta.isSensor then
		exp = exp + pending
		meta.pendingXp = 0
		if spSetUnitExperience then
			spSetUnitExperience(unitID, exp)
		end
	elseif pending > 0 then
		meta.pendingXp = 0
	end

	local detectedRank = computeRankWithEpsilon(catalog, exp)
	local prevRank = meta.rank or 0
	local rankChanged = detectedRank > prevRank
	local expChanged = mathAbs(exp - (meta.exp or 0)) >= 0.005

	if rankChanged then
		meta.rank = detectedRank
		local tEntry = ensureTowerTelemetry(meta.defName)
		if detectedRank > tEntry.maxRank then
			tEntry.maxRank = detectedRank
		end
	end
	if rankChanged or expChanged then
		meta.exp = exp
		syncTowerUnitParams(unitID, meta)
	end
	if rankChanged then
		local wy = (spGetGroundHeight and spGetGroundHeight(meta.x, meta.z)) or 0
		spawnSafeCeg("commander-levelup", meta.x, wy + 18, meta.z)
		emitEvent("rankup", meta.name .. " reached Rank " .. tostring(meta.rank) .. "!", meta.laneId)
	end
end

--------------------------------------------------------------------------------
-- Synced Tower Actions (Build / LevelUp / Sell)
--------------------------------------------------------------------------------
local function buildTower(defName, wx, wz, facing, laneId)
	local td = getTD()
	local lane = td.lanes and td.lanes[laneId]
	if td.versus and (not lane or lane.lives <= 0) then return nil, "invalid_lane" end
	if td.gameOver then
		return nil, "game_over"
	end
	local catalog = getCatalog()
	local tower = catalog and catalog.towersByDef and catalog.towersByDef[defName]
	if not tower then
		emitEvent("warn", "Tower unavailable: " .. tostring(defName), laneId)
		return nil, "invalid_tower"
	end
	local ud = UnitDefNames and UnitDefNames[defName]
	if not ud or not ud.id then
		emitEvent("warn", "Tower UnitDef missing: " .. tostring(defName), laneId)
		return nil, "missing_unitdef"
	end

	local validateFn = td.ValidateBuildPos
	local ok, snapX, snapZ, reason
	if validateFn then
		ok, snapX, snapZ, reason = validateFn(defName, wx, wz, facing, laneId)
	else
		ok, snapX, snapZ, reason = false, wx, wz, "arena_not_ready"
	end
	if not ok then
		emitEvent("warn", "Cannot build " .. (tower.name or defName) .. ": " .. tostring(reason), laneId)
		return nil, reason
	end

	local cost = mathMax(0, mathFloor(tonumber(tower.cost) or 100))
	local curMetal = lane and lane.metal or (spGetTeamResources and spGetTeamResources(playerTeam, "metal")) or 0
	if curMetal < cost then
		emitEvent("warn", "Not enough Metal for " .. (tower.name or defName) .. " (" .. tostring(cost) .. " M required)", laneId)
		return nil, "insufficient_metal"
	end

	if not lane and cost > 0 and spUseTeamResource then
		local used = spUseTeamResource(playerTeam, "metal", cost)
		if used == false then
			emitEvent("warn", "Not enough Metal for " .. (tower.name or defName), laneId)
			return nil, "insufficient_metal"
		end
	end

	local arena = td.arena
	local wy = (spGetGroundHeight and spGetGroundHeight(snapX, snapZ)) or (arena and arena.padH) or 0
	local f = mathFloor(tonumber(facing) or 0) % 4
	td.spawningTdUnit = true
	local unitID = spCreateUnit(ud.id, snapX, wy, snapZ, f, lane and lane.team or playerTeam, false)
	td.spawningTdUnit = false
	if not unitID then
		if not lane and cost > 0 and spAddTeamResource then
			spAddTeamResource(playerTeam, "metal", cost)
		end
		emitEvent("warn", "Failed to spawn " .. (tower.name or defName), laneId)
		return nil, "create_failed"
	end

	if spSetUnitHealth then
		spSetUnitHealth(unitID, { build = 1.0 })
	end
	if spSetUnitBlocking then
		spSetUnitBlocking(unitID, true, true, true)
	end

	local isSensor = tower.isSensor == true
	local detectorRadius = tonumber(tower.detectorRadius) or (isSensor and DEFAULT_DETECTOR_RADIUS or 0)
	local meta = {
		unitID = unitID,
		defName = defName,
		defID = ud.id,
		name = tower.name or defName,
		category = tower.category or "basic",
		cost = cost,
		investedMetal = cost,
		accountedFrame = spGetGameFrame(),
		rank = 0,
		exp = 0,
		pendingXp = 0,
		kills = 0,
		damageDealt = 0,
		lastReportedDmg = 0,
		isSensor = isSensor,
		baseRadius = detectorRadius,
		detectorRadius = detectorRadius,
		evolveCost = evolutionCost(tower),
		sellRefundRatio = tower.sellRefundRatio or 0.75,
		x = snapX,
		z = snapZ,
		facing = f,
	}

	towers[unitID] = meta
	if lane then
		td.ChangeMetal(lane, -cost)
		meta.laneId = lane.id
		lane.units[unitID] = true
		spSetUnitRulesParam(unitID, "td_lane", lane.id, PUBLIC_PARAM)
	end
	if isSensor then
		sensorTowers[unitID] = meta
		if updateStealthCreeps then
			updateStealthCreeps((spGetGameFrame and spGetGameFrame()) or 0)
		end
	end

	syncTowerUnitParams(unitID, meta)

	statsTowersBuilt = statsTowersBuilt + 1
	local tEntry = ensureTowerTelemetry(defName)
	tEntry.built = tEntry.built + 1
	tEntry.totalMetalInvested = tEntry.totalMetalInvested + cost
	if spSetGameRulesParam then
		spSetGameRulesParam("td_stats_towers_built", statsTowersBuilt, PUBLIC_PARAM)
	end

	spawnSafeCeg("commander-spawn", snapX, wy + 12, snapZ)
	emitEvent("build", "Built " .. meta.name .. " (-" .. tostring(cost) .. " M)", laneId)
	return unitID, "ok"
end

local function evolvedDefName(def)
	return def and def.customParams and def.customParams.td_evolved_def
end

-- Custom towers without an alternate model keep their original unit. Otherwise
-- create first, so a failed spawn leaves the old tower intact and refundable.
local function replaceTower(td, uid, meta, lane)
	local name = evolvedDefName(UnitDefNames[meta.defName])
	if not name then return uid end
	local def = UnitDefNames[name]
	if not def or not def.id then return nil end
	local wy = (spGetGroundHeight and spGetGroundHeight(meta.x, meta.z)) or 0
	td.spawningTdUnit = true
	local ok, newID = pcall(spCreateUnit, def.id, meta.x, wy, meta.z, meta.facing, lane and lane.team or playerTeam, false)
	td.spawningTdUnit = false
	if not ok or not newID then return nil end

	spSetUnitExperience(newID, meta.exp)
	if spSetUnitHealth then
		local hp, _, paralyze, capture = spGetUnitHealth(uid)
		spSetUnitHealth(newID, { health = hp, paralyze = paralyze, capture = capture, build = 1.0 })
	end
	if spSetUnitBlocking then spSetUnitBlocking(newID, true, true, true) end
	for slot in ipairs(def.weapons or {}) do
		local frame = Spring.GetUnitWeaponState(uid, slot, "reloadFrame")
		if frame and frame > spGetGameFrame() then
			Spring.SetUnitWeaponState(newID, slot, "reloadFrame", frame)
		end
	end

	-- Keep the same metadata and catalog key for telemetry, XP and kill credit.
	meta.unitID, meta.defID = newID, def.id
	towers[uid], towers[newID] = nil, meta
	if meta.isSensor then sensorTowers[uid], sensorTowers[newID] = nil, meta end
	if lane then
		lane.units[uid], lane.units[newID] = nil, true
		spSetUnitRulesParam(newID, "td_lane", lane.id, PUBLIC_PARAM)
	end
	if meta.targetMode then spSetUnitRulesParam(newID, "td_target_mode", meta.targetMode, PUBLIC_PARAM) end
	local baseline = Spring.GetUnitRulesParam(uid, "td_wave_start_damage")
	if baseline then spSetUnitRulesParam(newID, "td_wave_start_damage", baseline, PUBLIC_PARAM) end
	return newID
end

-- Level and evolution orders are separate so queued rank purchases can never
-- spend the evolution price. Both use the same ownership and accounting path.
local function upgradeTower(unitID, laneId, evolve)
	local td = getTD()
	local lane = td.lanes and td.lanes[laneId]
	if td.versus and (not lane or lane.lives <= 0) then return false, "invalid_lane" end
	if td.gameOver then
		return false, "game_over"
	end
	local uid = tonumber(unitID)
	local meta = uid and towers[uid]
	if not meta or (lane and meta.laneId ~= lane.id) or not isUnitAlive(uid) then
		return false, "invalid_tower"
	end

	local catalog = getCatalog()
	if evolve and not evolutionsEnabled then return false, "disabled" end
	if evolve and meta.evolution then return false, "already_evolved" end
	checkTowerOrganicXp(uid, meta, catalog)
	local maxRank = catalog.maxRank or 10
	local exp = mathMax((spGetUnitExperience and spGetUnitExperience(uid)) or 0, meta.exp or 0)
	local rank = mathMax(meta.rank or 0, computeRankWithEpsilon(catalog, exp))
	meta.rank = rank
	meta.exp = exp

	if evolve and rank < maxRank then return false, "max_rank_required" end
	if not evolve and rank >= maxRank then
		syncTowerUnitParams(uid, meta)
		emitEvent("warn", meta.name .. " is already at max Rank " .. tostring(maxRank), laneId)
		return false, "max_rank"
	end

	local cost = evolve and meta.evolveCost or catalog.getLevelUpCost(meta.defName, rank, exp)
	local curMetal = lane and lane.metal or (spGetTeamResources and spGetTeamResources(playerTeam, "metal")) or 0
	if curMetal < cost then
		emitEvent("warn", "Need " .. tostring(cost) .. (evolve and " M to evolve " or " M to level up ") .. meta.name, laneId)
		return false, "insufficient_metal"
	end

	if not lane and cost > 0 and spUseTeamResource then
		local used = spUseTeamResource(playerTeam, "metal", cost)
		if used == false then
			return false, "insufficient_metal"
		end
	end

	local original = uid
	if evolve then
		uid = replaceTower(td, uid, meta, lane)
		if not uid then
			if not lane and cost > 0 and spAddTeamResource then spAddTeamResource(playerTeam, "metal", cost) end
			emitEvent("warn", "Failed to evolve " .. meta.name, laneId)
			return false, "create_failed"
		end
		meta.evolution = progression.evolutionFor(catalog.towersByDef[meta.defName])
		if meta.isSensor then evolvedSensors[uid] = meta end
	else
		local targetRank = rank + 1
		local targetExp = catalog.rankThresholds[targetRank] + EXP_FLOAT_EPSILON
		if spSetUnitExperience then spSetUnitExperience(uid, targetExp) end
		meta.rank = targetRank
		meta.exp = targetExp
		meta.pendingXp = 0
	end
	if lane then td.ChangeMetal(lane, -cost) end
	accrueTowerFrames(meta, spGetGameFrame())
	meta.investedMetal = (meta.investedMetal or meta.cost or 0) + cost
	local tEntry = ensureTowerTelemetry(meta.defName)
	tEntry.totalMetalInvested = tEntry.totalMetalInvested + cost
	if meta.rank > tEntry.maxRank then
		tEntry.maxRank = meta.rank
	end
	syncTowerUnitParams(uid, meta)
	if uid ~= original then
		spSetUnitRulesParam(original, "td_evolved_into", uid, PUBLIC_PARAM)
		spSetUnitRulesParam(uid, "td_evolved_from", original, PUBLIC_PARAM)
		spDestroyUnit(original, false, true)
	end

	local wy = (spGetGroundHeight and spGetGroundHeight(meta.x, meta.z)) or 0
	spawnSafeCeg("commander-levelup", meta.x, wy + 18, meta.z)
	if meta.isSensor then updateStealthCreeps(spGetGameFrame()) end
	local result = evolve and meta.evolution.name or meta.rank
	local action = evolve and " evolved into " or " upgraded to Rank "
	emitEvent("levelup", meta.name .. action .. result .. " (-" .. cost .. " M)", laneId)
	return true, result, cost, uid
end

local function levelUpTower(unitID, laneId)
	return upgradeTower(unitID, laneId, false)
end

local function evolveTower(unitID, laneId)
	return upgradeTower(unitID, laneId, true)
end

local function sellTower(unitID, laneId, quiet)
	local td = getTD()
	local lane = td.lanes and td.lanes[laneId]
	if td.versus and (not lane or lane.lives <= 0) then return false, "invalid_lane" end
	if td.gameOver then
		return false, "game_over"
	end
	local uid = tonumber(unitID)
	local meta = uid and towers[uid]
	if not meta or (lane and meta.laneId ~= lane.id) or not isUnitAlive(uid) then
		return false, "invalid_tower"
	end

	local catalog = getCatalog()
	local refund = catalog.getSellRefund(meta.defName, meta.investedMetal)
	if lane then
		td.ChangeMetal(lane, refund)
		lane.units[uid] = nil
	elseif refund > 0 and spAddTeamResource then
		spAddTeamResource(playerTeam, "metal", refund)
	end

	local name = meta.name
	local tEntry = ensureTowerTelemetry(meta.defName)
	accrueTowerFrames(meta, spGetGameFrame())
	tEntry.sold = tEntry.sold + 1
	towers[uid] = nil
	sensorTowers[uid] = nil
	evolvedSensors[uid] = nil
	if spDestroyUnit then
		spDestroyUnit(uid, false, true)
	end

	if not quiet then emitEvent("sell", "Sold " .. name .. " (+" .. tostring(refund) .. " M)", laneId) end
	return true, refund
end

-- Validate the whole selection before touching the shared team balance.
local function validateSelection(list, laneId)
	local td = getTD()
	local lane = td.lanes and td.lanes[laneId]
	if td.gameOver or (td.versus and (not lane or lane.lives <= 0)) then return end
	local ids, seen = {}, {}
	for token in string.gmatch(list, "[^,]+") do
		local uid = tonumber(token)
		local meta = uid and towers[uid]
		if #ids >= 512 or not meta or seen[uid] or not isUnitAlive(uid)
			or (lane and meta.laneId ~= laneId) then return end
		seen[uid] = true
		ids[#ids+1] = uid
	end
	return ids
end

local function sellSelection(list, expected, laneId)
	local ids = validateSelection(list, laneId)
	if not ids then return end
	local td, total = getTD(), 0
	for _, uid in ipairs(ids) do
		local meta = towers[uid]
		total = total + td.catalog.getSellRefund(meta.defName, meta.investedMetal)
	end
	if #ids < 2 or total ~= expected then return end
	for _, uid in ipairs(ids) do sellTower(uid, laneId, true) end
	emitEvent("sell", "Sold " .. #ids .. " towers (+" .. total .. " M)", laneId)
end

local function recordCreepKill(attackerID, creepMeta)
	if not attackerID then
		return
	end
	local meta = towers[attackerID]
	if not meta or not isUnitAlive(attackerID)
		or (meta.laneId and meta.laneId ~= creepMeta.laneId) then
		return
	end
	meta.kills = (meta.kills or 0) + 1
	local tEntry = ensureTowerTelemetry(meta.defName)
	tEntry.totalKills = tEntry.totalKills + 1
	if not meta.isSensor then
		local xpWeight = computeCreepXpWeight(creepMeta, nil)
		meta.pendingXp = (meta.pendingXp or 0) + xpWeight * KILL_XP_BONUS_RATIO
	end
	local catalog = getCatalog()
	checkTowerOrganicXp(attackerID, meta, catalog)
	syncTowerUnitParams(attackerID, meta)
end

local function consumeCreepLastAttacker(creepUnitID)
	if not creepUnitID then
		return nil
	end
	local attacker = creepLastAttacker[creepUnitID]
	creepLastAttacker[creepUnitID] = nil
	if attacker and towers[attacker.unitID] == attacker then return attacker.unitID end
end

--------------------------------------------------------------------------------
-- Strict True-Sight Stealth Tracker
--------------------------------------------------------------------------------
local function setStealthCreepRevealed(unitID, revealed)
	if not unitID or not isUnitAlive(unitID) then
		return
	end
	local creep = getTD().creeps[unitID]
	if creep then creep.revealed = revealed end
	if revealed then
		if GG and GG.SetWantedCloaked then
			GG.SetWantedCloaked(unitID, 0)
		end
		if spGiveOrderToUnit and CMD_CLOAK then
			spGiveOrderToUnit(unitID, CMD_CLOAK, { 0 }, 0)
		end
		if spSetUnitCloak then
			spSetUnitCloak(unitID, false, 10000)
			spSetUnitCloak(unitID, 0)
		end
		if spSetUnitStealth then
			spSetUnitStealth(unitID, false)
		end
		if spSetUnitRulesParam then
			spSetUnitRulesParam(unitID, "td_stealth_revealed", 1, PUBLIC_PARAM)
		end
	else
		if GG and GG.SetWantedCloaked then
			GG.SetWantedCloaked(unitID, 1)
		end
		if spGiveOrderToUnit and CMD_CLOAK then
			spGiveOrderToUnit(unitID, CMD_CLOAK, { 1 }, 0)
		end
		if spSetUnitCloak then
			spSetUnitCloak(unitID, true, 4)
		end
		if spSetUnitStealth then
			spSetUnitStealth(unitID, true)
		end
		if spSetUnitRulesParam then
			spSetUnitRulesParam(unitID, "td_stealth_revealed", 0, PUBLIC_PARAM)
		end
	end
end

local function registerStealthCreep(unitID)
	if not unitID or not isUnitAlive(unitID) then
		return
	end
	stealthCreeps[unitID] = true
	setStealthCreepRevealed(unitID, false)
end

updateStealthCreeps = function(curFrame)
	for unitID in pairs(stealthCreeps) do
		if not isUnitAlive(unitID) then
			stealthCreeps[unitID] = nil
			junoRevealUntil[unitID] = nil
		else
			local revealed = (junoRevealUntil[unitID] ~= nil and junoRevealUntil[unitID] > curFrame)
			if not revealed and spGetUnitPosition then
				local cx, _, cz = spGetUnitPosition(unitID)
				if cx and cz then
					local creep = getTD().creeps[unitID]
					for sUid, sMeta in pairs(sensorTowers) do
						if not isUnitAlive(sUid) then
							sensorTowers[sUid] = nil
							evolvedSensors[sUid] = nil
						elseif not sMeta.laneId or (creep and sMeta.laneId == creep.laneId) then
							local r = sMeta.detectorRadius or DEFAULT_DETECTOR_RADIUS
							local dx = cx - sMeta.x
							local dz = cz - sMeta.z
							if (dx * dx + dz * dz) <= (r * r) then
								revealed = true
								break
							end
						end
					end
				end
			end

			setStealthCreepRevealed(unitID, revealed)
		end
	end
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
	resolveTeams(modOpts)
	progression = VFS.Include("luarules/configs/zzz_td_progression.lua")
	evolutionsEnabled = tostring(modOpts.td_tower_evolutions) ~= "0"

	local catalog = getCatalog()
	startMetal = tonumber(modOpts.td_start_metal) or (catalog.difficulty and catalog.difficulty.startMetal) or 600
	statsTotalMetalEarned = startMetal

	local td = getTD()
	td.playerTeam = playerTeam
	td.creepTeam = creepTeam
	td.playerAllyTeam = playerAllyTeam
	td.creepAllyTeam = creepAllyTeam
	td.startMetal = startMetal
	td.towers = towers
	td.sensorTowers = sensorTowers
	td.stealthCreeps = stealthCreeps
	td.junoRevealUntil = junoRevealUntil
	td.slowedCreeps = slowedCreeps
	td.creeps = td.creeps or {}
	td.wallUnits = td.wallUnits or {}
	td.gameOver = false

	td.BuildTower = buildTower
	td.LevelUpTower = levelUpTower
	td.EvolveTower = evolveTower
	td.SellTower = sellTower
	td.EmitEvent = emitEvent
	td.IsAuthorizedPlayer = isAuthorizedPlayer
	td.AddMetalEarned = addMetalEarned
	td.RecordStatsKill = recordStatsKill
	td.RecordStatsLeak = recordStatsLeak
	td.RecordCreepKill = recordCreepKill
	td.ConsumeCreepLastAttacker = consumeCreepLastAttacker
	td.RegisterStealthCreep = registerStealthCreep
	td.SetStealthCreepRevealed = setStealthCreepRevealed
	td.SyncTowerParams = syncTowerUnitParams
	td.JsonEscape = jsonEscape
	td.JsonNumber = jsonNumber
	td.JsonStringArray = jsonStringArray
	td.BeginTowerWave = beginTowerWave
	td.FinishTowerWave = finishTowerWave
	td.GetTowerTelemetrySummary = getTowerTelemetrySummary
	td.GetTotalMetalEarned = function()
		return statsTotalMetalEarned
	end

	if tostring(modOpts.td_variant) == "versus" then
		local init = VFS.Include("luarules/configs/zzz_td_versus.lua")
		init(td, modOpts)
		if td.launchError then return end
		statsTotalMetalEarned = startMetal * #td.lanes
		if gadgetHandler.RegisterAllowCommand then gadgetHandler:RegisterAllowCommand(CMD.ANY) end
	end
	do
		local watched = {}
		local function watchWeapons(def)
			local trackShots = td.versus or (evolutionsEnabled and evolvedDefName(def))
			for _, weapon in ipairs(def and def.weapons or {}) do
				local id = weapon.weaponDef
				if id and not watched[id] then
					watched[id] = true
					if gadgetHandler.RegisterWeaponTarget then
						gadgetHandler:RegisterWeaponTarget(id)
					else
						Script.SetWatchAllowTarget(id, true)
					end
					if trackShots and gadgetHandler.RegisterProjectile then
						gadgetHandler:RegisterProjectile(id)
					elseif trackShots then
						Script.SetWatchProjectile(id, true)
					end
				end
			end
		end
		for _, tower in ipairs(catalog.towerList) do
			local def = UnitDefNames[tower.id]
			watchWeapons(def)
			local evolved = evolvedDefName(def)
			if evolutionsEnabled and evolved then watchWeapons(UnitDefNames[evolved]) end
		end
	end
	if spSetGameRulesParam then
		spSetGameRulesParam("td_stats_kills", 0, PUBLIC_PARAM)
		spSetGameRulesParam("td_stats_leaks", 0, PUBLIC_PARAM)
		spSetGameRulesParam("td_stats_towers_built", 0, PUBLIC_PARAM)
		spSetGameRulesParam("td_stats_total_metal_earned", statsTotalMetalEarned, PUBLIC_PARAM)
		spSetGameRulesParam("td_last_event", "0:init:Tower Defense initialized", PUBLIC_PARAM)
		spSetGameRulesParam("td_catalog_json", encodeCatalogJson(catalog), PUBLIC_PARAM)
	end
end

-- A native /resign turns an active player into a spectator. A disconnect
-- merely clears the active flag and must leave that player's lane untouched.
function gadget:PlayerChanged(playerID)
	local td = getTD()
	if not gameStarted or td.gameOver or not td.lanes then return end
	local _, connected, spectator = spGetPlayerInfo(playerID, false)
	if connected and spectator then
		for _, lane in ipairs(td.lanes) do
			if lane.playerId == playerID then td.SetLives(lane, 0) end
		end
	end
end

function gadget:GameStart()
	if not active then
		return
	end
	gameStarted = true
	if spSetGlobalLos then
		pcall(spSetGlobalLos, playerAllyTeam, true)
	end
	sweepStartupUnits()
	refreshTeamEconomy(true)
	if spSetGameRulesParam then
		spSetGameRulesParam("td_catalog_json", encodeCatalogJson(getCatalog()), PUBLIC_PARAM)
	end
end

function gadget:GameFrame(frame)
	if not active then
		return
	end

	-- Process any deferred destruction of non-TD startup units (e.g. default Commanders)
	if #pendingDestroy > 0 then
		for i = 1, #pendingDestroy do
			local u = pendingDestroy[i]
			if isUnitAlive(u) then
				spDestroyUnit(u, false, true)
			end
		end
		pendingDestroy = {}
	end

	if frame <= 2 then
		if spSetGlobalLos then
			pcall(spSetGlobalLos, playerAllyTeam, true)
		end
		sweepStartupUnits()
		refreshTeamEconomy(not initialMetalSet)
		-- Re-apply startMetal at frame >= 1 so stock BAR game_team_resources.lua (layer 1 GameStart)
		-- cannot overwrite td_start_metal with stock startmetal=1000.
		if not getTD().versus and frame >= 1 and not frame1MetalApplied and statsTowersBuilt == 0 then
			frame1MetalApplied = true
			if spSetTeamResource then
				spSetTeamResource(playerTeam, "m", startMetal)
			end
		end
	end

	if frame > 0 and (frame % 30) == 0 then
		refreshTeamEconomy(false)
	end

	if frame > 0 and (frame % 10) == 0 then
		updateStealthCreeps(frame)
	end

	if frame > 0 and (frame % 15) == 0 then
		local catalog = getCatalog()
		for uid, meta in pairs(towers) do
			if not isUnitAlive(uid) then
				accrueTowerFrames(meta, frame)
				towers[uid] = nil
				sensorTowers[uid] = nil
				evolvedSensors[uid] = nil
			else
				checkTowerOrganicXp(uid, meta, catalog)
			end
		end
	end

	if frame > 0 and (frame % 150) == 0 then
		for creepUid in pairs(creepLastAttacker) do
			if not isUnitAlive(creepUid) then
				creepLastAttacker[creepUid] = nil
			end
		end
	end
end

function gadget:UnitCreated(unitID, unitDefID, unitTeam)
	if not active then
		return
	end
	local td = getTD()
	if td.spawningTdUnit then
		return
	end
	local frame = (spGetGameFrame and spGetGameFrame()) or 0
	if frame <= 5 and (unitTeam == playerTeam or unitTeam == creepTeam or (td.laneByTeam and td.laneByTeam[unitTeam])) then
		local creepsMap = td.creeps or {}
		local wallsMap = td.wallUnits or {}
		if not towers[unitID] and not creepsMap[unitID] and not wallsMap[unitID] then
			local ud = unitDefID and UnitDefs and UnitDefs[unitDefID]
			if not isKnownTdUnitDef(ud) then
				pendingDestroy[#pendingDestroy + 1] = unitID
			end
		end
	end
end

function gadget:UnitDestroyed(unitID)
	if not active then
		return
	end
	local tower = towers[unitID]
	if tower then accrueTowerFrames(tower, spGetGameFrame()) end
	if tower and tower.laneId then
		getTD().lanes[tower.laneId].units[unitID] = nil
	end
	towers[unitID] = nil
	sensorTowers[unitID] = nil
	evolvedSensors[unitID] = nil
	stealthCreeps[unitID] = nil
	junoRevealUntil[unitID] = nil
	slowedCreeps[unitID] = nil
end

function gadget:AllowFeatureCreation()
	if not active then
		return true
	end
	return false
end

function gadget:AllowUnitTransfer()
	return not active or not getTD().versus
end

function gadget:AllowResourceTransfer()
	return not active or not getTD().versus
end

function gadget:ProjectileCreated(projectileID, ownerID)
	if active then projectileOwners[projectileID] = towers[ownerID] end
end

function gadget:ProjectileDestroyed(projectileID)
	projectileOwners[projectileID] = nil
end

-- Recoil sorts candidate targets by ascending priority. Leave weapon eligibility
-- to the engine and compare route distance across bends and different lanes.
local function distanceToExit(lane, index, x, z)
	local points = lane.waypoints
	if not lane.remaining then
		local remaining = { [#points] = 0 }
		for i = #points - 1, 1, -1 do
			local a, b = points[i], points[i+1]
			remaining[i] = remaining[i+1] + math.sqrt((a.x-b.x)^2 + (a.z-b.z)^2)
		end
		lane.remaining = remaining
	end
	local wp = points[index]
	return lane.remaining[index] + math.sqrt((wp.x-x)^2 + (wp.z-z)^2)
end

function gadget:AllowWeaponTarget(attackerID, targetID)
	if not active then return true end
	local td = getTD()
	local tower, creep = towers[attackerID], td.creeps[targetID]
	if td.versus and (td.gameOver or not tower or not creep or tower.laneId ~= creep.laneId
		or td.lanes[tower.laneId].lives <= 0 or (creep.isStealth and not creep.revealed)) then
		return false
	end
	local mode = tower and tower.targetMode
	if not mode or mode == "auto" or not creep then return true end
	if mode == "health" or mode == "mosthealth" then
		local hp = spGetUnitHealth(targetID)
		if not hp then return true end
		return true, mode == "health" and hp or 1 / (1 + hp)
	end
	local x, _, z = spGetUnitPosition(targetID)
	if not x then return true end
	if mode == "closest" or mode == "furthest" then
		local d2 = (tower.x-x)^2 + (tower.z-z)^2
		return true, mode == "closest" and d2 or 1 / (1 + d2)
	end
	local lane = td.arena.lanes[creep.laneId]
	local distance = distanceToExit(lane, creep.wpIndex, x, z)
	return true, mode == "first" and distance or 1 / (1 + distance)
end

function gadget:AllowCommand(unitID, unitDefID, unitTeam, cmdID)
	if not active then
		return true
	end
	local td = getTD()
	if td.laneByTeam and td.laneByTeam[unitTeam] then return false end
	if CMD_SELFD and cmdID == CMD_SELFD and unitTeam == playerTeam and towers[unitID] then
		return false
	end
	return true
end

-- Evaluate coverage at impact. Overlapping detectors use the strongest
-- applicable aura, independent of table iteration order or tower count.
local function sensorDamageBonus(unitID, creep)
	if not next(evolvedSensors) or not creep then return 1 end
	local x, _, z = spGetUnitPosition(unitID)
	if not x then return 1 end
	local best = 1
	for _, sensor in pairs(evolvedSensors) do
		if not sensor.laneId or sensor.laneId == creep.laneId then
			local dx, dz = x - sensor.x, z - sensor.z
			if dx * dx + dz * dz <= sensor.detectorRadius * sensor.detectorRadius then
				local form = sensor.evolution
				best = mathMax(best, creep.isStealth and form.stealthAura or form.aura)
			end
		end
	end
	return best
end

function gadget:UnitPreDamaged(unitID, unitDefID, unitTeam, damage, paralyzer, weaponDefID, projectileID, attackerID, attackerDefID, attackerTeam)
	if not active then
		return damage, 1.0
	end

	local td = getTD()
	local wallsMap = td.wallUnits or {}
	if wallsMap[unitID] or unitTeam == playerTeam then
		return 0, 0
	end

	-- A projectile can outlive the original unit. Only follow a replacement
	-- while the exact tower that fired the shot is still on the board.
	local owner = projectileOwners[projectileID]
	if owner and owner.evolution and not towers[attackerID] and towers[owner.unitID] == owner then
		attackerID = owner.unitID
		attackerTeam = td.versus and td.lanes[owner.laneId].team or playerTeam
	end
	if td.versus then
		-- Bare explosions and orphaned shots must never bypass lane isolation.
		local tower = towers[attackerID]
		local creep = td.creeps[unitID]
		if td.gameOver or not creep or not tower or (owner and owner ~= tower)
			or tower.laneId ~= creep.laneId or td.lanes[creep.laneId].lives <= 0
			or td.lanes[tower.laneId].team ~= attackerTeam
			or (creep.isStealth and not creep.revealed) then
			return 0, 0
		end
	end

	if attackerID and (td.versus or attackerTeam == playerTeam) and unitTeam == creepTeam then
		local meta = towers[attackerID]
		if meta then
			local mult = progression.damageByRank[meta.rank]
			local curHp, maxHp = spGetUnitHealth(unitID)
			local creepMeta = td.creeps[unitID]
			if not paralyzer and damage and damage > 0 then
				local hpFraction = curHp and maxHp and maxHp > 0 and mathMin(1, mathMax(0, curHp / maxHp)) or 1
				mult = mult * progression.hitMultiplier(meta.evolution, creepMeta, hpFraction, spGetGameFrame())
					* sensorDamageBonus(unitID, creepMeta)
			end
			local scaled = (damage or 0) * mult
			if not paralyzer and scaled > 0 then
				creepLastAttacker[unitID] = meta
				local effDmg = mathMin(scaled, mathMax(0, curHp or 0))
				if td.DirectorDamage then td.DirectorDamage(effDmg, spGetGameFrame()) end
				meta.damageDealt = (meta.damageDealt or 0) + effDmg
				local tEntry = ensureTowerTelemetry(meta.defName)
				tEntry.totalDamage = tEntry.totalDamage + effDmg
				if not meta.isSensor then
					if maxHp and maxHp > 0 and curHp and curHp > 0 then
						local dmgFrac = mathMin(1.0, effDmg / maxHp)
						local xpWeight = computeCreepXpWeight(creepMeta, unitDefID)
						local balance = td.catalog.classicBalance
						local damageXp = dmgFrac * xpWeight
						if balance and (meta.rank or 0) < 3 then
							damageXp = damageXp * balance.earlyXp
						end
						meta.pendingXp = (meta.pendingXp or 0) + damageXp
					end
				end
				local rounded = mathFloor(meta.damageDealt + 0.5)
				if rounded ~= meta.lastReportedDmg and spSetUnitRulesParam then
					meta.lastReportedDmg = rounded
					spSetUnitRulesParam(attackerID, "td_damage_dealt", rounded, PUBLIC_PARAM)
				end
			end
			return scaled, 1.0
		end
	end

	return damage, 1.0
end

function gadget:RecvLuaMsg(msg, playerID)
	if not active or type(msg) ~= "string" then
		return
	end
	if not isAuthorizedPlayer(playerID) then
		return
	end
	local frame = (spGetGameFrame and spGetGameFrame()) or 0
	if not gameStarted and frame <= 0 then
		return
	end

	local td = getTD()
	local laneId = td.PlayerLane and td.PlayerLane(playerID)
	if laneId and msg == "td_resign" then
		td.SetLives(td.lanes[laneId], 0)
		return
	end
	local defName, wxStr, wzStr, fStr = stringMatch(msg, "^td_build:([^:]+):([^:]+):([^:]+):?([^:]*)$")
	if defName then
		local wx = tonumber(wxStr)
		local wz = tonumber(wzStr)
		local facing = tonumber(fStr) or 0
		if isFiniteNumber(wx) and isFiniteNumber(wz) and isFiniteNumber(facing) then
			buildTower(defName, wx, wz, facing, laneId)
		end
		return
	end

	local lvlUnitStr = stringMatch(msg, "^td_levelup:(%d+)$")
	if lvlUnitStr then
		levelUpTower(tonumber(lvlUnitStr), laneId)
		return
	end

	local evolveUnitStr = stringMatch(msg, "^td_evolve:(%d+)$")
	if evolveUnitStr then
		evolveTower(tonumber(evolveUnitStr), laneId)
		return
	end

	if #msg <= 4096 then
		local mode, list = stringMatch(msg, "^td_target:([a-z]+):([%d,]+)$")
		if list then
			if mode ~= "auto" and mode ~= "health" and mode ~= "mosthealth" and mode ~= "first" and mode ~= "last"
				and mode ~= "closest" and mode ~= "furthest" then return end
			for _, uid in ipairs(validateSelection(list, laneId) or {}) do
				towers[uid].targetMode = mode
				spSetUnitRulesParam(uid, "td_target_mode", mode, PUBLIC_PARAM)
			end
			return
		end
		local quote, ids = stringMatch(msg, "^td_sell_many:(%d+):([%d,]+)$")
		if ids then
			sellSelection(ids, tonumber(quote), laneId)
			return
		end
	end
	local sellUnitStr = stringMatch(msg, "^td_sell:(%d+)$")
	if sellUnitStr then
		sellTower(tonumber(sellUnitStr), laneId)
		return
	end
end
