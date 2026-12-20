function gadget:GetInfo()
	return {
		name = "TD Silence BAR Stock Audio",
		desc = "Session-only unsynced gadget that removes stock BAR RTS sound, voice notification, music, and battle-volume gadgets while Tower Defense mode is active.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = 999,
		handler = true,
		enabled = true,
	}
end

if gadgetHandler:IsSyncedCode() then
	return false
end

local spGetModOptions = Spring.GetModOptions
local spStopSoundStream = Spring.StopSoundStream
local spEcho = Spring.Echo

local BLOCKED_GADGET_NAMES = {
	["GUI Sound Effects player"] = true,
	["Notifications"] = true,
	["Notifications Broadcaster"] = true,
	["Battle Volume Controller"] = true,
	["Music API for Gadgets"] = true,
}

local tdActive = false
local sweptAtFrame1 = false

local function isTdMode()
	local opts = (spGetModOptions and spGetModOptions()) or {}
	return tostring(opts.td_mode or "") == "1"
end

local function removeStockAudioGadgets()
	if not gadgetHandler or type(gadgetHandler.gadgets) ~= "table" then
		return 0
	end
	local toRemove = {}
	for i = 1, #gadgetHandler.gadgets do
		local g = gadgetHandler.gadgets[i]
		if g and g ~= gadget then
			local info = g.ghInfo or (type(g.GetInfo) == "function" and g:GetInfo()) or nil
			local name = info and info.name
			if name and BLOCKED_GADGET_NAMES[name] then
				toRemove[#toRemove + 1] = g
			end
		end
	end
	for i = 1, #toRemove do
		pcall(gadgetHandler.RemoveGadget, gadgetHandler, toRemove[i])
	end
	if spStopSoundStream then
		pcall(spStopSoundStream)
	end
	return #toRemove
end

function gadget:Initialize()
	if not isTdMode() then
		gadgetHandler:RemoveGadget(self)
		return
	end
	tdActive = true
	local removed = removeStockAudioGadgets()
	if spEcho and removed > 0 then
		spEcho("[TD Audio] Silenced " .. tostring(removed) .. " stock BAR audio gadget(s) for this match")
	end
end

function gadget:GameStart()
	if tdActive then
		removeStockAudioGadgets()
	end
end

function gadget:GameFrame(frame)
	if not tdActive or sweptAtFrame1 then
		return
	end
	if frame >= 1 then
		sweptAtFrame1 = true
		local removed = removeStockAudioGadgets()
		if spEcho and removed > 0 then
			spEcho("[TD Audio] Silenced " .. tostring(removed) .. " stock BAR audio gadget(s) at frame 1")
		end
	end
end
