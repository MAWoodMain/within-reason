function gadget:GetInfo()
	return {
		name = "Within Reason Siege Salvage",
		desc = "Pool Scavenger salvage and vote on relief for every surviving defender",
		author = "Within Reason",
		layer = 0,
		enabled = true,
	}
end

if not gadgetHandler:IsSyncedCode() then return false end
local options = Spring.GetModOptions()
if tostring(options.scav_siege) ~= "1" or tostring(options.siege_salvage) ~= "1" then return false end

local SECOND = Game.gameSpeed
local SUPPLY, REPAIR = 1, 2
local public = { public = true }
local function publish(key, value)
	Spring.SetGameRulesParam("siege_" .. key, value, public)
end

local defenders, scavengers = {}, {}
local points, goal = 0, 30
local voteID, voteEnd, readyFrame = 0, 0, 0
local ballots, counts = {}, { 0, 0 }
local finished = false

function gadget:Initialize()
	for _, team in ipairs(Spring.GetTeamList(0) or {}) do
		defenders[team] = true
	end
	for _, team in ipairs(Spring.GetTeamList(1) or {}) do
		if Spring.GetTeamLuaAI(team) == "ScavengersAI" then
			scavengers[team] = true
		end
	end
	publish("salvage_points", points)
	publish("salvage_goal", goal)
	publish("vote_id", voteID)
	publish("vote_end", voteEnd)
	publish("vote_ready", readyFrame)
	publish("vote_supply", 0)
	publish("vote_repair", 0)
	publish("vote_result", 0)
	publish("vote_resolved", 0)
end

local function livingDefender(team)
	if not defenders[team] then return false end
	local id, _, dead = Spring.GetTeamInfo(team, false)
	return id ~= nil and not dead
end

function gadget:UnitDestroyed(unitID, unitDefID, team, attackerID, attackerDefID, attackerTeam)
	-- Stock Scavenger kills include scripted despawns. Only credit kills by
	-- defenders, and bank at most one vote during a fight or cooldown.
	if finished or points >= goal or not scavengers[team] or not livingDefender(attackerTeam) then return end
	local cost = UnitDefs[unitDefID].metalCost
	local gain = math.min(10, math.max(1, math.ceil(cost / 100)))
	points = math.min(goal, points + gain)
	publish("salvage_points", points)
end

local function canVote(player)
	if type(player) ~= "number" or player < 0 then return false end
	local _, active, spectator, team, ally = Spring.GetPlayerInfo(player, false)
	return active and not spectator and ally == 0 and livingDefender(team)
end

local function setBallot(player, choice)
	local previous = ballots[player]
	if previous then counts[previous] = counts[previous] - 1 end
	if choice then counts[choice] = counts[choice] + 1 end
	ballots[player] = choice
	publish("vote_player_" .. player, choice or 0)
	publish("vote_supply", counts[SUPPLY])
	publish("vote_repair", counts[REPAIR])
end

function gadget:RecvLuaMsg(msg, player)
	if voteEnd == 0 or Spring.GetGameFrame() >= voteEnd then return false end
	-- Match the entire current ballot. Never accept a voter ID, team, reward
	-- amount or a delayed vote from an earlier round from the sender.
	local prefix = "siege_vote:" .. voteID .. ":"
	local choice = msg == prefix .. "1" and SUPPLY or msg == prefix .. "2" and REPAIR
	if not choice then return false end
	if ballots[player] ~= choice and canVote(player) then setBallot(player, choice) end
	return true
end

local function supply(team, resource, amount)
	local current, storage = Spring.GetTeamResources(team, resource)
	if current and storage > current then
		Spring.AddTeamResource(team, resource, math.min(amount, storage - current))
	end
end

local function repair(team)
	for _, unit in ipairs(Spring.GetTeamUnits(team)) do
		local hp, maxHP, _, _, build = Spring.GetUnitHealth(unit)
		if hp and hp > 0 and hp < maxHP and build == 1 then
			Spring.SetUnitHealth(unit, math.min(hp + maxHP * 0.25, maxHP))
		end
	end
end

local function closeVote()
	voteEnd = 0
	publish("vote_end", voteEnd)
	for player in pairs(ballots) do setBallot(player, nil) end
end

local function resolve(frame)
	-- Supply wins ties and also works when there are no human voters.
	local winner = counts[REPAIR] > counts[SUPPLY] and REPAIR or SUPPLY
	closeVote()
	local reward = winner == REPAIR and "repairs" or "supplies"
	publish(reward, (Spring.GetGameRulesParam("siege_" .. reward) or 0) + 1)
	for _, team in ipairs(Spring.GetTeamList(0)) do
		if livingDefender(team) then
			if winner == REPAIR then
				repair(team)
			else
				supply(team, "metal", 300)
				supply(team, "energy", 3000)
			end
		end
	end
	readyFrame = frame + 60 * SECOND
	publish("vote_ready", readyFrame)
	publish("vote_result", winner)
	publish("vote_resolved", frame)
end

function gadget:GameFrame(frame)
	if finished or frame % SECOND ~= 0 then return end
	if voteEnd > 0 then
		-- Recheck eligibility before counting players who left or were eliminated.
		for player in pairs(ballots) do
			if not canVote(player) then setBallot(player, nil) end
		end
		if frame >= voteEnd then resolve(frame) end
	elseif points >= goal and frame >= readyFrame then
		points, goal = 0, math.min(120, goal + 10)
		voteID, voteEnd = voteID + 1, frame + 20 * SECOND
		publish("salvage_points", points)
		publish("salvage_goal", goal)
		publish("vote_id", voteID)
		publish("vote_end", voteEnd)
	end
end

function gadget:GameOver()
	finished = true
	closeVote()
end
