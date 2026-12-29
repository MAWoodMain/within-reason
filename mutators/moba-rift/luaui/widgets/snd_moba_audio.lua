function widget:GetInfo()
	return {
		name = "MOBA Audio Manager",
		desc = "Plays queued neural MOBA announcer voice lines and reactive Hextech/MOBA personal SFX.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = -15,
		enabled = true,
	}
end

--------------------------------------------------------------------------------
-- Localized Spring & Lua APIs
--------------------------------------------------------------------------------
local spGetGameFrame = Spring.GetGameFrame
local spGetGameRulesParam = Spring.GetGameRulesParam
local spGetTeamRulesParam = Spring.GetTeamRulesParam
local spGetMyTeamID = Spring.GetMyTeamID
local spGetLocalTeamID = Spring.GetLocalTeamID
local spGetMyAllyTeamID = Spring.GetMyAllyTeamID
local spGetLocalAllyTeamID = Spring.GetLocalAllyTeamID
local spGetSpectatingState = Spring.GetSpectatingState
local spGetModOptions = Spring.GetModOptions
local spGetTeamList = Spring.GetTeamList
local spGetAllyTeamList = Spring.GetAllyTeamList
local spGetTeamInfo = Spring.GetTeamInfo
local spGetTeamLuaAI = Spring.GetTeamLuaAI
local spGetAIInfo = Spring.GetAIInfo
local spGetGaiaTeamID = Spring.GetGaiaTeamID
local spGetTimer = Spring.GetTimer
local spDiffTimers = Spring.DiffTimers
local spPlaySoundFile = Spring.PlaySoundFile
local spStopSoundStream = Spring.StopSoundStream
local spGetConfigInt = Spring.GetConfigInt
local spSetConfigInt = Spring.SetConfigInt
local spEcho = Spring.Echo

local mathMax = math.max
local mathFloor = math.floor
local stringLower = string.lower
local stringFind = string.find
local stringGmatch = string.gmatch
local stringSub = string.sub
local tableRemove = table.remove
local tableSort = table.sort

--------------------------------------------------------------------------------
-- Constants & Sound Registry
--------------------------------------------------------------------------------
local SIM_FPS = 30
local SOUND_DIR = "sounds/moba/"
local VO_VOLUME = 0.92
local VO_GAP_SEC = 0.25
local VO_DEDUP_SEC = 3.0
local MAX_VOICE_QUEUE = 4
local POLL_INTERVAL = 0.06
local MULTIKILL_WINDOW = 10.0
local HERALD_CUTOFF_FRAME = 1175 * SIM_FPS
local WARD_UNIT_NAME = "zzz_moba_ward"

local PRIO_RANK = {
	low = 1,
	normal = 2,
	high = 3,
	immediate = 4,
}

local VO_FILES = {
	vo_welcome = SOUND_DIR .. "vo_welcome.ogg",
	vo_minions_spawning = SOUND_DIR .. "vo_minions_spawning.ogg",
	vo_first_blood = SOUND_DIR .. "vo_first_blood.ogg",
	vo_enemy_slain = SOUND_DIR .. "vo_enemy_slain.ogg",
	vo_ally_slain = SOUND_DIR .. "vo_ally_slain.ogg",
	vo_you_slain = SOUND_DIR .. "vo_you_slain.ogg",
	vo_double_kill = SOUND_DIR .. "vo_double_kill.ogg",
	vo_triple_kill = SOUND_DIR .. "vo_triple_kill.ogg",
	vo_killing_spree = SOUND_DIR .. "vo_killing_spree.ogg",
	vo_turret_destroyed = SOUND_DIR .. "vo_turret_destroyed.ogg",
	vo_inhib_destroyed = SOUND_DIR .. "vo_inhib_destroyed.ogg",
	vo_inhib_respawned = SOUND_DIR .. "vo_inhib_respawned.ogg",
	vo_drake_slain = SOUND_DIR .. "vo_drake_slain.ogg",
	vo_dragon_soul = SOUND_DIR .. "vo_dragon_soul.ogg",
	vo_herald_slain = SOUND_DIR .. "vo_herald_slain.ogg",
	vo_baron_slain = SOUND_DIR .. "vo_baron_slain.ogg",
	vo_victory = SOUND_DIR .. "vo_victory.ogg",
	vo_defeat = SOUND_DIR .. "vo_defeat.ogg",
}

local VO_DURATIONS = {
	vo_welcome = 2.2,
	vo_minions_spawning = 2.0,
	vo_first_blood = 1.6,
	vo_enemy_slain = 1.8,
	vo_ally_slain = 1.8,
	vo_you_slain = 1.8,
	vo_double_kill = 1.5,
	vo_triple_kill = 1.5,
	vo_killing_spree = 1.6,
	vo_turret_destroyed = 2.1,
	vo_inhib_destroyed = 2.2,
	vo_inhib_respawned = 2.3,
	vo_drake_slain = 2.1,
	vo_dragon_soul = 2.3,
	vo_herald_slain = 2.0,
	vo_baron_slain = 2.2,
	vo_victory = 1.8,
	vo_defeat = 1.8,
}

local SFX_FILES = {
	sfx_level_up = SOUND_DIR .. "sfx_level_up.ogg",
	sfx_ult_unlock = SOUND_DIR .. "sfx_ult_unlock.ogg",
	sfx_class_pick = SOUND_DIR .. "sfx_class_pick.ogg",
	sfx_shop_buy = SOUND_DIR .. "sfx_shop_buy.ogg",
	sfx_shop_sell = SOUND_DIR .. "sfx_shop_sell.ogg",
	sfx_ability_q = SOUND_DIR .. "sfx_ability_q.ogg",
	sfx_ability_w = SOUND_DIR .. "sfx_ability_w.ogg",
	sfx_ability_slam = SOUND_DIR .. "sfx_ability_slam.ogg",
	sfx_ability_heal = SOUND_DIR .. "sfx_ability_heal.ogg",
	sfx_ability_blink = SOUND_DIR .. "sfx_ability_blink.ogg",
	sfx_recall_start = SOUND_DIR .. "sfx_recall_start.ogg",
	sfx_recall_complete = SOUND_DIR .. "sfx_recall_complete.ogg",
	sfx_recall_cancel = SOUND_DIR .. "sfx_recall_cancel.ogg",
	sfx_ward_place = SOUND_DIR .. "sfx_ward_place.ogg",
	sfx_dgun_fire = SOUND_DIR .. "sfx_dgun_fire.ogg",
	sfx_ui_error = SOUND_DIR .. "sfx_ui_error.ogg",
}

local INHIB_KEYS = {
	"moba_inhib_0_top",
	"moba_inhib_0_mid",
	"moba_inhib_0_bot",
	"moba_inhib_1_top",
	"moba_inhib_1_mid",
	"moba_inhib_1_bot",
}

local ERROR_SUBSTRINGS = {
	"need",
	"cooldown",
	"unlocks",
	"choose",
	"dead",
	"respawning",
}

--------------------------------------------------------------------------------
-- State Container (Single Table to Stay Well Under Lua 5.1 Local Limit)
--------------------------------------------------------------------------------
local S = {
	startTimer = nil,
	muted = false,
	pollAccum = 0,
	wardDefID = nil,
	firstWaveFrame = 45 * SIM_FPS,
	welcomePlayed = false,
	minionsSpawningPlayed = false,
	gameOverAnnounced = false,
	allyTeamToSide = nil,
	exportedApi = nil,
	savedVolumes = nil,

	-- Voice queue state
	voiceQueue = {},
	voiceBusyUntil = 0,
	lastVoiceQueuedTime = {},

	-- Global GameRulesParam snapshot state
	initialized = false,
	firstBloodAnnounced = false,
	blueKills = 0,
	redKills = 0,
	blueTurrets = 0,
	redTurrets = 0,
	blueDrakes = 0,
	redDrakes = 0,
	blueSoul = 0,
	redSoul = 0,
	heraldAlive = 0,
	blueBaronUntil = 0,
	redBaronUntil = 0,
	inhib = {},

	-- Personal TeamRulesParam snapshot state
	trackedTeamID = nil,
	myKills = 0,
	myDeaths = 0,
	myCurrentStreak = 0,
	myMultiKillCount = 0,
	myLastKillTime = -999,
	myLevel = 1,
	myClass = "",
	myItemCount = 0,
	mySweeperEnd = 0,
	myCdQ = 0,
	myCdW = 0,
	myCdR = 0,
	myRecallEnd = 0,
	myFbFrame = 0,
}

--------------------------------------------------------------------------------
-- Utility Helpers
--------------------------------------------------------------------------------
local function isMobaMode()
	local opts = (spGetModOptions and spGetModOptions()) or {}
	return tostring(opts.moba_mode or "") == "1"
end

local function getNow()
	if S.startTimer and spGetTimer and spDiffTimers then
		return spDiffTimers(spGetTimer(), S.startTimer)
	end
	local frame = (spGetGameFrame and spGetGameFrame()) or 0
	return frame / SIM_FPS
end

local function isSpectating()
	if not spGetSpectatingState then
		return false
	end
	local spec = spGetSpectatingState()
	return spec == true
end

local function getLocalTeamID()
	if spGetMyTeamID then
		local tid = spGetMyTeamID()
		if tid ~= nil then
			return tid
		end
	end
	if spGetLocalTeamID then
		return spGetLocalTeamID()
	end
	return nil
end

local function getLocalAllyTeamID()
	if spGetMyAllyTeamID then
		local aid = spGetMyAllyTeamID()
		if aid ~= nil then
			return aid
		end
	end
	if spGetLocalAllyTeamID then
		return spGetLocalAllyTeamID()
	end
	return nil
end

local function numGameParam(key, defaultVal)
	if not spGetGameRulesParam then
		return defaultVal or 0
	end
	local v = spGetGameRulesParam(key)
	if v == nil then
		return defaultVal or 0
	end
	return tonumber(v) or (defaultVal or 0)
end

local function numTeamParam(teamID, key, defaultVal)
	if teamID == nil or teamID < 0 or not spGetTeamRulesParam then
		return defaultVal or 0
	end
	local v = spGetTeamRulesParam(teamID, key)
	if v == nil then
		return defaultVal or 0
	end
	return tonumber(v) or (defaultVal or 0)
end

local function strTeamParam(teamID, key)
	if teamID == nil or teamID < 0 or not spGetTeamRulesParam then
		return ""
	end
	local v = spGetTeamRulesParam(teamID, key)
	if v == nil then
		return ""
	end
	return tostring(v)
end

local function countCommaItems(itemsStr)
	if type(itemsStr) ~= "string" or itemsStr == "" then
		return 0
	end
	local count = 0
	for token in stringGmatch(itemsStr, "[^,]+") do
		if token ~= "" then
			count = count + 1
		end
	end
	return count
end

local function isErrorFeedback(text)
	if type(text) ~= "string" or text == "" then
		return false
	end
	local low = stringLower(text)
	for i = 1, #ERROR_SUBSTRINGS do
		if stringFind(low, ERROR_SUBSTRINGS[i], 1, true) ~= nil then
			return true
		end
	end
	return false
end

local function getWardDefID()
	if S.wardDefID ~= nil then
		return S.wardDefID
	end
	if UnitDefNames and UnitDefNames[WARD_UNIT_NAME] then
		S.wardDefID = UnitDefNames[WARD_UNIT_NAME].id
	end
	return S.wardDefID
end

--------------------------------------------------------------------------------
-- Side Resolution (Matches zzz_moba_core.lua: 0 = Blue, 1 = Red)
--------------------------------------------------------------------------------
local function getAllyTeamForTeam(teamID)
	if teamID == nil or not spGetTeamInfo then
		return nil
	end
	local _, _, _, _, _, allyTeamID = spGetTeamInfo(teamID)
	return allyTeamID
end

local function collectTeamNameLower(teamID)
	local parts = {}
	if spGetTeamLuaAI then
		local luaAI = spGetTeamLuaAI(teamID)
		if type(luaAI) == "string" and luaAI ~= "" then
			parts[#parts + 1] = stringLower(luaAI)
		end
	end
	if spGetAIInfo then
		local a1, a2, a3, a4, a5 = spGetAIInfo(teamID)
		local fields = { a1, a2, a3, a4, a5 }
		for i = 1, #fields do
			if type(fields[i]) == "string" and fields[i] ~= "" then
				parts[#parts + 1] = stringLower(fields[i])
			end
		end
	end
	return table.concat(parts, " ")
end

local function resolveAllySideMap()
	if S.allyTeamToSide ~= nil then
		return S.allyTeamToSide
	end

	local gaiaTeamID = (spGetGaiaTeamID and spGetGaiaTeamID()) or -1
	local modOpts = (spGetModOptions and spGetModOptions()) or {}
	local allTeams = (spGetTeamList and spGetTeamList()) or {}

	local blueLane = tonumber(modOpts.moba_blue_lane_team)
	local redLane = tonumber(modOpts.moba_red_lane_team)
	if blueLane == gaiaTeamID then
		blueLane = nil
	end
	if redLane == gaiaTeamID then
		redLane = nil
	end

	if blueLane == nil or redLane == nil then
		for i = 1, #allTeams do
			local tid = allTeams[i]
			if tid ~= gaiaTeamID then
				local blob = collectTeamNameLower(tid)
				if blueLane == nil and stringFind(blob, "blue_lane", 1, true) ~= nil then
					blueLane = tid
				elseif redLane == nil and stringFind(blob, "red_lane", 1, true) ~= nil then
					redLane = tid
				end
			end
		end
	end

	local blueAlly = (blueLane ~= nil) and getAllyTeamForTeam(blueLane) or nil
	local redAlly = (redLane ~= nil) and getAllyTeamForTeam(redLane) or nil

	local nonGaiaAllys = {}
	local allyList = (spGetAllyTeamList and spGetAllyTeamList()) or {}
	for i = 1, #allyList do
		local aid = allyList[i]
		local teams = (spGetTeamList and spGetTeamList(aid)) or {}
		local hasNonGaia = false
		for j = 1, #teams do
			if teams[j] ~= gaiaTeamID then
				hasNonGaia = true
				break
			end
		end
		if hasNonGaia then
			nonGaiaAllys[#nonGaiaAllys + 1] = aid
		end
	end
	tableSort(nonGaiaAllys)

	if blueAlly == nil and nonGaiaAllys[1] ~= nil then
		if nonGaiaAllys[1] ~= redAlly then
			blueAlly = nonGaiaAllys[1]
		elseif nonGaiaAllys[2] ~= nil then
			blueAlly = nonGaiaAllys[2]
		end
	end
	if redAlly == nil then
		for i = 1, #nonGaiaAllys do
			if nonGaiaAllys[i] ~= blueAlly then
				redAlly = nonGaiaAllys[i]
				break
			end
		end
	end

	local map = {}
	if blueAlly ~= nil then
		map[blueAlly] = 0
	end
	if redAlly ~= nil then
		map[redAlly] = 1
	end
	S.allyTeamToSide = map
	return map
end

local function getMySide()
	if isSpectating() then
		return nil
	end
	local myAlly = getLocalAllyTeamID()
	if myAlly == nil then
		return nil
	end
	local map = resolveAllySideMap()
	return map[myAlly]
end

--------------------------------------------------------------------------------
-- Safe Playback & Queued Announcer Channel
--------------------------------------------------------------------------------
local function playSoundSafe(path, volume)
	if S.muted then
		return false
	end
	if type(path) ~= "string" or path == "" then
		return false
	end
	if not spPlaySoundFile then
		return false
	end
	if not (VFS and VFS.FileExists and VFS.FileExists(path)) then
		return false
	end
	local vol = tonumber(volume) or 0.85
	local ok = pcall(spPlaySoundFile, path, vol, "ui")
	return ok == true
end

local function resolveSfxPath(idOrPath)
	if type(idOrPath) ~= "string" or idOrPath == "" then
		return nil
	end
	if SFX_FILES[idOrPath] then
		return SFX_FILES[idOrPath]
	end
	if VO_FILES[idOrPath] then
		return VO_FILES[idOrPath]
	end
	if stringFind(idOrPath, "/", 1, true) ~= nil then
		return idOrPath
	end
	return SOUND_DIR .. idOrPath .. ".ogg"
end

local function resolveVoEntry(idOrPath)
	if type(idOrPath) ~= "string" or idOrPath == "" then
		return nil, nil, 2.0
	end
	if VO_FILES[idOrPath] then
		return idOrPath, VO_FILES[idOrPath], VO_DURATIONS[idOrPath] or 2.0
	end
	if stringFind(idOrPath, "/", 1, true) ~= nil then
		local base = idOrPath
		local slash = stringFind(base, "[^/]+$")
		if slash then
			base = stringSub(base, slash)
		end
		if stringSub(base, -4) == ".ogg" then
			base = stringSub(base, 1, -5)
		end
		return base, idOrPath, VO_DURATIONS[base] or 2.0
	end
	return idOrPath, SOUND_DIR .. idOrPath .. ".ogg", VO_DURATIONS[idOrPath] or 2.0
end

local function playSfx(idOrPath, volume)
	local path = resolveSfxPath(idOrPath)
	if not path then
		return false
	end
	return playSoundSafe(path, volume or 0.82)
end

local function queueVoice(idOrPath, priority)
	if S.muted then
		return false
	end

	local id, path, duration = resolveVoEntry(idOrPath)
	if not id or not path then
		return false
	end

	local prioKey = "normal"
	local prioRank = PRIO_RANK.normal
	if type(priority) == "string" then
		local lowPrio = stringLower(priority)
		if PRIO_RANK[lowPrio] then
			prioKey = lowPrio
			prioRank = PRIO_RANK[lowPrio]
		end
	elseif type(priority) == "number" then
		prioRank = priority
		if priority >= PRIO_RANK.immediate then
			prioKey = "immediate"
		end
	end

	local now = getNow()

	-- Immediate announcements (Victory / Defeat) cut the queue and play right away
	if prioKey == "immediate" then
		S.voiceQueue = {}
		S.lastVoiceQueuedTime[id] = now
		if playSoundSafe(path, VO_VOLUME) then
			S.voiceBusyUntil = now + duration + VO_GAP_SEC
			return true
		end
		S.voiceBusyUntil = now
		return false
	end

	-- Deduplicate identical clip within VO_DEDUP_SEC (3.0s)
	local lastQueued = S.lastVoiceQueuedTime[id]
	if lastQueued and (now - lastQueued) < VO_DEDUP_SEC then
		return false
	end

	-- Avoid queuing duplicate clip already waiting in queue
	for i = 1, #S.voiceQueue do
		if S.voiceQueue[i].id == id then
			return false
		end
	end

	-- Enforce MAX_VOICE_QUEUE by dropping the oldest lowest-priority entry if flooded
	if #S.voiceQueue >= MAX_VOICE_QUEUE then
		local dropIdx = nil
		local lowestPrio = prioRank
		for i = 1, #S.voiceQueue do
			local qPrio = S.voiceQueue[i].prio or PRIO_RANK.normal
			if qPrio < lowestPrio then
				lowestPrio = qPrio
				dropIdx = i
			elseif dropIdx == nil and qPrio <= prioRank then
				lowestPrio = qPrio
				dropIdx = i
			end
		end
		if dropIdx == nil then
			-- Queue is full of strictly higher-priority lines; drop this low-priority line
			return false
		end
		tableRemove(S.voiceQueue, dropIdx)
	end

	S.lastVoiceQueuedTime[id] = now
	S.voiceQueue[#S.voiceQueue + 1] = {
		id = id,
		path = path,
		prio = prioRank,
		duration = duration,
	}
	return true
end

local function pumpVoiceQueue(now)
	if S.muted then
		return
	end
	if #S.voiceQueue == 0 or now < S.voiceBusyUntil then
		return
	end
	while #S.voiceQueue > 0 do
		local entry = tableRemove(S.voiceQueue, 1)
		if entry and playSoundSafe(entry.path, VO_VOLUME) then
			S.voiceBusyUntil = now + (entry.duration or 2.0) + VO_GAP_SEC
			break
		end
	end
end

local function setMuted(flag)
	if flag == nil then
		S.muted = not S.muted
	else
		S.muted = (flag == true)
	end
	if S.muted then
		S.voiceQueue = {}
		S.voiceBusyUntil = 0
	end
	return S.muted
end

local function isMuted()
	return S.muted
end

--------------------------------------------------------------------------------
-- Personal TeamRulesParam Snapshot & Polling
--------------------------------------------------------------------------------
local function snapshotPersonalState(teamID)
	S.trackedTeamID = teamID
	S.myKills = numTeamParam(teamID, "moba_kills", 0)
	S.myDeaths = numTeamParam(teamID, "moba_deaths", 0)
	S.myCurrentStreak = 0
	S.myMultiKillCount = 0
	S.myLastKillTime = -999
	S.myLevel = numTeamParam(teamID, "moba_com_level", 1)
	S.myClass = strTeamParam(teamID, "moba_class")
	S.myItemCount = countCommaItems(strTeamParam(teamID, "moba_items"))
	S.mySweeperEnd = numTeamParam(teamID, "moba_sweeper_end_frame", 0)
	S.myCdQ = numTeamParam(teamID, "moba_cd_q_frame", 0)
	S.myCdW = numTeamParam(teamID, "moba_cd_w_frame", 0)
	S.myCdR = numTeamParam(teamID, "moba_cd_r_frame", 0)
	S.myRecallEnd = numTeamParam(teamID, "moba_recall_end_frame", 0)
	S.myFbFrame = numTeamParam(teamID, "moba_cast_feedback_frame", 0)
end

local function pollPersonalSfx(teamID, curFrame)
	if S.trackedTeamID ~= teamID then
		snapshotPersonalState(teamID)
		return 0, 0
	end

	-- 1. Commander Level Up & Level 4 D-Gun Ultimate Unlock
	local curLevel = numTeamParam(teamID, "moba_com_level", 1)
	if curLevel > S.myLevel then
		if curLevel == 4 or (S.myLevel < 4 and curLevel >= 4) then
			playSfx("sfx_ult_unlock", 0.90)
		else
			playSfx("sfx_level_up", 0.82)
		end
	end
	S.myLevel = curLevel

	-- 2. Champion Class Picked
	local curClass = strTeamParam(teamID, "moba_class")
	if S.myClass == "" and curClass ~= "" then
		playSfx("sfx_class_pick", 0.85)
	end
	S.myClass = curClass

	-- 3. Fountain Item Shop Buy / Sell & Oracle Sweeper
	local curItemCount = countCommaItems(strTeamParam(teamID, "moba_items"))
	local curSweeperEnd = numTeamParam(teamID, "moba_sweeper_end_frame", 0)
	if curItemCount > S.myItemCount then
		playSfx("sfx_shop_buy", 0.80)
	elseif curItemCount < S.myItemCount then
		playSfx("sfx_shop_sell", 0.72)
	elseif curSweeperEnd > curFrame and curSweeperEnd > (S.mySweeperEnd + SIM_FPS) then
		playSfx("sfx_shop_buy", 0.80)
	end
	S.myItemCount = curItemCount
	S.mySweeperEnd = curSweeperEnd

	-- 4. Q Ability Cast (class-specific SFX)
	local curCdQ = numTeamParam(teamID, "moba_cd_q_frame", 0)
	if curCdQ > curFrame and curCdQ > S.myCdQ then
		if curClass == "juggernaut" or curClass == "mage" or curClass == "reaper" then
			playSfx("sfx_ability_slam", 0.85)
		elseif curClass == "support" then
			playSfx("sfx_ability_heal", 0.85)
		else
			playSfx("sfx_ability_q", 0.82)
		end
	end
	S.myCdQ = curCdQ

	-- 5. W Ability Cast (class-specific SFX)
	local curCdW = numTeamParam(teamID, "moba_cd_w_frame", 0)
	if curCdW > curFrame and curCdW > S.myCdW then
		if curClass == "mage" or curClass == "tempest" then
			playSfx("sfx_ability_blink", 0.85)
		elseif curClass == "marshal" then
			playSfx("sfx_ability_slam", 0.85)
		else
			playSfx("sfx_ability_w", 0.82)
		end
	end
	S.myCdW = curCdW

	-- 6. D-Gun Ultimate Fired (reloadFrame jumps > 60 frames)
	local curCdR = numTeamParam(teamID, "moba_cd_r_frame", 0)
	if curCdR > curFrame and (curCdR - S.myCdR) > 60 then
		playSfx("sfx_dgun_fire", 0.90)
	end
	S.myCdR = curCdR

	-- 7. Cast Feedback (read before Recall transition so "Arrived at Fountain!" is visible)
	local curFbFrame = numTeamParam(teamID, "moba_cast_feedback_frame", 0)
	local curFbText = strTeamParam(teamID, "moba_cast_feedback")

	-- 8. Recall Start / Complete / Cancel
	local curRecallEnd = numTeamParam(teamID, "moba_recall_end_frame", 0)
	if S.myRecallEnd == 0 and curRecallEnd > curFrame then
		playSfx("sfx_recall_start", 0.78)
	elseif S.myRecallEnd > 0 and curRecallEnd == 0 then
		if curFrame >= (S.myRecallEnd - 10) or curFbText == "Arrived at Fountain!" then
			playSfx("sfx_recall_complete", 0.85)
		else
			playSfx("sfx_recall_cancel", 0.70)
		end
	elseif curRecallEnd > curFrame and curRecallEnd > (S.myRecallEnd + 15) then
		playSfx("sfx_recall_start", 0.78)
	end
	S.myRecallEnd = curRecallEnd

	-- 9. Cast Error Feedback SFX
	if curFbFrame > S.myFbFrame then
		if isErrorFeedback(curFbText) then
			playSfx("sfx_ui_error", 0.65)
		end
	end
	S.myFbFrame = curFbFrame

	-- Return personal kill/death deltas for announcer kill/streak logic
	local curMyKills = numTeamParam(teamID, "moba_kills", 0)
	local curMyDeaths = numTeamParam(teamID, "moba_deaths", 0)
	local myKillDelta = mathMax(0, curMyKills - S.myKills)
	local myDeathDelta = mathMax(0, curMyDeaths - S.myDeaths)
	S.myKills = curMyKills
	S.myDeaths = curMyDeaths

	return myKillDelta, myDeathDelta
end

--------------------------------------------------------------------------------
-- Global Announcer RulesParam Polling
--------------------------------------------------------------------------------
local function announceVictoryOrDefeat(winnerSide)
	if S.gameOverAnnounced then
		return
	end
	S.gameOverAnnounced = true

	if isSpectating() then
		queueVoice("vo_victory", "immediate")
		return
	end

	local mySide = getMySide()
	if mySide == nil or winnerSide == mySide then
		queueVoice("vo_victory", "immediate")
	else
		queueVoice("vo_defeat", "immediate")
	end
end

local function pollRulesParams(curFrame, now)
	if numGameParam("moba_active", 0) ~= 1 then
		return
	end

	local isSpec = isSpectating()
	local myTeamID = nil
	if not isSpec then
		local tid = getLocalTeamID()
		if tid ~= nil and tid >= 0 then
			myTeamID = tid
		end
	end

	local blueKills = numGameParam("moba_blue_kills", 0)
	local redKills = numGameParam("moba_red_kills", 0)
	local blueTurrets = numGameParam("moba_blue_turrets", 0)
	local redTurrets = numGameParam("moba_red_turrets", 0)
	local blueDrakes = numGameParam("moba_blue_drakes", 0)
	local redDrakes = numGameParam("moba_red_drakes", 0)
	local blueSoul = numGameParam("moba_blue_soul", 0)
	local redSoul = numGameParam("moba_red_soul", 0)
	local heraldAlive = numGameParam("moba_herald_alive", 0)
	local blueBaronUntil = numGameParam("moba_blue_baron_until", 0)
	local redBaronUntil = numGameParam("moba_red_baron_until", 0)

	if not S.initialized then
		S.initialized = true
		S.blueKills = blueKills
		S.redKills = redKills
		S.firstBloodAnnounced = (blueKills + redKills) > 0
		S.blueTurrets = blueTurrets
		S.redTurrets = redTurrets
		S.blueDrakes = blueDrakes
		S.redDrakes = redDrakes
		S.blueSoul = blueSoul
		S.redSoul = redSoul
		S.heraldAlive = heraldAlive
		S.blueBaronUntil = blueBaronUntil
		S.redBaronUntil = redBaronUntil
		for i = 1, #INHIB_KEYS do
			local key = INHIB_KEYS[i]
			S.inhib[key] = numGameParam(key, 0)
		end
		if myTeamID ~= nil then
			snapshotPersonalState(myTeamID)
		end
		return
	end

	-- Personal SFX & local kill/death deltas
	local myKillDelta = 0
	local myDeathDelta = 0
	if myTeamID ~= nil then
		myKillDelta, myDeathDelta = pollPersonalSfx(myTeamID, curFrame)
	else
		S.trackedTeamID = nil
	end

	-- Optional GameRulesParam winner fallback (0 = Blue, 1 = Red)
	if not S.gameOverAnnounced and spGetGameRulesParam then
		local rawWinner = spGetGameRulesParam("moba_winner")
		if rawWinner ~= nil then
			local w = tonumber(rawWinner)
			if w == 0 or w == 1 then
				announceVictoryOrDefeat(w)
				return
			end
		end
	end

	-- 1. Champion Kills / First Blood / Multikills / Killing Spree / Slain
	local dBlueKills = mathMax(0, blueKills - S.blueKills)
	local dRedKills = mathMax(0, redKills - S.redKills)
	local totalNewKills = dBlueKills + dRedKills

	if myKillDelta > 0 then
		if (now - S.myLastKillTime) <= MULTIKILL_WINDOW then
			S.myMultiKillCount = S.myMultiKillCount + myKillDelta
		else
			S.myMultiKillCount = myKillDelta
		end
		S.myLastKillTime = now
		S.myCurrentStreak = S.myCurrentStreak + myKillDelta
	end
	if myDeathDelta > 0 then
		S.myCurrentStreak = 0
		S.myMultiKillCount = 0
	end

	if totalNewKills > 0 or myDeathDelta > 0 then
		if not S.firstBloodAnnounced and totalNewKills > 0 then
			S.firstBloodAnnounced = true
			queueVoice("vo_first_blood", "high")
			if myKillDelta > 0 and S.myMultiKillCount >= 3 then
				queueVoice("vo_triple_kill", "high")
			elseif myKillDelta > 0 and S.myMultiKillCount == 2 then
				queueVoice("vo_double_kill", "high")
			end
		elseif myDeathDelta > 0 then
			queueVoice("vo_you_slain", "high")
		elseif myKillDelta > 0 then
			if S.myMultiKillCount >= 3 then
				queueVoice("vo_triple_kill", "high")
			elseif S.myMultiKillCount == 2 then
				queueVoice("vo_double_kill", "high")
			elseif S.myCurrentStreak == 3 or S.myCurrentStreak == 5 or S.myCurrentStreak == 7 then
				queueVoice("vo_killing_spree", "high")
			else
				queueVoice("vo_enemy_slain", "normal")
			end
		elseif totalNewKills > 0 then
			local mySide = getMySide()
			if not isSpec and mySide ~= nil then
				local ourNewKills = (mySide == 0) and dBlueKills or dRedKills
				local enemyNewKills = (mySide == 0) and dRedKills or dBlueKills
				if enemyNewKills > 0 then
					queueVoice("vo_ally_slain", "normal")
				elseif ourNewKills > 0 then
					queueVoice("vo_enemy_slain", "normal")
				end
			else
				queueVoice("vo_enemy_slain", "normal")
			end
		end
	end

	-- 2. Turrets Destroyed
	if blueTurrets > S.blueTurrets or redTurrets > S.redTurrets then
		queueVoice("vo_turret_destroyed", "normal")
	end

	-- 3. Inhibitors Destroyed / Respawned
	for i = 1, #INHIB_KEYS do
		local key = INHIB_KEYS[i]
		local val = numGameParam(key, 0)
		local old = S.inhib[key] or 0
		if old == 0 and val > curFrame then
			queueVoice("vo_inhib_destroyed", "high")
		elseif old > 0 and val == 0 then
			queueVoice("vo_inhib_respawned", "normal")
		end
		S.inhib[key] = val
	end

	-- 4. Drakes & Dragon Soul
	if blueSoul == 1 and S.blueSoul == 0 then
		queueVoice("vo_dragon_soul", "high")
	elseif blueDrakes > S.blueDrakes then
		queueVoice("vo_drake_slain", "normal")
	end

	if redSoul == 1 and S.redSoul == 0 then
		queueVoice("vo_dragon_soul", "high")
	elseif redDrakes > S.redDrakes then
		queueVoice("vo_drake_slain", "normal")
	end

	-- 5. Rift Herald Slain (ignore pre-Baron despawn at 19:35+)
	if S.heraldAlive == 1 and heraldAlive == 0 and curFrame < HERALD_CUTOFF_FRAME then
		queueVoice("vo_herald_slain", "high")
	end

	-- 6. Baron Nashor Slain
	if blueBaronUntil > curFrame and blueBaronUntil > (S.blueBaronUntil + SIM_FPS) then
		queueVoice("vo_baron_slain", "high")
	end
	if redBaronUntil > curFrame and redBaronUntil > (S.redBaronUntil + SIM_FPS) then
		queueVoice("vo_baron_slain", "high")
	end

	S.blueKills = blueKills
	S.redKills = redKills
	S.blueTurrets = blueTurrets
	S.redTurrets = redTurrets
	S.blueDrakes = blueDrakes
	S.redDrakes = redDrakes
	S.blueSoul = blueSoul
	S.redSoul = redSoul
	S.heraldAlive = heraldAlive
	S.blueBaronUntil = blueBaronUntil
	S.redBaronUntil = redBaronUntil
end

--------------------------------------------------------------------------------
-- Session-Only BAR Stock Audio Channel Suppression (In-Memory Overlay Only)
--------------------------------------------------------------------------------
local function suppressBarAudioChannels()
	if spStopSoundStream then
		pcall(spStopSoundStream)
	end
	if not (spGetConfigInt and spSetConfigInt) then
		return
	end
	if not S.savedVolumes then
		S.savedVolumes = {
			snd_volmusic = spGetConfigInt("snd_volmusic", 100) or 100,
			snd_volunitreply = spGetConfigInt("snd_volunitreply", 100) or 100,
			snd_volbattle = spGetConfigInt("snd_volbattle", 100) or 100,
			snd_volgeneral = spGetConfigInt("snd_volgeneral", 100) or 100,
		}
	end
	local origBattle = S.savedVolumes.snd_volbattle or 100
	local origGeneral = S.savedVolumes.snd_volgeneral or 100
	-- Third arg `true` writes to RecoilEngine's in-memory config overlay only
	-- (never modifies the player's saved springsettings.cfg on disk).
	pcall(spSetConfigInt, "snd_volmusic", 0, true)
	pcall(spSetConfigInt, "snd_volunitreply", 0, true)
	pcall(spSetConfigInt, "snd_volbattle", mathMax(0, mathFloor(origBattle * 0.12)), true)
	pcall(spSetConfigInt, "snd_volgeneral", mathMax(0, mathFloor(origGeneral * 0.10)), true)
end

local function restoreBarAudioChannels()
	if not (S.savedVolumes and spSetConfigInt) then
		return
	end
	for k, v in pairs(S.savedVolumes) do
		pcall(spSetConfigInt, k, v, true)
	end
	S.savedVolumes = nil
end

--------------------------------------------------------------------------------
-- Widget Callins
--------------------------------------------------------------------------------
function widget:Initialize()
	if not isMobaMode() then
		widgetHandler:RemoveWidget(self)
		return
	end

	S.startTimer = spGetTimer and spGetTimer() or nil
	S.wardDefID = getWardDefID()
	suppressBarAudioChannels()

	local modOpts = (spGetModOptions and spGetModOptions()) or {}
	local firstWaveSec = tonumber(modOpts.moba_first_wave) or 45
	if firstWaveSec < 1 then
		firstWaveSec = 45
	end
	S.firstWaveFrame = mathFloor(firstWaveSec * SIM_FPS)

	local curFrame = (spGetGameFrame and spGetGameFrame()) or 0
	if curFrame > 180 then
		S.welcomePlayed = true
	end
	if curFrame > (S.firstWaveFrame + 150) then
		S.minionsSpawningPlayed = true
	end

	resolveAllySideMap()

	local api = {
		playSfx = playSfx,
		queueVoice = queueVoice,
		setMuted = setMuted,
		isMuted = isMuted,
	}
	S.exportedApi = api
	if WG then
		WG.MobaAudio = api
	end
end

function widget:GameStart()
	suppressBarAudioChannels()
end

function widget:Shutdown()
	restoreBarAudioChannels()
	if WG and S.exportedApi and WG.MobaAudio == S.exportedApi then
		WG.MobaAudio = nil
	end
	S.exportedApi = nil
	S.voiceQueue = {}
end

function widget:GameFrame(frame)
	if not S.welcomePlayed and frame >= 30 then
		S.welcomePlayed = true
		queueVoice("vo_welcome", "normal")
	end
	if not S.minionsSpawningPlayed and frame >= S.firstWaveFrame then
		S.minionsSpawningPlayed = true
		queueVoice("vo_minions_spawning", "normal")
	end
end

function widget:Update(dt)
	local now = getNow()
	S.pollAccum = S.pollAccum + (dt or 0)
	if S.pollAccum >= POLL_INTERVAL then
		S.pollAccum = 0
		local curFrame = (spGetGameFrame and spGetGameFrame()) or 0
		pollRulesParams(curFrame, now)
	end
	pumpVoiceQueue(now)
end

function widget:UnitCreated(unitID, unitDefID, unitTeam)
	if isSpectating() then
		return
	end
	local wardDefID = getWardDefID()
	if not wardDefID or unitDefID ~= wardDefID then
		return
	end
	local myTeamID = getLocalTeamID()
	if myTeamID == nil or unitTeam ~= myTeamID then
		return
	end
	local curFrame = (spGetGameFrame and spGetGameFrame()) or 0
	if curFrame > 30 then
		playSfx("sfx_ward_place", 0.80)
	end
end

function widget:GameOver(winningAllyTeams)
	if S.gameOverAnnounced then
		return
	end
	S.gameOverAnnounced = true

	if isSpectating() then
		queueVoice("vo_victory", "immediate")
		return
	end

	local myAlly = getLocalAllyTeamID()
	local won = false
	if myAlly ~= nil and type(winningAllyTeams) == "table" then
		for i = 1, #winningAllyTeams do
			if winningAllyTeams[i] == myAlly then
				won = true
				break
			end
		end
	end

	if won then
		queueVoice("vo_victory", "immediate")
	else
		queueVoice("vo_defeat", "immediate")
	end
end

function widget:TextCommand(msg)
	if type(msg) ~= "string" then
		return false
	end
	local trimmed = stringLower(msg)
	if stringSub(trimmed, 1, 1) == "/" then
		trimmed = stringSub(trimmed, 2)
	end
	if trimmed == "moba_mute" then
		local nowMuted = setMuted(nil)
		if spEcho then
			spEcho(nowMuted and "[MOBA Audio] Announcer & SFX muted." or "[MOBA Audio] Announcer & SFX unmuted.")
		end
		return true
	elseif stringSub(trimmed, 1, 10) == "moba_mute " then
		local arg = stringSub(trimmed, 11)
		local target = nil
		if arg == "1" or arg == "on" or arg == "true" then
			target = true
		elseif arg == "0" or arg == "off" or arg == "false" then
			target = false
		end
		local nowMuted = setMuted(target)
		if spEcho then
			spEcho(nowMuted and "[MOBA Audio] Announcer & SFX muted." or "[MOBA Audio] Announcer & SFX unmuted.")
		end
		return true
	end
	return false
end
