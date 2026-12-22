-- Pure, dependency-free Lua 5.1 TD arena layouts (28x20 grid, 160 elmo tiles = 4480x3200 elmos).
-- Cell codes:
--   'T' = TRACK     (sunken creep corridor, 2 tiles = 320 elmos wide)
--   'P' = BUILD_PAD (elevated +24 elmo buildable terrace, >= 2x2 tiles everywhere)
--   'W' = WALL      (elevated +24 elmo perimeter barrier with indestructible zzz_td_wall)
--   'S' = SPAWN     (sunken creep entry portal)
--   'E' = EXIT      (sunken creep leak core)
--
-- Coordinate convention:
--   1-based tile (col = 1..28, row = 1..20) spans 0-based grid units:
--     gx in [col - 1, col], gz in [row - 1, row]
--   World position:
--     wx = originX + gx * TILE_SIZE
--     wz = originZ + gz * TILE_SIZE
--   A 2-tile horizontal corridor at rows r..r+1 has exact centerline gz = r.
--   A 2-tile vertical corridor at cols c..c+1 has exact centerline gx = c.

local COLS = 28
local ROWS = 20
local TILE_SIZE = 160

local CELL_TYPES = {
	T = "TRACK",
	P = "BUILD_PAD",
	W = "WALL",
	S = "SPAWN",
	E = "EXIT",
}

local presets = {
	serpentine = {
		id = "serpentine",
		name = "Serpentine",
		description = "Classic 4-leg switchback winding back and forth across shared central build terraces.",
		gridRows = {
			"WWWWWWWWWWWWWWWWWWWWWWWWWWWW", -- 1
			"WPPPPPPPPPPPPPPPPPPPPPPPPPPW", -- 2
			"WPPPPPPPPPPPPPPPPPPPPPPPPPPW", -- 3
			"WSTTTTTTTTTTTTTTTTTTTTTTTPPW", -- 4
			"WSTTTTTTTTTTTTTTTTTTTTTTTPPW", -- 5
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 6
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 7
			"WPPTTTTTTTTTTTTTTTTTTTTTTPPW", -- 8
			"WPPTTTTTTTTTTTTTTTTTTTTTTPPW", -- 9
			"WPPTTPPPPPPPPPPPPPPPPPPPPPPW", -- 10
			"WPPTTPPPPPPPPPPPPPPPPPPPPPPW", -- 11
			"WPPTTTTTTTTTTTTTTTTTTTTTTPPW", -- 12
			"WPPTTTTTTTTTTTTTTTTTTTTTTPPW", -- 13
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 14
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 15
			"WETTTTTTTTTTTTTTTTTTTTTTTPPW", -- 16
			"WETTTTTTTTTTTTTTTTTTTTTTTPPW", -- 17
			"WPPPPPPPPPPPPPPPPPPPPPPPPPPW", -- 18
			"WPPPPPPPPPPPPPPPPPPPPPPPPPPW", -- 19
			"WWWWWWWWWWWWWWWWWWWWWWWWWWWW", -- 20
		},
		lanes = {
			main = {
				id = "main",
				ownerTeamId = 0,
				spawn = { gx = 1.5, gz = 4.0 },
				exit = { gx = 1.5, gz = 16.0 },
				waypoints = {
					{ gx = 1.5, gz = 4.0 },
					{ gx = 24.0, gz = 4.0 },
					{ gx = 24.0, gz = 8.0 },
					{ gx = 4.0, gz = 8.0 },
					{ gx = 4.0, gz = 12.0 },
					{ gx = 24.0, gz = 12.0 },
					{ gx = 24.0, gz = 16.0 },
					{ gx = 1.5, gz = 16.0 },
				},
			},
		},
	},

	spiral = {
		id = "spiral",
		name = "Spiral",
		description = "Inward vortex converging toward the central exit core with layered perimeter fire.",
		gridRows = {
			"WWWWWWWWWWWWWWWWWWWWWWWWWWWW", -- 1
			"WSTTTTTTTTTTTTTTTTTTTTTTTTTW", -- 2
			"WSTTTTTTTTTTTTTTTTTTTTTTTTTW", -- 3
			"WPPPPPPPPPPPPPPPPPPPPPPPPTTW", -- 4
			"WPPPPPPPPPPPPPPPPPPPPPPPPTTW", -- 5
			"WTTTTTTTTTTTTTTTTTTTTTTPPTTW", -- 6
			"WTTTTTTTTTTTTTTTTTTTTTTPPTTW", -- 7
			"WTTPPPPPPPPPPPPPPPPPPTTPPTTW", -- 8
			"WTTPPPPPPPPPPPPPPPPPPTTPPTTW", -- 9
			"WTTPPTTTTTTTTTEEPPPPPTTPPTTW", -- 10
			"WTTPPTTTTTTTTTEEPPPPPTTPPTTW", -- 11
			"WTTPPTTPPPPPPPPPPPPPPTTPPTTW", -- 12
			"WTTPPTTPPPPPPPPPPPPPPTTPPTTW", -- 13
			"WTTPPTTTTTTTTTTTTTTTTTTPPTTW", -- 14
			"WTTPPTTTTTTTTTTTTTTTTTTPPTTW", -- 15
			"WTTPPPPPPPPPPPPPPPPPPPPPPTTW", -- 16
			"WTTPPPPPPPPPPPPPPPPPPPPPPTTW", -- 17
			"WTTTTTTTTTTTTTTTTTTTTTTTTTTW", -- 18
			"WTTTTTTTTTTTTTTTTTTTTTTTTTTW", -- 19
			"WWWWWWWWWWWWWWWWWWWWWWWWWWWW", -- 20
		},
		lanes = {
			main = {
				id = "main",
				ownerTeamId = 0,
				spawn = { gx = 1.5, gz = 2.0 },
				exit = { gx = 14.0, gz = 10.0 },
				waypoints = {
					{ gx = 1.5, gz = 2.0 },
					{ gx = 26.0, gz = 2.0 },
					{ gx = 26.0, gz = 18.0 },
					{ gx = 2.0, gz = 18.0 },
					{ gx = 2.0, gz = 6.0 },
					{ gx = 22.0, gz = 6.0 },
					{ gx = 22.0, gz = 14.0 },
					{ gx = 6.0, gz = 14.0 },
					{ gx = 6.0, gz = 10.0 },
					{ gx = 14.0, gz = 10.0 },
				},
			},
		},
	},

	dual_merge = {
		id = "dual_merge",
		name = "Dual Merge",
		description = "Two outer spawn lanes merging into one high-traffic central kill-zone spine.",
		gridRows = {
			"WWWWWWWWWWWWWWWWWWWWWWWWWWWW", -- 1
			"WPPPPPPPPPPPPPPPPPPPPPPPPPPW", -- 2
			"WPPPPPPPPPPPPPPPPPPPPPPPPPPW", -- 3
			"WSTTTTTTTTTTTTTTTTTTTTTTTPPW", -- 4
			"WSTTTTTTTTTTTTTTTTTTTTTTTPPW", -- 5
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 6
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 7
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 8
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 9
			"WETTTTTTTTTTTTTTTTTTTTTTTPPW", -- 10
			"WETTTTTTTTTTTTTTTTTTTTTTTPPW", -- 11
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 12
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 13
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 14
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 15
			"WSTTTTTTTTTTTTTTTTTTTTTTTPPW", -- 16
			"WSTTTTTTTTTTTTTTTTTTTTTTTPPW", -- 17
			"WPPPPPPPPPPPPPPPPPPPPPPPPPPW", -- 18
			"WPPPPPPPPPPPPPPPPPPPPPPPPPPW", -- 19
			"WWWWWWWWWWWWWWWWWWWWWWWWWWWW", -- 20
		},
		lanes = {
			north = {
				id = "north",
				ownerTeamId = 0,
				spawn = { gx = 1.5, gz = 4.0 },
				exit = { gx = 1.5, gz = 10.0 },
				waypoints = {
					{ gx = 1.5, gz = 4.0 },
					{ gx = 24.0, gz = 4.0 },
					{ gx = 24.0, gz = 10.0 },
					{ gx = 1.5, gz = 10.0 },
				},
			},
			south = {
				id = "south",
				ownerTeamId = 0,
				spawn = { gx = 1.5, gz = 16.0 },
				exit = { gx = 1.5, gz = 10.0 },
				waypoints = {
					{ gx = 1.5, gz = 16.0 },
					{ gx = 24.0, gz = 16.0 },
					{ gx = 24.0, gz = 10.0 },
					{ gx = 1.5, gz = 10.0 },
				},
			},
		},
	},

	u_bend = {
		id = "u_bend",
		name = "U-Bend Gauntlet",
		description = "Long central build island surrounded by a wide perimeter gauntlet track.",
		gridRows = {
			"WWWWWWWWWWWWWWWWWWWWWWWWWWWW", -- 1
			"WPPPPPPPPPPPPPPPPPPPPPPPPPPW", -- 2
			"WPPPPPPPPPPPPPPPPPPPPPPPPPPW", -- 3
			"WSTTTTTTTTTTTTTTTTTTTTTTTPPW", -- 4
			"WSTTTTTTTTTTTTTTTTTTTTTTTPPW", -- 5
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 6
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 7
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 8
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 9
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 10
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 11
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 12
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 13
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 14
			"WPPPPPPPPPPPPPPPPPPPPPPTTPPW", -- 15
			"WETTTTTTTTTTTTTTTTTTTTTTTPPW", -- 16
			"WETTTTTTTTTTTTTTTTTTTTTTTPPW", -- 17
			"WPPPPPPPPPPPPPPPPPPPPPPPPPPW", -- 18
			"WPPPPPPPPPPPPPPPPPPPPPPPPPPW", -- 19
			"WWWWWWWWWWWWWWWWWWWWWWWWWWWW", -- 20
		},
		lanes = {
			main = {
				id = "main",
				ownerTeamId = 0,
				spawn = { gx = 1.5, gz = 4.0 },
				exit = { gx = 1.5, gz = 16.0 },
				waypoints = {
					{ gx = 1.5, gz = 4.0 },
					{ gx = 24.0, gz = 4.0 },
					{ gx = 24.0, gz = 16.0 },
					{ gx = 1.5, gz = 16.0 },
				},
			},
		},
	},

	whaletail_pier = {
		id = "whaletail_pier",
		name = "Whaletail Pier",
		description = "Wind around two seaside hooks with a narrow central firing terrace.",
		gridRows = {
			"WWWWWWWWWWWWWWWWWWWWWWWWWWWW",
			"WPPPPPPPPPPPPPPPPPPPPPPPPPPW",
			"WPPPPPPPPPPPPPPPPPPPPPPPPPPW",
			"WPPTTTTTTTTTTPPTTTTTTTTTTPPW",
			"WPPTTTTTTTTTTPPTTTTTTTTTTPPW",
			"WPPTTPPPPPPTTPPTTPPPPPPTTPPW",
			"WPPTTPPPPPPTTPPTTPPPPPPTTPPW",
			"WPPTTPPPPPPTTPPTTPPPPPPTTPPW",
			"WPPTTPPPPPPTTPPTTPPPPPPTTPPW",
			"WPPTTTTTTPPTTPPTTPPTTTTTTPPW",
			"WPPTTTTTTPPTTPPTTPPTTTTTTPPW",
			"WPPPPPPTTPPTTPPTTPPTTPPPPPPW",
			"WPPPPPPTTPPTTPPTTPPTTPPPPPPW",
			"WPPPPPPTTPPTTPPTTPPTTPPPPPPW",
			"WPPPPPPTTPPTTPPTTPPTTPPPPPPW",
			"WSTTTTTTTPPTTTTTTPPTTTTTTTEW",
			"WSTTTTTTTPPTTTTTTPPTTTTTTTEW",
			"WPPPPPPPPPPPPPPPPPPPPPPPPPPW",
			"WPPPPPPPPPPPPPPPPPPPPPPPPPPW",
			"WWWWWWWWWWWWWWWWWWWWWWWWWWWW",
		},
		lanes = {
			main = {
				id = "main",
				ownerTeamId = 0,
				spawn = { gx = 1.5, gz = 16.0 },
				exit = { gx = 26.5, gz = 16.0 },
				waypoints = {
					{ gx = 1.5, gz = 16.0 },
					{ gx = 8.0, gz = 16.0 },
					{ gx = 8.0, gz = 10.0 },
					{ gx = 4.0, gz = 10.0 },
					{ gx = 4.0, gz = 4.0 },
					{ gx = 12.0, gz = 4.0 },
					{ gx = 12.0, gz = 16.0 },
					{ gx = 16.0, gz = 16.0 },
					{ gx = 16.0, gz = 4.0 },
					{ gx = 24.0, gz = 4.0 },
					{ gx = 24.0, gz = 10.0 },
					{ gx = 20.0, gz = 10.0 },
					{ gx = 20.0, gz = 16.0 },
					{ gx = 26.5, gz = 16.0 },
				},
			},
		},
	},
}

-- Translate the same switchback into each quadrant. Keeping the orientation
-- identical also preserves the build grid, firing angles and turning radii.
local function versusPreset(duel)
	-- Keep the turns clear and give both long straights perimeter terraces.
	local rim = duel and "WWPPPPPPPPPPWW" or "WWWWPPPPPWWWWW"
	local quadrant = {
		rim,
		"WSTTTTTTTTTTTW",
		"WSTTTTTTTTTTTW",
		"WPPPPPPPPPPTTW",
		"WTTTTTTTTTTTTW",
		"WTTTTTTTTTTTTW",
		"WTTPPPPPPPPPPW",
		"WTTTTTTTTTTTEW",
		"WTTTTTTTTTTTEW",
		rim,
	}
	local rows, lanes = {}, {}
	for row = 1, ROWS do
		local strip = quadrant[(row - 1) % #quadrant + 1]
		rows[row] = strip .. strip
	end
	for id = 1, 4 do
		local x = ((id - 1) % 2) * COLS / 2
		local z = math.floor((id - 1) / 2) * ROWS / 2
		local function point(dx, dz)
			return { gx = x + dx, gz = z + dz }
		end
		local path = {
			point(1.5, 2), point(12, 2), point(12, 5),
			point(2, 5), point(2, 8), point(12.5, 8),
		}
		lanes[id] = { id = id, ownerTeamId = id - 1, spawn = path[1], exit = path[#path], waypoints = path }
	end
	return { id = "versus", name = "Versus", gridRows = rows, lanes = lanes }
end

presets.versus = versusPreset()

local function parseCells(gridRows)
	local cells = {}
	local codes = {}
	local flatChars = {}
	for r = 1, ROWS do
		local rowStr = gridRows[r] or ""
		cells[r] = {}
		codes[r] = {}
		for c = 1, COLS do
			local ch = string.sub(rowStr, c, c)
			if not CELL_TYPES[ch] then
				ch = "W"
			end
			codes[r][c] = ch
			cells[r][c] = CELL_TYPES[ch]
			flatChars[#flatChars + 1] = ch
		end
	end
	return cells, codes, table.concat(flatChars)
end

local function buildLayoutInstance(layoutId, originX, originZ, duel)
	local preset = presets[layoutId] or presets.serpentine
	if duel and layoutId == "versus" then preset = versusPreset(true) end
	local cells, codes, gridString = parseCells(preset.gridRows)
	local lanes = {}

	for laneId, laneDef in pairs(preset.lanes) do
		local waypoints = {}
		for i = 1, #laneDef.waypoints do
			local wp = laneDef.waypoints[i]
			waypoints[i] = {
				gx = wp.gx,
				gz = wp.gz,
				x = originX + wp.gx * TILE_SIZE,
				z = originZ + wp.gz * TILE_SIZE,
			}
		end
		lanes[laneId] = {
			id = laneDef.id or laneId,
			ownerTeamId = laneDef.ownerTeamId or 0,
			spawn = {
				gx = laneDef.spawn.gx,
				gz = laneDef.spawn.gz,
				x = originX + laneDef.spawn.gx * TILE_SIZE,
				z = originZ + laneDef.spawn.gz * TILE_SIZE,
			},
			exit = {
				gx = laneDef.exit.gx,
				gz = laneDef.exit.gz,
				x = originX + laneDef.exit.gx * TILE_SIZE,
				z = originZ + laneDef.exit.gz * TILE_SIZE,
			},
			waypoints = waypoints,
		}
	end

	return {
		id = preset.id,
		name = preset.name,
		cells = cells,
		codes = codes,
		gridString = gridString,
		lanes = lanes,
	}
end

return {
	COLS = COLS,
	ROWS = ROWS,
	TILE_SIZE = TILE_SIZE,
	CELL_TYPES = CELL_TYPES,
	presets = presets,
	serpentine = presets.serpentine,
	spiral = presets.spiral,
	dual_merge = presets.dual_merge,
	u_bend = presets.u_bend,
	whaletail_pier = presets.whaletail_pier,
	parseCells = parseCells,
	buildLayoutInstance = buildLayoutInstance,
}
