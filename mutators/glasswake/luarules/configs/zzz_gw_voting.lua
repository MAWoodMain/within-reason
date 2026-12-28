-- The director opens a ballot before each incoming wave after the first.
-- Clients submit a choice only. The engine identifies the voter, and the
-- synced director determines the deadline and grants a single team reward.
local Voting = {}
local PUBLIC = { public = true }
local SUPPLIES, REPAIR = 1, 2
local defenders, ballots = {}, {}
local deadline = 0

local function publish(key, value)
	Spring.SetGameRulesParam("gw_vote_" .. key, value, PUBLIC)
end

local function isAlive(teamID)
	local id, _, dead = Spring.GetTeamInfo(teamID, false)
	return id == teamID and not dead
end

local function eligible(playerID)
	local _, active, spectator, teamID = Spring.GetPlayerInfo(playerID, false)
	if not active or spectator then return false end
	for _, defender in ipairs(defenders) do
		if teamID == defender then return isAlive(teamID) end
	end
	return false
end

local function tally()
	local supplies, repair = 0, 0
	for playerID, choice in pairs(ballots) do
		-- A defender may have resigned since casting their vote.
		if not eligible(playerID) then
			ballots[playerID] = nil
			publish("player_" .. playerID, 0)
		elseif choice == REPAIR then
			repair = repair + 1
		else
			supplies = supplies + 1
		end
	end
	publish("supplies", supplies)
	publish("repair", repair)
	return repair > supplies and REPAIR or SUPPLIES
end

function Voting.open(endFrame)
	for playerID in pairs(ballots) do publish("player_" .. playerID, 0) end
	ballots = {}
	deadline = endFrame
	publish("end", deadline)
	publish("result", 0)
	tally()
end

function Voting.cancel()
	Voting.open(0)
end

function Voting.init(defenderTeamIDs)
	defenders = defenderTeamIDs
	Voting.cancel()
end

function Voting.receive(msg, playerID)
	if deadline == 0 or Spring.GetGameFrame() >= deadline then return false end
	-- Identify the ballot by its deadline so delayed messages cannot spill
	-- into a later wave. Only these exact messages are accepted.
	local prefix = "gw_vote:" .. deadline .. ":"
	local choice
	if msg == prefix .. SUPPLIES then
		choice = SUPPLIES
	elseif msg == prefix .. REPAIR then
		choice = REPAIR
	else
		return false
	end
	if not eligible(playerID) then return false end
	if ballots[playerID] ~= choice then
		ballots[playerID] = choice
		publish("player_" .. playerID, choice)
		tally()
	end
	return true
end

local function repairTeam(teamID)
	for _, unitID in ipairs(Spring.GetTeamUnits(teamID)) do
		local hp, maxHP, _, _, built = Spring.GetUnitHealth(unitID)
		if hp and hp > 0 and hp < maxHP and built >= 1 then
			Spring.SetUnitHealth(unitID, math.min(maxHP, hp + 0.35 * maxHP))
		end
	end
end

function Voting.close()
	if deadline == 0 then return end
	deadline = 0
	local result = tally()
	publish("end", 0)
	publish("result", result)
	for _, teamID in ipairs(defenders) do
		if isAlive(teamID) then
			if result == REPAIR then
				repairTeam(teamID)
			else
				Spring.AddTeamResource(teamID, "metal", 300)
				Spring.AddTeamResource(teamID, "energy", 3000)
			end
		end
	end
end

return Voting
