function widget:GetInfo()
	return {
		name = "MOBA Top Scoreboard & Objective Bar",
		desc = "Hextech-styled top scoreboard, wave clock, objective timers, K/D/A + CS, and active buff pills for BAR MOBA Mode.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = 5,
		enabled = true,
	}
end

--------------------------------------------------------------------------------
-- Localized Spring & Lua APIs
--------------------------------------------------------------------------------
local spGetGameFrame = Spring.GetGameFrame
local spGetGameRulesParam = Spring.GetGameRulesParam
local spGetTeamRulesParam = Spring.GetTeamRulesParam
local spGetLocalTeamID = Spring.GetLocalTeamID or Spring.GetMyTeamID
local spGetSpectatingState = Spring.GetSpectatingState
local spGetTeamResources = Spring.GetTeamResources
local spGetModOptions = Spring.GetModOptions
local spGetConfigFloat = Spring.GetConfigFloat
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

local mathMax = math.max
local mathMin = math.min
local mathFloor = math.floor
local mathCeil = math.ceil
local mathSin = math.sin
local stringFormat = string.format
local stringUpper = string.upper
local stringSub = string.sub

--------------------------------------------------------------------------------
-- Constants & Palette (Hextech Dark)
--------------------------------------------------------------------------------
local SIM_FPS = 30
local HERALD_CUTOFF_FRAME = 1200 * SIM_FPS -- 20:00 mark switches Herald slot to Baron
local BARON_BUFF_DURATION_FRAMES = 180 * SIM_FPS -- nominal 3:00 bar normalization

local COL_BG = { 0.035, 0.055, 0.095, 0.90 }
local COL_BG_DARK = { 0.020, 0.032, 0.060, 0.94 }
local COL_BORDER_GOLD = { 0.784, 0.620, 0.302, 0.68 }
local COL_BORDER_SLATE = { 0.255, 0.340, 0.455, 0.55 }
local COL_BLUE = { 0.231, 0.510, 0.965, 1.0 }
local COL_BLUE_BRIGHT = { 0.450, 0.700, 1.000, 1.0 }
local COL_BLUE_TINT = { 0.145, 0.320, 0.650, 0.20 }
local COL_RED = { 0.937, 0.267, 0.267, 1.0 }
local COL_RED_BRIGHT = { 1.000, 0.480, 0.460, 1.0 }
local COL_RED_TINT = { 0.650, 0.130, 0.140, 0.20 }
local COL_VOID = { 0.659, 0.333, 0.969, 1.0 }
local COL_GOLD = { 0.961, 0.620, 0.043, 1.0 }
local COL_GOLD_BRIGHT = { 0.984, 0.749, 0.141, 1.0 }
local COL_MANA_DARK = { 0.024, 0.052, 0.105, 0.92 }
local COL_MANA_DEEP = { 0.145, 0.388, 0.922, 0.92 } -- #2563eb
local COL_MANA_BRIGHT = { 0.220, 0.741, 0.973, 0.95 } -- #38bdf8
local COL_MANA_SHEEN = { 0.490, 0.827, 0.988, 0.45 }
local COL_AMBER_BG = { 0.160, 0.105, 0.035, 0.90 }
local COL_LEVEL_BADGE_BG = { 0.175, 0.120, 0.032, 0.96 }
local COL_XP_TRACK = { 0.118, 0.161, 0.231, 0.95 }
local COL_VOID_BG = { 0.115, 0.055, 0.175, 0.90 }
local COL_RED_BUFF = { 0.960, 0.310, 0.220, 1.0 }
local COL_BLUE_BUFF = { 0.220, 0.741, 0.973, 1.0 }
local COL_TEXT = { 0.973, 0.980, 0.988, 1.0 }
local COL_MUTED = { 0.580, 0.639, 0.722, 1.0 }
local COL_PIP_EMPTY = { 0.180, 0.235, 0.320, 0.75 }

local ELEMENT_STYLE = {
	infernal = { color = { 0.976, 0.451, 0.086, 1.0 }, tag = "INF" },
	fire     = { color = { 0.976, 0.451, 0.086, 1.0 }, tag = "INF" },
	mountain = { color = { 0.851, 0.525, 0.165, 1.0 }, tag = "MTN" },
	earth    = { color = { 0.851, 0.525, 0.165, 1.0 }, tag = "MTN" },
	ocean    = { color = { 0.024, 0.714, 0.831, 1.0 }, tag = "OCN" },
	water    = { color = { 0.024, 0.714, 0.831, 1.0 }, tag = "OCN" },
	cloud    = { color = { 0.886, 0.910, 0.941, 1.0 }, tag = "CLD" },
	air      = { color = { 0.886, 0.910, 0.941, 1.0 }, tag = "CLD" },
	hextech  = { color = { 0.220, 0.741, 0.973, 1.0 }, tag = "HEX" },
	chemtech = { color = { 0.518, 0.800, 0.086, 1.0 }, tag = "CHM" },
}

--------------------------------------------------------------------------------
-- State
--------------------------------------------------------------------------------
local vsx, vsy = 0, 0
local uiScale = 1
local startTimer
local mobaEnabled = false
local elapsedSinceInit = 0
local topBarCheckAccum = 0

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

local function teamNumParam(teamID, key, defaultVal)
	if not teamID or teamID < 0 then
		return defaultVal or 0
	end
	local v = spGetTeamRulesParam(teamID, key)
	if v == nil then
		return defaultVal or 0
	end
	return tonumber(v) or (defaultVal or 0)
end

local function formatClock(seconds)
	-- A live buff or an upcoming spawn always has at least one frame left.
	local total = mathCeil(mathMax(0, seconds))
	local mins = mathFloor(total / 60)
	local secs = total % 60
	return stringFormat("%d:%02d", mins, secs)
end

local function formatClockPad(seconds)
	if seconds < 0 then
		seconds = 0
	end
	local total = mathFloor(seconds + 0.0001)
	local mins = mathFloor(total / 60)
	local secs = total % 60
	return stringFormat("%02d:%02d", mins, secs)
end

local function getElementStyle(elemName)
	if type(elemName) == "string" and elemName ~= "" then
		local key = string.lower(elemName)
		if ELEMENT_STYLE[key] then
			return ELEMENT_STYLE[key]
		end
		return { color = COL_GOLD, tag = stringUpper(stringSub(key, 1, 3)) }
	end
	return { color = COL_GOLD, tag = "DRK" }
end

--------------------------------------------------------------------------------
-- OpenGL Primitives
--------------------------------------------------------------------------------
local function setCol(c, alphaOverride)
	glColor(c[1], c[2], c[3], alphaOverride or c[4] or 1)
end

local function drawChamferPoly(x1, y1, x2, y2, cutBL, cutBR, cutTL, cutTR)
	glVertex(x1 + cutBL, y1)
	glVertex(x2 - cutBR, y1)
	if cutBR > 0 then
		glVertex(x2, y1 + cutBR)
	end
	glVertex(x2, y2 - cutTR)
	if cutTR > 0 then
		glVertex(x2 - cutTR, y2)
	end
	glVertex(x1 + cutTL, y2)
	if cutTL > 0 then
		glVertex(x1, y2 - cutTL)
	end
	if cutBL > 0 then
		glVertex(x1, y1 + cutBL)
	end
end

local function drawChamferBox(x1, y1, x2, y2, cutBL, cutBR, cutTL, cutTR, fillCol, borderCol, lineW)
	cutBL = cutBL or 0
	cutBR = cutBR or 0
	cutTL = cutTL or 0
	cutTR = cutTR or 0
	if fillCol then
		setCol(fillCol)
		glBeginEnd(GL_POLYGON, drawChamferPoly, x1, y1, x2, y2, cutBL, cutBR, cutTL, cutTR)
	end
	if borderCol then
		setCol(borderCol)
		glLineWidth(lineW or 1)
		glBeginEnd(GL_LINE_LOOP, drawChamferPoly, x1, y1, x2, y2, cutBL, cutBR, cutTL, cutTR)
		glLineWidth(1)
	end
end

local function drawDiamond(cx, cy, r, fillCol, borderCol, lineW)
	if fillCol then
		setCol(fillCol)
		glBeginEnd(GL_QUADS, function()
			glVertex(cx, cy + r)
			glVertex(cx + r, cy)
			glVertex(cx, cy - r)
			glVertex(cx - r, cy)
		end)
	end
	if borderCol then
		setCol(borderCol)
		glLineWidth(lineW or 1)
		glBeginEnd(GL_LINE_LOOP, function()
			glVertex(cx, cy + r)
			glVertex(cx + r, cy)
			glVertex(cx, cy - r)
			glVertex(cx - r, cy)
		end)
		glLineWidth(1)
	end
end

local function drawTurretGlyph(cx, cy, r, col)
	setCol(col)
	glBeginEnd(GL_QUADS, function()
		-- Base plinth
		glVertex(cx - r * 0.72, cy - r * 0.85)
		glVertex(cx + r * 0.72, cy - r * 0.85)
		glVertex(cx + r * 0.56, cy - r * 0.45)
		glVertex(cx - r * 0.56, cy - r * 0.45)
		-- Shaft
		glVertex(cx - r * 0.42, cy - r * 0.45)
		glVertex(cx + r * 0.42, cy - r * 0.45)
		glVertex(cx + r * 0.34, cy + r * 0.38)
		glVertex(cx - r * 0.34, cy + r * 0.38)
		-- Crown
		glVertex(cx - r * 0.62, cy + r * 0.38)
		glVertex(cx + r * 0.62, cy + r * 0.38)
		glVertex(cx + r * 0.62, cy + r * 0.78)
		glVertex(cx - r * 0.62, cy + r * 0.78)
	end)
end

local function drawDrakePips(startX, cy, dir, count, hasSoul, elemCol, s, pulse)
	local step = 11.5 * s
	local r = 4.2 * s
	for i = 0, 3 do
		local px = startX + dir * (i * step)
		local filled = i < count
		if filled then
			local col = hasSoul and COL_GOLD or elemCol
			drawDiamond(px, cy, r, col, { 1, 1, 1, hasSoul and (0.75 + 0.25 * pulse) or 0.55 }, 1)
		else
			drawDiamond(px, cy, r, COL_PIP_EMPTY, COL_BORDER_SLATE, 1)
		end
	end
	if hasSoul then
		local sx = startX + dir * (3.95 * step + 10 * s)
		setCol(COL_GOLD, 0.85 + 0.15 * pulse)
		glText("SOUL", sx, cy, 8.0 * s, "cvo")
	end
end

local function drawGradientWing(x1, y1, x2, y2, leftCol, rightCol)
	glBeginEnd(GL_QUADS, function()
		glColor(leftCol[1], leftCol[2], leftCol[3], leftCol[4])
		glVertex(x1, y1)
		glVertex(x1, y2)
		glColor(rightCol[1], rightCol[2], rightCol[3], rightCol[4])
		glVertex(x2, y2)
		glVertex(x2, y1)
	end)
end

local function formatGold(metal)
	if metal >= 10000 then
		return stringFormat("%.1fk", metal / 1000) .. "g"
	end
	return tostring(metal) .. "g"
end

local function formatManaVal(val)
	if val >= 10000 then
		return stringFormat("%.1fk", val / 1000)
	end
	return tostring(val)
end

local function drawManaPill(x, y, w, h, mana, manaMax, s)
	local frac = (manaMax > 0) and mathMax(0, mathMin(1, mana / manaMax)) or 0
	drawChamferBox(x, y, x + w, y + h, 4 * s, 4 * s, 4 * s, 4 * s, COL_MANA_DARK, { COL_MANA_BRIGHT[1], COL_MANA_BRIGHT[2], COL_MANA_BRIGHT[3], 0.72 }, 1.05)

	-- Inner sapphire fill bar
	local pad = 2.5 * s
	local ix1 = x + pad
	local iy1 = y + pad
	local ix2 = x + w - pad
	local iy2 = y + h - pad
	local fullW = ix2 - ix1
	setCol({ 0.045, 0.095, 0.195, 0.92 })
	glRect(ix1, iy1, ix2, iy2)
	if frac > 0 then
		local fx2 = ix1 + fullW * frac
		drawGradientWing(ix1, iy1, fx2, iy2, COL_MANA_DEEP, COL_MANA_BRIGHT)
		setCol(COL_MANA_SHEEN)
		glRect(ix1, iy2 - 2.0 * s, fx2, iy2)
	end

	-- Droplet/diamond icon + MP label + current / max readout
	drawDiamond(x + 11 * s, y + h * 0.5, 3.3 * s, COL_MANA_BRIGHT, { 1, 1, 1, 0.65 }, 1)
	glColor(0.84, 0.95, 1.0, 0.95)
	glText("MP", x + 18 * s, y + h * 0.5, 7.6 * s, "vo")
	setCol(COL_TEXT)
	local manaText = formatManaVal(mana) .. " / " .. formatManaVal(manaMax)
	glText(manaText, x + w - 8 * s, y + h * 0.5, 8.6 * s, "rvo")
end

local function drawBuffChip(x, y, w, h, label, remSec, col, s)
	local bg = { col[1] * 0.20, col[2] * 0.20, col[3] * 0.20, 0.90 }
	local bd = { col[1], col[2], col[3], 0.80 }
	drawChamferBox(x, y, x + w, y + h, 3 * s, 3 * s, 3 * s, 3 * s, bg, bd, 1)
	drawDiamond(x + 7.5 * s, y + h * 0.5, 3.0 * s, col, nil)
	setCol(COL_TEXT)
	glText(label .. " " .. formatClock(remSec), x + w * 0.5 + 4.5 * s, y + h * 0.5, 8.0 * s, "cvo")
end

local function drawLevelPill(x, y, w, h, level, xp, xpNext, gold, isMaxLevel, s)
	local xpFrac = isMaxLevel and 1.0 or ((xpNext > 0) and mathMax(0, mathMin(1, xp / xpNext)) or 0)
	local borderCol = isMaxLevel and COL_GOLD_BRIGHT or COL_BORDER_GOLD
	drawChamferBox(x, y, x + w, y + h, 4 * s, 4 * s, 4 * s, 4 * s, COL_BG, borderCol, 1.05)

	-- Gold-rimmed Level Badge
	local pad = 2.5 * s
	local badgeW = isMaxLevel and (48 * s) or (33 * s)
	local bx1 = x + pad
	local by1 = y + pad
	local bx2 = bx1 + badgeW
	local by2 = y + h - pad
	drawChamferBox(bx1, by1, bx2, by2, 2.5 * s, 2.5 * s, 2.5 * s, 2.5 * s, COL_LEVEL_BADGE_BG, COL_GOLD, 1.0)
	setCol(COL_GOLD_BRIGHT)
	local badgeText = isMaxLevel and "LV 10 MAX" or ("LV " .. tostring(level))
	glText(badgeText, (bx1 + bx2) * 0.5, (by1 + by2) * 0.5, isMaxLevel and (7.0 * s) or (8.1 * s), "cvo")

	-- Mini horizontal XP fill bar
	local tx1 = bx2 + 5 * s
	local tw = isMaxLevel and (34 * s) or (44 * s)
	local tx2 = tx1 + tw
	local ty1 = y + 4.2 * s
	local ty2 = y + 9.2 * s
	setCol(COL_XP_TRACK)
	glRect(tx1, ty1, tx2, ty2)
	if xpFrac > 0 then
		drawGradientWing(tx1, ty1, tx1 + tw * xpFrac, ty2, COL_GOLD, COL_GOLD_BRIGHT)
	end
	setCol(COL_BORDER_SLATE, 0.75)
	glLineWidth(1)
	glBeginEnd(GL_LINE_LOOP, function()
		glVertex(tx1, ty1)
		glVertex(tx2, ty1)
		glVertex(tx2, ty2)
		glVertex(tx1, ty2)
	end)

	local xpLabel
	if isMaxLevel then
		xpLabel = "MAX"
		setCol(COL_GOLD_BRIGHT)
	elseif xpNext > 0 then
		xpLabel = stringFormat("%d%% XP", mathFloor(xpFrac * 100 + 0.5))
		setCol(COL_MUTED)
	else
		xpLabel = "XP"
		setCol(COL_MUTED)
	end
	glText(xpLabel, (tx1 + tx2) * 0.5, y + 14.8 * s, 6.6 * s, "cvo")

	-- Vertical divider + compact gold readout
	local divX = tx2 + 5 * s
	setCol(COL_BORDER_SLATE, 0.65)
	glRect(divX, y + 4 * s, divX + 1 * s, y + h - 4 * s)
	drawDiamond(divX + 7.5 * s, y + h * 0.5, 2.9 * s, COL_GOLD_BRIGHT, nil)
	setCol(COL_GOLD_BRIGHT)
	glText(formatGold(gold), x + w - 6.5 * s, y + h * 0.5, 8.4 * s, "rvo")
end

--------------------------------------------------------------------------------
-- Top Bar Visibility & Layout
--------------------------------------------------------------------------------
local function areBarResourceBarsVisible()
	if WG and WG.topbar and WG.topbar.getResourceBarsVisible then
		local ok, v = pcall(WG.topbar.getResourceBarsVisible)
		if ok then
			return v == true
		end
	end
	return false
end

local function hideBarTopBarClutter()
	if not WG or not WG.topbar then
		return
	end
	if WG.topbar.setResourceBarsVisible then
		local visible = true
		if WG.topbar.getResourceBarsVisible then
			local ok, v = pcall(WG.topbar.getResourceBarsVisible)
			if ok then
				visible = v ~= false
			end
		end
		if visible then
			pcall(WG.topbar.setResourceBarsVisible, false)
		end
	end
	if WG.topbar.setIndicatorsVisible then
		local indVisible = true
		if WG.topbar.getIndicatorsVisible then
			local ok, v = pcall(WG.topbar.getIndicatorsVisible)
			if ok then
				indVisible = v ~= false
			end
		end
		if indVisible then
			pcall(WG.topbar.setIndicatorsVisible, false)
		end
	end
end

local function restoreBarTopBarClutter()
	if not WG or not WG.topbar then
		return
	end
	if WG.topbar.setResourceBarsVisible then
		pcall(WG.topbar.setResourceBarsVisible, true)
	end
	if WG.topbar.setIndicatorsVisible then
		pcall(WG.topbar.setIndicatorsVisible, true)
	end
end

local function getTopBarBottomY()
	if WG and WG.topbar and WG.topbar.GetPosition then
		local ok, pos = pcall(WG.topbar.GetPosition)
		if ok and type(pos) == "table" and type(pos[2]) == "number" and pos[2] > 0 and pos[2] < vsy then
			return pos[2]
		end
	end
	-- Safe fallback matching BAR's orgHeight = 46 * ui_scale
	local cfgScale = tonumber(spGetConfigFloat and spGetConfigFloat("ui_scale", 1) or 1) or 1
	local fallbackH = mathFloor(54 * (1 + (cfgScale - 1) / 1.7))
	return vsy - fallbackH
end

local function updateGeometry()
	vsx, vsy = spGetViewGeometry()
	if not vsx or not vsy or vsx <= 0 or vsy <= 0 then
		uiScale = 1
		return
	end
	-- MOBA chat occupies the left 25.5% of the top edge.
	uiScale = mathMin(1.8, vsy / 720, vsx * 0.48 / 604)
end

function widget:Initialize()
	if not isMobaMode() then
		widgetHandler:RemoveWidget(self)
		return
	end
	mobaEnabled = true
	elapsedSinceInit = 0
	topBarCheckAccum = 0
	startTimer = spGetTimer()
	updateGeometry()
	hideBarTopBarClutter()
end

function widget:Shutdown()
	if mobaEnabled then
		restoreBarTopBarClutter()
	end
end

function widget:GameStart()
	if mobaEnabled then
		hideBarTopBarClutter()
	end
end

function widget:Update(dt)
	if not mobaEnabled then
		return
	end
	local step = dt or 0
	elapsedSinceInit = elapsedSinceInit + step
	topBarCheckAccum = topBarCheckAccum + step
	local interval = (elapsedSinceInit < 5.0) and 0.25 or 1.0
	if topBarCheckAccum >= interval then
		topBarCheckAccum = 0
		hideBarTopBarClutter()
	end
end

function widget:ViewResize()
	updateGeometry()
end

function widget:DrawScreen()
	if not vsx or not vsy or vsx <= 0 or vsy <= 0 or (Spring.IsGUIHidden and Spring.IsGUIHidden()) then
		return
	end

	local curFrame = spGetGameFrame() or 0
	local nowSec = startTimer and spDiffTimers(spGetTimer(), startTimer) or (curFrame / SIM_FPS)
	local pulse = 0.5 + 0.5 * mathSin(nowSec * 4.0)
	local s = uiScale
	local cx = vsx * 0.5

	-- Read synced RulesParams
	local blueKills = numParam("moba_blue_kills", 0)
	local redKills = numParam("moba_red_kills", 0)
	local blueTurrets = numParam("moba_blue_turrets", 0)
	local redTurrets = numParam("moba_red_turrets", 0)
	local blueDrakes = numParam("moba_blue_drakes", 0)
	local redDrakes = numParam("moba_red_drakes", 0)
	local blueSoul = numParam("moba_blue_soul", 0) == 1
	local redSoul = numParam("moba_red_soul", 0) == 1
	local blueBaronUntil = numParam("moba_blue_baron_until", 0)
	local redBaronUntil = numParam("moba_red_baron_until", 0)

	local drakeAlive = numParam("moba_drake_alive", 0) == 1
	local nextDrakeFrame = numParam("moba_next_drake_frame", 0)
	local nextDrakeElem = spGetGameRulesParam("moba_next_drake_element")
	local elemStyle = getElementStyle(nextDrakeElem)

	local baronAlive = numParam("moba_baron_alive", 0) == 1
	local heraldAlive = numParam("moba_herald_alive", 0) == 1
	local nextBaronFrame = numParam("moba_next_baron_frame", 0)

	local waveNum = numParam("moba_wave_number", 0)
	local nextWaveFrame = numParam("moba_next_wave_frame", 0)

	-- Main scoreboard geometry (top-center when BAR resource bars are hidden)
	local barW = 604 * s
	local barH = 44 * s
	local cut = 10 * s
	local yTop = areBarResourceBarsVisible()
		and mathMin(vsy - 56 * s, getTopBarBottomY() - 10 * s)
		or (vsy - 6 * s)
	local barTop = mathMax(barH + 80 * s, yTop)
	local barBot = barTop - barH
	local barLeft = cx - barW * 0.5
	local barRight = cx + barW * 0.5

	local midW = 108 * s
	local midLeft = cx - midW * 0.5
	local midRight = cx + midW * 0.5
	local midBot = barBot - 8 * s

	-- Main bar background
	drawChamferBox(barLeft, barBot, barRight, barTop, cut, cut, 0, 0, COL_BG, COL_BORDER_SLATE, 1.2)

	-- Subtle side gradients
	drawGradientWing(barLeft + cut * 0.6, barBot + 1, midLeft, barTop - 1, COL_BLUE_TINT, { 0, 0, 0, 0 })
	drawGradientWing(midRight, barBot + 1, barRight - cut * 0.6, barTop - 1, { 0, 0, 0, 0 }, COL_RED_TINT)

	-- Outer colored accent rails (left Blue, right Red)
	setCol(COL_BLUE)
	glRect(barLeft, barBot + cut, barLeft + 3.5 * s, barTop)
	setCol(COL_RED)
	glRect(barRight - 3.5 * s, barBot + cut, barRight, barTop)

	-- Top hairline Hextech brass trim
	setCol(COL_BORDER_GOLD, 0.72)
	glRect(barLeft, barTop - 1.5 * s, barRight, barTop)

	-- Baron active timer bars embedded in each wing
	if blueBaronUntil > curFrame then
		local remSec = (blueBaronUntil - curFrame) / SIM_FPS
		local frac = mathMax(0, mathMin(1, (blueBaronUntil - curFrame) / BARON_BUFF_DURATION_FRAMES))
		local bw = (midLeft - (barLeft + 10 * s)) * frac
		setCol(COL_VOID, 0.90)
		glRect(midLeft - bw, barBot + 1, midLeft, barBot + 4.5 * s)
		glColor(0.82, 0.62, 1.0, 0.96)
		glText("BARON " .. formatClock(remSec), barLeft + 70 * s, barBot + 10 * s, 7.6 * s, "vo")
	end
	if redBaronUntil > curFrame then
		local remSec = (redBaronUntil - curFrame) / SIM_FPS
		local frac = mathMax(0, mathMin(1, (redBaronUntil - curFrame) / BARON_BUFF_DURATION_FRAMES))
		local bw = ((barRight - 10 * s) - midRight) * frac
		setCol(COL_VOID, 0.90)
		glRect(midRight, barBot + 1, midRight + bw, barBot + 4.5 * s)
		glColor(0.82, 0.62, 1.0, 0.96)
		glText("BARON " .. formatClock(remSec), barRight - 70 * s, barBot + 10 * s, 7.6 * s, "rvo")
	end

	-- Blue Wing contents (left -> right toward center)
	local contentY = (barTop + barBot) * 0.5 + 2.5 * s
	drawTurretGlyph(barLeft + 26 * s, contentY, 7.5 * s, COL_BLUE_BRIGHT)
	setCol(COL_TEXT)
	glText(tostring(blueTurrets), barLeft + 41 * s, contentY, 15 * s, "vo")

	drawDrakePips(barLeft + 74 * s, contentY, 1, blueDrakes, blueSoul, elemStyle.color, s, pulse)

	setCol(COL_BLUE_BRIGHT)
	glText(tostring(blueKills), midLeft - 18 * s, contentY, 24 * s, "rvo")

	-- Red Wing contents (mirror right -> left toward center)
	setCol(COL_RED_BRIGHT)
	glText(tostring(redKills), midRight + 18 * s, contentY, 24 * s, "vo")

	drawDrakePips(barRight - 74 * s, contentY, -1, redDrakes, redSoul, elemStyle.color, s, pulse)

	setCol(COL_TEXT)
	glText(tostring(redTurrets), barRight - 41 * s, contentY, 15 * s, "rvo")
	drawTurretGlyph(barRight - 26 * s, contentY, 7.5 * s, COL_RED_BRIGHT)

	-- Center Clock Notch
	drawChamferBox(midLeft, midBot, midRight, barTop, 9 * s, 9 * s, 0, 0, COL_BG_DARK, COL_BORDER_GOLD, 1.5)
	setCol(COL_TEXT)
	glText(formatClockPad(curFrame / SIM_FPS), cx, barTop - 16 * s, 16.5 * s, "cvo")

	local waveText = waveNum > 0 and ("WAVE " .. tostring(waveNum)) or "PRE-WAVE"
	if nextWaveFrame > curFrame then
		local eta = mathCeil((nextWaveFrame - curFrame) / SIM_FPS)
		waveText = waveText .. " · " .. tostring(eta) .. "s"
	end
	setCol(COL_BORDER_GOLD, 0.92)
	glText(waveText, cx, midBot + 11.5 * s, 8.6 * s, "cvo")

	-- Sub-pill Tier 1: flush under wings flanking the center clock notch
	local pillH = 20 * s
	local pillGap = 6 * s
	local pillY = barBot - 25 * s
	local isSpec = select(1, spGetSpectatingState())
	local myTeamID = spGetLocalTeamID()

	local drkBorder = drakeAlive and { elemStyle.color[1], elemStyle.color[2], elemStyle.color[3], 0.7 + 0.3 * pulse } or COL_BORDER_SLATE
	local drkBg = drakeAlive and COL_AMBER_BG or COL_BG
	local drkLabel
	local drkTextCol
	local drkAlpha
	if drakeAlive then
		drkLabel = elemStyle.tag .. " DRAKE UP"
		drkTextCol = elemStyle.color
		drkAlpha = 0.85 + 0.15 * pulse
	elseif nextDrakeFrame > curFrame then
		drkLabel = elemStyle.tag .. "  " .. formatClock((nextDrakeFrame - curFrame) / SIM_FPS)
		drkTextCol = COL_TEXT
	else
		drkLabel = elemStyle.tag .. "  SOON"
		drkTextCol = COL_MUTED
	end
	local drkW = drakeAlive and (104 * s) or (92 * s)

	local isBaronPhase = baronAlive or curFrame >= HERALD_CUTOFF_FRAME or (nextBaronFrame >= HERALD_CUTOFF_FRAME and not heraldAlive)
	local pitAlive = baronAlive or heraldAlive
	local pitBg = pitAlive and COL_VOID_BG or COL_BG
	local pitBorder = pitAlive and { COL_VOID[1], COL_VOID[2], COL_VOID[3], 0.7 + 0.3 * pulse } or COL_BORDER_SLATE
	local pitLabel
	local pitTextCol
	local pitAlpha
	local pitW = 94 * s
	if baronAlive then
		pitLabel = "BARON UP"
		pitTextCol = COL_VOID
		pitAlpha = 0.85 + 0.15 * pulse
		pitW = 98 * s
	elseif heraldAlive then
		pitLabel = "HERALD UP"
		pitTextCol = COL_VOID
		pitAlpha = 0.85 + 0.15 * pulse
		pitW = 102 * s
	elseif nextBaronFrame > curFrame then
		local prefix = isBaronPhase and "BRN  " or "HRD  "
		pitLabel = prefix .. formatClock((nextBaronFrame - curFrame) / SIM_FPS)
		pitTextCol = COL_TEXT
		pitW = 96 * s
	else
		pitLabel = isBaronPhase and "BARON SOON" or "HERALD SOON"
		pitTextCol = COL_MUTED
		pitW = 108 * s
	end

	local function drawDrakePill(dx, dy, dh)
		drawChamferBox(dx, dy, dx + drkW, dy + dh, 4 * s, 4 * s, 4 * s, 4 * s, drkBg, drkBorder, 1.1)
		drawDiamond(dx + 10.5 * s, dy + dh * 0.5, 4.0 * s, drakeAlive and elemStyle.color or { elemStyle.color[1], elemStyle.color[2], elemStyle.color[3], 0.45 }, nil)
		setCol(drkTextCol, drkAlpha)
		glText(drkLabel, dx + drkW * 0.5 + 6 * s, dy + dh * 0.5, 8.6 * s, "cvo")
	end

	local function drawPitPill(px, dy, dh)
		drawChamferBox(px, dy, px + pitW, dy + dh, 4 * s, 4 * s, 4 * s, 4 * s, pitBg, pitBorder, 1.1)
		drawDiamond(px + 10.5 * s, dy + dh * 0.5, 4.0 * s, pitAlive and COL_VOID or { COL_VOID[1], COL_VOID[2], COL_VOID[3], 0.45 }, nil)
		setCol(pitTextCol, pitAlpha)
		glText(pitLabel, px + pitW * 0.5 + 6 * s, dy + dh * 0.5, 8.6 * s, "cvo")
	end

	if not isSpec and myTeamID and myTeamID >= 0 then
		-- Tier 1 left inner: Drake Pill
		local drkX = midLeft - drkW - 4 * s
		drawDrakePill(drkX, pillY, pillH)

		-- Tier 1 left outer: Player K/D/A + CS Pill
		local k = teamNumParam(myTeamID, "moba_kills", 0)
		local d = teamNumParam(myTeamID, "moba_deaths", 0)
		local a = teamNumParam(myTeamID, "moba_assists", 0)
		local cs = teamNumParam(myTeamID, "moba_cs", 0)
		local kdaW = drkX - pillGap - barLeft
		if kdaW >= 80 * s then
			drawChamferBox(barLeft, pillY, barLeft + kdaW, pillY + pillH, 4 * s, 4 * s, 4 * s, 4 * s, COL_BG, COL_BORDER_SLATE, 1.0)
			local kdaStr = stringFormat("%d / %d / %d", k, d, a)
			setCol(COL_TEXT)
			glText(kdaStr, barLeft + 11 * s, pillY + pillH * 0.5, 9.0 * s, "vo")
			setCol(COL_GOLD_BRIGHT)
			glText(tostring(cs) .. " CS", barLeft + kdaW - 10 * s, pillY + pillH * 0.5, 8.8 * s, "rvo")
		end

		-- Tier 1 right inner: Herald / Baron Pill
		local brnX = midRight + 4 * s
		drawPitPill(brnX, pillY, pillH)

		-- Tier 1 right outer: Active Personal Buff Pills (wraps to Tier 3 if 3 buffs active)
		local buffs = {}
		local redUntil = teamNumParam(myTeamID, "moba_buff_red_until", 0)
		local blueUntil = teamNumParam(myTeamID, "moba_buff_blue_until", 0)
		local myBaronUntil = teamNumParam(myTeamID, "moba_buff_baron_until", 0)
		if redUntil > curFrame then
			buffs[#buffs + 1] = { label = "RED", rem = (redUntil - curFrame) / SIM_FPS, col = COL_RED_BUFF }
		end
		if blueUntil > curFrame then
			buffs[#buffs + 1] = { label = "BLU", rem = (blueUntil - curFrame) / SIM_FPS, col = COL_BLUE_BUFF }
		end
		if myBaronUntil > curFrame then
			buffs[#buffs + 1] = { label = "BRN", rem = (myBaronUntil - curFrame) / SIM_FPS, col = COL_VOID }
		end

		local buffsWrapped = false
		if #buffs > 0 then
			local chipGap = 4 * s
			local bx = brnX + pitW + pillGap
			local availW = barRight - bx
			if #buffs <= 2 and availW >= (#buffs * 60 * s) then
				local chipW = mathMin(72 * s, (availW - chipGap * (#buffs - 1)) / #buffs)
				for i = 1, #buffs do
					local b = buffs[i]
					drawBuffChip(bx, pillY, chipW, pillH, b.label, b.rem, b.col, s)
					bx = bx + chipW + chipGap
				end
			else
				buffsWrapped = true
			end
		end

		-- Tier 2 centered directly beneath scoreboard: Level + XP + Gold (Metal) & Mana (Energy)
		local level = mathMax(1, mathMin(10, mathFloor(teamNumParam(myTeamID, "moba_com_level", 1) + 0.5)))
		local xp = mathMax(0, teamNumParam(myTeamID, "moba_com_xp", 0))
		local xpNext = mathMax(0, teamNumParam(myTeamID, "moba_com_xp_next", 0))
		local isMaxLevel = (level >= 10) or (xpNext <= 0 and xp > 0)
		local gold = 0
		local mana = 0
		local manaMax = 0
		if spGetTeamResources then
			local m = spGetTeamResources(myTeamID, "metal")
			gold = mathMax(0, mathFloor(tonumber(m) or 0))
			local e, eMax = spGetTeamResources(myTeamID, "energy")
			mana = mathMax(0, mathFloor(tonumber(e) or 0))
			manaMax = mathMax(0, mathFloor((tonumber(eMax) or 0) + 0.5))
		end

		local tier2H = 22 * s
		local tier2Y = pillY - tier2H - 4 * s
		local lvlW = isMaxLevel and (152 * s) or (144 * s)
		local manaW = 142 * s
		local resRowW = lvlW + pillGap + manaW
		local rx = cx - resRowW * 0.5
		drawLevelPill(rx, tier2Y, lvlW, tier2H, level, xp, xpNext, gold, isMaxLevel, s)
		drawManaPill(rx + lvlW + pillGap, tier2Y, manaW, tier2H, mana, manaMax, s)

		-- Tier 3 (only if all 3 personal buffs are active or tight right wing)
		if buffsWrapped then
			local chipW = 68 * s
			local chipGap = 4 * s
			local totalW = #buffs * chipW + (#buffs - 1) * chipGap
			local tx = cx - totalW * 0.5
			local ty = tier2Y - (pillH - 1 * s) - 4 * s
			for i = 1, #buffs do
				local b = buffs[i]
				drawBuffChip(tx, ty, chipW, pillH - 2 * s, b.label, b.rem, b.col, s)
				tx = tx + chipW + chipGap
			end
		end
	else
		-- Spectator view: center Drake & Pit objective pills neatly under the scoreboard
		local specY = midBot - 4 * s - pillH
		local specRowW = drkW + pillGap + pitW
		local sx = cx - specRowW * 0.5
		drawDrakePill(sx, specY, pillH)
		drawPitPill(sx + drkW + pillGap, specY, pillH)
	end

	glColor(1, 1, 1, 1)
	glLineWidth(1)
end
