-- Declarative Summoner's Rift layout for BAR MOBA Mode on `Rifted_V2` (16x16, 8192x8192 elmos).
-- All positions are normalized (0..1):
--   x: 0.0 (West)  -> 1.0 (East)
--   z: 0.0 (North) -> 1.0 (South)
-- Blue Side (allyTeamIndex = 0) occupies the SW corner; Red Side (allyTeamIndex = 1)
-- is its exact point-symmetric reflection (1 - x, 1 - z) in the NE corner.

local function mirror(pt)
	return { x = 1.0 - pt.x, z = 1.0 - pt.z }
end

local function mirrorTurretList(list)
	local out = {}
	for i = 1, #list do
		local t = list[i]
		out[i] = { x = 1.0 - t.x, z = 1.0 - t.z, id = t.id }
	end
	return out
end

local function mirrorWaypoints(wps)
	local out = {}
	for i = 1, #wps do
		out[i] = mirror(wps[i])
	end
	return out
end

local blueSide = {
	name = "Blue",
	fountain = { x = 0.060, z = 0.940 },
	nexus = { x = 0.135, z = 0.865 },
	nexusTurrets = {
		{ x = 0.145, z = 0.818, id = "nexus_top" },
		{ x = 0.182, z = 0.855, id = "nexus_bot" },
	},
	lanes = {
		top = {
			inhibitor = { x = 0.072, z = 0.785 },
			spawnPad = { x = 0.068, z = 0.760 },
			turrets = {
				t3 = { x = 0.064, z = 0.735 },
				t2 = { x = 0.064, z = 0.560 },
				t1 = { x = 0.072, z = 0.365 },
			},
			waypoints = {
				{ x = 0.068, z = 0.760 },
				{ x = 0.064, z = 0.735 },
				{ x = 0.062, z = 0.650 },
				{ x = 0.064, z = 0.560 },
				{ x = 0.066, z = 0.460 },
				{ x = 0.072, z = 0.365 },
				{ x = 0.082, z = 0.275 },
				{ x = 0.105, z = 0.195 },
				{ x = 0.148, z = 0.125 },
				{ x = 0.215, z = 0.082 },
				{ x = 0.300, z = 0.072 },
				{ x = 0.365, z = 0.072 },
				{ x = 0.465, z = 0.068 },
				{ x = 0.560, z = 0.062 },
				{ x = 0.655, z = 0.062 },
				{ x = 0.735, z = 0.064 },
				{ x = 0.785, z = 0.072 },
				{ x = 0.828, z = 0.105 },
				{ x = 0.865, z = 0.135 },
			},
		},
		mid = {
			inhibitor = { x = 0.188, z = 0.812 },
			spawnPad = { x = 0.205, z = 0.795 },
			turrets = {
				t3 = { x = 0.222, z = 0.778 },
				t2 = { x = 0.315, z = 0.685 },
				t1 = { x = 0.402, z = 0.598 },
			},
			waypoints = {
				{ x = 0.205, z = 0.795 },
				{ x = 0.222, z = 0.778 },
				{ x = 0.272, z = 0.728 },
				{ x = 0.315, z = 0.685 },
				{ x = 0.360, z = 0.640 },
				{ x = 0.402, z = 0.598 },
				{ x = 0.452, z = 0.548 },
				{ x = 0.500, z = 0.500 },
				{ x = 0.548, z = 0.452 },
				{ x = 0.598, z = 0.402 },
				{ x = 0.640, z = 0.360 },
				{ x = 0.685, z = 0.315 },
				{ x = 0.728, z = 0.272 },
				{ x = 0.772, z = 0.228 },
				{ x = 0.804, z = 0.196 },
				{ x = 0.865, z = 0.135 },
			},
		},
		bot = {
			inhibitor = { x = 0.215, z = 0.928 },
			spawnPad = { x = 0.240, z = 0.931 },
			turrets = {
				t3 = { x = 0.265, z = 0.934 },
				t2 = { x = 0.440, z = 0.934 },
				t1 = { x = 0.635, z = 0.928 },
			},
			waypoints = {
				{ x = 0.240, z = 0.931 },
				{ x = 0.265, z = 0.934 },
				{ x = 0.350, z = 0.936 },
				{ x = 0.440, z = 0.934 },
				{ x = 0.538, z = 0.932 },
				{ x = 0.635, z = 0.928 },
				{ x = 0.725, z = 0.918 },
				{ x = 0.805, z = 0.895 },
				{ x = 0.875, z = 0.852 },
				{ x = 0.918, z = 0.785 },
				{ x = 0.928, z = 0.700 },
				{ x = 0.928, z = 0.635 },
				{ x = 0.932, z = 0.535 },
				{ x = 0.938, z = 0.440 },
				{ x = 0.938, z = 0.345 },
				{ x = 0.936, z = 0.265 },
				{ x = 0.928, z = 0.215 },
				{ x = 0.895, z = 0.172 },
				{ x = 0.865, z = 0.135 },
			},
		},
	},
}

local function mirrorLane(lane)
	return {
		inhibitor = mirror(lane.inhibitor),
		spawnPad = mirror(lane.spawnPad),
		turrets = {
			t3 = mirror(lane.turrets.t3),
			t2 = mirror(lane.turrets.t2),
			t1 = mirror(lane.turrets.t1),
		},
		waypoints = mirrorWaypoints(lane.waypoints),
	}
end

local redSide = {
	name = "Red",
	fountain = mirror(blueSide.fountain),
	nexus = mirror(blueSide.nexus),
	nexusTurrets = mirrorTurretList(blueSide.nexusTurrets),
	lanes = {
		top = mirrorLane(blueSide.lanes.bot),
		mid = mirrorLane(blueSide.lanes.mid),
		bot = mirrorLane(blueSide.lanes.top),
	},
}

local blueJungle = {
	{
		id = "blue_blue",
		side = 0,
		label = "Blue Sentinel",
		x = 0.252,
		z = 0.555,
		leashRadius = 440,
		respawnSeconds = 300,
		units = {
			{ def = "zzz_moba_blue_buff", dx = 0, dz = 0 },
		},
	},
	{
		id = "blue_gromp",
		side = 0,
		label = "Gromp",
		x = 0.162,
		z = 0.402,
		leashRadius = 420,
		respawnSeconds = 135,
		units = {
			{ def = "zzz_moba_gromp", dx = 0, dz = 0 },
		},
	},
	{
		id = "blue_wolves",
		side = 0,
		label = "Murk Wolves",
		x = 0.240,
		z = 0.432,
		leashRadius = 440,
		respawnSeconds = 135,
		units = {
			{ def = "zzz_moba_wolf_big", dx = 0, dz = 0 },
			{ def = "zzz_moba_wolf_small", dx = -42, dz = 28 },
			{ def = "zzz_moba_wolf_small", dx = 42, dz = 28 },
		},
	},
	{
		id = "blue_raptors",
		side = 0,
		label = "Crimson Raptors",
		x = 0.466,
		z = 0.642,
		leashRadius = 460,
		respawnSeconds = 135,
		units = {
			{ def = "zzz_moba_raptor_big", dx = 0, dz = 0 },
			{ def = "zzz_moba_raptor_small", dx = -44, dz = -20 },
			{ def = "zzz_moba_raptor_small", dx = 44, dz = -20 },
			{ def = "zzz_moba_raptor_small", dx = -34, dz = 34 },
			{ def = "zzz_moba_raptor_small", dx = 34, dz = 34 },
		},
	},
	{
		id = "blue_red",
		side = 0,
		label = "Red Brambleback",
		x = 0.512,
		z = 0.742,
		leashRadius = 460,
		respawnSeconds = 300,
		units = {
			{ def = "zzz_moba_red_buff", dx = 0, dz = 0 },
		},
	},
	{
		id = "blue_krugs",
		side = 0,
		label = "Krugs",
		x = 0.558,
		z = 0.828,
		leashRadius = 460,
		respawnSeconds = 135,
		units = {
			{ def = "zzz_moba_krug_big", dx = -16, dz = 0 },
			{ def = "zzz_moba_krug_med", dx = 42, dz = 16 },
		},
	},
}

local jungleCamps = {}
for i = 1, #blueJungle do
	local c = blueJungle[i]
	jungleCamps[#jungleCamps + 1] = c
end
for i = 1, #blueJungle do
	local c = blueJungle[i]
	local redUnits = {}
	for j = 1, #c.units do
		local u = c.units[j]
		redUnits[j] = { def = u.def, dx = -u.dx, dz = -u.dz }
	end
	jungleCamps[#jungleCamps + 1] = {
		id = string.gsub(c.id, "^blue_", "red_"),
		side = 1,
		label = c.label,
		x = 1.0 - c.x,
		z = 1.0 - c.z,
		leashRadius = c.leashRadius,
		respawnSeconds = c.respawnSeconds,
		units = redUnits,
	}
end

return {
	mapName = "Rifted_V2",
	fountainRadius = 460,
	turretRange = 540,
	inhibRespawnSeconds = 300,
	waveIntervalSeconds = 30,
	firstWaveSeconds = 45,
	firstJungleSeconds = 75,
	sides = {
		[0] = blueSide,
		[1] = redSide,
	},
	jungleCamps = jungleCamps,
	riverObjectives = {
		scuttle_top = {
			id = "scuttle_top",
			label = "Top Scuttle Crab",
			def = "zzz_moba_scuttle",
			firstSpawn = 195,
			respawnSeconds = 150,
			patrol = {
				{ x = 0.225, z = 0.215 },
				{ x = 0.282, z = 0.325 },
				{ x = 0.352, z = 0.368 },
				{ x = 0.438, z = 0.438 },
			},
		},
		scuttle_bot = {
			id = "scuttle_bot",
			label = "Bot Scuttle Crab",
			def = "zzz_moba_scuttle",
			firstSpawn = 195,
			respawnSeconds = 150,
			patrol = {
				{ x = 0.562, z = 0.562 },
				{ x = 0.648, z = 0.632 },
				{ x = 0.718, z = 0.675 },
				{ x = 0.775, z = 0.785 },
			},
		},
		drake = {
			id = "drake",
			label = "Elemental Drake",
			def = "zzz_moba_drake",
			x = 0.658,
			z = 0.718,
			leashRadius = 500,
			firstSpawn = 180,
			respawnSeconds = 300,
		},
		herald = {
			id = "herald",
			label = "Rift Herald",
			def = "zzz_moba_herald",
			x = 0.342,
			z = 0.282,
			leashRadius = 500,
			firstSpawn = 360,
			despawnAt = 1180,
		},
		baron = {
			id = "baron",
			label = "Baron Nashor",
			def = "zzz_moba_baron",
			x = 0.342,
			z = 0.282,
			leashRadius = 500,
			firstSpawn = 1200,
			respawnSeconds = 360,
		},
	},
}
