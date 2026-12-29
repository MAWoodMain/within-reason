local spGetGameFrame = Spring.GetGameFrame
local spGetUnitRulesParam = Spring.GetUnitRulesParam
local spGetUnitDefID = Spring.GetUnitDefID
local spGetUnitExperience = Spring.GetUnitExperience
local glRect = gl.Rect
local glText = gl.Text
local mathFloor = math.floor
local mathMax = math.max
local mathMin = math.min
local stringSub = string.sub
local stringFormat = string.format
local tableConcat = table.concat

return function(ui, paint)
	local S = ui.S
	local R = ui.R
	local SIM_FPS = ui.SIM_FPS
	local MAX_RANK = ui.MAX_RANK
	local RANK_THRESHOLDS = ui.RANK_THRESHOLDS
	local numParam = ui.numParam
	local laneCooldown = ui.laneCooldown
	local formatCompactNum = ui.formatCompactNum
	local formatCategoryLabel = ui.formatCategoryLabel
	local inRect = ui.inRect
	local selectedTowers = ui.selectedTowers
	local saleKey = ui.saleKey
	local armed = ui.armed
	local C = paint.C
	local setCol = paint.setCol
	local drawPanel = paint.drawPanel
	local drawUnitPic = paint.drawUnitPic
	local drawDomainPill = paint.drawDomainPill
	local wrapTextTwoLines = paint.wrapTextTwoLines
	local fitLabel = paint.fitLabel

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

	return {
		drawBuildDock = drawBuildDock,
		targetModes = targetModes,
		drawTacticalAndInspector = drawTacticalAndInspector,
	}
end
