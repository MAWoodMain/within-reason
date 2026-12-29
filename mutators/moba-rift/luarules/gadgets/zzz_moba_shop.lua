function gadget:GetInfo()
	return {
		name = "MOBA Fountain Item Shop",
		desc = "Fountain 6-slot Item Shop (Metal=Gold, Energy=Mana), GG.UnitAttributes aggregation, Nano-Siphon lifesteal, Phantom Cloak, Oracle Sweeper ward reveal, and AI bot auto-buying.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = -1, -- add Ember Lance to the hit before champion barriers (layer 0)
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
local spGetGaiaTeamID = Spring.GetGaiaTeamID
local spGetTeamList = Spring.GetTeamList
local spGetTeamInfo = Spring.GetTeamInfo
local spGetTeamLuaAI = Spring.GetTeamLuaAI
local spGetPlayerInfo = Spring.GetPlayerInfo
local spGetTeamUnits = Spring.GetTeamUnits
local spGetTeamResources = Spring.GetTeamResources
local spUseTeamResource = Spring.UseTeamResource
local spAddTeamResource = Spring.AddTeamResource
local spSetTeamResource = Spring.SetTeamResource
local spGetTeamRulesParam = Spring.GetTeamRulesParam
local spSetTeamRulesParam = Spring.SetTeamRulesParam
local spSendMessageToTeam = Spring.SendMessageToTeam
local spValidUnitID = Spring.ValidUnitID
local spGetUnitIsDead = Spring.GetUnitIsDead
local spGetUnitDefID = Spring.GetUnitDefID
local spGetUnitTeam = Spring.GetUnitTeam
local spGetUnitPosition = Spring.GetUnitPosition
local spGetUnitHealth = Spring.GetUnitHealth
local spSetUnitHealth = Spring.SetUnitHealth
local spGetUnitsInCylinder = Spring.GetUnitsInCylinder
local spDestroyUnit = Spring.DestroyUnit
local spSetUnitCloak = Spring.SetUnitCloak
local spGetUnitIsCloaked = Spring.GetUnitIsCloaked
local spSetUnitStealth = Spring.SetUnitStealth
local spSetUnitAlwaysVisible = Spring.SetUnitAlwaysVisible
local spAreTeamsAllied = Spring.AreTeamsAllied
local spSpawnCEG = Spring.SpawnCEG
local spEcho = Spring.Echo

local mathMin = math.min
local mathMax = math.max
local mathFloor = math.floor
local tableConcat = table.concat
local tableRemove = table.remove
local tableSort = table.sort
local stringSub = string.sub

--------------------------------------------------------------------------------
-- Constants & shared catalog
--------------------------------------------------------------------------------
local CONST = {
	SIM_FPS = 30,
	PUBLIC_PARAM = { public = true },
	SRC_ITEMS = "moba_items",
	WARD_UNIT_NAME = "zzz_moba_ward",
	TICK_INTERVAL = 15, -- 0.5s regen, sweeper, fountain & cloak tick
	AI_BUY_INTERVAL = 90, -- 3s @ 30fps (early-exits immediately if not in Fountain or < 350g)
	AI_MIN_GOLD = 350,
	SWEEPER_PING_INTERVAL = 45, -- 1.5s pulse CEG
	CLOAK_DECLOAK_DIST = 120,
	CLOAK_COMBAT_DELAY_FRAMES = 90, -- 3.0s out-of-combat before re-cloaking
	LIFESTEAL_MAX_FRAC_PER_HIT = 0.15,
	LIFESTEAL_MIN_CAP = 150,
	BASE_MANA_STORAGE_FALLBACK = 1000,
	MAX_TURN_RATE_MULT = 2.00,
	MAX_LOS_MULT = 1.65,
	MAX_LIFESTEAL_PCT = 0.35,
	CMD_CLOAK = CMD and CMD.CLOAK or 37382,
}

local cfg = VFS.Include("luarules/configs/moba_champions_and_items.lua")

--------------------------------------------------------------------------------
-- Runtime State (kept in a single table to stay well under Lua 5.1 local cap)
--------------------------------------------------------------------------------
local state = {
	active = false,
	initializedTeams = false,
	gaiaTeamID = -1,
	moba = nil,
	hookedMoba = nil,
	emberReadyFrame = {}, -- cooldown survives respawn, evolution and repurchase
	teamItems = {}, -- [teamID] = { "boots_swift", ... }
	teamAggCache = {}, -- [teamID] = aggregated stats table
	inFountainCache = {}, -- [teamID] = 0 | 1
	sweeperEndFrame = {}, -- [teamID] = frame
	appliedManaBonus = {}, -- [teamID] = number
	cloakAppliedUnits = {}, -- [unitID] = true
	teamCloakDisabled = {}, -- [teamID] = boolean
	lastCombatFrame = {}, -- [teamID] = frame. The next level spawns before the old unit dies.
	aiPendingRespawnBuy = {}, -- [teamID] = true
	applyInvocationCount = 0,
}

--------------------------------------------------------------------------------
-- Helpers
--------------------------------------------------------------------------------
local function isMobaModeEnabled()
	local modOpts = (spGetModOptions and spGetModOptions()) or {}
	return tostring(modOpts.moba_mode or "") == "1"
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

local function isTeamValid(teamID)
	if teamID == nil or not spGetTeamInfo then
		return false
	end
	local tid = spGetTeamInfo(teamID)
	return tid ~= nil
end

local function isVisibleTeam(teamID)
	if teamID == nil or teamID == state.gaiaTeamID then
		return false
	end
	local m = state.moba
	if m and m.IsVisibleTeam then
		return m.IsVisibleTeam(teamID) == true
	end
	if m and m.hiddenTeams and m.hiddenTeams[teamID] then
		return false
	end
	return isTeamValid(teamID)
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

local function isCommanderUnit(unitID)
	if not isUnitAlive(unitID) then
		return false
	end
	local m = state.moba
	if m and m.IsCommander then
		return m.IsCommander(unitID) == true
	end
	local udID = spGetUnitDefID and spGetUnitDefID(unitID)
	local ud = udID and UnitDefs and UnitDefs[udID]
	return isCommanderUnitDef(ud)
end

local function isEvolvingUnit(unitID)
	local m = state.moba
	if m and m.IsEvolvingUnit then
		return m.IsEvolvingUnit(unitID) == true
	end
	return false
end

local function getAllVisibleTeams()
	local out = {}
	if not spGetTeamList then
		return out
	end
	local teams = spGetTeamList() or {}
	for i = 1, #teams do
		local tid = teams[i]
		if isVisibleTeam(tid) then
			out[#out + 1] = tid
		end
	end
	tableSort(out)
	return out
end

local function findLivingCommander(teamID)
	if not isVisibleTeam(teamID) or not spGetTeamUnits then
		return nil
	end
	local units = spGetTeamUnits(teamID) or {}
	tableSort(units)
	for i = 1, #units do
		local uid = units[i]
		if isUnitAlive(uid) and not isEvolvingUnit(uid) and isCommanderUnit(uid) then
			return uid
		end
	end
	return nil
end

local function isAiTeam(teamID)
	if not isVisibleTeam(teamID) then
		return false
	end
	if spGetTeamLuaAI then
		local luaAI = spGetTeamLuaAI(teamID)
		if type(luaAI) == "string" and luaAI ~= "" then
			return true
		end
	end
	if spGetTeamInfo then
		local _, _, _, isAI = spGetTeamInfo(teamID)
		if isAI then
			return true
		end
	end
	return false
end

local function sendTeamNotice(teamID, text)
	if spSendMessageToTeam and isVisibleTeam(teamID) then
		pcall(spSendMessageToTeam, teamID, "[MOBA Shop] " .. tostring(text))
	end
end

local function getFountainWorldPos(side)
	local m = state.moba
	if not m or not m.layout or not m.layout.sides then
		return nil, nil
	end
	local sideLayout = m.layout.sides[side]
	if not sideLayout or not sideLayout.fountain then
		return nil, nil
	end
	if m.MapFracToWorld then
		local fx, _, fz = m.MapFracToWorld(sideLayout.fountain.x, sideLayout.fountain.z)
		return fx, fz
	end
	local mapW = (Game and Game.mapSizeX) or 8192
	local mapH = (Game and Game.mapSizeZ) or 8192
	return sideLayout.fountain.x * mapW, sideLayout.fountain.z * mapH
end

local function inFountainOrDead(teamID)
	if not isVisibleTeam(teamID) then
		return false
	end
	local comID = findLivingCommander(teamID)
	if not comID then
		-- Dead waiting to respawn: shopping allowed (just like LoL)
		return true
	end
	local m = state.moba
	if not m or not m.GetSideForTeam or not spGetUnitPosition then
		return false
	end
	local side = m.GetSideForTeam(teamID)
	if side ~= 0 and side ~= 1 then
		return false
	end
	local fx, fz = getFountainWorldPos(side)
	if not fx or not fz then
		return false
	end
	local ux, _, uz = spGetUnitPosition(comID)
	if not ux or not uz then
		return false
	end
	local baseRadius = (m.layout and tonumber(m.layout.fountainRadius)) or 460
	local shopRadius = baseRadius + (cfg.shopFountainBonusRadius or 80)
	local dx = ux - fx
	local dz = uz - fz
	return (dx * dx + dz * dz) <= (shopRadius * shopRadius)
end

local function ensureTeamInventory(teamID)
	local inv = state.teamItems[teamID]
	if not inv then
		inv = {}
		state.teamItems[teamID] = inv
	end
	return inv
end

local function publishTeamItems(teamID)
	if not spSetTeamRulesParam or not isVisibleTeam(teamID) then
		return
	end
	local inv = ensureTeamInventory(teamID)
	spSetTeamRulesParam(teamID, "moba_items", tableConcat(inv, ","), CONST.PUBLIC_PARAM)
end

local function updateTeamFountainParam(teamID)
	if not spSetTeamRulesParam or not isVisibleTeam(teamID) then
		return false
	end
	local val = inFountainOrDead(teamID) and 1 or 0
	if state.inFountainCache[teamID] ~= val then
		state.inFountainCache[teamID] = val
		spSetTeamRulesParam(teamID, "moba_in_fountain", val, CONST.PUBLIC_PARAM)
	end
	return val == 1
end

local function teamHasItem(teamID, itemId)
	local inv = state.teamItems[teamID]
	if not inv then
		return false
	end
	for i = 1, #inv do
		if inv[i] == itemId then
			return true
		end
	end
	return false
end

--------------------------------------------------------------------------------
-- Item Stat Aggregation & GG.UnitAttributes Application
--------------------------------------------------------------------------------
local function computeTeamAgg(teamID)
	local cached = state.teamAggCache[teamID]
	if cached then
		return cached
	end

	local inv = state.teamItems[teamID] or {}
	local caps = cfg.caps

	local speedBonus = 0
	local turnRateBonus = 0
	local damageBonus = 0
	local reloadMult = 1.0
	local healthBonus = 0
	local rangeBonus = 0
	local sightBonus = 0
	local hpRegen = 0
	local manaStorage = 0
	local manaRegen = 0
	local cdrMult = 1.0
	local lifesteal = 0
	local spellPowerBonus = 0
	local burst, shield
	local hasCloak = false
	local cloakCost = nil

	for i = 1, #inv do
		local item = cfg.items[inv[i]]
		local st = item and item.stats
		if st then
			speedBonus = speedBonus + (tonumber(st.speedBonus) or 0)
			turnRateBonus = turnRateBonus + (tonumber(st.turnRateBonus) or 0)
			damageBonus = damageBonus + (tonumber(st.damageBonus) or 0)
			healthBonus = healthBonus + (tonumber(st.healthBonus) or 0)
			rangeBonus = rangeBonus + (tonumber(st.rangeBonus) or 0)
			sightBonus = sightBonus + (tonumber(st.sightBonus) or 0)
			hpRegen = hpRegen + (tonumber(st.hpRegenFlat) or 0)
			manaStorage = manaStorage + (tonumber(st.manaStorageFlat) or 0)
			manaRegen = manaRegen + (tonumber(st.manaRegenFlat) or 0)
			lifesteal = lifesteal + (tonumber(st.lifestealPct) or 0)
			spellPowerBonus = spellPowerBonus + (st.spellPowerBonus or 0)
			if st.burstDamage then burst = st end
			if st.damageReduction then shield = st end

			local rm = tonumber(st.reloadMult)
			if rm and rm > 0 and rm ~= 1.0 then
				reloadMult = reloadMult * rm
			end
			local cm = tonumber(st.cdrMult)
			if cm and cm > 0 and cm ~= 1.0 then
				cdrMult = cdrMult * cm
			end
			if st.enableCloak then
				hasCloak = true
				local cc = tonumber(st.cloakCost) or 20
				if cloakCost == nil or cc < cloakCost then
					cloakCost = cc
				end
			end
		end
	end

	local agg = {
		speedMult = mathMin(caps.maxSpeedMult or 1.85, 1.0 + speedBonus),
		turnRateMult = mathMin(CONST.MAX_TURN_RATE_MULT, 1.0 + turnRateBonus),
		damageMult = mathMin(caps.maxDamageMult or 2.60, 1.0 + damageBonus),
		reloadMult = mathMax(caps.minReloadMult or 0.45, reloadMult),
		maxHealthMult = mathMin(caps.maxHealthMult or 2.80, 1.0 + healthBonus),
		rangeMult = mathMin(caps.maxRangeMult or 1.55, 1.0 + rangeBonus),
		sightBonus = sightBonus,
		hpRegen = hpRegen,
		manaStorage = manaStorage,
		manaRegen = manaRegen,
		cdrMult = mathMax(caps.minCdrMult or 0.55, cdrMult),
		lifesteal = mathMin(CONST.MAX_LIFESTEAL_PCT, lifesteal),
		spellPowerMult = 1 + spellPowerBonus,
		burst = burst,
		shield = shield,
		hasCloak = hasCloak,
		cloakCost = cloakCost or 20,
	}

	state.teamAggCache[teamID] = agg
	return agg
end

local function invalidateTeamAgg(teamID)
	state.teamAggCache[teamID] = nil
end

local function setUnitAttr(unitID, attr, mult)
	if GG and GG.UnitAttributes and GG.UnitAttributes.SetUnitModifier then
		pcall(GG.UnitAttributes.SetUnitModifier, unitID, attr, mult, CONST.SRC_ITEMS)
		return true
	end
	return false
end

local function setWeaponAttr(unitID, attr, mult, slot)
	if GG and GG.UnitAttributes and GG.UnitAttributes.SetUnitWeaponModifier and GG.UnitAttributes.WEAPON_ALL ~= nil then
		pcall(GG.UnitAttributes.SetUnitWeaponModifier, unitID, slot or GG.UnitAttributes.WEAPON_ALL, attr, mult, CONST.SRC_ITEMS)
		return true
	end
	return false
end

local function getTeamShopBonusManaStorage(teamID)
	if not isVisibleTeam(teamID) then
		return 0
	end
	local agg = computeTeamAgg(teamID)
	return agg.manaStorage or 0
end

local function getTeamAbilityHasteMult(teamID)
	if not isVisibleTeam(teamID) then
		return 1.0
	end
	local agg = computeTeamAgg(teamID)
	return agg.cdrMult or 1.0
end

local function getTeamSpellPowerMult(teamID)
	return isVisibleTeam(teamID) and computeTeamAgg(teamID).spellPowerMult or 1
end

local function getTeamItems(teamID)
	local out = {}
	local inv = state.teamItems[teamID]
	if inv then
		for i = 1, #inv do
			out[i] = inv[i]
		end
	end
	return out
end

local function syncTeamManaStorage(teamID, unitID)
	if not isVisibleTeam(teamID) or not spGetTeamResources or not spSetTeamResource then
		return
	end
	local newBonus = getTeamShopBonusManaStorage(teamID)

	-- When zzz_moba_champions is active, ApplyChampionAndItemsToUnit owns team energy
	-- storage (using GG.Moba.GetTeamShopBonusManaStorage) so we avoid double-applying deltas.
	local m = state.moba
	if m and type(m.ApplyChampionAndItemsToUnit) == "function" then
		state.appliedManaBonus[teamID] = newBonus
		return
	end

	local prevBonus = state.appliedManaBonus[teamID] or 0
	local delta = newBonus - prevBonus
	local _, curStorage = spGetTeamResources(teamID, "energy")
	curStorage = tonumber(curStorage) or CONST.BASE_MANA_STORAGE_FALLBACK

	-- Compute safety floor: Commander base storage + class bonus + shop bonus
	local baseComStorage = CONST.BASE_MANA_STORAGE_FALLBACK
	if unitID and isUnitAlive(unitID) and spGetUnitDefID and UnitDefs then
		local udID = spGetUnitDefID(unitID)
		local ud = udID and UnitDefs[udID]
		if ud and tonumber(ud.energyStorage) and tonumber(ud.energyStorage) > baseComStorage then
			baseComStorage = tonumber(ud.energyStorage)
		end
	end
	local cls = spGetTeamRulesParam and spGetTeamRulesParam(teamID, "moba_class") or nil
	local classBonus = cfg.classes[cls] and cfg.classes[cls].stats.manaStorageFlat or 0
	local floorStorage = baseComStorage + classBonus + newBonus

	if delta ~= 0 then
		local targetStorage = mathMax(CONST.BASE_MANA_STORAGE_FALLBACK, curStorage + delta)
		if delta > 0 and targetStorage < floorStorage then
			targetStorage = floorStorage
		end
		pcall(spSetTeamResource, teamID, "es", targetStorage)
		if delta > 0 and spAddTeamResource then
			spAddTeamResource(teamID, "energy", delta)
		end
	elseif newBonus > 0 and curStorage < floorStorage then
		pcall(spSetTeamResource, teamID, "es", floorStorage)
	end

	state.appliedManaBonus[teamID] = newBonus
end

local function applyCloakStateToUnit(unitID, teamID, agg, curFrame)
	if not isUnitAlive(unitID) then
		return
	end
	if agg.hasCloak then
		state.cloakAppliedUnits[unitID] = true
		if spSetUnitStealth then
			pcall(spSetUnitStealth, unitID, true)
		end
		local lastHit = state.lastCombatFrame[teamID] or -9999
		local outOfCombat = (curFrame - lastHit) >= CONST.CLOAK_COMBAT_DELAY_FRAMES
		local disabled = state.teamCloakDisabled[teamID] == true
		local inFountain = inFountainOrDead(teamID)
		local curMana = (spGetTeamResources and spGetTeamResources(teamID, "energy")) or 0
		local tickCost = (agg.cloakCost or 15) * (CONST.TICK_INTERVAL / CONST.SIM_FPS)

		if spSetUnitCloak then
			-- Mode 2 (script-forced cloak) avoids BAR's 100/1000 E/s engine cloak drain;
			-- zzz_moba_shop manages the exact 15 Mana/s upkeep cleanly and never cloaks inside own Fountain.
			if (not disabled) and (not inFountain) and outOfCombat and curMana >= tickCost then
				pcall(spSetUnitCloak, unitID, 2, CONST.CLOAK_DECLOAK_DIST)
			else
				pcall(spSetUnitCloak, unitID, 0)
			end
		end
	elseif state.cloakAppliedUnits[unitID] then
		state.cloakAppliedUnits[unitID] = nil
		if spSetUnitStealth then
			pcall(spSetUnitStealth, unitID, false)
		end
		if spSetUnitCloak then
			pcall(spSetUnitCloak, unitID, 0)
		end
	end
end

local function applyShopItemsToUnit(unitID, teamID)
	if not isUnitAlive(unitID) then
		return false
	end
	if teamID == nil and spGetUnitTeam then
		teamID = spGetUnitTeam(unitID)
	end
	if not isVisibleTeam(teamID) or not isCommanderUnit(unitID) then
		return false
	end

	state.applyInvocationCount = state.applyInvocationCount + 1
	local agg = computeTeamAgg(teamID)

	-- Compute losRadius multiplier for Sniper Optics (+150 sight radius)
	local losMult = nil
	if agg.sightBonus > 0 then
		local udID = spGetUnitDefID and spGetUnitDefID(unitID)
		local ud = udID and UnitDefs and UnitDefs[udID]
		local baseSight = (ud and tonumber(ud.sightDistance)) or 500
		losMult = mathMin(CONST.MAX_LOS_MULT, 1.0 + (agg.sightBonus / mathMax(300, baseSight)))
	end

	-- Apply aggregated unit & weapon modifiers under single source "moba_items".
	-- GG.UnitAttributes applies maxHealth on api_unit_attributes:GameFrame and
	-- automatically rescales current HP proportionally (health * newMax / oldMax).
	setUnitAttr(unitID, "speed", (agg.speedMult ~= 1.0) and agg.speedMult or nil)
	setUnitAttr(unitID, "turnRate", (agg.turnRateMult ~= 1.0) and agg.turnRateMult or nil)
	setUnitAttr(unitID, "maxHealth", (agg.maxHealthMult ~= 1.0) and agg.maxHealthMult or nil)
	setUnitAttr(unitID, "losRadius", losMult)

	setWeaponAttr(unitID, "damage", (agg.damageMult ~= 1.0) and agg.damageMult or nil)
	setWeaponAttr(unitID, "reloadTime", (agg.reloadMult ~= 1.0) and agg.reloadMult or nil)
	setWeaponAttr(unitID, "maxWeaponRange", (agg.rangeMult ~= 1.0) and agg.rangeMult or nil)

	-- Q/W use the ability timer. R uses a real engine weapon and needs
	-- its own modifier alongside any reload bonuses shared by all weapons.
	local defID = spGetUnitDefID and spGetUnitDefID(unitID)
	local def = defID and UnitDefs and UnitDefs[defID]
	for slot, weapon in ipairs(def and def.weapons or {}) do
		local wd = WeaponDefs and WeaponDefs[weapon.weaponDef]
		if wd and (wd.type == "DGun" or wd.manualFire) then
			setWeaponAttr(unitID, "reloadTime", (agg.cdrMult ~= 1.0) and agg.cdrMult or nil, slot)
		end
	end

	-- Update Phantom Cloak stealth/cloak & Arcane Reactor energy storage
	local curFrame = (spGetGameFrame and spGetGameFrame()) or 0
	applyCloakStateToUnit(unitID, teamID, agg, curFrame)
	syncTeamManaStorage(teamID, unitID)
	return true
end

local function refreshTeamStatsAfterShopChange(teamID)
	if not isVisibleTeam(teamID) then
		return
	end
	local comID = findLivingCommander(teamID)
	if comID then
		local m = state.moba
		local beforeCount = state.applyInvocationCount
		if m and type(m.ApplyChampionAndItemsToUnit) == "function" then
			pcall(m.ApplyChampionAndItemsToUnit, comID, teamID)
		end
		if state.applyInvocationCount == beforeCount then
			applyShopItemsToUnit(comID, teamID)
		end
	else
		-- Commander is currently dead: still keep team mana storage synchronized
		syncTeamManaStorage(teamID, nil)
	end
end

--------------------------------------------------------------------------------
-- Oracle Sweeper Ward Reveal & Destruction
--------------------------------------------------------------------------------
local function runSweeperPulseForTeam(teamID, comID, curFrame, spawnPingCeg)
	local m = state.moba
	if not m or not isUnitAlive(comID) or not spGetUnitPosition or not spGetUnitsInCylinder then
		return
	end
	local mySide = m.GetSideForTeam and m.GetSideForTeam(teamID)
	if mySide ~= 0 and mySide ~= 1 then
		return
	end

	local cx, cy, cz = spGetUnitPosition(comID)
	if not cx or not cz then
		return
	end
	if spawnPingCeg and spSpawnCEG then
		pcall(spSpawnCEG, "commander-levelup", cx, (cy or 0) + 12, cz)
	end

	local sweeperDef = cfg.items.oracle_sweeper
	local st = sweeperDef and sweeperDef.stats or {}
	local radius = tonumber(st.sweeperRadius) or 600
	local bounty = tonumber(st.wardKillBounty) or 30

	local nearby = spGetUnitsInCylinder(cx, cz, radius) or {}
	tableSort(nearby)
	local sweptCount = 0
	for i = 1, #nearby do
		local uid = nearby[i]
		if uid ~= comID and isUnitAlive(uid) then
			local udID = spGetUnitDefID and spGetUnitDefID(uid)
			local ud = udID and UnitDefs and UnitDefs[udID]
			if ud and ud.name == CONST.WARD_UNIT_NAME then
				local uTeam = spGetUnitTeam and spGetUnitTeam(uid)
				local uSide = uTeam and m.GetSideForTeam and m.GetSideForTeam(uTeam)
				if uTeam ~= nil and uTeam ~= teamID and uSide ~= mySide then
					local wx, wy, wz = spGetUnitPosition(uid)
					if spSetUnitAlwaysVisible then
						pcall(spSetUnitAlwaysVisible, uid, true)
					end
					if spSpawnCEG and wx and wz then
						pcall(spSpawnCEG, "commander-spawn", wx, (wy or 0) + 12, wz)
					end

					local metalBefore = (spGetTeamResources and spGetTeamResources(teamID, "metal")) or 0
					if spDestroyUnit then
						pcall(spDestroyUnit, uid, false, false, comID)
					end
					local metalAfter = (spGetTeamResources and spGetTeamResources(teamID, "metal")) or metalBefore

					-- zzz_moba_core awards ward bounty_metal (30) when attackerID resolves; top up if not already granted
					if (metalAfter - metalBefore) < (bounty - 1) then
						if m.GrantTeamBounty then
							m.GrantTeamBounty(teamID, bounty, 0)
						elseif spAddTeamResource then
							spAddTeamResource(teamID, "metal", bounty)
						end
					end

					sweptCount = sweptCount + 1
				end
			end
		end
	end

	if sweptCount > 0 then
		local totalGold = sweptCount * bounty
		local label = (sweptCount == 1) and "an enemy Stealth Ward" or (tostring(sweptCount) .. " enemy Stealth Wards")
		sendTeamNotice(teamID, "Oracle Sweeper revealed & destroyed " .. label .. " (+" .. tostring(totalGold) .. "g)!")
		if m.SendBanner then
			m.SendBanner(
				"info",
				"Enemy Ward Swept!",
				"Oracle Sweeper destroyed " .. label .. " (+" .. tostring(totalGold) .. "g)",
				mySide
			)
		end
	end
end

local function activateOracleSweeper(teamID, item, curFrame)
	local st = item and item.stats or {}
	local durationSec = st.sweeperDuration
	local endFrame = curFrame + mathFloor(durationSec * CONST.SIM_FPS + 0.5)
	state.sweeperEndFrame[teamID] = endFrame
	if spSetTeamRulesParam then
		spSetTeamRulesParam(teamID, "moba_sweeper_end_frame", endFrame, CONST.PUBLIC_PARAM)
	end

	local comID = findLivingCommander(teamID)
	if comID then
		runSweeperPulseForTeam(teamID, comID, curFrame, true)
	end
end

--------------------------------------------------------------------------------
-- Buy / Sell Execution (Shared by Player LuaMsg & AI Auto-Buy)
--------------------------------------------------------------------------------
local function purchaseItemForTeam(teamID, itemId)
	local item = cfg.items[itemId]
	if not item then
		return false, "Unknown shop item."
	end
	if not inFountainOrDead(teamID) then
		return false, "Return to the fountain to buy items."
	end

	local inv = ensureTeamInventory(teamID)
	local curFrame = (spGetGameFrame and spGetGameFrame()) or 0
	if item.consumable then
		if (state.sweeperEndFrame[teamID] or 0) > curFrame then
			return false, "Oracle Sweeper is already active."
		end
	elseif #inv >= cfg.shopMaxSlots then
		return false, "Inventory full. Sell an item first."
	elseif item.unique and teamHasItem(teamID, item.id) then
		return false, "You already own " .. item.name .. "."
	end

	local curGold = spGetTeamResources(teamID, "metal") or 0
	if curGold < item.cost or not spUseTeamResource(teamID, "metal", item.cost) then
		return false, "Not enough gold for " .. item.name .. "."
	end
	if state.moba.AdjustPendingRespawnGold then
		state.moba.AdjustPendingRespawnGold(teamID, -item.cost)
	end

	if item.consumable then
		activateOracleSweeper(teamID, item, curFrame)
	else
		inv[#inv + 1] = item.id
		invalidateTeamAgg(teamID)
		publishTeamItems(teamID)
		refreshTeamStatsAfterShopChange(teamID)
	end
	return true, "Purchased " .. item.name .. " (-" .. item.cost .. "g)."
end

local function sellItemForTeam(teamID, slotIndex, expectedId)
	if not inFountainOrDead(teamID) then
		return false, "Return to the fountain to sell items."
	end

	-- The inventory compacts after a sale. A repeated click must not sell
	-- the next item that moved into this slot during the round trip.
	local inv = ensureTeamInventory(teamID)
	local idx = tonumber(slotIndex)
	if not idx or not expectedId or inv[idx] ~= expectedId then
		return false, "Inventory changed. Select the item again."
	end

	local item = cfg.items[tableRemove(inv, idx)]
	local refund = mathFloor(item.cost * cfg.shopSellRefundRatio + 0.5)
	spAddTeamResource(teamID, "metal", refund)
	if state.moba.AdjustPendingRespawnGold then
		state.moba.AdjustPendingRespawnGold(teamID, refund)
	end
	if item.stats.enableCloak then
		state.teamCloakDisabled[teamID] = nil
	end

	invalidateTeamAgg(teamID)
	publishTeamItems(teamID)
	refreshTeamStatsAfterShopChange(teamID)
	return true, "Sold " .. item.name .. " (+" .. refund .. "g)."
end

--------------------------------------------------------------------------------
-- AI Bot Auto-Buying
--------------------------------------------------------------------------------
-- The bot uses the same check before recalling and at the fountain. A fixed
-- gold threshold can otherwise strand it in a recall loop late in its build.
local function getAffordableBotItem(teamID, gold)
	local inv = ensureTeamInventory(teamID)
	if gold < CONST.AI_MIN_GOLD or #inv >= cfg.shopMaxSlots then
		return nil
	end
	local cls = spGetTeamRulesParam and spGetTeamRulesParam(teamID, "moba_class")
	local path = cfg.botBuildPaths[cls] or cfg.botBuildPaths.marksman
	local owned = {}
	for i = 1, #inv do
		local id = inv[i]
		owned[id] = (owned[id] or 0) + 1
	end
	for i = 1, #path do
		local id = path[i]
		local item = cfg.items[id]
		if item and not item.consumable then
			-- Consume one planned copy per stackable item already owned.
			if (owned[id] or 0) > 0 then
				if not item.unique then
					owned[id] = owned[id] - 1
				end
			elseif gold >= item.cost then
				return id
			end
		end
	end
end

local function tryAiAutoBuy(teamID)
	if not isAiTeam(teamID) or not inFountainOrDead(teamID) then
		return false
	end
	local boughtAny = false
	for _ = 1, cfg.shopMaxSlots do
		local gold = (spGetTeamResources and spGetTeamResources(teamID, "metal")) or 0
		local id = getAffordableBotItem(teamID, gold)
		if not id or not purchaseItemForTeam(teamID, id) then
			break
		end
		boughtAny = true
	end
	return boughtAny
end

--------------------------------------------------------------------------------
-- GG.Moba Registration & Team Initialization
--------------------------------------------------------------------------------
local function refreshMobaRefs()
	local m = GG and GG.Moba or nil
	state.moba = m
	if m and m.active then
		if state.hookedMoba ~= m then
			state.hookedMoba = m
			m.ApplyShopItemsToUnit = applyShopItemsToUnit
			m.GetTeamItems = getTeamItems
			m.GetTeamSpellPowerMult = getTeamSpellPowerMult
			m.GetAffordableBotItem = getAffordableBotItem
			m.GetTeamAbilityHasteMult = getTeamAbilityHasteMult
			m.GetTeamShopBonusManaStorage = getTeamShopBonusManaStorage
		end
		return m
	end
	return nil
end

local function initVisibleTeamParams()
	if state.initializedTeams then
		return
	end
	local teams = getAllVisibleTeams()
	if #teams == 0 then
		return
	end
	state.initializedTeams = true
	for i = 1, #teams do
		local tid = teams[i]
		ensureTeamInventory(tid)
		publishTeamItems(tid)
		if spSetTeamRulesParam then
			spSetTeamRulesParam(tid, "moba_sweeper_end_frame", 0, CONST.PUBLIC_PARAM)
		end
		updateTeamFountainParam(tid)
	end
end

--------------------------------------------------------------------------------
-- Gadget Callins
--------------------------------------------------------------------------------
function gadget:Initialize()
	if not isMobaModeEnabled() then
		gadgetHandler:RemoveGadget(self)
		return
	end

	state.gaiaTeamID = (spGetGaiaTeamID and spGetGaiaTeamID()) or -1
	if gadgetHandler and gadgetHandler.RegisterAllowCommand and CONST.CMD_CLOAK ~= nil then
		gadgetHandler:RegisterAllowCommand(CONST.CMD_CLOAK)
	end
	state.active = true

	if refreshMobaRefs() then
		initVisibleTeamParams()
	end

	spEcho("[MOBA Shop] Initialized " .. #cfg.itemOrder .. " items, " .. cfg.shopMaxSlots .. " slots, AI auto-buy enabled")
end

function gadget:GameStart()
	if not state.active then
		return
	end
	if refreshMobaRefs() then
		initVisibleTeamParams()
	end
end

function gadget:RecvLuaMsg(msg, playerID)
	if not state.active or type(msg) ~= "string" then
		return
	end
	local isBuy = stringSub(msg, 1, 14) == "moba_shop_buy:"
	local isSell = (not isBuy) and (stringSub(msg, 1, 15) == "moba_shop_sell:")
	if not isBuy and not isSell then
		return
	end

	local m = refreshMobaRefs()
	if not m or m.gameOver then
		return
	end
	if not spGetPlayerInfo or playerID == nil then
		return
	end

	local _, _, spectator, teamID = spGetPlayerInfo(playerID, false)
	if spectator or teamID == nil or not isVisibleTeam(teamID) then
		return
	end

	local success, message
	if isBuy then
		success, message = purchaseItemForTeam(teamID, stringSub(msg, 15))
	else
		local slot, id = msg:match("^moba_shop_sell:(%d+):([a-z_]+)$")
		success, message = sellItemForTeam(teamID, slot, id)
	end
	local visibility = { allied = true }
	spSetTeamRulesParam(teamID, "moba_shop_feedback", message, visibility)
	spSetTeamRulesParam(teamID, "moba_shop_success", success and 1 or 0, visibility)
	spSetTeamRulesParam(teamID, "moba_shop_feedback_frame", spGetGameFrame(), visibility)
	sendTeamNotice(teamID, message)
end

function gadget:AllowCommand(unitID, unitDefID, unitTeam, cmdID, cmdParams, cmdOptions)
	if not state.active or cmdID ~= CONST.CMD_CLOAK then
		return true
	end
	if not isVisibleTeam(unitTeam) or not isCommanderUnit(unitID) then
		return true
	end
	local agg = computeTeamAgg(unitTeam)
	if agg.hasCloak then
		local wantEnable = (type(cmdParams) == "table" and cmdParams[1] ~= 0)
		state.teamCloakDisabled[unitTeam] = not wantEnable
		local curFrame = (spGetGameFrame and spGetGameFrame()) or 0
		applyCloakStateToUnit(unitID, unitTeam, agg, curFrame)
		return false
	end
	-- Keep BAR cloak controls for stock commanders in standard mode. The
	-- free engine toggle on a champion must never bypass the item or its cost.
	local ud = unitDefID and UnitDefs and UnitDefs[unitDefID]
	local opts = spGetModOptions() or {}
	return opts.moba_commander_mode == "standard" and not (ud and ud.customParams and ud.customParams.moba_class_commander)
end

function gadget:UnitCreated(unitID, unitDefID, unitTeam)
	if not state.active or not refreshMobaRefs() then
		return
	end
	if not isVisibleTeam(unitTeam) then
		return
	end
	local ud = unitDefID and UnitDefs and UnitDefs[unitDefID]
	if not isCommanderUnitDef(ud) then
		return
	end

	local curFrame = (spGetGameFrame and spGetGameFrame()) or 0
	local boughtOnRespawn = false
	-- AI respawn auto-buy (skip initial spawn & mid-fight evolutions)
	if state.aiPendingRespawnBuy[unitTeam] and (not isEvolvingUnit(unitID)) and curFrame > 60 then
		state.aiPendingRespawnBuy[unitTeam] = nil
		boughtOnRespawn = tryAiAutoBuy(unitTeam)
	end

	local inv = state.teamItems[unitTeam]
	if (not boughtOnRespawn) and inv and #inv > 0 then
		local m = state.moba
		if m and type(m.ApplyChampionAndItemsToUnit) == "function" then
			pcall(m.ApplyChampionAndItemsToUnit, unitID, unitTeam)
		else
			applyShopItemsToUnit(unitID, unitTeam)
		end
	end
end

-- Modify the original hit once. A separate damage event would trigger
-- lifesteal, recall interrupts and other hit effects a second time.
function gadget:UnitPreDamaged(unitID, unitDefID, unitTeam, damage, paralyzer, weaponDefID, projectileID, attackerID, attackerDefID, attackerTeam)
	local m = state.moba
	if not state.active or not m or m.gameOver or paralyzer or not damage or damage <= 0
		or not isVisibleTeam(unitTeam) or not isCommanderUnit(unitID) then
		return damage
	end

	if attackerID and weaponDefID and attackerTeam ~= unitTeam and isVisibleTeam(attackerTeam) then
		local burst = computeTeamAgg(attackerTeam).burst
		local def = burst and attackerDefID and UnitDefs[attackerDefID]
		local primary = def and def.weapons and def.weapons[1]
		if primary and primary.weaponDef == weaponDefID and isCommanderUnit(attackerID)
			and not (spAreTeamsAllied and spAreTeamsAllied(attackerTeam, unitTeam))
			and not (m.GetSideForTeam and m.GetSideForTeam(attackerTeam) == m.GetSideForTeam(unitTeam)) then
			local frame = spGetGameFrame()
			if frame >= (state.emberReadyFrame[attackerTeam] or 0) then
				damage = damage + burst.burstDamage
				local ready = frame + burst.burstCooldown * CONST.SIM_FPS
				state.emberReadyFrame[attackerTeam] = ready
				spSetTeamRulesParam(attackerTeam, "moba_ember_ready_frame", ready, CONST.PUBLIC_PARAM)
			end
		end
	end

	local shield = computeTeamAgg(unitTeam).shield
	if shield then
		local hp, maxHp = spGetUnitHealth(unitID)
		local low = hp and maxHp and hp < maxHp * shield.lowHpThreshold
		damage = damage * (1 - (low and shield.lowHpReduction or shield.damageReduction))
	end
	return damage
end

function gadget:UnitDamaged(unitID, unitDefID, unitTeam, damage, paralyzer, weaponDefID, projectileID, attackerID, attackerDefID, attackerTeam)
	if not state.active or damage == nil or damage <= 0 then
		return
	end
	local m = refreshMobaRefs()
	if not m or m.gameOver then
		return
	end

	local curFrame = (spGetGameFrame and spGetGameFrame()) or 0

	-- Combat breaks Phantom Cloak stealth for both victim and attacker Commanders
	if isVisibleTeam(unitTeam) and state.cloakAppliedUnits[unitID] then
		state.lastCombatFrame[unitTeam] = curFrame
		if spSetUnitCloak then
			pcall(spSetUnitCloak, unitID, 0)
		end
	end
	if attackerID and isVisibleTeam(attackerTeam) and state.cloakAppliedUnits[attackerID] then
		state.lastCombatFrame[attackerTeam] = curFrame
		if spSetUnitCloak then
			pcall(spSetUnitCloak, attackerID, 0)
		end
	end

	-- Nano-Siphon lifesteal on non-paralyzer enemy/neutral hits
	if paralyzer or not attackerID or attackerID == unitID then
		return
	end
	if not isVisibleTeam(attackerTeam) then
		return
	end
	local agg = computeTeamAgg(attackerTeam)
	if agg.lifesteal <= 0 then
		return
	end
	if not isUnitAlive(attackerID) or not isCommanderUnit(attackerID) then
		return
	end
	if unitTeam == attackerTeam then
		return
	end
	if spAreTeamsAllied and unitTeam ~= nil and spAreTeamsAllied(attackerTeam, unitTeam) then
		return
	end
	if m.GetSideForTeam and unitTeam ~= nil then
		local atkSide = m.GetSideForTeam(attackerTeam)
		local vicSide = m.GetSideForTeam(unitTeam)
		if atkSide ~= nil and vicSide ~= nil and atkSide == vicSide then
			return
		end
	end

	if spGetUnitHealth and spSetUnitHealth then
		local hp, maxHp = spGetUnitHealth(attackerID)
		if hp and maxHp and maxHp > 0 and hp < maxHp then
			local perHitCap = mathMax(CONST.LIFESTEAL_MIN_CAP, maxHp * CONST.LIFESTEAL_MAX_FRAC_PER_HIT)
			local target = UnitDefs[unitDefID]
			local laneMinion = target and target.customParams and target.customParams.moba_minion_type
			local heal = mathMin(damage * agg.lifesteal * (laneMinion and 0.5 or 1), perHitCap)
			if heal > 0.1 then
				pcall(spSetUnitHealth, attackerID, mathMin(maxHp, hp + heal))
			end
		end
	end
end

function gadget:UnitDestroyed(unitID, unitDefID, unitTeam, attackerID, attackerDefID, attackerTeam)
	if not state.active then
		return
	end
	state.cloakAppliedUnits[unitID] = nil

	if not isVisibleTeam(unitTeam) or isEvolvingUnit(unitID) then
		return
	end
	local ud = unitDefID and UnitDefs and UnitDefs[unitDefID]
	if isCommanderUnitDef(ud) then
		state.lastCombatFrame[unitTeam] = nil
		if isAiTeam(unitTeam) then
			state.aiPendingRespawnBuy[unitTeam] = true
		end
	end
end

function gadget:GameFrame(frame)
	if not state.active then
		return
	end
	local m = refreshMobaRefs()
	if not m then
		return
	end
	if not state.initializedTeams and frame >= 1 then
		initVisibleTeamParams()
	end
	if m.gameOver then
		return
	end

	if frame > 0 and (frame % CONST.TICK_INTERVAL == 0) then
		local dt = CONST.TICK_INTERVAL / CONST.SIM_FPS -- 0.5 seconds
		local teams = getAllVisibleTeams()
		local spawnPing = (frame % CONST.SWEEPER_PING_INTERVAL == 0)

		for i = 1, #teams do
			local tid = teams[i]
			updateTeamFountainParam(tid)

			local agg = computeTeamAgg(tid)
			local comID = findLivingCommander(tid)

			if comID then
				-- Passive regeneration from Titan Plating and Field Kit
				if agg.hpRegen > 0 and spGetUnitHealth and spSetUnitHealth then
					local hp, maxHp = spGetUnitHealth(comID)
					if hp and maxHp and maxHp > 0 and hp < maxHp then
						pcall(spSetUnitHealth, comID, mathMin(maxHp, hp + agg.hpRegen * dt))
					end
				end

				-- Arcane Reactor passive Mana regeneration (+25 Mana/s = +12.5 Energy per 0.5s)
				if agg.manaRegen > 0 and spAddTeamResource then
					spAddTeamResource(tid, "energy", agg.manaRegen * dt)
				end

				-- Phantom Cloak tactical stealth & 15 Mana/s upkeep while cloaked
				if agg.hasCloak then
					local tickCost = (agg.cloakCost or 20) * dt
					local isCloaked = spGetUnitIsCloaked and spGetUnitIsCloaked(comID)
					if isCloaked then
						local curMana = (spGetTeamResources and spGetTeamResources(tid, "energy")) or 0
						if curMana >= tickCost then
							if spUseTeamResource then
								spUseTeamResource(tid, "energy", tickCost)
							end
						elseif spSetUnitCloak then
							pcall(spSetUnitCloak, comID, 0)
						end
					end
					applyCloakStateToUnit(comID, tid, agg, frame)
				end
			end

			-- Oracle Sweeper active lens pulse & expiration
			local sweepEnd = state.sweeperEndFrame[tid]
			if sweepEnd then
				if frame >= sweepEnd then
					state.sweeperEndFrame[tid] = nil
					if spSetTeamRulesParam then
						spSetTeamRulesParam(tid, "moba_sweeper_end_frame", 0, CONST.PUBLIC_PARAM)
					end
				elseif comID then
					runSweeperPulseForTeam(tid, comID, frame, spawnPing)
				end
			end
		end
	end

	-- AI bot auto-buying at the fountain or while waiting to respawn
	if frame > 0 and (frame % CONST.AI_BUY_INTERVAL == 0) then
		local teams = getAllVisibleTeams()
		for i = 1, #teams do
			tryAiAutoBuy(teams[i])
		end
	end
end

function gadget:Shutdown()
	local hm = state.hookedMoba
	if hm and GG and GG.Moba == hm then
		if hm.ApplyShopItemsToUnit == applyShopItemsToUnit then
			hm.ApplyShopItemsToUnit = nil
		end
		if hm.GetAffordableBotItem == getAffordableBotItem then
			hm.GetAffordableBotItem = nil
		end
		if hm.GetTeamSpellPowerMult == getTeamSpellPowerMult then
			hm.GetTeamSpellPowerMult = nil
		end
		if hm.GetTeamItems == getTeamItems then
			hm.GetTeamItems = nil
		end
		if hm.GetTeamAbilityHasteMult == getTeamAbilityHasteMult then
			hm.GetTeamAbilityHasteMult = nil
		end
		if hm.GetTeamShopBonusManaStorage == getTeamShopBonusManaStorage then
			hm.GetTeamShopBonusManaStorage = nil
		end
	end
	state.hookedMoba = nil
end
