-- Synced TD progression. All hit bonuses are relative to the ranked hit.
-- The HUD gets the unconditional multiplier and a preview of the specialization.
local damageByRank = {
	[0] = 1, 1.10, 1.22, 1.37, 1.56, 1.80, 2.10, 2.45, 2.85, 3.35, 4,
}

local function domain(name)
	return function(creep)
		for _, d in ipairs(creep.domains or (creep.creepDef and creep.creepDef.domains) or {}) do
			if d == name then return true end
		end
		return false
	end
end

local function wounded(creep, hp) return hp <= 0.40 end
local function fresh(creep, hp) return hp >= 0.75 end
local function heavy(creep) return creep.creepDef and (creep.creepDef.tier or 1) >= 3 end
local function boss(creep) return creep.isBoss end
local function splitting(creep) return creep.creepDef and creep.creepDef.splitInto end
local function child(creep) return (creep.splitDepth or 0) > 0 end

local function specialize(name, regular, special, condition, targets)
	return {
		name = name, damage = regular / 100, special = special / 100, condition = condition,
		description = string.format("+%d%% damage, +%d%% instead %s.", regular - 100, special - 100, targets),
	}
end

-- Marks affect subsequent hits. Refreshing a mark extends it without stacking.
local function mark(name, damage, seconds)
	return {
		name = name, damage = damage / 100, markSeconds = seconds,
		description = string.format("+%d%% damage. Hits expose targets to +20%% damage for %ds.", damage - 100, seconds),
	}
end

local beacon = {
	name = "Watchtower", radius = 2.1, aura = 1.20,
	description = "+20% radius. Enemies in range take +20% damage. No stacking.",
}
local overdrive = { name = "Overdrive", damage = 1.55, description = "+55% damage on every hit." }

local evolutions = {
	zzz_td_twr_llt = specialize("Flashpoint", 130, 200, domain("fast"), "vs fast creeps"),
	zzz_td_twr_twin = specialize("Crossfire", 135, 185, wounded, "vs targets at 40% HP or less"),
	zzz_td_twr_hlt = specialize("Sun Lance", 130, 185, fresh, "vs targets at 75% HP or more"),
	zzz_td_twr_claw = mark("Storm Talon", 140, 2),
	zzz_td_twr_guard = specialize("Scattershot", 135, 210, domain("swarm"), "vs swarms"),
	zzz_td_twr_pun = mark("Sunder Cannon", 125, 4),
	zzz_td_twr_pb = specialize("Rail Driver", 130, 185, domain("armored"), "vs armored creeps"),
	zzz_td_twr_vipe = specialize("Deathstinger", 125, 215, wounded, "vs targets at 40% HP or less"),
	zzz_td_twr_anni = specialize("Starbreaker", 125, 190, boss, "vs bosses"),
	zzz_td_twr_doom = {
		name = "Event Horizon", damage = 1.25, ramp = 0.75,
		description = "+25% damage, rising to +100% as the target loses HP.",
	},
	zzz_td_twr_flak = mark("Shrapnel Storm", 135, 3),
	zzz_td_twr_cir = specialize("Sky Reaper", 135, 200, wounded, "vs targets at 40% HP or less"),
	zzz_td_twr_mercury = specialize("Orbital Strike", 130, 190, heavy, "vs tier 3+ aircraft"),
	zzz_td_twr_sensor = beacon,

	zzz_skyfair_springneedle = specialize("Silver Stitch", 135, 200, child, "vs split offspring"),
	zzz_skyfair_spoolspinner = mark("Snare Loom", 135, 2),
	zzz_skyfair_confettimortar = specialize("Grand Finale", 135, 205, splitting, "vs splitting floats"),
	zzz_skyfair_rivetpress = specialize("Piledriver", 130, 185, heavy, "vs tier 3+ creeps"),
	zzz_skyfair_kitereel = specialize("Windlass", 130, 195, fresh, "vs targets at 75% HP or more"),
	zzz_skyfair_skylance = specialize("Cloud Piercer", 130, 200, heavy, "vs tier 3+ aircraft"),
	zzz_skyfair_lanternhouse = {
		name = "Festival Lights", radius = 2.1, aura = 1.15, stealthAura = 1.50,
		description = "+20% radius. +15% damage in range, +50% vs stealth. No stacking.",
	},
}

local function evolutionFor(tower)
	return evolutions[tower.id] or (tower.isSensor and beacon or overdrive)
end

local function radius(base, rank, evolution)
	-- A quarter of the damage gain gives 75% extra radius at rank 10.
	local factor = evolution and evolution.radius or (1 + (damageByRank[rank] - 1) / 4)
	return math.floor(base * factor + 0.5)
end

local function hitMultiplier(evolution, creep, healthFraction, frame)
	local mult = 1
	if creep and (creep.exposedUntil or 0) > frame then mult = 1.20 end
	if not evolution then return mult end
	if evolution.markSeconds and creep then
		creep.exposedUntil = math.max(creep.exposedUntil or 0, frame + Game.gameSpeed * evolution.markSeconds)
	elseif evolution.ramp then
		return mult * (evolution.damage + evolution.ramp * (1 - healthFraction))
	elseif evolution.condition and creep and evolution.condition(creep, healthFraction) then
		return mult * evolution.special
	end
	return mult * (evolution.damage or 1)
end

return {
	evolutions = evolutions,
	damageByRank = damageByRank,
	radius = radius,
	evolutionFor = evolutionFor,
	hitMultiplier = hitMultiplier,
}
