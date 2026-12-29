-- =============================================================================
-- Apex Construction Mech — Per-Faction Dynamic Build Options Gadget
-- =============================================================================
--
-- Grants each team's `zzz_eco_t3_constructor` the T2/T3 build list matching
-- that team's faction (`armack` for Armada, `corack` for Cortex, `legack` for
-- Legion) via `GG.DynamicBuildOptions.Add(optDefID, t3ConDefID, nil, teamID)`.
--
-- The static UnitDef seeds `buildoptions = { "armfus" }` so BAR's LuaUI build
-- menu configs (`unit_buildmenu_config.lua`) register `zzz_eco_t3_constructor`
-- in `isBuilder[unitDefID]` (which checks `unitDef.buildOptions[1]`). Non-Armada
-- teams have that static seed explicitly stripped via `GG.DynamicBuildOptions.Remove`.
--
-- Custom `zzz_*` build options added by `zzz_mutator_buildoptions.lua` are
-- preserved when a team's faction is refined after frame 0 (e.g. Random side).
--
-- Strict Lua 5.1 compatible & replay-sync safe (no math.random).
-- =============================================================================

local gadget = gadget

function gadget:GetInfo()
	return {
		name = "Apex Construction Mech Faction Build Options",
		desc = "Populates zzz_eco_t3_constructor with each team's faction T2/T3 structure build list (armack/corack/legack)",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = 2,
		enabled = true,
	}
end

if not gadgetHandler:IsSyncedCode() then
	return false
end

local T3_CON_NAME = "zzz_eco_t3_constructor"
local STATIC_SEED_UNIT = "armfus"
local DEFAULT_FACTION = "arm"
local tierConfigPath = "luarules/configs/zzz_tier_start_config.lua"
local tierConfig = VFS.FileExists(tierConfigPath) and VFS.Include(tierConfigPath)

local t3ConDefID = nil
local seedDefID = nil
local gaiaTeamID = -1

-- Per-team state:
--   appliedFaction[teamID]  = "arm" | "cor" | "leg" currently granted via GG.DynamicBuildOptions
--   resolvedFaction[teamID] = "arm" | "cor" | "leg" once confirmed by side or faction unit
--   resolvedPriority[teamID] = 1 (side/constructor), 2 (gantry), 3 (commander)
local appliedFaction = {}
local resolvedFaction = {}
local resolvedPriority = {}
local frame1Checked = false

-- Cache of { list = { optDefID, ... }, set = { [optDefID] = true } } per faction
local factionBuildOptsCache = {}

-- Authoritative faction-identifying unit names mapped to priority (3=com, 2=gantry, 1=constructor)
local FACTION_HINT_PRIORITY = {
	-- Commanders
	armcom = 3,
	corcom = 3,
	legcom = 3,
	-- Experimental Gantries (land & underwater)
	armshltx = 2,
	armshltxuw = 2,
	corgant = 2,
	corgantuw = 2,
	leggant = 2,
	leggantuw = 2,
	-- T2 Constructors
	armack = 1,
	corack = 1,
	legack = 1,
	armacv = 1,
	coracv = 1,
	legacv = 1,
	armaca = 1,
	coraca = 1,
	legaca = 1,
	armacsub = 1,
	coracsub = 1,
	legacsub = 1,
	-- T1 Constructors
	armck = 1,
	corck = 1,
	legck = 1,
	armcv = 1,
	corcv = 1,
	legcv = 1,
	armca = 1,
	corca = 1,
	legca = 1,
	armch = 1,
	corch = 1,
	legch = 1,
	armcs = 1,
	corcs = 1,
	legcs = 1,
}

local function factionFromString(raw)
	if type(raw) ~= "string" or raw == "" then
		return nil
	end
	local lower = string.lower(raw)
	if string.find(lower, "leg", 1, true) then
		return "leg"
	end
	if string.find(lower, "cor", 1, true) then
		return "cor"
	end
	if string.find(lower, "arm", 1, true) then
		return "arm"
	end
	return nil
end

local function detectUnitDefFaction(unitDefID)
	local ud = unitDefID and UnitDefs and UnitDefs[unitDefID]
	if not ud or type(ud.name) ~= "string" then
		return nil, 0
	end
	local lower = string.lower(ud.name)
	-- A pregame faction switch can supersede the stock side in the script.
	if tierConfig and tierConfig.CUSTOM_COMMANDERS[lower] then
		return tierConfig.CUSTOM_COMMANDERS[lower], 3
	end
	-- Ignore unrelated custom units or placeholder dummycom.
	if string.sub(lower, 1, 4) == "zzz_" or lower == "dummycom" then
		return nil, 0
	end

	local prio = FACTION_HINT_PRIORITY[lower]
	if prio then
		local prefix = string.sub(lower, 1, 3)
		if prefix == "arm" or prefix == "cor" or prefix == "leg" then
			return prefix, prio
		end
	end

	-- Support custom/variant commander unitDefs (e.g. armcomlvl2, corcomlvl2, legcomlvl2)
	local cp = ud.customParams
	local isCom = cp and (cp.iscommander == true or cp.iscommander == 1 or cp.iscommander == "1" or cp.iscommander == "true")
	if isCom or string.match(lower, "^armcom") or string.match(lower, "^corcom") or string.match(lower, "^legcom") then
		local prefix = string.sub(lower, 1, 3)
		if prefix == "arm" or prefix == "cor" or prefix == "leg" then
			return prefix, 3
		end
	end

	return nil, 0
end

local function detectSideDataFaction(sideName)
	local f = factionFromString(sideName)
	if f then
		return f
	end
	if Spring.GetSideData and type(sideName) == "string" and sideName ~= "" then
		local ok, a, b, c = pcall(Spring.GetSideData, sideName)
		if ok then
			f = factionFromString(a) or factionFromString(b) or factionFromString(c)
			if f then
				return f
			end
		end
	end
	return nil
end

local function detectTeamFaction(teamID)
	local bestFaction = nil
	local bestPrio = 0

	-- 1. Check live units owned by this team (commander > gantry > constructor)
	if Spring.GetTeamUnits then
		local units = Spring.GetTeamUnits(teamID) or {}
		for i = 1, #units do
			local uid = units[i]
			local udid = Spring.GetUnitDefID(uid)
			local f, prio = detectUnitDefFaction(udid)
			if f and prio > bestPrio then
				bestFaction = f
				bestPrio = prio
				if bestPrio >= 3 then
					return bestFaction, bestPrio
				end
			end
		end
	end

	if bestFaction then
		return bestFaction, bestPrio
	end

	-- 2. Check team side metadata from Spring.GetTeamInfo + Spring.GetSideData
	if Spring.GetTeamInfo then
		local _, _, _, _, side = Spring.GetTeamInfo(teamID)
		local f = detectSideDataFaction(side)
		if f then
			return f, 1
		end
	end

	-- 3. Unresolved (e.g. Random side before commander spawns at frame 0/1)
	return DEFAULT_FACTION, 0
end

local function isCustomUnitDefID(defID)
	local ud = defID and UnitDefs and UnitDefs[defID]
	if not ud or type(ud.name) ~= "string" then
		return false
	end
	return string.sub(string.lower(ud.name), 1, 4) == "zzz_"
end

local function getFactionBuildOptions(faction)
	local cached = factionBuildOptsCache[faction]
	if cached then
		return cached
	end

	local constructors = tierConfig and tierConfig.CONSTRUCTORS[faction]
	local sourceName = constructors and constructors.bots.t2[1] or faction .. "ack"
	local sourceDef = UnitDefNames and UnitDefNames[sourceName]
	if not sourceDef and faction ~= DEFAULT_FACTION then
		sourceDef = UnitDefNames and UnitDefNames[DEFAULT_FACTION .. "ack"]
	end

	local list = {}
	local set = {}
	if sourceDef and type(sourceDef.buildOptions) == "table" then
		for i = 1, #sourceDef.buildOptions do
			local optDefID = sourceDef.buildOptions[i]
			local option = type(optDefID) == "number" and UnitDefs[optDefID]
			-- The static list still contains restricted units, including extractors
			-- after a pregame faction switch in conversion-only Hell Raptors.
			if option and not option.customParams.modoption_blocked and not set[optDefID] then
				set[optDefID] = true
				list[#list + 1] = optDefID
			end
		end
	end

	local entry = { list = list, set = set }
	factionBuildOptsCache[faction] = entry
	return entry
end

local function applyFactionBuildOptions(teamID, faction, prio)
	if not t3ConDefID then
		return
	end
	if not GG or not GG.DynamicBuildOptions or not GG.DynamicBuildOptions.Add then
		return
	end

	local prevPrio = resolvedPriority[teamID] or 0
	if prio < prevPrio then
		return
	end

	if prio > 0 then
		resolvedFaction[teamID] = faction
		resolvedPriority[teamID] = prio
	end

	local oldFaction = appliedFaction[teamID]
	if oldFaction == faction then
		return
	end

	local newOpts = getFactionBuildOptions(faction)

	-- If upgrading from a previous fallback/faction, cleanly strip old faction-only options
	-- while preserving any shared options and all custom zzz_* options.
	local seedRemoved = false
	if oldFaction and GG.DynamicBuildOptions.Remove then
		local oldOpts = getFactionBuildOptions(oldFaction)
		for i = 1, #oldOpts.list do
			local optDefID = oldOpts.list[i]
			if not newOpts.set[optDefID] and not isCustomUnitDefID(optDefID) then
				GG.DynamicBuildOptions.Remove(optDefID, t3ConDefID, teamID)
				if optDefID == seedDefID then
					seedRemoved = true
				end
			end
		end
	end

	-- Strip the static UnitDef seed (`STATIC_SEED_UNIT = "armfus"`) when this team's
	-- faction does not include it (e.g. Cortex or Legion), so it never leaks into
	-- their build menu or command descriptions.
	if seedDefID and not seedRemoved and not newOpts.set[seedDefID] and GG.DynamicBuildOptions.Remove then
		GG.DynamicBuildOptions.Remove(seedDefID, t3ConDefID, teamID)
	end

	-- Note: GG.DynamicBuildOptions.Add(builtUnitDefID, builderUnitDefID, position, teamID)
	-- For Armada (where newOpts.set[seedDefID] is true), Add() is idempotent and clears
	-- any prior per-team removal without duplicating the static seed option.
	for i = 1, #newOpts.list do
		local optDefID = newOpts.list[i]
		GG.DynamicBuildOptions.Add(optDefID, t3ConDefID, nil, teamID)
	end

	appliedFaction[teamID] = faction
end

local function refreshTeam(teamID)
	if teamID == nil or teamID == gaiaTeamID then
		return
	end
	local faction, prio = detectTeamFaction(teamID)
	if prio > 0 or not appliedFaction[teamID] then
		applyFactionBuildOptions(teamID, faction, prio)
	end
end

local function refreshAllTeams()
	local rawTeams = (Spring.GetTeamList and Spring.GetTeamList()) or {}
	local sortedTeams = {}
	for i = 1, #rawTeams do
		sortedTeams[i] = rawTeams[i]
	end
	table.sort(sortedTeams)
	for i = 1, #sortedTeams do
		refreshTeam(sortedTeams[i])
	end
end

function gadget:Initialize()
	local def = UnitDefNames and UnitDefNames[T3_CON_NAME]
	if not def then
		return
	end
	t3ConDefID = def.id
	local seedDef = UnitDefNames and UnitDefNames[STATIC_SEED_UNIT]
	seedDefID = seedDef and seedDef.id or nil
	gaiaTeamID = (Spring.GetGaiaTeamID and Spring.GetGaiaTeamID()) or -1

	if not GG or not GG.DynamicBuildOptions or not GG.DynamicBuildOptions.Add then
		Spring.Log("zzz_eco_t3_constructor_buildopts", LOG.WARNING, "GG.DynamicBuildOptions.Add unavailable")
		return
	end

	refreshAllTeams()
end

function gadget:GameFrame(frame)
	if frame == 1 and not frame1Checked then
		frame1Checked = true
		refreshAllTeams()
	end
end

function gadget:UnitCreated(unitID, unitDefID, unitTeam)
	if not t3ConDefID or unitTeam == gaiaTeamID then
		return
	end
	if unitDefID == t3ConDefID and not appliedFaction[unitTeam] then
		refreshTeam(unitTeam)
		return
	end
	local faction, prio = detectUnitDefFaction(unitDefID)
	if faction and prio > (resolvedPriority[unitTeam] or 0) then
		applyFactionBuildOptions(unitTeam, faction, prio)
	end
end

function gadget:UnitGiven(unitID, unitDefID, newTeam)
	if not t3ConDefID or newTeam == gaiaTeamID then
		return
	end
	if unitDefID == t3ConDefID and not appliedFaction[newTeam] then
		refreshTeam(newTeam)
		return
	end
	-- Only refine on UnitGiven if this team has not yet resolved its faction,
	-- so capturing an enemy constructor never overwrites a team's own build list.
	if not resolvedFaction[newTeam] then
		local faction, prio = detectUnitDefFaction(unitDefID)
		if faction and prio > 0 then
			applyFactionBuildOptions(newTeam, faction, prio)
		end
	end
end
