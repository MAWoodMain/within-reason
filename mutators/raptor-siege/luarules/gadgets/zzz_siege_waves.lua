function gadget:GetInfo()
	return {
		name = "Hell Raptors bonus waves",
		desc = "Adds optional attacks from active Raptor hives as the queens grow angry",
		author = "Within Reason",
		layer = 10, -- read the native Raptor Defense Spawner's counters after its update
		enabled = true,
	}
end

if not gadgetHandler:IsSyncedCode() then return false end

local options = Spring.GetModOptions()
local fps = Game.gameSpeed
local swarm = "raptor_allterrain_swarmer_basic_t2_v1"
-- Keep the rotation and unlock thresholds in sync with SIEGE_WAVES.
local waves = {
	{ id = "swarm",      anger = 0,  size = 18, unit = swarm },
	{ id = "air",        anger = 15, size = 12, unit = "raptor_air_gunship_basic_t2_v1" },
	{ id = "assault",    anger = 30, size = 6,  unit = "raptor_allterrain_assault_basic_t2_v1" },
	{ id = "artillery",  anger = 45, size = 4,  unit = "raptor_allterrain_arty_basic_t2_v1" },
	{ id = "matriarch",  anger = 60, size = 10, unit = "raptor_matriarch_basic", escort = swarm },
	{ id = "bombers",    anger = 75, size = 10, unit = "raptor_air_bomber_acid_t2_v1" },
}
local enabled = {}
for id in string.gmatch(options.siege_waves or "none", "[^,]+") do
	enabled[id] = true
end

local team, graceEnd, scale
local count, cursor, nextFrame = 0, 0, 0
local hiveCursor = 0
local upcoming
local read = Spring.GetGameRulesParam
local public = { public = true }

local function publish(key, value)
	Spring.SetGameRulesParam(key, value, public)
end

local function schedule(wave, frame)
	upcoming, nextFrame = wave, wave and frame or 0
	publish("siege_next_wave", wave and wave.id or "none")
	publish("siege_next_frame", nextFrame)
end

local function selectWave(anger)
	for offset = 1, #waves do
		local index = (cursor + offset - 1) % #waves + 1
		local wave = waves[index]
		if enabled[wave.id] and anger >= wave.anger and UnitDefNames[wave.unit] then
			cursor = index
			return wave
		end
	end
end

local function spawn(name, cx, cz)
	local def = UnitDefNames[name]
	if not def then return false end
	for attempt = 1, 8 do
		local angle = math.random() * 2 * math.pi
		local radius = 96 + attempt * 24
		local x, z = cx + radius * math.cos(angle), cz + radius * math.sin(angle)
		if x > 32 and x < Game.mapSizeX - 32 and z > 32 and z < Game.mapSizeZ - 32 then
			local y = math.max(0, Spring.GetGroundHeight(x, z))
			if def.canFly or Spring.TestMoveOrder(def.id, x, y, z) then
				local unit = Spring.CreateUnit(name, x, y, z, 3, team)
				if unit then
					-- BAR assigns idle, unsquadded Raptors a fight order to a live enemy.
					Spring.SetUnitRulesParam(unit, "siege_wave", count + 1)
					return true
				end
				return false
			end
		end
	end
	return false
end

local function launch(wave)
	-- BAR can redistribute team limits. Leave 20% of the smaller cap for native spawns.
	local teamMax = Spring.GetTeamMaxUnits and Spring.GetTeamMaxUnits(team) or Game.maxUnits
	local room = math.floor(math.min(Game.maxUnits, teamMax) * 0.8) - Spring.GetTeamUnitCount(team)
	if room <= 0 then return false end
	local hives = Spring.GetTeamUnitsByDefs(team, UnitDefNames.raptor_hive.id)
	if #hives == 0 then return false end
	-- Advance even on failure so a blocked hive cannot stall the whole rotation.
	local x, _, z = Spring.GetUnitPosition(hives[hiveCursor % #hives + 1])
	hiveCursor = hiveCursor + 1
	if not x or not spawn(wave.unit, x, z) then return false end
	local size = math.min(room, 96, math.ceil(wave.size * scale))
	for i = 2, size do
		spawn(wave.escort or wave.unit, x, z)
	end
	return true
end

function gadget:Initialize()
	team = BAR.Utilities.GetRaptorTeamID()
	if not team then
		gadgetHandler:RemoveGadget(self)
		return
	end
	local defenders = math.max(1, #Spring.GetTeamList() - 2) -- exclude Gaia and Raptors
	scale = math.sqrt(defenders) * (tonumber(options.siege_spawn) or 1)
	graceEnd = math.ceil((read("raptorGracePeriod") or 0) * fps)
	publish("siege_grace_end", graceEnd)
	publish("siege_wave_count", count)
	publish("siege_anger", 0)
	publish("siege_queens_killed", 0)
	schedule(nil, 0)
end

local function publishProgress()
	local anger = read("raptorQueenAnger") or 0
	publish("siege_anger", anger)
	publish("siege_queens_killed", read("raptorQueensKilled") or 0)
	return anger
end

function gadget:GameFrame(frame)
	if frame % fps ~= 0 then return end
	local anger = publishProgress()
	if not upcoming then
		local wave = selectWave(anger)
		if wave then schedule(wave, math.max(frame, graceEnd) + 45 * fps) end
	elseif frame >= nextFrame then
		if launch(upcoming) then
			count = count + 1
			publish("siege_wave_count", count)
			schedule(selectWave(anger), frame + 90 * fps)
		else
			-- No live hives, space or safe spawn point. Retry the same wave.
			schedule(upcoming, frame + 10 * fps)
		end
	end
end

local function stop()
	publishProgress()
	schedule(nil, 0)
	gadgetHandler:RemoveGadget(gadget)
end

function gadget:TeamDied(teamID)
	if teamID == team then stop() end
end

function gadget:GameOver()
	stop()
end
