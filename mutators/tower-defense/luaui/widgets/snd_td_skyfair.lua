function widget:GetInfo()
	return {
		name = "Skyfair TD Audio",
		desc = "Original Skyfair tower, float, event and waterfront sounds.",
		author = "Within Reason",
		license = "GNU GPL, v2 or later",
		layer = -15,
		enabled = true,
	}
end

-- All playback and mixing are local to the client.
local COMMON = "sounds/skyfair/"
local TOWERS = {
	springneedle = true, spoolspinner = true, confettimortar = true,
	rivetpress = true, kitereel = true, lanternhouse = true,
}
local CREEPS = {
	pip = "pop", twinpod = "seam_1", concertina = "seam_2",
	carousel = "seam_2", button = "pop", whistler = "pop",
	clamp = "armor_1", mistbell = "pop", skimmer = "pop",
	manta = "armor_2", drummajor = "seam_1", grandwhale = "seam_2",
}
local BOSS = { drummajor = "boss_drum", grandwhale = "boss_whale" }
local POP_WINDOW = 0.060
local POP_RADIUS_SQ = 320 * 320
local MAX_POPS = 8
local POP_DURATION = 0.27
local MAX_TOWERS = 6
local AMBIENCE = COMMON .. "waterfront.ogg"

local active, pier = false, false
local units, defs, candidates, revealUnits = {}, {}, {}, {}
local groups, popEnds, towerEnds = {}, {}, {}
local now, popIndex = 0, 0
local lastEvent, lastWave, lastState, lastLeaks, lastBuilt
local streamOwned, streamRetry = false, 0
local lastLeakSound = -10
local lastSpecial = {}
local criticalUntil = -1

local function hasSkyfairCreepDef()
	for _, ud in pairs(UnitDefs or {}) do
		local name = string.match(ud.name or "", "^zzz_skyfair_([a-z0-9]+)$")
		if name and CREEPS[name] then
			return true
		end
	end
	return false
end

local function optionEnabled()
	local opts = Spring.GetModOptions() or {}
	if tostring(opts.td_mode or "") ~= "1" then return false, false end
	local isPier = opts.td_layout == "whaletail_pier"
	local pack = tostring(opts.td_creep_pack or "")
	local selected = pack == "skyfair"
		or (pack == "all" and hasSkyfairCreepDef())
		or string.find(tostring(opts.td_enabled_towers or ""), "zzz_skyfair_", 1, true) ~= nil
	return isPier or selected, isPier
end

local function audible(channel)
	local get = Spring.GetConfigInt
	if not get then return true end
	if (get("snd_volmaster", 100) or 100) <= 0 then return false end
	return (get(channel, 100) or 100) > 0
end

local function play(path, volume, x, y, z, channel)
	if not active then return end
	channel = channel or "battle"
	if not audible(channel == "ui" and "snd_volui" or "snd_volbattle") then return end
	if x and y and z then
		Spring.PlaySoundFile(path, volume, x, y, z, channel)
	else
		Spring.PlaySoundFile(path, volume, channel)
	end
end

local function common(name, volume, x, y, z, channel)
	play(COMMON .. name .. ".wav", volume, x, y, z, channel)
end

local function tower(name, x, y, z)
	if now < criticalUntil then return end
	for i = #towerEnds, 1, -1 do
		if towerEnds[i] <= now then table.remove(towerEnds, i) end
	end
	if #towerEnds >= MAX_TOWERS then return end
	play("sounds/skyfair/" .. name .. ".wav", name == "lanternhouse" and .42 or .46, x, y, z)
	towerEnds[#towerEnds+1] = now + .30
end

local function critical(name)
	-- Reserve the foreground for life loss and boss arrivals.
	criticalUntil = now + .35
	common(name, .72, nil, nil, nil, "ui")
end

local function track(unitID, defID, initial)
	local def = defs[defID]
	if not def then
		-- TD may mix built-in stealth creeps with a Skyfair Lantern.
		-- Their reveal flag is assigned after the unit is created.
		candidates[unitID] = true
		return
	end
	local x, y, z = Spring.GetUnitPosition(unitID)
	local u = { def = def, x = x, y = y, z = z }
	if def.tower then
		u.fire = Spring.GetUnitRulesParam(unitID, "td_skyfair_fire")
	elseif def.name == "mistbell" then
		u.revealed = Spring.GetUnitRulesParam(unitID, "td_stealth_revealed") == 1
	end
	units[unitID] = u
	if not initial and BOSS[def.name] then
		-- Boss calls stay audible even at a distant part of the lane.
		critical(BOSS[def.name])
	end
end

local function identifyRevealUnits()
	for unitID in pairs(candidates) do
		local flag = Spring.GetUnitRulesParam(unitID, "td_stealth_revealed")
		if flag ~= nil then revealUnits[unitID] = flag == 1 end
		candidates[unitID] = nil
	end
end

local function queuePop(x, y, z)
	for i = 1, #groups do
		local g = groups[i]
		local dx, dz = (x or 0) - (g.x or 0), (z or 0) - (g.z or 0)
		if now <= g.due and dx*dx + dz*dz <= POP_RADIUS_SQ then
			g.count = g.count + 1
			return
		end
	end
	groups[#groups+1] = { x = x, y = y, z = z, count = 1, due = now + POP_WINDOW }
end

local function pumpPops()
	for i = #popEnds, 1, -1 do
		if popEnds[i] <= now then table.remove(popEnds, i) end
	end
	for i = #groups, 1, -1 do
		local g = groups[i]
		if g.due <= now then
			if now >= criticalUntil and #popEnds < MAX_POPS and audible("snd_volbattle") then
				popIndex = popIndex % 4 + 1
				common("pop_" .. popIndex, math.min(.58, .32 + .055*(g.count-1)), g.x, g.y, g.z)
				popEnds[#popEnds+1] = now + POP_DURATION
			end
			table.remove(groups, i)
		end
	end
end

local function special(name, x, y, z)
	-- Limit repeated seam and armor transients in dense crowds.
	if now < criticalUntil then return end
	if now - (lastSpecial[name] or -10) < .08 then return end
	lastSpecial[name] = now
	common(name, .48, x, y, z)
end

local function nearLantern(x, z)
	if not x or not z then return false end
	for unitID, u in pairs(units) do
		if u.def.name == "lanternhouse" and u.x and u.z then
			local dx, dz = x-u.x, z-u.z
			local radius = Spring.GetUnitRulesParam(unitID, "td_detector_radius") or 650
			if dx*dx + dz*dz <= radius*radius then return true end
		end
	end
	return false
end

local function pollUnits(frame)
	identifyRevealUnits()
	for unitID, u in pairs(units) do
		if frame % 8 == 0 then
			local x, y, z = Spring.GetUnitPosition(unitID)
			if x then u.x, u.y, u.z = x, y, z end
		end
		if u.def.tower and u.def.name ~= "lanternhouse" then
			local fire = Spring.GetUnitRulesParam(unitID, "td_skyfair_fire")
			if fire and fire ~= u.fire then
				u.fire = fire
				tower(u.def.name, u.x, u.y, u.z)
			end
		elseif u.def.name == "mistbell" and frame % 3 == 0 then
			local revealed = Spring.GetUnitRulesParam(unitID, "td_stealth_revealed") == 1
			if revealed and not u.revealed and nearLantern(u.x, u.z) then
				tower("lanternhouse", u.x, u.y, u.z)
			end
			u.revealed = revealed
		end
	end
	if frame % 3 == 0 then
		for unitID, wasRevealed in pairs(revealUnits) do
			local revealed = Spring.GetUnitRulesParam(unitID, "td_stealth_revealed") == 1
			if revealed and not wasRevealed then
				local x, y, z = Spring.GetUnitPosition(unitID)
				if nearLantern(x, z) then tower("lanternhouse", x, y, z) end
			end
			revealUnits[unitID] = revealed
		end
	end
end

local function pollEvents()
	local get = Spring.GetGameRulesParam
	local leaks = tonumber(get("td_stats_leaks")) or 0
	if leaks > (lastLeaks or leaks) and now - lastLeakSound >= .35 then
		critical("leak")
		lastLeakSound = now
	end
	lastLeaks = leaks
	local built = tonumber(get("td_stats_towers_built")) or 0
	if built > (lastBuilt or built) then common("build", .48, nil, nil, nil, "ui") end
	lastBuilt = built

	local event = get("td_last_event")
	if event and event ~= lastEvent then
		local kind = string.match(tostring(event), "^[^:]+:([^:]+):")
		if kind == "sell" then common("sell", .48, nil, nil, nil, "ui")
		elseif kind == "levelup" or kind == "rankup" then common("rank", .53, nil, nil, nil, "ui") end
	end
	lastEvent = event

	local wave = tonumber(get("td_wave")) or 0
	local state = get("td_state")
	if state ~= lastState then
		if state == "WAVE_ACTIVE" and wave ~= lastWave then common("wave_start", .58, nil, nil, nil, "ui")
		elseif state == "VICTORY" then common("victory", .72, nil, nil, nil, "ui")
		elseif state == "DEFEAT" then common("defeat", .72, nil, nil, nil, "ui") end
	end
	lastWave, lastState = wave, state
end

local function stopAmbience()
	if streamOwned and Spring.StopSoundStream then Spring.StopSoundStream() end
	streamOwned = false
	streamRetry = 0
end

local function updateAmbience()
	if not pier or not Spring.PlaySoundStream then return end
	if not audible("snd_volmusic") then
		if streamOwned then stopAmbience() end
		return
	end
	local _, duration = Spring.GetSoundStreamTime()
	if streamOwned and duration and duration > 0 then
		-- Reopen on the first update after the stream finishes.
		streamRetry = now
		return
	end
	-- Throttle failed starts on clients without an audio device.
	if now < streamRetry then return end
	Spring.PlaySoundStream(AMBIENCE, .24, false)
	streamOwned = true
	streamRetry = now + .5
end

function widget:Initialize()
	active, pier = optionEnabled()
	if not active then
		widgetHandler:RemoveWidget(self)
		return
	end
	for id, ud in pairs(UnitDefs or {}) do
		local base = ud.customParams and ud.customParams.td_base_tower
		local name = string.match(base or ud.name or "", "^zzz_skyfair_([a-z0-9]+)$")
		if name and (TOWERS[name] or CREEPS[name]) then
			defs[id] = { name = name, tower = TOWERS[name] }
		end
	end
	local all = Spring.GetAllUnits() or {}
	for i = 1, #all do
		local id = all[i]
		track(id, Spring.GetUnitDefID(id), true)
	end
	-- Seed snapshots on reload so old events do not replay.
	local get = Spring.GetGameRulesParam
	lastEvent = get("td_last_event")
	lastWave = tonumber(get("td_wave")) or 0
	lastState = get("td_state")
	lastLeaks = tonumber(get("td_stats_leaks")) or 0
	lastBuilt = tonumber(get("td_stats_towers_built")) or 0
end

function widget:UnitCreated(unitID, unitDefID)
	if active then track(unitID, unitDefID, false) end
end

function widget:UnitDestroyed(unitID, unitDefID, _, attackerID)
	if not active then return end
	candidates[unitID], revealUnits[unitID] = nil, nil
	local u = units[unitID]
	units[unitID] = nil
	if not u or u.def.tower then return end
	-- Leaks are destroyed without an attacker. Their life-loss event supplies the warning.
	if not attackerID then return end
	local x, y, z = Spring.GetUnitPosition(unitID)
	x, y, z = x or u.x, y or u.y, z or u.z
	local kind = CREEPS[u.def.name]
	if kind == "pop" then
		queuePop(x, y, z)
	elseif kind then
		special(kind, x, y, z)
	end
end

function widget:GameFrame(frame)
	if not active then return end
	pollEvents()
	pollUnits(frame)
end

function widget:Update(dt)
	if not active then return end
	now = now + (dt or 0)
	pumpPops()
	updateAmbience()
end

function widget:Shutdown()
	if active and pier then stopAmbience() end
	active = false
	groups, popEnds, towerEnds, units, defs, candidates, revealUnits = {}, {}, {}, {}, {}, {}, {}
end
