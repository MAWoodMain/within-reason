-- Base groups before difficulty, family size, and wave scaling.
local mathFloor, mathMin = math.floor, math.min

local function isDomainEnabled(catalog, domain)
	return catalog and catalog.enabledDomains and catalog.enabledDomains[domain] == true
		and catalog.creepsByDomain and catalog.creepsByDomain[domain]
		and #catalog.creepsByDomain[domain] > 0
end

local function getWaveBlueprint(wave, catalog)
	local hasSwarm = isDomainEnabled(catalog, "swarm")
	local hasFast = isDomainEnabled(catalog, "fast")
	local hasArmored = isDomainEnabled(catalog, "armored")
	local hasStealth = isDomainEnabled(catalog, "stealth")
	local hasAir = isDomainEnabled(catalog, "air")
	local hasBoss = isDomainEnabled(catalog, "boss")

	if wave == 1 then
		return "Opening Vanguard", {
			{ domain = "standard", tier = 1, count = 10, stagger = 16 },
		}
	elseif wave == 2 then
		return "Infantry Push", {
			{ domain = "standard", tier = 1, count = 14, stagger = 14 },
		}
	elseif wave == 3 then
		if hasSwarm then
			return "Swarm Rush", {
				{ domain = "swarm", tier = 1, count = 24, stagger = 8 },
			}
		end
		return "Double Column", {
			{ domain = "standard", tier = 1, count = 18, stagger = 12 },
		}
	elseif wave == 4 then
		if hasFast then
			return "Fast Raiders", {
				{ domain = "fast", tier = 2, count = 12, stagger = 12 },
			}
		end
		return "Medium March", {
			{ domain = "standard", tier = 2, count = 12, stagger = 14 },
		}
	elseif wave == 5 then
		return "Mixed Battalion", {
			{ domain = "standard", tier = 2, count = 10, stagger = 14 },
			{ domain = "standard", tier = 1, count = 10, stagger = 10 },
		}
	elseif wave == 6 then
		if hasArmored then
			return "Armored Advance", {
				{ domain = "armored", tier = 3, count = 5, stagger = 24 },
				{ domain = "standard", tier = 2, count = 6, stagger = 14 },
			}
		end
		return "Heavy Infantry", {
			{ domain = "standard", tier = 3, count = 12, stagger = 14 },
		}
	elseif wave == 7 then
		if hasStealth then
			return "Stealth Infiltrators", {
				{ domain = "stealth", tier = 2, count = 10, stagger = 15 },
			}
		end
		return "Flanking Squad", {
			{ domain = hasFast and "fast" or "standard", tier = 2, count = 16, stagger = 11 },
		}
	elseif wave == 8 then
		if hasAir then
			return "Air Raid", {
				{ domain = "air", tier = 1, count = 10, stagger = 14 },
			}
		end
		return "Mechanized Push", {
			{ domain = "standard", tier = 3, count = 14, stagger = 13 },
		}
	elseif wave == 9 then
		return "Combined Offensive", {
			{ domain = "standard", tier = 3, count = 10, stagger = 13 },
			{ domain = hasFast and "fast" or "standard", tier = 2, count = 10, stagger = 10 },
		}
	elseif wave == 10 then
		if hasBoss then
			return "Boss: Titan Dreadnought", {
				{ domain = "boss", tier = 4, count = 1, stagger = 40 },
				{ domain = "standard", tier = 2, count = 8, stagger = 14 },
			}
		end
		return "Heavy Breakthrough", {
			{ domain = hasArmored and "armored" or "standard", tier = 4, count = 8, stagger = 18 },
		}
	elseif wave == 11 then
		return "Swarm Surge", {
			{ domain = hasSwarm and "swarm" or "standard", tier = 1, count = 36, stagger = 7 },
			{ domain = hasFast and "fast" or "standard", tier = 2, count = 10, stagger = 10 },
		}
	elseif wave == 12 then
		if hasAir then
			return "Gunship Squadron", {
				{ domain = "air", tier = 2, count = 10, stagger = 14 },
				{ domain = "air", tier = 3, count = 5, stagger = 18 },
			}
		end
		return "Tank Platoon", {
			{ domain = "standard", tier = 4, count = 12, stagger = 14 },
		}
	elseif wave == 13 then
		if hasStealth then
			return "Shadow Raiders", {
				{ domain = "stealth", tier = 3, count = 10, stagger = 13 },
				{ domain = "stealth", tier = 2, count = 8, stagger = 13 },
			}
		end
		return "Blitz Column", {
			{ domain = hasFast and "fast" or "standard", tier = 2, count = 20, stagger = 9 },
		}
	elseif wave == 14 then
		return "Armored Column", {
			{ domain = hasArmored and "armored" or "standard", tier = 3, count = 8, stagger = 18 },
			{ domain = hasArmored and "armored" or "standard", tier = 4, count = 5, stagger = 22 },
		}
	elseif wave == 15 then
		if hasBoss then
			local specs = {
				{ domain = "boss", tier = 5, count = 1, stagger = 45 },
			}
			if hasAir then
				specs[#specs + 1] = { domain = "air", tier = 4, count = 1, stagger = 35 }
			end
			specs[#specs + 1] = { domain = "standard", tier = 4, count = 8, stagger = 15 }
			return "Boss: Juggernaut Assault", specs
		end
		return "Elite Siege Line", {
			{ domain = hasArmored and "armored" or "standard", tier = 4, count = 12, stagger = 16 },
		}
	elseif wave <= 30 then
		local idx = wave - 15
		if wave == 20 then
			local specs = {
				{ domain = hasBoss and "boss" or "armored", tier = 4, count = 2, stagger = 45 },
			}
			if hasAir then
				specs[#specs + 1] = { domain = "air", tier = 4, count = 2, stagger = 35 }
			end
			specs[#specs + 1] = { domain = "standard", tier = 4, count = 10, stagger = 14 }
			return "Double Boss Onslaught", specs
		elseif wave == 25 then
			return "Dreadnought Vanguard", {
				{ domain = hasBoss and "boss" or "armored", tier = 5, count = 2, stagger = 48 },
				{ domain = hasArmored and "armored" or "standard", tier = 4, count = 10, stagger = 16 },
			}
		elseif wave == 30 then
			local specs = {
				{ domain = hasBoss and "boss" or "armored", tier = 5, count = 3, stagger = 45 },
			}
			if hasAir then
				specs[#specs + 1] = { domain = "air", tier = 4, count = 3, stagger = 35 }
			end
			specs[#specs + 1] = { domain = hasArmored and "armored" or "standard", tier = 4, count = 12, stagger = 15 }
			return "Final Boss Armada", specs
		elseif (idx % 5) == 1 then
			return "Stealth & Fast Rush", {
				{ domain = hasStealth and "stealth" or "standard", tier = 3, count = 12 + mathFloor(idx * 0.5), stagger = 11 },
				{ domain = hasFast and "fast" or "standard", tier = 2, count = 14 + mathFloor(idx * 0.5), stagger = 9 },
			}
		elseif (idx % 5) == 2 then
			return "Air & Armor Pincer", {
				{ domain = hasAir and "air" or "standard", tier = 3, count = 10 + mathFloor(idx * 0.4), stagger = 14 },
				{ domain = hasArmored and "armored" or "standard", tier = 4, count = 8 + mathFloor(idx * 0.4), stagger = 18 },
			}
		elseif (idx % 5) == 3 then
			return "Mega Swarm Siege", {
				{ domain = hasSwarm and "swarm" or "standard", tier = 1, count = mathMin(50, 38 + idx), stagger = 6 },
				{ domain = "standard", tier = 4, count = 12, stagger = 13 },
			}
		else
			return "Cloaked Heavy Strike", {
				{ domain = hasStealth and "stealth" or "standard", tier = 3, count = 14 + mathFloor(idx * 0.5), stagger = 11 },
				{ domain = hasArmored and "armored" or "standard", tier = 4, count = 9 + mathFloor(idx * 0.4), stagger = 17 },
			}
		end
	else
		-- Endless waves (31+): relentless scaling guaranteed to overwhelm fixed arenas
		local over = wave - 30
		local mod5 = wave % 5
		if mod5 == 0 then
			local bossCount = mathMin(8, 3 + mathFloor(over / 5))
			local specs = {
				{ domain = hasBoss and "boss" or "armored", tier = 5, count = bossCount, stagger = 38 },
			}
			if hasAir then
				specs[#specs + 1] = { domain = "air", tier = 4, count = mathMin(6, 2 + mathFloor(over / 6)), stagger = 30 }
			end
			specs[#specs + 1] = { domain = hasArmored and "armored" or "standard", tier = 4, count = 12, stagger = 14 }
			return "Endless Boss Wave " .. tostring(wave), specs
		elseif mod5 == 1 then
			return "Endless Phantom Blitz", {
				{ domain = hasStealth and "stealth" or "standard", tier = 3, count = mathMin(28, 18 + mathFloor(over * 0.4)), stagger = 9 },
				{ domain = hasFast and "fast" or "standard", tier = 2, count = mathMin(28, 18 + mathFloor(over * 0.4)), stagger = 8 },
			}
		elseif mod5 == 2 then
			return "Endless Sky Armada", {
				{ domain = hasAir and "air" or "standard", tier = 3, count = mathMin(16, 10 + mathFloor(over * 0.2)), stagger = 14 },
				{ domain = hasAir and "air" or "standard", tier = 4, count = mathMin(5, 2 + mathFloor(over / 6)), stagger = 28 },
			}
		elseif mod5 == 3 then
			return "Endless Iron Phalanx", {
				{ domain = hasBoss and "boss" or "armored", tier = 4, count = mathMin(4, 1 + mathFloor(over / 8)), stagger = 40 },
				{ domain = hasArmored and "armored" or "standard", tier = 4, count = mathMin(22, 14 + mathFloor(over * 0.3)), stagger = 14 },
			}
		else
			return "Endless All-Domain Surge", {
				{ domain = hasBoss and "boss" or "armored", tier = 4, count = mathMin(4, 1 + mathFloor(over / 8)), stagger = 38 },
				{ domain = hasStealth and "stealth" or "standard", tier = 3, count = 14, stagger = 10 },
				{ domain = hasAir and "air" or "standard", tier = 3, count = 12, stagger = 12 },
				{ domain = hasArmored and "armored" or "standard", tier = 4, count = 10, stagger = 15 },
			}
		end
	end
end

return getWaveBlueprint
