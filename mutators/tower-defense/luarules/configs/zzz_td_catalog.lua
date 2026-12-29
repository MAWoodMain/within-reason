-- The static roster is generated from shared/src/tdCatalog.ts. Normalization,
-- pack merging and match-specific filtering belong here.
local builtin = VFS.Include("luarules/configs/zzz_td_builtin.lua")
local ALL_DOMAINS = builtin.domains
local DIFFICULTIES = builtin.difficulties
local WAVE_PRESETS = builtin.presets
local BUILTIN_TOWERS = builtin.towers
local BUILTIN_CREEPS = builtin.creeps

local ranks = VFS.Include("luarules/configs/zzz_td_ranks.lua")
local MAX_RANK, RANK_THRESHOLDS = ranks.maxRank, ranks.thresholds
local CUSTOM_PACKS_VFS_PATH = "luarules/configs/zzz_td_custom_packs.lua"
local DEFAULT_SELL_REFUND_RATIO = 0.75

local function trim(s)
	return (string.gsub(tostring(s or ""), "^%s*(.-)%s*$", "%1"))
end

local function parseCsvSet(raw, fallbackList)
	if raw == nil then
		local set = {}
		local list = {}
		if fallbackList then
			for i = 1, #fallbackList do
				local item = fallbackList[i]
				if not set[item] then
					set[item] = true
					list[#list + 1] = item
				end
			end
		end
		return set, list
	end
	local str = trim(raw)
	local set = {}
	local list = {}
	if str == "" then
		return set, list
	end
	for part in string.gmatch(str, "([^,]+)") do
		local val = trim(part)
		if val ~= "" and not set[val] then
			set[val] = true
			list[#list + 1] = val
		end
	end
	return set, list
end

local function copyArray(src)
	local dst = {}
	if type(src) == "table" then
		for i = 1, #src do
			dst[i] = src[i]
		end
	end
	return dst
end

local function hasValue(arr, target)
	if type(arr) ~= "table" then
		return false
	end
	for i = 1, #arr do
		if arr[i] == target then
			return true
		end
	end
	return false
end

local function normalizeTower(raw, isCustom)
	local fp = raw.footprint
	if type(fp) ~= "table" or not fp[1] or not fp[2] then
		local ud = UnitDefNames and UnitDefNames[raw.id]
		if ud and ud.xsize and ud.zsize then
			fp = {
				math.max(1, math.floor(ud.xsize / 2)),
				math.max(1, math.floor(ud.zsize / 2)),
			}
		else
			fp = { 2, 2 }
		end
	else
		fp = { tonumber(fp[1]) or 2, tonumber(fp[2]) or 2 }
	end

	local counters = copyArray(raw.counters)
	if #counters == 0 then
		counters = { "standard" }
	end

	return {
		id = raw.id,
		sourceUnitDef = raw.sourceUnitDef,
		name = raw.name or raw.id,
		description = raw.description or "",
		group = raw.group,
		category = raw.category or "basic",
		cost = tonumber(raw.cost) or 100,
		footprint = fp,
		counters = counters,
		rangeOverride = raw.rangeOverride and tonumber(raw.rangeOverride) or nil,
		levelCostMult = tonumber(raw.levelCostMult) or 0.65,
		sellRefundRatio = tonumber(raw.sellRefundRatio) or DEFAULT_SELL_REFUND_RATIO,
		packTag = raw.packTag,
		isCustom = isCustom == true,
		isSensor = raw.isSensor == true or hasValue(counters, "stealth"),
		detectorRadius = tonumber(raw.detectorRadius) or (hasValue(counters, "stealth") and 650 or nil),
	}
end

local function normalizeCreep(raw, isCustom)
	local domains = copyArray(raw.domains)
	if #domains == 0 then
		domains = { "standard" }
	end
	local hp = tonumber(raw.baseHp or raw.hp) or 100
	local speed = tonumber(raw.baseSpeed or raw.speed) or 70
	local bounty = tonumber(raw.baseBounty or raw.bounty) or 10
	local splitInto = nil
	if type(raw.splitInto) == "table" and raw.splitInto.unitId then
		splitInto = {
			unitId = tostring(raw.splitInto.unitId),
			count = math.max(1, math.floor(tonumber(raw.splitInto.count) or 1)),
		}
	end

	return {
		id = raw.id,
		sourceUnitDef = raw.sourceUnitDef,
		name = raw.name or raw.id,
		description = raw.description or "",
		group = raw.group,
		domains = domains,
		tier = tonumber(raw.tier) or 1,
		baseHp = hp,
		hp = hp,
		baseSpeed = speed,
		speed = speed,
		baseBounty = bounty,
		bounty = bounty,
		livesCost = tonumber(raw.livesCost) or 1,
		splitInto = splitInto,
		packTag = raw.packTag,
		isCustom = isCustom == true,
	}
end

local function loadCustomPacks()
	if not (VFS and VFS.FileExists and VFS.Include) then
		return nil
	end
	if not VFS.FileExists(CUSTOM_PACKS_VFS_PATH) then
		return nil
	end
	local ok, data = pcall(VFS.Include, CUSTOM_PACKS_VFS_PATH)
	if ok and type(data) == "table" then
		return data
	end
	return nil
end

local function getRankForExp(exp)
	local e = tonumber(exp) or 0
	local rank = 0
	for r = 1, MAX_RANK do
		if e >= RANK_THRESHOLDS[r] then
			rank = r
		else
			break
		end
	end
	return rank
end

local function buildCatalog(modOptions)
	local opts = modOptions or {}
	local customPacks = loadCustomPacks()

	-- Build candidate tower pool
	local allTowers = {}
	local allTowerMap = {}
	for i = 1, #BUILTIN_TOWERS do
		local t = normalizeTower(BUILTIN_TOWERS[i], false)
		allTowers[#allTowers + 1] = t
		allTowerMap[t.id] = t
	end
	if customPacks and type(customPacks.towers) == "table" then
		for i = 1, #customPacks.towers do
			local raw = customPacks.towers[i]
			if type(raw) == "table" and raw.id and not allTowerMap[raw.id] then
				local t = normalizeTower(raw, true)
				allTowers[#allTowers + 1] = t
				allTowerMap[t.id] = t
			end
		end
	end

	-- Filter towers by td_enabled_towers
	local enabledTowerSet
	if opts.td_enabled_towers ~= nil then
		enabledTowerSet = parseCsvSet(opts.td_enabled_towers)
	else
		enabledTowerSet = {}
		for i = 1, #allTowers do
			enabledTowerSet[allTowers[i].id] = true
		end
	end

	local towersByDef = {}
	local towerList = {}
	for i = 1, #allTowers do
		local t = allTowers[i]
		if enabledTowerSet[t.id] then
			towersByDef[t.id] = t
			towerList[#towerList + 1] = t
		end
	end

	-- Parse enabled domains (standard is always required)
	local enabledDomainSet, enabledDomainList = parseCsvSet(opts.td_domains, ALL_DOMAINS)
	if not enabledDomainSet.standard then
		enabledDomainSet.standard = true
		table.insert(enabledDomainList, 1, "standard")
	end

	-- Build creep pool & filter by td_creep_pack
	local creepPack = trim(opts.td_creep_pack or "builtin")
	if creepPack == "" then
		creepPack = "builtin"
	end

	local builtinCreepsNorm = {}
	local customCreepsNorm = {}
	local allCreepById = {}

	for i = 1, #BUILTIN_CREEPS do
		local c = normalizeCreep(BUILTIN_CREEPS[i], false)
		builtinCreepsNorm[#builtinCreepsNorm + 1] = c
		allCreepById[c.id] = c
	end
	if customPacks and type(customPacks.creeps) == "table" then
		for i = 1, #customPacks.creeps do
			local raw = customPacks.creeps[i]
			if type(raw) == "table" and raw.id and not allCreepById[raw.id] then
				local c = normalizeCreep(raw, true)
				customCreepsNorm[#customCreepsNorm + 1] = c
				allCreepById[c.id] = c
			end
		end
	end

	local packCreeps = {}
	if creepPack == "builtin" then
		packCreeps = builtinCreepsNorm
	elseif creepPack == "all" then
		for i = 1, #builtinCreepsNorm do
			packCreeps[#packCreeps + 1] = builtinCreepsNorm[i]
		end
		for i = 1, #customCreepsNorm do
			packCreeps[#packCreeps + 1] = customCreepsNorm[i]
		end
	else
		for i = 1, #customCreepsNorm do
			if customCreepsNorm[i].packTag == creepPack then
				packCreeps[#packCreeps + 1] = customCreepsNorm[i]
			end
		end
		if #packCreeps == 0 then
			packCreeps = builtinCreepsNorm
		end
	end

	local creepsByDef = {}
	local creepList = {}
	local creepsByDomain = {}
	for i = 1, #ALL_DOMAINS do
		creepsByDomain[ALL_DOMAINS[i]] = {}
	end

	for i = 1, #packCreeps do
		local c = packCreeps[i]
		local matchesEnabledDomain = false
		for j = 1, #c.domains do
			local dom = c.domains[j]
			if enabledDomainSet[dom] then
				matchesEnabledDomain = true
				creepsByDomain[dom] = creepsByDomain[dom] or {}
				creepsByDomain[dom][#creepsByDomain[dom] + 1] = c
			end
		end
		if matchesEnabledDomain then
			creepsByDef[c.id] = c
			creepList[#creepList + 1] = c
		end
	end

	-- Keep splitInto descendants transitively resolvable in creepsByDef even if their tag/domain differed
	local splitQueue = {}
	for id in pairs(creepsByDef) do
		splitQueue[#splitQueue + 1] = id
	end
	local qHead = 1
	while qHead <= #splitQueue do
		local cur = creepsByDef[splitQueue[qHead]]
		qHead = qHead + 1
		if cur and cur.splitInto and cur.splitInto.unitId then
			local childId = cur.splitInto.unitId
			if not creepsByDef[childId] then
				local child = allCreepById[childId]
				if child then
					creepsByDef[childId] = child
					splitQueue[#splitQueue + 1] = childId
				end
			end
		end
	end

	local diffId = trim(opts.td_difficulty or "normal")
	local difficulty = DIFFICULTIES[diffId] or DIFFICULTIES.normal

	local presetId = trim(opts.td_wave_preset or "standard_30")
	local wavePreset = WAVE_PRESETS[presetId] or WAVE_PRESETS.standard_30

	-- Restrict the tested curve to the full Classic roster on Normal Endless.
	local classicBalance = difficulty.id == "normal" and wavePreset.id == "endless"
		and creepPack == "builtin" and opts.td_variant ~= "versus" and #towerList == #BUILTIN_TOWERS
	for _, tower in ipairs(BUILTIN_TOWERS) do
		if not towersByDef[tower.id] then classicBalance = false end
	end
	for _, domain in ipairs(ALL_DOMAINS) do
		if not enabledDomainSet[domain] then classicBalance = false end
	end

	local function getLevelUpCost(defName, currentRank, currentExp)
		local rank = math.max(0, math.floor(tonumber(currentRank) or 0))
		if rank >= MAX_RANK then
			return 0
		end
		local tower = towersByDef[defName] or allTowerMap[defName]
		if not tower then
			return 0
		end
		local baseCost = tower.cost or 100
		local mult = tower.levelCostMult or 0.65
		local fullStepCost = math.max(10, math.floor(baseCost * mult * (1 + rank * 0.15) + 0.5))
		local prevExp = RANK_THRESHOLDS[rank] or 0
		local nextExp = RANK_THRESHOLDS[rank + 1] or (prevExp + 0.5)
		local span = math.max(0.0001, nextExp - prevExp)
		local expVal = tonumber(currentExp)
		if expVal == nil then
			expVal = prevExp
		end
		local progress = math.max(0, math.min(0.95, (expVal - prevExp) / span))
		return math.max(10, math.floor(fullStepCost * (1.0 - progress) + 0.5))
	end

	local function getSellRefund(defName, investedMetal)
		local tower = towersByDef[defName] or allTowerMap[defName]
		local ratio = (tower and tower.sellRefundRatio) or DEFAULT_SELL_REFUND_RATIO
		local invested = tonumber(investedMetal) or (tower and tower.cost) or 0
		return math.max(0, math.floor(invested * ratio + 0.5))
	end

	return {
		classicBalance = classicBalance and { lateGrowth = 1.12, midBounty = 0.92, earlyXp = 1.25 } or nil,
		towersByDef = towersByDef,
		towerList = towerList,
		allTowersByDef = allTowerMap,
		creepsByDef = creepsByDef,
		creepList = creepList,
		creepsByDomain = creepsByDomain,
		enabledDomains = enabledDomainSet,
		enabledDomainList = enabledDomainList,
		creepPack = creepPack,
		difficultyId = difficulty.id,
		difficulty = difficulty,
		wavePresetId = wavePreset.id,
		wavePreset = wavePreset,
		rankThresholds = RANK_THRESHOLDS,
		maxRank = MAX_RANK,
		getRankForExp = getRankForExp,
		getLevelUpCost = getLevelUpCost,
		getSellRefund = getSellRefund,
	}
end

local defaultOpts = (Spring and Spring.GetModOptions and Spring.GetModOptions()) or {}
local initial = buildCatalog(defaultOpts)

return {
	BUILTIN_TOWERS = BUILTIN_TOWERS,
	BUILTIN_CREEPS = BUILTIN_CREEPS,
	DIFFICULTIES = DIFFICULTIES,
	WAVE_PRESETS = WAVE_PRESETS,
	ALL_DOMAINS = ALL_DOMAINS,
	RANK_THRESHOLDS = RANK_THRESHOLDS,
	MAX_RANK = MAX_RANK,
	build = buildCatalog,
	getRankForExp = getRankForExp,
	towersByDef = initial.towersByDef,
	towerList = initial.towerList,
	allTowersByDef = initial.allTowersByDef,
	creepsByDef = initial.creepsByDef,
	creepList = initial.creepList,
	creepsByDomain = initial.creepsByDomain,
	enabledDomains = initial.enabledDomains,
	enabledDomainList = initial.enabledDomainList,
	rankThresholds = RANK_THRESHOLDS,
	getLevelUpCost = initial.getLevelUpCost,
	getSellRefund = initial.getSellRefund,
}
