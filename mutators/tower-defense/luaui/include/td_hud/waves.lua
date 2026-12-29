local glText = gl.Text
local mathFloor = math.floor
local mathMax = math.max
local mathMin = math.min
local stringSub = string.sub

return function(ui, paint)
	local S = ui.S
	local R = ui.R
	local isVersus = ui.isVersus
	local formatCompactNum = ui.formatCompactNum
	local C = paint.C
	local setCol = paint.setCol
	local drawPanel = paint.drawPanel
	local drawUnitPic = paint.drawUnitPic
	local drawDomainPill = paint.drawDomainPill
	local fitLabel = paint.fitLabel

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

	return {
		drawToastBanner = drawToastBanner,
		drawNextWaveCard = drawNextWaveCard,
		waveWarnings = waveWarnings,
	}
end
