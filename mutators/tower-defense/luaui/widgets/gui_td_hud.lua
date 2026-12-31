function widget:GetInfo()
	return {
		name = "TD Complete HUD",
		desc = "Complete replacement Tower Defense HUD: Top wave/lives/metal/prep bar, Next-Wave warning card, Bottom-Center categorized build dock, Bottom-Right EMP/Juno abilities & selected tower inspector, toasts, and Victory/Defeat summary.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = -10,
		enabled = true,
	}
end

--------------------------------------------------------------------------------
-- Localized Spring & OpenGL APIs
--------------------------------------------------------------------------------
local spGetModOptions = Spring.GetModOptions
local spGetGameFrame = Spring.GetGameFrame
local spGetGameRulesParam = Spring.GetGameRulesParam
local spGetUnitRulesParam = Spring.GetUnitRulesParam
local spGetTeamResources = Spring.GetTeamResources
local spGetMyTeamID = Spring.GetMyTeamID or Spring.GetLocalTeamID
local spGetSpectatingState = Spring.GetSpectatingState
local spGetSelectedUnits = Spring.GetSelectedUnits
local spGetUnitTeam = Spring.GetUnitTeam
local spGetUnitIsDead = Spring.GetUnitIsDead
local spValidUnitID = Spring.ValidUnitID
local spGetViewGeometry = Spring.GetViewGeometry
local spGetMouseState = Spring.GetMouseState
local spSendLuaRulesMsg = Spring.SendLuaRulesMsg
local spSendCommands = Spring.SendCommands
local spGetGameSpeed = Spring.GetGameSpeed
local spGetTimer = Spring.GetTimer
local spDiffTimers = Spring.DiffTimers
local spIsGUIHidden = Spring.IsGUIHidden
local spIsUserWriting = Spring.IsUserWriting
local glColor = gl.Color
local mathFloor = math.floor
local mathMax = math.max
local mathMin = math.min
local mathAbs = math.abs
local stringUpper = string.upper
local stringLower = string.lower
local stringFormat = string.format
local stringMatch = string.match
local stringGsub = string.gsub
local tableSort = table.sort
local tableConcat = table.concat

--------------------------------------------------------------------------------
-- Constants & Palette
--------------------------------------------------------------------------------
local SIM_FPS = 30
local SPEED_STEPS = { 1, 2, 3, 5, 10 }

local decodeJson = VFS.Include("luaui/include/td_json.lua")
local ranks = VFS.Include("luarules/configs/zzz_td_ranks.lua")
local MAX_RANK, RANK_THRESHOLDS = ranks.maxRank, ranks.thresholds

local CATEGORY_ORDER = { "basic", "splash", "heavy", "anti_air", "support" }
local CATEGORY_LABELS = {
	basic = "Basic",
	splash = "Splash",
	heavy = "Heavy",
	anti_air = "Anti-Air",
	support = "Support",
}

--------------------------------------------------------------------------------
-- Widget State & Layout Hit-Rects
--------------------------------------------------------------------------------
local S = {
	tdActive = false,
	versus = nil,
	vsx = 1920,
	vsy = 1080,
	scale = 1.0,
	startTimer = nil,
	elapsed = 0,
	pollAccum = 0,

	-- Cached catalog & waves
	rawCatalogJson = "",
	catalog = {},
	catalogById = {},
	categories = {},
	towersByCategory = {},
	activeCategory = "basic",

	rawNextWaveJson = "",
	nextWave = nil,

	-- Live feedback
	lastLives = nil,
	leakFlashUntil = 0,
	rawLastEvent = "",
	rawLaneEvent = "",
	toastKind = "info",
	toastMsg = "",
	toastUntil = 0,
	modalDismissed = false,
	quitModalOpen = false,
	lastGameState = "PREP",
	localLane = nil,
	sabotageOpen = false,
	sabotageTarget = nil,
	sabotageGroup = nil,
	rawSabotageJson = "",
	sabotageGroups = {},
	lastIncoming = nil,
	resignModalOpen = false,
}

-- Computed rects for hit-testing & overlap protection
local R = {
	panels = {},      -- list of { x1, y1, x2, y2 } for every visible HUD panel
	topBar = nil,
	sendBtn = nil,
	prepBtn = nil,
	speedBtn = nil,
	resetSpeedBtn = nil,
	quitBtn = nil,
	nextWave = nil,
	buildDock = nil,
	tabBtns = {},     -- { x1, y1, x2, y2, category }
	towerBtns = {},   -- { x1, y1, x2, y2, tower, affordable }
	tactical = nil,
	empBtn = nil,
	junoBtn = nil,
	inspector = nil,
	levelUpBtn = nil,
	evolveBtn = nil,
	sellBtn = nil,
	gameOverModal = nil,
	dismissBtn = nil,
	gameOverQuitBtn = nil,
	quitModal = nil,
	quitResumeBtn = nil,
	quitSettingsBtn = nil,
	quitConfirmBtn = nil,
	resignBtn = nil,
	resignConfirmBtn = nil,
	resignCancelBtn = nil,
	standings = nil,
	laneBtns = {},
	sabotageBtn = nil,
	sabotageClose = nil,
	sabotagePanel = nil,
	targetPrev = nil,
	targetNext = nil,
	groupBtns = {},
	purchaseBtn = nil,
	resultsBtn = nil,
}

--------------------------------------------------------------------------------
-- Helpers
--------------------------------------------------------------------------------
local function isTdMode()
	local opts = (spGetModOptions and spGetModOptions()) or {}
	return tostring(opts.td_mode or "") == "1"
end

local function numParam(key, fallback)
	local v = spGetGameRulesParam and spGetGameRulesParam(key)
	if v == nil then
		return fallback
	end
	return tonumber(v) or fallback
end

local function strParam(key, fallback)
	local v = spGetGameRulesParam and spGetGameRulesParam(key)
	if v == nil then
		return fallback or ""
	end
	return tostring(v)
end

local function isVersus()
	if S.versus ~= nil then return S.versus end
	local opts = (spGetModOptions and spGetModOptions()) or {}
	S.versus = tostring(opts.td_variant or strParam("td_variant", "coop")) == "versus"
	return S.versus
end

local function laneParam(lane, key, fallback)
	if not lane then return fallback end
	return numParam("td_lane_" .. tostring(lane) .. "_" .. key, fallback)
end

local function laneName(lane)
	if not lane then return "Spectator" end
	return strParam("td_lane_" .. tostring(lane) .. "_name", "Lane " .. tostring(lane))
end

local function getLocalLane()
	if not isVersus() then return nil end
	local isSpec = spGetSpectatingState and spGetSpectatingState()
	if not isSpec and spGetMyTeamID then
		local team = spGetMyTeamID()
		if S.localLane and laneParam(S.localLane, "team", -1) == team then return S.localLane end
		for lane = 1, numParam("td_lane_count", 0) do
			if laneParam(lane, "team", -1) == team then
				S.localLane = lane
				return lane
			end
		end
	end
	return S.localLane
end

local function canControl()
	if not isVersus() then return true end
	local lane = getLocalLane()
	local state = strParam("td_state", "PREP")
	return lane ~= nil and not (spGetSpectatingState and spGetSpectatingState())
		and laneParam(lane, "eliminated_frame", -1) < 0 and laneParam(lane, "lives", 0) > 0
		and state ~= "VICTORY" and state ~= "DRAW"
end

local function laneCooldown(kind)
	local key = kind .. "_ready_frame"
	if isVersus() then return laneParam(getLocalLane(), key, 0) end
	return numParam("td_" .. key, 0)
end

local function sabotageGroupById(id)
	for i = 1, #S.sabotageGroups do
		if tostring(S.sabotageGroups[i].id) == tostring(id) then return S.sabotageGroups[i] end
	end
end

local function getPlayerTeamID()
	local opts = (spGetModOptions and spGetModOptions()) or {}
	if isVersus() and spGetMyTeamID then
		return spGetMyTeamID()
	end
	local modTeam = tonumber(opts.td_player_team)
	if modTeam ~= nil then
		return modTeam
	end
	local isSpec = spGetSpectatingState and spGetSpectatingState()
	if not isSpec and spGetMyTeamID then
		return spGetMyTeamID()
	end
	return 0
end

local function getCurrentMetal()
	if isVersus() then return mathFloor(laneParam(getLocalLane(), "metal", 0) + 0.0001) end
	local tid = getPlayerTeamID()
	local m = (spGetTeamResources and spGetTeamResources(tid, "metal")) or 0
	return mathFloor(m + 0.0001)
end

local function formatCompactNum(n)
	local num = tonumber(n) or 0
	if num >= 1000000 then
		return stringFormat("%.2fM", num / 1000000)
	elseif num >= 10000 then
		return stringFormat("%.1fk", num / 1000)
	elseif num >= 1000 then
		return stringFormat("%.2fk", num / 1000)
	end
	return tostring(mathFloor(num + 0.5))
end

local function formatCategoryLabel(cat)
	if CATEGORY_LABELS[cat] then
		return CATEGORY_LABELS[cat]
	end
	local clean = stringGsub(tostring(cat or "Custom"), "_", " ")
	return stringGsub(clean, "(%a)([%w']*)", function(a, b)
		return stringUpper(a) .. stringLower(b)
	end)
end

local function inRect(mx, my, rect)
	if not rect then
		return false
	end
	return mx >= rect[1] and mx <= rect[3] and my >= rect[2] and my <= rect[4]
end

local function isPointInsideHud(mx, my)
	if not S.tdActive then
		return false
	end
	if spIsGUIHidden and spIsGUIHidden() then
		return false
	end
	if S.quitModalOpen or S.resignModalOpen or S.sabotageOpen then
		return true
	end
	if R.gameOverModal and not S.modalDismissed then
		return true
	end
	for i = 1, #R.panels do
		if inRect(mx, my, R.panels[i]) then
			return true
		end
	end
	return false
end

local function getLiveGameSpeed()
	if spGetGameSpeed then
		local userSpeed, speedFactor, isPaused = spGetGameSpeed()
		return tonumber(userSpeed) or 1, tonumber(speedFactor) or 1, isPaused == true
	end
	return 1, 1, false
end

local function getBuilderState()
	if WG and WG.TDBuilder and WG.TDBuilder.getState then
		return WG.TDBuilder.getState()
	end
	return { mode = "idle" }
end

local function selectedTowers()
	local ids, refund = {}, 0
	if not canControl() or not spGetSelectedUnits then return ids, refund end
	local team = getPlayerTeamID()
	for _,uid in ipairs(spGetSelectedUnits() or {}) do
		if spValidUnitID(uid) and not spGetUnitIsDead(uid) and spGetUnitTeam(uid) == team
			and spGetUnitRulesParam(uid, "td_tower_id") then
			ids[#ids+1] = uid
			refund = refund + (spGetUnitRulesParam(uid,"td_sell_refund") or 0)
		end
	end
	tableSort(ids)
	return ids, refund
end

local function saleKey(ids, refund)
	return tostring(refund) .. ":" .. tableConcat(ids, ",")
end

local function armed(key)
	return key == S.saleKey and S.elapsed < S.saleUntil
end

function widget:SelectionChanged(selection)
	S.saleKey = nil
	-- Recoil can drop the old ID before UnitDestroyed. Only cancel the
	-- pending handoff when the player moved on while the tower was alive.
	local uid = S.evolving
	if uid and selection and spValidUnitID(uid) and not spGetUnitIsDead(uid)
		and (#selection ~= 1 or selection[1] ~= uid) then
		S.evolving = nil
	end
end

function widget:UnitDestroyed(uid, _, team)
	if S.evolving ~= uid then return end
	S.evolving = nil
	if not canControl() or team ~= getPlayerTeamID() or not Spring.SelectUnitArray then return end
	local selection = spGetSelectedUnits() or {}
	if #selection > 1 or (#selection == 1 and selection[1] ~= uid) then return end
	local replacement = spGetUnitRulesParam(uid, "td_evolved_into")
	if replacement and spValidUnitID(replacement) and not spGetUnitIsDead(replacement)
		and spGetUnitTeam(replacement) == team and spGetUnitRulesParam(replacement, "td_evolved_from") == uid then
		Spring.SelectUnitArray({ replacement })
	end
end

--------------------------------------------------------------------------------
-- Data Polling (Catalog, Next Wave, Toasts, Leak Pulse)
--------------------------------------------------------------------------------
local function rebuildCatalogIndex(list)
	S.catalog = {}
	S.catalogById = {}
	S.towersByCategory = {}
	S.categories = {}

	local seenCat = {}
	if type(list) == "table" then
		for i = 1, #list do
			local t = list[i]
			if type(t) == "table" and t.id then
				local cat = tostring(t.category or "basic")
				if (not t.unitDefID or t.unitDefID == 0) and UnitDefNames and UnitDefNames[t.id] then
					t.unitDefID = UnitDefNames[t.id].id
				end
				S.catalog[#S.catalog + 1] = t
				S.catalogById[t.id] = t
				if not S.towersByCategory[cat] then
					S.towersByCategory[cat] = {}
				end
				local bucket = S.towersByCategory[cat]
				bucket[#bucket + 1] = t
				seenCat[cat] = true
			end
		end
	end

	-- Fixed built-in tab order first, then sorted dynamic custom categories
	local added = {}
	for i = 1, #CATEGORY_ORDER do
		local cat = CATEGORY_ORDER[i]
		if seenCat[cat] then
			S.categories[#S.categories + 1] = cat
			added[cat] = true
		end
	end
	local extras = {}
	for cat in pairs(seenCat) do
		if not added[cat] then
			extras[#extras + 1] = cat
		end
	end
	tableSort(extras)
	for i = 1, #extras do
		S.categories[#S.categories + 1] = extras[i]
	end

	if #S.categories > 0 and not S.towersByCategory[S.activeCategory] then
		S.activeCategory = S.categories[1]
	end
end

local function pollGameRules()
	if S.catalog and Spring.GetTeamUnits and S.elapsed >= (S.nextCounterCheck or 0) then
		S.nextCounterCheck = S.elapsed + .5
		local counters = {aa=0,sensors=0}
		for _,uid in ipairs(Spring.GetTeamUnits(getPlayerTeamID()) or {}) do
			local tower = S.catalogById[spGetUnitRulesParam(uid,"td_tower_id")]
			if tower then
				if tower.category == "anti_air" then counters.aa = counters.aa + 1 end
				if tower.isSensor then counters.sensors = counters.sensors + 1 end
			end
		end
		S.counters = counters
	end
	-- Catalog JSON
	local rawCat = strParam("td_catalog_json", "")
	if rawCat ~= "" and rawCat ~= S.rawCatalogJson then
		S.rawCatalogJson = rawCat
		local parsed = decodeJson(rawCat)
		if type(parsed) == "table" then
			rebuildCatalogIndex(parsed)
		end
	end

	-- Next Wave JSON
	local rawWave = strParam("td_next_wave_json", "")
	if rawWave ~= S.rawNextWaveJson then
		S.rawNextWaveJson = rawWave
		if rawWave == "" or rawWave == "{}" then
			S.nextWave = nil
		else
			local parsed = decodeJson(rawWave)
			if type(parsed) == "table" and parsed.wave then
				S.nextWave = parsed
			else
				S.nextWave = nil
			end
		end
	end

	if isVersus() then
		local rawGroups = strParam("td_sabotage_json", "")
		if rawGroups ~= S.rawSabotageJson then
			S.rawSabotageJson = rawGroups
			local parsed = decodeJson(rawGroups)
			S.sabotageGroups = type(parsed) == "table" and type(parsed.groups) == "table" and parsed.groups or {}
		end
		if not canControl() or strParam("td_state", "PREP") ~= "PREP" or numParam("td_sabotage", 0) ~= 1 then
			S.sabotageOpen = false
		end
		if not canControl() then
			S.resignModalOpen = false
		end
	end

	-- Leak flash detector
	local lives = isVersus() and laneParam(getLocalLane(), "lives", 0) or numParam("td_lives", 20)
	if S.lastLives ~= nil and lives < S.lastLives then
		S.leakFlashUntil = S.elapsed + 1.6
	end
	S.lastLives = lives

	-- Toast notifications from td_last_event ("frame:kind:message")
	local rawEv = strParam("td_last_event", "")
	local laneId = isVersus() and getLocalLane()
	local localEv = laneId and strParam("td_lane_" .. laneId .. "_last_event", "") or ""
	local changed = rawEv ~= S.rawLastEvent
	S.rawLastEvent = rawEv
	if localEv ~= S.rawLaneEvent then
		S.rawLaneEvent = localEv
		rawEv, changed = localEv, true
	end
	if changed and rawEv ~= "" then
		local _, kind, msg = stringMatch(rawEv, "^([^:]+):([^:]+):(.*)$")
		if kind and msg and msg ~= "" and kind ~= "init" then
			S.toastKind = kind
			S.toastMsg = msg
			S.toastUntil = S.elapsed + 4.0
		end
	end

	if isVersus() then
		local lane = getLocalLane()
		local incoming = laneParam(lane, "incoming", 0)
		if incoming > (S.lastIncoming or 0) then
			local groups = {}
			for i = 1, incoming do
				local group = sabotageGroupById(strParam("td_lane_" .. lane .. "_incoming_" .. i, ""))
				if group then groups[#groups + 1] = tostring(group.count) .. " x " .. tostring(group.name) end
			end
			S.toastKind = "warn"
			S.toastMsg = #groups > 0 and ("Incoming sabotage: " .. tableConcat(groups, ", "))
				or ("Sabotage incoming! " .. tostring(incoming) .. " extra group(s) next wave.")
			S.toastUntil = S.elapsed + 5
		end
		S.lastIncoming = incoming
	end

	-- Reset modal dismiss flag if transitioning freshly into VICTORY/DEFEAT
	local st = strParam("td_state", "PREP")
	if (st == "VICTORY" or st == "DEFEAT" or st == "DRAW") and S.lastGameState ~= st then
		S.modalDismissed = false
	end
	S.lastGameState = st
end

-- Panels share the current state and hit rectangles. The widget owns polling,
-- input dispatch and draw order, and remains the only publisher of WG.TDHud.
local paint = VFS.Include("luaui/include/td_hud/paint.lua")
local ui = {
	S = S,
	R = R,
	SIM_FPS = SIM_FPS,
	MAX_RANK = MAX_RANK,
	RANK_THRESHOLDS = RANK_THRESHOLDS,
	decodeJson = decodeJson,
	numParam = numParam,
	strParam = strParam,
	isVersus = isVersus,
	laneParam = laneParam,
	laneName = laneName,
	getLocalLane = getLocalLane,
	canControl = canControl,
	laneCooldown = laneCooldown,
	sabotageGroupById = sabotageGroupById,
	getCurrentMetal = getCurrentMetal,
	formatCompactNum = formatCompactNum,
	formatCategoryLabel = formatCategoryLabel,
	inRect = inRect,
	getLiveGameSpeed = getLiveGameSpeed,
	selectedTowers = selectedTowers,
	saleKey = saleKey,
	armed = armed,
}
local status = VFS.Include("luaui/include/td_hud/status.lua")(ui, paint)
local waves = VFS.Include("luaui/include/td_hud/waves.lua")(ui, paint)
local towers = VFS.Include("luaui/include/td_hud/towers.lua")(ui, paint)
local results = VFS.Include("luaui/include/td_hud/results.lua")(ui, paint)

--------------------------------------------------------------------------------
-- Actions (Shared by Clicks & Hotkeys)
--------------------------------------------------------------------------------
local function findNearestSpeedIndex(userSpeed)
	local bestIdx = 1
	local bestDiff = math.huge
	for i = 1, #SPEED_STEPS do
		local diff = mathAbs(userSpeed - SPEED_STEPS[i])
		if diff < bestDiff then
			bestDiff = diff
			bestIdx = i
		end
	end
	return bestIdx
end

local function applyGameSpeed(targetSpeed)
	if spSendCommands then
		spSendCommands("setspeed " .. tostring(targetSpeed))
	end
	return targetSpeed
end

local function cycleGameSpeed()
	local userSpeed = getLiveGameSpeed()
	local curIdx = findNearestSpeedIndex(userSpeed)
	local nextIdx = (curIdx % #SPEED_STEPS) + 1
	return applyGameSpeed(SPEED_STEPS[nextIdx])
end

local function stepGameSpeed(delta)
	local userSpeed = getLiveGameSpeed()
	local curIdx = findNearestSpeedIndex(userSpeed)
	local nextIdx = mathMax(1, mathMin(#SPEED_STEPS, curIdx + delta))
	return applyGameSpeed(SPEED_STEPS[nextIdx])
end

local function quitMatchForce()
	if spSendCommands then
		spSendCommands("QuitForce")
	end
end

local function openGameSettings()
	S.quitModalOpen = false
	if WG and WG.options and type(WG.options.toggle) == "function" then
		WG.options.toggle()
	elseif spSendCommands then
		spSendCommands("options")
	end
end

local function toggleQuitModal()
	if not S.quitModalOpen and WG and WG.TDBuilder and WG.TDBuilder.cancel then
		WG.TDBuilder.cancel()
	end
	S.quitModalOpen = not S.quitModalOpen
end

local function triggerSendWave()
	if isVersus() then return false end
	if strParam("td_state", "PREP") == "PREP" and spSendLuaRulesMsg then
		spSendLuaRulesMsg("td_send_now")
		return true
	end
	return false
end

local function cyclePrepMode()
	if isVersus() then return false end
	local cur = strParam("td_prep_mode", "timed")
	local nextMode = "manual"
	if cur == "manual" then
		nextMode = "auto"
	elseif cur == "auto" then
		nextMode = "timed"
	end
	if spSendLuaRulesMsg then
		spSendLuaRulesMsg("td_prep_mode:" .. nextMode)
	end
	return true
end

local function triggerAbility(kind)
	if not canControl() then return false end
	local frame = (spGetGameFrame and spGetGameFrame()) or 0
	local readyFrame = laneCooldown(kind)
	if frame < readyFrame then
		return false
	end
	if WG and WG.TDBuilder and WG.TDBuilder.startAbility then
		local bs = getBuilderState()
		if bs.mode == "ability" and bs.ability == kind then
			WG.TDBuilder.cancel()
		else
			WG.TDBuilder.startAbility(kind)
		end
		return true
	end
	return false
end

local function triggerBuildByIndex(idx)
	if not canControl() then return false end
	local activeTowers = S.towersByCategory[S.activeCategory] or {}
	local tower = activeTowers[idx]
	if not tower then
		return false
	end
	if WG and WG.TDBuilder and WG.TDBuilder.startBuild then
		local bs = getBuilderState()
		if bs.mode == "build" and bs.tower and bs.tower.id == tower.id then
			WG.TDBuilder.cancel()
		else
			WG.TDBuilder.startBuild(tower)
		end
		return true
	end
	return false
end

local function triggerLevelUpSelected()
	local ids = selectedTowers()
	local uid = #ids == 1 and ids[1]
	if not uid or not spSendLuaRulesMsg then
		return false
	end
	local rank = mathFloor(tonumber(spGetUnitRulesParam and spGetUnitRulesParam(uid, "td_rank")) or 0)
	if rank >= MAX_RANK or (spGetUnitRulesParam and spGetUnitRulesParam(uid, "td_levelup_cost") == 0) then
		return false
	end
	spSendLuaRulesMsg("td_levelup:" .. tostring(uid))
	return true
end

local function triggerEvolveSelected(displayed)
	local ids = selectedTowers()
	local uid = #ids == 1 and ids[1]
	if not uid or not spSendLuaRulesMsg or (displayed and displayed ~= uid) then return false end
	local cost = spGetUnitRulesParam(uid, "td_evolve_cost") or 0
	if cost <= 0 or spGetUnitRulesParam(uid, "td_rank") ~= MAX_RANK or getCurrentMetal() < cost then return false end
	S.evolving = uid
	spSendLuaRulesMsg("td_evolve:" .. tostring(uid))
	return true
end

local function triggerSellSelected(displayed)
	local ids, refund = selectedTowers()
	local key = saleKey(ids, refund)
	if #ids == 0 or #ids > 512 or not spSendLuaRulesMsg or (displayed and displayed ~= key) then return false end
	if #ids == 1 then
		spSendLuaRulesMsg("td_sell:" .. tostring(ids[1]))
	elseif armed(key) then
		spSendLuaRulesMsg("td_sell_many:" .. key)
		S.saleKey = nil
	else
		S.saleKey, S.saleUntil = key, S.elapsed + 4
	end
	return true
end

--------------------------------------------------------------------------------
-- Widget Callins
--------------------------------------------------------------------------------
function widget:ViewResize(w, h)
	S.vsx = mathMax(640, tonumber(w) or 1920)
	S.vsy = mathMax(480, tonumber(h) or 1080)
	S.scale = mathMax(0.75, mathMin(1.25, S.vsy / 1080.0))
end

function widget:Initialize()
	if not isTdMode() then
		widgetHandler:RemoveWidget(self)
		return
	end

	S.tdActive = true
	S.startTimer = spGetTimer and spGetTimer() or nil
	S.elapsed = 0
	S.pollAccum = 0
	S.modalDismissed = false
	S.quitModalOpen = false

	if spGetViewGeometry then
		local w, h = spGetViewGeometry()
		widget:ViewResize(w, h)
	end

	pollGameRules()

	WG = WG or {}
	WG.TDHud = {
		isPointInside = isPointInsideHud,
	}
end

function widget:Shutdown()
	if WG and WG.TDHud then
		WG.TDHud = nil
	end
end

function widget:GameStart()
	if S.tdActive then
		pollGameRules()
	end
end

function widget:Update(dt)
	if not S.tdActive then
		return
	end
	if S.startTimer and spGetTimer and spDiffTimers then
		S.elapsed = spDiffTimers(spGetTimer(), S.startTimer)
	else
		S.elapsed = S.elapsed + (dt or 0)
	end

	S.pollAccum = S.pollAccum + (dt or 0)
	if S.pollAccum >= 0.15 then
		S.pollAccum = 0
		pollGameRules()
	end
end

function widget:DrawScreen()
	if not S.tdActive then
		return
	end
	if spIsGUIHidden and spIsGUIHidden() then
		return
	end

	R.panels = {}
	local mx, my = 0, 0
	if spGetMouseState then
		mx, my = spGetMouseState()
	end
	local s = S.scale
	local metal = getCurrentMetal()
	local builderState = getBuilderState()

	status.drawTopBar(mx, my, s, metal)
	status.drawVersusStandings(mx, my, s)
	waves.drawToastBanner(s)
	if canControl() then
		towers.drawBuildDock(mx, my, s, metal, builderState)
		towers.drawTacticalAndInspector(mx, my, s, metal, builderState)
	else
		R.buildDock, R.tactical, R.inspector, R.targetBtn = nil, nil, nil, nil
		R.tabBtns, R.towerBtns = {}, {}
		R.empBtn, R.junoBtn, R.levelUpBtn, R.evolveBtn, R.sellBtn = nil, nil, nil, nil, nil
	end
	waves.drawNextWaveCard(s)
	results.drawGameOverModal(mx, my, s)
	status.drawSabotageModal(mx, my, s)
	results.drawResignModal(mx, my, s)
	results.drawQuitModal(mx, my, s)

	glColor(1, 1, 1, 1)
end

function widget:MousePress(mx, my, button)
	if not S.tdActive then
		return false
	end
	if spIsGUIHidden and spIsGUIHidden() then
		return false
	end

	if S.resignModalOpen then
		if button == 1 and inRect(mx, my, R.resignCancelBtn) then
			S.resignModalOpen = false
		elseif button == 1 and inRect(mx, my, R.resignConfirmBtn) then
			if canControl() and spSendLuaRulesMsg then spSendLuaRulesMsg("td_resign") end
			S.resignModalOpen = false
		end
		return true
	end
	if S.sabotageOpen then
		if button == 1 then
			if inRect(mx, my, R.sabotageClose) then
				S.sabotageOpen = false
			elseif inRect(mx, my, R.targetPrev) then
				status.selectSabotageTarget(-1)
			elseif inRect(mx, my, R.targetNext) then
				status.selectSabotageTarget(1)
			elseif inRect(mx, my, R.purchaseBtn) then
				if status.canPurchaseSabotage() and spSendLuaRulesMsg then
					spSendLuaRulesMsg("td_sabotage:" .. tostring(S.sabotageTarget) .. ":" .. tostring(S.sabotageGroup))
					S.sabotageOpen = false
				end
			else
				for i = 1, #R.groupBtns do
					if inRect(mx, my, R.groupBtns[i]) then
						S.sabotageGroup = R.groupBtns[i][5]
						break
					end
				end
			end
		end
		return true
	end

	-- Match Menu / Quit confirmation modal captures all input cleanly
	if S.quitModalOpen then
		if button == 1 then
			if inRect(mx, my, R.quitResumeBtn) then
				S.quitModalOpen = false
			elseif inRect(mx, my, R.quitSettingsBtn) then
				openGameSettings()
			elseif inRect(mx, my, R.quitConfirmBtn) then
				quitMatchForce()
			end
		end
		return true
	end

	-- Victory / Defeat modal captures all input until dismissed
	if R.gameOverModal and not S.modalDismissed then
		if button == 1 then
			if inRect(mx, my, R.gameOverQuitBtn) then
				quitMatchForce()
			elseif inRect(mx, my, R.dismissBtn) then
				S.modalDismissed = true
			end
		end
		return true
	end

	if not isPointInsideHud(mx, my) then
		return false
	end

	-- Right-click inside HUD: Speed button steps down; otherwise cancels builder/ability mode
	if button == 3 then
		if inRect(mx, my, R.speedBtn) then
			stepGameSpeed(-1)
			return true
		end
		if WG and WG.TDBuilder and WG.TDBuilder.cancel then
			WG.TDBuilder.cancel()
		end
		return true
	end

	if button == 1 then
		if inRect(mx, my, R.resultsBtn) then
			S.modalDismissed = false
			return true
		end
		if inRect(mx, my, R.resignBtn) then
			if canControl() then S.resignModalOpen = true end
			return true
		end
		if inRect(mx, my, R.sabotageBtn) then
			if canControl() and numParam("td_sabotage", 0) == 1
				and strParam("td_state", "PREP") == "PREP" and laneParam(getLocalLane(), "sent", 0) == 0 then
				if WG and WG.TDBuilder and WG.TDBuilder.cancel then WG.TDBuilder.cancel() end
				S.sabotageOpen = true
			end
			return true
		end
		for i = 1, #R.laneBtns do
			if inRect(mx, my, R.laneBtns[i]) then
				if WG and WG.TDBuilder and WG.TDBuilder.focusLane then
					WG.TDBuilder.focusLane(R.laneBtns[i][5])
				end
				return true
			end
		end
		if inRect(mx, my, R.sendBtn) then
			local state = strParam("td_state","PREP")
			if state == "VICTORY" or state == "DEFEAT" then
				S.modalDismissed = false
				return true
			end
			triggerSendWave()
			return true
		end
		if inRect(mx, my, R.prepBtn) then
			cyclePrepMode()
			return true
		end
		if inRect(mx, my, R.resetSpeedBtn) then
			applyGameSpeed(1)
			return true
		end
		if inRect(mx, my, R.speedBtn) then
			cycleGameSpeed()
			return true
		end
		if inRect(mx, my, R.quitBtn) then
			toggleQuitModal()
			return true
		end

		for i = 1, #R.tabBtns do
			local tb = R.tabBtns[i]
			if inRect(mx, my, tb) then
				S.activeCategory = tb[5]
				return true
			end
		end

		for i = 1, #R.towerBtns do
			local btn = R.towerBtns[i]
			if inRect(mx, my, btn) then
				local tower = btn[5]
				if WG and WG.TDBuilder and WG.TDBuilder.startBuild then
					local bs = getBuilderState()
					if bs.mode == "build" and bs.tower and bs.tower.id == tower.id then
						WG.TDBuilder.cancel()
					else
						WG.TDBuilder.startBuild(tower)
					end
				end
				return true
			end
		end

		if inRect(mx, my, R.empBtn) then
			triggerAbility("emp")
			return true
		end
		if inRect(mx, my, R.junoBtn) then
			triggerAbility("juno")
			return true
		end

		if R.targetBtn and inRect(mx, my, R.targetBtn) then
			local b, nextMode = R.targetBtn, "auto"
			local step = mx < b[1]+34*S.scale and -1 or 1
			for i, mode in ipairs(towers.targetModes) do
				if mode == b[5] then nextMode = towers.targetModes[(i-1+step) % #towers.targetModes + 1] end
			end
			if canControl() and spSendLuaRulesMsg then
				spSendLuaRulesMsg("td_target:" .. nextMode .. ":" .. b[6])
			end
			return true
		end
		if R.evolveBtn and inRect(mx, my, R.evolveBtn) then
			triggerEvolveSelected(R.evolveBtn[5])
			return true
		end
		if R.levelUpBtn and inRect(mx, my, R.levelUpBtn) then
			if canControl() and R.levelUpBtn[6] and spSendLuaRulesMsg then
				spSendLuaRulesMsg("td_levelup:" .. tostring(R.levelUpBtn[5]))
			end
			return true
		end
		if R.sellBtn and inRect(mx, my, R.sellBtn) then
			if canControl() and spSendLuaRulesMsg then
				triggerSellSelected(R.sellBtn[5])
			end
			return true
		end
	end

	-- Consume all clicks inside HUD panels so ground orders never leak through
	return true
end

function widget:KeyPress(key, mods, isRepeat)
	if not S.tdActive or isRepeat then
		return false
	end
	if spIsGUIHidden and spIsGUIHidden() then
		return false
	end
	if spIsUserWriting and spIsUserWriting() then
		return false
	end
	if WG and WG.chat and WG.chat.isInputActive and WG.chat.isInputActive() then
		return false
	end
	if mods and (mods.ctrl or mods.alt or mods.meta) then
		return false
	end
	if S.resignModalOpen or S.sabotageOpen then
		if key == 27 then
			S.resignModalOpen, S.sabotageOpen = false, false
		end
		return true
	end

	-- Match Menu / Quit modal intercepts Esc to close and blocks underlying hotkeys
	if S.quitModalOpen then
		if key == 27 then
			S.quitModalOpen = false
			return true
		end
		return true
	end

	-- Escape cancels placement / ability targeting, or toggles Match Menu / Quit modal
	if key == 27 then
		if WG and WG.TDBuilder and WG.TDBuilder.isActive and WG.TDBuilder.isActive() then
			WG.TDBuilder.cancel()
			return true
		end
		if WG and WG.options and type(WG.options.isvisible) == "function" and WG.options.isvisible() then
			return false
		end
		S.quitModalOpen = true
		return true
	end

	-- Game speed hotkeys are available in co-op.
	if not isVersus() and key == 102 then -- F
		cycleGameSpeed()
		return true
	elseif not isVersus() and (key == 61 or key == 43 or key == 270) then -- =, +, KP_+
		stepGameSpeed(1)
		return true
	elseif not isVersus() and (key == 45 or key == 269) then -- -, KP_-
		stepGameSpeed(-1)
		return true
	end
	if not canControl() then return false end

	-- Number keys 1..9 select towers in active tab
	if key >= 49 and key <= 57 then
		local idx = key - 48
		if triggerBuildByIndex(idx) then
			return true
		end
		return false
	end

	if key == 113 then -- Q: EMP Strike
		triggerAbility("emp")
		return true
	elseif key == 119 then -- W: Juno Pulse
		triggerAbility("juno")
		return true
	elseif key == 117 then -- U: Force Level Up selected tower
		if triggerLevelUpSelected() then
			return true
		end
	elseif key == 101 then -- E: Evolve a max-rank tower
		return triggerEvolveSelected()
	elseif key == 120 then -- X: Sell selected tower
		if triggerSellSelected() then
			return true
		end
	elseif key == 32 then -- Space: Send Wave Now during Prep
		if triggerSendWave() then
			return true
		end
	end

	return false
end

-- The director is optional. Never let client reports control the simulation.
do
	local last
	function widget:TextCommand(cmd)
		if (cmd == "directoreasy" or cmd == "directortough") and Spring.GetGameRulesParam("td_director_status") then
			local status = Spring.GetGameRulesParam("td_director_status")
			if not Spring.GetSpectatingState() and not Spring.IsReplay() and Spring.GetGameRulesParam("td_state") == "WAVE_ACTIVE"
				and status:match("^%d+:%d+:%d+:0:0:1:") then
				spSendLuaRulesMsg("td_vote_" .. cmd:sub(9))
				Spring.Echo("Feedback sent. Only your first vote counts this wave.")
			else
				Spring.Echo("Defenders can vote during an active adaptive wave.")
			end
			return true
		end
		if cmd == "directorstop" and Spring.GetGameRulesParam("td_director_status") then
			spSendLuaRulesMsg("td_director_stop")
			return true
		end
	end
	function widget:GameFrame(frame)
		if frame % 30 ~= 0 then return end
		local read = Spring.GetGameRulesParam
		local status = read("td_director_status")
		if not status or (last == status and frame % 150 ~= 0) then return end
		if last ~= status then
			local hp, wave, _, paused, stopped, auto, why = status:match("^(%d+):(%d+):(%d+):(%d):(%d):(%d):(%w+)")
			local mode = stopped == "1" and "stopped" or paused == "1" and "paused" or auto == "1" and "adaptive" or spGetModOptions().td_director == "observe" and "observe only" or "manual"
			Spring.Echo("Live director (" .. mode .. ") " .. hp .. "% HP from wave " .. math.max(1, tonumber(wave)) .. " [" .. why .. "]. /directorstop freezes tuning.")
			if mode == "adaptive" and not last then Spring.Echo("During a wave, vote /directoreasy or /directortough.") end
			last = status
		end
		if Spring.IsReplay() or Spring.GetSpectatingState() then return end
		spSendLuaRulesMsg(table.concat({"wrd1",frame,read("td_wave") or 0,read("td_lives") or 0,
			read("td_max_lives") or 0,read("td_creeps_alive") or 0,read("td_state") or "PREP",status,read("td_total_waves") or 0,
			read("td_pressure") or "0:0:0:0:0:0:0:0:0"},":"))
	end
end
