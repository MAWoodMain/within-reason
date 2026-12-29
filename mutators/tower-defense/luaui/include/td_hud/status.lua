local glRect = gl.Rect
local glText = gl.Text
local glBeginEnd = gl.BeginEnd
local glVertex = gl.Vertex
local glLineWidth = gl.LineWidth
local mathFloor = math.floor
local mathCeil = math.ceil
local mathMax = math.max
local mathMin = math.min
local mathAbs = math.abs
local mathSin = math.sin
local stringFormat = string.format
local tableSort = table.sort

return function(ui, paint)
	local S = ui.S
	local R = ui.R
	local SIM_FPS = ui.SIM_FPS
	local numParam = ui.numParam
	local strParam = ui.strParam
	local isVersus = ui.isVersus
	local laneParam = ui.laneParam
	local laneName = ui.laneName
	local getLocalLane = ui.getLocalLane
	local canControl = ui.canControl
	local sabotageGroupById = ui.sabotageGroupById
	local getCurrentMetal = ui.getCurrentMetal
	local formatCompactNum = ui.formatCompactNum
	local inRect = ui.inRect
	local getLiveGameSpeed = ui.getLiveGameSpeed
	local C = paint.C
	local setCol = paint.setCol
	local drawPanel = paint.drawPanel
	local drawHeartGlyph = paint.drawHeartGlyph
	local drawHexGlyph = paint.drawHexGlyph
	local fitLabel = paint.fitLabel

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

	return {
		drawTopBar = drawTopBar,
		drawVersusStandings = drawVersusStandings,
		selectSabotageTarget = selectSabotageTarget,
		canPurchaseSabotage = canPurchaseSabotage,
		drawSabotageModal = drawSabotageModal,
		lifeColor = lifeColor,
	}
end
