function widget:GetInfo()
	return {
		name = "MOBA Fountain Item Shop",
		desc = "Browse champion builds, compare equipment and trade at the fountain.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		-- A modal must draw above the chat and minimap on narrow screens.
		layer = -96000,
		enabled = true,
	}
end

local cfg, drawItemIcon
local getTeam = Spring.GetMyTeamID or Spring.GetLocalTeamID
local floor, min, max = math.floor, math.min, math.max
local format = string.format

local C = {
	ink = { 0.021, 0.032, 0.058 },
	bg = { 0.034, 0.061, 0.104 },
	card = { 0.053, 0.089, 0.145 },
	hover = { 0.092, 0.151, 0.223 },
	rule = { 0.141, 0.203, 0.277 },
	bronze = { 0.63, 0.49, 0.25 },
	gold = { 1.00, 0.79, 0.34 },
	text = { 0.953, 0.974, 1.00 },
	muted = { 0.635, 0.706, 0.811 },
	dim = { 0.425, 0.506, 0.612 },
	mint = { 0.247, 0.915, 0.737 },
	coral = { 1.00, 0.502, 0.447 },
}

local filters = {
	{ name = "All", width = 49 },
	{ name = "Recommended", width = 132 },
	{ name = "Offense", width = 86 },
	{ name = "Defense", width = 86 },
	{ name = "Mobility", width = 86 },
	{ name = "Utility", width = 79 },
}

-- Coordinates below are measured from the top left of the modal. The same
-- transform drives the GL geometry and the mouse hitboxes.
local width, height = 870, 484
local sx, sy, scale, vsx, vsy
local mouseX, mouseY
local open = false
local filter, preview, pinned = "All", nil, nil
local team, spectator, inFountain, gold, champion, respawnSeconds
local slots, counts, recommended
local cards, tabs, inventory, tradeButton, closeButton, clearPin
local feedback, feedbackColor, feedbackUntil
local lastFeedbackFrame, pendingSale, selectedSlot
local startTimer

local function resize()
	vsx, vsy = Spring.GetViewGeometry()
	if vsx <= 0 or vsy <= 0 then return end
	-- Reserve room for the action bar and scoreboard, including active buffs.
	scale = min(2.5, vsx / (width + 28), vsy / 724)
	sx = floor((vsx - width * scale) * 0.5)
	sy = floor((vsy + (height - 16) * scale) * 0.5)
	cards = nil
end

local function color(c, alpha)
	gl.Color(c[1], c[2], c[3], alpha or 1)
end

local function rect(x, y, w, h, c, alpha)
	color(c, alpha)
	gl.Rect(sx + x * scale, sy - (y + h) * scale, sx + (x + w) * scale, sy - y * scale)
end

local function vertex(x, y)
	gl.Vertex(sx + x * scale, sy - y * scale)
end

local function corners(x, y, w, h, cut)
	vertex(x + cut, y)
	vertex(x, y + cut)
	vertex(x, y + h - cut)
	vertex(x + cut, y + h)
	vertex(x + w - cut, y + h)
	vertex(x + w, y + h - cut)
	vertex(x + w, y + cut)
	vertex(x + w - cut, y)
end

local function panel(x, y, w, h, fill, border, cut)
	color(fill)
	gl.BeginEnd(GL.POLYGON, corners, x, y, w, h, cut or 4)
	if border then
		color(border)
		gl.BeginEnd(GL.LINE_LOOP, corners, x, y, w, h, cut or 4)
	end
end

local function diamond(x, y, r, c)
	color(c)
	gl.BeginEnd(GL.QUADS, function()
		vertex(x, y - r)
		vertex(x - r, y)
		vertex(x, y + r)
		vertex(x + r, y)
	end)
end

local function icon(item, x, y, size)
	drawItemIcon(item, sx + x * scale, sy - (y + size) * scale, sx + (x + size) * scale, sy - y * scale)
end

local function measure(str)
	return (gl.GetTextWidth and gl.GetTextWidth(str)) or #str * 0.58
end

local function text(str, x, y, size, c, align, maxWidth)
	if maxWidth then size = min(size, maxWidth / max(1, measure(str))) end
	color(c)
	gl.Text(str, sx + x * scale, sy - y * scale, size * scale, (align or "") .. "v")
end

local function paragraph(str, x, y, w, size, c)
	local line = ""
	for word in string.gmatch(str or "", "%S+") do
		local nextLine = line == "" and word or (line .. " " .. word)
		if line ~= "" and measure(nextLine) * size > w then
			text(line, x, y, size, c)
			y = y + size * 1.35
			line = word
		else
			line = nextLine
		end
	end
	if line ~= "" then text(line, x, y, size, c) end
end

local function hitbox(x, y, w, h)
	return { sx + x * scale, sy - (y + h) * scale, sx + (x + w) * scale, sy - y * scale }
end

local function inside(box, x, y)
	x, y = x or mouseX, y or mouseY
	return box and x >= box[1] and y >= box[2] and x <= box[3] and y <= box[4]
end

local function visible()
	return open and not (Spring.IsGUIHidden and Spring.IsGUIHidden())
end

local function setOpen(value)
	open = value
	cards, preview, pinned, feedback = nil, nil, nil, nil
	filter, selectedSlot = "All", nil
end

function widget:Initialize()
	if tostring((Spring.GetModOptions() or {}).moba_mode) ~= "1" then
		widgetHandler:RemoveWidget(self)
		return
	end
	cfg = VFS.Include("luarules/configs/moba_champions_and_items.lua")
	drawItemIcon = VFS.Include("luaui/include/moba_item_icon.lua")
	startTimer = Spring.GetTimer()
	resize()
	WG.MobaShop = {
		toggle = function() setOpen(not open) end,
		open = function() setOpen(true) end,
		close = function() setOpen(false) end,
		isOpen = function() return open end,
	}
end

function widget:Shutdown()
	WG.MobaShop = nil
end

function widget:ViewResize()
	resize()
end

local function now()
	return Spring.DiffTimers(Spring.GetTimer(), startTimer)
end

local function notice(message, c)
	feedback, feedbackColor, feedbackUntil = message, c, now() + 2.8
end

local function param(key)
	if team and team >= 0 then return Spring.GetTeamRulesParam(team, key) end
end

local function refreshState()
	if team ~= getTeam() then
		team, feedback, lastFeedbackFrame, preview, pinned = getTeam(), nil, nil, nil, nil
		filter, selectedSlot, pendingSale = "All", nil, nil
	end
	spectator = Spring.GetSpectatingState() or not team or team < 0
	-- The shop accepts trades throughout respawn, even before the next fountain tick.
	respawnSeconds = math.ceil(((param("moba_respawn_frame") or 0) - Spring.GetGameFrame()) / 30)
	inFountain = param("moba_in_fountain") == 1 or respawnSeconds > 0
	gold = spectator and 0 or floor(Spring.GetTeamResources(team, "metal") or 0)
	slots, counts = {}, {}
	for id in string.gmatch(param("moba_items") or "", "[^,]+") do
		slots[#slots + 1] = id
		counts[id] = (counts[id] or 0) + 1
	end
	champion = cfg.classes[param("moba_class")]
	recommended = {}
	if champion then
		for _, id in ipairs(cfg.botBuildPaths[champion.id] or {}) do
			recommended[id] = (recommended[id] or 0) + 1
		end
	elseif filter == "Recommended" then
		filter = "All"
	end

	-- Display confirmations only after synced gameplay has processed the order.
	local frame = param("moba_shop_feedback_frame")
	if pendingSale and (frame ~= lastFeedbackFrame or pendingSale.id ~= slots[pendingSale.index]
		or Spring.GetGameFrame() >= pendingSale.deadline) then
		pendingSale = nil
	end
	if selectedSlot and slots[selectedSlot.index] ~= selectedSlot.id then selectedSlot = nil end
	if frame and frame ~= lastFeedbackFrame then
		lastFeedbackFrame = frame
		local message = param("moba_shop_feedback")
		if message and message ~= "" and Spring.GetGameFrame() - frame <= 75 then
			notice(message, param("moba_shop_success") == 1 and C.mint or C.coral)
		end
	end
end

local function refund(item)
	return floor(item.cost * cfg.shopSellRefundRatio + 0.5)
end

local function blocked(item)
	if spectator then return "SPECTATOR", "Spectators can browse only" end
	if not inFountain then return "IN LANE", "Press B to recall before trading" end
	if item.id == "oracle_sweeper" then
		local remaining = (param("moba_sweeper_end_frame") or 0) - Spring.GetGameFrame()
		if remaining > 0 then return "ACTIVE", "Sweeping for " .. math.ceil(remaining / 30) .. "s" end
	elseif not item.consumable then
		if item.unique and counts[item.id] then return "OWNED", "You can only equip one of these" end
		if #slots >= cfg.shopMaxSlots then return "FULL", "Sell an item to free a slot" end
	end
	if gold < item.cost then return "NEED " .. (item.cost - gold) .. "g", "Not enough gold" end
end

local function header()
	diamond(26, 24, 9, C.bronze)
	diamond(26, 24, 5, C.gold)
	text("FOUNTAIN SHOP", 45, 24, 16.5, C.text)
	local status = spectator and "Spectator" or (inFountain and "At fountain" or "In lane   /   B to recall")
	if not spectator and respawnSeconds > 0 then
		status = "Respawning in " .. respawnSeconds .. "s"
	end
	local statusColor = spectator and C.muted or (inFountain and C.mint or C.gold)
	text(status, 223, 24, 11.5, statusColor)
	if not spectator then
		diamond(638, 24, 5, C.gold)
		text(gold .. "g", 653, 24, 14, C.gold, nil, 76)
	end
	text("P   /   Esc", 810, 24, 10.5, C.muted, "r")
	closeButton = hitbox(820, 9, 34, 30)
	panel(820, 9, 34, 30, C.card, inside(closeButton) and C.gold or C.rule)
	text("X", 837, 24, 12, C.text, "c")
	rect(16, 46, 838, 1, C.rule)
end

local function categoryTabs()
	tabs = {}
	local x = 16
	for i, tab in ipairs(filters) do
		local w = tab.width
		local active = filter == tab.name
		local available = tab.name ~= "Recommended" or champion
		local box = hitbox(x, 50, w, 29)
		tabs[i] = { box = box, name = tab.name }
		if active then
			rect(x, 77, w, 2, C.gold)
		elseif inside(box) and available then
			rect(x, 51, w, 27, C.card)
		end
		if tab.name == "Recommended" then
			diamond(x + 12, 64, 3.5, available and C.gold or C.dim)
		end
		text(tab.name, x + w * 0.5, 64, 11, active and C.gold or (available and C.text or C.dim), "c")
		x = x + w
	end
end

local function catalog()
	local list = {}
	local seen = {}
	local order = filter == "Recommended" and cfg.botBuildPaths[champion.id] or cfg.itemOrder
	for _, id in ipairs(order) do
		local item = cfg.items[id]
		if not seen[id] and (filter == "All" or filter == "Recommended" or item.category == string.lower(filter)) then
			list[#list + 1] = item
			seen[id] = true
		end
	end
	if not preview or not seen[preview.id] then
		preview = list[1]
		if champion then
			local copies = {}
			for _, id in ipairs(cfg.botBuildPaths[champion.id] or {}) do
				copies[id] = (copies[id] or 0) + 1
				if seen[id] and (counts[id] or 0) < copies[id] then
					preview = cfg.items[id]
					break
				end
			end
		end
	end
	return list
end

local function drawCards()
	local list = catalog()
	-- Filtered categories use wider cards with inline stats.
	local wide = #list <= 8
	local cols = #list <= 2 and 1 or (wide and 2 or 4)
	local cardW = (518 + 6) / cols - 6
	local cardH = 324 / max(2, math.ceil(#list / cols)) - 6
	cards = {}
	for i, item in ipairs(list) do
		local x = 16 + ((i - 1) % cols) * (cardW + 6)
		local y = 86 + floor((i - 1) / cols) * (cardH + 6)
		local box = hitbox(x, y, cardW, cardH)
		cards[i] = { box = box, item = item, x = x, y = y }
		if inside(box) then preview, selectedSlot = item, nil end
	end
	for _, card in ipairs(cards) do
		local x, y, item = card.x, card.y, card.item
		local active = preview == item and not selectedSlot
		panel(x, y, cardW, cardH, active and C.hover or C.card, active and C.gold or (item == pinned and C.mint or C.rule))
		local priceColor = (spectator or item.cost <= gold) and C.gold or C.muted
		if wide then
			local tall = cardH >= 150
			local size = min(65, cardH - 29)
			icon(item, x + 13, y + (tall and 15 or (cardH - size) * 0.5), size)
			local tx = x + size + 23
			local w = cardW - size - 35
			local line = min(19, cardH / 5)
			text(item.name, tx, y + line, 12.2, C.text, nil, w - 43)
			text(item.cost .. "g", x + cardW - 12, y + line, 11, priceColor, "r")
			local tag = item.consumable and "Consumable" or (item.unique and "Unique" or "Stackable")
			if filter == "Recommended" and recommended[item.id] > 1 then
				tag = tag .. "   /   Build x" .. recommended[item.id]
			end
			text(tag, tx, y + 2 * line, 9.8, item.color)
			paragraph(item.summary, tx, y + 3 * line, w, 10.2, C.text)
			if tall then paragraph(item.description, x + 13, y + 101, cardW - 26, 10.1, C.muted) end
		else
			icon(item, x + (cardW - 43) * 0.5, y + 3, 43)
			text(item.name, x + cardW * 0.5, y + 54, 10.7, C.text, "c", cardW - 8)
			text(item.cost .. "g", x + cardW * 0.5, y + 67, 10.2, priceColor, "c")
		end
		if recommended[item.id] then diamond(x + 9, y + 10, 3.4, C.gold) end
		if counts[item.id] then
			local owned = "x" .. counts[item.id]
			if wide then
				text(owned, x + cardW - 12, y + 2 * min(19, cardH / 5), 9.6, C.mint, "r")
			else
				text(owned, x + cardW - 8, y + 10, 9.6, C.mint, "r")
			end
		end
	end
end

local function comparison(item)
	if pinned then
		panel(562, 267, 276, 64, C.bg, C.rule)
		text("PINNED", 573, 279, 9, C.mint)
		text(string.upper(pinned.name) .. "  ·  " .. pinned.cost .. "g", 622, 279, 10, C.text, nil, 190)
		clearPin = hitbox(813, 267, 25, 25)
		text("x", 825, 279, 12, inside(clearPin) and C.gold or C.muted, "c")
		paragraph(pinned.summary, 573, 298, 254, 10.1, C.muted)
	else
		clearPin = nil
		rect(562, 271, 276, 1, C.rule)
		if champion and recommended[item.id] then
			diamond(567, 289, 4, C.gold)
			text("Recommended for " .. champion.name, 578, 289, 10.6, C.gold)
		elseif not champion then
			text("Choose a class for item recommendations", 562, 289, 10.6, C.muted)
		else
			text("Equipped   " .. (counts[item.id] or 0), 562, 289, 10.6, C.muted)
		end
		local resale = item.consumable and "Used immediately   /   No slot required" or ("Sell value   +" .. refund(item) .. "g")
		text(resale, 562, 311, 10.6, C.muted)
	end
end

local function details(item, slot)
	tradeButton = nil
	panel(546, 55, 308, 349, C.ink, C.rule, 7)
	if not item then return end
	icon(item, 562, 70, 72)
	local kind = item.consumable and "CONSUMABLE" or (item.unique and "UNIQUE" or "STACKABLE")
	text(string.upper(item.category) .. "   /   " .. kind, 648, 81, 9.4, C.muted)
	text(string.upper(item.name), 648, 106, 14, C.text, nil, 190)
	text(item.cost .. "g", 648, 131, 13.3, C.gold)
	paragraph(item.summary, 562, 163, 276, 11.4, item.color or C.mint)
	paragraph(item.description, 562, 204, 276, 10.6, C.text)
	comparison(item)

	local label, hint, canTrade
	if slot then
		if spectator then
			label, hint = "SPECTATOR", "Spectators can browse only"
		elseif not inFountain then
			label, hint = "IN LANE", "Press B to recall before trading"
		elseif pendingSale then
			label, hint = "SELLING...", "Waiting for confirmation"
		else
			canTrade = true
			label, hint = "SELL   +" .. refund(item) .. "g", "Equipped in slot " .. slot
		end
	else
		label, hint = blocked(item)
		if not label then
			canTrade = true
			label, hint = "BUY   " .. item.cost .. "g", "After purchase   " .. (gold - item.cost) .. "g"
		end
	end
	tradeButton = { box = hitbox(562, 352, 276, 37), item = item, index = slot }
	text(hint, 700, 340, 10.3, C.muted, "c")
	local fill = canTrade and (slot and C.mint or C.gold) or C.card
	if canTrade and inside(tradeButton.box) then fill = C.text end
	panel(562, 352, 276, 37, fill, C.rule)
	text(label, 700, 370, 13, canTrade and C.ink or C.muted, "c")
end

local function drawInventory()
	rect(16, 414, 838, 1, C.rule)
	text(format("Inventory   %d / %d", #slots, cfg.shopMaxSlots), 16, 439, 12, C.text)
	text(format("Sell for %d%%", floor(cfg.shopSellRefundRatio * 100 + 0.5)), 16, 460, 10.2, C.muted)
	inventory = {}
	for i = 1, cfg.shopMaxSlots do
		local item = cfg.items[slots[i]]
		local x = 153 + (i - 1) * 61
		local box = hitbox(x, 424, 52, 50)
		inventory[i] = { box = box, item = item }
		if item and inside(box) then selectedSlot = { index = i, id = item.id } end
		local selected = selectedSlot and selectedSlot.index == i
		panel(x, 424, 52, 50, C.ink, selected and C.mint or C.rule)
		if item then
			icon(item, x + 4, 427, 44)
		else
			text(tostring(i), x + 26, 449, 12.2, C.dim, "c")
		end
	end
	if feedback and now() < feedbackUntil then
		paragraph(feedback, 558, 438, 291, 10.5, feedbackColor)
	else
		text("Click an item to buy or an equipped item to sell", 558, 439, 10.3, C.text, nil, 293)
		text("Right-click a shop item to pin it for comparison", 558, 460, 10.3, C.muted, nil, 293)
	end
end

function widget:DrawScreen()
	if not visible() or vsx <= 0 or vsy <= 0 then return end
	refreshState()
	mouseX, mouseY = Spring.GetMouseState()
	color(C.ink, 0.55)
	gl.Rect(0, 0, vsx, vsy)
	panel(0, 0, width, height, C.bg, C.bronze, 10)
	rect(16, 0, width - 32, 2, C.bronze)
	header()
	categoryTabs()
	drawCards()
	drawInventory()
	details(selectedSlot and cfg.items[selectedSlot.id] or preview, selectedSlot and selectedSlot.index)
	gl.Color(1, 1, 1, 1)
end

function widget:IsAbove()
	return visible()
end

function widget:GetTooltip()
	if visible() then return "" end
end

local function trade(item, index)
	if index then
		if spectator or not inFountain then
			notice(spectator and "Spectators can browse only" or "Return to the fountain to sell", C.coral)
		elseif not pendingSale and slots[index] == item.id then
			-- The next copy of a stacked item moves into this slot on sale.
			pendingSale = { index = index, id = item.id, deadline = Spring.GetGameFrame() + 90 }
			Spring.SendLuaRulesMsg("moba_shop_sell:" .. index .. ":" .. item.id)
			notice("Selling " .. item.name .. "...", C.gold)
		end
		return
	end
	local reason, hint = blocked(item)
	if reason then
		notice(hint, C.coral)
	else
		Spring.SendLuaRulesMsg("moba_shop_buy:" .. item.id)
		notice("Buying " .. item.name .. "...", C.gold)
	end
end

function widget:MousePress(x, y, button)
	if not visible() then return false end
	if not cards then return true end
	if not inside(hitbox(0, 0, width, height), x, y) or (button == 1 and inside(closeButton, x, y)) then
		setOpen(false)
		return true
	end
	if button ~= 1 and button ~= 3 then return true end
	if button == 1 then
		for _, tab in ipairs(tabs) do
			if inside(tab.box, x, y) then
				if tab.name == "Recommended" and not champion then
					notice("Choose a champion class to see recommendations", C.gold)
				else
					filter, preview, selectedSlot, cards = tab.name, nil, nil, nil
				end
				return true
			end
		end
		if inside(clearPin, x, y) then
			pinned = nil
			return true
		end
	end

	-- Check current ownership and funds again before using cached hitboxes.
	if team ~= getTeam() then return true end
	refreshState()
	if button == 1 and tradeButton and inside(tradeButton.box, x, y) then
		trade(tradeButton.item, tradeButton.index)
		return true
	end
	for _, card in ipairs(cards) do
		if inside(card.box, x, y) then
			if button == 3 then
				if pinned == card.item then pinned = nil else pinned = card.item end
			else
				trade(card.item)
			end
			return true
		end
	end
	for index, slot in ipairs(inventory) do
		if slot.item and inside(slot.box, x, y) then
			trade(slot.item, index)
			return true
		end
	end
	return true
end

function widget:KeyPress(key, mods, isRepeat)
	if not visible() or isRepeat or (Spring.IsUserWriting and Spring.IsUserWriting()) then return false end
	if WG.chat and WG.chat.isInputActive and WG.chat.isInputActive() then return false end
	if mods and (mods.ctrl or mods.alt or mods.meta) then return false end
	if key == 27 or key == 112 or key == 80 then
		setOpen(false)
		return true
	end
	return false
end
