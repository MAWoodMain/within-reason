function widget:GetInfo()
	return {
		name = "TD Arena Overlay & Global Builder",
		desc = "Renders TD arena track overlays, portals, build-pad grid, snapped tower placement ghosts, and EMP/Juno targeting reticles.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = 10,
		enabled = true,
	}
end

--------------------------------------------------------------------------------
-- Localized Spring & OpenGL APIs
--------------------------------------------------------------------------------
local spGetModOptions = Spring.GetModOptions
local spGetGameFrame = Spring.GetGameFrame
local spGetGameRulesParam = Spring.GetGameRulesParam
local spGetGroundHeight = Spring.GetGroundHeight
local spGetMouseState = Spring.GetMouseState
local spGetModKeyState = Spring.GetModKeyState
local spTraceScreenRay = Spring.TraceScreenRay
local spSendLuaRulesMsg = Spring.SendLuaRulesMsg
local spGetTeamResources = Spring.GetTeamResources
local spGetMyTeamID = Spring.GetMyTeamID or Spring.GetLocalTeamID
local spGetSpectatingState = Spring.GetSpectatingState
local spGetSelectedUnits = Spring.GetSelectedUnits
local spGetUnitDefID = Spring.GetUnitDefID
local spGetUnitRulesParam = Spring.GetUnitRulesParam
local spGetUnitPosition = Spring.GetUnitPosition
local spGetUnitIsDead = Spring.GetUnitIsDead
local spValidUnitID = Spring.ValidUnitID
local spGetUnitsInRectangle = Spring.GetUnitsInRectangle
local spPos2BuildPos = Spring.Pos2BuildPos
local spGetCameraState = Spring.GetCameraState
local spSetCameraState = Spring.SetCameraState
local spGetTimer = Spring.GetTimer
local spDiffTimers = Spring.DiffTimers
local spIsGUIHidden = Spring.IsGUIHidden
local spIsUserWriting = Spring.IsUserWriting

local glPushAttrib = gl.PushAttrib
local glPopAttrib = gl.PopAttrib
local glDepthTest = gl.DepthTest
local glDepthMask = gl.DepthMask
local glBlending = gl.Blending
local glColor = gl.Color
local glBeginEnd = gl.BeginEnd
local glVertex = gl.Vertex
local glLineWidth = gl.LineWidth

local GL_ALL_ATTRIB_BITS = GL.ALL_ATTRIB_BITS
local GL_SRC_ALPHA = GL.SRC_ALPHA
local GL_ONE_MINUS_SRC_ALPHA = GL.ONE_MINUS_SRC_ALPHA
local GL_QUADS = GL.QUADS
local GL_LINES = GL.LINES
local GL_LINE_LOOP = GL.LINE_LOOP
local GL_LINE_STRIP = GL.LINE_STRIP
local GL_TRIANGLE_FAN = GL.TRIANGLE_FAN

local mathFloor = math.floor
local mathAbs = math.abs
local mathMax = math.max
local mathMin = math.min
local mathSin = math.sin
local mathCos = math.cos
local mathSqrt = math.sqrt
local mathPi = math.pi
local stringByte = string.byte
local stringSub = string.sub
local stringFormat = string.format
local stringLower = string.lower

--------------------------------------------------------------------------------
-- Minimal Self-Contained Lua 5.1 JSON Decoder (string.byte based)
--------------------------------------------------------------------------------
local function decodeJson(str)
	if type(str) ~= "string" or str == "" then
		return nil
	end
	local pos = 1
	local len = #str

	local function skipWs()
		while pos <= len do
			local b = stringByte(str, pos)
			if b == 32 or b == 9 or b == 10 or b == 13 then
				pos = pos + 1
			else
				break
			end
		end
	end

	local parseValue

	local function parseString()
		pos = pos + 1 -- skip opening quote
		local out = {}
		local segStart = pos
		while pos <= len do
			local b = stringByte(str, pos)
			if b == 34 then -- '"'
				if pos > segStart then
					out[#out + 1] = stringSub(str, segStart, pos - 1)
				end
				pos = pos + 1
				return table.concat(out)
			elseif b == 92 then -- '\'
				if pos > segStart then
					out[#out + 1] = stringSub(str, segStart, pos - 1)
				end
				pos = pos + 1
				local esc = stringByte(str, pos)
				if esc == 34 then out[#out + 1] = '"'
				elseif esc == 92 then out[#out + 1] = "\\"
				elseif esc == 47 then out[#out + 1] = "/"
				elseif esc == 110 then out[#out + 1] = "\n"
				elseif esc == 114 then out[#out + 1] = "\r"
				elseif esc == 116 then out[#out + 1] = "\t"
				elseif esc == 98 then out[#out + 1] = "\b"
				elseif esc == 102 then out[#out + 1] = "\f"
				elseif esc == 117 then
					local hex = stringSub(str, pos + 1, pos + 4)
					local code = tonumber(hex, 16)
					if code and code >= 32 and code <= 126 then
						out[#out + 1] = string.char(code)
					else
						out[#out + 1] = "?"
					end
					pos = pos + 4
				elseif esc then
					out[#out + 1] = string.char(esc)
				end
				pos = pos + 1
				segStart = pos
			else
				pos = pos + 1
			end
		end
		return table.concat(out)
	end

	local function parseNumber()
		local startPos = pos
		while pos <= len do
			local b = stringByte(str, pos)
			if (b >= 48 and b <= 57) or b == 45 or b == 43 or b == 46 or b == 101 or b == 69 then
				pos = pos + 1
			else
				break
			end
		end
		return tonumber(stringSub(str, startPos, pos - 1)) or 0
	end

	local function parseArray()
		pos = pos + 1 -- skip '['
		local arr = {}
		skipWs()
		if pos <= len and stringByte(str, pos) == 93 then -- ']'
			pos = pos + 1
			return arr
		end
		while pos <= len do
			skipWs()
			arr[#arr + 1] = parseValue()
			skipWs()
			local b = stringByte(str, pos)
			if b == 44 then -- ','
				pos = pos + 1
			elseif b == 93 then -- ']'
				pos = pos + 1
				return arr
			else
				return arr
			end
		end
		return arr
	end

	local function parseObject()
		pos = pos + 1 -- skip opening brace
		local obj = {}
		skipWs()
		if pos <= len and stringByte(str, pos) == 125 then -- closing brace
			pos = pos + 1
			return obj
		end
		while pos <= len do
			skipWs()
			if stringByte(str, pos) ~= 34 then
				return obj
			end
			local key = parseString()
			skipWs()
			if stringByte(str, pos) == 58 then -- colon
				pos = pos + 1
			end
			skipWs()
			obj[key] = parseValue()
			skipWs()
			local b = stringByte(str, pos)
			if b == 44 then -- comma
				pos = pos + 1
			elseif b == 125 then -- closing brace
				pos = pos + 1
				return obj
			else
				return obj
			end
		end
		return obj
	end

	parseValue = function()
		skipWs()
		if pos > len then
			return nil
		end
		local b = stringByte(str, pos)
		if b == 123 then -- object
			return parseObject()
		elseif b == 91 then -- array
			return parseArray()
		elseif b == 34 then -- string
			return parseString()
		elseif b == 116 then -- true
			pos = pos + 4
			return true
		elseif b == 102 then -- false
			pos = pos + 5
			return false
		elseif b == 110 then -- null
			pos = pos + 4
			return nil
		else
			return parseNumber()
		end
	end

	local ok, res = pcall(parseValue)
	if ok then
		return res
	end
	return nil
end

--------------------------------------------------------------------------------
-- State & Constants
--------------------------------------------------------------------------------
local DEFAULT_EMP_RADIUS = 360
local DEFAULT_JUNO_RADIUS = 520
local DEFAULT_SENSOR_RADIUS = 650

local S = {
	tdActive = false,
	versus = nil,
	startTimer = nil,
	elapsed = 0,
	refreshAccum = 0,

	-- Mode: "idle" | "build" | "ability"
	mode = "idle",
	tower = nil,
	ability = nil,
	facing = 0,

	-- Arena data
	arena = nil,
	rawGrid = "",
	rawLanesJson = "",
	rawCatalogJson = "",
	catalogById = {},
	heightsSculpted = false,
	cameraCentered = false,
	localLane = nil,
	boundsGeometry = nil,

	-- Precomputed world overlay caches
	evolvedTowers = {},
	trackTiles = {},
	padTiles = {},
	laneBorders = {},
	laneChevrons = {},
	spawns = {},
	exits = {},
}

local function isTdMode()
	local opts = (spGetModOptions and spGetModOptions()) or {}
	return tostring(opts.td_mode or "") == "1"
end

local function numParam(key, fallback)
	local v = spGetGameRulesParam and spGetGameRulesParam(key)
	if v == nil then
		return fallback
	end
	return tonumber(v) or fallback
end

local function strParam(key, fallback)
	local v = spGetGameRulesParam and spGetGameRulesParam(key)
	if v == nil then
		return fallback or ""
	end
	return tostring(v)
end

local function isVersus()
	if S.versus ~= nil then return S.versus end
	local opts = (spGetModOptions and spGetModOptions()) or {}
	S.versus = tostring(opts.td_variant or strParam("td_variant", "coop")) == "versus"
	return S.versus
end

local function getLaneParam(lane, key, fallback)
	if not lane then return fallback end
	return numParam("td_lane_" .. tostring(lane) .. "_" .. key, fallback)
end

local function getLocalLane()
	if not isVersus() then return nil end
	local isSpec = spGetSpectatingState and spGetSpectatingState()
	if not isSpec and spGetMyTeamID then
		local team = spGetMyTeamID()
		if S.localLane and getLaneParam(S.localLane, "team", -1) == team then return S.localLane end
		for lane = 1, numParam("td_lane_count", 0) do
			if getLaneParam(lane, "team", -1) == team then
				S.localLane = lane
				return lane
			end
		end
	end
	return S.localLane
end

local function getLaneBounds(lane)
	local x1 = getLaneParam(lane, "min_x", nil)
	local x2 = getLaneParam(lane, "max_x", nil)
	local z1 = getLaneParam(lane, "min_z", nil)
	local z2 = getLaneParam(lane, "max_z", nil)
	if x1 and x2 and z1 and z2 and x2 > x1 and z2 > z1 then
		return x1, z1, x2, z2
	end
end

local function isInLocalLane(x, z)
	if not isVersus() then return true end
	local x1, z1, x2, z2 = getLaneBounds(getLocalLane())
	return x1 ~= nil and x >= x1 and x <= x2 and z >= z1 and z <= z2
end

local function canControl()
	if not isVersus() then return true end
	local lane = getLocalLane()
	local state = strParam("td_state", "PREP")
	return lane ~= nil and not (spGetSpectatingState and spGetSpectatingState())
		and getLaneParam(lane, "eliminated_frame", -1) < 0
		and getLaneParam(lane, "lives", 0) > 0 and state ~= "VICTORY" and state ~= "DRAW"
end

local function getPlayerTeamID()
	local opts = (spGetModOptions and spGetModOptions()) or {}
	if isVersus() and spGetMyTeamID then
		return spGetMyTeamID()
	end
	local modTeam = tonumber(opts.td_player_team)
	if modTeam ~= nil then
		return modTeam
	end
	local isSpec = spGetSpectatingState and spGetSpectatingState()
	if not isSpec and spGetMyTeamID then
		return spGetMyTeamID()
	end
	return 0
end

local function getGroundY(x, z, fallbackY)
	if spGetGroundHeight then
		local h = spGetGroundHeight(x, z)
		if h then
			return h
		end
	end
	return fallbackY or 0
end

--------------------------------------------------------------------------------
-- Arena & Catalog Cache
--------------------------------------------------------------------------------
local function getTileCode(arena, col, row)
	if not arena or not arena.grid then
		return nil
	end
	if col < 1 or col > arena.cols or row < 1 or row > arena.rows then
		return nil
	end
	local idx = (row - 1) * arena.cols + col
	return stringSub(arena.grid, idx, idx)
end

local function isTrackCode(ch)
	return ch == "T" or ch == "S" or ch == "E"
end

local function rebuildOverlayGeometry()
	local arena = S.arena
	S.trackTiles = {}
	S.padTiles = {}
	S.laneBorders = {}
	S.laneChevrons = {}
	S.spawns = {}
	S.exits = {}

	if not arena or not arena.grid or #arena.grid < (arena.cols * arena.rows) then
		return
	end

	local ox = arena.originX
	local oz = arena.originZ
	local ts = arena.tileSize
	local cols = arena.cols
	local rows = arena.rows
	local baseH = arena.baseH
	local padH = arena.padH
	-- Every Versus track is sculpted to the same height. Cached ground samples
	-- during terrain updates would put adjacent border segments on different planes.
	local flatTrack = isVersus() and baseH

	for row = 1, rows do
		for col = 1, cols do
			local ch = getTileCode(arena, col, row)
			local x1 = ox + (col - 1) * ts
			local x2 = x1 + ts
			local z1 = oz + (row - 1) * ts
			local z2 = z1 + ts

			if isTrackCode(ch) then
				local y = (flatTrack or getGroundY((x1 + x2) * 0.5, (z1 + z2) * 0.5, baseH)) + 2.2
				S.trackTiles[#S.trackTiles + 1] = { x1 = x1, z1 = z1, x2 = x2, z2 = z2, y = y, ch = ch }

				-- Luminous lane edge borders where track meets build pad or wall
				local borderY = mathMax(y + 1.8, baseH + 4.0)
				if not isTrackCode(getTileCode(arena, col, row - 1)) then
					S.laneBorders[#S.laneBorders + 1] = { x1 = x1, z1 = z1 + 4, x2 = x2, z2 = z1 + 4, y = borderY }
				end
				if not isTrackCode(getTileCode(arena, col, row + 1)) then
					S.laneBorders[#S.laneBorders + 1] = { x1 = x1, z1 = z2 - 4, x2 = x2, z2 = z2 - 4, y = borderY }
				end
				if not isTrackCode(getTileCode(arena, col - 1, row)) then
					S.laneBorders[#S.laneBorders + 1] = { x1 = x1 + 4, z1 = z1, x2 = x1 + 4, z2 = z2, y = borderY }
				end
				if not isTrackCode(getTileCode(arena, col + 1, row)) then
					S.laneBorders[#S.laneBorders + 1] = { x1 = x2 - 4, z1 = z1, x2 = x2 - 4, z2 = z2, y = borderY }
				end
			elseif ch == "P" then
				local y = getGroundY((x1 + x2) * 0.5, (z1 + z2) * 0.5, padH) + 2.0
				S.padTiles[#S.padTiles + 1] = { x1 = x1, z1 = z1, x2 = x2, z2 = z2, y = y }
			end
		end
	end

	-- Precompute lane portals and directional chevrons
	if type(arena.lanes) == "table" then
		local seenSpawn = {}
		local seenExit = {}
		local laneIndex = 0
		for _, lane in pairs(arena.lanes) do
			if type(lane) == "table" then
				laneIndex = laneIndex + 1
				if lane.spawn and lane.spawn.x and lane.spawn.z then
					local skey = stringFormat("%d_%d", mathFloor(lane.spawn.x + 0.5), mathFloor(lane.spawn.z + 0.5))
					if not seenSpawn[skey] then
						seenSpawn[skey] = true
						local dirX, dirZ = 1, 0
						if lane.waypoints and lane.waypoints[2] then
							local dx = (lane.waypoints[2].x or lane.spawn.x) - lane.spawn.x
							local dz = (lane.waypoints[2].z or lane.spawn.z) - lane.spawn.z
							local mag = mathSqrt(dx * dx + dz * dz)
							if mag > 1 then
								dirX, dirZ = dx / mag, dz / mag
							end
						end
						S.spawns[#S.spawns + 1] = {
							x = lane.spawn.x,
							z = lane.spawn.z,
							y = getGroundY(lane.spawn.x, lane.spawn.z, baseH) + 4.5,
							dx = dirX,
							dz = dirZ,
						}
					end
				end

				if lane.exit and lane.exit.x and lane.exit.z then
					local ekey = stringFormat("%d_%d", mathFloor(lane.exit.x + 0.5), mathFloor(lane.exit.z + 0.5))
					if not seenExit[ekey] then
						seenExit[ekey] = true
						S.exits[#S.exits + 1] = {
							x = lane.exit.x,
							z = lane.exit.z,
							y = getGroundY(lane.exit.x, lane.exit.z, baseH) + 4.5,
						}
					end
				end

				if type(lane.waypoints) == "table" and #lane.waypoints >= 2 then
					local accumDist = 0
					local stepDist = 220
					local chevronIdx = 0
					for i = 1, #lane.waypoints - 1 do
						local a = lane.waypoints[i]
						local b = lane.waypoints[i + 1]
						if a and b and a.x and a.z and b.x and b.z then
							local dx = b.x - a.x
							local dz = b.z - a.z
							local segLen = mathSqrt(dx * dx + dz * dz)
							if segLen > 32 then
								local ux = dx / segLen
								local uz = dz / segLen
								local d = 110
								while d < segLen - 80 do
									local px = a.x + ux * d
									local pz = a.z + uz * d
									chevronIdx = chevronIdx + 1
									S.laneChevrons[#S.laneChevrons + 1] = {
										x = px,
										z = pz,
										y = (flatTrack or getGroundY(px, pz, baseH)) + 3.6,
										dx = ux,
										dz = uz,
										phase = (accumDist + d) * 0.008 + laneIndex * 0.7,
									}
									d = d + stepDist
								end
								accumDist = accumDist + segLen
							end
						end
					end
				end
			end
		end
	end
end

local function refreshCatalogCache()
	local raw = strParam("td_catalog_json", "")
	if raw == "" or raw == S.rawCatalogJson then
		return
	end
	S.rawCatalogJson = raw
	local list = decodeJson(raw)
	if type(list) == "table" then
		local byId = {}
		for i = 1, #list do
			local t = list[i]
			if type(t) == "table" and t.id then
				byId[t.id] = t
			end
		end
		S.catalogById = byId
	end
end

local function refreshArenaCache(forceGeometry)
	local grid = strParam("td_arena_grid", "")
	if grid == "" then
		grid = strParam("td_arena_grid_rle", "")
	end
	local lanesJson = strParam("td_arena_lanes_json", "")
	if grid == "" then
		return false
	end

	local changed = forceGeometry or (grid ~= S.rawGrid) or (lanesJson ~= S.rawLanesJson) or (S.arena == nil)
	if not changed then
		return true
	end

	local cols = numParam("td_arena_cols", 28)
	local rows = numParam("td_arena_rows", 20)
	local tileSize = numParam("td_arena_tile_size", 160)
	local originX = numParam("td_arena_origin_x", 0)
	local originZ = numParam("td_arena_origin_z", 0)
	local baseH = numParam("td_arena_base_h", 100)
	local padH = numParam("td_arena_pad_h", baseH + 24)
	local lanes = (lanesJson ~= "" and decodeJson(lanesJson)) or {}

	S.rawGrid = grid
	S.rawLanesJson = lanesJson
	S.arena = {
		originX = originX,
		originZ = originZ,
		cols = cols,
		rows = rows,
		tileSize = tileSize,
		width = cols * tileSize,
		height = rows * tileSize,
		baseH = baseH,
		padH = padH,
		grid = grid,
		lanes = lanes,
	}

	rebuildOverlayGeometry()
	return true
end

local function focusCamera(cx, cz, height, cy)
	if not spSetCameraState then
		return false
	end
	cy = cy or getGroundY(cx, cz, 100)

	local cur = (spGetCameraState and spGetCameraState()) or {}
	local nextCam = {}
	for k, v in pairs(cur) do
		nextCam[k] = v
	end

	local camName = tostring(nextCam.name or "ta")
	if camName == "spring" then
		nextCam.px = cx
		nextCam.py = cy
		nextCam.pz = cz
		nextCam.dist = height
		if type(nextCam.rx) ~= "number" or nextCam.rx < 1.8 then
			nextCam.rx = 2.677
		end
	else
		nextCam.px = cx
		nextCam.py = cy
		nextCam.pz = cz
		nextCam.height = height
	end

	local ok = pcall(spSetCameraState, nextCam, 0.35)
	if ok then
		S.cameraCentered = true
	end
	return ok
end

local function focusLane(lane)
	local x1, z1, x2, z2 = getLaneBounds(lane)
	if not x1 then return false end
	local cx, cz = (x1 + x2) * 0.5, (z1 + z2) * 0.5
	local height = mathMax(700, mathMin(4200, mathMax(x2 - x1, z2 - z1) * 1.1))
	return focusCamera(cx, cz, height)
end

local function centerCameraOnArena()
	if isVersus() then
		local lane = getLocalLane()
		if lane then return focusLane(lane) end
		-- Wait for lane ownership before centering a player.
		if not (spGetSpectatingState and spGetSpectatingState()) then return false end
	end
	if not S.arena then return false end
	local cx = S.arena.originX + S.arena.width * 0.5
	local cz = S.arena.originZ + S.arena.height * 0.5
	return focusCamera(cx, cz, 4200, S.arena.baseH)
end

--------------------------------------------------------------------------------
-- Build Position Snapping & Validation (1:1 match with zzz_td_arena.lua)
--------------------------------------------------------------------------------
local function resolveTowerEntry(towerOrDefName)
	if type(towerOrDefName) == "table" and towerOrDefName.id then
		return towerOrDefName
	end
	if type(towerOrDefName) == "string" then
		refreshCatalogCache()
		if S.catalogById[towerOrDefName] then
			return S.catalogById[towerOrDefName]
		end
		local ud = UnitDefNames and UnitDefNames[towerOrDefName]
		if ud then
			return {
				id = towerOrDefName,
				name = ud.humanName or towerOrDefName,
				cost = ud.metalCost or 100,
				footprint = { mathMax(1, mathFloor((ud.xsize or 4) / 2)), mathMax(1, mathFloor((ud.zsize or 4) / 2)) },
				range = ud.maxWeaponRange or 450,
				isSensor = (towerOrDefName == "zzz_td_twr_sensor"),
				detectorRadius = (towerOrDefName == "zzz_td_twr_sensor") and DEFAULT_SENSOR_RADIUS or 0,
				unitDefID = ud.id,
			}
		end
	end
	return nil
end

local function validateBuildPreview(tower, wx, wz, facing)
	local arena = S.arena
	if not arena or not tower then
		return false, wx, wz, 16, 16, "arena_not_ready"
	end

	local ud = UnitDefNames and UnitDefNames[tower.id]
	local fp = tower.footprint or { 2, 2 }
	local fx = tonumber(fp[1]) or 2
	local fz = tonumber(fp[2]) or 2
	local f = mathFloor(tonumber(facing) or 0) % 4
	if (f % 2) == 1 then
		fx, fz = fz, fx
	end

	local snapX, snapZ
	if spPos2BuildPos and ud and ud.id then
		local bx, _, bz = spPos2BuildPos(ud.id, wx, arena.padH, wz, f)
		if bx and bz then
			snapX, snapZ = bx, bz
		end
	end
	if not snapX or not snapZ then
		if (fx % 2) == 0 then
			snapX = mathFloor(wx / 16 + 0.5) * 16
		else
			snapX = mathFloor(wx / 16) * 16 + 8
		end
		if (fz % 2) == 0 then
			snapZ = mathFloor(wz / 16 + 0.5) * 16
		else
			snapZ = mathFloor(wz / 16) * 16 + 8
		end
	end

	local halfX = fx * 8
	local halfZ = fz * 8
	local minX = snapX - halfX
	local maxX = snapX + halfX
	local minZ = snapZ - halfZ
	local maxZ = snapZ + halfZ

	if minX < arena.originX or maxX > arena.originX + arena.width or minZ < arena.originZ or maxZ > arena.originZ + arena.height then
		return false, snapX, snapZ, halfX, halfZ, "outside_arena"
	end
	if isVersus() then
		local x1, z1, x2, z2 = getLaneBounds(getLocalLane())
		if not canControl() or not x1 or minX < x1 or maxX > x2 or minZ < z1 or maxZ > z2 then
			return false, snapX, snapZ, halfX, halfZ, "outside_lane"
		end
	end

	for sx = minX + 8, maxX - 8, 16 do
		local col = mathFloor((sx - arena.originX) / arena.tileSize) + 1
		for sz = minZ + 8, maxZ - 8, 16 do
			local row = mathFloor((sz - arena.originZ) / arena.tileSize) + 1
			if getTileCode(arena, col, row) ~= "P" then
				return false, snapX, snapZ, halfX, halfZ, "not_build_pad"
			end
		end
	end

	if spGetUnitsInRectangle then
		local nearby = spGetUnitsInRectangle(minX - 64, minZ - 64, maxX + 64, maxZ + 64)
		if nearby then
			for i = 1, #nearby do
				local uid = nearby[i]
				local dead = spGetUnitIsDead and spGetUnitIsDead(uid)
				if not dead then
					local uDefID = spGetUnitDefID and spGetUnitDefID(uid)
					local uDef = uDefID and UnitDefs and UnitDefs[uDefID]
					if not (uDef and uDef.canFly) then
						local ux, _, uz = spGetUnitPosition(uid)
						if ux and uz then
							local uHalfX = ((uDef and uDef.xsize) or 4) * 4
							local uHalfZ = ((uDef and uDef.zsize) or 4) * 4
							if mathAbs(ux - snapX) < (halfX + uHalfX - 0.5) and mathAbs(uz - snapZ) < (halfZ + uHalfZ - 0.5) then
								return false, snapX, snapZ, halfX, halfZ, "blocked_by_unit"
							end
						end
					end
				end
			end
		end
	end

	return true, snapX, snapZ, halfX, halfZ, "ok"
end

-- Use the same snapped row for the preview and release. The synced build
-- handler still checks ownership, occupancy and funds for every tower.
local function planRow(wx, wz)
	local tower = S.tower
	local cost = tonumber(tower.cost) or 0
	local metal = isVersus() and getLaneParam(getLocalLane(), "metal", 0)
		or ((spGetTeamResources and spGetTeamResources(getPlayerTeamID(), "metal")) or 0)
	local anchor = S.drag
	local valid, x, z, hx, hz = validateBuildPreview(tower, anchor and anchor.x or wx, anchor and anchor.z or wz, S.facing)
	local dx, dz = wx - x, wz - z
	local alongX = mathAbs(dx) >= mathAbs(dz)
	local delta = alongX and dx or dz
	local spacing = 2 * (alongX and hx or hz)
	local step = delta < 0 and -spacing or spacing
	local length = alongX and S.arena.width or S.arena.height
	local steps = anchor and mathFloor(mathMin(mathAbs(delta), length) / spacing + 0.5) or 0
	local row = { count = 0, cost = 0, remaining = metal }
	for i = 0, steps do
		local sx, sz = x, z
		if i > 0 then
			local offset = i * step
			valid, sx, sz = validateBuildPreview(tower, x + (alongX and offset or 0), z + (alongX and 0 or offset), S.facing)
		end
		local ok = valid and row.remaining >= cost
		row[i + 1] = { x = sx, z = sz, ok = ok }
		if ok then
			row.count = row.count + 1
			row.cost = row.cost + cost
			row.remaining = row.remaining - cost
		end
	end
	return row, hx, hz
end

local function overHud(mx, my)
	return WG and WG.TDHud and WG.TDHud.isPointInside and WG.TDHud.isPointInside(mx, my)
end

--------------------------------------------------------------------------------
-- Exported WG.TDBuilder API
--------------------------------------------------------------------------------
local function cancelMode()
	S.drag = nil
	S.mode = "idle"
	S.tower = nil
	S.ability = nil
end

local function startBuild(towerOrDefName)
	if not canControl() then return false end
	local stateStr = strParam("td_state", "PREP")
	if stateStr == "VICTORY" or stateStr == "DEFEAT" then
		return false
	end
	local entry = resolveTowerEntry(towerOrDefName)
	if not entry then
		return false
	end
	S.drag = nil
	S.mode = "build"
	S.tower = entry
	S.ability = nil
	return true
end

local function startAbility(kind)
	if not canControl() then return false end
	local stateStr = strParam("td_state", "PREP")
	if stateStr == "VICTORY" or stateStr == "DEFEAT" then
		return false
	end
	local k = stringLower(tostring(kind or ""))
	if k ~= "emp" and k ~= "juno" then
		return false
	end
	S.drag = nil
	S.mode = "ability"
	S.ability = k
	S.tower = nil
	return true
end

local function getBuilderState()
	return {
		mode = S.mode,
		tower = S.tower,
		ability = S.ability,
		facing = S.facing,
		row = S.drag and S.drag.row,
	}
end

--------------------------------------------------------------------------------
-- World-Space OpenGL Primitives
--------------------------------------------------------------------------------
local function drawGroundCircle(cx, cz, radius, segments, yOff, r, g, b, a, lineW, fillAlpha)
	local fallbackY = (S.arena and S.arena.baseH) or 0
	local pts = {}
	for i = 0, segments - 1 do
		local ang = (i / segments) * mathPi * 2
		local vx = cx + mathCos(ang) * radius
		local vz = cz + mathSin(ang) * radius
		local vy = getGroundY(vx, vz, fallbackY) + yOff
		pts[i + 1] = { vx, vy, vz }
	end

	if fillAlpha and fillAlpha > 0 then
		local cy = getGroundY(cx, cz, fallbackY) + yOff
		glColor(r, g, b, fillAlpha)
		glBeginEnd(GL_TRIANGLE_FAN, function()
			glVertex(cx, cy, cz)
			for i = 1, #pts do
				local p = pts[i]
				glVertex(p[1], p[2], p[3])
			end
			glVertex(pts[1][1], pts[1][2], pts[1][3])
		end)
	end

	glLineWidth(lineW or 2.0)
	glColor(r, g, b, a)
	glBeginEnd(GL_LINE_LOOP, function()
		for i = 1, #pts do
			local p = pts[i]
			glVertex(p[1], p[2], p[3])
		end
	end)
	glLineWidth(1.0)
end

local function drawChevron3D(x, y, z, dx, dz, size, r, g, b, a, lineW)
	local px = -dz
	local pz = dx
	local tipX = x + dx * size
	local tipZ = z + dz * size
	local leftX = x - dx * (size * 0.55) + px * (size * 0.72)
	local leftZ = z - dz * (size * 0.55) + pz * (size * 0.72)
	local rightX = x - dx * (size * 0.55) - px * (size * 0.72)
	local rightZ = z - dz * (size * 0.55) - pz * (size * 0.72)

	glLineWidth(lineW or 2.2)
	glColor(r, g, b, a)
	glBeginEnd(GL_LINE_STRIP, function()
		glVertex(leftX, y, leftZ)
		glVertex(tipX, y, tipZ)
		glVertex(rightX, y, rightZ)
	end)
	glLineWidth(1.0)
end

local function drawCrosshair3D(cx, cz, size, yOff, r, g, b, a)
	local cy = getGroundY(cx, cz, (S.arena and S.arena.baseH) or 0) + yOff
	glLineWidth(2.0)
	glColor(r, g, b, a)
	glBeginEnd(GL_LINES, function()
		glVertex(cx - size, cy, cz)
		glVertex(cx + size, cy, cz)
		glVertex(cx, cy, cz - size)
		glVertex(cx, cy, cz + size)
	end)
	glLineWidth(1.0)
end

local function drawLocalLaneBounds()
	if not isVersus() then return end
	local x1, z1, x2, z2 = getLaneBounds(getLocalLane())
	if not x1 then return end
	local key = table.concat({x1, z1, x2, z2}, ":")
	if not S.boundsGeometry or S.boundsGeometry.key ~= key then
		local corners = { {x1, z1}, {x2, z1}, {x2, z2}, {x1, z2}, {x1, z1} }
		local vertices = {}
		for side = 1, 4 do
			local a, b = corners[side], corners[side + 1]
			for step = 0, 15 do
				local t1, t2 = step / 16, (step + 1) / 16
				local ax, az = a[1] + (b[1] - a[1]) * t1, a[2] + (b[2] - a[2]) * t1
				local bx, bz = a[1] + (b[1] - a[1]) * t2, a[2] + (b[2] - a[2]) * t2
				vertices[#vertices + 1] = {ax, getGroundY(ax, az, 0) + 6, az}
				vertices[#vertices + 1] = {bx, getGroundY(bx, bz, 0) + 6, bz}
			end
		end
		S.boundsGeometry = { key = key, vertices = vertices }
	end
	glColor(0.20, 0.90, 0.64, S.mode == "build" and 0.90 or 0.38)
	glLineWidth(S.mode == "build" and 3.0 or 1.7)
	glBeginEnd(GL_LINES, function()
		for i = 1, #S.boundsGeometry.vertices do
			local v = S.boundsGeometry.vertices[i]
			glVertex(v[1], v[2], v[3])
		end
	end)
	glLineWidth(1.0)
end

--------------------------------------------------------------------------------
-- Widget Callins
--------------------------------------------------------------------------------
function widget:Initialize()
	if not isTdMode() then
		widgetHandler:RemoveWidget(self)
		return
	end

	S.tdActive = true
	S.startTimer = spGetTimer and spGetTimer() or nil
	S.elapsed = 0
	S.refreshAccum = 0
	S.heightsSculpted = false
	S.cameraCentered = false
	cancelMode()

	refreshCatalogCache()
	refreshArenaCache(true)

	WG = WG or {}
	WG.TDBuilder = {
		startBuild = startBuild,
		startAbility = startAbility,
		cancel = cancelMode,
		getState = getBuilderState,
		getMode = function()
			return S.mode
		end,
		isActive = function()
			return S.mode ~= "idle"
		end,
		rotateFacing = function()
			S.facing = (S.facing + 1) % 4
			return S.facing
		end,
		centerCamera = centerCameraOnArena,
		focusLane = focusLane,
	}
end

function widget:Shutdown()
	if WG and WG.TDBuilder then
		WG.TDBuilder = nil
	end
end

function widget:GameStart()
	if not S.tdActive then
		return
	end
	refreshCatalogCache()
	refreshArenaCache(true)
	centerCameraOnArena()
end

-- Towers are stationary. Cache footprints here so the world overlay can
-- distinguish evolved towers without searching the team on every draw.
local function refreshEvolvedTowers()
	if not Spring.GetTeamUnits or not spGetUnitRulesParam then return end
	local markers = {}
	for _, uid in ipairs(Spring.GetTeamUnits(getPlayerTeamID()) or {}) do
		if spGetUnitRulesParam(uid, "td_evolved") == 1 then
			local tower = S.catalogById[spGetUnitRulesParam(uid, "td_tower_id")]
			local x, y, z = spGetUnitPosition(uid)
			if tower and x then
				local fp = tower.footprint
				markers[#markers + 1] = { x = x, y = y + 4, z = z, size = mathMax(fp[1], fp[2]) * 8 + 2 }
			end
		end
	end
	S.evolvedTowers = markers
end

function widget:Update(dt)
	if not S.tdActive then
		return
	end
	if S.mode ~= "idle" and not canControl() then cancelMode() end
	if S.startTimer and spGetTimer and spDiffTimers then
		S.elapsed = spDiffTimers(spGetTimer(), S.startTimer)
	else
		S.elapsed = S.elapsed + (dt or 0)
	end

	S.refreshAccum = S.refreshAccum + (dt or 0)
	if S.refreshAccum >= 0.35 then
		S.refreshAccum = 0
		refreshCatalogCache()
		refreshArenaCache(false)
		refreshEvolvedTowers()
		local frame = (spGetGameFrame and spGetGameFrame()) or 0
		if not S.heightsSculpted and frame >= 2 and S.arena then
			S.heightsSculpted = true
			rebuildOverlayGeometry()
		end
		if not S.cameraCentered and S.arena and frame >= 1 then
			centerCameraOnArena()
		end
	end
end

function widget:DrawWorldPreUnit()
	if not S.tdActive or not S.arena then
		return
	end
	if spIsGUIHidden and spIsGUIHidden() then
		return
	end

	glPushAttrib(GL_ALL_ATTRIB_BITS)
	-- Zoomed-out terrain meshes can cover parts of the Versus tracks and portals.
	-- Draw over the ground here, before units, without writing to the depth buffer.
	glDepthTest(not isVersus())
	glDepthMask(false)
	glBlending(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA)

	-- 1. Subtle recessed track shading
	if #S.trackTiles > 0 then
		glBeginEnd(GL_QUADS, function()
			for i = 1, #S.trackTiles do
				local t = S.trackTiles[i]
				if t.ch == "S" then
					glColor(0.05, 0.28, 0.18, 0.30)
				elseif t.ch == "E" then
					glColor(0.32, 0.06, 0.08, 0.32)
				else
					glColor(0.03, 0.07, 0.14, 0.24)
				end
				glVertex(t.x1, t.y, t.z1)
				glVertex(t.x2, t.y, t.z1)
				glVertex(t.x2, t.y, t.z2)
				glVertex(t.x1, t.y, t.z2)
			end
		end)
	end

	-- 2. Luminous lane edge borders
	if #S.laneBorders > 0 then
		glLineWidth(2.4)
		glColor(0.24, 0.78, 0.98, 0.70)
		glBeginEnd(GL_LINES, function()
			for i = 1, #S.laneBorders do
				local e = S.laneBorders[i]
				glVertex(e.x1, e.y, e.z1)
				glVertex(e.x2, e.y, e.z2)
			end
		end)
		glLineWidth(1.0)
	end

	-- 3. Animated directional lane chevrons
	for i = 1, #S.laneChevrons do
		local c = S.laneChevrons[i]
		local pulse = 0.5 + 0.5 * mathSin(S.elapsed * 3.2 - c.phase)
		local alpha = 0.22 + 0.44 * pulse
		drawChevron3D(c.x, c.y, c.z, c.dx, c.dz, 26, 0.32, 0.86, 1.0, alpha, 2.2)
	end

	-- 4. Bright green Spawn portal ring(s) with pulsing forward chevrons
	local spawnPulse = 0.5 + 0.5 * mathSin(S.elapsed * 3.6)
	for i = 1, #S.spawns do
		local sp = S.spawns[i]
		drawGroundCircle(sp.x, sp.z, 92, 40, 4.5, 0.12, 0.94, 0.56, 0.88, 3.0, 0.14)
		drawGroundCircle(sp.x, sp.z, 54 + 14 * spawnPulse, 32, 5.2, 0.40, 1.0, 0.72, 0.55 + 0.35 * spawnPulse, 2.0, 0.08)
		local offset = -12 + 24 * spawnPulse
		drawChevron3D(sp.x + sp.dx * offset, sp.y + 1.5, sp.z + sp.dz * offset, sp.dx, sp.dz, 30, 0.45, 1.0, 0.75, 0.85, 2.8)
	end

	-- 5. Crimson Exit core ring(s)
	local exitPulse = 0.5 + 0.5 * mathSin(S.elapsed * 4.4)
	for i = 1, #S.exits do
		local ex = S.exits[i]
		drawGroundCircle(ex.x, ex.z, 96, 40, 4.5, 0.98, 0.22, 0.28, 0.92, 3.2, 0.18)
		drawGroundCircle(ex.x, ex.z, 48 + 18 * exitPulse, 32, 5.2, 1.0, 0.45, 0.45, 0.55 + 0.35 * exitPulse, 2.2, 0.10)
		drawCrosshair3D(ex.x, ex.z, 34, 5.5, 1.0, 0.38, 0.38, 0.85)
	end

	-- 6. Build-pad subtle grid lines ONLY while in build placement mode
	if S.mode == "build" and #S.padTiles > 0 then
		local versus = isVersus()
		local x1, z1, x2, z2 = getLaneBounds(versus and getLocalLane() or nil)
		glLineWidth(1.2)
		glColor(0.20, 0.90, 0.64, 0.26)
		glBeginEnd(GL_LINES, function()
			for i = 1, #S.padTiles do
				local p = S.padTiles[i]
				local cx, cz = (p.x1 + p.x2) * 0.5, (p.z1 + p.z2) * 0.5
				if not versus or (x1 and cx >= x1 and cx <= x2 and cz >= z1 and cz <= z2) then
					local y = p.y
					glVertex(p.x1, y, p.z1) glVertex(p.x2, y, p.z1)
					glVertex(p.x2, y, p.z1) glVertex(p.x2, y, p.z2)
					glVertex(p.x2, y, p.z2) glVertex(p.x1, y, p.z2)
					glVertex(p.x1, y, p.z2) glVertex(p.x1, y, p.z1)
				end
			end
		end)
		glLineWidth(1.0)
	end
	-- Gold corner brackets leave the footprint and selection ring readable.
	if #S.evolvedTowers > 0 then
		glLineWidth(2.5)
		glColor(1, 0.78, 0.22, 0.95)
		glBeginEnd(GL_LINES, function()
			for _, t in ipairs(S.evolvedTowers) do
				for dx = -1, 1, 2 do
					for dz = -1, 1, 2 do
						local x, z = t.x + dx * t.size, t.z + dz * t.size
						glVertex(x, t.y, z) glVertex(x - dx * t.size * 0.6, t.y, z)
						glVertex(x, t.y, z) glVertex(x, t.y, z - dz * t.size * 0.6)
					end
				end
			end
		end)
		glLineWidth(1.0)
	end
	drawLocalLaneBounds()

	glColor(1, 1, 1, 1)
	glPopAttrib()
end

function widget:DrawWorld()
	if not S.tdActive or not S.arena then
		return
	end
	if spIsGUIHidden and spIsGUIHidden() then
		return
	end

	local drawSelectedSensor = false
	local selectedSensors = {}
	if spGetSelectedUnits and spGetUnitPosition then
		local sel = spGetSelectedUnits()
		if sel then
			for i = 1, #sel do
				local uid = sel[i]
				if spValidUnitID and spValidUnitID(uid) and not (spGetUnitIsDead and spGetUnitIsDead(uid)) then
					-- Evolved detectors have their own UnitDef but keep their catalog ID.
					local towerId = spGetUnitRulesParam(uid, "td_tower_id")
					local catEntry = S.catalogById[towerId]
					if catEntry and catEntry.isSensor then
						local ux, _, uz = spGetUnitPosition(uid)
						if ux and uz then
							local detR = spGetUnitRulesParam(uid, "td_detector_radius")
								or catEntry.detectorRadius or DEFAULT_SENSOR_RADIUS
							selectedSensors[#selectedSensors + 1] = { x = ux, z = uz, radius = detR }
							drawSelectedSensor = true
						end
					end
				end
			end
		end
	end

	if S.mode == "idle" and not drawSelectedSensor then
		return
	end

	glPushAttrib(GL_ALL_ATTRIB_BITS)
	glDepthTest(true)
	glDepthMask(false)
	glBlending(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA)

	-- Show selected Sensor Beacon true-sight coverage ring
	if drawSelectedSensor then
		for i = 1, #selectedSensors do
			local ss = selectedSensors[i]
			drawGroundCircle(ss.x, ss.z, ss.radius or DEFAULT_SENSOR_RADIUS, 64, 6.0, 0.20, 0.90, 1.0, 0.72, 2.2, 0.06)
		end
	end

	if S.mode ~= "idle" and spGetMouseState and spTraceScreenRay then
		local mx, my = spGetMouseState()
		if S.drag then S.drag.row = nil end
		local hitType, coords = spTraceScreenRay(mx, my, true)
		if not overHud(mx, my) and hitType == "ground" and type(coords) == "table" and coords[1] and coords[3] then
			local wx, wz = coords[1], coords[3]

			if S.mode == "build" and S.tower then
				local row, halfX, halfZ = planRow(wx, wz)
				if S.drag then S.drag.row = row end
				for i, site in ipairs(row) do
					local snapX, snapZ, ok = site.x, site.z, site.ok
					local r, g, b = 0.14, 0.95, 0.56
					if not ok then
						r, g, b = 0.98, 0.24, 0.26
					end

					local minX = snapX - halfX
					local maxX = snapX + halfX
					local minZ = snapZ - halfZ
					local maxZ = snapZ + halfZ
					local gy = getGroundY(snapX, snapZ, S.arena.padH) + 3.8

					-- Footprint fill
					glColor(r, g, b, 0.34)
					glBeginEnd(GL_QUADS, function()
						glVertex(minX, gy, minZ)
						glVertex(maxX, gy, minZ)
						glVertex(maxX, gy, maxZ)
						glVertex(minX, gy, maxZ)
					end)

					-- Footprint bright border
					glLineWidth(2.8)
					glColor(r, g, b, 0.95)
					glBeginEnd(GL_LINE_LOOP, function()
						glVertex(minX, gy + 0.4, minZ)
						glVertex(maxX, gy + 0.4, minZ)
						glVertex(maxX, gy + 0.4, maxZ)
						glVertex(minX, gy + 0.4, maxZ)
					end)
					glLineWidth(1.0)

					-- Only the endpoint needs a range ring.
					if i == #row then
						-- Attack range ring
						local atkRange = tonumber(S.tower.range) or 0
						if atkRange > 0 and not (S.tower.isSensor or S.tower.id == "zzz_td_twr_sensor") then
							drawGroundCircle(snapX, snapZ, atkRange, 64, 5.5, r, g, b, 0.78, 2.0, 0.05)
						end

						-- True-sight detector ring for Sensor Beacon
						local isSensor = (S.tower.isSensor == true) or (S.tower.id == "zzz_td_twr_sensor") or ((tonumber(S.tower.detectorRadius) or 0) > 0)
						if isSensor then
							local detRadius = tonumber(S.tower.detectorRadius) or DEFAULT_SENSOR_RADIUS
							if detRadius <= 0 then
								detRadius = DEFAULT_SENSOR_RADIUS
							end
							if ok then
								drawGroundCircle(snapX, snapZ, detRadius, 64, 6.0, 0.18, 0.92, 1.0, 0.88, 2.4, 0.08)
							else
								drawGroundCircle(snapX, snapZ, detRadius, 64, 6.0, 0.98, 0.30, 0.32, 0.75, 2.2, 0.05)
							end
						end
					end
				end
			elseif S.mode == "ability" and S.ability then
				local pulse = 0.5 + 0.5 * mathSin(S.elapsed * 5.0)
				if not isInLocalLane(wx, wz) then
					drawGroundCircle(wx, wz, 60, 32, 6.0, 0.98, 0.24, 0.26, 0.92, 2.8, 0.11)
				elseif S.ability == "emp" then
					local rad = numParam("td_emp_radius", DEFAULT_EMP_RADIUS)
					drawGroundCircle(wx, wz, rad, 64, 6.0, 0.16, 0.88, 1.0, 0.92, 2.8, 0.11)
					drawGroundCircle(wx, wz, rad * (0.45 + 0.45 * pulse), 48, 6.5, 0.55, 0.96, 1.0, 0.65, 1.8, 0)
					drawCrosshair3D(wx, wz, 28, 7.0, 0.45, 0.96, 1.0, 0.90)
				elseif S.ability == "juno" then
					local rad = numParam("td_juno_radius", DEFAULT_JUNO_RADIUS)
					drawGroundCircle(wx, wz, rad, 72, 6.0, 0.98, 0.78, 0.22, 0.92, 2.8, 0.09)
					drawGroundCircle(wx, wz, rad * (0.35 + 0.60 * pulse), 56, 6.5, 0.92, 0.34, 0.86, 0.78, 2.2, 0.04)
					drawCrosshair3D(wx, wz, 32, 7.0, 1.0, 0.84, 0.36, 0.92)
				end
			end
		end
	end

	glColor(1, 1, 1, 1)
	glPopAttrib()
end

function widget:MousePress(mx, my, button)
	if not S.tdActive or S.mode == "idle" then
		return false
	end
	if spIsGUIHidden and spIsGUIHidden() then
		return false
	end

	-- Never intercept clicks inside the HUD panels
	if overHud(mx, my) then
		return false
	end

	-- Right-click cancels placement or ability targeting cleanly
	if button == 3 then
		cancelMode()
		return true
	end

	if button == 1 then
		local hitType, coords
		if spTraceScreenRay then
			hitType, coords = spTraceScreenRay(mx, my, true)
		end
		if hitType ~= "ground" or type(coords) ~= "table" or not coords[1] or not coords[3] then
			return true
		end
		local wx, wz = coords[1], coords[3]

		if S.mode == "build" and S.tower then
			if S.arena and canControl() then S.drag = { x = wx, z = wz } end
			return true
		elseif S.mode == "ability" and S.ability then
			if canControl() and isInLocalLane(wx, wz) and spSendLuaRulesMsg then
				spSendLuaRulesMsg(
					"td_ability:" .. tostring(S.ability)
					.. ":" .. stringFormat("%.1f", wx)
					.. ":" .. stringFormat("%.1f", wz)
				)
			end
			cancelMode()
			return true
		end
	end

	return false
end

function widget:MouseRelease(mx, my, button)
	if button ~= 1 or not S.drag then return end
	local hit, coords = spTraceScreenRay(mx, my, true)
	if hit ~= "ground" or not coords or overHud(mx, my) or not canControl()
		or (spIsGUIHidden and spIsGUIHidden()) then
		S.drag = nil
		return
	end
	local row = planRow(coords[1], coords[3])
	S.drag = nil
	if row.count == 0 then return end
	for _, site in ipairs(row) do
		if site.ok then
			spSendLuaRulesMsg(stringFormat("td_build:%s:%.1f:%.1f:%d", S.tower.id, site.x, site.z, S.facing))
		end
	end
	local _, _, _, shift = spGetModKeyState()
	if not shift then cancelMode() end
end

function widget:KeyPress(key, mods, isRepeat)
	if not S.tdActive or isRepeat or S.mode == "idle" then
		return false
	end
	if spIsGUIHidden and spIsGUIHidden() then
		return false
	end
	if spIsUserWriting and spIsUserWriting() then
		return false
	end
	if WG and WG.chat and WG.chat.isInputActive and WG.chat.isInputActive() then
		return false
	end

	if key == 27 then -- Escape
		cancelMode()
		return true
	end
	if S.mode == "build" and (key == 114 or key == 91 or key == 93) then -- R, [, ]
		S.facing = (S.facing + 1) % 4
		return true
	end

	return false
end
