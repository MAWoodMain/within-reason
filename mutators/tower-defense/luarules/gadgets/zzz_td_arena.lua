function gadget:GetInfo()
	return {
		name = "TD Arena",
		desc = "Tower Defense arena layout, catalog wiring, Frame-0 terrain sculpting, perimeter walls, and build validation.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = -60,
		enabled = true,
	}
end

local function isTdModeEnabled()
	local modOpts = (Spring.GetModOptions and Spring.GetModOptions()) or {}
	return tostring(modOpts.td_mode or "") == "1"
end

if gadgetHandler:IsSyncedCode() then
	local PUBLIC_PARAM = { public = true }
	local PAD_HEIGHT_OFFSET = 24.0
	local TRACK_RAMP_WIDTH = 16.0
	local OUTER_APRON_WIDTH = 32.0
	local WALL_UNIT_NAME = "zzz_td_wall"

	local active = false
	local arenaReady = false
	local arena = nil

	local function jsonEscape(str)
		local s = tostring(str or "")
		s = string.gsub(s, "\\", "\\\\")
		s = string.gsub(s, '"', '\\"')
		s = string.gsub(s, "\n", "\\n")
		s = string.gsub(s, "\r", "\\r")
		s = string.gsub(s, "\t", "\\t")
		return '"' .. s .. '"'
	end

	local function encodeLanesJson(lanes)
		local laneIds = {}
		for k in pairs(lanes) do
			laneIds[#laneIds + 1] = k
		end
		table.sort(laneIds)

		local parts = { "{" }
		for i = 1, #laneIds do
			local lid = laneIds[i]
			local lane = lanes[lid]
			local wpParts = {}
			for j = 1, #lane.waypoints do
				local wp = lane.waypoints[j]
				wpParts[#wpParts + 1] = string.format(
					'{"gx":%.2f,"gz":%.2f,"x":%.2f,"z":%.2f}',
					wp.gx,
					wp.gz,
					wp.x,
					wp.z
				)
			end
			local laneJson = string.format(
				'%s:{"id":%s,"ownerTeamId":%d,"spawn":{"gx":%.2f,"gz":%.2f,"x":%.2f,"z":%.2f},"exit":{"gx":%.2f,"gz":%.2f,"x":%.2f,"z":%.2f},"waypoints":[%s]}',
				jsonEscape(lid),
				jsonEscape(lane.id or lid),
				tonumber(lane.ownerTeamId) or 0,
				lane.spawn.gx,
				lane.spawn.gz,
				lane.spawn.x,
				lane.spawn.z,
				lane.exit.gx,
				lane.exit.gz,
				lane.exit.x,
				lane.exit.z,
				table.concat(wpParts, ",")
			)
			if i > 1 then
				parts[#parts + 1] = ","
			end
			parts[#parts + 1] = laneJson
		end
		parts[#parts + 1] = "}"
		return table.concat(parts)
	end

	local function getTileCode(col, row)
		if not arena or not arena.codes then
			return nil
		end
		if row < 1 or row > arena.rows or col < 1 or col > arena.cols then
			return nil
		end
		local r = arena.codes[row]
		return r and r[col] or nil
	end

	local function isElevatedCode(ch)
		return ch == "P" or ch == "W"
	end

	local function gridToWorld(gx, gz)
		return arena.originX + gx * arena.tileSize, arena.originZ + gz * arena.tileSize
	end

	local function worldToTile(wx, wz)
		if not arena then
			return nil, nil
		end
		if wx < arena.originX or wx >= arena.originX + arena.width then
			return nil, nil
		end
		if wz < arena.originZ or wz >= arena.originZ + arena.height then
			return nil, nil
		end
		local col = math.floor((wx - arena.originX) / arena.tileSize) + 1
		local row = math.floor((wz - arena.originZ) / arena.tileSize) + 1
		return col, row
	end

	local function laneAt(wx, wz)
		local col, row = worldToTile(wx, wz)
		if not col or arena.layoutId ~= "versus" then return nil end
		return arena.laneByTile[row][col]
	end

	local function validateBuildPos(defName, wx, wz, facing, laneId)
		if not arena then
			return false, wx, wz, "arena_not_ready"
		end

		local td = GG and GG.TD
		local catalog = td and td.catalog
		local tower = catalog and catalog.towersByDef and catalog.towersByDef[defName]
		local ud = UnitDefNames and UnitDefNames[defName]

		if not tower then
			local cp = ud and ud.customParams
			if not (cp and tostring(cp.td_role or "") == "tower") then
				return false, wx, wz, "invalid_tower"
			end
		end

		local fx, fz
		if tower and tower.footprint then
			fx = tonumber(tower.footprint[1]) or 2
			fz = tonumber(tower.footprint[2]) or 2
		elseif ud and ud.xsize and ud.zsize then
			fx = math.max(1, math.floor(ud.xsize / 2))
			fz = math.max(1, math.floor(ud.zsize / 2))
		else
			fx, fz = 2, 2
		end

		local f = math.floor(tonumber(facing) or 0)
		if (f % 2) == 1 then
			fx, fz = fz, fx
		end

		local xNum = tonumber(wx)
		local zNum = tonumber(wz)
		if not xNum or not zNum then
			return false, 0, 0, "invalid_coords"
		end

		local snapX, snapZ
		if Spring.Pos2BuildPos and ud and ud.id then
			local bx, _, bz = Spring.Pos2BuildPos(ud.id, xNum, arena.padH, zNum, f)
			if bx and bz then
				snapX, snapZ = bx, bz
			end
		end
		if not snapX or not snapZ then
			if (fx % 2) == 0 then
				snapX = math.floor(xNum / 16 + 0.5) * 16
			else
				snapX = math.floor(xNum / 16) * 16 + 8
			end
			if (fz % 2) == 0 then
				snapZ = math.floor(zNum / 16 + 0.5) * 16
			else
				snapZ = math.floor(zNum / 16) * 16 + 8
			end
		end

		local halfX = fx * 8
		local halfZ = fz * 8
		local minX = snapX - halfX
		local maxX = snapX + halfX
		local minZ = snapZ - halfZ
		local maxZ = snapZ + halfZ

		if minX < arena.originX or maxX > arena.originX + arena.width or minZ < arena.originZ or maxZ > arena.originZ + arena.height then
			return false, snapX, snapZ, "outside_arena"
		end

		for sx = minX + 8, maxX - 8, 16 do
			local col = math.floor((sx - arena.originX) / arena.tileSize) + 1
			for sz = minZ + 8, maxZ - 8, 16 do
				local row = math.floor((sz - arena.originZ) / arena.tileSize) + 1
				if arena.layoutId == "versus" and (not laneId or laneAt(sx, sz) ~= laneId) then
					return false, snapX, snapZ, "outside_lane"
				end
				if getTileCode(col, row) ~= "P" then
					return false, snapX, snapZ, "not_build_pad"
				end
			end
		end

		if Spring.GetUnitsInRectangle then
			local nearby = Spring.GetUnitsInRectangle(minX - 64, minZ - 64, maxX + 64, maxZ + 64)
			if nearby then
				for i = 1, #nearby do
					local uid = nearby[i]
					local dead = Spring.GetUnitIsDead and Spring.GetUnitIsDead(uid)
					if not dead then
						local uDefID = Spring.GetUnitDefID and Spring.GetUnitDefID(uid)
						local uDef = uDefID and UnitDefs and UnitDefs[uDefID]
						if not (uDef and uDef.canFly) then
							local ux, _, uz = Spring.GetUnitPosition(uid)
							if ux and uz then
								local uHalfX = ((uDef and uDef.xsize) or 4) * 4
								local uHalfZ = ((uDef and uDef.zsize) or 4) * 4
								if math.abs(ux - snapX) < (halfX + uHalfX - 0.5) and math.abs(uz - snapZ) < (halfZ + uHalfZ - 0.5) then
									return false, snapX, snapZ, "blocked_by_unit"
								end
							end
						end
					end
				end
			end
		end

		return true, snapX, snapZ, "ok"
	end

	local function clearArenaFeatures()
		if not (Spring.GetFeaturesInRectangle and Spring.DestroyFeature and arena) then
			return
		end
		local margin = 160
		local feats = Spring.GetFeaturesInRectangle(
			arena.originX - margin,
			arena.originZ - margin,
			arena.originX + arena.width + margin,
			arena.originZ + arena.height + margin
		)
		if feats then
			for i = 1, #feats do
				Spring.DestroyFeature(feats[i])
			end
		end
	end

	local function sculptArenaTerrain()
		if not arena or arena.sculpted then
			return
		end
		arena.sculpted = true

		if not (Spring.SetHeightMapFunc and Spring.SetHeightMap and Spring.GetGroundHeight) then
			return
		end

		local step = (Game and Game.squareSize) or 8
		local mapW = (Game and Game.mapSizeX) or 6144
		local mapH = (Game and Game.mapSizeZ) or 6144
		local ox = arena.originX
		local oz = arena.originZ
		local oxMax = ox + arena.width
		local ozMax = oz + arena.height
		local ts = arena.tileSize
		local cols = arena.cols
		local rows = arena.rows
		local baseH = arena.baseH
		local padH = arena.padH

		local minX = math.max(0, math.floor((ox - OUTER_APRON_WIDTH) / step) * step)
		local maxX = math.min(mapW, math.ceil((oxMax + OUTER_APRON_WIDTH) / step) * step)
		local minZ = math.max(0, math.floor((oz - OUTER_APRON_WIDTH) / step) * step)
		local maxZ = math.min(mapH, math.ceil((ozMax + OUTER_APRON_WIDTH) / step) * step)

		local ok, err = pcall(Spring.SetHeightMapFunc, function()
			for x = minX, maxX, step do
				for z = minZ, maxZ, step do
					if x >= ox and x <= oxMax and z >= oz and z <= ozMax then
						local col = math.min(cols, math.max(1, math.floor((x - ox) / ts) + 1))
						local row = math.min(rows, math.max(1, math.floor((z - oz) / ts) + 1))
						local ch = getTileCode(col, row)

						if isElevatedCode(ch) then
							Spring.SetHeightMap(x, z, padH)
						else
							local localX = x - (ox + (col - 1) * ts)
							local localZ = z - (oz + (row - 1) * ts)
							local minDist = 999.0

							local elevW = isElevatedCode(getTileCode(col - 1, row))
							local elevE = isElevatedCode(getTileCode(col + 1, row))
							local elevN = isElevatedCode(getTileCode(col, row - 1))
							local elevS = isElevatedCode(getTileCode(col, row + 1))

							if elevW and localX < minDist then minDist = localX end
							if elevE and (ts - localX) < minDist then minDist = ts - localX end
							if elevN and localZ < minDist then minDist = localZ end
							if elevS and (ts - localZ) < minDist then minDist = ts - localZ end

							if isElevatedCode(getTileCode(col - 1, row - 1)) then
								local d = math.sqrt(localX * localX + localZ * localZ)
								if d < minDist then minDist = d end
							end
							if isElevatedCode(getTileCode(col + 1, row - 1)) then
								local dx = ts - localX
								local d = math.sqrt(dx * dx + localZ * localZ)
								if d < minDist then minDist = d end
							end
							if isElevatedCode(getTileCode(col - 1, row + 1)) then
								local dz = ts - localZ
								local d = math.sqrt(localX * localX + dz * dz)
								if d < minDist then minDist = d end
							end
							if isElevatedCode(getTileCode(col + 1, row + 1)) then
								local dx = ts - localX
								local dz = ts - localZ
								local d = math.sqrt(dx * dx + dz * dz)
								if d < minDist then minDist = d end
							end

							if minDist < TRACK_RAMP_WIDTH then
								local t = minDist / TRACK_RAMP_WIDTH
								local s = 0.5 * (1.0 + math.cos(math.pi * t))
								Spring.SetHeightMap(x, z, baseH + PAD_HEIGHT_OFFSET * s)
							else
								Spring.SetHeightMap(x, z, baseH)
							end
						end
					else
						local dx = math.max(ox - x, x - oxMax, 0)
						local dz = math.max(oz - z, z - ozMax, 0)
						local dist = math.sqrt(dx * dx + dz * dz)
						-- End the apron at the occupied edge of a short Versus row.
						local edgeCol = math.min(cols, math.max(1, math.floor((x - ox) / ts) + 1))
						local edgeRow = math.min(rows, math.max(1, math.floor((z - oz) / ts) + 1))
						if dist > 0 and dist < OUTER_APRON_WIDTH and getTileCode(edgeCol, edgeRow) ~= "." then
							local t = dist / OUTER_APRON_WIDTH
							local s = 0.5 * (1.0 + math.cos(math.pi * t))
							local curH = Spring.GetGroundHeight(x, z) or baseH
							Spring.SetHeightMap(x, z, curH * (1.0 - s) + padH * s)
						end
					end
				end
			end
		end)

		if not ok then
			Spring.Echo("[TD Arena] sculptArenaTerrain failed: " .. tostring(err))
		end
	end

	local function spawnArenaWalls()
		if not arena or arena.wallsSpawned then
			return
		end
		arena.wallsSpawned = true

		if not (Spring.CreateUnit and UnitDefNames and UnitDefNames[WALL_UNIT_NAME]) then
			Spring.Echo("[TD Arena] Wall UnitDef missing: " .. WALL_UNIT_NAME)
			return
		end

		local gaiaTeamID = (Spring.GetGaiaTeamID and Spring.GetGaiaTeamID()) or -1
		if gaiaTeamID < 0 then
			return
		end

		local wallUnitIDs = arena.wallUnitIDs
		local wallUnits = (GG and GG.TD and GG.TD.wallUnits) or {}
		if GG and GG.TD then
			GG.TD.wallUnits = wallUnits
		end

		for row = 1, arena.rows do
			for col = 1, arena.cols do
				if getTileCode(col, row) == "W" then
					local wx, wz = gridToWorld(col - 0.5, row - 0.5)
					local wy = (Spring.GetGroundHeight and Spring.GetGroundHeight(wx, wz)) or arena.padH
					local uid = Spring.CreateUnit(WALL_UNIT_NAME, wx, wy, wz, 0, gaiaTeamID)
					if uid then
						if Spring.SetUnitBlocking then
							Spring.SetUnitBlocking(uid, true, false, false)
						end
						if Spring.SetUnitNoSelect then
							Spring.SetUnitNoSelect(uid, true)
						end
						if Spring.SetUnitNoMinimap then
							Spring.SetUnitNoMinimap(uid, true)
						end
						if Spring.SetUnitNeutral then
							Spring.SetUnitNeutral(uid, true)
						end
						if Spring.SetUnitAlwaysVisible then
							Spring.SetUnitAlwaysVisible(uid, true)
						end
						wallUnitIDs[#wallUnitIDs + 1] = uid
						wallUnits[uid] = true
					end
				end
			end
		end
	end

	function gadget:Initialize()
		if not isTdModeEnabled() then
			gadgetHandler:RemoveGadget(self)
			return
		end

		active = true
		local modOpts = (Spring.GetModOptions and Spring.GetModOptions()) or {}
		local layoutsMod = VFS.Include("luarules/configs/zzz_td_layouts.lua")
		local catalogMod = VFS.Include("luarules/configs/zzz_td_catalog.lua")
		local catalog = catalogMod.build(modOpts)

		local mapSizeX = (Game and Game.mapSizeX) or 6144
		local mapSizeZ = (Game and Game.mapSizeZ) or 6144
		local versus = modOpts.td_variant == "versus"
		local preset = versus and layoutsMod.versusPreset(modOpts.td_creep_team)
			or layoutsMod.presets[modOpts.td_layout] or layoutsMod.serpentine
		local cols, rows = #preset.gridRows[1], #preset.gridRows
		local tileSize = layoutsMod.TILE_SIZE
		local arenaW = cols * tileSize
		local arenaH = rows * tileSize
		local originX = math.max(0, math.floor(((mapSizeX - arenaW) * 0.5) / 16 + 0.5) * 16)
		local originZ = math.max(0, math.floor(((mapSizeZ - arenaH) * 0.5) / 16 + 0.5) * 16)

		local cx = originX + arenaW * 0.5
		local cz = originZ + arenaH * 0.5
		local rawGroundH = (Spring.GetGroundHeight and Spring.GetGroundHeight(cx, cz)) or 100
		local baseH = math.floor(rawGroundH + 0.5)
		local padH = baseH + PAD_HEIGHT_OFFSET

		local layoutInst = layoutsMod.buildLayoutInstance(preset, originX, originZ)
		local laneByTile = {}
		if versus then
			for row = 1, rows do laneByTile[row] = {} end
			for id, lane in ipairs(layoutInst.lanes) do
				local bounds = lane.bounds
				for row = bounds.top + 1, bounds.bottom do
					for col = bounds.left + 1, bounds.right do
						laneByTile[row][col] = id
					end
				end
				local prefix = "td_lane_" .. id .. "_"
				Spring.SetGameRulesParam(prefix .. "min_x", originX + bounds.left * tileSize, PUBLIC_PARAM)
				Spring.SetGameRulesParam(prefix .. "min_z", originZ + bounds.top * tileSize, PUBLIC_PARAM)
				Spring.SetGameRulesParam(prefix .. "max_x", originX + bounds.right * tileSize, PUBLIC_PARAM)
				Spring.SetGameRulesParam(prefix .. "max_z", originZ + bounds.bottom * tileSize, PUBLIC_PARAM)
			end
		end

		arena = {
			originX = originX,
			originZ = originZ,
			cols = cols,
			rows = rows,
			tileSize = tileSize,
			width = arenaW,
			height = arenaH,
			baseH = baseH,
			padH = padH,
			layoutId = layoutInst.id,
			cells = layoutInst.cells,
			codes = layoutInst.codes,
			gridString = layoutInst.gridString,
			lanes = layoutInst.lanes,
			laneByTile = laneByTile,
			wallUnitIDs = {},
			sculpted = false,
			wallsSpawned = false,
		}

		GG = GG or {}
		GG.TD = GG.TD or {}
		GG.TD.layouts = layoutsMod
		GG.TD.catalog = catalog
		GG.TD.arena = arena
		GG.TD.wallUnits = GG.TD.wallUnits or {}
		GG.TD.GridToWorld = gridToWorld
		GG.TD.WorldToTile = worldToTile
		GG.TD.GetTileCode = getTileCode
		GG.TD.LaneAt = laneAt
		GG.TD.ValidateBuildPos = validateBuildPos

		if Spring.SetGameRulesParam then
			Spring.SetGameRulesParam("td_arena_origin_x", originX, PUBLIC_PARAM)
			Spring.SetGameRulesParam("td_arena_origin_z", originZ, PUBLIC_PARAM)
			Spring.SetGameRulesParam("td_arena_cols", cols, PUBLIC_PARAM)
			Spring.SetGameRulesParam("td_arena_rows", rows, PUBLIC_PARAM)
			Spring.SetGameRulesParam("td_arena_tile_size", tileSize, PUBLIC_PARAM)
			Spring.SetGameRulesParam("td_arena_layout", layoutInst.id, PUBLIC_PARAM)
			Spring.SetGameRulesParam("td_arena_base_h", baseH, PUBLIC_PARAM)
			Spring.SetGameRulesParam("td_arena_pad_h", padH, PUBLIC_PARAM)
			Spring.SetGameRulesParam("td_arena_grid", layoutInst.gridString, PUBLIC_PARAM)
			Spring.SetGameRulesParam("td_arena_grid_rle", layoutInst.gridString, PUBLIC_PARAM)
			Spring.SetGameRulesParam("td_arena_lanes_json", encodeLanesJson(layoutInst.lanes), PUBLIC_PARAM)
		end
	end

	function gadget:GameFrame(frame)
		if not active or not arena or arenaReady then
			return
		end
		if frame >= 1 then
			arenaReady = true
			clearArenaFeatures()
			sculptArenaTerrain()
			spawnArenaWalls()
		end
	end

	function gadget:Shutdown()
		if active and GG and GG.TD and GG.TD.arena == arena then
			GG.TD = nil
		end
	end
else
	function gadget:Initialize()
		if not isTdModeEnabled() then
			gadgetHandler:RemoveGadget(self)
			return
		end
	end
end
