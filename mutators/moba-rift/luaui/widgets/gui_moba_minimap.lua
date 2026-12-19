function widget:GetInfo()
	return {
		name = "MOBA Minimap Camp & Objective Timers",
		desc = "Draws jungle camp icons, Drake/Herald/Baron timers, Scuttle status, and downed inhibitor respawn rings on the minimap.",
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
local spGetModOptions = Spring.GetModOptions
local spGetAllUnits = Spring.GetAllUnits
local spGetUnitDefID = Spring.GetUnitDefID
local spGetUnitPosition = Spring.GetUnitPosition
local spGetUnitAllyTeam = Spring.GetUnitAllyTeam
local spGetUnitIsDead = Spring.GetUnitIsDead
local spGetLocalAllyTeamID = Spring.GetLocalAllyTeamID
local spGetSpectatingState = Spring.GetSpectatingState
local spGetTimer = Spring.GetTimer
local spDiffTimers = Spring.DiffTimers

local glColor = gl.Color
local glRect = gl.Rect
local glText = gl.Text
local glBeginEnd = gl.BeginEnd
local glVertex = gl.Vertex
local glLineWidth = gl.LineWidth
local glPushMatrix = gl.PushMatrix
local glPopMatrix = gl.PopMatrix

local GL_QUADS = GL.QUADS
local GL_LINE_LOOP = GL.LINE_LOOP
local GL_TRIANGLE_FAN = GL.TRIANGLE_FAN

local mathMax = math.max
local mathMin = math.min
local mathFloor = math.floor
local mathCeil = math.ceil
local mathSin = math.sin
local mathCos = math.cos
local mathPi = math.pi
local stringFormat = string.format
local stringFind = string.find

--------------------------------------------------------------------------------
-- Constants & Palette
--------------------------------------------------------------------------------
local SIM_FPS = 30
local RING_SEGMENTS = 20

local COL_BG_PILL = { 0.03, 0.05, 0.08, 0.84 }
local COL_BLUE_BUFF = { 0.220, 0.741, 0.973, 1.0 }
local COL_RED_BUFF = { 0.960, 0.290, 0.240, 1.0 }
local COL_MINOR_CAMP = { 0.860, 0.690, 0.340, 1.0 }
local COL_DRAKE = { 0.961, 0.620, 0.043, 1.0 }
local COL_BARON = { 0.659, 0.333, 0.969, 1.0 }
local COL_SCUTTLE = { 0.078, 0.722, 0.651, 1.0 }
local COL_BLUE_SIDE = { 0.231, 0.510, 0.965, 1.0 }
local COL_RED_SIDE = { 0.937, 0.267, 0.267, 1.0 }
local COL_WARD_FILL = { 0.160, 0.940, 0.740, 1.0 }
local COL_WARD_BORDER = { 0.040, 0.140, 0.130, 0.95 }
local COL_WARD_CORE = { 0.900, 1.000, 0.960, 0.95 }
local COL_WARD_RING_FILL = { 0.160, 0.920, 0.760, 0.08 }
local COL_WARD_RING_BORDER = { 0.200, 0.950, 0.800, 0.42 }
local COL_WARD_ENEMY_FILL = { 1.000, 0.360, 0.320, 0.95 }
local COL_WARD_ENEMY_RING_FILL = { 1.000, 0.320, 0.280, 0.06 }
local COL_WARD_ENEMY_RING_BORDER = { 1.000, 0.380, 0.340, 0.34 }
local COL_TEXT = { 0.973, 0.980, 0.988, 1.0 }

local WARD_POLL_INTERVAL = 0.50
local DEFAULT_WARD_SIGHT_FRAC = 0.090
local WARD_DIAMOND_R = 3.5

local FALLBACK_LAYOUT = {
	sides = {
		[0] = {
			lanes = {
				top = { inhibitor = { x = 0.072, z = 0.785 } },
				mid = { inhibitor = { x = 0.188, z = 0.812 } },
				bot = { inhibitor = { x = 0.215, z = 0.928 } },
			},
		},
		[1] = {
			lanes = {
				top = { inhibitor = { x = 0.785, z = 0.072 } },
				mid = { inhibitor = { x = 0.812, z = 0.188 } },
				bot = { inhibitor = { x = 0.928, z = 0.215 } },
			},
		},
	},
	jungleCamps = {
		{ id = "blue_blue", x = 0.252, z = 0.555 },
		{ id = "blue_gromp", x = 0.162, z = 0.402 },
		{ id = "blue_wolves", x = 0.240, z = 0.432 },
		{ id = "blue_raptors", x = 0.466, z = 0.642 },
		{ id = "blue_red", x = 0.512, z = 0.742 },
		{ id = "blue_krugs", x = 0.558, z = 0.828 },
		{ id = "red_blue", x = 0.748, z = 0.445 },
		{ id = "red_gromp", x = 0.838, z = 0.598 },
		{ id = "red_wolves", x = 0.760, z = 0.568 },
		{ id = "red_raptors", x = 0.534, z = 0.358 },
		{ id = "red_red", x = 0.488, z = 0.258 },
		{ id = "red_krugs", x = 0.442, z = 0.172 },
	},
	riverObjectives = {
		scuttle_top = { id = "scuttle_top", patrol = { { x = 0.282, z = 0.325 }, { x = 0.352, z = 0.368 } } },
		scuttle_bot = { id = "scuttle_bot", patrol = { { x = 0.648, z = 0.632 }, { x = 0.718, z = 0.675 } } },
		drake = { id = "drake", x = 0.658, z = 0.718 },
		herald = { id = "herald", x = 0.342, z = 0.282 },
		baron = { id = "baron", x = 0.342, z = 0.282 },
	},
}

local LANE_KEYS = { "top", "mid", "bot" }

--------------------------------------------------------------------------------
-- State
--------------------------------------------------------------------------------
local layout = FALLBACK_LAYOUT
local startTimer
local scuttleAnchors = {}
local inhibPoints = {}

local wardDefID = nil
local wardSightFracX = DEFAULT_WARD_SIGHT_FRAC
local wardSightFracZ = DEFAULT_WARD_SIGHT_FRAC
local mapSizeX = 0
local mapSizeZ = 0
local wardPollAccum = WARD_POLL_INTERVAL
local cachedWards = {}
local cachedWardCount = 0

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

local function formatMiniTimer(remSec)
	local total = mathCeil(mathMax(0, remSec))
	if total >= 60 then
		return stringFormat("%d:%02d", mathFloor(total / 60), total % 60)
	end
	return stringFormat("%ds", total)
end

local function computePatrolCenter(obj)
	if not obj then
		return nil
	end
	if obj.x and obj.z then
		return { x = obj.x, z = obj.z }
	end
	local patrol = obj.patrol
	if type(patrol) == "table" and #patrol > 0 then
		local sx, sz = 0, 0
		for i = 1, #patrol do
			sx = sx + (patrol[i].x or 0)
			sz = sz + (patrol[i].z or 0)
		end
		return { x = sx / #patrol, z = sz / #patrol }
	end
	return nil
end

local function cacheLayoutPoints()
	scuttleAnchors = {}
	inhibPoints = {}
	local ro = layout.riverObjectives or {}
	if ro.scuttle_top then
		scuttleAnchors[#scuttleAnchors + 1] = { id = "scuttle_top", pt = computePatrolCenter(ro.scuttle_top) }
	end
	if ro.scuttle_bot then
		scuttleAnchors[#scuttleAnchors + 1] = { id = "scuttle_bot", pt = computePatrolCenter(ro.scuttle_bot) }
	end
	local sides = layout.sides or {}
	for side = 0, 1 do
		local sData = sides[side]
		if sData and sData.lanes then
			for i = 1, #LANE_KEYS do
				local lane = LANE_KEYS[i]
				local lData = sData.lanes[lane]
				if lData and lData.inhibitor then
					inhibPoints[#inhibPoints + 1] = {
						side = side,
						lane = lane,
						key = "moba_inhib_" .. tostring(side) .. "_" .. lane,
						x = lData.inhibitor.x,
						z = lData.inhibitor.z,
					}
				end
			end
		end
	end
end

--------------------------------------------------------------------------------
-- Drawing Helpers
--------------------------------------------------------------------------------
local function drawDiamond(cx, cy, r, fillCol, borderCol, lineW, alpha)
	local a = alpha or 1
	if fillCol then
		glColor(fillCol[1], fillCol[2], fillCol[3], (fillCol[4] or 1) * a)
		glBeginEnd(GL_QUADS, function()
			glVertex(cx, cy + r)
			glVertex(cx + r, cy)
			glVertex(cx, cy - r)
			glVertex(cx - r, cy)
		end)
	end
	if borderCol then
		glColor(borderCol[1], borderCol[2], borderCol[3], (borderCol[4] or 1) * a)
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

local function drawCircle(cx, cy, r, fillCol, borderCol, lineW)
	if fillCol then
		glColor(fillCol[1], fillCol[2], fillCol[3], fillCol[4] or 1)
		glBeginEnd(GL_TRIANGLE_FAN, function()
			glVertex(cx, cy)
			for i = 0, RING_SEGMENTS do
				local ang = (i / RING_SEGMENTS) * mathPi * 2
				glVertex(cx + mathCos(ang) * r, cy + mathSin(ang) * r)
			end
		end)
	end
	if borderCol then
		glColor(borderCol[1], borderCol[2], borderCol[3], borderCol[4] or 1)
		glLineWidth(lineW or 1)
		glBeginEnd(GL_LINE_LOOP, function()
			for i = 0, RING_SEGMENTS - 1 do
				local ang = (i / RING_SEGMENTS) * mathPi * 2
				glVertex(cx + mathCos(ang) * r, cy + mathSin(ang) * r)
			end
		end)
		glLineWidth(1)
	end
end

local function drawTimerLabel(cx, cy, text, fontSize, textCol, maxW, maxH)
	local padX = fontSize * 0.34
	local halfW = (#text * fontSize * 0.30) + padX
	local halfH = fontSize * 0.62
	if maxW and maxH then
		cx = mathMax(halfW + 1, mathMin(maxW - halfW - 1, cx))
		cy = mathMax(halfH + 1, mathMin(maxH - halfH - 1, cy))
	end
	glColor(COL_BG_PILL[1], COL_BG_PILL[2], COL_BG_PILL[3], COL_BG_PILL[4])
	glRect(cx - halfW, cy - halfH, cx + halfW, cy + halfH)
	local tc = textCol or COL_TEXT
	glColor(tc[1], tc[2], tc[3], tc[4] or 1)
	glText(text, cx, cy, fontSize, "cvo")
end

local function campStyle(campID)
	if campID == "blue_blue" or campID == "red_blue" then
		return COL_BLUE_BUFF, true
	elseif campID == "blue_red" or campID == "red_red" then
		return COL_RED_BUFF, true
	end
	return COL_MINOR_CAMP, false
end

local function resolveWardDef()
	if wardDefID then
		return
	end
	if UnitDefNames and UnitDefNames["zzz_moba_ward"] and UnitDefNames["zzz_moba_ward"].id then
		wardDefID = UnitDefNames["zzz_moba_ward"].id
		local ud = UnitDefs and UnitDefs[wardDefID]
		local sight = ud and tonumber(ud.sightDistance)
		if sight and sight > 0 and mapSizeX > 0 and mapSizeZ > 0 then
			wardSightFracX = mathMax(0.055, mathMin(0.16, sight / mapSizeX))
			wardSightFracZ = mathMax(0.055, mathMin(0.16, sight / mapSizeZ))
		end
	end
end

local function refreshCachedWards()
	cachedWardCount = 0
	if not wardDefID then
		resolveWardDef()
		if not wardDefID then
			return
		end
	end
	if mapSizeX <= 0 or mapSizeZ <= 0 or not spGetAllUnits or not spGetUnitDefID or not spGetUnitPosition then
		return
	end
	local units = spGetAllUnits()
	if not units then
		return
	end
	local isSpec = spGetSpectatingState and select(1, spGetSpectatingState()) or false
	local myAllyTeam = spGetLocalAllyTeamID and spGetLocalAllyTeamID() or nil

	for i = 1, #units do
		local uid = units[i]
		if spGetUnitDefID(uid) == wardDefID and not (spGetUnitIsDead and spGetUnitIsDead(uid)) then
			local wx, _, wz = spGetUnitPosition(uid)
			if wx and wz then
				local uAlly = spGetUnitAllyTeam and spGetUnitAllyTeam(uid) or nil
				local isAlly
				if isSpec then
					isAlly = (uAlly == nil or uAlly == 0)
				else
					isAlly = (myAllyTeam ~= nil and uAlly == myAllyTeam)
				end
				if isAlly or isSpec or (uAlly ~= nil) then
					cachedWardCount = cachedWardCount + 1
					local entry = cachedWards[cachedWardCount]
					if not entry then
						entry = { fx = 0, fz = 0, isAlly = true }
						cachedWards[cachedWardCount] = entry
					end
					entry.fx = wx / mapSizeX
					entry.fz = wz / mapSizeZ
					entry.isAlly = isAlly
				end
			end
		end
	end
end

local function drawWardEllipse(cx, cy, rx, rz, fillCol, borderCol, lineW)
	if fillCol then
		glColor(fillCol[1], fillCol[2], fillCol[3], fillCol[4] or 1)
		glBeginEnd(GL_TRIANGLE_FAN, function()
			glVertex(cx, cy)
			for i = 0, RING_SEGMENTS do
				local ang = (i / RING_SEGMENTS) * mathPi * 2
				glVertex(cx + mathCos(ang) * rx, cy + mathSin(ang) * rz)
			end
		end)
	end
	if borderCol then
		glColor(borderCol[1], borderCol[2], borderCol[3], borderCol[4] or 1)
		glLineWidth(lineW or 1)
		glBeginEnd(GL_LINE_LOOP, function()
			for i = 0, RING_SEGMENTS - 1 do
				local ang = (i / RING_SEGMENTS) * mathPi * 2
				glVertex(cx + mathCos(ang) * rx, cy + mathSin(ang) * rz)
			end
		end)
		glLineWidth(1)
	end
end

local function drawWardDiamond(cx, cy, r, fillCol, borderCol, coreCol)
	glColor(fillCol[1], fillCol[2], fillCol[3], fillCol[4] or 1)
	glBeginEnd(GL_QUADS, function()
		glVertex(cx, cy + r)
		glVertex(cx + r, cy)
		glVertex(cx, cy - r)
		glVertex(cx - r, cy)
	end)
	glColor(borderCol[1], borderCol[2], borderCol[3], borderCol[4] or 1)
	glLineWidth(1.0)
	glBeginEnd(GL_LINE_LOOP, function()
		glVertex(cx, cy + r)
		glVertex(cx + r, cy)
		glVertex(cx, cy - r)
		glVertex(cx - r, cy)
	end)
	-- Inner bright eye pupil diamond
	local cr = r * 0.42
	glColor(coreCol[1], coreCol[2], coreCol[3], coreCol[4] or 1)
	glBeginEnd(GL_QUADS, function()
		glVertex(cx, cy + cr)
		glVertex(cx + cr, cy)
		glVertex(cx, cy - cr)
		glVertex(cx - cr, cy)
	end)
	glLineWidth(1)
end

--------------------------------------------------------------------------------
-- Widget Callins
--------------------------------------------------------------------------------
function widget:Initialize()
	if not isMobaMode() then
		widgetHandler:RemoveWidget(self)
		return
	end
	startTimer = spGetTimer()
	mapSizeX = (Game and Game.mapSizeX) or 0
	mapSizeZ = (Game and Game.mapSizeZ) or 0
	if VFS and VFS.Include then
		local ok, loaded = pcall(VFS.Include, "luarules/configs/moba_rift_layout.lua")
		if ok and type(loaded) == "table" then
			layout = loaded
		end
	end
	cacheLayoutPoints()
	resolveWardDef()
	refreshCachedWards()
end

function widget:Update(dt)
	wardPollAccum = wardPollAccum + (dt or 0)
	if wardPollAccum >= WARD_POLL_INTERVAL then
		wardPollAccum = 0
		refreshCachedWards()
	end
end

function widget:DrawInMiniMap(sx, sy)
	if not sx or not sy or sx <= 0 or sy <= 0 then
		return
	end

	local curFrame = spGetGameFrame() or 0
	local nowSec = startTimer and spDiffTimers(spGetTimer(), startTimer) or (curFrame / SIM_FPS)
	local pulse = 0.5 + 0.5 * mathSin(nowSec * 5.0)
	local minDim = mathMin(sx, sy)
	local fontSmall = mathMax(7.0, mathMin(10.5, minDim * 0.036))
	local fontObj = mathMax(8.0, mathMin(12.0, minDim * 0.043))

	glPushMatrix()

	-- 1. Jungle Camps (Blue/Red buffs + minor camps)
	local camps = layout.jungleCamps or {}
	for i = 1, #camps do
		local c = camps[i]
		if c.id and c.x and c.z then
			local mx = c.x * sx
			local my = (1.0 - c.z) * sy
			local col, isMajor = campStyle(c.id)
			local respawnFrame = numParam("moba_camp_" .. c.id .. "_respawn", 0)
			if respawnFrame > curFrame then
				local remSec = (respawnFrame - curFrame) / SIM_FPS
				if isMajor then
					local r = mathMax(4.2, minDim * 0.022)
					drawDiamond(mx, my, r, nil, { col[1], col[2], col[3], 0.55 }, 1.2)
					drawTimerLabel(mx, my - r - fontSmall * 0.55, formatMiniTimer(remSec), fontSmall, col, sx, sy)
				else
					local r = mathMax(2.6, minDim * 0.013)
					drawCircle(mx, my, r, nil, { col[1], col[2], col[3], 0.45 }, 1.0)
					if remSec <= 60 then
						drawTimerLabel(mx, my, formatMiniTimer(remSec), fontSmall * 0.88, col, sx, sy)
					end
				end
			else
				if isMajor then
					local r = mathMax(4.5, minDim * 0.024)
					drawDiamond(mx, my, r, col, { 0.04, 0.06, 0.10, 0.95 }, 1.2)
				else
					local r = mathMax(2.4, minDim * 0.012)
					drawCircle(mx, my, r, col, { 0.04, 0.06, 0.10, 0.85 }, 1.0)
				end
			end
		end
	end

	-- 2. Scuttle Crabs (teal dot when alive)
	for i = 1, #scuttleAnchors do
		local sc = scuttleAnchors[i]
		if sc.pt then
			local mx = sc.pt.x * sx
			local my = (1.0 - sc.pt.z) * sy
			local respawnFrame = numParam("moba_camp_" .. sc.id .. "_respawn", 0)
			local r = mathMax(3.0, minDim * 0.015)
			if respawnFrame > curFrame then
				drawCircle(mx, my, r * 0.85, nil, { COL_SCUTTLE[1], COL_SCUTTLE[2], COL_SCUTTLE[3], 0.42 }, 1.0)
			else
				drawCircle(mx, my, r, COL_SCUTTLE, { 0.04, 0.06, 0.10, 0.90 }, 1.1)
			end
		end
	end

	-- 3. Drake Pit
	local ro = layout.riverObjectives or {}
	if ro.drake and ro.drake.x and ro.drake.z then
		local mx = ro.drake.x * sx
		local my = (1.0 - ro.drake.z) * sy
		local r = mathMax(6.0, minDim * 0.032)
		local alive = numParam("moba_drake_alive", 0) == 1
		local nextFrame = numParam("moba_next_drake_frame", 0)
		if alive then
			drawCircle(mx, my, r + 2.2 * pulse, nil, { COL_DRAKE[1], COL_DRAKE[2], COL_DRAKE[3], 0.35 + 0.35 * pulse }, 1.4)
			drawDiamond(mx, my, r, COL_DRAKE, { 1, 1, 1, 0.85 }, 1.4)
		elseif nextFrame > curFrame then
			drawDiamond(mx, my, r * 0.9, { 0.10, 0.07, 0.02, 0.75 }, { COL_DRAKE[1], COL_DRAKE[2], COL_DRAKE[3], 0.75 }, 1.3)
			drawTimerLabel(mx, my - r - fontObj * 0.62, formatMiniTimer((nextFrame - curFrame) / SIM_FPS), fontObj, COL_DRAKE, sx, sy)
		end
	end

	-- 4. Herald / Baron Pit
	local pitObj = ro.baron or ro.herald
	if pitObj and pitObj.x and pitObj.z then
		local mx = pitObj.x * sx
		local my = (1.0 - pitObj.z) * sy
		local r = mathMax(6.2, minDim * 0.033)
		local alive = (numParam("moba_baron_alive", 0) == 1) or (numParam("moba_herald_alive", 0) == 1)
		local nextFrame = numParam("moba_next_baron_frame", 0)
		if alive then
			drawCircle(mx, my, r + 2.2 * pulse, nil, { COL_BARON[1], COL_BARON[2], COL_BARON[3], 0.38 + 0.35 * pulse }, 1.4)
			drawDiamond(mx, my, r, COL_BARON, { 1, 1, 1, 0.88 }, 1.4)
		elseif nextFrame > curFrame then
			drawDiamond(mx, my, r * 0.9, { 0.09, 0.04, 0.13, 0.75 }, { COL_BARON[1], COL_BARON[2], COL_BARON[3], 0.75 }, 1.3)
			drawTimerLabel(mx, my - r - fontObj * 0.62, formatMiniTimer((nextFrame - curFrame) / SIM_FPS), fontObj, COL_BARON, sx, sy)
		end
	end

	-- 5. Downed Inhibitors (flashing ring + respawn timer)
	for i = 1, #inhibPoints do
		local info = inhibPoints[i]
		local respawnFrame = numParam(info.key, 0)
		if respawnFrame > curFrame then
			local mx = info.x * sx
			local my = (1.0 - info.z) * sy
			local remSec = (respawnFrame - curFrame) / SIM_FPS
			local sideCol = (info.side == 0) and COL_BLUE_SIDE or COL_RED_SIDE
			local blinkCol = (pulse > 0.5) and { 0.45, 0.95, 1.0, 0.95 } or sideCol
			local r = mathMax(5.8, minDim * 0.029)
			drawCircle(mx, my, r + 1.8 * pulse, { sideCol[1], sideCol[2], sideCol[3], 0.25 }, blinkCol, 1.8)
			drawTimerLabel(mx, my + r + fontSmall * 0.65, formatMiniTimer(remSec), fontSmall, sideCol, sx, sy)
		end
	end

	-- 6. Visible Wards (zzz_moba_ward) — glowing eye diamond + subtle vision ring
	if cachedWardCount > 0 then
		local rx = wardSightFracX * sx
		local rz = wardSightFracZ * sy
		for i = 1, cachedWardCount do
			local w = cachedWards[i]
			if w then
				local mx = w.fx * sx
				local my = (1.0 - w.fz) * sy
				if w.isAlly then
					drawWardEllipse(mx, my, rx, rz, COL_WARD_RING_FILL, COL_WARD_RING_BORDER, 1.0)
					drawWardDiamond(mx, my, WARD_DIAMOND_R, COL_WARD_FILL, COL_WARD_BORDER, COL_WARD_CORE)
				else
					drawWardEllipse(mx, my, rx, rz, COL_WARD_ENEMY_RING_FILL, COL_WARD_ENEMY_RING_BORDER, 1.0)
					drawWardDiamond(mx, my, WARD_DIAMOND_R, COL_WARD_ENEMY_FILL, COL_WARD_BORDER, COL_WARD_CORE)
				end
			end
		end
	end

	glPopMatrix()
	glColor(1, 1, 1, 1)
	glLineWidth(1)
end
