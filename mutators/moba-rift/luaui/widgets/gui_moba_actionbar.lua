function widget:GetInfo()
	return {
		name = "MOBA Champion Action Bar & Class Picker",
		desc = "Hextech bottom-center MOBA Champion dock (vitals, Q/W/E/R/B bound abilities, 6 item slots, Gold/Shop) and Level-1 Class Picker; replaces BAR's building grid in MOBA Hero-Only mode.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = -500,
		enabled = true,
		handler = true,
	}
end

--------------------------------------------------------------------------------
-- Localized Spring & OpenGL APIs
--------------------------------------------------------------------------------
local spGetGameFrame = Spring.GetGameFrame
local spGetTeamRulesParam = Spring.GetTeamRulesParam
local spGetMyTeamID = Spring.GetMyTeamID or Spring.GetLocalTeamID
local spGetSpectatingState = Spring.GetSpectatingState
local spGetTeamResources = Spring.GetTeamResources
local spGetModOptions = Spring.GetModOptions
local spGetViewGeometry = Spring.GetViewGeometry
local spGetTimer = Spring.GetTimer
local spDiffTimers = Spring.DiffTimers
local spGetMouseState = Spring.GetMouseState
local spGetTeamUnits = Spring.GetTeamUnits
local spGetUnitDefID = Spring.GetUnitDefID
local spGetUnitHealth = Spring.GetUnitHealth
local spGetUnitIsDead = Spring.GetUnitIsDead
local spGetUnitTeam = Spring.GetUnitTeam
local spValidUnitID = Spring.ValidUnitID
local spGetSelectedUnits = Spring.GetSelectedUnits
local spSelectUnitArray = Spring.SelectUnitArray
local spGetActiveCommand = Spring.GetActiveCommand
local spSetActiveCommand = Spring.SetActiveCommand
local spGetCmdDescIndex = Spring.GetCmdDescIndex
local spSendLuaRulesMsg = Spring.SendLuaRulesMsg
local spIsGUIHidden = Spring.IsGUIHidden
local spIsUserWriting = Spring.IsUserWriting
local spGetPlayerList = Spring.GetPlayerList
local spGetPlayerInfo = Spring.GetPlayerInfo

local glColor = gl.Color
local glRect = gl.Rect
local glText = gl.Text
local glBeginEnd = gl.BeginEnd
local glVertex = gl.Vertex
local glLineWidth = gl.LineWidth

local GL_QUADS = GL.QUADS
local GL_POLYGON = GL.POLYGON
local GL_LINE_LOOP = GL.LINE_LOOP
local GL_LINES = GL.LINES
local GL_LINE_STRIP = GL.LINE_STRIP
local GL_TRIANGLES = GL.TRIANGLES
local GL_TRIANGLE_FAN = GL.TRIANGLE_FAN

local mathMax = math.max
local mathMin = math.min
local mathFloor = math.floor
local mathCeil = math.ceil
local mathSin = math.sin
local mathCos = math.cos
local mathPi = math.pi
local stringFormat = string.format
local stringUpper = string.upper
local stringLower = string.lower
local stringFind = string.find
local stringSub = string.sub
local stringGmatch = string.gmatch
local tableConcat = table.concat

--------------------------------------------------------------------------------
-- Palette & Constants (Matches gui_moba_hud.lua Hextech Dark + Brushed Gold)
--------------------------------------------------------------------------------
local SIM_FPS = 30

local C = {
	bg = { 0.043, 0.075, 0.125, 0.94 },        -- #0B1320
	bgDark = { 0.020, 0.032, 0.060, 0.96 },
	bgSlot = { 0.028, 0.048, 0.086, 0.94 },
	bgTile = { 0.055, 0.092, 0.155, 0.95 },
	bgCard = { 0.038, 0.064, 0.112, 0.95 },
	bgCardHover = { 0.068, 0.110, 0.180, 0.97 },
	goldBorder = { 0.784, 0.608, 0.235, 0.90 }, -- #C89B3C
	goldBorderDim = { 0.784, 0.608, 0.235, 0.36 },
	gold = { 0.961, 0.620, 0.043, 1.0 },
	goldBright = { 0.984, 0.749, 0.141, 1.0 },
	goldBg = { 0.240, 0.165, 0.035, 0.95 },
	goldBgHover = { 0.330, 0.228, 0.050, 0.98 },
	slateBorder = { 0.255, 0.340, 0.455, 0.68 },
	slateDim = { 0.175, 0.235, 0.320, 0.72 },
	hpTrack = { 0.030, 0.070, 0.050, 0.95 },
	hpDeep = { 0.063, 0.525, 0.310, 0.95 },
	hpBright = { 0.133, 0.773, 0.369, 0.96 },
	hpSheen = { 0.450, 0.950, 0.620, 0.40 },
	deadDeep = { 0.420, 0.080, 0.100, 0.92 },
	manaTrack = { 0.024, 0.052, 0.105, 0.95 },
	manaDeep = { 0.145, 0.388, 0.922, 0.94 },
	manaBright = { 0.220, 0.741, 0.973, 0.96 },
	manaSheen = { 0.520, 0.850, 0.995, 0.42 },
	xpTrack = { 0.085, 0.118, 0.175, 0.96 },
	wardCyan = { 0.140, 0.880, 0.780, 1.0 },
	ultOrange = { 0.980, 0.460, 0.120, 1.0 },
	recallBlue = { 0.260, 0.760, 0.990, 1.0 },
	sweeperTeal = { 0.080, 0.880, 0.760, 1.0 },
	emerald = { 0.063, 0.725, 0.506, 1.0 },
	red = { 0.937, 0.267, 0.267, 1.0 },
	text = { 0.973, 0.980, 0.988, 1.0 },
	muted = { 0.600, 0.665, 0.750, 1.0 },
	cdOverlay = { 0.015, 0.025, 0.048, 0.76 },
	oomOverlay = { 0.070, 0.165, 0.390, 0.46 },
	lockOverlay = { 0.020, 0.028, 0.045, 0.78 },
}

local ITEM_MONOGRAMS = {
	boots_swift = "SB",
	infinity_core = "IC",
	rapid_coil = "RC",
	titan_plate = "TP",
	mana_reactor = "AR",
	siege_optics = "SO",
	vampiric_siphon = "NS",
	aegis_cloak = "PC",
	oracle_sweeper = "OS",
}

local CLASS_ACCENTS = {
	marksman = { 0.961, 0.620, 0.043, 1.0 },   -- Amber
	juggernaut = { 0.937, 0.267, 0.267, 1.0 }, -- Crimson/Steel
	mage = { 0.659, 0.333, 0.969, 1.0 },       -- Violet
	support = { 0.063, 0.725, 0.506, 1.0 },    -- Emerald
}

--------------------------------------------------------------------------------
-- Shared Config Loader with Safe Inline Fallback
--------------------------------------------------------------------------------
local FALLBACK_CFG = {
	dgunUnlockLevel = 4,
	dgunCooldown = 22.0,
	dgunManaCost = 400,
	wardCost = 40,
	recallChannelSeconds = 6.0,
	shopMaxSlots = 6,
	shopSellRefundRatio = 0.70,
	classOrder = { "marksman", "juggernaut", "mage", "support" },
	classes = {
		marksman = {
			id = "marksman",
			name = "Marksman",
			role = "Ranged Carry",
			statSummary = "+18% Rng, +15% Dmg, +8% Spd, -15% HP",
			abilities = {
				q = { name = "Overclock", shortLabel = "Overclock", cooldown = 10, manaCost = 140, description = "Overcharge weapons for -38% reload time for 4.5s." },
				w = { name = "Tactical Dash", shortLabel = "Dash", cooldown = 14, manaCost = 180, description = "Surge forward with +85% move speed for 2.2s." },
			},
		},
		juggernaut = {
			id = "juggernaut",
			name = "Juggernaut",
			role = "Frontline Bruiser",
			statSummary = "+35% HP, +25 HP/s, -5% Rng, -5% Spd",
			abilities = {
				q = { name = "Seismic Slam", shortLabel = "Slam", cooldown = 10, manaCost = 150, description = "Smash ground for 440 (+14%/lvl) AoE damage & 35% slow (240r)." },
				w = { name = "Iron Bastion", shortLabel = "Bastion", cooldown = 16, manaCost = 200, description = "Gain 45% damage reduction & +20% speed for 3.5s." },
			},
		},
		mage = {
			id = "mage",
			name = "Battle Mage",
			role = "Arcane Caster",
			statSummary = "+450 Mana, +18 MP/s, -18% CD, -12% HP",
			abilities = {
				q = { name = "Arcane Nova", shortLabel = "Nova", cooldown = 9, manaCost = 180, description = "Unleash a 500 (+15%/lvl) AoE plasma burst (290r)." },
				w = { name = "Phase Blink", shortLabel = "Blink", cooldown = 15, manaCost = 220, description = "Blink 260 elmos forward along facing, crossing walls." },
			},
		},
		support = {
			id = "support",
			name = "Vanguard Support",
			role = "Tactical Enchanter",
			statSummary = "+15% HP, +15 MP/s, +1 Ward, -10% Dmg",
			abilities = {
				q = { name = "Nano-Mend Pulse", shortLabel = "Mend", cooldown = 11, manaCost = 160, description = "Heal self & allied Commanders within 450r for +20% HP." },
				w = { name = "Aegis Barrier", shortLabel = "Barrier", cooldown = 16, manaCost = 200, description = "Grant self & nearby allies 35% DR & +25% speed (3.5s)." },
			},
		},
	},
	itemOrder = {
		"boots_swift", "infinity_core", "rapid_coil",
		"titan_plate", "mana_reactor", "siege_optics",
		"vampiric_siphon", "aegis_cloak", "oracle_sweeper",
	},
	items = {
		boots_swift     = { id = "boots_swift",     name = "Strider Boots",   cost = 350,  unique = true,  consumable = false, color = { 0.32, 0.78, 0.96 }, summary = "+22% Move Speed, +25% Turn Rate" },
		infinity_core   = { id = "infinity_core",   name = "Infinity Core",   cost = 1050, unique = false, consumable = false, color = { 0.96, 0.36, 0.24 }, summary = "+28% Weapon Damage" },
		rapid_coil      = { id = "rapid_coil",      name = "Rapid-Fire Coil", cost = 950,  unique = false, consumable = false, color = { 0.98, 0.76, 0.20 }, summary = "-20% Weapon Reload Time" },
		titan_plate     = { id = "titan_plate",     name = "Titan Plating",   cost = 950,  unique = false, consumable = false, color = { 0.34, 0.82, 0.44 }, summary = "+35% Max HP, +18 HP/s Regen" },
		mana_reactor    = { id = "mana_reactor",    name = "Arcane Reactor",  cost = 800,  unique = false, consumable = false, color = { 0.38, 0.56, 0.98 }, summary = "+600 Max Mana, +25 Mana/s, -18% Q/W/R CD" },
		siege_optics    = { id = "siege_optics",    name = "Sniper Optics",   cost = 1100, unique = true,  consumable = false, color = { 0.94, 0.52, 0.82 }, summary = "+20% Weapon Range, +150 Sight Radius" },
		vampiric_siphon = { id = "vampiric_siphon", name = "Nano-Siphon",     cost = 1000, unique = true,  consumable = false, color = { 0.86, 0.18, 0.38 }, summary = "+12% Weapon Damage, 15% Lifesteal" },
		aegis_cloak     = { id = "aegis_cloak",     name = "Phantom Cloak",   cost = 850,  unique = true,  consumable = false, color = { 0.62, 0.44, 0.94 }, summary = "+15% Speed, Tactical Cloak (20 Mana/s)" },
		oracle_sweeper  = { id = "oracle_sweeper",  name = "Oracle Sweeper",  cost = 100,  unique = false, consumable = true,  color = { 0.96, 0.86, 0.34 }, summary = "10s Pulse: Reveals & Destroys Enemy Wards (+30g)" },
	},
}

local SHORT_ABILITY_LABELS = {
	overclock = "Overclock",
	tactical_dash = "Dash",
	seismic_slam = "Slam",
	iron_bastion = "Bastion",
	arcane_nova = "Nova",
	phase_blink = "Blink",
	nano_mend_pulse = "Mend",
	aegis_barrier = "Barrier",
}

local CFG = FALLBACK_CFG

local function loadSharedConfig()
	local loaded
	if VFS and VFS.Include then
		local ok, res = pcall(VFS.Include, "luarules/configs/moba_champions_and_items.lua")
		if ok and type(res) == "table" then
			loaded = res
		end
	end
	if not loaded then
		CFG = FALLBACK_CFG
		return
	end

	local merged = {
		dgunUnlockLevel = tonumber(loaded.dgunUnlockLevel) or FALLBACK_CFG.dgunUnlockLevel,
		dgunCooldown = tonumber(loaded.dgunCooldown) or FALLBACK_CFG.dgunCooldown,
		dgunManaCost = tonumber(loaded.dgunManaCost) or FALLBACK_CFG.dgunManaCost,
		wardCost = tonumber(loaded.wardCost) or FALLBACK_CFG.wardCost,
		recallChannelSeconds = tonumber(loaded.recallChannelSeconds) or FALLBACK_CFG.recallChannelSeconds,
		shopMaxSlots = tonumber(loaded.shopMaxSlots) or FALLBACK_CFG.shopMaxSlots,
		shopSellRefundRatio = tonumber(loaded.shopSellRefundRatio) or FALLBACK_CFG.shopSellRefundRatio,
		classOrder = (type(loaded.classOrder) == "table" and #loaded.classOrder > 0) and loaded.classOrder or FALLBACK_CFG.classOrder,
		itemOrder = (type(loaded.itemOrder) == "table" and #loaded.itemOrder > 0) and loaded.itemOrder or FALLBACK_CFG.itemOrder,
		classes = {},
		items = {},
	}

	local opts = spGetModOptions and spGetModOptions() or {}
	if opts.moba_dgun_unlock_level then
		local ov = tonumber(opts.moba_dgun_unlock_level)
		if ov and ov >= 1 then
			merged.dgunUnlockLevel = mathFloor(ov)
		end
	end

	for id, fb in pairs(FALLBACK_CFG.classes) do
		local src = loaded.classes and loaded.classes[id]
		if type(src) == "table" then
			local qSrc = (src.abilities and src.abilities.q) or fb.abilities.q
			local wSrc = (src.abilities and src.abilities.w) or fb.abilities.w
			merged.classes[id] = {
				id = id,
				name = src.name or fb.name,
				role = src.role or fb.role,
				color = CLASS_ACCENTS[id] or src.color or { 0.85, 0.70, 0.35, 1.0 },
				statSummary = src.statSummary or fb.statSummary,
				abilities = {
					q = {
						id = qSrc.id,
						name = qSrc.name or fb.abilities.q.name,
						shortLabel = SHORT_ABILITY_LABELS[qSrc.id] or fb.abilities.q.shortLabel or qSrc.name,
						cooldown = tonumber(qSrc.cooldown) or fb.abilities.q.cooldown,
						manaCost = tonumber(qSrc.manaCost) or fb.abilities.q.manaCost,
						description = qSrc.description or fb.abilities.q.description,
					},
					w = {
						id = wSrc.id,
						name = wSrc.name or fb.abilities.w.name,
						shortLabel = SHORT_ABILITY_LABELS[wSrc.id] or fb.abilities.w.shortLabel or wSrc.name,
						cooldown = tonumber(wSrc.cooldown) or fb.abilities.w.cooldown,
						manaCost = tonumber(wSrc.manaCost) or fb.abilities.w.manaCost,
						description = wSrc.description or fb.abilities.w.description,
					},
				},
			}
		else
			local copy = {
				id = id,
				name = fb.name,
				role = fb.role,
				color = CLASS_ACCENTS[id] or { 0.85, 0.70, 0.35, 1.0 },
				statSummary = fb.statSummary,
				abilities = fb.abilities,
			}
			merged.classes[id] = copy
		end
	end

	for id, fb in pairs(FALLBACK_CFG.items) do
		local src = loaded.items and loaded.items[id]
		if type(src) == "table" then
			merged.items[id] = {
				id = id,
				name = src.name or fb.name,
				monogram = ITEM_MONOGRAMS[id] or src.shortName or stringUpper(stringSub(id, 1, 2)),
				cost = tonumber(src.cost) or fb.cost,
				unique = src.unique == true,
				consumable = src.consumable == true,
				color = src.color or fb.color,
				summary = src.summary or fb.summary,
			}
		else
			merged.items[id] = {
				id = id,
				name = fb.name,
				monogram = ITEM_MONOGRAMS[id] or stringUpper(stringSub(id, 1, 2)),
				cost = fb.cost,
				unique = fb.unique,
				consumable = fb.consumable,
				color = fb.color,
				summary = fb.summary,
			}
		end
	end
	if type(loaded.items) == "table" then
		for id, src in pairs(loaded.items) do
			if not merged.items[id] and type(src) == "table" then
				merged.items[id] = {
					id = id,
					name = src.name or id,
					monogram = ITEM_MONOGRAMS[id] or src.shortName or stringUpper(stringSub(id, 1, 2)),
					cost = tonumber(src.cost) or 0,
					unique = src.unique == true,
					consumable = src.consumable == true,
					color = src.color or { 0.55, 0.72, 0.90 },
					summary = src.summary or "",
				}
			end
		end
	end

	CFG = merged
end

--------------------------------------------------------------------------------
-- Runtime State (Grouped in Single Table to Stay Well Under Lua 5.1 Local Cap)
--------------------------------------------------------------------------------
local S = {
	vsx = 0,
	vsy = 0,
	s = 1.0,
	mobaEnabled = false,
	replaceGrid = false,
	elapsed = 0,
	gridCheckAccum = 0,
	startTimer = nil,
	cachedComID = nil,
	cachedComTeam = -1,
	lastMaxHp = 3000,
	pickerCollapsed = false,
	optimisticClass = nil,
	lockFlashUntil = 0,
	pendingCmd = nil,
	tileFlash = {},
	localToastText = "",
	localToastUntil = 0,
	localToastCol = nil,
	lastSyncedFeedbackFrame = -1,
	syncedToastText = "",
	syncedToastUntil = 0,
	-- Hitbox layout cache (rebuilt each frame in DrawScreen)
	dock = { 0, 0, 0, 0 },
	tiles = {},
	itemSlots = {},
	shopBtn = nil,
	pickerBox = nil,
	pickerCards = {},
	pickerToggleBtn = nil,
	-- Cached live values for click/hotkey handlers
	isSpec = false,
	myTeamID = -1,
	classId = "",
	level = 1,
	inFountain = false,
	items = {},
	mana = 0,
	gold = 0,
}

--------------------------------------------------------------------------------
-- Helpers & RulesParam Readers
--------------------------------------------------------------------------------
local function isMobaMode()
	local opts = spGetModOptions and spGetModOptions() or {}
	return tostring(opts.moba_mode or "") == "1"
end

local function shouldReplaceBuildGrid()
	local opts = spGetModOptions and spGetModOptions() or {}
	if tostring(opts.moba_mode or "") ~= "1" then
		return false
	end
	return tostring(opts.moba_commander_mode or "hero_only") ~= "standard"
end

local function removeBarWidgets(names)
	if not widgetHandler or type(names) ~= "table" then
		return
	end
	local nameSet = {}
	for i = 1, #names do
		nameSet[names[i]] = true
	end
	local foundSet = {}
	if type(widgetHandler.widgets) == "table" and widgetHandler.RemoveWidget then
		local toRemove = {}
		for i = 1, #widgetHandler.widgets do
			local w = widgetHandler.widgets[i]
			local wName = w and w.whInfo and w.whInfo.name
			if wName and nameSet[wName] then
				toRemove[#toRemove + 1] = w
				foundSet[wName] = true
			end
		end
		for i = 1, #toRemove do
			pcall(widgetHandler.RemoveWidget, widgetHandler, toRemove[i])
		end
	end
	if widgetHandler.DisableWidgetRaw then
		for i = 1, #names do
			local nm = names[i]
			if not foundSet[nm] then
				pcall(widgetHandler.DisableWidgetRaw, widgetHandler, nm)
			end
		end
	end
end

local function cleanupBarWidgets()
	if not S.mobaEnabled then
		return
	end
	local targets = {
		"Factionpicker",
		"Info",
	}
	if Game and Game.startPosType == 0 then
		targets[#targets + 1] = "Pregame UI"
		targets[#targets + 1] = "Pregame Queue"
	end
	if S.replaceGrid then
		targets[#targets + 1] = "Grid menu"
		targets[#targets + 1] = "Build menu"
	end
	removeBarWidgets(targets)
end

local function teamNumParam(teamID, key, defaultVal)
	if not teamID or teamID < 0 then
		return defaultVal or 0
	end
	local v = spGetTeamRulesParam(teamID, key)
	if v == nil then
		return defaultVal or 0
	end
	return tonumber(v) or (defaultVal or 0)
end

local function teamStrParam(teamID, key)
	if not teamID or teamID < 0 then
		return ""
	end
	local v = spGetTeamRulesParam(teamID, key)
	if type(v) == "string" then
		return v
	end
	return ""
end

local function parseItemsList(raw)
	local out = {}
	if type(raw) ~= "string" or raw == "" then
		return out
	end
	for token in stringGmatch(raw, "([^,]+)") do
		local trimmed = token:match("^%s*(.-)%s*$")
		if trimmed and trimmed ~= "" then
			out[#out + 1] = trimmed
		end
	end
	return out
end

local function isCommanderDef(udid)
	local ud = udid and UnitDefs and UnitDefs[udid]
	local cp = ud and ud.customParams
	if not cp then
		return false
	end
	return cp.iscommander == "1" or cp.iscommander == true or cp.iscommander == 1
end

local function findLivingCommander(teamID)
	if not teamID or teamID < 0 then
		return nil
	end
	local cid = S.cachedComID
	if cid and S.cachedComTeam == teamID and spValidUnitID(cid) and not spGetUnitIsDead(cid) and spGetUnitTeam(cid) == teamID then
		return cid
	end
	S.cachedComID = nil
	S.cachedComTeam = teamID
	local units = spGetTeamUnits and spGetTeamUnits(teamID)
	if not units then
		return nil
	end
	for i = 1, #units do
		local uid = units[i]
		if uid and not spGetUnitIsDead(uid) then
			local udid = spGetUnitDefID(uid)
			if isCommanderDef(udid) then
				S.cachedComID = uid
				return uid
			end
		end
	end
	return nil
end

local function ensureCommanderSelected(teamID)
	local comID = findLivingCommander(teamID)
	if not comID then
		return nil
	end
	local sel = spGetSelectedUnits and spGetSelectedUnits() or {}
	local hasCom = false
	for i = 1, #sel do
		if sel[i] == comID then
			hasCom = true
			break
		end
	end
	if not hasCom and spSelectUnitArray then
		spSelectUnitArray({ comID })
	end
	return comID
end

local function getNowSec()
	if S.startTimer then
		return spDiffTimers(spGetTimer(), S.startTimer)
	end
	return (spGetGameFrame() or 0) / SIM_FPS
end

local function pointInRect(mx, my, r)
	return r and mx >= r[1] and mx <= r[3] and my >= r[2] and my <= r[4]
end

local function formatGold(val)
	if val >= 10000 then
		return stringFormat("%.1fk", val / 1000) .. "g"
	end
	return tostring(val) .. "g"
end

--------------------------------------------------------------------------------
-- Ability & Command Triggers
--------------------------------------------------------------------------------
local function showLocalToast(text, durationSec, col)
	S.localToastText = tostring(text or "")
	S.localToastUntil = getNowSec() + (durationSec or 2.2)
	S.localToastCol = col
end

local function flashTile(slotKey)
	S.tileFlash[slotKey] = getNowSec() + 0.25
end

local function isWardActiveCmd(wardDefID)
	local _, activeCmdID, _, activeCmdName = spGetActiveCommand()
	return (wardDefID and activeCmdID == -wardDefID) or (activeCmdName == "buildunit_zzz_moba_ward")
end

local function isDgunActiveCmd()
	local _, activeCmdID, _, activeCmdName = spGetActiveCommand()
	return (CMD and CMD.MANUALFIRE and activeCmdID == CMD.MANUALFIRE)
		or (CMD and CMD.DGUN and activeCmdID == CMD.DGUN)
		or activeCmdID == 105
		or activeCmdName == "manualfire"
		or activeCmdName == "dgun"
end

local function tryActivatePendingCmd()
	local pend = S.pendingCmd
	if not pend then
		return false
	end
	if S.isSpec or S.myTeamID < 0 then
		S.pendingCmd = nil
		return false
	end

	pend.tries = (pend.tries or 1) - 1
	local comID = ensureCommanderSelected(S.myTeamID)
	if not comID then
		if pend.tries <= 0 then
			S.pendingCmd = nil
		end
		return false
	end

	if pend.kind == "ward" then
		local wardDef = UnitDefNames and UnitDefNames["zzz_moba_ward"]
		local wardDefID = wardDef and wardDef.id
		if wardDefID then
			spSetActiveCommand("buildunit_zzz_moba_ward")
			if isWardActiveCmd(wardDefID) then
				S.pendingCmd = nil
				return true
			end
			if spGetCmdDescIndex then
				local idx = spGetCmdDescIndex(-wardDefID)
				if idx then
					spSetActiveCommand(idx)
				end
			end
			if isWardActiveCmd(wardDefID) then
				S.pendingCmd = nil
				return true
			end
		end
	elseif pend.kind == "dgun" then
		local unlockLvl = CFG.dgunUnlockLevel or 4
		if S.level < unlockLvl then
			S.lockFlashUntil = getNowSec() + 0.65
			showLocalToast("D-Gun unlocks at Level " .. tostring(unlockLvl) .. "!", 2.2, C.red)
			S.pendingCmd = nil
			return false
		end
		if spGetCmdDescIndex then
			local primaryId = (CMD and (CMD.MANUALFIRE or CMD.DGUN)) or 105
			local idx = spGetCmdDescIndex(primaryId)
			if idx then
				spSetActiveCommand(idx)
			end
			if isDgunActiveCmd() then
				S.pendingCmd = nil
				return true
			end
			if CMD and CMD.DGUN and CMD.DGUN ~= primaryId then
				local idx2 = spGetCmdDescIndex(CMD.DGUN)
				if idx2 then
					spSetActiveCommand(idx2)
				end
				if isDgunActiveCmd() then
					S.pendingCmd = nil
					return true
				end
			end
		end
		spSetActiveCommand("manualfire")
		if isDgunActiveCmd() then
			S.pendingCmd = nil
			return true
		end
		spSetActiveCommand("dgun")
		if isDgunActiveCmd() then
			S.pendingCmd = nil
			return true
		end
	end

	if pend.tries <= 0 then
		S.pendingCmd = nil
	end
	return false
end

local function triggerAbility(slotKey)
	if S.myTeamID < 0 then
		S.isSpec = select(1, spGetSpectatingState()) == true
		S.myTeamID = (spGetMyTeamID and spGetMyTeamID()) or -1
	end
	if S.isSpec or S.myTeamID < 0 then
		return false
	end

	flashTile(slotKey)

	if slotKey == "Q" then
		if S.classId == "" then
			S.pickerCollapsed = false
			showLocalToast("Pick a Champion Class first!", 2.2, C.goldBright)
			return true
		end
		spSendLuaRulesMsg("moba_cast_q")
		return true
	elseif slotKey == "W" then
		if S.classId == "" then
			S.pickerCollapsed = false
			showLocalToast("Pick a Champion Class first!", 2.2, C.goldBright)
			return true
		end
		spSendLuaRulesMsg("moba_cast_w")
		return true
	elseif slotKey == "B" then
		spSendLuaRulesMsg("moba_cast_recall")
		return true
	elseif slotKey == "E" then
		if not findLivingCommander(S.myTeamID) then
			showLocalToast("Commander is respawning!", 2.0, C.red)
			return true
		end
		S.pendingCmd = { kind = "ward", tries = 6 }
		tryActivatePendingCmd()
		return true
	elseif slotKey == "R" then
		local unlockLvl = CFG.dgunUnlockLevel or 4
		if S.level < unlockLvl then
			S.lockFlashUntil = getNowSec() + 0.65
			showLocalToast("D-Gun unlocks at Level " .. tostring(unlockLvl) .. "!", 2.2, C.red)
			return true
		end
		if not findLivingCommander(S.myTeamID) then
			showLocalToast("Commander is respawning!", 2.0, C.red)
			return true
		end
		S.pendingCmd = { kind = "dgun", tries = 6 }
		tryActivatePendingCmd()
		return true
	end
	return false
end

--------------------------------------------------------------------------------
-- OpenGL Primitives & Geometric Ability Vector Icons
--------------------------------------------------------------------------------
local UI = {}

function UI.setCol(c, alphaOverride)
	glColor(c[1], c[2], c[3], alphaOverride or c[4] or 1.0)
end

local function chamferVerts(x1, y1, x2, y2, cutBL, cutBR, cutTL, cutTR)
	glVertex(x1 + cutBL, y1)
	glVertex(x2 - cutBR, y1)
	if cutBR > 0 then glVertex(x2, y1 + cutBR) end
	glVertex(x2, y2 - cutTR)
	if cutTR > 0 then glVertex(x2 - cutTR, y2) end
	glVertex(x1 + cutTL, y2)
	if cutTL > 0 then glVertex(x1, y2 - cutTL) end
	if cutBL > 0 then glVertex(x1, y1 + cutBL) end
end

function UI.chamferBox(x1, y1, x2, y2, cutBL, cutBR, cutTL, cutTR, fillCol, borderCol, lineW)
	cutBL = cutBL or 0
	cutBR = cutBR or 0
	cutTL = cutTL or 0
	cutTR = cutTR or 0
	if fillCol then
		UI.setCol(fillCol)
		glBeginEnd(GL_POLYGON, chamferVerts, x1, y1, x2, y2, cutBL, cutBR, cutTL, cutTR)
	end
	if borderCol then
		UI.setCol(borderCol)
		glLineWidth(lineW or 1)
		glBeginEnd(GL_LINE_LOOP, chamferVerts, x1, y1, x2, y2, cutBL, cutBR, cutTL, cutTR)
		glLineWidth(1)
	end
end

function UI.gradH(x1, y1, x2, y2, leftCol, rightCol)
	glBeginEnd(GL_QUADS, function()
		glColor(leftCol[1], leftCol[2], leftCol[3], leftCol[4] or 1)
		glVertex(x1, y1)
		glVertex(x1, y2)
		glColor(rightCol[1], rightCol[2], rightCol[3], rightCol[4] or 1)
		glVertex(x2, y2)
		glVertex(x2, y1)
	end)
end

function UI.gradV(x1, y1, x2, y2, botCol, topCol)
	glBeginEnd(GL_QUADS, function()
		glColor(botCol[1], botCol[2], botCol[3], botCol[4] or 1)
		glVertex(x1, y1)
		glVertex(x2, y1)
		glColor(topCol[1], topCol[2], topCol[3], topCol[4] or 1)
		glVertex(x2, y2)
		glVertex(x1, y2)
	end)
end

function UI.diamond(cx, cy, r, fillCol, borderCol, lineW)
	if fillCol then
		UI.setCol(fillCol)
		glBeginEnd(GL_QUADS, function()
			glVertex(cx, cy + r)
			glVertex(cx + r, cy)
			glVertex(cx, cy - r)
			glVertex(cx - r, cy)
		end)
	end
	if borderCol then
		UI.setCol(borderCol)
		glLineWidth(lineW or 1)
		glBeginEnd(GL_LINE_LOOP, function()
			glVertex(cx, cy + r)
			glVertex(cx + r, cy)
			glVertex(cx, cy - r)
			glVertex(cx - r, cy)
		end)
		glLineWidth(1)
	end
end

function UI.hex(cx, cy, r, fillCol, borderCol, lineW)
	local function hexVerts()
		for i = 0, 5 do
			local a = mathPi / 6 + i * (mathPi / 3)
			glVertex(cx + mathCos(a) * r, cy + mathSin(a) * r)
		end
	end
	if fillCol then
		UI.setCol(fillCol)
		glBeginEnd(GL_POLYGON, hexVerts)
	end
	if borderCol then
		UI.setCol(borderCol)
		glLineWidth(lineW or 1.2)
		glBeginEnd(GL_LINE_LOOP, hexVerts)
		glLineWidth(1)
	end
end

function UI.circle(cx, cy, r, segs, fillCol, borderCol, lineW)
	local n = segs or 18
	if fillCol then
		UI.setCol(fillCol)
		glBeginEnd(GL_TRIANGLE_FAN, function()
			glVertex(cx, cy)
			for i = 0, n do
				local a = (i / n) * mathPi * 2
				glVertex(cx + mathCos(a) * r, cy + mathSin(a) * r)
			end
		end)
	end
	if borderCol then
		UI.setCol(borderCol)
		glLineWidth(lineW or 1.2)
		glBeginEnd(GL_LINE_LOOP, function()
			for i = 0, n - 1 do
				local a = (i / n) * mathPi * 2
				glVertex(cx + mathCos(a) * r, cy + mathSin(a) * r)
			end
		end)
		glLineWidth(1)
	end
end

function UI.drawClassEmblem(cx, cy, r, classId, col)
	if classId == "marksman" then
		-- Crosshair reticle
		UI.circle(cx, cy, r * 0.62, 16, nil, col, 1.8)
		UI.setCol(col)
		glLineWidth(1.6)
		glBeginEnd(GL_LINES, function()
			glVertex(cx - r * 0.92, cy); glVertex(cx - r * 0.30, cy)
			glVertex(cx + r * 0.30, cy); glVertex(cx + r * 0.92, cy)
			glVertex(cx, cy - r * 0.92); glVertex(cx, cy - r * 0.30)
			glVertex(cx, cy + r * 0.30); glVertex(cx, cy + r * 0.92)
		end)
		glLineWidth(1)
		UI.diamond(cx, cy, r * 0.22, C.text, nil)
	elseif classId == "juggernaut" then
		-- Armored hex shield
		UI.setCol({ col[1], col[2], col[3], 0.32 })
		glBeginEnd(GL_POLYGON, function()
			glVertex(cx, cy + r * 0.85)
			glVertex(cx + r * 0.72, cy + r * 0.48)
			glVertex(cx + r * 0.58, cy - r * 0.32)
			glVertex(cx, cy - r * 0.88)
			glVertex(cx - r * 0.58, cy - r * 0.32)
			glVertex(cx - r * 0.72, cy + r * 0.48)
		end)
		UI.setCol(col)
		glLineWidth(1.9)
		glBeginEnd(GL_LINE_LOOP, function()
			glVertex(cx, cy + r * 0.85)
			glVertex(cx + r * 0.72, cy + r * 0.48)
			glVertex(cx + r * 0.58, cy - r * 0.32)
			glVertex(cx, cy - r * 0.88)
			glVertex(cx - r * 0.58, cy - r * 0.32)
			glVertex(cx - r * 0.72, cy + r * 0.48)
		end)
		glBeginEnd(GL_LINES, function()
			glVertex(cx, cy + r * 0.65); glVertex(cx, cy - r * 0.65)
			glVertex(cx - r * 0.44, cy + r * 0.16); glVertex(cx + r * 0.44, cy + r * 0.16)
		end)
		glLineWidth(1)
	elseif classId == "mage" then
		-- 4-point arcane star + inner diamond
		UI.setCol(col)
		glBeginEnd(GL_TRIANGLES, function()
			glVertex(cx, cy + r * 0.95); glVertex(cx + r * 0.24, cy + r * 0.20); glVertex(cx - r * 0.24, cy + r * 0.20)
			glVertex(cx, cy - r * 0.95); glVertex(cx - r * 0.24, cy - r * 0.20); glVertex(cx + r * 0.24, cy - r * 0.20)
			glVertex(cx + r * 0.95, cy); glVertex(cx + r * 0.20, cy - r * 0.24); glVertex(cx + r * 0.20, cy + r * 0.24)
			glVertex(cx - r * 0.95, cy); glVertex(cx - r * 0.20, cy + r * 0.24); glVertex(cx - r * 0.20, cy - r * 0.24)
		end)
		UI.diamond(cx, cy, r * 0.34, C.text, col, 1.2)
	elseif classId == "support" then
		-- Radiant medical/aegis cross inside halo
		UI.circle(cx, cy, r * 0.82, 16, nil, { col[1], col[2], col[3], 0.65 }, 1.4)
		UI.setCol(col)
		glRect(cx - r * 0.22, cy - r * 0.65, cx + r * 0.22, cy + r * 0.65)
		glRect(cx - r * 0.65, cy - r * 0.22, cx + r * 0.65, cy + r * 0.22)
		UI.diamond(cx, cy, r * 0.20, C.text, nil)
	else
		UI.setCol(C.goldBright)
		glText("?", cx, cy, r * 1.45, "cvo")
	end
end

function UI.drawAbilityIcon(key, cx, cy, r, classId, accentCol)
	if key == "Q" then
		if classId == "marksman" then
			-- Overclock: double rapid chevrons + target reticle
			UI.circle(cx, cy, r * 0.72, 16, nil, { accentCol[1], accentCol[2], accentCol[3], 0.55 }, 1.4)
			UI.setCol(accentCol)
			glLineWidth(2.2)
			glBeginEnd(GL_LINE_STRIP, function()
				glVertex(cx - r * 0.48, cy - r * 0.44)
				glVertex(cx - r * 0.04, cy)
				glVertex(cx - r * 0.48, cy + r * 0.44)
			end)
			glBeginEnd(GL_LINE_STRIP, function()
				glVertex(cx + r * 0.02, cy - r * 0.44)
				glVertex(cx + r * 0.46, cy)
				glVertex(cx + r * 0.02, cy + r * 0.44)
			end)
			glLineWidth(1)
		elseif classId == "juggernaut" then
			-- Seismic Slam: shockwave rings + impact core
			UI.circle(cx, cy, r * 0.84, 18, nil, { accentCol[1], accentCol[2], accentCol[3], 0.50 }, 1.4)
			UI.circle(cx, cy, r * 0.52, 16, nil, accentCol, 1.8)
			UI.diamond(cx, cy, r * 0.30, C.goldBright, accentCol, 1.2)
		elseif classId == "mage" then
			-- Arcane Nova: starburst + core
			UI.circle(cx, cy, r * 0.64, 16, { accentCol[1], accentCol[2], accentCol[3], 0.26 }, accentCol, 1.5)
			UI.drawClassEmblem(cx, cy, r * 0.92, "mage", accentCol)
		elseif classId == "support" then
			-- Nano-Mend Pulse: heal cross + outer ring
			UI.drawClassEmblem(cx, cy, r * 0.90, "support", accentCol)
		else
			UI.diamond(cx, cy, r * 0.58, { 0.35, 0.45, 0.60, 0.35 }, C.slateBorder, 1.6)
		end
	elseif key == "W" then
		if classId == "marksman" then
			-- Tactical Dash: forward speed arrow + slipstreams
			UI.setCol(accentCol)
			glBeginEnd(GL_TRIANGLES, function()
				glVertex(cx + r * 0.82, cy)
				glVertex(cx + r * 0.06, cy + r * 0.56)
				glVertex(cx + r * 0.06, cy - r * 0.56)
			end)
			glLineWidth(2.2)
			glBeginEnd(GL_LINES, function()
				glVertex(cx - r * 0.80, cy); glVertex(cx + r * 0.14, cy)
				glVertex(cx - r * 0.64, cy + r * 0.34); glVertex(cx - r * 0.10, cy + r * 0.34)
				glVertex(cx - r * 0.64, cy - r * 0.34); glVertex(cx - r * 0.10, cy - r * 0.34)
			end)
			glLineWidth(1)
		elseif classId == "juggernaut" then
			UI.drawClassEmblem(cx, cy, r * 0.92, "juggernaut", accentCol)
		elseif classId == "mage" then
			-- Phase Blink: ghost diamond + solid diamond + warp line
			UI.diamond(cx - r * 0.42, cy - r * 0.20, r * 0.34, { accentCol[1], accentCol[2], accentCol[3], 0.25 }, { accentCol[1], accentCol[2], accentCol[3], 0.65 }, 1.2)
			UI.setCol(C.manaBright)
			glLineWidth(1.8)
			glBeginEnd(GL_LINES, function()
				glVertex(cx - r * 0.24, cy - r * 0.10)
				glVertex(cx + r * 0.30, cy + r * 0.18)
			end)
			glLineWidth(1)
			UI.diamond(cx + r * 0.38, cy + r * 0.22, r * 0.44, accentCol, C.text, 1.4)
		elseif classId == "support" then
			-- Aegis Barrier: protective dome + chevron
			UI.hex(cx, cy, r * 0.78, { accentCol[1], accentCol[2], accentCol[3], 0.24 }, accentCol, 1.8)
			UI.hex(cx, cy, r * 0.44, nil, C.goldBright, 1.4)
		else
			UI.diamond(cx, cy, r * 0.54, { 0.30, 0.42, 0.58, 0.35 }, C.slateBorder, 1.5)
		end
	elseif key == "E" then
		-- Stealth Ward: glowing cyan eye / sentinel beacon
		UI.setCol({ C.wardCyan[1], C.wardCyan[2], C.wardCyan[3], 0.24 })
		glBeginEnd(GL_POLYGON, function()
			glVertex(cx - r * 0.88, cy)
			glVertex(cx - r * 0.38, cy + r * 0.48)
			glVertex(cx + r * 0.38, cy + r * 0.48)
			glVertex(cx + r * 0.88, cy)
			glVertex(cx + r * 0.38, cy - r * 0.48)
			glVertex(cx - r * 0.38, cy - r * 0.48)
		end)
		UI.setCol(C.wardCyan)
		glLineWidth(1.8)
		glBeginEnd(GL_LINE_LOOP, function()
			glVertex(cx - r * 0.88, cy)
			glVertex(cx - r * 0.38, cy + r * 0.48)
			glVertex(cx + r * 0.38, cy + r * 0.48)
			glVertex(cx + r * 0.88, cy)
			glVertex(cx + r * 0.38, cy - r * 0.48)
			glVertex(cx - r * 0.38, cy - r * 0.48)
		end)
		glLineWidth(1)
		UI.circle(cx, cy, r * 0.32, 14, C.wardCyan, C.text, 1.1)
		UI.diamond(cx, cy, r * 0.13, C.bgDark, nil)
	elseif key == "R" then
		-- D-Gun Ultimate: glowing plasma disintegrator orb + energy rays
		UI.circle(cx, cy, r * 0.78, 18, { C.ultOrange[1], C.ultOrange[2], C.ultOrange[3], 0.28 }, C.goldBright, 1.6)
		UI.circle(cx, cy, r * 0.46, 16, C.ultOrange, nil)
		UI.circle(cx, cy, r * 0.22, 12, { 1.0, 0.96, 0.82, 0.98 }, nil)
		UI.setCol(C.goldBright)
		glLineWidth(1.6)
		glBeginEnd(GL_LINES, function()
			glVertex(cx - r * 0.92, cy); glVertex(cx - r * 0.56, cy)
			glVertex(cx + r * 0.56, cy); glVertex(cx + r * 0.92, cy)
			glVertex(cx, cy - r * 0.92); glVertex(cx, cy - r * 0.56)
			glVertex(cx, cy + r * 0.56); glVertex(cx, cy + r * 0.92)
		end)
		glLineWidth(1)
	elseif key == "B" then
		-- Recall: swirling Hextech portal rings + upward teleport arrow
		UI.circle(cx, cy, r * 0.78, 18, { C.recallBlue[1], C.recallBlue[2], C.recallBlue[3], 0.18 }, C.recallBlue, 1.6)
		UI.circle(cx, cy, r * 0.46, 14, nil, C.goldBright, 1.3)
		UI.setCol(C.text)
		glLineWidth(2.0)
		glBeginEnd(GL_LINE_STRIP, function()
			glVertex(cx - r * 0.34, cy - r * 0.08)
			glVertex(cx, cy + r * 0.36)
			glVertex(cx + r * 0.34, cy - r * 0.08)
		end)
		glBeginEnd(GL_LINES, function()
			glVertex(cx, cy - r * 0.44)
			glVertex(cx, cy + r * 0.32)
		end)
		glLineWidth(1)
	end
end

function UI.drawPadlock(cx, cy, r)
	-- Shackle
	UI.setCol(C.goldBright, 0.90)
	glLineWidth(1.8)
	glBeginEnd(GL_LINE_STRIP, function()
		glVertex(cx - r * 0.38, cy + r * 0.05)
		glVertex(cx - r * 0.38, cy + r * 0.55)
		glVertex(cx - r * 0.18, cy + r * 0.75)
		glVertex(cx + r * 0.18, cy + r * 0.75)
		glVertex(cx + r * 0.38, cy + r * 0.55)
		glVertex(cx + r * 0.38, cy + r * 0.05)
	end)
	glLineWidth(1)
	-- Body
	UI.chamferBox(cx - r * 0.56, cy - r * 0.62, cx + r * 0.56, cy + r * 0.10, 2, 2, 1, 1, C.goldBg, C.goldBright, 1.2)
	UI.diamond(cx, cy - r * 0.26, r * 0.14, C.goldBright, nil)
end

--------------------------------------------------------------------------------
-- Tooltip Renderer
--------------------------------------------------------------------------------
local function drawTooltipCard(anchorX, anchorY, title, badge, costStr, costCol, lines, footer, footerCol, s)
	local tipW = 286 * s
	local lineH = 13.5 * s
	local hasFooter = footer and footer ~= ""
	local tipH = (38 + #lines * 13.5 + (hasFooter and 18 or 6)) * s
	local x1 = mathMax(12 * s, mathMin(S.vsx - tipW - 12 * s, anchorX - tipW * 0.5))
	local y1 = anchorY
	local x2 = x1 + tipW
	local y2 = y1 + tipH

	UI.chamferBox(x1, y1, x2, y2, 6 * s, 6 * s, 6 * s, 6 * s, C.bgDark, C.goldBorder, 1.4)
	UI.setCol(C.goldBorder, 0.35)
	glRect(x1 + 8 * s, y2 - 24 * s, x2 - 8 * s, y2 - 23 * s)

	-- Title & Cost header
	UI.setCol(C.text)
	glText(title, x1 + 10 * s, y2 - 13 * s, 10.5 * s, "vo")
	if badge and badge ~= "" then
		UI.setCol(C.goldBright)
		glText(badge, x1 + 10 * s + #title * 5.6 * s + 10 * s, y2 - 13 * s, 8.2 * s, "vo")
	end
	if costStr and costStr ~= "" then
		UI.setCol(costCol or C.manaBright)
		glText(costStr, x2 - 10 * s, y2 - 13 * s, 8.8 * s, "rvo")
	end

	-- Body lines
	local ly = y2 - 34 * s
	for i = 1, #lines do
		UI.setCol(C.muted)
		glText(lines[i], x1 + 10 * s, ly, 8.6 * s, "vo")
		ly = ly - lineH
	end

	if hasFooter then
		UI.setCol(footerCol or C.goldBright)
		glText(footer, x1 + 10 * s, y1 + 10 * s, 8.2 * s, "vo")
	end
end

local function wrapText(str, maxChars)
	local out = {}
	if not str or str == "" then
		return out
	end
	local cur = ""
	for word in stringGmatch(str, "%S+") do
		if cur == "" then
			cur = word
		elseif #cur + 1 + #word <= maxChars then
			cur = cur .. " " .. word
		else
			out[#out + 1] = cur
			cur = word
		end
	end
	if cur ~= "" then
		out[#out + 1] = cur
	end
	return out
end

--------------------------------------------------------------------------------
-- Geometry & Lifecycle
--------------------------------------------------------------------------------
local function updateGeometry()
	S.vsx, S.vsy = spGetViewGeometry()
	if not S.vsx or not S.vsy or S.vsx <= 0 or S.vsy <= 0 then
		S.s = 1.0
		return
	end
	S.s = mathMax(0.75, mathMin(1.45, S.vsy / 720))
end

local MOBA_KEYBIND_SPECS = {
	{ key = "q", sc = "sc_q", action = "moba_ability_q", slot = "Q" },
	{ key = "w", sc = "sc_w", action = "moba_ability_w", slot = "W" },
	{ key = "e", sc = "sc_e", action = "moba_ability_e", slot = "E" },
	{ key = "r", sc = "sc_r", action = "moba_ability_r", slot = "R" },
	{ key = "b", sc = "sc_b", action = "moba_ability_b", slot = "B" },
	{ key = "p", sc = "sc_p", action = "moba_shop_toggle", slot = "P" },
}

local function canFireMobaAction()
	if not S.mobaEnabled or S.isSpec then
		return false
	end
	if spIsGUIHidden and spIsGUIHidden() then
		return false
	end
	if spIsUserWriting and spIsUserWriting() then
		return false
	end
	if WG and WG.chat and WG.chat.isInputActive and WG.chat.isInputActive() then
		return false
	end
	return true
end

local function registerMobaActions(selfWidget)
	if S.actionsRegistered or not widgetHandler then
		return
	end
	local ah = widgetHandler.actionHandler
	for i = 1, #MOBA_KEYBIND_SPECS do
		local spec = MOBA_KEYBIND_SPECS[i]
		local handler = function()
			if not canFireMobaAction() then
				return false
			end
			if spec.slot == "P" then
				if WG and WG.MobaShop and WG.MobaShop.toggle then
					WG.MobaShop.toggle()
					return true
				end
				return false
			end
			return triggerAbility(spec.slot)
		end
		if ah and ah.AddAction then
			pcall(ah.AddAction, ah, selfWidget, spec.action, handler, nil, "p")
		elseif widgetHandler.AddAction then
			pcall(widgetHandler.AddAction, widgetHandler, spec.action, handler, nil, "p")
		end
	end
	S.actionsRegistered = true
end

local function unregisterMobaActions(selfWidget)
	if not S.actionsRegistered or not widgetHandler then
		return
	end
	local ah = widgetHandler.actionHandler
	for i = 1, #MOBA_KEYBIND_SPECS do
		local spec = MOBA_KEYBIND_SPECS[i]
		if ah and ah.RemoveAction then
			pcall(ah.RemoveAction, ah, selfWidget, spec.action, "p")
		elseif widgetHandler.RemoveAction then
			pcall(widgetHandler.RemoveAction, widgetHandler, spec.action, "p")
		end
	end
	S.actionsRegistered = false
end

local function applyMobaKeybinds()
	if not S.mobaEnabled or not Spring.SendCommands then
		return
	end
	local nowSec = getNowSec()
	if S.lastBindApplySec and (nowSec - S.lastBindApplySec) < 0.75 then
		return
	end
	S.lastBindApplySec = nowSec
	local cmds = {}
	for i = 1, #MOBA_KEYBIND_SPECS do
		local spec = MOBA_KEYBIND_SPECS[i]
		cmds[#cmds + 1] = "unbindkeyset " .. spec.sc
		cmds[#cmds + 1] = "unbindkeyset " .. spec.key
		cmds[#cmds + 1] = "bind " .. spec.sc .. " " .. spec.action
		cmds[#cmds + 1] = "bind " .. spec.key .. " " .. spec.action
	end
	pcall(Spring.SendCommands, cmds)
	S.bindsApplied = true
end

function widget:Initialize()
	if not isMobaMode() then
		widgetHandler:RemoveWidget(self)
		return
	end
	S.mobaEnabled = true
	S.replaceGrid = shouldReplaceBuildGrid()
	S.elapsed = 0
	S.gridCheckAccum = 0
	S.startTimer = spGetTimer()
	S.actionsRegistered = false
	S.bindsApplied = false
	S.lastBindApplySec = -10
	loadSharedConfig()
	updateGeometry()
	cleanupBarWidgets()
	registerMobaActions(self)
	applyMobaKeybinds()

	WG.MobaActionBar = {
		GetPosition = function()
			return { S.dock[1], S.dock[2], S.dock[3], S.dock[4] }
		end,
	}
end

function widget:Shutdown()
	unregisterMobaActions(self)
	if S.bindsApplied and Spring.SendCommands then
		S.bindsApplied = false
		pcall(Spring.SendCommands, "keyreload")
	end
	if WG and WG.MobaActionBar then
		WG.MobaActionBar = nil
	end
end

function widget:KeyBindingsChanged()
	if S.mobaEnabled then
		applyMobaKeybinds()
	end
end

function widget:GameStart()
	if S.mobaEnabled then
		cleanupBarWidgets()
		S.lastBindApplySec = -10
		applyMobaKeybinds()
		S.elapsed = mathMin(S.elapsed, 8.0)
	end
end

function widget:ViewResize()
	updateGeometry()
end

function widget:Update(dt)
	if not S.mobaEnabled then
		return
	end
	if S.pendingCmd then
		tryActivatePendingCmd()
	end
	local step = dt or 0
	S.elapsed = S.elapsed + step
	local curFrame = (spGetGameFrame and spGetGameFrame()) or 0
	if S.elapsed <= 12.5 or curFrame <= 0 then
		S.gridCheckAccum = S.gridCheckAccum + step
		if S.gridCheckAccum >= 0.5 then
			S.gridCheckAccum = 0
			cleanupBarWidgets()
		end
	end
end

--------------------------------------------------------------------------------
-- Modular Section Renderers (Keeps Every Function Well Under Lua 5.1 Local Cap)
--------------------------------------------------------------------------------
function UI.drawVitalsSection(ctx)
	local s = ctx.s
	local dockX1, dockY1, dockY2 = ctx.dockX1, ctx.dockY1, ctx.dockY2
	local cls, classCol = ctx.cls, ctx.classCol

	local crestX = dockX1 + 36 * s
	local crestY = dockY1 + 50 * s
	local crestR = 23 * s
	local crestFill = cls and { classCol[1] * 0.24, classCol[2] * 0.24, classCol[3] * 0.24, 0.96 } or C.bgDark
	UI.hex(crestX, crestY, crestR, crestFill, C.goldBorder, 1.8)
	UI.hex(crestX, crestY, crestR - 3.2 * s, nil, { classCol[1], classCol[2], classCol[3], 0.80 }, 1.1)
	UI.drawClassEmblem(crestX, crestY, crestR * 0.56, ctx.classId, cls and classCol or C.goldBright)

	-- Level Pill overlapping bottom of crest
	local lvlW, lvlH = 38 * s, 16 * s
	UI.chamferBox(crestX - lvlW * 0.5, dockY1 + 11 * s, crestX + lvlW * 0.5, dockY1 + 11 * s + lvlH, 3 * s, 3 * s, 3 * s, 3 * s, C.goldBg, C.goldBright, 1.2)
	UI.setCol(C.goldBright)
	glText("Lv " .. tostring(ctx.level), crestX, dockY1 + 11 * s + lvlH * 0.5, 8.6 * s, "cvo")

	-- Right side of Section 1: Class Name + HP / Mana / XP
	local bx1 = dockX1 + 66 * s
	local bx2 = ctx.sec1Right - 10 * s
	local bw = bx2 - bx1

	local classLabel = cls and stringUpper(cls.name) or (ctx.isSpec and "SPECTATING" or "PICK CLASS")
	UI.setCol(cls and classCol or C.goldBright, cls and 0.96 or (0.72 + 0.28 * ctx.pulse))
	glText(classLabel, bx1, dockY2 - 14 * s, 8.8 * s, "vo")
	if ctx.inFountain then
		UI.setCol(C.emerald)
		glText("FOUNTAIN", bx2, dockY2 - 14 * s, 7.2 * s, "rvo")
	end

	-- HP Bar
	local hpY2 = dockY2 - 24 * s
	local hpY1 = hpY2 - 19 * s
	local hpFrac = ctx.isAlive and mathMax(0, mathMin(1, ctx.hp / ctx.maxHp)) or 0
	UI.chamferBox(bx1, hpY1, bx2, hpY2, 2.5 * s, 2.5 * s, 2.5 * s, 2.5 * s, C.hpTrack, C.slateBorder, 1.0)
	if hpFrac > 0 then
		local fx2 = bx1 + 1.5 * s + (bw - 3 * s) * hpFrac
		UI.gradH(bx1 + 1.5 * s, hpY1 + 1.5 * s, fx2, hpY2 - 1.5 * s, C.hpDeep, C.hpBright)
		UI.setCol(C.hpSheen)
		glRect(bx1 + 1.5 * s, hpY2 - 3.5 * s, fx2, hpY2 - 1.5 * s)
	elseif not ctx.isAlive then
		UI.setCol(C.deadDeep)
		glRect(bx1 + 1.5 * s, hpY1 + 1.5 * s, bx2 - 1.5 * s, hpY2 - 1.5 * s)
	end
	UI.setCol(C.text)
	glText(ctx.isAlive and (tostring(ctx.hp) .. " / " .. tostring(ctx.maxHp)) or "RESPAWNING", (bx1 + bx2) * 0.5, (hpY1 + hpY2) * 0.5, 8.4 * s, "cvo")

	-- Sapphire Mana Bar
	local mpY2 = hpY1 - 4.5 * s
	local mpY1 = mpY2 - 16.5 * s
	local mpFrac = mathMax(0, mathMin(1, ctx.mana / ctx.manaMax))
	UI.chamferBox(bx1, mpY1, bx2, mpY2, 2.5 * s, 2.5 * s, 2.5 * s, 2.5 * s, C.manaTrack, { C.manaBright[1], C.manaBright[2], C.manaBright[3], 0.55 }, 1.0)
	if mpFrac > 0 then
		local mx2 = bx1 + 1.5 * s + (bw - 3 * s) * mpFrac
		UI.gradH(bx1 + 1.5 * s, mpY1 + 1.5 * s, mx2, mpY2 - 1.5 * s, C.manaDeep, C.manaBright)
		UI.setCol(C.manaSheen)
		glRect(bx1 + 1.5 * s, mpY2 - 3.0 * s, mx2, mpY2 - 1.5 * s)
	end
	UI.setCol(C.text)
	glText(tostring(ctx.mana) .. " / " .. tostring(ctx.manaMax), (bx1 + bx2) * 0.5, (mpY1 + mpY2) * 0.5, 8.0 * s, "cvo")

	-- Thin Gold XP Progress Bar
	local xpY2 = mpY1 - 4 * s
	local xpY1 = xpY2 - 6 * s
	local xpFrac = (ctx.level >= 10) and 1.0 or ((ctx.xpNext > 0) and mathMax(0, mathMin(1, ctx.xp / ctx.xpNext)) or 0)
	UI.setCol(C.xpTrack)
	glRect(bx1, xpY1, bx2, xpY2)
	if xpFrac > 0 then
		UI.gradH(bx1, xpY1, bx1 + bw * xpFrac, xpY2, C.gold, C.goldBright)
	end
	UI.setCol(C.goldBorderDim)
	glLineWidth(1)
	glBeginEnd(GL_LINE_LOOP, function()
		glVertex(bx1, xpY1); glVertex(bx2, xpY1); glVertex(bx2, xpY2); glVertex(bx1, xpY2)
	end)
end

function UI.drawAbilitiesSection(ctx)
	local s = ctx.s
	local cls = ctx.cls
	local qInfo = cls and cls.abilities and cls.abilities.q
	local wInfo = cls and cls.abilities and cls.abilities.w
	local unlockLvl = CFG.dgunUnlockLevel or 4

	local abilityDefs = {
		{
			key = "Q",
			title = (qInfo and qInfo.name) or "Signature Q",
			shortLabel = (qInfo and qInfo.shortLabel) or "Class Q",
			desc = (qInfo and qInfo.description) or "Pick a Champion Class to unlock your signature Q ability.",
			cdTotal = (qInfo and qInfo.cooldown) or 10,
			cdRem = mathMax(0, (ctx.cdQFrame - ctx.curFrame) / SIM_FPS),
			cost = (qInfo and qInfo.manaCost) or 140,
			costKind = "mana",
			accent = cls and ctx.classCol or C.slateBorder,
			locked = (not cls),
			lockText = "CLASS",
			active = false,
		},
		{
			key = "W",
			title = (wInfo and wInfo.name) or "Signature W",
			shortLabel = (wInfo and wInfo.shortLabel) or "Class W",
			desc = (wInfo and wInfo.description) or "Pick a Champion Class to unlock your signature W ability.",
			cdTotal = (wInfo and wInfo.cooldown) or 14,
			cdRem = mathMax(0, (ctx.cdWFrame - ctx.curFrame) / SIM_FPS),
			cost = (wInfo and wInfo.manaCost) or 180,
			costKind = "mana",
			accent = cls and ctx.classCol or C.slateBorder,
			locked = (not cls),
			lockText = "CLASS",
			active = false,
		},
		{
			key = "E",
			title = "Stealth Ward",
			shortLabel = "Ward",
			desc = "Place an invisible vision ward (380 range, crosses walls). Grants fog-of-war sight.",
			cdTotal = 1,
			cdRem = 0,
			cost = CFG.wardCost or 40,
			costKind = "gold",
			accent = C.wardCyan,
			locked = false,
			active = ctx.wardActive,
		},
		{
			key = "R",
			title = "D-Gun Ultimate",
			shortLabel = "D-GUN",
			desc = "Fire an impact-detonating disintegrator plasma orb (68 AoE, scales with Commander level).",
			cdTotal = CFG.dgunCooldown or 22,
			cdRem = mathMax(0, (ctx.cdRFrame - ctx.curFrame) / SIM_FPS),
			cost = CFG.dgunManaCost or 400,
			costKind = "mana",
			accent = C.ultOrange,
			locked = (ctx.level < unlockLvl),
			lockText = "LV " .. tostring(unlockLvl),
			active = ctx.dgunActive,
		},
		{
			key = "B",
			title = "Recall to Fountain",
			shortLabel = "Recall",
			desc = stringFormat("Channel for %.0fs to teleport back to your Fountain to heal and buy items. Interrupted by damage or movement.", CFG.recallChannelSeconds or 6.0),
			cdTotal = 1,
			cdRem = 0,
			cost = 0,
			costKind = "free",
			accent = C.recallBlue,
			locked = false,
			active = ctx.recalling,
		},
	}

	local tileSize = 54 * s
	local tileGap = 8 * s
	local tilesStartX = ctx.sec1Right + ((ctx.sec2Right - ctx.sec1Right) - (5 * tileSize + 4 * tileGap)) * 0.5
	local tileY1 = ctx.dockY1 + 21 * s
	local tileY2 = tileY1 + tileSize

	S.tiles = {}
	for i = 1, 5 do
		local ab = abilityDefs[i]
		local tx1 = tilesStartX + (i - 1) * (tileSize + tileGap)
		local tx2 = tx1 + tileSize
		local rect = { tx1, tileY1, tx2, tileY2 }
		S.tiles[i] = { key = ab.key, rect = rect, def = ab }

		local isHover = pointInRect(ctx.mx, ctx.my, rect)
		local isFlash = (S.tileFlash[ab.key] or 0) > ctx.nowSec
		local oom = (not ab.locked and ab.cdRem <= 0.05) and (
			(ab.costKind == "mana" and ctx.mana < ab.cost) or
			(ab.costKind == "gold" and ctx.gold < ab.cost)
		)

		local borderCol = C.slateBorder
		local borderW = 1.2
		if isFlash then
			borderCol = { 1.0, 0.96, 0.78, 1.0 }
			borderW = 2.6
		elseif ab.active then
			borderCol = { C.goldBright[1], C.goldBright[2], C.goldBright[3], 0.78 + 0.22 * ctx.pulse }
			borderW = 2.2
		elseif ab.key == "R" and ab.locked and ctx.nowSec < S.lockFlashUntil then
			borderCol = C.red
			borderW = 2.0
		elseif isHover then
			borderCol = C.goldBright
			borderW = 1.6
		elseif not ab.locked and ab.cdRem <= 0.05 and not oom then
			borderCol = { ab.accent[1], ab.accent[2], ab.accent[3], 0.72 }
		end

		UI.chamferBox(tx1, tileY1, tx2, tileY2, 4 * s, 4 * s, 4 * s, 4 * s, C.bgTile, nil)
		UI.gradV(tx1 + 2 * s, tileY1 + 2 * s, tx2 - 2 * s, tileY2 - 2 * s,
			{ ab.accent[1] * 0.16, ab.accent[2] * 0.16, ab.accent[3] * 0.16, 0.70 },
			{ ab.accent[1] * 0.04, ab.accent[2] * 0.04, ab.accent[3] * 0.04, 0.10 })
		UI.drawAbilityIcon(ab.key, (tx1 + tx2) * 0.5, (tileY1 + tileY2) * 0.5 + 2 * s, 16.5 * s, ctx.classId, ab.accent)

		if ab.locked then
			UI.chamferBox(tx1 + 1, tileY1 + 1, tx2 - 1, tileY2 - 1, 3 * s, 3 * s, 3 * s, 3 * s, C.lockOverlay, nil)
			UI.drawPadlock((tx1 + tx2) * 0.5, tileY1 + tileSize * 0.58, 9.5 * s)
			UI.setCol(C.goldBright, 0.92)
			glText(ab.lockText or "LOCKED", (tx1 + tx2) * 0.5, tileY1 + 12 * s, 7.6 * s, "cvo")
		elseif ab.cdRem > 0.05 then
			local frac = mathMax(0.06, mathMin(1.0, ab.cdRem / mathMax(1, ab.cdTotal)))
			local sweepY2 = tileY1 + 1 + (tileSize - 2) * frac
			UI.setCol(C.cdOverlay, 0.50)
			glRect(tx1 + 1, tileY1 + 1, tx2 - 1, tileY2 - 1)
			UI.setCol(C.cdOverlay, 0.80)
			glRect(tx1 + 1, tileY1 + 1, tx2 - 1, sweepY2)
			UI.setCol(C.goldBright, 0.65)
			glRect(tx1 + 1, sweepY2 - 1.2 * s, tx2 - 1, sweepY2)
			UI.setCol(C.text)
			glText(ab.cdRem < 5.0 and stringFormat("%.1f", ab.cdRem) or (tostring(mathCeil(ab.cdRem)) .. "s"), (tx1 + tx2) * 0.5, (tileY1 + tileY2) * 0.5, 13.5 * s, "cvo")
		elseif oom then
			UI.chamferBox(tx1 + 1, tileY1 + 1, tx2 - 1, tileY2 - 1, 3 * s, 3 * s, 3 * s, 3 * s, C.oomOverlay, nil)
		end

		if isFlash then
			UI.chamferBox(tx1 + 1, tileY1 + 1, tx2 - 1, tileY2 - 1, 3 * s, 3 * s, 3 * s, 3 * s, { 1.0, 0.96, 0.78, 0.24 }, nil)
		end

		UI.chamferBox(tx1, tileY1, tx2, tileY2, 4 * s, 4 * s, 4 * s, 4 * s, nil, borderCol, borderW)

		-- Keybind Badge (top-left)
		local kbW, kbH = 15 * s, 14 * s
		UI.chamferBox(tx1 - 1 * s, tileY2 - kbH + 1 * s, tx1 + kbW, tileY2 + 1 * s, 2 * s, 2 * s, 3 * s, 2 * s, C.bgDark, C.goldBorder, 1.0)
		UI.setCol(C.goldBright)
		glText(ab.key, tx1 + kbW * 0.5, tileY2 - kbH * 0.5 + 1 * s, 8.6 * s, "cvo")

		-- Cost Tag (bottom-right)
		if not ab.locked then
			local costStr, costCol
			if ab.costKind == "mana" then
				costStr, costCol = tostring(ab.cost), oom and C.red or C.manaBright
			elseif ab.costKind == "gold" then
				costStr, costCol = tostring(ab.cost) .. "g", oom and C.red or C.goldBright
			else
				costStr, costCol = "Free", C.emerald
			end
			UI.setCol(C.bgDark, 0.80)
			glRect(tx2 - 24 * s, tileY1 + 2 * s, tx2 - 2 * s, tileY1 + 12.5 * s)
			UI.setCol(costCol)
			glText(costStr, tx2 - 3.5 * s, tileY1 + 7.2 * s, 7.2 * s, "rvo")
		end

		-- Short Label underneath tile
		UI.setCol(ab.active and C.goldBright or (isHover and C.text or C.muted))
		glText(ab.shortLabel, (tx1 + tx2) * 0.5, ctx.dockY1 + 11 * s, 8.0 * s, "cvo")

		if isHover then
			local costHdr, costColHdr
			if ab.costKind == "mana" then
				costHdr, costColHdr = tostring(ab.cost) .. " Mana  |  " .. tostring(ab.cdTotal) .. "s CD", C.manaBright
			elseif ab.costKind == "gold" then
				costHdr, costColHdr = tostring(ab.cost) .. "g Gold", C.goldBright
			else
				costHdr, costColHdr = "Free  |  " .. stringFormat("%.0fs Channel", CFG.recallChannelSeconds or 6.0), C.emerald
			end
			local footer, footerCol
			if ab.locked then
				footer = (ab.key == "R") and ("Locked — Unlocks at Commander Level " .. tostring(unlockLvl)) or "Select a Champion Class above to unlock"
				footerCol = C.red
			elseif ab.cdRem > 0.05 then
				footer, footerCol = stringFormat("On Cooldown (%.1fs remaining)", ab.cdRem), C.goldBright
			elseif oom then
				footer, footerCol = (ab.costKind == "gold") and "Insufficient Gold" or "Insufficient Mana", C.red
			else
				footer, footerCol = "Click or press [" .. ab.key .. "] to cast", C.emerald
			end
			ctx.hoveredTooltip = {
				ax = (tx1 + tx2) * 0.5,
				title = ab.title,
				badge = "[" .. ab.key .. "]",
				costStr = costHdr,
				costCol = costColHdr,
				lines = wrapText(ab.desc, 40),
				footer = footer,
				footerCol = footerCol,
			}
		end
	end
end

function UI.drawItemsAndShopSection(ctx)
	local s = ctx.s
	local slotSize = 31 * s
	local slotGap = 4 * s
	local slotsX1 = ctx.sec2Right + 10 * s
	local slotsTopY = ctx.dockY1 + 77 * s
	S.itemSlots = {}

	for idx = 1, 6 do
		local colIdx = (idx - 1) % 3
		local rowIdx = mathFloor((idx - 1) / 3)
		local sx1 = slotsX1 + colIdx * (slotSize + slotGap)
		local sy2 = slotsTopY - rowIdx * (slotSize + slotGap)
		local sx2, sy1 = sx1 + slotSize, sy2 - slotSize
		local rect = { sx1, sy1, sx2, sy2 }
		local itemId = ctx.ownedItems[idx]
		local item = itemId and CFG.items[itemId]
		S.itemSlots[idx] = { slotIndex = idx, itemId = itemId, rect = rect }

		local isHover = pointInRect(ctx.mx, ctx.my, rect)
		if item then
			local ic = item.color or C.gold
			local bgFill = { ic[1] * 0.28, ic[2] * 0.28, ic[3] * 0.28, 0.96 }
			local bdCol = isHover and C.goldBright or { ic[1], ic[2], ic[3], 0.88 }
			UI.chamferBox(sx1, sy1, sx2, sy2, 3 * s, 3 * s, 3 * s, 3 * s, bgFill, bdCol, isHover and 1.6 or 1.2)
			UI.setCol({ ic[1], ic[2], ic[3], 0.45 })
			glRect(sx1 + 2 * s, sy2 - 3.5 * s, sx2 - 2 * s, sy2 - 1.5 * s)
			UI.setCol(C.text)
			glText(item.monogram or "IT", (sx1 + sx2) * 0.5, (sy1 + sy2) * 0.5, 10.2 * s, "cvo")

			if isHover then
				local sellRefund = mathFloor((item.cost or 0) * (CFG.shopSellRefundRatio or 0.70) + 0.5)
				local tag = item.unique and "UNIQUE" or (item.consumable and "CONSUMABLE" or "STACKABLE")
				ctx.hoveredTooltip = {
					ax = (sx1 + sx2) * 0.5,
					title = item.name,
					badge = tag,
					costStr = formatGold(item.cost or 0),
					costCol = C.goldBright,
					lines = wrapText(item.summary or "", 40),
					footer = ctx.inFountain and ("Right-click to sell for +" .. tostring(sellRefund) .. "g (70%)") or ("Return to Fountain to sell (+" .. tostring(sellRefund) .. "g)"),
					footerCol = ctx.inFountain and C.emerald or C.muted,
				}
			end
		else
			UI.chamferBox(sx1, sy1, sx2, sy2, 3 * s, 3 * s, 3 * s, 3 * s, C.bgSlot, isHover and C.slateBorder or C.slateDim, 1.0)
			UI.setCol(C.muted, 0.34)
			glText(tostring(idx), (sx1 + sx2) * 0.5, (sy1 + sy2) * 0.5, 8.2 * s, "cvo")
		end
	end

	-- Right column: Gold Readout + Clickable SHOP [P] Button
	local colX1 = slotsX1 + 3 * slotSize + 2 * slotGap + 8 * s
	local colX2 = ctx.dockX2 - 10 * s
	local goldY2 = slotsTopY
	local goldY1 = goldY2 - 25 * s
	UI.chamferBox(colX1, goldY1, colX2, goldY2, 3 * s, 3 * s, 3 * s, 3 * s, C.bgDark, C.goldBorderDim, 1.1)
	UI.diamond(colX1 + 10 * s, (goldY1 + goldY2) * 0.5, 3.6 * s, C.goldBright, nil)
	UI.setCol(C.goldBright)
	glText(formatGold(ctx.gold), colX2 - 6 * s, (goldY1 + goldY2) * 0.5, 9.8 * s, "rvo")

	local shopY2 = goldY1 - 5 * s
	local shopY1 = ctx.dockY1 + 11 * s
	S.shopBtn = { colX1, shopY1, colX2, shopY2 }
	local shopHover = pointInRect(ctx.mx, ctx.my, S.shopBtn)
	local shopBg, shopBorder, shopTitleCol
	if ctx.inFountain then
		shopBg = shopHover and C.goldBgHover or C.goldBg
		shopBorder = { C.goldBright[1], C.goldBright[2], C.goldBright[3], 0.72 + 0.28 * ctx.pulse }
		shopTitleCol = C.goldBright
	else
		shopBg = shopHover and C.bgCardHover or C.bgTile
		shopBorder = shopHover and C.goldBorder or C.slateBorder
		shopTitleCol = shopHover and C.text or C.muted
	end
	UI.chamferBox(colX1, shopY1, colX2, shopY2, 4 * s, 4 * s, 4 * s, 4 * s, shopBg, shopBorder, ctx.inFountain and 1.6 or 1.1)
	UI.setCol(shopTitleCol)
	glText(ctx.shopOpen and "CLOSE" or "SHOP", (colX1 + colX2) * 0.5, (shopY1 + shopY2) * 0.5 + 5.5 * s, 9.4 * s, "cvo")
	UI.setCol(ctx.inFountain and C.text or C.muted)
	glText("[P]", (colX1 + colX2) * 0.5, (shopY1 + shopY2) * 0.5 - 6.5 * s, 7.6 * s, "cvo")
end

function UI.drawStatusBars(ctx, startY)
	local s = ctx.s
	local y = startY
	if ctx.recalling then
		local totalFrames = mathMax(1, (CFG.recallChannelSeconds or 6.0) * SIM_FPS)
		local remFrames = mathMax(0, ctx.recallEndFrame - ctx.curFrame)
		local frac = mathMax(0, mathMin(1, 1.0 - (remFrames / totalFrames)))
		local rw, rh = 316 * s, 24 * s
		local rx1 = S.vsx * 0.5 - rw * 0.5
		local rx2, ry2 = rx1 + rw, y + rh
		UI.chamferBox(rx1, y, rx2, ry2, 5 * s, 5 * s, 5 * s, 5 * s, C.bgDark, { C.recallBlue[1], C.recallBlue[2], C.recallBlue[3], 0.75 + 0.25 * ctx.pulse }, 1.5)
		local pad = 2.5 * s
		if frac > 0 then
			UI.gradH(rx1 + pad, y + pad, rx1 + pad + (rw - 2 * pad) * frac, ry2 - pad, C.manaDeep, C.goldBright)
		end
		UI.setCol(C.text)
		glText(stringFormat("RECALLING TO FOUNTAIN...  %.1fs", remFrames / SIM_FPS), S.vsx * 0.5, (y + ry2) * 0.5, 9.2 * s, "cvo")
		y = ry2 + 8 * s
	end

	if ctx.sweeperEndFrame > ctx.curFrame then
		local swW, swH = 214 * s, 20 * s
		local swX1 = S.vsx * 0.5 - swW * 0.5
		UI.chamferBox(swX1, y, swX1 + swW, y + swH, 4 * s, 4 * s, 4 * s, 4 * s, { 0.03, 0.14, 0.14, 0.92 }, C.sweeperTeal, 1.2)
		UI.diamond(swX1 + 12 * s, y + swH * 0.5, 3.5 * s, C.sweeperTeal, nil)
		UI.setCol(C.text)
		glText(stringFormat("ORACLE SWEEPER ACTIVE  %.1fs", (ctx.sweeperEndFrame - ctx.curFrame) / SIM_FPS), swX1 + swW * 0.5 + 6 * s, y + swH * 0.5, 8.2 * s, "cvo")
		y = y + swH + 8 * s
	end
	return y
end

function UI.drawCastToast(ctx, startY)
	local s = ctx.s
	local nowSec = ctx.nowSec
	local toastText, toastUntil, toastCol = nil, 0, nil

	if S.localToastText ~= "" and S.localToastUntil > nowSec then
		toastText = S.localToastText
		toastUntil = S.localToastUntil
		toastCol = S.localToastCol
	end
	if S.syncedToastText ~= "" and S.syncedToastUntil > nowSec and S.syncedToastUntil >= toastUntil then
		toastText = S.syncedToastText
		toastUntil = S.syncedToastUntil
		toastCol = nil
	end
	if not toastText or toastText == "" then
		return startY
	end

	local rem = toastUntil - nowSec
	local alpha = (rem < 0.35) and mathMax(0, rem / 0.35) or 1.0
	local accent = toastCol
	if not accent then
		local low = stringLower(toastText)
		if stringFind(low, "need ", 1, true)
			or stringFind(low, "cooldown", 1, true)
			or stringFind(low, "unlocks", 1, true)
			or stringFind(low, "interrupted", 1, true)
			or stringFind(low, "respawning", 1, true)
			or stringFind(low, "choose ", 1, true)
			or stringFind(low, "pick ", 1, true)
		then
			accent = C.red
		elseif stringFind(low, "recall", 1, true) or stringFind(low, "fountain", 1, true) then
			accent = C.recallBlue
		else
			accent = C.goldBright
		end
	end

	local pw = mathMax(176 * s, mathMin(420 * s, (#toastText * 6.4 + 44) * s))
	local ph = 24 * s
	local px1 = mathFloor(S.vsx * 0.5 - pw * 0.5)
	local py1 = startY
	local px2, py2 = px1 + pw, py1 + ph

	UI.chamferBox(
		px1, py1, px2, py2,
		5 * s, 5 * s, 5 * s, 5 * s,
		{ C.bgDark[1], C.bgDark[2], C.bgDark[3], 0.94 * alpha },
		{ accent[1], accent[2], accent[3], 0.92 * alpha },
		1.5
	)
	UI.diamond(px1 + 13 * s, (py1 + py2) * 0.5, 3.6 * s, { accent[1], accent[2], accent[3], alpha }, nil)
	UI.setCol(C.text, alpha)
	glText(toastText, S.vsx * 0.5 + 5 * s, (py1 + py2) * 0.5, 9.2 * s, "cvo")
	return py2 + 8 * s
end

function UI.drawPregameBanner(ctx)
	if ctx.curFrame > 0 or ctx.shopOpen then
		return
	end
	local s = ctx.s
	local totalCount = 0
	local loadedCount = 0
	local loadingNames = {}

	if spGetPlayerList and spGetPlayerInfo then
		local plist = spGetPlayerList() or {}
		for i = 1, #plist do
			local pid = plist[i]
			local name, active = spGetPlayerInfo(pid, false)
			if name and name ~= "" then
				totalCount = totalCount + 1
				if active then
					loadedCount = loadedCount + 1
				else
					loadingNames[#loadingNames + 1] = name
				end
			end
		end
	end

	local dotsCount = (mathFloor(ctx.nowSec * 2.2) % 3) + 1
	local dots = (dotsCount == 1 and ".") or (dotsCount == 2 and "..") or "..."

	local statusText
	local statusCol
	local subText
	if #loadingNames > 0 then
		local shown = {}
		local maxShow = mathMin(3, #loadingNames)
		for i = 1, maxShow do
			shown[i] = loadingNames[i]
		end
		local extra = #loadingNames - maxShow
		local listStr = tableConcat(shown, ", ")
		if extra > 0 then
			listStr = listStr .. " +" .. tostring(extra) .. " more"
		end
		statusText = "Loading: " .. listStr .. dots
		statusCol = C.goldBright
		subText = stringFormat("Players & Bots Ready: %d / %d  —  Match launches automatically", loadedCount, mathMax(1, totalCount))
	else
		statusText = "All players loaded — launching" .. dots
		statusCol = C.emerald
		if ctx.classId == "" and not ctx.isSpec then
			subText = stringFormat("Ready: %d / %d  —  Choose your Champion Class below!", loadedCount, mathMax(1, totalCount))
		else
			subText = stringFormat("Ready: %d / %d  —  Synchronizing Rift start frame...", loadedCount, mathMax(1, totalCount))
		end
	end

	local bw = 472 * s
	local bh = 74 * s
	local bx1 = mathFloor(S.vsx * 0.5 - bw * 0.5)
	local by1 = mathFloor(S.vsy * 0.62)
	local bx2, by2 = bx1 + bw, by1 + bh

	UI.chamferBox(bx1, by1, bx2, by2, 7 * s, 7 * s, 9 * s, 9 * s, C.bg, C.goldBorder, 1.7)
	UI.setCol(C.goldBright, 0.78)
	glRect(bx1 + 14 * s, by2 - 2.0 * s, bx2 - 14 * s, by2)

	UI.diamond(bx1 + 18 * s, by2 - 17 * s, 4.0 * s, { C.goldBright[1], C.goldBright[2], C.goldBright[3], 0.70 + 0.30 * ctx.pulse }, nil)
	UI.diamond(bx2 - 18 * s, by2 - 17 * s, 4.0 * s, { C.goldBright[1], C.goldBright[2], C.goldBright[3], 0.70 + 0.30 * ctx.pulse }, nil)
	UI.setCol(C.goldBright)
	glText("SUMMONER'S RIFT — PREPARING MATCH", S.vsx * 0.5, by2 - 17 * s, 10.6 * s, "cvo")

	UI.setCol(statusCol)
	glText(statusText, S.vsx * 0.5, by2 - 39 * s, 9.2 * s, "cvo")

	UI.setCol(C.muted)
	glText(subText, S.vsx * 0.5, by1 + 17 * s, 8.0 * s, "cvo")

	local barX1, barX2 = bx1 + 16 * s, bx2 - 16 * s
	local barY1, barY2 = by1 + 5 * s, by1 + 9 * s
	local frac = (totalCount > 0) and mathMax(0.08, mathMin(1.0, loadedCount / totalCount)) or 1.0
	UI.setCol(C.bgDark)
	glRect(barX1, barY1, barX2, barY2)
	UI.gradH(barX1, barY1, barX1 + (barX2 - barX1) * frac, barY2, C.manaDeep, statusCol)
end

function UI.drawClassPicker(ctx, startY)
	local s = ctx.s
	S.pickerBox = nil
	S.pickerCards = {}
	S.pickerToggleBtn = nil

	if ctx.classId ~= "" or ctx.isSpec or ctx.shopOpen then
		return startY
	end

	if S.pickerCollapsed then
		local tw, th = 196 * s, 24 * s
		local tx1 = S.vsx * 0.5 - tw * 0.5
		S.pickerToggleBtn = { tx1, startY, tx1 + tw, startY + th }
		local hov = pointInRect(ctx.mx, ctx.my, S.pickerToggleBtn)
		UI.chamferBox(tx1, startY, tx1 + tw, startY + th, 5 * s, 5 * s, 5 * s, 5 * s, hov and C.goldBgHover or C.goldBg, C.goldBright, 1.4)
		UI.setCol(C.goldBright)
		glText("CHOOSE CHAMPION CLASS  [+]", S.vsx * 0.5, startY + th * 0.5, 8.8 * s, "cvo")
		return startY + th + 8 * s
	end

	local pw, ph = 688 * s, 154 * s
	local px1 = mathFloor(S.vsx * 0.5 - pw * 0.5)
	local py1 = startY
	local px2, py2 = px1 + pw, py1 + ph
	S.pickerBox = { px1, py1, px2, py2 }

	UI.chamferBox(px1, py1, px2, py2, 8 * s, 8 * s, 10 * s, 10 * s, C.bg, C.goldBorder, 1.6)
	UI.setCol(C.goldBright, 0.72)
	glRect(px1 + 12 * s, py2 - 1.8 * s, px2 - 12 * s, py2)

	UI.diamond(px1 + 16 * s, py2 - 16 * s, 4.2 * s, C.goldBright, nil)
	UI.setCol(C.goldBright)
	glText("CHOOSE YOUR CHAMPION CLASS", px1 + 26 * s, py2 - 16 * s, 10.5 * s, "vo")
	UI.setCol(C.muted)
	glText("Permanent role stats + signature Q & W abilities", px2 - 36 * s, py2 - 16 * s, 8.2 * s, "rvo")

	local minX2 = px2 - 8 * s
	local minX1 = minX2 - 20 * s
	local minY2 = py2 - 7 * s
	local minY1 = minY2 - 18 * s
	S.pickerToggleBtn = { minX1, minY1, minX2, minY2 }
	local minHov = pointInRect(ctx.mx, ctx.my, S.pickerToggleBtn)
	UI.chamferBox(minX1, minY1, minX2, minY2, 2 * s, 2 * s, 2 * s, 2 * s, minHov and C.bgCardHover or C.bgDark, C.slateBorder, 1.0)
	UI.setCol(C.text)
	glText("-", (minX1 + minX2) * 0.5, (minY1 + minY2) * 0.5, 11 * s, "cvo")

	local cardGap = 8 * s
	local cardW = (pw - 20 * s - 3 * cardGap) / 4
	local cardH = 114 * s
	local cardY1 = py1 + 10 * s
	local cardY2 = cardY1 + cardH

	for idx = 1, #CFG.classOrder do
		local cid = CFG.classOrder[idx]
		local cdef = CFG.classes[cid]
		if cdef then
			local cx1 = px1 + 10 * s + (idx - 1) * (cardW + cardGap)
			local cx2 = cx1 + cardW
			local crect = { cx1, cardY1, cx2, cardY2 }
			S.pickerCards[#S.pickerCards + 1] = { classId = cid, rect = crect }

			local hov = pointInRect(ctx.mx, ctx.my, crect)
			local acol = cdef.color or CLASS_ACCENTS[cid] or C.gold
			UI.chamferBox(cx1, cardY1, cx2, cardY2, 4 * s, 4 * s, 6 * s, 6 * s, hov and C.bgCardHover or C.bgCard, hov and C.goldBright or { acol[1], acol[2], acol[3], 0.72 }, hov and 1.8 or 1.2)
			UI.setCol(acol)
			glRect(cx1 + 5 * s, cardY2 - 3.0 * s, cx2 - 5 * s, cardY2)

			UI.hex(cx1 + 19 * s, cardY2 - 21 * s, 11 * s, { acol[1] * 0.24, acol[2] * 0.24, acol[3] * 0.24, 0.95 }, acol, 1.2)
			UI.drawClassEmblem(cx1 + 19 * s, cardY2 - 21 * s, 6.2 * s, cid, acol)
			UI.setCol(C.text)
			glText(cdef.name, cx1 + 35 * s, cardY2 - 16 * s, 9.6 * s, "vo")
			UI.setCol(acol)
			glText(cdef.role or "", cx1 + 35 * s, cardY2 - 27.5 * s, 7.4 * s, "vo")

			local statLines = wrapText(cdef.statSummary or "", 26)
			UI.setCol(C.muted)
			for li = 1, mathMin(2, #statLines) do
				glText(statLines[li], cx1 + 8 * s, cardY2 - 44 * s - (li - 1) * 11.5 * s, 7.4 * s, "vo")
			end

			local qName = (cdef.abilities and cdef.abilities.q and cdef.abilities.q.name) or "Q"
			local wName = (cdef.abilities and cdef.abilities.w and cdef.abilities.w.name) or "W"
			UI.setCol(C.bgDark, 0.78)
			glRect(cx1 + 6 * s, cardY1 + 19 * s, cx2 - 6 * s, cardY1 + 44 * s)
			UI.setCol(C.goldBright)
			glText("Q:", cx1 + 10 * s, cardY1 + 37 * s, 7.6 * s, "vo")
			UI.setCol(C.text)
			glText(qName, cx1 + 24 * s, cardY1 + 37 * s, 7.6 * s, "vo")
			UI.setCol(C.goldBright)
			glText("W:", cx1 + 10 * s, cardY1 + 25.5 * s, 7.6 * s, "vo")
			UI.setCol(C.text)
			glText(wName, cx1 + 24 * s, cardY1 + 25.5 * s, 7.6 * s, "vo")

			UI.setCol(hov and C.goldBright or acol, hov and 1.0 or 0.80)
			glText(hov and "CLICK TO LOCK IN" or "SELECT CLASS", (cx1 + cx2) * 0.5, cardY1 + 9.5 * s, 7.6 * s, "cvo")
		end
	end

	return py2 + 10 * s
end

--------------------------------------------------------------------------------
-- DrawScreen: Bottom-Center MOBA Champion Dock + Recall Bar + Class Picker
--------------------------------------------------------------------------------
function widget:DrawScreen()
	if not S.mobaEnabled or not S.vsx or S.vsx <= 0 or S.vsy <= 0 then
		return
	end
	if spIsGUIHidden and spIsGUIHidden() then
		return
	end

	local s = S.s
	local curFrame = spGetGameFrame() or 0
	local nowSec = getNowSec()
	local mx, my = spGetMouseState()
	local isSpec = select(1, spGetSpectatingState()) == true
	local myTeamID = spGetMyTeamID and spGetMyTeamID() or -1
	S.isSpec = isSpec
	S.myTeamID = myTeamID

	local syncedClass = teamStrParam(myTeamID, "moba_class")
	if syncedClass ~= "" then
		S.optimisticClass = nil
	end
	local classId = (syncedClass ~= "" and syncedClass) or S.optimisticClass or ""
	S.classId = classId

	local cls = CFG.classes[classId]
	local classCol = (cls and cls.color) or CLASS_ACCENTS[classId] or C.slateBorder
	local level = mathMax(1, mathMin(10, mathFloor(teamNumParam(myTeamID, "moba_com_level", 1) + 0.5)))
	local inFountain = teamNumParam(myTeamID, "moba_in_fountain", 0) == 1
	local ownedItems = parseItemsList(teamStrParam(myTeamID, "moba_items"))
	S.level = level
	S.inFountain = inFountain
	S.items = ownedItems

	local comID = findLivingCommander(myTeamID)
	local hp, maxHp, isAlive = 0, S.lastMaxHp, false
	if comID then
		local h, mh = spGetUnitHealth(comID)
		if h and mh and mh > 0 then
			hp = mathMax(0, mathFloor(h + 0.5))
			maxHp = mathMax(1, mathFloor(mh + 0.5))
			S.lastMaxHp = maxHp
			isAlive = true
		end
	end

	local gold, mana, manaMax = 0, 0, 1000
	if spGetTeamResources and myTeamID >= 0 then
		local m = spGetTeamResources(myTeamID, "metal")
		gold = mathMax(0, mathFloor((tonumber(m) or 0) + 0.5))
		local e, eMax = spGetTeamResources(myTeamID, "energy")
		mana = mathMax(0, mathFloor((tonumber(e) or 0) + 0.5))
		manaMax = mathMax(1, mathFloor((tonumber(eMax) or 1000) + 0.5))
	end
	S.mana = mana
	S.gold = gold

	local _, activeCmdID, _, activeCmdName = spGetActiveCommand()
	local wardDef = UnitDefNames and UnitDefNames["zzz_moba_ward"]
	local wardDefID = wardDef and wardDef.id
	local recallEndFrame = teamNumParam(myTeamID, "moba_recall_end_frame", 0)

	local fbText = teamStrParam(myTeamID, "moba_cast_feedback")
	local fbFrame = teamNumParam(myTeamID, "moba_cast_feedback_frame", 0)
	if fbText ~= "" and fbFrame > 0 and fbFrame ~= S.lastSyncedFeedbackFrame then
		S.lastSyncedFeedbackFrame = fbFrame
		if (curFrame - fbFrame) <= mathFloor(2.5 * SIM_FPS) then
			S.syncedToastText = fbText
			S.syncedToastUntil = nowSec + 2.2
		end
	end

	local dockW, dockH = 708 * s, 88 * s
	local dockX1 = mathFloor(S.vsx * 0.5 - dockW * 0.5)
	local dockY1 = mathFloor(14 * s)
	local dockX2, dockY2 = dockX1 + dockW, dockY1 + dockH
	S.dock = { dockX1, dockY1, dockX2, dockY2 }

	-- Outer Hextech Frame + Double Brushed-Gold Border
	UI.chamferBox(dockX1, dockY1, dockX2, dockY2, 6 * s, 6 * s, 10 * s, 10 * s, C.bg, C.goldBorder, 1.7)
	UI.chamferBox(dockX1 + 3 * s, dockY1 + 3 * s, dockX2 - 3 * s, dockY2 - 3 * s, 4 * s, 4 * s, 8 * s, 8 * s, nil, C.goldBorderDim, 1.0)
	UI.setCol(C.goldBright, 0.72)
	glRect(dockX1 + 14 * s, dockY2 - 2.0 * s, dockX2 - 14 * s, dockY2)

	local sec1Right = dockX1 + 194 * s
	local sec2Right = sec1Right + 318 * s
	UI.setCol(C.goldBorder, 0.38)
	glRect(sec1Right, dockY1 + 10 * s, sec1Right + 1.2 * s, dockY2 - 10 * s)
	glRect(sec2Right, dockY1 + 10 * s, sec2Right + 1.2 * s, dockY2 - 10 * s)

	local ctx = {
		s = s,
		curFrame = curFrame,
		nowSec = nowSec,
		pulse = 0.5 + 0.5 * mathSin(nowSec * 4.2),
		mx = mx,
		my = my,
		isSpec = isSpec,
		classId = classId,
		cls = cls,
		classCol = classCol,
		level = level,
		xp = mathMax(0, teamNumParam(myTeamID, "moba_com_xp", 0)),
		xpNext = mathMax(0, teamNumParam(myTeamID, "moba_com_xp_next", 0)),
		inFountain = inFountain,
		cdQFrame = teamNumParam(myTeamID, "moba_cd_q_frame", 0),
		cdWFrame = teamNumParam(myTeamID, "moba_cd_w_frame", 0),
		cdRFrame = teamNumParam(myTeamID, "moba_cd_r_frame", 0),
		recallEndFrame = recallEndFrame,
		sweeperEndFrame = teamNumParam(myTeamID, "moba_sweeper_end_frame", 0),
		recalling = recallEndFrame > curFrame,
		ownedItems = ownedItems,
		hp = hp,
		maxHp = maxHp,
		isAlive = isAlive,
		gold = gold,
		mana = mana,
		manaMax = manaMax,
		wardActive = (wardDefID and activeCmdID == -wardDefID) or (activeCmdName == "buildunit_zzz_moba_ward"),
		dgunActive = (CMD and CMD.MANUALFIRE and activeCmdID == CMD.MANUALFIRE)
			or (CMD and CMD.DGUN and activeCmdID == CMD.DGUN)
			or activeCmdID == 105
			or (activeCmdName == "manualfire")
			or (activeCmdName == "dgun"),
		shopOpen = WG and WG.MobaShop and WG.MobaShop.isOpen and WG.MobaShop.isOpen() == true,
		dockX1 = dockX1,
		dockY1 = dockY1,
		dockX2 = dockX2,
		dockY2 = dockY2,
		sec1Right = sec1Right,
		sec2Right = sec2Right,
		hoveredTooltip = nil,
	}

	UI.drawVitalsSection(ctx)
	UI.drawAbilitiesSection(ctx)
	UI.drawItemsAndShopSection(ctx)

	local aboveDockY = UI.drawStatusBars(ctx, dockY2 + 10 * s)
	aboveDockY = UI.drawCastToast(ctx, aboveDockY)
	aboveDockY = UI.drawClassPicker(ctx, aboveDockY)
	UI.drawPregameBanner(ctx)

	if ctx.hoveredTooltip and not ctx.shopOpen then
		drawTooltipCard(
			ctx.hoveredTooltip.ax,
			aboveDockY,
			ctx.hoveredTooltip.title,
			ctx.hoveredTooltip.badge,
			ctx.hoveredTooltip.costStr,
			ctx.hoveredTooltip.costCol,
			ctx.hoveredTooltip.lines,
			ctx.hoveredTooltip.footer,
			ctx.hoveredTooltip.footerCol,
			s
		)
	end
end

--------------------------------------------------------------------------------
-- Input Handling (Mouse & Keyboard Hotkeys)
--------------------------------------------------------------------------------
function widget:IsAbove(mx, my)
	if not S.mobaEnabled then
		return false
	end
	if pointInRect(mx, my, S.dock) then
		return true
	end
	if pointInRect(mx, my, S.pickerBox) or pointInRect(mx, my, S.pickerToggleBtn) then
		return true
	end
	return false
end

function widget:GetTooltip(mx, my)
	if widget:IsAbove(mx, my) then
		return ""
	end
	return nil
end

function widget:MousePress(mx, my, button)
	if not S.mobaEnabled then
		return false
	end

	-- Class Picker minimize/expand & card clicks
	if S.pickerToggleBtn and pointInRect(mx, my, S.pickerToggleBtn) then
		if button == 1 then
			S.pickerCollapsed = not S.pickerCollapsed
		end
		return true
	end
	if S.pickerBox and pointInRect(mx, my, S.pickerBox) then
		if button == 1 and not S.isSpec then
			for i = 1, #S.pickerCards do
				local card = S.pickerCards[i]
				if pointInRect(mx, my, card.rect) then
					S.optimisticClass = card.classId
					spSendLuaRulesMsg("moba_pick_class:" .. card.classId)
					return true
				end
			end
		end
		return true
	end

	-- Main Dock clicks
	if not pointInRect(mx, my, S.dock) then
		return false
	end

	-- SHOP [P] Button
	if S.shopBtn and pointInRect(mx, my, S.shopBtn) then
		if button == 1 and WG and WG.MobaShop and WG.MobaShop.toggle then
			WG.MobaShop.toggle()
		end
		return true
	end

	-- Ability Tiles (Left Click)
	if button == 1 and not S.isSpec then
		for i = 1, #S.tiles do
			local t = S.tiles[i]
			if pointInRect(mx, my, t.rect) then
				triggerAbility(t.key)
				return true
			end
		end
	end

	-- Item Slots (Right Click in Fountain to Sell)
	if button == 3 and not S.isSpec and S.inFountain then
		for i = 1, #S.itemSlots do
			local sl = S.itemSlots[i]
			if sl.itemId and pointInRect(mx, my, sl.rect) then
				spSendLuaRulesMsg("moba_shop_sell:" .. tostring(sl.slotIndex))
				return true
			end
		end
	end

	-- Consume click anywhere inside dock so terrain move orders aren't issued
	return true
end

function widget:KeyPress(key, mods, isRepeat)
	if not S.mobaEnabled or S.isSpec or isRepeat then
		return false
	end
	if spIsGUIHidden and spIsGUIHidden() then
		return false
	end
	if spIsUserWriting and spIsUserWriting() then
		return false
	end
	if WG and WG.chat and WG.chat.isInputActive and WG.chat.isInputActive() then
		return false
	end
	if mods and (mods.ctrl or mods.alt or mods.meta) then
		return false
	end

	if key == 27 then -- Escape
		if S.pendingCmd then
			S.pendingCmd = nil
		end
		if WG and WG.MobaShop and WG.MobaShop.isOpen and WG.MobaShop.isOpen() then
			WG.MobaShop.close()
			return true
		end
		return false
	elseif key == 112 or key == 80 then -- P/p: Toggle Fountain Item Shop
		if WG and WG.MobaShop and WG.MobaShop.toggle then
			WG.MobaShop.toggle()
			return true
		end
		return false
	elseif key == 113 or key == 81 then -- Q/q
		return triggerAbility("Q")
	elseif key == 119 or key == 87 then -- W/w
		return triggerAbility("W")
	elseif key == 101 or key == 69 then -- E/e (Stealth Ward)
		return triggerAbility("E")
	elseif key == 114 or key == 82 then -- R/r (D-Gun Ultimate)
		return triggerAbility("R")
	elseif key == 98 or key == 66 then -- B/b (Recall)
		return triggerAbility("B")
	end

	return false
end
