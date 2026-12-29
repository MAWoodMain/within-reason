function gadget:GetInfo()
	return {
		name = "MOBA Champion Bot AI",
		desc = "Synced MOBA Champion Bot AI that drives every visible AI team's Commander (lane pushing, last-hitting, turret dive avoidance, class combat, Q/W/R/B/Ward usage, and jungling).",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = 30,
		enabled = true,
	}
end

if not gadgetHandler:IsSyncedCode() then
	return
end

--------------------------------------------------------------------------------
-- Localized Spring & Lua APIs
--------------------------------------------------------------------------------
local spGetModOptions = Spring.GetModOptions
local spGetGameFrame = Spring.GetGameFrame
local spGetGameRulesParam = Spring.GetGameRulesParam
local spGetGaiaTeamID = Spring.GetGaiaTeamID
local spGetTeamList = Spring.GetTeamList
local spGetTeamInfo = Spring.GetTeamInfo
local spGetTeamLuaAI = Spring.GetTeamLuaAI
local spGetTeamUnits = Spring.GetTeamUnits
local spGetTeamUnitsByDefs = Spring.GetTeamUnitsByDefs
local spGetTeamResources = Spring.GetTeamResources
local spUseTeamResource = Spring.UseTeamResource
local spGetTeamRulesParam = Spring.GetTeamRulesParam
local spValidUnitID = Spring.ValidUnitID
local spGetUnitIsDead = Spring.GetUnitIsDead
local spGetUnitDefID = Spring.GetUnitDefID
local spGetUnitTeam = Spring.GetUnitTeam
local spGetUnitPosition = Spring.GetUnitPosition
local spGetUnitDirection = Spring.GetUnitDirection
local spGetUnitHeading = Spring.GetUnitHeading
local spGetUnitHealth = Spring.GetUnitHealth
local spGetUnitLosState = Spring.GetUnitLosState
local spGetUnitsInCylinder = Spring.GetUnitsInCylinder
local spGetGroundHeight = Spring.GetGroundHeight
local spGiveOrderToUnit = Spring.GiveOrderToUnit
local spCreateUnit = Spring.CreateUnit
local spTestBuildOrder = Spring.TestBuildOrder
local spAreTeamsAllied = Spring.AreTeamsAllied
local spEcho = Spring.Echo

local mathSqrt = math.sqrt
local mathMax = math.max
local mathMin = math.min
local mathFloor = math.floor
local stringLower = string.lower
local stringSub = string.sub
local stringMatch = string.match
local stringGmatch = string.gmatch
local tableSort = table.sort
local tableRemove = table.remove

--------------------------------------------------------------------------------
-- Constants
--------------------------------------------------------------------------------
local champions = VFS.Include("luarules/configs/moba_champions_and_items.lua").classes
local CONST = {
	SIM_FPS = 30,
	TICK_MOD = 15, -- 0.5s staggered AI tick per bot
	START_FRAME = 15, -- Immediately march out on frame 15..29 after frame-1 positioning
	MAP_PAD = 64,

	FOUNTAIN_HEAL_RADIUS = 520,
	FOUNTAIN_CENTER_RADIUS = 220,
	FOUNTAIN_READY_HP = 0.85,
	FOUNTAIN_READY_MANA = 0.45,
	ENEMY_FOUNTAIN_AVOID_RADIUS = 720,

	RETREAT_START_HP = 0.32,
	RETREAT_CLEAR_HP = 0.50,
	SQUISHY_RETREAT_START_HP = 0.38,
	SQUISHY_RETREAT_CLEAR_HP = 0.56,
	RECALL_SAFE_ENEMY_RADIUS = 720,
	RECALL_SAFE_NEUTRAL_RADIUS = 520,
	RECALL_MIN_FOUNTAIN_DIST = 1300,
	CHASE_DEFENSIVE_W_RADIUS = 420,

	TURRET_SCAN_RADIUS = 850,
	TURRET_DANGER_RADIUS = 700,
	TURRET_TANK_RADIUS = 520,
	TURRET_MIN_TANK_MINIONS = 3,
	TURRET_MIN_TANK_HP = 1100, -- Two healthy melee minions, one cannon or a super.
	TURRET_STANDOFF_DIST = 770,
	TURRET_FIGHT_SUPPRESS_RADIUS = 1050,
	TURRET_TARGET_EXCLUDE_RADIUS = 640,
	TURRET_AGGRO_BACKOFF_FRAMES = 105, -- 3.5s immediate backoff if turret locks onto bot

	MAGE_BLINK_DIST = champions.mage.abilities.w.distance,
	REAPER_Q_RADIUS = champions.reaper.abilities.q.radius,
	MARSHAL_W_RADIUS = champions.marshal.abilities.w.radius,
	TEMPEST_Q_DIST = champions.tempest.abilities.q.distance,
	TEMPEST_Q_RADIUS = champions.tempest.abilities.q.radius,
	TEMPEST_W_DIST = champions.tempest.abilities.w.distance,
	TEMPEST_W_RADIUS = champions.tempest.abilities.w.radius,
	MAGE_OFFENSIVE_BLINK_MIN_HP = 0.55,

	COMBAT_SCAN_RADIUS = 780,
	ENEMY_COM_HARASS_RADIUS = 540,
	LOW_HP_EXEC_FRAC = 0.35,
	KITE_TRIGGER_DIST = 180,
	KITE_STEP_DIST = 140,
	AOE_MINION_THRESHOLD = 3,
	AOE_MINION_SCAN_RADIUS = 520,

	SUPPORT_ASSIST_RADIUS = 600,
	SUPPORT_CAST_RADIUS = 440,
	SUPPORT_ALLY_HP_THRESHOLD = 0.78,

	JUGG_Q_RANGE = 260,
	MAGE_Q_RANGE = 305,
	MARKSMAN_Q_RANGE = 460,

	DGUN_DEFAULT_UNLOCK_LVL = 4,
	DGUN_RANGE = 350,
	DGUN_TARGET_HP_MAX = 0.88,
	DGUN_MIN_ENERGY = 405,
	DGUN_REFIRE_GUARD_FRAMES = 30,

	WARD_UNIT_NAME = "zzz_moba_ward",
	WARD_DEFAULT_MAX = 3,
	WARD_MIN_METAL = 80,
	WARD_DEFAULT_COST = 40,
	WARD_COOLDOWN_FRAMES = 60 * 30, -- 60s
	WARD_FIRST_ALLOWED_FRAME = 45 * 30, -- 45s
	WARD_MIN_FOUNTAIN_DIST = 1400,
	WARD_FORWARD_OFFSET = 95,

	WAYPOINT_ADVANCE_RADIUS = 260,
	JUNGLE_CAMP_SCAN_RADIUS = 460,
	JUNGLE_CAMP_ARRIVE_RADIUS = 300,
	JUNGLE_APPROACH_WATCH_RADIUS = 560,
	JUNGLE_REACHED_MOB_RADIUS = 250,
	JUNGLE_ATTACK_MAX_DIST = 420,
	JUNGLE_APPROACH_TIMEOUT_FRAMES = 10 * 30, -- 10s cliff-block timeout without dealing damage
	JUNGLE_CAMP_BLACKLIST_FRAMES = 60 * 30, -- 60s blacklist
	JUNGLE_FAR_APPROACH_DIST = 520,
	JUNGLE_EMPTY_RETRY_FRAMES = 90,
	JUNGLE_ROAM_GANK_RADIUS = 1800,

	DRAKE_SOLO_MIN_LEVEL = 6,
	DRAKE_SQUISHY_SOLO_MIN_LEVEL = 8,
	DRAKE_ALLY_MIN_LEVEL = 5,
	DRAKE_MIN_HP_FRAC = 0.78,
	DRAKE_ABORT_HP_FRAC = 0.48,
	DRAKE_ALLY_ASSIST_RADIUS = 1600,
	DRAKE_ALLY_NEAR_SELF_RADIUS = 900,
	DRAKE_SCAN_RADIUS = 480,

	JUNGLE_ABORT_HP_FRAC = 0.38,
	SQUISHY_JUNGLE_ABORT_HP_FRAC = 0.46,
	JUNGLE_MIN_START_HP_FRAC = 0.50,
	SQUISHY_JUNGLE_MIN_START_HP_FRAC = 0.58,
	JUNGLE_KITE_TRIGGER_DIST = 165,
	JUNGLE_KITE_STEP_DIST = 120,

	STUCK_CHECK_INTERVAL_FRAMES = 120, -- 4.0s
	STUCK_MIN_FOUNTAIN_DIST = 550,
	STUCK_COMBAT_EXEMPT_DIST = 360,
	STUCK_MIN_MOVE_DIST = 70,
	UNSTICK_DURATION_FRAMES = 150, -- 5.0s
	UNSTICK_MIN_WAYPOINT_DIST = 350,
	UNSTICK_ARRIVE_DIST = 140,
	UNSTICK_INTERRUPT_ENEMY_DIST = 300,

	SHOP_RECALL_MIN_FOUNTAIN_DIST = 1400,
	SHOP_RECALL_MIN_HP_FRAC = 0.30,
	SHOP_RECALL_SAFE_ENEMY_DIST = 750,
	SHOP_RECALL_SAFE_NEUTRAL_DIST = 450,
	SHOP_RECALL_MIN_ENEMY_NEXUS_DIST = 1100,
	FOUNTAIN_SHOP_HOLD_FRAMES = 105, -- 3.5s (covers 90-frame zzz_moba_shop AI buy cadence)
	FOUNTAIN_SHOP_COOLDOWN_FRAMES = 180,

	JUNGLE_CLEAR_ORDER = {
		[0] = { "blue_blue", "blue_gromp", "blue_wolves", "blue_raptors", "blue_red", "blue_krugs" },
		[1] = { "red_blue", "red_gromp", "red_wolves", "red_raptors", "red_red", "red_krugs" },
	},

	CMD_Q = 34501,
	CMD_W = 34502,
	CMD_RECALL = 34503,

	FALLBACK_LANE_ORDER = { "mid", "top", "bot", "bot", "top" },
	LANES = { "top", "mid", "bot" },
	ROLE_ALIASES = {
		top = "top",
		mid = "mid",
		middle = "mid",
		bot = "bot",
		bottom = "bot",
		adc = "bot",
		carry = "bot",
		jungle = "jungle",
		jg = "jungle",
		jungler = "jungle",
		support = "support",
		sup = "support",
	},
}

--------------------------------------------------------------------------------
-- Runtime State (single table to stay well below Lua 5.1 200-local cap)
--------------------------------------------------------------------------------
local S = {
	active = false,
	suppressExternalAiCmds = false,
	issuingOrder = false,
	gaiaTeamID = -1,
	mapSizeX = 8192,
	mapSizeZ = 8192,
	moba = nil,
	layout = nil,
	layoutBuilt = false,
	lanesAssigned = false,

	dgunUnlockLevel = CONST.DGUN_DEFAULT_UNLOCK_LVL,
	firstJungleFrame = 75 * CONST.SIM_FPS,
	wardDefID = nil,
	wardMetalCost = CONST.WARD_DEFAULT_COST,
	shrineDefID = nil,

	-- Precomputed world geometry
	fountainPos = {}, -- [side] = { x, y, z }
	nexusPos = {}, -- [side] = { x, y, z }
	laneWaypoints = {}, -- [side][laneKey] = { { x, y, z }, ... }
	jungleCampsBySide = { [0] = {}, [1] = {} },
	jungleCampById = {}, -- [campId] = camp
	drakePos = nil, -- { id = "drake", x, y, z, leashRadius }

	-- Per-team bot state
	explicitRoles = {}, -- [teamID] = role
	teamRole = {}, -- [teamID] = "top"|"mid"|"bot"|"jungle"|"support"
	teamLane = {}, -- [teamID] = "top"|"mid"|"bot"
	commanderByTeam = {}, -- [teamID] = unitID
	retreating = {}, -- [teamID] = boolean
	stoppedInFountain = {}, -- [teamID] = boolean
	targetCampId = {}, -- [teamID] = campId
	campEmptyUntil = {}, -- [campId] = frame
	lastWardFrame = {}, -- [teamID] = frame
	lastDgunFrame = {}, -- [teamID] = frame
	lastCastAttempt = {}, -- ["teamID:slot"] = frame
	turretAggroUntil = {}, -- [teamID] = frame
	turretAggroUnit = {}, -- [teamID] = turretID
	navState = {}, -- [teamID] = { lastCheckFrame, lastX, lastZ, unstickUntilFrame, unstickTargetX, unstickTargetZ, campBlacklist, ... }
}

--------------------------------------------------------------------------------
-- ModOptions & Basic Helpers
--------------------------------------------------------------------------------
local function sortedKeys(tbl)
	local keys = {}
	if type(tbl) ~= "table" then
		return keys
	end
	for k in pairs(tbl) do
		keys[#keys + 1] = k
	end
	tableSort(keys)
	return keys
end

local function isSquishyClass(classId)
	return classId == "mage" or classId == "marksman" or classId == "tempest"
end

local function isMobaModeEnabled()
	local modOpts = (spGetModOptions and spGetModOptions()) or {}
	return tostring(modOpts.moba_mode or "") == "1"
end

local function shouldSuppressExternalAiCommands()
	local modOpts = (spGetModOptions and spGetModOptions()) or {}
	return tostring(modOpts.moba_commander_mode or "hero_only") ~= "standard"
end

local function isUnitAlive(unitID)
	if unitID == nil then
		return false
	end
	if spValidUnitID and not spValidUnitID(unitID) then
		return false
	end
	if spGetUnitIsDead and spGetUnitIsDead(unitID) then
		return false
	end
	return true
end

local function clampToMap(x, z, pad)
	pad = pad or CONST.MAP_PAD
	if x < pad then
		x = pad
	elseif x > S.mapSizeX - pad then
		x = S.mapSizeX - pad
	end
	if z < pad then
		z = pad
	elseif z > S.mapSizeZ - pad then
		z = S.mapSizeZ - pad
	end
	return x, z
end

local function distSq2D(x1, z1, x2, z2)
	local dx = x2 - x1
	local dz = z2 - z1
	return dx * dx + dz * dz
end

local function dist2D(x1, z1, x2, z2)
	return mathSqrt(distSq2D(x1, z1, x2, z2))
end

local function groundY(x, z)
	return (spGetGroundHeight and spGetGroundHeight(x, z)) or 0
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

local function isCommanderUnit(unitID, unitDefID)
	if not unitID then
		return false
	end
	local m = S.moba
	if m and m.IsCommander then
		return m.IsCommander(unitID) == true
	end
	local udid = unitDefID or (spGetUnitDefID and spGetUnitDefID(unitID))
	local ud = udid and UnitDefs and UnitDefs[udid]
	return isCommanderUnitDef(ud)
end

local function isEvolvingUnit(unitID)
	local m = S.moba
	return (m and m.IsEvolvingUnit and m.IsEvolvingUnit(unitID) == true) or false
end

local function isVisibleTeam(teamID)
	if teamID == nil or teamID == S.gaiaTeamID then
		return false
	end
	local m = S.moba
	if m and m.IsVisibleTeam then
		return m.IsVisibleTeam(teamID) == true
	end
	if m and m.hiddenTeams and m.hiddenTeams[teamID] then
		return false
	end
	if spGetTeamInfo then
		local tid = spGetTeamInfo(teamID)
		return tid ~= nil
	end
	return false
end

local function isAiTeam(teamID)
	if teamID == nil or teamID == S.gaiaTeamID then
		return false
	end
	if spGetTeamInfo then
		local _, _, _, isAi = spGetTeamInfo(teamID)
		if isAi == true then
			return true
		end
	end
	if spGetTeamLuaAI then
		local luaAI = spGetTeamLuaAI(teamID)
		if type(luaAI) == "string" and luaAI ~= "" then
			return true
		end
	end
	return false
end

local function isVisibleAiTeam(teamID)
	return isVisibleTeam(teamID) and isAiTeam(teamID)
end

local function isLaneMinion(m, unitID, ud)
	if m and m.IsLaneMinion and m.IsLaneMinion(unitID) then
		return true
	end
	if not ud then
		local udid = spGetUnitDefID and spGetUnitDefID(unitID)
		ud = udid and UnitDefs and UnitDefs[udid]
	end
	if not ud then
		return false
	end
	local cp = ud.customParams
	if cp and tostring(cp.is_lane_minion or "") == "1" then
		return true
	end
	local name = ud.name and stringLower(ud.name) or ""
	return (stringSub(name, 1, 16) == "zzz_moba_minion_") or (name == "zzz_moba_herald_ram")
end

local function isStructureInvulnerable(m, unitID)
	if not m or not unitID then
		return false
	end
	if m.fountainMeta and m.fountainMeta[unitID] then
		return true
	end
	if m.IsStructureInvulnerable then
		local inv = m.IsStructureInvulnerable(unitID)
		if inv then
			return true
		end
	end
	if m.IsTurretInvulnerable then
		local inv = m.IsTurretInvulnerable(unitID)
		if inv then
			return true
		end
	end
	return false
end

--------------------------------------------------------------------------------
-- Order & Ability Helpers (protected by S.issuingOrder)
--------------------------------------------------------------------------------
local function issueOrder(unitID, cmdID, cmdParams, cmdOptions)
	if not spGiveOrderToUnit or not unitID or not cmdID then
		return false
	end
	S.issuingOrder = true
	local ok = pcall(spGiveOrderToUnit, unitID, cmdID, cmdParams or {}, cmdOptions or 0)
	S.issuingOrder = false
	return ok
end

local function issueMoveTo(unitID, x, z, useFight)
	local cx, cz = clampToMap(x, z)
	local cy = groundY(cx, cz)
	local cmd = (useFight and CMD and CMD.FIGHT) or (CMD and CMD.MOVE)
	if not cmd then
		return false
	end
	return issueOrder(unitID, cmd, { cx, cy, cz }, 0)
end

local function issueAttackUnit(unitID, targetID)
	if not (CMD and CMD.ATTACK) or not targetID then
		return false
	end
	return issueOrder(unitID, CMD.ATTACK, { targetID }, 0)
end

local function isAbilityReady(teamID, slot, curFrame)
	local paramKey = (slot == "q") and "moba_cd_q_frame" or "moba_cd_w_frame"
	local cdEnd = tonumber((spGetTeamRulesParam and spGetTeamRulesParam(teamID, paramKey)) or 0) or 0
	if cdEnd > curFrame then
		return false
	end
	local throttleKey = tostring(teamID) .. ":" .. slot
	local lastTry = S.lastCastAttempt[throttleKey] or -9999
	if (curFrame - lastTry) < CONST.TICK_MOD then
		return false
	end
	return true
end

local function tryCastAbility(m, teamID, comID, slot, curFrame)
	if not isAbilityReady(teamID, slot, curFrame) then
		return false
	end
	S.lastCastAttempt[tostring(teamID) .. ":" .. slot] = curFrame

	if m and type(m.BotCastAbility) == "function" then
		local ok, res = pcall(m.BotCastAbility, teamID, slot)
		return ok and (res == true)
	end

	local cmdId = (slot == "q") and CONST.CMD_Q or CONST.CMD_W
	return issueOrder(comID, cmdId, {}, 0)
end

local function tryCastRecall(m, teamID, comID, curFrame)
	local throttleKey = tostring(teamID) .. ":recall"
	local lastTry = S.lastCastAttempt[throttleKey] or -9999
	if (curFrame - lastTry) < 60 then
		return false
	end
	S.lastCastAttempt[throttleKey] = curFrame

	if m and type(m.BotCastRecall) == "function" then
		local ok, res = pcall(m.BotCastRecall, teamID)
		if ok and res == true then
			return true
		end
	else
		issueOrder(comID, CONST.CMD_RECALL, {}, 0)
	end

	local recEnd = tonumber((spGetTeamRulesParam and spGetTeamRulesParam(teamID, "moba_recall_end_frame")) or 0) or 0
	return recEnd > curFrame
end

--------------------------------------------------------------------------------
-- Layout Precomputation & Lane/Role Assignment
--------------------------------------------------------------------------------
local function parseExplicitTeamLanes(modOpts)
	S.explicitRoles = {}
	local raw = modOpts and modOpts.moba_team_lanes
	if type(raw) ~= "string" or raw == "" then
		return
	end
	for token in stringGmatch(raw, "[^,]+") do
		local tidStr, roleStr = stringMatch(token, "^%s*(%d+)%s*:%s*([%a_]+)%s*$")
		if tidStr and roleStr then
			local tid = tonumber(tidStr)
			local normRole = CONST.ROLE_ALIASES[stringLower(roleStr)]
			if tid ~= nil and normRole then
				S.explicitRoles[tid] = normRole
			end
		end
	end
end

local function mapFracToWorld(m, fx, fz)
	if m and m.MapFracToWorld then
		local wx, wy, wz = m.MapFracToWorld(fx, fz)
		if wx and wz then
			return wx, wy or groundY(wx, wz), wz
		end
	end
	local wx = (tonumber(fx) or 0.5) * S.mapSizeX
	local wz = (tonumber(fz) or 0.5) * S.mapSizeZ
	return wx, groundY(wx, wz), wz
end

local function buildWorldLayout(m)
	if S.layoutBuilt or not m or not m.layout then
		return
	end
	local layout = m.layout
	S.layout = layout
	S.mapSizeX = (Game and Game.mapSizeX) or 8192
	S.mapSizeZ = (Game and Game.mapSizeZ) or 8192
	S.firstJungleFrame = mathFloor((tonumber(layout.firstJungleSeconds) or 75) * CONST.SIM_FPS + 0.5)

	if UnitDefNames then
		local wardDef = UnitDefNames[CONST.WARD_UNIT_NAME]
		if wardDef then
			S.wardDefID = wardDef.id
			S.wardMetalCost = tonumber(wardDef.metalCost or wardDef.metalcost) or CONST.WARD_DEFAULT_COST
		end
		local shrineDef = UnitDefNames["zzz_moba_scuttle_shrine"]
		if shrineDef then
			S.shrineDefID = shrineDef.id
		end
	end

	S.fountainPos = {}
	S.nexusPos = {}
	S.laneWaypoints = { [0] = {}, [1] = {} }
	S.jungleCampsBySide = { [0] = {}, [1] = {} }
	S.jungleCampById = {}
	S.drakePos = nil

	if layout.sides then
		for side = 0, 1 do
			local sideLayout = layout.sides[side]
			if sideLayout then
				if sideLayout.fountain then
					local fx, fy, fz = mapFracToWorld(m, sideLayout.fountain.x, sideLayout.fountain.z)
					S.fountainPos[side] = { x = fx, y = fy, z = fz }
				end
				if sideLayout.nexus then
					local nx, ny, nz = mapFracToWorld(m, sideLayout.nexus.x, sideLayout.nexus.z)
					S.nexusPos[side] = { x = nx, y = ny, z = nz }
				end
				if sideLayout.lanes then
					for i = 1, #CONST.LANES do
						local laneKey = CONST.LANES[i]
						local laneData = sideLayout.lanes[laneKey]
						local worldWps = {}
						if laneData and laneData.waypoints then
							for j = 1, #laneData.waypoints do
								local pt = laneData.waypoints[j]
								local wx, wy, wz = mapFracToWorld(m, pt.x, pt.z)
								worldWps[#worldWps + 1] = { x = wx, y = wy, z = wz }
							end
						end
						S.laneWaypoints[side][laneKey] = worldWps
					end
				end
			end
		end
	end

	if layout.jungleCamps then
		for i = 1, #layout.jungleCamps do
			local c = layout.jungleCamps[i]
			if c and (c.side == 0 or c.side == 1) and c.id then
				local wx, wy, wz = mapFracToWorld(m, c.x, c.z)
				local campInfo = {
					id = c.id,
					side = c.side,
					label = c.label or c.id,
					x = wx,
					y = wy,
					z = wz,
					leashRadius = tonumber(c.leashRadius) or 440,
				}
				local list = S.jungleCampsBySide[c.side]
				list[#list + 1] = campInfo
				S.jungleCampById[c.id] = campInfo
			end
		end
	end

	if layout.riverObjectives and layout.riverObjectives.drake then
		local d = layout.riverObjectives.drake
		if d.x and d.z then
			local dx, dy, dz = mapFracToWorld(m, d.x, d.z)
			S.drakePos = {
				id = d.id or "drake",
				x = dx,
				y = dy,
				z = dz,
				leashRadius = tonumber(d.leashRadius) or 500,
			}
		end
	end

	S.layoutBuilt = true
end

local function assignBotLanes(m)
	if S.lanesAssigned or not m or not spGetTeamList then
		return
	end
	S.lanesAssigned = true
	S.teamRole = {}
	S.teamLane = {}

	local allTeams = spGetTeamList() or {}
	local teamsBySide = { [0] = {}, [1] = {} }
	for i = 1, #allTeams do
		local tid = allTeams[i]
		if isVisibleTeam(tid) then
			local side = m.GetSideForTeam and m.GetSideForTeam(tid)
			if side == 0 or side == 1 then
				local bucket = teamsBySide[side]
				bucket[#bucket + 1] = tid
			end
		end
	end

	for side = 0, 1 do
		local sideTeams = teamsBySide[side]
		tableSort(sideTeams)

		-- Mutable priority pool: "mid", "top", "bot", "bot", "top"
		local pool = {}
		for i = 1, #CONST.FALLBACK_LANE_ORDER do
			pool[i] = CONST.FALLBACK_LANE_ORDER[i]
		end

		-- Pass 1: apply explicit modOptions.moba_team_lanes claims (for both humans & bots)
		for i = 1, #sideTeams do
			local tid = sideTeams[i]
			local explicit = S.explicitRoles[tid]
			if explicit then
				S.teamRole[tid] = explicit
				local claimedLane = (explicit == "support") and "bot" or explicit
				if claimedLane == "top" or claimedLane == "mid" or claimedLane == "bot" then
					for p = 1, #pool do
						if pool[p] == claimedLane then
							tableRemove(pool, p)
							break
						end
					end
				end
			end
		end

		-- Pass 2: assign deterministic fallback lanes to unassigned AI bots
		local extraIdx = 0
		for i = 1, #sideTeams do
			local tid = sideTeams[i]
			if isAiTeam(tid) and not S.teamRole[tid] then
				local assigned
				if #pool > 0 then
					assigned = tableRemove(pool, 1)
				else
					extraIdx = extraIdx + 1
					assigned = CONST.FALLBACK_LANE_ORDER[((extraIdx - 1) % #CONST.FALLBACK_LANE_ORDER) + 1]
				end
				S.teamRole[tid] = assigned
			end
		end

		-- Resolve physical lane key for every assigned AI bot
		local jgCount = 0
		for i = 1, #sideTeams do
			local tid = sideTeams[i]
			local role = S.teamRole[tid]
			if role == "top" or role == "mid" or role == "bot" then
				S.teamLane[tid] = role
			elseif role == "support" then
				S.teamLane[tid] = "bot"
			elseif role == "jungle" then
				jgCount = jgCount + 1
				S.teamLane[tid] = (jgCount % 2 == 1) and "mid" or "bot"
			end
		end
	end
end

local function refreshMobaRefs()
	local m = GG and GG.Moba or nil
	if m and m.active then
		S.moba = m
		if not S.layoutBuilt then
			buildWorldLayout(m)
		end
		if not S.lanesAssigned then
			assignBotLanes(m)
		end
		return m
	end
	return nil
end

--------------------------------------------------------------------------------
-- Commander Lookup & Geometry Helpers
--------------------------------------------------------------------------------
local function findLivingCommander(teamID)
	local cached = S.commanderByTeam[teamID]
	if cached and isUnitAlive(cached) and spGetUnitTeam(cached) == teamID
		and not isEvolvingUnit(cached) and isCommanderUnit(cached) then
		return cached
	end
	S.commanderByTeam[teamID] = nil
	if not spGetTeamUnits then
		return nil
	end
	local units = spGetTeamUnits(teamID) or {}
	tableSort(units)
	for i = 1, #units do
		local uid = units[i]
		if isUnitAlive(uid) and not isEvolvingUnit(uid) and isCommanderUnit(uid) then
			S.commanderByTeam[teamID] = uid
			return uid
		end
	end
	return nil
end

local function findLaneWaypointsProgress(side, laneKey, cx, cz)
	local wps = S.laneWaypoints[side] and S.laneWaypoints[side][laneKey]
	if not wps or #wps == 0 then
		return nil, nil, nil
	end
	local count = #wps
	local closestIdx = 1
	local bestDistSq = math.huge
	for i = 1, count do
		local wp = wps[i]
		local dSq = distSq2D(cx, cz, wp.x, wp.z)
		if dSq < bestDistSq then
			bestDistSq = dSq
			closestIdx = i
		end
	end

	local nextIdx = closestIdx
	if closestIdx < count then
		local curWp = wps[closestIdx]
		local nxtWp = wps[closestIdx + 1]
		local advanceRadiusSq = CONST.WAYPOINT_ADVANCE_RADIUS * CONST.WAYPOINT_ADVANCE_RADIUS
		if bestDistSq <= advanceRadiusSq then
			nextIdx = closestIdx + 1
		else
			local vx = nxtWp.x - curWp.x
			local vz = nxtWp.z - curWp.z
			local dot = (cx - curWp.x) * vx + (cz - curWp.z) * vz
			if dot > 0 then
				nextIdx = closestIdx + 1
			end
		end
	end

	local prevWp
	if closestIdx > 1 then
		prevWp = wps[closestIdx - 1]
	else
		prevWp = S.nexusPos[side] or S.fountainPos[side]
	end

	return wps[nextIdx], prevWp, closestIdx
end

local function hasTurretCover(m, side, tx, tz)
	if not spGetUnitsInCylinder then
		return false
	end
	local nearby = spGetUnitsInCylinder(tx, tz, CONST.TURRET_TANK_RADIUS) or {}
	local count, health = 0, 0
	for i = 1, #nearby do
		local nid = nearby[i]
		if isUnitAlive(nid) then
			local nTeam = spGetUnitTeam and spGetUnitTeam(nid)
			if nTeam ~= nil and nTeam ~= S.gaiaTeamID and m.GetSideForTeam and m.GetSideForTeam(nTeam) == side then
				if isLaneMinion(m, nid) then
					count = count + 1
					health = health + (spGetUnitHealth(nid) or 0)
					if count >= CONST.TURRET_MIN_TANK_MINIONS or health >= CONST.TURRET_MIN_TANK_HP then
						return true
					end
				end
			end
		end
	end
	return false
end

local function scanNearbyEnemyTurrets(m, side, cx, cz, teamID, curFrame)
	local nearbyTurrets = {}
	local tankedMap = {}
	local hasUntankedClose = false
	local closestUntanked = nil
	local closestUntankedDist = math.huge
	local hasAnyUntankedWithinSuppress = false

	if not (m and m.turretMeta and spGetUnitPosition) then
		return nearbyTurrets, tankedMap, hasUntankedClose, closestUntanked, hasAnyUntankedWithinSuppress
	end

	local aggroActive = teamID ~= nil and curFrame ~= nil and curFrame < (S.turretAggroUntil[teamID] or 0)
	local aggroTurretID = aggroActive and S.turretAggroUnit[teamID] or nil

	local turretIds = sortedKeys(m.turretMeta)
	for i = 1, #turretIds do
		local turretID = turretIds[i]
		local tMeta = m.turretMeta[turretID]
		if tMeta and tMeta.side ~= side and isUnitAlive(turretID) then
			local tx, _, tz = spGetUnitPosition(turretID)
			if tx and tz then
				local d = dist2D(cx, cz, tx, tz)
				if d <= CONST.TURRET_FIGHT_SUPPRESS_RADIUS then
					local takingFire = aggroActive and (aggroTurretID == turretID or d <= CONST.TURRET_DANGER_RADIUS)
					local isTanked = not takingFire and hasTurretCover(m, side, tx, tz)
					tankedMap[turretID] = isTanked
					if not isTanked then
						hasAnyUntankedWithinSuppress = true
					end
					if d <= CONST.TURRET_SCAN_RADIUS then
						local info = {
							id = turretID,
							x = tx,
							z = tz,
							dist = d,
							tanked = isTanked,
						}
						nearbyTurrets[#nearbyTurrets + 1] = info
						if not isTanked then
							if d <= CONST.TURRET_DANGER_RADIUS then
								hasUntankedClose = true
							end
							if d < closestUntankedDist or (d == closestUntankedDist and (not closestUntanked or turretID < closestUntanked.id)) then
								closestUntankedDist = d
								closestUntanked = info
							end
						end
					end
				end
			end
		end
	end

	return nearbyTurrets, tankedMap, hasUntankedClose, closestUntanked, hasAnyUntankedWithinSuppress
end

local function computeTurretStandoffPoint(turretX, turretZ, fallbackPos, ownNexus, cx, cz)
	local refX, refZ
	if fallbackPos then
		local distFbToTurret = dist2D(fallbackPos.x, fallbackPos.z, turretX, turretZ)
		local validSide = true
		if ownNexus then
			local fbToNexus = distSq2D(fallbackPos.x, fallbackPos.z, ownNexus.x, ownNexus.z)
			local turretToNexus = distSq2D(turretX, turretZ, ownNexus.x, ownNexus.z)
			if fbToNexus >= turretToNexus then
				validSide = false
			end
		end
		if distFbToTurret >= 80 and validSide then
			refX, refZ = fallbackPos.x, fallbackPos.z
		end
	end
	if not refX and ownNexus then
		refX, refZ = ownNexus.x, ownNexus.z
	elseif not refX then
		refX, refZ = cx, cz
	end
	local dx = refX - turretX
	local dz = refZ - turretZ
	local len = mathSqrt(dx * dx + dz * dz)
	if len < 1.0 then
		dx = cx - turretX
		dz = cz - turretZ
		len = mathSqrt(dx * dx + dz * dz)
	end
	if len < 1.0 then
		dx, dz, len = 1.0, 0.0, 1.0
	end
	local ux = dx / len
	local uz = dz / len
	return clampToMap(turretX + ux * CONST.TURRET_STANDOFF_DIST, turretZ + uz * CONST.TURRET_STANDOFF_DIST)
end

local function isPointInsideUntankedTurret(x, z, nearbyTurrets, margin)
	local pad = margin or CONST.TURRET_DANGER_RADIUS
	local padSq = pad * pad
	for i = 1, #nearbyTurrets do
		local t = nearbyTurrets[i]
		if not t.tanked then
			if distSq2D(x, z, t.x, t.z) < padSq then
				return true
			end
		end
	end
	return false
end

local function isPointNearAnyEnemyTurret(m, side, x, z, radius)
	if not (m and m.turretMeta and spGetUnitPosition) then
		return false
	end
	local rSq = radius * radius
	local turretIds = sortedKeys(m.turretMeta)
	for i = 1, #turretIds do
		local turretID = turretIds[i]
		local tMeta = m.turretMeta[turretID]
		if tMeta and tMeta.side ~= side and isUnitAlive(turretID) then
			local tx, _, tz = spGetUnitPosition(turretID)
			if tx and tz and distSq2D(x, z, tx, tz) <= rSq then
				return true
			end
		end
	end
	return false
end

local function getFacing(comID)
	local dx, dz = 0, 0
	if spGetUnitDirection then
		local vx, _, vz = spGetUnitDirection(comID)
		if vx and vz then
			local len = mathSqrt(vx * vx + vz * vz)
			if len > 0.001 then
				dx, dz = vx / len, vz / len
			end
		end
	end
	if dx == 0 and dz == 0 and spGetUnitHeading then
		local h = spGetUnitHeading(comID)
		if h then
			local rad = h * (math.pi / 32768)
			dx = math.sin(rad)
			dz = math.cos(rad)
		end
	end
	return dx, dz
end

local function icefallCovers(comID, cx, cz, x, z)
	local dx, dz = getFacing(comID)
	if dx == 0 and dz == 0 then
		return false
	end
	local nx, nz = clampToMap(cx + dx * CONST.TEMPEST_Q_DIST, cz + dz * CONST.TEMPEST_Q_DIST, 16)
	return dist2D(nx, nz, x, z) <= CONST.TEMPEST_Q_RADIUS
end

local function isSafeBlink(m, side, comID, cx, cz, desiredX, desiredZ, enemyFountain, distance, hitRadius)
	local dx, dz = getFacing(comID)
	if dx == 0 and dz == 0 then
		return false
	end
	-- When retreating toward a specific destination, only blink if already facing that way
	if desiredX and desiredZ then
		local tx, tz = desiredX - cx, desiredZ - cz
		local tLen = mathSqrt(tx * tx + tz * tz)
		if tLen > 1.0 then
			local dot = dx * (tx / tLen) + dz * (tz / tLen)
			if dot < 0.45 then
				return false
			end
		end
	end
	local nx, nz = clampToMap(cx + dx * distance, cz + dz * distance, 16)
	if hitRadius and dist2D(nx, nz, desiredX, desiredZ) > hitRadius then
		return false
	end
	if enemyFountain and dist2D(nx, nz, enemyFountain.x, enemyFountain.z) <= CONST.ENEMY_FOUNTAIN_AVOID_RADIUS then
		return false
	end
	if isPointNearAnyEnemyTurret(m, side, nx, nz, CONST.TURRET_DANGER_RADIUS) then
		return false
	end
	return true
end

--------------------------------------------------------------------------------
-- Vision Ward Placement (E)
--------------------------------------------------------------------------------
local function countLivingTeamWards(teamID)
	local wardDefID = S.wardDefID
	if not wardDefID then
		return 0
	end
	if spGetTeamUnitsByDefs then
		local list = spGetTeamUnitsByDefs(teamID, wardDefID) or {}
		local count = 0
		for i = 1, #list do
			if isUnitAlive(list[i]) then
				count = count + 1
			end
		end
		return count
	end
	if spGetTeamUnits and spGetUnitDefID then
		local units = spGetTeamUnits(teamID) or {}
		local count = 0
		for i = 1, #units do
			local uid = units[i]
			if isUnitAlive(uid) and spGetUnitDefID(uid) == wardDefID then
				count = count + 1
			end
		end
		return count
	end
	return 0
end

local function tryPlaceForwardWard(m, teamID, curFrame, cx, cz, forwardPos, distToFountain, curMetal)
	local wardDefID = S.wardDefID
	if not wardDefID or not spCreateUnit then
		return false
	end
	if curFrame < CONST.WARD_FIRST_ALLOWED_FRAME then
		return false
	end
	if (curFrame - (S.lastWardFrame[teamID] or -9999)) < CONST.WARD_COOLDOWN_FRAMES then
		return false
	end
	if distToFountain < CONST.WARD_MIN_FOUNTAIN_DIST or curMetal < CONST.WARD_MIN_METAL then
		return false
	end

	local maxWards = (m and m.GetMaxWardsForTeam and m.GetMaxWardsForTeam(teamID)) or CONST.WARD_DEFAULT_MAX
	if type(maxWards) ~= "number" or maxWards < 1 then
		maxWards = CONST.WARD_DEFAULT_MAX
	end
	if countLivingTeamWards(teamID) >= maxWards then
		return false
	end

	local dx, dz = 1.0, 0.0
	if forwardPos then
		local vx = forwardPos.x - cx
		local vz = forwardPos.z - cz
		local len = mathSqrt(vx * vx + vz * vz)
		if len > 1.0 then
			dx = vx / len
			dz = vz / len
		end
	end

	local wx, wz = clampToMap(cx + dx * CONST.WARD_FORWARD_OFFSET, cz + dz * CONST.WARD_FORWARD_OFFSET)
	local wy = groundY(wx, wz)

	if spTestBuildOrder then
		local okTest, canBuild = pcall(spTestBuildOrder, wardDefID, wx, wy, wz, 0)
		if okTest and canBuild == 0 then
			wx, wz = clampToMap(cx - dz * 70, cz + dx * 70)
			wy = groundY(wx, wz)
			okTest, canBuild = pcall(spTestBuildOrder, wardDefID, wx, wy, wz, 0)
			if okTest and canBuild == 0 then
				S.lastWardFrame[teamID] = curFrame - CONST.WARD_COOLDOWN_FRAMES + 300
				return false
			end
		end
	end

	local okSpawn, wardID = pcall(spCreateUnit, wardDefID, wx, wy, wz, 0, teamID)
	if okSpawn and wardID then
		if spUseTeamResource and S.wardMetalCost > 0 then
			pcall(spUseTeamResource, teamID, "metal", S.wardMetalCost)
		end
		S.lastWardFrame[teamID] = curFrame
		return true
	end
	return false
end

--------------------------------------------------------------------------------
-- Combat Scan & Ability Execution
--------------------------------------------------------------------------------
local function isTargetVisibleToTeam(uid, allyTeamID)
	-- Synced queries see across the entire map. Only current allied vision
	-- reveals an enemy's exact position and HP, even for uncloaked targets.
	local los = spGetUnitLosState and allyTeamID ~= nil and spGetUnitLosState(uid, allyTeamID)
	return type(los) == "table" and los.los == true
end

local function scanCombatArea(m, teamID, allyTeamID, side, comID, cx, cz, nearbyTurrets, tankedMap)
	local info = {
		bestTarget = nil,
		bestTargetKind = nil,
		bestTargetDist = math.huge,
		bestTargetX = nil,
		bestTargetZ = nil,
		bestScore = -math.huge,
		closestEnemyDist = math.huge,
		closestFighterDist = math.huge,
		closestEnemyCom = nil,
		dgunTarget = nil,
		dgunTargetHpFrac = 2.0,
		enemyMinionsIn520 = 0,
		enemyMinionsIn460 = 0,
		enemyMinionsIn285 = 0,
		enemyMinionsIn235 = 0,
		enemyNonStructIn285 = 0,
		enemyNonStructIn235 = 0,
		hurtAllyCom = nil,
		hurtAllyDist = math.huge,
		nearestAllyCom = nil,
		nearestAllyDist = math.huge,
	}

	if not spGetUnitsInCylinder then
		return info
	end

	local nearby = spGetUnitsInCylinder(cx, cz, CONST.COMBAT_SCAN_RADIUS) or {}
	tableSort(nearby)
	for i = 1, #nearby do
		local uid = nearby[i]
		if uid ~= comID and isUnitAlive(uid) then
			local uTeam = spGetUnitTeam and spGetUnitTeam(uid)
			if uTeam ~= nil and uTeam ~= S.gaiaTeamID then
				local uSide = m.GetSideForTeam and m.GetSideForTeam(uTeam)
				local isAllied = (uTeam == teamID)
					or (uSide ~= nil and uSide == side)
					or (spAreTeamsAllied and spAreTeamsAllied(teamID, uTeam))
				local ux, uy, uz
				if isAllied or isTargetVisibleToTeam(uid, allyTeamID) then
					ux, uy, uz = spGetUnitPosition(uid)
				end
				if ux and uz then
					local d = dist2D(cx, cz, ux, uz)

					if isAllied then
						if isCommanderUnit(uid) and not isEvolvingUnit(uid) then
							local hp, maxHp = spGetUnitHealth(uid)
							local hpFrac = (hp and maxHp and maxHp > 0) and (hp / maxHp) or 1.0
							if d < info.nearestAllyDist then
								info.nearestAllyDist = d
								info.nearestAllyCom = { id = uid, x = ux, y = uy or 0, z = uz, dist = d, hpFrac = hpFrac }
							end
							if d <= CONST.SUPPORT_ASSIST_RADIUS and hpFrac < CONST.SUPPORT_ALLY_HP_THRESHOLD and d < info.hurtAllyDist then
								info.hurtAllyDist = d
								info.hurtAllyCom = { id = uid, x = ux, y = uy or 0, z = uz, dist = d, hpFrac = hpFrac }
							end
						end
					elseif uSide ~= nil and uSide ~= side then
						-- Hostile enemy-side unit
						if not isStructureInvulnerable(m, uid) then
							if d < info.closestEnemyDist then
								info.closestEnemyDist = d
							end

							local udid = spGetUnitDefID and spGetUnitDefID(uid)
							local ud = udid and UnitDefs and UnitDefs[udid]
							local hp, maxHp = spGetUnitHealth(uid)
							local hpFrac = (hp and maxHp and maxHp > 0) and (hp / maxHp) or 1.0

							local isCom = isCommanderUnit(uid, udid) and not isEvolvingUnit(uid)
							local isMinion = (not isCom) and isLaneMinion(m, uid, ud)
							local isTurret = m.turretMeta and m.turretMeta[uid] ~= nil
							local isInhib = m.inhibMeta and m.inhibMeta[uid] ~= nil
							local isNexus = m.nexusMeta and m.nexusMeta[uid] ~= nil
							local isWard = (S.wardDefID ~= nil and udid == S.wardDefID)
							local isNonStruct = not (isTurret or isInhib or isNexus or isWard)

							if isCom or isMinion then
								info.closestFighterDist = mathMin(info.closestFighterDist, d)
							end

							if isNonStruct then
								if d <= CONST.MAGE_Q_RANGE then
									info.enemyNonStructIn285 = info.enemyNonStructIn285 + 1
									if d <= CONST.JUGG_Q_RANGE then
										info.enemyNonStructIn235 = info.enemyNonStructIn235 + 1
									end
								end
							end

							if isCom then
								if (not info.closestEnemyCom) or d < info.closestEnemyCom.dist then
									info.closestEnemyCom = {
										id = uid,
										x = ux,
										y = uy or groundY(ux, uz),
										z = uz,
										dist = d,
										hpFrac = hpFrac,
									}
								end
								if d <= CONST.DGUN_RANGE and hpFrac < CONST.DGUN_TARGET_HP_MAX and hpFrac < info.dgunTargetHpFrac then
									info.dgunTargetHpFrac = hpFrac
									info.dgunTarget = {
										id = uid,
										x = ux,
										y = uy or groundY(ux, uz),
										z = uz,
										dist = d,
										hpFrac = hpFrac,
									}
								end
							elseif isMinion then
								if d <= CONST.AOE_MINION_SCAN_RADIUS then
									info.enemyMinionsIn520 = info.enemyMinionsIn520 + 1
									if d <= CONST.MARKSMAN_Q_RANGE then
										info.enemyMinionsIn460 = info.enemyMinionsIn460 + 1
									end
									if d <= CONST.MAGE_Q_RANGE then
										info.enemyMinionsIn285 = info.enemyMinionsIn285 + 1
									end
									if d <= CONST.JUGG_Q_RANGE then
										info.enemyMinionsIn235 = info.enemyMinionsIn235 + 1
									end
								end
							end

							-- Check turret safety: never pick an untanked turret, and don't chase a target deep under an untanked turret
							local allowed = true
							if isTurret then
								local tanked = tankedMap[uid]
								if tanked == nil then
									tanked = hasTurretCover(m, side, ux, uz)
								end
								if not tanked then
									allowed = false
								end
							elseif #nearbyTurrets > 0 then
								if isPointInsideUntankedTurret(ux, uz, nearbyTurrets, CONST.TURRET_TARGET_EXCLUDE_RADIUS) then
									allowed = false
								end
							end

							if allowed then
								local score = nil
								local kind = "other"
								if isCom then
									kind = "commander"
									if hpFrac < CONST.LOW_HP_EXEC_FRAC then
										score = 1000 - d * 0.25 + (1.0 - hpFrac) * 150
									elseif d <= CONST.ENEMY_COM_HARASS_RADIUS then
										score = 660 - d * 0.30 + (1.0 - hpFrac) * 80
									else
										score = 420 - d * 0.25
									end
								elseif isMinion then
									kind = "minion"
									local uName = (ud and ud.name and stringLower(ud.name)) or ""
									local siegeBonus = (uName == "zzz_moba_minion_cannon" or uName == "zzz_moba_minion_super" or uName == "zzz_moba_herald_ram") and 40 or 0
									if hpFrac < CONST.LOW_HP_EXEC_FRAC then
										score = 780 + siegeBonus - d * 0.25 + (1.0 - hpFrac) * 100
									else
										score = 520 + siegeBonus - d * 0.35
									end
								elseif isNexus then
									kind = "structure"
									score = 950 - d * 0.20
								elseif isInhib then
									kind = "structure"
									score = 740 - d * 0.20
								elseif isTurret then
									kind = "structure"
									score = 560 - d * 0.20
								elseif isWard then
									kind = "other"
									score = 480 - d * 0.25
								else
									kind = "other"
									score = 360 - d * 0.30
								end

								if score and score > info.bestScore then
									info.bestScore = score
									info.bestTarget = uid
									info.bestTargetKind = kind
									info.bestTargetDist = d
									info.bestTargetX = ux
									info.bestTargetZ = uz
								end
							end
						end
					end
				end
			end
		end
	end

	return info
end

local function tryCastCombatAbilities(m, teamID, side, comID, classId, hpFrac, cx, cz, enemyFountain, curFrame, combat)
	local enemyCom = combat.closestEnemyCom
	local hasEnemyCom = enemyCom ~= nil
	local enemyComDist = hasEnemyCom and enemyCom.dist or math.huge

	-- Support Q (Nano-Mend Pulse) & W (Aegis Barrier)
	if classId == "support" then
		local hurtAlly = combat.hurtAllyCom
		local allyNeedsHeal = hurtAlly ~= nil
			and hurtAlly.dist <= CONST.SUPPORT_CAST_RADIUS
			and hurtAlly.hpFrac < CONST.SUPPORT_ALLY_HP_THRESHOLD
		if allyNeedsHeal or hpFrac < CONST.SUPPORT_ALLY_HP_THRESHOLD then
			tryCastAbility(m, teamID, comID, "q", curFrame)
		end
		if allyNeedsHeal and (hurtAlly.hpFrac < 0.65 or hasEnemyCom) then
			tryCastAbility(m, teamID, comID, "w", curFrame)
		elseif hasEnemyCom and enemyComDist <= 460 then
			tryCastAbility(m, teamID, comID, "w", curFrame)
		end
		return
	end

	if classId == "marksman" then
		-- Q: Overclock (only when actively fighting enemy Commander, Turret/Structure, or >= 2 minions within 460 elmos)
		if (hasEnemyCom and enemyComDist <= CONST.MARKSMAN_Q_RANGE)
			or (combat.bestTargetKind == "structure" and combat.bestTargetDist <= CONST.MARKSMAN_Q_RANGE)
			or combat.enemyMinionsIn460 >= 2
		then
			tryCastAbility(m, teamID, comID, "q", curFrame)
		end
		-- W: Tactical Dash (kite or finish low-HP champion)
		if hasEnemyCom then
			if enemyComDist <= 240 or (enemyCom.hpFrac < CONST.LOW_HP_EXEC_FRAC and enemyComDist >= 260 and enemyComDist <= 620) then
				tryCastAbility(m, teamID, comID, "w", curFrame)
			end
		end
	elseif classId == "juggernaut" then
		-- Q: Seismic Slam (r=240 AoE + slow — only when a real living non-structure enemy is <= 235 elmos)
		if (hasEnemyCom and enemyComDist <= CONST.JUGG_Q_RANGE)
			or combat.enemyMinionsIn235 >= 2
			or (combat.enemyNonStructIn235 >= 1 and combat.bestTargetDist <= CONST.JUGG_Q_RANGE)
		then
			tryCastAbility(m, teamID, comID, "q", curFrame)
		end
		-- W: Iron Bastion (45% DR + 20% speed)
		if (hasEnemyCom and enemyComDist <= 460) or (combat.enemyMinionsIn520 >= CONST.AOE_MINION_THRESHOLD and hpFrac < 0.80) then
			tryCastAbility(m, teamID, comID, "w", curFrame)
		end
	elseif classId == "mage" then
		-- Q: Arcane Nova (r=290 AoE — only when a real living non-structure enemy is <= 285 elmos)
		if (hasEnemyCom and enemyComDist <= CONST.MAGE_Q_RANGE)
			or combat.enemyMinionsIn285 >= 2
			or (combat.enemyNonStructIn285 >= 1 and combat.bestTargetDist <= CONST.MAGE_Q_RANGE)
		then
			tryCastAbility(m, teamID, comID, "q", curFrame)
		end
		-- W: Phase Blink (260-elmo forward blink only when healthy & landing outside ALL enemy turrets/fountain)
		if hasEnemyCom and hpFrac >= CONST.MAGE_OFFENSIVE_BLINK_MIN_HP and enemyCom.hpFrac < CONST.LOW_HP_EXEC_FRAC and enemyComDist >= 260 and enemyComDist <= 520 then
			if not isPointNearAnyEnemyTurret(m, side, enemyCom.x, enemyCom.z, CONST.TURRET_DANGER_RADIUS)
				and isSafeBlink(m, side, comID, cx, cz, enemyCom.x, enemyCom.z, enemyFountain, CONST.MAGE_BLINK_DIST)
			then
				tryCastAbility(m, teamID, comID, "w", curFrame)
			end
		end
	elseif classId == "reaper" then
		if combat.closestFighterDist <= CONST.REAPER_Q_RADIUS then
			tryCastAbility(m, teamID, comID, "q", curFrame)
		end
		if enemyComDist <= 380 or (hasEnemyCom and enemyCom.hpFrac < CONST.LOW_HP_EXEC_FRAC and enemyComDist <= 520)
			or combat.enemyMinionsIn235 >= 2 then
			tryCastAbility(m, teamID, comID, "w", curFrame)
		end
	elseif classId == "marshal" then
		if combat.closestFighterDist <= CONST.MARSHAL_W_RADIUS then
			tryCastAbility(m, teamID, comID, "w", curFrame)
		end
		if enemyComDist <= 380 or combat.enemyMinionsIn285 >= 2
			or (combat.bestTargetKind == "structure" and combat.bestTargetDist <= 300) then
			tryCastAbility(m, teamID, comID, "q", curFrame)
		end
	elseif classId == "tempest" then
		-- Both spells project along the chassis heading, not the turret aim.
		if (enemyCom and icefallCovers(comID, cx, cz, enemyCom.x, enemyCom.z))
			or (combat.bestTargetKind == "minion" and icefallCovers(comID, cx, cz, combat.bestTargetX, combat.bestTargetZ)) then
			tryCastAbility(m, teamID, comID, "q", curFrame)
		end
		if enemyCom and hpFrac >= CONST.MAGE_OFFENSIVE_BLINK_MIN_HP and enemyCom.hpFrac < CONST.LOW_HP_EXEC_FRAC
			and isSafeBlink(m, side, comID, cx, cz, enemyCom.x, enemyCom.z, enemyFountain, CONST.TEMPEST_W_DIST, CONST.TEMPEST_W_RADIUS) then
			tryCastAbility(m, teamID, comID, "w", curFrame)
		end
	else
		-- Generic fallback if class is not yet locked or custom
		if (hasEnemyCom and enemyComDist <= CONST.JUGG_Q_RANGE) or combat.enemyMinionsIn235 >= 2 then
			tryCastAbility(m, teamID, comID, "q", curFrame)
		end
		if hasEnemyCom and enemyComDist <= 460 then
			tryCastAbility(m, teamID, comID, "w", curFrame)
		end
	end
end

local function tryCastDgunUltimate(teamID, comID, comLevel, curEnergy, curFrame, combat)
	local manualFire = CMD and (CMD.MANUALFIRE or CMD.DGUN)
	if not manualFire then
		return false
	end
	if comLevel < S.dgunUnlockLevel or curEnergy < CONST.DGUN_MIN_ENERGY then
		return false
	end
	local target = combat.dgunTarget
	if not target then
		return false
	end
	local rEnd = tonumber((spGetTeamRulesParam and spGetTeamRulesParam(teamID, "moba_cd_r_frame")) or 0) or 0
	if rEnd > curFrame then
		return false
	end
	local lastDgun = S.lastDgunFrame[teamID] or -9999
	if (curFrame - lastDgun) < CONST.DGUN_REFIRE_GUARD_FRAMES then
		return false
	end

	if issueOrder(comID, manualFire, { target.x, target.y, target.z }, 0) then
		S.lastDgunFrame[teamID] = curFrame
		return true
	end
	return false
end

--------------------------------------------------------------------------------
-- Navigation State, Stuck Recovery, & Shopping Helpers
--------------------------------------------------------------------------------
local function getNavState(teamID)
	local nav = S.navState[teamID]
	if not nav then
		nav = {
			lastCheckFrame = nil,
			lastX = nil,
			lastZ = nil,
			unstickUntilFrame = 0,
			unstickTargetX = nil,
			unstickTargetZ = nil,
			campBlacklist = {},
			campApproachId = nil,
			campApproachStartFrame = nil,
			campReachedClose = false,
			campMobId = nil,
			campMobHp = nil,
			lastMobId = nil,
			lastMobHp = nil,
			fountainShopHoldUntil = 0,
			fountainShopCooldownUntil = 0,
		}
		S.navState[teamID] = nav
	end
	return nav
end

local function resetNavTracking(teamID, clearBlacklist)
	local nav = S.navState[teamID]
	if not nav then
		return
	end
	nav.lastCheckFrame = nil
	nav.lastX = nil
	nav.lastZ = nil
	nav.unstickUntilFrame = 0
	nav.unstickTargetX = nil
	nav.unstickTargetZ = nil
	nav.campApproachId = nil
	nav.campApproachStartFrame = nil
	nav.campReachedClose = false
	nav.campMobId = nil
	nav.campMobHp = nil
	nav.lastMobId = nil
	nav.lastMobHp = nil
	nav.fountainShopHoldUntil = 0
	nav.fountainShopCooldownUntil = 0
	if clearBlacklist then
		nav.campBlacklist = {}
	end
end

local function findClosestLivingNeutral(allyTeamID, cx, cz, radius)
	if not spGetUnitsInCylinder then
		return nil, math.huge, nil
	end
	local nearby = spGetUnitsInCylinder(cx, cz, radius) or {}
	tableSort(nearby)
	local closestId = nil
	local closestDist = math.huge
	local closestHp = nil
	for i = 1, #nearby do
		local uid = nearby[i]
		if isUnitAlive(uid) then
			local uTeam = spGetUnitTeam and spGetUnitTeam(uid)
			if uTeam == S.gaiaTeamID and isTargetVisibleToTeam(uid, allyTeamID) then
				local udid = spGetUnitDefID and spGetUnitDefID(uid)
				if udid ~= S.shrineDefID then
					local ux, _, uz = spGetUnitPosition(uid)
					if ux and uz then
						local d = dist2D(cx, cz, ux, uz)
						if d < closestDist then
							closestDist = d
							closestId = uid
							if spGetUnitHealth then
								local hp = spGetUnitHealth(uid)
								closestHp = hp
							end
						end
					end
				end
			end
		end
	end
	return closestId, closestDist, closestHp
end

local function pickOpenLaneEscapePoint(side, cx, cz, ownNexus, nearbyTurrets, avoidX, avoidZ)
	local sideLanes = S.laneWaypoints[side]
	local myBaseDist = ownNexus and dist2D(cx, cz, ownNexus.x, ownNexus.z) or math.huge
	local bestBaseWp = nil
	local bestBaseDist = math.huge
	local bestAnyWp = nil
	local bestAnyDist = math.huge

	if sideLanes then
		for i = 1, #CONST.LANES do
			local laneKey = CONST.LANES[i]
			local wps = sideLanes[laneKey]
			if wps then
				for j = 1, #wps do
					local wp = wps[j]
					local d = dist2D(cx, cz, wp.x, wp.z)
					if d >= CONST.UNSTICK_MIN_WAYPOINT_DIST then
						local sameAsPrev = avoidX ~= nil and avoidZ ~= nil and dist2D(wp.x, wp.z, avoidX, avoidZ) < 120
						if (not sameAsPrev) and not isPointInsideUntankedTurret(wp.x, wp.z, nearbyTurrets, CONST.TURRET_DANGER_RADIUS) then
							local wpBaseDist = ownNexus and dist2D(wp.x, wp.z, ownNexus.x, ownNexus.z) or 0
							if wpBaseDist <= myBaseDist + 350 and d < bestBaseDist then
								bestBaseDist = d
								bestBaseWp = wp
							end
							if d < bestAnyDist then
								bestAnyDist = d
								bestAnyWp = wp
							end
						end
					end
				end
			end
		end
	end

	local chosen = bestBaseWp or bestAnyWp or ownNexus
	if chosen then
		return chosen.x, chosen.z
	end
	return clampToMap(cx, cz)
end

local function updateStuckAndUnstick(teamID, allyTeamID, side, comID, cx, cz, distToFountain, curFrame, combat, ownNexus, nearbyTurrets)
	local nav = getNavState(teamID)

	if distToFountain <= CONST.STUCK_MIN_FOUNTAIN_DIST then
		nav.lastCheckFrame = nil
		nav.unstickUntilFrame = 0
		return false
	end

	-- Actively attacking/fighting a hostile enemy within 360 elmos: not stuck
	if combat.closestEnemyDist <= CONST.STUCK_COMBAT_EXEMPT_DIST then
		nav.lastCheckFrame = curFrame
		nav.lastX = cx
		nav.lastZ = cz
		if nav.unstickUntilFrame and curFrame < nav.unstickUntilFrame and combat.closestEnemyDist <= CONST.UNSTICK_INTERRUPT_ENEMY_DIST then
			nav.unstickUntilFrame = 0
		end
		return false
	end

	-- Check if actively engaged in melee/damaging a neutral camp monster (NOT blocked behind a cliff)
	local nearMobId, nearMobDist, nearMobHp = findClosestLivingNeutral(allyTeamID, cx, cz, 320)
	local activelyKillingMob = false
	if nearMobId ~= nil then
		if nearMobDist < CONST.JUNGLE_REACHED_MOB_RADIUS then
			activelyKillingMob = true
		elseif nav.lastMobId == nearMobId and nav.lastMobHp ~= nil and nearMobHp ~= nil and nearMobHp < (nav.lastMobHp - 1) then
			activelyKillingMob = true
		end
	end

	if activelyKillingMob then
		nav.lastCheckFrame = curFrame
		nav.lastX = cx
		nav.lastZ = cz
		nav.lastMobId = nearMobId
		nav.lastMobHp = nearMobHp
	elseif nav.lastCheckFrame == nil or nav.lastX == nil or nav.lastZ == nil then
		nav.lastCheckFrame = curFrame
		nav.lastX = cx
		nav.lastZ = cz
		nav.lastMobId = nearMobId
		nav.lastMobHp = nearMobHp
	elseif (curFrame - nav.lastCheckFrame) >= CONST.STUCK_CHECK_INTERVAL_FRAMES then
		local moved = dist2D(cx, cz, nav.lastX, nav.lastZ)
		if moved < CONST.STUCK_MIN_MOVE_DIST then
			-- Blacklist targeted jungle camp or drake if stuck trying to reach it
			local blockedId = S.targetCampId[teamID] or nav.campApproachId
			if blockedId then
				nav.campBlacklist[blockedId] = curFrame + CONST.JUNGLE_CAMP_BLACKLIST_FRAMES
				if S.targetCampId[teamID] == blockedId then
					S.targetCampId[teamID] = nil
				end
				nav.campApproachId = nil
				nav.campApproachStartFrame = nil
				nav.campReachedClose = false
			end

			local avoidX, avoidZ = nil, nil
			if nav.unstickUntilFrame and curFrame < nav.unstickUntilFrame then
				avoidX = nav.unstickTargetX
				avoidZ = nav.unstickTargetZ
			end
			local escX, escZ = pickOpenLaneEscapePoint(side, cx, cz, ownNexus, nearbyTurrets, avoidX, avoidZ)
			nav.unstickTargetX = escX
			nav.unstickTargetZ = escZ
			nav.unstickUntilFrame = curFrame + CONST.UNSTICK_DURATION_FRAMES
		end
		nav.lastCheckFrame = curFrame
		nav.lastX = cx
		nav.lastZ = cz
		nav.lastMobId = nearMobId
		nav.lastMobHp = nearMobHp
	end

	-- Execute active unstick move unless an enemy attacks within 300 elmos or we arrived
	if nav.unstickUntilFrame and curFrame < nav.unstickUntilFrame and nav.unstickTargetX and nav.unstickTargetZ then
		if combat.closestEnemyDist <= CONST.UNSTICK_INTERRUPT_ENEMY_DIST then
			nav.unstickUntilFrame = 0
			return false
		end
		if dist2D(cx, cz, nav.unstickTargetX, nav.unstickTargetZ) <= CONST.UNSTICK_ARRIVE_DIST then
			nav.unstickUntilFrame = 0
			return false
		end
		issueMoveTo(comID, nav.unstickTargetX, nav.unstickTargetZ, false)
		return true
	end

	return false
end

--------------------------------------------------------------------------------
-- Jungle Role Logic (Open Corridor Clear Order, Cliff Guard, & Drake Contest)
--------------------------------------------------------------------------------
local function isCampBlacklisted(nav, campId, curFrame)
	if not nav or not campId then
		return false
	end
	local expire = nav.campBlacklist[campId]
	return expire ~= nil and expire > curFrame
end

local function isJungleCampAlive(camp, curFrame)
	if not camp or not camp.id then
		return false
	end
	local emptyUntil = S.campEmptyUntil[camp.id]
	if emptyUntil and curFrame < emptyUntil then
		return false
	end
	local respawnFrame = tonumber((spGetGameRulesParam and spGetGameRulesParam("moba_camp_" .. camp.id .. "_respawn")) or 0) or 0
	return respawnFrame <= curFrame
end

local function findNextJungleCamp(side, teamID, nav, cx, cz, curFrame)
	local camps = S.jungleCampsBySide[side]
	if not camps or #camps == 0 then
		return nil
	end

	-- Sticky camp selection while current target camp is still alive and not blacklisted
	local stickyId = S.targetCampId[teamID]
	if stickyId then
		local stickyCamp = S.jungleCampById[stickyId]
		if stickyCamp and stickyCamp.side == side and isJungleCampAlive(stickyCamp, curFrame) and not isCampBlacklisted(nav, stickyId, curFrame) then
			return stickyCamp
		end
		S.targetCampId[teamID] = nil
	end

	-- If already close (<= 520 elmos) to an alive non-blacklisted own-side camp, finish it first
	local closeCamp = nil
	local closeDistSq = CONST.JUNGLE_FAR_APPROACH_DIST * CONST.JUNGLE_FAR_APPROACH_DIST
	for i = 1, #camps do
		local c = camps[i]
		if isJungleCampAlive(c, curFrame) and not isCampBlacklisted(nav, c.id, curFrame) then
			local dSq = distSq2D(cx, cz, c.x, c.z)
			if dSq <= closeDistSq then
				closeDistSq = dSq
				closeCamp = c
			end
		end
	end
	if closeCamp then
		S.targetCampId[teamID] = closeCamp.id
		return closeCamp
	end

	-- Follow open jungle corridor clear order (blue_blue -> blue_wolves -> blue_gromp -> blue_raptors -> blue_red -> blue_krugs, mirrored for Red)
	local order = CONST.JUNGLE_CLEAR_ORDER[side]
	if order then
		for i = 1, #order do
			local cid = order[i]
			local c = S.jungleCampById[cid]
			if c and isJungleCampAlive(c, curFrame) and not isCampBlacklisted(nav, cid, curFrame) then
				S.targetCampId[teamID] = c.id
				return c
			end
		end
	end

	-- Fallback to nearest non-blacklisted alive camp (custom layouts)
	local bestCamp = nil
	local bestDistSq = math.huge
	for i = 1, #camps do
		local c = camps[i]
		if isJungleCampAlive(c, curFrame) and not isCampBlacklisted(nav, c.id, curFrame) then
			local dSq = distSq2D(cx, cz, c.x, c.z)
			if dSq < bestDistSq then
				bestDistSq = dSq
				bestCamp = c
			end
		end
	end

	if bestCamp then
		S.targetCampId[teamID] = bestCamp.id
	end
	return bestCamp
end

local function findCampNeutralTarget(allyTeamID, campX, campZ, cx, cz, scanRadius)
	if not spGetUnitsInCylinder then
		return nil, 0, math.huge, nil, nil, nil
	end
	local radius = scanRadius or CONST.JUNGLE_CAMP_SCAN_RADIUS
	local nearby = spGetUnitsInCylinder(campX, campZ, radius) or {}
	tableSort(nearby)
	local bestID = nil
	local bestScore = -math.huge
	local bestX, bestZ, bestHp = nil, nil, nil
	local mobCount = 0
	local closestMobDist = math.huge
	for i = 1, #nearby do
		local uid = nearby[i]
		if isUnitAlive(uid) then
			local uTeam = spGetUnitTeam and spGetUnitTeam(uid)
			if uTeam == S.gaiaTeamID and isTargetVisibleToTeam(uid, allyTeamID) then
				local udid = spGetUnitDefID and spGetUnitDefID(uid)
				if udid ~= S.shrineDefID then
					local ux, _, uz = spGetUnitPosition(uid)
					if ux and uz then
						mobCount = mobCount + 1
						local d = dist2D(cx, cz, ux, uz)
						if d < closestMobDist then
							closestMobDist = d
						end
						local hp, maxHp = spGetUnitHealth(uid)
						local hpFrac = (hp and maxHp and maxHp > 0) and (hp / maxHp) or 1.0
						-- Focus low-HP / close monsters cleanly
						local score = 500 - d * 0.4 + (1.0 - hpFrac) * 120
						if score > bestScore then
							bestScore = score
							bestID = uid
							bestX = ux
							bestZ = uz
							bestHp = hp
						end
					end
				end
			end
		end
	end
	return bestID, mobCount, closestMobDist, bestX, bestZ, bestHp
end

local function tryCastJungleAbilities(m, teamID, comID, classId, hpFrac, manaFrac, curFrame, combat, mobCount, closestMobDist, isEpic, cx, cz, mobX, mobZ)
	if classId == "support" then
		local hurtAlly = combat.hurtAllyCom
		local allyNeedsHeal = hurtAlly ~= nil
			and hurtAlly.dist <= CONST.SUPPORT_CAST_RADIUS
			and hurtAlly.hpFrac < CONST.SUPPORT_ALLY_HP_THRESHOLD
		if allyNeedsHeal or hpFrac < CONST.SUPPORT_ALLY_HP_THRESHOLD then
			tryCastAbility(m, teamID, comID, "q", curFrame)
		end
		return
	end

	if manaFrac < 0.30 then
		return
	end

	if classId == "juggernaut" then
		if closestMobDist <= CONST.JUGG_Q_RANGE then
			tryCastAbility(m, teamID, comID, "q", curFrame)
		end
		if (isEpic or hpFrac < 0.80) and closestMobDist <= 340 then
			tryCastAbility(m, teamID, comID, "w", curFrame)
		end
	elseif classId == "mage" then
		if closestMobDist <= CONST.MAGE_Q_RANGE then
			tryCastAbility(m, teamID, comID, "q", curFrame)
		end
	elseif classId == "reaper" then
		if closestMobDist <= CONST.REAPER_Q_RADIUS then
			tryCastAbility(m, teamID, comID, "q", curFrame)
		end
		if closestMobDist <= 290 then
			tryCastAbility(m, teamID, comID, "w", curFrame)
		end
	elseif classId == "tempest" then
		if icefallCovers(comID, cx, cz, mobX, mobZ) then
			tryCastAbility(m, teamID, comID, "q", curFrame)
		end
	elseif classId == "marshal" then
		if closestMobDist <= CONST.MARSHAL_W_RADIUS then
			tryCastAbility(m, teamID, comID, "w", curFrame)
		end
		if closestMobDist <= 310 then
			tryCastAbility(m, teamID, comID, "q", curFrame)
		end
	elseif classId == "marksman" then
		if (isEpic or mobCount >= 2) and closestMobDist <= CONST.MARKSMAN_Q_RANGE then
			tryCastAbility(m, teamID, comID, "q", curFrame)
		end
	else
		if closestMobDist <= CONST.JUGG_Q_RANGE then
			tryCastAbility(m, teamID, comID, "q", curFrame)
		end
	end
end

local function isDrakeAlive()
	if not spGetGameRulesParam then
		return false
	end
	return (tonumber(spGetGameRulesParam("moba_drake_alive") or 0) or 0) == 1
end

local function hasNearbyAllyForDrake(m, teamID, side, cx, cz, drakeX, drakeZ)
	if not spGetTeamList then
		return false
	end
	local allTeams = spGetTeamList() or {}
	for i = 1, #allTeams do
		local tid = allTeams[i]
		if tid ~= teamID and isVisibleTeam(tid) and m.GetSideForTeam and m.GetSideForTeam(tid) == side then
			local allyCom = findLivingCommander(tid)
			if allyCom then
				local ax, _, az = spGetUnitPosition(allyCom)
				if ax and az then
					if dist2D(ax, az, drakeX, drakeZ) <= CONST.DRAKE_ALLY_ASSIST_RADIUS
						or dist2D(ax, az, cx, cz) <= CONST.DRAKE_ALLY_NEAR_SELF_RADIUS
					then
						return true
					end
				end
			end
		end
	end
	return false
end

local function shouldContestDrake(m, side, teamID, nav, classId, comLevel, hpFrac, cx, cz, curFrame)
	local drake = S.drakePos
	if not drake or not isDrakeAlive() then
		return false
	end
	if isCampBlacklisted(nav, drake.id, curFrame) then
		return false
	end
	if hpFrac < CONST.DRAKE_MIN_HP_FRAC then
		return false
	end
	local soloMinLvl = isSquishyClass(classId) and CONST.DRAKE_SQUISHY_SOLO_MIN_LEVEL or CONST.DRAKE_SOLO_MIN_LEVEL
	if comLevel >= soloMinLvl then
		return true
	end
	if comLevel >= CONST.DRAKE_ALLY_MIN_LEVEL and hasNearbyAllyForDrake(m, teamID, side, cx, cz, drake.x, drake.z) then
		return true
	end
	return false
end

-- Returns: "acted", "empty", or "blacklisted"
local function engageJungleTarget(m, teamID, allyTeamID, side, comID, nav, target, isEpic, classId, hpFrac, manaFrac, cx, cz, distToFountain, curMetal, curFrame, combat, ownNexus, nearbyTurrets)
	local targetId = target.id
	if nav.campApproachId ~= targetId then
		nav.campApproachId = targetId
		nav.campApproachStartFrame = nil
		nav.campReachedClose = false
		nav.campMobId = nil
		nav.campMobHp = nil
	end

	local dTarget = dist2D(cx, cz, target.x, target.z)
	local scanRadius = isEpic and CONST.DRAKE_SCAN_RADIUS or CONST.JUNGLE_CAMP_SCAN_RADIUS

	if dTarget <= CONST.JUNGLE_APPROACH_WATCH_RADIUS then
		local mobID, mobCount, closestMobDist, mobX, mobZ, mobHp = findCampNeutralTarget(allyTeamID, target.x, target.z, cx, cz, scanRadius)
		local mobTakingDmg = mobID ~= nil
			and nav.campMobId == mobID
			and nav.campMobHp ~= nil
			and mobHp ~= nil
			and mobHp < (nav.campMobHp - 1)
		nav.campMobId = mobID
		nav.campMobHp = mobHp

		if mobID and (mobTakingDmg or closestMobDist < CONST.JUNGLE_REACHED_MOB_RADIUS) then
			nav.campReachedClose = true
			nav.campApproachStartFrame = nil
		else
			if not nav.campApproachStartFrame then
				nav.campApproachStartFrame = curFrame
			elseif (curFrame - nav.campApproachStartFrame) > CONST.JUNGLE_APPROACH_TIMEOUT_FRAMES and not nav.campReachedClose then
				-- Blocked by cliff for > 10s without dealing damage or entering melee pit (< 170 elmos): blacklist camp and escape!
				nav.campBlacklist[targetId] = curFrame + CONST.JUNGLE_CAMP_BLACKLIST_FRAMES
				if S.targetCampId[teamID] == targetId then
					S.targetCampId[teamID] = nil
				end
				nav.campApproachId = nil
				nav.campApproachStartFrame = nil
				nav.campReachedClose = false
				nav.campMobId = nil
				nav.campMobHp = nil
				local escX, escZ = pickOpenLaneEscapePoint(side, cx, cz, ownNexus, nearbyTurrets, nil, nil)
				nav.unstickTargetX = escX
				nav.unstickTargetZ = escZ
				nav.unstickUntilFrame = curFrame + 90
				issueMoveTo(comID, escX, escZ, false)
				return "blacklisted"
			end
		end

		if mobID then
			-- Only issue CMD.ATTACK once the neutral monster is actually visible and within engagement range;
			-- Spring silently drops CMD.ATTACK on fogged Gaia units, which otherwise stalls approach!
			if closestMobDist <= CONST.JUNGLE_ATTACK_MAX_DIST then
				tryCastJungleAbilities(m, teamID, comID, classId, hpFrac, manaFrac, curFrame, combat, mobCount, closestMobDist, isEpic, cx, cz, mobX, mobZ)
				-- Squishy ranged junglers step back if melee monsters close in while below 72% HP
				if isSquishyClass(classId) and hpFrac < 0.72 and closestMobDist < CONST.JUNGLE_KITE_TRIGGER_DIST and mobX and mobZ then
					local awayX, awayZ = cx - mobX, cz - mobZ
					local awayLen = mathSqrt(awayX * awayX + awayZ * awayZ)
					if awayLen < 1.0 then
						awayX, awayZ = ownNexus.x - cx, ownNexus.z - cz
						awayLen = mathMax(1.0, mathSqrt(awayX * awayX + awayZ * awayZ))
					end
					local baseX, baseZ = ownNexus.x - cx, ownNexus.z - cz
					local baseLen = mathMax(1.0, mathSqrt(baseX * baseX + baseZ * baseZ))
					local kx = (awayX / awayLen) * 0.65 + (baseX / baseLen) * 0.35
					local kz = (awayZ / awayLen) * 0.65 + (baseZ / baseLen) * 0.35
					local kLen = mathMax(0.001, mathSqrt(kx * kx + kz * kz))
					issueMoveTo(comID, cx + (kx / kLen) * CONST.JUNGLE_KITE_STEP_DIST, cz + (kz / kLen) * CONST.JUNGLE_KITE_STEP_DIST, false)
				else
					issueAttackUnit(comID, mobID)
				end
			else
				issueMoveTo(comID, mobX or target.x, mobZ or target.z, false)
			end
			return "acted"
		elseif dTarget <= CONST.JUNGLE_CAMP_ARRIVE_RADIUS then
			if not isEpic then
				S.campEmptyUntil[targetId] = curFrame + CONST.JUNGLE_EMPTY_RETRY_FRAMES
				if S.targetCampId[teamID] == targetId then
					S.targetCampId[teamID] = nil
				end
			end
			nav.campApproachId = nil
			nav.campApproachStartFrame = nil
			nav.campReachedClose = false
			nav.campMobId = nil
			nav.campMobHp = nil
			return "empty"
		end
	else
		nav.campApproachStartFrame = nil
		nav.campReachedClose = false
		nav.campMobId = nil
		nav.campMobHp = nil
	end

	tryPlaceForwardWard(m, teamID, curFrame, cx, cz, target, distToFountain, curMetal)
	issueMoveTo(comID, target.x, target.z, false)
	return "acted"
end

local function findRoamGankTarget(m, side, allyTeamID, cx, cz)
	if not spGetTeamList then
		return nil
	end
	local allTeams = spGetTeamList() or {}
	tableSort(allTeams)
	local bestPos = nil
	local bestDist = CONST.JUNGLE_ROAM_GANK_RADIUS
	for i = 1, #allTeams do
		local tid = allTeams[i]
		if isVisibleTeam(tid) and m.GetSideForTeam and m.GetSideForTeam(tid) ~= side then
			local eCom = findLivingCommander(tid)
			if eCom and isTargetVisibleToTeam(eCom, allyTeamID) then
				local ex, _, ez = spGetUnitPosition(eCom)
				if ex and ez then
					local d = dist2D(cx, cz, ex, ez)
					if d < bestDist and not isPointNearAnyEnemyTurret(m, side, ex, ez, CONST.TURRET_DANGER_RADIUS) then
						-- Only roam to enemy champions outside enemy base
						local enemyFountain = S.fountainPos[1 - side]
						local distToEnemyFountain = enemyFountain and dist2D(ex, ez, enemyFountain.x, enemyFountain.z) or 9999
						if distToEnemyFountain > 1800 then
							bestDist = d
							bestPos = { x = ex, z = ez }
						end
					end
				end
			end
		end
	end
	return bestPos
end

--------------------------------------------------------------------------------
-- Main Per-Bot Tick State Machine
--------------------------------------------------------------------------------
local function tickBotTeam(m, teamID, curFrame)
	local comID = findLivingCommander(teamID)
	if not comID then
		S.retreating[teamID] = false
		S.stoppedInFountain[teamID] = false
		return
	end

	local side = m.GetSideForTeam and m.GetSideForTeam(teamID)
	if side ~= 0 and side ~= 1 then
		return
	end

	local nav = getNavState(teamID)

	-- 1. Active Recall Guard: never interrupt our own Recall channel
	local recallEnd = tonumber((spGetTeamRulesParam and spGetTeamRulesParam(teamID, "moba_recall_end_frame")) or 0) or 0
	if recallEnd > curFrame then
		nav.lastCheckFrame = nil
		nav.unstickUntilFrame = 0
		return
	end

	local cx, _, cz = spGetUnitPosition(comID)
	if not cx or not cz then
		return
	end

	local hp, maxHp = spGetUnitHealth(comID)
	local hpFrac = (hp and maxHp and maxHp > 0) and (hp / maxHp) or 1.0
	local curEnergy, energyStorage = 0, 1000
	local curMetal = 0
	if spGetTeamResources then
		local eCur, eStor = spGetTeamResources(teamID, "energy")
		curEnergy = tonumber(eCur) or 0
		energyStorage = mathMax(1, tonumber(eStor) or 1000)
		local mCur = spGetTeamResources(teamID, "metal")
		curMetal = tonumber(mCur) or 0
	end
	local manaFrac = curEnergy / energyStorage

	local classId = (m.GetTeamClass and m.GetTeamClass(teamID))
		or tostring((spGetTeamRulesParam and spGetTeamRulesParam(teamID, "moba_class")) or "")
	local comLevel = tonumber((spGetTeamRulesParam and spGetTeamRulesParam(teamID, "moba_com_level")) or 1) or 1
	local role = S.teamRole[teamID] or "mid"
	local laneKey = S.teamLane[teamID] or "mid"
	local allyTeamID = m.allyTeamBySide and m.allyTeamBySide[side] or nil
	local canShop = m.GetAffordableBotItem and m.GetAffordableBotItem(teamID, curMetal)

	local ownFountain = S.fountainPos[side]
	local ownNexus = S.nexusPos[side] or ownFountain
	local enemyFountain = S.fountainPos[1 - side]
	local enemyNexus = S.nexusPos[1 - side]
	if not ownFountain then
		return
	end

	local distToFountain = dist2D(cx, cz, ownFountain.x, ownFountain.z)

	-- 2. Fountain Heal & Shopping Hold (stay briefly so zzz_moba_shop auto-buy triggers cleanly)
	if distToFountain <= CONST.FOUNTAIN_HEAL_RADIUS then
		nav.lastCheckFrame = nil
		nav.unstickUntilFrame = 0

		local wantsShopHold = false
		if canShop then
			if nav.fountainShopHoldUntil > curFrame then
				wantsShopHold = true
			elseif curFrame >= (nav.fountainShopCooldownUntil or 0) then
				nav.fountainShopHoldUntil = curFrame + CONST.FOUNTAIN_SHOP_HOLD_FRAMES
				nav.fountainShopCooldownUntil = curFrame + CONST.FOUNTAIN_SHOP_COOLDOWN_FRAMES
				wantsShopHold = true
			end
		else
			nav.fountainShopHoldUntil = 0
		end

		if hpFrac < CONST.FOUNTAIN_READY_HP or manaFrac < CONST.FOUNTAIN_READY_MANA or wantsShopHold then
			S.retreating[teamID] = false
			if distToFountain > CONST.FOUNTAIN_CENTER_RADIUS then
				S.stoppedInFountain[teamID] = false
				issueMoveTo(comID, ownFountain.x, ownFountain.z, false)
			elseif not S.stoppedInFountain[teamID] then
				S.stoppedInFountain[teamID] = true
				if CMD and CMD.STOP then
					issueOrder(comID, CMD.STOP, {}, 0)
				end
			end
			return
		end
	else
		nav.fountainShopHoldUntil = 0
		if distToFountain > 900 then
			nav.fountainShopCooldownUntil = 0
		end
	end
	S.stoppedInFountain[teamID] = false

	-- Determine lane progress & safe retreat anchor
	local nextWp, prevSafeWp = findLaneWaypointsProgress(side, laneKey, cx, cz)
	local retreatAnchor = prevSafeWp or ownNexus

	-- Scan enemy turrets & nearby units once per tick
	local nearbyTurrets, tankedMap, hasUntankedClose, closestUntanked, hasAnyUntankedWithinSuppress =
		scanNearbyEnemyTurrets(m, side, cx, cz, teamID, curFrame)
	local combat = scanCombatArea(m, teamID, allyTeamID, side, comID, cx, cz, nearbyTurrets, tankedMap)

	-- Class-aware retreat hysteresis latch (squishy ranged casters and marksmen retreat earlier)
	local retreatStartHp = isSquishyClass(classId) and CONST.SQUISHY_RETREAT_START_HP or CONST.RETREAT_START_HP
	local retreatClearHp = isSquishyClass(classId) and CONST.SQUISHY_RETREAT_CLEAR_HP or CONST.RETREAT_CLEAR_HP
	if hpFrac < retreatStartHp then
		S.retreating[teamID] = true
	elseif hpFrac >= retreatClearHp or distToFountain <= CONST.FOUNTAIN_HEAL_RADIUS then
		S.retreating[teamID] = false
	end

	-- 3a. Immediate Enemy Fountain & Untanked/Aggroed Turret Escape (runs BEFORE retreat recall!)
	if enemyFountain then
		local distToEnemyFountain = dist2D(cx, cz, enemyFountain.x, enemyFountain.z)
		if distToEnemyFountain <= CONST.ENEMY_FOUNTAIN_AVOID_RADIUS then
			local sx, sz = computeTurretStandoffPoint(enemyFountain.x, enemyFountain.z, ownNexus, ownNexus, cx, cz)
			issueMoveTo(comID, sx, sz, false)
			return
		end
	end

	if hasUntankedClose and closestUntanked then
		nav.lastCheckFrame = nil
		nav.unstickUntilFrame = 0
		local fallbackAnchor = (role == "jungle") and ownNexus or retreatAnchor
		local sx, sz = computeTurretStandoffPoint(closestUntanked.x, closestUntanked.z, fallbackAnchor, ownNexus, cx, cz)
		issueMoveTo(comID, sx, sz, false)
		return
	end

	-- 3b. Low-HP Retreat & Safe Recall (B)
	if S.retreating[teamID] and distToFountain > CONST.FOUNTAIN_HEAL_RADIUS then
		local enemyWithinSafe = combat.closestEnemyDist <= CONST.RECALL_SAFE_ENEMY_RADIUS
		local nearTurret = isPointNearAnyEnemyTurret(m, side, cx, cz, CONST.TURRET_DANGER_RADIUS)
		local nearNeutralId = findClosestLivingNeutral(allyTeamID, cx, cz, CONST.RECALL_SAFE_NEUTRAL_RADIUS)
		if (not enemyWithinSafe) and (not nearTurret) and (nearNeutralId == nil) and distToFountain > CONST.RECALL_MIN_FOUNTAIN_DIST then
			if tryCastRecall(m, teamID, comID, curFrame) then
				nav.lastCheckFrame = nil
				nav.unstickUntilFrame = 0
				return
			end
		end

		-- Move swiftly toward safe waypoint / own Nexus / Fountain (avoiding untanked turrets)
		local destX, destZ
		if distToFountain <= 1300 then
			destX, destZ = ownFountain.x, ownFountain.z
		elseif retreatAnchor
			and dist2D(cx, cz, retreatAnchor.x, retreatAnchor.z) > 160
			and not isPointNearAnyEnemyTurret(m, side, retreatAnchor.x, retreatAnchor.z, CONST.TURRET_DANGER_RADIUS)
		then
			destX, destZ = retreatAnchor.x, retreatAnchor.z
		else
			destX, destZ = ownNexus.x, ownNexus.z
		end
		issueMoveTo(comID, destX, destZ, false)

		-- Directional escapes must already face safety. Reprisal only heals on a hit.
		if combat.closestEnemyDist < CONST.CHASE_DEFENSIVE_W_RADIUS then
			local distance = (classId == "mage" and CONST.MAGE_BLINK_DIST) or (classId == "tempest" and CONST.TEMPEST_W_DIST)
			if classId == "marshal" then
				if combat.closestFighterDist <= CONST.MARSHAL_W_RADIUS then
					tryCastAbility(m, teamID, comID, "w", curFrame)
				end
			elseif not distance or isSafeBlink(m, side, comID, cx, cz, destX, destZ, enemyFountain, distance) then
				tryCastAbility(m, teamID, comID, "w", curFrame)
			end
		end
		return
	end

	-- 4b. Smart Shopping Recall (B): safely recall out of combat when holding enough Gold to buy items
	if canShop
		and distToFountain > CONST.SHOP_RECALL_MIN_FOUNTAIN_DIST
		and hpFrac >= CONST.SHOP_RECALL_MIN_HP_FRAC
		and combat.closestEnemyDist > CONST.SHOP_RECALL_SAFE_ENEMY_DIST
	then
		local distToEnemyNexus = enemyNexus and dist2D(cx, cz, enemyNexus.x, enemyNexus.z) or 99999
		if distToEnemyNexus > CONST.SHOP_RECALL_MIN_ENEMY_NEXUS_DIST
			and not findClosestLivingNeutral(allyTeamID, cx, cz, CONST.SHOP_RECALL_SAFE_NEUTRAL_DIST)
			and tryCastRecall(m, teamID, comID, curFrame) then
			nav.lastCheckFrame = nil
			nav.unstickUntilFrame = 0
			return
		end
	end

	-- 4c. Bulletproof Stuck Detection & Unstick Recovery (all bots — laners and junglers)
	if updateStuckAndUnstick(teamID, allyTeamID, side, comID, cx, cz, distToFountain, curFrame, combat, ownNexus, nearbyTurrets) then
		return
	end

	-- 5. Active R (D-Gun Ultimate) Execution Check (Level >= 4)
	if tryCastDgunUltimate(teamID, comID, comLevel, curEnergy, curFrame, combat) then
		return
	end

	-- 6. Support Healing/Shielding Priority (self or allied Commander within 440 elmos < 78% HP)
	if classId == "support" then
		if combat.hurtAllyCom then
			if combat.hurtAllyCom.dist <= CONST.SUPPORT_CAST_RADIUS then
				tryCastAbility(m, teamID, comID, "q", curFrame)
				if combat.hurtAllyCom.hpFrac < 0.65 or combat.closestEnemyCom ~= nil then
					tryCastAbility(m, teamID, comID, "w", curFrame)
				end
			else
				-- Close the gap to heal/shield an injured allied Commander within 600 elmos
				if not isPointInsideUntankedTurret(combat.hurtAllyCom.x, combat.hurtAllyCom.z, nearbyTurrets, CONST.TURRET_DANGER_RADIUS) then
					issueMoveTo(comID, combat.hurtAllyCom.x, combat.hurtAllyCom.z, false)
					return
				end
			end
		elseif hpFrac < CONST.SUPPORT_ALLY_HP_THRESHOLD and distToFountain > CONST.FOUNTAIN_HEAL_RADIUS then
			tryCastAbility(m, teamID, comID, "q", curFrame)
		end
	end

	-- 7. Jungle Role (after firstJungleSeconds): contest Drake, clear own camps in open corridor order, skirmish, or gank
	if role == "jungle" and curFrame >= S.firstJungleFrame then
		-- If an enemy Champion is right here, fight them!
		if combat.closestEnemyCom and combat.bestTarget then
			tryCastCombatAbilities(m, teamID, side, comID, classId, hpFrac, cx, cz, enemyFountain, curFrame, combat)
			if isSquishyClass(classId) and combat.closestEnemyCom.dist < CONST.KITE_TRIGGER_DIST then
				local dx = cx - combat.closestEnemyCom.x
				local dz = cz - combat.closestEnemyCom.z
				local len = mathSqrt(dx * dx + dz * dz)
				if len < 1.0 then
					dx, dz, len = ownNexus.x - cx, ownNexus.z - cz, mathMax(1.0, dist2D(cx, cz, ownNexus.x, ownNexus.z))
				end
				issueMoveTo(comID, cx + (dx / len) * CONST.KITE_STEP_DIST, cz + (dz / len) * CONST.KITE_STEP_DIST, false)
			else
				issueAttackUnit(comID, combat.bestTarget)
			end
			return
		end

		-- Jungle survival guard: abort camp/Drake early before monsters execute squishy or hurt junglers
		local jungleAbortHp = isSquishyClass(classId) and CONST.SQUISHY_JUNGLE_ABORT_HP_FRAC or CONST.JUNGLE_ABORT_HP_FRAC
		local jungleMinStartHp = isSquishyClass(classId) and CONST.SQUISHY_JUNGLE_MIN_START_HP_FRAC or CONST.JUNGLE_MIN_START_HP_FRAC
		if S.drakePos and dist2D(cx, cz, S.drakePos.x, S.drakePos.z) <= 550 and hpFrac < CONST.DRAKE_ABORT_HP_FRAC then
			S.retreating[teamID] = true
			S.targetCampId[teamID] = nil
			issueMoveTo(comID, ownNexus.x, ownNexus.z, false)
			return
		end
		if hpFrac < jungleAbortHp then
			S.retreating[teamID] = true
			S.targetCampId[teamID] = nil
			issueMoveTo(comID, ownNexus.x, ownNexus.z, false)
			return
		end

		-- Contest Elemental Drake at Lv >= 5 with nearby allies or Lv >= 6 (Lv >= 8 squishy) solo when healthy
		if shouldContestDrake(m, side, teamID, nav, classId, comLevel, hpFrac, cx, cz, curFrame) then
			-- Drake Pit opens NW into Bot River; if approaching from behind the SW/W cliff wall
			-- (common for Blue Jungler coming from Red Buff/Bot), route via the open river mouth first.
			local mouthX = 0.605 * S.mapSizeX
			local mouthZ = 0.615 * S.mapSizeZ
			local behindDrakeWall = (cx < (S.drakePos.x - 120) and cz > (S.drakePos.z - 220))
				or (cz > (S.drakePos.z + 120))
			if behindDrakeWall and dist2D(cx, cz, S.drakePos.x, S.drakePos.z) > 260 and dist2D(cx, cz, mouthX, mouthZ) > 220 then
				issueMoveTo(comID, mouthX, mouthZ, false)
				return
			end
			local drakeStatus = engageJungleTarget(
				m, teamID, allyTeamID, side, comID, nav, S.drakePos, true,
				classId, hpFrac, manaFrac, cx, cz, distToFountain, curMetal, curFrame, combat, ownNexus, nearbyTurrets
			)
			if drakeStatus == "acted" or drakeStatus == "blacklisted" then
				return
			end
		end

		-- Don't start a fresh jungle camp while below safe clear HP; recall to Fountain cleanly instead
		if hpFrac < jungleMinStartHp then
			local nearNeutralId = findClosestLivingNeutral(allyTeamID, cx, cz, CONST.RECALL_SAFE_NEUTRAL_RADIUS)
			if nearNeutralId == nil then
				if combat.closestEnemyDist > CONST.RECALL_SAFE_ENEMY_RADIUS and distToFountain > CONST.RECALL_MIN_FOUNTAIN_DIST then
					if tryCastRecall(m, teamID, comID, curFrame) then
						nav.lastCheckFrame = nil
						nav.unstickUntilFrame = 0
						return
					end
				end
				S.retreating[teamID] = true
				issueMoveTo(comID, ownFountain.x, ownFountain.z, false)
				return
			end
		end

		local camp = findNextJungleCamp(side, teamID, nav, cx, cz, curFrame)
		if camp then
			local campStatus = engageJungleTarget(
				m, teamID, allyTeamID, side, comID, nav, camp, false,
				classId, hpFrac, manaFrac, cx, cz, distToFountain, curMetal, curFrame, combat, ownNexus, nearbyTurrets
			)
			if campStatus == "acted" or campStatus == "blacklisted" then
				return
			end
			-- Camp was empty: immediately pick next non-blacklisted camp if available
			local nextCamp = findNextJungleCamp(side, teamID, nav, cx, cz, curFrame)
			if nextCamp then
				issueMoveTo(comID, nextCamp.x, nextCamp.z, false)
				return
			end
		end

		-- All reachable camps are dead/blacklisted: look for a nearby gank before falling through to lane push
		local gankPos = findRoamGankTarget(m, side, allyTeamID, cx, cz)
		if gankPos then
			tryPlaceForwardWard(m, teamID, curFrame, cx, cz, gankPos, distToFountain, curMetal)
			issueMoveTo(comID, gankPos.x, gankPos.z, false)
			return
		end
	end

	-- 8. Periodic Forward Vision Ward (E) when outside base and safe
	tryPlaceForwardWard(m, teamID, curFrame, cx, cz, nextWp or enemyNexus, distToFountain, curMetal)

	-- 9. Lane Combat & Class-Aware Engagement
	if combat.bestTarget then
		tryCastCombatAbilities(m, teamID, side, comID, classId, hpFrac, cx, cz, enemyFountain, curFrame, combat)

		-- Squishy ranged classes kite backward 140 elmos if an enemy Commander gets closer than 180 elmos
		if isSquishyClass(classId) and combat.closestEnemyCom and combat.closestEnemyCom.dist < CONST.KITE_TRIGGER_DIST then
			local awayX = cx - combat.closestEnemyCom.x
			local awayZ = cz - combat.closestEnemyCom.z
			local awayLen = mathSqrt(awayX * awayX + awayZ * awayZ)
			if awayLen < 1.0 then
				awayX, awayZ, awayLen = ownNexus.x - cx, ownNexus.z - cz, mathMax(1.0, dist2D(cx, cz, ownNexus.x, ownNexus.z))
			end
			local baseX = ownNexus.x - cx
			local baseZ = ownNexus.z - cz
			local baseLen = mathMax(1.0, mathSqrt(baseX * baseX + baseZ * baseZ))
			-- Blend 70% directly away from threat + 30% toward own base so kiting stays safe
			local kx = (awayX / awayLen) * 0.70 + (baseX / baseLen) * 0.30
			local kz = (awayZ / awayLen) * 0.70 + (baseZ / baseLen) * 0.30
			local kLen = mathMax(0.001, mathSqrt(kx * kx + kz * kz))
			local destX = cx + (kx / kLen) * CONST.KITE_STEP_DIST
			local destZ = cz + (kz / kLen) * CONST.KITE_STEP_DIST
			if not isPointInsideUntankedTurret(destX, destZ, nearbyTurrets, CONST.TURRET_DANGER_RADIUS) then
				issueMoveTo(comID, destX, destZ, false)
				return
			end
		end

		issueAttackUnit(comID, combat.bestTarget)
		return
	end

	-- 10. Advance Along Assigned Lane Waypoints (holding safely outside untanked enemy turrets)
	local marchTarget = nextWp or enemyNexus
	if not marchTarget then
		return
	end

	-- A turret in scan range may guard another lane. Hold only if the
	-- segment to our next waypoint would enter the turret's danger zone.
	local dx, dz = marchTarget.x - cx, marchTarget.z - cz
	local lengthSq = mathMax(1, dx * dx + dz * dz)
	for i = 1, #nearbyTurrets do
		local t = nearbyTurrets[i]
		local progress = mathMax(0, mathMin(1, ((t.x - cx) * dx + (t.z - cz) * dz) / lengthSq))
		if not t.tanked and dist2D(cx + dx * progress, cz + dz * progress, t.x, t.z) <= CONST.TURRET_DANGER_RADIUS then
			local sx, sz = computeTurretStandoffPoint(t.x, t.z, retreatAnchor, ownNexus, cx, cz)
			if dist2D(cx, cz, sx, sz) > 65 then
				issueMoveTo(comID, sx, sz, false)
			else
				-- Waiting for the wave is deliberate. Don't send the bot to
				-- a different lane after four seconds without movement.
				nav.lastCheckFrame = nil
			end
			return
		end
	end

	-- Support stays near a nearby allied bot-lane carry rather than solo-overextending ahead of them
	if role == "support" and combat.nearestAllyCom and combat.nearestAllyDist > 260 and combat.nearestAllyDist < 720 then
		local allyDistToEnemy = enemyNexus and dist2D(combat.nearestAllyCom.x, combat.nearestAllyCom.z, enemyNexus.x, enemyNexus.z) or 0
		local myDistToEnemy = enemyNexus and dist2D(cx, cz, enemyNexus.x, enemyNexus.z) or 0
		if myDistToEnemy + 160 < allyDistToEnemy then
			issueMoveTo(comID, combat.nearestAllyCom.x, combat.nearestAllyCom.z, false)
			return
		end
	end

	local useFight = not hasAnyUntankedWithinSuppress
	issueMoveTo(comID, marchTarget.x, marchTarget.z, useFight)
end

--------------------------------------------------------------------------------
-- Gadget Callins
--------------------------------------------------------------------------------
function gadget:Initialize()
	if not isMobaModeEnabled() then
		gadgetHandler:RemoveGadget(self)
		return
	end

	S.gaiaTeamID = (spGetGaiaTeamID and spGetGaiaTeamID()) or -1
	local modOpts = (spGetModOptions and spGetModOptions()) or {}
	S.suppressExternalAiCmds = shouldSuppressExternalAiCommands()

	local optUnlock = tonumber(modOpts.moba_dgun_unlock_level)
	if optUnlock then
		S.dgunUnlockLevel = mathMax(1, mathMin(10, mathFloor(optUnlock + 0.5)))
	end

	parseExplicitTeamLanes(modOpts)

	if S.suppressExternalAiCmds then
		if gadgetHandler and gadgetHandler.RegisterAllowCommand and CMD then
			local regCmds = {
				CMD.MOVE,
				CMD.FIGHT,
				CMD.ATTACK,
				CMD.PATROL,
				CMD.GUARD,
				CMD.STOP,
				CMD.RECLAIM,
				CMD.REPAIR,
				CMD.WAIT,
				CMD.RAW_MOVE,
			}
			for i = 1, #regCmds do
				if regCmds[i] ~= nil then
					gadgetHandler:RegisterAllowCommand(regCmds[i])
				end
			end
		end
	elseif gadgetHandler and gadgetHandler.RemoveCallIn then
		gadgetHandler:RemoveCallIn("AllowCommand")
	end

	S.active = true
	refreshMobaRefs()
	spEcho(
		"[MOBA Bot AI] Initialized (suppressExternalAiCmds="
			.. tostring(S.suppressExternalAiCmds)
			.. ", dgunUnlockLevel="
			.. tostring(S.dgunUnlockLevel)
			.. ")"
	)
end

function gadget:GameStart()
	if not S.active then
		return
	end
	refreshMobaRefs()
end

function gadget:UnitCreated(unitID, unitDefID, unitTeam)
	if not S.active then
		return
	end
	local m = refreshMobaRefs()
	if not m or not isVisibleTeam(unitTeam) then
		return
	end
	local ud = unitDefID and UnitDefs and UnitDefs[unitDefID]
	if isCommanderUnitDef(ud) and not isEvolvingUnit(unitID) then
		S.commanderByTeam[unitTeam] = unitID
		if isAiTeam(unitTeam) then
			S.stoppedInFountain[unitTeam] = false
			resetNavTracking(unitTeam, false)
		end
	end
end

function gadget:UnitDamaged(unitID, unitDefID, unitTeam, damage, paralyzer, weaponDefID, projectileID, attackerID, attackerDefID, attackerTeam)
	if not S.active or not attackerID or not damage or damage <= 0 then
		return
	end
	local m = S.moba
	if not m or m.gameOver or not m.turretMeta or not m.turretMeta[attackerID] then
		return
	end
	if isVisibleAiTeam(unitTeam) and isCommanderUnit(unitID, unitDefID) then
		local curFrame = (spGetGameFrame and spGetGameFrame()) or 0
		S.turretAggroUntil[unitTeam] = curFrame + CONST.TURRET_AGGRO_BACKOFF_FRAMES
		S.turretAggroUnit[unitTeam] = attackerID
	end
end

function gadget:UnitDestroyed(unitID, unitDefID, unitTeam)
	if not S.active then
		return
	end
	if unitTeam ~= nil and S.commanderByTeam[unitTeam] == unitID then
		S.commanderByTeam[unitTeam] = nil
		S.retreating[unitTeam] = false
		S.stoppedInFountain[unitTeam] = false
		S.turretAggroUntil[unitTeam] = nil
		S.turretAggroUnit[unitTeam] = nil
		resetNavTracking(unitTeam, false)
	end
end

if isMobaModeEnabled() and shouldSuppressExternalAiCommands() then
	function gadget:AllowCommand(unitID, unitDefID, unitTeam, cmdID, cmdParams, cmdOptions, cmdTag, synced)
		if not S.active or not S.suppressExternalAiCmds or S.issuingOrder then
			return true
		end
		if synced then
			return true
		end
		local m = refreshMobaRefs()
		if not m or m.gameOver then
			return true
		end
		if isVisibleAiTeam(unitTeam) and isCommanderUnit(unitID, unitDefID) then
			return false
		end
		return true
	end
end

function gadget:GameFrame(frame)
	if not S.active or frame < CONST.START_FRAME then
		return
	end
	local m = refreshMobaRefs()
	if not m or m.gameOver then
		return
	end
	if not spGetTeamList then
		return
	end

	local bucket = frame % CONST.TICK_MOD
	local teams = spGetTeamList() or {}
	tableSort(teams)
	for i = 1, #teams do
		local tid = teams[i]
		if (tid % CONST.TICK_MOD) == bucket and isVisibleAiTeam(tid) then
			tickBotTeam(m, tid, frame)
		end
	end
end

function gadget:Shutdown()
	S.active = false
	S.moba = nil
end
