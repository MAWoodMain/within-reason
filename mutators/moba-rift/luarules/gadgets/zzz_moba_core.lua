function gadget:GetInfo()
	return {
		name = "MOBA Core",
		desc = "Core Summoner's Rift state, structures, progression gating, turret plating, backdoor armor, bounties, and win condition.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = -50,
		enabled = true,
	}
end

local function isMobaModeEnabled()
	local modOpts = (Spring.GetModOptions and Spring.GetModOptions()) or {}
	return tostring(modOpts.moba_mode or "") == "1"
end

if gadgetHandler:IsSyncedCode() then
	local active = false
	local gameOver = false
	local terracesSculpted = false
	local structuresSpawned = false
	local commandersPositioned = false
	local commanderBuildOptionsConfigured = false
	local teamResourcesConfigured = false
	local featuresStripped = false
	local platesExpired = false

	local PUBLIC_PARAM = { public = true }
	local FOUNTAIN_TERRACE_HEIGHT = 16.0
	local FOUNTAIN_TERRACE_FLAT_RADIUS = 235.0
	local FOUNTAIN_TERRACE_OUTER_RADIUS = 340.0
	local COMMANDER_BASE_SOURCE = "moba_commander_base"
	local COMMANDER_SPEED_MULT = 2.4
	local COMMANDER_TURN_RATE_MULT = 1.8
	local COMMANDER_MAX_ACC_MULT = 2.2
	local COMMANDER_MAX_DEC_MULT = 2.2
	local WARD_UNIT_NAME = "zzz_moba_ward"
	local WARD_MAX_PER_TEAM = 3
	local WARD_LIFETIME_FRAMES = 150 * 30 -- 150 seconds @ 30fps = 4500 frames
	local FORTIFICATION_END_FRAME = 5 * 60 * 30 -- 5 minutes @ 30fps = 9000 frames (LoL early T1 Fortification)
	local FORTIFICATION_MULT = 0.50
	local PLATING_END_FRAME = 14 * 60 * 30 -- 14 minutes @ 30fps = 25200 frames
	local BACKDOOR_RADIUS = 600
	local BACKDOOR_DAMAGE_MULT = 0.35
	local PLATE_ARMOR_MULT = 0.75
	local PLATE_BOUNTY_METAL = 100
	local PLATE_MAX_COUNT = 5
	local TURRET_HEAT_WINDOW = 150 -- 5 seconds
	local TURRET_HEAT_STEP = 0.4
	local TURRET_HEAT_MAX_STACKS = 3 -- +120% max (2.2x)
	local NEXUS_REGEN_DELAY = 150 -- 5 seconds
	local NEXUS_REGEN_PER_SEC = 30
	local PROXIMITY_BOUNTY_RADIUS = 650
	local PROXIMITY_BOUNTY_MULT = 0.25
	local PROXIMITY_XP_RADIUS = 720
	local TURRET_GLOBAL_BOUNTY = 150
	local TURRET_KILLER_BONUS = 150
	local TURRET_GLOBAL_XP = 180
	local INHIB_GLOBAL_BOUNTY = 150
	local INHIB_KILLER_BONUS = 100
	local INHIB_GLOBAL_XP = 240
	local MINION_FULL_XP = {
		melee = 45,
		caster = 35,
		cannon = 95,
		super = 140,
		herald_ram = 150,
	}
	local MINION_AMBIENT_XP = {
		melee = 22,
		caster = 18,
		cannon = 45,
		super = 65,
		herald_ram = 75,
	}

	local LANES = { "top", "mid", "bot" }
	local LANE_LABELS = {
		top = "Top",
		mid = "Mid",
		bot = "Bot",
	}
	local SIDE_LABELS = {
		[0] = "Blue",
		[1] = "Red",
	}

	local gaiaTeamID = -1
	local moba = nil
	local mobaUnits = {}
	local pendingHiddenCleanup = {}
	local teamWards = {} -- [teamID] = { { unitID = u, expireFrame = f }, ... }
	local turretFallTimes = {}
	local commanderDefNameByTeam = {}

	local function sortedKeys(tbl)
		local keys = {}
		if type(tbl) ~= "table" then
			return keys
		end
		for k in pairs(tbl) do
			keys[#keys + 1] = k
		end
		table.sort(keys)
		return keys
	end

	local function makeEmptySideStructures()
		return {
			fountain = nil,
			nexus = nil,
			nexusTurrets = {},
			lanes = {
				top = { inhib = nil, turrets = {}, inhibDown = false, inhibRespawnFrame = 0 },
				mid = { inhib = nil, turrets = {}, inhibDown = false, inhibRespawnFrame = 0 },
				bot = { inhib = nil, turrets = {}, inhibDown = false, inhibRespawnFrame = 0 },
			},
		}
	end

	local function isUnitAlive(unitID)
		if unitID == nil then
			return false
		end
		if Spring.ValidUnitID and not Spring.ValidUnitID(unitID) then
			return false
		end
		if Spring.GetUnitIsDead and Spring.GetUnitIsDead(unitID) then
			return false
		end
		return true
	end

	local function isTeamValid(teamID)
		if teamID == nil or not Spring.GetTeamInfo then
			return false
		end
		local tid = Spring.GetTeamInfo(teamID)
		return tid ~= nil
	end

	local function isVisibleTeam(teamID)
		if teamID == nil or teamID == gaiaTeamID then
			return false
		end
		if moba and moba.hiddenTeams and moba.hiddenTeams[teamID] then
			return false
		end
		return isTeamValid(teamID)
	end

	local function isMobaUnitDefName(defName)
		if not defName then
			return false
		end
		return string.sub(defName, 1, 9) == "zzz_moba_"
	end

	local function isCommanderUnitDef(ud)
		local cp = ud and ud.customParams
		if not cp then
			return false
		end
		local val = cp.iscommander
		if val == nil or val == false then
			return false
		end
		local str = tostring(val)
		return str ~= "" and str ~= "0" and str ~= "false"
	end

	local function isWardUnitDef(ud)
		return ud ~= nil and ud.name == WARD_UNIT_NAME
	end

	local function getWardUnitDefID()
		local wardDef = UnitDefNames and UnitDefNames[WARD_UNIT_NAME]
		return wardDef and wardDef.id or nil
	end

	local function removeWard(unitID, teamID)
		local list = teamWards[teamID]
		if not list then
			return
		end
		for i = #list, 1, -1 do
			if list[i] and list[i].unitID == unitID then
				table.remove(list, i)
			end
		end
		if #list == 0 then
			teamWards[teamID] = nil
		end
	end

	local function registerWard(unitID, teamID)
		if not unitID or not isVisibleTeam(teamID) then
			return
		end
		local list = teamWards[teamID]
		if not list then
			list = {}
			teamWards[teamID] = list
		end
		for i = #list, 1, -1 do
			local entry = list[i]
			if not entry or not isUnitAlive(entry.unitID) then
				table.remove(list, i)
			elseif entry.unitID == unitID then
				return
			end
		end
		local maxWards = (moba and moba.GetMaxWardsForTeam and moba.GetMaxWardsForTeam(teamID)) or WARD_MAX_PER_TEAM
		if type(maxWards) ~= "number" or maxWards < 1 then
			maxWards = WARD_MAX_PER_TEAM
		end
		while #list >= maxWards do
			local oldest = table.remove(list, 1)
			if oldest and oldest.unitID and oldest.unitID ~= unitID and isUnitAlive(oldest.unitID) and Spring.DestroyUnit then
				Spring.DestroyUnit(oldest.unitID, false, true)
			end
		end
		local curFrame = (Spring.GetGameFrame and Spring.GetGameFrame()) or 0
		list[#list + 1] = {
			unitID = unitID,
			expireFrame = curFrame + WARD_LIFETIME_FRAMES,
		}
	end

	local function configureCommanderBuildOptions()
		if commanderBuildOptionsConfigured or not moba then
			return
		end
		if not (GG and GG.DynamicBuildOptions) or not UnitDefs then
			return
		end
		local wardDefID = getWardUnitDefID()
		if not wardDefID then
			return
		end
		commanderBuildOptionsConfigured = true

		local isHeroOnly = moba.modOptions.commanderMode == "hero_only"
		local udIDs = sortedKeys(UnitDefs)
		for i = 1, #udIDs do
			local udID = udIDs[i]
			local ud = UnitDefs[udID]
			if type(ud) == "table" and isCommanderUnitDef(ud) then
				if GG.DynamicBuildOptions.Add then
					GG.DynamicBuildOptions.Add(wardDefID, udID)
				end
				if isHeroOnly and GG.DynamicBuildOptions.Remove and type(ud.buildOptions) == "table" then
					for j = 1, #ud.buildOptions do
						local optDefID = ud.buildOptions[j]
						if optDefID and optDefID ~= wardDefID then
							GG.DynamicBuildOptions.Remove(optDefID, udID)
						end
					end
				end
			end
		end
	end

	local function formatMMSS(totalSeconds)
		local sec = math.max(0, math.floor((tonumber(totalSeconds) or 0) + 0.5))
		local m = math.floor(sec / 60)
		local s = sec % 60
		return string.format("%d:%02d", m, s)
	end

	local function sideLabel(side)
		return SIDE_LABELS[side] or "Unknown"
	end

	local function laneLabel(lane)
		return LANE_LABELS[lane] or tostring(lane or "")
	end

	local function collectTeamNameLower(teamID)
		local parts = {}
		if Spring.GetTeamLuaAI then
			local luaAI = Spring.GetTeamLuaAI(teamID)
			if type(luaAI) == "string" and luaAI ~= "" then
				parts[#parts + 1] = string.lower(luaAI)
			end
		end
		if Spring.GetAIInfo then
			local a1, a2, a3, a4, a5 = Spring.GetAIInfo(teamID)
			local fields = { a1, a2, a3, a4, a5 }
			for i = 1, #fields do
				if type(fields[i]) == "string" and fields[i] ~= "" then
					parts[#parts + 1] = string.lower(fields[i])
				end
			end
		end
		if Spring.GetTeamInfo then
			local _, leader, _, isAiTeam, _, _, customTeamKeys = Spring.GetTeamInfo(teamID)
			if type(customTeamKeys) == "table" then
				local ckKeys = sortedKeys(customTeamKeys)
				for i = 1, #ckKeys do
					local v = customTeamKeys[ckKeys[i]]
					if type(v) == "string" and v ~= "" then
						parts[#parts + 1] = string.lower(v)
					end
				end
			end
			if not isAiTeam and leader and Spring.GetPlayerInfo then
				local pName = Spring.GetPlayerInfo(leader)
				if type(pName) == "string" and pName ~= "" then
					parts[#parts + 1] = string.lower(pName)
				end
			end
		end
		return table.concat(parts, " ")
	end

	local function getNonGaiaAllyTeams()
		local out = {}
		if not Spring.GetAllyTeamList then
			return out
		end
		local list = Spring.GetAllyTeamList() or {}
		for i = 1, #list do
			local allyID = list[i]
			local teams = (Spring.GetTeamList and Spring.GetTeamList(allyID)) or {}
			local hasNonGaia = false
			for j = 1, #teams do
				if teams[j] ~= gaiaTeamID then
					hasNonGaia = true
					break
				end
			end
			if hasNonGaia then
				out[#out + 1] = allyID
			end
		end
		table.sort(out)
		return out
	end

	local function getNonGaiaTeamsInAlly(allyTeamID)
		local out = {}
		if allyTeamID == nil or not Spring.GetTeamList then
			return out
		end
		local teams = Spring.GetTeamList(allyTeamID) or {}
		for i = 1, #teams do
			if teams[i] ~= gaiaTeamID then
				out[#out + 1] = teams[i]
			end
		end
		table.sort(out)
		return out
	end

	local function getAllyTeamForTeam(teamID)
		if teamID == nil or not Spring.GetTeamInfo then
			return nil
		end
		local _, _, _, _, _, allyTeamID = Spring.GetTeamInfo(teamID)
		return allyTeamID
	end

	local function findTeamByNamePattern(allTeams, pattern)
		for i = 1, #allTeams do
			local tid = allTeams[i]
			if tid ~= gaiaTeamID then
				local blob = collectTeamNameLower(tid)
				if string.find(blob, pattern, 1, true) then
					return tid
				end
			end
		end
		return nil
	end

	local function resolveSidesAndTeams(modOpts)
		local allTeams = (Spring.GetTeamList and Spring.GetTeamList()) or {}
		local allyTeams = getNonGaiaAllyTeams()

		local blueLane = tonumber(modOpts.moba_blue_lane_team)
		local redLane = tonumber(modOpts.moba_red_lane_team)

		if blueLane ~= nil and (blueLane == gaiaTeamID or not isTeamValid(blueLane)) then
			blueLane = nil
		end
		if redLane ~= nil and (redLane == gaiaTeamID or not isTeamValid(redLane)) then
			redLane = nil
		end

		if blueLane == nil then
			blueLane = findTeamByNamePattern(allTeams, "blue_lane")
		end
		if redLane == nil then
			redLane = findTeamByNamePattern(allTeams, "red_lane")
		end

		local blueAlly = blueLane and getAllyTeamForTeam(blueLane) or nil
		local redAlly = redLane and getAllyTeamForTeam(redLane) or nil

		if blueAlly == nil and allyTeams[1] ~= nil then
			if allyTeams[1] ~= redAlly then
				blueAlly = allyTeams[1]
			elseif allyTeams[2] ~= nil then
				blueAlly = allyTeams[2]
			end
		end
		if redAlly == nil then
			for i = 1, #allyTeams do
				if allyTeams[i] ~= blueAlly then
					redAlly = allyTeams[i]
					break
				end
			end
		end

		if blueLane == nil and blueAlly ~= nil then
			local blueTeams = getNonGaiaTeamsInAlly(blueAlly)
			if #blueTeams > 0 then
				blueLane = blueTeams[#blueTeams]
			end
		end
		if redLane == nil and redAlly ~= nil then
			local redTeams = getNonGaiaTeamsInAlly(redAlly)
			if #redTeams > 0 then
				local candidate = redTeams[#redTeams]
				if candidate ~= blueLane then
					redLane = candidate
				end
			end
		end

		local laneTeamBySide = {
			[0] = blueLane,
			[1] = redLane,
		}
		local allyTeamBySide = {
			[0] = blueAlly,
			[1] = redAlly,
		}
		local sideByAllyTeam = {}
		if blueAlly ~= nil then
			sideByAllyTeam[blueAlly] = 0
		end
		if redAlly ~= nil then
			sideByAllyTeam[redAlly] = 1
		end
		local hiddenTeams = {}
		if blueLane ~= nil then
			hiddenTeams[blueLane] = true
		end
		if redLane ~= nil then
			hiddenTeams[redLane] = true
		end

		return laneTeamBySide, allyTeamBySide, sideByAllyTeam, hiddenTeams
	end

	local function getVisibleTeamsForSide(side)
		local out = {}
		if not moba then
			return out
		end
		local allyTeamID = moba.allyTeamBySide[side]
		local teams = getNonGaiaTeamsInAlly(allyTeamID)
		for i = 1, #teams do
			local tid = teams[i]
			if not moba.hiddenTeams[tid] then
				out[#out + 1] = tid
			end
		end
		return out
	end

	local function getAllVisibleTeams()
		local out = {}
		if not Spring.GetTeamList then
			return out
		end
		local teams = Spring.GetTeamList() or {}
		for i = 1, #teams do
			local tid = teams[i]
			if isVisibleTeam(tid) then
				out[#out + 1] = tid
			end
		end
		table.sort(out)
		return out
	end

	local function emitMobaTelemetry(frame, winnerSide)
		if not (GG and GG.WR_EmitTelemetry) then
			return
		end
		local f = math.max(0, math.floor(tonumber(frame) or 0))
		local champions = {}
		local visibleTeams = getAllVisibleTeams()
		for i = 1, #visibleTeams do
			local tid = visibleTeams[i]
			local classId = tostring((Spring.GetTeamRulesParam and Spring.GetTeamRulesParam(tid, "moba_class")) or "")
			local cmdDef = commanderDefNameByTeam[tid] or "commander"
			local defName = (classId ~= "") and (classId .. " (" .. cmdDef .. ")") or cmdDef
			local gold = 0
			if Spring.GetTeamResources then
				local m = Spring.GetTeamResources(tid, "metal")
				gold = math.floor((tonumber(m) or 0) + 0.5)
			end
			champions[#champions + 1] = {
				defName = defName,
				team = tid,
				level = tonumber(Spring.GetTeamRulesParam and Spring.GetTeamRulesParam(tid, "moba_com_level")) or 1,
				kills = tonumber(Spring.GetTeamRulesParam and Spring.GetTeamRulesParam(tid, "moba_kills")) or 0,
				deaths = tonumber(Spring.GetTeamRulesParam and Spring.GetTeamRulesParam(tid, "moba_deaths")) or 0,
				assists = tonumber(Spring.GetTeamRulesParam and Spring.GetTeamRulesParam(tid, "moba_assists")) or 0,
				gold = gold,
			}
		end
		local fallList = (GG.WR_JsonArray and GG.WR_JsonArray(turretFallTimes)) or turretFallTimes
		local champList = (GG.WR_JsonArray and GG.WR_JsonArray(champions)) or champions
		GG.WR_EmitTelemetry({
			gameMode = "moba",
			gameFrame = f,
			durationSec = math.floor(f / 30),
			winner = winnerSide,
			blueKills = tonumber(Spring.GetGameRulesParam and Spring.GetGameRulesParam("moba_blue_kills")) or 0,
			redKills = tonumber(Spring.GetGameRulesParam and Spring.GetGameRulesParam("moba_red_kills")) or 0,
			turretFallTimes = fallList,
			champions = champList,
		})
	end

	local function applyStructureScale(unitID, scale)
		if not unitID or not scale or scale == 1.0 then
			return
		end
		if not (Spring.GetUnitHealth and Spring.SetUnitMaxHealth and Spring.SetUnitHealth) then
			return
		end
		local _, maxHp = Spring.GetUnitHealth(unitID)
		if maxHp and maxHp > 0 then
			local newMax = math.max(1, math.floor(maxHp * scale + 0.5))
			Spring.SetUnitMaxHealth(unitID, newMax)
			Spring.SetUnitHealth(unitID, newMax)
		end
	end

	local function spawnStructureUnit(defName, fx, fz, side, facing)
		if not moba then
			return nil
		end
		local laneTeam = moba.laneTeamBySide[side]
		if laneTeam == nil then
			Spring.Echo("[MOBA Core] Missing lane team for side " .. tostring(side) .. "; cannot spawn " .. tostring(defName))
			return nil
		end
		if not (UnitDefNames and UnitDefNames[defName]) then
			Spring.Echo("[MOBA Core] Missing UnitDef '" .. tostring(defName) .. "'")
			return nil
		end
		local x, y, z = moba.MapFracToWorld(fx, fz)
		local uid = Spring.CreateUnit(defName, x, y, z, facing, laneTeam)
		if not uid then
			Spring.Echo("[MOBA Core] Failed to create unit '" .. tostring(defName) .. "' for side " .. tostring(side))
			return nil
		end
		mobaUnits[uid] = true
		applyStructureScale(uid, moba.modOptions.towerScale)
		if Spring.SetUnitAlwaysVisible then
			Spring.SetUnitAlwaysVisible(uid, true)
		end
		return uid, x, y, z
	end

	local function addTeamRulesParam(teamID, key, delta)
		if not isVisibleTeam(teamID) then
			return
		end
		local cur = tonumber((Spring.GetTeamRulesParam and Spring.GetTeamRulesParam(teamID, key)) or 0) or 0
		Spring.SetTeamRulesParam(teamID, key, cur + delta, PUBLIC_PARAM)
	end

	local function addGameRulesParam(key, delta)
		local cur = tonumber((Spring.GetGameRulesParam and Spring.GetGameRulesParam(key)) or 0) or 0
		Spring.SetGameRulesParam(key, cur + delta, PUBLIC_PARAM)
	end

	local function hasEnemyMinionNearby(unitID, structSide)
		if not (Spring.GetUnitPosition and Spring.GetUnitsInCylinder) then
			return false
		end
		local ux, _, uz = Spring.GetUnitPosition(unitID)
		if not ux or not uz then
			return false
		end
		local nearby = Spring.GetUnitsInCylinder(ux, uz, BACKDOOR_RADIUS) or {}
		for i = 1, #nearby do
			local nid = nearby[i]
			if nid ~= unitID and isUnitAlive(nid) and moba.IsLaneMinion(nid) then
				local nTeam = Spring.GetUnitTeam and Spring.GetUnitTeam(nid)
				local nSide = nTeam and moba.GetSideForTeam(nTeam)
				if nSide ~= nil and nSide ~= structSide then
					return true
				end
			end
		end
		return false
	end

	local function createMobaApi(layout, modOpts)
		local laneTeamBySide, allyTeamBySide, sideByAllyTeam, hiddenTeams = resolveSidesAndTeams(modOpts)

		local parsedOpts = {
			waveInterval = math.max(5, tonumber(modOpts.moba_wave_interval) or 30),
			respawnScale = math.max(0.05, tonumber(modOpts.moba_respawn_scale) or 1.0),
			towerScale = math.max(0.05, tonumber(modOpts.moba_tower_scale) or 1.0),
			buffDuration = math.max(10, tonumber(modOpts.moba_buff_duration) or 120),
			commanderMode = tostring(modOpts.moba_commander_mode or "standard"),
			inhibRespawn = math.max(1, tonumber(modOpts.moba_inhib_respawn) or 300),
			turretPlating = tostring(modOpts.moba_turret_plating or "1") == "1",
			passiveMetal = math.max(0, tonumber(modOpts.moba_passive_metal) or 2),
		}

		local api = {
			active = true,
			gameOver = false,
			layout = layout,
			modOptions = parsedOpts,
			laneTeamBySide = laneTeamBySide,
			allyTeamBySide = allyTeamBySide,
			sideByAllyTeam = sideByAllyTeam,
			hiddenTeams = hiddenTeams,
			structures = {
				[0] = makeEmptySideStructures(),
				[1] = makeEmptySideStructures(),
			},
			turretMeta = {},
			inhibMeta = {},
			nexusMeta = {},
			fountainMeta = {},
		}

		function api.MapFracToWorld(fx, fz)
			local mapW = (Game and Game.mapSizeX) or 8192
			local mapH = (Game and Game.mapSizeZ) or 8192
			local x = (tonumber(fx) or 0.5) * mapW
			local z = (tonumber(fz) or 0.5) * mapH
			local y = (Spring.GetGroundHeight and Spring.GetGroundHeight(x, z)) or 0
			return x, y, z
		end

		function api.SendBanner(kind, title, subtitle, side)
			local k = tostring(kind or "info")
			local t = tostring(title or "")
			local s = tostring(subtitle or "")
			local sd = tonumber(side)
			if sd == nil then
				sd = -1
			end
			local logLine = "[MOBA Banner][" .. k .. "] " .. t
			if s ~= "" then
				logLine = logLine .. " - " .. s
			end
			Spring.Echo(logLine)
			if SendToUnsynced then
				SendToUnsynced("MobaBanner", k, t, s, sd)
			end
		end

		function api.GrantTeamBounty(teamID, metal, energy)
			if not isVisibleTeam(teamID) or not Spring.AddTeamResource then
				return
			end
			local m = tonumber(metal) or 0
			local e = tonumber(energy) or 0
			if m > 0 then
				Spring.AddTeamResource(teamID, "metal", m)
			end
			if e > 0 then
				Spring.AddTeamResource(teamID, "energy", e)
			end
		end

		function api.GetSideForTeam(teamID)
			if teamID == nil or teamID == gaiaTeamID then
				return nil
			end
			local allyTeamID = getAllyTeamForTeam(teamID)
			if allyTeamID == nil then
				return nil
			end
			return api.sideByAllyTeam[allyTeamID]
		end

		function api.IsVisibleTeam(teamID)
			return isVisibleTeam(teamID)
		end

		function api.IsLaneMinion(unitID)
			if not unitID or not Spring.GetUnitDefID or not UnitDefs then
				return false
			end
			local udid = Spring.GetUnitDefID(unitID)
			local ud = udid and UnitDefs[udid]
			local cp = ud and ud.customParams
			return (cp and tostring(cp.is_lane_minion or "") == "1") or false
		end

		function api.IsCommander(unitID)
			if not unitID or not Spring.GetUnitDefID or not UnitDefs then
				return false
			end
			local udid = Spring.GetUnitDefID(unitID)
			local ud = udid and UnitDefs[udid]
			return isCommanderUnitDef(ud)
		end

		function api.ApplyCommanderBaseline(unitID)
			if not unitID or not isUnitAlive(unitID) or not api.IsCommander(unitID) then
				return false
			end
			local applied = false
			if GG and GG.UnitAttributes and GG.UnitAttributes.SetUnitModifier then
				GG.UnitAttributes.SetUnitModifier(unitID, "speed", COMMANDER_SPEED_MULT, COMMANDER_BASE_SOURCE)
				GG.UnitAttributes.SetUnitModifier(unitID, "turnRate", COMMANDER_TURN_RATE_MULT, COMMANDER_BASE_SOURCE)
				GG.UnitAttributes.SetUnitModifier(unitID, "maxAcc", COMMANDER_MAX_ACC_MULT, COMMANDER_BASE_SOURCE)
				GG.UnitAttributes.SetUnitModifier(unitID, "maxDec", COMMANDER_MAX_DEC_MULT, COMMANDER_BASE_SOURCE)
				applied = true
			end
			local teamID = Spring.GetUnitTeam and Spring.GetUnitTeam(unitID)
			if api.ApplyChampionAndItemsToUnit and teamID ~= nil then
				api.ApplyChampionAndItemsToUnit(unitID, teamID)
			end
			return applied
		end

		function api.GetFountainSpawnPoint(side, slotIndex, totalCount)
			local sideLayout = api.layout and api.layout.sides and api.layout.sides[side]
			if not sideLayout or not sideLayout.fountain then
				return nil, nil, nil
			end
			local fx, fy, fz = api.MapFracToWorld(sideLayout.fountain.x, sideLayout.fountain.z)
			local dx = (side == 0) and 0.70710678 or -0.70710678
			local dz = (side == 0) and -0.70710678 or 0.70710678
			if sideLayout.nexus then
				local nx, _, nz = api.MapFracToWorld(sideLayout.nexus.x, sideLayout.nexus.z)
				local vx, vz = nx - fx, nz - fz
				local len = math.sqrt(vx * vx + vz * vz)
				if len > 0.001 then
					dx, dz = vx / len, vz / len
				end
			end
			local px, pz = -dz, dx
			local idx = math.max(0, math.floor(tonumber(slotIndex) or 0))
			local total = math.max(idx + 1, math.floor(tonumber(totalCount) or 1))
			-- Align with the 5 iconic LoL Commander Summoning Pads on the raised marble dais (r = 112)
			local padAnglesDeg = { 0, -28, 28, -56, 56 }
			local forward, lateral
			if idx < #padAnglesDeg then
				local angRad = math.rad(padAnglesDeg[idx + 1])
				local padR = 112.0
				forward = math.cos(angRad) * padR
				lateral = math.sin(angRad) * padR
			else
				local extra = idx - #padAnglesDeg
				local row = math.floor(extra / 3)
				local col = extra % 3
				local rowCount = math.min(3, total - #padAnglesDeg - row * 3)
				lateral = (col - (rowCount - 1) * 0.5) * 62.0
				forward = 62.0 - row * 46.0
			end
			local sx = fx + dx * forward + px * lateral
			local sz = fz + dz * forward + pz * lateral
			local sy = (Spring.GetGroundHeight and Spring.GetGroundHeight(sx, sz)) or fy
			return sx, sy, sz
		end

		function api.IsTurretInvulnerable(unitID)
			if not unitID then
				return false
			end
			if api.fountainMeta[unitID] then
				return true, "fountain"
			end
			local nMeta = api.nexusMeta[unitID]
			if nMeta then
				local sideStruct = api.structures[nMeta.side]
				if sideStruct and sideStruct.nexusTurrets then
					local ntKeys = sortedKeys(sideStruct.nexusTurrets)
					for i = 1, #ntKeys do
						local ntID = sideStruct.nexusTurrets[ntKeys[i]]
						if isUnitAlive(ntID) then
							return true, "nexus_turrets_alive"
						end
					end
				end
				return false
			end
			local iMeta = api.inhibMeta[unitID]
			if iMeta then
				local sideStruct = api.structures[iMeta.side]
				local laneState = sideStruct and sideStruct.lanes[iMeta.lane]
				if laneState and isUnitAlive(laneState.turrets.t3) then
					return true, "t3_alive"
				end
				return false
			end
			local tMeta = api.turretMeta[unitID]
			if tMeta then
				local sideStruct = api.structures[tMeta.side]
				if not sideStruct then
					return false
				end
				if tMeta.tier == "nexus" then
					local anyInhibDown = false
					for i = 1, #LANES do
						local laneState = sideStruct.lanes[LANES[i]]
						if laneState and laneState.inhibDown then
							anyInhibDown = true
							break
						end
					end
					if not anyInhibDown then
						return true, "all_inhibs_alive"
					end
					return false
				end
				local laneState = sideStruct.lanes[tMeta.lane]
				if not laneState then
					return false
				end
				if tMeta.tier == "t3" then
					if isUnitAlive(laneState.turrets.t2) then
						return true, "t2_alive"
					end
					return false
				elseif tMeta.tier == "t2" then
					if isUnitAlive(laneState.turrets.t1) then
						return true, "t1_alive"
					end
					return false
				end
			end
			return false
		end

		function api.SpawnInhibitor(side, lane)
			local sideLayout = api.layout and api.layout.sides and api.layout.sides[side]
			local laneLayout = sideLayout and sideLayout.lanes and sideLayout.lanes[lane]
			local sideStruct = api.structures[side]
			local laneState = sideStruct and sideStruct.lanes and sideStruct.lanes[lane]
			if not laneLayout or not laneLayout.inhibitor or not laneState then
				return nil
			end

			local facing = (side == 0) and 2 or 0
			local uid, x, y, z = spawnStructureUnit("zzz_moba_inhibitor", laneLayout.inhibitor.x, laneLayout.inhibitor.z, side, facing)
			if not uid then
				return nil
			end

			laneState.inhib = uid
			laneState.inhibDown = false
			laneState.inhibRespawnFrame = 0
			api.inhibMeta[uid] = { side = side, lane = lane }
			Spring.SetGameRulesParam("moba_inhib_" .. tostring(side) .. "_" .. lane, 0, PUBLIC_PARAM)
			if Spring.SpawnCEG and x and y and z then
				pcall(Spring.SpawnCEG, "commander-spawn", x, y, z)
			end
			return uid
		end

		return api
	end

	local function configureTeamResources()
		if not Spring.SetTeamResource then
			return
		end
		local visibleTeams = getAllVisibleTeams()
		for i = 1, #visibleTeams do
			local tid = visibleTeams[i]
			Spring.SetTeamResource(tid, "ms", 25000)
			if Spring.SetTeamShareLevel then
				Spring.SetTeamShareLevel(tid, "metal", 1.0)
			end
		end
	end

	local function initializeRulesParams()
		Spring.SetGameRulesParam("moba_active", 1, PUBLIC_PARAM)
		Spring.SetGameRulesParam("moba_blue_kills", 0, PUBLIC_PARAM)
		Spring.SetGameRulesParam("moba_red_kills", 0, PUBLIC_PARAM)
		Spring.SetGameRulesParam("moba_blue_turrets", 0, PUBLIC_PARAM)
		Spring.SetGameRulesParam("moba_red_turrets", 0, PUBLIC_PARAM)
		Spring.SetGameRulesParam("moba_blue_drakes", 0, PUBLIC_PARAM)
		Spring.SetGameRulesParam("moba_red_drakes", 0, PUBLIC_PARAM)
		Spring.SetGameRulesParam("moba_blue_soul", 0, PUBLIC_PARAM)
		Spring.SetGameRulesParam("moba_red_soul", 0, PUBLIC_PARAM)

		for side = 0, 1 do
			for i = 1, #LANES do
				Spring.SetGameRulesParam("moba_inhib_" .. tostring(side) .. "_" .. LANES[i], 0, PUBLIC_PARAM)
			end
		end

		local hiddenIds = sortedKeys(moba.hiddenTeams)
		for i = 1, #hiddenIds do
			local tid = hiddenIds[i]
			if moba.hiddenTeams[tid] and isTeamValid(tid) then
				Spring.SetTeamRulesParam(tid, "moba_hidden_team", 1, PUBLIC_PARAM)
			end
		end

		local visibleTeams = getAllVisibleTeams()
		for i = 1, #visibleTeams do
			local tid = visibleTeams[i]
			Spring.SetTeamRulesParam(tid, "moba_kills", 0, PUBLIC_PARAM)
			Spring.SetTeamRulesParam(tid, "moba_deaths", 0, PUBLIC_PARAM)
			Spring.SetTeamRulesParam(tid, "moba_assists", 0, PUBLIC_PARAM)
			Spring.SetTeamRulesParam(tid, "moba_cs", 0, PUBLIC_PARAM)
			Spring.SetTeamRulesParam(tid, "moba_respawn_frame", 0, PUBLIC_PARAM)
		end
		configureTeamResources()
	end

	local function stripAllFeatureResources()
		if featuresStripped then
			return
		end
		featuresStripped = true
		if not (Spring.GetAllFeatures and Spring.SetFeatureResources) then
			return
		end
		local features = Spring.GetAllFeatures() or {}
		for i = 1, #features do
			pcall(Spring.SetFeatureResources, features[i], 0, 0)
		end
	end

	local function sweepHiddenTeamStarterUnits()
		if not (Spring.GetTeamUnits and Spring.DestroyUnit) then
			return
		end
		local hiddenIds = sortedKeys(moba.hiddenTeams)
		for h = 1, #hiddenIds do
			local tid = hiddenIds[h]
			if moba.hiddenTeams[tid] and isTeamValid(tid) then
				local units = Spring.GetTeamUnits(tid) or {}
				for i = 1, #units do
					local uid = units[i]
					if not mobaUnits[uid] then
						local udid = Spring.GetUnitDefID and Spring.GetUnitDefID(uid)
						local ud = udid and UnitDefs and UnitDefs[udid]
						local cp = ud and ud.customParams
						local isMinion = cp and tostring(cp.is_lane_minion or "") == "1"
						local isMobaDef = ud and isMobaUnitDefName(ud.name)
						if not isMinion and not isMobaDef then
							pendingHiddenCleanup[uid] = true
						end
					end
				end
			end
		end
	end

	local function flushPendingHiddenCleanup()
		if not next(pendingHiddenCleanup) or not Spring.DestroyUnit then
			return
		end
		local cleanupIds = sortedKeys(pendingHiddenCleanup)
		for i = 1, #cleanupIds do
			local uid = cleanupIds[i]
			pendingHiddenCleanup[uid] = nil
			if isUnitAlive(uid) and not mobaUnits[uid] then
				Spring.DestroyUnit(uid, false, true)
			end
		end
	end

	local function sculptFountainTerraces()
		if terracesSculpted or not moba or not moba.layout or not moba.layout.sides then
			return
		end
		terracesSculpted = true
		if not (Spring.SetHeightMapFunc and Spring.SetHeightMap and Spring.GetGroundHeight) then
			return
		end

		local step = (Game and Game.squareSize) or 8
		local mapW = (Game and Game.mapSizeX) or 8192
		local mapH = (Game and Game.mapSizeZ) or 8192
		local flatR = FOUNTAIN_TERRACE_FLAT_RADIUS
		local outerR = FOUNTAIN_TERRACE_OUTER_RADIUS
		local rampSpan = outerR - flatR
		local deltaH = FOUNTAIN_TERRACE_HEIGHT

		local ok, err = pcall(Spring.SetHeightMapFunc, function()
			for side = 0, 1 do
				local sideLayout = moba.layout.sides[side]
				if sideLayout and sideLayout.fountain and sideLayout.fountain.x and sideLayout.fountain.z then
					local fx, _, fz = moba.MapFracToWorld(sideLayout.fountain.x, sideLayout.fountain.z)
					local baseH = Spring.GetGroundHeight(fx, fz) or 0
					local targetTop = baseH + deltaH
					local minX = math.max(0, math.floor((fx - outerR - step) / step) * step)
					local maxX = math.min(mapW, math.ceil((fx + outerR + step) / step) * step)
					local minZ = math.max(0, math.floor((fz - outerR - step) / step) * step)
					local maxZ = math.min(mapH, math.ceil((fz + outerR + step) / step) * step)

					for x = minX, maxX, step do
						local dx = x - fx
						local dxSq = dx * dx
						for z = minZ, maxZ, step do
							local dz = z - fz
							local dist = math.sqrt(dxSq + dz * dz)
							if dist <= flatR then
								Spring.SetHeightMap(x, z, targetTop)
							elseif dist < outerR then
								local t = (dist - flatR) / rampSpan
								local s = 0.5 * (1.0 + math.cos(math.pi * t))
								local curH = Spring.GetGroundHeight(x, z) or baseH
								local blendBase = baseH * s + curH * (1.0 - s)
								Spring.SetHeightMap(x, z, blendBase + deltaH * s)
							end
						end
					end
				end
			end
		end)
		if not ok then
			Spring.Echo("[MOBA Core] sculptFountainTerraces failed: " .. tostring(err))
		end
	end

	local function spawnAllStructures()
		if structuresSpawned or not moba or not moba.layout then
			return
		end
		structuresSpawned = true

		for side = 0, 1 do
			local sideLayout = moba.layout.sides and moba.layout.sides[side]
			local sideStruct = moba.structures[side]
			local facing = (side == 0) and 2 or 0

			if sideLayout and sideStruct then
				if sideLayout.fountain then
					local fid = spawnStructureUnit("zzz_moba_fountain", sideLayout.fountain.x, sideLayout.fountain.z, side, facing)
					if fid then
						sideStruct.fountain = fid
						moba.fountainMeta[fid] = { side = side }
					end
				end

				if sideLayout.nexus then
					local nid = spawnStructureUnit("zzz_moba_nexus", sideLayout.nexus.x, sideLayout.nexus.z, side, facing)
					if nid then
						sideStruct.nexus = nid
						moba.nexusMeta[nid] = { side = side, lastDamagedFrame = -9999 }
					end
				end

				if sideLayout.nexusTurrets then
					for i = 1, #sideLayout.nexusTurrets do
						local nt = sideLayout.nexusTurrets[i]
						local ntid = spawnStructureUnit("zzz_moba_turret_nexus", nt.x, nt.z, side, facing)
						if ntid then
							sideStruct.nexusTurrets[i] = ntid
							moba.turretMeta[ntid] = {
								side = side,
								lane = "nexus",
								tier = "nexus",
								id = nt.id or ("nexus_" .. tostring(i)),
								platesRemaining = 0,
								heatTargetID = nil,
								heatStacks = 0,
								heatLastFrame = -9999,
							}
						end
					end
				end

				if sideLayout.lanes then
					for i = 1, #LANES do
						local lane = LANES[i]
						local laneLayout = sideLayout.lanes[lane]
						local laneState = sideStruct.lanes[lane]
						if laneLayout and laneState then
							moba.SpawnInhibitor(side, lane)

							if laneLayout.turrets then
								local tiers = { "t1", "t2", "t3" }
								for t = 1, #tiers do
									local tier = tiers[t]
									local tPos = laneLayout.turrets[tier]
									if tPos then
										local defName = "zzz_moba_turret_" .. tier
										local tid = spawnStructureUnit(defName, tPos.x, tPos.z, side, facing)
										if tid then
											laneState.turrets[tier] = tid
											moba.turretMeta[tid] = {
												side = side,
												lane = lane,
												tier = tier,
												platesRemaining = (tier == "t1" and moba.modOptions.turretPlating) and PLATE_MAX_COUNT or 0,
												heatTargetID = nil,
												heatStacks = 0,
												heatLastFrame = -9999,
											}
										end
									end
								end
							end
						end
					end
				end
			end
		end

		sweepHiddenTeamStarterUnits()
	end

	local function positionStartingCommanders()
		if commandersPositioned or not moba or not moba.layout then
			return
		end
		commandersPositioned = true

		for side = 0, 1 do
			local visibleTeams = getVisibleTeamsForSide(side)
			local commanders = {}
			for i = 1, #visibleTeams do
				local tid = visibleTeams[i]
				local units = (Spring.GetTeamUnits and Spring.GetTeamUnits(tid)) or {}
				table.sort(units)
				for j = 1, #units do
					local uid = units[j]
					if isUnitAlive(uid) and moba.IsCommander(uid) then
						local udid = Spring.GetUnitDefID and Spring.GetUnitDefID(uid)
						local ud = udid and UnitDefs and UnitDefs[udid]
						if ud and ud.name then
							commanderDefNameByTeam[tid] = ud.name
						end
						commanders[#commanders + 1] = uid
					end
				end
			end

			local count = #commanders
			for i = 1, count do
				local uid = commanders[i]
				moba.ApplyCommanderBaseline(uid)
				local sx, sy, sz = moba.GetFountainSpawnPoint(side, i - 1, count)
				if sx and sz then
					local groundY = (Spring.GetGroundHeight and Spring.GetGroundHeight(sx, sz)) or sy
					if Spring.SetUnitPosition then
						if groundY ~= nil then
							Spring.SetUnitPosition(uid, sx, groundY, sz)
						else
							Spring.SetUnitPosition(uid, sx, sz)
						end
					end
					if Spring.SetUnitVelocity then
						Spring.SetUnitVelocity(uid, 0, 0, 0)
					end
					if Spring.GiveOrderToUnit and CMD and CMD.STOP then
						Spring.GiveOrderToUnit(uid, CMD.STOP, {}, 0)
					end
				end
			end
		end
	end

	local function destroyLosingStructures(losingSide)
		if not Spring.DestroyUnit then
			return
		end
		local sideStruct = moba.structures[losingSide]
		if not sideStruct then
			return
		end
		if sideStruct.nexusTurrets then
			local ntKeys = sortedKeys(sideStruct.nexusTurrets)
			for i = 1, #ntKeys do
				local uid = sideStruct.nexusTurrets[ntKeys[i]]
				if isUnitAlive(uid) then
					Spring.DestroyUnit(uid, true, false)
				end
			end
		end
		local tiers = { "t1", "t2", "t3" }
		for i = 1, #LANES do
			local laneState = sideStruct.lanes[LANES[i]]
			if laneState then
				if isUnitAlive(laneState.inhib) then
					Spring.DestroyUnit(laneState.inhib, true, false)
				end
				for t = 1, #tiers do
					local tid = laneState.turrets[tiers[t]]
					if isUnitAlive(tid) then
						Spring.DestroyUnit(tid, true, false)
					end
				end
			end
		end
		if isUnitAlive(sideStruct.fountain) then
			Spring.DestroyUnit(sideStruct.fountain, true, false)
		end
	end

	local function grantProximityMinionBounty(killedUnitID, killerTeam, bounty)
		if not (Spring.GetUnitPosition and Spring.GetUnitsInCylinder) then
			return
		end
		local ux, _, uz = Spring.GetUnitPosition(killedUnitID)
		if not ux or not uz then
			return
		end
		local killerSide = moba.GetSideForTeam(killerTeam)
		if killerSide == nil then
			return
		end
		local nearby = Spring.GetUnitsInCylinder(ux, uz, PROXIMITY_BOUNTY_RADIUS) or {}
		local bestTeam = nil
		local bestDistSq = math.huge
		for i = 1, #nearby do
			local uid = nearby[i]
			if isUnitAlive(uid) and moba.IsCommander(uid) then
				local uTeam = Spring.GetUnitTeam and Spring.GetUnitTeam(uid)
				if isVisibleTeam(uTeam) and moba.GetSideForTeam(uTeam) == killerSide then
					local cx, _, cz = Spring.GetUnitPosition(uid)
					if cx and cz then
						local ddx, ddz = cx - ux, cz - uz
						local dSq = ddx * ddx + ddz * ddz
						if dSq < bestDistSq or (dSq == bestDistSq and (bestTeam == nil or uTeam < bestTeam)) then
							bestDistSq = dSq
							bestTeam = uTeam
						end
					end
				end
			end
		end
		if bestTeam ~= nil then
			local ambient = bounty * PROXIMITY_BOUNTY_MULT
			if ambient > 0 then
				moba.GrantTeamBounty(bestTeam, ambient, 0)
			end
		end
	end

	function gadget:Initialize()
		if not isMobaModeEnabled() then
			gadgetHandler:RemoveGadget(self)
			return
		end

		local ok, layout = pcall(VFS.Include, "luarules/configs/moba_rift_layout.lua")
		if not ok or type(layout) ~= "table" then
			Spring.Echo("[MOBA Core] Failed to load moba_rift_layout.lua: " .. tostring(layout))
			gadgetHandler:RemoveGadget(self)
			return
		end

		gaiaTeamID = (Spring.GetGaiaTeamID and Spring.GetGaiaTeamID()) or -1
		local modOpts = (Spring.GetModOptions and Spring.GetModOptions()) or {}
		moba = createMobaApi(layout, modOpts)
		GG.Moba = moba
		active = true

		initializeRulesParams()
		if gadgetHandler and gadgetHandler.RegisterAllowCommand and CMD then
			if CMD.RECLAIM ~= nil then
				gadgetHandler:RegisterAllowCommand(CMD.RECLAIM)
			end
			if CMD.RESURRECT ~= nil then
				gadgetHandler:RegisterAllowCommand(CMD.RESURRECT)
			end
			if CMD.CAPTURE ~= nil then
				gadgetHandler:RegisterAllowCommand(CMD.CAPTURE)
			end
		end
		Spring.Echo(
			"[MOBA Core] Initialized (Blue laneTeam="
				.. tostring(moba.laneTeamBySide[0])
				.. ", Red laneTeam="
				.. tostring(moba.laneTeamBySide[1])
				.. ", mode="
				.. moba.modOptions.commanderMode
				.. ")"
		)
	end

	function gadget:GameStart()
		if not active then
			return
		end
		configureTeamResources()
		configureCommanderBuildOptions()
		stripAllFeatureResources()
		sculptFountainTerraces()
		spawnAllStructures()
		sweepHiddenTeamStarterUnits()
	end

	function gadget:FeatureCreated(featureID, allyTeamID)
		if not active or not featureID then
			return
		end
		if Spring.SetFeatureResources then
			pcall(Spring.SetFeatureResources, featureID, 0, 0)
		end
		local frame = (Spring.GetGameFrame and Spring.GetGameFrame()) or 0
		if frame > 0 and Spring.DestroyFeature then
			-- Immediately remove any dead-unit corpses/wrecks/heaps so bodies never yield gold
			pcall(Spring.DestroyFeature, featureID)
		end
	end

	function gadget:AllowCommand(unitID, unitDefID, unitTeam, cmdID, cmdParams, cmdOptions)
		if not active or not moba or not CMD then
			return true
		end
		if cmdID == CMD.RESURRECT or cmdID == CMD.CAPTURE then
			return false
		end
		if cmdID == CMD.RECLAIM then
			if moba.modOptions.commanderMode == "hero_only" then
				return false
			end
			-- In Standard Build mode, block area reclaim, feature/corpse reclaim, and enemy/gaia unit reclaim
			if type(cmdParams) ~= "table" or #cmdParams ~= 1 then
				return false
			end
			local targetID = tonumber(cmdParams[1])
			local maxUnits = (Game and Game.maxUnits) or 32000
			if not targetID or targetID >= maxUnits then
				return false
			end
			if not (Spring.ValidUnitID and Spring.ValidUnitID(targetID)) then
				return false
			end
			local targetTeam = Spring.GetUnitTeam and Spring.GetUnitTeam(targetID)
			if targetTeam ~= unitTeam then
				return false
			end
		end
		return true
	end

	function gadget:UnitCreated(unitID, unitDefID, unitTeam)
		if not active or not moba then
			return
		end
		local ud = unitDefID and UnitDefs and UnitDefs[unitDefID]
		if moba.hiddenTeams[unitTeam] and not mobaUnits[unitID] then
			local cp = ud and ud.customParams
			local isMinion = cp and tostring(cp.is_lane_minion or "") == "1"
			local isMobaDef = ud and isMobaUnitDefName(ud.name)
			if not isMinion and not isMobaDef then
				pendingHiddenCleanup[unitID] = true
			end
			return
		end
		if isVisibleTeam(unitTeam) then
			if isCommanderUnitDef(ud) then
				if ud and ud.name then
					commanderDefNameByTeam[unitTeam] = ud.name
				end
				moba.ApplyCommanderBaseline(unitID)
			end
		end
	end

	-- Starting or cancelling construction must not evict a working ward.
	function gadget:UnitFinished(unitID, unitDefID, unitTeam)
		if active and moba and isWardUnitDef(UnitDefs[unitDefID]) then
			registerWard(unitID, unitTeam)
		end
	end

	function gadget:AllowUnitTransfer(unitID, unitDefID, oldTeam, newTeam, capture)
		if active then
			return false
		end
		return true
	end

	function gadget:AllowUnitCreation(unitDefID, builderID, builderTeam, x, y, z)
		if not active or not moba then
			return true
		end
		if moba.modOptions.commanderMode == "hero_only" then
			if builderID == nil or not isVisibleTeam(builderTeam) then
				return true
			end
			local wardDefID = getWardUnitDefID()
			if wardDefID and unitDefID == wardDefID then
				return true
			end
			local ud = unitDefID and UnitDefs and UnitDefs[unitDefID]
			if isWardUnitDef(ud) then
				return true
			end
			return false
		end
		return true
	end

	function gadget:UnitPreDamaged(unitID, unitDefID, unitTeam, damage, paralyzer, weaponDefID, projectileID, attackerID, attackerDefID, attackerTeam)
		if not active or not moba or gameOver then
			return damage
		end
		if damage == nil or damage <= 0 then
			return damage
		end

		if moba.fountainMeta[unitID] then
			return 0, 0
		end

		local nMeta = moba.nexusMeta[unitID]
		local iMeta = moba.inhibMeta[unitID]
		local tMeta = moba.turretMeta[unitID]
		local structMeta = nMeta or iMeta or tMeta

		if structMeta then
			if attackerTeam ~= nil and moba.GetSideForTeam(attackerTeam) == structMeta.side then
				return 0, 0
			end
			if moba.IsTurretInvulnerable(unitID) then
				return 0, 0
			end

			local curFrame = (Spring.GetGameFrame and Spring.GetGameFrame()) or 0
			local outDamage = damage

			if (tMeta or iMeta) and not hasEnemyMinionNearby(unitID, structMeta.side) then
				outDamage = outDamage * BACKDOOR_DAMAGE_MULT
			end

			if tMeta and tMeta.tier == "t1" and curFrame <= FORTIFICATION_END_FRAME then
				outDamage = outDamage * FORTIFICATION_MULT
			end

			if tMeta and tMeta.tier == "t1" and moba.modOptions.turretPlating and curFrame <= PLATING_END_FRAME and (tMeta.platesRemaining or 0) > 0 then
				outDamage = outDamage * PLATE_ARMOR_MULT
				if Spring.GetUnitHealth then
					local hp, maxHp = Spring.GetUnitHealth(unitID)
					if hp and maxHp and maxHp > 0 then
						local postHp = hp - outDamage
						local newPlates = math.max(0, math.min(PLATE_MAX_COUNT, math.ceil((postHp / maxHp) * PLATE_MAX_COUNT)))
						while tMeta.platesRemaining > newPlates do
							tMeta.platesRemaining = tMeta.platesRemaining - 1
							local attackSide = 1 - tMeta.side
							if isVisibleTeam(attackerTeam) and moba.GetSideForTeam(attackerTeam) == attackSide then
								moba.GrantTeamBounty(attackerTeam, PLATE_BOUNTY_METAL, 0)
							end
							moba.SendBanner(
								"turret",
								"Turret Plate Destroyed!",
								sideLabel(tMeta.side) .. " " .. laneLabel(tMeta.lane) .. " T1 (+" .. tostring(PLATE_BOUNTY_METAL) .. "M)",
								attackSide
							)
						end
					end
				end
			end

			if nMeta then
				nMeta.lastDamagedFrame = curFrame
			end

			return outDamage, 0
		end

		if attackerID and moba.turretMeta[attackerID] then
			local atkMeta = moba.turretMeta[attackerID]
			local towerDmgMult = (moba.modOptions and moba.modOptions.towerScale) or 1.0
			local outDmg = damage * towerDmgMult
			if moba.IsCommander(unitID) then
				local curFrame = (Spring.GetGameFrame and Spring.GetGameFrame()) or 0
				if atkMeta.heatTargetID == unitID and (curFrame - (atkMeta.heatLastFrame or -9999)) <= TURRET_HEAT_WINDOW then
					atkMeta.heatStacks = math.min(TURRET_HEAT_MAX_STACKS, (atkMeta.heatStacks or 0) + 1)
				else
					atkMeta.heatTargetID = unitID
					atkMeta.heatStacks = 0
				end
				atkMeta.heatLastFrame = curFrame
				local heatMult = 1.0 + TURRET_HEAT_STEP * atkMeta.heatStacks
				return outDmg * heatMult
			end
			return outDmg
		end

		return damage
	end

	function gadget:UnitDestroyed(unitID, unitDefID, unitTeam, attackerID, attackerDefID, attackerTeam)
		if not active or not moba then
			return
		end

		mobaUnits[unitID] = nil
		pendingHiddenCleanup[unitID] = nil
		local target = moba.GetEvolutionTarget and moba.GetEvolutionTarget(unitID)
		if target then
			for _, turret in pairs(moba.turretMeta) do
				if turret.heatTargetID == unitID then turret.heatTargetID = target end
			end
		end
		if unitTeam ~= nil and teamWards[unitTeam] then
			removeWard(unitID, unitTeam)
		end

		local curFrame = (Spring.GetGameFrame and Spring.GetGameFrame()) or 0

		local tMeta = moba.turretMeta[unitID]
		if tMeta then
			moba.turretMeta[unitID] = nil
			local sideStruct = moba.structures[tMeta.side]
			if sideStruct then
				if tMeta.tier == "nexus" then
					local ntKeys = sortedKeys(sideStruct.nexusTurrets)
					for i = 1, #ntKeys do
						local idx = ntKeys[i]
						if sideStruct.nexusTurrets[idx] == unitID then
							sideStruct.nexusTurrets[idx] = nil
							break
						end
					end
				else
					local laneState = sideStruct.lanes[tMeta.lane]
					if laneState and laneState.turrets[tMeta.tier] == unitID then
						laneState.turrets[tMeta.tier] = nil
					end
				end
			end

			if not gameOver then
				local rawTier = tMeta.tier
				local numericTier = tonumber(rawTier)
				if not numericTier then
					if rawTier == "t1" then
						numericTier = 1
					elseif rawTier == "t2" then
						numericTier = 2
					elseif rawTier == "t3" then
						numericTier = 3
					elseif rawTier == "nexus" then
						numericTier = 4
					end
				end
				turretFallTimes[#turretFallTimes + 1] = {
					side = (tMeta.side == 0) and "blue" or "red",
					lane = tostring(tMeta.lane or "unknown"),
					tier = numericTier,
					timeSec = math.floor(curFrame / 30),
				}
				local attackSide = 1 - tMeta.side
				local counterKey = (attackSide == 0) and "moba_blue_turrets" or "moba_red_turrets"
				addGameRulesParam(counterKey, 1)

				local teammates = getVisibleTeamsForSide(attackSide)
				for i = 1, #teammates do
					moba.GrantTeamBounty(teammates[i], TURRET_GLOBAL_BOUNTY, 0)
				end
				if isVisibleTeam(attackerTeam) and moba.GetSideForTeam(attackerTeam) == attackSide then
					moba.GrantTeamBounty(attackerTeam, TURRET_KILLER_BONUS, 0)
				end
				if moba.GrantSideXP then
					moba.GrantSideXP(attackSide, TURRET_GLOBAL_XP, "turret")
				end

				local tierText = (tMeta.tier == "nexus") and "Nexus" or (laneLabel(tMeta.lane) .. " " .. string.upper(tMeta.tier))
				moba.SendBanner(
					"turret",
					sideLabel(tMeta.side) .. " " .. tierText .. " Turret Destroyed!",
					"+" .. tostring(TURRET_GLOBAL_BOUNTY) .. "M global bounty",
					attackSide
				)
			end
			return
		end

		local iMeta = moba.inhibMeta[unitID]
		if iMeta then
			moba.inhibMeta[unitID] = nil
			local sideStruct = moba.structures[iMeta.side]
			local laneState = sideStruct and sideStruct.lanes[iMeta.lane]
			if not gameOver then
				local respawnFrame = curFrame + moba.modOptions.inhibRespawn * 30
				if laneState then
					laneState.inhib = nil
					laneState.inhibDown = true
					laneState.inhibRespawnFrame = respawnFrame
				end
				Spring.SetGameRulesParam("moba_inhib_" .. tostring(iMeta.side) .. "_" .. iMeta.lane, respawnFrame, PUBLIC_PARAM)

				local attackSide = 1 - iMeta.side
				local teammates = getVisibleTeamsForSide(attackSide)
				for i = 1, #teammates do
					moba.GrantTeamBounty(teammates[i], INHIB_GLOBAL_BOUNTY, 0)
				end
				if isVisibleTeam(attackerTeam) and moba.GetSideForTeam(attackerTeam) == attackSide then
					moba.GrantTeamBounty(attackerTeam, INHIB_KILLER_BONUS, 0)
				end
				if moba.GrantSideXP then
					moba.GrantSideXP(attackSide, INHIB_GLOBAL_XP, "inhibitor")
				end

				moba.SendBanner(
					"inhibitor",
					sideLabel(iMeta.side) .. " " .. laneLabel(iMeta.lane) .. " Inhibitor Destroyed",
					"Respawns in " .. formatMMSS(moba.modOptions.inhibRespawn),
					attackSide
				)
			end
			return
		end

		local nMeta = moba.nexusMeta[unitID]
		if nMeta then
			moba.nexusMeta[unitID] = nil
			local sideStruct = moba.structures[nMeta.side]
			if sideStruct then
				sideStruct.nexus = nil
			end
			if not gameOver then
				gameOver = true
				moba.gameOver = true
				local winSide = 1 - nMeta.side
				local winAllyTeam = moba.allyTeamBySide[winSide]
				moba.SendBanner(
					"victory",
					string.upper(sideLabel(winSide)) .. " TEAM VICTORY!",
					sideLabel(nMeta.side) .. " Nexus Destroyed",
					winSide
				)
				destroyLosingStructures(nMeta.side)
				emitMobaTelemetry(curFrame, (winSide == 0) and "blue" or "red")
				if winAllyTeam ~= nil and Spring.GameOver then
					Spring.GameOver({ winAllyTeam })
				end
			end
			return
		end

		local fMeta = moba.fountainMeta[unitID]
		if fMeta then
			moba.fountainMeta[unitID] = nil
			local sideStruct = moba.structures[fMeta.side]
			if sideStruct then
				sideStruct.fountain = nil
			end
			return
		end

		if gameOver then
			return
		end

		local ud = unitDefID and UnitDefs and UnitDefs[unitDefID]
		local cp = ud and ud.customParams
		local bounty = cp and tonumber(cp.bounty_metal) or 0
		local isMinion = cp and tostring(cp.is_lane_minion or "") == "1"
		local isJungle = cp and (tostring(cp.is_jungle_mob or "") == "1" or tostring(cp.is_jungle or "") == "1")
		local vicSide = moba.GetSideForTeam(unitTeam)
		local killerIsVisibleEnemy = false

		if isVisibleTeam(attackerTeam) and attackerTeam ~= unitTeam then
			local atkSide = moba.GetSideForTeam(attackerTeam)
			if vicSide == nil or atkSide ~= vicSide then
				killerIsVisibleEnemy = true
				if bounty and bounty > 0 then
					moba.GrantTeamBounty(attackerTeam, bounty, 0)
					if isMinion or isJungle then
						addTeamRulesParam(attackerTeam, "moba_cs", 1)
					end
				end
			end
		elseif attackerTeam ~= nil and moba.hiddenTeams[attackerTeam] and isMinion and bounty and bounty > 0 then
			grantProximityMinionBounty(unitID, attackerTeam, bounty)
		end

		if isMinion and (vicSide == 0 or vicSide == 1) then
			local mType = tostring((cp and cp.moba_minion_type) or "melee")
			local oppSide = 1 - vicSide
			if killerIsVisibleEnemy and moba.GrantTeamXP then
				local fullXP = MINION_FULL_XP[mType] or MINION_FULL_XP.melee
				if fullXP > 0 then
					moba.GrantTeamXP(attackerTeam, fullXP, "minion_" .. mType)
				end
			end
			if moba.GrantProximityXP and Spring.GetUnitPosition then
				local ux, _, uz = Spring.GetUnitPosition(unitID)
				local ambXP = MINION_AMBIENT_XP[mType] or MINION_AMBIENT_XP.melee
				if ux and uz and ambXP > 0 then
					local excludeTeam = killerIsVisibleEnemy and attackerTeam or nil
					moba.GrantProximityXP(oppSide, ux, uz, PROXIMITY_XP_RADIUS, ambXP, excludeTeam)
				end
			end
		end
	end

	function gadget:GameFrame(frame)
		if not active or not moba then
			return
		end

		flushPendingHiddenCleanup()

		if not teamResourcesConfigured and frame >= 1 then
			configureTeamResources()
			teamResourcesConfigured = true
		end
		if not commanderBuildOptionsConfigured and frame >= 1 then
			configureCommanderBuildOptions()
			commanderBuildOptionsConfigured = true
		end
		if not featuresStripped and frame >= 1 then
			stripAllFeatureResources()
		end
		if not terracesSculpted and frame >= 1 then
			sculptFountainTerraces()
		end
		if not structuresSpawned and frame >= 1 then
			spawnAllStructures()
		end
		if not commandersPositioned and frame >= 1 then
			positionStartingCommanders()
		end

		if gameOver then
			return
		end

		if frame > 0 and (frame % (30 * 300)) == 0 then
			emitMobaTelemetry(frame, nil)
		end

		if not platesExpired and frame > PLATING_END_FRAME then
			platesExpired = true
			local turretIds = sortedKeys(moba.turretMeta)
			for i = 1, #turretIds do
				local tMeta = moba.turretMeta[turretIds[i]]
				if tMeta and tMeta.tier == "t1" and (tMeta.platesRemaining or 0) > 0 then
					tMeta.platesRemaining = 0
				end
			end
		end

		if frame > 0 and (frame % 30 == 0) then
			if next(teamWards) then
				local expiredWards = {}
				local wardTeams = sortedKeys(teamWards)
				for t = 1, #wardTeams do
					local tid = wardTeams[t]
					local list = teamWards[tid]
					if list then
						for i = #list, 1, -1 do
							local w = list[i]
							if not w or not isUnitAlive(w.unitID) then
								table.remove(list, i)
							elseif frame >= w.expireFrame then
								table.remove(list, i)
								expiredWards[#expiredWards + 1] = w.unitID
							end
						end
						if #list == 0 then
							teamWards[tid] = nil
						end
					end
				end
				if Spring.DestroyUnit and #expiredWards > 0 then
					table.sort(expiredWards)
					for i = 1, #expiredWards do
						local wid = expiredWards[i]
						if isUnitAlive(wid) then
							Spring.DestroyUnit(wid, false, true)
						end
					end
				end
			end

			local pMetal = moba.modOptions.passiveMetal
			local visibleTeams = getAllVisibleTeams()
			for i = 1, #visibleTeams do
				local tid = visibleTeams[i]
				if Spring.GetTeamResources and Spring.SetTeamResource then
					local _, curMs = Spring.GetTeamResources(tid, "metal")
					if (tonumber(curMs) or 0) < 25000 then
						Spring.SetTeamResource(tid, "ms", 25000)
					end
				end
				if pMetal > 0 then
					moba.GrantTeamBounty(tid, pMetal, pMetal * 3)
				end
			end

			for side = 0, 1 do
				local sideStruct = moba.structures[side]
				if sideStruct then
					local nid = sideStruct.nexus
					local nMeta = nid and moba.nexusMeta[nid]
					if nid and nMeta and isUnitAlive(nid) and (frame - (nMeta.lastDamagedFrame or -9999)) >= NEXUS_REGEN_DELAY then
						if Spring.GetUnitHealth and Spring.SetUnitHealth then
							local hp, maxHp = Spring.GetUnitHealth(nid)
							if hp and maxHp and hp < maxHp then
								Spring.SetUnitHealth(nid, math.min(maxHp, hp + NEXUS_REGEN_PER_SEC))
							end
						end
					end

					for i = 1, #LANES do
						local lane = LANES[i]
						local laneState = sideStruct.lanes[lane]
						if laneState and laneState.inhibDown and laneState.inhibRespawnFrame > 0 and frame >= laneState.inhibRespawnFrame then
							local newInhibID = moba.SpawnInhibitor(side, lane)
							if newInhibID then
								moba.SendBanner(
									"inhibitor",
									sideLabel(side) .. " " .. laneLabel(lane) .. " Inhibitor Respawned!",
									"Lane minions return to normal strength.",
									side
								)
							end
						end
					end
				end
			end
		end
	end

	function gadget:Shutdown()
		if active and GG and GG.Moba == moba then
			GG.Moba = nil
		end
	end
else
	local function OnMobaBanner(_, kind, title, subtitle, side)
		if Script and Script.LuaUI and Script.LuaUI("MobaBanner") then
			Script.LuaUI.MobaBanner(kind, title, subtitle, side)
		end
	end

	local function OnMobaCenterCamera(_, teamID, unitID, x, y, z)
		if Spring.GetSpectatingState then
			local spec = Spring.GetSpectatingState()
			if spec then
				return
			end
		end
		local myTeamID = Spring.GetMyTeamID and Spring.GetMyTeamID()
		if myTeamID == nil or teamID == nil or myTeamID ~= teamID then
			return
		end
		if unitID and Spring.SelectUnitArray then
			Spring.SelectUnitArray({ unitID })
		end
		if x and y and z and Spring.SetCameraTarget then
			Spring.SetCameraTarget(x, y, z, 0.5)
		end
	end

	function gadget:Initialize()
		if not isMobaModeEnabled() then
			gadgetHandler:RemoveGadget(self)
			return
		end
		gadgetHandler:AddSyncAction("MobaBanner", OnMobaBanner)
		gadgetHandler:AddSyncAction("MobaCenterCamera", OnMobaCenterCamera)
	end

	function gadget:Shutdown()
		if gadgetHandler.RemoveSyncAction then
			gadgetHandler:RemoveSyncAction("MobaBanner")
			gadgetHandler:RemoveSyncAction("MobaCenterCamera")
		end
	end
end
