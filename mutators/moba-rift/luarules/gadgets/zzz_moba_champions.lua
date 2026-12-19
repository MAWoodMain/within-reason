function gadget:GetInfo()
	return {
		name = "MOBA Champions & Abilities",
		desc = "Champion classes, D-Gun Ultimate unlock/scaling/mitigation, Q/W active abilities, and B Recall channel.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = 20,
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
	local SRC_ABILITY_Q = "moba_ability_q"
	local SRC_ABILITY_W = "moba_ability_w"
	local SRC_SLOW = "moba_slow"

	local FALLBACK_CONFIG = {
		dgunUnlockLevel = 4,
		dgunLevelScalePerLevel = 0.14,
		dgunMitigation = {
			structure = 0.15,
			epic = 0.40,
			minion = 0.75,
			commander = 1.0,
		},
		recallChannelSeconds = 6.0,
		shopFountainBonusRadius = 80,
		commandIds = {
			q = 34501,
			w = 34502,
			recall = 34503,
		},
		classOrder = {
			"marksman",
			"juggernaut",
			"mage",
			"support",
		},
		classes = {
			marksman = {
				id = "marksman",
				name = "Marksman",
				stats = {
					rangeMult = 1.18,
					damageMult = 1.15,
					speedMult = 1.08,
					healthMult = 0.85,
				},
				abilities = {
					q = {
						id = "overclock",
						name = "Overclock",
						cooldown = 10.0,
						manaCost = 140,
						duration = 4.0,
						reloadMult = 0.65,
					},
					w = {
						id = "tactical_dash",
						name = "Tactical Dash",
						cooldown = 14.0,
						manaCost = 180,
						duration = 2.2,
						speedMult = 1.85,
						maxAccMult = 2.0,
						turnRateMult = 1.6,
					},
				},
			},
			juggernaut = {
				id = "juggernaut",
				name = "Juggernaut",
				stats = {
					healthMult = 1.35,
					hpRegenFlat = 25,
					rangeMult = 0.95,
					speedMult = 0.95,
				},
				abilities = {
					q = {
						id = "seismic_slam",
						name = "Seismic Slam",
						cooldown = 10.0,
						manaCost = 150,
						damage = 260,
						levelScale = 0.12,
						radius = 220,
						slowMult = 0.65,
						slowDuration = 2.5,
					},
					w = {
						id = "iron_bastion",
						name = "Iron Bastion",
						cooldown = 16.0,
						manaCost = 200,
						duration = 3.5,
						damageReduction = 0.45,
						speedMult = 1.20,
					},
				},
			},
			mage = {
				id = "mage",
				name = "Battle Mage",
				stats = {
					manaStorageFlat = 450,
					manaRegenFlat = 18,
					reloadMult = 0.82,
					healthMult = 0.88,
				},
				abilities = {
					q = {
						id = "arcane_nova",
						name = "Arcane Nova",
						cooldown = 9.0,
						manaCost = 180,
						damage = 320,
						levelScale = 0.13,
						radius = 280,
					},
					w = {
						id = "phase_blink",
						name = "Phase Blink",
						cooldown = 15.0,
						manaCost = 220,
						distance = 260,
					},
				},
			},
			support = {
				id = "support",
				name = "Vanguard Support",
				stats = {
					healthMult = 1.15,
					manaRegenFlat = 15,
					extraMaxWards = 1,
					damageMult = 0.90,
				},
				abilities = {
					q = {
						id = "nano_mend_pulse",
						name = "Nano-Mend Pulse",
						cooldown = 11.0,
						manaCost = 160,
						healMaxHpPct = 0.18,
						radius = 420,
					},
					w = {
						id = "aegis_barrier",
						name = "Aegis Barrier",
						cooldown = 16.0,
						manaCost = 200,
						duration = 3.5,
						radius = 420,
						damageReduction = 0.35,
						speedMult = 1.25,
					},
				},
			},
		},
		items = {
			mana_reactor = {
				stats = {
					manaStorageFlat = 600,
				},
			},
		},
	}

	local S = {
		active = false,
		initialScanDone = false,
		aiAutoPickDone = false,
		gaiaTeamID = -1,
		moba = nil,
		hookedMoba = nil,
		cfg = FALLBACK_CONFIG,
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
		tempAttrBuffs = {}, -- [unitID] = { [source] = { expireFrame, unitAttrs, weaponAttrs } }
		damageReductionBuffs = {}, -- [unitID] = { frac, expireFrame }
		lastNotifyFrame = {}, -- [teamID .. ":" .. key] = frame
		teamBaseEnergyStorage = {},
		lastAppliedManaBonus = {},
		aiPickIdxBySide = { [0] = 0, [1] = 0 },
	}

	local function loadConfig()
		local ok, loaded = pcall(VFS.Include, "luarules/configs/moba_champions_and_items.lua")
		if ok and type(loaded) == "table" and type(loaded.classes) == "table" then
			S.cfg = loaded
		else
			S.cfg = FALLBACK_CONFIG
		end

		local modOpts = (Spring.GetModOptions and Spring.GetModOptions()) or {}
		local cmdIds = (type(S.cfg.commandIds) == "table") and S.cfg.commandIds or FALLBACK_CONFIG.commandIds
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
		local classes = S.cfg.classes or FALLBACK_CONFIG.classes
		return classes[classId] or FALLBACK_CONFIG.classes[classId]
	end

	local function getClassOrder()
		if type(S.cfg.classOrder) == "table" and #S.cfg.classOrder > 0 then
			return S.cfg.classOrder
		end
		return FALLBACK_CONFIG.classOrder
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
				local itemsCfg = S.cfg.items or FALLBACK_CONFIG.items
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

		local hpFrac = nil
		if Spring.GetUnitHealth then
			local hp, maxHp = Spring.GetUnitHealth(unitID)
			if hp and maxHp and maxHp > 0 then
				hpFrac = math.max(0.01, math.min(1.0, hp / maxHp))
			end
		end

		local st = cls.stats
		setWeaponAttr(unitID, "maxWeaponRange", st.rangeMult, SRC_CLASS)
		setWeaponAttr(unitID, "damage", st.damageMult, SRC_CLASS)
		setWeaponAttr(unitID, "reloadTime", st.reloadMult, SRC_CLASS)
		setUnitAttr(unitID, "speed", st.speedMult, SRC_CLASS)
		setUnitAttr(unitID, "maxHealth", st.healthMult, SRC_CLASS)

		if hpFrac and st.healthMult and Spring.GetUnitHealth and Spring.SetUnitHealth then
			local _, newMaxHp = Spring.GetUnitHealth(unitID)
			if newMaxHp and newMaxHp > 0 then
				Spring.SetUnitHealth(unitID, math.max(1, newMaxHp * hpFrac))
			end
		end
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
				for attr in pairs(entry.unitAttrs) do
					setUnitAttr(unitID, attr, nil, source)
				end
			end
			if entry.weaponAttrs then
				for attr in pairs(entry.weaponAttrs) do
					setWeaponAttr(unitID, attr, nil, source)
				end
			end
		end
		byUnit[source] = nil
		if not next(byUnit) then
			S.tempAttrBuffs[unitID] = nil
		end
	end

	local function applyTempAttrBuff(unitID, source, durationFrames, unitAttrs, weaponAttrs)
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
				for attr in pairs(prev.unitAttrs) do
					if not (unitAttrs and unitAttrs[attr] ~= nil) then
						setUnitAttr(unitID, attr, nil, source)
					end
				end
			end
			if prev.weaponAttrs then
				for attr in pairs(prev.weaponAttrs) do
					if not (weaponAttrs and weaponAttrs[attr] ~= nil) then
						setWeaponAttr(unitID, attr, nil, source)
					end
				end
			end
		end

		if unitAttrs then
			for attr, mult in pairs(unitAttrs) do
				setUnitAttr(unitID, attr, mult, source)
			end
		end
		if weaponAttrs then
			for attr, mult in pairs(weaponAttrs) do
				setWeaponAttr(unitID, attr, mult, source)
			end
		end

		byUnit[source] = {
			expireFrame = expireFrame,
			unitAttrs = unitAttrs,
			weaponAttrs = weaponAttrs,
		}
	end

	local function applyDamageReduction(unitID, frac, durationFrames)
		if not isUnitAlive(unitID) then
			return
		end
		local curFrame = (Spring.GetGameFrame and Spring.GetGameFrame()) or 0
		local expireFrame = curFrame + math.max(1, math.floor(durationFrames + 0.5))
		local existing = S.damageReductionBuffs[unitID]
		if existing and existing.expireFrame > curFrame and (existing.frac or 0) > frac then
			existing.expireFrame = math.max(existing.expireFrame, expireFrame)
			return
		end
		S.damageReductionBuffs[unitID] = {
			frac = frac,
			expireFrame = expireFrame,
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
		spawnFx("energyshards", sx, (sy or 0) + 12, sz)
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
		local uTeam = Spring.GetUnitTeam and Spring.GetUnitTeam(uid)
		if uTeam == nil or uTeam == casterTeam then
			return false
		end
		if Spring.AreTeamsAllied and Spring.AreTeamsAllied(casterTeam, uTeam) then
			return false
		end
		return true
	end

	local function executeClassAbility(teamID, comID, classId, slot, ab)
		local m = S.moba
		local cx, cy, cz = getUnitPos(comID)
		if not cx or not cz then
			return false
		end
		cy = cy or ((Spring.GetGroundHeight and Spring.GetGroundHeight(cx, cz)) or 0)

		if classId == "marksman" and slot == "q" then
			local durFrames = math.floor((tonumber(ab.duration) or 4.0) * SIM_FPS + 0.5)
			local reloadMult = tonumber(ab.reloadMult) or 0.65
			applyTempAttrBuff(comID, SRC_ABILITY_Q, durFrames, nil, { reloadTime = reloadMult })
			spawnFx("commander-levelup", cx, cy + 16, cz)
			spawnFx("energyshards", cx, cy + 16, cz)
			setCastFeedback(teamID, "Overclock Active!")
			return true
		end

		if classId == "marksman" and slot == "w" then
			local durFrames = math.floor((tonumber(ab.duration) or 2.2) * SIM_FPS + 0.5)
			applyTempAttrBuff(comID, SRC_ABILITY_W, durFrames, {
				speed = tonumber(ab.speedMult) or 1.85,
				maxAcc = tonumber(ab.maxAccMult) or 2.0,
				turnRate = tonumber(ab.turnRateMult) or 1.6,
			}, nil)
			spawnFx("commander-levelup", cx, cy + 12, cz)
			spawnFx("energyshards", cx, cy + 12, cz)
			setCastFeedback(teamID, "Tactical Dash!")
			return true
		end

		if classId == "juggernaut" and slot == "q" then
			local comLevel = getTeamLevel(teamID)
			local baseDmg = tonumber(ab.damage) or 260
			local lvlScale = tonumber(ab.levelScale) or 0.12
			local dmg = baseDmg * (1.0 + math.max(0, comLevel - 1) * lvlScale)
			local radius = tonumber(ab.radius) or 220
			local slowMult = tonumber(ab.slowMult) or 0.65
			local slowFrames = math.floor((tonumber(ab.slowDuration) or 2.5) * SIM_FPS + 0.5)

			if Spring.GetUnitsInCylinder then
				local nearby = Spring.GetUnitsInCylinder(cx, cz, radius) or {}
				for i = 1, #nearby do
					local uid = nearby[i]
					if isEnemyNonStructureTarget(m, teamID, comID, uid) then
						if Spring.AddUnitDamage then
							pcall(Spring.AddUnitDamage, uid, dmg, 0, comID)
						end
						if isUnitAlive(uid) then
							applyTempAttrBuff(uid, SRC_SLOW, slowFrames, { speed = slowMult }, nil)
						end
					end
				end
			end
			spawnFx("shockwaveceg", cx, cy + 12, cz)
			spawnFx("juno-explo", cx, cy + 12, cz)
			setCastFeedback(teamID, "Seismic Slam!")
			return true
		end

		if classId == "juggernaut" and slot == "w" then
			local durFrames = math.floor((tonumber(ab.duration) or 3.5) * SIM_FPS + 0.5)
			local dr = tonumber(ab.damageReduction) or 0.45
			local spd = tonumber(ab.speedMult) or 1.20
			applyDamageReduction(comID, dr, durFrames)
			applyTempAttrBuff(comID, SRC_ABILITY_W, durFrames, { speed = spd }, nil)
			spawnFx("commander-levelup", cx, cy + 16, cz)
			spawnFx("energyshards", cx, cy + 16, cz)
			setCastFeedback(teamID, "Iron Bastion!")
			return true
		end

		if classId == "mage" and slot == "q" then
			local comLevel = getTeamLevel(teamID)
			local baseDmg = tonumber(ab.damage) or 320
			local lvlScale = tonumber(ab.levelScale) or 0.13
			local dmg = baseDmg * (1.0 + math.max(0, comLevel - 1) * lvlScale)
			local radius = tonumber(ab.radius) or 280

			if Spring.GetUnitsInCylinder then
				local nearby = Spring.GetUnitsInCylinder(cx, cz, radius) or {}
				for i = 1, #nearby do
					local uid = nearby[i]
					if isEnemyNonStructureTarget(m, teamID, comID, uid) then
						if Spring.AddUnitDamage then
							pcall(Spring.AddUnitDamage, uid, dmg, 0, comID)
						end
					end
				end
			end
			spawnFx("juno-explo", cx, cy + 16, cz)
			spawnFx("energyshards", cx, cy + 16, cz)
			local ringR = radius * 0.55
			spawnFx("energyshards", cx + ringR, cy + 14, cz)
			spawnFx("energyshards", cx - ringR, cy + 14, cz)
			spawnFx("energyshards", cx, cy + 14, cz + ringR)
			spawnFx("energyshards", cx, cy + 14, cz - ringR)
			setCastFeedback(teamID, "Arcane Nova!")
			return true
		end

		if classId == "mage" and slot == "w" then
			local dist = tonumber(ab.distance) or 260
			local dx, dz = 0, 0
			if Spring.GetUnitDirection then
				local vx, _, vz = Spring.GetUnitDirection(comID)
				if vx and vz then
					local len = math.sqrt(vx * vx + vz * vz)
					if len > 0.001 then
						dx, dz = vx / len, vz / len
					end
				end
			end
			if dx == 0 and dz == 0 and Spring.GetUnitHeading then
				local h = Spring.GetUnitHeading(comID)
				if h then
					local rad = h * (math.pi / 32768)
					dx = math.sin(rad)
					dz = math.cos(rad)
				end
			end
			if dx == 0 and dz == 0 then
				local side = m and m.GetSideForTeam and m.GetSideForTeam(teamID) or 0
				dx = (side == 0) and 0.70710678 or -0.70710678
				dz = (side == 0) and -0.70710678 or 0.70710678
			end

			local mapW = (Game and Game.mapSizeX) or 8192
			local mapH = (Game and Game.mapSizeZ) or 8192
			local nx = math.max(128, math.min(mapW - 128, cx + dx * dist))
			local nz = math.max(128, math.min(mapH - 128, cz + dz * dist))
			local ny = (Spring.GetGroundHeight and Spring.GetGroundHeight(nx, nz)) or cy

			spawnFx("commander-spawn", cx, cy + 14, cz)
			spawnFx("energyshards", cx, cy + 14, cz)
			if Spring.SetUnitPosition then
				pcall(Spring.SetUnitPosition, comID, nx, nz)
			end
			if Spring.SetUnitVelocity then
				pcall(Spring.SetUnitVelocity, comID, 0, 0, 0)
			end
			if Spring.GiveOrderToUnit and CMD and CMD.STOP then
				pcall(Spring.GiveOrderToUnit, comID, CMD.STOP, {}, 0)
			end
			spawnFx("commander-spawn", nx, ny + 14, nz)
			spawnFx("energyshards", nx, ny + 14, nz)
			setCastFeedback(teamID, "Phase Blink!")
			return true
		end

		if classId == "support" and slot == "q" then
			local radius = tonumber(ab.radius) or 420
			local healFrac = tonumber(ab.healMaxHpPct) or 0.18
			local allies = getAlliedCommandersInRadius(teamID, comID, cx, cz, radius)
			for i = 1, #allies do
				local uid = allies[i]
				if Spring.GetUnitHealth and Spring.SetUnitHealth then
					local hp, maxHp = Spring.GetUnitHealth(uid)
					if hp and maxHp and maxHp > 0 then
						Spring.SetUnitHealth(uid, math.min(maxHp, hp + maxHp * healFrac))
					end
				end
				local ax, ay, az = getUnitPos(uid)
				if ax and az then
					spawnFx("heal", ax, (ay or 0) + 16, az)
					spawnFx("sparklegreen", ax, (ay or 0) + 16, az)
				end
			end
			setCastFeedback(teamID, "Nano-Mend Pulse!")
			return true
		end

		if classId == "support" and slot == "w" then
			local radius = tonumber(ab.radius) or 420
			local durFrames = math.floor((tonumber(ab.duration) or 3.5) * SIM_FPS + 0.5)
			local dr = tonumber(ab.damageReduction) or 0.35
			local spd = tonumber(ab.speedMult) or 1.25
			local allies = getAlliedCommandersInRadius(teamID, comID, cx, cz, radius)
			for i = 1, #allies do
				local uid = allies[i]
				applyDamageReduction(uid, dr, durFrames)
				applyTempAttrBuff(uid, SRC_ABILITY_W, durFrames, { speed = spd }, nil)
				local ax, ay, az = getUnitPos(uid)
				if ax and az then
					spawnFx("commander-levelup", ax, (ay or 0) + 14, az)
					spawnFx("energyshards", ax, (ay or 0) + 14, az)
				end
			end
			setCastFeedback(teamID, "Aegis Barrier!")
			return true
		end

		return false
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

		if S.activeRecalls[teamID] then
			cancelRecall(teamID, "cast")
		end

		local okCast = executeClassAbility(teamID, comID, classId, slot, ab)
		if not okCast then
			return false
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
			local paramKey = (slot == "q") and "moba_cd_q_frame" or "moba_cd_w_frame"
			Spring.SetTeamRulesParam(teamID, paramKey, endFrame, PUBLIC_PARAM)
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
		local order = getClassOrder()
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
		if next(S.tempAttrBuffs) then
			local emptyUnits = {}
			for uid, bySource in pairs(S.tempAttrBuffs) do
				local alive = isUnitAlive(uid)
				local expiredSources = {}
				for src, entry in pairs(bySource) do
					if (not alive) or frame >= entry.expireFrame then
						expiredSources[#expiredSources + 1] = src
					end
				end
				for i = 1, #expiredSources do
					clearTempAttrBuff(uid, expiredSources[i])
				end
				if not S.tempAttrBuffs[uid] or not next(S.tempAttrBuffs[uid]) then
					emptyUnits[#emptyUnits + 1] = uid
				end
			end
			for i = 1, #emptyUnits do
				S.tempAttrBuffs[emptyUnits[i]] = nil
			end
		end

		if next(S.damageReductionBuffs) then
			local expiredDR = {}
			for uid, entry in pairs(S.damageReductionBuffs) do
				if (not isUnitAlive(uid)) or frame >= entry.expireFrame then
					expiredDR[#expiredDR + 1] = uid
				end
			end
			for i = 1, #expiredDR do
				S.damageReductionBuffs[expiredDR[i]] = nil
			end
		end
	end

	local function tickRecalls(frame)
		if not next(S.activeRecalls) then
			return
		end
		local teams = {}
		for tid in pairs(S.activeRecalls) do
			teams[#teams + 1] = tid
		end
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
							spawnFx("energyshards", x, (y or 0) + 12, z)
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
			if comID then
				-- Keep BAR's native veterancy XP at 0 and enforce exact composed maxHealth from
				-- GG.UnitAttributes so CUnit::AddExperience never drops class/item HP mid-fight.
				if Spring.GetUnitExperience and Spring.SetUnitExperience then
					local xp = tonumber(Spring.GetUnitExperience(comID) or 0) or 0
					if xp > 0.0001 then
						Spring.SetUnitExperience(comID, 0)
					end
				end
				if GG and GG.UnitAttributes and GG.UnitAttributes.GetUnitAttributeValue
					and Spring.GetUnitHealth and Spring.SetUnitMaxHealth and Spring.SetUnitHealth
				then
					local expectedMax = tonumber(GG.UnitAttributes.GetUnitAttributeValue(comID, "maxHealth"))
					local hp, curMax = Spring.GetUnitHealth(comID)
					if expectedMax and expectedMax > 100 and curMax and curMax > 0 and math.abs(curMax - expectedMax) > 2 then
						local frac = math.max(0.01, math.min(1.0, (hp or curMax) / curMax))
						Spring.SetUnitMaxHealth(comID, expectedMax)
						Spring.SetUnitHealth(comID, math.max(1, expectedMax * frac))
					end
				end
			end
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

			local rEnd = 0
			local comID = findLivingCommanderForTeam(tid)
			if comID and Spring.GetUnitDefID and Spring.GetUnitWeaponState then
				local udid = Spring.GetUnitDefID(comID)
				local dgunSlot = udid and S.commanderDgunSlot[udid]
				if dgunSlot then
					local okRf, rf = pcall(Spring.GetUnitWeaponState, comID, dgunSlot, "reloadFrame")
					if okRf and type(rf) == "number" and rf > frame then
						rEnd = math.floor(rf)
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
			for i = 1, #regCmds do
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

	function gadget:UnitDestroyed(unitID, unitDefID, unitTeam)
		if not S.active then
			return
		end
		S.damageReductionBuffs[unitID] = nil
		S.tempAttrBuffs[unitID] = nil

		if unitTeam ~= nil then
			if S.commanderByTeam[unitTeam] == unitID then
				S.commanderByTeam[unitTeam] = nil
			end
			local rec = S.activeRecalls[unitTeam]
			if rec and rec.unitID == unitID then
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
			local mitTbl = S.cfg.dgunMitigation or FALLBACK_CONFIG.dgunMitigation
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
		local drEntry = S.damageReductionBuffs[unitID]
		if drEntry then
			local curFrame = (Spring.GetGameFrame and Spring.GetGameFrame()) or 0
			if curFrame < drEntry.expireFrame then
				local dr = math.max(0, math.min(0.85, tonumber(drEntry.frac) or 0))
				outDamage = outDamage * (1.0 - dr)
			else
				S.damageReductionBuffs[unitID] = nil
			end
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

		if frame > 0 and (frame % 5 == 0) then
			tickRecalls(frame)
			tickBuffExpirations(frame)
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
	function gadget:Initialize()
		if not isMobaModeEnabled() then
			gadgetHandler:RemoveGadget(self)
			return
		end
	end
end
