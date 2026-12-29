function gadget:GetInfo()
	return {
		name = "MOBA Fountain Item Shop",
		desc = "Fountain 6-slot Item Shop (Metal=Gold, Energy=Mana), GG.UnitAttributes aggregation, Nano-Siphon lifesteal, Phantom Cloak, Oracle Sweeper ward reveal, and AI bot auto-buying.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = 25,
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
local mathAbs = math.abs
local tableConcat = table.concat
local tableRemove = table.remove
local tableSort = table.sort
local stringSub = string.sub
local stringGsub = string.gsub

--------------------------------------------------------------------------------
-- Constants & Fallback Configuration
--------------------------------------------------------------------------------
local CONST = {
	SIM_FPS = 30,
	PUBLIC_PARAM = { public = true },
	SRC_ITEMS = "moba_items",
	WARD_UNIT_NAME = "zzz_moba_ward",
	TICK_INTERVAL = 15, -- 0.5s regen, sweeper, fountain & cloak tick
	AI_BUY_INTERVAL = 90, -- 3s @ 30fps (early-exits immediately if not in Fountain or < 350g)
	AI_MIN_GOLD = 350,
	SWEEPER_MIN_DURATION_SEC = 45,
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

local DEFAULT_CFG = {
	shopMaxSlots = 6,
	shopSellRefundRatio = 0.70,
	shopFountainBonusRadius = 80,
	caps = {
		maxSpeedMult = 1.85,
		minReloadMult = 0.48,
		maxDamageMult = 2.40,
		maxRangeMult = 1.45,
		maxHealthMult = 2.60,
		minCdrMult = 0.55,
	},
	classes = {
		marksman = { stats = { manaStorageFlat = 0 } },
		juggernaut = { stats = { manaStorageFlat = 0 } },
		mage = { stats = { manaStorageFlat = 450 } },
		support = { stats = { manaStorageFlat = 0 } },
	},
	items = {
		boots_swift = {
			id = "boots_swift",
			name = "Strider Boots",
			cost = 350,
			unique = true,
			consumable = false,
			stats = {
				speedBonus = 0.22,
				turnRateBonus = 0.25,
			},
		},
		infinity_core = {
			id = "infinity_core",
			name = "Infinity Core",
			cost = 1050,
			unique = false,
			consumable = false,
			stats = {
				damageBonus = 0.28,
			},
		},
		rapid_coil = {
			id = "rapid_coil",
			name = "Rapid-Fire Coil",
			cost = 950,
			unique = false,
			consumable = false,
			stats = {
				reloadMult = 0.80,
			},
		},
		titan_plate = {
			id = "titan_plate",
			name = "Titan Plating",
			cost = 950,
			unique = false,
			consumable = false,
			stats = {
				healthBonus = 0.35,
				hpRegenFlat = 18,
			},
		},
		mana_reactor = {
			id = "mana_reactor",
			name = "Arcane Reactor",
			cost = 800,
			unique = false,
			consumable = false,
			stats = {
				manaStorageFlat = 600,
				manaRegenFlat = 25,
				cdrMult = 0.82,
			},
		},
		siege_optics = {
			id = "siege_optics",
			name = "Sniper Optics",
			cost = 1100,
			unique = true,
			consumable = false,
			stats = {
				rangeBonus = 0.20,
				sightBonus = 150,
			},
		},
		vampiric_siphon = {
			id = "vampiric_siphon",
			name = "Nano-Siphon",
			cost = 1000,
			unique = true,
			consumable = false,
			stats = {
				damageBonus = 0.12,
				lifestealPct = 0.15,
			},
		},
		aegis_cloak = {
			id = "aegis_cloak",
			name = "Phantom Cloak",
			cost = 850,
			unique = true,
			consumable = false,
			stats = {
				speedBonus = 0.15,
				enableCloak = true,
				cloakCost = 20,
			},
		},
		oracle_sweeper = {
			id = "oracle_sweeper",
			name = "Oracle Sweeper",
			cost = 100,
			unique = false,
			consumable = true,
			stats = {
				sweeperDuration = 45.0,
				sweeperRadius = 600,
				wardKillBounty = 30,
			},
		},
	},
	botBuildPaths = {
		marksman = { "boots_swift", "infinity_core", "rapid_coil", "siege_optics", "vampiric_siphon", "infinity_core" },
		juggernaut = { "boots_swift", "titan_plate", "vampiric_siphon", "titan_plate", "aegis_cloak", "infinity_core" },
		mage = { "boots_swift", "mana_reactor", "infinity_core", "rapid_coil", "mana_reactor", "aegis_cloak" },
		support = { "boots_swift", "mana_reactor", "titan_plate", "aegis_cloak", "siege_optics", "titan_plate" },
		default = { "boots_swift", "titan_plate", "infinity_core", "rapid_coil", "vampiric_siphon", "siege_optics" },
	},
}

--------------------------------------------------------------------------------
-- Runtime State (kept in a single table to stay well under Lua 5.1 local cap)
--------------------------------------------------------------------------------
local state = {
	active = false,
	initializedTeams = false,
	gaiaTeamID = -1,
	moba = nil,
	hookedMoba = nil,
	cfg = DEFAULT_CFG,
	itemsById = {},
	caps = {},
	botBuildPaths = {},
	classManaStorage = {},
	teamItems = {}, -- [teamID] = { "boots_swift", ... }
	teamAggCache = {}, -- [teamID] = aggregated stats table
	inFountainCache = {}, -- [teamID] = 0 | 1
	sweeperEndFrame = {}, -- [teamID] = frame
	appliedManaBonus = {}, -- [teamID] = number
	pendingPreApplyStorage = {}, -- [teamID] = number (temporary during buy/sell)
	cloakAppliedUnits = {}, -- [unitID] = true
	teamCloakDisabled = {}, -- [teamID] = boolean
	lastCombatFrame = {}, -- [unitID] = frame
	aiPendingRespawnBuy = {}, -- [teamID] = true
	applyInvocationCount = 0,
}

--------------------------------------------------------------------------------
-- Config Normalization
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

local function copyTableShallow(src)
	local out = {}
	if type(src) == "table" then
		for k, v in pairs(src) do
			out[k] = v
		end
	end
	return out
end

local function normalizeItemDef(fallbackDef, loadedDef)
	local base = fallbackDef or {}
	local src = (type(loadedDef) == "table") and loadedDef or {}
	local baseStats = (type(base.stats) == "table") and base.stats or {}
	local srcStats = (type(src.stats) == "table") and src.stats
		or (type(src.modifiers) == "table" and src.modifiers)
		or {}

	local mergedStats = copyTableShallow(baseStats)
	for k, v in pairs(srcStats) do
		mergedStats[k] = v
	end

	-- Support sweeper duration floor (45s so a Commander buying in Fountain can reach river/jungle)
	if (src.id or base.id) == "oracle_sweeper" then
		local dur = tonumber(mergedStats.sweeperDuration) or CONST.SWEEPER_MIN_DURATION_SEC
		mergedStats.sweeperDuration = mathMax(CONST.SWEEPER_MIN_DURATION_SEC, dur)
		mergedStats.sweeperRadius = tonumber(mergedStats.sweeperRadius) or 600
		mergedStats.wardKillBounty = tonumber(mergedStats.wardKillBounty) or 30
	end

	local isUnique = (base.unique == true)
	if src.unique ~= nil then
		isUnique = (src.unique == true)
	end
	local isConsumable = (base.consumable == true)
	if src.consumable ~= nil then
		isConsumable = (src.consumable == true)
	end

	return {
		id = tostring(src.id or base.id or ""),
		name = tostring(src.name or base.name or src.id or base.id or "Item"),
		cost = mathMax(0, mathFloor((tonumber(src.cost) or tonumber(base.cost) or 0) + 0.5)),
		unique = isUnique,
		consumable = isConsumable,
		stats = mergedStats,
	}
end

local function loadShopConfig()
	local loaded = nil
	if VFS and VFS.Include then
		local ok, res = pcall(VFS.Include, "luarules/configs/moba_champions_and_items.lua")
		if ok and type(res) == "table" then
			loaded = res
		elseif not ok then
			spEcho("[MOBA Shop] Config fallback active (moba_champions_and_items.lua unavailable): " .. tostring(res))
		end
	end

	local mergedCfg = {
		shopMaxSlots = (loaded and tonumber(loaded.shopMaxSlots)) or DEFAULT_CFG.shopMaxSlots,
		shopSellRefundRatio = (loaded and tonumber(loaded.shopSellRefundRatio)) or DEFAULT_CFG.shopSellRefundRatio,
		shopFountainBonusRadius = (loaded and tonumber(loaded.shopFountainBonusRadius)) or DEFAULT_CFG.shopFountainBonusRadius,
	}

	local caps = copyTableShallow(DEFAULT_CFG.caps)
	if loaded and type(loaded.caps) == "table" then
		for k, v in pairs(loaded.caps) do
			if tonumber(v) then
				caps[k] = tonumber(v)
			end
		end
	end

	local itemsById = {}
	for itemId, def in pairs(DEFAULT_CFG.items) do
		local loadedDef = loaded and type(loaded.items) == "table" and loaded.items[itemId] or nil
		itemsById[itemId] = normalizeItemDef(def, loadedDef)
	end
	if loaded and type(loaded.items) == "table" then
		local itemKeys = sortedKeys(loaded.items)
		for i = 1, #itemKeys do
			local key = itemKeys[i]
			local loadedDef = loaded.items[key]
			if type(loadedDef) == "table" then
				local itemId = tostring(loadedDef.id or key)
				if itemId ~= "" and not itemsById[itemId] then
					itemsById[itemId] = normalizeItemDef(nil, loadedDef)
				end
			end
		end
	end

	local botBuildPaths = {}
	for cls, path in pairs(DEFAULT_CFG.botBuildPaths) do
		botBuildPaths[cls] = copyTableShallow(path)
	end
	if loaded and type(loaded.botBuildPaths) == "table" then
		for cls, path in pairs(loaded.botBuildPaths) do
			if type(path) == "table" and #path > 0 then
				botBuildPaths[cls] = copyTableShallow(path)
			end
		end
	end

	local classManaStorage = {}
	for cls, def in pairs(DEFAULT_CFG.classes) do
		classManaStorage[cls] = (def.stats and tonumber(def.stats.manaStorageFlat)) or 0
	end
	if loaded and type(loaded.classes) == "table" then
		for cls, def in pairs(loaded.classes) do
			if type(def) == "table" and type(def.stats) == "table" then
				classManaStorage[cls] = tonumber(def.stats.manaStorageFlat) or classManaStorage[cls] or 0
			end
		end
	end

	state.cfg = mergedCfg
	state.caps = caps
	state.itemsById = itemsById
	state.botBuildPaths = botBuildPaths
	state.classManaStorage = classManaStorage
end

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
	local shopRadius = baseRadius + (state.cfg.shopFountainBonusRadius or 80)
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
	local caps = state.caps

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
	local hasCloak = false
	local cloakCost = nil

	for i = 1, #inv do
		local item = state.itemsById[inv[i]]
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
		state.pendingPreApplyStorage[teamID] = nil
		return
	end

	local prevBonus = state.appliedManaBonus[teamID] or 0
	local delta = newBonus - prevBonus
	local _, curStorage = spGetTeamResources(teamID, "energy")
	curStorage = tonumber(curStorage) or CONST.BASE_MANA_STORAGE_FALLBACK
	state.pendingPreApplyStorage[teamID] = nil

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
	local classBonus = (type(cls) == "string" and state.classManaStorage[cls]) or 0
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
		local lastHit = state.lastCombatFrame[unitID] or -9999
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
	local def = defID and UnitDefs[defID]
	for slot, weapon in ipairs(def and def.weapons or {}) do
		local wd = WeaponDefs[weapon.weaponDef]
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
	if spGetTeamResources then
		local _, preStorage = spGetTeamResources(teamID, "energy")
		state.pendingPreApplyStorage[teamID] = tonumber(preStorage) or CONST.BASE_MANA_STORAGE_FALLBACK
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

	local sweeperDef = state.itemsById.oracle_sweeper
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
	local durationSec = mathMax(CONST.SWEEPER_MIN_DURATION_SEC, tonumber(st.sweeperDuration) or CONST.SWEEPER_MIN_DURATION_SEC)
	local endFrame = curFrame + mathFloor(durationSec * CONST.SIM_FPS + 0.5)
	state.sweeperEndFrame[teamID] = endFrame
	if spSetTeamRulesParam then
		spSetTeamRulesParam(teamID, "moba_sweeper_end_frame", endFrame, CONST.PUBLIC_PARAM)
	end

	local comID = findLivingCommander(teamID)
	if comID then
		runSweeperPulseForTeam(teamID, comID, curFrame, true)
	end

	sendTeamNotice(
		teamID,
		"Oracle Sweeper active for "
			.. tostring(mathFloor(durationSec))
			.. "s! Enemy wards within "
			.. tostring(tonumber(st.sweeperRadius) or 600)
			.. " elmos will be revealed & destroyed (+"
			.. tostring(tonumber(st.wardKillBounty) or 30)
			.. "g)."
	)
end

--------------------------------------------------------------------------------
-- Buy / Sell Execution (Shared by Player LuaMsg & AI Auto-Buy)
--------------------------------------------------------------------------------
local function purchaseItemForTeam(teamID, itemId, silent)
	if not isVisibleTeam(teamID) then
		return false
	end
	local item = state.itemsById[itemId]
	if not item then
		if not silent then
			sendTeamNotice(teamID, "Unknown shop item: " .. tostring(itemId))
		end
		return false
	end

	if not inFountainOrDead(teamID) then
		if not silent then
			sendTeamNotice(teamID, "Return to Fountain (B — Recall) to shop!")
		end
		return false
	end

	local inv = ensureTeamInventory(teamID)
	local maxSlots = state.cfg.shopMaxSlots or 6
	if not item.consumable then
		if #inv >= maxSlots then
			if not silent then
				sendTeamNotice(teamID, "Inventory full (" .. tostring(maxSlots) .. "/" .. tostring(maxSlots) .. " slots). Sell an item first.")
			end
			return false
		end
		if item.unique and teamHasItem(teamID, item.id) then
			if not silent then
				sendTeamNotice(teamID, item.name .. " is Unique (already owned).")
			end
			return false
		end
	end

	local curGold = (spGetTeamResources and spGetTeamResources(teamID, "metal")) or 0
	if curGold < item.cost then
		if not silent then
			sendTeamNotice(teamID, "Not enough Gold for " .. item.name .. " (" .. tostring(mathFloor(curGold)) .. "g / " .. tostring(item.cost) .. "g).")
		end
		return false
	end

	if item.cost > 0 then
		if not spUseTeamResource then
			return false
		end
		local okSpend = spUseTeamResource(teamID, "metal", item.cost)
		if okSpend == false then
			return false
		end
		if state.moba and type(state.moba.AdjustPendingRespawnGold) == "function" then
			state.moba.AdjustPendingRespawnGold(teamID, -item.cost)
		end
	end

	local curFrame = (spGetGameFrame and spGetGameFrame()) or 0
	if item.consumable then
		if item.id == "oracle_sweeper" then
			activateOracleSweeper(teamID, item, curFrame)
		end
		return true
	end

	inv[#inv + 1] = item.id
	invalidateTeamAgg(teamID)
	publishTeamItems(teamID)
	refreshTeamStatsAfterShopChange(teamID)

	if not silent then
		sendTeamNotice(teamID, "Purchased " .. item.name .. " (-" .. tostring(item.cost) .. "g).")
	end
	return true
end

local function sellItemForTeam(teamID, slotIndex)
	if not isVisibleTeam(teamID) then
		return false
	end
	if not inFountainOrDead(teamID) then
		sendTeamNotice(teamID, "Return to Fountain (B — Recall) to shop!")
		return false
	end

	local inv = ensureTeamInventory(teamID)
	local idx = tonumber(slotIndex)
	if not idx or idx ~= mathFloor(idx) or idx < 1 or idx > #inv then
		sendTeamNotice(teamID, "Invalid item slot.")
		return false
	end

	local removedId = tableRemove(inv, idx)
	local item = state.itemsById[removedId]
	local refundRatio = state.cfg.shopSellRefundRatio or 0.70
	local refund = mathFloor(((item and item.cost) or 0) * refundRatio)

	if refund > 0 and spAddTeamResource then
		spAddTeamResource(teamID, "metal", refund)
		if state.moba and type(state.moba.AdjustPendingRespawnGold) == "function" then
			state.moba.AdjustPendingRespawnGold(teamID, refund)
		end
	end

	invalidateTeamAgg(teamID)
	publishTeamItems(teamID)
	refreshTeamStatsAfterShopChange(teamID)

	sendTeamNotice(teamID, "Sold " .. tostring((item and item.name) or removedId) .. " (+" .. tostring(refund) .. "g).")
	return true
end

--------------------------------------------------------------------------------
-- AI Bot Auto-Buying
--------------------------------------------------------------------------------
-- The bot uses the same check before recalling and at the fountain. A fixed
-- gold threshold can otherwise strand it in a recall loop late in its build.
local function getAffordableBotItem(teamID, gold)
	local inv = ensureTeamInventory(teamID)
	if gold < CONST.AI_MIN_GOLD or #inv >= state.cfg.shopMaxSlots then
		return nil
	end
	local cls = spGetTeamRulesParam and spGetTeamRulesParam(teamID, "moba_class")
	local path = state.botBuildPaths[cls] or state.botBuildPaths.default
	local owned = {}
	for i = 1, #inv do
		local id = inv[i]
		owned[id] = (owned[id] or 0) + 1
	end
	for i = 1, #path do
		local id = path[i]
		local item = state.itemsById[id]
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
	for _ = 1, state.cfg.shopMaxSlots do
		local gold = (spGetTeamResources and spGetTeamResources(teamID, "metal")) or 0
		local id = getAffordableBotItem(teamID, gold)
		if not id or not purchaseItemForTeam(teamID, id, true) then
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
	loadShopConfig()
	if gadgetHandler and gadgetHandler.RegisterAllowCommand and CONST.CMD_CLOAK ~= nil then
		gadgetHandler:RegisterAllowCommand(CONST.CMD_CLOAK)
	end
	state.active = true

	if refreshMobaRefs() then
		initVisibleTeamParams()
	end

	spEcho("[MOBA Shop] Initialized (9 items, 6 slots, 70% sell refund, 45s Oracle Sweeper, AI auto-buy enabled)")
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

	if isBuy then
		local itemId = stringGsub(stringSub(msg, 15), "^%s*(.-)%s*$", "%1")
		purchaseItemForTeam(teamID, itemId, false)
	else
		local slotStr = stringGsub(stringSub(msg, 16), "^%s*(.-)%s*$", "%1")
		sellItemForTeam(teamID, slotStr)
	end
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
	end
	return true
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
		state.lastCombatFrame[unitID] = curFrame
		if spSetUnitCloak then
			pcall(spSetUnitCloak, unitID, 0)
		end
	end
	if attackerID and isVisibleTeam(attackerTeam) and state.cloakAppliedUnits[attackerID] then
		state.lastCombatFrame[attackerID] = curFrame
		if spSetUnitCloak then
			pcall(spSetUnitCloak, attackerID, 0)
		end
	end

	-- Nano-Siphon (vampiric_siphon) 15% Lifesteal on non-paralyzer enemy/neutral hits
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
			local heal = mathMin(damage * agg.lifesteal, perHitCap)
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
	state.lastCombatFrame[unitID] = nil
	state.cloakAppliedUnits[unitID] = nil

	if not isVisibleTeam(unitTeam) or isEvolvingUnit(unitID) then
		return
	end
	local ud = unitDefID and UnitDefs and UnitDefs[unitDefID]
	if isCommanderUnitDef(ud) and isAiTeam(unitTeam) then
		state.aiPendingRespawnBuy[unitTeam] = true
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
				-- Titan Plating passive HP regeneration (+18 HP/s = +9 HP per 0.5s)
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
