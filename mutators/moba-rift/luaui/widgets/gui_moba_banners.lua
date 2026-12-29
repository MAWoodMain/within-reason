function widget:GetInfo()
	return {
		name = "MOBA Banners & Respawn Overlay",
		desc = "Displays timed objective/event banners (MobaBanner + RulesParam fallback) and Commander respawn countdown overlay.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = 10,
		enabled = true,
	}
end

--------------------------------------------------------------------------------
-- Localized Spring & Lua APIs
--------------------------------------------------------------------------------
local spGetGameFrame = Spring.GetGameFrame
local spGetGameRulesParam = Spring.GetGameRulesParam
local spGetTeamRulesParam = Spring.GetTeamRulesParam
local spGetLocalTeamID = Spring.GetLocalTeamID
local spGetSpectatingState = Spring.GetSpectatingState
local spGetModOptions = Spring.GetModOptions
local spGetViewGeometry = Spring.GetViewGeometry
local spGetTimer = Spring.GetTimer
local spDiffTimers = Spring.DiffTimers

local glColor = gl.Color
local glRect = gl.Rect
local glText = gl.Text
local glBeginEnd = gl.BeginEnd
local glVertex = gl.Vertex
local glLineWidth = gl.LineWidth

local GL_QUADS = GL.QUADS
local GL_POLYGON = GL.POLYGON
local GL_LINE_LOOP = GL.LINE_LOOP
local GL_TRIANGLES = GL.TRIANGLES

local mathMax = math.max
local mathMin = math.min
local mathCeil = math.ceil
local mathSin = math.sin
local stringFormat = string.format
local stringUpper = string.upper

--------------------------------------------------------------------------------
-- Constants
--------------------------------------------------------------------------------
local SIM_FPS = 30
local BANNER_DURATION = 4.5
local BANNER_FADE_IN = 0.28
local BANNER_FADE_OUT = 0.50
local POLL_INTERVAL = 0.30
local DEDUP_WINDOW = 2.5

local COL_BG = { 0.035, 0.052, 0.092, 0.92 }
local COL_BLUE = { 0.231, 0.510, 0.965, 1.0 }
local COL_RED = { 0.937, 0.267, 0.267, 1.0 }
local COL_VOID = { 0.659, 0.333, 0.969, 1.0 }
local COL_GOLD = { 0.961, 0.620, 0.043, 1.0 }
local COL_CRIMSON_DARK = { 0.140, 0.025, 0.035, 0.92 }
local COL_TEXT = { 0.973, 0.980, 0.988, 1.0 }
local COL_MUTED = { 0.720, 0.770, 0.840, 1.0 }

local SIDE_NAMES = {
	[0] = "BLUE",
	[1] = "RED",
}

local LANE_NAMES = {
	top = "TOP",
	mid = "MID",
	bot = "BOT",
}

local INHIB_KEYS = {
	{ side = 0, lane = "top", key = "moba_inhib_0_top" },
	{ side = 0, lane = "mid", key = "moba_inhib_0_mid" },
	{ side = 0, lane = "bot", key = "moba_inhib_0_bot" },
	{ side = 1, lane = "top", key = "moba_inhib_1_top" },
	{ side = 1, lane = "mid", key = "moba_inhib_1_mid" },
	{ side = 1, lane = "bot", key = "moba_inhib_1_bot" },
}

--------------------------------------------------------------------------------
-- State
--------------------------------------------------------------------------------
local vsx, vsy = 0, 0
local uiScale = 1
local startTimer

local bannerQueue = {}
local activeBanner = nil
local lastBannerKeyTime = {}
local matchEnded = false

local pollAccum = 0
local prevState = {
	initialized = false,
	inhib = {},
	blueDrakes = 0,
	redDrakes = 0,
	blueSoul = 0,
	redSoul = 0,
	blueBaronUntil = 0,
	redBaronUntil = 0,
	blueTurrets = 0,
	redTurrets = 0,
	heraldAlive = 0,
}

local trackedRespawnEnd = 0
local trackedRespawnTotal = 0

local function getNow()
	if startTimer then
		return spDiffTimers(spGetTimer(), startTimer)
	end
	return (spGetGameFrame() or 0) / SIM_FPS
end

local function isMobaMode()
	local opts = spGetModOptions and spGetModOptions() or {}
	return tostring(opts.moba_mode or "") == "1"
end

local function numParam(key, defaultVal)
	local v = spGetGameRulesParam(key)
	if v == nil then
		return defaultVal or 0
	end
	return tonumber(v) or (defaultVal or 0)
end

local function accentForBanner(kind, side)
	if kind == "baron" or kind == "herald" then
		return COL_VOID
	end
	if kind == "drake" or kind == "levelup" then
		return COL_GOLD
	end
	if side == 0 then
		return COL_BLUE
	elseif side == 1 then
		return COL_RED
	end
	return COL_GOLD
end

local function queueBanner(kind, title, subtitle, side, dedupKey)
	if matchEnded then return end
	if kind == "victory" then
		-- Never delay the result behind the last team fight or a tower fall.
		matchEnded = true
		activeBanner, bannerQueue = nil, {}
	end
	local now = getNow()
	kind = tostring(kind or "info")
	title = stringUpper(tostring(title or ""))
	subtitle = tostring(subtitle or "")
	side = tonumber(side)
	if side ~= 0 and side ~= 1 then
		side = -1
	end

	local key = dedupKey or (kind .. ":" .. title)
	if lastBannerKeyTime[key] and (now - lastBannerKeyTime[key]) < DEDUP_WINDOW then
		return
	end
	lastBannerKeyTime[key] = now

	-- Limit queue growth on reconnect/rapid events
	if #bannerQueue >= 6 then
		table.remove(bannerQueue, 1)
	end

	bannerQueue[#bannerQueue + 1] = {
		kind = kind,
		title = title,
		subtitle = subtitle,
		side = side,
		accent = accentForBanner(kind, side),
		startTime = nil,
		duration = (kind == "victory") and 8.0 or ((kind == "levelup") and 2.8 or BANNER_DURATION),
	}
end

local function OnMobaBanner(kind, title, subtitle, side)
	local dedupKey
	if kind == "inhibitor" then
		dedupKey = "inhibitor:" .. stringUpper(tostring(title or ""))
	elseif kind == "drake" then
		dedupKey = "drake:" .. tostring(side or -1)
	elseif kind == "baron" then
		dedupKey = "baron:" .. tostring(side or -1)
	elseif kind == "turret" then
		-- Suppress the generic polling fallback for this side while preserving
		-- separate detailed banners if two different towers fall together.
		local fallbackKey = "turret:" .. tostring(side or -1)
		lastBannerKeyTime[fallbackKey] = getNow()
		dedupKey = fallbackKey .. ":" .. stringUpper(tostring(title or ""))
	elseif kind == "herald" then
		dedupKey = "herald"
	elseif kind == "levelup" then
		dedupKey = "levelup:" .. stringUpper(tostring(title or ""))
	end
	queueBanner(kind, title, subtitle, side, dedupKey)
end

--------------------------------------------------------------------------------
-- Fallback RulesParam Polling (reconnect / reload resilience)
--------------------------------------------------------------------------------
local function pollGameRulesParams(curFrame)
	if numParam("moba_active", 0) ~= 1 then
		return
	end

	local blueDrakes = numParam("moba_blue_drakes", 0)
	local redDrakes = numParam("moba_red_drakes", 0)
	local blueSoul = numParam("moba_blue_soul", 0)
	local redSoul = numParam("moba_red_soul", 0)
	local blueBaronUntil = numParam("moba_blue_baron_until", 0)
	local redBaronUntil = numParam("moba_red_baron_until", 0)
	local blueTurrets = numParam("moba_blue_turrets", 0)
	local redTurrets = numParam("moba_red_turrets", 0)
	local heraldAlive = numParam("moba_herald_alive", 0)

	local isSpec = Spring.GetSpectatingState and select(1, Spring.GetSpectatingState()) == true
	local myTeamID = (not isSpec) and (Spring.GetMyTeamID and Spring.GetMyTeamID() or (Spring.GetLocalTeamID and Spring.GetLocalTeamID())) or nil
	local myLevel = (myTeamID and myTeamID >= 0 and Spring.GetTeamRulesParam)
		and (tonumber(Spring.GetTeamRulesParam(myTeamID, "moba_com_level") or 1) or 1)
		or 1

	if not prevState.initialized then
		prevState.initialized = true
		prevState.blueDrakes = blueDrakes
		prevState.redDrakes = redDrakes
		prevState.blueSoul = blueSoul
		prevState.redSoul = redSoul
		prevState.blueBaronUntil = blueBaronUntil
		prevState.redBaronUntil = redBaronUntil
		prevState.blueTurrets = blueTurrets
		prevState.redTurrets = redTurrets
		prevState.heraldAlive = heraldAlive
		prevState.myLevel = myLevel
		for i = 1, #INHIB_KEYS do
			local info = INHIB_KEYS[i]
			prevState.inhib[info.key] = numParam(info.key, 0)
		end
		return
	end

	-- Local Commander personal level-up banner (only for YOU, never spamming from other players/bots)
	if not isSpec and myTeamID and myTeamID >= 0 then
		local prevLvl = prevState.myLevel or 1
		if myLevel > prevLvl then
			local sub = (myLevel == 4)
				and "D-Gun Ultimate [R] Unlocked · Commander Tier 4"
				or ("Commander Evolved to Tier " .. tostring(myLevel))
			queueBanner(
				"levelup",
				"LEVEL " .. tostring(myLevel) .. " REACHED!",
				sub,
				-1,
				"levelup:self:" .. tostring(myLevel)
			)
		end
		prevState.myLevel = myLevel
	end

	-- Inhibitors
	for i = 1, #INHIB_KEYS do
		local info = INHIB_KEYS[i]
		local val = numParam(info.key, 0)
		local old = prevState.inhib[info.key] or 0
		if old == 0 and val > curFrame then
			local title = SIDE_NAMES[info.side] .. " " .. LANE_NAMES[info.lane] .. " INHIBITOR DESTROYED"
			local attackerSide = (info.side == 0) and 1 or 0
			local remaining = mathCeil((val - curFrame) / SIM_FPS)
			queueBanner(
				"inhibitor",
				title,
				stringFormat("Super Minions Deploying · Respawns in %d:%02d", math.floor(remaining / 60), remaining % 60),
				attackerSide,
				"inhibitor:" .. title
			)
		elseif old > 0 and val == 0 then
			local title = SIDE_NAMES[info.side] .. " " .. LANE_NAMES[info.lane] .. " INHIBITOR RESPAWNED"
			queueBanner("inhibitor", title, "Lane fortified against super minions", info.side, "inhibitor:" .. title)
		end
		prevState.inhib[info.key] = val
	end

	-- Drakes & Souls
	if blueSoul == 1 and prevState.blueSoul == 0 then
		queueBanner("drake", "BLUE TEAM CLAIMED DRAGON SOUL", "Permanent elemental empowerment unlocked", 0, "drake:0")
	elseif blueDrakes > prevState.blueDrakes then
		queueBanner("drake", "BLUE TEAM SLAIN THE DRAKE", "Stacks: " .. tostring(blueDrakes) .. " / 4", 0, "drake:0")
	end
	if redSoul == 1 and prevState.redSoul == 0 then
		queueBanner("drake", "RED TEAM CLAIMED DRAGON SOUL", "Permanent elemental empowerment unlocked", 1, "drake:1")
	elseif redDrakes > prevState.redDrakes then
		queueBanner("drake", "RED TEAM SLAIN THE DRAKE", "Stacks: " .. tostring(redDrakes) .. " / 4", 1, "drake:1")
	end

	-- Baron Nashor
	if blueBaronUntil > curFrame and blueBaronUntil > prevState.blueBaronUntil + SIM_FPS then
		queueBanner("baron", "BLUE TEAM SLAIN BARON NASHOR", "Hand of Baron active for allied waves", 0, "baron:0")
	end
	if redBaronUntil > curFrame and redBaronUntil > prevState.redBaronUntil + SIM_FPS then
		queueBanner("baron", "RED TEAM SLAIN BARON NASHOR", "Hand of Baron active for allied waves", 1, "baron:1")
	end

	-- Rift Herald (only before Baron phase cutoff)
	if prevState.heraldAlive == 1 and heraldAlive == 0 and curFrame < (1175 * SIM_FPS) then
		queueBanner("herald", "RIFT HERALD SLAIN", "Lane siege pressure unlocked", -1, "herald")
	end

	-- Turrets
	if blueTurrets > prevState.blueTurrets then
		queueBanner("turret", "BLUE TEAM DESTROYED A TURRET", "Turrets destroyed: " .. tostring(blueTurrets), 0, "turret:0")
	end
	if redTurrets > prevState.redTurrets then
		queueBanner("turret", "RED TEAM DESTROYED A TURRET", "Turrets destroyed: " .. tostring(redTurrets), 1, "turret:1")
	end

	prevState.blueDrakes = blueDrakes
	prevState.redDrakes = redDrakes
	prevState.blueSoul = blueSoul
	prevState.redSoul = redSoul
	prevState.blueBaronUntil = blueBaronUntil
	prevState.redBaronUntil = redBaronUntil
	prevState.blueTurrets = blueTurrets
	prevState.redTurrets = redTurrets
	prevState.heraldAlive = heraldAlive
end

--------------------------------------------------------------------------------
-- Drawing Primitives
--------------------------------------------------------------------------------
local function drawChamferPoly(x1, y1, x2, y2, cut)
	glVertex(x1 + cut, y1)
	glVertex(x2 - cut, y1)
	glVertex(x2, y1 + cut)
	glVertex(x2, y2 - cut)
	glVertex(x2 - cut, y2)
	glVertex(x1 + cut, y2)
	glVertex(x1, y2 - cut)
	glVertex(x1, y1 + cut)
end

local function drawEmblem(kind, cx, cy, r, col, alpha)
	glColor(col[1], col[2], col[3], alpha)
	if kind == "baron" or kind == "herald" then
		-- Void Crown / Horned Diamond
		glBeginEnd(GL_QUADS, function()
			glVertex(cx, cy + r)
			glVertex(cx + r * 0.88, cy)
			glVertex(cx, cy - r)
			glVertex(cx - r * 0.88, cy)
		end)
		glColor(0.05, 0.03, 0.09, alpha)
		glBeginEnd(GL_QUADS, function()
			glVertex(cx, cy + r * 0.42)
			glVertex(cx + r * 0.38, cy)
			glVertex(cx, cy - r * 0.42)
			glVertex(cx - r * 0.38, cy)
		end)
	elseif kind == "inhibitor" then
		-- Hex Shield / Core
		glBeginEnd(GL_POLYGON, function()
			glVertex(cx, cy + r)
			glVertex(cx + r * 0.86, cy + r * 0.42)
			glVertex(cx + r * 0.86, cy - r * 0.42)
			glVertex(cx, cy - r)
			glVertex(cx - r * 0.86, cy - r * 0.42)
			glVertex(cx - r * 0.86, cy + r * 0.42)
		end)
		glColor(0.04, 0.05, 0.09, alpha)
		glBeginEnd(GL_TRIANGLES, function()
			glVertex(cx, cy + r * 0.48)
			glVertex(cx + r * 0.42, cy - r * 0.35)
			glVertex(cx - r * 0.42, cy - r * 0.35)
		end)
	elseif kind == "levelup" then
		-- Double upward royal-gold evolution chevron emblem
		local hw = r * 0.88
		local thick = r * 0.28
		local function drawChevron(cyOff)
			glBeginEnd(GL_QUADS, function()
				glVertex(cx, cy + cyOff + r * 0.42)
				glVertex(cx + hw, cy + cyOff - r * 0.24)
				glVertex(cx + hw, cy + cyOff - r * 0.24 - thick)
				glVertex(cx, cy + cyOff + r * 0.42 - thick)
			end)
			glBeginEnd(GL_QUADS, function()
				glVertex(cx, cy + cyOff + r * 0.42)
				glVertex(cx - hw, cy + cyOff - r * 0.24)
				glVertex(cx - hw, cy + cyOff - r * 0.24 - thick)
				glVertex(cx, cy + cyOff + r * 0.42 - thick)
			end)
		end
		drawChevron(r * 0.30)
		glColor(0.984, 0.749, 0.141, 0.85 * alpha)
		drawChevron(-r * 0.24)
	else
		-- Clean Hextech Diamond
		glBeginEnd(GL_QUADS, function()
			glVertex(cx, cy + r)
			glVertex(cx + r * 0.85, cy)
			glVertex(cx, cy - r)
			glVertex(cx - r * 0.85, cy)
		end)
	end
end

local function drawActiveBanner(b, now, s)
	local elapsed = now - b.startTime
	local alpha = 1.0
	local slideY = 0
	if elapsed < BANNER_FADE_IN then
		local t = mathMax(0, elapsed / BANNER_FADE_IN)
		alpha = t
		slideY = (1.0 - t) * 14 * s
	elseif elapsed > (b.duration - BANNER_FADE_OUT) then
		local t = mathMax(0, (b.duration - elapsed) / BANNER_FADE_OUT)
		alpha = t
		slideY = -(1.0 - t) * 8 * s
	end

	local bw = 468 * s
	local bh = 58 * s
	local cut = 11 * s
	local cx = vsx * 0.5
	local centerY = vsy * 0.745
	local cy = centerY + slideY
	local x1 = cx - bw * 0.5
	local x2 = cx + bw * 0.5
	local y1 = cy - bh * 0.5
	local y2 = cy + bh * 0.5
	local ac = b.accent

	-- Soft side accent wash behind banner
	glBeginEnd(GL_QUADS, function()
		glColor(ac[1], ac[2], ac[3], 0.0)
		glVertex(x1 - 40 * s, y1 - 3 * s)
		glVertex(x1 - 40 * s, y2 + 3 * s)
		glColor(ac[1], ac[2], ac[3], 0.24 * alpha)
		glVertex(cx, y2 + 3 * s)
		glVertex(cx, y1 - 3 * s)

		glColor(ac[1], ac[2], ac[3], 0.24 * alpha)
		glVertex(cx, y1 - 3 * s)
		glVertex(cx, y2 + 3 * s)
		glColor(ac[1], ac[2], ac[3], 0.0)
		glVertex(x2 + 40 * s, y2 + 3 * s)
		glVertex(x2 + 40 * s, y1 - 3 * s)
	end)

	-- Chamfered Obsidian Body
	glColor(COL_BG[1], COL_BG[2], COL_BG[3], COL_BG[4] * alpha)
	glBeginEnd(GL_POLYGON, drawChamferPoly, x1, y1, x2, y2, cut)

	-- Colored border outline
	glColor(ac[1], ac[2], ac[3], 0.85 * alpha)
	glLineWidth(1.5)
	glBeginEnd(GL_LINE_LOOP, drawChamferPoly, x1, y1, x2, y2, cut)
	glLineWidth(1)

	-- Bold edge rails
	glColor(ac[1], ac[2], ac[3], 0.95 * alpha)
	glRect(x1 + 3 * s, y1 + cut, x1 + 7 * s, y2 - cut)
	glRect(x2 - 7 * s, y1 + cut, x2 - 3 * s, y2 - cut)

	if b.kind == "levelup" then
		glColor(0.984, 0.749, 0.141, 0.58 * alpha)
		glRect(x1 + cut, y2 - 3.5 * s, x2 - cut, y2 - 2.0 * s)
	end

	-- Emblem on left
	drawEmblem(b.kind, x1 + 34 * s, cy, 13 * s, ac, alpha)

	-- Title & Subtitle
	glColor(COL_TEXT[1], COL_TEXT[2], COL_TEXT[3], alpha)
	glText(b.title, cx + 10 * s, cy + (b.subtitle ~= "" and 7 * s or 0), 14.5 * s, "cvo")
	if b.subtitle ~= "" then
		glColor(COL_MUTED[1], COL_MUTED[2], COL_MUTED[3], 0.92 * alpha)
		glText(b.subtitle, cx + 10 * s, cy - 11.5 * s, 9.8 * s, "cvo")
	end

	-- Bottom lifetime progress bar
	local frac = mathMax(0, mathMin(1, 1.0 - (elapsed / b.duration)))
	local barL = x1 + cut
	local barR = x2 - cut
	glColor(ac[1], ac[2], ac[3], 0.85 * alpha)
	glRect(barL, y1 + 1.5 * s, barL + (barR - barL) * frac, y1 + 4.0 * s)
end

local function drawRespawnOverlay(curFrame, respawnFrame, now, s)
	local remFrames = respawnFrame - curFrame
	if remFrames <= 0 then
		return
	end
	if respawnFrame ~= trackedRespawnEnd then
		trackedRespawnEnd = respawnFrame
		trackedRespawnTotal = mathMax(remFrames, 15 * SIM_FPS)
	end
	if remFrames > trackedRespawnTotal then
		trackedRespawnTotal = remFrames
	end

	local remSec = mathCeil(remFrames / SIM_FPS)
	local progress = mathMax(0, mathMin(1, remFrames / trackedRespawnTotal))
	local pulse = 0.5 + 0.5 * mathSin(now * 4.5)

	-- Non-blocking subtle crimson edge vignette
	local vigH = vsy * 0.08
	local vigA = 0.11 + 0.05 * pulse
	glBeginEnd(GL_QUADS, function()
		glColor(0.85, 0.08, 0.12, vigA)
		glVertex(0, 0)
		glVertex(vsx, 0)
		glColor(0.85, 0.08, 0.12, 0.0)
		glVertex(vsx, vigH)
		glVertex(0, vigH)

		glColor(0.85, 0.08, 0.12, vigA * 0.75)
		glVertex(0, vsy)
		glVertex(vsx, vsy)
		glColor(0.85, 0.08, 0.12, 0.0)
		glVertex(vsx, vsy - vigH)
		glVertex(0, vsy - vigH)
	end)

	-- Crisp lower-center respawn panel
	local pw = 396 * s
	local ph = 64 * s
	local cut = 9 * s
	local cx = vsx * 0.5
	local cy = vsy * 0.185
	local x1 = cx - pw * 0.5
	local x2 = cx + pw * 0.5
	local y1 = cy - ph * 0.5
	local y2 = cy + ph * 0.5

	glColor(COL_CRIMSON_DARK[1], COL_CRIMSON_DARK[2], COL_CRIMSON_DARK[3], COL_CRIMSON_DARK[4])
	glBeginEnd(GL_POLYGON, drawChamferPoly, x1, y1, x2, y2, cut)

	glColor(COL_RED[1], COL_RED[2], COL_RED[3], 0.72 + 0.25 * pulse)
	glLineWidth(1.6)
	glBeginEnd(GL_LINE_LOOP, drawChamferPoly, x1, y1, x2, y2, cut)
	glLineWidth(1)

	-- Left & right crimson accent brackets
	glColor(COL_RED[1], COL_RED[2], COL_RED[3], 0.95)
	glRect(x1 + 3 * s, y1 + cut, x1 + 6 * s, y2 - cut)
	glRect(x2 - 6 * s, y1 + cut, x2 - 3 * s, y2 - cut)

	glColor(1.0, 0.42, 0.42, 1.0)
	glText("COMMANDER FALLEN", cx, cy + 12 * s, 14.5 * s, "cvo")

	glColor(COL_TEXT[1], COL_TEXT[2], COL_TEXT[3], 0.95)
	glText(stringFormat("Respawning at Fountain in %ds", remSec), cx, cy - 5 * s, 10.8 * s, "cvo")

	-- Animated draining progress bar
	local bx1 = x1 + 22 * s
	local bx2 = x2 - 22 * s
	local by1 = y1 + 8 * s
	local by2 = y1 + 14 * s
	glColor(0.25, 0.06, 0.08, 0.95)
	glRect(bx1, by1, bx2, by2)
	glColor(COL_RED[1], COL_RED[2], COL_RED[3], 0.95)
	glRect(bx1, by1, bx1 + (bx2 - bx1) * progress, by2)
end

--------------------------------------------------------------------------------
-- Widget Callins
--------------------------------------------------------------------------------
local function updateGeometry()
	vsx, vsy = spGetViewGeometry()
	if not vsx or not vsy or vsx <= 0 or vsy <= 0 then
		uiScale = 1
		return
	end
	uiScale = mathMax(0.75, mathMin(1.45, vsy / 720))
end

function widget:Initialize()
	if not isMobaMode() then
		widgetHandler:RemoveWidget(self)
		return
	end
	startTimer = spGetTimer()
	updateGeometry()
	if widgetHandler.RegisterGlobal then
		widgetHandler:RegisterGlobal("MobaBanner", OnMobaBanner)
	end
end

function widget:Shutdown()
	if widgetHandler.DeregisterGlobal then
		widgetHandler:DeregisterGlobal("MobaBanner")
	end
end

function widget:ViewResize()
	updateGeometry()
end

function widget:Update(dt)
	local now = getNow()
	pollAccum = pollAccum + (dt or 0)
	if pollAccum >= POLL_INTERVAL then
		pollAccum = 0
		pollGameRulesParams(spGetGameFrame() or 0)
	end

	-- Advance banner queue
	if activeBanner then
		if (now - activeBanner.startTime) >= activeBanner.duration then
			activeBanner = nil
		end
	end
	if not activeBanner and #bannerQueue > 0 then
		activeBanner = table.remove(bannerQueue, 1)
		activeBanner.startTime = now
	end
end

function widget:DrawScreen()
	if not vsx or not vsy or vsx <= 0 or vsy <= 0 or (Spring.IsGUIHidden and Spring.IsGUIHidden()) then
		return
	end

	local curFrame = spGetGameFrame() or 0
	local now = getNow()
	local s = uiScale

	if activeBanner and activeBanner.startTime then
		drawActiveBanner(activeBanner, now, s)
	end

	local isSpec = select(1, spGetSpectatingState())
	if not isSpec and not matchEnded then
		local myTeamID = spGetLocalTeamID()
		if myTeamID and myTeamID >= 0 then
			local respawnFrame = tonumber(spGetTeamRulesParam(myTeamID, "moba_respawn_frame") or 0) or 0
			if respawnFrame > curFrame then
				drawRespawnOverlay(curFrame, respawnFrame, now, s)
			else
				trackedRespawnEnd = 0
			end
		end
	end

	glColor(1, 1, 1, 1)
	glLineWidth(1)
end
