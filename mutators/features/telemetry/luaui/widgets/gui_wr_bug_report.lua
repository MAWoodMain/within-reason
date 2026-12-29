function widget:GetInfo()
	return {
		name = "Within Reason Bug Reporter",
		desc = "Universal 1-click in-game bug & balance reporter [F9] with console error ring buffer and context snapshot.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = 1000,
		enabled = true,
	}
end

--------------------------------------------------------------------------------
-- Localized Spring, OpenGL & Lua APIs
--------------------------------------------------------------------------------
local spGetModOptions = Spring.GetModOptions
local spGetGameFrame = Spring.GetGameFrame
local spGetGameRulesParam = Spring.GetGameRulesParam
local spGetTeamRulesParam = Spring.GetTeamRulesParam
local spGetUnitRulesParam = Spring.GetUnitRulesParam
local spGetTeamResources = Spring.GetTeamResources
local spGetMyTeamID = Spring.GetMyTeamID or Spring.GetLocalTeamID
local spGetSpectatingState = Spring.GetSpectatingState
local spGetSelectedUnits = Spring.GetSelectedUnits
local spGetUnitDefID = Spring.GetUnitDefID
local spGetUnitHealth = Spring.GetUnitHealth
local spGetUnitExperience = Spring.GetUnitExperience
local spGetUnitPosition = Spring.GetUnitPosition
local spGetCameraState = Spring.GetCameraState
local spGetMouseState = Spring.GetMouseState
local spTraceScreenRay = Spring.TraceScreenRay
local spGetViewGeometry = Spring.GetViewGeometry
local spSendLuaRulesMsg = Spring.SendLuaRulesMsg
local spIsGUIHidden = Spring.IsGUIHidden
local spIsUserWriting = Spring.IsUserWriting
local spGetTimer = Spring.GetTimer
local spDiffTimers = Spring.DiffTimers
local spGetKeyCode = Spring.GetKeyCode
local spEcho = Spring.Echo

local glColor = gl.Color
local glRect = gl.Rect
local glText = gl.Text
local glBeginEnd = gl.BeginEnd
local glVertex = gl.Vertex
local glLineWidth = gl.LineWidth

local GL_POLYGON = GL.POLYGON
local GL_LINE_LOOP = GL.LINE_LOOP

local mathFloor = math.floor
local mathMax = math.max
local mathMin = math.min
local mathHuge = math.huge
local stringByte = string.byte
local stringChar = string.char
local stringFormat = string.format
local stringFind = string.find
local stringLower = string.lower
local stringMatch = string.match
local stringSub = string.sub
local tableConcat = table.concat
local tableRemove = table.remove

--------------------------------------------------------------------------------
-- Constants & Categories
--------------------------------------------------------------------------------
local SIM_FPS = 30
local KEY_F9 = (spGetKeyCode and spGetKeyCode("f9")) or 290
local KEY_ESCAPE = 27
local KEY_RETURN = 13
local KEY_KP_ENTER = 271
local KEY_BACKSPACE = 8

local MAX_ERROR_RING = 30
local MAX_ERROR_LINE_LEN = 220
local MAX_REPORT_ERRORS = 8
local MAX_SELECTED_UNITS = 5
local MAX_NOTE_LEN = 220
local MAX_PAYLOAD_BYTES = 3800 -- safe margin below 4096-byte server cap
local TOAST_DURATION_SEC = 1.5

local ERROR_PATTERNS = {
	"cobthread",
	"stack traceback",
	"attempt to",
	"failed to load",
	"could not load",
	"invalid model",
	"removed widget:",
	"removed gadget:",
	"lua_err",
}

local BENIGN_CONSOLE_SUBSTRINGS = {
	'[setconfigint] key "advsky" is deprecated',
	"removed ceg_test_projectile_unit_ceg_test_projectile weapondef, missing model",
	"grass: failed to load image for grass:",
}

local CATEGORIES = {
	{ id = "bug",     label = "Bug",       col = { 0.94, 0.30, 0.32, 1.0 }, bg = { 0.28, 0.07, 0.09, 0.95 } },
	{ id = "balance", label = "Balance",   col = { 0.97, 0.65, 0.14, 1.0 }, bg = { 0.27, 0.16, 0.04, 0.95 } },
	{ id = "ui",      label = "UI",        col = { 0.22, 0.76, 0.98, 1.0 }, bg = { 0.06, 0.19, 0.29, 0.95 } },
	{ id = "pathing", label = "Pathing",   col = { 0.12, 0.84, 0.56, 1.0 }, bg = { 0.05, 0.22, 0.15, 0.95 } },
	{ id = "crash",   label = "Crash/Err", col = { 0.95, 0.42, 0.76, 1.0 }, bg = { 0.25, 0.08, 0.21, 0.95 } },
	{ id = "note",    label = "Note",      col = { 0.72, 0.80, 0.90, 1.0 }, bg = { 0.12, 0.16, 0.24, 0.95 } },
}

local VALID_CATEGORIES = {
	bug = true,
	balance = true,
	ui = true,
	pathing = true,
	crash = true,
	lag = true,
	note = true,
}

local COL = {
	bg        = { 0.035, 0.058, 0.098, 0.93 },
	bgDark    = { 0.020, 0.032, 0.060, 0.96 },
	bgHover   = { 0.085, 0.135, 0.215, 0.98 },
	border    = { 0.280, 0.380, 0.520, 0.80 },
	borderDim = { 0.200, 0.275, 0.385, 0.65 },
	accent    = { 0.965, 0.650, 0.145, 1.00 },
	emerald   = { 0.120, 0.855, 0.545, 1.00 },
	emeraldBg = { 0.045, 0.220, 0.145, 0.95 },
	red       = { 0.950, 0.290, 0.310, 1.00 },
	text      = { 0.965, 0.978, 0.992, 1.00 },
	muted     = { 0.600, 0.675, 0.770, 1.00 },
}

--------------------------------------------------------------------------------
-- State
--------------------------------------------------------------------------------
local S = {
	vsx = 1920,
	vsy = 1080,
	scale = 1.0,
	startTimer = nil,
	elapsed = 0,

	isOpen = false,
	inputFocused = false,
	noteText = "",
	defaultCategory = "bug",
	reportCount = 0,
	toastMsg = "",
	toastUntil = 0,

	errorRing = {},
}

local R = {
	pill = nil,
	bar = nil,
	closeBtn = nil,
	inputBox = nil,
	sendBtn = nil,
	catBtns = {},
}

--------------------------------------------------------------------------------
-- Safe Self-Contained Compact JSON Encoder (Lua 5.1)
--------------------------------------------------------------------------------
local ARRAY_MT = {}

local function markArray(tbl)
	return setmetatable(tbl, ARRAY_MT)
end

local function isFiniteNumber(v)
	return type(v) == "number" and v == v and v ~= mathHuge and v ~= -mathHuge
end

local function roundN(v, decimals)
	if not isFiniteNumber(v) then
		return nil
	end
	local mult = 10 ^ (decimals or 2)
	local r = mathFloor(v * mult + 0.5) / mult
	if r == 0 then
		return 0
	end
	return r
end

local function jsonEscapeString(str)
	local s = tostring(str or "")
	local out = { '"' }
	for i = 1, #s do
		local b = stringByte(s, i)
		if b == 34 then
			out[#out + 1] = '\\"'
		elseif b == 92 then
			out[#out + 1] = "\\\\"
		elseif b == 10 then
			out[#out + 1] = "\\n"
		elseif b == 13 then
			out[#out + 1] = "\\r"
		elseif b == 9 then
			out[#out + 1] = "\\t"
		elseif b < 32 or b == 127 then
			out[#out + 1] = stringFormat("\\u%04x", b)
		else
			out[#out + 1] = stringChar(b)
		end
	end
	out[#out + 1] = '"'
	return tableConcat(out)
end

local function isArrayTable(tbl)
	if getmetatable(tbl) == ARRAY_MT then
		return true
	end
	local count = 0
	for k in pairs(tbl) do
		if type(k) ~= "number" or k < 1 or mathFloor(k) ~= k then
			return false
		end
		count = count + 1
	end
	if count == 0 then
		return false
	end
	return count == #tbl
end

local encodeJsonValue

local function encodeJsonTable(tbl, depth)
	if depth > 10 then
		return "{}"
	end
	if isArrayTable(tbl) then
		local parts = {}
		for i = 1, #tbl do
			local encoded = encodeJsonValue(tbl[i], depth + 1)
			parts[#parts + 1] = encoded or "null"
		end
		return "[" .. tableConcat(parts, ",") .. "]"
	end

	local keys = {}
	for k in pairs(tbl) do
		if type(k) == "string" or type(k) == "number" then
			keys[#keys + 1] = k
		end
	end
	table.sort(keys, function(a, b)
		return tostring(a) < tostring(b)
	end)

	local parts = {}
	for i = 1, #keys do
		local k = keys[i]
		local encodedVal = encodeJsonValue(tbl[k], depth + 1)
		if encodedVal ~= nil then
			parts[#parts + 1] = jsonEscapeString(tostring(k)) .. ":" .. encodedVal
		end
	end
	return "{" .. tableConcat(parts, ",") .. "}"
end

encodeJsonValue = function(val, depth)
	local t = type(val)
	if t == "nil" then
		return nil
	elseif t == "boolean" then
		return val and "true" or "false"
	elseif t == "number" then
		if not isFiniteNumber(val) then
			return "0"
		end
		if mathFloor(val) == val then
			return stringFormat("%d", val)
		end
		local formatted = stringFormat("%.4f", val)
		formatted = formatted:gsub("0+$", ""):gsub("%.$", "")
		if formatted == "-0" or formatted == "" then
			return "0"
		end
		return formatted
	elseif t == "string" then
		return jsonEscapeString(val)
	elseif t == "table" then
		return encodeJsonTable(val, depth or 0)
	end
	return nil
end

local function encodeJson(val)
	return encodeJsonValue(val, 0) or "{}"
end

--------------------------------------------------------------------------------
-- Console Error Ring Buffer
--------------------------------------------------------------------------------
local function stripRecoilColorCodes(str)
	if type(str) ~= "string" then
		return ""
	end
	local s = str:gsub("\255...", ""):gsub("\008", "")
	return s
end

local function trimString(str)
	if type(str) ~= "string" then
		return ""
	end
	local s = stripRecoilColorCodes(str):gsub("[\r\n]+", " ")
	s = s:match("^%s*(.-)%s*$") or ""
	return s
end

local function isBenignConsoleLine(low)
	-- BAR cannot infer extra sides by prefix. The faction queue widget
	-- handles the conversion, including rebuilding Quick Start suggestions.
	if stringFind(low, "[pregame queue] warning: could not determine sides for conversion:", 1, true)
		and stringFind(low, "name: zzz_", 1, true)
		and stringFind(low, "non-critical load error.", 1, true) then
		return true
	end
	if stringFind(low, "[wr bug]", 1, true) then
		return true
	end
	if stringFind(low, "failed to load:", 1, true) and stringFind(low, "(no getinfo() call)", 1, true) then
		return true
	end
	for i = 1, #BENIGN_CONSOLE_SUBSTRINGS do
		if stringFind(low, BENIGN_CONSOLE_SUBSTRINGS[i], 1, true) then
			return true
		end
	end
	return false
end

local function isErrorConsoleLine(line)
	if line == "" then
		return false
	end
	local low = stringLower(line)
	if isBenignConsoleLine(low) then
		return false
	end
	-- A normal unit or widget name (for example zzz_dust_terrorist)
	-- can contain "error". Keep real messages about that unit reportable.
	if stringFind(low, "%f[%a]error") or stringFind(low, "luaerror", 1, true) or stringFind(low, "glerror", 1, true) then
		return true
	end
	for i = 1, #ERROR_PATTERNS do
		if stringFind(low, ERROR_PATTERNS[i], 1, true) then
			return true
		end
	end
	return false
end

local function recordConsoleError(msg)
	local clean = trimString(msg)
	if not isErrorConsoleLine(clean) then
		return false
	end
	if #clean > MAX_ERROR_LINE_LEN then
		clean = stringSub(clean, 1, MAX_ERROR_LINE_LEN - 3) .. "..."
	end
	if #S.errorRing >= MAX_ERROR_RING then
		tableRemove(S.errorRing, 1)
	end
	S.errorRing[#S.errorRing + 1] = clean
	return true
end

local function getDeduplicatedErrors(limit, maxLen)
	local lim = limit or MAX_REPORT_ERRORS
	local lenCap = maxLen or MAX_ERROR_LINE_LEN
	local seen = {}
	local out = {}
	if lim <= 0 then
		return markArray(out)
	end
	for i = #S.errorRing, 1, -1 do
		local line = S.errorRing[i]
		if type(line) == "string" and line ~= "" then
			if #line > lenCap then
				line = stringSub(line, 1, mathMax(4, lenCap - 3)) .. "..."
			end
			if not seen[line] then
				seen[line] = true
				out[#out + 1] = line
				if #out >= lim then
					break
				end
			end
		end
	end
	return markArray(out)
end

local function getRecentErrorsCopy()
	local copy = {}
	for i = 1, #S.errorRing do
		copy[i] = S.errorRing[i]
	end
	return copy
end

--------------------------------------------------------------------------------
-- Game Context Snapshot & Payload Budget Builder
--------------------------------------------------------------------------------
local function numGameParam(key, fallback)
	local v = spGetGameRulesParam and spGetGameRulesParam(key)
	if v == nil then
		return fallback
	end
	return tonumber(v) or fallback
end

local function strGameParam(key, fallback)
	local v = spGetGameRulesParam and spGetGameRulesParam(key)
	if v == nil then
		return fallback
	end
	return tostring(v)
end

local function numTeamParam(teamID, key, fallback)
	if not teamID or teamID < 0 or not spGetTeamRulesParam then
		return fallback
	end
	local v = spGetTeamRulesParam(teamID, key)
	if v == nil then
		return fallback
	end
	return tonumber(v) or fallback
end

local function formatClockMMSS(frame)
	local totalSec = mathMax(0, mathFloor((tonumber(frame) or 0) / SIM_FPS))
	local mins = mathFloor(totalSec / 60)
	local secs = totalSec % 60
	return stringFormat("%02d:%02d", mins, secs)
end

local function resolveLocalTeamID(modOpts)
	local isSpec = spGetSpectatingState and select(1, spGetSpectatingState()) == true
	if not isSpec and spGetMyTeamID then
		local tid = spGetMyTeamID()
		if tid ~= nil and tid >= 0 then
			return tid
		end
	end
	local tdTeam = tonumber(modOpts and modOpts.td_player_team)
	if tdTeam ~= nil and tdTeam >= 0 then
		return tdTeam
	end
	return 0
end

local function captureCameraState()
	if not spGetCameraState then
		return nil
	end
	local ok, cs = pcall(spGetCameraState)
	if not ok or type(cs) ~= "table" then
		return nil
	end
	local out = {}
	if type(cs.name) == "string" and cs.name ~= "" then
		out.name = stringSub(cs.name, 1, 32)
	end
	local numKeys = { "px", "py", "pz", "rx", "ry", "dist", "height" }
	for i = 1, #numKeys do
		local k = numKeys[i]
		local r = roundN(tonumber(cs[k]), 2)
		if r ~= nil then
			out[k] = r
		end
	end
	if next(out) == nil then
		return nil
	end
	return out
end

local function captureCursorWorld()
	if not spGetMouseState or not spTraceScreenRay then
		return nil
	end
	local mx, my = spGetMouseState()
	if not mx or not my then
		return nil
	end
	local ok, kind, pos = pcall(spTraceScreenRay, mx, my, true, false, true)
	if not ok or not kind then
		return nil
	end
	if kind == "ground" and type(pos) == "table" then
		local x = roundN(tonumber(pos[1]), 1)
		local z = roundN(tonumber(pos[3]), 1)
		if x ~= nil and z ~= nil then
			return { x = x, z = z }
		end
	elseif kind == "unit" and type(pos) == "number" and spGetUnitPosition then
		local ux, _, uz = spGetUnitPosition(pos)
		local x = roundN(tonumber(ux), 1)
		local z = roundN(tonumber(uz), 1)
		if x ~= nil and z ~= nil then
			return { x = x, z = z }
		end
	end
	return nil
end

local function captureSelectedUnits()
	if not spGetSelectedUnits then
		return nil
	end
	local sel = spGetSelectedUnits()
	if type(sel) ~= "table" or #sel == 0 then
		return nil
	end
	local list = {}
	for i = 1, mathMin(#sel, MAX_SELECTED_UNITS) do
		local uid = sel[i]
		if type(uid) == "number" and uid >= 0 then
			local udid = spGetUnitDefID and spGetUnitDefID(uid)
			local ud = udid and UnitDefs and UnitDefs[udid]
			local defName = (ud and type(ud.name) == "string" and ud.name ~= "") and ud.name or ("unitdef_" .. tostring(udid or 0))
			local entry = {
				unitID = mathFloor(uid),
				defName = stringSub(defName, 1, 64),
			}
			if spGetUnitHealth then
				local hp, maxHp = spGetUnitHealth(uid)
				local rHp = roundN(tonumber(hp), 1)
				local rMax = roundN(tonumber(maxHp), 1)
				if rHp ~= nil then entry.hp = rHp end
				if rMax ~= nil then entry.maxHp = rMax end
			end
			if spGetUnitExperience then
				local rawXp = spGetUnitExperience(uid)
				local xp = roundN(tonumber(rawXp), 2)
				if xp ~= nil then entry.xp = xp end
			end
			if spGetUnitRulesParam then
				local rawRank = spGetUnitRulesParam(uid, "td_rank")
				local rawKills = spGetUnitRulesParam(uid, "td_kills")
				local tdRank = tonumber(rawRank)
				local tdKills = tonumber(rawKills)
				if tdRank ~= nil and isFiniteNumber(tdRank) then
					entry.tdRank = mathFloor(tdRank)
				end
				if tdKills ~= nil and isFiniteNumber(tdKills) then
					entry.tdKills = mathFloor(tdKills)
				end
			end
			list[#list + 1] = entry
		end
	end
	if #list == 0 then
		return nil
	end
	return markArray(list)
end

local function captureModeState()
	local modOpts = (spGetModOptions and spGetModOptions()) or {}
	local tid = resolveLocalTeamID(modOpts)
	local metal = 0
	local energy = 0
	if spGetTeamResources and tid >= 0 then
		local m = spGetTeamResources(tid, "metal")
		local e = spGetTeamResources(tid, "energy")
		metal = mathFloor((tonumber(m) or 0) + 0.5)
		energy = mathFloor((tonumber(e) or 0) + 0.5)
	end

	if tostring(modOpts.td_mode or "") == "1" then
		return {
			td_state = strGameParam("td_state", "PREP"),
			td_wave = numGameParam("td_wave", 0),
			td_lives = numGameParam("td_lives", 20),
			td_creeps_alive = numGameParam("td_creeps_alive", 0),
			td_prep_mode = strGameParam("td_prep_mode", "timed"),
			metal = metal,
		}
	elseif tostring(modOpts.wr_armsrace or "") == "1" then
		local state = { metal = metal, energy = energy, era = numGameParam("wr_ar_era", 1) }
		for era = 2, 6 do
			state["pick_" .. era] = numTeamParam(tid, "wr_ar_pick_" .. era)
		end
		return state
	elseif tostring(modOpts.gw_enabled or "") == "1" then
		return {
			gw_state = numGameParam("gw_state", 0),
			gw_wave = numGameParam("gw_wave", 0),
			gw_commanders = numGameParam("gw_commanders", 0),
			gw_alive = numGameParam("gw_alive", 0),
			gw_boss_hp = numGameParam("gw_boss_hp", 0),
			gw_vote_end = numGameParam("gw_vote_end", 0),
		}
	elseif tostring(modOpts.scav_siege or "") == "1" then
		return {
			anger = numGameParam("scavBossAnger", 0),
			bossHealth = numGameParam("scavBossHealth", 0),
			strike = numGameParam("siege_wave", 0),
			strikeMask = numGameParam("siege_wave_mask", 0),
			salvage = numGameParam("siege_salvage_points", 0),
			voteEnd = numGameParam("siege_vote_end", 0),
			metal = metal,
			energy = energy,
		}
	elseif tostring(modOpts.moba_mode or "") == "1" then
		local waveNum = numGameParam("moba_wave_number", 0)
		return {
			moba_phase = (waveNum > 0) and ("wave_" .. tostring(waveNum)) or "pre_wave",
			moba_wave_number = waveNum,
			blueTurrets = numGameParam("moba_blue_turrets", 0),
			redTurrets = numGameParam("moba_red_turrets", 0),
			kills = numTeamParam(tid, "moba_kills", 0),
			deaths = numTeamParam(tid, "moba_deaths", 0),
			gold = metal,
			metal = metal,
		}
	elseif modOpts.siege_preset then
		return {
			siege_anger = numGameParam("siege_anger", 0),
			siege_wave_count = numGameParam("siege_wave_count", 0),
			siege_next_wave = strGameParam("siege_next_wave", "none"),
			siege_queens_killed = numGameParam("siege_queens_killed", 0),
			siege_bonus = numGameParam("siege_bonus", 0),
			siege_charge = numTeamParam(tid, "siege_charge", 0),
			metal = metal,
			energy = energy,
		}
	end

	return {
		metal = metal,
		energy = energy,
	}
end

local function normalizeCategory(cat)
	local c = stringLower(trimString(tostring(cat or "bug")))
	if VALID_CATEGORIES[c] then
		return c
	end
	return "bug"
end

local function buildReportPayload(category, note)
	local cat = normalizeCategory(category)
	local rawNote = trimString(tostring(note or ""))
	local rawFrame = spGetGameFrame and spGetGameFrame()
	local frame = mathMax(0, mathFloor(tonumber(rawFrame) or 0))
	local clock = formatClockMMSS(frame)
	local camera = captureCameraState()
	local cursorWorld = captureCursorWorld()
	local selectedUnits = captureSelectedUnits()
	local modeState = captureModeState()

	local attempts = {
		{ errCount = MAX_REPORT_ERRORS, errLen = MAX_ERROR_LINE_LEN, noteLen = MAX_NOTE_LEN, units = true },
		{ errCount = 4, errLen = 140, noteLen = 200, units = true },
		{ errCount = 2, errLen = 100, noteLen = 160, units = true },
		{ errCount = 0, errLen = 0,   noteLen = 160, units = false },
		{ errCount = 0, errLen = 0,   noteLen = 64,  units = false },
	}

	local lastJson = "{}"
	for i = 1, #attempts do
		local cfg = attempts[i]
		local trimmedNote = rawNote
		if #trimmedNote > cfg.noteLen then
			trimmedNote = stringSub(trimmedNote, 1, cfg.noteLen)
		end

		local ctx = {
			gameFrame = frame,
			clock = clock,
			modeState = modeState,
		}
		if camera then
			ctx.camera = camera
		end
		if cursorWorld then
			ctx.cursorWorld = cursorWorld
		end
		if cfg.units and selectedUnits then
			ctx.selectedUnits = selectedUnits
		end
		if cfg.errCount > 0 then
			local errs = getDeduplicatedErrors(cfg.errCount, cfg.errLen)
			if #errs > 0 then
				ctx.recentErrors = errs
			end
		end

		local payload = {
			category = cat,
			note = trimmedNote,
			gameFrame = frame,
			context = ctx,
		}
		local json = encodeJson(payload)
		lastJson = json
		if (10 + #json) <= MAX_PAYLOAD_BYTES then
			return json, payload
		end
	end

	return lastJson, { category = cat, note = "", gameFrame = frame }
end

local function submitReport(category, note)
	local cat = normalizeCategory(category or S.defaultCategory)
	local noteStr = (note ~= nil) and tostring(note) or S.noteText
	local json = buildReportPayload(cat, noteStr)
	local wire = "WR_REPORT:" .. json

	if spSendLuaRulesMsg then
		spSendLuaRulesMsg(wire)
	end

	S.reportCount = S.reportCount + 1
	S.noteText = ""
	S.isOpen = false
	S.inputFocused = false
	S.toastMsg = "Report #" .. tostring(S.reportCount) .. " logged (annotate after match)"
	S.toastUntil = S.elapsed + TOAST_DURATION_SEC

	return true, wire
end

--------------------------------------------------------------------------------
-- Geometry & Rendering Helpers
--------------------------------------------------------------------------------
local function updateGeometry()
	if spGetViewGeometry then
		local vx, vy = spGetViewGeometry()
		if vx and vy and vx > 0 and vy > 0 then
			S.vsx = vx
			S.vsy = vy
		end
	end
	S.scale = mathMax(0.75, mathMin(1.45, S.vsy / 720))
end

local function inRect(mx, my, rect)
	if not rect then
		return false
	end
	return mx >= rect[1] and mx <= rect[3] and my >= rect[2] and my <= rect[4]
end

local function setCol(c, alphaOverride)
	glColor(c[1], c[2], c[3], alphaOverride or c[4] or 1.0)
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

local function getPillAnchor(s)
	local modOpts = (spGetModOptions and spGetModOptions()) or {}
	local isTd = tostring(modOpts.td_mode or "") == "1"
	local isMoba = tostring(modOpts.moba_mode or "") == "1"

	local errCount = #S.errorRing
	local pillW = (errCount > 0 and 112 or 90) * s
	local pillH = 26 * s

	if isTd then
		-- TD bottom-left corner is completely clear of TopBar, NextWave, BuildDock, and Tactical/Inspector
		local x1 = 14 * s
		local y1 = 14 * s
		return x1, y1, x1 + pillW, y1 + pillH, "bottom_left"
	elseif isMoba then
		-- MOBA top-right corner is completely clear of centered Hextech Scoreboard, ActionBar, and Minimap
		local topOffset = 12 * s
		if WG and WG.topbar and WG.topbar.getResourceBarsVisible then
			local ok, vis = pcall(WG.topbar.getResourceBarsVisible)
			if ok and vis == true then
				topOffset = 66 * s
			end
		end
		local x2 = S.vsx - 14 * s
		local y2 = S.vsy - topOffset
		return x2 - pillW, y2 - pillH, x2, y2, "top_right"
	end

	-- Standard BAR: top-right just below BAR top bar buttons
	local x2 = S.vsx - 14 * s
	-- In Hell Raptors the stock queen panel starts about 96 px below the top.
	local y2 = S.vsy - (modOpts.siege_preset and 35 or 66) * s
	return x2 - pillW, y2 - pillH, x2, y2, "top_right"
end

--------------------------------------------------------------------------------
-- Widget Callins
--------------------------------------------------------------------------------
function widget:Initialize()
	S.startTimer = spGetTimer and spGetTimer() or nil
	S.elapsed = 0
	updateGeometry()

	WG = WG or {}
	WG.WR_BugReport = {
		submitReport = submitReport,
		getRecentErrors = getRecentErrorsCopy,
		triggerSelfTest = function(opts)
			local options = (type(opts) == "table") and opts or {}
			if type(options.sampleError) == "string" and options.sampleError ~= "" then
				recordConsoleError(options.sampleError)
			elseif #S.errorRing == 0 then
				recordConsoleError("Error: WR self-test sample console error")
			end
			local json, payload = buildReportPayload(options.category or "bug", options.note or "self-test")
			local wire = "WR_REPORT:" .. json
			if options.submit == true then
				submitReport(options.category or "bug", options.note or "self-test")
			end
			return {
				ok = (#wire <= MAX_PAYLOAD_BYTES),
				payloadBytes = #wire,
				recentErrors = getRecentErrorsCopy(),
				reportCount = S.reportCount,
				payload = payload,
				json = json,
			}
		end,
		open = function()
			S.isOpen = true
			S.inputFocused = true
		end,
		close = function()
			S.isOpen = false
			S.inputFocused = false
		end,
		isOpen = function()
			return S.isOpen
		end,
		getReportCount = function()
			return S.reportCount
		end,
	}
end

function widget:Shutdown()
	if WG and WG.WR_BugReport then
		WG.WR_BugReport = nil
	end
end

function widget:ViewResize()
	updateGeometry()
end

function widget:Update(dt)
	if S.startTimer and spDiffTimers and spGetTimer then
		S.elapsed = spDiffTimers(spGetTimer(), S.startTimer)
	else
		S.elapsed = S.elapsed + (dt or 0)
	end
end

function widget:AddConsoleLine(msg, priority)
	if type(msg) == "string" then
		recordConsoleError(msg)
	end
end

function widget:DrawScreen()
	if not S.vsx or not S.vsy or S.vsx <= 0 or S.vsy <= 0 then
		return
	end
	if spIsGUIHidden and spIsGUIHidden() then
		return
	end

	local s = S.scale
	local mx, my = 0, 0
	if spGetMouseState then
		mx, my = spGetMouseState()
	end

	local px1, py1, px2, py2, anchor = getPillAnchor(s)
	R.pill = { px1, py1, px2, py2 }

	local errCount = #S.errorRing
	local pillHover = inRect(mx, my, R.pill)
	local pillFill = S.isOpen and COL.bgHover or (pillHover and COL.bgHover or COL.bg)
	local pillBorder = S.isOpen and COL.accent or (errCount > 0 and COL.red or COL.border)
	drawPanel(px1, py1, px2, py2, 5 * s, pillFill, pillBorder, (S.isOpen or pillHover) and 1.5 or 1.1)

	local pillLabel = (errCount > 0) and ("Bug [F9] • " .. tostring(errCount)) or "Bug [F9]"
	setCol(errCount > 0 and COL.accent or COL.text)
	glText(pillLabel, (px1 + px2) * 0.5, (py1 + py2) * 0.5, 11.2 * s, "ocvB")

	-- Reset expanded hit rects when collapsed
	R.bar = nil
	R.closeBtn = nil
	R.inputBox = nil
	R.sendBtn = nil
	R.catBtns = {}

	if S.isOpen then
		local barW = 444 * s
		local barH = 96 * s
		local bx1, by1
		if anchor == "bottom_left" then
			bx1 = px1
			by1 = py2 + 6 * s
		else
			bx1 = px2 - barW
			by1 = py1 - 6 * s - barH
		end
		if bx1 < 14 * s then bx1 = 14 * s end
		if bx1 + barW > S.vsx - 14 * s then bx1 = S.vsx - 14 * s - barW end
		if by1 < 14 * s then by1 = 14 * s end
		if by1 + barH > S.vsy - 14 * s then by1 = S.vsy - 14 * s - barH end
		local bx2 = bx1 + barW
		local by2 = by1 + barH

		R.bar = { bx1, by1, bx2, by2 }
		drawPanel(bx1, by1, bx2, by2, 7 * s, COL.bg, COL.accent, 1.5)

		-- Header row
		local hdrY = by2 - 14 * s
		setCol(COL.accent)
		local hdrTitle = "LOG ISSUE [F9]"
		if S.reportCount > 0 then
			hdrTitle = hdrTitle .. "  •  #" .. tostring(S.reportCount) .. " logged"
		end
		glText(hdrTitle, bx1 + 10 * s, hdrY, 10.5 * s, "ovB")

		local closeW = 54 * s
		local closeH = 18 * s
		local cx2 = bx2 - 8 * s
		local cx1 = cx2 - closeW
		local cy2 = by2 - 5 * s
		local cy1 = cy2 - closeH
		R.closeBtn = { cx1, cy1, cx2, cy2 }
		local closeHov = inRect(mx, my, R.closeBtn)
		drawPanel(cx1, cy1, cx2, cy2, 3 * s, closeHov and COL.bgHover or COL.bgDark, COL.borderDim, 1.0)
		setCol(COL.muted)
		glText("Esc", (cx1 + cx2) * 0.5, (cy1 + cy2) * 0.5, 9.8 * s, "ocvB")

		-- 6 one-click quick-category buttons
		local padX = 10 * s
		local gap = 5 * s
		local btnCount = #CATEGORIES
		local btnW = (barW - padX * 2 - gap * (btnCount - 1)) / btnCount
		local btnY2 = by2 - 28 * s
		local btnY1 = btnY2 - 28 * s
		for i = 1, btnCount do
			local cat = CATEGORIES[i]
			local x1 = bx1 + padX + (i - 1) * (btnW + gap)
			local x2 = x1 + btnW
			local rect = { x1, btnY1, x2, btnY2, cat.id }
			R.catBtns[#R.catBtns + 1] = rect
			local hov = inRect(mx, my, rect)
			drawPanel(x1, btnY1, x2, btnY2, 4 * s, hov and COL.bgHover or cat.bg, cat.col, hov and 1.6 or 1.1)
			setCol(COL.text)
			glText(cat.label, (x1 + x2) * 0.5, (btnY1 + btnY2) * 0.5, 10.6 * s, "ocvB")
		end

		-- Inline 1-line optional note input + Send button
		local sendW = 82 * s
		local inpY1 = by1 + 8 * s
		local inpY2 = inpY1 + 26 * s
		local inpX1 = bx1 + padX
		local inpX2 = bx2 - padX - sendW - 6 * s
		R.inputBox = { inpX1, inpY1, inpX2, inpY2 }
		local inpBorder = S.inputFocused and COL.accent or COL.borderDim
		drawPanel(inpX1, inpY1, inpX2, inpY2, 4 * s, COL.bgDark, inpBorder, 1.1)

		local displayNote = S.noteText
		if displayNote == "" then
			setCol(COL.muted)
			glText("Optional note (or click a category above)...", inpX1 + 8 * s, (inpY1 + inpY2) * 0.5, 10.0 * s, "ov")
		else
			if #displayNote > 48 then
				displayNote = "..." .. stringSub(displayNote, #displayNote - 45)
			end
			if S.inputFocused then
				displayNote = displayNote .. "|"
			end
			setCol(COL.text)
			glText(displayNote, inpX1 + 8 * s, (inpY1 + inpY2) * 0.5, 10.4 * s, "ov")
		end

		local sx1 = inpX2 + 6 * s
		local sx2 = bx2 - padX
		R.sendBtn = { sx1, inpY1, sx2, inpY2 }
		local sendHov = inRect(mx, my, R.sendBtn)
		drawPanel(sx1, inpY1, sx2, inpY2, 4 * s, sendHov and COL.bgHover or COL.emeraldBg, COL.emerald, 1.2)
		setCol(COL.text)
		glText("Send [Enter]", (sx1 + sx2) * 0.5, (inpY1 + inpY2) * 0.5, 10.2 * s, "ocvB")
	end

	-- 1.5s confirmation toast
	if S.toastMsg ~= "" and S.elapsed < S.toastUntil then
		local rem = S.toastUntil - S.elapsed
		local alpha = (rem < 0.4) and mathMax(0, rem / 0.4) or 1.0
		local tw = mathMax(260 * s, (#S.toastMsg * 6.8 + 32) * s)
		local th = 26 * s
		local tx1, ty1
		if anchor == "bottom_left" then
			tx1 = px1
			ty1 = py2 + 8 * s
		else
			tx1 = px2 - tw
			ty1 = py1 - 8 * s - th
		end
		if tx1 < 14 * s then tx1 = 14 * s end
		if tx1 + tw > S.vsx - 14 * s then tx1 = S.vsx - 14 * s - tw end
		local tx2 = tx1 + tw
		local ty2 = ty1 + th
		drawPanel(
			tx1, ty1, tx2, ty2, 5 * s,
			{ COL.bgDark[1], COL.bgDark[2], COL.bgDark[3], 0.94 * alpha },
			{ COL.emerald[1], COL.emerald[2], COL.emerald[3], 0.92 * alpha },
			1.4
		)
		setCol(COL.text, alpha)
		glText(S.toastMsg, (tx1 + tx2) * 0.5, (ty1 + ty2) * 0.5, 11.0 * s, "ocvB")
	end
end

function widget:IsAbove(mx, my)
	if spIsGUIHidden and spIsGUIHidden() then
		return false
	end
	if inRect(mx, my, R.pill) then
		return true
	end
	if S.isOpen and inRect(mx, my, R.bar) then
		return true
	end
	return false
end

function widget:GetTooltip(mx, my)
	if widget:IsAbove(mx, my) then
		return "Log bug/balance report with game context [F9]"
	end
	return nil
end

function widget:MousePress(mx, my, button)
	if spIsGUIHidden and spIsGUIHidden() then
		return false
	end

	if inRect(mx, my, R.pill) then
		if button == 1 then
			S.isOpen = not S.isOpen
			S.inputFocused = S.isOpen
		end
		return true
	end

	if not S.isOpen then
		return false
	end

	if not inRect(mx, my, R.bar) then
		return false
	end

	if button ~= 1 then
		return true
	end

	if inRect(mx, my, R.closeBtn) then
		S.isOpen = false
		S.inputFocused = false
		return true
	end

	for i = 1, #R.catBtns do
		local rect = R.catBtns[i]
		if inRect(mx, my, rect) then
			submitReport(rect[5], S.noteText)
			return true
		end
	end

	if inRect(mx, my, R.inputBox) then
		S.inputFocused = true
		return true
	end

	if inRect(mx, my, R.sendBtn) then
		submitReport(S.defaultCategory, S.noteText)
		return true
	end

	return true
end

function widget:TextInput(char)
	if not S.isOpen or not S.inputFocused then
		return false
	end
	if spIsGUIHidden and spIsGUIHidden() then
		return false
	end
	if type(char) ~= "string" or char == "" then
		return true
	end
	for i = 1, #char do
		local b = stringByte(char, i)
		if b >= 32 and b <= 126 and #S.noteText < MAX_NOTE_LEN then
			S.noteText = S.noteText .. stringChar(b)
		end
	end
	return true
end

function widget:KeyPress(key, mods, isRepeat)
	if spIsGUIHidden and spIsGUIHidden() then
		return false
	end

	if not S.isOpen then
		if not isRepeat and key == KEY_F9 then
			if spIsUserWriting and spIsUserWriting() then
				return false
			end
			if WG and WG.chat and WG.chat.isInputActive and WG.chat.isInputActive() then
				return false
			end
			S.isOpen = true
			S.inputFocused = true
			return true
		end
		return false
	end

	-- Bar is open: consume keys so game hotkeys do not fire while logging/typing
	if key == KEY_ESCAPE or (not isRepeat and key == KEY_F9) then
		S.isOpen = false
		S.inputFocused = false
		return true
	end

	if not isRepeat and (key == KEY_RETURN or key == KEY_KP_ENTER) then
		submitReport(S.defaultCategory, S.noteText)
		return true
	end

	if key == KEY_BACKSPACE then
		if #S.noteText > 0 then
			S.noteText = stringSub(S.noteText, 1, #S.noteText - 1)
		end
		return true
	end

	return true
end
