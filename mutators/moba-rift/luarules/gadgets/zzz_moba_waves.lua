function gadget:GetInfo()
	return {
		name = "MOBA Lane Waves & Aggro",
		desc = "Spawns staggered lane minion waves with cannon/super scaling, waypoint AI, Baron/Super auras, League-style turret/minion aggro, and Herald Ram spawning.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = 10,
		enabled = true,
	}
end

if not gadgetHandler:IsSyncedCode() then
	return
end

--------------------------------------------------------------------------------
-- Localized Spring & Lua APIs
--------------------------------------------------------------------------------
local spGetGameFrame = Spring.GetGameFrame
local spGetGameRulesParam = Spring.GetGameRulesParam
local spSetGameRulesParam = Spring.SetGameRulesParam
local spGetModOptions = Spring.GetModOptions
local spCreateUnit = Spring.CreateUnit
local spValidUnitID = Spring.ValidUnitID
local spGetUnitIsDead = Spring.GetUnitIsDead
local spGetUnitPosition = Spring.GetUnitPosition
local spGetUnitTeam = Spring.GetUnitTeam
local spGetUnitDefID = Spring.GetUnitDefID
local spGetUnitHealth = Spring.GetUnitHealth
local spSetUnitMaxHealth = Spring.SetUnitMaxHealth
local spSetUnitHealth = Spring.SetUnitHealth
local spGetUnitsInCylinder = Spring.GetUnitsInCylinder
local spGetGroundHeight = Spring.GetGroundHeight
local spGiveOrderToUnit = Spring.GiveOrderToUnit
local spSetUnitTarget = Spring.SetUnitTarget
local spGetUnitCommandCount = Spring.GetUnitCommandCount
local spGetCommandQueue = (not spGetUnitCommandCount) and Spring.GetCommandQueue or nil
local spEcho = Spring.Echo

local CMD_MOVE = CMD.MOVE
local CMD_FIGHT = CMD.FIGHT
local CMD_ATTACK = CMD.ATTACK
local CMD_MOVE_STATE = CMD.MOVE_STATE

local mathFloor = math.floor
local mathMax = math.max
local mathMin = math.min
local stringFind = string.find
local tableSort = table.sort

--------------------------------------------------------------------------------
-- Constants
--------------------------------------------------------------------------------
local SIM_FPS = 30
local PUBLIC_ACCESS = { public = true }
local LANES = { "top", "mid", "bot" }

local STAGGER_FRAMES = 10 -- 0.33s single-file spawn spacing per lane
local AI_BUCKET_COUNT = 15 -- 0.5s staggered lane AI cadence
local AURA_INTERVAL = 30 -- 1.0s Super Minion aura cadence

local WAYPOINT_ADVANCE_RADIUS = 240
local LANE_LEASH_DISTANCE = 580
local TURRET_HELP_RADIUS = 580
local MINION_HELP_RADIUS = 420
local CALL_FOR_HELP_FRAMES = 90 -- 3s

local SUPER_AURA_RADIUS = 380
local BARON_MINION_RADIUS = 650

local WAVE_SCALE_INTERVAL_FRAMES = 180 * SIM_FPS -- every 3 minutes
local WAVE_SCALE_MAX_TIERS = 20
local WAVE_SCALE_HP_PER_TIER = 0.11
local WAVE_SCALE_DMG_PER_TIER = 0.09

local SRC_WAVE_SCALE = "moba_wave_scale"
local SRC_SUPER_AURA = "moba_super_aura"
local SRC_BARON_MINION = "moba_baron_minion"

local MINION_DEFS = {
	melee = "zzz_moba_minion_melee",
	caster = "zzz_moba_minion_caster",
	cannon = "zzz_moba_minion_cannon",
	super = "zzz_moba_minion_super",
	herald_ram = "zzz_moba_herald_ram",
}

local ROLE_BY_DEFNAME = {}
for role, defName in pairs(MINION_DEFS) do
	ROLE_BY_DEFNAME[defName] = role
end

local PRIORITY_TURRET_LOCK = 1
local PRIORITY_SIEGE = 10
local PRIORITY_MELEE = 20
local PRIORITY_CASTER = 30
local PRIORITY_OTHER = 40
local PRIORITY_COMMANDER = 100

local SHIFT_OPT = { "shift" }
local MAP_PAD = 64

--------------------------------------------------------------------------------
-- State
--------------------------------------------------------------------------------
local moba = nil
local layout = nil
local mapSizeX = 8192
local mapSizeZ = 8192

local defIDByName = {}
local nameByDefID = {}
local roleByDefID = {}
local structureDefIDs = {}
local turretDefIDs = {}

local waveIntervalFrames = 30 * SIM_FPS
local nextWaveFrame = 45 * SIM_FPS
local waveNumber = 0
local initializedWaves = false

-- Queue of pending spawns: array of { frame, side, lane, role, hpMult, dmgMult }
local spawnQueue = {}

-- Tracked lane minions & Herald rams:
-- minions[unitID] = { side, lane, role, wpIdx, aggroTarget, aggroUntil, leashing, hadAggro }
local minions = {}

-- Active modifier caches so we only invoke UnitAttributes on transitions
local superAuraUnits = {} -- [unitID] = true
local baronMinionUnits = {} -- [unitID] = true

-- Active turret call-for-help target locks
local turretLock = {} -- [turretID] = attackerID
local turretLockUntil = {} -- [turretID] = frame

--------------------------------------------------------------------------------
-- Helpers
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

local function numGameParam(key, defaultVal)
	local v = spGetGameRulesParam(key)
	if v == nil then
		return defaultVal or 0
	end
	return tonumber(v) or (defaultVal or 0)
end

local function clampToMap(x, z)
	if x < MAP_PAD then
		x = MAP_PAD
	elseif x > mapSizeX - MAP_PAD then
		x = mapSizeX - MAP_PAD
	end
	if z < MAP_PAD then
		z = MAP_PAD
	elseif z > mapSizeZ - MAP_PAD then
		z = mapSizeZ - MAP_PAD
	end
	return x, z
end

local function mapFracToWorld(fx, fz)
	if moba and moba.MapFracToWorld then
		local wx, _, wz = moba.MapFracToWorld(fx, fz)
		if wx and wz then
			return wx, wz
		end
	end
	return fx * mapSizeX, fz * mapSizeZ
end

local function distSq2D(x1, z1, x2, z2)
	local dx = x2 - x1
	local dz = z2 - z1
	return dx * dx + dz * dz
end

local function distToSegmentSq2D(px, pz, ax, az, bx, bz)
	local abx = bx - ax
	local abz = bz - az
	local lenSq = abx * abx + abz * abz
	if lenSq <= 0.0001 then
		return distSq2D(px, pz, ax, az)
	end
	local t = ((px - ax) * abx + (pz - az) * abz) / lenSq
	if t < 0 then
		t = 0
	elseif t > 1 then
		t = 1
	end
	local cx = ax + t * abx
	local cz = az + t * abz
	return distSq2D(px, pz, cx, cz)
end

local function facingFromDir(dx, dz)
	-- Spring facing: 0=South(+z), 1=East(+x), 2=North(-z), 3=West(-x)
	local absX = dx >= 0 and dx or -dx
	local absZ = dz >= 0 and dz or -dz
	if absX >= absZ then
		return (dx >= 0) and 1 or 3
	end
	return (dz >= 0) and 0 or 2
end

local function getWaypoints(side, lane)
	if not layout or not layout.sides then
		return nil
	end
	local sData = layout.sides[side]
	if not sData or not sData.lanes then
		return nil
	end
	local lData = sData.lanes[lane]
	return lData and lData.waypoints or nil
end

local function getSpawnPad(side, lane)
	if not layout or not layout.sides then
		return nil
	end
	local sData = layout.sides[side]
	if not sData or not sData.lanes then
		return nil
	end
	local lData = sData.lanes[lane]
	return lData and lData.spawnPad or nil
end

local function isInhibDown(side, lane, curFrame)
	if moba and moba.structures and moba.structures[side] and moba.structures[side].lanes then
		local lStruct = moba.structures[side].lanes[lane]
		if lStruct and lStruct.inhibDown ~= nil then
			return lStruct.inhibDown == true
		end
	end
	return numGameParam("moba_inhib_" .. tostring(side) .. "_" .. lane, 0) > curFrame
end

local function isUnitAlive(unitID)
	if not unitID or not spValidUnitID(unitID) then
		return false
	end
	return not spGetUnitIsDead(unitID)
end

local function getSideForTeam(teamID)
	if not teamID or teamID < 0 then
		return nil
	end
	if moba and moba.GetSideForTeam then
		local s = moba.GetSideForTeam(teamID)
		if s == 0 or s == 1 then
			return s
		end
	end
	if moba and moba.laneTeamBySide then
		if teamID == moba.laneTeamBySide[0] then
			return 0
		elseif teamID == moba.laneTeamBySide[1] then
			return 1
		end
	end
	if moba and moba.sideByAllyTeam then
		local _, _, _, _, _, allyTeamID = Spring.GetTeamInfo(teamID, false)
		if allyTeamID ~= nil then
			local s = moba.sideByAllyTeam[allyTeamID]
			if s == 0 or s == 1 then
				return s
			end
		end
	end
	return nil
end

local function isCommander(unitID)
	if not isUnitAlive(unitID) then
		return false
	end
	if moba and moba.IsCommander then
		return moba.IsCommander(unitID) == true
	end
	local udID = spGetUnitDefID(unitID)
	local ud = udID and UnitDefs[udID]
	return ud and ud.customParams and ud.customParams.iscommander ~= nil or false
end

local function isLaneMinion(unitID)
	if minions[unitID] then
		return true
	end
	if moba and moba.IsLaneMinion then
		return moba.IsLaneMinion(unitID) == true
	end
	return false
end

local function getMinionRole(unitID, unitDefID)
	local m = minions[unitID]
	if m and m.role then
		return m.role
	end
	if not unitDefID then
		unitDefID = spGetUnitDefID(unitID)
	end
	return unitDefID and roleByDefID[unitDefID] or nil
end

local function isMobaTurret(unitID, unitDefID)
	if moba and moba.turretMeta and moba.turretMeta[unitID] then
		return true
	end
	if not unitDefID then
		unitDefID = spGetUnitDefID(unitID)
	end
	return unitDefID and turretDefIDs[unitDefID] == true or false
end

local function isMobaStructure(unitID, unitDefID)
	if moba then
		if (moba.turretMeta and moba.turretMeta[unitID])
			or (moba.inhibMeta and moba.inhibMeta[unitID])
			or (moba.nexusMeta and moba.nexusMeta[unitID])
			or (moba.fountainMeta and moba.fountainMeta[unitID])
		then
			return true
		end
	end
	if not unitDefID then
		unitDefID = spGetUnitDefID(unitID)
	end
	return unitDefID and structureDefIDs[unitDefID] == true or false
end

--------------------------------------------------------------------------------
-- UnitAttributes Helpers
--------------------------------------------------------------------------------
local function setUnitAttr(unitID, attr, mult, source)
	if GG.UnitAttributes and GG.UnitAttributes.SetUnitModifier then
		GG.UnitAttributes.SetUnitModifier(unitID, attr, mult, source)
		return true
	end
	return false
end

local function setWeaponAttr(unitID, attr, mult, source)
	if GG.UnitAttributes and GG.UnitAttributes.SetUnitWeaponModifier and GG.UnitAttributes.WEAPON_ALL ~= nil then
		GG.UnitAttributes.SetUnitWeaponModifier(unitID, GG.UnitAttributes.WEAPON_ALL, attr, mult, source)
		return true
	end
	return false
end

local function setSuperAura(unitID, enabled)
	if enabled then
		if superAuraUnits[unitID] then
			return
		end
		local okW = setWeaponAttr(unitID, "damage", 1.20, SRC_SUPER_AURA)
		local okS = setUnitAttr(unitID, "speed", 1.15, SRC_SUPER_AURA)
		if okW or okS then
			superAuraUnits[unitID] = true
		end
	else
		if not superAuraUnits[unitID] then
			return
		end
		setWeaponAttr(unitID, "damage", nil, SRC_SUPER_AURA)
		setUnitAttr(unitID, "speed", nil, SRC_SUPER_AURA)
		superAuraUnits[unitID] = nil
	end
end

local function setBaronMinionBuff(unitID, enabled)
	if enabled then
		if baronMinionUnits[unitID] then
			return
		end
		local okW = setWeaponAttr(unitID, "maxWeaponRange", 1.35, SRC_BARON_MINION)
		setWeaponAttr(unitID, "damage", 1.30, SRC_BARON_MINION)
		local okH = setUnitAttr(unitID, "maxHealth", 1.25, SRC_BARON_MINION)
		if okW or okH then
			baronMinionUnits[unitID] = true
		end
	else
		if not baronMinionUnits[unitID] then
			return
		end
		setWeaponAttr(unitID, "maxWeaponRange", nil, SRC_BARON_MINION)
		setWeaponAttr(unitID, "damage", nil, SRC_BARON_MINION)
		setUnitAttr(unitID, "maxHealth", nil, SRC_BARON_MINION)
		baronMinionUnits[unitID] = nil
	end
end

local function applyWaveScaling(unitID, hpMult, dmgMult)
	if hpMult <= 1.001 and dmgMult <= 1.001 then
		return
	end
	local usedAttrs = false
	if hpMult > 1.001 and setUnitAttr(unitID, "maxHealth", hpMult, SRC_WAVE_SCALE) then
		usedAttrs = true
	end
	if dmgMult > 1.001 and setWeaponAttr(unitID, "damage", dmgMult, SRC_WAVE_SCALE) then
		usedAttrs = true
	end
	if not usedAttrs and hpMult > 1.001 and spSetUnitMaxHealth and spGetUnitHealth then
		local hp, maxHp = spGetUnitHealth(unitID)
		if maxHp and maxHp > 0 then
			local newMax = maxHp * hpMult
			spSetUnitMaxHealth(unitID, newMax)
			if spSetUnitHealth and hp then
				spSetUnitHealth(unitID, newMax)
			end
		end
	end
end

--------------------------------------------------------------------------------
-- Wave Spawning
--------------------------------------------------------------------------------
local function getLaneTeam(side)
	if moba and moba.laneTeamBySide then
		return moba.laneTeamBySide[side]
	end
	return nil
end

local function spawnLaneMinion(side, lane, role, hpMult, dmgMult)
	local defName = MINION_DEFS[role]
	local defID = defName and defIDByName[defName]
	local teamID = getLaneTeam(side)
	if not defID or not teamID then
		return nil
	end

	local pad = getSpawnPad(side, lane)
	local wps = getWaypoints(side, lane)
	if not pad or not wps or #wps == 0 then
		return nil
	end

	local sx, sz = mapFracToWorld(pad.x, pad.z)
	sx, sz = clampToMap(sx, sz)
	local sy = spGetGroundHeight(sx, sz) or 0

	local startWpIdx = (#wps >= 2) and 2 or 1
	local wx, wz = mapFracToWorld(wps[startWpIdx].x, wps[startWpIdx].z)
	local wy = spGetGroundHeight(wx, wz) or sy
	local facing = facingFromDir(wx - sx, wz - sz)

	local unitID = spCreateUnit(defID, sx, sy, sz, facing, teamID)
	if not unitID then
		return nil
	end

	if hpMult and dmgMult then
		applyWaveScaling(unitID, hpMult, dmgMult)
	end

	spGiveOrderToUnit(unitID, CMD_MOVE_STATE, { 1 }, 0)
	spGiveOrderToUnit(unitID, CMD_FIGHT, { wx, wy, wz }, 0)

	minions[unitID] = {
		side = side,
		lane = lane,
		role = role,
		wpIdx = startWpIdx,
		aggroTarget = nil,
		aggroUntil = 0,
		leashing = false,
		hadAggro = false,
	}

	return unitID
end

local function shouldSpawnCannon(curFrame, curWave)
	local matchSec = curFrame / SIM_FPS
	if matchSec >= 1500 then -- 25:00+
		return true
	elseif matchSec >= 900 then -- 15:00+
		return (curWave % 2) == 0
	end
	return (curWave % 3) == 0
end

local function scheduleWave(curFrame)
	waveNumber = waveNumber + 1
	nextWaveFrame = curFrame + waveIntervalFrames

	spSetGameRulesParam("moba_wave_number", waveNumber, PUBLIC_ACCESS)
	spSetGameRulesParam("moba_next_wave_frame", nextWaveFrame, PUBLIC_ACCESS)

	local tier = mathFloor(curFrame / WAVE_SCALE_INTERVAL_FRAMES)
	if tier > WAVE_SCALE_MAX_TIERS then
		tier = WAVE_SCALE_MAX_TIERS
	end
	-- After champions reach full builds, keep late pushes competitive.
	-- Starting after 30 minutes each new tier counts twice, capped at 60 minutes.
	local strength = tier + mathMax(0, tier - 10)
	local hpMult = 1.0 + strength * WAVE_SCALE_HP_PER_TIER
	local dmgMult = 1.0 + strength * WAVE_SCALE_DMG_PER_TIER
	local cannonWave = shouldSpawnCannon(curFrame, waveNumber)

	for side = 0, 1 do
		local enemySide = 1 - side
		local allInhibsDown = isInhibDown(enemySide, "top", curFrame)
			and isInhibDown(enemySide, "mid", curFrame)
			and isInhibDown(enemySide, "bot", curFrame)

		for l = 1, #LANES do
			local lane = LANES[l]
			local slot = 0

			-- 3x melee leading
			for _ = 1, 3 do
				spawnQueue[#spawnQueue + 1] = {
					frame = curFrame + slot * STAGGER_FRAMES,
					side = side,
					lane = lane,
					role = "melee",
					hpMult = hpMult,
					dmgMult = dmgMult,
				}
				slot = slot + 1
			end

			-- Super minions override cannon when enemy lane inhibitor is down
			if isInhibDown(enemySide, lane, curFrame) then
				local superCount = allInhibsDown and 2 or 1
				for _ = 1, superCount do
					spawnQueue[#spawnQueue + 1] = {
						frame = curFrame + slot * STAGGER_FRAMES,
						side = side,
						lane = lane,
						role = "super",
						hpMult = hpMult,
						dmgMult = dmgMult,
					}
					slot = slot + 1
				end
			elseif cannonWave then
				spawnQueue[#spawnQueue + 1] = {
					frame = curFrame + slot * STAGGER_FRAMES,
					side = side,
					lane = lane,
					role = "cannon",
					hpMult = hpMult,
					dmgMult = dmgMult,
				}
				slot = slot + 1
			end

			-- 3x caster trailing
			for _ = 1, 3 do
				spawnQueue[#spawnQueue + 1] = {
					frame = curFrame + slot * STAGGER_FRAMES,
					side = side,
					lane = lane,
					role = "caster",
					hpMult = hpMult,
					dmgMult = dmgMult,
				}
				slot = slot + 1
			end
		end
	end
end

local function processSpawnQueue(curFrame)
	local i = 1
	while i <= #spawnQueue do
		local entry = spawnQueue[i]
		if entry.frame <= curFrame then
			spawnLaneMinion(entry.side, entry.lane, entry.role, entry.hpMult, entry.dmgMult)
			spawnQueue[i] = spawnQueue[#spawnQueue]
			spawnQueue[#spawnQueue] = nil
		else
			i = i + 1
		end
	end
end

--------------------------------------------------------------------------------
-- Public API: Herald Siege Ram Spawner
--------------------------------------------------------------------------------
local function spawnHeraldRam(side, x, z)
	if side ~= 0 and side ~= 1 then
		return nil
	end
	local defID = defIDByName[MINION_DEFS.herald_ram]
	local teamID = getLaneTeam(side)
	if not defID or not teamID then
		return nil
	end

	if not x or not z then
		local midPad = getSpawnPad(side, "mid")
		if midPad then
			x, z = mapFracToWorld(midPad.x, midPad.z)
		else
			x, z = mapSizeX * 0.5, mapSizeZ * 0.5
		end
	end
	x, z = clampToMap(x, z)

	local bestLane = "mid"
	local bestWpIdx = 2
	local bestDistSq = math.huge

	for l = 1, #LANES do
		local lane = LANES[l]
		local wps = getWaypoints(side, lane)
		if wps and #wps > 0 then
			for i = 1, #wps do
				local wx, wz = mapFracToWorld(wps[i].x, wps[i].z)
				local dSq = distSq2D(x, z, wx, wz)
				if dSq < bestDistSq then
					bestDistSq = dSq
					bestLane = lane
					bestWpIdx = mathMin(#wps, i + 1)
				end
			end
		end
	end

	local wps = getWaypoints(side, bestLane)
	local sy = spGetGroundHeight(x, z) or 0
	local facing = 0
	local tx, ty, tz = x, sy, z
	if wps and wps[bestWpIdx] then
		tx, tz = mapFracToWorld(wps[bestWpIdx].x, wps[bestWpIdx].z)
		ty = spGetGroundHeight(tx, tz) or sy
		facing = facingFromDir(tx - x, tz - z)
	end

	local unitID = spCreateUnit(defID, x, sy, z, facing, teamID)
	if not unitID then
		return nil
	end

	spGiveOrderToUnit(unitID, CMD_MOVE_STATE, { 1 }, 0)
	spGiveOrderToUnit(unitID, CMD_FIGHT, { tx, ty, tz }, 0)

	minions[unitID] = {
		side = side,
		lane = bestLane,
		role = "herald_ram",
		wpIdx = bestWpIdx,
		aggroTarget = nil,
		aggroUntil = 0,
		leashing = false,
		hadAggro = false,
	}

	return unitID
end

--------------------------------------------------------------------------------
-- Lane AI, Turret Lock Hygiene & Auras
--------------------------------------------------------------------------------
local function distanceToLaneSq(x, z, wps)
	if not wps or #wps == 0 then
		return 0
	end
	if #wps == 1 then
		local wx, wz = mapFracToWorld(wps[1].x, wps[1].z)
		return distSq2D(x, z, wx, wz)
	end
	local minSq = math.huge
	local prevX, prevZ = mapFracToWorld(wps[1].x, wps[1].z)
	for i = 2, #wps do
		local curX, curZ = mapFracToWorld(wps[i].x, wps[i].z)
		local dSq = distToSegmentSq2D(x, z, prevX, prevZ, curX, curZ)
		if dSq < minSq then
			minSq = dSq
		end
		prevX, prevZ = curX, curZ
	end
	return minSq
end

local function updateLaneMinion(unitID, m, curFrame)
	if not isUnitAlive(unitID) then
		minions[unitID] = nil
		superAuraUnits[unitID] = nil
		baronMinionUnits[unitID] = nil
		return
	end

	local x, _, z = spGetUnitPosition(unitID)
	if not x or not z then
		return
	end

	local wps = getWaypoints(m.side, m.lane)
	if not wps or #wps == 0 then
		return
	end

	local wpIdx = m.wpIdx or 1
	local advSq = WAYPOINT_ADVANCE_RADIUS * WAYPOINT_ADVANCE_RADIUS
	local advanced = false
	while wpIdx < #wps do
		local wx, wz = mapFracToWorld(wps[wpIdx].x, wps[wpIdx].z)
		if distSq2D(x, z, wx, wz) <= advSq then
			wpIdx = wpIdx + 1
			advanced = true
			m.leashing = false
		else
			break
		end
	end
	m.wpIdx = wpIdx

	local curWp = wps[wpIdx]
	local wx, wz = mapFracToWorld(curWp.x, curWp.z)
	local wy = spGetGroundHeight(wx, wz) or 0

	-- Validate active call-for-help aggro target
	if m.aggroTarget then
		if curFrame >= (m.aggroUntil or 0) or not isUnitAlive(m.aggroTarget) then
			m.aggroTarget = nil
			m.aggroUntil = 0
			m.hadAggro = true
		end
	end

	-- Leash back to lane if dragged deep into jungle
	local laneDistSq = distanceToLaneSq(x, z, wps)
	if laneDistSq > LANE_LEASH_DISTANCE * LANE_LEASH_DISTANCE then
		m.aggroTarget = nil
		m.aggroUntil = 0
		m.leashing = true
		m.hadAggro = false
		spGiveOrderToUnit(unitID, CMD_MOVE, { wx, wy, wz }, 0)
		spGiveOrderToUnit(unitID, CMD_FIGHT, { wx, wy, wz }, SHIFT_OPT)
		return
	end

	if m.leashing then
		if laneDistSq <= (LANE_LEASH_DISTANCE * 0.5) * (LANE_LEASH_DISTANCE * 0.5) then
			m.leashing = false
		else
			return
		end
	end

	if m.aggroTarget then
		spGiveOrderToUnit(unitID, CMD_ATTACK, { m.aggroTarget }, 0)
		return
	end

	-- Resume marching with CMD.FIGHT when idle, waypoint advanced, or aggro ended
	local qLen = (spGetUnitCommandCount and spGetUnitCommandCount(unitID))
		or (spGetCommandQueue and spGetCommandQueue(unitID, 0))
		or 0
	if type(qLen) ~= "number" then
		qLen = 0
	end
	if advanced or m.hadAggro or qLen == 0 then
		m.hadAggro = false
		spGiveOrderToUnit(unitID, CMD_FIGHT, { wx, wy, wz }, 0)
	end
end

local function updateTurretLocks(curFrame)
	local maxSq = TURRET_HELP_RADIUS * TURRET_HELP_RADIUS
	local lockedTurrets = sortedKeys(turretLock)
	for i = 1, #lockedTurrets do
		local turretID = lockedTurrets[i]
		local targetID = turretLock[turretID]
		local alive = isUnitAlive(turretID)
		local expired = not alive or not isUnitAlive(targetID) or curFrame >= (turretLockUntil[turretID] or 0)
		if not expired then
			local tx, _, tz = spGetUnitPosition(turretID)
			local ax, _, az = spGetUnitPosition(targetID)
			expired = not tx or not ax or distSq2D(tx, tz, ax, az) > maxSq
		end
		if expired then
			-- SetUnitTarget(..., false, true) overrides automatic weapon targeting
			-- until explicitly cleared, even when the Lua priority lock is gone.
			if alive then spSetUnitTarget(turretID, nil) end
			turretLock[turretID] = nil
			turretLockUntil[turretID] = nil
		end
	end
end

local function collectLivingCommandersBySide()
	local cmds = { [0] = {}, [1] = {} }
	local allUnits = Spring.GetAllUnits()
	if not allUnits then
		return cmds
	end
	for i = 1, #allUnits do
		local u = allUnits[i]
		if isUnitAlive(u) and isCommander(u) then
			local s = getSideForTeam(spGetUnitTeam(u))
			if s == 0 or s == 1 then
				local x, _, z = spGetUnitPosition(u)
				if x and z then
					local list = cmds[s]
					list[#list + 1] = { x = x, z = z }
				end
			end
		end
	end
	return cmds
end

local function updateAurasAndBaronMinions(curFrame)
	local blueBaron = numGameParam("moba_blue_baron_until", 0) > curFrame
	local redBaron = numGameParam("moba_red_baron_until", 0) > curFrame
	local baronActive = { [0] = blueBaron, [1] = redBaron }

	local cmds = nil
	if blueBaron or redBaron then
		cmds = collectLivingCommandersBySide()
	end

	local minionIds = sortedKeys(minions)
	local supers = { [0] = {}, [1] = {} }
	for idx = 1, #minionIds do
		local u = minionIds[idx]
		local m = minions[u]
		if m and m.role == "super" and isUnitAlive(u) then
			local sx, _, sz = spGetUnitPosition(u)
			if sx and sz then
				local list = supers[m.side]
				list[#list + 1] = { x = sx, z = sz }
			end
		end
	end

	local superRadSq = SUPER_AURA_RADIUS * SUPER_AURA_RADIUS
	local baronRadSq = BARON_MINION_RADIUS * BARON_MINION_RADIUS

	for idx = 1, #minionIds do
		local u = minionIds[idx]
		local m = minions[u]
		if m then
			if isUnitAlive(u) then
				local ux, _, uz = spGetUnitPosition(u)
				if ux and uz then
					-- Super Minion Aura (+20% damage, +15% speed)
					local wantSuper = false
					if m.role ~= "super" then
						local sList = supers[m.side]
						for i = 1, #sList do
							local sp = sList[i]
							if distSq2D(ux, uz, sp.x, sp.z) <= superRadSq then
								wantSuper = true
								break
							end
						end
					end
					setSuperAura(u, wantSuper)

					-- Baron Minion Empowerment (+35% range, +30% damage, +25% maxHealth)
					local wantBaron = false
					if baronActive[m.side] and cmds then
						local cList = cmds[m.side]
						for i = 1, #cList do
							local cp = cList[i]
							if distSq2D(ux, uz, cp.x, cp.z) <= baronRadSq then
								wantBaron = true
								break
							end
						end
					end
					setBaronMinionBuff(u, wantBaron)
				end
			else
				setSuperAura(u, false)
				setBaronMinionBuff(u, false)
				minions[u] = nil
			end
		end
	end

	-- Clear any leftover baron buffs if side buff expired
	if not blueBaron and not redBaron then
		local baronIds = sortedKeys(baronMinionUnits)
		for i = 1, #baronIds do
			setBaronMinionBuff(baronIds[i], false)
		end
	end
end

--------------------------------------------------------------------------------
-- Caching UnitDefs & WatchAllowTarget
--------------------------------------------------------------------------------
local function cacheUnitDefs()
	defIDByName = {}
	nameByDefID = {}
	roleByDefID = {}
	structureDefIDs = {}
	turretDefIDs = {}

	if not UnitDefs then
		return
	end

	local udIDs = sortedKeys(UnitDefs)
	for i = 1, #udIDs do
		local udID = udIDs[i]
		local ud = UnitDefs[udID]
		local name = ud and ud.name
		if name then
			defIDByName[name] = udID
			nameByDefID[udID] = name
			if ROLE_BY_DEFNAME[name] then
				roleByDefID[udID] = ROLE_BY_DEFNAME[name]
			end
			if stringFind(name, "^zzz_moba_") then
				if stringFind(name, "turret") then
					turretDefIDs[udID] = true
					structureDefIDs[udID] = true
					local weapons = ud.weapons
					if weapons then
						for wIdx = 1, #weapons do
							local wdID = weapons[wIdx] and weapons[wIdx].weaponDef
							if wdID then
								if gadgetHandler and gadgetHandler.RegisterWeaponTarget then
									gadgetHandler:RegisterWeaponTarget(wdID)
								elseif Script and Script.SetWatchAllowTarget then
									Script.SetWatchAllowTarget(wdID, true)
								end
							end
						end
					end
				elseif stringFind(name, "inhib") or stringFind(name, "nexus") then
					structureDefIDs[udID] = true
				end
			end
		end
	end
end

local function refreshMobaRefs()
	moba = GG.Moba
	if moba then
		layout = moba.layout
		moba.SpawnHeraldRam = spawnHeraldRam
	end
end

--------------------------------------------------------------------------------
-- Gadget Callins
--------------------------------------------------------------------------------
function gadget:Initialize()
	if tostring((spGetModOptions() or {}).moba_mode or "") ~= "1" then
		gadgetHandler:RemoveGadget(self)
		return
	end

	mapSizeX = Game.mapSizeX or 8192
	mapSizeZ = Game.mapSizeZ or 8192

	cacheUnitDefs()
	refreshMobaRefs()

	if not moba or not layout then
		spEcho("[zzz_moba_waves] Waiting for GG.Moba layout from zzz_moba_core.lua")
	end

	local rawOpts = spGetModOptions() or {}
	local waveIntervalSec = tonumber((moba and moba.modOptions and moba.modOptions.waveInterval) or rawOpts.moba_wave_interval)
		or (layout and layout.waveIntervalSeconds)
		or 30
	local firstWaveSec = tonumber(rawOpts.moba_first_wave) or (layout and layout.firstWaveSeconds) or 45
	waveIntervalFrames = mathMax(5, waveIntervalSec) * SIM_FPS
	nextWaveFrame = mathMax(1, firstWaveSec) * SIM_FPS

	spSetGameRulesParam("moba_wave_number", 0, PUBLIC_ACCESS)
	spSetGameRulesParam("moba_next_wave_frame", nextWaveFrame, PUBLIC_ACCESS)
	initializedWaves = true
end

function gadget:GameStart()
	refreshMobaRefs()
	if layout and not initializedWaves then
		local rawOpts = spGetModOptions() or {}
		local waveIntervalSec = tonumber((moba and moba.modOptions and moba.modOptions.waveInterval) or rawOpts.moba_wave_interval)
			or layout.waveIntervalSeconds
			or 30
		local firstWaveSec = tonumber(rawOpts.moba_first_wave) or layout.firstWaveSeconds or 45
		waveIntervalFrames = mathMax(5, waveIntervalSec) * SIM_FPS
		nextWaveFrame = mathMax(1, firstWaveSec) * SIM_FPS
		spSetGameRulesParam("moba_wave_number", 0, PUBLIC_ACCESS)
		spSetGameRulesParam("moba_next_wave_frame", nextWaveFrame, PUBLIC_ACCESS)
		initializedWaves = true
	end
end

function gadget:GameFrame(frame)
	if not moba or not layout then
		refreshMobaRefs()
		if not moba or not layout then
			return
		end
	end

	-- Wave spawner
	if frame >= nextWaveFrame then
		scheduleWave(frame)
	end

	-- Staggered single-file spawn queue
	if #spawnQueue > 0 then
		processSpawnQueue(frame)
	end

	-- Staggered 15-frame lane AI (bucketed by unitID % 15, deterministic ascending unitID order)
	local bucket = frame % AI_BUCKET_COUNT
	local bucketUnits = {}
	for unitID in pairs(minions) do
		if (unitID % AI_BUCKET_COUNT) == bucket then
			bucketUnits[#bucketUnits + 1] = unitID
		end
	end
	tableSort(bucketUnits)
	for i = 1, #bucketUnits do
		local unitID = bucketUnits[i]
		local m = minions[unitID]
		if m then
			updateLaneMinion(unitID, m, frame)
		end
	end

	-- Turret call-for-help lock maintenance
	if bucket == 0 then
		updateTurretLocks(frame)
	end

	-- Super Minion Aura & Baron Minion Empowerment
	if (frame % AURA_INTERVAL) == 0 then
		updateAurasAndBaronMinions(frame)
	end
end

function gadget:AllowWeaponTarget(attackerID, targetID, attackerWeaponNum, attackerWeaponDefID)
	if not attackerID or not targetID then
		return true
	end
	if not isMobaTurret(attackerID) then
		return true
	end

	if turretLock[attackerID] == targetID then
		return true, PRIORITY_TURRET_LOCK
	end

	local role = getMinionRole(targetID)
	if role == "herald_ram" or role == "super" or role == "cannon" then
		return true, PRIORITY_SIEGE
	elseif role == "melee" then
		return true, PRIORITY_MELEE
	elseif role == "caster" then
		return true, PRIORITY_CASTER
	elseif isCommander(targetID) then
		return true, PRIORITY_COMMANDER
	end
	return true, PRIORITY_OTHER
end

function gadget:UnitDamaged(unitID, unitDefID, unitTeam, damage, paralyzer, weaponDefID, projectileID, attackerID, attackerDefID, attackerTeam)
	if not unitID or not attackerID or unitID == attackerID or not damage or damage <= 0 then
		return
	end
	if not moba then
		return
	end

	if not isCommander(unitID) or not isCommander(attackerID) then
		return
	end

	local victimSide = getSideForTeam(unitTeam)
	local attackerSide = getSideForTeam(attackerTeam)
	if (victimSide ~= 0 and victimSide ~= 1) or (attackerSide ~= 0 and attackerSide ~= 1) then
		return
	end
	if victimSide == attackerSide then
		return
	end

	local ax, _, az = spGetUnitPosition(attackerID)
	if not ax or not az then
		return
	end

	local curFrame = spGetGameFrame() or 0
	local expireFrame = curFrame + CALL_FOR_HELP_FRAMES

	-- Allied turrets within 580 elmos lock onto the aggressor Commander
	if moba.turretMeta then
		local tRadSq = TURRET_HELP_RADIUS * TURRET_HELP_RADIUS
		local turretIds = sortedKeys(moba.turretMeta)
		for i = 1, #turretIds do
			local turretID = turretIds[i]
			local meta = moba.turretMeta[turretID]
			if meta and meta.side == victimSide and isUnitAlive(turretID) then
				local tx, _, tz = spGetUnitPosition(turretID)
				if tx and tz and distSq2D(tx, tz, ax, az) <= tRadSq then
					turretLock[turretID] = attackerID
					turretLockUntil[turretID] = expireFrame
					spSetUnitTarget(turretID, attackerID, false, true)
				end
			end
		end
	end

	-- Allied lane minions within 420 elmos temporarily aggro the aggressor Commander
	local laneTeam = getLaneTeam(victimSide)
	local nearby = laneTeam and spGetUnitsInCylinder(ax, az, MINION_HELP_RADIUS, laneTeam) or nil
	if nearby then
		tableSort(nearby)
		for i = 1, #nearby do
			local mu = nearby[i]
			local m = minions[mu]
			if m and m.side == victimSide and m.role ~= "herald_ram" and isUnitAlive(mu) then
				m.aggroTarget = attackerID
				m.aggroUntil = expireFrame
				spGiveOrderToUnit(mu, CMD_ATTACK, { attackerID }, 0)
			end
		end
	end
end

function gadget:UnitPreDamaged(unitID, unitDefID, unitTeam, damage, paralyzer, weaponDefID, projectileID, attackerID, attackerDefID, attackerTeam)
	if not damage or damage <= 0 or not attackerID or not unitID then
		return damage
	end

	local role = getMinionRole(attackerID, attackerDefID)
	if role == "cannon" then
		if isMobaStructure(unitID, unitDefID) then
			return damage * 1.5, 1.0
		end
	elseif role == "herald_ram" then
		if isMobaTurret(unitID, unitDefID) then
			return damage * 3.0, 1.0
		end
	end

	return damage
end

function gadget:UnitDestroyed(unitID, unitDefID, unitTeam, attackerID, attackerDefID, attackerTeam)
	minions[unitID] = nil
	superAuraUnits[unitID] = nil
	baronMinionUnits[unitID] = nil
	turretLock[unitID] = nil
	turretLockUntil[unitID] = nil

	local target = moba and moba.GetEvolutionTarget and moba.GetEvolutionTarget(unitID)
	if target then
		for _, minion in pairs(minions) do
			if minion.aggroTarget == unitID then minion.aggroTarget = target end
		end
	end
	local lockedTurrets = sortedKeys(turretLock)
	for i = 1, #lockedTurrets do
		local turretID = lockedTurrets[i]
		if turretLock[turretID] == unitID then
			turretLock[turretID] = target
			if target and isUnitAlive(turretID) then
				spSetUnitTarget(turretID, target, false, true)
			else
				turretLockUntil[turretID] = nil
			end
		end
	end
end
