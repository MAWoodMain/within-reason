function gadget:GetInfo()
	return {
		name = "MOBA Respawn & Fountain",
		desc = "Tracks Commanders, handles K/D/A, respawn timers at Fountain, Fountain healing aura, and anti-dive defense.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = 5,
		enabled = true,
	}
end

local function isMobaModeEnabled()
	local modOpts = (Spring.GetModOptions and Spring.GetModOptions()) or {}
	return tostring(modOpts.moba_mode or "") == "1"
end

if gadgetHandler:IsSyncedCode() then
	local active = false
	local initialScanDone = false
	local gaiaTeamID = -1
	local moba = nil

	local PUBLIC_PARAM = { public = true }
	local ASSIST_WINDOW_FRAMES = 300 -- 10 seconds
	local KILL_BOUNTY_METAL = 260
	local ASSIST_BOUNTY_METAL = 90
	local KILL_XP = 280
	local ASSIST_XP = 130
	local DEATH_STREAK_MULT = { [0] = 1.00, [1] = 1.00, [2] = 0.80, [3] = 0.65 }
	local DEATH_STREAK_MIN_MULT = 0.50
	local FOUNTAIN_TICK_FRAMES = 15 -- 0.5 seconds
	local FOUNTAIN_HEAL_FRACTION = 0.08
	local FOUNTAIN_ENERGY_TICK = 40
	local FOUNTAIN_LASER_DAMAGE = 600
	local CLASS_DGUN_SLOT = 2 -- Common to every MOBA class and level

	local SIDE_LABELS = {
		[0] = "Blue",
		[1] = "Red",
	}

	local commanderDefByTeam = {}
	local recentDamagers = {} -- [victimUnitID] = { [attackerTeamID] = lastFrame }
	local pendingRespawns = {} -- [teamID] = { frame, defName, side }
	local deathStreakByTeam = {} -- [teamID] = consecutive deaths without a kill

	local function sortedKeys(tbl)
		local keys = {}
		if type(tbl) ~= "table" then
			return keys
		end
		for k in pairs(tbl) do
			keys[#keys + 1] = k
		end
		table.sort(keys)
		return keys
	end

	local function adjustPendingRespawnGold(teamID, delta)
		local entry = pendingRespawns[teamID]
		if entry and entry.savedGold ~= nil then
			entry.savedGold = math.max(0, (tonumber(entry.savedGold) or 0) + (tonumber(delta) or 0))
		end
	end

	local function getPendingDgunReload(teamID)
		local entry = pendingRespawns[teamID]
		return entry and entry.dgunReload
	end

	local function getMoba()
		if not moba then
			moba = GG.Moba
		end
		if moba and moba.active then
			if moba.AdjustPendingRespawnGold ~= adjustPendingRespawnGold then
				moba.AdjustPendingRespawnGold = adjustPendingRespawnGold
				moba.GetPendingDgunReload = getPendingDgunReload
			end
			return moba
		end
		return nil
	end

	local function isUnitAlive(unitID)
		if unitID == nil then
			return false
		end
		if Spring.ValidUnitID and not Spring.ValidUnitID(unitID) then
			return false
		end
		if Spring.GetUnitIsDead and Spring.GetUnitIsDead(unitID) then
			return false
		end
		return true
	end

	local function isVisibleTeam(m, teamID)
		if teamID == nil or teamID == gaiaTeamID then
			return false
		end
		if m and m.hiddenTeams and m.hiddenTeams[teamID] then
			return false
		end
		if Spring.GetTeamInfo then
			local tid = Spring.GetTeamInfo(teamID)
			return tid ~= nil
		end
		return false
	end

	local function isMobaStructure(m, unitID)
		return (
			m.turretMeta[unitID] ~= nil
			or m.inhibMeta[unitID] ~= nil
			or m.nexusMeta[unitID] ~= nil
			or m.fountainMeta[unitID] ~= nil
		)
	end

	local function addTeamRulesParam(m, teamID, key, delta)
		if not isVisibleTeam(m, teamID) then
			return
		end
		local cur = tonumber((Spring.GetTeamRulesParam and Spring.GetTeamRulesParam(teamID, key)) or 0) or 0
		Spring.SetTeamRulesParam(teamID, key, cur + delta, PUBLIC_PARAM)
	end

	local function addGameRulesParam(key, delta)
		local cur = tonumber((Spring.GetGameRulesParam and Spring.GetGameRulesParam(key)) or 0) or 0
		Spring.SetGameRulesParam(key, cur + delta, PUBLIC_PARAM)
	end

	local function getTeamDisplayName(m, teamID)
		if teamID == nil then
			return "Unknown"
		end
		local side = m.GetSideForTeam(teamID)
		local sidePrefix = SIDE_LABELS[side] or "Team"
		if Spring.GetTeamInfo then
			local _, leader, _, isAiTeam = Spring.GetTeamInfo(teamID)
			if not isAiTeam and leader and Spring.GetPlayerInfo then
				local pName = Spring.GetPlayerInfo(leader)
				if type(pName) == "string" and pName ~= "" then
					return pName
				end
			end
		end
		if Spring.GetTeamLuaAI then
			local luaAI = Spring.GetTeamLuaAI(teamID)
			if type(luaAI) == "string" and luaAI ~= "" then
				return luaAI
			end
		end
		if Spring.GetAIInfo then
			local _, aiName, _, shortName = Spring.GetAIInfo(teamID)
			if type(aiName) == "string" and aiName ~= "" then
				return aiName
			end
			if type(shortName) == "string" and shortName ~= "" then
				return shortName
			end
		end
		return sidePrefix .. " Team " .. tostring(teamID)
	end

	local function recordCommanderUnit(m, unitID, unitDefID, unitTeam)
		if not isVisibleTeam(m, unitTeam) or not unitID or not m.IsCommander(unitID) then
			return
		end
		local ud = unitDefID and UnitDefs and UnitDefs[unitDefID]
		if ud and ud.name then
			commanderDefByTeam[unitTeam] = ud.name
		end
	end

	local function scanExistingCommanders(m)
		if initialScanDone or not Spring.GetAllUnits then
			return
		end
		initialScanDone = true
		local allUnits = Spring.GetAllUnits() or {}
		table.sort(allUnits)
		for i = 1, #allUnits do
			local uid = allUnits[i]
			if isUnitAlive(uid) then
				local udid = Spring.GetUnitDefID and Spring.GetUnitDefID(uid)
				local uTeam = Spring.GetUnitTeam and Spring.GetUnitTeam(uid)
				if udid and uTeam ~= nil then
					recordCommanderUnit(m, uid, udid, uTeam)
				end
			end
		end
	end

	local function computeFountainSpawnPoint(m, side, slotIndex, totalCount)
		if type(m.GetFountainSpawnPoint) == "function" then
			return m.GetFountainSpawnPoint(side, slotIndex, totalCount)
		end
		local sideLayout = m.layout and m.layout.sides and m.layout.sides[side]
		if not sideLayout or not sideLayout.fountain then
			return nil, nil, nil
		end
		local fx, fy, fz = m.MapFracToWorld(sideLayout.fountain.x, sideLayout.fountain.z)
		local dx, dz = (side == 0) and 0.70710678 or -0.70710678, (side == 0) and -0.70710678 or 0.70710678
		if sideLayout.nexus then
			local nx, _, nz = m.MapFracToWorld(sideLayout.nexus.x, sideLayout.nexus.z)
			local vx, vz = nx - fx, nz - fz
			local len = math.sqrt(vx * vx + vz * vz)
			if len > 0.001 then
				dx, dz = vx / len, vz / len
			end
		end
		local px, pz = -dz, dx
		local idx = math.max(0, math.floor(tonumber(slotIndex) or 0))
		local total = math.max(idx + 1, math.floor(tonumber(totalCount) or 1))
		local lateral = 0
		local forward = 115
		if total > 1 then
			local row = math.floor(idx / 3)
			local col = idx % 3
			local rowCount = math.min(3, total - row * 3)
			local spacing = (rowCount == 2) and 72 or 60
			lateral = (col - (rowCount - 1) * 0.5) * spacing
			forward = (total <= 3) and 115 or (100 + row * 50)
		end
		local sx = fx + dx * forward + px * lateral
		local sz = fz + dz * forward + pz * lateral
		local sy = (Spring.GetGroundHeight and Spring.GetGroundHeight(sx, sz)) or fy
		return sx, sy, sz
	end

	local function runFountainPulse(m)
		if not (Spring.GetUnitsInCylinder and Spring.GetUnitTeam) then
			return
		end
		local radius = (m.layout and m.layout.fountainRadius) or 460
		for side = 0, 1 do
			local sideLayout = m.layout and m.layout.sides and m.layout.sides[side]
			if sideLayout and sideLayout.fountain then
				local fx, _, fz = m.MapFracToWorld(sideLayout.fountain.x, sideLayout.fountain.z)
				local fountainID = m.structures[side] and m.structures[side].fountain
				local fountainAlive = isUnitAlive(fountainID)
				local units = Spring.GetUnitsInCylinder(fx, fz, radius) or {}
				table.sort(units)
				local healedTeams = {}

				for i = 1, #units do
					local uid = units[i]
					if isUnitAlive(uid) and not isMobaStructure(m, uid) then
						local uTeam = Spring.GetUnitTeam(uid)
						if uTeam ~= nil and uTeam ~= gaiaTeamID then
							local uSide = m.GetSideForTeam(uTeam)
							if uSide == side then
								if not m.hiddenTeams[uTeam] then
									if Spring.GetUnitHealth and Spring.SetUnitHealth then
										local hp, maxHp = Spring.GetUnitHealth(uid)
										if hp and maxHp and hp < maxHp then
											Spring.SetUnitHealth(uid, math.min(maxHp, hp + maxHp * FOUNTAIN_HEAL_FRACTION))
										end
									end
									if not healedTeams[uTeam] then
										healedTeams[uTeam] = true
										m.GrantTeamBounty(uTeam, 0, FOUNTAIN_ENERGY_TICK)
									end
								end
							elseif uSide ~= nil then
								if fountainAlive and Spring.SetUnitTarget then
									Spring.SetUnitTarget(fountainID, uid)
								end
								if Spring.AddUnitDamage then
									Spring.AddUnitDamage(uid, FOUNTAIN_LASER_DAMAGE, 0, fountainAlive and fountainID or nil)
								end
							end
						end
					end
				end
			end
		end
	end

	function gadget:Initialize()
		if not isMobaModeEnabled() then
			gadgetHandler:RemoveGadget(self)
			return
		end
		gaiaTeamID = (Spring.GetGaiaTeamID and Spring.GetGaiaTeamID()) or -1
		moba = GG.Moba
		active = true
	end

	function gadget:GameStart()
		if not active then
			return
		end
		local m = getMoba()
		if m then
			scanExistingCommanders(m)
		end
	end

	function gadget:UnitCreated(unitID, unitDefID, unitTeam)
		if not active then
			return
		end
		local m = getMoba()
		if not m then
			return
		end
		recordCommanderUnit(m, unitID, unitDefID, unitTeam)
	end

	function gadget:UnitDamaged(unitID, unitDefID, unitTeam, damage, paralyzer, weaponDefID, projectileID, attackerID, attackerDefID, attackerTeam)
		if not active or damage == nil or damage <= 0 then
			return
		end
		local m = getMoba()
		if not m or m.gameOver then
			return
		end
		if m.IsEvolvingUnit and m.IsEvolvingUnit(unitID) then
			return
		end
		if not m.IsCommander(unitID) then
			return
		end
		if not isVisibleTeam(m, unitTeam) or not isVisibleTeam(m, attackerTeam) then
			return
		end
		local vicSide = m.GetSideForTeam(unitTeam)
		local atkSide = m.GetSideForTeam(attackerTeam)
		if vicSide == nil or atkSide == nil or vicSide == atkSide then
			return
		end

		local curFrame = (Spring.GetGameFrame and Spring.GetGameFrame()) or 0
		local bucket = recentDamagers[unitID]
		if not bucket then
			bucket = {}
			recentDamagers[unitID] = bucket
		end
		bucket[attackerTeam] = curFrame
	end

	function gadget:UnitDestroyed(unitID, unitDefID, unitTeam, attackerID, attackerDefID, attackerTeam)
		if not active then
			return
		end
		local m = getMoba()
		local damagers = recentDamagers[unitID]
		recentDamagers[unitID] = nil

		if not m or m.gameOver then
			return
		end
		if m.IsEvolvingUnit and m.IsEvolvingUnit(unitID) then
			local target = m.GetEvolutionTarget and m.GetEvolutionTarget(unitID)
			if target then
				recentDamagers[target] = damagers
			end
			return
		end
		if not isVisibleTeam(m, unitTeam) then
			return
		end

		local ud = unitDefID and UnitDefs and UnitDefs[unitDefID]
		local cp = ud and ud.customParams
		local val = cp and cp.iscommander
		local isCmd = (val ~= nil and val ~= false and tostring(val) ~= "" and tostring(val) ~= "0" and tostring(val) ~= "false")
		if not isCmd then
			return
		end

		local defName = (ud and ud.name) or commanderDefByTeam[unitTeam]
		if defName then
			commanderDefByTeam[unitTeam] = defName
		end

		local curFrame = (Spring.GetGameFrame and Spring.GetGameFrame()) or 0
		local vicSide = m.GetSideForTeam(unitTeam)
		local atkSide = attackerTeam and m.GetSideForTeam(attackerTeam) or nil
		local killerValid = (
			attackerTeam ~= nil
			and attackerTeam ~= unitTeam
			and isVisibleTeam(m, attackerTeam)
			and (vicSide == nil or atkSide ~= vicSide)
		)

		local prevStreak = deathStreakByTeam[unitTeam] or 0
		local bountyMult = DEATH_STREAK_MULT[prevStreak] or DEATH_STREAK_MIN_MULT
		local killBounty = math.max(100, math.floor(KILL_BOUNTY_METAL * bountyMult + 0.5))
		local assistBounty = math.max(40, math.floor(ASSIST_BOUNTY_METAL * bountyMult + 0.5))
		deathStreakByTeam[unitTeam] = prevStreak + 1

		addTeamRulesParam(m, unitTeam, "moba_deaths", 1)

		if killerValid then
			deathStreakByTeam[attackerTeam] = 0
			addTeamRulesParam(m, attackerTeam, "moba_kills", 1)
			if atkSide == 0 then
				addGameRulesParam("moba_blue_kills", 1)
			elseif atkSide == 1 then
				addGameRulesParam("moba_red_kills", 1)
			end
			m.GrantTeamBounty(attackerTeam, killBounty, 0)
			if m.GrantTeamXP then
				m.GrantTeamXP(attackerTeam, KILL_XP, "champion_kill")
			end
		end

		if damagers then
			local assistTeams = sortedKeys(damagers)
			for i = 1, #assistTeams do
				local assistTeam = assistTeams[i]
				local hitFrame = damagers[assistTeam]
				if assistTeam ~= attackerTeam and assistTeam ~= unitTeam and isVisibleTeam(m, assistTeam) then
					local assistSide = m.GetSideForTeam(assistTeam)
					if (vicSide == nil or assistSide ~= vicSide) and (curFrame - hitFrame) <= ASSIST_WINDOW_FRAMES then
						addTeamRulesParam(m, assistTeam, "moba_assists", 1)
						m.GrantTeamBounty(assistTeam, assistBounty, 0)
						if m.GrantTeamXP then
							m.GrantTeamXP(assistTeam, ASSIST_XP, "champion_assist")
						end
					end
				end
			end
		end

		local respawnScale = (m.modOptions and m.modOptions.respawnScale) or 1.0
		local baseSec = math.min(45, 10 + math.floor((curFrame / 1800) * 1.5))
		local finalSec = math.max(5, math.floor(baseSec * respawnScale + 0.5))
		local respawnFrame = curFrame + finalSec * 30

		if Spring.SetTeamResource then
			Spring.SetTeamResource(unitTeam, "ms", 25000)
		end
		local savedGold = 0
		if Spring.GetTeamResources then
			savedGold = tonumber(Spring.GetTeamResources(unitTeam, "metal") or 0) or 0
		end

		pendingRespawns[unitTeam] = {
			frame = respawnFrame,
			defName = defName,
			side = vicSide or 0,
			savedGold = savedGold,
			dgunReload = cp.moba_class_commander and Spring.GetUnitWeaponState
				and Spring.GetUnitWeaponState(unitID, CLASS_DGUN_SLOT, "reloadFrame"),
		}
		Spring.SetTeamRulesParam(unitTeam, "moba_respawn_frame", respawnFrame, PUBLIC_PARAM)

		local vicName = getTeamDisplayName(m, unitTeam)
		if killerValid then
			local killerName = getTeamDisplayName(m, attackerTeam)
			m.SendBanner(
				"kill",
				killerName .. " Eliminated " .. vicName .. "!",
				"Respawns in " .. tostring(finalSec) .. "s (+" .. tostring(killBounty) .. "M)",
				atkSide or -1
			)
		else
			m.SendBanner(
				"kill",
				vicName .. " Executed!",
				"Respawns in " .. tostring(finalSec) .. "s",
				vicSide or -1
			)
		end
	end

	function gadget:GameFrame(frame)
		if not active then
			return
		end
		local m = getMoba()
		if not m then
			return
		end

		if not initialScanDone and frame >= 1 then
			scanExistingCommanders(m)
		end

		if m.gameOver then
			return
		end

		if next(pendingRespawns) then
			local slotBySide = { [0] = 0, [1] = 0 }
			local countBySide = { [0] = 0, [1] = 0 }
			local readyTeams = {}
			for teamID, entry in pairs(pendingRespawns) do
				if frame >= entry.frame then
					readyTeams[#readyTeams + 1] = teamID
					local s = entry.side or 0
					countBySide[s] = (countBySide[s] or 0) + 1
				end
			end
			table.sort(readyTeams)

			for i = 1, #readyTeams do
				local teamID = readyTeams[i]
				local entry = pendingRespawns[teamID]

				if Spring.SetTeamResource then
					Spring.SetTeamResource(teamID, "ms", 25000)
					if entry.savedGold and entry.savedGold > 0 and Spring.GetTeamResources then
						local curGold = tonumber(Spring.GetTeamResources(teamID, "metal") or 0) or 0
						if curGold < entry.savedGold then
							Spring.SetTeamResource(teamID, "m", entry.savedGold)
						end
					end
				end

				local side = entry.side or 0
				local slotIdx = slotBySide[side] or 0
				slotBySide[side] = slotIdx + 1

				local defName = (m.GetCommanderDefForTeam and m.GetCommanderDefForTeam(teamID)) or entry.defName or commanderDefByTeam[teamID]
				if defName and UnitDefNames and UnitDefNames[defName] then
					local sx, sy, sz = computeFountainSpawnPoint(m, side, slotIdx, countBySide[side])
					if sx and sy and sz then
						local facing = (side == 0) and 2 or 0
						local newUnitID = Spring.CreateUnit(defName, sx, sy, sz, facing, teamID)
						if newUnitID then
							pendingRespawns[teamID] = nil
							Spring.SetTeamRulesParam(teamID, "moba_respawn_frame", 0, PUBLIC_PARAM)
							if type(m.ApplyCommanderBaseline) == "function" then
								pcall(m.ApplyCommanderBaseline, newUnitID)
							end
							if Spring.SpawnCEG then
								pcall(Spring.SpawnCEG, "commander-spawn", sx, sy, sz)
							end
							if type(m.ApplyTeamBuffsToUnit) == "function" then
								pcall(m.ApplyTeamBuffsToUnit, newUnitID, teamID)
							end
							if type(m.ApplyChampionAndItemsToUnit) == "function" then
								pcall(m.ApplyChampionAndItemsToUnit, newUnitID, teamID)
							end
							if entry.dgunReload and m.RestoreCommanderReload then
								m.RestoreCommanderReload(newUnitID, CLASS_DGUN_SLOT, entry.dgunReload)
							end
							if SendToUnsynced then
								SendToUnsynced("MobaCenterCamera", teamID, newUnitID, sx, sy, sz)
							end
						end
					end
				else
					Spring.Echo("[MOBA Respawn] Missing Commander UnitDef '" .. tostring(defName) .. "' for team " .. tostring(teamID))
				end
				-- A blocked spawn or temporary unit limit must not strand a player.
				if pendingRespawns[teamID] then
					entry.frame = frame + 30
					Spring.SetTeamRulesParam(teamID, "moba_respawn_frame", entry.frame, PUBLIC_PARAM)
				end
			end
		end

		if frame > 0 and (frame % FOUNTAIN_TICK_FRAMES == 0) then
			runFountainPulse(m)
		end
	end
else
	function gadget:Initialize()
		if not isMobaModeEnabled() then
			gadgetHandler:RemoveGadget(self)
			return
		end
	end
end
