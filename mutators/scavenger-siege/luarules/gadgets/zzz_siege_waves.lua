function gadget:GetInfo()
	return {
		name = "Scavenger Siege strikes",
		desc = "Telegraph and send one extra squad at each enabled boss anger threshold",
		author = "Within Reason",
		layer = 100, enabled = true,
	}
end

if not gadgetHandler:IsSyncedCode() then return false end
local options = Spring.GetModOptions()
if tostring(options.scav_siege) ~= "1" then return false end

-- Hovercraft and amphibious walkers can cross water on their way to a base.
-- The repeating pattern gives each pair of rocket launchers a heavy escort.
local waves = {
	{ key = "raiders",   anger = 15, size = 10, units = { "armsh_scav" } },
	{ key = "air",       anger = 35, size = 6,  units = { "armbrawl_scav" } },
	{ key = "artillery", anger = 55, size = 12, units = { "armmh_scav", "armmh_scav", "corhal_scav" } },
	{ key = "titans",    anger = 80, size = 4,  units = { "corshiva_scav" } },
}
local second = Game.gameSpeed
local endless = options.scav_endless == true or tonumber(options.scav_endless) == 1
local lastBossCount = tonumber(options.scav_boss_count) or 1
local wasFighting = false
local scavTeam, pending
local launched, nextCheck = 0, 0
local public = { public = true }
local function set(key, value)
	Spring.SetGameRulesParam(key, value, public)
end

function gadget:Initialize()
	for _, team in ipairs(Spring.GetTeamList(1) or {}) do
		if Spring.GetTeamLuaAI(team) == "ScavengersAI" then
			scavTeam = team
			break
		end
	end
	lastBossCount = Spring.GetGameRulesParam("scavBossesTotal") or lastBossCount
	launched = Spring.GetGameRulesParam("siege_wave_mask") or 0
	set("siege_wave_mask", launched)
	set("siege_wave", 0)
end

function gadget:TeamDied(team)
	if team == scavTeam then self:GameOver() end
end

function gadget:GameOver()
	scavTeam, pending = nil, nil
	set("siege_wave", 0)
end

-- Rotate the defended base between living teams. Aim at a location so the
-- strike can be intercepted and won't track a moving or cloaked commander.
local function target(index)
	local armies = {}
	for _, team in ipairs(Spring.GetTeamList(0)) do
		local units = Spring.GetTeamUnits(team)
		if #units > 0 then armies[#armies + 1] = units end
	end
	if #armies == 0 then return end
	local units = armies[1 + (index - 1) % #armies]
	local building
	for _, id in ipairs(units) do
		local def = UnitDefs[Spring.GetUnitDefID(id)]
		if def.isFactory then
			building = id
			break
		elseif def.isBuilding and not building then
			building = id
		end
	end
	local x, _, z = Spring.GetUnitPosition(building or units[1])
	return x, z, #armies
end

-- A 7x7 formation extends up to 272 elmos from its advertised centre.
-- Keep a buffer around every defender, including during the countdown.
local function clear(x, z)
	for _, id in ipairs(Spring.GetUnitsInCylinder(x, z, 1024)) do
		if Spring.GetUnitAllyTeam(id) == 0 then return false end
	end
	return true
end

local function position(def, x, z)
	local y = Spring.GetGroundHeight(x, z)
	if def.canFly then return math.max(0, y) + 120 end
	if Spring.TestMoveOrder(def.id, x, y, z) then return y end
end

local function plan(index, frame)
	local wave = waves[index]
	local tx, tz, teams = target(index)
	if not tx then return end
	for _, name in ipairs(wave.units) do
		if not UnitDefNames[name] then return end
	end

	local x1, z1, x2, z2 = Spring.GetAllyTeamStartBox(1)
	if options.scav_scavstart == "avoid" or not x1 then
		x1, z1, x2, z2 = 0, 0, Game.mapSizeX, Game.mapSizeZ
	end
	-- Sample the Scavenger box in a different deterministic order per wave.
	-- Leave room at the map edges for the entire formation.
	for i = 0, 48 do
		local cell = (index * 13 + i * 17) % 49
		local x = math.max(256, math.min(Game.mapSizeX - 256, x1 + (x2 - x1) * (cell % 7) / 6))
		local z = math.max(256, math.min(Game.mapSizeZ - 256, z1 + (z2 - z1) * math.floor(cell / 7) / 6))
		if position(UnitDefNames[wave.units[1]], x, z) and clear(x, z) then
			local count = math.ceil(wave.size * math.min(3, 1 + 0.25 * (teams - 1)))
			local launch = frame + 30 * second
			set("siege_wave_x", x)
			set("siege_wave_z", z)
			set("siege_wave_target_x", tx)
			set("siege_wave_target_z", tz)
			set("siege_wave_frame", launch)
			set("siege_wave_count", count)
			set("siege_wave", index)
			return { index = index, frame = launch, x = x, z = z, tx = tx, tz = tz, count = count }
		end
	end
end

-- Fill concentric squares from the advertised position outwards.
local offsets = {}
for radius = 0, 3 do
	for row = -radius, radius do
		for col = -radius, radius do
			if math.max(math.abs(row), math.abs(col)) == radius then
				offsets[#offsets + 1] = { x = 64 * col, z = 64 * row }
			end
		end
	end
end

local function spawn(strike)
	if not clear(strike.x, strike.z) then return 0 end
	local pattern = waves[strike.index].units
	local goal = { strike.tx, Spring.GetGroundHeight(strike.tx, strike.tz), strike.tz }
	local sent = 0
	for _, offset in ipairs(offsets) do
		local name = pattern[1 + sent % #pattern]
		local x, z = strike.x + offset.x, strike.z + offset.z
		local y = position(UnitDefNames[name], x, z)
		if y then
			local id = Spring.CreateUnit(name, x, y, z, 0, scavTeam)
			if not id then break end
			-- Stock Scavengers AI takes over after the first fight order.
			Spring.GiveOrderToUnit(id, CMD.FIGHT, goal, 0)
			sent = sent + 1
			if sent == strike.count then break end
		end
	end
	return sent
end

function gadget:GameFrame(frame)
	if not scavTeam or frame % second ~= 0 then return end
	local fighting = Spring.GetGameRulesParam("BossFightStarted") == 1
	if endless then
		-- Stock increments the boss count once per completed round, even
		-- if the entire boss fight occurred between these one-second polls.
		local bosses = Spring.GetGameRulesParam("scavBossesTotal") or lastBossCount
		if bosses > lastBossCount or (wasFighting and not fighting) then
			pending, launched, nextCheck = nil, 0, 0
			set("siege_wave_mask", 0)
			set("siege_wave", 0)
		end
		lastBossCount, wasFighting = bosses, fighting
	end
	if frame < nextCheck then return end
	if pending then
		local sent = spawn(pending)
		if sent > 0 then
			launched = launched + 2 ^ (pending.index - 1)
			set("siege_strikes", (Spring.GetGameRulesParam("siege_strikes") or 0) + 1)
			set("siege_wave_mask", launched)
			set("siege_wave_count", sent)
			nextCheck = frame + 15 * second
		else
			-- A contested spawn point needs a new warning before relocation.
			set("siege_wave", 0)
		end
		pending = nil
		return
	end
	if Spring.GetGameRulesParam("siege_wave") ~= 0 then set("siege_wave", 0) end
	if fighting then return end
	local anger = Spring.GetGameRulesParam("scavBossAnger") or 0
	for index, wave in ipairs(waves) do
		if anger >= wave.anger and math.floor(launched / 2 ^ (index - 1)) % 2 == 0
			and tonumber(options["siege_wave_" .. wave.key]) ~= 0 then
			pending = plan(index, frame)
			nextCheck = pending and pending.frame or frame + 5 * second
			if pending then return end
		end
	end
end
