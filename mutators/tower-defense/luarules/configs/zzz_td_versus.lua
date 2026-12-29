-- Synced, per-match state. A lane is never reassigned, even if its player disconnects.
local PUBLIC = { public = true }
local function publish(key, value)
	Spring.SetGameRulesParam(key, value, PUBLIC)
end

local function set(lane, key, value)
	publish("td_lane_" .. lane.id .. "_" .. key, value)
end

local function changeMetal(lane, delta)
	lane.metal = lane.metal + delta
	set(lane, "metal", lane.metal)
end

local function setLives(lane, value)
	lane.lives = math.max(0, value)
	set(lane, "lives", lane.lives)
end

local function participants(td, opts)
	local layouts = td.layouts or VFS.Include("luarules/configs/zzz_td_layouts.lua")
	local lanes, byTeam = {}, {}
	local mapping = tostring(opts.td_team_lanes or "")
	for pair in (mapping .. ","):gmatch("([^,]*),") do
		local team, id = pair:match("^(%d+):(%d+)$")
		team, id = tonumber(team), tonumber(id)
		if not team or team ~= #lanes or id ~= team + 1 or id > layouts.VERSUS_MAX_PLAYERS then
			return nil, "Invalid team-to-lane mapping"
		end
		local _, _, _, _, _, ally = Spring.GetTeamInfo(team, false)
		if ally ~= td.playerAllyTeam then return nil, "Invalid defender team " .. team end
		local lane = {
			id = id, team = team, metal = td.startMetal, placement = 0, wavesSurvived = 0,
			empReadyFrame = 0, junoReadyFrame = 0, kills = 0, leaks = 0, activeCreeps = 0, units = {},
			sabotageSpent = 0, sabotageSends = 0, sabotageLeaks = 0, incoming = {},
		}
		for _, pid in ipairs(Spring.GetPlayerList(team) or {}) do
			local name, _, spec, playerTeam = Spring.GetPlayerInfo(pid, false)
			if name and not spec and playerTeam == team then
				if lane.playerId then return nil, "Multiple players on team " .. team end
				lane.playerId, lane.playerName = pid, name
			end
		end
		if not lane.playerId then return nil, "Missing player on team " .. team end
		lanes[id], byTeam[team] = lane, lane
	end
	if #lanes < 2 or td.creepTeam ~= #lanes or td.creepAllyTeam == td.playerAllyTeam then
		return nil, "Expected two to sixteen defenders and a separate creep team"
	end
	return lanes, byTeam
end

-- Only offer built-in ground groups whose domain has a usable tower counter.
local offers = {
	{ id = "raid", defName = "zzz_td_crp_pawn", domain = "standard", count = 3, cost = 60 },
	{ id = "rush", defName = "zzz_td_crp_blitz", domain = "fast", count = 2, cost = 90 },
	{ id = "heavy", defName = "zzz_td_crp_mace", domain = "standard", count = 2, cost = 120 },
}

local function initOffers(td)
	local groups, json = {}, {}
	local catalog = td.catalog
	local counters = {}
	for _, tower in ipairs(catalog.towerList) do
		if UnitDefNames[tower.id] then
			for _, domain in ipairs(tower.counters) do counters[domain] = true end
		end
	end
	for _, group in ipairs(offers) do
		local def = catalog.creepsByDef[group.defName]
		if td.sabotage and def and UnitDefNames[group.defName] and counters[group.domain]
			and catalog.enabledDomains[group.domain] then
			groups[group.id] = group
			json[#json + 1] = string.format(
				'{"id":"%s","defName":"%s","name":%s,"count":%d,"cost":%d}',
				group.id, group.defName, td.JsonEscape(def.name), group.count, group.cost)
		end
	end
	publish("td_sabotage_json", '{"groups":[' .. table.concat(json, ",") .. ']}')
	return groups
end

local function publishOrders(lane)
	set(lane, "incoming", #lane.incoming)
	for i = 1, 2 do
		local order = lane.incoming[i]
		set(lane, "incoming_" .. i, order and order.group.id or "")
	end
end

local function cancelOrders(lane)
	for _, order in ipairs(lane.incoming) do
		local sender = order.sender
		changeMetal(sender, order.group.cost)
		sender.sabotageSpent = sender.sabotageSpent - order.group.cost
		sender.sabotageSends = sender.sabotageSends - 1
		sender.sent = false
		set(sender, "sent", 0)
	end
	lane.incoming = {}
	publishOrders(lane)
end

local function scheduleOrders(td, queue, plan, frame)
	for _, target in ipairs(td.lanes) do
		for n, order in ipairs(target.incoming) do
			local group = order.group
			local def = td.catalog.creepsByDef[group.defName]
			for i = 1, group.count do
				queue[#queue + 1] = {
					frame = frame + 2 + n * 3 + (i - 1) * 12, laneId = target.id,
					senderId = order.sender.id, creepDef = def, defName = def.id,
					hp = def.baseHp * plan.hpMult, hpMult = plan.hpMult, speedMult = plan.speedMult,
					bounty = 0, bountyMult = 0, jitterX = n == 1 and 24 or -24,
				}
			end
		end
		target.incoming = {}
		publishOrders(target)
		target.sent = false
		set(target, "sent", 0)
	end
end

local function standings(td)
	local results = {}
	for i, lane in ipairs(td.lanes) do
		results[i] = {
			lane = i, team = lane.team, playerId = lane.playerId, playerName = lane.playerName,
			placement = lane.placement, eliminatedFrame = lane.eliminatedFrame,
			wavesSurvived = lane.wavesSurvived, lives = lane.lives, metal = lane.metal,
			kills = lane.kills, leaks = lane.leaks, sabotageSpent = lane.sabotageSpent,
			sabotageSends = lane.sabotageSends, sabotageLeaks = lane.sabotageLeaks,
		}
	end
	return GG.WR_JsonArray and GG.WR_JsonArray(results) or results
end

return function(td, opts)
	td.versus = true
	td.sabotage = tostring(opts.td_sabotage) == "1"
	publish("td_variant", "versus")
	publish("td_sabotage", td.sabotage and 1 or 0)
	local lanes, byTeam = participants(td, opts)
	if not lanes then
		td.gameOver = true
		td.launchError = byTeam
		Spring.Echo("[TD Versus] " .. byTeam)
		td.EmitEvent("error", byTeam)
		return
	end
	td.lanes, td.laneByTeam = lanes, byTeam
	publish("td_lane_count", #lanes)
	local groups = initOffers(td)
	local lives = math.max(1, math.floor(tonumber(opts.td_lives) or td.catalog.difficulty.lives or 20))
	for _, lane in ipairs(lanes) do
		set(lane, "team", lane.team)
		set(lane, "name", lane.playerName)
		set(lane, "eliminated_frame", -1)
		for _, key in ipairs({"kills","leaks","placement","waves_survived","emp_ready_frame","juno_ready_frame","sent"}) do
			set(lane, key, 0)
		end
		setLives(lane, lives)
		set(lane, "metal", lane.metal)
		publishOrders(lane)
	end

	td.SetLaneParam = set
	td.ChangeMetal = changeMetal
	td.SetLives = setLives
	td.CancelOrders = cancelOrders
	td.ScheduleOrders = scheduleOrders
	td.Standings = standings
	td.PlayerLane = function(playerID)
		if td.gameOver or not playerID then return end
		local _, active, spec, team = Spring.GetPlayerInfo(playerID, false)
		local lane = byTeam[team]
		if active and not spec and lane and lane.playerId == playerID and lane.lives > 0 then
			return lane.id
		end
	end
	td.SendSabotage = function(senderId, targetId, groupId)
		local sender, target, group = lanes[senderId], lanes[targetId], groups[groupId]
		if not td.sabotage or td.gameOver or td.GetState() ~= "PREP" or not group
			or not sender or not target or sender == target or sender.sent or #target.incoming >= 2
			or sender.lives <= 0 or target.lives <= 0 or sender.metal < group.cost then
			return false
		end
		changeMetal(sender, -group.cost)
		sender.sent = true
		sender.sabotageSpent = sender.sabotageSpent + group.cost
		sender.sabotageSends = sender.sabotageSends + 1
		target.incoming[#target.incoming + 1] = { sender = sender, group = group }
		set(sender, "sent", 1)
		publishOrders(target)
		td.EmitEvent("raid", sender.playerName .. " sent " .. group.count .. " "
			.. td.catalog.creepsByDef[group.defName].name .. " to " .. target.playerName)
		return true
	end
end
