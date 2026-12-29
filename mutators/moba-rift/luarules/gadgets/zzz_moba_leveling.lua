function gadget:GetInfo()
	return {
		name = "MOBA Evolving Commander Leveling",
		desc = "Custom MOBA XP progression (Levels 1-10) that evolves BAR Commanders through native faction tiers.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = 15,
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
	local hookedMoba = nil

	local PUBLIC_PARAM = { public = true }
	local MAX_LEVEL = 10
	local XP_TO_NEXT = {
		[1] = 320,
		[2] = 520,
		[3] = 760,
		[4] = 1050,
		[5] = 1400,
		[6] = 1800,
		[7] = 2250,
		[8] = 2750,
		[9] = 3300,
		[10] = 0,
	}
	local PASSIVE_XP_PER_SEC = 2.5
	local PASSIVE_TICK_FRAMES = 30
	local PROXIMITY_SHARE_MULTI = 0.65
	local LEVEL_UP_HEAL_FRAC = 0.15
	local MILESTONE_LEVELS = {
		[2] = true,
		[4] = true,
		[6] = true,
		[8] = true,
		[10] = true,
	}
	local SIDE_LABELS = {
		[0] = "Blue",
		[1] = "Red",
	}

	local teamProg = {} -- [teamID] = { basePrefix, level, xp, commanderUnitID, evolving }
	local evolvingUnits = {} -- [oldUnitID] = true while creating, then replacement ID during destruction
	local pendingReloads = {}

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

	local function isTeamValid(teamID)
		if teamID == nil or not Spring.GetTeamInfo then
			return false
		end
		local tid = Spring.GetTeamInfo(teamID)
		return tid ~= nil
	end

	local function isVisibleTeam(teamID)
		if teamID == nil or teamID == gaiaTeamID then
			return false
		end
		if moba and moba.IsVisibleTeam then
			return moba.IsVisibleTeam(teamID) == true
		end
		if moba and moba.hiddenTeams and moba.hiddenTeams[teamID] then
			return false
		end
		return isTeamValid(teamID)
	end

	local function isCommanderUnitDef(ud)
		local cp = ud and ud.customParams
		if not cp then
			return false
		end
		local val = cp.iscommander
		if val == nil or val == false then
			return false
		end
		local str = tostring(val)
		return str ~= "" and str ~= "0" and str ~= "false"
	end

	local function extractBasePrefix(defName)
		if type(defName) ~= "string" or defName == "" then
			return nil
		end
		local base = string.gsub(defName, "lvl%d+$", "")
		if base == "" then
			return defName
		end
		return base
	end

	local function getTeamDisplayName(teamID)
		if teamID == nil then
			return "Unknown"
		end
		local side = moba and moba.GetSideForTeam and moba.GetSideForTeam(teamID) or nil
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

	local function publishTeamProg(teamID, state)
		if not state or not Spring.SetTeamRulesParam or not isVisibleTeam(teamID) then
			return
		end
		local lvl = state.level
		local xpNext = (lvl >= MAX_LEVEL) and 0 or (XP_TO_NEXT[lvl] or 0)
		Spring.SetTeamRulesParam(teamID, "moba_com_level", lvl, PUBLIC_PARAM)
		Spring.SetTeamRulesParam(teamID, "moba_com_xp", math.floor(state.xp), PUBLIC_PARAM)
		Spring.SetTeamRulesParam(teamID, "moba_com_xp_next", xpNext, PUBLIC_PARAM)
	end

	local function ensureTeamProg(teamID, basePrefix)
		local state = teamProg[teamID]
		if not state then
			state = {
				basePrefix = basePrefix,
				level = 1,
				xp = 0,
				commanderUnitID = nil,
				evolving = false,
			}
			teamProg[teamID] = state
			publishTeamProg(teamID, state)
		elseif basePrefix and not state.basePrefix then
			state.basePrefix = basePrefix
		end
		return state
	end

	local function getAllVisibleTeams()
		local out = {}
		if not Spring.GetTeamList then
			return out
		end
		local teams = Spring.GetTeamList() or {}
		for i = 1, #teams do
			local tid = teams[i]
			if isVisibleTeam(tid) then
				out[#out + 1] = tid
			end
		end
		table.sort(out)
		return out
	end

	local function getVisibleTeamsForSide(side)
		local out = {}
		if not moba or not moba.allyTeamBySide or not Spring.GetTeamList then
			return out
		end
		local allyTeamID = moba.allyTeamBySide[side]
		if allyTeamID == nil then
			return out
		end
		local teams = Spring.GetTeamList(allyTeamID) or {}
		for i = 1, #teams do
			local tid = teams[i]
			if isVisibleTeam(tid) then
				out[#out + 1] = tid
			end
		end
		table.sort(out)
		return out
	end

	local function findLivingCommanderForTeam(teamID)
		if not Spring.GetTeamUnits then
			return nil
		end
		local units = Spring.GetTeamUnits(teamID) or {}
		table.sort(units)
		for i = 1, #units do
			local uid = units[i]
			if isUnitAlive(uid) and not evolvingUnits[uid] then
				local udid = Spring.GetUnitDefID and Spring.GetUnitDefID(uid)
				local ud = udid and UnitDefs and UnitDefs[udid]
				if isCommanderUnitDef(ud) then
					return uid, ud
				end
			end
		end
		return nil
	end

	local function isEvolvingUnit(unitID)
		return evolvingUnits[unitID] ~= nil
	end

	local function getEvolutionTarget(unitID)
		local target = evolvingUnits[unitID]
		if type(target) == "number" then
			return target
		end
	end

	-- Block firing immediately, then restore the deadline once more after
	-- BAR's layer 1 attribute pass. That pass scales reloads still in
	-- progress, but these deadlines already include the previous unit's haste.
	local function restoreCommanderReload(unitID, slot, ready)
		local frame = Spring.GetGameFrame()
		if not ready or ready <= frame or not Spring.SetUnitWeaponState then
			return
		end
		Spring.SetUnitWeaponState(unitID, slot, "reloadFrame", ready)
		local entry = pendingReloads[unitID] or { frame = frame + 1, slots = {} }
		entry.slots[slot] = ready
		pendingReloads[unitID] = entry
	end

	local function getCommanderDefForTeam(teamID)
		if teamID == nil then
			return nil
		end
		local state = teamProg[teamID]
		if not state or not state.basePrefix then
			local uid, ud = findLivingCommanderForTeam(teamID)
			if uid and ud and ud.name then
				state = ensureTeamProg(teamID, extractBasePrefix(ud.name))
				if not state.evolving then
					state.commanderUnitID = uid
				end
			end
		end
		if not state or not state.basePrefix then
			return nil
		end
		local lvl = math.max(1, math.min(MAX_LEVEL, math.floor(tonumber(state.level) or 1)))
		if lvl <= 1 then
			return state.basePrefix
		end
		local target = state.basePrefix .. "lvl" .. tostring(lvl)
		if UnitDefNames and not UnitDefNames[target] then
			return state.basePrefix
		end
		return target
	end

	local function healAndSpawnLevelUpFx(unitID)
		if not isUnitAlive(unitID) then
			return
		end
		if Spring.GetUnitHealth and Spring.SetUnitHealth then
			local hp, maxHp = Spring.GetUnitHealth(unitID)
			if maxHp and maxHp > 0 then
				local newHp = math.min(maxHp, (hp or maxHp) + maxHp * LEVEL_UP_HEAL_FRAC)
				Spring.SetUnitHealth(unitID, math.max(1, newHp))
			end
		end
		if Spring.GetUnitPosition and Spring.SpawnCEG then
			local x, y, z = Spring.GetUnitPosition(unitID)
			if x and z then
				pcall(Spring.SpawnCEG, "commander-levelup", x, (y or 0) + 18, z)
			end
		end
	end

	local function announceMilestone(teamID, oldLevel, newLevel)
		-- Personal level-up banners are triggered client-side in gui_moba_banners.lua
		-- exclusively for the local player's own Commander to avoid 10-player spam.
		if not (moba and moba.SendBanner) then
			return
		end
		if oldLevel < MAX_LEVEL and newLevel >= MAX_LEVEL then
			local side = (moba.GetSideForTeam and moba.GetSideForTeam(teamID)) or -1
			local teamName = getTeamDisplayName(teamID)
			moba.SendBanner(
				"levelup",
				teamName .. " Reached Max Level " .. tostring(MAX_LEVEL) .. "!",
				"Apex Commander Evolution",
				side
			)
		end
	end

	local function evolveCommander(teamID, oldUnitID, oldLevel, newLevel, isClassMorph)
		local state = teamProg[teamID]
		if not state or state.evolving or not isUnitAlive(oldUnitID) then
			return
		end

		local oldDefID = Spring.GetUnitDefID and Spring.GetUnitDefID(oldUnitID)
		local oldDef = oldDefID and UnitDefs and UnitDefs[oldDefID]
		if not state.basePrefix and oldDef and oldDef.name then
			state.basePrefix = extractBasePrefix(oldDef.name)
		end

		local targetDefName = getCommanderDefForTeam(teamID)
		if not targetDefName or (oldDef and oldDef.name == targetDefName) or not (UnitDefNames and UnitDefNames[targetDefName]) then
			if not isClassMorph then
				healAndSpawnLevelUpFx(oldUnitID)
				announceMilestone(teamID, oldLevel, newLevel)
			end
			return
		end

		if not Spring.GetUnitPosition or not Spring.CreateUnit then
			return
		end

		local x, y, z = Spring.GetUnitPosition(oldUnitID)
		if not x or not z then
			return
		end
		if y == nil then
			y = (Spring.GetGroundHeight and Spring.GetGroundHeight(x, z)) or 0
		end

		local dx, dy, dz
		if Spring.GetUnitDirection then
			dx, dy, dz = Spring.GetUnitDirection(oldUnitID)
		end
		local heading = Spring.GetUnitHeading and Spring.GetUnitHeading(oldUnitID) or nil

		local hp, maxHp
		if Spring.GetUnitHealth then
			hp, maxHp = Spring.GetUnitHealth(oldUnitID)
		end
		local healBonus = isClassMorph and 0 or LEVEL_UP_HEAL_FRAC
		local hpFrac = (maxHp and maxHp > 0) and math.min(1.0, ((hp or maxHp) / maxHp) + healBonus) or 1.0
		local savedCmds = (Spring.GetUnitCommands and Spring.GetUnitCommands(oldUnitID, 8)) or nil

		state.evolving = true
		evolvingUnits[oldUnitID] = true

		local okCreate, newID = pcall(Spring.CreateUnit, targetDefName, x, y, z, 0, teamID, false, false)
		if not okCreate or not newID then
			evolvingUnits[oldUnitID] = nil
			state.evolving = false
			if not isClassMorph then
				healAndSpawnLevelUpFx(oldUnitID)
				announceMilestone(teamID, oldLevel, newLevel)
			end
			return
		end

		local newDefID = Spring.GetUnitDefID and Spring.GetUnitDefID(newID)
		evolvingUnits[oldUnitID] = newID
		if Spring.SetUnitPosition then
			pcall(Spring.SetUnitPosition, newID, x, y, z)
		end
		if Spring.SetUnitDirection and dx and dy and dz then
			pcall(Spring.SetUnitDirection, newID, dx, dy, dz)
		elseif Spring.SetUnitHeading and heading then
			pcall(Spring.SetUnitHeading, newID, heading)
		end
		if Spring.GetUnitHealth and Spring.SetUnitHealth then
			local _, newMaxHp = Spring.GetUnitHealth(newID)
			if newMaxHp and newMaxHp > 0 then
				pcall(Spring.SetUnitHealth, newID, math.max(1, newMaxHp * hpFrac))
			end
		end

		if moba then
			if type(moba.ApplyCommanderBaseline) == "function" then
				pcall(moba.ApplyCommanderBaseline, newID)
			end
			if type(moba.ApplyTeamBuffsToUnit) == "function" then
				local side = moba.GetSideForTeam and moba.GetSideForTeam(teamID) or nil
				pcall(moba.ApplyTeamBuffsToUnit, newID, side)
			end
			if type(moba.ApplyChampionAndItemsToUnit) == "function" then
				pcall(moba.ApplyChampionAndItemsToUnit, newID, teamID)
			end
		end

		if type(savedCmds) == "table" and Spring.GiveOrderToUnit then
			local issued = 0
			for i = 1, #savedCmds do
				local cmd = savedCmds[i]
				local cid = cmd and cmd.id
				local params = (cmd and cmd.params) or {}
				local skip = (cid == nil)
					or (oldDefID ~= nil and cid == -oldDefID)
					or (newDefID ~= nil and cid == -newDefID)
					or (cid >= 0 and #params == 1 and params[1] == oldUnitID)
				if not skip then
					issued = issued + 1
					local opts = (issued == 1) and 0 or { "shift" }
					pcall(Spring.GiveOrderToUnit, newID, cid, params, opts)
				end
			end
		end

		if Spring.SpawnCEG then
			pcall(Spring.SpawnCEG, isClassMorph and "commander-spawn" or "commander-levelup", x, y + 18, z)
		end
		if SendToUnsynced then
			SendToUnsynced("MobaCommanderEvolved", teamID, oldUnitID, newID, newLevel)
		end
		if not isClassMorph then
			announceMilestone(teamID, oldLevel, newLevel)
		end

		state.commanderUnitID = newID
		-- Each class keeps its weapon slots across all ten levels. A kill
		-- that triggers an evolution must not give a second instant D-Gun.
		if not isClassMorph and oldDef and oldDef.customParams.moba_class_commander
			and Spring.GetUnitWeaponState and Spring.SetUnitWeaponState then
			for slot = 1, #oldDef.weapons do
				local ready = Spring.GetUnitWeaponState(oldUnitID, slot, "reloadFrame")
				restoreCommanderReload(newID, slot, ready)
			end
		end
		if Spring.DestroyUnit then
			pcall(Spring.DestroyUnit, oldUnitID, false, true)
		end

		evolvingUnits[oldUnitID] = nil
		state.evolving = false
	end

	local function setTeamCommanderBasePrefix(teamID, newBasePrefix)
		if not active or not isVisibleTeam(teamID) then
			return false
		end
		if type(newBasePrefix) ~= "string" or newBasePrefix == "" then
			return false
		end
		if UnitDefNames and not UnitDefNames[newBasePrefix] then
			return false
		end
		local state = ensureTeamProg(teamID, newBasePrefix)
		state.basePrefix = newBasePrefix

		local cmdID = state.commanderUnitID
		if not isUnitAlive(cmdID) then
			cmdID = findLivingCommanderForTeam(teamID)
			state.commanderUnitID = cmdID
		end
		if cmdID and isUnitAlive(cmdID) and not state.evolving then
			evolveCommander(teamID, cmdID, state.level, state.level, true)
		end
		return true
	end

	local function grantTeamXP(teamID, amount, source)
		if not active or not moba or moba.gameOver then
			return false
		end
		if not isVisibleTeam(teamID) then
			return false
		end
		local amt = tonumber(amount) or 0
		if amt <= 0 then
			return false
		end

		local state = ensureTeamProg(teamID)
		if state.level >= MAX_LEVEL then
			if state.xp ~= 0 then
				state.xp = 0
				publishTeamProg(teamID, state)
			end
			return false
		end

		local oldLevel = state.level
		state.xp = state.xp + amt
		while state.level < MAX_LEVEL do
			local needed = XP_TO_NEXT[state.level] or 0
			if needed > 0 and state.xp >= needed then
				state.xp = state.xp - needed
				state.level = state.level + 1
			else
				break
			end
		end
		if state.level >= MAX_LEVEL then
			state.xp = 0
		end
		publishTeamProg(teamID, state)

		if state.level > oldLevel and not state.evolving then
			local cmdID = state.commanderUnitID
			if not isUnitAlive(cmdID) then
				local foundID, foundDef = findLivingCommanderForTeam(teamID)
				cmdID = foundID
				state.commanderUnitID = foundID
				if foundDef and foundDef.name and not state.basePrefix then
					state.basePrefix = extractBasePrefix(foundDef.name)
				end
			end
			if cmdID and isUnitAlive(cmdID) then
				evolveCommander(teamID, cmdID, oldLevel, state.level)
			end
		end
		return true
	end

	local function grantSideXP(side, amount, source)
		if not active or not moba or moba.gameOver then
			return 0
		end
		if side ~= 0 and side ~= 1 then
			return 0
		end
		local amt = tonumber(amount) or 0
		if amt <= 0 then
			return 0
		end
		local teams = getVisibleTeamsForSide(side)
		for i = 1, #teams do
			grantTeamXP(teams[i], amt, source)
		end
		return #teams
	end

	local function grantProximityXP(side, x, z, radius, amount, excludeTeamID)
		if not active or not moba or moba.gameOver then
			return 0
		end
		if (side ~= 0 and side ~= 1) or not x or not z then
			return 0
		end
		local r = tonumber(radius) or 720
		local amt = tonumber(amount) or 0
		if r <= 0 or amt <= 0 or not Spring.GetUnitsInCylinder then
			return 0
		end

		local nearby = Spring.GetUnitsInCylinder(x, z, r) or {}
		local eligible = {}
		local seen = {}
		for i = 1, #nearby do
			local uid = nearby[i]
			if isUnitAlive(uid) and not evolvingUnits[uid] and moba.IsCommander and moba.IsCommander(uid) then
				local uTeam = Spring.GetUnitTeam and Spring.GetUnitTeam(uid)
				if uTeam ~= nil and uTeam ~= excludeTeamID and not seen[uTeam] and isVisibleTeam(uTeam) then
					if moba.GetSideForTeam and moba.GetSideForTeam(uTeam) == side then
						seen[uTeam] = true
						eligible[#eligible + 1] = uTeam
					end
				end
			end
		end

		if #eligible == 0 then
			return 0
		end
		table.sort(eligible)
		local share = (#eligible == 1) and amt or (amt * PROXIMITY_SHARE_MULTI)
		for i = 1, #eligible do
			grantTeamXP(eligible[i], share, "lane_proximity")
		end
		return #eligible
	end

	local function refreshMobaRefs()
		moba = GG and GG.Moba or nil
		if moba and moba.active then
			if hookedMoba ~= moba then
				hookedMoba = moba
				moba.IsEvolvingUnit = isEvolvingUnit
				moba.GetEvolutionTarget = getEvolutionTarget
				moba.RestoreCommanderReload = restoreCommanderReload
				moba.GetCommanderDefForTeam = getCommanderDefForTeam
				moba.SetTeamCommanderBasePrefix = setTeamCommanderBasePrefix
				moba.GrantTeamXP = grantTeamXP
				moba.GrantSideXP = grantSideXP
				moba.GrantProximityXP = grantProximityXP
			end
			return moba
		end
		return nil
	end

	local function initVisibleTeamParams()
		local teams = getAllVisibleTeams()
		for i = 1, #teams do
			ensureTeamProg(teams[i])
		end
	end

	local function scanExistingCommanders()
		if initialScanDone or not Spring.GetAllUnits then
			return
		end
		initialScanDone = true
		initVisibleTeamParams()

		local allUnits = Spring.GetAllUnits() or {}
		table.sort(allUnits)
		for i = 1, #allUnits do
			local uid = allUnits[i]
			if isUnitAlive(uid) then
				local uTeam = Spring.GetUnitTeam and Spring.GetUnitTeam(uid)
				local udid = Spring.GetUnitDefID and Spring.GetUnitDefID(uid)
				local ud = udid and UnitDefs and UnitDefs[udid]
				if isVisibleTeam(uTeam) and isCommanderUnitDef(ud) then
					local state = ensureTeamProg(uTeam, ud and ud.name and extractBasePrefix(ud.name) or nil)
					if not state.evolving then
						state.commanderUnitID = uid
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
		active = true
		if refreshMobaRefs() then
			initVisibleTeamParams()
		end
	end

	function gadget:GameStart()
		if not active then
			return
		end
		if refreshMobaRefs() then
			scanExistingCommanders()
		end
	end

	function gadget:UnitCreated(unitID, unitDefID, unitTeam)
		if not active or not refreshMobaRefs() then
			return
		end
		if not isVisibleTeam(unitTeam) then
			return
		end
		local ud = unitDefID and UnitDefs and UnitDefs[unitDefID]
		if not isCommanderUnitDef(ud) then
			return
		end
		local state = ensureTeamProg(unitTeam, ud and ud.name and extractBasePrefix(ud.name) or nil)
		if not state.evolving then
			state.commanderUnitID = unitID
		end
	end

	function gadget:UnitDestroyed(unitID, unitDefID, unitTeam)
		pendingReloads[unitID] = nil
		if not active or evolvingUnits[unitID] then
			return
		end
		local state = teamProg[unitTeam]
		if state and state.commanderUnitID == unitID then
			state.commanderUnitID = nil
		end
	end

	function gadget:GameFrame(frame)
		if not active then
			return
		end
		local m = refreshMobaRefs()
		if not m then
			return
		end
		if not initialScanDone and frame >= 1 then
			scanExistingCommanders()
		end
		if m.gameOver then
			return
		end
		for unitID, entry in pairs(pendingReloads) do
			if frame >= entry.frame then
				pendingReloads[unitID] = nil
				if isUnitAlive(unitID) then
					for slot, ready in pairs(entry.slots) do
						if ready > frame then
							Spring.SetUnitWeaponState(unitID, slot, "reloadFrame", ready)
						end
					end
				end
			end
		end
		if frame > 0 and (frame % PASSIVE_TICK_FRAMES == 0) then
			local teams = getAllVisibleTeams()
			for i = 1, #teams do
				grantTeamXP(teams[i], PASSIVE_XP_PER_SEC, "passive")
			end
		end
	end

	function gadget:Shutdown()
		if hookedMoba and GG and GG.Moba == hookedMoba then
			if hookedMoba.IsEvolvingUnit == isEvolvingUnit then
				hookedMoba.IsEvolvingUnit = nil
			end
			if hookedMoba.GetEvolutionTarget == getEvolutionTarget then
				hookedMoba.GetEvolutionTarget = nil
			end
			if hookedMoba.RestoreCommanderReload == restoreCommanderReload then
				hookedMoba.RestoreCommanderReload = nil
			end
			if hookedMoba.GetCommanderDefForTeam == getCommanderDefForTeam then
				hookedMoba.GetCommanderDefForTeam = nil
			end
			if hookedMoba.SetTeamCommanderBasePrefix == setTeamCommanderBasePrefix then
				hookedMoba.SetTeamCommanderBasePrefix = nil
			end
			if hookedMoba.GrantTeamXP == grantTeamXP then
				hookedMoba.GrantTeamXP = nil
			end
			if hookedMoba.GrantSideXP == grantSideXP then
				hookedMoba.GrantSideXP = nil
			end
			if hookedMoba.GrantProximityXP == grantProximityXP then
				hookedMoba.GrantProximityXP = nil
			end
		end
		hookedMoba = nil
	end
else
	local function OnMobaCommanderEvolved(_, teamID, oldID, newID, newLevel)
		if not newID then
			return
		end
		if Spring.GetSpectatingState then
			local spec = Spring.GetSpectatingState()
			if spec then
				return
			end
		end
		local myTeamID = Spring.GetMyTeamID and Spring.GetMyTeamID()
		if myTeamID == nil or teamID == nil or myTeamID ~= teamID then
			return
		end
		if oldID and Spring.GetUnitGroup and Spring.SetUnitGroup then
			local grp = Spring.GetUnitGroup(oldID)
			if grp ~= nil then
				Spring.SetUnitGroup(newID, grp)
			end
		end
		if oldID and Spring.GetSelectedUnits and Spring.SelectUnitArray then
			local selected = Spring.GetSelectedUnits() or {}
			local found = false
			local updated = {}
			for i = 1, #selected do
				local uid = selected[i]
				if uid == oldID then
					updated[#updated + 1] = newID
					found = true
				elseif uid ~= newID then
					updated[#updated + 1] = uid
				end
			end
			if found then
				Spring.SelectUnitArray(updated)
			end
		end
	end

	function gadget:Initialize()
		if not isMobaModeEnabled() then
			gadgetHandler:RemoveGadget(self)
			return
		end
		gadgetHandler:AddSyncAction("MobaCommanderEvolved", OnMobaCommanderEvolved)
	end

	function gadget:Shutdown()
		if gadgetHandler.RemoveSyncAction then
			gadgetHandler:RemoveSyncAction("MobaCommanderEvolved")
		end
	end
end
