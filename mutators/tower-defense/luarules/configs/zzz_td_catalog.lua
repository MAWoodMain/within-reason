-- Pure, dependency-free Lua 5.1 catalog for BAR Tower Defense Mode.
-- Keeps built-in towers, creeps, domains, difficulties, and wave presets
-- 100% consistent with shared/src/tdCatalog.ts, and merges optional custom
-- units from luarules/configs/zzz_td_custom_packs.lua when present.

local CUSTOM_PACKS_VFS_PATH = "luarules/configs/zzz_td_custom_packs.lua"
local MAX_RANK = 10
local DEFAULT_SELL_REFUND_RATIO = 0.75

local RANK_THRESHOLDS = {
	[0] = 0.0,
	[1] = 0.10,
	[2] = 0.25,
	[3] = 0.45,
	[4] = 0.70,
	[5] = 1.00,
	[6] = 1.40,
	[7] = 1.90,
	[8] = 2.50,
	[9] = 3.25,
	[10] = 4.20,
}

local ALL_DOMAINS = {
	"standard",
	"swarm",
	"fast",
	"armored",
	"stealth",
	"air",
	"boss",
}

local DIFFICULTIES = {
	casual = {
		id = "casual",
		name = "Casual",
		hpMult = 0.75,
		bountyMult = 1.15,
		startMetal = 750,
		lives = 30,
	},
	normal = {
		id = "normal",
		name = "Normal",
		hpMult = 1.0,
		bountyMult = 1.0,
		startMetal = 600,
		lives = 20,
	},
	hard = {
		id = "hard",
		name = "Hard",
		hpMult = 1.35,
		bountyMult = 0.95,
		startMetal = 525,
		lives = 15,
	},
	insane = {
		id = "insane",
		name = "Insane",
		hpMult = 1.75,
		bountyMult = 0.9,
		startMetal = 450,
		lives = 10,
	},
}

local WAVE_PRESETS = {
	quick_15 = {
		id = "quick_15",
		name = "Quick 15",
		waves = 15,
	},
	standard_30 = {
		id = "standard_30",
		name = "Standard 30",
		waves = 30,
	},
	endless = {
		id = "endless",
		name = "Endless",
		waves = 0,
	},
}

local BUILTIN_TOWERS = {
	{
		id = "zzz_td_twr_llt",
		sourceUnitDef = "armllt",
		name = "Light Laser",
		category = "basic",
		cost = 85,
		footprint = { 2, 2 },
		counters = { "standard", "fast" },
		levelCostMult = 0.6,
		sellRefundRatio = DEFAULT_SELL_REFUND_RATIO,
		description = "Fast-tracking light laser turret for early waves and fast raiders.",
	},
	{
		id = "zzz_td_twr_twin",
		sourceUnitDef = "corhllt",
		name = "Twin Guard",
		category = "basic",
		cost = 145,
		footprint = { 2, 2 },
		counters = { "standard", "swarm", "fast" },
		levelCostMult = 0.6,
		sellRefundRatio = DEFAULT_SELL_REFUND_RATIO,
		description = "Dual-barrel laser turret excelling against mixed early waves.",
	},
	{
		id = "zzz_td_twr_hlt",
		sourceUnitDef = "armhlt",
		name = "Heavy Laser",
		category = "basic",
		cost = 260,
		footprint = { 2, 2 },
		counters = { "standard", "armored" },
		levelCostMult = 0.65,
		sellRefundRatio = DEFAULT_SELL_REFUND_RATIO,
		description = "Twin heavy laser tower with strong mid-range DPS.",
	},
	{
		id = "zzz_td_twr_claw",
		sourceUnitDef = "armclaw",
		name = "Dragon's Claw",
		category = "basic",
		cost = 220,
		footprint = { 2, 2 },
		counters = { "standard", "swarm" },
		levelCostMult = 0.65,
		sellRefundRatio = DEFAULT_SELL_REFUND_RATIO,
		description = "Close-range lightning turret that arcs through clusters.",
	},
	{
		id = "zzz_td_twr_guard",
		sourceUnitDef = "armguard",
		name = "Gauntlet Plasma",
		category = "splash",
		cost = 480,
		footprint = { 3, 3 },
		counters = { "standard", "swarm" },
		levelCostMult = 0.65,
		sellRefundRatio = DEFAULT_SELL_REFUND_RATIO,
		description = "Twin plasma battery shelling wide AoE salvos over walls.",
	},
	{
		id = "zzz_td_twr_pun",
		sourceUnitDef = "corpun",
		name = "Agitator Plasma",
		category = "splash",
		cost = 620,
		footprint = { 3, 3 },
		counters = { "standard", "swarm", "armored" },
		levelCostMult = 0.65,
		sellRefundRatio = DEFAULT_SELL_REFUND_RATIO,
		description = "Heavy plasma artillery pounding dense armored packs.",
	},
	{
		id = "zzz_td_twr_pb",
		sourceUnitDef = "armpb",
		name = "Pit Bull",
		category = "heavy",
		cost = 420,
		footprint = { 2, 2 },
		counters = { "standard", "armored" },
		levelCostMult = 0.65,
		sellRefundRatio = DEFAULT_SELL_REFUND_RATIO,
		description = "Compact gauss cannon firing high-velocity armor-piercing rounds.",
	},
	{
		id = "zzz_td_twr_vipe",
		sourceUnitDef = "corvipe",
		name = "Scorpion",
		category = "heavy",
		cost = 680,
		footprint = { 3, 3 },
		counters = { "armored", "boss" },
		levelCostMult = 0.7,
		sellRefundRatio = DEFAULT_SELL_REFUND_RATIO,
		description = "Precision heavy laser battery built to crack armored tanks.",
	},
	{
		id = "zzz_td_twr_anni",
		sourceUnitDef = "armanni",
		name = "Pulsar",
		category = "heavy",
		cost = 1550,
		footprint = { 4, 4 },
		counters = { "armored", "boss" },
		levelCostMult = 0.75,
		sellRefundRatio = DEFAULT_SELL_REFUND_RATIO,
		description = "Long-range tachyon accelerator delivering devastating single-target bursts.",
	},
	{
		id = "zzz_td_twr_doom",
		sourceUnitDef = "cordoom",
		name = "Bulwark",
		category = "heavy",
		cost = 2200,
		footprint = { 4, 4 },
		counters = { "standard", "armored", "boss" },
		levelCostMult = 0.75,
		sellRefundRatio = DEFAULT_SELL_REFUND_RATIO,
		description = "Tri-beam doomsday fortress shredding bosses and heavy columns.",
	},
	{
		id = "zzz_td_twr_flak",
		sourceUnitDef = "armflak",
		name = "Arbalest Flak",
		category = "anti_air",
		cost = 480,
		footprint = { 3, 3 },
		counters = { "air" },
		levelCostMult = 0.65,
		sellRefundRatio = DEFAULT_SELL_REFUND_RATIO,
		description = "Rapid-fire AoE flak cannon shredding clustered air squadrons.",
	},
	{
		id = "zzz_td_twr_cir",
		sourceUnitDef = "armcir",
		name = "Chainsaw",
		category = "anti_air",
		cost = 340,
		footprint = { 3, 3 },
		counters = { "air" },
		levelCostMult = 0.65,
		sellRefundRatio = DEFAULT_SELL_REFUND_RATIO,
		description = "High-rate-of-fire AA missile battery for fast air intercept.",
	},
	{
		id = "zzz_td_twr_mercury",
		sourceUnitDef = "armmercury",
		name = "Mercury AA",
		category = "anti_air",
		cost = 950,
		footprint = { 4, 4 },
		counters = { "air", "boss" },
		rangeOverride = 1600,
		levelCostMult = 0.7,
		sellRefundRatio = DEFAULT_SELL_REFUND_RATIO,
		description = "Long-range heavy SAM launcher tuned to 1600 elmo arena coverage.",
	},
	{
		id = "zzz_td_twr_sensor",
		sourceUnitDef = "armrad",
		name = "Sensor Beacon",
		category = "support",
		cost = 150,
		footprint = { 2, 2 },
		counters = { "stealth" },
		levelCostMult = 0.5,
		sellRefundRatio = DEFAULT_SELL_REFUND_RATIO,
		isSensor = true,
		detectorRadius = 650,
		description = "True-sight detector tower revealing cloaked Stealth creeps within 650 elmos.",
	},
}

local BUILTIN_CREEPS = {
	{
		id = "zzz_td_crp_pawn",
		sourceUnitDef = "armpw",
		name = "Pawn",
		domains = { "standard" },
		tier = 1,
		baseHp = 120,
		baseSpeed = 75,
		baseBounty = 8,
		livesCost = 1,
	},
	{
		id = "zzz_td_crp_mace",
		sourceUnitDef = "armham",
		name = "Mace",
		domains = { "standard" },
		tier = 2,
		baseHp = 320,
		baseSpeed = 62,
		baseBounty = 16,
		livesCost = 1,
	},
	{
		id = "zzz_td_crp_stout",
		sourceUnitDef = "armstump",
		name = "Stout",
		domains = { "standard" },
		tier = 3,
		baseHp = 620,
		baseSpeed = 68,
		baseBounty = 26,
		livesCost = 1,
	},
	{
		id = "zzz_td_crp_bull",
		sourceUnitDef = "armbull",
		name = "Bull",
		domains = { "standard", "armored" },
		tier = 4,
		baseHp = 1250,
		baseSpeed = 58,
		baseBounty = 44,
		livesCost = 2,
	},
	{
		id = "zzz_td_crp_tick",
		sourceUnitDef = "armflea",
		name = "Tick",
		domains = { "swarm" },
		tier = 1,
		baseHp = 55,
		baseSpeed = 96,
		baseBounty = 4,
		livesCost = 1,
	},
	{
		id = "zzz_td_crp_blitz",
		sourceUnitDef = "armflash",
		name = "Blitz",
		domains = { "fast" },
		tier = 2,
		baseHp = 165,
		baseSpeed = 125,
		baseBounty = 12,
		livesCost = 1,
	},
	{
		id = "zzz_td_crp_mammoth",
		sourceUnitDef = "corsumo",
		name = "Mammoth",
		domains = { "armored" },
		tier = 3,
		baseHp = 2400,
		baseSpeed = 40,
		baseBounty = 65,
		livesCost = 2,
	},
	{
		id = "zzz_td_crp_tzar",
		sourceUnitDef = "corgol",
		name = "Tzar",
		domains = { "armored" },
		tier = 4,
		baseHp = 4200,
		baseSpeed = 36,
		baseBounty = 95,
		livesCost = 3,
	},
	{
		id = "zzz_td_crp_gremlin",
		sourceUnitDef = "armgremlin",
		name = "Gremlin",
		domains = { "stealth" },
		tier = 2,
		baseHp = 260,
		baseSpeed = 78,
		baseBounty = 20,
		livesCost = 1,
	},
	{
		id = "zzz_td_crp_ghost",
		sourceUnitDef = "armspy",
		name = "Ghost",
		domains = { "stealth", "fast" },
		tier = 3,
		baseHp = 380,
		baseSpeed = 92,
		baseBounty = 28,
		livesCost = 1,
	},
	{
		id = "zzz_td_crp_falcon",
		sourceUnitDef = "armfig",
		name = "Falcon",
		domains = { "air", "fast" },
		tier = 1,
		baseHp = 210,
		baseSpeed = 115,
		baseBounty = 16,
		livesCost = 1,
	},
	{
		id = "zzz_td_crp_banshee",
		sourceUnitDef = "armkam",
		name = "Banshee",
		domains = { "air" },
		tier = 2,
		baseHp = 340,
		baseSpeed = 95,
		baseBounty = 22,
		livesCost = 1,
	},
	{
		id = "zzz_td_crp_roughneck",
		sourceUnitDef = "armbrawl",
		name = "Roughneck",
		domains = { "air", "armored" },
		tier = 3,
		baseHp = 780,
		baseSpeed = 78,
		baseBounty = 40,
		livesCost = 2,
	},
	{
		id = "zzz_td_crp_dragon",
		sourceUnitDef = "corcrwh",
		name = "Dragon",
		domains = { "air", "boss" },
		tier = 4,
		baseHp = 2800,
		baseSpeed = 62,
		baseBounty = 120,
		livesCost = 3,
	},
	{
		id = "zzz_td_crp_titan",
		sourceUnitDef = "armbanth",
		name = "Titan",
		domains = { "boss", "armored" },
		tier = 4,
		baseHp = 9000,
		baseSpeed = 44,
		baseBounty = 280,
		livesCost = 5,
	},
	{
		id = "zzz_td_crp_juggernaut",
		sourceUnitDef = "corkorg",
		name = "Juggernaut",
		domains = { "boss", "armored" },
		tier = 5,
		baseHp = 16500,
		baseSpeed = 38,
		baseBounty = 450,
		livesCost = 5,
	},
}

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
