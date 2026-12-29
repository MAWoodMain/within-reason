-- Stateless HUD palette, drawing primitives and text helpers.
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
local mathMax = math.max
local stringByte = string.byte
local stringSub = string.sub
local stringLower = string.lower
local stringGsub = string.gsub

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

return {
	C = C,
	setCol = setCol,
	drawPanel = drawPanel,
	drawHeartGlyph = drawHeartGlyph,
	drawHexGlyph = drawHexGlyph,
	drawUnitPic = drawUnitPic,
	drawDomainPill = drawDomainPill,
	wrapTextTwoLines = wrapTextTwoLines,
	fitLabel = fitLabel,
}
