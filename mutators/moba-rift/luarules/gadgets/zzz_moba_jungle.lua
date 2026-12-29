function gadget:GetInfo()
	return {
		name = "MOBA Jungle, Epics & Buffs",
		desc = "Manages neutral jungle camps with aggro/leash reset, Krug splits, Scuttle patrol/flee/shrines, Elemental Drakes, Rift Herald, Baron Nashor, and Red/Blue/Gromp buffs.",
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
local spSetGameRulesParam = Spring.SetGameRulesParam
local spSetTeamRulesParam = Spring.SetTeamRulesParam
local spGetModOptions = Spring.GetModOptions
local spGetGaiaTeamID = Spring.GetGaiaTeamID
local spGetTeamList = Spring.GetTeamList
local spGetTeamInfo = Spring.GetTeamInfo
local spGetTeamUnits = Spring.GetTeamUnits
local spCreateUnit = Spring.CreateUnit
local spDestroyUnit = Spring.DestroyUnit
local spValidUnitID = Spring.ValidUnitID
local spGetUnitIsDead = Spring.GetUnitIsDead
local spGetUnitPosition = Spring.GetUnitPosition
local spGetUnitTeam = Spring.GetUnitTeam
local spGetUnitDefID = Spring.GetUnitDefID
local spGetUnitHealth = Spring.GetUnitHealth
local spSetUnitHealth = Spring.SetUnitHealth
local spSetUnitNeutral = Spring.SetUnitNeutral
local spSetUnitNoSelect = Spring.SetUnitNoSelect
local spSetUnitTarget = Spring.SetUnitTarget
local spGiveOrderToUnit = Spring.GiveOrderToUnit
local spAddUnitDamage = Spring.AddUnitDamage
local spAddTeamResource = Spring.AddTeamResource
local spGetGroundHeight = Spring.GetGroundHeight
local spEcho = Spring.Echo

local CMD_MOVE = CMD.MOVE
local CMD_ATTACK = CMD.ATTACK
local CMD_MOVE_STATE = CMD.MOVE_STATE

local mathSqrt = math.sqrt
local mathMax = math.max
local mathMin = math.min
local stringFind = string.find
local stringUpper = string.upper
local tableSort = table.sort

--------------------------------------------------------------------------------
-- Constants
--------------------------------------------------------------------------------
local SIM_FPS = 30
local PUBLIC_ACCESS = { public = true }
local TICK_INTERVAL = 15 -- 0.5s camp leash/patrol/shrine tick
local BUFF_TICK_INTERVAL = 30 -- 1.0s regen/energy/burn tick

local MAP_PAD = 64
local RESET_HEAL_FRAC_PER_TICK = 0.075 -- +15% maxHealth / second (2 ticks/sec)
local RETURN_DONE_DIST = 90
local TARGET_ESCAPE_PAD = 220

local SCUTTLE_WP_RADIUS = 120
local SCUTTLE_FLEE_DIST = 320
local SCUTTLE_FLEE_FRAMES = 90 -- 3s flee pulse
local SCUTTLE_BOUNDS_PAD = 180
local SHRINE_DURATION_FRAMES = 75 * SIM_FPS
local SHRINE_RADIUS = 360
local SHRINE_SPEED_MULT = 1.28

local DRAKE_ELEMENTS = { "infernal", "mountain", "cloud", "ocean" }
local DRAKE_SOUL_STACKS = 4
local DRAKE_DMG_PER_STACK = 0.06
local DRAKE_HP_PER_STACK = 0.06
local DRAKE_SPD_PER_STACK = 0.05
local DRAKE_SOUL_DMG_BONUS = 0.15
local DRAKE_SOUL_HP_BONUS = 0.15
local DRAKE_SOUL_SPD_BONUS = 0.10

local BARON_BUFF_DURATION_FRAMES = 180 * SIM_FPS
local BARON_DMG_MULT = 1.25
local BARON_HP_MULT = 1.20

local RED_DMG_MULT = 1.20
local RED_REGEN_FRAC_PER_SEC = 0.02
local RED_BURN_TICKS = 3
local RED_BURN_DMG_PER_TICK = 6 -- 18 total over 3s

local BLUE_RELOAD_MULT = 0.75
local BLUE_BUILD_MULT = 1.35
local BLUE_ENERGY_PER_SEC = 40

local GROMP_HEAL_FRAC = 0.15

local DRAKE_SIDE_XP = 260
local HERALD_SIDE_XP = 280
local BARON_SIDE_XP = 450
local JUNGLE_XP_BY_DEF = {
	zzz_moba_red_buff = 180,
	zzz_moba_blue_buff = 180,
	zzz_moba_gromp = 140,
	zzz_moba_scuttle = 120,
	zzz_moba_raptor_big = 90,
	zzz_moba_wolf_big = 90,
	zzz_moba_krug_big = 90,
	zzz_moba_krug_med = 45,
	zzz_moba_raptor_small = 30,
	zzz_moba_wolf_small = 30,
	zzz_moba_krug_small = 30,
}

local LAST_DAMAGER_TTL_FRAMES = 10 * SIM_FPS

local SRC_DRAKE = "moba_drake_stack"
local SRC_BARON = "moba_baron"
local SRC_RED = "moba_red_buff"
local SRC_BLUE = "moba_blue_buff"
local SRC_SHRINE = "moba_scuttle_shrine"

local SIDE_NAMES = {
	[0] = "BLUE",
	[1] = "RED",
}

--------------------------------------------------------------------------------
-- State
--------------------------------------------------------------------------------
local moba = nil
local layout = nil
local gaiaTeamID = nil
local mapSizeX = 8192
local mapSizeZ = 8192

local defIDByName = {}
local nameByDefID = {}
local structureDefIDs = {}
local minionDefIDs = {}

local buffDurationFrames = 120 * SIM_FPS
local firstJungleFrame = 75 * SIM_FPS
local initializedJungle = false

-- Standard 12 jungle camps: camps[campID] = { id, def, anchorX, anchorZ, leashRadius, respawnSeconds, members, memberCount, awake, returning, aggroTarget, respawnFrame }
local camps = {}
local campOrder = {}
-- Reverse lookup for any camp or epic monster unitID -> campID
local unitToCamp = {}

-- Scuttle crabs: scuttles[pitID] = { id, def, patrol, bounds, unitID, wpIdx, wpDir, fleeUntil, respawnFrame, respawnSeconds, centerX, centerZ }
local scuttles = {}
local scuttleOrder = {}
local unitToScuttle = {}

-- Active Scuttle speed/vision shrines: shrines[unitID] = { side, pitID, x, z, expireFrame }
local shrines = {}
local shrineSpeedUnits = {} -- [unitID] = true

-- Epic monsters
local drakeState = {
	def = nil,
	unitID = nil,
	elementIdx = 1,
	activeElement = "infernal",
	nextSpawnFrame = 180 * SIM_FPS,
	respawnSeconds = 300,
	anchorX = 0,
	anchorZ = 0,
	leashRadius = 500,
	awake = false,
	returning = false,
	aggroTarget = nil,
}
local drakeStacks = { [0] = 0, [1] = 0 }
local drakeSoul = { [0] = false, [1] = false }
local drakeAppliedStacks = {} -- [unitID] = { stacks, soul }

local heraldState = {
	def = nil,
	unitID = nil,
	spawnFrame = 360 * SIM_FPS,
	despawnFrame = 1180 * SIM_FPS,
	done = false,
	despawning = false,
	anchorX = 0,
	anchorZ = 0,
	leashRadius = 500,
	awake = false,
	returning = false,
	aggroTarget = nil,
}

local baronState = {
	def = nil,
	unitID = nil,
	nextSpawnFrame = 1200 * SIM_FPS,
	respawnSeconds = 360,
	anchorX = 0,
	anchorZ = 0,
	leashRadius = 500,
	awake = false,
	returning = false,
	aggroTarget = nil,
}
local baronUntilBySide = { [0] = 0, [1] = 0 }
local baronAppliedUnits = {} -- [unitID] = side

-- Timed Red / Blue buffs: map[unitID] = { teamID, expireFrame }
local redBuffUnits = {}
local blueBuffUnits = {}

-- Active Red Buff burn DoTs: activeBurns[targetID] = { attackerID, remainingTicks, nextTickFrame }
local activeBurns = {}
local applyingBurn = false

-- Fallback kill attribution for burn/delayed deaths: lastDamager[unitID] = { attackerID, attackerTeam, frame }
local lastDamager = {}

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

local function isUnitAlive(unitID)
	if not unitID or not spValidUnitID(unitID) then
		return false
	end
	return not spGetUnitIsDead(unitID)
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

local function isHiddenTeam(teamID)
	if not teamID or teamID < 0 then
		return true
	end
	if teamID == gaiaTeamID then
		return true
	end
	if moba and moba.hiddenTeams and moba.hiddenTeams[teamID] then
		return true
	end
	if moba and moba.laneTeamBySide then
		if teamID == moba.laneTeamBySide[0] or teamID == moba.laneTeamBySide[1] then
			return true
		end
	end
	return false
end

local function getSideForTeam(teamID)
	if not teamID or teamID < 0 or teamID == gaiaTeamID then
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
		local _, _, _, _, _, allyTeamID = spGetTeamInfo(teamID, false)
		if allyTeamID ~= nil then
			local s = moba.sideByAllyTeam[allyTeamID]
			if s == 0 or s == 1 then
				return s
			end
		end
	end
	return nil
end

local function getTeamsOnSide(side, includeHidden)
	local out = {}
	local teams = spGetTeamList and spGetTeamList() or nil
	if not teams then
		return out
	end
	for i = 1, #teams do
		local t = teams[i]
		if t ~= gaiaTeamID and getSideForTeam(t) == side then
			if includeHidden or not isHiddenTeam(t) then
				out[#out + 1] = t
			end
		end
	end
	tableSort(out)
	return out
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

local function isLaneMinion(unitID, unitDefID)
	if moba and moba.IsLaneMinion and moba.IsLaneMinion(unitID) then
		return true
	end
	if not unitDefID then
		unitDefID = spGetUnitDefID(unitID)
	end
	return unitDefID and minionDefIDs[unitDefID] == true or false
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
	if shrines[unitID] then
		return true
	end
	if not unitDefID then
		unitDefID = spGetUnitDefID(unitID)
	end
	return unitDefID and structureDefIDs[unitDefID] == true or false
end

local function sendBanner(kind, title, subtitle, side)
	if moba and moba.SendBanner then
		moba.SendBanner(kind, title, subtitle, side)
	end
end

local function resolveKiller(unitID, attackerID, attackerTeam, curFrame)
	if attackerID and attackerTeam and attackerTeam ~= gaiaTeamID and attackerTeam >= 0 then
		return attackerID, attackerTeam
	end
	local rec = lastDamager[unitID]
	if rec and (curFrame - rec.frame) <= LAST_DAMAGER_TTL_FRAMES then
		if rec.attackerTeam and rec.attackerTeam ~= gaiaTeamID and rec.attackerTeam >= 0 then
			return rec.attackerID, rec.attackerTeam
		end
	end
	return attackerID, attackerTeam
end

local function healUnitFrac(unitID, frac)
	if not isUnitAlive(unitID) or not frac or frac <= 0 then
		return false
	end
	local hp, maxHp = spGetUnitHealth(unitID)
	if not hp or not maxHp or maxHp <= 0 then
		return false
	end
	if hp >= maxHp - 0.5 then
		return true
	end
	local nextHp = mathMin(maxHp, hp + maxHp * frac)
	spSetUnitHealth(unitID, nextHp)
	return nextHp >= maxHp - 0.5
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

local function setShrineSpeed(unitID, enabled)
	if enabled then
		if shrineSpeedUnits[unitID] then
			return
		end
		if setUnitAttr(unitID, "speed", SHRINE_SPEED_MULT, SRC_SHRINE) then
			shrineSpeedUnits[unitID] = true
		end
	else
		if not shrineSpeedUnits[unitID] then
			return
		end
		setUnitAttr(unitID, "speed", nil, SRC_SHRINE)
		shrineSpeedUnits[unitID] = nil
	end
end

local function applyRedBuffToUnit(unitID, teamID, expireFrame)
	if not isUnitAlive(unitID) then
		return
	end
	setWeaponAttr(unitID, "damage", RED_DMG_MULT, SRC_RED)
	redBuffUnits[unitID] = { teamID = teamID, expireFrame = expireFrame }
end

local function clearRedBuffFromUnit(unitID)
	if not redBuffUnits[unitID] then
		return
	end
	setWeaponAttr(unitID, "damage", nil, SRC_RED)
	redBuffUnits[unitID] = nil
end

local function applyBlueBuffToUnit(unitID, teamID, expireFrame)
	if not isUnitAlive(unitID) then
		return
	end
	setWeaponAttr(unitID, "reloadTime", BLUE_RELOAD_MULT, SRC_BLUE)
	setUnitAttr(unitID, "buildSpeed", BLUE_BUILD_MULT, SRC_BLUE)
	blueBuffUnits[unitID] = { teamID = teamID, expireFrame = expireFrame }
end

local function clearBlueBuffFromUnit(unitID)
	if not blueBuffUnits[unitID] then
		return
	end
	setWeaponAttr(unitID, "reloadTime", nil, SRC_BLUE)
	setUnitAttr(unitID, "buildSpeed", nil, SRC_BLUE)
	blueBuffUnits[unitID] = nil
end

local function syncTeamTimedBuffParam(teamID, buffMap, paramKey)
	if isHiddenTeam(teamID) then
		return
	end
	local best = 0
	local keys = sortedKeys(buffMap)
	for i = 1, #keys do
		local u = keys[i]
		local info = buffMap[u]
		if info and info.teamID == teamID and isUnitAlive(u) and info.expireFrame > best then
			best = info.expireFrame
		end
	end
	spSetTeamRulesParam(teamID, paramKey, best, PUBLIC_ACCESS)
end

local function clearBaronFromUnit(unitID)
	if not baronAppliedUnits[unitID] then
		return
	end
	setWeaponAttr(unitID, "damage", nil, SRC_BARON)
	setUnitAttr(unitID, "maxHealth", nil, SRC_BARON)
	baronAppliedUnits[unitID] = nil
end

--------------------------------------------------------------------------------
-- Public Team Buff Application (Drake Stacks + Hand of Baron)
--------------------------------------------------------------------------------
local function applyTeamBuffsToUnit(unitID, sideOrTeam)
	if not isUnitAlive(unitID) then
		return
	end
	local unitTeam = spGetUnitTeam(unitID)
	if not unitTeam or unitTeam == gaiaTeamID then
		return
	end
	-- Always prefer authoritative side from the unit's team (zzz_moba_respawn passes teamID as 2nd arg)
	local side = getSideForTeam(unitTeam)
	if side ~= 0 and side ~= 1 then
		if sideOrTeam == 0 or sideOrTeam == 1 then
			side = sideOrTeam
		else
			return
		end
	end

	local udID = spGetUnitDefID(unitID)
	if isMobaStructure(unitID, udID) then
		return
	end

	-- Permanent stacking Elemental Drake buff (all living non-structure units on side)
	local stacks = drakeStacks[side] or 0
	if stacks > 0 then
		local soul = drakeSoul[side] == true
		local prev = drakeAppliedStacks[unitID]
		if not prev or prev.stacks ~= stacks or prev.soul ~= soul then
			local dmgMult = 1.0 + stacks * DRAKE_DMG_PER_STACK + (soul and DRAKE_SOUL_DMG_BONUS or 0.0)
			local hpMult = 1.0 + stacks * DRAKE_HP_PER_STACK + (soul and DRAKE_SOUL_HP_BONUS or 0.0)
			local spdMult = 1.0 + stacks * DRAKE_SPD_PER_STACK + (soul and DRAKE_SOUL_SPD_BONUS or 0.0)
			setWeaponAttr(unitID, "damage", dmgMult, SRC_DRAKE)
			setUnitAttr(unitID, "maxHealth", hpMult, SRC_DRAKE)
			setUnitAttr(unitID, "speed", spdMult, SRC_DRAKE)
			drakeAppliedStacks[unitID] = { stacks = stacks, soul = soul }
		end
	end

	-- Timed Hand of Baron buff (skip lane minions; waves gadget empowers minions near Commanders)
	local curFrame = spGetGameFrame() or 0
	if (baronUntilBySide[side] or 0) > curFrame and not isLaneMinion(unitID, udID) then
		if baronAppliedUnits[unitID] ~= side then
			setWeaponAttr(unitID, "damage", BARON_DMG_MULT, SRC_BARON)
			setUnitAttr(unitID, "maxHealth", BARON_HP_MULT, SRC_BARON)
			baronAppliedUnits[unitID] = side
		end
	elseif baronAppliedUnits[unitID] then
		clearBaronFromUnit(unitID)
	end
end

local function applyTeamBuffsToSide(side)
	local teams = getTeamsOnSide(side, true)
	for i = 1, #teams do
		local units = spGetTeamUnits(teams[i])
		if units then
			tableSort(units)
			for j = 1, #units do
				applyTeamBuffsToUnit(units[j], side)
			end
		end
	end
end

--------------------------------------------------------------------------------
-- Standard Neutral Camp Management (incl. Krug Splits)
--------------------------------------------------------------------------------
local function spawnCampUnit(camp, defName, x, z)
	local defID = defIDByName[defName]
	if not defID or not gaiaTeamID then
		return nil
	end
	x, z = clampToMap(x, z)
	local y = spGetGroundHeight(x, z) or 0
	local unitID = spCreateUnit(defID, x, y, z, 0, gaiaTeamID)
	if not unitID then
		return nil
	end

	spSetUnitNeutral(unitID, true)
	spGiveOrderToUnit(unitID, CMD_MOVE_STATE, { 0 }, 0)

	camp.members[unitID] = { defName = defName, homeX = x, homeZ = z }
	camp.memberCount = camp.memberCount + 1
	unitToCamp[unitID] = camp.id
	return unitID
end

local function spawnCamp(camp)
	camp.members = {}
	camp.memberCount = 0
	camp.awake = false
	camp.returning = false
	camp.aggroTarget = nil
	camp.respawnFrame = 0

	local unitDefs = camp.def.units or {}
	for i = 1, #unitDefs do
		local uInfo = unitDefs[i]
		spawnCampUnit(camp, uInfo.def, camp.anchorX + (uInfo.dx or 0), camp.anchorZ + (uInfo.dz or 0))
	end

	spSetGameRulesParam("moba_camp_" .. camp.id .. "_respawn", 0, PUBLIC_ACCESS)
end

local function wakeCamp(camp, attackerID)
	if camp.returning or not isUnitAlive(attackerID) then
		return
	end
	camp.awake = true
	camp.aggroTarget = attackerID
	local memberIds = sortedKeys(camp.members)
	for i = 1, #memberIds do
		local mu = memberIds[i]
		if isUnitAlive(mu) then
			spSetUnitNeutral(mu, false)
			spGiveOrderToUnit(mu, CMD_MOVE_STATE, { 1 }, 0)
			spSetUnitTarget(mu, attackerID, false, true)
			spGiveOrderToUnit(mu, CMD_ATTACK, { attackerID }, 0)
		end
	end
end

local function leashResetCamp(camp)
	camp.awake = false
	camp.returning = true
	camp.aggroTarget = nil
	local memberIds = sortedKeys(camp.members)
	for i = 1, #memberIds do
		local mu = memberIds[i]
		local info = camp.members[mu]
		if info and isUnitAlive(mu) then
			local hy = spGetGroundHeight(info.homeX, info.homeZ) or 0
			spSetUnitNeutral(mu, true)
			spGiveOrderToUnit(mu, CMD_MOVE_STATE, { 0 }, 0)
			spGiveOrderToUnit(mu, CMD_MOVE, { info.homeX, hy, info.homeZ }, 0)
		end
	end
end

local function updateCamp(camp, curFrame)
	if camp.memberCount <= 0 then
		if camp.respawnFrame > 0 and curFrame >= camp.respawnFrame then
			spawnCamp(camp)
		end
		return
	end

	if camp.returning then
		local allReset = true
		local doneRadSq = RETURN_DONE_DIST * RETURN_DONE_DIST
		local memberIds = sortedKeys(camp.members)
		for i = 1, #memberIds do
			local mu = memberIds[i]
			local info = camp.members[mu]
			if info then
				if isUnitAlive(mu) then
					local fullHp = healUnitFrac(mu, RESET_HEAL_FRAC_PER_TICK)
					local mx, _, mz = spGetUnitPosition(mu)
					local atHome = mx and mz and distSq2D(mx, mz, info.homeX, info.homeZ) <= doneRadSq
					if not atHome then
						local hy = spGetGroundHeight(info.homeX, info.homeZ) or 0
						spGiveOrderToUnit(mu, CMD_MOVE, { info.homeX, hy, info.homeZ }, 0)
					end
					if not (fullHp and atHome) then
						allReset = false
					end
				else
					camp.members[mu] = nil
					camp.memberCount = camp.memberCount - 1
					unitToCamp[mu] = nil
				end
			end
		end
		if camp.memberCount <= 0 then
			camp.memberCount = 0
			camp.awake = false
			camp.returning = false
			camp.aggroTarget = nil
			camp.respawnFrame = curFrame + (camp.respawnSeconds or 135) * SIM_FPS
			spSetGameRulesParam("moba_camp_" .. camp.id .. "_respawn", camp.respawnFrame, PUBLIC_ACCESS)
		elseif allReset then
			camp.returning = false
		end
		return
	end

	if not camp.awake then
		return
	end

	-- Awake camp: verify leash radius & target validity
	local leashSq = camp.leashRadius * camp.leashRadius
	local escDist = camp.leashRadius + TARGET_ESCAPE_PAD
	local escSq = escDist * escDist

	if not isUnitAlive(camp.aggroTarget) then
		leashResetCamp(camp)
		return
	end

	local tx, _, tz = spGetUnitPosition(camp.aggroTarget)
	if not tx or not tz or distSq2D(tx, tz, camp.anchorX, camp.anchorZ) > escSq then
		leashResetCamp(camp)
		return
	end

	local memberIds = sortedKeys(camp.members)
	for i = 1, #memberIds do
		local mu = memberIds[i]
		if isUnitAlive(mu) then
			local mx, _, mz = spGetUnitPosition(mu)
			if mx and mz and distSq2D(mx, mz, camp.anchorX, camp.anchorZ) > leashSq then
				leashResetCamp(camp)
				return
			end
		end
	end
end

local function handleKrugSplit(camp, defName, ux, uz, fallbackTarget)
	local childDef
	local offsets
	if defName == "zzz_moba_krug_big" then
		childDef = "zzz_moba_krug_med"
		offsets = { { -26, 18 }, { 26, -18 } }
	elseif defName == "zzz_moba_krug_med" then
		childDef = "zzz_moba_krug_small"
		offsets = { { -20, 14 }, { 20, -14 } }
	else
		return
	end

	if not ux or not uz then
		ux, uz = camp.anchorX, camp.anchorZ
	end

	local target = camp.aggroTarget or fallbackTarget
	local shouldWake = (camp.awake or (target ~= nil and fallbackTarget ~= nil)) and not camp.returning and isUnitAlive(target)
	if shouldWake and not camp.awake then
		camp.awake = true
		camp.aggroTarget = target
	end

	for i = 1, #offsets do
		local off = offsets[i]
		local childID = spawnCampUnit(camp, childDef, ux + off[1], uz + off[2])
		if childID and shouldWake then
			spSetUnitNeutral(childID, false)
			spGiveOrderToUnit(childID, CMD_MOVE_STATE, { 1 }, 0)
			spSetUnitTarget(childID, target, false, true)
			spGiveOrderToUnit(childID, CMD_ATTACK, { target }, 0)
		end
	end
end

--------------------------------------------------------------------------------
-- Epic Monster Management (Drake, Herald, Baron)
--------------------------------------------------------------------------------
local function wakeEpic(state, attackerID)
	if state.returning or not isUnitAlive(state.unitID) or not isUnitAlive(attackerID) then
		return
	end
	state.awake = true
	state.aggroTarget = attackerID
	spSetUnitNeutral(state.unitID, false)
	spGiveOrderToUnit(state.unitID, CMD_MOVE_STATE, { 1 }, 0)
	spSetUnitTarget(state.unitID, attackerID, false, true)
	spGiveOrderToUnit(state.unitID, CMD_ATTACK, { attackerID }, 0)
end

local function resetEpic(state)
	state.awake = false
	state.returning = true
	state.aggroTarget = nil
	if isUnitAlive(state.unitID) then
		local ay = spGetGroundHeight(state.anchorX, state.anchorZ) or 0
		spSetUnitNeutral(state.unitID, true)
		spGiveOrderToUnit(state.unitID, CMD_MOVE_STATE, { 0 }, 0)
		spGiveOrderToUnit(state.unitID, CMD_MOVE, { state.anchorX, ay, state.anchorZ }, 0)
	end
end

local function updateEpicBehavior(state)
	local u = state.unitID
	if not isUnitAlive(u) then
		return
	end

	if state.returning then
		local fullHp = healUnitFrac(u, RESET_HEAL_FRAC_PER_TICK)
		local mx, _, mz = spGetUnitPosition(u)
		local doneRadSq = RETURN_DONE_DIST * RETURN_DONE_DIST
		local atHome = mx and mz and distSq2D(mx, mz, state.anchorX, state.anchorZ) <= doneRadSq
		if not atHome then
			local ay = spGetGroundHeight(state.anchorX, state.anchorZ) or 0
			spGiveOrderToUnit(u, CMD_MOVE, { state.anchorX, ay, state.anchorZ }, 0)
		end
		if fullHp and atHome then
			state.returning = false
		end
		return
	end

	if not state.awake then
		return
	end

	local leashSq = state.leashRadius * state.leashRadius
	local escDist = state.leashRadius + TARGET_ESCAPE_PAD
	local escSq = escDist * escDist

	if not isUnitAlive(state.aggroTarget) then
		resetEpic(state)
		return
	end

	local tx, _, tz = spGetUnitPosition(state.aggroTarget)
	local mx, _, mz = spGetUnitPosition(u)
	if not tx or not tz or distSq2D(tx, tz, state.anchorX, state.anchorZ) > escSq then
		resetEpic(state)
		return
	end
	if mx and mz and distSq2D(mx, mz, state.anchorX, state.anchorZ) > leashSq then
		resetEpic(state)
	end
end

local function spawnEpic(state, defName)
	local defID = defIDByName[defName]
	if not defID or not gaiaTeamID then
		return nil
	end
	local x, z = clampToMap(state.anchorX, state.anchorZ)
	local y = spGetGroundHeight(x, z) or 0
	local unitID = spCreateUnit(defID, x, y, z, 0, gaiaTeamID)
	if not unitID then
		return nil
	end
	spSetUnitNeutral(unitID, true)
	spGiveOrderToUnit(unitID, CMD_MOVE_STATE, { 0 }, 0)
	state.unitID = unitID
	state.awake = false
	state.returning = false
	state.aggroTarget = nil
	return unitID
end

local function spawnDrake()
	drakeState.activeElement = DRAKE_ELEMENTS[drakeState.elementIdx]
	local u = spawnEpic(drakeState, drakeState.def and drakeState.def.def or "zzz_moba_drake")
	if u then
		drakeState.nextSpawnFrame = 0
		spSetGameRulesParam("moba_drake_alive", 1, PUBLIC_ACCESS)
		spSetGameRulesParam("moba_next_drake_frame", 0, PUBLIC_ACCESS)
		spSetGameRulesParam("moba_next_drake_element", drakeState.activeElement, PUBLIC_ACCESS)
	end
end

local function spawnHerald()
	if heraldState.done then
		return
	end
	local u = spawnEpic(heraldState, heraldState.def and heraldState.def.def or "zzz_moba_herald")
	if u then
		heraldState.despawning = false
		spSetGameRulesParam("moba_herald_alive", 1, PUBLIC_ACCESS)
		spSetGameRulesParam("moba_next_baron_frame", 0, PUBLIC_ACCESS)
	end
end

local function spawnBaron()
	local u = spawnEpic(baronState, baronState.def and baronState.def.def or "zzz_moba_baron")
	if u then
		baronState.nextSpawnFrame = 0
		spSetGameRulesParam("moba_baron_alive", 1, PUBLIC_ACCESS)
		spSetGameRulesParam("moba_next_baron_frame", 0, PUBLIC_ACCESS)
	end
end

local function handleDrakeKill(killerSide, curFrame)
	local slainElement = drakeState.activeElement or "infernal"
	drakeState.unitID = nil
	drakeState.awake = false
	drakeState.returning = false
	drakeState.aggroTarget = nil

	if killerSide == 0 or killerSide == 1 then
		drakeStacks[killerSide] = (drakeStacks[killerSide] or 0) + 1
		local count = drakeStacks[killerSide]
		local countKey = (killerSide == 0) and "moba_blue_drakes" or "moba_red_drakes"
		local soulKey = (killerSide == 0) and "moba_blue_soul" or "moba_red_soul"
		local sideName = SIDE_NAMES[killerSide]

		spSetGameRulesParam(countKey, count, PUBLIC_ACCESS)

		if count >= DRAKE_SOUL_STACKS and not drakeSoul[killerSide] then
			drakeSoul[killerSide] = true
			spSetGameRulesParam(soulKey, 1, PUBLIC_ACCESS)
			sendBanner("drake", sideName .. " TEAM CLAIMED DRAGON SOUL", "Permanent elemental empowerment unlocked", killerSide)
		else
			sendBanner(
				"drake",
				sideName .. " TEAM SLAIN THE " .. stringUpper(slainElement) .. " DRAKE",
				"Stacks: " .. tostring(count) .. " / " .. tostring(DRAKE_SOUL_STACKS),
				killerSide
			)
		end

		if moba and moba.GrantSideXP then
			moba.GrantSideXP(killerSide, DRAKE_SIDE_XP, "drake")
		end
		applyTeamBuffsToSide(killerSide)
	end

	drakeState.elementIdx = (drakeState.elementIdx % #DRAKE_ELEMENTS) + 1
	drakeState.activeElement = DRAKE_ELEMENTS[drakeState.elementIdx]
	drakeState.nextSpawnFrame = curFrame + (drakeState.respawnSeconds or 300) * SIM_FPS

	spSetGameRulesParam("moba_drake_alive", 0, PUBLIC_ACCESS)
	spSetGameRulesParam("moba_next_drake_frame", drakeState.nextSpawnFrame, PUBLIC_ACCESS)
	spSetGameRulesParam("moba_next_drake_element", drakeState.activeElement, PUBLIC_ACCESS)
end

local function handleHeraldKill(killerSide, ux, uz)
	heraldState.unitID = nil
	heraldState.awake = false
	heraldState.returning = false
	heraldState.aggroTarget = nil
	heraldState.done = true

	spSetGameRulesParam("moba_herald_alive", 0, PUBLIC_ACCESS)
	spSetGameRulesParam("moba_next_baron_frame", baronState.nextSpawnFrame, PUBLIC_ACCESS)

	if not heraldState.despawning and (killerSide == 0 or killerSide == 1) then
		local sideName = SIDE_NAMES[killerSide]
		sendBanner("herald", sideName .. " TEAM SLAIN RIFT HERALD", "Allied Herald Siege Ram deploying", killerSide)
		if moba and moba.GrantSideXP then
			moba.GrantSideXP(killerSide, HERALD_SIDE_XP, "herald")
		end
		if moba and moba.SpawnHeraldRam then
			moba.SpawnHeraldRam(killerSide, ux or heraldState.anchorX, uz or heraldState.anchorZ)
		end
	end
	heraldState.despawning = false
end

local function handleBaronKill(killerSide, curFrame)
	baronState.unitID = nil
	baronState.awake = false
	baronState.returning = false
	baronState.aggroTarget = nil

	if killerSide == 0 or killerSide == 1 then
		local expireFrame = curFrame + BARON_BUFF_DURATION_FRAMES
		baronUntilBySide[killerSide] = expireFrame

		local gameKey = (killerSide == 0) and "moba_blue_baron_until" or "moba_red_baron_until"
		spSetGameRulesParam(gameKey, expireFrame, PUBLIC_ACCESS)

		local sideTeams = getTeamsOnSide(killerSide, false)
		for i = 1, #sideTeams do
			spSetTeamRulesParam(sideTeams[i], "moba_buff_baron_until", expireFrame, PUBLIC_ACCESS)
		end

		if moba and moba.GrantSideXP then
			moba.GrantSideXP(killerSide, BARON_SIDE_XP, "baron")
		end
		applyTeamBuffsToSide(killerSide)

		local sideName = SIDE_NAMES[killerSide]
		sendBanner("baron", sideName .. " TEAM SLAIN BARON NASHOR", "Hand of Baron active for 3:00", killerSide)
	end

	baronState.nextSpawnFrame = curFrame + (baronState.respawnSeconds or 360) * SIM_FPS
	spSetGameRulesParam("moba_baron_alive", 0, PUBLIC_ACCESS)
	spSetGameRulesParam("moba_next_baron_frame", baronState.nextSpawnFrame, PUBLIC_ACCESS)
end

--------------------------------------------------------------------------------
-- Scuttle Crabs & Speed/Vision Shrines
--------------------------------------------------------------------------------
local function spawnScuttle(sc)
	local defID = defIDByName[sc.def.def or "zzz_moba_scuttle"]
	if not defID or not gaiaTeamID or not sc.patrol or #sc.patrol == 0 then
		return
	end
	local wp = sc.patrol[1]
	local x, z = clampToMap(wp.x, wp.z)
	local y = spGetGroundHeight(x, z) or 0
	local u = spCreateUnit(defID, x, y, z, 0, gaiaTeamID)
	if not u then
		return
	end
	spSetUnitNeutral(u, true)
	spGiveOrderToUnit(u, CMD_MOVE_STATE, { 0 }, 0)

	sc.unitID = u
	sc.wpIdx = (#sc.patrol >= 2) and 2 or 1
	sc.wpDir = 1
	sc.fleeUntil = 0
	sc.respawnFrame = 0
	unitToScuttle[u] = sc.id

	local nextWp = sc.patrol[sc.wpIdx]
	if nextWp then
		local ny = spGetGroundHeight(nextWp.x, nextWp.z) or y
		spGiveOrderToUnit(u, CMD_MOVE, { nextWp.x, ny, nextWp.z }, 0)
	end

	spSetGameRulesParam("moba_camp_" .. sc.id .. "_respawn", 0, PUBLIC_ACCESS)
end

local function updateScuttle(sc, curFrame)
	local u = sc.unitID
	if not u or not isUnitAlive(u) then
		if sc.unitID then
			unitToScuttle[sc.unitID] = nil
			sc.unitID = nil
		end
		if sc.respawnFrame > 0 and curFrame >= sc.respawnFrame then
			spawnScuttle(sc)
		end
		return
	end

	if curFrame < (sc.fleeUntil or 0) then
		return
	end

	local sx, _, sz = spGetUnitPosition(u)
	if not sx or not sz or not sc.patrol or #sc.patrol == 0 then
		return
	end

	local wp = sc.patrol[sc.wpIdx]
	if wp and distSq2D(sx, sz, wp.x, wp.z) <= SCUTTLE_WP_RADIUS * SCUTTLE_WP_RADIUS then
		if #sc.patrol > 1 then
			sc.wpIdx = sc.wpIdx + sc.wpDir
			if sc.wpIdx > #sc.patrol then
				sc.wpIdx = #sc.patrol - 1
				sc.wpDir = -1
			elseif sc.wpIdx < 1 then
				sc.wpIdx = 2
				sc.wpDir = 1
			end
		end
	end

	local targetWp = sc.patrol[sc.wpIdx]
	if targetWp then
		local ty = spGetGroundHeight(targetWp.x, targetWp.z) or 0
		spGiveOrderToUnit(u, CMD_MOVE, { targetWp.x, ty, targetWp.z }, 0)
	end
end

local function fleeScuttle(sc, attackerID, curFrame)
	local u = sc.unitID
	if not isUnitAlive(u) then
		return
	end
	local sx, _, sz = spGetUnitPosition(u)
	local ax, _, az = spGetUnitPosition(attackerID)
	if not sx or not sz then
		return
	end

	local fx, fz
	if ax and az then
		local dx = sx - ax
		local dz = sz - az
		local len = mathSqrt(dx * dx + dz * dz)
		if len < 0.01 then
			dx, dz, len = 1, 0, 1
		end
		fx = sx + (dx / len) * SCUTTLE_FLEE_DIST
		fz = sz + (dz / len) * SCUTTLE_FLEE_DIST
		-- Keep flee target within padded river patrol box
		local b = sc.bounds
		if b then
			if fx < b.minX then
				fx = b.minX
			elseif fx > b.maxX then
				fx = b.maxX
			end
			if fz < b.minZ then
				fz = b.minZ
			elseif fz > b.maxZ then
				fz = b.maxZ
			end
		end
		-- If clamping trapped it near attacker, dash toward the farthest patrol waypoint instead
		if distSq2D(fx, fz, ax, az) < 160 * 160 and sc.patrol then
			local bestWp = sc.patrol[1]
			local bestDSq = -1
			for i = 1, #sc.patrol do
				local wp = sc.patrol[i]
				local dSq = distSq2D(wp.x, wp.z, ax, az)
				if dSq > bestDSq then
					bestDSq = dSq
					bestWp = wp
				end
			end
			if bestWp then
				fx, fz = bestWp.x, bestWp.z
			end
		end
	else
		local wp = sc.patrol[sc.wpIdx] or { x = sc.centerX, z = sc.centerZ }
		fx, fz = wp.x, wp.z
	end

	fx, fz = clampToMap(fx, fz)
	local fy = spGetGroundHeight(fx, fz) or 0
	sc.fleeUntil = curFrame + SCUTTLE_FLEE_FRAMES
	spGiveOrderToUnit(u, CMD_MOVE, { fx, fy, fz }, 0)
end

local function spawnScuttleShrine(sc, side, curFrame)
	if side ~= 0 and side ~= 1 then
		return
	end
	local defID = defIDByName["zzz_moba_scuttle_shrine"]
	local teamID = moba and moba.laneTeamBySide and moba.laneTeamBySide[side]
	if not defID or not teamID then
		return
	end

	-- Remove any existing shrine in this river pit first
	local existingShrines = sortedKeys(shrines)
	for i = 1, #existingShrines do
		local sID = existingShrines[i]
		local info = shrines[sID]
		if info and info.pitID == sc.id then
			shrines[sID] = nil
			if spValidUnitID(sID) then
				spDestroyUnit(sID, false, true)
			end
		end
	end

	local cx, cz = clampToMap(sc.centerX, sc.centerZ)
	local cy = spGetGroundHeight(cx, cz) or 0
	local shrineID = spCreateUnit(defID, cx, cy, cz, 0, teamID)
	if not shrineID then
		return
	end
	spSetUnitNeutral(shrineID, true)
	if spSetUnitNoSelect then
		spSetUnitNoSelect(shrineID, true)
	end

	shrines[shrineID] = {
		side = side,
		pitID = sc.id,
		x = cx,
		z = cz,
		expireFrame = curFrame + SHRINE_DURATION_FRAMES,
	}
end

local function updateShrines(curFrame)
	local activeList = {}
	local shrineIds = sortedKeys(shrines)
	for i = 1, #shrineIds do
		local shrineID = shrineIds[i]
		local info = shrines[shrineID]
		if info then
			if curFrame >= info.expireFrame or not isUnitAlive(shrineID) then
				shrines[shrineID] = nil
				if spValidUnitID(shrineID) then
					spDestroyUnit(shrineID, false, true)
				end
			else
				activeList[#activeList + 1] = info
			end
		end
	end

	if #activeList == 0 then
		local prevSpeedIds = sortedKeys(shrineSpeedUnits)
		for i = 1, #prevSpeedIds do
			setShrineSpeed(prevSpeedIds[i], false)
		end
		return
	end

	local radSq = SHRINE_RADIUS * SHRINE_RADIUS
	local newSpeedSet = {}

	for i = 1, #activeList do
		local info = activeList[i]
		local teams = getTeamsOnSide(info.side, true)
		for t = 1, #teams do
			local units = spGetTeamUnits(teams[t])
			if units then
				for j = 1, #units do
					local u = units[j]
					if isUnitAlive(u) and not isMobaStructure(u) then
						local ux, _, uz = spGetUnitPosition(u)
						if ux and uz and distSq2D(ux, uz, info.x, info.z) <= radSq then
							newSpeedSet[u] = true
						end
					end
				end
			end
		end
	end

	local prevSpeedIds = sortedKeys(shrineSpeedUnits)
	for i = 1, #prevSpeedIds do
		local u = prevSpeedIds[i]
		if not newSpeedSet[u] then
			setShrineSpeed(u, false)
		end
	end
	local nextSpeedIds = sortedKeys(newSpeedSet)
	for i = 1, #nextSpeedIds do
		setShrineSpeed(nextSpeedIds[i], true)
	end
end

--------------------------------------------------------------------------------
-- Timed Buffs & Burn DoT Maintenance
--------------------------------------------------------------------------------
local function updateTimedBuffsAndBurns(curFrame)
	-- Red Buff: expiry + +2% maxHealth/s regen
	local dirtyRedTeams = {}
	local redIds = sortedKeys(redBuffUnits)
	for i = 1, #redIds do
		local u = redIds[i]
		local info = redBuffUnits[u]
		if info then
			if curFrame >= info.expireFrame or not isUnitAlive(u) then
				dirtyRedTeams[info.teamID] = true
				clearRedBuffFromUnit(u)
			else
				healUnitFrac(u, RED_REGEN_FRAC_PER_SEC)
			end
		end
	end
	local dirtyRedList = sortedKeys(dirtyRedTeams)
	for i = 1, #dirtyRedList do
		syncTeamTimedBuffParam(dirtyRedList[i], redBuffUnits, "moba_buff_red_until")
	end

	-- Blue Buff: expiry + +40 energy/s income
	local dirtyBlueTeams = {}
	local energyTeams = {}
	local blueIds = sortedKeys(blueBuffUnits)
	for i = 1, #blueIds do
		local u = blueIds[i]
		local info = blueBuffUnits[u]
		if info then
			if curFrame >= info.expireFrame or not isUnitAlive(u) then
				dirtyBlueTeams[info.teamID] = true
				clearBlueBuffFromUnit(u)
			elseif not isHiddenTeam(info.teamID) then
				energyTeams[info.teamID] = true
			end
		end
	end
	local energyTeamList = sortedKeys(energyTeams)
	for i = 1, #energyTeamList do
		spAddTeamResource(energyTeamList[i], "energy", BLUE_ENERGY_PER_SEC)
	end
	local dirtyBlueList = sortedKeys(dirtyBlueTeams)
	for i = 1, #dirtyBlueList do
		syncTeamTimedBuffParam(dirtyBlueList[i], blueBuffUnits, "moba_buff_blue_until")
	end

	-- Hand of Baron expiration
	for side = 0, 1 do
		local exp = baronUntilBySide[side] or 0
		if exp > 0 and curFrame >= exp then
			baronUntilBySide[side] = 0
			local gameKey = (side == 0) and "moba_blue_baron_until" or "moba_red_baron_until"
			spSetGameRulesParam(gameKey, 0, PUBLIC_ACCESS)
			local sideTeams = getTeamsOnSide(side, false)
			for i = 1, #sideTeams do
				spSetTeamRulesParam(sideTeams[i], "moba_buff_baron_until", 0, PUBLIC_ACCESS)
			end
			local baronUnitIds = sortedKeys(baronAppliedUnits)
			for i = 1, #baronUnitIds do
				local u = baronUnitIds[i]
				if baronAppliedUnits[u] == side then
					clearBaronFromUnit(u)
				end
			end
		end
	end

	-- Red Buff Burn DoT ticks (+18 total = 3 ticks of 6 dmg over 3s)
	applyingBurn = true
	local burnTargets = sortedKeys(activeBurns)
	for i = 1, #burnTargets do
		local targetID = burnTargets[i]
		local burn = activeBurns[targetID]
		if burn then
			if not isUnitAlive(targetID) then
				activeBurns[targetID] = nil
			elseif curFrame >= burn.nextTickFrame then
				local src = isUnitAlive(burn.attackerID) and burn.attackerID or nil
				spAddUnitDamage(targetID, RED_BURN_DMG_PER_TICK, 0, src)
				burn.remainingTicks = burn.remainingTicks - 1
				if burn.remainingTicks <= 0 then
					activeBurns[targetID] = nil
				else
					burn.nextTickFrame = curFrame + SIM_FPS
				end
			end
		end
	end
	applyingBurn = false

	-- Prune stale lastDamager entries
	local damagerIds = sortedKeys(lastDamager)
	for i = 1, #damagerIds do
		local u = damagerIds[i]
		local rec = lastDamager[u]
		if not rec or (curFrame - rec.frame) > LAST_DAMAGER_TTL_FRAMES or not isUnitAlive(u) then
			lastDamager[u] = nil
		end
	end
end

--------------------------------------------------------------------------------
-- Setup & Initialization
--------------------------------------------------------------------------------
local function cacheUnitDefs()
	defIDByName = {}
	nameByDefID = {}
	structureDefIDs = {}
	minionDefIDs = {}

	if not UnitDefs then
		return
	end

	for udID, ud in pairs(UnitDefs) do
		local name = ud and ud.name
		if name then
			defIDByName[name] = udID
			nameByDefID[udID] = name
			if stringFind(name, "^zzz_moba_") then
				if stringFind(name, "turret") or stringFind(name, "inhib") or stringFind(name, "nexus") or stringFind(name, "shrine") then
					structureDefIDs[udID] = true
				elseif stringFind(name, "^zzz_moba_minion_") or name == "zzz_moba_herald_ram" then
					minionDefIDs[udID] = true
				end
			end
		end
	end
end

local function setupFromLayout()
	if not layout or initializedJungle then
		return
	end

	local rawOpts = spGetModOptions() or {}
	firstJungleFrame = mathMax(1, tonumber(rawOpts.moba_first_jungle) or layout.firstJungleSeconds or 75) * SIM_FPS
	local buffDurationSec = tonumber((moba and moba.modOptions and moba.modOptions.buffDuration) or rawOpts.moba_buff_duration) or 120
	buffDurationFrames = mathMax(10, buffDurationSec) * SIM_FPS

	-- 12 Standard jungle camps
	camps = {}
	campOrder = {}
	local campList = layout.jungleCamps or {}
	for i = 1, #campList do
		local c = campList[i]
		local ax, az = mapFracToWorld(c.x, c.z)
		campOrder[#campOrder + 1] = c.id
		camps[c.id] = {
			id = c.id,
			def = c,
			anchorX = ax,
			anchorZ = az,
			leashRadius = c.leashRadius or 440,
			respawnSeconds = c.respawnSeconds or 135,
			members = {},
			memberCount = 0,
			awake = false,
			returning = false,
			aggroTarget = nil,
			respawnFrame = firstJungleFrame,
		}
		spSetGameRulesParam("moba_camp_" .. c.id .. "_respawn", firstJungleFrame, PUBLIC_ACCESS)
	end

	local ro = layout.riverObjectives or {}

	-- Scuttle crabs
	scuttles = {}
	scuttleOrder = {}
	local scuttleIDs = { "scuttle_top", "scuttle_bot" }
	for i = 1, #scuttleIDs do
		local sID = scuttleIDs[i]
		local sDef = ro[sID]
		if sDef and sDef.patrol and #sDef.patrol > 0 then
			scuttleOrder[#scuttleOrder + 1] = sID
			local worldPatrol = {}
			local minX, maxX = math.huge, -math.huge
			local minZ, maxZ = math.huge, -math.huge
			local sumX, sumZ = 0, 0
			for j = 1, #sDef.patrol do
				local px, pz = mapFracToWorld(sDef.patrol[j].x, sDef.patrol[j].z)
				worldPatrol[j] = { x = px, z = pz }
				sumX = sumX + px
				sumZ = sumZ + pz
				if px < minX then minX = px end
				if px > maxX then maxX = px end
				if pz < minZ then minZ = pz end
				if pz > maxZ then maxZ = pz end
			end
			local firstFrame = mathMax(1, sDef.firstSpawn or 195) * SIM_FPS
			scuttles[sID] = {
				id = sID,
				def = sDef,
				patrol = worldPatrol,
				bounds = {
					minX = minX - SCUTTLE_BOUNDS_PAD,
					maxX = maxX + SCUTTLE_BOUNDS_PAD,
					minZ = minZ - SCUTTLE_BOUNDS_PAD,
					maxZ = maxZ + SCUTTLE_BOUNDS_PAD,
				},
				centerX = sumX / #worldPatrol,
				centerZ = sumZ / #worldPatrol,
				unitID = nil,
				wpIdx = 1,
				wpDir = 1,
				fleeUntil = 0,
				respawnFrame = firstFrame,
				respawnSeconds = sDef.respawnSeconds or 150,
			}
			spSetGameRulesParam("moba_camp_" .. sID .. "_respawn", firstFrame, PUBLIC_ACCESS)
		end
	end

	-- Elemental Drake
	if ro.drake then
		local dx, dz = mapFracToWorld(ro.drake.x, ro.drake.z)
		drakeState.def = ro.drake
		drakeState.anchorX = dx
		drakeState.anchorZ = dz
		drakeState.leashRadius = ro.drake.leashRadius or 500
		drakeState.nextSpawnFrame = mathMax(1, ro.drake.firstSpawn or 180) * SIM_FPS
		drakeState.respawnSeconds = ro.drake.respawnSeconds or 300
		drakeState.elementIdx = 1
		drakeState.activeElement = DRAKE_ELEMENTS[1]
	end
	spSetGameRulesParam("moba_drake_alive", 0, PUBLIC_ACCESS)
	spSetGameRulesParam("moba_next_drake_frame", drakeState.nextSpawnFrame, PUBLIC_ACCESS)
	spSetGameRulesParam("moba_next_drake_element", drakeState.activeElement, PUBLIC_ACCESS)
	spSetGameRulesParam("moba_blue_drakes", 0, PUBLIC_ACCESS)
	spSetGameRulesParam("moba_red_drakes", 0, PUBLIC_ACCESS)
	spSetGameRulesParam("moba_blue_soul", 0, PUBLIC_ACCESS)
	spSetGameRulesParam("moba_red_soul", 0, PUBLIC_ACCESS)

	-- Rift Herald & Baron Nashor
	if ro.herald then
		local hx, hz = mapFracToWorld(ro.herald.x, ro.herald.z)
		heraldState.def = ro.herald
		heraldState.anchorX = hx
		heraldState.anchorZ = hz
		heraldState.leashRadius = ro.herald.leashRadius or 500
		heraldState.spawnFrame = mathMax(1, ro.herald.firstSpawn or 360) * SIM_FPS
		heraldState.despawnFrame = mathMax(1, ro.herald.despawnAt or 1180) * SIM_FPS
	end
	if ro.baron then
		local bx, bz = mapFracToWorld(ro.baron.x, ro.baron.z)
		baronState.def = ro.baron
		baronState.anchorX = bx
		baronState.anchorZ = bz
		baronState.leashRadius = ro.baron.leashRadius or 500
		baronState.nextSpawnFrame = mathMax(1, ro.baron.firstSpawn or 1200) * SIM_FPS
		baronState.respawnSeconds = ro.baron.respawnSeconds or 360
	end
	spSetGameRulesParam("moba_herald_alive", 0, PUBLIC_ACCESS)
	spSetGameRulesParam("moba_baron_alive", 0, PUBLIC_ACCESS)
	spSetGameRulesParam("moba_next_baron_frame", heraldState.spawnFrame, PUBLIC_ACCESS)
	spSetGameRulesParam("moba_blue_baron_until", 0, PUBLIC_ACCESS)
	spSetGameRulesParam("moba_red_baron_until", 0, PUBLIC_ACCESS)

	initializedJungle = true
end

local function refreshMobaRefs()
	moba = GG.Moba
	if moba then
		layout = moba.layout
		moba.ApplyTeamBuffsToUnit = applyTeamBuffsToUnit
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

	gaiaTeamID = spGetGaiaTeamID()
	mapSizeX = Game.mapSizeX or 8192
	mapSizeZ = Game.mapSizeZ or 8192

	cacheUnitDefs()
	refreshMobaRefs()

	if layout then
		setupFromLayout()
	else
		spEcho("[zzz_moba_jungle] Waiting for GG.Moba layout from zzz_moba_core.lua")
	end
end

function gadget:GameStart()
	refreshMobaRefs()
	if layout and not initializedJungle then
		setupFromLayout()
	end
end

function gadget:GameFrame(frame)
	if not moba or not layout then
		refreshMobaRefs()
		if not moba or not layout then
			return
		end
	end
	if not initializedJungle then
		setupFromLayout()
	end

	-- 15-frame jungle/epic/scuttle/shrine update (deterministic order)
	if (frame % TICK_INTERVAL) == 0 then
		for i = 1, #campOrder do
			local camp = camps[campOrder[i]]
			if camp then
				updateCamp(camp, frame)
			end
		end

		for i = 1, #scuttleOrder do
			local sc = scuttles[scuttleOrder[i]]
			if sc then
				updateScuttle(sc, frame)
			end
		end

		updateShrines(frame)

		-- Elemental Drake spawn & leash
		if drakeState.unitID then
			if isUnitAlive(drakeState.unitID) then
				updateEpicBehavior(drakeState)
			end
		elseif drakeState.nextSpawnFrame > 0 and frame >= drakeState.nextSpawnFrame then
			spawnDrake()
		end

		-- Rift Herald spawn, leash & pre-Baron despawn at 19:40 (1180s)
		if heraldState.unitID then
			if frame >= heraldState.despawnFrame then
				heraldState.despawning = true
				local hu = heraldState.unitID
				heraldState.unitID = nil
				heraldState.done = true
				if spValidUnitID(hu) then
					spDestroyUnit(hu, false, true)
				end
				spSetGameRulesParam("moba_herald_alive", 0, PUBLIC_ACCESS)
				spSetGameRulesParam("moba_next_baron_frame", baronState.nextSpawnFrame, PUBLIC_ACCESS)
			elseif isUnitAlive(heraldState.unitID) then
				updateEpicBehavior(heraldState)
			end
		elseif not heraldState.done and frame >= heraldState.spawnFrame and frame < heraldState.despawnFrame then
			spawnHerald()
		end

		-- Baron Nashor spawn & leash
		if baronState.unitID then
			if isUnitAlive(baronState.unitID) then
				updateEpicBehavior(baronState)
			end
		elseif baronState.nextSpawnFrame > 0 and frame >= baronState.nextSpawnFrame then
			spawnBaron()
		end
	end

	-- 30-frame buff regen, Blue energy income, expiry & Red burn DoT
	if (frame % BUFF_TICK_INTERVAL) == 0 then
		updateTimedBuffsAndBurns(frame)
	end
end

function gadget:UnitCreated(unitID, unitDefID, unitTeam, builderID)
	if not unitID or not unitTeam or unitTeam == gaiaTeamID then
		return
	end
	local side = getSideForTeam(unitTeam)
	if side == 0 or side == 1 then
		applyTeamBuffsToUnit(unitID, side)
	end
end

function gadget:UnitDamaged(unitID, unitDefID, unitTeam, damage, paralyzer, weaponDefID, projectileID, attackerID, attackerDefID, attackerTeam)
	if applyingBurn or not unitID or not damage or damage <= 0 then
		return
	end

	local curFrame = spGetGameFrame() or 0

	if attackerID and attackerID ~= unitID and attackerTeam and attackerTeam ~= gaiaTeamID and attackerTeam >= 0 then
		lastDamager[unitID] = {
			attackerID = attackerID,
			attackerTeam = attackerTeam,
			frame = curFrame,
		}
	end

	-- Red Buff burn DoT application on hit (+18 burn dmg over 3s) against enemies
	if attackerID and attackerID ~= unitID and redBuffUnits[attackerID] then
		local rb = redBuffUnits[attackerID]
		local atkSide = getSideForTeam(attackerTeam)
		local vicSide = getSideForTeam(unitTeam)
		local isEnemy = (unitTeam ~= attackerTeam) and (atkSide == nil or vicSide == nil or atkSide ~= vicSide)
		if isEnemy and curFrame < rb.expireFrame then
			activeBurns[unitID] = {
				attackerID = attackerID,
				remainingTicks = RED_BURN_TICKS,
				nextTickFrame = curFrame + SIM_FPS,
			}
		end
	end

	if unitTeam ~= gaiaTeamID or not attackerID or attackerTeam == gaiaTeamID then
		return
	end

	-- Wake standard jungle camp
	local campID = unitToCamp[unitID]
	if campID and camps[campID] then
		wakeCamp(camps[campID], attackerID)
		return
	end

	-- Scuttle crab flees when struck (never attacks back)
	local sID = unitToScuttle[unitID]
	if sID and scuttles[sID] then
		fleeScuttle(scuttles[sID], attackerID, curFrame)
		return
	end

	-- Wake epic pit monsters
	if unitID == drakeState.unitID then
		wakeEpic(drakeState, attackerID)
	elseif unitID == heraldState.unitID then
		wakeEpic(heraldState, attackerID)
	elseif unitID == baronState.unitID then
		wakeEpic(baronState, attackerID)
	end
end

function gadget:UnitDestroyed(unitID, unitDefID, unitTeam, attackerID, attackerDefID, attackerTeam)
	local curFrame = spGetGameFrame() or 0
	local defName = unitDefID and nameByDefID[unitDefID] or nil
	local target = moba and moba.GetEvolutionTarget and moba.GetEvolutionTarget(unitID)
	if target then
		-- The same champion is still fighting. Keep burn ticks, credit and
		-- aggro so a level-up cannot cleanse damage or reset a jungle fight.
		activeBurns[target] = activeBurns[unitID]
		for _, burn in pairs(activeBurns) do
			if burn.attackerID == unitID then burn.attackerID = target end
		end
		for _, hit in pairs(lastDamager) do
			if hit.attackerID == unitID then hit.attackerID = target end
		end
		for _, id in ipairs(campOrder) do
			local camp = camps[id]
			if camp.aggroTarget == unitID then wakeCamp(camp, target) end
		end
		for _, epic in ipairs({drakeState, heraldState, baronState}) do
			if epic.aggroTarget == unitID then wakeEpic(epic, target) end
		end
	end

	-- Clean personal/team buff tracking on any dead unit
	local hadRed = redBuffUnits[unitID]
	if hadRed then
		clearRedBuffFromUnit(unitID)
		if target and hadRed.expireFrame > curFrame then
			applyRedBuffToUnit(target, hadRed.teamID, hadRed.expireFrame)
		end
		syncTeamTimedBuffParam(hadRed.teamID, redBuffUnits, "moba_buff_red_until")
	end
	local hadBlue = blueBuffUnits[unitID]
	if hadBlue then
		clearBlueBuffFromUnit(unitID)
		if target and hadBlue.expireFrame > curFrame then
			applyBlueBuffToUnit(target, hadBlue.teamID, hadBlue.expireFrame)
		end
		syncTeamTimedBuffParam(hadBlue.teamID, blueBuffUnits, "moba_buff_blue_until")
	end
	drakeAppliedStacks[unitID] = nil
	baronAppliedUnits[unitID] = nil
	shrineSpeedUnits[unitID] = nil
	activeBurns[unitID] = nil
	shrines[unitID] = nil

	local killerID, killerTeam = resolveKiller(unitID, attackerID, attackerTeam, curFrame)
	lastDamager[unitID] = nil

	local killerSide = getSideForTeam(killerTeam)

	-- Grant Red / Blue / Gromp kill rewards
	if killerTeam and killerTeam ~= gaiaTeamID and defName then
		if defName == "zzz_moba_gromp" then
			if isUnitAlive(killerID) then
				healUnitFrac(killerID, GROMP_HEAL_FRAC)
			end
		elseif defName == "zzz_moba_red_buff" and not isHiddenTeam(killerTeam) then
			local expireFrame = curFrame + buffDurationFrames
			local appliedAny = false
			if isUnitAlive(killerID) then
				applyRedBuffToUnit(killerID, killerTeam, expireFrame)
				appliedAny = true
			end
			local teamUnits = spGetTeamUnits(killerTeam)
			if teamUnits then
				tableSort(teamUnits)
				for i = 1, #teamUnits do
					local u = teamUnits[i]
					if isCommander(u) then
						applyRedBuffToUnit(u, killerTeam, expireFrame)
						appliedAny = true
					end
				end
			end
			if appliedAny then
				syncTeamTimedBuffParam(killerTeam, redBuffUnits, "moba_buff_red_until")
			end
		elseif defName == "zzz_moba_blue_buff" and not isHiddenTeam(killerTeam) then
			local expireFrame = curFrame + buffDurationFrames
			local appliedAny = false
			if isUnitAlive(killerID) then
				applyBlueBuffToUnit(killerID, killerTeam, expireFrame)
				appliedAny = true
			end
			local teamUnits = spGetTeamUnits(killerTeam)
			if teamUnits then
				tableSort(teamUnits)
				for i = 1, #teamUnits do
					local u = teamUnits[i]
					if isCommander(u) then
						applyBlueBuffToUnit(u, killerTeam, expireFrame)
						appliedAny = true
					end
				end
			end
			if appliedAny then
				syncTeamTimedBuffParam(killerTeam, blueBuffUnits, "moba_buff_blue_until")
			end
		end
	end

	-- Standard jungle camp death + Krug split + respawn timer
	local campID = unitToCamp[unitID]
	if campID and camps[campID] then
		local camp = camps[campID]
		local ux, _, uz = spGetUnitPosition(unitID)
		unitToCamp[unitID] = nil
		if camp.members[unitID] then
			camp.members[unitID] = nil
			camp.memberCount = camp.memberCount - 1
		end

		if killerTeam and killerTeam ~= gaiaTeamID and not isHiddenTeam(killerTeam) and moba and moba.GrantTeamXP then
			local xp = (defName and JUNGLE_XP_BY_DEF[defName]) or 0
			if xp > 0 then
				moba.GrantTeamXP(killerTeam, xp, "jungle")
			end
		end

		if defName == "zzz_moba_krug_big" or defName == "zzz_moba_krug_med" then
			handleKrugSplit(camp, defName, ux, uz, (killerTeam ~= gaiaTeamID) and killerID or nil)
		end

		if camp.memberCount <= 0 then
			camp.memberCount = 0
			camp.awake = false
			camp.returning = false
			camp.aggroTarget = nil
			camp.respawnFrame = curFrame + (camp.respawnSeconds or 135) * SIM_FPS
			spSetGameRulesParam("moba_camp_" .. camp.id .. "_respawn", camp.respawnFrame, PUBLIC_ACCESS)
		end
		return
	end

	-- Scuttle crab death -> spawn friendly speed/vision shrine
	local sID = unitToScuttle[unitID]
	if sID and scuttles[sID] then
		local sc = scuttles[sID]
		unitToScuttle[unitID] = nil
		sc.unitID = nil
		sc.fleeUntil = 0
		sc.respawnFrame = curFrame + (sc.respawnSeconds or 150) * SIM_FPS
		spSetGameRulesParam("moba_camp_" .. sc.id .. "_respawn", sc.respawnFrame, PUBLIC_ACCESS)
		if killerTeam and killerTeam ~= gaiaTeamID and not isHiddenTeam(killerTeam) and moba and moba.GrantTeamXP then
			local xp = (defName and JUNGLE_XP_BY_DEF[defName]) or JUNGLE_XP_BY_DEF.zzz_moba_scuttle
			if xp and xp > 0 then
				moba.GrantTeamXP(killerTeam, xp, "scuttle")
			end
		end
		if killerSide == 0 or killerSide == 1 then
			spawnScuttleShrine(sc, killerSide, curFrame)
		end
		return
	end

	-- Epic monster deaths
	if unitID == drakeState.unitID then
		handleDrakeKill(killerSide, curFrame)
		return
	end
	if unitID == heraldState.unitID then
		local ux, _, uz = spGetUnitPosition(unitID)
		handleHeraldKill(killerSide, ux, uz)
		return
	end
	if unitID == baronState.unitID then
		handleBaronKill(killerSide, curFrame)
		return
	end
end
