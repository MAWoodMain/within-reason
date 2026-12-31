-- Build a deterministic plan for both the HUD and spawn queue, without touching match state.
local getWaveBlueprint = VFS.Include("luarules/configs/zzz_td_wave_blueprints.lua")
local mathFloor, mathMin, mathMax, mathAbs = math.floor, math.min, math.max, math.abs
local MAX_SPLIT_DEPTH = 8

local function hasDomain(domains, target)
	if type(domains) ~= "table" then
		return false
	end
	for i = 1, #domains do
		if domains[i] == target then
			return true
		end
	end
	return false
end

local function computeWaveHpMult(wave, diffHpMult, lateGrowth)
	local w = mathMax(1, mathFloor(wave))
	local mult
	if w <= 5 then
		mult = 1.14 ^ (w - 1)
	elseif w <= 10 then
		mult = (1.14 ^ 4) * (1.18 ^ (w - 5))
	elseif w <= 15 then
		mult = (1.14 ^ 4) * (1.18 ^ 5) * (1.14 ^ (w - 10))
	elseif w <= 25 then
		mult = (1.14 ^ 4) * (1.18 ^ 5) * (1.14 ^ 5) * (1.185 ^ (w - 15))
	elseif w <= 30 then
		mult = (1.14 ^ 4) * (1.18 ^ 5) * (1.14 ^ 5) * (1.185 ^ 10) * (1.09 ^ (w - 25))
	else
		-- Endless waves (31+): steady HP ramp combined with dense hordes eventually overwhelms fixed arenas
		mult = (1.14 ^ 4) * (1.18 ^ 5) * (1.14 ^ 5) * (1.185 ^ 10) * (1.09 ^ 5) * ((lateGrowth or 1.16) ^ (w - 30))
	end
	return mult * (diffHpMult or 1.0)
end

local function computeWaveCountMult(wave)
	local w = mathMax(1, mathFloor(wave))
	if w <= 9 then
		return 1.0
	elseif w <= 15 then
		-- Smooth ramp from 1.0x (W9) to ~1.36x (W15)
		return 1.0 + (w - 9) * 0.06
	elseif w <= 30 then
		-- Shift late-wave scaling into larger hordes: ~1.91x (W20), ~2.46x (W25), ~3.01x (W30)
		return 1.36 + (w - 15) * 0.11
	else
		return mathMin(4.5, 3.01 + (w - 30) * 0.14)
	end
end

local function computeWaveBountyMult(wave, diffBountyMult)
	local w = mathMax(1, mathFloor(wave))
	local mult
	if w <= 10 then
		-- Gentle early ramp: 1.00 (W1) -> 1.45 (W10)
		mult = 1.0 + (w - 1) * 0.05
	elseif w <= 20 then
		-- Decoupled from computeWaveCountMult so horde growth doesn't explode metal: 1.45 (W10) -> 1.75 (W20)
		mult = 1.45 + (w - 10) * 0.03
	elseif w <= 30 then
		-- 1.75 (W20) -> 2.00 (W30)
		mult = 1.75 + (w - 20) * 0.025
	else
		-- Endless waves (31+): gentle sub-linear cap
		mult = mathMin(2.60, 2.00 + (w - 30) * 0.02)
	end
	return mult * (diffBountyMult or 1.0)
end

local function computeWaveSpeedMult(wave)
	local w = mathMax(1, mathFloor(wave))
	if w <= 15 then
		return 1.0
	end
	return 1.0 + mathMin(0.65, (w - 15) * 0.025)
end

local function getSortedDomainPool(catalog, domain, unitDefNames)
	if not catalog then
		return {}
	end
	local enabled = catalog.enabledDomains or {}
	local rawPool
	if enabled[domain] and catalog.creepsByDomain and catalog.creepsByDomain[domain] and #catalog.creepsByDomain[domain] > 0 then
		rawPool = catalog.creepsByDomain[domain]
	elseif catalog.creepsByDomain and catalog.creepsByDomain.standard and #catalog.creepsByDomain.standard > 0 then
		rawPool = catalog.creepsByDomain.standard
	else
		rawPool = catalog.creepList or {}
	end

	local pool = {}
	for i = 1, #rawPool do
		local c = rawPool[i]
		-- Only include creeps whose UnitDef actually exists (or all in offline tests)
		if not unitDefNames or unitDefNames[c.id] then
			-- Prevent higher-priority special domains (boss/air/stealth) from leaking into
			-- unrelated wave slots (e.g. Titan boss or Roughneck gunship spawning in Armored).
			local exclude = false
			if domain ~= "boss" and domain ~= "air" and hasDomain(c.domains, "boss") then
				exclude = true
			elseif domain ~= "air" and hasDomain(c.domains, "air") then
				exclude = true
			elseif domain ~= "stealth" and hasDomain(c.domains, "stealth") then
				exclude = true
			end
			if not exclude then
				pool[#pool + 1] = c
			end
		end
	end
	if #pool == 0 then
		for i = 1, #rawPool do
			local c = rawPool[i]
			if not unitDefNames or unitDefNames[c.id] then
				pool[#pool + 1] = c
			end
		end
	end
	if #pool == 0 then
		for i = 1, #rawPool do
			pool[#pool + 1] = rawPool[i]
		end
	end

	table.sort(pool, function(a, b)
		if (a.tier or 1) ~= (b.tier or 1) then
			return (a.tier or 1) < (b.tier or 1)
		end
		if (a.baseHp or 100) ~= (b.baseHp or 100) then
			return (a.baseHp or 100) < (b.baseHp or 100)
		end
		return tostring(a.id) < tostring(b.id)
	end)
	return pool
end

local function pickCreep(catalog, domain, preferredTier, waveNum, unitDefNames)
	local pool = getSortedDomainPool(catalog, domain, unitDefNames)
	if #pool == 0 then
		return nil
	end
	local best = pool[1]
	local bestDiff = mathAbs((best.tier or 1) - preferredTier)
	for i = 2, #pool do
		local c = pool[i]
		local d = mathAbs((c.tier or 1) - preferredTier)
		if d < bestDiff or (d == bestDiff and ((waveNum or 1) % 2 == 0)) then
			best = c
			bestDiff = d
		end
	end
	return best
end

-- Preview a complete family at the same per-body rounding and depth cap used by UnitDestroyed.
local function familyPreview(catalog, root, hpMult, bountyMult)
	local hp, reward, copies, totalBodies = 0, 0, 1, 0
	local children, seen = {}, {}
	local def = root
	local depth = 0
	while def and not seen[def.id] do
		seen[def.id] = true
		totalBodies = totalBodies + copies
		hp = hp + copies * mathMax(20, mathFloor(def.baseHp * hpMult + 0.5))
		reward = reward + copies * mathMax(1, mathFloor(def.baseBounty * bountyMult + 0.5))
		if not def.splitInto or depth >= MAX_SPLIT_DEPTH then break end
		depth = depth + 1
		copies = copies * def.splitInto.count
		def = catalog.creepsByDef[def.splitInto.unitId]
		if def then children[#children + 1] = copies .. "x " .. def.name end
	end
	return hp, reward, table.concat(children, " > "), mathMax(1, totalBodies)
end

local function buildWavePlan(wave, catalog, unitDefNames, directorPercent)
	if not catalog then
		return nil
	end

	local diff = catalog.difficulty or { hpMult = 1.0, bountyMult = 1.0 }
	local balance = catalog.classicBalance
	local hpMult = computeWaveHpMult(wave, diff.hpMult, balance and balance.lateGrowth)
	if directorPercent and directorPercent ~= 100 then hpMult = hpMult * directorPercent / 100 end
	local countMult = computeWaveCountMult(wave)
	local bountyMult = computeWaveBountyMult(wave, diff.bountyMult)
	if balance and wave >= 20 and wave <= 30 then
		bountyMult = bountyMult * balance.midBounty
	end
	local speedMult = computeWaveSpeedMult(wave)

	local title, specs = getWaveBlueprint(wave, catalog)
	local entries = {}
	local domainSet = {}
	local domainList = {}
	local totalHp = 0
	local bountyTotal, parentBounty = 0, 0

	for i = 1, #specs do
		local spec = specs[i]
		local creepDef = pickCreep(catalog, spec.domain, spec.tier, wave, unitDefNames)
		if creepDef then
			local baseCount = mathMax(1, mathFloor(spec.count))
			local _, _, _, familyBodies = familyPreview(catalog, creepDef, hpMult, bountyMult)
			local isBossSpec = (spec.domain == "boss") or hasDomain(creepDef.domains, "boss")
			-- Bosses scale count more moderately; splitting packs dampen count growth to avoid body lag
			local effCountMult = countMult
			if isBossSpec then
				effCountMult = 1.0 + (countMult - 1.0) * 0.5
			end
			if familyBodies > 1 then
				effCountMult = 1.0 + (effCountMult - 1.0) / math.sqrt(familyBodies)
			end
			local maxBodiesCap = isBossSpec and 24 or 110
			local maxParentsForCap = mathMax(baseCount, mathFloor(maxBodiesCap / familyBodies))
			local count = mathMin(maxParentsForCap, mathMax(1, mathFloor(baseCount * effCountMult + 0.5)))

			-- Gradually trade health for ground units without multiplying the group's reward.
			local entryBountyMult = bountyMult
			if balance and wave > 30 and not isBossSpec and not hasDomain(creepDef.domains, "air") then
				local growth = mathMin(0.10, (wave - 30) * 0.01)
				local larger = mathMin(maxParentsForCap, mathFloor(count * (1 + growth) + 0.5))
				entryBountyMult = bountyMult * count / larger
				count = larger
			end

			-- Compensate damped splitting packs with a modest HP boost so total wave pressure stays consistent
			local entryHpMult = hpMult
			if familyBodies > 1 and effCountMult < countMult and countMult > 1.0 then
				local ratio = countMult / mathMax(1.0, count / baseCount)
				entryHpMult = hpMult * (ratio ^ 0.65)
			end

			local hp = mathMax(20, mathFloor((creepDef.baseHp or 100) * entryHpMult + 0.5))
			local bounty = mathMax(1, mathFloor((creepDef.baseBounty or 8) * entryBountyMult + 0.5))
			local domains = creepDef.domains or { "standard" }
			local familyHp, familyBounty, children = familyPreview(catalog, creepDef, entryHpMult, entryBountyMult)
			if i == 1 and catalog.creepPack == "skyfair" then
				title = creepDef.name .. (spec.domain == "boss" and " Parade" or " Run")
			end

			local baseStagger = spec.stagger or 14
			local scaledStagger = mathMax(4, mathFloor(baseStagger / (mathMax(1.0, count / baseCount) ^ 0.65) + 0.5))

			entries[#entries + 1] = {
				defName = creepDef.id,
				name = creepDef.name or creepDef.id,
				count = count,
				hp = hp,
				hpMult = entryHpMult,
				bountyMult = entryBountyMult,
				bounty = bounty,
				domains = domains,
				children = children,
				stagger = scaledStagger,
				creepDef = creepDef,
			}

			totalHp = totalHp + familyHp * count
			bountyTotal = bountyTotal + familyBounty * count
			parentBounty = parentBounty + bounty * count
			for j = 1, #domains do
				local d = domains[j]
				if not domainSet[d] then
					domainSet[d] = true
					domainList[#domainList + 1] = d
				end
			end
		end
	end

	return {
		wave = wave,
		title = title,
		domains = domainList,
		totalHp = totalHp,
		bountyTotal = bountyTotal,
		parentBounty = parentBounty,
		hpMult = hpMult,
		countMult = countMult,
		bountyMult = bountyMult,
		speedMult = speedMult,
		entries = entries,
	}
end

return {
	build = buildWavePlan,
	hasDomain = hasDomain,
	maxSplitDepth = MAX_SPLIT_DEPTH,
}
