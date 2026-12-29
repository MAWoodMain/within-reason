function widget:GetInfo()
	return {
		name = "Hell Raptors",
		desc = "Track the siege and spend team support charge",
		author = "Within Reason",
		license = "GNU GPL, v2 or later",
		layer = -8,
		enabled = true,
	}
end

local opts = Spring.GetModOptions()
if not opts.siege_preset then return false end
local support = tonumber(opts.siege_support) ~= 0
local evolving = opts.siege_economy == "evolving"
local conversionOnly = tonumber(opts.siege_conversion_only) == 1
local preset = "Preset: " .. opts.siege_preset:gsub("^%l", string.upper)
local difficulty = opts.raptor_difficulty == "normal" and "Normal" or "Epic"
local names = {
	swarm = "Swarm", air = "Air Raid", assault = "Assault",
	artillery = "Artillery", matriarch = "Matriarch", bombers = "Bombers",
}
local waves = {}
for id in (opts.siege_waves or ""):gmatch("[^,]+") do
	if names[id] then waves[#waves + 1] = names[id] end
end
local overview = table.concat({
	preset .. "    Raptor AI difficulty: " .. difficulty,
	opts.siege_queens == "1" and "Defeat the queen." or "Defeat all " .. opts.siege_queens .. " queens.",
	"Raptor HP x" .. opts.siege_hp .. "    Queen HP x" .. opts.siege_queen_hp,
	"Spawn x" .. opts.siege_spawn .. "    Grace " .. opts.siege_grace .. " min",
	"Income x" .. opts.siege_income .. "    Build x" .. opts.siege_build .. "    Range x" .. opts.siege_range,
	"Advanced constructors unlock T3 and T4 economy buildings.",
	conversionOnly and "Conversion only. Turn surplus energy into metal. No extractors." or "Metal extractors and energy converters enabled.",
	"Nukes " .. (tonumber(opts.siege_nukes) == 1 and "on" or "off") .. "    Support " .. (support and "recharges in 100 seconds" or "off"),
	"Extra waves: " .. (#waves > 0 and table.concat(waves, ", ") or "off"),
	"Drag the title to move this panel.",
}, "\n")

local ink = { 0.05, 0.06, 0.08, 0.93 }
local header = { 0.17, 0.10, 0.10, 0.98 }
local track = { 0.18, 0.20, 0.23, 1 }
local white = { 1, 0.97, 0.93, 1 }
local dim = { 0.73, 0.77, 0.81, 1 }
local ember = { 1, 0.52, 0.30, 1 }
local mint = { 0.48, 0.95, 0.82, 1 }
local active = { 0.07, 0.27, 0.24, 1 }
local hover = { 0.10, 0.40, 0.33, 1 }

-- Logical coordinates run down from the top left, including mouse hit tests.
local width, titleHeight = 264, 30
local fullHeight = support and 174 or 109
local left, top, scale, height = 0, 0, 1, 0
local collapsed, moved, dragging = false, false, false
local function position(panel)
	return panel and panel.GetPosition and panel.GetPosition()
end

local function layout()
	local w, h = Spring.GetViewGeometry()
	height = collapsed and titleHeight or fullHeight
	scale = math.min(math.max(0.82, h / 1080), w / (width + 16), h / 300)
	if not moved then
		-- Leave the stock Raptor Stats Panel above us and the player list below.
		left = w - (width + 14) * scale
		top = h - math.max(310, h * 0.25)
		-- BAR stacks optional controls above the player list. Each returns
		-- {top, left, bottom, right, scale} for its own strip.
		local list = (Spring.GetSpectatingState() and position(WG.playertv))
			or position(WG.displayinfo) or position(WG.unittotals)
			or position(WG.music) or position(WG.advplayerlist_api)
		if list and top - (fullHeight + 8) * scale < list[1] then
			left = math.min(list[2], w - 330) - (width + 8) * scale
			top = h - 90 * scale
		end
	end
	left = math.max(0, math.min(left, w - width * scale))
	top = math.min(h, math.max(top, height * scale))
end

function widget:ViewResize()
	moved = false
	layout()
end

function widget:Initialize()
	layout()
end

local function rect(x1, y1, x2, y2, color)
	gl.Color(color)
	gl.Rect(left + x1 * scale, top - y2 * scale, left + x2 * scale, top - y1 * scale)
end

local function label(text, x, y, color, align, size)
	gl.Color(color)
	gl.Text(text, left + x * scale, top - y * scale, (size or 14) * scale, (align or "") .. "v")
end

local function hit(mx, my)
	if Spring.IsGUIHidden() then return end
	local x, y = (mx - left) / scale, (top - my) / scale
	if x < 0 or x > width or y < 0 or y > height then return end
	if y <= titleHeight then return x >= width - titleHeight and "toggle" or "drag" end
	if support and y >= 137 and y <= 165 then
		if x >= 10 and x <= 128 then return "repair" end
		if x >= 136 and x <= 254 then return "supply" end
	end
	return "panel"
end

local function charge()
	if Spring.GetSpectatingState() or Spring.IsReplay() then return nil end
	return tonumber(Spring.GetTeamRulesParam(Spring.GetMyTeamID(), "siege_charge")) or 0
end

local function rule(key)
	return tonumber(Spring.GetGameRulesParam("siege_" .. key)) or 0
end

local function countdown(frames)
	local seconds = math.max(0, math.ceil(frames / Game.gameSpeed))
	return string.format("%d:%02d", math.floor(seconds / 60), seconds % 60)
end

function widget:GetTooltip(mx, my)
	local target = hit(mx, my)
	if target == "toggle" then return collapsed and "Expand" or "Collapse" end
	if target == "repair" then
		return "Restore 25% of maximum health to your completed units and buildings.\nCosts one full charge. No charge spent if nothing needs repair."
	elseif target == "supply" then
		return "Gain up to 500 metal and 5,000 energy, limited by storage.\nCosts one full charge. No charge spent if both stores are full."
	end
	if target then return overview end
end

function widget:DrawScreen()
	if Spring.IsGUIHidden() then return end
	if not moved then layout() end
	local mx, my = Spring.GetMouseState()
	local target = hit(mx, my)
	if target and not dragging and WG.tooltip then
		WG.tooltip.ShowTooltip("wr_siege", self:GetTooltip(mx, my))
	end
	rect(0, 0, width, titleHeight, header)
	rect(0, 0, 3, titleHeight, ember)
	label("HELL RAPTORS", 11, 15, ember, nil, 14)
	label(conversionOnly and "No extractors" or preset, 228, 15, dim, "r", 12)
	rect(234, 0, width, titleHeight, target == "toggle" and track or header)
	label(collapsed and "+" or "-", 249, 15, white, "c", 20)
	if collapsed then
		gl.Color(1, 1, 1, 1)
		return
	end

	rect(0, titleHeight, width, height, ink)
	local frame = Spring.GetGameFrame()
	local grace = rule("grace_end") - frame
	local anger = rule("anger")
	label("Queens slain  " .. rule("queens_killed") .. " / " .. opts.siege_queens, 10, 46, white)
	label("Anger  " .. math.floor(anger) .. "%", 254, 46, ember, "r")
	rect(10, 58, 254, 61, track)
	rect(10, 58, 10 + 244 * math.min(1, math.max(0, anger / 100)), 61, ember)
	label(grace > 0 and "Grace  " .. countdown(grace) or "Siege active", 10, 75, dim)
	label(evolving and ("Income +" .. rule("bonus") .. "%") or "Classic income", 254, 75, mint, "r")
	local wave = names[Spring.GetGameRulesParam("siege_next_wave")]
	local eta = rule("next_frame") - frame
	if wave then
		label("Extra wave " .. (rule("wave_count") + 1) .. "   " .. wave, 10, 96, white)
		label(countdown(eta), 254, 96, eta <= 10 * Game.gameSpeed and ember or white, "r")
	else
		label("Extra waves", 10, 96, dim)
		label(#waves == 0 and "Off" or "Awaiting anger", 254, 96, dim, "r")
	end
	if support then
		local value = charge()
		local ready = value and value >= 100
		label("Team support", 10, 119, dim)
		label(not value and "Spectating" or ready and "Ready" or math.floor(value) .. "%", 254, 119, mint, "r")
		rect(10, 129, 254, 132, track)
		rect(10, 129, 10 + 244 * (value or 0) / 100, 132, mint)
		rect(10, 137, 128, 165, ready and (target == "repair" and hover or active) or track)
		rect(136, 137, 254, 165, ready and (target == "supply" and hover or active) or track)
		label("Repair", 69, 151, ready and mint or dim, "c")
		label("Supply", 195, 151, ready and mint or dim, "c")
	end
	gl.Color(1, 1, 1, 1)
end

function widget:IsAbove(mx, my)
	return hit(mx, my) ~= nil
end

function widget:MousePress(mx, my, button)
	local target = hit(mx, my)
	if not target or button ~= 1 then return false end
	if target == "toggle" then
		collapsed = not collapsed
		layout()
	elseif target == "drag" then
		dragging = true
	elseif (target == "repair" or target == "supply") and (charge() or 0) >= 100 then
		Spring.SendLuaRulesMsg("siege:" .. target)
	end
	return true
end

function widget:MouseMove(_, _, dx, dy)
	if dragging then
		moved = true
		left, top = left + dx, top + dy
		layout()
	end
end

function widget:MouseRelease()
	dragging = false
end
