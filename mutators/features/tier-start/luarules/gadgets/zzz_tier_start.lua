-- =============================================================================
-- Tier Start (Skip-Start Mode) — Synced Smart-Placement Gadget
-- =============================================================================
--
-- Spawns a cumulative factory ladder, constructor(s), and scaled economy
-- around each active team's live commander on GameFrame(1), right after BAR's
-- `game_initial_spawn.lua` resolves factions and spawns commanders.
--
-- ModOptions consumed:
--   - zzz_tier_start_tier          : "t2" | "t3" | "t4" (absent/other -> disabled)
--   - zzz_tier_start_eco_scale     : "0.5" .. "3.0" (default "1.0")
--   - zzz_tier_start_team_branches : "0:bots,1:vehicles,2:auto"
--
-- Unit & economy definitions live exclusively in:
--   luarules/configs/zzz_tier_start_config.lua
--
-- Strict Lua 5.1 compatible (Recoil / BAR LuaRules environment).
-- =============================================================================

function gadget:GetInfo()
	return {
		name = "Tier Start",
		desc = "Spawns cumulative factory ladders, constructors, and scaled economy around each team's commander at match start.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = 20,
		enabled = true,
	}
end

if not gadgetHandler:IsSyncedCode() then
	return false
end

local function loadConfig()
	if VFS and VFS.Include then
		local ok, cfg = pcall(VFS.Include, "luarules/configs/zzz_tier_start_config.lua")
		if ok and type(cfg) == "table" then
			return cfg
		end
	end
	local ok, cfg = pcall(require, "luarules.configs.zzz_tier_start_config")
	if ok and type(cfg) == "table" then
		return cfg
	end
	return nil
end

local Config = loadConfig()
if not Config then
	if Spring and Spring.Echo then
		Spring.Echo("[zzz_tier_start] ERROR: failed to load luarules/configs/zzz_tier_start_config.lua; disabling gadget.")
	end
	return false
end

local function trimString(s)
	return (string.gsub(tostring(s or ""), "^%s*(.-)%s*$", "%1"))
end

local modOptions = (Spring and Spring.GetModOptions and Spring.GetModOptions()) or {}
local targetTier = string.lower(trimString(modOptions.zzz_tier_start_tier or ""))
if not Config.TIER_INDEX[targetTier] then
	return false
end

local P = Config.PLACEMENT
local rawEcoScale = tonumber(modOptions.zzz_tier_start_eco_scale)
if not rawEcoScale or rawEcoScale ~= rawEcoScale then
	rawEcoScale = P.ECO_SCALE_DEFAULT
end
local ecoScale = math.max(P.ECO_SCALE_MIN, math.min(P.ECO_SCALE_MAX, rawEcoScale))

local function parseTeamBranches(raw)
	local branches = {}
	if type(raw) ~= "string" or raw == "" then
		return branches
	end
	for token in string.gmatch(raw, "[^,]+") do
		local tidStr, branchStr = string.match(token, "^%s*(%d+)%s*:%s*([%a_]+)%s*$")
		if tidStr and branchStr then
			local tid = tonumber(tidStr)
			local b = string.lower(branchStr)
			if tid ~= nil and Config.VALID_BRANCHES[b] then
				branches[tid] = b
			end
		end
	end
	return branches
end

local requestedTeamBranches = parseTeamBranches(modOptions.zzz_tier_start_team_branches)

-- Cached math & engine locals for speed and clarity.
local mathAbs = math.abs
local mathAtan2 = math.atan2
local mathCos = math.cos
local mathFloor = math.floor
local mathMax = math.max
local mathMin = math.min
local mathPi = math.pi
local mathSin = math.sin

local mapSizeX = (Game and Game.mapSizeX) or 8192
local mapSizeZ = (Game and Game.mapSizeZ) or 8192
local mapMidX = mapSizeX * 0.5
local mapMidZ = mapSizeZ * 0.5
local squareSize = (Game and Game.squareSize) or 8

local hasSpawned = false
local pendingStockpileTopUps = nil

-- =============================================================================
-- GEOMETRY, TERRAIN & UNITDEF HELPERS
-- =============================================================================

local function scaleCount(baseCount, scale, minCount)
	local scaled = mathFloor((baseCount or 0) * scale + 0.5)
	if minCount and scaled < minCount then
		return minCount
	end
	if scaled < 0 then
		return 0
	end
	return scaled
end

local function isCommanderUnitDef(ud)
	if not ud then
		return false
	end
	local cp = ud.customParams
	if cp then
		local v = cp.iscommander
		if v == true or v == 1 or v == "1" or v == "true" then
			return true
		end
	end
	local name = ud.name
	if type(name) == "string" then
		local lower = string.lower(name)
		if lower == "armcom" or lower == "corcom" or lower == "legcom" then
			return true
		end
		if string.match(lower, "^armcom") or string.match(lower, "^corcom") or string.match(lower, "^legcom") then
			return true
		end
	end
	return false
end

local function getFacingVector(facing)
	if facing == 0 then
		return 0, 1
	elseif facing == 1 then
		return 1, 0
	elseif facing == 2 then
		return 0, -1
	else
		return -1, 0
	end
end

local function getFacingToward(fromX, fromZ, toX, toZ)
	local dx = toX - fromX
	local dz = toZ - fromZ
	if mathAbs(dx) > mathAbs(dz) then
		if dx >= 0 then
			return 1, 1, 0
		else
			return 3, -1, 0
		end
	else
		if dz >= 0 then
			return 0, 0, 1
		else
			return 2, 0, -1
		end
	end
end

local function buildFacingOrder(primaryFacing)
	return {
		primaryFacing,
		(primaryFacing + 1) % 4,
		(primaryFacing + 3) % 4,
		(primaryFacing + 2) % 4,
	}
end

local function getFootprintHalfExtents(defID, facing)
	local ud = UnitDefs and UnitDefs[defID]
	local xs = (ud and ud.xsize) or 4
	local zs = (ud and ud.zsize) or 4
	if facing == 1 or facing == 3 then
		xs, zs = zs, xs
	end
	return (xs * squareSize) * 0.5, (zs * squareSize) * 0.5
end

local function isInsideMap(x, z, margin)
	local m = margin or 64
	return x >= m and x <= (mapSizeX - m) and z >= m and z <= (mapSizeZ - m)
end

local function rectsOverlap(ax1, ax2, az1, az2, bx1, bx2, bz1, bz2, pad)
	local p = pad or 0
	return not (ax2 + p <= bx1 or bx2 + p <= ax1 or az2 + p <= bz1 or bz2 + p <= az1)
end

local function makeFootprintRect(cx, cz, hx, hz, kind, teamID)
	return {
		minX = cx - hx,
		maxX = cx + hx,
		minZ = cz - hz,
		maxZ = cz + hz,
		cx = cx,
		cz = cz,
		kind = kind,
		teamID = teamID,
	}
end

local function makeExitCorridorRect(cx, cz, hx, hz, facing, teamID)
	local fx, fz = getFacingVector(facing)
	local halfFwd = (facing == 1 or facing == 3) and hx or hz
	local halfLat = (facing == 1 or facing == 3) and hz or hx
	local nearD = halfFwd + 8
	local farD = halfFwd + 136
	local latSpan = halfLat + 16
	if fx ~= 0 then
		local x1 = cx + fx * nearD
		local x2 = cx + fx * farD
		return {
			minX = mathMin(x1, x2),
			maxX = mathMax(x1, x2),
			minZ = cz - latSpan,
			maxZ = cz + latSpan,
			cx = (x1 + x2) * 0.5,
			cz = cz,
			kind = "exit",
			teamID = teamID,
		}
	else
		local z1 = cz + fz * nearD
		local z2 = cz + fz * farD
		return {
			minX = cx - latSpan,
			maxX = cx + latSpan,
			minZ = mathMin(z1, z2),
			maxZ = mathMax(z1, z2),
			cx = cx,
			cz = (z1 + z2) * 0.5,
			kind = "exit",
			teamID = teamID,
		}
	end
end

local function checkRectCollisions(placedRects, minX, maxX, minZ, maxZ, minPad, volatilePad)
	local vPad = volatilePad or 0
	for i = 1, #placedRects do
		local r = placedRects[i]
		local pad = minPad or 0
		if vPad > pad and (r.kind == "factory" or r.kind == "volatile") then
			pad = vPad
		end
		-- Exit corridors only need tight clearance so buildings never encroach on them.
		if r.kind == "exit" and pad > 8 then
			pad = 8
		end
		if rectsOverlap(minX, maxX, minZ, maxZ, r.minX, r.maxX, r.minZ, r.maxZ, pad) then
			return true
		end
	end
	return false
end

local function notifyTeam(teamID, message)
	if Spring.SendMessageToTeam then
		Spring.SendMessageToTeam(teamID, message)
	end
	if Spring.Echo then
		Spring.Echo("[zzz_tier_start] team=" .. tostring(teamID) .. " notice=" .. message)
	end
end

local function getUnitEnergyMake(defID, entry)
	local ud = UnitDefs and UnitDefs[defID]
	if ud then
		local em = tonumber(ud.energyMake)
		if em and em > 0 then
			return em
		end
		local eu = tonumber(ud.energyUpkeep)
		if eu and eu < 0 then
			return -eu
		end
	end
	return (entry and tonumber(entry.energyMake)) or 0
end

local function getUnitEnergyConvDraw(defID, entry)
	local ud = UnitDefs and UnitDefs[defID]
	if ud and ud.customParams then
		local cap = tonumber(ud.customParams.energyconv_capacity)
		if cap and cap > 0 then
			return cap
		end
	end
	return (entry and tonumber(entry.energyDraw)) or 0
end

-- =============================================================================
-- EXIT CLEARANCE & CANDIDATE PLACEMENT SEARCH
-- =============================================================================
-- Terrain buildability and exit traversability are verified directly against
-- the engine via `Spring.Pos2BuildPos`, `Spring.TestBuildOrder`,
-- `Spring.GetGroundNormal`, and `Spring.TestMoveOrder` (no reliance on
-- internal BAR helper module signatures).

local function isFactoryExitClear(placedRects, bx, bz, hx, hz, facing, isWater, branch, isAirFactory, moveTestDefID, minNormalY)
	local exitRect = makeExitCorridorRect(bx, bz, hx, hz, facing, -1)
	if not isInsideMap(exitRect.minX, exitRect.minZ, 48) or not isInsideMap(exitRect.maxX, exitRect.maxZ, 48) then
		return false
	end

	-- Exit lane must not collide with any existing building, factory, volatile reactor, or other exit lane.
	for i = 1, #placedRects do
		local r = placedRects[i]
		if r.kind ~= "commander" then
			if rectsOverlap(exitRect.minX, exitRect.maxX, exitRect.minZ, exitRect.maxZ, r.minX, r.maxX, r.minZ, r.maxZ, 8) then
				return false
			end
		end
	end

	-- Air plants lift aircraft vertically; avoiding building/map-edge overlap is sufficient.
	-- Note: T3/T4 Experimental Gantries spawned for an Air branch still produce ground units,
	-- so `isAirFactory` is false for them and they receive full ground exit clearance checks.
	if (not isWater) and isAirFactory then
		return true
	end

	local fx, fz = getFacingVector(facing)
	local lx, lz = -fz, fx
	local halfFwd = (facing == 1 or facing == 3) and hx or hz
	local halfLat = (facing == 1 or facing == 3) and hz or hx
	local fwdDists = { halfFwd + 32, halfFwd + 76, halfFwd + 120 }
	local latOffsets = { -halfLat * 0.5, 0, halfLat * 0.5 }
	local requiredNormalY = minNormalY or ((branch == "vehicles") and 0.90 or 0.84)

	for fi = 1, #fwdDists do
		local fd = fwdDists[fi]
		for li = 1, #latOffsets do
			local lo = latOffsets[li]
			local px = bx + fx * fd + lx * lo
			local pz = bz + fz * fd + lz * lo
			if not isInsideMap(px, pz, 48) then
				return false
			end
			local gy = Spring.GetGroundHeight(px, pz)
			if isWater then
				if gy > -16 then
					return false
				end
			else
				if gy < 0 then
					return false
				end
				if Spring.GetGroundNormal then
					local _, ny = Spring.GetGroundNormal(px, pz)
					if ny and ny < requiredNormalY then
						return false
					end
				end
				if moveTestDefID and Spring.TestMoveOrder then
					local ok, canMove = pcall(Spring.TestMoveOrder, moveTestDefID, px, gy, pz)
					if ok and not canMove then
						return false
					end
				end
			end
		end
	end

	return true
end

local function tryCandidatePoint(placedRects, defID, rawX, rawZ, opts)
	if not isInsideMap(rawX, rawZ, 64) then
		return nil
	end

	local rawGy = Spring.GetGroundHeight(rawX, rawZ)
	if opts.isWater then
		if rawGy > -8 then
			return nil
		end
	else
		if rawGy < 0 then
			return nil
		end
	end

	local facings = opts.facingList or { 0 }
	for fi = 1, #facings do
		local facing = facings[fi]
		-- Pass `facing` to Pos2BuildPos because Spring snaps asymmetric footprints
		-- (e.g. 7x6 coralab, 5x4 armfus) to different 8-elmo half-grid offsets when rotated.
		local bx, by, bz = Spring.Pos2BuildPos(defID, rawX, rawGy, rawZ, facing)
		if bx and bz and isInsideMap(bx, bz, 64) then
			local bgy = Spring.GetGroundHeight(bx, bz)
			local heightOk = (opts.isWater and bgy <= -8) or ((not opts.isWater) and bgy >= 0)
			if heightOk then
				local distOk = true
				-- Optional max-distance constraint (e.g. nano turrets within 0.85 * buildDistance of primary factory).
				if opts.maxDistTarget then
					local tdx = bx - opts.maxDistTarget.x
					local tdz = bz - opts.maxDistTarget.z
					if (tdx * tdx + tdz * tdz) > opts.maxDistTarget.maxDist2 then
						distOk = false
					end
				end

				if distOk then
					local hx, hz = getFootprintHalfExtents(defID, facing)
					local minX, maxX = bx - hx, bx + hx
					local minZ, maxZ = bz - hz, bz + hz
					if isInsideMap(minX, minZ, 48) and isInsideMap(maxX, maxZ, 48) then
						if not checkRectCollisions(placedRects, minX, maxX, minZ, maxZ, opts.minPad or 16, opts.volatilePad or 0) then
							local buildStatus = Spring.TestBuildOrder(defID, bx, by, bz, facing)
							if buildStatus == 2 then
								if (not opts.checkExit) or isFactoryExitClear(
									placedRects,
									bx,
									bz,
									hx,
									hz,
									facing,
									opts.isWater,
									opts.branch,
									opts.isAirFactory == true,
									opts.moveTestDefID,
									opts.minNormalY
								) then
									return {
										x = bx,
										y = by,
										z = bz,
										facing = facing,
										hx = hx,
										hz = hz,
									}
								end
							end
						end
					end
				end
			end
		end
	end

	return nil
end

local function findPlacement(placedRects, defID, opts)
	local anchorX = opts.anchorX
	local anchorZ = opts.anchorZ
	local minRadius = opts.minRadius or 64
	local maxRadius = opts.maxRadius or 900
	local radiusStep = opts.radiusStep or 48
	local baseAngle = mathAtan2(opts.preferDirZ or 0, opts.preferDirX or 1)
	local halfArc = opts.halfArc or mathPi

	-- Check anchor itself first when minRadius == 0.
	if minRadius <= 0 then
		local direct = tryCandidatePoint(placedRects, defID, anchorX, anchorZ, opts)
		if direct then
			return direct
		end
		minRadius = radiusStep
	end

	local r = minRadius
	while r <= maxRadius do
		-- Angular spacing targets ~48-64 elmos arc step, clamped to sensible bounds.
		local circumference = 2 * mathPi * r
		local fullSteps = mathMax(8, mathMin(48, mathFloor(circumference / 56)))
		local angleStep = (2 * mathPi) / fullSteps
		local maxK = mathFloor(halfArc / angleStep)

		-- Try centerline first, then alternate +k / -k symmetrically.
		local centerRes = tryCandidatePoint(
			placedRects,
			defID,
			anchorX + mathCos(baseAngle) * r,
			anchorZ + mathSin(baseAngle) * r,
			opts
		)
		if centerRes then
			return centerRes
		end

		for k = 1, maxK do
			local delta = k * angleStep
			local a1 = baseAngle + delta
			local res1 = tryCandidatePoint(
				placedRects,
				defID,
				anchorX + mathCos(a1) * r,
				anchorZ + mathSin(a1) * r,
				opts
			)
			if res1 then
				return res1
			end

			if delta < (mathPi - 0.001) then
				local a2 = baseAngle - delta
				local res2 = tryCandidatePoint(
					placedRects,
					defID,
					anchorX + mathCos(a2) * r,
					anchorZ + mathSin(a2) * r,
					opts
				)
				if res2 then
					return res2
				end
			end
		end

		r = r + radiusStep
	end

	return nil
end

-- Probe for a valid water shipyard anchor within `maxRadius` of `(cx, cz)`.
local function findWaterShipyardAnchor(placedRects, cx, cz, probeDefID, maxRadius)
	if not probeDefID then
		return nil, nil
	end
	local facing = getFacingToward(cx, cz, mapMidX, mapMidZ)
	local res = findPlacement(placedRects, probeDefID, {
		anchorX = cx,
		anchorZ = cz,
		minRadius = 0,
		maxRadius = maxRadius,
		radiusStep = 64,
		preferDirX = mapMidX - cx,
		preferDirZ = mapMidZ - cz,
		halfArc = mathPi,
		facingList = buildFacingOrder(facing),
		isWater = true,
		minPad = 16,
		checkExit = true,
		branch = "sea",
	})
	if res then
		return res.x, res.z
	end
	return nil, nil
end

-- Probe for usable dry land within `maxRadius` of `(cx, cz)` (used when a
-- commander spawns in water on a land-only tier or land branch).
local function findDryLandAnchor(placedRects, cx, cz, probeDefID, maxRadius)
	if not probeDefID then
		return nil, nil
	end
	local facing = getFacingToward(cx, cz, mapMidX, mapMidZ)
	local res = findPlacement(placedRects, probeDefID, {
		anchorX = cx,
		anchorZ = cz,
		minRadius = 64,
		maxRadius = maxRadius,
		radiusStep = 64,
		preferDirX = mapMidX - cx,
		preferDirZ = mapMidZ - cz,
		halfArc = mathPi,
		facingList = buildFacingOrder(facing),
		isWater = false,
		minPad = 16,
		checkExit = true,
		branch = "bots",
	})
	if res then
		return res.x, res.z
	end
	return nil, nil
end

-- =============================================================================
-- BRANCH RESOLUTION & METAL SPOT PARTITIONING
-- =============================================================================

local function pickAutoLandBranch(teamID, allySlotIndex, allyTeamSize)
	if allyTeamSize <= 1 then
		-- 1v1 / solo: alternate bots & vehicles (never solo-air).
		return ((teamID % 2) == 0) and "bots" or "vehicles"
	end
	local rotation = Config.AUTO_LAND_TEAM_ROTATION
	local idx = (allySlotIndex % #rotation) + 1
	return rotation[idx]
end

local function collectActiveTeams()
	local gaiaTeamID = Spring.GetGaiaTeamID and Spring.GetGaiaTeamID() or -1
	local rawTeamList = Spring.GetTeamList() or {}
	local sortedTeams = {}
	for i = 1, #rawTeamList do
		sortedTeams[i] = rawTeamList[i]
	end
	table.sort(sortedTeams)

	local teams = {}
	local allyCounts = {}
	local allyNextSlot = {}

	for i = 1, #sortedTeams do
		local teamID = sortedTeams[i]
		if teamID ~= gaiaTeamID then
			local _, _, isDead, isAiTeam, _, allyTeam = Spring.GetTeamInfo(teamID)
			if not isDead then
				local units = Spring.GetTeamUnits(teamID) or {}
				local comID, comDefID, comDef = nil, nil, nil
				for ui = 1, #units do
					local uid = units[ui]
					local udid = Spring.GetUnitDefID(uid)
					local ud = udid and UnitDefs and UnitDefs[udid]
					if isCommanderUnitDef(ud) then
						comID = uid
						comDefID = udid
						comDef = ud
						break
					end
				end

				if comID and comDef then
					local cx, cy, cz = Spring.GetUnitPosition(comID)
					if cx and cz then
						local gy = Spring.GetGroundHeight(cx, cz)
						local allyKey = allyTeam or 0
						allyCounts[allyKey] = (allyCounts[allyKey] or 0) + 1
						local slotIdx = allyNextSlot[allyKey] or 0
						allyNextSlot[allyKey] = slotIdx + 1

						teams[#teams + 1] = {
							teamID = teamID,
							allyTeam = allyKey,
							allySlotIndex = slotIdx,
							isAi = isAiTeam == true,
							faction = Config.detectFaction(comDef.name),
							com = {
								unitID = comID,
								defID = comDefID,
								name = comDef.name,
								x = cx,
								y = cy or gy,
								z = cz,
								groundY = gy,
							},
							requestedBranch = requestedTeamBranches[teamID] or "auto",
							claimedSpots = {},
						}
					end
				end
			end
		end
	end

	for i = 1, #teams do
		teams[i].allyTeamSize = allyCounts[teams[i].allyTeam] or 1
	end

	return teams
end

local function resolveTeamModeAndBranch(team, placedRects)
	local faction = team.faction
	local req = team.requestedBranch
	local waterAllowed = (Config.WATER_ALLOWED_TIERS[targetTier] == true)
	local comInWater = (team.com.groundY < 0)

	team.fallbackReason = "none"
	team.skipReason = nil
	team.factoryAnchorX = team.com.x
	team.factoryAnchorZ = team.com.z
	team.ecoAnchorX = team.com.x
	team.ecoAnchorZ = team.com.z

	local landProbeDefID = Config.resolveFirstUnitDefID(
		Config.FACTORIES[faction] and Config.FACTORIES[faction].bots and Config.FACTORIES[faction].bots.t1,
		UnitDefNames,
		faction
	)
	local seaProbeDefID = Config.resolveFirstUnitDefID(
		Config.FACTORIES[faction] and Config.FACTORIES[faction].sea and Config.FACTORIES[faction].sea.t2,
		UnitDefNames,
		faction
	) or Config.resolveFirstUnitDefID(
		Config.FACTORIES[faction] and Config.FACTORIES[faction].sea and Config.FACTORIES[faction].sea.t1,
		UnitDefNames,
		faction
	)

	-- -------------------------------------------------------------------------
	-- T3 / T4: land-only policy in v1
	-- -------------------------------------------------------------------------
	if not waterAllowed then
		if req == "sea" then
			team.branch = "bots"
			team.fallbackReason = "t3_t4_sea_to_bots"
			notifyTeam(team.teamID, "[Tier Start] Sea start is T2-only in v1; switched to Bots.")
		elseif req == "auto" then
			team.branch = pickAutoLandBranch(team.teamID, team.allySlotIndex, team.allyTeamSize)
		else
			team.branch = req
		end

		if comInWater then
			local lx, lz = findDryLandAnchor(placedRects, team.com.x, team.com.z, landProbeDefID, P.DRY_LAND_SEARCH_RADIUS)
			if lx and lz then
				team.factoryAnchorX = lx
				team.factoryAnchorZ = lz
				team.ecoAnchorX = lx
				team.ecoAnchorZ = lz
				team.baseMode = "land"
				team.ecoMode = "land"
			else
				team.baseMode = "skipped"
				team.ecoMode = "skipped"
				team.skipReason = "pure_water_t3_t4"
				notifyTeam(
					team.teamID,
					"[Tier Start] Pure-water T3/T4 starts are not supported yet (no dry land within 1400 elmos); skipped base spawn."
				)
			end
		else
			team.baseMode = "land"
			team.ecoMode = "land"
		end
		return
	end

	-- -------------------------------------------------------------------------
	-- T2: supports land, coastal Sea, and pure-water Sea
	-- -------------------------------------------------------------------------
	local chosen = req
	if chosen == "auto" then
		if comInWater then
			chosen = "sea"
		else
			chosen = pickAutoLandBranch(team.teamID, team.allySlotIndex, team.allyTeamSize)
		end
	end

	if chosen == "sea" then
		local wx, wz = findWaterShipyardAnchor(placedRects, team.com.x, team.com.z, seaProbeDefID, P.WATER_SEARCH_RADIUS)
		if wx and wz then
			team.branch = "sea"
			team.factoryAnchorX = wx
			team.factoryAnchorZ = wz
			if comInWater then
				team.baseMode = "water"
				team.ecoMode = "water"
				team.ecoAnchorX = wx
				team.ecoAnchorZ = wz
			else
				-- Coastal Sea: shipyards + sea con + floating nanos in water; eco on dry shore.
				team.baseMode = "coastal_sea"
				team.ecoMode = "land"
			end
		else
			-- Landlocked fallback -> bots on land
			team.branch = "bots"
			team.baseMode = "land"
			team.ecoMode = "land"
			team.fallbackReason = "landlocked_sea_to_bots"
			notifyTeam(team.teamID, "[Tier Start] No usable water found for Sea start; switched to Bots on land.")
		end
		return
	end

	-- Land branch explicitly chosen at T2
	team.branch = chosen
	if comInWater then
		local lx, lz = findDryLandAnchor(placedRects, team.com.x, team.com.z, landProbeDefID, P.DRY_LAND_SEARCH_RADIUS)
		if lx and lz then
			team.factoryAnchorX = lx
			team.factoryAnchorZ = lz
			team.ecoAnchorX = lx
			team.ecoAnchorZ = lz
			team.baseMode = "land"
			team.ecoMode = "land"
		else
			local wx, wz = findWaterShipyardAnchor(placedRects, team.com.x, team.com.z, seaProbeDefID, P.WATER_SEARCH_RADIUS)
			if wx and wz then
				team.branch = "sea"
				team.factoryAnchorX = wx
				team.factoryAnchorZ = wz
				team.ecoAnchorX = wx
				team.ecoAnchorZ = wz
				team.baseMode = "water"
				team.ecoMode = "water"
				team.fallbackReason = "water_spawn_to_sea"
				notifyTeam(team.teamID, "[Tier Start] Commander spawned in water with no dry land nearby; switched to Sea.")
			else
				team.baseMode = "skipped"
				team.ecoMode = "skipped"
				team.skipReason = "no_buildable_terrain"
				notifyTeam(team.teamID, "[Tier Start] No buildable terrain found near commander; skipped base spawn.")
			end
		end
	else
		team.baseMode = "land"
		team.ecoMode = "land"
	end
end

local function partitionMetalSpots(teams)
	local finder = GG and GG.resource_spot_finder
	local isMetalMap = false
	local hasSpotFinder = false
	local spotsList = {}

	if type(finder) == "table" then
		hasSpotFinder = true
		isMetalMap = (finder.isMetalMap == true)
		if type(finder.metalSpotsList) == "table" then
			spotsList = finder.metalSpotsList
		elseif type(finder.metalSpots) == "table" then
			spotsList = finder.metalSpots
		end
	end
	if #spotsList == 0 and (not isMetalMap) and GG and type(GG.metalSpots) == "table" then
		hasSpotFinder = true
		spotsList = GG.metalSpots
	end

	-- Fall back to metal-map style mex placement when the map is a metal map or
	-- when no spot-finder data is available (or reports 0 discrete spots).
	local useMetalMapPlacement = isMetalMap or (not hasSpotFinder) or (#spotsList == 0)
	if useMetalMapPlacement then
		return true, isMetalMap, #spotsList
	end

	local maxDist2 = P.METAL_SPOT_CLAIM_RADIUS * P.METAL_SPOT_CLAIM_RADIUS

	for si = 1, #spotsList do
		local spot = spotsList[si]
		local sx = type(spot) == "table" and tonumber(spot.x) or nil
		local sz = type(spot) == "table" and tonumber(spot.z) or nil
		if sx and sz then
			local bestTeam = nil
			local bestD2 = maxDist2 + 1
			-- `teams` is sorted by teamID ascending; strict `<` breaks ties deterministically by lowest teamID.
			for ti = 1, #teams do
				local t = teams[ti]
				if not t.skipReason then
					local dx = sx - t.com.x
					local dz = sz - t.com.z
					local d2 = dx * dx + dz * dz
					if d2 <= maxDist2 and d2 < bestD2 then
						bestD2 = d2
						bestTeam = t
					end
				end
			end
			if bestTeam then
				bestTeam.claimedSpots[#bestTeam.claimedSpots + 1] = {
					x = sx,
					z = sz,
					metal = tonumber(spot.metal) or 0,
					dist2 = bestD2,
				}
			end
		end
	end

	for ti = 1, #teams do
		local spots = teams[ti].claimedSpots
		table.sort(spots, function(a, b)
			if a.dist2 ~= b.dist2 then
				return a.dist2 < b.dist2
			end
			if a.x ~= b.x then
				return a.x < b.x
			end
			return a.z < b.z
		end)
	end

	return false, false, #spotsList
end

-- =============================================================================
-- UNIT RESOLUTION & BASE SPAWNING PER TEAM
-- =============================================================================

local function resolveFactoriesForTeam(faction, branch)
	local factionTable = Config.FACTORIES[faction] or Config.FACTORIES[Config.DEFAULT_FACTION]
	local branchTable = factionTable and factionTable[branch]
	if not branchTable then
		return {}
	end
	local ladder = Config.getFactoryTierLadder(targetTier)
	local resolved = {}
	for i = 1, #ladder do
		local tierKey = ladder[i]
		local defID, unitName = Config.resolveFirstUnitDefID(branchTable[tierKey], UnitDefNames, faction)
		if defID then
			resolved[#resolved + 1] = {
				tier = tierKey,
				defID = defID,
				name = unitName,
			}
		end
	end
	-- Reverse order so largest / highest-tier factory places first.
	local desc = {}
	for i = #resolved, 1, -1 do
		desc[#desc + 1] = resolved[i]
	end
	return desc
end

local function resolveConstructorsForTeam(faction, branch)
	local factionTable = Config.CONSTRUCTORS[faction] or Config.CONSTRUCTORS[Config.DEFAULT_FACTION]
	local branchTable = factionTable and factionTable[branch]
	if not branchTable then
		return {}
	end

	local targetIdx = Config.TIER_INDEX[targetTier] or 1
	local primaryCon = nil
	local primaryTier = nil

	-- Walk downward from targetTier -> t2 to pick the highest available constructor.
	for idx = targetIdx, 1, -1 do
		local tierKey = Config.TIER_ORDER[idx]
		local defID, unitName = Config.resolveFirstUnitDefID(branchTable[tierKey], UnitDefNames, faction)
		if defID then
			primaryCon = { tier = tierKey, defID = defID, name = unitName }
			primaryTier = tierKey
			break
		end
	end

	local result = {}
	if primaryCon then
		result[#result + 1] = primaryCon
		local keepT2 = (Config.CONSTRUCTORS.keepT2Constructor == true) or (branchTable.keepT2Constructor == true)
		if keepT2 and primaryTier ~= "t2" then
			local t2DefID, t2Name = Config.resolveFirstUnitDefID(branchTable.t2, UnitDefNames, faction)
			if t2DefID and t2DefID ~= primaryCon.defID then
				result[#result + 1] = { tier = "t2", defID = t2DefID, name = t2Name }
			end
		end
	end
	return result
end

local function spawnBuildingAt(placedRects, defID, pos, teamID, kind, reserveExit)
	local unitID = Spring.CreateUnit(defID, pos.x, pos.y, pos.z, pos.facing, teamID, false, false)
	if not unitID then
		return nil
	end
	placedRects[#placedRects + 1] = makeFootprintRect(pos.x, pos.z, pos.hx, pos.hz, kind or "building", teamID)
	if reserveExit then
		placedRects[#placedRects + 1] = makeExitCorridorRect(pos.x, pos.z, pos.hx, pos.hz, pos.facing, teamID)
	end
	return unitID
end

local function spawnDiscreteMexes(team, placedRects, ecoBlueprint)
	local landBlueprint = Config.ECONOMY[targetTier .. "_land"] or ecoBlueprint
	local landEntry, landDefID = Config.resolveEconomyEntry(landBlueprint.mex, UnitDefNames, team.faction)
	local waterEntry, waterDefID = nil, nil
	if Config.WATER_ALLOWED_TIERS[targetTier] then
		local waterBlueprint = Config.ECONOMY[targetTier .. "_water"] or Config.ECONOMY.t2_water
		if waterBlueprint then
			waterEntry, waterDefID = Config.resolveEconomyEntry(waterBlueprint.mex, UnitDefNames, team.faction)
		end
	end

	local activeEntry = (team.ecoMode == "water" and waterEntry) or landEntry or waterEntry
	if not activeEntry then
		return 0
	end

	local mexCap = scaleCount(activeEntry.baseCount, ecoScale, activeEntry.minCount or 1)
	local spawned = 0
	local facing = getFacingToward(team.ecoAnchorX, team.ecoAnchorZ, mapMidX, mapMidZ)
	local offsets = { { 0, 0 }, { 16, 0 }, { -16, 0 }, { 0, 16 }, { 0, -16 } }

	for si = 1, #team.claimedSpots do
		if spawned >= mexCap then
			break
		end
		local spot = team.claimedSpots[si]
		local sgy = Spring.GetGroundHeight(spot.x, spot.z)
		local isWaterSpot = (sgy < 0)

		-- On underwater spots, try water mex first, then fall back to land mex so
		-- shallow coastal spots (-20 <= sgy < 0) work with units like zzz_eco_t3_metal_extractor.
		local candidateDefs = {}
		if isWaterSpot then
			if waterDefID then
				candidateDefs[#candidateDefs + 1] = { defID = waterDefID, requireWater = true }
			end
			if landDefID then
				candidateDefs[#candidateDefs + 1] = { defID = landDefID, requireWater = false }
			end
		elseif landDefID then
			candidateDefs[#candidateDefs + 1] = { defID = landDefID, requireLand = true }
		end

		local spotPlaced = false
		for ci = 1, #candidateDefs do
			if spotPlaced then
				break
			end
			local cand = candidateDefs[ci]
			local defID = cand.defID
			for oi = 1, #offsets do
				local sx = spot.x + offsets[oi][1]
				local sz = spot.z + offsets[oi][2]
				if isInsideMap(sx, sz, 48) then
					local gy = Spring.GetGroundHeight(sx, sz)
					local depthOk = true
					if cand.requireWater and gy >= 0 then
						depthOk = false
					elseif cand.requireLand and gy < 0 then
						depthOk = false
					end
					if depthOk then
						local bx, by, bz = Spring.Pos2BuildPos(defID, sx, gy, sz, facing)
						if bx and bz and isInsideMap(bx, bz, 48) then
							local hx, hz = getFootprintHalfExtents(defID, facing)
							if not checkRectCollisions(placedRects, bx - hx, bx + hx, bz - hz, bz + hz, 0, 0) then
								if Spring.TestBuildOrder(defID, bx, by, bz, facing) == 2 then
									local uid = spawnBuildingAt(placedRects, defID, {
										x = bx,
										y = by,
										z = bz,
										facing = facing,
										hx = hx,
										hz = hz,
									}, team.teamID, "building", false)
									if uid then
										spawned = spawned + 1
										spotPlaced = true
										break
									end
								end
							end
						end
					end
				end
			end
		end
	end

	return spawned
end

local function spawnMetalMapMexes(team, placedRects, ecoBlueprint, rearFx, rearFz, baseFacing)
	local mexEntry, mexDefID = Config.resolveEconomyEntry(ecoBlueprint.mex, UnitDefNames, team.faction)
	if not mexEntry or not mexDefID then
		return 0
	end
	local mexCap = scaleCount(mexEntry.baseCount, ecoScale, mexEntry.minCount or 1)
	local isWaterEco = (team.ecoMode == "water")
	local extRadius = (Game and tonumber(Game.extractorRadius)) or 0
	local idealPad = (extRadius > 0) and mathMax(24, mathFloor(extRadius * 1.5)) or 24
	local spawned = 0

	for _ = 1, mexCap do
		local pos = findPlacement(placedRects, mexDefID, {
			anchorX = team.ecoAnchorX,
			anchorZ = team.ecoAnchorZ,
			minRadius = 112,
			maxRadius = 900,
			radiusStep = 48,
			preferDirX = rearFx,
			preferDirZ = rearFz,
			halfArc = mathPi,
			facingList = { baseFacing },
			isWater = isWaterEco,
			minPad = idealPad,
			checkExit = false,
		})
		if not pos and idealPad > 24 then
			pos = findPlacement(placedRects, mexDefID, {
				anchorX = team.ecoAnchorX,
				anchorZ = team.ecoAnchorZ,
				minRadius = 112,
				maxRadius = 900,
				radiusStep = 48,
				preferDirX = rearFx,
				preferDirZ = rearFz,
				halfArc = mathPi,
				facingList = { baseFacing },
				isWater = isWaterEco,
				minPad = 24,
				checkExit = false,
			})
		end
		if pos then
			if spawnBuildingAt(placedRects, mexDefID, pos, team.teamID, "building", false) then
				spawned = spawned + 1
			end
		end
	end

	return spawned
end

local function spawnConstructorsNearFactory(team, placedRects, constructors, primaryFactory, isWaterFactory)
	local spawned = 0
	local baseX = primaryFactory and primaryFactory.x or team.factoryAnchorX
	local baseZ = primaryFactory and primaryFactory.z or team.factoryAnchorZ
	local facing = primaryFactory and primaryFactory.facing or getFacingToward(baseX, baseZ, mapMidX, mapMidZ)
	local fx, fz = getFacingVector(facing)
	local lx, lz = -fz, fx
	local halfFwd = 48
	if primaryFactory then
		halfFwd = (facing == 1 or facing == 3) and primaryFactory.hx or primaryFactory.hz
	end

	local fwdOffsets = { halfFwd + 52, halfFwd + 92, halfFwd + 28 }
	local latOffsets = { 0, 48, -48, 96, -96, 144, -144 }

	for ci = 1, #constructors do
		local con = constructors[ci]
		local placed = false

		for fi = 1, #fwdOffsets do
			if placed then
				break
			end
			for li = 1, #latOffsets do
				local cx = baseX + fx * fwdOffsets[fi] + lx * (latOffsets[li] + (ci - 1) * 32)
				local cz = baseZ + fz * fwdOffsets[fi] + lz * (latOffsets[li] + (ci - 1) * 32)
				if isInsideMap(cx, cz, 48) then
					local gy = Spring.GetGroundHeight(cx, cz)
					local terrainOk = true
					if isWaterFactory then
						terrainOk = (gy <= -12)
					elseif team.branch ~= "air" then
						terrainOk = (gy >= 0)
					end

					if terrainOk then
						local blocked = false
						for ri = 1, #placedRects do
							local r = placedRects[ri]
							if r.kind == "factory" or r.kind == "building" or r.kind == "volatile" then
								if rectsOverlap(cx - 20, cx + 20, cz - 20, cz + 20, r.minX, r.maxX, r.minZ, r.maxZ, 8) then
									blocked = true
									break
								end
							end
						end
						if not blocked then
							local cy = (isWaterFactory and gy < 0) and gy or mathMax(0, gy)
							local uid = Spring.CreateUnit(con.defID, cx, cy, cz, facing, team.teamID, false, false)
							if uid then
								spawned = spawned + 1
								placed = true
								break
							end
						end
					end
				end
			end
		end

		-- Fallback: spawn right next to anchor/commander (clamped inside map bounds).
		if not placed then
			local fxFallback = mathMax(48, mathMin(mapSizeX - 48, team.factoryAnchorX + (ci * 40)))
			local fzFallback = mathMax(48, mathMin(mapSizeZ - 48, team.factoryAnchorZ + 40))
			local gy = Spring.GetGroundHeight(fxFallback, fzFallback)
			local cy = (isWaterFactory and gy < 0) and gy or mathMax(0, gy)
			local uid = Spring.CreateUnit(con.defID, fxFallback, cy, fzFallback, facing, team.teamID, false, false)
			if uid then
				spawned = spawned + 1
			end
		end
	end

	return spawned
end

local function spawnRearStructureBatch(placedRects, defID, count, teamID, anchorX, anchorZ, rearFx, rearFz, baseFacing, isWater, isVolatile)
	local spawned = 0
	local kind = isVolatile and "volatile" or "building"

	for _ = 1, count do
		local pos = nil
		if isVolatile then
			-- Pass 1: ideal rear semicircle with >= 128 elmo spacing from factories & other reactors.
			pos = findPlacement(placedRects, defID, {
				anchorX = anchorX,
				anchorZ = anchorZ,
				minRadius = 160,
				maxRadius = 1050,
				radiusStep = 48,
				preferDirX = rearFx,
				preferDirZ = rearFz,
				halfArc = mathPi * 0.60,
				facingList = { baseFacing },
				isWater = isWater,
				minPad = 24,
				volatilePad = P.VOLATILE_SPACING_IDEAL,
				checkExit = false,
			})
			-- Pass 2: relaxed full circle with 64 elmo spacing on cramped terrain.
			if not pos then
				pos = findPlacement(placedRects, defID, {
					anchorX = anchorX,
					anchorZ = anchorZ,
					minRadius = 128,
					maxRadius = 1250,
					radiusStep = 48,
					preferDirX = rearFx,
					preferDirZ = rearFz,
					halfArc = mathPi,
					facingList = { baseFacing },
					isWater = isWater,
					minPad = 16,
					volatilePad = P.VOLATILE_SPACING_RELAXED,
					checkExit = false,
				})
			end
			-- Pass 3: last-resort placement so power never silently vanishes on tiny islands.
			if not pos then
				pos = findPlacement(placedRects, defID, {
					anchorX = anchorX,
					anchorZ = anchorZ,
					minRadius = 96,
					maxRadius = 1400,
					radiusStep = 48,
					preferDirX = rearFx,
					preferDirZ = rearFz,
					halfArc = mathPi,
					facingList = { baseFacing },
					isWater = isWater,
					minPad = 8,
					volatilePad = P.VOLATILE_SPACING_MIN,
					checkExit = false,
				})
			end
		else
			-- Pass 1: rear semicircle behind factories/nanos.
			pos = findPlacement(placedRects, defID, {
				anchorX = anchorX,
				anchorZ = anchorZ,
				minRadius = 112,
				maxRadius = 1050,
				radiusStep = 48,
				preferDirX = rearFx,
				preferDirZ = rearFz,
				halfArc = mathPi * 0.65,
				facingList = { baseFacing },
				isWater = isWater,
				minPad = 16,
				checkExit = false,
			})
			-- Pass 2: full circle fallback if rear is blocked by cliff or map edge.
			if not pos then
				pos = findPlacement(placedRects, defID, {
					anchorX = anchorX,
					anchorZ = anchorZ,
					minRadius = 96,
					maxRadius = 1300,
					radiusStep = 48,
					preferDirX = rearFx,
					preferDirZ = rearFz,
					halfArc = mathPi,
					facingList = { baseFacing },
					isWater = isWater,
					minPad = 8,
					checkExit = false,
				})
			end
		end

		if pos then
			if spawnBuildingAt(placedRects, defID, pos, teamID, kind, false) then
				spawned = spawned + 1
			end
		end
	end

	return spawned
end

local function spawnBaseForTeam(team, placedRects, useMetalMapPlacement)
	if team.skipReason then
		Spring.Echo(string.format(
			"[zzz_tier_start] team=%d faction=%s tier=%s branch=%s mode=%s ecoScale=%.2f factories=0 constructors=0 mexes=0 power=0 converters=0 nanos=0 storage=0 energyMake=0 convDraw=0 metal=0 energy=0 fallback=%s skipped=%s",
			team.teamID,
			team.faction,
			targetTier,
			tostring(team.branch or "none"),
			tostring(team.baseMode or "skipped"),
			ecoScale,
			tostring(team.fallbackReason or "none"),
			tostring(team.skipReason)
		))
		return
	end

	local ecoKey = targetTier .. "_" .. team.ecoMode
	local ecoBlueprint = Config.ECONOMY[ecoKey] or Config.ECONOMY[targetTier .. "_land"]
	if not ecoBlueprint then
		Spring.Echo("[zzz_tier_start] ERROR: missing economy blueprint for key " .. tostring(ecoKey))
		return
	end

	local baseFacing, baseFx, baseFz = getFacingToward(team.ecoAnchorX, team.ecoAnchorZ, mapMidX, mapMidZ)
	local rearFx, rearFz = -baseFx, -baseFz
	local facFacing, facFx, facFz = getFacingToward(team.factoryAnchorX, team.factoryAnchorZ, mapMidX, mapMidZ)
	local isWaterFactory = (team.baseMode == "water" or team.baseMode == "coastal_sea")
	local isWaterEco = (team.ecoMode == "water")

	local constructors = resolveConstructorsForTeam(team.faction, team.branch)
	local moveTestDefID = nil
	if team.branch ~= "air" and constructors[1] then
		moveTestDefID = constructors[1].defID
	end

	-- 1. Discrete metal spot mexes were already placed in Pass 1 across all teams
	--    so no earlier team's buildings can overwrite a later team's metal spots.
	local mexesSpawned = team.mexesSpawned or 0

	-- 2. Cumulative factory ladder (largest / highest-tier first).
	local factoriesToSpawn = resolveFactoriesForTeam(team.faction, team.branch)
	local spawnedFactories = {}
	for fi = 1, #factoriesToSpawn do
		local fac = factoriesToSpawn[fi]
		local isAirFactory = (not isWaterFactory) and (team.branch == "air") and (fac.tier == "t1" or fac.tier == "t2")
		local pos = findPlacement(placedRects, fac.defID, {
			anchorX = team.factoryAnchorX,
			anchorZ = team.factoryAnchorZ,
			minRadius = isWaterFactory and 0 or 72,
			maxRadius = 1100,
			radiusStep = 48,
			preferDirX = facFx,
			preferDirZ = facFz,
			halfArc = mathPi,
			facingList = buildFacingOrder(facFacing),
			isWater = isWaterFactory,
			minPad = 24,
			checkExit = true,
			branch = team.branch,
			isAirFactory = isAirFactory,
			moveTestDefID = isAirFactory and nil or moveTestDefID,
		})
		-- Relaxed fallback if map terrain around anchor is very steep/cramped.
		if not pos then
			pos = findPlacement(placedRects, fac.defID, {
				anchorX = team.factoryAnchorX,
				anchorZ = team.factoryAnchorZ,
				minRadius = isWaterFactory and 0 or 56,
				maxRadius = 1350,
				radiusStep = 48,
				preferDirX = facFx,
				preferDirZ = facFz,
				halfArc = mathPi,
				facingList = buildFacingOrder(facFacing),
				isWater = isWaterFactory,
				minPad = 8,
				checkExit = true,
				branch = team.branch,
				isAirFactory = isAirFactory,
				moveTestDefID = nil,
				minNormalY = 0.76,
			})
		end
		if pos then
			local uid = spawnBuildingAt(placedRects, fac.defID, pos, team.teamID, "factory", true)
			if uid then
				pos.unitID = uid
				pos.defID = fac.defID
				spawnedFactories[#spawnedFactories + 1] = pos
			end
		end
	end

	local primaryFactory = spawnedFactories[1]

	-- 3. Constructors beside primary factory exit pad.
	local constructorsSpawned = spawnConstructorsNearFactory(team, placedRects, constructors, primaryFactory, isWaterFactory)

	-- 4. Nano turrets within 0.85 * buildDistance of primary factory cluster.
	local nanoEntries = ecoBlueprint.nano
	local isWaterNano = isWaterEco
	if team.baseMode == "coastal_sea" and Config.ECONOMY.t2_water then
		nanoEntries = Config.ECONOMY.t2_water.nano
		isWaterNano = true
	end
	local nanoEntry, nanoDefID = Config.resolveEconomyEntry(nanoEntries, UnitDefNames, team.faction)
	local nanosSpawned = 0
	if nanoEntry and nanoDefID then
		local nanoCount = scaleCount(nanoEntry.baseCount, ecoScale, nanoEntry.minCount or 1)
		local ud = UnitDefs and UnitDefs[nanoDefID]
		local buildDist = (ud and tonumber(ud.buildDistance)) or 400
		local maxNanoDist = buildDist * P.NANO_BUILD_DISTANCE_RATIO
		local maxNanoDist2 = maxNanoDist * maxNanoDist

		for ni = 1, nanoCount do
			local placed = false
			-- Try primary factory first, then secondary factories if primary ring is full.
			for fi = 1, #spawnedFactories do
				local targetFac = spawnedFactories[fi]
				local tfFx, tfFz = getFacingVector(targetFac.facing)
				local minR = mathMax(targetFac.hx, targetFac.hz) + 24
				local pos = findPlacement(placedRects, nanoDefID, {
					anchorX = targetFac.x,
					anchorZ = targetFac.z,
					minRadius = minR,
					maxRadius = mathMax(minR + 32, maxNanoDist),
					radiusStep = 32,
					preferDirX = -tfFx,
					preferDirZ = -tfFz,
					halfArc = mathPi,
					facingList = { targetFac.facing },
					isWater = isWaterNano,
					minPad = 12,
					checkExit = false,
					maxDistTarget = { x = targetFac.x, z = targetFac.z, maxDist2 = maxNanoDist2 },
				})
				if pos then
					if spawnBuildingAt(placedRects, nanoDefID, pos, team.teamID, "building", false) then
						nanosSpawned = nanosSpawned + 1
						placed = true
						break
					end
				end
			end

			-- Fallback near factoryAnchor if no factory spawned or all rings were blocked.
			if not placed then
				local pos = findPlacement(placedRects, nanoDefID, {
					anchorX = team.factoryAnchorX,
					anchorZ = team.factoryAnchorZ,
					minRadius = 64,
					maxRadius = 600,
					radiusStep = 32,
					preferDirX = rearFx,
					preferDirZ = rearFz,
					halfArc = mathPi,
					facingList = { baseFacing },
					isWater = isWaterNano,
					minPad = 12,
					checkExit = false,
				})
				if pos then
					if spawnBuildingAt(placedRects, nanoDefID, pos, team.teamID, "building", false) then
						nanosSpawned = nanosSpawned + 1
					end
				end
			end
		end
	end

	-- 5. Volatile power reactors on rear semicircle with spacing padding.
	local powerEntry, powerDefID = Config.resolveEconomyEntry(ecoBlueprint.power, UnitDefNames, team.faction)
	local powerSpawned = 0
	local totalEnergyMake = 0
	if powerEntry and powerDefID then
		local powerBase = powerEntry.counts and powerEntry.counts[team.faction] or powerEntry.baseCount
		local powerCount = scaleCount(powerBase, ecoScale, powerEntry.minCount or 1)
		powerSpawned = spawnRearStructureBatch(
			placedRects,
			powerDefID,
			powerCount,
			team.teamID,
			team.ecoAnchorX,
			team.ecoAnchorZ,
			rearFx,
			rearFz,
			baseFacing,
			isWaterEco,
			powerEntry.volatile == true
		)
		local perUnitEnergy = getUnitEnergyMake(powerDefID, powerEntry)
		totalEnergyMake = powerSpawned * perUnitEnergy
	end

	-- 6. Energy converters on rear semicircle with 80% Energy-Stall Safety Guard.
	local convEntry, convDefID = Config.resolveEconomyEntry(
		ecoBlueprint.converter,
		UnitDefNames,
		team.faction,
		powerEntry and powerEntry.id or nil
	)
	local convertersSpawned = 0
	local totalConvDraw = 0
	if convEntry and convDefID then
		local convBase = convEntry.counts and convEntry.counts[team.faction] or convEntry.baseCount
		local desiredConv = scaleCount(convBase, ecoScale, convEntry.minCount or 0)
		local convDraw = getUnitEnergyConvDraw(convDefID, convEntry)
		local maxBudget = totalEnergyMake * P.ENERGY_STALL_MAX_CONVERTER_RATIO
		local safeMaxConv = desiredConv
		if convDraw > 0 then
			safeMaxConv = mathFloor(maxBudget / convDraw)
		elseif totalEnergyMake <= 0 then
			safeMaxConv = 0
		end
		local finalConv = mathMax(0, mathMin(desiredConv, safeMaxConv))

		if finalConv > 0 then
			convertersSpawned = spawnRearStructureBatch(
				placedRects,
				convDefID,
				finalConv,
				team.teamID,
				team.ecoAnchorX,
				team.ecoAnchorZ,
				rearFx,
				rearFz,
				baseFacing,
				isWaterEco,
				false
			)
			totalConvDraw = convertersSpawned * convDraw
		end
	end

	-- 7. Storage structures (combined vault preferred, else M + E storage pair).
	local storageSpawned = 0
	local vaultEntry, vaultDefID = Config.resolveEconomyEntry(ecoBlueprint.storage, UnitDefNames, team.faction)
	if vaultEntry and vaultDefID then
		local vaultCount = scaleCount(vaultEntry.baseCount, ecoScale, vaultEntry.minCount or 1)
		storageSpawned = storageSpawned + spawnRearStructureBatch(
			placedRects,
			vaultDefID,
			vaultCount,
			team.teamID,
			team.ecoAnchorX,
			team.ecoAnchorZ,
			rearFx,
			rearFz,
			baseFacing,
			isWaterEco,
			false
		)
	else
		local mStoreEntry, mStoreDefID = Config.resolveEconomyEntry(ecoBlueprint.metalStorage, UnitDefNames, team.faction)
		if mStoreEntry and mStoreDefID then
			local mCount = scaleCount(mStoreEntry.baseCount, ecoScale, mStoreEntry.minCount or 1)
			storageSpawned = storageSpawned + spawnRearStructureBatch(
				placedRects,
				mStoreDefID,
				mCount,
				team.teamID,
				team.ecoAnchorX,
				team.ecoAnchorZ,
				rearFx,
				rearFz,
				baseFacing,
				isWaterEco,
				false
			)
		end
		local eStoreEntry, eStoreDefID = Config.resolveEconomyEntry(ecoBlueprint.energyStorage, UnitDefNames, team.faction)
		if eStoreEntry and eStoreDefID then
			local eCount = scaleCount(eStoreEntry.baseCount, ecoScale, eStoreEntry.minCount or 1)
			storageSpawned = storageSpawned + spawnRearStructureBatch(
				placedRects,
				eStoreDefID,
				eCount,
				team.teamID,
				team.ecoAnchorX,
				team.ecoAnchorZ,
				rearFx,
				rearFz,
				baseFacing,
				isWaterEco,
				false
			)
		end
	end

	-- 8. Metal map / spot-finder-fallback mexes (tidy arc near base when discrete spots are absent).
	if useMetalMapPlacement then
		mexesSpawned = spawnMetalMapMexes(team, placedRects, ecoBlueprint, rearFx, rearFz, baseFacing)
	end

	-- 9. Stockpile top-up (clamped to 90% of post-spawn storage capacity).
	local finalMetal = 0
	local finalEnergy = 0
	local stockpile = ecoBlueprint.stockpile
	if stockpile and Spring.GetTeamResources and Spring.SetTeamResource then
		local curM, mStorage = Spring.GetTeamResources(team.teamID, "metal")
		local curE, eStorage = Spring.GetTeamResources(team.teamID, "energy")
		curM = curM or 0
		curE = curE or 0
		mStorage = mStorage or 0
		eStorage = eStorage or 0

		local targetM = mathFloor((stockpile.metal or 0) * ecoScale + 0.5)
		local targetE = mathFloor((stockpile.energy or 0) * ecoScale + 0.5)
		local desiredM = mathMin(targetM, mathFloor(mStorage * P.STOCKPILE_STORAGE_CLAMP_RATIO))
		local desiredE = mathMin(targetE, mathFloor(eStorage * P.STOCKPILE_STORAGE_CLAMP_RATIO))

		if desiredM > curM then
			Spring.SetTeamResource(team.teamID, "m", desiredM)
			finalMetal = desiredM
		else
			finalMetal = mathFloor(curM)
		end
		if desiredE > curE then
			Spring.SetTeamResource(team.teamID, "e", desiredE)
			finalEnergy = desiredE
		else
			finalEnergy = mathFloor(curE)
		end

		-- If storage registration finishes on the next frame in some BAR builds,
		-- queue a one-shot Frame 2 top-up check so resources still reach target.
		if desiredM < targetM or desiredE < targetE then
			if not pendingStockpileTopUps then
				pendingStockpileTopUps = {}
			end
			pendingStockpileTopUps[#pendingStockpileTopUps + 1] = {
				teamID = team.teamID,
				targetM = targetM,
				targetE = targetE,
			}
		end
	end

	-- 10. Structured summary log for headless verification & debugging.
	Spring.Echo(string.format(
		"[zzz_tier_start] team=%d faction=%s tier=%s branch=%s mode=%s ecoScale=%.2f factories=%d constructors=%d mexes=%d power=%d converters=%d nanos=%d storage=%d energyMake=%d convDraw=%d metal=%d energy=%d fallback=%s",
		team.teamID,
		team.faction,
		targetTier,
		tostring(team.branch),
		tostring(team.baseMode),
		ecoScale,
		#spawnedFactories,
		constructorsSpawned,
		mexesSpawned,
		powerSpawned,
		convertersSpawned,
		nanosSpawned,
		storageSpawned,
		mathFloor(totalEnergyMake + 0.5),
		mathFloor(totalConvDraw + 0.5),
		mathFloor(finalMetal + 0.5),
		mathFloor(finalEnergy + 0.5),
		tostring(team.fallbackReason or "none")
	))
end

-- =============================================================================
-- MAIN ONE-SHOT EXECUTION
-- =============================================================================

local function runTierStart()
	local teams = collectActiveTeams()
	local placedRects = {}

	-- Reserve commander footprints across all teams first.
	for i = 1, #teams do
		local c = teams[i].com
		placedRects[#placedRects + 1] = makeFootprintRect(c.x, c.z, 40, 40, "commander", teams[i].teamID)
	end

	-- Resolve branches and water/land anchors before metal spot partitioning.
	for i = 1, #teams do
		resolveTeamModeAndBranch(teams[i], placedRects)
	end

	local useMetalMapPlacement, isMetalMap, totalSpots = partitionMetalSpots(teams)

	Spring.Echo(string.format(
		"[zzz_tier_start] init tier=%s ecoScale=%.2f teams=%d metalMap=%s metalSpots=%d fallbackMetalMap=%s",
		targetTier,
		ecoScale,
		#teams,
		tostring(isMetalMap),
		totalSpots,
		tostring(useMetalMapPlacement and (not isMetalMap))
	))

	-- Pass 1: Place discrete metal extractors for ALL eligible teams first so an
	-- earlier team's factories/eco can never cover a later team's claimed metal spots.
	if not useMetalMapPlacement then
		for i = 1, #teams do
			local team = teams[i]
			if not team.skipReason then
				local ecoKey = targetTier .. "_" .. team.ecoMode
				local ecoBlueprint = Config.ECONOMY[ecoKey] or Config.ECONOMY[targetTier .. "_land"]
				if ecoBlueprint then
					local ok, spawnedOrErr = pcall(spawnDiscreteMexes, team, placedRects, ecoBlueprint)
					if ok then
						team.mexesSpawned = spawnedOrErr or 0
					else
						team.mexesSpawned = 0
						Spring.Echo("[zzz_tier_start] ERROR spawning mexes for team=" .. tostring(team.teamID) .. ": " .. tostring(spawnedOrErr))
					end
				end
			end
		end
	end

	-- Pass 2: Spawn factories, constructors, nanos, reactors, converters, storage, and stockpiles.
	for i = 1, #teams do
		local ok, err = pcall(spawnBaseForTeam, teams[i], placedRects, useMetalMapPlacement)
		if not ok then
			Spring.Echo("[zzz_tier_start] ERROR spawning team=" .. tostring(teams[i].teamID) .. ": " .. tostring(err))
		end
	end
end

local function applyPendingStockpileTopUps()
	local list = pendingStockpileTopUps
	pendingStockpileTopUps = nil
	if not list or not (Spring.GetTeamResources and Spring.SetTeamResource) then
		return
	end
	for i = 1, #list do
		local item = list[i]
		local curM, mStorage = Spring.GetTeamResources(item.teamID, "metal")
		local curE, eStorage = Spring.GetTeamResources(item.teamID, "energy")
		curM = curM or 0
		curE = curE or 0
		mStorage = mStorage or 0
		eStorage = eStorage or 0
		local desiredM = mathMin(item.targetM, mathFloor(mStorage * P.STOCKPILE_STORAGE_CLAMP_RATIO))
		local desiredE = mathMin(item.targetE, mathFloor(eStorage * P.STOCKPILE_STORAGE_CLAMP_RATIO))
		if desiredM > curM then
			Spring.SetTeamResource(item.teamID, "m", desiredM)
		end
		if desiredE > curE then
			Spring.SetTeamResource(item.teamID, "e", desiredE)
		end
	end
end

function gadget:GameFrame(n)
	if not hasSpawned and n >= 1 then
		hasSpawned = true
		runTierStart()
		return
	end
	if pendingStockpileTopUps and n >= 2 then
		applyPendingStockpileTopUps()
	end
end
