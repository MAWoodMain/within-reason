function widget:GetInfo()
	return {
		name = "MOBA Fountain Item Shop",
		desc = "Hextech 3x3 Fountain Item Shop modal (press P or click SHOP) with live Gold, Fountain-access status, buy validation, and 6-slot inventory sell strip.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = -20,
		enabled = true,
	}
end

--------------------------------------------------------------------------------
-- Localized Spring & OpenGL APIs
--------------------------------------------------------------------------------
local spGetGameFrame = Spring.GetGameFrame
local spGetTeamRulesParam = Spring.GetTeamRulesParam
local spGetMyTeamID = Spring.GetMyTeamID or Spring.GetLocalTeamID
local spGetSpectatingState = Spring.GetSpectatingState
local spGetTeamResources = Spring.GetTeamResources
local spGetModOptions = Spring.GetModOptions
local spGetViewGeometry = Spring.GetViewGeometry
local spGetTimer = Spring.GetTimer
local spDiffTimers = Spring.DiffTimers
local spGetMouseState = Spring.GetMouseState
local spSendLuaRulesMsg = Spring.SendLuaRulesMsg
local spIsGUIHidden = Spring.IsGUIHidden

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
local mathSin = math.sin
local stringFormat = string.format
local stringUpper = string.upper
local stringSub = string.sub
local stringGmatch = string.gmatch

--------------------------------------------------------------------------------
-- Palette & Constants (Matches gui_moba_hud.lua & gui_moba_actionbar.lua)
--------------------------------------------------------------------------------
local SIM_FPS = 30

local C = {
	backdrop = { 0.012, 0.020, 0.038, 0.48 },
	bg = { 0.043, 0.075, 0.125, 0.96 },        -- #0B1320
	bgDark = { 0.020, 0.032, 0.060, 0.97 },
	bgCard = { 0.052, 0.088, 0.148, 0.95 },
	bgCardHover = { 0.080, 0.130, 0.212, 0.98 },
	bgSlot = { 0.028, 0.048, 0.086, 0.94 },
	goldBorder = { 0.784, 0.608, 0.235, 0.92 }, -- #C89B3C
	goldBorderDim = { 0.784, 0.608, 0.235, 0.36 },
	gold = { 0.961, 0.620, 0.043, 1.0 },
	goldBright = { 0.984, 0.749, 0.141, 1.0 },
	goldBtn = { 0.280, 0.192, 0.038, 0.96 },
	goldBtnHover = { 0.400, 0.275, 0.055, 0.99 },
	slateBorder = { 0.255, 0.340, 0.455, 0.68 },
	slateDim = { 0.165, 0.220, 0.305, 0.70 },
	emerald = { 0.063, 0.725, 0.506, 1.0 },
	emeraldBg = { 0.030, 0.165, 0.115, 0.92 },
	amber = { 0.961, 0.620, 0.043, 1.0 },
	amberBg = { 0.190, 0.118, 0.028, 0.92 },
	cyan = { 0.220, 0.741, 0.973, 1.0 },
	teal = { 0.078, 0.860, 0.780, 1.0 },
	red = { 0.937, 0.267, 0.267, 1.0 },
	redBg = { 0.240, 0.055, 0.065, 0.92 },
	text = { 0.973, 0.980, 0.988, 1.0 },
	muted = { 0.600, 0.665, 0.750, 1.0 },
}

local ITEM_MONOGRAMS = {
	boots_swift = "SB",
	infinity_core = "IC",
	rapid_coil = "RC",
	titan_plate = "TP",
	mana_reactor = "AR",
	siege_optics = "SO",
	vampiric_siphon = "NS",
	aegis_cloak = "PC",
	oracle_sweeper = "OS",
}

--------------------------------------------------------------------------------
-- Shared Config Loader with Safe Inline Fallback
--------------------------------------------------------------------------------
local FALLBACK_CFG = {
	shopMaxSlots = 6,
	shopSellRefundRatio = 0.70,
	itemOrder = {
		"boots_swift", "infinity_core", "rapid_coil",
		"titan_plate", "mana_reactor", "siege_optics",
		"vampiric_siphon", "aegis_cloak", "oracle_sweeper",
	},
	items = {
		boots_swift     = { id = "boots_swift",     name = "Strider Boots",   cost = 350,  unique = true,  consumable = false, category = "mobility", color = { 0.32, 0.78, 0.96 }, summary = "+22% Move Speed, +25% Turn Rate" },
		infinity_core   = { id = "infinity_core",   name = "Infinity Core",   cost = 1050, unique = false, consumable = false, category = "offense",  color = { 0.96, 0.36, 0.24 }, summary = "+28% Weapon Damage" },
		rapid_coil      = { id = "rapid_coil",      name = "Rapid-Fire Coil", cost = 950,  unique = false, consumable = false, category = "offense",  color = { 0.98, 0.76, 0.20 }, summary = "-20% Weapon Reload Time" },
		titan_plate     = { id = "titan_plate",     name = "Titan Plating",   cost = 950,  unique = false, consumable = false, category = "defense",  color = { 0.34, 0.82, 0.44 }, summary = "+35% Max HP, +18 HP/s Regen" },
		mana_reactor    = { id = "mana_reactor",    name = "Arcane Reactor",  cost = 800,  unique = false, consumable = false, category = "utility",  color = { 0.38, 0.56, 0.98 }, summary = "+600 Max Mana, +25 Mana/s, -18% Q/W/R CD" },
		siege_optics    = { id = "siege_optics",    name = "Sniper Optics",   cost = 1100, unique = true,  consumable = false, category = "offense",  color = { 0.94, 0.52, 0.82 }, summary = "+20% Weapon Range, +150 Sight Radius" },
		vampiric_siphon = { id = "vampiric_siphon", name = "Nano-Siphon",     cost = 1000, unique = true,  consumable = false, category = "offense",  color = { 0.86, 0.18, 0.38 }, summary = "+12% Weapon Damage, 15% Lifesteal" },
		aegis_cloak     = { id = "aegis_cloak",     name = "Phantom Cloak",   cost = 850,  unique = true,  consumable = false, category = "defense",  color = { 0.62, 0.44, 0.94 }, summary = "+15% Speed, Unlocks Tactical Cloak (20 MP/s)" },
		oracle_sweeper  = { id = "oracle_sweeper",  name = "Oracle Sweeper",  cost = 100,  unique = false, consumable = true,  category = "utility",  color = { 0.96, 0.86, 0.34 }, summary = "10s Pulse: Reveals & Destroys Enemy Wards (+30g)" },
	},
}

local CFG = FALLBACK_CFG

local function loadSharedConfig()
	local loaded
	if VFS and VFS.Include then
		local ok, res = pcall(VFS.Include, "luarules/configs/moba_champions_and_items.lua")
		if ok and type(res) == "table" then
			loaded = res
		end
	end
	if not loaded then
		CFG = FALLBACK_CFG
		return
	end

	local merged = {
		shopMaxSlots = tonumber(loaded.shopMaxSlots) or FALLBACK_CFG.shopMaxSlots,
		shopSellRefundRatio = tonumber(loaded.shopSellRefundRatio) or FALLBACK_CFG.shopSellRefundRatio,
		itemOrder = (type(loaded.itemOrder) == "table" and #loaded.itemOrder > 0) and loaded.itemOrder or FALLBACK_CFG.itemOrder,
		items = {},
	}

	for id, fb in pairs(FALLBACK_CFG.items) do
		local src = loaded.items and loaded.items[id]
		if type(src) == "table" then
			merged.items[id] = {
				id = id,
				name = src.name or fb.name,
				monogram = ITEM_MONOGRAMS[id] or src.shortName or stringUpper(stringSub(id, 1, 2)),
				cost = tonumber(src.cost) or fb.cost,
				unique = src.unique == true,
				consumable = src.consumable == true,
				category = src.category or fb.category,
				color = src.color or fb.color,
				summary = src.summary or fb.summary,
			}
		else
			merged.items[id] = {
				id = id,
				name = fb.name,
				monogram = ITEM_MONOGRAMS[id] or stringUpper(stringSub(id, 1, 2)),
				cost = fb.cost,
				unique = fb.unique,
				consumable = fb.consumable,
				category = fb.category,
				color = fb.color,
				summary = fb.summary,
			}
		end
	end
	if type(loaded.items) == "table" then
		for id, src in pairs(loaded.items) do
			if not merged.items[id] and type(src) == "table" then
				merged.items[id] = {
					id = id,
					name = src.name or id,
					monogram = ITEM_MONOGRAMS[id] or src.shortName or stringUpper(stringSub(id, 1, 2)),
					cost = tonumber(src.cost) or 0,
					unique = src.unique == true,
					consumable = src.consumable == true,
					category = src.category or "utility",
					color = src.color or { 0.55, 0.72, 0.90 },
					summary = src.summary or "",
				}
			end
		end
	end
	CFG = merged
end

--------------------------------------------------------------------------------
-- State
--------------------------------------------------------------------------------
local S = {
	vsx = 0,
	vsy = 0,
	s = 1.0,
	mobaEnabled = false,
	isOpen = false,
	startTimer = nil,
	feedbackText = nil,
	feedbackCol = nil,
	feedbackUntil = 0,
	-- Hitbox layout cache
	modal = { 0, 0, 0, 0 },
	closeBtn = nil,
	cards = {},
	invSlots = {},
	-- Live cached team state
	isSpec = false,
	myTeamID = -1,
	inFountain = false,
	gold = 0,
	ownedList = {},
	ownedSet = {},
}

--------------------------------------------------------------------------------
-- Helpers
--------------------------------------------------------------------------------
local function isMobaMode()
	local opts = spGetModOptions and spGetModOptions() or {}
	return tostring(opts.moba_mode or "") == "1"
end

local function getNowSec()
	if S.startTimer then
		return spDiffTimers(spGetTimer(), S.startTimer)
	end
	return (spGetGameFrame() or 0) / SIM_FPS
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

local function teamStrParam(teamID, key)
	if not teamID or teamID < 0 then
		return ""
	end
	local v = spGetTeamRulesParam(teamID, key)
	if type(v) == "string" then
		return v
	end
	return ""
end

local function parseItemsList(raw)
	local out = {}
	local set = {}
	if type(raw) ~= "string" or raw == "" then
		return out, set
	end
	for token in stringGmatch(raw, "([^,]+)") do
		local trimmed = token:match("^%s*(.-)%s*$")
		if trimmed and trimmed ~= "" then
			out[#out + 1] = trimmed
			set[trimmed] = (set[trimmed] or 0) + 1
		end
	end
	return out, set
end

local function pointInRect(mx, my, r)
	return r and mx >= r[1] and mx <= r[3] and my >= r[2] and my <= r[4]
end

local function formatGold(val)
	if val >= 10000 then
		return stringFormat("%.1fk", val / 1000) .. "g"
	end
	return tostring(val) .. "g"
end

local function wrapText(str, maxChars)
	local out = {}
	if not str or str == "" then
		return out
	end
	local cur = ""
	for word in stringGmatch(str, "%S+") do
		if cur == "" then
			cur = word
		elseif #cur + 1 + #word <= maxChars then
			cur = cur .. " " .. word
		else
			out[#out + 1] = cur
			cur = word
		end
	end
	if cur ~= "" then
		out[#out + 1] = cur
	end
	return out
end

local function setFeedback(msg, col)
	S.feedbackText = msg
	S.feedbackCol = col or C.goldBright
	S.feedbackUntil = getNowSec() + 2.2
end

--------------------------------------------------------------------------------
-- OpenGL Helpers
--------------------------------------------------------------------------------
local function setCol(c, alphaOverride)
	glColor(c[1], c[2], c[3], alphaOverride or c[4] or 1.0)
end

local function chamferVerts(x1, y1, x2, y2, cutBL, cutBR, cutTL, cutTR)
	glVertex(x1 + cutBL, y1)
	glVertex(x2 - cutBR, y1)
	if cutBR > 0 then glVertex(x2, y1 + cutBR) end
	glVertex(x2, y2 - cutTR)
	if cutTR > 0 then glVertex(x2 - cutTR, y2) end
	glVertex(x1 + cutTL, y2)
	if cutTL > 0 then glVertex(x1, y2 - cutTL) end
	if cutBL > 0 then glVertex(x1, y1 + cutBL) end
end

local function drawChamferBox(x1, y1, x2, y2, cutBL, cutBR, cutTL, cutTR, fillCol, borderCol, lineW)
	cutBL = cutBL or 0
	cutBR = cutBR or 0
	cutTL = cutTL or 0
	cutTR = cutTR or 0
	if fillCol then
		setCol(fillCol)
		glBeginEnd(GL_POLYGON, chamferVerts, x1, y1, x2, y2, cutBL, cutBR, cutTL, cutTR)
	end
	if borderCol then
		setCol(borderCol)
		glLineWidth(lineW or 1)
		glBeginEnd(GL_LINE_LOOP, chamferVerts, x1, y1, x2, y2, cutBL, cutBR, cutTL, cutTR)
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

--------------------------------------------------------------------------------
-- Geometry & Lifecycle
--------------------------------------------------------------------------------
local function updateGeometry()
	S.vsx, S.vsy = spGetViewGeometry()
	if not S.vsx or not S.vsy or S.vsx <= 0 or S.vsy <= 0 then
		S.s = 1.0
		return
	end
	S.s = mathMax(0.75, mathMin(1.45, S.vsy / 720))
end

function widget:Initialize()
	if not isMobaMode() then
		widgetHandler:RemoveWidget(self)
		return
	end
	S.mobaEnabled = true
	S.isOpen = false
	S.startTimer = spGetTimer()
	loadSharedConfig()
	updateGeometry()

	WG.MobaShop = {
		toggle = function()
			S.isOpen = not S.isOpen
		end,
		open = function()
			S.isOpen = true
		end,
		close = function()
			S.isOpen = false
		end,
		isOpen = function()
			return S.isOpen == true
		end,
	}
end

function widget:Shutdown()
	if WG and WG.MobaShop then
		WG.MobaShop = nil
	end
end

function widget:ViewResize()
	updateGeometry()
end

--------------------------------------------------------------------------------
-- Purchase State Evaluator
--------------------------------------------------------------------------------
local function evaluateItemState(item)
	local maxSlots = CFG.shopMaxSlots or 6
	local alreadyOwnedUnique = item.unique and ((S.ownedSet[item.id] or 0) > 0)
	local slotsFull = (not item.consumable) and (#S.ownedList >= maxSlots)
	local cost = item.cost or 0
	local hasGold = S.gold >= cost

	if S.isSpec then
		return false, "SPEC", "Spectator view"
	elseif alreadyOwnedUnique then
		return false, "OWNED", "Unique item already owned"
	elseif slotsFull then
		return false, "FULL", "Inventory full (6/6) — sell an item below"
	elseif not S.inFountain then
		return false, "IN LANE", "Return to Fountain (press B) to buy"
	elseif not hasGold then
		return false, "NEED " .. tostring(cost - S.gold) .. "g", "Insufficient Gold"
	end
	return true, "BUY", nil
end

--------------------------------------------------------------------------------
-- DrawScreen: Hextech 3x3 Fountain Item Shop Modal
--------------------------------------------------------------------------------
function widget:DrawScreen()
	if not S.mobaEnabled or not S.isOpen then
		return
	end
	if not S.vsx or S.vsx <= 0 or S.vsy <= 0 then
		return
	end
	if spIsGUIHidden and spIsGUIHidden() then
		return
	end

	local s = S.s
	local nowSec = getNowSec()
	local pulse = 0.5 + 0.5 * mathSin(nowSec * 3.8)
	local mx, my = spGetMouseState()

	local isSpec = select(1, spGetSpectatingState()) == true
	local myTeamID = spGetMyTeamID and spGetMyTeamID() or -1
	local inFountain = teamNumParam(myTeamID, "moba_in_fountain", 0) == 1
	local ownedList, ownedSet = parseItemsList(teamStrParam(myTeamID, "moba_items"))

	local gold = 0
	if spGetTeamResources and myTeamID >= 0 then
		local m = spGetTeamResources(myTeamID, "metal")
		gold = mathMax(0, mathFloor((tonumber(m) or 0) + 0.5))
	end

	S.isSpec = isSpec
	S.myTeamID = myTeamID
	S.inFountain = inFountain
	S.gold = gold
	S.ownedList = ownedList
	S.ownedSet = ownedSet

	-- Subtle full-screen dim backdrop
	setCol(C.backdrop)
	glRect(0, 0, S.vsx, S.vsy)

	-- Centered Modal Positioned Cleanly Above Bottom Action Bar & Below Top HUD
	local modalW = 744 * s
	local modalH = 472 * s
	local dockTop = 108 * s
	if WG and WG.MobaActionBar and WG.MobaActionBar.GetPosition then
		local ok, pos = pcall(WG.MobaActionBar.GetPosition)
		if ok and type(pos) == "table" and type(pos[4]) == "number" and pos[4] > 0 then
			dockTop = pos[4] + 10 * s
		end
	end
	local x1 = mathFloor(S.vsx * 0.5 - modalW * 0.5)
	local y1 = mathFloor(mathMax(dockTop, (S.vsy - modalH) * 0.5 + 8 * s))
	if y1 + modalH > S.vsy - 72 * s then
		y1 = mathFloor(mathMax(18 * s, S.vsy - 72 * s - modalH))
	end
	local x2 = x1 + modalW
	local y2 = y1 + modalH
	S.modal = { x1, y1, x2, y2 }

	-- Outer Hextech Frame + Double Brushed-Gold Border
	drawChamferBox(x1, y1, x2, y2, 10 * s, 10 * s, 12 * s, 12 * s, C.bg, C.goldBorder, 1.8)
	drawChamferBox(x1 + 3.5 * s, y1 + 3.5 * s, x2 - 3.5 * s, y2 - 3.5 * s, 8 * s, 8 * s, 10 * s, 10 * s, nil, C.goldBorderDim, 1.0)
	setCol(C.goldBright, 0.78)
	glRect(x1 + 16 * s, y2 - 2.2 * s, x2 - 16 * s, y2)

	----------------------------------------------------------------------------
	-- HEADER BAR
	----------------------------------------------------------------------------
	local hdrY1 = y2 - 44 * s
	setCol(C.bgDark, 0.85)
	glRect(x1 + 4 * s, hdrY1, x2 - 4 * s, y2 - 4 * s)
	setCol(C.goldBorder, 0.42)
	glRect(x1 + 10 * s, hdrY1, x2 - 10 * s, hdrY1 + 1.2 * s)

	drawDiamond(x1 + 24 * s, (hdrY1 + y2) * 0.5, 5.5 * s, C.goldBright, nil)
	setCol(C.goldBright)
	glText("FOUNTAIN ITEM SHOP", x1 + 38 * s, (hdrY1 + y2) * 0.5, 13.5 * s, "vo")
	setCol(C.muted)
	glText("Metal = Gold  |  6 Slots Max  |  Press [P] or [Esc] to close", x1 + 218 * s, (hdrY1 + y2) * 0.5, 8.2 * s, "vo")

	-- Close [X] Button
	local closeX2 = x2 - 12 * s
	local closeX1 = closeX2 - 26 * s
	local closeY1 = hdrY1 + 9 * s
	local closeY2 = y2 - 9 * s
	S.closeBtn = { closeX1, closeY1, closeX2, closeY2 }
	local closeHov = pointInRect(mx, my, S.closeBtn)
	drawChamferBox(closeX1, closeY1, closeX2, closeY2, 3 * s, 3 * s, 3 * s, 3 * s, closeHov and C.redBg or C.bgSlot, closeHov and C.red or C.slateBorder, 1.2)
	setCol(closeHov and C.text or C.muted)
	glText("X", (closeX1 + closeX2) * 0.5, (closeY1 + closeY2) * 0.5, 11.0 * s, "cvo")

	-- Live Gold Pill in Header
	local goldPillX2 = closeX1 - 12 * s
	local goldPillX1 = goldPillX2 - 104 * s
	drawChamferBox(goldPillX1, closeY1, goldPillX2, closeY2, 4 * s, 4 * s, 4 * s, 4 * s, C.bgDark, C.goldBorder, 1.2)
	drawDiamond(goldPillX1 + 14 * s, (closeY1 + closeY2) * 0.5, 4.2 * s, C.goldBright, nil)
	setCol(C.goldBright)
	glText(formatGold(gold), goldPillX2 - 10 * s, (closeY1 + closeY2) * 0.5, 11.8 * s, "rvo")

	----------------------------------------------------------------------------
	-- FOUNTAIN STATUS BANNER
	----------------------------------------------------------------------------
	local banY2 = hdrY1 - 8 * s
	local banY1 = banY2 - 26 * s
	local banX1 = x1 + 16 * s
	local banX2 = x2 - 16 * s
	local banBg = inFountain and C.emeraldBg or C.amberBg
	local banBd = inFountain and C.emerald or C.amber
	local banMsg = inFountain
		and "IN FOUNTAIN  —  READY TO BUY & SELL (70% REFUND)"
		or "IN LANE  —  PRESS [B] TO RECALL TO FOUNTAIN TO PURCHASE"
	if isSpec then
		banBg = C.bgDark
		banBd = C.slateBorder
		banMsg = "SPECTATOR MODE  —  BROWSING ITEM CATALOG (READ-ONLY)"
	end
	drawChamferBox(banX1, banY1, banX2, banY2, 4 * s, 4 * s, 4 * s, 4 * s, banBg, banBd, 1.2)
	drawDiamond(banX1 + 14 * s, (banY1 + banY2) * 0.5, 3.8 * s, banBd, nil)
	setCol(inFountain and C.text or C.goldBright)
	glText(banMsg, banX1 + 26 * s, (banY1 + banY2) * 0.5, 9.0 * s, "vo")

	-- Temporary feedback message on right side of status banner
	if S.feedbackText and nowSec < S.feedbackUntil then
		setCol(S.feedbackCol or C.goldBright)
		glText(S.feedbackText, banX2 - 10 * s, (banY1 + banY2) * 0.5, 8.6 * s, "rvo")
	end

	----------------------------------------------------------------------------
	-- 3x3 ITEM CATALOG GRID (ALL 9 ITEMS)
	----------------------------------------------------------------------------
	local cols, rows = 3, 3
	local gridGapX = 12 * s
	local gridGapY = 10 * s
	local cardW = (modalW - 32 * s - (cols - 1) * gridGapX) / cols
	local cardH = 96 * s
	local gridTopY = banY1 - 10 * s

	S.cards = {}
	for idx = 1, mathMin(9, #CFG.itemOrder) do
		local itemId = CFG.itemOrder[idx]
		local item = CFG.items[itemId]
		if item then
			local cIdx = (idx - 1) % cols
			local rIdx = mathFloor((idx - 1) / cols)
			local cx1 = x1 + 16 * s + cIdx * (cardW + gridGapX)
			local cy2 = gridTopY - rIdx * (cardH + gridGapY)
			local cx2 = cx1 + cardW
			local cy1 = cy2 - cardH
			local cardRect = { cx1, cy1, cx2, cy2 }

			local canBuy, btnLabel, blockReason = evaluateItemState(item)
			local isOwnedUnique = (btnLabel == "OWNED")
			local cardHov = pointInRect(mx, my, cardRect)
			local ic = item.color or C.gold

			local cardBg = (cardHov and canBuy) and C.bgCardHover or C.bgCard
			local cardBd = (cardHov and canBuy) and C.goldBright
				or (isOwnedUnique and { C.emerald[1], C.emerald[2], C.emerald[3], 0.72 })
				or (cardHov and C.goldBorder)
				or C.slateBorder
			drawChamferBox(cx1, cy1, cx2, cy2, 5 * s, 5 * s, 5 * s, 5 * s, cardBg, cardBd, (cardHov and canBuy) and 1.6 or 1.1)

			-- Left Color Accent Rail
			setCol(ic, 0.85)
			glRect(cx1 + 1, cy1 + 6 * s, cx1 + 4 * s, cy2 - 6 * s)

			-- Emblem Square
			local embSize = 36 * s
			local ex1 = cx1 + 11 * s
			local ey2 = cy2 - 10 * s
			local ex2 = ex1 + embSize
			local ey1 = ey2 - embSize
			drawChamferBox(ex1, ey1, ex2, ey2, 3 * s, 3 * s, 3 * s, 3 * s, { ic[1] * 0.28, ic[2] * 0.28, ic[3] * 0.28, 0.96 }, ic, 1.3)
			setCol(ic, 0.42)
			glRect(ex1 + 2 * s, ey2 - 3.5 * s, ex2 - 2 * s, ey2 - 1.5 * s)
			setCol(C.text)
			glText(item.monogram or "IT", (ex1 + ex2) * 0.5, (ey1 + ey2) * 0.5, 11.5 * s, "cvo")

			-- Item Name + Tag + Cost
			local tx = ex2 + 8 * s
			setCol(C.text)
			glText(item.name, tx, cy2 - 17 * s, 9.8 * s, "vo")

			local tagStr = item.consumable and "CONSUMABLE" or (item.unique and "UNIQUE" or "STACKABLE")
			local tagCol = item.consumable and C.teal or (item.unique and C.cyan or C.muted)
			setCol(tagCol)
			glText(tagStr, tx, cy2 - 30 * s, 7.2 * s, "vo")

			-- Cost top-right
			local affordable = gold >= (item.cost or 0)
			setCol(affordable and C.goldBright or C.red)
			glText(formatGold(item.cost or 0), cx2 - 9 * s, cy2 - 17 * s, 10.2 * s, "rvo")

			-- Stat Summary Lines (2 lines cleanly positioned below emblem/header)
			local sumLines = wrapText(item.summary or "", 30)
			setCol(C.muted)
			for li = 1, mathMin(2, #sumLines) do
				glText(sumLines[li], cx1 + 11 * s, cy1 + 36 * s - (li - 1) * 11.5 * s, 7.8 * s, "vo")
			end

			-- Bottom-right BUY / Status Button
			local btnW = 74 * s
			local btnH = 21 * s
			local bx2 = cx2 - 8 * s
			local bx1 = bx2 - btnW
			local by1 = cy1 + 7 * s
			local by2 = by1 + btnH
			local btnRect = { bx1, by1, bx2, by2 }
			local btnHov = pointInRect(mx, my, btnRect)

			local btnBg, btnBd, btnTxtCol
			if canBuy then
				btnBg = (btnHov or cardHov) and C.goldBtnHover or C.goldBtn
				btnBd = (btnHov or cardHov) and C.goldBright or { C.goldBorder[1], C.goldBorder[2], C.goldBorder[3], 0.85 + 0.15 * pulse }
				btnTxtCol = C.goldBright
			elseif isOwnedUnique then
				btnBg = C.emeraldBg
				btnBd = C.emerald
				btnTxtCol = C.emerald
			else
				btnBg = C.bgDark
				btnBd = C.slateDim
				btnTxtCol = C.muted
			end
			drawChamferBox(bx1, by1, bx2, by2, 3 * s, 3 * s, 3 * s, 3 * s, btnBg, btnBd, canBuy and 1.3 or 1.0)
			setCol(btnTxtCol)
			glText(btnLabel, (bx1 + bx2) * 0.5, (by1 + by2) * 0.5, 8.0 * s, "cvo")

			S.cards[#S.cards + 1] = {
				item = item,
				rect = cardRect,
				btnRect = btnRect,
				canBuy = canBuy,
				blockReason = blockReason,
			}
		end
	end

	----------------------------------------------------------------------------
	-- BOTTOM INVENTORY STRIP (6 SLOTS — CLICK TO SELL AT 70% IN FOUNTAIN)
	----------------------------------------------------------------------------
	local invY1 = y1 + 12 * s
	local invY2 = invY1 + 58 * s
	local invX1 = x1 + 16 * s
	local invX2 = x2 - 16 * s
	drawChamferBox(invX1, invY1, invX2, invY2, 5 * s, 5 * s, 5 * s, 5 * s, C.bgDark, C.goldBorderDim, 1.1)

	local maxSlots = CFG.shopMaxSlots or 6
	local sellPct = mathFloor((CFG.shopSellRefundRatio or 0.70) * 100 + 0.5)
	setCol(C.goldBright)
	glText(stringFormat("INVENTORY (%d/%d)", #ownedList, maxSlots), invX1 + 12 * s, invY2 - 18 * s, 9.2 * s, "vo")
	setCol(inFountain and C.emerald or C.muted)
	glText(inFountain and ("Click slot to sell (" .. tostring(sellPct) .. "%)") or "Sell available in Fountain", invX1 + 12 * s, invY1 + 16 * s, 7.6 * s, "vo")

	local slotsLeft = invX1 + 154 * s
	local slotGap = 8 * s
	local slotW = ((invX2 - 10 * s) - slotsLeft - (maxSlots - 1) * slotGap) / maxSlots
	local slotH = 42 * s
	local slotY1 = invY1 + 8 * s
	local slotY2 = slotY1 + slotH

	S.invSlots = {}
	for i = 1, maxSlots do
		local sx1 = slotsLeft + (i - 1) * (slotW + slotGap)
		local sx2 = sx1 + slotW
		local sRect = { sx1, slotY1, sx2, slotY2 }
		local itemId = ownedList[i]
		local item = itemId and CFG.items[itemId]
		S.invSlots[i] = { slotIndex = i, item = item, rect = sRect }

		local hov = pointInRect(mx, my, sRect)
		if item then
			local ic = item.color or C.gold
			local sellVal = mathFloor((item.cost or 0) * (CFG.shopSellRefundRatio or 0.70) + 0.5)
			local canSell = inFountain and not isSpec
			local bgCol = (hov and canSell) and C.redBg or { ic[1] * 0.24, ic[2] * 0.24, ic[3] * 0.24, 0.95 }
			local bdCol = (hov and canSell) and C.red or ic
			drawChamferBox(sx1, slotY1, sx2, slotY2, 3 * s, 3 * s, 3 * s, 3 * s, bgCol, bdCol, hov and 1.5 or 1.1)
			setCol(C.text)
			glText(item.monogram or "IT", (sx1 + sx2) * 0.5, slotY2 - 14 * s, 10.5 * s, "cvo")
			if hov and canSell then
				setCol(C.goldBright)
				glText("SELL +" .. tostring(sellVal) .. "g", (sx1 + sx2) * 0.5, slotY1 + 11 * s, 7.4 * s, "cvo")
			else
				setCol(C.muted)
				local shortTitle = item.name or ""
				if #shortTitle > 11 then
					shortTitle = stringSub(shortTitle, 1, 10) .. "."
				end
				glText(shortTitle, (sx1 + sx2) * 0.5, slotY1 + 11 * s, 7.0 * s, "cvo")
			end
		else
			drawChamferBox(sx1, slotY1, sx2, slotY2, 3 * s, 3 * s, 3 * s, 3 * s, C.bgSlot, C.slateDim, 1.0)
			setCol(C.muted, 0.35)
			glText("SLOT " .. tostring(i), (sx1 + sx2) * 0.5, (slotY1 + slotY2) * 0.5, 7.6 * s, "cvo")
		end
	end
end

--------------------------------------------------------------------------------
-- Input Handling (Consumes Clicks Inside Modal & Closes on Backdrop/Esc/P)
--------------------------------------------------------------------------------
function widget:IsAbove(mx, my)
	if not S.mobaEnabled or not S.isOpen then
		return false
	end
	return true
end

function widget:GetTooltip(mx, my)
	if S.mobaEnabled and S.isOpen then
		return ""
	end
	return nil
end

function widget:MousePress(mx, my, button)
	if not S.mobaEnabled or not S.isOpen then
		return false
	end

	-- Clicking outside modal closes the shop cleanly without issuing terrain orders
	if not pointInRect(mx, my, S.modal) then
		S.isOpen = false
		return true
	end

	-- Close [X] button
	if S.closeBtn and pointInRect(mx, my, S.closeBtn) then
		if button == 1 then
			S.isOpen = false
		end
		return true
	end

	-- 3x3 Item Cards (Left click buys)
	if button == 1 then
		for i = 1, #S.cards do
			local c = S.cards[i]
			if pointInRect(mx, my, c.rect) then
				if c.canBuy then
					spSendLuaRulesMsg("moba_shop_buy:" .. c.item.id)
					setFeedback("Purchased " .. c.item.name .. "!", C.emerald)
				elseif c.blockReason then
					setFeedback(c.blockReason, C.amber)
				end
				return true
			end
		end

		-- Bottom Inventory Strip (Left or Right click sells when in Fountain)
		for i = 1, #S.invSlots do
			local sl = S.invSlots[i]
			if sl.item and pointInRect(mx, my, sl.rect) then
				if S.inFountain and not S.isSpec then
					local refund = mathFloor((sl.item.cost or 0) * (CFG.shopSellRefundRatio or 0.70) + 0.5)
					spSendLuaRulesMsg("moba_shop_sell:" .. tostring(sl.slotIndex))
					setFeedback("Sold " .. sl.item.name .. " (+" .. tostring(refund) .. "g)", C.goldBright)
				else
					setFeedback("Return to Fountain to sell items", C.amber)
				end
				return true
			end
		end
	elseif button == 3 then
		-- Also allow right-click on inventory slot to sell in Fountain
		for i = 1, #S.invSlots do
			local sl = S.invSlots[i]
			if sl.item and pointInRect(mx, my, sl.rect) then
				if S.inFountain and not S.isSpec then
					local refund = mathFloor((sl.item.cost or 0) * (CFG.shopSellRefundRatio or 0.70) + 0.5)
					spSendLuaRulesMsg("moba_shop_sell:" .. tostring(sl.slotIndex))
					setFeedback("Sold " .. sl.item.name .. " (+" .. tostring(refund) .. "g)", C.goldBright)
				end
				return true
			end
		end
	end

	-- Consume all clicks inside modal
	return true
end

function widget:KeyPress(key, mods, isRepeat)
	if not S.mobaEnabled or not S.isOpen or isRepeat then
		return false
	end
	if mods and (mods.ctrl or mods.alt or mods.meta) then
		return false
	end
	if key == 27 or key == 112 then -- Esc or P closes Shop
		S.isOpen = false
		return true
	end
	return false
end
