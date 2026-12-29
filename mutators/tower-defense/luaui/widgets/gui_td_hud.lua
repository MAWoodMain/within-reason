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
local spGetUnitDefID = Spring.GetUnitDefID
local spGetUnitTeam = Spring.GetUnitTeam
local spGetUnitExperience = Spring.GetUnitExperience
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
local glRect = gl.Rect
local glText = gl.Text
local glTexture = gl.Texture
local glTexRect = gl.TexRect
local glBeginEnd = gl.BeginEnd
local glVertex = gl.Vertex
local glLineWidth = gl.LineWidth

local GL_POLYGON = GL.POLYGON
local GL_LINE_LOOP = GL.LINE_LOOP
local GL_QUADS = GL.QUADS

local mathFloor = math.floor
local mathCeil = math.ceil
local mathMax = math.max
local mathMin = math.min
local mathAbs = math.abs
local mathSin = math.sin
local stringByte = string.byte
local stringSub = string.sub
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
local MAX_RANK = 10
local RANK_THRESHOLDS = {
	[0] = 0.0,
	[1] = 0.10,
	[2] = 0.25,
	[3] = 0.45,
	[4] = 0.70,
	[5] = 1.00,
	[6] = 1.40,
	[7] = 1.90,
	[8] = 2.50,
	[9] = 3.25,
	[10] = 4.20,
}

local CATEGORY_ORDER = { "basic", "splash", "heavy", "anti_air", "support" }
local CATEGORY_LABELS = {
	basic = "Basic",
	splash = "Splash",
	heavy = "Heavy",
	anti_air = "Anti-Air",
	support = "Support",
}

local DOMAIN_STYLE = {
	air      = { label = "AIR",      col = { 0.220, 0.741, 0.973, 1.0 }, bg = { 0.055, 0.200, 0.310, 0.92 } },
	stealth  = { label = "STEALTH",  col = { 0.710, 0.440, 0.990, 1.0 }, bg = { 0.200, 0.085, 0.320, 0.92 } },
	armored  = { label = "ARMORED",  col = { 0.965, 0.630, 0.095, 1.0 }, bg = { 0.280, 0.165, 0.030, 0.92 } },
	swarm    = { label = "SWARM",    col = { 0.540, 0.870, 0.180, 1.0 }, bg = { 0.125, 0.240, 0.045, 0.92 } },
	fast     = { label = "FAST",     col = { 0.100, 0.880, 0.800, 1.0 }, bg = { 0.035, 0.230, 0.220, 0.92 } },
	boss     = { label = "BOSS",     col = { 0.960, 0.250, 0.290, 1.0 }, bg = { 0.320, 0.055, 0.070, 0.94 } },
	standard = { label = "STANDARD", col = { 0.650, 0.730, 0.830, 1.0 }, bg = { 0.120, 0.160, 0.225, 0.90 } },
}

local C = {
	bg          = { 0.038, 0.060, 0.102, 0.92 },
	bgDark      = { 0.022, 0.036, 0.066, 0.95 },
	bgCard      = { 0.055, 0.088, 0.145, 0.94 },
	bgCardHover = { 0.090, 0.142, 0.228, 0.98 },
	bgCardDim   = { 0.028, 0.042, 0.072, 0.88 },
	border      = { 0.250, 0.345, 0.475, 0.72 },
	borderSoft  = { 0.180, 0.250, 0.355, 0.55 },
	gold        = { 0.975, 0.725, 0.145, 1.00 },
	goldDim     = { 0.760, 0.570, 0.220, 0.75 },
	goldBg      = { 0.240, 0.165, 0.030, 0.92 },
	emerald     = { 0.100, 0.855, 0.545, 1.00 },
	emeraldBg   = { 0.040, 0.215, 0.140, 0.94 },
	emeraldHov  = { 0.065, 0.305, 0.200, 0.98 },
	cyan        = { 0.200, 0.820, 0.985, 1.00 },
	cyanBg      = { 0.045, 0.195, 0.285, 0.94 },
	cyanHov     = { 0.075, 0.275, 0.390, 0.98 },
	magenta     = { 0.910, 0.380, 0.860, 1.00 },
	junoBg      = { 0.225, 0.105, 0.230, 0.94 },
	junoHov     = { 0.315, 0.145, 0.315, 0.98 },
	red         = { 0.960, 0.265, 0.285, 1.00 },
	redBg       = { 0.275, 0.055, 0.070, 0.94 },
	redHov      = { 0.370, 0.080, 0.095, 0.98 },
	amber       = { 0.965, 0.625, 0.090, 1.00 },
	amberBg     = { 0.240, 0.140, 0.030, 0.92 },
	text        = { 0.965, 0.978, 0.992, 1.00 },
	muted       = { 0.590, 0.665, 0.760, 1.00 },
	track       = { 0.100, 0.145, 0.215, 0.95 },
	scrim       = { 0.010, 0.018, 0.035, 0.62 },
}

--------------------------------------------------------------------------------
-- Minimal Self-Contained Lua 5.1 JSON Decoder (string.byte based)
--------------------------------------------------------------------------------
local function decodeJson(str)
	if type(str) ~= "string" or str == "" then
		return nil
	end
	local pos = 1
	local len = #str

	local function skipWs()
		while pos <= len do
			local b = stringByte(str, pos)
			if b == 32 or b == 9 or b == 10 or b == 13 then
				pos = pos + 1
			else
				break
			end
		end
	end

	local parseValue

	local function parseString()
		pos = pos + 1
		local out = {}
		local segStart = pos
		while pos <= len do
			local b = stringByte(str, pos)
			if b == 34 then
				if pos > segStart then
					out[#out + 1] = stringSub(str, segStart, pos - 1)
				end
				pos = pos + 1
				return tableConcat(out)
			elseif b == 92 then
				if pos > segStart then
					out[#out + 1] = stringSub(str, segStart, pos - 1)
				end
				pos = pos + 1
				local esc = stringByte(str, pos)
				if esc == 34 then out[#out + 1] = '"'
				elseif esc == 92 then out[#out + 1] = "\\"
				elseif esc == 47 then out[#out + 1] = "/"
				elseif esc == 110 then out[#out + 1] = "\n"
				elseif esc == 114 then out[#out + 1] = "\r"
				elseif esc == 116 then out[#out + 1] = "\t"
				elseif esc == 98 then out[#out + 1] = "\b"
				elseif esc == 102 then out[#out + 1] = "\f"
				elseif esc == 117 then
					local hex = stringSub(str, pos + 1, pos + 4)
					local code = tonumber(hex, 16)
					if code and code >= 32 and code <= 126 then
						out[#out + 1] = string.char(code)
					else
						out[#out + 1] = "?"
					end
					pos = pos + 4
				elseif esc then
					out[#out + 1] = string.char(esc)
				end
				pos = pos + 1
				segStart = pos
			else
				pos = pos + 1
			end
		end
		return tableConcat(out)
	end

	local function parseNumber()
		local startPos = pos
		while pos <= len do
			local b = stringByte(str, pos)
			if (b >= 48 and b <= 57) or b == 45 or b == 43 or b == 46 or b == 101 or b == 69 then
				pos = pos + 1
			else
				break
			end
		end
		return tonumber(stringSub(str, startPos, pos - 1)) or 0
	end

	local function parseArray()
		pos = pos + 1
		local arr = {}
		skipWs()
		if pos <= len and stringByte(str, pos) == 93 then
			pos = pos + 1
			return arr
		end
		while pos <= len do
			skipWs()
			arr[#arr + 1] = parseValue()
			skipWs()
			local b = stringByte(str, pos)
			if b == 44 then
				pos = pos + 1
			elseif b == 93 then
				pos = pos + 1
				return arr
			else
				return arr
			end
		end
		return arr
	end

	local function parseObject()
		pos = pos + 1
		local obj = {}
		skipWs()
		if pos <= len and stringByte(str, pos) == 125 then
			pos = pos + 1
			return obj
		end
		while pos <= len do
			skipWs()
			if stringByte(str, pos) ~= 34 then
				return obj
			end
			local key = parseString()
			skipWs()
			if stringByte(str, pos) == 58 then
				pos = pos + 1
			end
			skipWs()
			obj[key] = parseValue()
			skipWs()
			local b = stringByte(str, pos)
			if b == 44 then
				pos = pos + 1
			elseif b == 125 then
				pos = pos + 1
				return obj
			else
				return obj
			end
		end
		return obj
	end

	parseValue = function()
		skipWs()
		if pos > len then
			return nil
		end
		local b = stringByte(str, pos)
		if b == 123 then
			return parseObject()
		elseif b == 91 then
			return parseArray()
		elseif b == 34 then
			return parseString()
		elseif b == 116 then
			pos = pos + 4
			return true
		elseif b == 102 then
			pos = pos + 5
			return false
		elseif b == 110 then
			pos = pos + 4
			return nil
		else
			return parseNumber()
		end
	end

	local ok, res = pcall(parseValue)
	if ok then
		return res
	end
	return nil
end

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

--------------------------------------------------------------------------------
-- OpenGL Drawing Primitives
--------------------------------------------------------------------------------
local function setCol(col, alphaOverride)
	glColor(col[1], col[2], col[3], alphaOverride or col[4] or 1.0)
end

local function drawChamferPoly(x1, y1, x2, y2, cut)
	glVertex(x1 + cut, y1)
	glVertex(x2 - cut, y1)
	if cut > 0 then glVertex(x2, y1 + cut) end
	glVertex(x2, y2 - cut)
	if cut > 0 then glVertex(x2 - cut, y2) end
	glVertex(x1 + cut, y2)
	if cut > 0 then glVertex(x1, y2 - cut) end
	if cut > 0 then glVertex(x1, y1 + cut) end
end

local function drawPanel(x1, y1, x2, y2, cut, fillCol, borderCol, lineW)
	local c = cut or 0
	if fillCol then
		setCol(fillCol)
		if c > 0 then
			glBeginEnd(GL_POLYGON, drawChamferPoly, x1, y1, x2, y2, c)
		else
			glRect(x1, y1, x2, y2)
		end
	end
	if borderCol then
		setCol(borderCol)
		glLineWidth(lineW or 1.0)
		glBeginEnd(GL_LINE_LOOP, drawChamferPoly, x1, y1, x2, y2, c)
		glLineWidth(1.0)
	end
end

local function drawHeartGlyph(cx, cy, r, col)
	setCol(col)
	glBeginEnd(GL_POLYGON, function()
		glVertex(cx, cy - r * 0.95)
		glVertex(cx - r * 0.92, cy + r * 0.12)
		glVertex(cx - r * 0.68, cy + r * 0.78)
		glVertex(cx - r * 0.20, cy + r * 0.80)
		glVertex(cx, cy + r * 0.42)
		glVertex(cx + r * 0.20, cy + r * 0.80)
		glVertex(cx + r * 0.68, cy + r * 0.78)
		glVertex(cx + r * 0.92, cy + r * 0.12)
	end)
end

local function drawHexGlyph(cx, cy, r, col)
	setCol(col)
	glBeginEnd(GL_POLYGON, function()
		for i = 0, 5 do
			local ang = (i / 6) * math.pi * 2 + math.pi / 6
			glVertex(cx + math.cos(ang) * r, cy + math.sin(ang) * r)
		end
	end)
end

local function drawUnitPic(unitDefID, x1, y1, x2, y2, alpha)
	if unitDefID and unitDefID > 0 and glTexture and glTexRect then
		glColor(1, 1, 1, alpha or 1.0)
		glTexture("#" .. tostring(unitDefID))
		glTexRect(x1, y1, x2, y2)
		glTexture(false)
	else
		drawPanel(x1, y1, x2, y2, 2, C.bgDark, C.borderSoft, 1)
		setCol(C.muted)
		glText("?", (x1 + x2) * 0.5, (y1 + y2) * 0.5, (y2 - y1) * 0.45, "ocv")
	end
end

local function drawDomainPill(domain, x1, y1, h, s)
	local key = stringLower(tostring(domain or "standard"))
	local st = DOMAIN_STYLE[key] or DOMAIN_STYLE.standard
	local fontSize = 10.5 * s
	local textW = #st.label * 6.6 * s
	local w = mathMax(42 * s, textW + 12 * s)
	local x2 = x1 + w
	local y2 = y1 + h
	drawPanel(x1, y1, x2, y2, 3 * s, st.bg, st.col, 1.0)
	setCol(st.col)
	glText(st.label, (x1 + x2) * 0.5, (y1 + y2) * 0.5, fontSize, "ocvB")
	return x2
end

local function wrapTextTwoLines(text, maxChars)
	local str = tostring(text or "")
	if #str <= maxChars then
		return str, nil
	end
	local cut = maxChars
	while cut > 10 and stringSub(str, cut, cut) ~= " " do
		cut = cut - 1
	end
	if cut <= 10 then
		cut = maxChars
	end
	local line1 = stringSub(str, 1, cut)
	local line2 = stringSub(str, cut + 1)
	if stringSub(line2, 1, 1) == " " then
		line2 = stringSub(line2, 2)
	end
	if #line2 > maxChars then
		line2 = stringSub(line2, 1, maxChars - 3) .. "..."
	end
	return line1, line2
end

--------------------------------------------------------------------------------
-- HUD Section Renderers
--------------------------------------------------------------------------------
local function lifeColor(lives)
	local maximum = numParam("td_max_lives", 20)
	if lives <= 1 or lives <= maximum * 0.2 then return C.red end
	if lives <= maximum * 0.5 then return C.amber end
	return C.emerald
end

local function drawVersusTopBar(mx, my, s, metal)
	local w = mathMin(570 * s, S.vsx - 28 * s)
	local x1, x2 = (S.vsx - w) * 0.5, (S.vsx + w) * 0.5
	local y2, y1 = S.vsy - 12 * s, S.vsy - 66 * s
	local cy = (y1 + y2) * 0.5
	R.topBar = { x1, y1, x2, y2 }
	R.panels[#R.panels + 1] = R.topBar
	R.sendBtn, R.prepBtn, R.speedBtn, R.resetSpeedBtn, R.resignBtn = nil, nil, nil, nil, nil
	drawPanel(x1, y1, x2, y2, 8 * s, C.bg, C.border, 1.4)
	setCol(C.cyan, 0.45)
	glRect(x1 + 14 * s, y2 - 2 * s, x2 - 14 * s, y2)

	local lane = getLocalLane()
	local state = strParam("td_state", "PREP")
	local wave = numParam("td_wave", 0)
	setCol(C.text)
	glText("WAVE " .. tostring(wave) .. "  ·  VERSUS", x1 + 12 * s, cy + 8 * s, 13 * s, "ovB")
	setCol(canControl() and C.emerald or C.muted)
	local status = state == "DRAW" and "TIE" or state == "VICTORY" and "MATCH OVER"
		or not canControl() and (lane and "ELIMINATED" or "SPECTATING") or "YOUR LANE"
	glText(status, x1 + 12 * s, cy - 11 * s, 10.5 * s, "ovB")

	local lx = x1 + 142 * s
	local lives = laneParam(lane, "lives", 0)
	drawHeartGlyph(lx + 8 * s, cy, 7 * s, lifeColor(lives))
	setCol(C.text)
	glText(lane and (tostring(lives) .. (lives == 1 and " life" or " lives")) or "—", lx + 20 * s, cy, 12.5 * s, "ovB")
	local metalX = x1 + 228 * s
	drawHexGlyph(metalX + 8 * s, cy, 7 * s, C.gold)
	setCol(C.gold)
	glText(lane and (formatCompactNum(metal) .. " M") or "—", metalX + 20 * s, cy, 12.5 * s, "ovB")
	local tx = x1 + 322 * s
	setCol(state == "PREP" and C.emerald or C.amber)
	local timer = state == "PREP" and ("PREP " .. tostring(mathMax(0, mathCeil(numParam("td_prep_remaining_frames", 0) / SIM_FPS))) .. "s")
		or state == "WAVE_ACTIVE" and "IN WAVE" or "ENDED"
	glText(timer, tx, cy, 12 * s, "ovB")

	local qx2 = x2 - 10 * s
	R.quitBtn = { qx2 - 48 * s, y1 + 8 * s, qx2, y2 - 8 * s }
	drawPanel(R.quitBtn[1], R.quitBtn[2], R.quitBtn[3], R.quitBtn[4], 5 * s,
		inRect(mx, my, R.quitBtn) and C.redHov or C.redBg, C.red, 1.2)
	setCol(C.text)
	glText("QUIT", (R.quitBtn[1] + R.quitBtn[3]) * 0.5, cy, 10.5 * s, "ocvB")
	if canControl() then
		R.resignBtn = { R.quitBtn[1] - 65 * s, y1 + 8 * s, R.quitBtn[1] - 6 * s, y2 - 8 * s }
		drawPanel(R.resignBtn[1], R.resignBtn[2], R.resignBtn[3], R.resignBtn[4], 5 * s,
			inRect(mx, my, R.resignBtn) and C.bgCardHover or C.bgCard, C.borderSoft, 1.0)
		setCol(C.muted)
		glText("RESIGN", (R.resignBtn[1] + R.resignBtn[3]) * 0.5, cy, 10 * s, "ocvB")
	end
end

local function drawTopBar(mx, my, s, metal)
	if isVersus() then
		drawVersusTopBar(mx, my, s, metal)
		return
	end
	local maxSafeW = mathMax(360 * s, S.vsx - 28 * s)
	local fullWidth = 890
	local w = mathMin(maxSafeW, fullWidth * s)
	local nextWaveLeft = S.vsx - 328 * s
	local x1 = mathFloor((S.vsx - w) * 0.5)
	if x1 + w > nextWaveLeft then
		x1 = mathMax(14 * s, mathFloor(nextWaveLeft - w))
		if x1 + w > nextWaveLeft then
			w = mathMax(mathMin(680 * s, maxSafeW), nextWaveLeft - x1)
		end
	end
	-- Keep the Send button and speed controls separate on narrow displays.
	s = mathMin(s, w / fullWidth)
	local h = 54 * s
	local x2 = x1 + w
	local y2 = S.vsy - 12 * s
	local y1 = y2 - h
	local cy = (y1 + y2) * 0.5

	R.topBar = { x1, y1, x2, y2 }
	R.panels[#R.panels + 1] = R.topBar

	drawPanel(x1, y1, x2, y2, 8 * s, C.bg, C.border, 1.4)
	-- Top subtle accent line
	setCol(C.cyan, 0.45)
	glRect(x1 + 14 * s, y2 - 2 * s, x2 - 14 * s, y2)

	local state = strParam("td_state", "PREP")
	local wave = numParam("td_wave", 0)
	local totalWaves = numParam("td_total_waves", 30)
	local lives = numParam("td_lives", 20)
	local maxLives = numParam("td_max_lives", 20)
	local creepsAlive = numParam("td_creeps_alive", 0)
	local prepMode = strParam("td_prep_mode", "timed")
	local prepFrames = numParam("td_prep_remaining_frames", 0)
	local prepSecs = mathMax(0, mathCeil(prepFrames / SIM_FPS))

	-- 1. Wave counter
	local curX = x1 + 14 * s
	local waveText
	if totalWaves <= 0 then
		waveText = "WAVE " .. tostring(wave) .. " • ENDLESS"
	else
		waveText = "WAVE " .. tostring(wave) .. " / " .. tostring(totalWaves)
	end
	setCol(C.text)
	glText(waveText, curX, cy + 8 * s, 14.5 * s, "ovB")

	if state == "WAVE_ACTIVE" then
		setCol(C.amber)
		glText(tostring(creepsAlive) .. " creeps active", curX, cy - 11 * s, 11 * s, "ov")
	elseif state == "VICTORY" then
		setCol(C.gold)
		glText("VICTORY", curX, cy - 11 * s, 11 * s, "ovB")
	elseif state == "DEFEAT" then
		setCol(C.red)
		glText("DEFEAT", curX, cy - 11 * s, 11 * s, "ovB")
	else
		setCol(C.emerald)
		glText("BUILD & PREPARE", curX, cy - 11 * s, 11 * s, "ov")
	end

	-- 2. Shared Lives Pill (flashes red on leak)
	local livesW = 104 * s
	local lx1 = x1 + 174 * s
	local lx2 = lx1 + livesW
	local ly1 = y1 + 8 * s
	local ly2 = y2 - 8 * s
	local leakPulse = 0
	if S.elapsed < S.leakFlashUntil then
		leakPulse = 0.5 + 0.5 * mathSin((S.leakFlashUntil - S.elapsed) * 14.0)
	end
	local livesFill = (leakPulse > 0) and { 0.48 + 0.30 * leakPulse, 0.06, 0.08, 0.95 } or C.bgDark
	local livesBorder = (leakPulse > 0 or lives <= 5) and C.red or C.borderSoft
	drawPanel(lx1, ly1, lx2, ly2, 5 * s, livesFill, livesBorder, (leakPulse > 0) and 2.0 or 1.0)
	drawHeartGlyph(lx1 + 17 * s, cy, 7.2 * s, C.red)
	setCol((lives <= 5 or leakPulse > 0) and C.red or C.text)
	glText(tostring(lives) .. " / " .. tostring(maxLives), lx1 + 31 * s, cy, 13.5 * s, "ovB")

	-- 3. Shared Metal Pill
	local metalW = 110 * s
	local mx1 = lx2 + 8 * s
	local mx2 = mx1 + metalW
	drawPanel(mx1, ly1, mx2, ly2, 5 * s, C.bgDark, C.goldDim, 1.0)
	drawHexGlyph(mx1 + 17 * s, cy, 7.0 * s, C.gold)
	setCol(C.gold)
	local metalLabel = (metal >= 100000 and formatCompactNum(metal) or tostring(metal)) .. " M"
	glText(metalLabel, mx1 + 30 * s, cy, 13.5 * s, "ovB")

	-- Right-anchored controls: [Send Wave Now] [Prep Mode] [1x] [Speed] [Quit]
	local quitW = 58 * s
	local speedW = 64 * s
	local prepModeW = 96 * s
	local qx2 = x2 - 10 * s
	local qx1 = qx2 - quitW
	local spx2 = qx1 - 6 * s
	local spx1 = spx2 - speedW
	local rx2 = spx1 - 6 * s
	local rx1 = rx2 - 48 * s
	local px2 = rx1 - 6 * s
	local px1 = px2 - prepModeW
	local sx2 = px1 - 6 * s
	local sx1 = mx2 + 10 * s

	-- 4. Send Wave Now Button + Countdown
	R.sendBtn = { sx1, ly1, sx2, ly2 }
	local sendHover = inRect(mx, my, R.sendBtn)
	local canSend = (state == "PREP")
	local sendFill = C.bgCardDim
	local sendBorder = C.borderSoft
	if canSend then
		sendFill = sendHover and C.emeraldHov or C.emeraldBg
		sendBorder = C.emerald
	end
	drawPanel(sx1, ly1, sx2, ly2, 5 * s, sendFill, sendBorder, canSend and 1.4 or 1.0)

	local sendLabel
	if state == "PREP" then
		if prepMode == "manual" then
			sendLabel = "SEND NOW [SPC]"
		else
			sendLabel = "SEND NOW (" .. tostring(prepSecs) .. "s)"
		end
	elseif state == "WAVE_ACTIVE" then
		sendLabel = "IN WAVE"
	else
		sendLabel = state
	end
	setCol(canSend and C.text or C.muted)
	if (state == "VICTORY" or state == "DEFEAT") and S.modalDismissed then
		sendLabel = "VIEW RESULTS"
		setCol(C.gold)
	end
	glText(sendLabel, (sx1 + sx2) * 0.5, cy, 12.0 * s, "ocvB")

	-- 5. Prep Mode Cycle Button (Timed | Manual | Auto)
	R.prepBtn = { px1, ly1, px2, ly2 }
	local prepHover = inRect(mx, my, R.prepBtn)
	local modeCol = C.cyan
	local modeLabel = "TIMED"
	if prepMode == "manual" then
		modeCol = C.amber
		modeLabel = "MANUAL"
	elseif prepMode == "auto" then
		modeCol = C.emerald
		modeLabel = "AUTO"
	end
	drawPanel(px1, ly1, px2, ly2, 5 * s, prepHover and C.bgCardHover or C.bgCard, modeCol, 1.2)
	setCol(C.muted)
	glText("PREP MODE", (px1 + px2) * 0.5, cy + 8 * s, 8.8 * s, "ocv")
	setCol(modeCol)
	glText(modeLabel, (px1 + px2) * 0.5, cy - 7 * s, 11.8 * s, "ocvB")

	-- 6. Return to normal speed without cycling or changing pause state.
	R.resetSpeedBtn = { rx1, ly1, rx2, ly2 }
	local resetHover = inRect(mx, my, R.resetSpeedBtn)
	drawPanel(rx1, ly1, rx2, ly2, 5 * s, resetHover and C.bgCardHover or C.bgCard, C.borderSoft, 1.1)
	setCol(C.muted)
	glText("RESET", (rx1 + rx2) * 0.5, cy + 8 * s, 8.5 * s, "ocv")
	setCol(C.text)
	glText("1x", (rx1 + rx2) * 0.5, cy - 7 * s, 12.2 * s, "ocvB")
	R.speedBtn = { spx1, ly1, spx2, ly2 }
	local speedHover = inRect(mx, my, R.speedBtn)
	local userSpeed, _, isPaused = getLiveGameSpeed()
	local isFast = (not isPaused) and (userSpeed > 1.05)
	local speedLabel
	if isPaused then
		speedLabel = "PAUSE"
	elseif mathAbs(userSpeed - mathFloor(userSpeed + 0.5)) < 0.05 then
		speedLabel = tostring(mathFloor(userSpeed + 0.5)) .. "x"
	else
		speedLabel = stringFormat("%.1fx", userSpeed)
	end
	local speedFill = isFast and (speedHover and C.goldBg or C.amberBg) or (speedHover and C.bgCardHover or C.bgCard)
	local speedBorder = isPaused and C.amber or (isFast and C.gold or C.borderSoft)
	drawPanel(spx1, ly1, spx2, ly2, 5 * s, speedFill, speedBorder, isFast and 1.5 or 1.1)
	setCol(isFast and C.goldDim or C.muted)
	glText("SPEED [F]", (spx1 + spx2) * 0.5, cy + 8 * s, 8.5 * s, "ocv")
	setCol(isPaused and C.amber or (isFast and C.gold or C.text))
	glText(speedLabel, (spx1 + spx2) * 0.5, cy - 7 * s, 12.2 * s, "ocvB")

	-- 7. Quit / Match Menu Button
	R.quitBtn = { qx1, ly1, qx2, ly2 }
	local quitHover = inRect(mx, my, R.quitBtn)
	drawPanel(qx1, ly1, qx2, ly2, 5 * s, (quitHover or S.quitModalOpen) and C.redHov or C.redBg, C.red, 1.3)
	setCol(C.text)
	glText("QUIT", (qx1 + qx2) * 0.5, cy, 11.6 * s, "ocvB")
end

local function fitLabel(value, maxWidth, fontSize)
	local label = stringGsub(tostring(value or ""), "[%c]", "")
	local getTextWidth = gl.GetTextWidth
	if not getTextWidth then
		return #label > 18 and stringSub(label, 1, 15) .. "..." or label
	end
	if getTextWidth(label) * fontSize <= maxWidth then return label end
	while #label > 0 and getTextWidth(label .. "...") * fontSize > maxWidth do
		local cut = #label
		while cut > 1 and stringByte(label, cut) >= 128 and stringByte(label, cut) < 192 do
			cut = cut - 1
		end
		label = stringSub(label, 1, cut - 1)
	end
	return label .. "..."
end

local function drawVersusStandings(mx, my, s)
	R.standings, R.sabotageBtn, R.resultsBtn, R.laneBtns = nil, nil, nil, {}
	if not isVersus() then return end
	local count = numParam("td_lane_count", 0)
	if count < 1 then return end
	local localLane = getLocalLane()
	local sabotage = numParam("td_sabotage", 0) == 1
	local x1, x2 = 14 * s, 318 * s
	local top = S.vsy - (S.vsx < 1230 * s and 74 or 12) * s
	local headerH = 34 * s
	local footerH = (sabotage and canControl()) and 60 * s or 26 * s
	-- Keep the final lane and sabotage control clear of the build dock and placement hint.
	local reserved = (canControl() and 190 or 12) * s
	local rowH = mathMin(34 * s, (top - reserved - headerH - footerH) / count)
	local bottom = top - headerH - count * rowH - footerH
	R.standings = { x1, bottom, x2, top }
	R.panels[#R.panels + 1] = R.standings
	drawPanel(x1, bottom, x2, top, 8 * s, C.bg, C.border, 1.3)
	setCol(C.cyan)
	glText("PLAYER LANES", x1 + 12 * s, top - 17 * s, 12 * s, "ovB")
	local state = strParam("td_state", "PREP")
	if state == "VICTORY" or state == "DRAW" then
		R.resultsBtn = { x2 - 82 * s, top - 30 * s, x2 - 10 * s, top - 4 * s }
		drawPanel(R.resultsBtn[1], R.resultsBtn[2], R.resultsBtn[3], R.resultsBtn[4], 4 * s,
			inRect(mx, my, R.resultsBtn) and C.bgCardHover or C.bgCard, C.cyan, 1)
		setCol(C.text)
		glText("RESULTS", x2 - 46 * s, top - 17 * s, 10 * s, "ocvB")
	else
		setCol(C.muted)
		local remaining = 0
		for lane = 1, count do
			if laneParam(lane, "lives", 0) > 0 then remaining = remaining + 1 end
		end
		glText(remaining .. " remaining", x2 - 12 * s, top - 17 * s, 10 * s, "orv")
	end

	local lanes = {}
	for lane = 1, count do lanes[lane] = lane end
	tableSort(lanes, function(a, b)
		local aliveA = laneParam(a, "eliminated_frame", -1) < 0 and laneParam(a, "lives", 0) > 0
		local aliveB = laneParam(b, "eliminated_frame", -1) < 0 and laneParam(b, "lives", 0) > 0
		if aliveA ~= aliveB then return aliveA end
		local pa, pb = laneParam(a, "placement", 0), laneParam(b, "placement", 0)
		if pa == 0 then pa = 100 end
		if pb == 0 then pb = 100 end
		if pa == pb then return a < b end
		return pa < pb
	end)
	for i = 1, #lanes do
		local lane = lanes[i]
		local lives = laneParam(lane, "lives", 0)
		local alive = laneParam(lane, "eliminated_frame", -1) < 0 and lives > 0
		local placement = laneParam(lane, "placement", 0)
		local y2 = top - headerH - (i - 1) * rowH
		local y1 = y2 - rowH + 2 * s
		local rect = { x1 + 8 * s, y1, x2 - 8 * s, y2 }
		if alive then R.laneBtns[#R.laneBtns + 1] = { rect[1], rect[2], rect[3], rect[4], lane } end
		local own = alive and lane == localLane
		local fill = own and C.cyanBg or (alive and inRect(mx, my, rect) and C.bgCardHover or C.bgCard)
		drawPanel(rect[1], rect[2], rect[3], rect[4], 4 * s, fill, own and C.cyan or C.borderSoft, 1)
		local cy = (y1 + y2) * 0.5
		setCol(own and C.cyan or (alive and C.text or C.muted))
		local suffix = lane == localLane and " (You)" or ""
		local name = fitLabel(laneName(lane), (lane == localLane and 101 or 139) * s, 12 * s)
		glText(name .. suffix, x1 + 17 * s, cy, 12 * s, "ovB")
		if not alive then
			glText(placement > 0 and ("Out · #" .. placement) or "Out", x2 - 16 * s, cy, 11 * s, "orvB")
		else
			local sx = x2 - 62 * s
			local incoming = laneParam(lane, "incoming", 0)
			if state == "WAVE_ACTIVE" then
				local enemies = laneParam(lane, "enemies", 0)
				if laneParam(lane, "waves_survived", 0) == numParam("td_wave", 0) then
					setCol(C.emerald)
					glLineWidth(2 * s)
					glBeginEnd(GL.LINE_STRIP, function()
						glVertex(sx - 42 * s, cy)
						glVertex(sx - 39 * s, cy - 3 * s)
						glVertex(sx - 33 * s, cy + 4 * s)
					end)
					glLineWidth(1)
					glText("Clear", sx, cy, 11 * s, "orvB")
				else
					setCol(C.text)
					glText(enemies .. (enemies == 1 and " enemy" or " enemies"), sx, cy, 11 * s, "orv")
				end
			elseif state == "PREP" then
				setCol(incoming > 0 and C.amber or C.muted)
				glText(incoming > 0 and ("+" .. incoming .. " incoming") or "Prep", sx, cy, 11 * s, "orv")
			end
			local color = lifeColor(lives)
			drawHeartGlyph(x2 - 43 * s, cy, 6 * s, color)
			setCol(color)
			glText(tostring(lives), x2 - 15 * s, cy, 11 * s, "orvB")
		end
	end

	if sabotage and canControl() then
		R.sabotageBtn = { x1 + 10 * s, bottom + 8 * s, x2 - 10 * s, bottom + 36 * s }
		local ready = strParam("td_state", "PREP") == "PREP" and laneParam(localLane, "sent", 0) == 0
		drawPanel(R.sabotageBtn[1], R.sabotageBtn[2], R.sabotageBtn[3], R.sabotageBtn[4], 4 * s,
			ready and (inRect(mx, my, R.sabotageBtn) and C.redHov or C.redBg) or C.bgCardDim,
			ready and C.red or C.borderSoft, 1)
		setCol(ready and C.text or C.muted)
		glText("SEND SABOTAGE", (x1 + x2) * 0.5, bottom + 22 * s, 11 * s, "ocvB")
	end
	setCol(C.muted)
	glText((state == "VICTORY" or state == "DRAW") and "Match over" or "Click a player to watch their lane",
		x1 + 12 * s, bottom + (sabotage and canControl() and 48 or 13) * s, 10 * s, "ov")
end

local function getSabotageTargets()
	local targets, own = {}, getLocalLane()
	for lane = 1, numParam("td_lane_count", 0) do
		if lane ~= own and laneParam(lane, "eliminated_frame", -1) < 0 and laneParam(lane, "lives", 0) > 0 then
			targets[#targets + 1] = lane
		end
	end
	return targets
end

local function selectSabotageTarget(delta)
	local targets = getSabotageTargets()
	if #targets == 0 then S.sabotageTarget = nil return end
	local index = 1
	for i = 1, #targets do
		if targets[i] == S.sabotageTarget then index = i break end
	end
	index = ((index - 1 + (delta or 0)) % #targets) + 1
	S.sabotageTarget = targets[index]
end

local function selectedSabotageGroup()
	return sabotageGroupById(S.sabotageGroup)
end

local function canPurchaseSabotage()
	local lane, target, group = getLocalLane(), S.sabotageTarget, selectedSabotageGroup()
	return canControl() and numParam("td_sabotage", 0) == 1
		and strParam("td_state", "PREP") == "PREP" and laneParam(lane, "sent", 0) == 0
		and target ~= nil and target ~= lane and laneParam(target, "eliminated_frame", -1) < 0
		and laneParam(target, "lives", 0) > 0 and laneParam(target, "incoming", 0) < 2
		and group ~= nil and getCurrentMetal() >= (tonumber(group.cost) or math.huge)
end

local function drawSabotageModal(mx, my, s)
	R.targetPrev, R.targetNext, R.groupBtns, R.purchaseBtn = nil, nil, {}, nil
	R.sabotageClose = nil
	if not S.sabotageOpen then return end
	selectSabotageTarget(0)
	if not selectedSabotageGroup() and S.sabotageGroups[1] then
		S.sabotageGroup = tostring(S.sabotageGroups[1].id)
	end
	setCol(C.scrim)
	glRect(0, 0, S.vsx, S.vsy)
	local w = 460 * s
	local h = (186 + #S.sabotageGroups * 34) * s
	local x1, x2 = (S.vsx - w) * 0.5, (S.vsx + w) * 0.5
	local y1, y2 = (S.vsy - h) * 0.5, (S.vsy + h) * 0.5
	drawPanel(x1, y1, x2, y2, 10 * s, C.bgDark, C.red, 1.8)
	setCol(C.text)
	glText("SEND SABOTAGE", x1 + 16 * s, y2 - 19 * s, 16 * s, "ovB")
	R.sabotageClose = { x2 - 42 * s, y2 - 34 * s, x2 - 12 * s, y2 - 8 * s }
	drawPanel(R.sabotageClose[1], R.sabotageClose[2], R.sabotageClose[3], R.sabotageClose[4], 4 * s, C.bgCard, C.borderSoft, 1)
	setCol(C.text)
	glText("X", x2 - 27 * s, y2 - 21 * s, 12 * s, "ocvB")
	local targetY = y2 - 62 * s
	R.targetPrev = { x1 + 14 * s, targetY - 13 * s, x1 + 42 * s, targetY + 13 * s }
	R.targetNext = { x2 - 42 * s, targetY - 13 * s, x2 - 14 * s, targetY + 13 * s }
	for i, rect in ipairs({ R.targetPrev, R.targetNext }) do
		drawPanel(rect[1], rect[2], rect[3], rect[4], 4 * s, C.bgCard, C.borderSoft, 1)
		setCol(C.text)
		glText(i == 1 and "<" or ">", (rect[1] + rect[3]) * 0.5, targetY, 13 * s, "ocvB")
	end
	local target = S.sabotageTarget
	local targetLabel = target and (laneName(target) .. " · " .. tostring(mathMax(0, 2 - laneParam(target, "incoming", 0))) .. " slots left") or "No surviving opponent"
	setCol(C.cyan)
	glText(fitLabel(targetLabel, w - 100 * s, 13 * s), (x1 + x2) * 0.5, targetY, 13 * s, "ocvB")
	setCol(C.muted)
	glText("Choose a group for wave " .. tostring(numParam("td_wave", 0) + 1), x1 + 16 * s, y2 - 89 * s, 11 * s, "ov")
	for i = 1, #S.sabotageGroups do
		local group = S.sabotageGroups[i]
		local gy2 = y2 - (101 + (i - 1) * 34) * s
		local rect = { x1 + 14 * s, gy2 - 29 * s, x2 - 14 * s, gy2 }
		R.groupBtns[#R.groupBtns + 1] = { rect[1], rect[2], rect[3], rect[4], tostring(group.id) }
		local selected = S.sabotageGroup == tostring(group.id)
		drawPanel(rect[1], rect[2], rect[3], rect[4], 4 * s, selected and C.cyanBg or C.bgCard, selected and C.cyan or C.borderSoft, 1)
		setCol(C.text)
		glText(tostring(group.count or 1) .. " x " .. tostring(group.name or group.defName or "Creep"),
			x1 + 24 * s, (rect[2] + rect[4]) * 0.5, 12 * s, "ovB")
		setCol(C.gold)
		glText(tostring(group.cost or 0) .. " M", x2 - 24 * s, (rect[2] + rect[4]) * 0.5, 12 * s, "orvB")
	end
	local group = selectedSabotageGroup()
	local remaining = getCurrentMetal() - (tonumber(group and group.cost) or 0)
	local sy = y1 + 63 * s
	setCol(remaining >= 0 and C.gold or C.red)
	glText("Metal after purchase: " .. tostring(remaining) .. " M", x1 + 16 * s, sy + 16 * s, 12 * s, "ovB")
	local ready = canPurchaseSabotage()
	R.purchaseBtn = { x1 + 14 * s, y1 + 12 * s, x2 - 14 * s, y1 + 46 * s }
	drawPanel(R.purchaseBtn[1], R.purchaseBtn[2], R.purchaseBtn[3], R.purchaseBtn[4], 5 * s,
		ready and (inRect(mx, my, R.purchaseBtn) and C.redHov or C.redBg) or C.bgCardDim, ready and C.red or C.borderSoft, 1.2)
	setCol(ready and C.text or C.muted)
	glText(ready and "PURCHASE AND SEND" or "UNAVAILABLE", (x1 + x2) * 0.5, y1 + 29 * s, 12 * s, "ocvB")
end

local function drawToastBanner(s)
	if S.toastMsg == "" or S.elapsed >= S.toastUntil then
		return
	end
	local rem = S.toastUntil - S.elapsed
	local alpha = (rem < 0.8) and mathMax(0, rem / 0.8) or 1.0

	local accent = C.emerald
	if S.toastKind == "leak" or S.toastKind == "defeat" then
		accent = C.red
	elseif S.toastKind == "warn" then
		accent = C.amber
	elseif S.toastKind == "victory" or S.toastKind == "rankup" or S.toastKind == "levelup" then
		accent = C.gold
	elseif S.toastKind == "emp" then
		accent = C.cyan
	elseif S.toastKind == "juno" then
		accent = C.magenta
	end

	local w = mathMax(320 * s, mathMin(560 * s, (#S.toastMsg * 7.6 + 44) * s))
	local h = 30 * s
	local x1 = mathFloor((S.vsx - w) * 0.5)
	local x2 = x1 + w
	local y2 = (R.topBar and R.topBar[2] or (S.vsy - 70 * s)) - 8 * s
	local y1 = y2 - h

	drawPanel(x1, y1, x2, y2, 6 * s, { C.bgDark[1], C.bgDark[2], C.bgDark[3], 0.90 * alpha }, { accent[1], accent[2], accent[3], 0.92 * alpha }, 1.4)
	setCol(C.text, alpha)
	glText(fitLabel(S.toastMsg, w - 20 * s, 12.5 * s), (x1 + x2) * 0.5, (y1 + y2) * 0.5, 12.5 * s, "ocvB")
end

-- Count actual counters on this team, including custom pack towers.
local function waveWarnings(domains)
	local counters = S.counters or {}
	local lines = {}
	for _,d in ipairs(domains) do
		local hint
		if d == "air" then
			hint = (counters.aa or 0) == 0 and "No anti-air built" or counters.aa .. " anti-air towers"
		elseif d == "stealth" then
			hint = (counters.sensors or 0) == 0 and "No detector - build one or use Juno" or counters.sensors .. " detectors"
		elseif d == "boss" then hint = "Boss - focus heavy fire"
		elseif d == "armored" then hint = "Armour - use heavy towers" end
		if hint then lines[#lines+1] = hint end
	end
	return lines
end

local function drawNextWaveCard(s)
	local nw = S.nextWave
	local w = 304 * s
	local x2 = S.vsx - 14 * s
	local x1 = x2 - w
	local y2 = S.vsy - (isVersus() and S.vsx < 1230 * s and 74 or 12) * s

	local entries = (nw and type(nw.entries) == "table") and nw.entries or {}
	local domains = (nw and type(nw.domains) == "table") and nw.domains or {}

	local warnings = waveWarnings(domains)
	local warnCol = C.amber
	for _,line in ipairs(warnings) do
		if stringSub(line,1,3) == "No " or stringSub(line,1,4) == "Boss" then warnCol = C.red end
	end

	local headerH = 54 * s
	local pillsH = (#domains > 0) and (26 * s) or 0
	local rowH = 34 * s
	for i = 1, #entries do
		if entries[i].children and entries[i].children ~= "" then rowH = 46 * s end
	end
	local rowsH = mathMax(1, #entries) * rowH
	local hintH = #warnings > 0 and (8 + 15*#warnings) * s or 0
	local h = headerH + pillsH + rowsH + hintH + 12 * s
	-- On short displays a full split-wave forecast can run into the inspector.
	local available = R.inspector and (y2 - R.inspector[4] - 8*s)
	if available and available < h then
		local scale = mathMax(0.6, available / h)
		s, rowH, h = s * scale, rowH * scale, h * scale
	end
	local y1 = y2 - h

	R.nextWave = { x1, y1, x2, y2 }
	R.panels[#R.panels + 1] = R.nextWave

	local cardBorder = (warnCol == C.red) and C.red or C.border
	drawPanel(x1, y1, x2, y2, 8 * s, C.bg, cardBorder, 1.3)

	-- Header
	local curY = y2 - 14 * s
	setCol(C.muted)
	glText("NEXT WAVE" .. (nw and nw.totalHp and ("   " .. formatCompactNum(nw.totalHp) .. " HP") or ""), x1 + 12 * s, curY, 10.2 * s, "ovB")

	if nw and nw.bountyTotal then
		setCol(C.gold)
		glText("+" .. tostring(nw.bountyTotal) .. " M bounty", x2 - 12 * s, curY, 10.5 * s, "orvB")
	end

	curY = curY - 22 * s
	if nw then
		local titleText = "Wave " .. tostring(nw.wave) .. ": " .. tostring(nw.title or "Incoming")
		setCol(C.text)
		glText(titleText, x1 + 12 * s, curY, 13.5 * s, "ovB")
	else
		setCol(C.gold)
		glText("Final Wave Active", x1 + 12 * s, curY, 13.5 * s, "ovB")
	end

	-- Domain Pills
	curY = curY - 14 * s
	if #domains > 0 then
		local px = x1 + 12 * s
		local pillH = 19 * s
		local py = curY - pillH
		for i = 1, #domains do
			local nextX = drawDomainPill(domains[i], px, py, pillH, s)
			px = nextX + 6 * s
			if px > x2 - 54 * s then
				break
			end
		end
		curY = py - 8 * s
	else
		curY = curY - 4 * s
	end

	-- Creep Rows
	if #entries == 0 then
		setCol(C.muted)
		glText("No further waves scheduled.", x1 + 12 * s, curY - 16 * s, 11.5 * s, "ov")
		curY = curY - rowH
	else
		for i = 1, #entries do
			local e = entries[i]
			local ry2 = curY
			local ry1 = ry2 - (rowH - 4 * s)
			local rcy = (ry1 + ry2) * 0.5
			drawPanel(x1 + 10 * s, ry1, x2 - 10 * s, ry2, 4 * s, C.bgDark, C.borderSoft, 1.0)

			local ud = UnitDefNames and e.defName and UnitDefNames[e.defName]
			local udID = ud and ud.id or 0
			local iconS = 24 * s
			drawUnitPic(udID, x1 + 14 * s, rcy - iconS * 0.5, x1 + 14 * s + iconS, rcy + iconS * 0.5, 1.0)

			setCol(C.cyan)
			glText("x" .. tostring(e.count or 1), x1 + 44 * s, rcy, 12.2 * s, "ovB")

			setCol(C.text)
			local splits = e.children and e.children ~= ""
			glText(tostring(e.name or e.defName or "Creep"), x1 + 78 * s, rcy + (splits and 7 * s or 0), 12.0 * s, "ov")
			if splits then
				setCol(C.gold)
				glText("Each > " .. e.children, x1 + 78 * s, rcy - 8 * s, 10 * s, "ov")
			end

			setCol(C.muted)
			glText(formatCompactNum(e.hp or 100) .. " HP", x2 - 16 * s, rcy, 11.2 * s, "orvB")

			curY = curY - rowH
		end
	end

	-- Tactical Counter Hint
	if #warnings > 0 then
		local hy2 = curY - 2 * s
		local hy1 = y1 + 8 * s
		drawPanel(x1 + 10 * s, hy1, x2 - 10 * s, hy2, 4 * s, { warnCol[1] * 0.25, warnCol[2] * 0.25, warnCol[3] * 0.25, 0.90 }, warnCol, 1.0)
		setCol(warnCol)
		for i,line in ipairs(warnings) do
			glText(line, (x1+x2)*.5, (hy1+hy2)*.5 + ((#warnings+1)*.5-i)*15*s, 10.5*s, "ocvB")
		end
	end
end

-- Keep the expensive final purchase separate from repeated Level Up clicks.
local function drawEvolutionCard(tower, x1, x2, y, s, uid, rank, evolved, metal, mx, my)
	local cost = uid and spGetUnitRulesParam(uid, "td_evolve_cost") or tower.evolveCost
	local ready = uid and rank >= MAX_RANK and not evolved and cost > 0
	local affordable = ready and metal >= cost
	local rect = { x1, y, x2, y + 60*s, uid }
	if affordable then R.evolveBtn = rect end
	local fill = affordable and (inRect(mx, my, rect) and C.emeraldHov or C.emeraldBg)
		or (evolved and C.goldBg or C.bgDark)
	local border = affordable and C.emerald or (evolved and C.gold or C.goldDim)
	drawPanel(x1, y, x2, rect[4], 5*s, fill, border, 1.3)

	local label = evolved and "EVOLVED" or ((ready and "EVOLVE [E]" or "Evolve at " .. MAX_RANK) .. "   " .. cost .. " M")
	local labelWidth = (gl.GetTextWidth and gl.GetTextWidth(label) or #label * 0.6) * 10.8*s
	setCol(C.gold)
	local title = evolved and tower.name or tower.evolutionName
	glText(fitLabel(title, x2-x1-24*s-labelWidth, 12*s), x1+8*s, y+47*s, 12*s, "ovB")
	setCol(ready and not affordable and C.red or (evolved and C.gold or C.text))
	glText(label, x2-8*s, y+47*s, 10.8*s, "orvB")
	local line1, line2 = wrapTextTwoLines(tower.evolutionDescription, 40)
	setCol(C.text)
	glText(line1, x1+8*s, y+(line2 and 28 or 21)*s, 10.8*s, "ov")
	if line2 then glText(line2, x1+8*s, y+13*s, 10.8*s, "ov") end
end

local function drawTowerTooltip(tower, anchorX, anchorY, s)
	local w = tower.evolutionName and 304*s or 264*s
	local counters = (type(tower.counters) == "table") and tower.counters or {}
	local line1, line2 = wrapTextTwoLines(tower.description or "", 38)
	local h = 92 * s + (line2 and (15 * s) or 0) + (#counters > 0 and (26 * s) or 0)

	if tower.evolutionName then h = h + 68*s end
	local x1 = mathFloor(anchorX - w * 0.5)
	if x1 < 14 * s then x1 = 14 * s end
	x1 = mathMax(14*s, mathMin(x1, S.vsx - 324*s - w))
	local x2 = x1 + w
	local y1 = anchorY + 10 * s
	local y2 = y1 + h

	drawPanel(x1, y1, x2, y2, 6 * s, C.bgDark, C.cyan, 1.4)

	if tower.evolutionName then
		drawEvolutionCard(tower, x1+12*s, x2-12*s, y1+10*s, s)
	end

	local curY = y2 - 16 * s
	setCol(C.text)
	glText(tostring(tower.name or tower.id), x1 + 12 * s, curY, 13.5 * s, "ovB")
	setCol(C.gold)
	glText(tostring(tower.cost or 0) .. " M", x2 - 12 * s, curY, 13.0 * s, "orvB")

	curY = curY - 19 * s
	local roleLabel = formatCategoryLabel(tower.category or "basic")
	local rangeStr = "Range: " .. tostring(tower.range or 450)
	if tower.isSensor or tower.id == "zzz_td_twr_sensor" then
		rangeStr = "True-Sight: " .. tostring((tower.detectorRadius and tower.detectorRadius > 0) and tower.detectorRadius or 650)
	end
	setCol(C.cyan)
	glText(roleLabel .. "  •  " .. rangeStr, x1 + 12 * s, curY, 11.2 * s, "ovB")

	curY = curY - 18 * s
	setCol(C.muted)
	glText(line1, x1 + 12 * s, curY, 10.8 * s, "ov")
	if line2 then
		curY = curY - 15 * s
		glText(line2, x1 + 12 * s, curY, 10.8 * s, "ov")
	end

	if #counters > 0 then
		curY = curY - 24 * s
		setCol(C.muted)
		glText("GOOD VS:", x1 + 12 * s, curY + 8 * s, 9.8 * s, "ovB")
		local px = x1 + 72 * s
		for i = 1, #counters do
			local nx = drawDomainPill(counters[i], px, curY - 1 * s, 18 * s, s)
			px = nx + 5 * s
			if px > x2 - 46 * s then
				break
			end
		end
	end
end

local function drawBuildDock(mx, my, s, metal, builderState)
	R.tabBtns = {}
	R.towerBtns = {}

	local activeTowers = S.towersByCategory[S.activeCategory] or {}
	local count = mathMin(9, #activeTowers)
	local cardW = 86 * s
	local cardH = 98 * s
	local gap = 8 * s
	local pad = 10 * s
	local tabH = 26 * s

	local minCardsW = mathMax(5, count) * cardW + mathMax(4, count - 1) * gap + pad * 2
	local maxAllowedW = S.vsx - 350 * s - 28 * s
	local w = mathMin(minCardsW, mathMax(460 * s, maxAllowedW))
	if count > 0 and (count * cardW + (count - 1) * gap + pad * 2) > w then
		cardW = mathFloor((w - pad * 2 - (count - 1) * gap) / count)
	end

	local h = tabH + cardH + pad * 2 + 8 * s
	local x1 = mathFloor((S.vsx - w) * 0.5)
	-- Keep clear of bottom-right tactical panel
	local tacticalLeft = S.vsx - 324 * s
	if x1 + w > tacticalLeft then
		x1 = mathMax(14 * s, tacticalLeft - w)
	end
	local x2 = x1 + w
	local y1 = 12 * s
	local y2 = y1 + h

	R.buildDock = { x1, y1, x2, y2 }
	R.panels[#R.panels + 1] = R.buildDock

	drawPanel(x1, y1, x2, y2, 8 * s, C.bg, C.border, 1.4)

	-- 1. Category Tabs Row
	local tx = x1 + pad
	local ty2 = y2 - 6 * s
	local ty1 = ty2 - tabH
	local numCats = #S.categories
	local tabGap = 6 * s
	local tabW = (numCats > 0) and mathMin(108 * s, (w - pad * 2 - (numCats - 1) * tabGap) / numCats) or 90 * s

	for i = 1, numCats do
		local cat = S.categories[i]
		local rect = { tx, ty1, tx + tabW, ty2 }
		R.tabBtns[#R.tabBtns + 1] = { rect[1], rect[2], rect[3], rect[4], cat }
		local isActive = (cat == S.activeCategory)
		local isHov = inRect(mx, my, rect)
		local fill = isActive and C.cyanBg or (isHov and C.bgCardHover or C.bgDark)
		local border = isActive and C.cyan or C.borderSoft
		drawPanel(rect[1], rect[2], rect[3], rect[4], 4 * s, fill, border, isActive and 1.4 or 1.0)
		setCol(isActive and C.text or C.muted)
		glText(formatCategoryLabel(cat), (rect[1] + rect[3]) * 0.5, (rect[2] + rect[4]) * 0.5, 11.4 * s, "ocvB")
		tx = tx + tabW + tabGap
	end

	-- 2. Tower Cards Row
	local cardsTotalW = count * cardW + mathMax(0, count - 1) * gap
	local cxStart = x1 + mathFloor((w - cardsTotalW) * 0.5)
	local cy1 = y1 + pad
	local cy2 = cy1 + cardH
	local hoveredTower = nil
	local hoveredAnchorX = 0

	for i = 1, count do
		local tower = activeTowers[i]
		local bx1 = cxStart + (i - 1) * (cardW + gap)
		local bx2 = bx1 + cardW
		local rect = { bx1, cy1, bx2, cy2 }
		local cost = tonumber(tower.cost) or 0
		local affordable = (metal >= cost)
		local isPlacing = (builderState.mode == "build" and builderState.tower and builderState.tower.id == tower.id)
		local isHov = inRect(mx, my, rect)

		R.towerBtns[#R.towerBtns + 1] = { bx1, cy1, bx2, cy2, tower, affordable }

		local fill = affordable and (isHov and C.bgCardHover or C.bgCard) or C.bgCardDim
		local border = isPlacing and C.emerald or (isHov and C.cyan or C.borderSoft)
		if isPlacing then
			fill = C.emeraldBg
		end
		drawPanel(bx1, cy1, bx2, cy2, 5 * s, fill, border, isPlacing and 2.2 or 1.1)

		-- BAR unitpic
		local picPad = 8 * s
		local picY2 = cy2 - 8 * s
		local picY1 = cy1 + 36 * s
		local udID = tonumber(tower.unitDefID) or 0
		if udID == 0 and UnitDefNames and UnitDefNames[tower.id] then
			udID = UnitDefNames[tower.id].id
		end
		drawUnitPic(udID, bx1 + picPad, picY1, bx2 - picPad, picY2, affordable and 1.0 or 0.42)

		-- Hotkey badge top-left
		drawPanel(bx1 + 3 * s, cy2 - 18 * s, bx1 + 18 * s, cy2 - 3 * s, 2 * s, C.bgDark, isPlacing and C.emerald or C.borderSoft, 1.0)
		setCol(isPlacing and C.emerald or C.text)
		glText(tostring(i), bx1 + 10.5 * s, cy2 - 10.5 * s, 10.0 * s, "ocvB")

		-- Short name
		local shortName = tostring(tower.name or tower.id)
		if #shortName > 13 then
			shortName = stringSub(shortName, 1, 12) .. "."
		end
		setCol(affordable and C.text or C.muted)
		glText(shortName, (bx1 + bx2) * 0.5, cy1 + 25 * s, 10.2 * s, "ocvB")

		-- Metal cost
		setCol(affordable and C.gold or C.red)
		glText(tostring(cost) .. " M", (bx1 + bx2) * 0.5, cy1 + 10 * s, 11.2 * s, "ocvB")

		if isHov then
			hoveredTower = tower
			hoveredAnchorX = (bx1 + bx2) * 0.5
		end
	end

	-- Placement hint badge above dock (hidden while hovering a tower tooltip so they never overlap)
	if not hoveredTower then
		if builderState.mode == "build" and builderState.tower then
			setCol(C.emerald)
			local row = builderState.row
			local hint = row and string.format("Build %d • %d M • %d M left", row.count, row.cost, math.floor(row.remaining))
				or "Click or drag a row • Shift repeat • RMB/Esc cancel"
			glText(tostring(builderState.tower.name) .. "  |  " .. hint, (x1 + x2) * 0.5, y2 + 12 * s, 11.5 * s, "ocvB")
		elseif builderState.mode == "ability" and builderState.ability then
			local abName = (builderState.ability == "emp") and "EMP Strike" or "Juno Pulse"
			setCol(C.cyan)
			glText("Targeting " .. abName .. "  [LMB Cast • RMB/Esc Cancel]", (x1 + x2) * 0.5, y2 + 12 * s, 11.5 * s, "ocvB")
		end
	else
		drawTowerTooltip(hoveredTower, hoveredAnchorX, y2, s)
	end
end

local targetModes = { "auto", "health", "mosthealth", "first", "last", "closest", "furthest" }
local targetLabels = { auto="Auto", health="Lowest health", mosthealth="Most health", first="First", last="Last", closest="Closest", furthest="Furthest" }

local function drawTacticalAndInspector(mx, my, s, metal, builderState)
	local w = 304 * s
	local x2 = S.vsx - 14 * s
	local x1 = x2 - w
	local y1 = 12 * s
	local h = 80 * s
	local y2 = y1 + h

	R.tactical = { x1, y1, x2, y2 }
	R.panels[#R.panels + 1] = R.tactical

	drawPanel(x1, y1, x2, y2, 8 * s, C.bg, C.border, 1.4)
	setCol(C.muted)
	glText("TACTICAL ABILITIES", x1 + 12 * s, y2 - 12 * s, 9.8 * s, "ovB")

	local frame = (spGetGameFrame and spGetGameFrame()) or 0
	local empReady = laneCooldown("emp")
	local empCdTotal = mathMax(1, numParam("td_emp_cooldown_frames", 1050))
	local empRem = mathMax(0, empReady - frame)
	local empIsReady = (empRem <= 0)

	local junoReady = laneCooldown("juno")
	local junoCdTotal = mathMax(1, numParam("td_juno_cooldown_frames", 750))
	local junoRem = mathMax(0, junoReady - frame)
	local junoIsReady = (junoRem <= 0)

	local btnY1 = y1 + 10 * s
	local btnY2 = y2 - 24 * s
	local btnGap = 10 * s
	local btnW = (w - 24 * s - btnGap) * 0.5

	-- EMP Strike [Q]
	local ex1 = x1 + 12 * s
	local ex2 = ex1 + btnW
	R.empBtn = { ex1, btnY1, ex2, btnY2 }
	local empHover = inRect(mx, my, R.empBtn)
	local empTargeting = (builderState.mode == "ability" and builderState.ability == "emp")
	local empFill = empIsReady and (empHover and C.cyanHov or C.cyanBg) or C.bgDark
	local empBorder = empTargeting and C.text or (empIsReady and C.cyan or C.borderSoft)
	drawPanel(ex1, btnY1, ex2, btnY2, 5 * s, empFill, empBorder, (empIsReady or empTargeting) and 1.6 or 1.0)
	if not empIsReady then
		local frac = 1.0 - mathMin(1.0, empRem / empCdTotal)
		setCol(C.cyan, 0.22)
		glRect(ex1 + 2, btnY1 + 2, ex1 + 2 + (btnW - 4) * frac, btnY2 - 2)
	end
	setCol(empIsReady and C.text or C.muted)
	glText("EMP STRIKE [Q]", (ex1 + ex2) * 0.5, (btnY1 + btnY2) * 0.5 + 8 * s, 11.2 * s, "ocvB")
	if empTargeting then
		setCol(C.cyan)
		glText("SELECT TARGET", (ex1 + ex2) * 0.5, (btnY1 + btnY2) * 0.5 - 8 * s, 10.2 * s, "ocvB")
	elseif empIsReady then
		setCol(C.cyan)
		glText("READY • STUN", (ex1 + ex2) * 0.5, (btnY1 + btnY2) * 0.5 - 8 * s, 10.2 * s, "ocvB")
	else
		setCol(C.muted)
		glText(stringFormat("%.1fs", empRem / SIM_FPS), (ex1 + ex2) * 0.5, (btnY1 + btnY2) * 0.5 - 8 * s, 11.2 * s, "ocvB")
	end

	-- Juno Pulse [W]
	local jx1 = ex2 + btnGap
	local jx2 = jx1 + btnW
	R.junoBtn = { jx1, btnY1, jx2, btnY2 }
	local junoHover = inRect(mx, my, R.junoBtn)
	local junoTargeting = (builderState.mode == "ability" and builderState.ability == "juno")
	local junoFill = junoIsReady and (junoHover and C.junoHov or C.junoBg) or C.bgDark
	local junoBorder = junoTargeting and C.gold or (junoIsReady and C.magenta or C.borderSoft)
	drawPanel(jx1, btnY1, jx2, btnY2, 5 * s, junoFill, junoBorder, (junoIsReady or junoTargeting) and 1.6 or 1.0)
	if not junoIsReady then
		local frac = 1.0 - mathMin(1.0, junoRem / junoCdTotal)
		setCol(C.magenta, 0.24)
		glRect(jx1 + 2, btnY1 + 2, jx1 + 2 + (btnW - 4) * frac, btnY2 - 2)
	end
	setCol(junoIsReady and C.text or C.muted)
	glText("JUNO PULSE [W]", (jx1 + jx2) * 0.5, (btnY1 + btnY2) * 0.5 + 8 * s, 11.2 * s, "ocvB")
	if junoTargeting then
		setCol(C.gold)
		glText("SELECT TARGET", (jx1 + jx2) * 0.5, (btnY1 + btnY2) * 0.5 - 8 * s, 10.2 * s, "ocvB")
	elseif junoIsReady then
		setCol(C.gold)
		glText("READY • REVEAL", (jx1 + jx2) * 0.5, (btnY1 + btnY2) * 0.5 - 8 * s, 10.2 * s, "ocvB")
	else
		setCol(C.muted)
		glText(stringFormat("%.1fs", junoRem / SIM_FPS), (jx1 + jx2) * 0.5, (btnY1 + btnY2) * 0.5 - 8 * s, 11.2 * s, "ocvB")
	end

	-- Selected Tower Inspector Panel (stacked directly above Tactical Abilities)
	R.inspector = nil
	R.targetBtn = nil
	R.levelUpBtn = nil
	R.evolveBtn = nil
	R.sellBtn = nil

	local ids, refund = selectedTowers()
	local uid = ids[1]
	if not uid then
		return
	end

	local towerId = spGetUnitRulesParam and spGetUnitRulesParam(uid, "td_tower_id")
	local catEntry = towerId and S.catalogById[tostring(towerId)] or nil
	local udID = spGetUnitDefID and spGetUnitDefID(uid) or (catEntry and catEntry.unitDefID) or 0
	local ud = udID > 0 and UnitDefs and UnitDefs[udID] or nil
	local towerName = (catEntry and catEntry.name) or (ud and ud.humanName) or tostring(towerId or "Tower")
	local category = (catEntry and catEntry.category) or "basic"

	local rank = mathFloor(tonumber(spGetUnitRulesParam and spGetUnitRulesParam(uid, "td_rank")) or 0)
	local evolved = spGetUnitRulesParam(uid, "td_evolved") == 1
	local evolution = catEntry and catEntry.evolutionName
	local sensor = catEntry and catEntry.isSensor
	local levelCost = mathFloor(tonumber(spGetUnitRulesParam and spGetUnitRulesParam(uid, "td_levelup_cost")) or 0)
	local sellRefund = mathFloor(tonumber(spGetUnitRulesParam and spGetUnitRulesParam(uid, "td_sell_refund")) or 0)
	local kills = mathFloor(tonumber(spGetUnitRulesParam and spGetUnitRulesParam(uid, "td_kills")) or 0)
	local dmgDealt = tonumber(spGetUnitRulesParam and spGetUnitRulesParam(uid, "td_damage_dealt")) or 0
	local exp = (spGetUnitExperience and spGetUnitExperience(uid)) or 0

	local armedIds, mode = {}, nil
	for _, id in ipairs(ids) do
		local entry = S.catalogById[spGetUnitRulesParam(id, "td_tower_id")]
		if not (entry and entry.isSensor) then
			armedIds[#armedIds+1] = id
			local current = spGetUnitRulesParam(id, "td_target_mode") or "auto"
			mode = mode and mode ~= current and "mixed" or current
		end
	end
	local targetHeight = mode and #ids <= 512 and 34*s or 0
	local ih = (#ids > 1 and 112 or (evolution and 274 or 206)) * s + targetHeight
	local iy1 = y2 + 8 * s
	local iy2 = iy1 + ih

	R.inspector = { x1, iy1, x2, iy2 }
	R.panels[#R.panels + 1] = R.inspector

	drawPanel(x1, iy1, x2, iy2, 8 * s, C.bg, C.goldDim, 1.4)

	if targetHeight > 0 then
		local b = { x1+12*s, iy1+9*s, x2-12*s, iy1+37*s, mode, tableConcat(armedIds, ",") }
		R.targetBtn = b
		drawPanel(b[1], b[2], b[3], b[4], 5*s, C.track, inRect(mx,my,b) and C.gold or C.border, 1.2)
		setCol(C.gold)
		glText("<", b[1]+16*s, iy1+23*s, 14*s, "ocvB")
		glText(">", b[3]-16*s, iy1+23*s, 14*s, "ocvB")
		setCol(C.text)
		glText("Target: " .. (targetLabels[mode] or "Mixed"), (x1+x2)/2, iy1+23*s, 12*s, "ocvB")
		iy1 = iy1 + targetHeight
	end

	if #ids > 1 then
		local key = saleKey(ids, refund)
		local tooMany = #ids > 512
		setCol(C.text)
		glText(#ids .. " towers selected", x1 + 12*s, iy2 - 18*s, 14*s, "ovB")
		setCol(C.gold)
		glText("Refund   +" .. refund .. " M", x1 + 12*s, iy2 - 40*s, 12*s, "ovB")
		local b = { x1+12*s, iy1+10*s, x2-12*s, iy1+50*s, key }
		if not tooMany then R.sellBtn = b end
		drawPanel(b[1], b[2], b[3], b[4], 5*s, armed(key) and C.redHov or C.redBg, C.red, 1.3)
		setCol(C.text)
		local label = tooMany and "Select up to 512 towers" or (armed(key) and "CONFIRM SALE [X]" or "SELL SELECTION [X]")
		glText(label, (x1+x2)/2, iy1+30*s, 12*s, "ocvB")
		return
	end

	-- Header: Unitpic + Name + Role
	local picS = 40 * s
	local picX1 = x1 + 12 * s
	local picY2 = iy2 - 10 * s
	local picY1 = picY2 - picS
	drawUnitPic(udID, picX1, picY1, picX1 + picS, picY2, 1.0)
	drawPanel(picX1, picY1, picX1 + picS, picY2, 0, nil, evolved and C.gold or C.borderSoft, 1.0)

	setCol(C.text)
	glText(fitLabel(evolved and evolution or towerName, w - 74*s, 14*s), picX1 + picS + 10 * s, picY2 - 12 * s, 14.0 * s, "ovB")
	setCol(C.muted)
	glText(formatCategoryLabel(category) .. " Tower", picX1 + picS + 10 * s, picY2 - 30 * s, 10.8 * s, "ov")

	-- Show both current and next-rank bonuses directly from the synced rules.
	local ry = picY1 - 18 * s
	setCol(C.gold)
	glText("RANK " .. tostring(rank) .. " / " .. tostring(MAX_RANK), x1 + 12 * s, ry, 12.2 * s, "ovB")
	setCol(C.emerald)
	local stat = sensor and "detector_radius" or "dmg_mult"
	local current = spGetUnitRulesParam(uid, "td_" .. stat) or (sensor and catEntry.detectorRadius or 1)
	local upcoming = spGetUnitRulesParam(uid, "td_next_" .. stat)
	local fmt = sensor and "%.0f" or "%.2fx"
	local bonus = (sensor and "Sight  " or "DMG  ") .. stringFormat(fmt, current)
	if rank < MAX_RANK and upcoming then bonus = bonus .. "   Next " .. stringFormat(fmt, upcoming) end
	glText(bonus, x2 - 12 * s, ry, 12.2 * s, "orvB")

	-- XP Progress Bar
	local xpY2 = ry - 11 * s
	local xpY1 = xpY2 - 14 * s
	local xpX1 = x1 + 12 * s
	local xpX2 = x2 - 12 * s
	drawPanel(xpX1, xpY1, xpX2, xpY2, 3 * s, C.track, C.borderSoft, 1.0)

	local xpFrac = 1.0
	local xpLabel = "MAX RANK"
	if sensor and rank < MAX_RANK then
		xpFrac, xpLabel = rank / MAX_RANK, "UPGRADE WITH METAL"
	elseif rank < MAX_RANK then
		local curFloor = RANK_THRESHOLDS[rank] or 0
		local nextTarget = RANK_THRESHOLDS[rank + 1] or (curFloor + 0.5)
		local span = mathMax(0.01, nextTarget - curFloor)
		xpFrac = mathMax(0, mathMin(1, (exp - curFloor) / span))
		xpLabel = stringFormat("XP %d%%", mathFloor(xpFrac * 100 + 0.5))
	end
	if xpFrac > 0.01 then
		local barCol = (rank >= MAX_RANK) and C.gold or C.cyan
		setCol(barCol, 0.85)
		glRect(xpX1 + 2, xpY1 + 2, xpX1 + 2 + (xpX2 - xpX1 - 4) * xpFrac, xpY2 - 2)
	end
	setCol(C.text)
	glText(xpLabel, (xpX1 + xpX2) * 0.5, (xpY1 + xpY2) * 0.5, 9.8 * s, "ocvB")

	-- Support towers reveal stealth instead of dealing damage.
	local statY = xpY1 - 18 * s
	if sensor then
		setCol(C.cyan)
		glText("True-sight reveals stealth inside the ring", x1+12*s, statY, 11.2*s, "ov")
	else
		setCol(C.muted)
		glText("Kills: ", x1 + 12 * s, statY, 11.2 * s, "ov")
		setCol(C.text)
		glText(tostring(kills), x1 + 48 * s, statY, 11.8 * s, "ovB")
		setCol(C.muted)
		glText("Damage: ", x1 + 132 * s, statY, 11.2 * s, "ov")
		setCol(C.text)
		glText(formatCompactNum(dmgDealt), x2 - 12 * s, statY, 11.8 * s, "orvB")
		local baseline = spGetUnitRulesParam(uid, "td_wave_start_damage") or 0
		setCol(C.muted)
		glText("W" .. numParam("td_wave", 0) .. " damage  " .. formatCompactNum(mathMax(0, dmgDealt - baseline)),
			x2-12*s, statY-19*s, 10.8*s, "orv")
	end

	local invested = spGetUnitRulesParam(uid, "td_invested_metal") or 0
	setCol(C.muted)
	glText("Invested  " .. invested .. " M", x1+12*s, statY-19*s, 10.8*s, "ov")
	if evolution then
		drawEvolutionCard(catEntry, x1+12*s, x2-12*s, iy1+56*s, s, uid, rank, evolved, metal, mx, my)
	end

	-- Action Buttons: Force Level Up [U] and Sell [X]
	local actY1 = iy1 + 10 * s
	local actY2 = actY1 + 36 * s
	local lvlW = (w - 24 * s - 8 * s) * 0.58
	local sellW = (w - 24 * s - 8 * s) - lvlW

	local lx1 = x1 + 12 * s
	local lx2 = lx1 + lvlW
	local canLvl = rank < MAX_RANK and levelCost > 0 and metal >= levelCost
	R.levelUpBtn = { lx1, actY1, lx2, actY2, uid, canLvl }
	local lvlHover = inRect(mx, my, R.levelUpBtn)
	local lvlFill = canLvl and (lvlHover and C.emeraldHov or C.emeraldBg) or C.bgCardDim
	local lvlBorder = (rank >= MAX_RANK) and C.goldDim or (canLvl and C.emerald or C.borderSoft)
	drawPanel(lx1, actY1, lx2, actY2, 5 * s, lvlFill, lvlBorder, canLvl and 1.4 or 1.0)
	if rank >= MAX_RANK then
		setCol(C.gold)
		glText("MAX RANK", (lx1 + lx2) * 0.5, (actY1 + actY2) * 0.5, 11.5 * s, "ocvB")
	else
		setCol(canLvl and C.text or C.muted)
		glText("LEVEL UP [U]", (lx1 + lx2) * 0.5, (actY1 + actY2) * 0.5 + 7 * s, 10.6 * s, "ocvB")
		setCol(canLvl and C.gold or C.red)
		glText(tostring(levelCost) .. " M", (lx1 + lx2) * 0.5, (actY1 + actY2) * 0.5 - 7 * s, 10.8 * s, "ocvB")
	end

	local sx1 = lx2 + 8 * s
	local sx2 = sx1 + sellW
	R.sellBtn = { sx1, actY1, sx2, actY2, saleKey(ids, refund) }
	local sellHover = inRect(mx, my, R.sellBtn)
	drawPanel(sx1, actY1, sx2, actY2, 5 * s, sellHover and C.redHov or C.redBg, C.red, 1.3)
	setCol(C.text)
	glText("SELL [X]", (sx1 + sx2) * 0.5, (actY1 + actY2) * 0.5 + 7 * s, 10.6 * s, "ocvB")
	setCol(C.gold)
	glText("+" .. tostring(sellRefund) .. " M", (sx1 + sx2) * 0.5, (actY1 + actY2) * 0.5 - 7 * s, 10.8 * s, "ocvB")
end

local function drawVersusGameOverModal(mx, my, s)
	local state = strParam("td_state", "PREP")
	if (state ~= "VICTORY" and state ~= "DRAW") or S.modalDismissed then return end
	local count = numParam("td_lane_count", 0)
	if count < 1 then return end
	local winner = numParam("td_winner_lane", 0)
	local own = getLocalLane()
	local accent = winner == 0 and C.cyan or (winner == own and C.gold or C.text)
	setCol(C.scrim)
	glRect(0, 0, S.vsx, S.vsy)
	s = mathMin(s, (S.vsy - 24) / (150 + 38 * count))
	local w, h = 510 * s, (150 + 38 * count) * s
	local x1, x2 = (S.vsx - w) * 0.5, (S.vsx + w) * 0.5
	local y1, y2 = (S.vsy - h) * 0.5, (S.vsy + h) * 0.5
	R.gameOverModal = { x1, y1, x2, y2 }
	R.panels[#R.panels + 1] = R.gameOverModal
	drawPanel(x1, y1, x2, y2, 12 * s, C.bgDark, accent, 2)
	setCol(accent)
	local title = winner == 0 and "TIED FOR FIRST" or (winner == own and "YOU WIN" or "MATCH COMPLETE")
	glText(title, (x1 + x2) * 0.5, y2 - 24 * s, 20 * s, "ocvB")
	setCol(C.muted)
	local subtitle = winner == 0 and "The final lanes fell together." or (laneName(winner) .. " wins")
	glText(fitLabel(subtitle, w - 40 * s, 13 * s), (x1 + x2) * 0.5, y2 - 47 * s, 13 * s, "ocv")
	local lanes = {}
	for lane = 1, count do lanes[lane] = lane end
	tableSort(lanes, function(a, b)
		local pa, pb = laneParam(a, "placement", 99), laneParam(b, "placement", 99)
		if pa == pb then return a < b end
		return pa < pb
	end)
	for i = 1, count do
		local lane = lanes[i]
		local cy = y2 - (77 + (i - 1) * 38) * s
		drawPanel(x1 + 16 * s, cy - 15 * s, x2 - 16 * s, cy + 15 * s, 4 * s,
			lane == own and C.cyanBg or C.bgCard, lane == winner and C.goldDim or C.borderSoft, 1)
		setCol(C.gold)
		glText("#" .. tostring(laneParam(lane, "placement", 0)), x1 + 26 * s, cy, 13 * s, "ovB")
		setCol(C.text)
		glText(fitLabel(laneName(lane), 165 * s, 13 * s), x1 + 62 * s, cy, 13 * s, "ovB")
		setCol(C.muted)
		glText(laneParam(lane, "leaks", 0) .. " leaks", x2-125*s,cy,11*s,"orv")
		glText(tostring(laneParam(lane, "waves_survived", 0)) .. " waves", x2 - 28 * s, cy, 12 * s, "orv")
	end
	local mid = (x1 + x2) * 0.5
	R.dismissBtn = { x1 + 16 * s, y1 + 12 * s, mid - 5 * s, y1 + 44 * s }
	R.gameOverQuitBtn = { mid + 5 * s, y1 + 12 * s, x2 - 16 * s, y1 + 44 * s }
	for i, rect in ipairs({ R.dismissBtn, R.gameOverQuitBtn }) do
		drawPanel(rect[1], rect[2], rect[3], rect[4], 5 * s, inRect(mx, my, rect) and C.bgCardHover or C.bgCard,
			i == 1 and C.cyan or C.red, 1.2)
		setCol(C.text)
		glText(i == 1 and "Inspect Arena" or "Quit Match", (rect[1] + rect[3]) * 0.5, (rect[2] + rect[4]) * 0.5, 12 * s, "ocvB")
	end
end

local function drawResignModal(mx, my, s)
	R.resignConfirmBtn, R.resignCancelBtn = nil, nil
	if not S.resignModalOpen then return end
	setCol(C.scrim)
	glRect(0, 0, S.vsx, S.vsy)
	local x1, x2 = (S.vsx - 440 * s) * 0.5, (S.vsx + 440 * s) * 0.5
	local y1, y2 = (S.vsy - 150 * s) * 0.5, (S.vsy + 150 * s) * 0.5
	drawPanel(x1, y1, x2, y2, 10 * s, C.bgDark, C.red, 1.8)
	setCol(C.red)
	glText("RESIGN YOUR LANE?", (x1 + x2) * 0.5, y2 - 26 * s, 16 * s, "ocvB")
	setCol(C.text)
	glText("Your lane will be eliminated. You can keep watching.", (x1 + x2) * 0.5, y2 - 55 * s, 12 * s, "ocv")
	local mid = (x1 + x2) * 0.5
	R.resignCancelBtn = { x1 + 16 * s, y1 + 12 * s, mid - 5 * s, y1 + 44 * s }
	R.resignConfirmBtn = { mid + 5 * s, y1 + 12 * s, x2 - 16 * s, y1 + 44 * s }
	for i, rect in ipairs({ R.resignCancelBtn, R.resignConfirmBtn }) do
		drawPanel(rect[1], rect[2], rect[3], rect[4], 5 * s,
			inRect(mx, my, rect) and C.bgCardHover or C.bgCard, i == 1 and C.borderSoft or C.red, 1.2)
		setCol(C.text)
		glText(i == 1 and "Cancel" or "Confirm Resignation", (rect[1] + rect[3]) * 0.5, (rect[2] + rect[4]) * 0.5, 12 * s, "ocvB")
	end
end

local function drawGameOverModal(mx, my, s)
	R.gameOverModal = nil
	R.dismissBtn = nil
	R.gameOverQuitBtn = nil
	if isVersus() then
		drawVersusGameOverModal(mx, my, s)
		return
	end

	local st = strParam("td_state", "PREP")
	if (st ~= "VICTORY" and st ~= "DEFEAT") or S.modalDismissed then
		return
	end

	-- Full-screen dim scrim
	setCol(C.scrim)
	glRect(0, 0, S.vsx, S.vsy)

	s = mathMin(s, (S.vsx-24)/610, (S.vsy-24)/474)
	local w = 610 * s
	local h = 474 * s
	local x1 = mathFloor((S.vsx - w) * 0.5)
	local x2 = x1 + w
	local y1 = mathFloor((S.vsy - h) * 0.5)
	local y2 = y1 + h

	R.gameOverModal = { x1, y1, x2, y2 }
	R.panels[#R.panels + 1] = R.gameOverModal

	local isVictory = (st == "VICTORY")
	local accent = isVictory and C.gold or C.red
	drawPanel(x1, y1, x2, y2, 12 * s, C.bgDark, accent, 2.2)

	-- Title
	setCol(accent)
	glText(isVictory and "VICTORY" or "DEFEAT", (x1 + x2) * 0.5, y2 - 36 * s, 28 * s, "ocvB")

	local curWave = numParam("td_wave", 0)
	local totalWaves = numParam("td_total_waves", 30)
	local survived = isVictory and curWave or mathMax(0, curWave - 1)
	local subtitle = isVictory
		and ("Cleared all " .. tostring(totalWaves > 0 and totalWaves or curWave) .. " waves!")
		or ("Defenses breached on Wave " .. tostring(curWave))
	setCol(C.muted)
	glText(subtitle, (x1 + x2) * 0.5, y2 - 66 * s, 13.5 * s, "ocv")

	-- Divider
	setCol(accent, 0.45)
	glRect(x1 + 28 * s, y2 - 84 * s, x2 - 28 * s, y2 - 82 * s)

	local raw = strParam("td_recap","")
	if raw ~= S.recapRaw then
		S.recapRaw = raw
		S.recap = raw ~= "" and decodeJson(raw) or nil
	end
	local recap = S.recap or {}
	local secs = recap.seconds or 0
	local stats = {
		{"WAVES CLEARED",survived,C.cyan},
		{"KILLS",numParam("td_stats_kills",0),C.emerald},
		{"LEAKS",numParam("td_stats_leaks",0),C.red},
		{"LIVES LEFT",numParam("td_lives",0),C.text},
		{"GAME TIME",stringFormat("%d:%02d",mathFloor(secs/60),secs%60),C.gold},
	}
	for i,item in ipairs(stats) do
		local x = x1+(84+(i-1)*110)*s
		setCol(C.muted)
		glText(item[1],x,y2-105*s,10*s,"ocvB")
		setCol(item[3])
		glText(tostring(item[2]),x,y2-128*s,19*s,"ocvB")
	end
	local left, right = x1+28*s, x2-28*s
	local leaks = recap.leaks or ""
	drawPanel(left,y2-184*s,right,y2-148*s,5*s,C.bgCard,C.borderSoft,1)
	setCol(leaks == "" and C.emerald or C.amber)
	local breach = leaks == "" and "No leaks on the final wave" or ("Wave " .. curWave .. " leaks    " .. leaks)
	glText(fitLabel(breach,w-80*s,12*s),left+12*s,y2-166*s,12*s,"ovB")
	setCol(C.text)
	glText("Top tower types by damage",left,y2-207*s,14*s,"ovB")
	setCol(C.muted)
	glText("Includes sold towers",right,y2-207*s,11*s,"orv")
	local columns = {10,158,202,272,326,430,544}
	for i,label in ipairs({"TOWER","BUILT","KILLS","DAMAGE","SHARE","DMG/TOWER/WAVE","DMG/METAL/WAVE"}) do
		glText(label,left+columns[i]*s,y2-229*s,9*s,i==1 and "ovB" or "orvB")
	end
	local rows = recap.leaders or {}
	if #rows == 0 then glText("No tower damage recorded",left+10*s,y2-260*s,12*s,"ov") end
	for i,row in ipairs(rows) do
		local y = y2-(253+(i-1)*29)*s
		local tower = S.catalogById[row[1]]
		drawPanel(left,y-13*s,right,y+13*s,3*s,C.bgCard,C.borderSoft,1)
		setCol(C.cyan,.25)
		glRect(left,y-13*s,left+(right-left)*row[4]/recap.totalDamage,y-10*s)
		setCol(C.text)
		glText(fitLabel(tower and tower.name or row[1],105*s,12*s),left+10*s,y,12*s,"ovB")
		local perTower = row[5] > 0 and formatCompactNum(row[4]/row[5]) or "-"
		local perMetal = row[6] > 0 and stringFormat("%.2f",row[4]/row[6]) or "-"
		local share = stringFormat("%.1f%%",100*row[4]/recap.totalDamage)
		for k,value in ipairs({row[2],row[3],formatCompactNum(row[4]),share,perTower,perMetal}) do
			glText(tostring(value),left+columns[k+1]*s,y,12*s,"orv")
		end
	end
	setCol(C.gold)
	glText(stringFormat("%d towers built     /     %d metal earned     /     %d left",
		numParam("td_stats_towers_built",0),numParam("td_stats_total_metal_earned",0),recap.metal or 0),
		(x1+x2)*.5,y2-388*s,13*s,"ocvB")

	-- Bottom Action Row: Inspect Arena + Quit Match
	local btnGap = 12 * s
	local btnW = (w - 56 * s - btnGap) * 0.5
	local by1 = y1 + 18 * s
	local by2 = by1 + 36 * s

	local bx1 = x1 + 28 * s
	local bx2 = bx1 + btnW
	R.dismissBtn = { bx1, by1, bx2, by2 }
	local hov = inRect(mx, my, R.dismissBtn)
	drawPanel(bx1, by1, bx2, by2, 6 * s, hov and C.bgCardHover or C.bgCard, accent, 1.4)
	setCol(C.text)
	glText("Inspect Arena", (bx1 + bx2) * 0.5, (by1 + by2) * 0.5, 13.0 * s, "ocvB")

	local qx1 = bx2 + btnGap
	local qx2 = x2 - 28 * s
	R.gameOverQuitBtn = { qx1, by1, qx2, by2 }
	local qhov = inRect(mx, my, R.gameOverQuitBtn)
	drawPanel(qx1, by1, qx2, by2, 6 * s, qhov and C.redHov or C.redBg, C.red, 1.6)
	setCol(C.text)
	glText("Quit Match", (qx1 + qx2) * 0.5, (by1 + by2) * 0.5, 13.5 * s, "ocvB")
end

local function drawQuitModal(mx, my, s)
	R.quitModal = nil
	R.quitResumeBtn = nil
	R.quitSettingsBtn = nil
	R.quitConfirmBtn = nil

	if not S.quitModalOpen then
		return
	end

	-- Full-screen dim scrim
	setCol(C.scrim)
	glRect(0, 0, S.vsx, S.vsy)

	local w = 340 * s
	local h = 258 * s
	local x1 = mathFloor((S.vsx - w) * 0.5)
	local x2 = x1 + w
	local y1 = mathFloor((S.vsy - h) * 0.5)
	local y2 = y1 + h

	R.quitModal = { x1, y1, x2, y2 }
	R.panels[#R.panels + 1] = R.quitModal

	drawPanel(x1, y1, x2, y2, 10 * s, C.bgDark, C.border, 1.8)
	setCol(C.red, 0.80)
	glRect(x1 + 18 * s, y2 - 2.5 * s, x2 - 18 * s, y2)

	setCol(C.text)
	glText("MATCH MENU", (x1 + x2) * 0.5, y2 - 30 * s, 20 * s, "ocvB")
	setCol(C.muted)
	glText("Tower Defense", (x1 + x2) * 0.5, y2 - 52 * s, 11.5 * s, "ocv")

	setCol(C.borderSoft, 0.70)
	glRect(x1 + 26 * s, y2 - 68 * s, x2 - 26 * s, y2 - 66.5 * s)

	local bx1 = x1 + 26 * s
	local bx2 = x2 - 26 * s
	local btnH = 42 * s
	local gap = 12 * s

	-- 1. Resume Match
	local rY2 = y2 - 84 * s
	local rY1 = rY2 - btnH
	R.quitResumeBtn = { bx1, rY1, bx2, rY2 }
	local rHov = inRect(mx, my, R.quitResumeBtn)
	drawPanel(bx1, rY1, bx2, rY2, 6 * s, rHov and C.emeraldHov or C.emeraldBg, C.emerald, 1.4)
	setCol(C.text)
	glText("Resume Match  [Esc]", (bx1 + bx2) * 0.5, (rY1 + rY2) * 0.5, 13.5 * s, "ocvB")

	-- 2. Game Settings
	local sY2 = rY1 - gap
	local sY1 = sY2 - btnH
	R.quitSettingsBtn = { bx1, sY1, bx2, sY2 }
	local sHov = inRect(mx, my, R.quitSettingsBtn)
	drawPanel(bx1, sY1, bx2, sY2, 6 * s, sHov and C.bgCardHover or C.bgCard, C.cyan, 1.3)
	setCol(C.text)
	glText("Game Settings", (bx1 + bx2) * 0.5, (sY1 + sY2) * 0.5, 13.5 * s, "ocvB")

	-- 3. Quit Game
	local qY2 = sY1 - gap
	local qY1 = qY2 - btnH
	R.quitConfirmBtn = { bx1, qY1, bx2, qY2 }
	local qHov = inRect(mx, my, R.quitConfirmBtn)
	drawPanel(bx1, qY1, bx2, qY2, 6 * s, qHov and C.redHov or C.redBg, C.red, 1.6)
	setCol(C.text)
	glText("Quit Game", (bx1 + bx2) * 0.5, (qY1 + qY2) * 0.5, 13.8 * s, "ocvB")
end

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

	drawTopBar(mx, my, s, metal)
	drawVersusStandings(mx, my, s)
	drawToastBanner(s)
	if canControl() then
		drawBuildDock(mx, my, s, metal, builderState)
		drawTacticalAndInspector(mx, my, s, metal, builderState)
	else
		R.buildDock, R.tactical, R.inspector, R.targetBtn = nil, nil, nil, nil
		R.tabBtns, R.towerBtns = {}, {}
		R.empBtn, R.junoBtn, R.levelUpBtn, R.evolveBtn, R.sellBtn = nil, nil, nil, nil, nil
	end
	drawNextWaveCard(s)
	drawGameOverModal(mx, my, s)
	drawSabotageModal(mx, my, s)
	drawResignModal(mx, my, s)
	drawQuitModal(mx, my, s)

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
				selectSabotageTarget(-1)
			elseif inRect(mx, my, R.targetNext) then
				selectSabotageTarget(1)
			elseif inRect(mx, my, R.purchaseBtn) then
				if canPurchaseSabotage() and spSendLuaRulesMsg then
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
			for i, mode in ipairs(targetModes) do
				if mode == b[5] then nextMode = targetModes[(i-1+step) % #targetModes + 1] end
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
