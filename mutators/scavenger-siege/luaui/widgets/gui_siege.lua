local options = Spring.GetModOptions()
if tostring(options.scav_siege) ~= "1" then return false end

function widget:GetInfo()
	return {
		name = "Scavenger Siege",
		desc = "Scout incoming strikes and vote on team salvage rewards.",
		author = "Within Reason",
		license = "GNU GPL, v2 or later",
		layer = -8,
		enabled = true,
	}
end

local strikes = {
	{ key = "raiders", name = "Raiders", anger = 15, tip = "Guard your mines and shorelines from hovers." },
	{ key = "air", name = "Air strike", anger = 35, tip = "Cover your base with fighters and anti-air." },
	{ key = "artillery", name = "Artillery", anger = 55, tip = "Send bombers past the escort to hit launchers." },
	{ key = "titans", name = "Titans", anger = 80, tip = "Focus heavy fire on Shivas crossing the water." },
}
local salvage = tostring(options.siege_salvage) == "1"
local hasStrikes = false
for _, strike in ipairs(strikes) do
	strike.enabled = tonumber(options["siege_wave_" .. strike.key]) ~= 0
	hasStrikes = hasStrikes or strike.enabled
end
if not (salvage or hasStrikes) then return false end

local floor, min, max = math.floor, math.min, math.max
local second = Game.gameSpeed
local function rule(name)
	return Spring.GetGameRulesParam(name) or 0
end

local function observer()
	return Spring.GetSpectatingState() or Spring.IsReplay()
end

local function upcoming()
	local mask = rule("siege_wave_mask")
	for i, strike in ipairs(strikes) do
		if strike.enabled and floor(mask / 2 ^ (i - 1)) % 2 == 0 then return strike end
	end
end

local function bearing()
	-- World axes are fixed even when a player rotates the camera.
	local dx = rule("siege_wave_x") - rule("siege_wave_target_x")
	local dz = rule("siege_wave_z") - rule("siege_wave_target_z")
	local north = math.abs(dz) > math.abs(dx) * 0.414 and (dz < 0 and "N" or "S") or ""
	local east = math.abs(dx) > math.abs(dz) * 0.414 and (dx < 0 and "W" or "E") or ""
	return north .. east
end

-- Distances are measured down from the top left of the panel, in scaled pixels.
local width, header, strikeHeight = 312, 32, 74
local maxHeight = header + (hasStrikes and strikeHeight or 0) + (salvage and 100 or 0)
local vsx, vsy, scale, left, top, height
local anchorX, anchorY, dragX, dragY
local collapsed = false
local shownWave, shownVote
local purple, amber = { 0.80, 0.66, 1, 1 }, { 1, 0.75, 0.33, 1 }
local white, muted = { 0.97, 0.97, 1, 1 }, { 0.78, 0.76, 0.86, 1 }
local panel, title = { 0.055, 0.043, 0.09, 0.93 }, { 0.17, 0.12, 0.25, 0.98 }
local track, button = { 0.21, 0.19, 0.27, 1 }, { 0.25, 0.20, 0.34, 1 }
local hover, selected = { 0.38, 0.30, 0.51, 1 }, { 0.39, 0.27, 0.13, 1 }

local function place()
	if anchorX and anchorY then
		left, top = anchorX * vsx, anchorY * vsy
	else
		-- Leave the native Scav Stats Panel above us. In large lobbies
		-- move to the left of the player list if it reaches this far up.
		local nativeScale = 0.75 + vsx * vsy / 10000000
		top = min(vsy - 300, vsy * 0.89 - 105 * nativeScale) - 8
		left = vsx - width * scale - 16
		local list = WG and WG.advplayerlist_api
		local bounds = list and list.GetPosition and list.GetPosition()
		if bounds and bounds[1] > top - maxHeight * scale - 12 and bounds[2] > 0 then
			left = min(left, bounds[2] - width * scale - 12)
		end
	end
	left = max(0, min(left, vsx - width * scale))
	top = min(vsy, max(top, maxHeight * scale))
end

function widget:ViewResize()
	vsx, vsy = Spring.GetViewGeometry()
	scale = min(vsx / width, vsy / maxHeight, max(0.86, vsy / 1080))
	place()
end

function widget:Initialize()
	self:ViewResize()
end

function widget:GetConfigData()
	return { x = anchorX, y = anchorY, collapsed = collapsed }
end

function widget:SetConfigData(data)
	anchorX, anchorY = tonumber(data.x), tonumber(data.y)
	collapsed = data.collapsed == true
end

local function rect(x, y, w, h, color)
	gl.Color(color)
	gl.Rect(left + x * scale, top - (y + h) * scale, left + (x + w) * scale, top - y * scale)
end

local function text(value, x, y, size, color, align, limit)
	if limit then size = min(size, limit / max(1, gl.GetTextWidth(value))) end
	gl.Color(color)
	gl.Text(value, left + x * scale, top - y * scale, size * scale, align or "v")
end

local function bar(y, fraction, color)
	rect(12, y, width - 24, 4, track)
	if fraction > 0 then rect(12, y, (width - 24) * min(1, fraction), 4, color) end
end

local function hit(x, y)
	if not height or Spring.IsGUIHidden() then return end
	x, y = (x - left) / scale, (top - y) / scale
	if x < 0 or x > width or y < 0 or y > height then return end
	if y <= header then return x > width - 32 and "toggle" or "drag" end
	if shownWave and y <= header + 32 and x >= width - 106 and x <= width - 12 then return "focus" end
	if shownVote and y >= height - 70 and y <= height - 26 then
		if x >= 12 and x <= width / 2 - 4 then return 1 end
		if x >= width / 2 + 4 and x <= width - 12 then return 2 end
	end
	return "body"
end

local function drawStrike(frame, mouse)
	local strike = strikes[shownWave] or upcoming()
	local hint = strike and strike.tip or "Keep defending against regular Scavenger waves."
	if shownWave then
		local remaining = rule("siege_wave_frame") - frame
		text(("%s  x%d"):format(strike.name, rule("siege_wave_count")), 12, 49, 16, amber, "v", 184)
		rect(width - 106, 36, 94, 26, mouse == "focus" and hover or button)
		text("Focus " .. bearing(), width - 59, 49, 14, white, "cv")
		bar(69, 1 - remaining / (30 * second), amber)
	elseif rule("BossFightStarted") == 1 then
		text("Boss assault", 12, 49, 15, amber)
		bar(69, rule("scavBossHealth") / 100, amber)
		hint = "Watch for resistances and switch weapons."
	elseif strike then
		local anger = rule("scavBossAnger")
		text("Next   " .. strike.name, 12, 49, 15, white)
		text(("Anger  %d%% / %d%%"):format(anger, strike.anger), width - 12, 49, 14, purple, "rv")
		bar(69, anger / strike.anger, purple)
	else
		text("Special strikes complete", 12, 49, 15, purple)
		bar(69, 1, purple)
	end
	text(hint, 12, 89, 14, muted, "v", width - 24)
end

local function drawSalvage(frame, mouse)
	local y = header + (hasStrikes and strikeHeight or 0)
	rect(0, y, width, 1, track)
	if shownVote then
		local spec = observer()
		local choice = not spec and rule("siege_vote_player_" .. Spring.GetMyPlayerID())
		local seconds = math.ceil((rule("siege_vote_end") - frame) / second)
		text(spec and "Team vote   /   Spectating" or "Team salvage vote", 12, y + 15, 15, white)
		text(seconds .. "s left", width - 12, y + 15, 15, amber, "rv")
		local function option(id, x, name, count, detail)
			local w = width / 2 - 16
			local fill = choice == id and selected or (not spec and mouse == id and hover or button)
			rect(x, y + 30, w, 44, fill)
			if choice == id then rect(x, y + 72, w, 2, amber) end
			text(("%s  (%d)"):format(name, count), x + w / 2, y + 43, 15, choice == id and amber or white, "cv")
			text(detail, x + w / 2, y + 61, 13, muted, "cv", w - 8)
		end
		option(1, 12, "Supply", rule("siege_vote_supply"), "+300 M   +3000 E")
		option(2, width / 2 + 4, "Repairs", rule("siege_vote_repair"), "+25% max HP")
		text(spec and "Ties favor Supply." or "Click to vote or change. Ties favor Supply.", 12, y + 87, 13, muted, "v", width - 24)
	else
		local points, goal = rule("siege_salvage_points"), rule("siege_salvage_goal")
		local resolved, ready = rule("siege_vote_resolved"), rule("siege_vote_ready")
		local label = "Team salvage"
		if resolved > 0 and frame - resolved < 8 * second then
			label = rule("siege_vote_result") == 1 and "Supply delivered" or "Repairs applied"
		elseif ready > frame then
			label = "Vote cooldown   " .. math.ceil((ready - frame) / second) .. "s"
		end
		text(label, 12, y + 17, 15, white)
		text(("%d / %d"):format(points, goal), width - 12, y + 17, 14, amber, "rv")
		bar(y + 32, points / max(1, goal), amber)
	end
end

function widget:DrawScreen()
	local frame = Spring.GetGameFrame()
	if Spring.IsGUIHidden() or frame < 1 then
		height = nil
		return
	end
	place()
	local wave = rule("siege_wave")
	shownWave = strikes[wave] and wave
	shownVote = salvage and rule("siege_vote_end") > frame and rule("siege_vote_id") or nil
	height = collapsed and header or maxHeight - (salvage and not shownVote and 54 or 0)
	local mouse = hit(Spring.GetMouseState())
	local summary = ""
	if shownWave then
		local seconds = math.ceil((rule("siege_wave_frame") - frame) / second)
		if collapsed then
			summary = strikes[wave].name .. (seconds > 0 and " " .. seconds .. "s" or " inbound")
		else
			summary = seconds > 0 and "Launch in " .. seconds .. "s" or "Strike inbound"
		end
	end
	if collapsed and shownVote then
		summary = summary .. "   Vote " .. math.ceil((rule("siege_vote_end") - frame) / second) .. "s"
	elseif summary == "" and mouse == "drag" then
		summary = "Drag to move"
	end
	rect(0, 0, width, height, panel)
	rect(0, 0, width, header, title)
	rect(0, 0, 4, header, shownWave and amber or purple)
	for y = 10, 20, 5 do
		rect(11, y, 2, 2, muted)
		rect(16, y, 2, 2, muted)
	end
	text(collapsed and "SIEGE" or "SCAVENGER SIEGE", 25, 16, 16, purple, "v", collapsed and 52 or 142)
	text(summary, width - 40, 16, 14, amber, "rv", collapsed and 190 or 98)
	if mouse == "toggle" then rect(width - 32, 0, 32, header, hover) end
	text(collapsed and "+" or "-", width - 16, 16, 20, white, "cv")
	if not collapsed then
		if hasStrikes then drawStrike(frame, mouse) end
		if salvage then drawSalvage(frame, mouse) end
	end
	gl.Color(1, 1, 1, 1)
end

function widget:IsAbove(x, y)
	return hit(x, y) ~= nil
end

function widget:GetTooltip(x, y)
	local action = hit(x, y)
	if action == "toggle" then return collapsed and "Expand Siege" or "Collapse Siege" end
	if action == "drag" then return "Drag to move the Siege panel." end
	if action == "focus" then return "Jump to the strike's starting position." end
	if action == 1 then return "Each surviving team gains 300 metal and 3000 energy, up to storage capacity." end
	if action == 2 then return "Repair all finished allied units and buildings by 25% of maximum health." end
	if salvage and (top - y) / scale > header + (hasStrikes and strikeHeight or 0) then
		return "Scavenger kills earn salvage. Fill the meter to vote on a team reward."
	end
	return "Rising boss anger triggers special strikes."
end

function widget:MousePress(x, y, buttonID)
	local action = hit(x, y)
	if not action then return false end
	if buttonID ~= 1 then return true end
	if action == "drag" then
		dragX, dragY = x - left, y - top
	elseif action == "toggle" then
		collapsed = not collapsed
		height = nil
	elseif action == "focus" and rule("siege_wave") == shownWave then
		local sx, sz = rule("siege_wave_x"), rule("siege_wave_z")
		Spring.SetCameraTarget(sx, max(0, Spring.GetGroundHeight(sx, sz)), sz, 0.6)
	elseif (action == 1 or action == 2) and not observer()
		and rule("siege_vote_id") == shownVote and rule("siege_vote_end") > Spring.GetGameFrame() then
		Spring.SendLuaRulesMsg(("siege_vote:%d:%d"):format(shownVote, action))
	end
	return true
end

function widget:MouseMove(x, y)
	if not dragX then return end
	anchorX, anchorY = (x - dragX) / vsx, (y - dragY) / vsy
	place()
end

function widget:MouseRelease()
	dragX, dragY = nil, nil
end
