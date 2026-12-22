function gadget:GetInfo()
	return {
		name = "Within Reason Standard draft",
		desc = "Wait for all playing clients before starting BAR placement",
		author = "Within Reason",
		layer = -100, -- consume draft joins before BAR Initial Spawn (layer 0)
		handler = true,
		enabled = true,
	}
end

if not gadgetHandler:IsSyncedCode() or Game.startPosType ~= 2 then return false end
local options = Spring.GetModOptions()
local roster = options.zzz_wr_draft_players
if not roster or options.draft_mode == "disabled" then return false end

local players, waiting = {}, {}
for id in tostring(roster):gmatch("%d+") do
	local player = tonumber(id)
	players[#players + 1] = player
	waiting[player] = true
end

-- BAR's UI sends this once after loading. Hold only these messages, so faction
-- choice, readiness, reconnects and the host's Force Start remain independent.
local released = false
function gadget:RecvLuaMsg(msg, player)
	if released or Spring.GetGameFrame() > 0 then return false end
	if msg == "vote_wait_too_long" then return true end
	if msg ~= "i_have_joined_fair" then return false end
	if waiting[player] == nil then return true end
	waiting[player] = false
	for _, id in ipairs(players) do
		if waiting[id] then return true end
	end

	-- Re-dispatch through BAR in roster order. Mark released first so each
	-- message passes through this handler exactly once, including the last.
	released = true
	for _, id in ipairs(players) do
		gadgetHandler:RecvLuaMsg(msg, id)
	end
	return true
end
