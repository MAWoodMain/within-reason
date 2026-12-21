function gadget:GetInfo()
	return {
		name = "TD Active Abilities",
		desc = "Tower Defense active support abilities: EMP Strike (AoE paralyze stun) and Juno Pulse (AoE stealth reveal + slow).",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = -10,
		enabled = true,
	}
end

local function isTdModeEnabled()
	local modOpts = (Spring.GetModOptions and Spring.GetModOptions()) or {}
	return tostring(modOpts.td_mode or "") == "1"
end

if not gadgetHandler:IsSyncedCode() then
	return false
end

--------------------------------------------------------------------------------
-- Localized APIs
--------------------------------------------------------------------------------
local spGetGameFrame = Spring.GetGameFrame
local spSetGameRulesParam = Spring.SetGameRulesParam
local spSetUnitRulesParam = Spring.SetUnitRulesParam
local spGetUnitsInCylinder = Spring.GetUnitsInCylinder
local spValidUnitID = Spring.ValidUnitID
local spGetUnitIsDead = Spring.GetUnitIsDead
local spGetUnitDefID = Spring.GetUnitDefID
local spGetUnitHealth = Spring.GetUnitHealth
local spSetUnitHealth = Spring.SetUnitHealth
local spSetUnitCloak = Spring.SetUnitCloak
local spSetUnitStealth = Spring.SetUnitStealth
local spGiveOrderToUnit = Spring.GiveOrderToUnit
local spGetGroundHeight = Spring.GetGroundHeight
local spSpawnCEG = Spring.SpawnCEG

local CMD_CLOAK = CMD and CMD.CLOAK

local mathMax = math.max
local stringLower = string.lower
local stringMatch = string.match

--------------------------------------------------------------------------------
-- Constants & State
--------------------------------------------------------------------------------
local SIM_FPS = 30
local PUBLIC_PARAM = { public = true }

local EMP_COOLDOWN_FRAMES = 35 * SIM_FPS  -- 1050 frames
local EMP_RADIUS = 360
local EMP_STUN_SECONDS_NORMAL = 4.5
local EMP_STUN_SECONDS_BOSS = 2.0
local DEFAULT_PARALYZE_DECLINE_RATE = 40

local JUNO_COOLDOWN_FRAMES = 25 * SIM_FPS -- 750 frames
local JUNO_RADIUS = 520
local JUNO_REVEAL_FRAMES = 12 * SIM_FPS   -- 360 frames
local JUNO_SLOW_FRAMES = 6 * SIM_FPS      -- 180 frames
local JUNO_SLOW_MULT_NORMAL = 0.60        -- 40% slow
local JUNO_SLOW_MULT_BOSS = 0.80          -- 20% slow

local active = false
local gameStarted = false
local empReadyFrame = 0
local junoReadyFrame = 0
local empCasts = 0
local junoCasts = 0

--------------------------------------------------------------------------------
-- Helpers
--------------------------------------------------------------------------------
local function getTD()
	GG = GG or {}
	GG.TD = GG.TD or {}
	return GG.TD
end

local function isUnitAlive(unitID)
	if not unitID or not spValidUnitID or not spValidUnitID(unitID) then
		return false
	end
	if spGetUnitIsDead and spGetUnitIsDead(unitID) then
		return false
	end
	return true
end

local function emitEvent(kind, msg, lane)
	local td = getTD()
	if td.EmitEvent then
		td.EmitEvent(kind, msg, lane and lane.id)
	end
end

local function spawnAbilityCeg(primary, fallback, wx, wz)
	if not spSpawnCEG or not wx or not wz then
		return
	end
	local wy = (spGetGroundHeight and spGetGroundHeight(wx, wz)) or 0
	local ok = pcall(spSpawnCEG, primary, wx, wy + 12, wz, 0, 1, 0)
	if not ok and fallback then
		pcall(spSpawnCEG, fallback, wx, wy + 12, wz, 0, 1, 0)
	end
end

local function isFiniteNumber(v)
	return type(v) == "number" and v == v and v ~= math.huge and v ~= -math.huge
end

local function isBossCreep(unitID, creepMeta, maxHp)
	if creepMeta ~= nil then
		if creepMeta.isBoss == true then
			return true
		end
		local domains = creepMeta.domains
		if type(domains) == "table" then
			for i = 1, #domains do
				if domains[i] == "boss" then
					return true
				end
			end
		end
		return false
	end
	return (maxHp ~= nil and maxHp >= 5000)
end

local function getCreepBaseSpeed(unitID, creepMeta, isAir)
	if creepMeta and creepMeta.baseSpeed and creepMeta.baseSpeed > 0 then
		return creepMeta.baseSpeed
	end
	if Spring.GetUnitMoveTypeData then
		local ok, data = pcall(Spring.GetUnitMoveTypeData, unitID)
		if ok and type(data) == "table" and tonumber(data.maxSpeed) and tonumber(data.maxSpeed) > 0 then
			return tonumber(data.maxSpeed)
		end
	end
	local udID = spGetUnitDefID and spGetUnitDefID(unitID)
	local ud = udID and UnitDefs and UnitDefs[udID]
	return (ud and ud.speed) or 70
end

local function setCreepMoveSpeed(unitID, isAir, speed)
	if not Spring.MoveCtrl or not speed or speed <= 0 then
		return
	end
	local mtName = nil
	if Spring.GetUnitMoveTypeData then
		local ok, data = pcall(Spring.GetUnitMoveTypeData, unitID)
		if ok and type(data) == "table" then
			mtName = data.name
		end
	end
	local payload = { maxSpeed = speed, maxWantedSpeed = speed }
	if mtName == "gunship" and Spring.MoveCtrl.SetGunshipMoveTypeData then
		pcall(Spring.MoveCtrl.SetGunshipMoveTypeData, unitID, payload)
	elseif (mtName == "air" or isAir) and Spring.MoveCtrl.SetAirMoveTypeData then
		pcall(Spring.MoveCtrl.SetAirMoveTypeData, unitID, payload)
	elseif Spring.MoveCtrl.SetGroundMoveTypeData then
		pcall(Spring.MoveCtrl.SetGroundMoveTypeData, unitID, payload)
	end
end

--------------------------------------------------------------------------------
-- Ability Execution
--------------------------------------------------------------------------------
local function castEmpStrike(wx, wz, curFrame, lane)
	if curFrame < (lane and lane.empReadyFrame or empReadyFrame) then
		emitEvent("warn", "EMP Strike is on cooldown", lane)
		return false, "on_cooldown"
	end

	local td = getTD()
	local creepTeam = td.creepTeam or 1
	local creepsMap = td.creeps or {}

	empCasts = empCasts + 1
	local ready = curFrame + EMP_COOLDOWN_FRAMES
	if lane then
		lane.empReadyFrame = ready
		td.SetLaneParam(lane, "emp_ready_frame", ready)
	else
		empReadyFrame = ready
		if spSetGameRulesParam then spSetGameRulesParam("td_emp_ready_frame", ready, PUBLIC_PARAM) end
	end

	local affected = 0
	local units = (spGetUnitsInCylinder and spGetUnitsInCylinder(wx, wz, EMP_RADIUS, creepTeam)) or {}
	for i = 1, #units do
		local u = units[i]
		if isUnitAlive(u) and (not lane or (creepsMap[u] and creepsMap[u].laneId == lane.id)) then
			local maxHp = nil
			if spGetUnitHealth then
				_, maxHp = spGetUnitHealth(u)
			end
			local hpRef = (maxHp and maxHp > 0) and maxHp or 200
			local boss = isBossCreep(u, creepsMap[u], hpRef)
			local declineRate = (Game and tonumber(Game.paralyzeDeclineRate)) or DEFAULT_PARALYZE_DECLINE_RATE
			if declineRate <= 0 then
				declineRate = DEFAULT_PARALYZE_DECLINE_RATE
			end
			local stunSecs = boss and EMP_STUN_SECONDS_BOSS or EMP_STUN_SECONDS_NORMAL
			local paraVal = hpRef * (1.0 + (stunSecs / declineRate))
			if spSetUnitHealth then
				spSetUnitHealth(u, { paralyze = paraVal })
			end
			if spSetUnitRulesParam then
				spSetUnitRulesParam(u, "td_emp_stunned_frame", curFrame, PUBLIC_PARAM)
			end
			affected = affected + 1
		end
	end

	spawnAbilityCeg("genericshellexplosion-huge-lightning", "commander-spawn", wx, wz)
	emitEvent("emp", "EMP Strike stunned " .. tostring(affected) .. " creeps!", lane)
	return true, affected
end

local function castJunoPulse(wx, wz, curFrame, lane)
	if curFrame < (lane and lane.junoReadyFrame or junoReadyFrame) then
		emitEvent("warn", "Juno Pulse is on cooldown", lane)
		return false, "on_cooldown"
	end

	local td = getTD()
	local creepTeam = td.creepTeam or 1
	local creepsMap = td.creeps or {}
	local stealthMap = td.stealthCreeps or {}
	td.junoRevealUntil = td.junoRevealUntil or {}
	td.slowedCreeps = td.slowedCreeps or {}

	junoCasts = junoCasts + 1
	local ready = curFrame + JUNO_COOLDOWN_FRAMES
	if lane then
		lane.junoReadyFrame = ready
		td.SetLaneParam(lane, "juno_ready_frame", ready)
	else
		junoReadyFrame = ready
		if spSetGameRulesParam then spSetGameRulesParam("td_juno_ready_frame", ready, PUBLIC_PARAM) end
	end

	local revealUntil = curFrame + JUNO_REVEAL_FRAMES
	local slowUntil = curFrame + JUNO_SLOW_FRAMES
	local affected = 0

	local units = (spGetUnitsInCylinder and spGetUnitsInCylinder(wx, wz, JUNO_RADIUS, creepTeam)) or {}
	for i = 1, #units do
		local u = units[i]
		if isUnitAlive(u) and (not lane or (creepsMap[u] and creepsMap[u].laneId == lane.id)) then
			local creepMeta = creepsMap[u]
			local maxHp = nil
			if spGetUnitHealth then
				_, maxHp = spGetUnitHealth(u)
			end
			local boss = isBossCreep(u, creepMeta, maxHp)

			-- Reveal stealth creeps immediately & extend Juno reveal timer
			td.junoRevealUntil[u] = revealUntil
			if spSetUnitRulesParam then
				spSetUnitRulesParam(u, "td_revealed_until", revealUntil, PUBLIC_PARAM)
			end
			if stealthMap[u] then
				if td.SetStealthCreepRevealed then
					td.SetStealthCreepRevealed(u, true)
				else
					if GG and GG.SetWantedCloaked then
						GG.SetWantedCloaked(u, 0)
					end
					if spGiveOrderToUnit and CMD_CLOAK then
						spGiveOrderToUnit(u, CMD_CLOAK, { 0 }, 0)
					end
					if spSetUnitCloak then
						spSetUnitCloak(u, false, 10000)
						spSetUnitCloak(u, 0)
					end
					if spSetUnitStealth then
						spSetUnitStealth(u, false)
					end
					if spSetUnitRulesParam then
						spSetUnitRulesParam(u, "td_stealth_revealed", 1, PUBLIC_PARAM)
					end
				end
			end

			-- Apply movement slow while preserving original baseSpeed for clean restoration
			local udID = spGetUnitDefID and spGetUnitDefID(u)
			local ud = udID and UnitDefs and UnitDefs[udID]
			local isAir = (creepMeta and creepMeta.isAir) or (ud and ud.canFly == true) or false
			local existingSlow = td.slowedCreeps[u]
			local baseSpeed = (existingSlow and existingSlow.baseSpeed) or getCreepBaseSpeed(u, creepMeta, isAir)
			local slowMult = boss and JUNO_SLOW_MULT_BOSS or JUNO_SLOW_MULT_NORMAL
			local slowedSpeed = mathMax(10, baseSpeed * slowMult)

			if not lane then setCreepMoveSpeed(u, isAir, slowedSpeed) end
			td.slowedCreeps[u] = {
				untilFrame = slowUntil,
				speed = slowedSpeed,
				baseSpeed = baseSpeed,
				isAir = isAir,
			}
			if spSetUnitRulesParam then
				spSetUnitRulesParam(u, "td_slowed_until", slowUntil, PUBLIC_PARAM)
			end

			affected = affected + 1
		end
	end

	spawnAbilityCeg("juno-explo", "commander-spawn", wx, wz)
	emitEvent("juno", "Juno Pulse revealed & slowed " .. tostring(affected) .. " creeps!", lane)
	return true, affected
end

local function castAbility(kind, wx, wz, laneId)
	local td = getTD()
	if td.gameOver then
		return false, "game_over"
	end
	local xNum = tonumber(wx)
	local zNum = tonumber(wz)
	if not isFiniteNumber(xNum) or not isFiniteNumber(zNum) then
		return false, "invalid_coords"
	end

	local curFrame = (spGetGameFrame and spGetGameFrame()) or 0
	local lane = td.lanes and td.lanes[laneId]
	if td.versus and (not lane or lane.lives <= 0 or not td.LaneAt or td.LaneAt(xNum, zNum) ~= laneId) then
		return false, "invalid_lane"
	end
	local k = stringLower(tostring(kind or ""))
	if k == "emp" then
		return castEmpStrike(xNum, zNum, curFrame, lane)
	elseif k == "juno" then
		return castJunoPulse(xNum, zNum, curFrame, lane)
	end
	return false, "unknown_ability"
end

--------------------------------------------------------------------------------
-- Gadget Callins
--------------------------------------------------------------------------------
function gadget:Initialize()
	if not isTdModeEnabled() then
		gadgetHandler:RemoveGadget(self)
		return
	end

	active = true
	gameStarted = ((spGetGameFrame and spGetGameFrame()) or 0) > 0
	empReadyFrame = 0
	junoReadyFrame = 0
	empCasts = 0
	junoCasts = 0

	local td = getTD()
	td.junoRevealUntil = td.junoRevealUntil or {}
	td.slowedCreeps = td.slowedCreeps or {}
	td.CastAbility = castAbility
	td.GetAbilityTelemetryCounts = function()
		return {
			empCasts = empCasts,
			junoCasts = junoCasts,
		}
	end

	if spSetGameRulesParam then
		spSetGameRulesParam("td_emp_ready_frame", empReadyFrame, PUBLIC_PARAM)
		spSetGameRulesParam("td_emp_cooldown_frames", EMP_COOLDOWN_FRAMES, PUBLIC_PARAM)
		spSetGameRulesParam("td_emp_radius", EMP_RADIUS, PUBLIC_PARAM)
		spSetGameRulesParam("td_juno_ready_frame", junoReadyFrame, PUBLIC_PARAM)
		spSetGameRulesParam("td_juno_cooldown_frames", JUNO_COOLDOWN_FRAMES, PUBLIC_PARAM)
		spSetGameRulesParam("td_juno_radius", JUNO_RADIUS, PUBLIC_PARAM)
	end
end

function gadget:GameStart()
	if not active then
		return
	end
	gameStarted = true
end

function gadget:GameFrame(frame)
	if not active or frame <= 0 or (frame % 10) ~= 0 then
		return
	end

	local td = getTD()
	local slowed = td.slowedCreeps
	if slowed then
		for unitID, entry in pairs(slowed) do
			if not isUnitAlive(unitID) then
				slowed[unitID] = nil
			elseif frame >= (entry.untilFrame or 0) then
				if not td.versus then setCreepMoveSpeed(unitID, entry.isAir, entry.baseSpeed) end
				if spSetUnitRulesParam then
					spSetUnitRulesParam(unitID, "td_slowed_until", 0, PUBLIC_PARAM)
				end
				slowed[unitID] = nil
			end
		end
	end

	local reveals = td.junoRevealUntil
	if reveals then
		for unitID, untilFrame in pairs(reveals) do
			if not isUnitAlive(unitID) then
				reveals[unitID] = nil
			elseif frame >= untilFrame then
				if spSetUnitRulesParam then
					spSetUnitRulesParam(unitID, "td_revealed_until", 0, PUBLIC_PARAM)
				end
				reveals[unitID] = nil
			end
		end
	end
end

function gadget:RecvLuaMsg(msg, playerID)
	if not active or type(msg) ~= "string" then
		return
	end
	local td = getTD()
	if td.IsAuthorizedPlayer and not td.IsAuthorizedPlayer(playerID) then
		return
	end

	local kind, wxStr, wzStr = stringMatch(msg, "^td_ability:([^:]+):([^:]+):([^:]+)$")
	if kind then
		local frame = (spGetGameFrame and spGetGameFrame()) or 0
		if not gameStarted and frame <= 0 then
			return
		end
		castAbility(kind, tonumber(wxStr), tonumber(wzStr), td.PlayerLane and td.PlayerLane(playerID))
	end
end
