local glRect = gl.Rect
local glText = gl.Text
local mathFloor = math.floor
local mathMax = math.max
local mathMin = math.min
local stringFormat = string.format
local tableSort = table.sort

return function(ui, paint)
	local S = ui.S
	local R = ui.R
	local decodeJson = ui.decodeJson
	local numParam = ui.numParam
	local strParam = ui.strParam
	local isVersus = ui.isVersus
	local laneParam = ui.laneParam
	local laneName = ui.laneName
	local getLocalLane = ui.getLocalLane
	local formatCompactNum = ui.formatCompactNum
	local inRect = ui.inRect
	local C = paint.C
	local setCol = paint.setCol
	local drawPanel = paint.drawPanel
	local fitLabel = paint.fitLabel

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

	return {
		drawResignModal = drawResignModal,
		drawGameOverModal = drawGameOverModal,
		drawQuitModal = drawQuitModal,
	}
end
