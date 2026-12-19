local gadget = gadget ---@type Gadget

function gadget:GetInfo()
	return {
		name = "Aegis-J Counter-Pulse Juno Interceptor",
		desc = "Intercepts incoming Juno EMP missiles targeting inside Aegis-J battery coverage using native stockpile.",
		author = "Within Reason",
		version = "1.0",
		date = "2026-12-19",
		license = "GNU GPL, v2 or later",
		layer = 0,
		enabled = true,
	}
end

local UNIT_NAME = "zzz_aegis_juno_battery"
local DEFAULT_COVERAGE = 1400

local function getBatteryCoverage(unitDefID)
	local ud = UnitDefs[unitDefID]
	if not ud then
		return DEFAULT_COVERAGE
	end
	local cp = ud.customParams or {}
	local baseCov = tonumber(cp.juno_coverage) or DEFAULT_COVERAGE
	local mult = tonumber(cp.coverage_mult) or 1.0
	if mult < 0.25 then
		mult = 0.25
	elseif mult > 4.0 then
		mult = 4.0
	end
	return baseCov * mult
end

--------------------------------------------------------------------------------
-- SYNCED
--------------------------------------------------------------------------------
if gadgetHandler:IsSyncedCode() then
	local spGetAllUnits = Spring.GetAllUnits
	local spGetUnitDefID = Spring.GetUnitDefID
	local spGetUnitTeam = Spring.GetUnitTeam
	local spGetUnitAllyTeam = Spring.GetUnitAllyTeam
	local spGetUnitPosition = Spring.GetUnitPosition
	local spGetUnitHealth = Spring.GetUnitHealth
	local spGetUnitIsStunned = Spring.GetUnitIsStunned
	local spGetUnitStockpile = Spring.GetUnitStockpile
	local spSetUnitStockpile = Spring.SetUnitStockpile
	local spGetUnitPiecePosDir = Spring.GetUnitPiecePosDir
	local spValidUnitID = Spring.ValidUnitID
	local spSetUnitRulesParam = Spring.SetUnitRulesParam
	local spGetUnitRulesParam = Spring.GetUnitRulesParam
	local spSetGameRulesParam = Spring.SetGameRulesParam
	local spGetGameFrame = Spring.GetGameFrame
	local spGetGroundHeight = Spring.GetGroundHeight
	local spGetProjectilePosition = Spring.GetProjectilePosition
	local spGetProjectileVelocity = Spring.GetProjectileVelocity
	local spGetProjectileTarget = Spring.GetProjectileTarget
	local spGetProjectileTeamID = Spring.GetProjectileTeamID
	local spDeleteProjectile = Spring.DeleteProjectile
	local spGetFeaturePosition = Spring.GetFeaturePosition
	local spGetTeamInfo = Spring.GetTeamInfo
	local spSpawnCEG = Spring.SpawnCEG
	local spGetScriptEnv = Spring.UnitScript and Spring.UnitScript.GetScriptEnv
	local spCallAsUnit = Spring.UnitScript and Spring.UnitScript.CallAsUnit

	local UNIT_TARGET = string.byte("u")
	local FEATURE_TARGET = string.byte("f")
	local GROUND_TARGET = string.byte("g")
	local PROJ_TARGET = string.byte("p")

	local batteryDefID = nil
	local junoWeaponDefs = {}

	-- Deterministic arrays + lookup maps for replay-safe iteration
	local batteryMap = {}       -- unitID -> battery record
	local batteryOrder = {}     -- array of unitIDs
	local trackedJunos = {}     -- proID -> juno record
	local trackedJunoOrder = {} -- array of proIDs
	local activeInterceptors = {}
	local nextInterceptorId = 1
	local totalIntercepts = 0

	local MIN_LAUNCH_GAP_FRAMES = 22
	local INTERCEPTOR_START_SPEED = 20.0
	local INTERCEPTOR_ACCEL = 4.2
	local INTERCEPTOR_MAX_SPEED = 56.0 -- 1680 elmos/s (~3.36x Juno 500 elmos/s)

	local function getAllyTeamForTeam(teamID)
		if not teamID then
			return nil
		end
		local _, _, _, _, _, allyTeamID = spGetTeamInfo(teamID)
		return allyTeamID
	end

	local function registerBattery(unitID, unitDefID, unitTeam)
		if unitDefID ~= batteryDefID then
			return
		end
		local x, y, z = spGetUnitPosition(unitID)
		if not x then
			return
		end
		local cov = getBatteryCoverage(unitDefID)
		local existing = batteryMap[unitID]
		if existing then
			existing.teamID = unitTeam
			existing.allyTeamID = spGetUnitAllyTeam(unitID)
			existing.x, existing.y, existing.z = x, y, z
			existing.coverage = cov
			existing.coverageSq = cov * cov
			return
		end
		batteryMap[unitID] = {
			unitID = unitID,
			teamID = unitTeam,
			allyTeamID = spGetUnitAllyTeam(unitID),
			x = x,
			y = y,
			z = z,
			coverage = cov,
			coverageSq = cov * cov,
			lastFireFrame = -999,
		}
		batteryOrder[#batteryOrder + 1] = unitID
		spSetUnitRulesParam(unitID, "aegis_juno_coverage", cov)
		spSetUnitRulesParam(unitID, "aegis_juno_intercepts", spGetUnitRulesParam(unitID, "aegis_juno_intercepts") or 0)
	end

	local function unregisterBattery(unitID)
		if not batteryMap[unitID] then
			return
		end
		batteryMap[unitID] = nil
		for i = 1, #batteryOrder do
			if batteryOrder[i] == unitID then
				table.remove(batteryOrder, i)
				break
			end
		end
	end

	local function removeTrackedJuno(proID)
		if not trackedJunos[proID] then
			return
		end
		trackedJunos[proID] = nil
		for i = 1, #trackedJunoOrder do
			if trackedJunoOrder[i] == proID then
				table.remove(trackedJunoOrder, i)
				break
			end
		end
	end

	local function resolveJunoTarget(proID, fallbackX, fallbackY, fallbackZ)
		local targetType, targetVal = spGetProjectileTarget(proID)
		if not targetType then
			return fallbackX, fallbackY, fallbackZ
		end
		if targetType == GROUND_TARGET and type(targetVal) == "table" then
			return targetVal[1], targetVal[2], targetVal[3]
		elseif targetType == UNIT_TARGET and targetVal then
			local ux, uy, uz = spGetUnitPosition(targetVal)
			if ux then
				return ux, uy, uz
			end
		elseif targetType == FEATURE_TARGET and targetVal then
			local fx, fy, fz = spGetFeaturePosition(targetVal)
			if fx then
				return fx, fy, fz
			end
		elseif targetType == PROJ_TARGET and targetVal then
			local px, py, pz = spGetProjectilePosition(targetVal)
			if px then
				return px, py, pz
			end
		end
		return fallbackX, fallbackY, fallbackZ
	end

	local function triggerBatteryLaunchVisual(bat, jx, jy, jz)
		local mx, my, mz = bat.x, bat.y + 30, bat.z
		if spGetScriptEnv and spCallAsUnit then
			local env = spGetScriptEnv(bat.unitID)
			if env and env.FireJunoInterceptor then
				local dx = jx - bat.x
				local dz = jz - bat.z
				local dy = jy - (bat.y + 22)
				local horiz = math.sqrt(dx * dx + dz * dz)
				local heading = math.atan2(dx, dz)
				local pitch = math.atan2(dy, math.max(1.0, horiz))
				local flarePiece = spCallAsUnit(bat.unitID, env.FireJunoInterceptor, heading, pitch)
				if flarePiece and spGetUnitPiecePosDir then
					local px, py, pz = spGetUnitPiecePosDir(bat.unitID, flarePiece)
					if px then
						mx, my, mz = px, py, pz
					end
				end
			end
		end
		return mx, my, mz
	end

	function gadget:Initialize()
		local ud = UnitDefNames[UNIT_NAME]
		if not ud then
			gadgetHandler:RemoveGadget(self)
			return
		end
		batteryDefID = ud.id

		for wdID, wd in pairs(WeaponDefs) do
			local cp = wd.customParams
			local name = wd.name and string.lower(wd.name) or ""
			local isJuno = (cp and cp.junotype ~= nil)
				or (string.find(name, "juno_pulse", 1, true) ~= nil and string.find(name, "ghost", 1, true) == nil)
			if isJuno then
				junoWeaponDefs[wdID] = true
				if gadgetHandler.RegisterProjectile then
					gadgetHandler:RegisterProjectile(wdID)
				elseif Script and Script.SetWatchWeapon then
					Script.SetWatchWeapon(wdID, true)
				end
			end
		end

		spSetGameRulesParam("zzz_aegis_juno_total_intercepts", 0)

		-- Pick up any pre-existing batteries (e.g. after /luarules reload)
		local units = spGetAllUnits()
		for i = 1, #units do
			local uID = units[i]
			if spGetUnitDefID(uID) == batteryDefID then
				local _, _, _, _, buildProgress = spGetUnitHealth(uID)
				if buildProgress and buildProgress >= 1.0 then
					registerBattery(uID, batteryDefID, spGetUnitTeam(uID))
				end
			end
		end
	end

	function gadget:UnitFinished(unitID, unitDefID, unitTeam)
		registerBattery(unitID, unitDefID, unitTeam)
	end

	function gadget:UnitDestroyed(unitID, unitDefID)
		if unitDefID == batteryDefID then
			unregisterBattery(unitID)
		end
	end

	function gadget:UnitGiven(unitID, unitDefID, newTeam)
		if unitDefID == batteryDefID then
			registerBattery(unitID, unitDefID, newTeam)
		end
	end

	function gadget:UnitTaken(unitID, unitDefID, oldTeam, newTeam)
		if unitDefID == batteryDefID and newTeam then
			registerBattery(unitID, unitDefID, newTeam)
		end
	end

	function gadget:ProjectileCreated(proID, proOwnerID, weaponDefID)
		if not junoWeaponDefs[weaponDefID] then
			return
		end
		local teamID = (proOwnerID and spValidUnitID(proOwnerID) and spGetUnitTeam(proOwnerID))
			or (spGetProjectileTeamID and spGetProjectileTeamID(proID))
			or nil
		local allyTeamID = getAllyTeamForTeam(teamID)
		if not trackedJunos[proID] then
			trackedJunos[proID] = {
				proID = proID,
				ownerID = proOwnerID,
				teamID = teamID,
				allyTeamID = allyTeamID,
				weaponDefID = weaponDefID,
				createdFrame = spGetGameFrame(),
				assigned = false,
			}
			trackedJunoOrder[#trackedJunoOrder + 1] = proID
		end
	end

	function gadget:ProjectileDestroyed(proID)
		removeTrackedJuno(proID)
	end

	function gadget:GameFrame(frame)
		-- 1. Evaluate incoming Juno projectiles against ready batteries
		if #trackedJunoOrder > 0 and #batteryOrder > 0 then
			local i = 1
			while i <= #trackedJunoOrder do
				local proID = trackedJunoOrder[i]
				local juno = trackedJunos[proID]
				local jx, jy, jz = spGetProjectilePosition(proID)
				if not juno or not jx then
					removeTrackedJuno(proID)
				else
					if not juno.assigned then
						local tx, ty, tz = resolveJunoTarget(proID, jx, jy, jz)
						local _, vy, _ = spGetProjectileVelocity(proID)
						local groundY = spGetGroundHeight(jx, jz)
						local altitude = jy - groundY
						local distToTargetSq = (jx - tx) * (jx - tx) + (jz - tz) * (jz - tz)

						local bestBat = nil
						local bestTargetDistSq = math.huge

						for b = 1, #batteryOrder do
							local batID = batteryOrder[b]
							local bat = batteryMap[batID]
							if bat and spValidUnitID(batID) then
								local isEnemy = (juno.allyTeamID == nil) or (bat.allyTeamID ~= juno.allyTeamID)
								if isEnemy and (frame - bat.lastFireFrame >= MIN_LAUNCH_GAP_FRAMES) then
									local stunned = spGetUnitIsStunned(batID)
									if not stunned then
										local stock = spGetUnitStockpile(batID)
										if stock and stock >= 1 then
											-- Must protect the Juno's actual impact zone (don't waste on flyovers)
											local btdx = bat.x - tx
											local btdz = bat.z - tz
											local batToTargetSq = btdx * btdx + btdz * btdz
											if batToTargetSq <= bat.coverageSq then
												-- Wait until Juno is approaching coverage / descending for a dramatic sky intercept
												local bpdx = bat.x - jx
												local bpdz = bat.z - jz
												local batToProjSq = bpdx * bpdx + bpdz * bpdz
												local approachRange = bat.coverage * 1.45
												local inApproachWindow = (batToProjSq <= approachRange * approachRange)
													or (distToTargetSq <= 1150 * 1150)
													or (vy and vy < -1.0 and altitude < 950)
													or (frame - juno.createdFrame >= 45 and batToProjSq <= (bat.coverage * 2.0) ^ 2)

												if inApproachWindow and batToTargetSq < bestTargetDistSq then
													bestTargetDistSq = batToTargetSq
													bestBat = bat
												end
											end
										end
									end
								end
							end
						end

						if bestBat then
							local curStock = spGetUnitStockpile(bestBat.unitID) or 1
							spSetUnitStockpile(bestBat.unitID, math.max(0, curStock - 1))
							bestBat.lastFireFrame = frame
							juno.assigned = true

							local mx, my, mz = triggerBatteryLaunchVisual(bestBat, jx, jy, jz)
							local icID = nextInterceptorId
							nextInterceptorId = nextInterceptorId + 1

							activeInterceptors[#activeInterceptors + 1] = {
								id = icID,
								batID = bestBat.unitID,
								batTeamID = bestBat.teamID,
								targetProID = proID,
								x = mx,
								y = my,
								z = mz,
								speed = INTERCEPTOR_START_SPEED,
								spawnFrame = frame,
							}

							spSpawnCEG("genericshellexplosion-small-blue", mx, my, mz, 0, 1, 0)
							SendToUnsynced("AegisJunoLaunch", icID, mx, my, mz, bestBat.x, bestBat.y + 30, bestBat.z, bestBat.teamID)
						end
					end
					i = i + 1
				end
			end
		end

		-- 2. Step guided counter-pulse interceptors and detonate on Juno contact
		if #activeInterceptors > 0 then
			local idx = 1
			while idx <= #activeInterceptors do
				local ic = activeInterceptors[idx]
				local jx, jy, jz = spGetProjectilePosition(ic.targetProID)
				if not jx then
					SendToUnsynced("AegisJunoEnd", ic.id)
					table.remove(activeInterceptors, idx)
				else
					ic.speed = math.min(INTERCEPTOR_MAX_SPEED, ic.speed + INTERCEPTOR_ACCEL)
					local dx = jx - ic.x
					local dy = jy - ic.y
					local dz = jz - ic.z
					local dist = math.sqrt(dx * dx + dy * dy + dz * dz)

					local jGround = spGetGroundHeight(jx, jz)
					local jAlt = jy - jGround
					local emergencySnap = (jAlt <= 55 and dist <= 460)
					local hitRadius = ic.speed * 1.35 + 36.0

					if dist <= hitRadius or emergencySnap then
						-- Neutralize the Juno warhead mid-air before Explosion / UnitDamaged can fire!
						spDeleteProjectile(ic.targetProID)
						removeTrackedJuno(ic.targetProID)

						spSpawnCEG("juno-damage", jx, jy, jz, 0, 1, 0)
						spSpawnCEG("genericshellexplosion-medium-blue", jx, jy, jz, 0, 1, 0)

						totalIntercepts = totalIntercepts + 1
						spSetGameRulesParam("zzz_aegis_juno_total_intercepts", totalIntercepts)
						if spValidUnitID(ic.batID) then
							local prev = spGetUnitRulesParam(ic.batID, "aegis_juno_intercepts") or 0
							spSetUnitRulesParam(ic.batID, "aegis_juno_intercepts", prev + 1)
						end

						SendToUnsynced("AegisJunoIntercept", ic.id, jx, jy, jz)
						table.remove(activeInterceptors, idx)
					else
						local inv = 1.0 / math.max(1e-4, dist)
						local dirX, dirY, dirZ = dx * inv, dy * inv, dz * inv
						ic.x = ic.x + dirX * ic.speed
						ic.y = ic.y + dirY * ic.speed
						ic.z = ic.z + dirZ * ic.speed

						if (frame - ic.spawnFrame) % 2 == 0 then
							spSpawnCEG("missiletrail-small", ic.x, ic.y, ic.z, -dirX, -dirY, -dirZ)
						end
						SendToUnsynced("AegisJunoMove", ic.id, ic.x, ic.y, ic.z, dirX, dirY, dirZ)
						idx = idx + 1
					end
				end
			end
		end
	end

	return
end

--------------------------------------------------------------------------------
-- UNSYNCED: Custom 3D SFX, interceptor dart/contrail visuals, flak rings & coverage ring
--------------------------------------------------------------------------------
local spPlaySoundFile = Spring.PlaySoundFile
local spGetSelectedUnits = Spring.GetSelectedUnits
local spGetUnitDefID = Spring.GetUnitDefID
local spGetUnitPosition = Spring.GetUnitPosition
local spGetUnitRulesParam = Spring.GetUnitRulesParam
local spGetActiveCommand = Spring.GetActiveCommand
local spGetMouseState = Spring.GetMouseState
local spTraceScreenRay = Spring.TraceScreenRay
local spGetTimer = Spring.GetTimer
local spDiffTimers = Spring.DiffTimers

local glColor = gl and gl.Color
local glLineWidth = gl and gl.LineWidth
local glBeginEnd = gl and gl.BeginEnd
local glVertex = gl and gl.Vertex
local glDepthTest = gl and gl.DepthTest
local glDrawGroundCircle = gl and gl.DrawGroundCircle
local GL_LINES = GL and GL.LINES
local GL_LINE_STRIP = GL and GL.LINE_STRIP
local GL_LINE_LOOP = GL and GL.LINE_LOOP

local batteryDefID = nil
local visualInterceptors = {}
local visualBursts = {}

local SOUND_LOCK = "sounds/weapons/zzz_aegis_juno_lock.wav"
local SOUND_LAUNCH = "sounds/weapons/zzz_aegis_juno_launch.wav"
local SOUND_INTERCEPT = "sounds/weapons/zzz_aegis_juno_intercept.wav"

local function play3DSound(path, vol, x, y, z)
	if not spPlaySoundFile then
		return
	end
	pcall(spPlaySoundFile, path, vol, x, y, z, 0, 0, 0, "battle")
end

local function onLaunch(_, id, mx, my, mz, bx, by, bz)
	play3DSound(SOUND_LOCK, 0.85, bx, by, bz)
	play3DSound(SOUND_LAUNCH, 1.0, mx, my, mz)
	visualInterceptors[id] = {
		x = mx,
		y = my,
		z = mz,
		dx = 0,
		dy = 1,
		dz = 0,
		trail = { { mx, my, mz } },
	}
end

local function onMove(_, id, x, y, z, dx, dy, dz)
	local v = visualInterceptors[id]
	if not v then
		v = { x = x, y = y, z = z, dx = dx, dy = dy, dz = dz, trail = {} }
		visualInterceptors[id] = v
	end
	v.x, v.y, v.z = x, y, z
	v.dx, v.dy, v.dz = dx, dy, dz
	local trail = v.trail
	trail[#trail + 1] = { x, y, z }
	if #trail > 20 then
		table.remove(trail, 1)
	end
end

local function onIntercept(_, id, jx, jy, jz)
	visualInterceptors[id] = nil
	play3DSound(SOUND_INTERCEPT, 1.1, jx, jy, jz)
	visualBursts[#visualBursts + 1] = {
		x = jx,
		y = jy,
		z = jz,
		startTimer = spGetTimer(),
		duration = 0.85,
	}
end

local function onEnd(_, id)
	visualInterceptors[id] = nil
end

function gadget:Initialize()
	local ud = UnitDefNames[UNIT_NAME]
	if not ud then
		gadgetHandler:RemoveGadget(self)
		return
	end
	batteryDefID = ud.id
	gadgetHandler:AddSyncAction("AegisJunoLaunch", onLaunch)
	gadgetHandler:AddSyncAction("AegisJunoMove", onMove)
	gadgetHandler:AddSyncAction("AegisJunoIntercept", onIntercept)
	gadgetHandler:AddSyncAction("AegisJunoEnd", onEnd)
end

function gadget:Shutdown()
	gadgetHandler:RemoveSyncAction("AegisJunoLaunch")
	gadgetHandler:RemoveSyncAction("AegisJunoMove")
	gadgetHandler:RemoveSyncAction("AegisJunoIntercept")
	gadgetHandler:RemoveSyncAction("AegisJunoEnd")
end

local function drawRing3D(cx, cy, cz, radius, segs)
	glBeginEnd(GL_LINE_LOOP, function()
		for i = 0, segs - 1 do
			local a = (i / segs) * math.pi * 2.0
			glVertex(cx + math.cos(a) * radius, cy, cz + math.sin(a) * radius)
		end
	end)
end

function gadget:DrawWorld()
	if not gl or not glColor then
		return
	end

	-- 1. Draw translucent cyan coverage ring for selected or being-placed batteries
	if glDrawGroundCircle and batteryDefID then
		local sel = spGetSelectedUnits()
		if sel and #sel > 0 then
			glLineWidth(2.0)
			glColor(0.22, 0.88, 1.0, 0.55)
			for i = 1, #sel do
				local uID = sel[i]
				if spGetUnitDefID(uID) == batteryDefID then
					local ux, uy, uz = spGetUnitPosition(uID)
					if ux then
						local cov = spGetUnitRulesParam(uID, "aegis_juno_coverage") or getBatteryCoverage(batteryDefID)
						glDrawGroundCircle(ux, uy, uz, cov, 64)
					end
				end
			end
		end

		local _, activeCmd = spGetActiveCommand()
		if activeCmd and activeCmd == -batteryDefID and spGetMouseState and spTraceScreenRay then
			local mx, my = spGetMouseState()
			local kind, coords = spTraceScreenRay(mx, my, true)
			if kind == "ground" and coords then
				glLineWidth(2.0)
				glColor(0.22, 0.88, 1.0, 0.45)
				glDrawGroundCircle(coords[1], coords[2], coords[3], getBatteryCoverage(batteryDefID), 64)
			end
		end
	end

	-- 2. Draw active counter-pulse interceptor missiles & cyan contrail ribbons
	if next(visualInterceptors) ~= nil then
		glDepthTest(true)
		for _, v in pairs(visualInterceptors) do
			local trail = v.trail
			if #trail >= 2 then
				glLineWidth(3.0)
				glBeginEnd(GL_LINE_STRIP, function()
					for i = 1, #trail do
						local frac = i / #trail
						glColor(0.25 + 0.7 * frac, 0.85 + 0.15 * frac, 1.0, 0.12 + 0.78 * frac)
						local pt = trail[i]
						glVertex(pt[1], pt[2], pt[3])
					end
				end)
			end
			-- Bright warhead dart tip
			glLineWidth(4.5)
			glColor(0.88, 0.98, 1.0, 0.98)
			glBeginEnd(GL_LINES, function()
				glVertex(v.x - v.dx * 16, v.y - v.dy * 16, v.z - v.dz * 16)
				glVertex(v.x + v.dx * 10, v.y + v.dy * 10, v.z + v.dz * 10)
			end)
		end
	end

	-- 3. Draw expanding high-altitude EMP chaff flak airburst rings
	if #visualBursts > 0 then
		local now = spGetTimer()
		glDepthTest(true)
		local i = 1
		while i <= #visualBursts do
			local b = visualBursts[i]
			local age = spDiffTimers(now, b.startTimer)
			if age >= b.duration then
				table.remove(visualBursts, i)
			else
				local t = age / b.duration
				local alpha = (1.0 - t) * (1.0 - t)
				local rad1 = 30.0 + t * 240.0
				local rad2 = 18.0 + t * 145.0
				glLineWidth(3.5 * (1.0 - 0.5 * t))
				glColor(0.28, 0.92, 1.0, alpha * 0.92)
				drawRing3D(b.x, b.y, b.z, rad1, 36)
				glLineWidth(2.0)
				glColor(0.85, 0.98, 1.0, alpha * 0.75)
				drawRing3D(b.x, b.y + 8.0 * t, b.z, rad2, 28)
				i = i + 1
			end
		end
	end

	glLineWidth(1.0)
	glColor(1, 1, 1, 1)
end
