function gadget:GetInfo()
	return {
		name = "MOBA Champions & Abilities",
		desc = "Champion classes, D-Gun Ultimate unlock/scaling/mitigation, Q/W active abilities, and B Recall channel.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = 0, -- after MOBA core (-50), before BAR applies attributes (+1)
		enabled = true,
	}
end

local function isMobaModeEnabled()
	local modOpts = (Spring.GetModOptions and Spring.GetModOptions()) or {}
	return tostring(modOpts.moba_mode or "") == "1"
end

if gadgetHandler:IsSyncedCode() then
	local SIM_FPS = 30
	local PUBLIC_PARAM = { public = true }

	local SRC_CLASS = "moba_class"

	local S = {
		active = false,
		initialScanDone = false,
		aiAutoPickDone = false,
		gaiaTeamID = -1,
		moba = nil,
		hookedMoba = nil,
		cfg = nil,
		cmdQ = 34501,
		cmdW = 34502,
		cmdRecall = 34503,
		dgunUnlockLevel = 4,
		dgunLevelScale = 0.14,
		recallChannelFrames = 180,
		recallCancelCdFrames = 15,
		recallMaxMoveDistSq = 48 * 48,
		issuingStopForRecall = false,
		shopBonusRadius = 80,
		dgunWeaponDefIDs = {},
		commanderDgunSlot = {},
		cancelRecallCmds = {},
		teamClass = {},
		commanderByTeam = {},
		cdQEndFrame = {},
		cdWEndFrame = {},
		recallCancelCdEnd = {},
		activeRecalls = {},
		pendingXpReset = {},
		tempAttrBuffs = {}, -- [unitID] = { [source] = { expireFrame, unitAttrs, weaponAttrs } }
		storms = {}, -- [teamID] = { frame, unitID, x, y, z, ability, damage }
		lastNotifyFrame = {}, -- [teamID .. ":" .. key] = frame
		teamBaseEnergyStorage = {},
		lastAppliedManaBonus = {},
		aiPickIdxBySide = nil,
	}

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

	local function loadConfig()
		-- Use the same packaged roster and ability values as the HUD.
		S.cfg = VFS.Include("luarules/configs/moba_champions_and_items.lua")
		local modOpts = (Spring.GetModOptions and Spring.GetModOptions()) or {}
		local cmdIds = S.cfg.commandIds
		S.cmdQ = tonumber(cmdIds.q) or 34501
		S.cmdW = tonumber(cmdIds.w) or 34502
		S.cmdRecall = tonumber(cmdIds.recall) or 34503

		local cfgUnlock = tonumber(S.cfg.dgunUnlockLevel) or 4
		local optUnlock = tonumber(modOpts.moba_dgun_unlock_level)
		S.dgunUnlockLevel = math.max(1, math.min(10, math.floor((optUnlock or cfgUnlock) + 0.5)))
		S.dgunLevelScale = tonumber(S.cfg.dgunLevelScalePerLevel) or 0.14
		S.recallChannelFrames = math.max(30, math.floor((tonumber(S.cfg.recallChannelSeconds) or 6.0) * SIM_FPS + 0.5))
		S.shopBonusRadius = tonumber(S.cfg.shopFountainBonusRadius) or 80

		S.cancelRecallCmds = {}
		if CMD then
			local keys = { "MOVE", "ATTACK", "FIGHT", "PATROL", "GUARD", "DGUN", "MANUALFIRE", "RAW_MOVE", "RAW_BUILD" }
			for i = 1, #keys do
				local cid = CMD[keys[i]]
				if cid ~= nil then
					S.cancelRecallCmds[cid] = true
				end
			end
		end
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

	local function isTeamValid(teamID)
		if teamID == nil or not Spring.GetTeamInfo then
			return false
		end
		local tid = Spring.GetTeamInfo(teamID)
		return tid ~= nil
	end

	local function isVisibleTeam(teamID)
		if teamID == nil or teamID == S.gaiaTeamID then
			return false
		end
		local m = S.moba
		if m and m.IsVisibleTeam then
			return m.IsVisibleTeam(teamID) == true
		end
		if m and m.hiddenTeams and m.hiddenTeams[teamID] then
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

	local function isMobaStructure(m, unitID)
		if not m or not unitID then
			return false
		end
		return (
			(m.turretMeta and m.turretMeta[unitID] ~= nil)
			or (m.inhibMeta and m.inhibMeta[unitID] ~= nil)
			or (m.nexusMeta and m.nexusMeta[unitID] ~= nil)
			or (m.fountainMeta and m.fountainMeta[unitID] ~= nil)
		)
	end

	local function isAiTeam(teamID)
		if teamID == nil or not Spring.GetTeamInfo then
			return false
		end
		local _, _, _, isAi = Spring.GetTeamInfo(teamID)
		if isAi then
			return true
		end
		if Spring.GetTeamLuaAI then
			local luaAI = Spring.GetTeamLuaAI(teamID)
			if type(luaAI) == "string" and luaAI ~= "" then
				return true
			end
		end
		return false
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

	local function getClassDef(classId)
		if type(classId) ~= "string" then
			return nil
		end
		return S.cfg.classes[classId]
	end

	local function notifyTeamThrottled(teamID, key, message, throttleFrames)
		if teamID == nil or not Spring.SendMessageToTeam then
			return
		end
		local curFrame = (Spring.GetGameFrame and Spring.GetGameFrame()) or 0
		local bucket = tostring(teamID) .. ":" .. tostring(key)
		local last = S.lastNotifyFrame[bucket] or -99999
		if (curFrame - last) < (throttleFrames or 90) then
			return
		end
		S.lastNotifyFrame[bucket] = curFrame
		pcall(Spring.SendMessageToTeam, teamID, message)
	end

	local function setCastFeedback(teamID, text)
		if teamID == nil or not Spring.SetTeamRulesParam then
			return
		end
		local curFrame = (Spring.GetGameFrame and Spring.GetGameFrame()) or 0
		Spring.SetTeamRulesParam(teamID, "moba_cast_feedback", tostring(text or ""), PUBLIC_PARAM)
		Spring.SetTeamRulesParam(teamID, "moba_cast_feedback_frame", curFrame, PUBLIC_PARAM)
	end

	local function setUnitAttr(unitID, attr, mult, source)
		if GG and GG.UnitAttributes and GG.UnitAttributes.SetUnitModifier then
			GG.UnitAttributes.SetUnitModifier(unitID, attr, mult, source)
			return true
		end
		return false
	end

	local function setWeaponAttr(unitID, attr, mult, source)
		if GG and GG.UnitAttributes and GG.UnitAttributes.SetUnitWeaponModifier and GG.UnitAttributes.WEAPON_ALL ~= nil then
			GG.UnitAttributes.SetUnitWeaponModifier(unitID, GG.UnitAttributes.WEAPON_ALL, attr, mult, source)
			return true
		end
		return false
	end

	local function spawnFx(cegName, x, y, z)
		if Spring.SpawnCEG and x and z then
			pcall(Spring.SpawnCEG, cegName, x, y or 0, z)
		end
	end

	local function getUnitPos(uid)
		if uid ~= nil and Spring.GetUnitPosition then
			return Spring.GetUnitPosition(uid)
		end
		return nil, nil, nil
	end

	local function cacheDgunWeapons()
		S.dgunWeaponDefIDs = {}
		S.commanderDgunSlot = {}

		if WeaponDefs then
			for wDefID, wd in pairs(WeaponDefs) do
				if type(wd) == "table" then
					local wName = string.lower(tostring(wd.name or ""))
					local wType = tostring(wd.type or "")
					if wd.manualFire
						or wType == "DGun"
						or string.find(wName, "disintegrator", 1, true) ~= nil
						or string.find(wName, "dgun", 1, true) ~= nil
					then
						S.dgunWeaponDefIDs[wDefID] = true
					end
				end
			end
		end

		if UnitDefs then
			for udID, ud in pairs(UnitDefs) do
				if type(ud) == "table" and isCommanderUnitDef(ud) and type(ud.weapons) == "table" then
					for slotNum, wEntry in ipairs(ud.weapons) do
						local wdID = type(wEntry) == "table" and wEntry.weaponDef or nil
						if wdID and S.dgunWeaponDefIDs[wdID] then
							S.commanderDgunSlot[udID] = slotNum
							break
						end
					end
				end
			end
		end
	end

	local function findLivingCommanderForTeam(teamID)
		if teamID == nil then
			return nil
		end
		local m = S.moba
		local cached = S.commanderByTeam[teamID]
		if cached and isUnitAlive(cached) then
			if not (m and m.IsEvolvingUnit and m.IsEvolvingUnit(cached)) then
				local uTeam = Spring.GetUnitTeam and Spring.GetUnitTeam(cached)
				if uTeam == teamID then
					return cached
				end
			end
		end

		if not Spring.GetTeamUnits then
			return nil
		end
		local units = Spring.GetTeamUnits(teamID) or {}
		table.sort(units)
		for i = 1, #units do
			local uid = units[i]
			if isUnitAlive(uid) and not (m and m.IsEvolvingUnit and m.IsEvolvingUnit(uid)) then
				local udid = Spring.GetUnitDefID and Spring.GetUnitDefID(uid)
				local ud = udid and UnitDefs and UnitDefs[udid]
				if isCommanderUnitDef(ud) then
					S.commanderByTeam[teamID] = uid
					return uid
				end
			end
		end
		S.commanderByTeam[teamID] = nil
		return nil
	end

	local function getTeamLevel(teamID)
		local lvl = Spring.GetTeamRulesParam and Spring.GetTeamRulesParam(teamID, "moba_com_level")
		return math.max(1, tonumber(lvl) or 1)
	end

	local function getTeamClass(teamID)
		return S.teamClass[teamID]
	end

	local function getMaxWardsForTeam(teamID)
		local cls = getClassDef(S.teamClass[teamID])
		local extra = (cls and cls.stats and tonumber(cls.stats.extraMaxWards)) or 0
		if extra > 0 then
			return 3 + math.floor(extra)
		end
		if S.teamClass[teamID] == "support" then
			return 4
		end
		return 3
	end

	local function getTeamClassManaBonus(teamID)
		local cls = getClassDef(S.teamClass[teamID])
		return (cls and cls.stats and tonumber(cls.stats.manaStorageFlat)) or 0
	end

	local function getTeamItemManaBonus(teamID)
		local m = S.moba
		if m and type(m.GetTeamShopBonusManaStorage) == "function" then
			local ok, val = pcall(m.GetTeamShopBonusManaStorage, teamID)
			if ok and type(val) == "number" then
				return val
			end
		end
		if m and type(m.GetTeamItemManaStorageBonus) == "function" then
			local ok, val = pcall(m.GetTeamItemManaStorageBonus, teamID)
			if ok and type(val) == "number" then
				return val
			end
		end
		if m and type(m.GetTeamBonusManaStorage) == "function" then
			local ok, val = pcall(m.GetTeamBonusManaStorage, teamID)
			if ok and type(val) == "number" then
				return val
			end
		end
		if Spring.GetTeamRulesParam then
			local itemsStr = Spring.GetTeamRulesParam(teamID, "moba_items")
			if type(itemsStr) == "string" and itemsStr ~= "" then
				local itemsCfg = S.cfg.items
				local total = 0
				for itemId in string.gmatch(itemsStr, "[^,]+") do
					local def = itemsCfg and itemsCfg[itemId]
					local flat = def and def.stats and tonumber(def.stats.manaStorageFlat)
					if flat and flat > 0 then
						total = total + flat
					end
				end
				return total
			end
		end
		return 0
	end

	local function refreshTeamManaStorage(teamID)
		if not isVisibleTeam(teamID) or not Spring.GetTeamResources or not Spring.SetTeamResource then
			return
		end
		local curE, curStorage = Spring.GetTeamResources(teamID, "energy")
		curStorage = tonumber(curStorage) or 1000
		if S.teamBaseEnergyStorage[teamID] == nil then
			S.teamBaseEnergyStorage[teamID] = math.max(1000, curStorage)
		end

		local baseStorage = S.teamBaseEnergyStorage[teamID]
		local totalBonus = getTeamClassManaBonus(teamID) + getTeamItemManaBonus(teamID)
		local prevBonus = S.lastAppliedManaBonus[teamID] or 0
		local delta = totalBonus - prevBonus
		local targetStorage = baseStorage + totalBonus

		if delta ~= 0 then
			local newStorage = math.max(targetStorage, curStorage + delta)
			if delta < 0 then
				newStorage = math.max(baseStorage, curStorage + delta)
				if newStorage < targetStorage then
					newStorage = targetStorage
				end
			end
			Spring.SetTeamResource(teamID, "es", newStorage)
			if delta > 0 and Spring.AddTeamResource then
				Spring.AddTeamResource(teamID, "energy", delta)
			end
			S.lastAppliedManaBonus[teamID] = totalBonus
		elseif curStorage < targetStorage - 0.5 then
			local missing = targetStorage - curStorage
			Spring.SetTeamResource(teamID, "es", targetStorage)
			if missing > 0 and Spring.AddTeamResource and (curE or 0) < targetStorage then
				Spring.AddTeamResource(teamID, "energy", missing)
			end
		end
	end

	local function isTeamInFountainOrDead(teamID)
		if not isVisibleTeam(teamID) then
			return false
		end
		local comID = findLivingCommanderForTeam(teamID)
		if not comID then
			return true
		end
		local m = S.moba
		if not m or not m.layout or not m.layout.sides or not m.GetSideForTeam or not m.MapFracToWorld then
			return false
		end
		local side = m.GetSideForTeam(teamID)
		local sideLayout = side ~= nil and m.layout.sides[side]
		if not sideLayout or not sideLayout.fountain then
			return false
		end
		local fx, _, fz = m.MapFracToWorld(sideLayout.fountain.x, sideLayout.fountain.z)
		local cx, _, cz = getUnitPos(comID)
		if not fx or not fz or not cx or not cz then
			return false
		end
		local shopRadius = (tonumber(m.layout.fountainRadius) or 460) + S.shopBonusRadius
		local dx = cx - fx
		local dz = cz - fz
		return (dx * dx + dz * dz) <= (shopRadius * shopRadius)
	end

	local function upsertCmdDesc(unitID, cmdID, name, tooltip)
		if not isUnitAlive(unitID) or not Spring.InsertUnitCmdDesc or not Spring.FindUnitCmdDesc then
			return
		end
		local desc = {
			id = cmdID,
			type = (CMDTYPE and CMDTYPE.ICON) or 0,
			name = name,
			tooltip = tooltip,
			action = "moba_cmd_" .. tostring(cmdID),
		}
		local existingIdx = Spring.FindUnitCmdDesc(unitID, cmdID)
		if existingIdx and Spring.EditUnitCmdDesc then
			pcall(Spring.EditUnitCmdDesc, unitID, existingIdx, desc)
		elseif not existingIdx then
			pcall(Spring.InsertUnitCmdDesc, unitID, desc)
		end
	end

	local function syncCommanderCmdDescs(unitID, teamID)
		if not isUnitAlive(unitID) then
			return
		end
		local cls = getClassDef(S.teamClass[teamID])
		local qAb = cls and cls.abilities and cls.abilities.q
		local wAb = cls and cls.abilities and cls.abilities.w
		local qLabel = qAb and ("Q: " .. qAb.name) or "Q: Ability"
		local qTip = qAb and (qAb.name .. " (" .. tostring(qAb.manaCost or 0) .. " Mana)") or "Choose a Champion Class first."
		local wLabel = wAb and ("W: " .. wAb.name) or "W: Ability"
		local wTip = wAb and (wAb.name .. " (" .. tostring(wAb.manaCost or 0) .. " Mana)") or "Choose a Champion Class first."

		upsertCmdDesc(unitID, S.cmdQ, qLabel, qTip)
		upsertCmdDesc(unitID, S.cmdW, wLabel, wTip)
		upsertCmdDesc(unitID, S.cmdRecall, "B: Recall", "Channel 6.0s to teleport back to Fountain.")
	end

	local function applyClassToUnit(unitID, teamID)
		if not isUnitAlive(unitID) then
			return false
		end
		local tid = teamID
		if tid == nil and Spring.GetUnitTeam then
			tid = Spring.GetUnitTeam(unitID)
		end
		if not isVisibleTeam(tid) then
			return false
		end

		S.commanderByTeam[tid] = unitID
		syncCommanderCmdDescs(unitID, tid)

		local cls = getClassDef(S.teamClass[tid])
		if not cls or type(cls.stats) ~= "table" then
			return false
		end

		local st = cls.stats
		setWeaponAttr(unitID, "maxWeaponRange", st.rangeMult, SRC_CLASS)
		setWeaponAttr(unitID, "damage", st.damageMult, SRC_CLASS)
		setWeaponAttr(unitID, "reloadTime", st.reloadMult, SRC_CLASS)
		setUnitAttr(unitID, "speed", st.speedMult, SRC_CLASS)
		-- GG.UnitAttributes applies maxHealth on api_unit_attributes:GameFrame and
		-- automatically rescales current HP proportionally (health * newMax / oldMax).
		setUnitAttr(unitID, "maxHealth", st.healthMult, SRC_CLASS)
		return true
	end

	local function applyChampionAndItemsToUnit(unitID, teamID)
		if not isUnitAlive(unitID) then
			return false
		end
		local tid = teamID
		if tid == nil and Spring.GetUnitTeam then
			tid = Spring.GetUnitTeam(unitID)
		end
		if not isVisibleTeam(tid) then
			return false
		end

		applyClassToUnit(unitID, tid)

		local m = S.moba
		if m and type(m.ApplyShopItemsToUnit) == "function" then
			pcall(m.ApplyShopItemsToUnit, unitID, tid)
		end

		refreshTeamManaStorage(tid)
		return true
	end

	local function clearTempAttrBuff(unitID, source)
		local byUnit = S.tempAttrBuffs[unitID]
		if not byUnit then
			return
		end
		local entry = byUnit[source]
		if not entry then
			return
		end
		if isUnitAlive(unitID) then
			if entry.unitAttrs then
				local uKeys = sortedKeys(entry.unitAttrs)
				for i = 1, #uKeys do
					setUnitAttr(unitID, uKeys[i], nil, source)
				end
			end
			if entry.weaponAttrs then
				local wKeys = sortedKeys(entry.weaponAttrs)
				for i = 1, #wKeys do
					setWeaponAttr(unitID, wKeys[i], nil, source)
				end
			end
		end
		byUnit[source] = nil
		if not next(byUnit) then
			S.tempAttrBuffs[unitID] = nil
		end
	end

	local function applyTempAttrBuff(unitID, source, durationFrames, unitAttrs, weaponAttrs, damageReduction)
		if not isUnitAlive(unitID) then
			return
		end
		local curFrame = (Spring.GetGameFrame and Spring.GetGameFrame()) or 0
		local expireFrame = curFrame + math.max(1, math.floor(durationFrames + 0.5))

		local byUnit = S.tempAttrBuffs[unitID]
		if not byUnit then
			byUnit = {}
			S.tempAttrBuffs[unitID] = byUnit
		end

		local prev = byUnit[source]
		if prev then
			if prev.unitAttrs then
				local puKeys = sortedKeys(prev.unitAttrs)
				for i = 1, #puKeys do
					local attr = puKeys[i]
					if not (unitAttrs and unitAttrs[attr] ~= nil) then
						setUnitAttr(unitID, attr, nil, source)
					end
				end
			end
			if prev.weaponAttrs then
				local pwKeys = sortedKeys(prev.weaponAttrs)
				for i = 1, #pwKeys do
					local attr = pwKeys[i]
					if not (weaponAttrs and weaponAttrs[attr] ~= nil) then
						setWeaponAttr(unitID, attr, nil, source)
					end
				end
			end
		end

		if unitAttrs then
			local uKeys = sortedKeys(unitAttrs)
			for i = 1, #uKeys do
				local attr = uKeys[i]
				setUnitAttr(unitID, attr, unitAttrs[attr], source)
			end
		end
		if weaponAttrs then
			local wKeys = sortedKeys(weaponAttrs)
			for i = 1, #wKeys do
				local attr = wKeys[i]
				setWeaponAttr(unitID, attr, weaponAttrs[attr], source)
			end
		end

		byUnit[source] = {
			expireFrame = expireFrame,
			unitAttrs = unitAttrs,
			weaponAttrs = weaponAttrs,
			damageReduction = damageReduction,
		}
	end

	local function cancelRecall(teamID, reason)
		local rec = S.activeRecalls[teamID]
		if not rec then
			return false
		end
		S.activeRecalls[teamID] = nil
		local curFrame = (Spring.GetGameFrame and Spring.GetGameFrame()) or 0
		S.recallCancelCdEnd[teamID] = curFrame + S.recallCancelCdFrames
		if Spring.SetTeamRulesParam then
			Spring.SetTeamRulesParam(teamID, "moba_recall_end_frame", 0, PUBLIC_PARAM)
		end
		if reason == "damaged" then
			setCastFeedback(teamID, "Recall interrupted!")
			notifyTeamThrottled(teamID, "recall_dmg", "[MOBA] Recall interrupted by damage!", 45)
		elseif reason == "moved" then
			setCastFeedback(teamID, "Recall interrupted!")
		end
		return true
	end

	local function startRecall(teamID)
		if not isVisibleTeam(teamID) then
			return false
		end
		if S.activeRecalls[teamID] then
			return true
		end
		local curFrame = (Spring.GetGameFrame and Spring.GetGameFrame()) or 0
		if curFrame < (S.recallCancelCdEnd[teamID] or 0) then
			setCastFeedback(teamID, "Ability on cooldown")
			notifyTeamThrottled(teamID, "recall_cd", "[MOBA] Recall is on brief cooldown.", 45)
			return false
		end

		local comID = findLivingCommanderForTeam(teamID)
		if not comID then
			setCastFeedback(teamID, "Commander is respawning!")
			return false
		end
		local sx, sy, sz = getUnitPos(comID)
		if not sx or not sz then
			return false
		end

		if Spring.SetUnitVelocity then
			pcall(Spring.SetUnitVelocity, comID, 0, 0, 0)
		end
		if Spring.GiveOrderToUnit and CMD and CMD.STOP then
			S.issuingStopForRecall = true
			pcall(Spring.GiveOrderToUnit, comID, CMD.STOP, {}, 0)
			S.issuingStopForRecall = false
		end

		local endFrame = curFrame + S.recallChannelFrames
		S.activeRecalls[teamID] = {
			unitID = comID,
			startFrame = curFrame,
			anchored = false,
			startX = sx,
			startZ = sz,
			endFrame = endFrame,
			lastFxFrame = curFrame,
		}
		if Spring.SetTeamRulesParam then
			Spring.SetTeamRulesParam(teamID, "moba_recall_end_frame", endFrame, PUBLIC_PARAM)
		end
		spawnFx("energyshards1", sx, (sy or 0) + 12, sz)
		setCastFeedback(teamID, "Recalling to Fountain...")
		return true
	end

	local function completeRecall(teamID, rec)
		S.activeRecalls[teamID] = nil
		if Spring.SetTeamRulesParam then
			Spring.SetTeamRulesParam(teamID, "moba_recall_end_frame", 0, PUBLIC_PARAM)
		end

		local comID = rec and rec.unitID
		if not isUnitAlive(comID) then
			return
		end
		local m = S.moba
		if not m then
			return
		end
		local side = m.GetSideForTeam and m.GetSideForTeam(teamID) or 0
		local fx, fy, fz
		if type(m.GetFountainSpawnPoint) == "function" then
			fx, fy, fz = m.GetFountainSpawnPoint(side, 0, 1)
		end
		if (not fx or not fz) and m.layout and m.layout.sides and m.layout.sides[side] and m.layout.sides[side].fountain then
			local fPos = m.layout.sides[side].fountain
			fx, fy, fz = m.MapFracToWorld(fPos.x, fPos.z)
		end
		if not fx or not fz then
			return
		end

		if Spring.SetUnitPosition then
			pcall(Spring.SetUnitPosition, comID, fx, fz)
		end
		if Spring.SetUnitVelocity then
			pcall(Spring.SetUnitVelocity, comID, 0, 0, 0)
		end
		if Spring.GiveOrderToUnit and CMD and CMD.STOP then
			pcall(Spring.GiveOrderToUnit, comID, CMD.STOP, {}, 0)
		end
		spawnFx("commander-spawn", fx, (fy or 0) + 10, fz)
		if Spring.SetTeamRulesParam then
			Spring.SetTeamRulesParam(teamID, "moba_in_fountain", 1, PUBLIC_PARAM)
		end
		setCastFeedback(teamID, "Arrived at Fountain!")
	end

	local function getAlliedCommandersInRadius(teamID, comID, cx, cz, radius)
		local out = {}
		local seen = {}
		if isUnitAlive(comID) then
			out[1] = comID
			seen[comID] = true
		end
		local m = S.moba
		local mySide = m and m.GetSideForTeam and m.GetSideForTeam(teamID) or nil
		if not Spring.GetUnitsInCylinder or not cx or not cz then
			return out
		end
		local nearby = Spring.GetUnitsInCylinder(cx, cz, radius) or {}
		table.sort(nearby)
		for i = 1, #nearby do
			local uid = nearby[i]
			if not seen[uid] and isUnitAlive(uid) and m and m.IsCommander and m.IsCommander(uid) then
				local uTeam = Spring.GetUnitTeam and Spring.GetUnitTeam(uid)
				if isVisibleTeam(uTeam) then
					local uSide = m.GetSideForTeam and m.GetSideForTeam(uTeam) or nil
					if (mySide ~= nil and uSide == mySide) or (uTeam == teamID) then
						seen[uid] = true
						out[#out + 1] = uid
					end
				end
			end
		end
		return out
	end

	local function isEnemyNonStructureTarget(m, casterTeam, comID, uid)
		if uid == nil or uid == comID or not isUnitAlive(uid) then
			return false
		end
		if isMobaStructure(m, uid) then
			return false
		end
		local udid = Spring.GetUnitDefID and Spring.GetUnitDefID(uid)
		local ud = udid and UnitDefs and UnitDefs[udid]
		local cp = ud and ud.customParams
		if cp and (tostring(cp.moba_structure) == "1" or cp.moba_role == "scuttle_shrine") then
			return false
		end
		local uTeam = Spring.GetUnitTeam and Spring.GetUnitTeam(uid)
		if uTeam == nil or uTeam == casterTeam then
			return false
		end
		if Spring.AreTeamsAllied and Spring.AreTeamsAllied(casterTeam, uTeam) then
			return false
		end
		return true
	end

	local function healCommander(uid, fraction)
		if not isUnitAlive(uid) then
			return
		end
		local hp, maxHp = Spring.GetUnitHealth(uid)
		if hp and hp > 0 and maxHp then
			Spring.SetUnitHealth(uid, math.min(maxHp, hp + maxHp * fraction))
			local x, y, z = getUnitPos(uid)
			spawnFx("heal", x, (y or 0) + 16, z)
			spawnFx("sparklegreen", x, (y or 0) + 16, z)
		end
	end

	local function spellDamage(teamID, ab)
		local power = S.moba.GetTeamSpellPowerMult and S.moba.GetTeamSpellPowerMult(teamID) or 1
		return ab.damage * (1 + (getTeamLevel(teamID) - 1) * ab.levelScale) * power
	end

	local function applyAreaDamage(teamID, comID, ab, base, x, y, z)
		local nearby = Spring.GetUnitsInCylinder(x, z, ab.radius) or {}
		table.sort(nearby)
		local hits = 0
		for i = 1, #nearby do
			local uid = nearby[i]
			if isEnemyNonStructureTarget(S.moba, teamID, comID, uid) then
				local damage = base
				if ab.missingHpBonus then
					local hp, maxHp = Spring.GetUnitHealth(uid)
					if hp and maxHp and maxHp > 0 then
						local missing = 1 - math.max(0, math.min(1, hp / maxHp))
						damage = damage * (1 + missing * ab.missingHpBonus)
					end
				end
				Spring.AddUnitDamage(uid, damage, 0, comID)
				hits = hits + 1
				if ab.slowMult and isUnitAlive(uid) then
					applyTempAttrBuff(uid, "moba_" .. ab.id, ab.slowDuration * SIM_FPS, { speed = ab.slowMult })
				end
				-- A kill can award XP and replace the caster during this very loop.
				if not isUnitAlive(comID) then
					comID = findLivingCommanderForTeam(teamID)
					if not comID then
						break
					end
				end
			end
		end
		if ab.maxHealTargets and hits > 0 then
			healCommander(comID, math.min(ab.maxHealTargets, hits) * ab.healMaxHpPct)
		end
		spawnFx("shockwaveceg", x, y + 12, z)
		if ab.id == "seismic_slam" or ab.id == "arcane_nova" then
			spawnFx("juno-explo", x, y + 16, z)
		end
		if ab.id == "arcane_nova" or ab.id == "icefall" then
			local r = ab.radius * 0.55
			spawnFx("energyshards1", x, y + 16, z)
			spawnFx("energyshards1", x + r, y + 14, z)
			spawnFx("energyshards1", x - r, y + 14, z)
			spawnFx("energyshards1", x, y + 14, z + r)
			spawnFx("energyshards1", x, y + 14, z - r)
		end
	end

	local function tickStorms(frame)
		if not next(S.storms) then
			return
		end
		for _, teamID in ipairs(sortedKeys(S.storms)) do
			local storm = S.storms[teamID]
			if storm and frame >= storm.frame then
				S.storms[teamID] = nil
				if isUnitAlive(storm.unitID) then
					applyAreaDamage(teamID, storm.unitID, storm.ability, storm.damage, storm.x, storm.y, storm.z)
				end
			end
		end
	end

	local function forwardPoint(comID, x, z, distance)
		local dx, dz
		if Spring.GetUnitDirection then
			local vx, _, vz = Spring.GetUnitDirection(comID)
			local len = vx and vz and math.sqrt(vx * vx + vz * vz)
			if len and len > 0.001 then
				dx, dz = vx / len, vz / len
			end
		end
		if not dx then
			local heading = Spring.GetUnitHeading and Spring.GetUnitHeading(comID) or 0
			local angle = heading * (math.pi / 32768)
			dx, dz = math.sin(angle), math.cos(angle)
		end
		local nx = math.max(16, math.min(Game.mapSizeX - 16, x + dx * distance))
		local nz = math.max(16, math.min(Game.mapSizeZ - 16, z + dz * distance))
		return nx, Spring.GetGroundHeight(nx, nz), nz
	end

	local function blink(comID, x, y, z, nx, ny, nz)
		-- Test only the landing site so blinks still cross walls.
		if (nx - x)^2 + (nz - z)^2 < 1 then
			return false
		end
		if Spring.TestMoveOrder and not Spring.TestMoveOrder(Spring.GetUnitDefID(comID), nx, ny, nz) then
			return false
		end
		if Spring.SetUnitPosition(comID, nx, nz) == false then
			return false
		end
		if Spring.SetUnitVelocity then
			Spring.SetUnitVelocity(comID, 0, 0, 0)
		end
		if Spring.GiveOrderToUnit and CMD and CMD.STOP then
			-- AllowCommand may reject a nested order; the blink itself already succeeded.
			pcall(Spring.GiveOrderToUnit, comID, CMD.STOP, {}, 0)
		end
		spawnFx("commander-spawn", x, y + 14, z)
		spawnFx("energyshards1", x, y + 14, z)
		spawnFx("commander-spawn", nx, ny + 14, nz)
		spawnFx("energyshards1", nx, ny + 14, nz)
		return true
	end

	local function executeClassAbility(teamID, comID, classId, slot, ab)
		local x, y, z = getUnitPos(comID)
		if not x or not z then
			return false
		end
		if ab.distance then
			local nx, ny, nz = forwardPoint(comID, x, z, ab.distance)
			if ab.kind == "blink" and not blink(comID, x, y, z, nx, ny, nz) then
				setCastFeedback(teamID, "Blink destination blocked!")
				return false
			end
			x, y, z = nx, ny, nz
		end

		if ab.radius and SendToUnsynced then
			SendToUnsynced("moba_cast_ring", teamID, classId, slot, x, z)
		end
		if ab.delay then
			-- Snapshot aim, level and spell power. Targets can move in or out until impact.
			S.storms[teamID] = {
				frame = Spring.GetGameFrame() + math.floor(ab.delay * SIM_FPS + 0.5),
				unitID = comID, damage = spellDamage(teamID, ab), ability = ab,
				x = x, y = y, z = z,
			}
			spawnFx("energyshards1", x, y + 14, z)
		elseif ab.damage then
			applyAreaDamage(teamID, comID, ab, spellDamage(teamID, ab), x, y, z)
		elseif ab.kind == "ally_heal" then
			for _, uid in ipairs(getAlliedCommandersInRadius(teamID, comID, x, z, ab.radius)) do
				healCommander(uid, ab.healMaxHpPct)
			end
		elseif ab.kind == "buff" or ab.kind == "ally_buff" then
			local targets = ab.kind == "ally_buff" and getAlliedCommandersInRadius(teamID, comID, x, z, ab.radius) or { comID }
			-- Key by ability, not slot. A teammate's Rally must not replace Overclock.
			local source = "moba_" .. ab.id
			local attrs = { speed = ab.speedMult, maxAcc = ab.maxAccMult, turnRate = ab.turnRateMult }
			local weapons = { reloadTime = ab.reloadMult }
			for _, uid in ipairs(targets) do
				applyTempAttrBuff(uid, source, ab.duration * SIM_FPS, attrs, weapons, ab.damageReduction)
				local ax, ay, az = getUnitPos(uid)
				spawnFx("commander-levelup", ax, (ay or 0) + 14, az)
				spawnFx("energyshards1", ax, (ay or 0) + 14, az)
			end
		elseif ab.kind ~= "blink" then
			return false
		end
		setCastFeedback(teamID, ab.name .. "!")
		return true
	end

	local function castClassAbility(teamID, slot)
		if not isVisibleTeam(teamID) then
			return false
		end
		local classId = S.teamClass[teamID]
		local cls = getClassDef(classId)
		if not classId or not cls then
			setCastFeedback(teamID, "Choose a Champion Class first!")
			notifyTeamThrottled(teamID, "no_class", "[MOBA] Choose a Champion Class first!", 90)
			return false
		end
		local ab = cls.abilities and cls.abilities[slot]
		if not ab then
			return false
		end

		local comID = findLivingCommanderForTeam(teamID)
		if not comID then
			setCastFeedback(teamID, "Commander is respawning!")
			return false
		end

		local curFrame = (Spring.GetGameFrame and Spring.GetGameFrame()) or 0
		local cdMap = (slot == "q") and S.cdQEndFrame or S.cdWEndFrame
		if (cdMap[teamID] or 0) > curFrame then
			setCastFeedback(teamID, "Ability on cooldown")
			return false
		end

		local manaCost = tonumber(ab.manaCost) or 0
		if manaCost > 0 then
			local curMana = (Spring.GetTeamResources and Spring.GetTeamResources(teamID, "energy")) or 0
			if curMana < manaCost then
				setCastFeedback(teamID, "Need " .. tostring(manaCost) .. " Mana")
				notifyTeamThrottled(
					teamID,
					"mana_" .. slot,
					"[MOBA] Not enough Mana for " .. tostring(ab.name) .. " (" .. tostring(manaCost) .. " Mana required).",
					60
				)
				return false
			end
		end

		if not executeClassAbility(teamID, comID, classId, slot, ab) then
			return false
		end
		if S.activeRecalls[teamID] then
			cancelRecall(teamID, "cast")
		end

		if manaCost > 0 and Spring.UseTeamResource then
			Spring.UseTeamResource(teamID, "energy", manaCost)
		end

		local m = S.moba
		local hasteMult = 1.0
		if m and type(m.GetTeamAbilityHasteMult) == "function" then
			local okH, val = pcall(m.GetTeamAbilityHasteMult, teamID)
			if okH and type(val) == "number" then
				hasteMult = math.max(0.35, math.min(1.5, val))
			end
		end

		local cdSec = tonumber(ab.cooldown) or 10.0
		local cdFrames = math.max(30, math.floor(cdSec * SIM_FPS * hasteMult + 0.5))
		local endFrame = curFrame + cdFrames
		cdMap[teamID] = endFrame

		if Spring.SetTeamRulesParam then
			local param = "moba_cd_" .. slot
			Spring.SetTeamRulesParam(teamID, param .. "_frame", endFrame, PUBLIC_PARAM)
			Spring.SetTeamRulesParam(teamID, param .. "_duration", cdFrames, PUBLIC_PARAM)
		end
		return true
	end

	local function lockTeamClass(teamID, classId, isAuto)
		if not isVisibleTeam(teamID) or S.teamClass[teamID] ~= nil then
			return false
		end
		local cls = getClassDef(classId)
		if not cls then
			return false
		end

		S.teamClass[teamID] = classId
		if Spring.SetTeamRulesParam then
			Spring.SetTeamRulesParam(teamID, "moba_class", classId, PUBLIC_PARAM)
		end

		local m = S.moba
		local morphed = false
		local classPrefix = "zzz_moba_com_" .. tostring(classId)
		if m and type(m.SetTeamCommanderBasePrefix) == "function" and UnitDefNames and UnitDefNames[classPrefix] then
			local ok, res = pcall(m.SetTeamCommanderBasePrefix, teamID, classPrefix)
			morphed = ok and (res == true)
		end

		local comID = findLivingCommanderForTeam(teamID)
		if comID then
			if not morphed then
				applyChampionAndItemsToUnit(comID, teamID)
			else
				refreshTeamManaStorage(teamID)
			end
		else
			refreshTeamManaStorage(teamID)
		end

		if not isAuto then
			setCastFeedback(teamID, "Class Locked: " .. tostring(cls.name))
			if Spring.SendMessageToTeam then
				pcall(Spring.SendMessageToTeam, teamID, "[MOBA] Champion Class locked: " .. tostring(cls.name))
			end
		end
		return true
	end

	local function autoPickAiClasses()
		local m = S.moba
		local order = S.cfg.classOrder
		if not S.aiPickIdxBySide then
			-- Synced RNG runs once per match. Offset the two sides so a five-slot
			-- team limit never permanently excludes the last two classes.
			local start = math.random(#order) - 1
			S.aiPickIdxBySide = { [0] = start, [1] = start + math.floor(#order / 2) }
		end
		local teams = getAllVisibleTeams()
		for i = 1, #teams do
			local tid = teams[i]
			if S.teamClass[tid] == nil and isAiTeam(tid) then
				local side = (m and m.GetSideForTeam and m.GetSideForTeam(tid)) or 0
				local idx = S.aiPickIdxBySide[side] or 0
				local classId = order[(idx % #order) + 1]
				S.aiPickIdxBySide[side] = idx + 1
				lockTeamClass(tid, classId, true)
			end
		end
	end

	local function initVisibleTeamParams()
		if not Spring.SetTeamRulesParam then
			return
		end
		local teams = getAllVisibleTeams()
		for i = 1, #teams do
			local tid = teams[i]
			if S.teamClass[tid] == nil then
				Spring.SetTeamRulesParam(tid, "moba_class", "", PUBLIC_PARAM)
			end
			Spring.SetTeamRulesParam(tid, "moba_cd_q_frame", 0, PUBLIC_PARAM)
			Spring.SetTeamRulesParam(tid, "moba_cd_w_frame", 0, PUBLIC_PARAM)
			Spring.SetTeamRulesParam(tid, "moba_cd_r_frame", 0, PUBLIC_PARAM)
			Spring.SetTeamRulesParam(tid, "moba_recall_end_frame", 0, PUBLIC_PARAM)
			Spring.SetTeamRulesParam(tid, "moba_in_fountain", 1, PUBLIC_PARAM)
			Spring.SetTeamRulesParam(tid, "moba_cast_feedback", "", PUBLIC_PARAM)
			Spring.SetTeamRulesParam(tid, "moba_cast_feedback_frame", 0, PUBLIC_PARAM)
		end
	end

	local function scanExistingCommanders()
		if S.initialScanDone or not Spring.GetAllUnits then
			return
		end
		S.initialScanDone = true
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
					S.commanderByTeam[uTeam] = uid
					if S.teamBaseEnergyStorage[uTeam] == nil and Spring.GetTeamResources then
						local _, es = Spring.GetTeamResources(uTeam, "energy")
						S.teamBaseEnergyStorage[uTeam] = math.max(1000, tonumber(es) or 1000)
					end
					if S.teamClass[uTeam] ~= nil then
						applyChampionAndItemsToUnit(uid, uTeam)
					else
						syncCommanderCmdDescs(uid, uTeam)
					end
				end
			end
		end
	end

	local function botCastAbility(teamID, slot)
		return castClassAbility(teamID, slot)
	end

	local function botCastRecall(teamID)
		return startRecall(teamID)
	end

	local function refreshMobaRefs()
		S.moba = GG and GG.Moba or nil
		if S.moba and S.moba.active then
			if S.hookedMoba ~= S.moba then
				S.hookedMoba = S.moba
				S.moba.ApplyChampionAndItemsToUnit = applyChampionAndItemsToUnit
				S.moba.GetTeamClass = getTeamClass
				S.moba.GetMaxWardsForTeam = getMaxWardsForTeam
				S.moba.IsTeamInFountainOrDead = isTeamInFountainOrDead
				S.moba.GetTeamClassManaBonus = getTeamClassManaBonus
				S.moba.BotCastAbility = botCastAbility
				S.moba.BotCastRecall = botCastRecall
			end
			return S.moba
		end
		return nil
	end

	local function tickBuffExpirations(frame)
		if not next(S.tempAttrBuffs) then
			return
		end
		for _, uid in ipairs(sortedKeys(S.tempAttrBuffs)) do
			local buffs = S.tempAttrBuffs[uid]
			local alive = isUnitAlive(uid)
			for _, source in ipairs(sortedKeys(buffs)) do
				if not alive or frame >= buffs[source].expireFrame then
					clearTempAttrBuff(uid, source)
				end
			end
		end
	end

	local function tickRecalls(frame)
		if not next(S.activeRecalls) then
			return
		end
		local teams = sortedKeys(S.activeRecalls)
		for i = 1, #teams do
			local tid = teams[i]
			local rec = S.activeRecalls[tid]
			if rec then
				local comID = rec.unitID
				if not isUnitAlive(comID) then
					cancelRecall(tid, "dead")
				else
					local x, y, z = getUnitPos(comID)
					if not x or not z then
						cancelRecall(tid, "invalid")
					else
						local drifted = false
						if frame >= (rec.startFrame or 0) + 15 then
							if not rec.anchored then
								rec.startX = x
								rec.startZ = z
								rec.anchored = true
							else
								local dx = x - rec.startX
								local dz = z - rec.startZ
								if (dx * dx + dz * dz) > S.recallMaxMoveDistSq then
									drifted = true
								end
							end
						end
						if drifted then
							cancelRecall(tid, "moved")
						elseif frame >= rec.endFrame then
							completeRecall(tid, rec)
						elseif (frame - rec.lastFxFrame) >= 15 then
							rec.lastFxFrame = frame
							spawnFx("energyshards1", x, (y or 0) + 12, z)
						end
					end
				end
			end
		end
	end

	local function tickPassiveClassRegen()
		local teams = getAllVisibleTeams()
		for i = 1, #teams do
			local tid = teams[i]
			local comID = findLivingCommanderForTeam(tid)
			local cls = getClassDef(S.teamClass[tid])
			local st = cls and cls.stats
			if st then
				local hpRegen = tonumber(st.hpRegenFlat) or 0
				if hpRegen > 0 and comID and Spring.GetUnitHealth and Spring.SetUnitHealth then
					local hp, maxHp = Spring.GetUnitHealth(comID)
					if hp and maxHp and hp < maxHp then
						Spring.SetUnitHealth(comID, math.min(maxHp, hp + hpRegen * 0.5))
					end
				end
				local manaRegen = tonumber(st.manaRegenFlat) or 0
				if manaRegen > 0 and Spring.AddTeamResource then
					Spring.AddTeamResource(tid, "energy", manaRegen * 0.5)
				end
			end
		end
	end

	local function syncTeamHudParams(frame)
		if not Spring.SetTeamRulesParam then
			return
		end
		local teams = getAllVisibleTeams()
		for i = 1, #teams do
			local tid = teams[i]
			local qEnd = S.cdQEndFrame[tid] or 0
			local wEnd = S.cdWEndFrame[tid] or 0
			Spring.SetTeamRulesParam(tid, "moba_cd_q_frame", (qEnd > frame) and qEnd or 0, PUBLIC_PARAM)
			Spring.SetTeamRulesParam(tid, "moba_cd_w_frame", (wEnd > frame) and wEnd or 0, PUBLIC_PARAM)

			local pending = S.moba.GetPendingDgunReload and S.moba.GetPendingDgunReload(tid) or 0
			local rEnd = pending > frame and pending or 0
			local comID = findLivingCommanderForTeam(tid)
			if comID and Spring.GetUnitDefID and Spring.GetUnitWeaponState then
				local udid = Spring.GetUnitDefID(comID)
				local dgunSlot = udid and S.commanderDgunSlot[udid]
				if dgunSlot then
					local okRf, rf = pcall(Spring.GetUnitWeaponState, comID, dgunSlot, "reloadFrame")
					if okRf and type(rf) == "number" and rf > frame then
						rEnd = math.floor(rf)
						local reload = Spring.GetUnitWeaponState(comID, dgunSlot, "reloadTime")
						if reload then
							Spring.SetTeamRulesParam(tid, "moba_cd_r_duration", math.floor(reload * SIM_FPS + 0.5), PUBLIC_PARAM)
						end
					end
				end
			end
			Spring.SetTeamRulesParam(tid, "moba_cd_r_frame", rEnd, PUBLIC_PARAM)

			local rec = S.activeRecalls[tid]
			Spring.SetTeamRulesParam(tid, "moba_recall_end_frame", (rec and rec.endFrame) or 0, PUBLIC_PARAM)
			Spring.SetTeamRulesParam(tid, "moba_in_fountain", isTeamInFountainOrDead(tid) and 1 or 0, PUBLIC_PARAM)
		end
	end

	function gadget:Initialize()
		if not isMobaModeEnabled() then
			gadgetHandler:RemoveGadget(self)
			return
		end
		loadConfig()
		cacheDgunWeapons()
		if gadgetHandler and gadgetHandler.RegisterAllowCommand then
			local regCmds = {
				S.cmdQ,
				S.cmdW,
				S.cmdRecall,
				CMD and CMD.DGUN,
				CMD and CMD.MANUALFIRE,
				CMD and CMD.MOVE,
				CMD and CMD.ATTACK,
				CMD and CMD.FIGHT,
				CMD and CMD.PATROL,
				CMD and CMD.GUARD,
				CMD and CMD.RECLAIM,
				CMD and CMD.REPAIR,
				CMD and CMD.RESURRECT,
				CMD and CMD.CAPTURE,
				CMD and CMD.LOAD_UNITS,
				CMD and CMD.UNLOAD_UNITS,
				CMD and CMD.RAW_MOVE,
				CMD and CMD.RAW_BUILD,
			}
			local regSeen = {}
			-- Command constants differ across engines, so the list can contain holes.
			for _, i in ipairs(sortedKeys(regCmds)) do
				local cid = regCmds[i]
				if cid ~= nil and not regSeen[cid] then
					regSeen[cid] = true
					gadgetHandler:RegisterAllowCommand(cid)
				end
			end
		end
		S.gaiaTeamID = (Spring.GetGaiaTeamID and Spring.GetGaiaTeamID()) or -1
		S.active = true
		if refreshMobaRefs() then
			initVisibleTeamParams()
		end
	end

	function gadget:GameStart()
		if not S.active then
			return
		end
		-- Recoil recomputes max HP from the unit definition on every XP change.
		-- BAR's default 0.01 grade misses small hits, so its attributes gadget
		-- never learns to restore class and item HP. Notify it even for chip damage.
		if Spring.SetExperienceGrade then
			Spring.SetExperienceGrade(0.000001)
		end
		if refreshMobaRefs() then
			scanExistingCommanders()
		end
	end

	function gadget:UnitCreated(unitID, unitDefID, unitTeam)
		if not S.active or not refreshMobaRefs() then
			return
		end
		if not isVisibleTeam(unitTeam) then
			return
		end
		local ud = unitDefID and UnitDefs and UnitDefs[unitDefID]
		if not isCommanderUnitDef(ud) then
			return
		end
		S.commanderByTeam[unitTeam] = unitID
		if S.teamClass[unitTeam] ~= nil then
			applyClassToUnit(unitID, unitTeam)
		else
			syncCommanderCmdDescs(unitID, unitTeam)
		end
	end

	-- Reset native veterancy before BAR reapplies health modifiers. Never call
	-- SetUnitExperience inside UnitExperience: Recoil is still rescaling HP.
	function gadget:UnitExperience(unitID, unitDefID, unitTeam, experience)
		if experience > 0 and S.commanderByTeam[unitTeam] == unitID then
			S.pendingXpReset[unitID] = true
		end
	end

	function gadget:UnitDestroyed(unitID, unitDefID, unitTeam)
		if not S.active then
			return
		end
		local m = S.moba
		S.pendingXpReset[unitID] = nil
		-- During a level-up the new unit exists before the old unit is destroyed.
		-- Restore effects for their remaining time only, never on respawn.
		local replacement = m and m.GetEvolutionTarget and m.GetEvolutionTarget(unitID)
		local buffs = S.tempAttrBuffs[unitID]
		S.tempAttrBuffs[unitID] = nil
		if replacement and buffs then
			local frame = Spring.GetGameFrame()
			for _, source in ipairs(sortedKeys(buffs)) do
				local buff = buffs[source]
				if buff.expireFrame > frame then
					applyTempAttrBuff(replacement, source, buff.expireFrame - frame,
						buff.unitAttrs, buff.weaponAttrs, buff.damageReduction)
				end
			end
		end

		if unitTeam ~= nil then
			local storm = S.storms[unitTeam]
			if storm and storm.unitID == unitID then
				if replacement then
					storm.unitID = replacement
				else
					S.storms[unitTeam] = nil
				end
			end
			if S.commanderByTeam[unitTeam] == unitID then
				S.commanderByTeam[unitTeam] = replacement
			end
			local rec = S.activeRecalls[unitTeam]
			if rec and rec.unitID == unitID then
				if replacement then
					rec.unitID = replacement
					return
				end
				S.activeRecalls[unitTeam] = nil
				if Spring.SetTeamRulesParam then
					Spring.SetTeamRulesParam(unitTeam, "moba_recall_end_frame", 0, PUBLIC_PARAM)
				end
			end
		end
	end

	function gadget:AllowCommand(unitID, unitDefID, unitTeam, cmdID, cmdParams, cmdOptions, cmdTag, synced)
		if not S.active then
			return true
		end
		local m = refreshMobaRefs()
		if not m or m.gameOver or not isVisibleTeam(unitTeam) then
			return true
		end

		if cmdID == S.cmdQ then
			castClassAbility(unitTeam, "q")
			return false
		elseif cmdID == S.cmdW then
			castClassAbility(unitTeam, "w")
			return false
		elseif cmdID == S.cmdRecall then
			startRecall(unitTeam)
			return false
		end

		local isDgunCmd = (CMD and CMD.DGUN and cmdID == CMD.DGUN)
			or (CMD and CMD.MANUALFIRE and cmdID == CMD.MANUALFIRE)
		if isDgunCmd then
			local comLevel = getTeamLevel(unitTeam)
			if comLevel < S.dgunUnlockLevel then
				setCastFeedback(unitTeam, "D-Gun unlocks at Lv " .. tostring(S.dgunUnlockLevel) .. "!")
				notifyTeamThrottled(
					unitTeam,
					"dgun_lock",
					"Ultimate (D-Gun) unlocks at Level " .. tostring(S.dgunUnlockLevel) .. "!",
					90
				)
				return false
			end
		end

		local rec = S.activeRecalls[unitTeam]
		if rec and rec.unitID == unitID and not synced and not S.issuingStopForRecall then
			if S.cancelRecallCmds[cmdID] or (type(cmdID) == "number" and cmdID < 0) then
				cancelRecall(unitTeam, "moved")
			end
		end

		return true
	end

	function gadget:UnitPreDamaged(unitID, unitDefID, unitTeam, damage, paralyzer, weaponDefID, projectileID, attackerID, attackerDefID, attackerTeam)
		if not S.active or damage == nil or damage <= 0 then
			return damage, 1.0
		end
		local m = refreshMobaRefs()
		if not m or m.gameOver then
			return damage, 1.0
		end

		local outDamage = damage

		-- A. D-Gun Ultimate level scaling and target-type mitigation
		if weaponDefID and S.dgunWeaponDefIDs[weaponDefID] and attackerTeam ~= nil and isVisibleTeam(attackerTeam) then
			local comLevel = getTeamLevel(attackerTeam)
			local levelMult = 1.0 + math.max(0, comLevel - 1) * S.dgunLevelScale
			local mitTbl = S.cfg.dgunMitigation
			local mit = tonumber(mitTbl.commander) or 1.0

			if isMobaStructure(m, unitID) then
				mit = tonumber(mitTbl.structure) or 0.15
			else
				local ud = unitDefID and UnitDefs and UnitDefs[unitDefID]
				local uName = (ud and ud.name and string.lower(ud.name)) or ""
				local isMinion = (string.sub(uName, 1, 16) == "zzz_moba_minion_")
					or (uName == "zzz_moba_herald_ram")
					or (m.IsLaneMinion and m.IsLaneMinion(unitID))
				if isMinion then
					mit = tonumber(mitTbl.minion) or 0.75
				else
					local isEpic = (m.unitMeta and m.unitMeta[unitID] ~= nil)
						or (string.find(uName, "drake", 1, true) ~= nil)
						or (string.find(uName, "herald", 1, true) ~= nil)
						or (string.find(uName, "baron", 1, true) ~= nil)
					if isEpic then
						mit = tonumber(mitTbl.epic) or 0.40
					end
				end
			end

			outDamage = outDamage * levelMult * mit
		end

		-- B. Damage Reduction buffs (Iron Bastion / Aegis Barrier)
		local buffs = S.tempAttrBuffs[unitID]
		if buffs then
			local frame = Spring.GetGameFrame()
			local reduction = 0
			for _, buff in pairs(buffs) do
				if frame < buff.expireFrame and buff.damageReduction then
					reduction = math.max(reduction, buff.damageReduction)
				end
			end
			outDamage = outDamage * (1.0 - math.min(0.85, reduction))
		end

		-- C. Recall interrupt on enemy damage
		if outDamage > 1 and unitTeam ~= nil and attackerTeam ~= nil and attackerTeam ~= unitTeam then
			local rec = S.activeRecalls[unitTeam]
			if rec and rec.unitID == unitID then
				local allied = Spring.AreTeamsAllied and Spring.AreTeamsAllied(unitTeam, attackerTeam)
				if not allied then
					cancelRecall(unitTeam, "damaged")
				end
			end
		end

		return outDamage, 1.0
	end

	function gadget:RecvLuaMsg(msg, playerID)
		if not S.active or type(msg) ~= "string" then
			return
		end
		local isPick = string.sub(msg, 1, 16) == "moba_pick_class:"
		local isCast = (msg == "moba_cast_q" or msg == "moba_cast_w" or msg == "moba_cast_recall")
		if not isPick and not isCast then
			return
		end

		local m = refreshMobaRefs()
		if not m or m.gameOver then
			return
		end
		if playerID == nil or not Spring.GetPlayerInfo then
			return
		end
		local _, _, isSpec, teamID = Spring.GetPlayerInfo(playerID)
		if isSpec or not isVisibleTeam(teamID) then
			return
		end

		if isPick then
			local classId = string.sub(msg, 17)
			if S.teamClass[teamID] == nil and getClassDef(classId) ~= nil then
				lockTeamClass(teamID, classId, false)
			end
		elseif msg == "moba_cast_q" then
			castClassAbility(teamID, "q")
		elseif msg == "moba_cast_w" then
			castClassAbility(teamID, "w")
		elseif msg == "moba_cast_recall" then
			startRecall(teamID)
		end
	end

	function gadget:GameFrame(frame)
		if not S.active then
			return
		end
		local m = refreshMobaRefs()
		if not m then
			return
		end

		if not S.initialScanDone and frame >= 1 then
			scanExistingCommanders()
		end
		if m.gameOver then
			return
		end

		if (not S.aiAutoPickDone and frame >= 45) or (frame > 45 and frame % 90 == 0) then
			S.aiAutoPickDone = true
			autoPickAiClasses()
		end

		tickBuffExpirations(frame)
		tickStorms(frame)
		tickRecalls(frame)
		if next(S.pendingXpReset) then
			for _, uid in ipairs(sortedKeys(S.pendingXpReset)) do
				S.pendingXpReset[uid] = nil
				if isUnitAlive(uid) then
					Spring.SetUnitExperience(uid, 0)
				end
			end
		end

		if frame > 0 and (frame % 15 == 0) then
			tickPassiveClassRegen()
		end

		if frame > 0 and (frame % 10 == 0) then
			syncTeamHudParams(frame)
		end
	end

	function gadget:Shutdown()
		if S.hookedMoba and GG and GG.Moba == S.hookedMoba then
			if S.hookedMoba.ApplyChampionAndItemsToUnit == applyChampionAndItemsToUnit then
				S.hookedMoba.ApplyChampionAndItemsToUnit = nil
			end
			if S.hookedMoba.GetTeamClass == getTeamClass then
				S.hookedMoba.GetTeamClass = nil
			end
			if S.hookedMoba.GetMaxWardsForTeam == getMaxWardsForTeam then
				S.hookedMoba.GetMaxWardsForTeam = nil
			end
			if S.hookedMoba.IsTeamInFountainOrDead == isTeamInFountainOrDead then
				S.hookedMoba.IsTeamInFountainOrDead = nil
			end
			if S.hookedMoba.GetTeamClassManaBonus == getTeamClassManaBonus then
				S.hookedMoba.GetTeamClassManaBonus = nil
			end
			if S.hookedMoba.BotCastAbility == botCastAbility then
				S.hookedMoba.BotCastAbility = nil
			end
			if S.hookedMoba.BotCastRecall == botCastRecall then
				S.hookedMoba.BotCastRecall = nil
			end
		end
		S.hookedMoba = nil
	end
else
	local rings = {}
	local classes
	local function onCastRing(_, teamID, classId, slot, x, z)
		local class = classes[classId]
		local ability = class and class.abilities[slot]
		if not (ability and ability.radius) then return end
		local frame = Spring.GetGameFrame()
		local delay = math.floor((ability.delay or 0) * Game.gameSpeed + 0.5)
		rings[#rings + 1] = {
			teamID = teamID, x = x, z = z, y = Spring.GetGroundHeight(x, z),
			radius = ability.radius, color = class.color,
			start = frame, impact = frame + delay,
		}
	end

	function gadget:Initialize()
		if not isMobaModeEnabled() then
			gadgetHandler:RemoveGadget(self)
			return
		end
		classes = VFS.Include("luarules/configs/moba_champions_and_items.lua").classes
		gadgetHandler:AddSyncAction("moba_cast_ring", onCastRing)
	end

	function gadget:Shutdown()
		gadgetHandler:RemoveSyncAction("moba_cast_ring")
	end

	function gadget:GameFrame(frame)
		for i = #rings, 1, -1 do
			if frame >= rings[i].impact + 12 or frame < rings[i].start then
				table.remove(rings, i)
			end
		end
	end

	-- Keep the hit boundary fixed. A second ring closes as Icefall counts
	-- down, then expands and fades like other instantaneous area effects.
	function gadget:DrawWorld()
		if #rings == 0 or Spring.IsGUIHidden() then return end
		local frame = Spring.GetGameFrame()
		local _, fullView = Spring.GetSpectatingState()
		for i = 1, #rings do
			local ring = rings[i]
			local elapsed = frame - ring.impact
			local allied = Spring.AreTeamsAllied(Spring.GetMyTeamID(), ring.teamID)
			if allied or fullView or Spring.IsPosInLos(ring.x, ring.y, ring.z) then
				local color = ring.color
				local r, g, b = color[1], color[2], color[3]
				if not allied and not fullView then r, g, b = 1, 0.24, 0.12 end
				local fade = 1 - math.max(0, elapsed) / 12
				local wave = elapsed < 0 and -elapsed / (ring.impact - ring.start) or 1 - fade
				gl.LineWidth(2)
				gl.Color(r, g, b, 0.9 * fade)
				gl.DrawGroundCircle(ring.x, ring.y, ring.z, ring.radius, 64)
				gl.Color(r, g, b, 0.55 * fade)
				gl.DrawGroundCircle(ring.x, ring.y, ring.z, math.max(1, ring.radius * wave), 64)
				gl.LineWidth(1)
				gl.Color(1, 1, 1, 1)
			end
		end
	end
end
